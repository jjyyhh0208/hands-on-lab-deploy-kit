// 배포된 사이트 + 실제 API 에 대한 라이브 E2E (아무것도 stub 하지 않아요).
//   LIVE_ADMIN_KEY=<강사 키> node tests/live/live-e2e.mjs https://<사이트 주소> [--out dir] [--lab copilot-superapp] [--real-fonts]
// 강사 키는 환경 변수로만 받아요(명령줄/파일/로그에 남기지 않음). 마지막에 만든 클래스는 보관(archive) 처리하고 참가자를 지워요.
// 로그인 시도는 IP 당 1분에 5번이라(성공 포함) 이 테스트는 강사 로그인을 아껴 써요(UI 로 3번). 속도 제한 확인은 맨 마지막이에요.
import { mkdirSync } from 'node:fs';
import { skipUnlessClassUi } from './class-ui.mjs';
import { join } from 'node:path';
import { launchBrowser } from '../e2e/lib/env.mjs';
import { ROOT } from '../e2e/lib/site.mjs';
import { continueFromScreen, createClassUi, dataset, flatActions, missClick, missCount, playUntil, rowOf, setEnrollmentUi, setGateUi, sleep, until, waitRow } from '../e2e/lib/ui.mjs';
import { waitPhase } from '../player/helpers.mjs';

const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const value = (name, fallback) => {
  const at = args.indexOf(name);
  return at > -1 ? args[at + 1] : fallback;
};
const KEY = process.env.LIVE_ADMIN_KEY;
let BASE = args.find((a) => /^https:\/\//.test(a));
if (!KEY || !BASE) {
  console.error('사용법: LIVE_ADMIN_KEY=<강사 키> node tests/live/live-e2e.mjs https://<사이트 주소> [--out dir] [--lab id] [--real-fonts]');
  process.exit(2);
}
BASE = BASE.replace(/\/+$/, '');
await skipUnlessClassUi(BASE, 'live-e2e');
const OUT = value('--out', join(ROOT, '.tmp', 'live'));
const LAB_ID = value('--lab', 'copilot-superapp');
mkdirSync(OUT, { recursive: true });

const stamp = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '');
const TITLE = `live-e2e ${stamp}`;
const NICK_A = `라이브A${stamp.slice(-4)}`;
const NICK_B = `라이브B${stamp.slice(-4)}`;
const url = (path = '') => new URL(path, `${BASE}/`).href;

const problems = [];
const check = (ok, message) => {
  if (!ok) problems.push(message);
  console.log(`${ok ? '✔' : '✖'} ${message}`);
};

const browser = await launchBrowser();
const watched = [];
const expectedStatuses = new Set(); // 일부러 일으킨 오류(예: 잘못된 키 401)는 콘솔 오류 집계에서 빼요
const newActor = async (name, viewport = { width: 1440, height: 900 }) => {
  const context = await browser.newContext({ viewport, colorScheme: 'light', deviceScaleFactor: 1 });
  if (!flag('--real-fonts')) await context.route('https://cdn.jsdelivr.net/**', (route) => route.fulfill({ status: 200, contentType: 'text/css', body: '' }));
  context.setDefaultTimeout(45000);
  const page = await context.newPage();
  page.on('pageerror', (e) => watched.push(`[${name}] pageerror: ${e.message}`));
  page.on('console', (m) => m.type() === 'error' && !/Failed to load resource/.test(m.text()) && watched.push(`[${name}] console: ${m.text()}`));
  page.on('response', (r) => r.status() >= 400 && !expectedStatuses.has(`${name}:${r.status()}`) && watched.push(`[${name}] HTTP ${r.status()} ${r.request().method()} ${r.url()}`));
  page.on('requestfailed', (r) => !/jsdelivr/.test(r.url()) && watched.push(`[${name}] requestfailed ${r.url()} ${r.failure()?.errorText}`));
  return { context, page, name };
};
const shot = (page, name, options = {}) => page.screenshot({ path: join(OUT, `${name}.png`), ...options });
const token = (page, role) => page.evaluate((r) => JSON.parse(localStorage.getItem(`hl.${r}.token`) || 'null')?.token ?? null, role);

let apiBase = '';
const apiFetch = async (path, { method = 'GET', body, bearer, origin } = {}) => {
  const res = await fetch(`${apiBase}${path}`, {
    method,
    headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}), ...(origin ? { Origin: origin } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {}
  return { status: res.status, headers: res.headers, text, json };
};

let classId = null;
let adminToken = null;
const studentTokens = {};

try {
  /* 1) 정적 사이트 + 설정 */
  const rootRes = await fetch(url());
  check(rootRes.status === 200, `사이트 루트 200 (${BASE})`);
  const config = await (await fetch(url('assets/js/shared/config.js'))).text();
  apiBase = /apiBase:\s*'(https:\/\/[^']+)'/.exec(config)?.[1] ?? '';
  check(/^https:\/\/[^/]+$/.test(apiBase), `config.js 의 apiBase 는 경로 없는 https 오리진이에요 (${apiBase || '비어 있음 = mock 모드!'})`);
  if (!apiBase) throw new Error('apiBase 가 비어 있어요');
  const index = await fetch(url('labs/index.json'));
  check(index.status === 200 && /no-cache/.test(index.headers.get('cache-control') ?? ''), `labs/index.json 200, Cache-Control: ${index.headers.get('cache-control')}`);
  const manifest = await index.json();
  const entry = manifest.labs.find((l) => l.id === LAB_ID);
  check(Boolean(entry), `매니페스트에 ${LAB_ID} 가 있어요`);
  const labRes = await fetch(url(`labs/${LAB_ID}/lab.json`));
  check(labRes.status === 200 && /json/.test(labRes.headers.get('content-type') ?? '') && /no-cache/.test(labRes.headers.get('cache-control') ?? ''), `lab.json 200 ${labRes.headers.get('content-type')} / ${labRes.headers.get('cache-control')}`);
  const lab = await labRes.json();
  const flat = flatActions(lab);
  const images = new Set();
  for (const f of flat) {
    images.add(f.action.img);
    if (f.action.wait) images.add(f.action.wait.img);
    if (f.action.choices?.selectedImg) images.add(f.action.choices.selectedImg);
  }
  let badImages = 0;
  let shotCache = '';
  for (const img of images) {
    const res = await fetch(url(`labs/${LAB_ID}/${img}`));
    shotCache = res.headers.get('cache-control') ?? '';
    if (res.status !== 200 || !/image\/png/.test(res.headers.get('content-type') ?? '')) badImages++;
  }
  check(badImages === 0, `Lab 1 캡처 이미지 ${images.size}장 모두 200 image/png (이상 ${badImages}장, shots Cache-Control: ${shotCache})`);
  for (const path of ['admin', 'join', 'lab']) {
    const res = await fetch(url(path), { redirect: 'manual' });
    check([200, 301, 302, 308].includes(res.status), `/${path} (슬래시 없음) → ${res.status}${res.headers.get('location') ? ` → ${res.headers.get('location')}` : ''}`);
  }

  /* 2) API: 공개 엔드포인트, 비밀 누출 없음, CORS */
  const health = await apiFetch('/api/health');
  check(health.status === 200 && health.json?.status === 'ok', `/api/health 200 ${health.text.slice(0, 120)}`);
  check(!health.text.includes(KEY) && !JSON.stringify([...health.headers]).includes(KEY), 'health 응답에 강사 키가 없어요');
  const allowed = await apiFetch('/api/classes/open', { origin: BASE });
  check(allowed.status === 200 && allowed.headers.get('access-control-allow-origin') === BASE, `CORS: 사이트 오리진 허용 (${allowed.headers.get('access-control-allow-origin')})`);
  const evil = await apiFetch('/api/classes/open', { origin: 'https://evil.example' });
  check(!evil.headers.get('access-control-allow-origin'), `CORS: 다른 오리진은 허용 헤더 없음 (${evil.headers.get('access-control-allow-origin') ?? '없음'})`);
  const preflight = await fetch(`${apiBase}/api/admin/login`, { method: 'OPTIONS', headers: { Origin: BASE, 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'content-type,authorization' } });
  const preflightHeaders = (preflight.headers.get('access-control-allow-headers') ?? '').toLowerCase();
  check(
    (preflight.status === 204 || preflight.status === 200) && preflight.headers.get('access-control-allow-origin') === BASE && preflightHeaders.includes('authorization') && preflightHeaders.includes('content-type'),
    `CORS preflight(진짜 preflight: Access-Control-Request-Method 포함) ${preflight.status}, 허용 오리진 ${preflight.headers.get('access-control-allow-origin')}, 허용 헤더 ${preflightHeaders || '없음'}`,
  );
  const evilPreflight = await fetch(`${apiBase}/api/admin/login`, { method: 'OPTIONS', headers: { Origin: 'https://evil.example', 'Access-Control-Request-Method': 'POST' } });
  check(!evilPreflight.headers.get('access-control-allow-origin'), `CORS preflight: 다른 오리진에는 허용 헤더 없음 (${evilPreflight.status})`);
  check((await apiFetch('/api/admin/classes')).status === 401, '토큰 없이 관리자 API → 401');

  /* 3) 포털 + 혼자 해보기 */
  const visitor = await newActor('visitor');
  await visitor.page.goto(url(), { waitUntil: 'domcontentloaded' });
  const card = visitor.page.locator(`#labs .ptl-topic[data-lab="${LAB_ID}"]`);
  await card.waitFor();
  check((await card.locator('.kit-sec').count()) === entry.sections.length, `포털에 ${LAB_ID} 카드와 섹션 ${entry.sections.length}개가 보여요`);
  await visitor.page.waitForFunction(() => [...document.images].every((i) => i.complete), undefined, { timeout: 30000 }).catch(() => {});
  await shot(visitor.page, '01-portal');
  await visitor.page.goto(url(`lab/?lab=${LAB_ID}`), { waitUntil: 'domcontentloaded' });
  await visitor.page.waitForFunction(() => document.querySelector('.pl [data-pl="viewport"] img')?.complete && document.querySelector('.pl [data-pl="hotspot"]'));
  const natural = await visitor.page.evaluate(() => {
    const img = document.querySelector('.pl [data-pl="viewport"] img');
    return `${img.naturalWidth}x${img.naturalHeight}`;
  });
  check(natural === `${lab.viewport.w}x${lab.viewport.h}`, `혼자 해보기 첫 화면 이미지 ${natural}`);
  await shot(visitor.page, '02-solo-first');
  await visitor.context.close();

  /* 4) 강사: 잘못된 키 → 오류, 올바른 키 → 로그인, 클래스 생성 */
  const instructor = await newActor('instructor');
  expectedStatuses.add('instructor:401');
  await instructor.page.goto(url('admin/'), { waitUntil: 'domcontentloaded' });
  await instructor.page.locator('#adminKey').fill('this-is-not-the-key');
  await instructor.page.locator('#loginSubmit').click();
  await instructor.page.waitForResponse((r) => r.url().endsWith('/api/admin/login'));
  await sleep(500);
  check(!(await instructor.page.locator('#newClass').count()), '잘못된 강사 키는 로그인되지 않아요');
  await instructor.page.locator('#adminKey').fill(KEY);
  await instructor.page.locator('#loginSubmit').click();
  await instructor.page.locator('#newClass').waitFor();
  adminToken = await token(instructor.page, 'admin');
  check(Boolean(adminToken), '강사 로그인 성공 (토큰 보관)');
  classId = await createClassUi(instructor.page, { title: TITLE, labTitle: entry.title });
  check(Boolean(classId), `클래스 생성: ${classId} (${TITLE})`);
  await setEnrollmentUi(instructor.page, true);
  const firstSection = lab.sections[0];
  await setGateUi(instructor.page, firstSection.id, true);
  await until(async () => (await apiFetch('/api/classes/open')).json?.classes?.some((c) => c.id === classId), { message: '공개 목록에 등록 열림 반영' });
  check(true, '등록 열림 → 공개 목록에 보여요');

  /* 5) 수강생 2명(각자 다른 브라우저 컨텍스트) 참여 + 진행 */
  const join = async (actor, nick) => {
    await actor.page.goto(url(`join/?class=${classId}`), { waitUntil: 'domcontentloaded' });
    await actor.page.locator('#nick').fill(nick);
    await actor.page.locator('#submit').click();
    await actor.page.waitForURL((u) => u.pathname.endsWith('/lab/'), { timeout: 30000 });
    await waitPhase(actor.page, 'play', 30000);
    studentTokens[nick] = await token(actor.page, 'student');
  };
  const studentA = await newActor('studentA');
  const studentB = await newActor('studentB');
  await join(studentA, NICK_A);
  await join(studentB, NICK_B);
  check(studentTokens[NICK_A] && studentTokens[NICK_B] && studentTokens[NICK_A] !== studentTokens[NICK_B], '수강생 2명이 서로 다른 컨텍스트에서 참여했어요');
  const dupe = await apiFetch(`/api/classes/${classId}/join`, { method: 'POST', body: { nickname: NICK_A.toUpperCase() } });
  check(dupe.status === 409 && dupe.json?.code === 'nickname_taken', `중복 닉네임 거절 (${dupe.status} ${dupe.json?.code})`);

  const A_TARGET = 10;
  const B_TARGET = 4;
  await playUntil(studentA.page, lab, A_TARGET);
  await playUntil(studentB.page, lab, B_TARGET);
  check(Number((await dataset(studentA.page)).done) === A_TARGET && Number((await dataset(studentB.page)).done) === B_TARGET, `A 가 ${A_TARGET}개, B 가 ${B_TARGET}개 액션을 눌러 진행 (엄격: 틀린 클릭은 오답)`);
  await missClick(studentB.page, lab);
  await missClick(studentB.page, lab);
  await until(async () => (await missCount(studentB.page)) >= 2, { message: '오답 카운트' });
  check(Number((await dataset(studentB.page)).done) === B_TARGET, '빗나간 클릭은 진행을 올리지 않고 오답으로만 집계돼요');
  await shot(studentA.page, '03-student-in-lab');

  /* 6) 학생 토큰 ↔ 관리자 API, 관리자 토큰 ↔ 학생 API */
  const asStudent = await apiFetch('/api/admin/classes', { bearer: studentTokens[NICK_A] });
  check([401, 403].includes(asStudent.status), `수강생 토큰으로 관리자 API → ${asStudent.status} ${asStudent.json?.code ?? ''}`);
  const asAdminOnMe = await apiFetch('/api/me', { bearer: adminToken });
  check([401, 403].includes(asAdminOnMe.status), `강사 토큰으로 수강생 API(/api/me) → ${asAdminOnMe.status}`);
  const forged = await apiFetch('/api/me', { bearer: `${studentTokens[NICK_A].slice(0, -3)}abc` });
  check(forged.status === 401, `변조한 토큰 → ${forged.status}`);

  /* 7) 다른 컨텍스트의 강사 명단에서 실시간 진행 확인 */
  const viewer = await newActor('roster', { width: 1440, height: 1000 });
  await viewer.page.goto(url('admin/'), { waitUntil: 'domcontentloaded' });
  await viewer.page.locator('#adminKey').fill(KEY);
  await viewer.page.locator('#loginSubmit').click();
  await viewer.page.locator('#newClass').waitFor();
  await viewer.page.goto(url(`admin/?class=${classId}`), { waitUntil: 'domcontentloaded' });
  await rowOf(viewer.page, NICK_A).first().waitFor();
  const rowA = await waitRow(viewer.page, NICK_A, (r) => r.pct.startsWith(`${A_TARGET}/`), { timeout: 30000, message: 'A 진도' });
  const rowB = await waitRow(viewer.page, NICK_B, (r) => r.pct.startsWith(`${B_TARGET}/`), { timeout: 30000, message: 'B 진도' });
  check(true, `강사 명단(다른 컨텍스트): ${NICK_A} ${rowA.pct} · ${rowA.status} / ${NICK_B} ${rowB.pct} · ${rowB.status}`);
  const detail = await apiFetch(`/api/admin/classes/${classId}`, { bearer: adminToken });
  const byNick = Object.fromEntries((detail.json?.roster ?? []).map((p) => [p.nickname, p]));
  check(byNick[NICK_B]?.metrics?.misses >= 2 && byNick[NICK_A]?.progress?.doneActions === A_TARGET, `API 도 같은 값 (B 오답 ${byNick[NICK_B]?.metrics?.misses}, A 완료 ${byNick[NICK_A]?.progress?.doneActions})`);

  /* 8) 섹션 끝 → 게이트 → 계속 */
  const firstEnd = flat.filter((f) => f.sectionId === firstSection.id).length;
  await playUntil(studentA.page, lab, firstEnd);
  await until(async () => ['sectionDone', 'ready', 'paused'].includes((await dataset(studentA.page)).phase), { message: '섹션 완료 화면' });
  check(Number((await dataset(studentA.page)).done) === firstEnd, `A 가 첫 섹션(${firstEnd}개)을 끝냈어요 → 다음 섹션은 게이트 대기`);
  await waitRow(viewer.page, NICK_A, (r) => r.pct.startsWith(`${firstEnd}/`) && r.doneSections >= 1, { timeout: 30000, message: 'A 섹션 완료' });
  await shot(viewer.page, '04-instructor-roster', { fullPage: true });
  const nextSection = lab.sections[1];
  await viewer.page.locator(`[data-gate="${nextSection.id}"]`).check();
  await until(async () => {
    const button = studentA.page.locator('.pl-screen [data-act="continue"]');
    return (await button.count()) && !(await button.isDisabled());
  }, { timeout: 30000, message: '다음 섹션 게이트가 열렸는지' });
  await continueFromScreen(studentA.page);
  await waitPhase(studentA.page, 'play');
  check(true, '강사가 다음 섹션 게이트를 열자 수강생 A 가 이어서 진행해요');

  /* 9) 등록 닫기 */
  await viewer.page.locator('#enrollToggle').uncheck();
  await until(async () => !(await apiFetch('/api/classes/open')).json?.classes?.some((c) => c.id === classId), { message: '등록 닫힘' });
  const lateJoin = await apiFetch(`/api/classes/${classId}/join`, { method: 'POST', body: { nickname: `늦은${stamp.slice(-3)}` } });
  check(lateJoin.status === 403 && lateJoin.json?.code === 'enrollment_closed', `등록 닫기 후 참여 거절 (${lateJoin.status} ${lateJoin.json?.code})`);
} catch (error) {
  problems.push(`예외: ${error.message.split('\n').slice(0, 3).join(' | ')}`);
  console.log(`✖ 예외: ${error.message.split('\n').slice(0, 3).join(' | ')}`);
}

/* 10) 정리: 참가자 삭제 + 클래스 보관 (클래스 삭제 API 는 없어서 보관본이 남아요) */
if (classId && adminToken) {
  try {
    // 삭제된 참가자의 화면이 계속 폴링하면 401 이 나는 게 정상이에요
    for (const actor of ['studentA', 'studentB']) expectedStatuses.add(`${actor}:401`);
    const detail = await apiFetch(`/api/admin/classes/${classId}`, { bearer: adminToken });
    const roster = detail.json?.roster ?? [];
    for (const p of roster) await apiFetch(`/api/admin/classes/${classId}/participants/${p.id}`, { method: 'DELETE', bearer: adminToken });
    const archived = await apiFetch(`/api/admin/classes/${classId}`, { method: 'PATCH', bearer: adminToken, body: { archived: true } });
    check(archived.status === 200 && archived.json?.class?.archived === true, `정리: 참가자 ${roster.length}명 삭제 + 클래스 보관(archive) 처리`);
    const after = await apiFetch('/api/me', { bearer: studentTokens[NICK_A] });
    check(after.status === 401, `삭제된 참가자의 토큰은 이후 401 (${after.status})`);
  } catch (error) {
    check(false, `정리 실패: ${error.message}`);
  }
}

/* 11) 마지막: 로그인 속도 제한 (IP 당 1분 5회). 직전 로그인 이후 한 창이 지나도록 기다렸다가 확인해요. */
try {
  await sleep(62000);
  const statuses = [];
  let retryAfter = 0;
  for (let i = 0; i < 7; i++) {
    const res = await apiFetch('/api/admin/login', { method: 'POST', body: { key: `wrong-key-attempt-${i}` } });
    statuses.push(res.status);
    if (res.status === 429) {
      retryAfter = res.json?.retryAfterSec ?? Number(res.headers.get('retry-after'));
      break;
    }
  }
  check(statuses.slice(0, 5).every((s) => s === 401) && statuses.at(-1) === 429, `잘못된 키는 401, 5회 넘으면 429 (${statuses.join(', ')}) retryAfterSec=${retryAfter}`);
  await sleep((retryAfter + 3) * 1000);
  const login = await apiFetch('/api/admin/login', { method: 'POST', body: { key: KEY } });
  check(login.status === 200 && Boolean(login.json?.token), `제한이 풀린 뒤 올바른 키로 다시 로그인 (${login.status})`);
} catch (error) {
  check(false, `속도 제한 확인 실패: ${error.message}`);
}

check(watched.length === 0, `브라우저 콘솔 오류·CORS·404·실패 요청 0건${watched.length ? ` — ${watched.slice(0, 6).join(' | ')}` : ''}`);
await Promise.race([browser.close(), sleep(8000)]);
console.log(problems.length ? `\n실패 ${problems.length}건 — 스크린샷: ${OUT}` : `\n모두 통과 — 스크린샷: ${OUT}`);
process.exit(problems.length ? 1 : 0);
