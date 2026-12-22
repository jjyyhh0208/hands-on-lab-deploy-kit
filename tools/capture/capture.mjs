#!/usr/bin/env node
// 캡처 CLI.  사용법은 README.md 참고.
//   node capture.mjs login                 로그인용 Edge 창 열기 (사용자가 직접 로그인)
//   node capture.mjs status                현재 탭 URL/제목 출력
//   node capture.mjs shot [이름]           현재 화면을 out/explore/<이름>.png 로 저장 (탐색용)
//   node capture.mjs calibrate             창 크기·OS 대화상자 캡처 검증 (중립 임시 폴더 사용)
//   node capture.mjs run <lab> [--section 1-1,1-3]   scripts/<lab>.mjs 의 섹션 캡처
//   node capture.mjs finalize <lab>        out/ 조각 → labs/<lab>/lab.json + shots/ (최적화)
//   node capture.mjs privacy --names "이름1,이름2" [--selectors "css1,css2"]   가릴 이름/선택자 저장
//   node capture.mjs close                 캡처용 Edge 종료
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { bringToFront, calibrateWindow, closeBrowser, ensureVisible, openBrowser, startWindowGuard } from './lib/browser.mjs';
import { assembleLab } from './lib/build.mjs';
import { COPILOT_URL, OUT_DIR, PROFILE_DIR, VIEWPORT } from './lib/config.mjs';
import { applyPrivacy, loadPrivacy, settle } from './lib/privacy.mjs';
import { Recorder } from './lib/recorder.mjs';

const [, , cmd, ...rest] = process.argv;
const flag = (name, fallback) => {
  const i = rest.indexOf(`--${name}`);
  return i >= 0 ? rest[i + 1] : fallback;
};
const positional = rest.filter((a, i) => !a.startsWith('--') && !(i > 0 && rest[i - 1].startsWith('--')));

async function connect(opts) {
  const b = await openBrowser(opts);
  const metrics = await calibrateWindow(b.browser, b.page);
  return { ...b, metrics };
}

switch (cmd) {
  case 'login': {
    const b = await connect({ startUrl: COPILOT_URL });
    if (b.launched || !/m365|office|microsoft/.test(b.page.url())) await b.page.goto(COPILOT_URL, { waitUntil: 'domcontentloaded' }).catch(() => {});
    await bringToFront(b.pid, false).catch(() => {});
    console.log('Edge 창이 열렸어요. 이 창에서 직접 로그인하세요. (계정/비밀번호/MFA 는 사용자가 입력 — 이 도구는 자격증명을 다루지 않아요)');
    console.log(`프로필: ${PROFILE_DIR}  (레포 밖, 커밋 금지)`);
    console.log(`현재 주소: ${b.page.url()}`);
    process.exit(0);
    break;
  }
  case 'status': {
    const { context } = await openBrowser({});
    for (const p of context.pages()) console.log(p.url(), '|', await p.title().catch(() => ''));
    process.exit(0);
    break;
  }
  case 'shot': {
    const b = await connect({});
    mkdirSync(join(OUT_DIR, 'explore'), { recursive: true });
    const name = positional[0] ?? `shot-${Date.now()}`;
    await applyPrivacy(b.page);
    await settle(b.page);
    const file = join(OUT_DIR, 'explore', `${name}.png`);
    await b.page.screenshot({ path: file, animations: 'disabled', caret: 'hide', scale: 'css' });
    console.log(file);
    process.exit(0);
    break;
  }
  case 'x': {
    // 탐색용: node capture.mjs x <파일.mjs> — 파일은 `export default async ({ page, shot, aria, sleep }) => {...}`
    const file = positional[0];
    const mod = await import(new URL(`file:///${join(process.cwd(), file).replace(/\\/g, '/')}`));
    const b = await openBrowser({});
    await ensureVisible(b.browser, b.page, b.pid);
    const stopGuard = startWindowGuard(b.browser, b.page, b.pid);
    const ctx = {
      page: b.page,
      context: b.context,
      sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
      shot: async (name) => {
        mkdirSync(join(OUT_DIR, 'explore'), { recursive: true });
        await ensureVisible(b.browser, b.page, b.pid);
        await applyPrivacy(b.page);
        const f = join(OUT_DIR, 'explore', `${name}.png`);
        await b.page.screenshot({ path: f, animations: 'disabled', caret: 'hide', scale: 'css', timeout: 20000 });
        console.log('shot:', f);
      },
      aria: async (sel = 'body') => console.log(await b.page.locator(sel).first().ariaSnapshot()),
    };
    await mod.default(ctx);
    stopGuard();
    process.exit(0);
    break;
  }
  case 'privacy': {
    const cur = loadPrivacy();
    const names = (flag('names', '') || '').split(',').map((s) => s.trim()).filter(Boolean);
    const selectors = (flag('selectors', '') || '').split('|').map((s) => s.trim()).filter(Boolean);
    const next = { ...cur, names: [...new Set([...cur.names, ...names])], selectors: [...new Set([...cur.selectors, ...selectors])] };
    mkdirSync(OUT_DIR, { recursive: true });
    writeFileSync(join(OUT_DIR, 'privacy.json'), JSON.stringify(next, null, 2), 'utf8');
    console.log(`저장: out/privacy.json (이름 ${next.names.length}개, 선택자 ${next.selectors.length}개)`);
    break;
  }
  case 'calibrate': {
    const { runCalibration } = await import('./scripts/calibrate.mjs');
    const b = await connect({ startUrl: 'about:blank' });
    const stopGuard = startWindowGuard(b.browser, b.page, b.pid);
    try {
      await runCalibration(b);
    } finally {
      stopGuard();
    }
    process.exit(process.exitCode ?? 0);
    break;
  }
  case 'run': {
    const lab = positional[0];
    if (!lab) throw new Error('사용법: node capture.mjs run <lab> [--section 1-1,1-2]');
    const mod = await import(`./scripts/${lab}.mjs`);
    const wanted = flag('section', '')?.split(',').filter(Boolean);
    const b = await connect({});
    const rec = new Recorder({ labId: lab, browser: b.browser, page: b.page, pid: b.pid, windowMetrics: b.metrics });
    rec.resume = rest.includes('--resume');
    const redo = flag('redo', '');
    if (redo) {
      const [from, to = from] = redo.split('..');
      rec.redo = { from, to };
    }
    await rec.lockWindow();
    const stopGuard = startWindowGuard(b.browser, b.page, b.pid);
    mod.writeLabMeta?.(rec);
    try {
      for (const [id, fn] of Object.entries(mod.sections)) {
        if (wanted?.length && !wanted.includes(id)) continue;
        console.log(`\n▶ 섹션 ${id}`);
        try {
          await fn(rec);
        } catch (e) {
          if (e?.name !== 'StopCapture') throw e;
        }
        rec.endSection();
      }
    } finally {
      stopGuard();
      await rec.unlockWindow();
    }
    process.exit(0);
    break;
  }
  case 'finalize': {
    const lab = positional[0];
    const only = (flag('only', '') || '').split(',').filter(Boolean);
    const mod = await import(`./scripts/${lab}.mjs`).catch(() => ({}));
    mod.refreshMetaOnFinalize && mod.writeLabMeta?.(); // 옵트인: 제목·부제·메모 문구도 스크립트가 원본이라 화면을 다시 찍지 않고 반영해요(캡처일은 meta.json 의 값을 유지)
    const res = await assembleLab(lab, { colours: Number(flag('colours', 256)), only: only.length ? only : null, intros: mod.sectionIntros ?? null, texts: mod.stepTexts ?? null });
    console.log(`labs/${lab}: 섹션 ${res.sections} · 이미지 ${res.frames}장 · ${res.megabytes.toFixed(1)} MB${res.synthesized.length ? ` · 합성(편집) 프레임 ${res.synthesized.length}장: ${res.synthesized.map((s) => s.img).join(', ')}` : ''}`);
    break;
  }
  case 'close': {
    console.log((await closeBrowser()) ? '캡처용 Edge 를 종료했어요.' : '실행 중인 캡처용 Edge 가 없어요.');
    break;
  }
  default:
    console.log('사용법: node capture.mjs <login|status|shot|privacy|calibrate|run|finalize|close>  — 자세한 내용은 README.md');
    process.exit(cmd ? 1 : 0);
}
