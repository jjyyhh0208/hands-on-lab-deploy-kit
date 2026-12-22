// Edge 를 직접 띄우고(영구 프로필, 레포 밖) Playwright 로 CDP 연결합니다.
// 직접 띄우는 이유: 자동화 배너/플래그 없이 평범한 Edge 처럼 로그인할 수 있고, PID 를 알아야 실제 OS 대화상자를 찾을 수 있어요.
import { spawn } from 'node:child_process';
import { closeSync, existsSync, mkdirSync, openSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { CDP_PORT, COPILOT_URL, PROFILE_DIR, VIEWPORT, findEdge } from './config.mjs';
import { win } from './win.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const endpoint = `http://127.0.0.1:${CDP_PORT}`;

async function cdpAlive() {
  try {
    const res = await fetch(`${endpoint}/json/version`, { signal: AbortSignal.timeout(1500) });
    return res.ok ? await res.json() : null;
  } catch {
    return null;
  }
}

export function edgeArgs(startUrl) {
  return [
    `--user-data-dir=${PROFILE_DIR}`,
    `--remote-debugging-port=${CDP_PORT}`,
    '--force-device-scale-factor=1', // 물리 픽셀 = CSS 픽셀 → 페이지 캡처와 OS 영역 캡처 크기가 같아져요
    '--window-position=0,0',
    `--window-size=${VIEWPORT.w + 16},${VIEWPORT.h + 140}`,
    '--lang=ko-KR',
    '--accept-lang=ko-KR,ko',
    '--no-first-run',
    '--no-default-browser-check',
    '--hide-crash-restore-bubble',
    '--disable-extensions', // 정책으로 깔리는 확장 프로그램의 숨은 페이지가 CDP 연결을 멈추게 해요
    '--disable-features=msEdgeSidebarV2,msEdgeSidebar,EdgeFirstRunExperience,Translate,msShoppingSidebar,CalculateNativeWinOcclusion',
    // 다른 창에 가려져도 렌더링을 멈추지 않게 (멈추면 page.screenshot 이 무한 대기해요)
    '--disable-backgrounding-occluded-windows',
    '--disable-renderer-backgrounding',
    '--disable-background-timer-throttling',
    startUrl,
  ];
}

/** 이미 떠 있는 캡처용 Edge 가 있으면 재사용하고, 없으면 새로 띄웁니다. 사용자가 로그인한 창을 닫지 않게 browser.close() 는 호출하지 마세요(disconnect 만). */
export async function openBrowser({ startUrl = COPILOT_URL } = {}) {
  mkdirSync(PROFILE_DIR, { recursive: true });
  let info = await cdpAlive();
  let launched = false;
  if (!info) {
    const child = spawn(findEdge(), edgeArgs(startUrl), { detached: true, stdio: 'ignore' });
    child.unref();
    launched = true;
    for (let i = 0; i < 60 && !info; i++) {
      await sleep(500);
      info = await cdpAlive();
    }
    if (!info) throw new Error(`Edge 디버그 포트(${CDP_PORT})에 연결하지 못했어요. 같은 프로필의 Edge 가 이미 일반 모드로 열려 있다면 닫고 다시 시도하세요.`);
  }
  const browser = await chromium.connectOverCDP(endpoint);
  const context = browser.contexts()[0];
  const page = (await pickTabPage(browser, context)) ?? (await context.newPage());
  const pid = await browserPid(browser);
  return { browser, context, page, pid, launched, version: info['Browser'] };
}

// 확장 프로그램이 만든 보이지 않는 page 가 섞여 있어요. 실제 브라우저 창에 속한 탭만 고릅니다.
async function pickTabPage(browser, context) {
  const bs = await browser.newBrowserCDPSession();
  try {
    for (const p of context.pages()) {
      if (p.url().startsWith('devtools://') || p.url().startsWith('chrome-extension://')) continue;
      const s = await context.newCDPSession(p);
      try {
        const { targetInfo } = await s.send('Target.getTargetInfo');
        await bs.send('Browser.getWindowForTarget', { targetId: targetInfo.targetId });
        return p;
      } catch {
        // 창이 없는 page — 건너뜀
      } finally {
        await s.detach().catch(() => {});
      }
    }
    return null;
  } finally {
    await bs.detach().catch(() => {});
  }
}

async function browserPid(browser) {
  const session = await browser.newBrowserCDPSession();
  const { processInfo } = await session.send('SystemInfo.getProcessInfo');
  await session.detach().catch(() => {});
  return processInfo.find((p) => p.type === 'browser')?.id ?? null;
}

/** innerWidth/innerHeight 가 정확히 VIEWPORT 가 되고 창이 (0,0)에 오도록 보정합니다. (복구된 창이 엉뚱한 위치에 있으면 OS 대화상자 영역 캡처가 어긋나요) */
export async function calibrateWindow(browser, page) {
  const session = await browser.newBrowserCDPSession();
  const pageSession = await page.context().newCDPSession(page);
  const { windowId } = await session.send('Browser.getWindowForTarget', { targetId: (await pageSession.send('Target.getTargetInfo')).targetInfo.targetId });
  const measure = () => page.evaluate(() => ({ iw: innerWidth, ih: innerHeight, ow: outerWidth, oh: outerHeight, dpr: devicePixelRatio, sx: screenX, sy: screenY }));
  await session.send('Browser.setWindowBounds', { windowId, bounds: { windowState: 'normal' } }); // 최소화/최대화 해제
  await sleep(300);
  let m = await measure();
  for (let i = 0; i < 5 && (m.iw !== VIEWPORT.w || m.ih !== VIEWPORT.h || Math.abs(m.sx) > 2 || Math.abs(m.sy) > 2 || i === 0); i++) {
    await session.send('Browser.setWindowBounds', {
      windowId,
      bounds: { windowState: 'normal', left: 0, top: 0, width: m.ow + (VIEWPORT.w - m.iw), height: m.oh + (VIEWPORT.h - m.ih) },
    });
    await sleep(400);
    m = await measure();
  }
  await session.detach().catch(() => {});
  await pageSession.detach().catch(() => {});
  if (m.iw !== VIEWPORT.w || m.ih !== VIEWPORT.h) throw new Error(`창 크기 보정 실패: inner ${m.iw}x${m.ih} (목표 ${VIEWPORT.w}x${VIEWPORT.h})`);
  if (Math.abs(m.sx) > 2 || Math.abs(m.sy) > 2) throw new Error(`창 위치 보정 실패: screen (${m.sx}, ${m.sy}) — (0, 0) 이어야 해요.`);
  if (m.dpr !== 1) throw new Error(`devicePixelRatio=${m.dpr} — 배율 1 이어야 해요. Edge 를 닫고 도구로 다시 띄워 주세요.`);
  return m;
}

/** 브라우저 콘텐츠 영역(웹 페이지)의 화면 물리 좌표. Edge 는 툴바/탭도 Chrome_RenderWidgetHostHWND 라서, 페이지 뷰포트와 크기가 정확히 같은 것을 고릅니다.
 *  최소화 복구 애니메이션 중에는 위치가 계속 바뀌므로, 화면 안에서 두 번 연속 같은 값이 나올 때까지 기다려요. */
export async function contentRect(pid, { iw, ih } = { iw: VIEWPORT.w, ih: VIEWPORT.h }) {
  const screen = await win('screen', {});
  let prev = null;
  let lastErr = null;
  for (let i = 0; i < 30; i++) {
    const r = await win('render-rect', { pid, w: iw, h: ih });
    if (!r.error && r.render && !r.iconic) {
      const rect = { top: r.top, x: r.render.x, y: r.render.y, w: r.render.w, h: r.render.h };
      const onScreen = rect.x >= 0 && rect.y >= 0 && rect.x + rect.w <= screen.w && rect.y + rect.h <= screen.h;
      if (onScreen && prev && prev.x === rect.x && prev.y === rect.y) return rect;
      prev = onScreen ? rect : null;
      lastErr = `캡처 영역 (${rect.x}, ${rect.y}, ${rect.w}x${rect.h}) 이 화면(${screen.w}x${screen.h}) 안에서 안정되지 않았어요.`;
    } else {
      lastErr = `Edge 콘텐츠 창(${iw}x${ih})을 찾지 못했어요.`;
    }
    await sleep(400);
  }
  throw new Error(lastErr);
}

export async function bringToFront(pid, topmost = true) {
  const r = await win('render-rect', { pid });
  if (r.top) await win('front', { hwnd: r.top.hwnd, topmost });
}

/** 캡처용 Edge 창이 최소화되었거나 (0,0) 이 아닌 곳에 가 있으면(screenshot 멈춤·OS 영역 캡처 어긋남의 원인) 다시 복구합니다. */
export async function ensureVisible(browser, page, pid, { force = false } = {}) {
  const r = await win('render-rect', { pid });
  const moved = r.top && (Math.abs(r.top.x) > 12 || Math.abs(r.top.y) > 12);
  const gone = !r.top || r.iconic || r.top.x <= -30000 || moved || force;
  if (!gone) return false;
  await calibrateWindow(browser, page);
  await bringToFront(pid, true);
  await sleep(900);
  return true;
}

/** 캡처/탐색 중 창이 최소화되면(사용자의 '바탕화면 보기' 등) 주기적으로 되살립니다. 반환값을 호출하면 중단. */
export function startWindowGuard(browser, page, pid, everyMs = 4000) {
  let busy = false;
  const timer = setInterval(async () => {
    if (busy) return;
    busy = true;
    try {
      await ensureVisible(browser, page, pid);
    } catch {
      // 다음 주기에 다시 시도
    } finally {
      busy = false;
    }
  }, everyMs);
  timer.unref?.();
  return () => clearInterval(timer);
}

/** 캡처용 Edge 를 정상 종료하고 프로필 잠금이 풀릴 때까지 기다립니다. (Playwright 연결 없이 raw CDP 로 Browser.close) */
export async function closeBrowser() {
  const info = await cdpAlive();
  if (!info) return false;
  await new Promise((resolve) => {
    const ws = new WebSocket(info.webSocketDebuggerUrl);
    const done = () => resolve();
    ws.onopen = () => ws.send(JSON.stringify({ id: 1, method: 'Browser.close' }));
    ws.onclose = done;
    ws.onerror = done;
    setTimeout(done, 8000);
  });
  const lock = join(PROFILE_DIR, 'lockfile');
  for (let i = 0; i < 120; i++) {
    try {
      if (!existsSync(lock)) break;
      closeSync(openSync(lock, 'r+')); // 아직 Edge 가 잡고 있으면 EBUSY/EPERM
      break;
    } catch {
      await sleep(500);
    }
  }
  return true;
}
