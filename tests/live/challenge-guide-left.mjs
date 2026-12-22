// 클릭스루 플레이어의 "안내는 왼쪽, 캡처 화면은 오른쪽" 레이아웃(assets/player README "레이아웃")을 라이브 사이트에서 로그인 없이 점검하는 시험.
//   node tests/live/challenge-guide-left.mjs https://<사이트> [--lab ch-workspace-doc] [--out dir]        로컬 리허설: npm run serve -- --port 8213 → http://127.0.0.1:8213
// 같은 플레이어가 "혼자 해보기" 주소(/lab/?lab=<id>)로도 열려요. 클래스 화면은 사이트가 닫아 두어서 **브라우저 안에서만** config.js 의 classMode 를 true 로 바꿔 열어요
// (서버 호출 · 로그인 없음, 운영 데이터에 아무것도 쓰지 않아요). 전체 완주는 tests/live/challenge-solo.mjs 가 하고, 이 시험은 레이아웃만 봐요:
//   PC 1440x900 · 1024x768 × 라이트/다크, 대표 화면(처음 · 입력 · 가운데 · 마지막 결과 스텝)마다
//   ① 안내(.pl-guide)의 오른쪽 ≤ 캡처 칸(.pl-stagecol)의 왼쪽 (안내가 왼쪽 · 화면이 오른쪽, 겹침 없음) ② DOM 순서가 안내 → 화면 ③ 안내 접기 토글이 브라우저 바 왼쪽 끝(점 세 개 다음, URL · 도구 앞)
//   ④ measureLayout(가로 넘침 · 새 세로 스크롤 · 안내 밖으로 삐져나옴 · 핫스팟 가림 등) 문제 0
//   ⑤ Tab 순서: 상단바 → 안내 → 브라우저 바 → 핫스팟 ⑥ 접기/펼치기: 접으면 안내가 사라지고 캡처 칸이 같거나 넓어지고, 새로고침 뒤에도 기억 · 펼치면 안내가 다시 왼쪽(캡처 폭은 접기 전과 같아요) · 라벨 · aria-expanded · 포커스 유지
//   ⑦ 힌트 · 복사(클립보드) · 액션 팝업(+설명 다시 보기) · 전체 화면에서도 안내가 왼쪽이고 넘침이 없어요
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { launchBrowser } from '../e2e/lib/env.mjs';
import { measureLayout, measurePopup, openPopupAt, openSoloAt, popupTargets } from '../e2e/lib/layoutcheck.mjs';
import { ROOT } from '../e2e/lib/site.mjs';
import { flatActions, sleep } from '../e2e/lib/ui.mjs';

const args = process.argv.slice(2);
const value = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback);
const BASE = args.find((a) => /^https:\/\/|^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?/.test(a))?.replace(/\/+$/, '');
if (!BASE) {
  console.error('사용법: node tests/live/challenge-guide-left.mjs https://<사이트> [--lab <챌린지 id>] [--out dir]');
  process.exit(2);
}
const LAB_ID = value('--lab', 'ch-workspace-doc');
const OUT = value('--out', join(ROOT, '.tmp', 'challenge-guide-left'));
mkdirSync(OUT, { recursive: true });
const url = (path = '') => new URL(path, `${BASE}/`).href;

let failures = 0;
const check = (ok, message) => {
  if (!ok) failures++;
  console.log(`${ok ? '✔' : '✖'} ${message}`);
};

const lab = await (await fetch(url(`labs/${LAB_ID}/lab.json`))).json();
const flat = flatActions(lab);
console.log(`── ${LAB_ID}: 액션 ${flat.length}개, 폭 1440 · 1024 × 라이트/다크 레이아웃 (안내 왼쪽 · 화면 오른쪽)`);

const browser = await launchBrowser();
const watched = [];
async function open(width, height, scheme) {
  const context = await browser.newContext({ viewport: { width, height }, colorScheme: scheme, deviceScaleFactor: 1, permissions: ['clipboard-read', 'clipboard-write'] });
  await context.route('https://cdn.jsdelivr.net/**', (route) => route.fulfill({ status: 200, contentType: 'text/css', body: '' }));
  await context.route('**/assets/js/shared/config.js', async (route) => {
    const res = await route.fetch();
    const body = (await res.text()).replace(/features:\s*\{\s*classMode:\s*false\s*\}/, 'features: { classMode: true }');
    await route.fulfill({ response: res, body });
  });
  context.setDefaultTimeout(45000);
  const page = await context.newPage();
  page.on('pageerror', (e) => watched.push(`pageerror: ${e.message}`));
  page.on('console', (m) => m.type() === 'error' && !/Failed to load resource/.test(m.text()) && watched.push(`console: ${m.text()}`));
  page.on('response', (r) => r.status() >= 400 && !/jsdelivr/.test(r.url()) && watched.push(`HTTP ${r.status()} ${r.request().method()} ${r.url()}`));
  return { context, page };
}
const settle = async (page) => {
  await page.locator('.pl [data-pl="viewport"], .pl [data-pl="scroll-win"]').first().waitFor({ timeout: 30000 });
  await page.waitForFunction(() => [...document.images].every((img) => img.complete), undefined, { timeout: 30000 }).catch(() => {});
  await sleep(350);
};

/** Runs in the page: where the guide, the screen column and the toggle sit. */
function geometry() {
  const r = (el) => el?.getBoundingClientRect();
  const guide = document.querySelector('.pl-guide');
  const col = document.querySelector('.pl-stagecol');
  const frame = document.querySelector('.pl-browser');
  const bar = document.querySelector('.hl-browser__bar');
  const dots = bar?.querySelector('.hl-browser__dots');
  const toggle = document.querySelector('[data-tool="guide"]');
  const tools = document.querySelector('[data-pl="tools"]');
  const urlEl = bar?.querySelector('.hl-browser__url');
  const g = r(guide);
  const c = r(col);
  const f = r(frame);
  const t = r(toggle);
  const out = {
    guideShown: Boolean(guide) && getComputedStyle(guide).display !== 'none' && g.width > 0,
    guideRight: g && Math.round(g.right * 10) / 10,
    guideLeft: g && Math.round(g.left * 10) / 10,
    colLeft: c && Math.round(c.left * 10) / 10,
    frameLeft: f && Math.round(f.left * 10) / 10,
    frameW: f && Math.round(f.width * 10) / 10,
    guideFirstInDom: Boolean(guide && col && guide.compareDocumentPosition(col) & Node.DOCUMENT_POSITION_FOLLOWING),
    toggleInBar: Boolean(toggle && bar?.contains(toggle)),
    toggleAfterDots: Boolean(t && dots && t.left >= r(dots).right - 1),
    toggleBeforeUrlAndTools: Boolean(t && tools && t.right <= r(tools).left + 1) && (!urlEl || getComputedStyle(urlEl).display === 'none' || t.right <= r(urlEl).left + 1),
    toggleLeft: t && Math.round(t.left),
    expanded: toggle?.getAttribute('aria-expanded'),
    label: toggle?.getAttribute('aria-label'),
    dataGuide: document.querySelector('.pl')?.dataset.guide,
    overflowX: document.documentElement.scrollWidth - innerWidth,
  };
  return out;
}

/** Tab through the page from its start: the regions in the order they are reached. */
async function tabOrder(page) {
  await page.evaluate(() => document.activeElement?.blur?.());
  await page.mouse.click(2, 2).catch(() => {});
  await page.evaluate(() => {
    document.activeElement?.blur?.();
    window.scrollTo(0, 0);
  });
  const seen = [];
  for (let i = 0; i < 45; i++) {
    await page.keyboard.press('Tab');
    const region = await page.evaluate(() => {
      const a = document.activeElement;
      if (!a || a === document.body) return 'body';
      if (a.closest('.hl-topbar')) return 'topbar';
      if (a.closest('.pl-guide')) return 'guide';
      if (a.closest('.hl-browser__bar')) return 'bar';
      if (a.closest('[data-pl="hotspot"]') || a.matches('[data-pl="hotspot"]')) return 'hotspot';
      if (a.closest('[data-pl="stage"]')) return 'stage';
      return 'other';
    });
    if (seen[seen.length - 1] !== region) seen.push(region);
    if (region === 'hotspot') break;
  }
  return seen;
}

const targets = (() => {
  const pick = new Map();
  const add = (g, why) => g >= 0 && g < flat.length && !pick.has(g) && pick.set(g, why);
  add(0, '처음');
  const firstInput = flat.findIndex((f) => f.action.kind === 'input');
  add(firstInput, '입력');
  add(Math.floor(flat.length / 2), '가운데');
  add(flat.length - 1, '마지막 결과 스텝');
  return [...pick.entries()].map(([g, why]) => ({ g, why })).sort((a, b) => a.g - b.g);
})();

let hintDone = false;
let copyDone = false;
for (const scheme of ['light', 'dark']) {
  for (const [w, h] of [[1440, 900], [1024, 768]]) {
    const tag = `${w}x${h} ${scheme}`;
    const { context, page } = await open(w, h, scheme);
    const bad = [];
    const rows = [];
    for (const t of targets) {
      await openSoloAt(page, BASE, LAB_ID, lab, flat, t.g);
      await settle(page);
      const geo = await page.evaluate(geometry);
      const { problems, info } = await page.evaluate(measureLayout);
      const where = `#${t.g} ${flat[t.g].stepId} (${t.why})`;
      if (!geo.guideShown) bad.push(`${where}: 안내가 안 보여요`);
      else if (!(geo.guideRight <= geo.colLeft + 0.5)) bad.push(`${where}: 안내 오른쪽 ${geo.guideRight} > 캡처 칸 왼쪽 ${geo.colLeft}`);
      if (!geo.guideFirstInDom) bad.push(`${where}: DOM 순서가 안내 → 화면이 아니에요`);
      if (!(geo.toggleInBar && geo.toggleAfterDots && geo.toggleBeforeUrlAndTools)) bad.push(`${where}: 안내 토글이 브라우저 바 왼쪽 끝이 아니에요 (바 안 ${geo.toggleInBar}, 점 다음 ${geo.toggleAfterDots}, URL · 도구 앞 ${geo.toggleBeforeUrlAndTools})`);
      if (geo.overflowX > 0) bad.push(`${where}: 가로 넘침 ${geo.overflowX}px`);
      for (const p of problems) bad.push(`${where}: ${p}`);
      rows.push(`${t.why}: 안내 ${geo.guideLeft}~${geo.guideRight} · 화면 칸 ${geo.colLeft}~ (폭 ${geo.frameW})`);

      // 힌트 · 복사: 처음 나오는 화면에서 한 번씩
      if (!hintDone && (await page.locator('.pl-guide [data-act="hint"]:visible').count())) {
        const btn = page.locator('.pl-guide [data-act="hint"]:visible').first();
        const before = await btn.getAttribute('aria-expanded');
        await btn.click();
        await sleep(200);
        const after = await page.locator('.pl-guide [data-act="hint"]:visible').first().getAttribute('aria-expanded');
        const lay = await page.evaluate(measureLayout);
        const geo2 = await page.evaluate(geometry);
        await page.locator('.pl-guide [data-act="hint"]:visible').first().click();
        check(before === 'false' && after === 'true' && lay.problems.length === 0 && geo2.guideRight <= geo2.colLeft + 0.5, `힌트 ${tag} ${where}: 보기 → aria-expanded ${before}→${after} · 레이아웃 문제 ${lay.problems.length} · 안내 왼쪽 유지 ${geo2.guideRight <= geo2.colLeft + 0.5}`);
        hintDone = true;
      }
      if (!copyDone && (await page.locator('.pl-guide [data-pl="copyblock"] [data-act="copy"]:visible').count())) {
        const btn = page.locator('.pl-guide [data-pl="copyblock"] [data-act="copy"]:visible').first();
        const want = await btn.getAttribute('data-copy');
        await btn.click();
        await sleep(250);
        const clip = await page.evaluate(() => navigator.clipboard.readText()).catch(() => null);
        const label = (await btn.innerText()).trim();
        check(clip === want, `복사 ${tag} ${where}: 클립보드 = 복사 블록 글(${(want ?? '').length}자) ${clip === want} · 버튼 글 "${label}"`);
        copyDone = true;
      }

      if (w === 1440 && scheme === 'light' && t.why === '가운데') await page.screenshot({ path: join(OUT, `${LAB_ID}-${w}-${scheme}-mid.png`) });
    }
    check(bad.length === 0, `레이아웃 ${tag}: 대표 화면 ${targets.length}개 (${rows[0]} …) 안내 왼쪽 · 겹침 0 · DOM 순서 · 토글 위치 · measureLayout 문제 0${bad.length ? ` — ${bad.length}건: ${bad.slice(0, 3).join(' | ')}` : ''}`);

    // Tab 순서 + 접기/펼치기 + 전체 화면 + 팝업: 1440 라이트 / 1024 다크에서 한 번씩
    if ((w === 1440 && scheme === 'light') || (w === 1024 && scheme === 'dark')) {
      const mid = targets.find((t) => t.why === '가운데')?.g ?? 0;
      await openSoloAt(page, BASE, LAB_ID, lab, flat, 0);
      await settle(page);
      const order = await tabOrder(page);
      const ix = (name) => order.indexOf(name);
      const orderOk = ix('guide') >= 0 && ix('bar') > ix('guide') && (ix('hotspot') === -1 || ix('hotspot') > ix('bar')) && (ix('topbar') === -1 || ix('topbar') < ix('guide'));
      check(orderOk, `Tab 순서 ${tag}: ${order.join(' → ')} (상단바 → 안내 → 브라우저 바 → 핫스팟)`);

      await openSoloAt(page, BASE, LAB_ID, lab, flat, mid);
      await settle(page);
      const open0 = await page.evaluate(geometry);
      await page.locator('[data-tool="guide"]').click();
      await sleep(300);
      const folded = await page.evaluate(geometry);
      const focusKept = await page.evaluate(() => document.activeElement?.matches?.('[data-tool="guide"]') ?? false);
      const foldLay = await page.evaluate(measureLayout);
      check(folded.dataGuide === 'min' && !folded.guideShown && folded.expanded === 'false' && folded.label === '안내 펼치기' && folded.frameW >= open0.frameW - 0.5 && folded.overflowX <= 0 && focusKept && foldLay.problems.length === 0,
        `접기 ${tag}: data-guide ${folded.dataGuide} · 안내 숨김 ${!folded.guideShown} · 라벨 "${folded.label}" · aria-expanded ${folded.expanded} · 캡처 폭 ${open0.frameW} → ${folded.frameW} · 포커스 유지 ${focusKept} · 레이아웃 문제 ${foldLay.problems.length}${foldLay.problems.length ? ' ' + foldLay.problems[0] : ''}`);
      await openSoloAt(page, BASE, LAB_ID, lab, flat, mid);
      await settle(page);
      const kept = await page.evaluate(geometry);
      await page.locator('[data-tool="guide"]').click();
      await sleep(300);
      const reopened = await page.evaluate(geometry);
      const reLay = await page.evaluate(measureLayout);
      check(kept.dataGuide === 'min' && reopened.dataGuide === 'open' && reopened.guideShown && reopened.guideRight <= reopened.colLeft + 0.5 && Math.abs(reopened.frameW - open0.frameW) <= 0.5 && reopened.expanded === 'true' && reopened.label === '안내 접기' && reLay.problems.length === 0,
        `펼치기 ${tag}: 새로고침 뒤 접힘 유지 ${kept.dataGuide === 'min'} → 펼침 ${reopened.dataGuide} · 안내 왼쪽 ${reopened.guideRight <= reopened.colLeft + 0.5} · 캡처 폭 ${reopened.frameW} (처음 ${open0.frameW}) · 라벨 "${reopened.label}" · 레이아웃 문제 ${reLay.problems.length}`);

      const fullBtn = page.locator('[data-tool="full"]');
      if (await fullBtn.count()) {
        await fullBtn.click();
        const fs = await page.waitForFunction(() => document.documentElement.classList.contains('pl-fs') || Boolean(document.fullscreenElement), undefined, { timeout: 5000 }).then(() => true).catch(() => false);
        if (fs) {
          await sleep(400);
          const g = await page.evaluate(geometry);
          const lay = await page.evaluate(measureLayout);
          check(g.guideShown && g.guideRight <= g.colLeft + 0.5 && g.overflowX <= 0 && lay.problems.length === 0, `전체 화면 ${tag}: 안내 왼쪽 ${g.guideRight <= g.colLeft + 0.5} · 오버플로 ${g.overflowX} · 레이아웃 문제 ${lay.problems.length}${lay.problems.length ? ' ' + lay.problems[0] : ''}`);
          await page.locator('[data-tool="full"]').click();
          await sleep(300);
        } else console.log(`  (전체 화면 ${tag}: 이 브라우저 환경에서는 전체 화면이 안 열려서 건너뛰었어요)`);
      } else console.log(`  (전체 화면 ${tag}: 버튼이 없어요 — fullscreenEnabled 가 아닌 환경)`);

      const pops = popupTargets(flat);
      // "설명 다시 보기" 는 같은 스텝에 다음 액션이 남아 있을 때만 가이드에 있어요(스텝의 마지막 액션이면 다음 스텝으로 넘어가며 사라지는 게 기존 동작이에요)
      const withReplay = pops.find((p) => flat[p.g + 1]?.stepId === flat[p.g]?.stepId);
      const pop = withReplay ?? pops[0];
      if (pop) {
        await openPopupAt(page, BASE, LAB_ID, lab, flat, pop);
        const problems = await page.evaluate(measurePopup);
        const list = Array.isArray(problems) ? problems : problems?.problems ?? [];
        await page.locator('[data-popup="ok"]').click();
        await page.locator('[data-pl="popup"]').waitFor({ state: 'hidden' }).catch(() => {});
        await sleep(300);
        const replay = await page.locator('[data-pl="guide"] [data-act="popup"], .pl-tool--popup').count();
        const geoAfter = await page.evaluate(geometry);
        const leftOk = geoAfter.guideRight <= geoAfter.colLeft + 0.5;
        check(list.length === 0 && (!withReplay || replay > 0) && leftOk, `팝업 ${tag} ${pop.label}: 카드 · 확인 버튼 문제 ${list.length}${list.length ? ' ' + list[0] : ''} · 닫은 뒤 "설명 다시 보기" ${replay}개${withReplay ? ' (있어야 해요)' : ' (이 팝업은 스텝의 마지막 액션이라 없는 게 맞아요)'} · 안내 왼쪽 ${leftOk}`);
      } else console.log(`  (팝업 ${tag}: 이 랩에는 직접 띄울 수 있는 액션 팝업이 없어요)`);
    }
    await context.close();
  }
}
await browser.close();
check(watched.length === 0, `콘솔 오류 · 요청 실패 0건 ${watched.length ? ' — ' + watched.slice(0, 3).join(' | ') : ''}`);
console.log(failures === 0 ? '✔ 모두 통과' : `✖ 실패 ${failures}건`);
process.exit(failures ? 1 : 0);
