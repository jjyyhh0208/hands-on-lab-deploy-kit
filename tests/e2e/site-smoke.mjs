// Smoke test of a DEPLOYED (or locally simulated) site in browser-mock mode: portal → Lab 1 card → solo first screen + every
// capture image → instructor login → class → student joins in the same browser context → progress shows up in the roster.
//   node tests/e2e/site-smoke.mjs https://<user>.github.io/<repo>/ [--out dir] [--key demo] [--real-fonts]
//   node tests/e2e/site-smoke.mjs --local [--prefix hands-on-lab]      builds dist like pages.yml and serves it under /<prefix>/
// Exit code 1 on any console error, page error, failed request (4xx/5xx) or failed expectation.
import { mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { buildSite } from '../../tools/build/build-site.mjs';
import { hit, typeInto, waitDone, waitPhase, readyHotspot, clickAt, waitImg } from '../player/helpers.mjs';
import { launchBrowser } from './lib/env.mjs';
import { ROOT, startSite } from './lib/site.mjs';
import { flatActions } from './lib/ui.mjs';

const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const value = (name, fallback) => {
  const at = args.indexOf(name);
  return at > -1 ? args[at + 1] : fallback;
};
const OUT = value('--out', join(ROOT, '.tmp', 'site-smoke'));
const KEY = value('--key', 'demo');
const LAB_ID = value('--lab', 'copilot-superapp');
const NICK = '라이브수강생';
mkdirSync(OUT, { recursive: true });

let site = null;
let dist = null;
let base = args.find((a) => /^https?:\/\//.test(a));
if (flag('--local')) {
  const prefix = value('--prefix', 'hands-on-lab');
  dist = join(ROOT, '.tmp', `site-smoke-dist-${process.pid}`);
  buildSite({ out: dist, apiBase: '', designSystem: false });
  site = await startSite({ root: dist, prefix, fixtures: false });
  base = `${site.base}/`;
}
if (!base) {
  console.error('사용법: node tests/e2e/site-smoke.mjs <사이트 주소> | --local');
  process.exit(2);
}
if (!base.endsWith('/')) base += '/';
const url = (path = '') => new URL(path, base).href;

const problems = [];
const check = (ok, message) => {
  if (!ok) problems.push(message);
  console.log(`${ok ? '✔' : '✖'} ${message}`);
};

const browser = await launchBrowser();
const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: 'light', deviceScaleFactor: 1 });
if (!flag('--real-fonts')) await context.route('https://cdn.jsdelivr.net/**', (route) => route.fulfill({ status: 200, contentType: 'text/css', body: '' }));
context.setDefaultTimeout(45000);

const watched = [];
const watch = (page, name) => {
  page.on('pageerror', (e) => watched.push(`[${name}] pageerror: ${e.message}`));
  page.on('console', (m) => m.type() === 'error' && watched.push(`[${name}] console: ${m.text()}`));
  page.on('response', (r) => r.status() >= 400 && watched.push(`[${name}] HTTP ${r.status()} ${r.request().method()} ${r.url()}`));
  page.on('requestfailed', (r) => !/jsdelivr/.test(r.url()) && watched.push(`[${name}] requestfailed ${r.url()} ${r.failure()?.errorText}`));
  return page;
};
const shot = (page, name) => page.screenshot({ path: join(OUT, `${name}.png`) });

try {
  /* 1) portal + manifest */
  const portal = watch(await context.newPage(), 'portal');
  await portal.goto(url(), { waitUntil: 'domcontentloaded' });
  const card = portal.locator(`#labs .ptl-topic[data-lab="${LAB_ID}"]`);
  await card.waitFor();
  check((await card.locator('.kit-sec').count()) === 3, `포털에 ${LAB_ID} 카드와 3개 섹션이 보여요`);
  const href = await card.getByRole('link', { name: '혼자 해보기' }).getAttribute('href');
  check(new URL(href, portal.url()).href.startsWith(base), `혼자 해보기 링크가 사이트 안을 가리켜요 (${href})`);
  await shot(portal, '01-portal');

  const index = await (await fetch(url('labs/index.json'))).json();
  const entry = index.labs.find((l) => l.id === LAB_ID);
  check(Boolean(entry), `labs/index.json 에 ${LAB_ID} 가 있어요 (랩 ${index.labs.length}개)`);
  const lab = await (await fetch(url(`labs/${LAB_ID}/lab.json`))).json();
  const flat = flatActions(lab);
  check(flat.length === entry.totals.actions, `lab.json 액션 ${flat.length}개 = 매니페스트 ${entry.totals.actions}개`);
  const config = await (await fetch(url('assets/js/shared/config.js'))).text();
  const mock = /apiBase:\s*''/.test(config);
  check(true, `API 모드: ${mock ? 'mock (브라우저 localStorage)' : '실제 API 주소가 설정돼 있어요'}`);

  /* 2) every capture image is served */
  const images = new Set();
  for (const f of flat) {
    images.add(f.action.img);
    if (f.action.wait) images.add(f.action.wait.img);
    if (f.action.choices?.selectedImg) images.add(f.action.choices.selectedImg);
  }
  let bad = 0;
  for (const img of images) {
    const res = await fetch(url(`labs/${LAB_ID}/${img}`));
    if (res.status !== 200 || !/image\/png/.test(res.headers.get('content-type') ?? '')) bad++;
  }
  check(bad === 0, `캡처 이미지 ${images.size}장 모두 200 (이상 ${bad}장)`);

  /* 3) solo first screen */
  const solo = watch(await context.newPage(), 'solo');
  await solo.goto(url(`lab/?lab=${LAB_ID}`), { waitUntil: 'domcontentloaded' });
  await readyHotspot(solo);
  await solo.waitForFunction(() => document.querySelector('.pl [data-pl="viewport"] img')?.complete);
  const natural = await solo.evaluate(() => {
    const img = document.querySelector('.pl [data-pl="viewport"] img');
    return `${img.naturalWidth}x${img.naturalHeight}`;
  });
  check(natural === `${lab.viewport.w}x${lab.viewport.h}`, `혼자 해보기 첫 화면 이미지 ${natural}`);
  await shot(solo, '02-solo-first');
  await solo.close();

  if (!mock) {
    console.log('… 실제 API 모드라서 클래스 흐름은 강사 키(--key)로 진행해요');
  }

  /* 4) instructor + student in the SAME browser context */
  const instructor = watch(await context.newPage(), 'instructor');
  await instructor.goto(url('admin/'), { waitUntil: 'domcontentloaded' });
  await instructor.locator('#adminKey').fill(KEY);
  await instructor.locator('#loginSubmit').click();
  await instructor.locator('#newClass').waitFor();
  check(true, '강사 로그인');
  await instructor.locator(`.adm-topic[data-lab="${LAB_ID}"] [data-create]`).click();
  const modal = instructor.locator('.kit-modal');
  await modal.locator('#newTitle').fill('라이브 스모크 수업');
  await modal.getByRole('button', { name: '만들기' }).click();
  await instructor.locator('.adm-head__title').waitFor();
  const classId = new URL(instructor.url()).searchParams.get('class');
  check(Boolean(classId) && instructor.url().startsWith(base), `클래스 생성 (${classId})`);
  await instructor.locator('#enrollToggle').check();
  await instructor.locator(`[data-gate="${lab.sections[0].id}"]`).check();

  const student = watch(await context.newPage(), 'student');
  await student.goto(url(`join/?class=${classId}`), { waitUntil: 'domcontentloaded' });
  await student.locator('#nick').fill(NICK);
  await student.locator('#submit').click();
  await student.waitForURL((u) => u.href.startsWith(url('lab/')), { timeout: 30000 });
  await waitPhase(student, 'play');
  check(true, '수강생 참여 → 수업 화면');

  let played = 0;
  const TARGET = 6;
  for (const f of flat.slice(0, TARGET)) {
    await waitPhase(student, 'play');
    if (f.action.kind === 'input') await typeInto(student, f.action.value ?? 'hello');
    else {
      await readyHotspot(student);
      await hit(student);
    }
    played++;
    await waitDone(student, played);
  }
  check(played === TARGET, `수강생이 처음 ${TARGET}개 액션을 눌러서 진행`);
  await shot(student, '03-student-in-lab');

  // wrong click is a miss, never advances
  await clickAt(student, lab.viewport.w - 20, lab.viewport.h - 20, lab.viewport);
  await student.waitForFunction(() => Number(document.querySelector('[data-pl="misses"] b')?.textContent) >= 1);
  check(true, '빗나간 클릭은 오답으로 집계돼요');

  await instructor.goto(url(`admin/?class=${classId}`), { waitUntil: 'domcontentloaded' });
  const row = instructor.locator('.adm-row', { hasText: NICK });
  await row.waitFor();
  await instructor.waitForFunction(
    ([nick, want]) => [...document.querySelectorAll('.adm-row')].some((r) => r.textContent.includes(nick) && r.querySelector('[data-f="pct"]')?.textContent.startsWith(`${want}/`)),
    [NICK, TARGET],
    { timeout: 30000 },
  );
  check(true, `강사 명단에 ${NICK} 진도 ${TARGET}/${flat.length} 가 보여요`);
  await instructor.waitForTimeout(800);
  await instructor.screenshot({ path: join(OUT, '04-instructor-roster.png'), fullPage: true });
  void waitImg;
} catch (error) {
  problems.push(`예외: ${error.message.split('\n')[0]}`);
  console.log(`✖ 예외: ${error.message.split('\n')[0]}`);
}

check(watched.length === 0, `콘솔 오류·404·실패 요청 0건${watched.length ? ` — ${watched.slice(0, 5).join(' | ')}` : ''}`);
await Promise.race([browser.close(), new Promise((resolve) => setTimeout(resolve, 5000))]);
site?.close();
if (dist) rmSync(dist, { recursive: true, force: true });
console.log(problems.length ? `\n실패 ${problems.length}건 — 스크린샷: ${OUT}` : `\n모두 통과 — 스크린샷: ${OUT}`);
process.exit(problems.length ? 1 : 0);
