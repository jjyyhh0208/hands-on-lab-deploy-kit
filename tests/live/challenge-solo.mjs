// 챌린지 랩 한 개를 라이브 사이트에서 "처음부터 끝까지" 진행하는 시험 — 사용자 로그인 없이.
//   node tests/live/challenge-solo.mjs https://<사이트> [--lab ch-copilot-studio-agent] [--out dir] [--pc]   (--pc: 폭 점검을 PC 폭 1920/1440/1280/1024 로만)
// 챌린지 플레이어는 로그인이 있어야 열리지만(챌린지 모드), 같은 플레이어가 "혼자 해보기" 주소(/lab/?lab=<id>)로도 열려요. 이 주소는 클래스(핸즈온)
// 화면이라 사이트가 닫아 두었으므로(features.classMode=false), **브라우저 안에서만** config.js 응답의 classMode 를 true 로 바꿔서 열어요
// (서버·배포본은 그대로, 라이브의 JS/CSS/lab.json/캡처를 그대로 씀). 진행은 localStorage 에만 저장되고 서버 호출이 없어요.
// 하는 일: ① 전 액션(클릭 · 입력 · 스크롤)을 한 번도 틀리지 않고 끝까지 ② 스텝마다 오버플로 점검 ③ 대표 화면을 폭 4종 × 라이트/다크로 점검
//        ④ 콘솔 오류/요청 실패 0건 ⑤ 모든 캡처 이미지 200.
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { launchBrowser } from '../e2e/lib/env.mjs';
import { measurePopup, openPopupAt, openSoloAt, popupTargets } from '../e2e/lib/layoutcheck.mjs';
import { freeze, measureOverflow, resize } from '../e2e/lib/overflow.mjs';
import { ROOT } from '../e2e/lib/site.mjs';
import { counters, dataset, flatActions, passIntro, playAction, sleep, waitPhase } from '../e2e/lib/ui.mjs';

const args = process.argv.slice(2);
const value = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback);
const BASE = args.find((a) => /^https:\/\//.test(a))?.replace(/\/+$/, '');
if (!BASE) {
  console.error('사용법: node tests/live/challenge-solo.mjs https://<사이트> [--lab <챌린지 id>] [--out dir]');
  process.exit(2);
}
const LAB_ID = value('--lab', 'ch-copilot-studio-agent');
const PC_ONLY = args.includes('--pc'); // PC 폭(1920/1440/1280/1024)만: 폰·태블릿 폭 점검을 빼요
const OUT = value('--out', join(ROOT, '.tmp', 'challenge-solo'));
mkdirSync(OUT, { recursive: true });
const url = (path = '') => new URL(path, `${BASE}/`).href;

const problems = [];
let total = 0;
const check = (ok, message) => {
  total++;
  if (!ok) problems.push(message);
  console.log(`${ok ? '✔' : '✖'} ${message}`);
};

const manifest = await (await fetch(url('labs/index.json'))).json();
const entry = manifest.labs.find((l) => l.id === LAB_ID);
check(Boolean(entry) && entry.kind === 'challenge' && entry.status === 'published' && entry.points > 0, `매니페스트: ${LAB_ID} = 게시된 챌린지, ${entry?.points}점, 스텝 ${entry?.totals?.steps} · 액션 ${entry?.totals?.actions}`);
check(manifest.labs.filter((l) => l.kind !== 'challenge' && l.status === 'published').every((l) => l.id !== LAB_ID), '클래스 랩 목록(게시)에 섞이지 않아요');
const labRes = await fetch(url(`labs/${LAB_ID}/lab.json`));
const lab = await labRes.json();
check(labRes.status === 200 && /json/.test(labRes.headers.get('content-type') ?? '') && /no-cache/.test(labRes.headers.get('cache-control') ?? ''), `lab.json 200 ${labRes.headers.get('content-type')} / ${labRes.headers.get('cache-control')}`);
const flat = flatActions(lab);
check(flat.length === entry.totals.actions, `lab.json 액션 ${flat.length}개 = 매니페스트 ${entry.totals.actions}개`);
const kinds = flat.reduce((m, f) => ({ ...m, [f.action.kind]: (m[f.action.kind] ?? 0) + 1 }), {});
console.log(`   액션 종류: ${JSON.stringify(kinds)}`);

// 캡처 이미지 전부 200 image/png
const images = new Set();
for (const f of flat) {
  images.add(f.action.img);
  if (f.action.wait?.img) images.add(f.action.wait.img);
  if (f.action.choices?.selectedImg) images.add(f.action.choices.selectedImg);
  if (f.action.scroll?.img) images.add(f.action.scroll.img);
}
if (lab.thumbnail) images.add(lab.thumbnail);
let bad = 0;
let cache = '';
for (const img of [...images].filter(Boolean)) {
  const res = await fetch(url(`labs/${LAB_ID}/${img}`));
  cache = res.headers.get('cache-control') ?? '';
  if (res.status !== 200 || !/image\/png/.test(res.headers.get('content-type') ?? '')) {
    bad++;
    console.log(`   ✖ ${img} → ${res.status} ${res.headers.get('content-type')}`);
  }
}
check(bad === 0, `캡처 이미지 ${images.size}장 모두 200 image/png (이상 ${bad}장, shots Cache-Control: ${cache})`);

const browser = await launchBrowser();
const watched = [];
async function open(width = 1440, height = 900, scheme = 'light') {
  const context = await browser.newContext({ viewport: { width, height }, colorScheme: scheme, deviceScaleFactor: 1 });
  await context.route('https://cdn.jsdelivr.net/**', (route) => route.fulfill({ status: 200, contentType: 'text/css', body: '' }));
  // 이 브라우저에서만 클래스(혼자 해보기) 주소를 열어요: config.js 응답의 features.classMode 를 true 로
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
  page.on('requestfailed', (r) => !/jsdelivr/.test(r.url()) && r.failure()?.errorText !== 'net::ERR_ABORTED' && watched.push(`requestfailed ${r.method()} ${r.url()} ${r.failure()?.errorText}`));
  return { context, page };
}

/* ───── ① 처음부터 끝까지 (1440×900 라이트) + ② 스텝마다 오버플로 ───── */
console.log(`\n── 1. ${LAB_ID}: ${flat.length}개 액션을 처음부터 끝까지 (클릭 · 입력 · 스크롤)`);
{
  const { context, page } = await open();
  await page.goto(url(`lab/?lab=${LAB_ID}`), { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => ['intro', 'play'].includes(document.querySelector('.pl')?.dataset.phase), undefined, { timeout: 45000 });
  const start = await dataset(page);
  check(start.mode === 'solo' && Number(start.total) === flat.length, `혼자 해보기 플레이어가 열렸어요 (mode ${start.mode}, 총 ${start.total}개)`);
  await freeze(page);
  const overflowAt = [];
  const stuck = [];
  let seenStep = '';
  for (let g = 0; g < flat.length; g++) {
    const f = flat[g];
    try {
      // 사람처럼: 답변 생성 대기 화면(wait 프레임, 잠금+진행 중)이 끝나서 스크롤 창이 뜰 때까지 기다린 뒤에 스크롤해요
      if (f.action.kind === 'scroll') {
        await page.waitForFunction(() => {
          const view = document.querySelector('.pl [data-pl="viewport"]');
          return document.querySelector('.pl [data-pl="scroller"]') && view && !view.classList.contains('is-locked') && !view.classList.contains('is-busy');
        }, undefined, { timeout: 40000 });
        await sleep(300);
      }
      // 입력 액션은 같은 스텝의 "복사" 블록 문구가 기대값과 같아야 사람이 복사해 붙여 넣어서 통과할 수 있어요: lab.json 대조 + 화면에 실제로 그려졌는지
      if (f.action.kind === 'input' && typeof f.action.value === 'string') {
        const step = lab.sections.flatMap((s) => s.steps).find((s) => s.id === f.stepId);
        const copies = (step?.body ?? []).filter((b) => b.t === 'copy').map((b) => String(b.text));
        const matches = f.action.match === 'contains' ? copies.some((c) => c.includes(f.action.value) || f.action.value.includes(c)) : copies.some((c) => c.trim() === f.action.value.trim());
        // 섹션 소개 화면(첫 스텝이 입력인 랩)에서는 안내문이 아직 안 그려져 있어서, playAction 이 하는 것과 같이 소개를 먼저 넘겨요
        if (await passIntro(page)) await waitPhase(page, 'play');
        // 직전 액션에 AI 답변 대기 화면(wait)이 있으면 그 시간이 끝나야 이 스텝 글이 그려져요: 사람처럼 뜰 때까지 기다리고, 끝내 안 뜨면 실패로 봐요
        const snippets = copies.map((c) => c.replace(/\s+/g, ' ').trim().slice(0, 40));
        const normalized = async () => (await page.locator('.pl').first().innerText()).replace(/\s+/g, ' ');
        await page.waitForFunction((list) => { const shown = (document.querySelector('.pl')?.innerText ?? '').replace(/\s+/g, ' '); return list.length > 0 && list.every((s) => shown.includes(s)); }, snippets, { timeout: 40000 }).catch(() => {});
        const shown = await normalized();
        const rendered = copies.length > 0 && snippets.every((s) => shown.includes(s));
        check(matches && rendered, `액션 #${g} 입력 "${f.action.value.slice(0, 30)}" — 같은 스텝(${f.stepId})의 복사 블록 ${copies.length}개가 기대값과 일치하고 화면에 그려져요${matches && rendered ? '' : ` — 복사 블록: ${JSON.stringify(copies).slice(0, 80)}, 일치 ${matches}, 렌더 ${rendered}`}`);
      }
      await playAction(page, lab, g);
      // 액션 직후 팝업은 (대기 화면이 있으면 그 뒤에) 뜨고, 닫기 전에는 아무것도 누를 수 없어요: 사람처럼 뜰 때까지 기다렸다가 내용을 확인하고 닫아요
      if (f.action.popup) {
        const popup = page.locator('[data-pl="popup"]');
        await popup.waitFor({ state: 'visible', timeout: 40000 });
        await sleep(700);
        const title = (await popup.locator('.pl-popup__title').innerText()).trim();
        const problemsNow = [...(await page.evaluate(measurePopup)), ...(await page.evaluate(measureOverflow)).violations.map((v) => `[${v.kind}] ${v.what} — ${v.detail}`)];
        check(title === f.action.popup.title && problemsNow.length === 0, `액션 #${g} 팝업 "${title}" — 제목 일치, 카드/제목/확인 버튼 오버플로 0건 (1440)${problemsNow.length ? ` — ${problemsNow.slice(0, 2).join(' | ')}` : ''}`);
        await popup.locator('[data-popup="ok"]').click();
        await popup.waitFor({ state: 'detached', timeout: 10000 });
      }
    } catch (error) {
      // 스크롤 액션은 보여 줄 영역이 창 안에 들어오면 플레이어가 150ms 뒤 스스로 완료하고 다음 스텝으로 넘어가요. 휠을 돌리던 도구가 그 순간 이미 사라진 스크롤 창의 좌표를 읽으면
      // "Cannot read properties of null" 이 나는데(여러 시험을 병렬로 돌릴 때 타이밍이 어긋나면 생겨요), 플레이어가 이 액션을 받아들였다면(done 이 g+1 이상) 도구 경쟁이지 제품 결함이 아니라서 그대로 진행해요.
      if (f.action.kind === 'scroll' && /Cannot read properties of null/.test(String(error.message))) {
        const now = await dataset(page).catch(() => ({}));
        if (Number(now.done) >= g + 1) {
          console.log(`  (참고) 액션 #${g} ${f.stepId} 스크롤: 플레이어가 먼저 완료해서 도구가 창을 놓쳤어요 — 이미 받아들여졌어요 (done ${now.done})`);
          continue;
        }
      }
      stuck.push(`#${g} ${f.stepId}/${f.ai} ${f.action.kind} "${f.action.label}": ${String(error.message).split('\n')[0]} (플레이어 ${JSON.stringify(await dataset(page).catch(() => ({})))})`);
      break;
    }
    if (f.stepId !== seenStep) {
      seenStep = f.stepId;
      const { violations } = await page.evaluate(measureOverflow);
      for (const v of violations) if (!/div\.pl-scroll__inner — cut off by div\.pl-scroll /.test(`${v.what} — ${v.detail}`)) overflowAt.push(`${f.stepId} [${v.kind}] ${v.what} — ${v.detail}`);
    }
  }
  const end = await dataset(page);
  check(stuck.length === 0, `전 액션 진행: ${stuck.length ? stuck[0] : `${flat.length}/${flat.length} (클릭 ${kinds.click ?? 0} · 입력 ${kinds.input ?? 0} · 스크롤 ${kinds.scroll ?? 0})`}`);
  check(end.phase === 'labDone' && Number(end.done) === flat.length, `마지막 스크롤 스텝까지 끝나고 완료 화면이에요 (phase ${end.phase}, done ${end.done}/${flat.length})`);
  const c = await counters(page);
  check(Number(c.misses) === 0 && Number(c.hints) === 0, `한 번도 틀리지 않고 진행됐어요 (오답 ${c.misses} · 힌트 ${c.hints})`);
  check(overflowAt.length === 0, `스텝마다(${new Set(flat.map((f) => f.stepId)).size}개) 오버플로/잘림/겹침 0건 (1440×900 라이트)${overflowAt.length ? ` — ${overflowAt.length}건: ${overflowAt.slice(0, 3).join(' | ')}` : ''}`);
  const { violations } = await page.evaluate(measureOverflow);
  check(violations.length === 0, `완료 화면 오버플로 0건${violations.length ? ` — ${violations.slice(0, 2).map((v) => `${v.what} ${v.detail}`).join(' | ')}` : ''}`);
  await page.screenshot({ path: join(OUT, '01-done.png') });
  await context.close();
}

/* ───── ③ 대표 화면을 폭 × 라이트/다크로 ───── */
console.log(`\n── 2. 대표 화면 폭 ${PC_ONLY ? '1920/1440/1280/1024' : '1920/1440/820/390'} × 라이트/다크 오버플로 (입력 · 스크롤 · 처음 · 중간 · 마지막 클릭)`);
{
  const pick = new Set([0, Math.floor(flat.length / 2), flat.length - 1]);
  flat.forEach((f, g) => ['input', 'scroll'].includes(f.action.kind) && pick.add(g));
  const targets = [...pick].sort((a, b) => a - b);
  const { context, page } = await open();
  const found = [];
  for (const g of targets) {
    await openSoloAt(page, BASE, LAB_ID, lab, flat, g);
    await page.locator('.pl [data-pl="viewport"], .pl [data-pl="scroll-win"]').first().waitFor({ timeout: 30000 });
    await page.waitForFunction(() => [...document.images].every((img) => img.complete), undefined, { timeout: 30000 }).catch(() => {});
    await sleep(400);
    await freeze(page);
    for (const scheme of ['light', 'dark']) {
      for (const width of PC_ONLY ? [1920, 1440, 1280, 1024] : [1920, 1440, 820, 390]) {
        await resize(page, { width, scheme });
        const { violations } = await page.evaluate(measureOverflow);
        for (const v of violations) if (!/div\.pl-scroll__inner — cut off by div\.pl-scroll /.test(`${v.what} — ${v.detail}`)) found.push(`#${g} ${flat[g].stepId} ${scheme} ${width}px [${v.kind}] ${v.what} — ${v.detail}`);
      }
    }
    await resize(page, { width: 1440, scheme: 'light' });
  }
  check(found.length === 0, `${targets.length}개 화면 × 4폭 × 라이트/다크 = ${targets.length * 8}개 조합 오버플로/잘림/겹침 0건${found.length ? ` — ${found.length}건: ${found.slice(0, 3).join(' | ')}` : ''}`);
  await context.close();
}

/* ───── ③-2 스크롤 창 안내(cue / 방향 화살표): 좁은 창에서도 창 밖으로 안 삐져나오는지 ───── */
{
  const scrolls = flat.filter((f) => f.action.kind === 'scroll');
  console.log(`\n── 2-2. 스크롤 창 안내 ${scrolls.length}곳 × 폭 ${PC_ONLY ? '1920/1440/1280/1024' : '1920/1440/820/414/390/360'} × 라이트/다크 (안내 알약은 창 안, 글자는 알약 안)`);
  if (scrolls.length === 0) {
    console.log('   (이 챌린지에는 스크롤 액션이 없어요 — 건너뜀)');
  } else {
    const { context, page } = await open();
    const found = [];
    const modes = new Set();
    let minWin = Infinity;
    for (const f of scrolls) {
      await openSoloAt(page, BASE, LAB_ID, lab, flat, f.g);
      await page.waitForFunction(() => {
        const view = document.querySelector('.pl [data-pl="viewport"]');
        return document.querySelector('.pl [data-pl="scroller"]') && view && !view.classList.contains('is-locked') && !view.classList.contains('is-busy');
      }, undefined, { timeout: 40000 });
      await page.waitForFunction(() => [...document.images].every((img) => img.complete), undefined, { timeout: 30000 }).catch(() => {});
      await freeze(page);
      for (const scheme of ['light', 'dark']) {
        for (const width of PC_ONLY ? [1920, 1440, 1280, 1024] : [1920, 1440, 820, 414, 390, 360]) {
          await resize(page, { width, scheme });
          await sleep(150);
          const m = await page.evaluate(() => {
            const win = document.querySelector('[data-pl="scroll-win"]').getBoundingClientRect();
            const arrow = document.querySelector('[data-pl="scroll-arrow"]');
            const had = { hidden: arrow.hidden, dir: arrow.dataset.dir, html: arrow.innerHTML };
            const rows = [];
            const probe = (name, el) => {
              const pill = el.getBoundingClientRect();
              const span = el.querySelector('span');
              const textShown = getComputedStyle(span).display !== 'none';
              const sr = textShown ? span.getBoundingClientRect() : null;
              const bad = [];
              if (el.getBoundingClientRect().width === 0) bad.push('0폭');
              if (pill.left < win.left - 0.5 || pill.right > win.right + 0.5) bad.push(`알약이 창 밖 (${Math.round(pill.left - win.left)}..${Math.round(pill.right - win.left)} / 창 ${Math.round(win.width)}px)`);
              if (textShown && (sr.right > pill.right + 0.5 || sr.left < pill.left - 0.5)) bad.push('글자가 알약 밖');
              rows.push({ name, textShown, bad, win: Math.round(win.width) });
            };
            const cue = document.querySelector('[data-pl="scroll-cue"]');
            if (!cue.classList.contains('is-gone')) probe('cue', cue);
            // 방향 화살표는 오답 2번 뒤에 떠요: 규칙(CSS)을 같은 모양으로 직접 띄워서 확인
            arrow.dataset.dir = 'down';
            arrow.innerHTML = '<svg class="hl-icon" viewBox="0 0 24 24"></svg><span>아래로 스크롤</span>';
            arrow.hidden = false;
            probe('arrow', arrow);
            Object.assign(arrow, { hidden: had.hidden, innerHTML: had.html });
            if (had.dir) arrow.dataset.dir = had.dir; else delete arrow.dataset.dir;
            return rows;
          });
          for (const r of m) {
            modes.add(`${r.textShown ? '글자' : '아이콘'}`);
            minWin = Math.min(minWin, r.win);
            for (const b of r.bad) found.push(`#${f.g} ${f.stepId} ${r.name} ${scheme} ${width}px: ${b}`);
          }
          const { violations } = await page.evaluate(measureOverflow);
          for (const v of violations) if (!/div\.pl-scroll__inner — cut off by div\.pl-scroll /.test(`${v.what} — ${v.detail}`)) found.push(`#${f.g} ${f.stepId} ${scheme} ${width}px [${v.kind}] ${v.what} — ${v.detail}`);
        }
      }
      await resize(page, { width: 1440, scheme: 'light' });
    }
    check(found.length === 0, `스크롤 안내 ${scrolls.length}곳 × ${PC_ONLY ? 4 : 6}폭 × 라이트/다크 = ${scrolls.length * (PC_ONLY ? 8 : 12)}개 조합: 안내 알약이 창 안·글자가 알약 안·잘림 없음 (표시 방식: ${[...modes].join('/')}, 가장 좁은 창 ${minWin}px)${found.length ? ` — ${found.length}건: ${found.slice(0, 3).join(' | ')}` : ''}`);
    await context.close();
  }
}

/* ───── ④ 팝업 화면을 폭 × 라이트/다크로 (닫기 전 카드·제목·확인 버튼, 폰은 바닥 시트) ───── */
{
  const targets = popupTargets(flat);
  console.log(`\n── 3. 액션 직후 팝업 ${targets.length}개 × 폭 ${PC_ONLY ? '1920/1440/1280/1024' : '1920/1440/820/390 + 폰 360x640'} × 라이트/다크`);
  const { context, page } = await open();
  const found = [];
  for (const t of targets) {
    await openPopupAt(page, BASE, LAB_ID, lab, flat, t);
    await freeze(page);
    {
      // 팝업에 lab.json 의 글(제목·lead·카드·흐름·note 등 한글 문구 전부)이 실제로 그려졌는지: 문구가 잘리거나 빠지지 않았는지
      const plain = (html) => String(html).replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
      const texts = [];
      (function collect(v) {
        if (typeof v === 'string') { if (/[가-힣]/.test(v)) texts.push(plain(v)); } else if (Array.isArray(v)) v.forEach(collect); else if (v && typeof v === 'object') Object.values(v).forEach(collect);
      })(t.action.popup);
      const shown = (await page.locator('[data-pl="popup"]').innerText()).replace(/\s+/g, ' ');
      const missing = texts.filter((w) => !shown.includes(w.slice(0, 40)) || !shown.includes(w.slice(-24)));
      check(texts.length > 0 && missing.length === 0, `팝업 ${t.label} 문구 ${texts.length}개가 lab.json 과 같이 그려져요${missing.length ? ` — 빠진 것: ${missing.map((m) => m.slice(0, 40)).join(' | ')}` : ''}`);
    }
    for (const scheme of ['light', 'dark']) {
      for (const [width, height] of PC_ONLY ? [[1920, 1080], [1440, 900], [1280, 720], [1024, 768]] : [[1920, 900], [1440, 900], [820, 900], [390, 844], [360, 640]]) {
        await page.setViewportSize({ width, height });
        await page.emulateMedia({ colorScheme: scheme });
        await sleep(200);
        const issues = [...(await page.evaluate(measurePopup)), ...(await page.evaluate(measureOverflow)).violations.map((v) => `[${v.kind}] ${v.what} — ${v.detail}`)];
        for (const issue of issues) found.push(`${t.label} ${scheme} ${width}x${height} ${issue}`);
      }
    }
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.emulateMedia({ colorScheme: 'light' });
    if (t === targets[0]) await page.screenshot({ path: join(OUT, '02-popup.png') });
  }
  if (targets.length === 0) {
    console.log('   (이 챌린지에는 액션 직후 팝업이 없어요 — 건너뜀)');
  } else {
    check(found.length === 0, `팝업 ${targets.length}개 × ${PC_ONLY ? 4 : 5}폭 × 라이트/다크 = ${targets.length * (PC_ONLY ? 8 : 10)}개 조합: 카드가 창 안, 제목/lead 안 잘림, 확인 버튼 보임, 오버플로 0건${found.length ? ` — ${found.length}건: ${found.slice(0, 3).join(' | ')}` : ''}`);
  }
  await context.close();
}

check(watched.length === 0, `브라우저 콘솔 오류·페이지 오류·404·5xx·실패 요청 0건${watched.length ? ` — ${watched.length}건: ${watched.slice(0, 5).join(' | ')}` : ''}`);
await Promise.race([browser.close(), sleep(10000)]);
console.log(`\n${problems.length ? `실패 ${problems.length}건` : '모두 통과'} — 통과 ${total - problems.length}/${total}  · 스크린샷: ${OUT}`);
if (problems.length) console.log(problems.map((p) => ` - ${p}`).join('\n'));
process.exit(problems.length ? 1 : 0);
