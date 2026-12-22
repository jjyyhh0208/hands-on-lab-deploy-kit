// 스크롤 캡처 자체 점검 (로그인 불필요): 로컬 합성 페이지에서
//  A) 안쪽 스크롤 영역 · 문서 스크롤을 이어 붙인 긴 이미지가 "펼친 정답 이미지"와 픽셀 단위로 맞는지, 콘텐츠 좌표가 맞는지, 높이 상한 가드가 동작하는지
//  B) 레코더(scrollArea / scroll / click+scroll) → assembleLab → 검증기(tools/build) 까지 통과하는지
// 실행: cd tools/capture && node scripts/scroll-selftest.mjs      결과 이미지: out/_scroll-selftest-img/
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';

const tmpRoot = join(tmpdir(), 'hol-scroll-selftest');
rmSync(tmpRoot, { recursive: true, force: true });
process.env.HOL_LABS_DIR = join(tmpRoot, 'labs'); // 캡처 도구와 검증기가 같은 임시 labs 폴더를 보게 해요 (레포의 labs/ 는 건드리지 않아요)
process.env.HL_LABS_DIR = process.env.HOL_LABS_DIR;
mkdirSync(process.env.HOL_LABS_DIR, { recursive: true });

const { openBrowser, calibrateWindow, startWindowGuard, ensureVisible } = await import('../lib/browser.mjs');
const { Recorder } = await import('../lib/recorder.mjs');
const { assembleLab, writeMeta } = await import('../lib/build.mjs');
const { applyPrivacy } = await import('../lib/privacy.mjs');
const { ScrollRegion, ScrollTooTall } = await import('../lib/scrollcap.mjs');
const { OUT_DIR, VIEWPORT } = await import('../lib/config.mjs');
const { validateLab } = await import('../../build/lib.mjs');

const IMG_DIR = join(OUT_DIR, '_scroll-selftest-img');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
const check = (name, ok, detail = '') => {
  results.push({ name, ok });
  console.log(`${ok ? '✔' : '✖'} ${name}${detail ? ` — ${detail}` : ''}`);
};

const STYLE = `
  body{margin:0;font:16px 'Segoe UI','Malgun Gothic',sans-serif;background:#eef2f7}
  #hdr{position:fixed;top:0;left:0;right:0;height:56px;background:#0f6cbd;color:#fff;display:flex;align-items:center;padding:0 24px;z-index:10}
  #fab{position:fixed;left:1100px;bottom:300px;width:56px;height:56px;border-radius:50%;background:#e3008c;color:#fff;z-index:11;text-align:center;line-height:56px}
  #wrap{margin:80px auto 0;width:900px}
  #feed{height:700px;overflow-y:auto;background:#fff;border:2px solid #bbb;scroll-behavior:smooth;position:relative}
  .row{padding:12px 18px;border-bottom:1px solid #e5e7eb}
  .sticky{position:sticky;top:0;background:#fffbe6;padding:8px 18px;font-weight:700;z-index:2}
  p{margin:0;padding:18px 24px;border-bottom:1px solid #ddd}
  #nav{position:sticky;top:56px;background:#fff7d6;padding:10px 24px;font-weight:700}
`;

function buildFeed(total) {
  const feed = document.getElementById('feed');
  const sentinel = document.createElement('div');
  sentinel.id = 'sentinel';
  sentinel.style.height = '1px';
  feed.appendChild(sentinel);
  const colors = ['#0f6cbd', '#107c10', '#e3008c', '#ca5010', '#5c2d91', '#038387'];
  let n = 0;
  const add = (count) => {
    for (let k = 0; k < count && n < total; k++) {
      n++;
      if (n % 10 === 1) {
        const h = document.createElement('div');
        h.className = 'sticky';
        h.textContent = `섹션 ${Math.ceil(n / 10)}`;
        feed.insertBefore(h, sentinel);
      }
      const r = document.createElement('div');
      r.className = 'row';
      r.id = `row${n}`;
      r.style.borderLeft = `8px solid ${colors[n % 6]}`;
      let html = `<b>항목 ${n}</b> — 스크롤 캡처 점검용 문장이에요. 한글과 English 가 섞여 있어요.`;
      if (n % 3 === 0) html += '<br>두 번째 줄: 가끔만 나와서 행 높이가 달라져요.';
      if (n % 5 === 0) html += `<div style="height:30px;margin-top:6px;background:linear-gradient(90deg,${colors[n % 6]},#fff)"></div>`;
      if (n === 7 || n === 33) html += '<br>담당: kim.minsu@contoso.com';
      html += ` <button id="btn${n}" style="margin-left:12px" onclick="this.textContent='눌렀어요 ${n}'">열기 ${n}</button>`;
      r.innerHTML = html;
      feed.insertBefore(r, sentinel);
    }
  };
  add(24);
  new IntersectionObserver((es) => {
    if (es.some((e) => e.isIntersecting) && n < total) setTimeout(() => add(12), 250); // 지연 로딩
  }, { root: feed }).observe(sentinel);
}

const feedPage = (total) => `<!doctype html><meta charset=utf-8><style>${STYLE}</style>
<div id=hdr>고정 헤더 (fixed)</div><div id=fab>도움</div>
<div id=wrap><h2>스크롤 점검</h2><div id=feed></div></div>`;

const docPage = (paras) => `<!doctype html><meta charset=utf-8><style>${STYLE}</style>
<div id=hdr>고정 헤더 (fixed)</div><div style="height:56px"></div><div id=nav>끈적한 메뉴 (sticky)</div>
${Array.from({ length: paras }, (_, i) => `<p id="para${i + 1}"><b>문단 ${i + 1}</b> — 문서 전체가 스크롤되는 페이지예요. 긴 글을 이어 붙여 봐요. <button id="pb${i + 1}">버튼 ${i + 1}</button></p>`).join('')}`;

const meanDiff = async (bufA, bufB) => {
  const [a, b] = await Promise.all([sharp(bufA).removeAlpha().raw().toBuffer({ resolveWithObject: true }), sharp(bufB).removeAlpha().raw().toBuffer({ resolveWithObject: true })]);
  if (a.info.width !== b.info.width || a.info.height !== b.info.height) return { diff: Infinity, size: `${a.info.width}x${a.info.height} vs ${b.info.width}x${b.info.height}` };
  let sum = 0;
  for (let i = 0; i < a.data.length; i += 3) sum += Math.abs(a.data[i] - b.data[i]) + Math.abs(a.data[i + 1] - b.data[i + 1]) + Math.abs(a.data[i + 2] - b.data[i + 2]);
  return { diff: sum / a.data.length, size: `${a.info.width}x${a.info.height}` };
};

// ---------------------------------------------------------------- 브라우저
const b = await openBrowser({ startUrl: 'about:blank' });
const metrics = await calibrateWindow(b.browser, b.page);
await ensureVisible(b.browser, b.page, b.pid);
const stopGuard = startWindowGuard(b.browser, b.page, b.pid);
const page = b.page;
mkdirSync(IMG_DIR, { recursive: true });
const shootClip = (clip) => page.screenshot({ type: 'png', clip, animations: 'disabled', caret: 'hide', scale: 'css' });

try {
  // ------------------------------------------------------------ A1. 안쪽 스크롤 영역
  await page.setContent(feedPage(50), { waitUntil: 'load' });
  await page.evaluate(buildFeed, 50);
  await sleep(500);
  const region = await ScrollRegion.capture({ page, target: '#feed', shoot: shootClip, beforeShot: () => applyPrivacy(page), viewport: VIEWPORT, log: console.log });
  const r = region.result;
  const meta = r.meta.capture;
  console.log(`  영역 ${r.box} · 콘텐츠 ${r.contentHeight}px · 프레임 ${meta.frames} · 이음새 최대 ${meta.seamMaxDiff} · 숨김 ${meta.hiddenSelectors.join(', ')}`);
  writeFileSync(join(IMG_DIR, 'feed-stitched.png'), r.png);
  check('A1 이음새 최대 차이 ≤ 2', meta.seamMaxDiff <= 2, String(meta.seamMaxDiff));
  check('A1 지연 로딩이 끝난 뒤 전체 높이 캡처 (frames ≥ 3)', meta.frames >= 3, `scrollHeight ${meta.scrollHeight}`);
  check('A1 fixed 요소(#fab)와 sticky(.sticky) 숨김', meta.hiddenSelectors.some((s) => s.includes('fab')) && meta.hiddenSelectors.some((s) => s.includes('sticky')), meta.hiddenSelectors.join(','));
  check('A1 박스 너비 == 이미지 너비, 높이 == contentHeight', (await sharp(r.png).metadata()).width === r.box[2] && (await sharp(r.png).metadata()).height === r.contentHeight);

  // 콘텐츠 좌표: 정답(펼친 페이지) 기준과 비교
  const live = await region.contentRect(page.locator('#btn45'));
  await page.evaluate(() => {
    document.documentElement.style.scrollbarWidth = 'none'; // 펼치면 문서 스크롤바가 생겨 가운데 정렬이 밀려요 — 정답 이미지에서는 끕니다
    const f = document.getElementById('feed');
    f.style.height = 'auto';
    f.style.overflow = 'visible';
    document.getElementById('fab').style.display = 'none';
    document.querySelectorAll('.sticky').forEach((e) => { e.style.position = 'static'; e.style.visibility = 'hidden'; });
  });
  await applyPrivacy(page);
  await sleep(400);
  const truthRect = await page.evaluate(() => {
    const f = document.getElementById('feed').getBoundingClientRect();
    const t = document.getElementById('btn45').getBoundingClientRect();
    return { fx: f.x + scrollX, fy: f.y + scrollY, fw: f.width, fh: f.height, bx: t.x - f.x - 2, by: t.y - f.y - 2, bw: t.width, bh: t.height };
  });
  const truth = await page.screenshot({ type: 'png', fullPage: true, clip: { x: truthRect.fx + 2, y: truthRect.fy + 2, width: truthRect.fw - 4, height: truthRect.fh - 4 }, animations: 'disabled', caret: 'hide' });
  writeFileSync(join(IMG_DIR, 'feed-truth.png'), truth);
  const cmp = await meanDiff(r.png, truth);
  check('A1 이어 붙인 이미지 == 펼친 정답 이미지 (평균 오차 < 1.0)', cmp.diff < 1.0, `${cmp.size}, diff ${Number.isFinite(cmp.diff) ? cmp.diff.toFixed(3) : cmp.diff}`);
  const dx = Math.abs(live[0] - Math.floor(truthRect.bx));
  const dy = Math.abs(live[1] - Math.floor(truthRect.by));
  check('A1 콘텐츠 좌표 (#btn45) 가 정답과 ±1px 이내', dx <= 1 && dy <= 1 && Math.abs(live[2] - Math.ceil(truthRect.bw)) <= 2, `captured [${live}] truth [${[truthRect.bx, truthRect.by, truthRect.bw, truthRect.bh].map(Math.round)}]`);

  // ------------------------------------------------------------ A2. 문서 스크롤
  await page.setContent(docPage(45), { waitUntil: 'load' });
  await sleep(300);
  const docRegion = await ScrollRegion.capture({ page, target: null, shoot: shootClip, beforeShot: () => applyPrivacy(page), viewport: VIEWPORT, log: console.log });
  const d = docRegion.result;
  writeFileSync(join(IMG_DIR, 'doc-stitched.png'), d.png);
  console.log(`  문서 영역 ${d.box} · 콘텐츠 ${d.contentHeight}px · 프레임 ${d.meta.capture.frames} · 이음새 최대 ${d.meta.capture.seamMaxDiff}`);
  await page.evaluate(() => {
    document.getElementById('hdr').style.visibility = 'hidden';
    document.getElementById('nav').style.visibility = 'hidden';
    document.documentElement.style.scrollbarWidth = 'none';
  });
  await sleep(300);
  const dTruth = await page.screenshot({ type: 'png', fullPage: true, clip: { x: 0, y: 0, width: d.box[2], height: d.contentHeight }, animations: 'disabled', caret: 'hide' });
  const dCmp = await meanDiff(d.png, dTruth);
  check('A2 문서 스크롤 이음새 ≤ 2 · 정답과 일치 (평균 오차 < 1.0)', d.meta.capture.seamMaxDiff <= 2 && dCmp.diff < 1.0, `${dCmp.size}, diff ${Number.isFinite(dCmp.diff) ? dCmp.diff.toFixed(3) : dCmp.diff}`);

  // ------------------------------------------------------------ A4. 머리글(sticky 검색창·탭)이 붙은 안쪽 스크롤 영역 — inset
  await page.setContent(
    `<!doctype html><meta charset=utf-8><style>${STYLE}
      #dlg{width:700px;height:420px;margin:40px auto;overflow-y:auto;background:#fff;border:0;position:relative}
      #dh{position:sticky;top:0;height:84px;background:#d6e4ff;z-index:3;padding:14px 20px;font-weight:700;box-sizing:border-box}
      #list .it{height:58px;box-sizing:border-box;padding:16px 20px;border-bottom:1px solid #ddd}
    </style><div id=dlg><div id=dh>검색창 + 탭 줄 (sticky 머리글)</div><div id=list>${Array.from({ length: 30 }, (_, i) => `<div class=it id="it${i + 1}"><b>도구 ${i + 1}</b> 목록 항목이에요</div>`).join('')}</div></div>`,
    { waitUntil: 'load' },
  );
  await sleep(300);
  const dlgRegion = await ScrollRegion.capture({ page, target: '#dlg', shoot: shootClip, beforeShot: () => applyPrivacy(page), viewport: VIEWPORT, log: console.log, opts: { inset: 'auto' } });
  const g4 = dlgRegion.result;
  writeFileSync(join(IMG_DIR, 'dlg-inset-stitched.png'), g4.png);
  const dlgTop = await page.evaluate(() => Math.round(document.getElementById('dlg').getBoundingClientRect().top));
  check('A4 inset 자동 측정 = 머리글 높이(84px) · 박스는 머리글 아래부터', g4.meta.capture.insetPx === 84 && g4.box[1] === dlgTop + 84 && g4.box[3] === 420 - 84, `insetPx ${g4.meta.capture.insetPx}, box ${g4.box}`);
  const liveIt = await dlgRegion.contentRect(page.locator('#it20'));
  await page.evaluate(() => {
    const dlg = document.getElementById('dlg');
    dlg.style.height = 'auto';
    dlg.style.overflow = 'visible';
    document.getElementById('dh').style.visibility = 'hidden';
    document.documentElement.style.scrollbarWidth = 'none';
  });
  await applyPrivacy(page);
  await sleep(300);
  const listTruth = await page.locator('#list').screenshot({ type: 'png', animations: 'disabled', caret: 'hide' });
  const listCmp = await meanDiff(g4.png, listTruth);
  const itRect = await page.evaluate(() => {
    const l = document.getElementById('list').getBoundingClientRect();
    const t = document.getElementById('it20').getBoundingClientRect();
    return [t.x - l.x, t.y - l.y];
  });
  check('A4 머리글 없이 목록만 이어 붙임 == 펼친 정답 (평균 오차 < 1.0)', listCmp.diff < 1.0 && g4.meta.capture.seamMaxDiff <= 2, `${listCmp.size}, diff ${Number.isFinite(listCmp.diff) ? listCmp.diff.toFixed(3) : listCmp.diff}`);
  check('A4 콘텐츠 좌표 (#it20) 가 머리글 아래를 0 으로 ±1px', Math.abs(liveIt[0] - Math.floor(itRect[0])) <= 1 && Math.abs(liveIt[1] - Math.floor(itRect[1])) <= 1, `captured [${liveIt}] truth [${itRect.map(Math.round)}]`);

  // ------------------------------------------------------------ A3. 높이 상한 가드
  await page.setContent(docPage(160), { waitUntil: 'load' });
  await sleep(300);
  let guard = null;
  try {
    await ScrollRegion.capture({ page, target: null, shoot: shootClip, viewport: VIEWPORT, log: () => {} });
  } catch (e) {
    guard = e;
  }
  check('A3 6000px 를 넘으면 중단하고 보고 (ScrollTooTall)', guard instanceof ScrollTooTall, guard ? guard.message.slice(0, 80) : '오류 없음 — 가드 실패');
  const leftovers = await page.evaluate(() => !!document.getElementById('__hol_scroll_style') || !!document.querySelector('[data-hol-scroll],[data-hol-scrollhide]'));
  check('A3 실패해도 페이지에 숨김/스타일이 남지 않음', !leftovers);

  // ------------------------------------------------------------ B. 레코더 → assembleLab → 검증기
  const labId = '_scroll-selftest';
  rmSync(join(OUT_DIR, labId), { recursive: true, force: true });
  writeMeta(labId, { title: '스크롤 캡처 점검', subtitle: '자체 점검용 합성 랩', capturedAt: new Date().toLocaleDateString('sv-SE'), status: 'example', thumbnailFromStep: '1-1-01' });
  const rec = new Recorder({ labId, browser: b.browser, page, pid: b.pid, windowMetrics: metrics });
  rec.beginSection({ id: '1-1', title: '스크롤 점검', summary: '스크롤 영역 캡처', estMinutes: 5 });
  await page.setContent(feedPage(50), { waitUntil: 'load' });
  await page.evaluate(buildFeed, 50);
  await sleep(500);
  rec.invalidate();
  const s1 = rec.step({ id: '1-1-01', title: '목록 아래로 내리기', url: 'selftest.local/feed', body: [{ t: 'p', html: '<b>항목 40</b> 이 보일 때까지 내려요.' }] });
  const feedRegion = await s1.scrollArea('#feed');
  await s1.scroll(feedRegion, { reveal: '#row40', label: '긴 목록', hint: '목록을 아래로 내려서 항목 40 이 보이게 해요.' });
  await s1.click('#btn41', { scroll: feedRegion, label: '열기 41 버튼', hint: '항목 41 옆의 열기 버튼이에요.' });
  const s2 = rec.step({ id: '1-1-02', title: '문서 아래로 내리기', url: 'selftest.local/doc', body: [{ t: 'p', html: '<b>문단 30</b> 이 보일 때까지 내려요.' }] });
  await page.setContent(docPage(45), { waitUntil: 'load' });
  rec.invalidate();
  const docArea = await s2.scrollArea(null);
  await s2.scroll(docArea, { reveal: '#para30', label: '긴 문서', hint: '문서를 아래로 내려서 문단 30 이 보이게 해요.' });
  await s2.click('#pb31', { scroll: docArea, label: '버튼 31', hint: '문단 31 의 버튼이에요.' });
  rec.endSection();
  const asm = await assembleLab(labId, { colours: 256 });
  console.log(`  assembleLab: 이미지 ${asm.frames}장 ${asm.megabytes.toFixed(1)} MB`);
  const v = validateLab(labId);
  const errors = v.errors ?? [];
  if (errors.length) console.log(errors.map((e) => `    · ${e}`).join('\n'));
  check('B 레코더가 만든 lab.json 이 검증기를 통과 (scroll/click+scroll/reveal)', errors.length === 0, `${errors.length} 오류, ${(v.warnings ?? []).length} 경고`);
  const labJson = JSON.parse((await import('node:fs')).readFileSync(join(process.env.HOL_LABS_DIR, labId, 'lab.json'), 'utf8'));
  const acts = labJson.sections[0].steps.flatMap((s) => s.actions);
  check('B 액션 종류: scroll, click(+scroll), scroll, click(+scroll)', acts.map((a) => a.kind + (a.scroll ? '+scroll' : '')).join(',') === 'scroll+scroll,click+scroll,scroll+scroll,click+scroll', acts.map((a) => a.kind).join(','));
} catch (e) {
  console.error(e);
  check('자체 점검 실행', false, e.message);
} finally {
  stopGuard();
}

const failed = results.filter((r) => !r.ok);
console.log(`\n${failed.length ? '✖' : '✔'} 스크롤 캡처 자체 점검 ${results.length - failed.length}/${results.length} 통과  (이미지: tools/capture/out/_scroll-selftest-img/, 임시 labs: ${process.env.HOL_LABS_DIR})`);
process.exit(failed.length ? 1 : 0);
