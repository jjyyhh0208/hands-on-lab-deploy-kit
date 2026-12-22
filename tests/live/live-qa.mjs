// 배포된 사이트 + 실제 API 전체 라이브 검수 (손들기 · 뒤로가기 · 섹션 소개 · 전 구간 완주 · 화면 오버플로). 아무것도 stub 하지 않아요.
//   LIVE_ADMIN_KEY=<강사 키> node tests/live/live-qa.mjs https://<사이트> [--out dir] [--lab copilot-superapp] [--no-ratelimit]
// 강사 키는 환경 변수로만 받아요(명령줄/파일/로그에 남기지 않음). 만든 클래스는 마지막에 참가자 삭제 + 보관(archive) 처리해요.
// 강사 로그인은 UI 로 2번(잘못된 키 1번 포함)만 쓰고, 로그인 속도 제한(IP 당 1분 5회) 확인은 맨 마지막이에요.
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { matchInput } from '../../assets/player/model.js';
import { launchBrowser } from '../e2e/lib/env.mjs';
import { measurePopup, openPopupAt } from '../e2e/lib/layoutcheck.mjs';
import { freeze, measureOverflow, resize } from '../e2e/lib/overflow.mjs';
import { ROOT } from '../e2e/lib/site.mjs';
import { api, callApi, clickAt, continueFromScreen, counters, createClassUi, dataset, dismissPopup, flatActions, instructorLogin, missClick, passIntro, playAction, readRow, readyHotspot, rowOf, setEnrollmentUi, setGateUi, sleep, snapshot, until, waitPhase, waitRow, dialog } from '../e2e/lib/ui.mjs';
import { hit } from '../player/helpers.mjs';

const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const value = (name, fallback) => {
  const at = args.indexOf(name);
  return at > -1 ? args[at + 1] : fallback;
};
const KEY = process.env.LIVE_ADMIN_KEY;
let BASE = args.find((a) => /^https:\/\//.test(a));
if (!KEY || !BASE) {
  console.error('사용법: LIVE_ADMIN_KEY=<강사 키> node tests/live/live-qa.mjs https://<사이트> [--out dir] [--lab id] [--no-ratelimit]');
  process.exit(2);
}
BASE = BASE.replace(/\/+$/, '');
const OUT = value('--out', join(ROOT, '.tmp', 'live-qa'));
const LAB_ID = value('--lab', 'copilot-superapp');
mkdirSync(OUT, { recursive: true });

const tag = new Date().toISOString().slice(5, 16).replace(/[-:T]/g, '');
const TITLE = `live-qa ${tag}`;
const NICK = { s1: `완주${tag}`, s2: `일부${tag}`, s3: `손들기${tag}` };
const url = (path = '') => new URL(path, `${BASE}/`).href;

const problems = [];
const results = [];
const check = (ok, message) => {
  if (!ok) problems.push(message);
  results.push({ ok, message });
  console.log(`${ok ? '✔' : '✖'} ${message}`);
};
// 클래스(핸즈온) 화면이 닫힌 배포(config.js features.classMode=false, 기본)에서는 화면(UI) 단계 1~11 을 건너뛰고, 같은 서버 기능을 API 수준(tests/live/class-api.mjs)으로 점검해요.
let CLASS_UI = true;
const UI_STAGE = /^(1|2|3|4|5|6|7|7a|7b|8|9|10|11)\. /;
async function stage(name, fn) {
  if (!CLASS_UI && UI_STAGE.test(name)) {
    console.log(`\n── ${name}\n   (건너뜀: 클래스 화면이 닫혀 있어요 — features.classMode=false. 같은 서버 기능은 아래 "클래스 API 회귀" 단계가 점검해요)`);
    return;
  }
  console.log(`\n── ${name}`);
  try {
    await fn();
  } catch (error) {
    const message = String(error?.message ?? error).split('\n').slice(0, 3).join(' | ');
    problems.push(`${name}: 예외 — ${message}`);
    console.log(`✖ ${name} — 예외: ${message}`);
  }
}

const browser = await launchBrowser();
const watched = [];
const deliberate = new Set([401, 403, 409, 429]); // 일부러 일으킨 오류 응답 (잘못된 키, 권한 없음, 건너뛰기, 속도 제한 …)
const deliberateSeen = new Map();
const actors = [];
async function newActor(name, { width = 1440, height = 900, clipboard = false } = {}) {
  const context = await browser.newContext({ viewport: { width, height }, colorScheme: 'light', deviceScaleFactor: 1 });
  if (!flag('--real-fonts')) await context.route('https://cdn.jsdelivr.net/**', (route) => route.fulfill({ status: 200, contentType: 'text/css', body: '' }));
  if (clipboard) await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: BASE });
  context.setDefaultTimeout(45000);
  const page = await context.newPage();
  page.on('pageerror', (e) => watched.push(`[${name}] pageerror: ${e.message}`));
  page.on('console', (m) => m.type() === 'error' && !/Failed to load resource/.test(m.text()) && watched.push(`[${name}] console: ${m.text()}`));
  page.on('response', (r) => {
    if (r.status() < 400) return;
    if (deliberate.has(r.status())) deliberateSeen.set(`${name} ${r.status()}`, (deliberateSeen.get(`${name} ${r.status()}`) ?? 0) + 1);
    else watched.push(`[${name}] HTTP ${r.status()} ${r.request().method()} ${r.url()}`);
  });
  page.on('requestfailed', (r) => !/jsdelivr/.test(r.url()) && r.failure()?.errorText !== 'net::ERR_ABORTED' && watched.push(`[${name}] requestfailed ${r.method()} ${r.url()} ${r.failure()?.errorText}`)); // ERR_ABORTED = 새로고침(openSoloAt)으로 브라우저가 스스로 끊은 요청
  const actor = { name, context, page };
  actors.push(actor);
  return actor;
}
const shot = (page, name, options = {}) => page.screenshot({ path: join(OUT, `${name}.png`), ...options });
const token = (page, role) => page.evaluate((r) => JSON.parse(localStorage.getItem(`hl.${r}.token`) || 'null')?.token ?? null, role);

let apiBase = '';
async function apiFetch(path, { method = 'GET', body, bearer, origin } = {}) {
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
}

/** 폭 5 × 라이트/다크 10조합에서 오버플로/겹침 점검 (tests/e2e/lib/overflow.mjs 의 측정기 재사용). 끝나면 1440 라이트로 되돌려요. */
async function auditPage(page, label, { widths = [1920, 1440, 1024, 820, 390], schemes = ['light', 'dark'] } = {}) {
  const found = [];
  await freeze(page);
  for (const scheme of schemes) {
    for (const width of widths) {
      await resize(page, { width, scheme });
      const { violations } = await page.evaluate(measureOverflow);
      for (const v of violations) found.push(`${scheme} ${width}px [${v.kind}] ${v.what} — ${v.detail}`);
    }
  }
  await resize(page, { width: 1440, scheme: 'light' });
  check(found.length === 0, `오버플로 점검: ${label} (폭 ${widths.join('/')} × 라이트/다크)${found.length ? ` — ${found.length}건: ${found.slice(0, 3).join(' | ')}` : ''}`);
}

/* ───────── 상태 ───────── */
let lab = null;
let flat = [];
let entry = null;
let classId = null;
let instructor = null;
let adminToken = null;
let s1 = null;
let s2 = null;
let s3 = null;
const studentTokens = {};
const bounds = (sectionId) => {
  const list = flat.filter((f) => f.sectionId === sectionId);
  return { start: list[0].g, end: list.at(-1).g + 1 };
};
const adminApi = (fn, arg) => api(instructor.page, BASE, fn, arg);
const serverPart = async (nick) => (await adminApi((client, id) => client.admin.getClass(id), classId)).roster.find((p) => p.nickname === nick);
const snap = (actor) => snapshot(actor.page, BASE);
const triple = async (actor) => {
  const s = await snap(actor);
  return [s.participant.progress.doneActions, s.participant.metrics.misses, s.participant.metrics.hints];
};
const classView = async () => {
  await instructor.page.goto(url(`admin/?class=${classId}`), { waitUntil: 'domcontentloaded' });
  await instructor.page.locator('#enrollToggle').waitFor();
};

/** 입력 액션은 실제 수강생처럼 "복사 버튼 → 클립보드 → 붙여넣기" 로 통과해요. 나머지(클릭·파일 선택)는 공용 헬퍼를 써요. */
async function playOne(actor, g) {
  const { action, sectionId } = flat[g];
  const page = actor.page;
  if (action.kind !== 'input') return playAction(page, lab, g);
  if (await passIntro(page)) await waitPhase(page, 'play');
  await dismissPopup(page, { expect: Boolean(flat[g - 1]?.action.popup) });
  await waitPhase(page, 'play');
  const field = page.locator('.pl [data-pl="input"]');
  await field.waitFor({ state: 'visible' });
  const buttons = await page.locator('.pl-guide [data-pl="copyblock"] [data-act="copy"]').evaluateAll((nodes) => nodes.map((n) => n.dataset.copy));
  const text = buttons.find((t) => matchInput(action, t));
  if (text) {
    await page.locator('.pl-guide [data-pl="copyblock"] [data-act="copy"]').nth(buttons.indexOf(text)).click();
    await page.waitForFunction(async (want) => (await navigator.clipboard.readText()) === want, text, { timeout: 8000 });
    await field.fill('');
    await field.focus();
    await page.keyboard.press('Control+V');
    actor.pastes = (actor.pastes ?? 0) + 1;
  } else {
    await field.fill(action.value ?? 'hello');
    await field.press(action.box?.[3] >= 110 ? 'Control+Enter' : 'Enter');
    actor.typed = (actor.typed ?? 0) + 1;
  }
  const next = flat[g + 1];
  if (next && next.sectionId === sectionId) await page.waitForFunction((n) => document.querySelector('.pl')?.dataset.done === String(n), g + 1, { timeout: 15000 });
  else await page.waitForFunction((n) => document.querySelector('.pl')?.dataset.done === String(n) && document.querySelector('.pl')?.dataset.phase !== 'play', g + 1, { timeout: 15000 });
}
async function playTo(actor, target) {
  for (;;) {
    if (await passIntro(actor.page)) await waitPhase(actor.page, 'play');
    const state = await dataset(actor.page);
    const done = Number(state.done);
    if (done >= target || state.phase !== 'play') return state;
    try {
      await playOne(actor, done);
    } catch (error) {
      const f = flat[done];
      error.message = `${String(error.message).split('\n')[0]}  [액션 #${done} ${f?.stepId}/${f?.ai} ${f?.action?.kind}; 플레이어 ${JSON.stringify(await dataset(actor.page).catch(() => ({})))}]`;
      throw error;
    }
  }
}

/* ───────── 손들기 / 복습 헬퍼 ───────── */
const helpState = (actor) => dataset(actor.page).then((d) => d.help);
const waitHelp = (actor, state, timeout = 9000) => actor.page.waitForFunction((s) => document.querySelector('.pl')?.dataset.help === s, state, { timeout });
const serverHelp = async (actor) => (await snap(actor)).participant.help;
async function setHand(actor, locator, want) {
  for (let attempt = 0; attempt < 5; attempt++) {
    await until(async () => !(await locator.isDisabled()), { timeout: 12000, message: '도움 요청 버튼이 다시 켜지지 않았어요' });
    if ((await helpState(actor)) === want) return;
    await locator.click();
    try {
      await waitHelp(actor, want, 3500);
      return;
    } catch {}
  }
  throw new Error(`손들기 상태가 ${want} 로 바뀌지 않았어요 (지금 ${await helpState(actor)})`);
}
const screenHelp = (actor) => actor.page.locator('.pl-screen [data-act="help"]');
const guideHelp = (actor) => actor.page.locator('[data-pl="guide"] [data-act="help"]');
const handLine = (nick) => rowOf(instructor.page, nick).first().locator('.adm-handline');
const waitReview = async (actor, expectedPhase) => {
  await waitPhase(actor.page, expectedPhase);
  await actor.page.waitForFunction(() => document.querySelector('.pl')?.dataset.review === 'true');
};
const waitLive = async (actor, expectedPhase) => {
  await waitPhase(actor.page, expectedPhase);
  await actor.page.waitForFunction(() => document.querySelector('.pl')?.dataset.review === 'false');
};
const press = async (actor, key) => {
  await actor.page.evaluate(() => document.activeElement?.blur?.());
  await actor.page.keyboard.press(key);
};

/* ═════════════════════════ 0. 사이트 · 설정 · 새 랩 파일 ═════════════════════════ */
await stage('0. 사이트와 새 랩(Lab 1) 파일', async () => {
  const rootRes = await fetch(url());
  check(rootRes.status === 200, `사이트 루트 200 (${BASE})`);
  const config = await (await fetch(url('assets/js/shared/config.js'))).text();
  apiBase = /apiBase:\s*'(https:\/\/[^']+)'/.exec(config)?.[1] ?? '';
  CLASS_UI = /features:\s*\{\s*classMode:\s*true\s*\}/.test(config) || flag('--class-ui');
  check(true, `클래스(핸즈온) 화면: ${CLASS_UI ? '켜짐 — 화면 단계까지 전부 점검' : '닫힘(features.classMode=false) — 화면 단계는 건너뛰고 API 수준 회귀로 대체'}`);
  check(/^https:\/\/[^/]+$/.test(apiBase), `config.js 의 apiBase 는 경로 없는 https 오리진 (${apiBase || '비어 있음 = mock 모드!'})`);
  if (!apiBase) throw new Error('apiBase 가 비어 있어요');
  const indexRes = await fetch(url('labs/index.json'));
  check(indexRes.status === 200 && /no-cache/.test(indexRes.headers.get('cache-control') ?? ''), `labs/index.json 200, Cache-Control: ${indexRes.headers.get('cache-control')}`);
  const manifest = await indexRes.json();
  entry = manifest.labs.find((l) => l.id === LAB_ID);
  check(Boolean(entry), `매니페스트에 ${LAB_ID} 가 있어요`);
  check(entry.totals.sections === 3 && entry.totals.steps === 43 && entry.totals.actions === 76, `매니페스트 합계: 섹션 ${entry.totals.sections} · 스텝 ${entry.totals.steps} · 액션 ${entry.totals.actions} (기대 3 · 43 · 76)`);
  const labRes = await fetch(url(`labs/${LAB_ID}/lab.json`));
  check(labRes.status === 200 && /json/.test(labRes.headers.get('content-type') ?? '') && /no-cache/.test(labRes.headers.get('cache-control') ?? ''), `lab.json 200 ${labRes.headers.get('content-type')} / ${labRes.headers.get('cache-control')}`);
  lab = await labRes.json();
  flat = flatActions(lab);
  check(flat.length === 76 && lab.viewport.w === 1600 && lab.viewport.h === 1000, `lab.json: 액션 ${flat.length}개, 화면 ${lab.viewport.w}x${lab.viewport.h}`);
  check(lab.sections.every((s) => s.intro?.title), `섹션 소개 ${lab.sections.filter((s) => s.intro).length}/3개: ${lab.sections.map((s) => s.intro?.title).join(' / ')}`);
  // 팝업 기능이 들어간 파일들: 라이브 응답이 저장소 파일과 바이트 단위로 같고(= 이번 배포본), 캐시되지 않는지
  const sha = (buf) => createHash('sha256').update(buf).digest('hex').slice(0, 12);
  for (const file of ['assets/player/popup.js', 'assets/player/player.css', 'assets/player/guide.js', 'assets/player/player.js', 'assets/player/model.js', `labs/${LAB_ID}/lab.json`]) {
    const res = await fetch(url(file));
    const live = Buffer.from(await res.arrayBuffer());
    const same = sha(live) === sha(readFileSync(join(ROOT, file)));
    check(res.status === 200 && same && /no-cache/.test(res.headers.get('cache-control') ?? ''), `${file}: ${res.status}, 저장소와 ${same ? '동일' : '다름!'}, ${res.headers.get('content-type')}, Cache-Control ${res.headers.get('cache-control')}`);
  }
  const rawLab = JSON.stringify(lab);
  check(!rawLab.includes('저장소 오류') && !rawLab.includes('컨텍스트 목록에 올라간 결과 화면은 담지 못했어요'), '공개 lab.json 에 지운 데모 오류 문구("저장소 오류" · "컨텍스트 목록에 올라간 결과 화면은 담지 못했어요")가 없어요');
  const stepNotes = (id) => lab.sections.flatMap((s) => s.steps).find((s) => s.id === id)?.body.filter((b) => b.t === 'note').map((b) => b.html) ?? [];
  check(stepNotes('1-3-03').length === 0, `1-3-03 에는 note 가 없어요 (${stepNotes('1-3-03').length}개)`);
  check(stepNotes('1-3-04').length === 1 && /다른 인사 문서/.test(stepNotes('1-3-04')[0]), '1-3-04 에는 "다른 인사 문서" 경고 note 1개만 남았어요');
  check(stepNotes('1-3-06').some((n) => /데모 환경에는 관련 메일과 일정이 없어서/.test(n)), '1-3-06 데모 환경 안내 note 가 남아 있어요');
  check(stepNotes('1-3-09').some((n) => /데모 환경에는 성과평가 관련 메일과 일정이 없어서/.test(n)), '1-3-09 데모 환경 안내 note 가 남아 있어요');
  const popups = flat.filter((f) => f.action.popup);
  check(popups.length === 1 && popups[0].stepId === '1-3-05' && popups[0].ai === 0 && /채팅과 Cowork/.test(popups[0].action.popup.title), `팝업이 달린 액션: ${popups.map((p) => `${p.stepId}/${p.ai} "${p.action.popup.title}"`).join(', ')} (기대: 1-3-05/0 하나)`);
  const compareInBody = lab.sections.flatMap((s) => s.steps).find((s) => s.id === '1-3-05')?.body.some((b) => b.t === 'compare');
  check(compareInBody === false, '1-3-05 본문에서 비교 카드가 팝업으로 옮겨졌어요 (본문에는 없음)');
  const images = new Set();
  for (const f of flat) {
    images.add(f.action.img);
    if (f.action.wait) images.add(f.action.wait.img);
    if (f.action.choices?.selectedImg) images.add(f.action.choices.selectedImg);
  }
  if (lab.thumbnail) images.add(lab.thumbnail);
  if (entry.thumbnail) images.add(entry.thumbnail.replace(`labs/${LAB_ID}/`, ''));
  let bad = 0;
  let shotCache = '';
  for (const img of images) {
    const res = await fetch(url(`labs/${LAB_ID}/${img}`));
    shotCache = res.headers.get('cache-control') ?? '';
    if (res.status !== 200 || !/image\/png/.test(res.headers.get('content-type') ?? '')) bad++;
  }
  check(bad === 0, `캡처 이미지 ${images.size}장 모두 200 image/png (이상 ${bad}장, shots Cache-Control: ${shotCache})`);
  const sample = await fetch(url(`labs/${LAB_ID}/shots/1-3-045.png`));
  check(sample.status === 404, `이전 캡처(1-3-045.png)는 더 이상 없어요 (${sample.status})`);
  check([...images].every((i) => /^shots\//.test(i)), '모든 이미지가 shots/ 아래에 있어요');
});

await stage('0b. API: 새 엔드포인트와 CORS', async () => {
  const health = await apiFetch('/api/health');
  check(health.status === 200 && health.json?.status === 'ok' && health.json?.checks?.storage === 'ok', `/api/health 200 ${health.text.slice(0, 100)}`);
  check(!health.text.includes(KEY), 'health 응답에 강사 키가 없어요');
  const help = await apiFetch('/api/me/help', { method: 'POST', body: { raised: true }, origin: BASE });
  check(help.status === 401, `POST /api/me/help 토큰 없음 → ${help.status} (404 가 아니에요)`);
  const resolve = await apiFetch('/api/admin/classes/c_x/participants/p_x/help/resolve', { method: 'POST', origin: BASE });
  check(resolve.status === 401, `POST …/help/resolve 토큰 없음 → ${resolve.status} (404 가 아니에요)`);
  for (const path of ['/api/me/help', '/api/admin/classes/c_x/participants/p_x/help/resolve']) {
    const pre = await fetch(`${apiBase}${path}`, { method: 'OPTIONS', headers: { Origin: BASE, 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'content-type,authorization' } });
    const allowHeaders = (pre.headers.get('access-control-allow-headers') ?? '').toLowerCase();
    check(pre.headers.get('access-control-allow-origin') === BASE && allowHeaders.includes('authorization') && allowHeaders.includes('content-type'), `preflight ${path} → ${pre.status}, 허용 오리진 ${pre.headers.get('access-control-allow-origin')}, 허용 헤더 ${allowHeaders || '없음'}`);
  }
  const evil = await fetch(`${apiBase}/api/me/help`, { method: 'OPTIONS', headers: { Origin: 'https://evil.example', 'Access-Control-Request-Method': 'POST' } });
  check(!evil.headers.get('access-control-allow-origin'), `다른 오리진 preflight 는 허용 헤더 없음 (${evil.status})`);
});

/* ═════════════════════════ 0c. 클래스 API 수준 회귀 (클래스 화면이 닫혀 있을 때) ═════════════════════════ */
if (!CLASS_UI) {
  console.log('\n── 0c. 클래스 API 회귀: 강사 키로 임시 클래스 → 입장 → 76액션 진행 → 손들기 → 권한 경계 → 종료 → 정리 (tests/live/class-api.mjs)');
  const run = spawnSync(process.execPath, [fileURLToPath(new URL('./class-api.mjs', import.meta.url)), BASE], { env: process.env, encoding: 'utf8', timeout: 300000 });
  const lines = `${run.stdout ?? ''}${run.stderr ?? ''}`.split('\n').filter((l) => /✔|✖|통과|실패|^\s*- /.test(l));
  for (const line of lines) console.log(`   ${line}`);
  const summary = /통과 (\d+)\/(\d+)/.exec(run.stdout ?? '');
  check(run.status === 0, `클래스 API 회귀${summary ? ` ${summary[1]}/${summary[2]} 통과` : ''} (종료 코드 ${run.status})`);
}

/* ═════════════════════════ 1. 강사 · 클래스 · 수강생 3명 ═════════════════════════ */
await stage('1. 강사 로그인(잘못된 키 거절) → 클래스 생성 → 참여 열기 → 수강생 3명 참여', async () => {
  instructor = await newActor('instructor');
  await instructor.page.goto(url('admin/'), { waitUntil: 'domcontentloaded' });
  await instructor.page.locator('#adminKey').fill('this-is-not-the-key');
  await instructor.page.locator('#loginSubmit').click();
  await instructor.page.waitForResponse((r) => r.url().endsWith('/api/admin/login'));
  await sleep(600);
  check((await instructor.page.locator('#newClass').count()) === 0, '잘못된 강사 키는 거절돼요');
  await instructor.page.locator('#adminKey').fill(KEY);
  await instructor.page.locator('#loginSubmit').click();
  await instructor.page.locator('#newClass').waitFor();
  adminToken = await token(instructor.page, 'admin');
  check(Boolean(adminToken), '강사 로그인 성공');
  classId = await createClassUi(instructor.page, { title: TITLE, labTitle: entry.title });
  check(Boolean(classId), `클래스 생성(HR Lab 1): ${classId} — ${TITLE}`);
  await setEnrollmentUi(instructor.page, true);
  await until(async () => (await apiFetch('/api/classes/open')).json?.classes?.some((c) => c.id === classId), { message: '공개 목록에 등록 열림 반영' });
  check(true, '참여 열기 → 공개 목록에 보여요 (게이트는 모두 닫힘)');

  const join = async (actor, nick) => {
    await actor.page.goto(url(`join/?class=${classId}`), { waitUntil: 'domcontentloaded' });
    await actor.page.locator('#nick').fill(nick);
    await actor.page.locator('#submit').click();
    await actor.page.waitForURL((u) => u.pathname.endsWith('/lab/'), { timeout: 40000 });
    await waitPhase(actor.page, 'ready', 40000);
    studentTokens[nick] = await token(actor.page, 'student');
  };
  s1 = await newActor('student-완주', { clipboard: true });
  s2 = await newActor('student-일부');
  s3 = await newActor('student-손들기');
  await join(s1, NICK.s1);
  await join(s2, NICK.s2);
  await join(s3, NICK.s3);
  check(new Set(Object.values(studentTokens)).size === 3, '수강생 3명이 서로 다른 브라우저 컨텍스트에서 참여했어요');
  const dupe = await apiFetch(`/api/classes/${classId}/join`, { method: 'POST', body: { nickname: NICK.s1.toUpperCase() } });
  check(dupe.status === 409 && dupe.json?.code === 'nickname_taken', `중복 닉네임 거절 (${dupe.status} ${dupe.json?.code})`);
  const cls = await adminApi((client, id) => client.admin.getClass(id), classId);
  check(cls.roster.length === 3 && cls.roster.every((p) => p.status === 'waiting_gate' && p.progress.totalActions === 76), `서버: 3명 모두 대기(waiting_gate), 총 액션 ${cls.roster[0]?.progress.totalActions}`);
  await classView();
  await rowOf(instructor.page, NICK.s3).first().waitFor();
});

/* ═════════════════════════ 2. 손들기 (게이트 닫힌 대기 화면에서) ═════════════════════════ */
await stage('2. 손들기 ①: 대기 화면에서 손 들기 → 강사 명단 · 해결 → 학생 확인 → 해결 직후 다시 들기', async () => {
  await setHand(s3, screenHelp(s3), 'raised');
  check(/강사에게 알렸어요/.test(await s3.page.locator('.pl-screen .pl-helpstatus').innerText()), '학생: "강사에게 알렸어요" (서버 확정 뒤에 표시)');
  const help = await serverHelp(s3);
  check(help.raised === true && help.count === 1 && Boolean(help.sectionId) && Boolean(help.since), `서버: raised · count 1 · ${help.sectionId}/${help.stepId}`);
  check((await triple(s3)).join() === '0,0,0', '진행·오답·힌트에는 영향 없음 (0,0,0)');

  const line = handLine(NICK.s3);
  await line.waitFor({ state: 'visible', timeout: 12000 });
  const lineText = await line.innerText();
  check(/손 들었어요/.test(lineText) && /방금|초째|분째/.test(lineText), `강사 명단 2~3초 내: "${lineText.replace(/\s+/g, ' ').trim()}"`);
  const firstRow = await instructor.page.locator('.adm-row').first().innerText();
  check(firstRow.includes(NICK.s3), '손 든 학생이 명단 맨 위로 올라와요');
  check((await instructor.page.locator('[data-f="tile-hand"]').innerText()).replace(/\s+/g, '') === '1명', '요약 타일: 손 든 학생 1명');
  check((await instructor.page.locator('[data-filter="hand"] b').innerText()) === '1', '필터 칩 "도움 필요 1"');
  check(/^\(손 1\) /.test(await instructor.page.title()), `탭 제목: ${await instructor.page.title()}`);
  await shot(instructor.page, '05-roster-hand-raised', { fullPage: true });
  await auditPage(instructor.page, '강사 클래스 화면 · 손 든 학생 있음');

  await line.locator('[data-act="resolve"]').click();
  await until(async () => !(await line.isVisible()), { timeout: 12000, message: '해결하면 손 든 줄이 사라져요' });
  check((await instructor.page.locator('[data-f="tile-hand"]').innerText()).replace(/\s+/g, '') === '0명' && !/^\(손/.test(await instructor.page.title()), '해결 후 타일 0명 · 탭 제목 원복');
  await s3.page.locator('.pl-screen .pl-helpstatus--ok, [data-pl="guide"] .pl-helpstatus--ok').first().waitFor({ timeout: 12000 });
  check(/강사가 확인했어요/.test(await s3.page.locator('.pl .pl-helpstatus--ok').first().innerText()), '학생: "강사가 확인했어요"');
  check((await helpState(s3)) === 'idle', '학생 화면 상태: idle');

  await setHand(s3, screenHelp(s3), 'raised'); // 해결 직후 다시 손들기 (강사의 해결은 학생의 3초 제한에 영향 없음)
  const again = await serverHelp(s3);
  check(again.raised === true && again.count === 2, `해결 직후 다시 손들기 → count ${again.count}`);
  await handLine(NICK.s3).waitFor({ state: 'visible', timeout: 12000 });
  await handLine(NICK.s3).locator('[data-act="resolve"]').click();
  await until(async () => !(await handLine(NICK.s3).isVisible()), { timeout: 12000 });
  await s3.page.locator('.pl .pl-helpstatus--ok').first().waitFor({ timeout: 12000 });
  check(true, '두 번째 요청도 해결 → 학생에게 확인 안내');
});

/* ═════════════════════════ 3. 게이트 1-1 → 소개 화면 → 일부 진행 ═════════════════════════ */
await stage('3. 게이트 1-1 개방 → 섹션 소개 "시작하기"는 서버 진도에 기록되지 않아요', async () => {
  await setGateUi(instructor.page, '1-1', true);
  for (const actor of [s1, s2, s3]) await continueFromScreen(actor.page);
  for (const actor of [s1, s2, s3]) await waitPhase(actor.page, 'intro');
  const title = (await s1.page.locator('.pl-intro__title').innerText()).trim();
  check(title === lab.sections[0].intro.title, `섹션 1 소개 화면: "${title}"`);
  check((await s1.page.locator('.pl-intro [data-act="start-section"]').count()) === 1 && (await s1.page.locator('[data-act="go-prev"]').count()) === 0, '소개에 "시작하기"만 있고 이전 단계는 없어요');
  await auditPage(s1.page, `플레이어 · 섹션 1 소개 (${title})`);
  await shot(s1.page, '06-intro-1-1');
  const before = await triple(s1);
  check(await passIntro(s1.page), '"시작하기" 누름');
  await waitPhase(s1.page, 'play');
  check((await triple(s1)).join() === before.join(), `시작하기는 서버 진행도에 안 들어가요 (${before.join(',')} 그대로)`);
  await passIntro(s2.page);
  await waitPhase(s2.page, 'play');
  await passIntro(s3.page);
  await waitPhase(s3.page, 'play');
});

/* ═════════════════════════ 4. 수강생 1: 섹션 1 (오답 · 건너뛰기 409) → 완주 시작 ═════════════════════════ */
await stage('4. 완주 수강생: 틀린 클릭=오답, 건너뛰기=409, 섹션 1 끝까지', async () => {
  await missClick(s1.page, lab);
  await s1.page.waitForFunction(() => document.querySelector('[data-pl="misses"] b')?.textContent === '1');
  const ahead = flat[3];
  const skip = await callApi(s1.page, BASE, (client, a) => client.me.progress({ sectionId: a.sectionId, stepId: a.stepId, actionIndex: a.ai, event: 'action' }), ahead);
  check(skip.ok === false && skip.status === 409 && skip.code === 'cursor_mismatch', `건너뛰기는 409 cursor_mismatch (${skip.status} ${skip.code})`);
  check((await triple(s1)).join() === '0,1,0', '서버: 진행 0 · 오답 1 · 힌트 0');

  const end = bounds('1-1').end;
  await playTo(s1, end);
  await waitPhase(s1.page, 'sectionDone');
  const s = await snap(s1);
  check(s.participant.progress.doneActions === end && s.participant.metrics.misses === 1, `섹션 1 완료 ${end}/76, 오답 1`);
  check(/강사가 다음 섹션을 열 때까지/.test(await s1.page.locator('.pl-waitbox').innerText()), '섹션 완료 → 다음 게이트 대기 화면');
  await waitRow(instructor.page, NICK.s1, (r) => r.status === '대기 중' && r.pct.startsWith(`${end}/76`) && r.doneSections === 1, { timeout: 30000, message: '명단: 섹션 1 완료 · 대기 중' });
  check(true, `강사 명단: ${NICK.s1} ${end}/76 · 대기 중 · 완료 섹션 1`);
});

/* ═════════════════════════ 5. 뒤로가기(복습) — 수강생 2 ═════════════════════════ */
await stage('5. 뒤로가기: 복습은 읽기 전용, 지금 지점 너머 불가, 새로고침 복귀, 섹션 소개 다시 보기', async () => {
  const N = 6;
  await playTo(s2, N);
  check(Number((await dataset(s2.page)).done) === N, `수강생 2: ${N}개 진행`);
  const before = await triple(s2);
  const prev = s2.page.locator('.pl-tool--prev');
  await prev.click();
  await waitReview(s2, 'review');
  check(/복습 중이에요 · 읽기 전용/.test(await s2.page.locator('.pl-reviewbar').innerText()), '복습 중: "복습 중이에요 · 읽기 전용" 바');
  check(/지금 단계로 돌아가기/.test(await s2.page.locator('.pl-reviewbar').innerText()), '"지금 단계로 돌아가기" 버튼');
  const screenCounters = await counters(s2.page);
  await missClick(s2.page, lab);
  const box = flat[0].action.box;
  const vp = await s2.page.locator('[data-pl="viewport"]').boundingBox();
  await s2.page.mouse.click(vp.x + ((box[0] + box[2] / 2) / lab.viewport.w) * vp.width, vp.y + ((box[1] + box[3] / 2) / lab.viewport.h) * vp.height);
  await sleep(1200);
  check(JSON.stringify(await counters(s2.page)) === JSON.stringify(screenCounters), `복습 중 클릭(핫스팟 안/밖)은 화면의 오답 수를 바꾸지 않아요 (${JSON.stringify(screenCounters)})`);
  check((await triple(s2)).join() === before.join(), `서버 진행/오답/힌트도 그대로 (${before.join(',')})`);
  check((await dataset(s2.page)).phase === 'review', '여전히 복습 화면');
  await shot(s2.page, '07-review-mode');

  await press(s2, ']');
  for (let i = 0; i < 80 && (await dataset(s2.page)).review === 'true'; i++) await press(s2, ']'); // 앞으로 가다 보면 지금 지점으로 돌아와요
  await waitLive(s2, 'play');
  check(true, '"]" 로 앞으로 가면 지금 지점(play)으로 돌아와요');
  await press(s2, ']');
  await sleep(500);
  const state = await dataset(s2.page);
  check(state.phase === 'play' && state.review === 'false' && Number(state.done) === N, '지금 지점 너머로는 못 가요 ("]" 가 아무 일도 안 해요)');

  // 섹션 소개까지 거슬러 올라가기
  let reachedIntro = false;
  for (let i = 0; i < 80; i++) {
    await press(s2, '[');
    await sleep(120);
    const d = await dataset(s2.page);
    if (d.phase === 'intro' && d.review === 'true') {
      reachedIntro = true;
      break;
    }
  }
  check(reachedIntro, '"[" 로 끝까지 거슬러 올라가면 섹션 소개(복습)에 도달');
  if (reachedIntro) {
    check(/복습 중이에요 · 읽기 전용/.test(await s2.page.locator('.pl-intro__head').innerText()), '소개 복습: 읽기 전용 표시');
    check((await s2.page.locator('[data-act="start-section"]').count()) === 0 && (await s2.page.locator('[data-act="review-prev"]').isDisabled()), '소개 복습에는 시작하기가 없고 "이전"은 잠겨요');
    await shot(s2.page, '08-intro-review');
    await s2.page.locator('[data-act="resume-live"]').click();
    await waitLive(s2, 'play');
  }
  check((await triple(s2)).join() === before.join(), '소개까지 다녀와도 서버 진행은 그대로');

  await prev.click();
  await waitReview(s2, 'review');
  await s2.page.reload({ waitUntil: 'domcontentloaded' });
  await waitLive(s2, 'play');
  check(String((await dataset(s2.page)).done) === String(N), '복습 중 새로고침하면 지금 지점으로 돌아와요');

  await s2.page.locator('[data-act="outline"]').click();
  const links = s2.page.locator('[data-act="review-intro"]');
  check((await links.count()) >= 1, `목차의 "섹션 소개 다시 보기" ${await links.count()}개`);
  await links.first().click();
  await waitReview(s2, 'intro');
  check(/./.test(await s2.page.locator('.pl-intro__title').innerText()), '목차에서 소개 다시 보기 → 소개 화면');
  await s2.page.locator('[data-act="resume-live"]').click();
  await waitLive(s2, 'play');
  check((await triple(s2)).join() === before.join(), '목차로 소개를 다시 봐도 서버 진행은 그대로');
  await auditPage(s2.page, '플레이어 · 진행 중 화면(안내 블록 포함)');
});

/* ═════════════════════════ 6. 손들기 ② — 진행 중 유지 · 취소 · 3초 제한 ═════════════════════════ */
await stage('6. 손들기 ②: 진행 중에도 손 유지 · 스스로 취소 · 3초 제한(429) 카운트다운', async () => {
  await setHand(s3, guideHelp(s3), 'raised');
  await playTo(s3, 3);
  check((await helpState(s3)) === 'raised', '진행 이벤트가 와도 손은 안 내려가요 (화면)');
  const help = await serverHelp(s3);
  check(help.raised === true, `서버도 raised 유지 (진행 ${(await snap(s3)).participant.progress.doneActions}개)`);
  check(/강사에게 알렸어요/.test(await s3.page.locator('[data-pl="guide"] .pl-helpstatus').innerText()) && /요청 취소/.test(await guideHelp(s3).innerText()), '가이드: 상태 문구 + "요청 취소"');
  await handLine(NICK.s3).waitFor({ state: 'visible', timeout: 12000 });
  const text = await handLine(NICK.s3).innerText();
  check(/손 들었어요/.test(text) && text.length > 8, `강사 명단에 섹션·스텝: "${text.replace(/\s+/g, ' ').trim()}"`);

  await sleep(3400); // 마지막 변경에서 3초가 지나야 스스로 취소할 수 있어요
  await guideHelp(s3).click();
  await waitHelp(s3, 'idle');
  check((await s3.page.locator('[data-pl="guide"] .pl-helpstatus--ok').count()) === 0, '스스로 취소하면 "강사가 확인했어요"는 없어요');
  const cancelled = await serverHelp(s3);
  check(cancelled.raised === false && (cancelled.lastResolvedAt ?? null) !== undefined, `서버: 취소됨 (count ${cancelled.count})`);
  await until(async () => !(await handLine(NICK.s3).isVisible()), { timeout: 12000, message: '취소하면 강사 화면에서 손이 내려가요' });
  check(true, '강사 화면에서도 손이 내려가요');

  await guideHelp(s3).click(); // 3초 안에 다시 → 429
  await s3.page.locator('[data-pl="guide"] .pl-helpstatus--warn').waitFor({ timeout: 8000 });
  check(/초 뒤에 다시 눌러 주세요/.test(await s3.page.locator('[data-pl="guide"] .pl-helpstatus--warn').innerText()), '3초 안에 다시 누르면 429 → "N초 뒤에 다시 눌러 주세요" 카운트다운');
  check(await guideHelp(s3).isDisabled(), '카운트다운 동안 버튼은 잠겨요');
  check((await helpState(s3)) === 'idle' && (await serverHelp(s3)).raised === false, '실패하면 상태는 그대로');
  const direct = await apiFetch('/api/me/help', { method: 'POST', body: { raised: true }, bearer: studentTokens[NICK.s3], origin: BASE });
  check(direct.status === 429 && direct.json?.code === 'rate_limited' && Number(direct.json?.retryAfterSec) >= 1 && Number(direct.headers.get('retry-after')) >= 1, `API 직접 호출: ${direct.status} ${direct.json?.code} retryAfterSec=${direct.json?.retryAfterSec} Retry-After=${direct.headers.get('retry-after')}`);
  await setHand(s3, guideHelp(s3), 'raised'); // 카운트다운이 끝나면 다시 돼요
  check((await serverHelp(s3)).raised === true, '카운트다운 뒤 다시 손들기 성공');
  await handLine(NICK.s3).waitFor({ state: 'visible', timeout: 12000 });
  await handLine(NICK.s3).locator('[data-act="resolve"]').click();
  await until(async () => !(await handLine(NICK.s3).isVisible()), { timeout: 12000 });
  await s3.page.locator('[data-pl="guide"] .pl-helpstatus--ok').waitFor({ timeout: 12000 });
  check(true, '강사가 해결 → 학생 "강사가 확인했어요" (진행 중 화면)');
  const idem = await adminApi((client, [cid, pid]) => client.admin.resolveHelp(cid, pid), [classId, (await serverPart(NICK.s3)).id]);
  check(idem.participant.help.raised === false, '이미 내려간 손의 해결은 200 멱등');
  await auditPage(s3.page, '플레이어 · 손들기 상태(가이드)');
});

/* ═════════════════════════ 팝업 헬퍼 (액션 직후 팝업) ═════════════════════════ */
const POPUP_WIDTHS = [1920, 1440, 1024, 820, 390, 360];
/** 열려 있는 팝업의 카드·제목·lead·확인 버튼 + 페이지 전체 오버플로 문제 목록 */
const popupProblems = async (page) => [...(await page.evaluate(measurePopup)), ...(await page.evaluate(measureOverflow)).violations.map((v) => `[${v.kind}] ${v.what} — ${v.detail}`)];
/** 열려 있는 팝업을 폭 × 라이트/다크(+ 폰 실제 높이)로 바꿔 가며 점검해요. 끝나면 1440 라이트로 되돌려요. */
async function auditOpenPopup(page, label) {
  const found = [];
  await freeze(page);
  for (const scheme of ['light', 'dark']) {
    for (const width of POPUP_WIDTHS) {
      await resize(page, { width, scheme });
      for (const p of await popupProblems(page)) found.push(`${scheme} ${width}px ${p}`);
    }
    for (const [width, height] of [[390, 844], [360, 640]]) {
      await page.setViewportSize({ width, height });
      await page.waitForTimeout(150);
      for (const p of await popupProblems(page)) found.push(`${scheme} ${width}x${height} ${p}`);
    }
  }
  await resize(page, { width: 1440, scheme: 'light' });
  check(found.length === 0, `팝업 오버플로 점검: ${label} (폭 ${POPUP_WIDTHS.join('/')} + 폰 390x844·360x640 × 라이트/다크)${found.length ? ` — ${found.length}건: ${found.slice(0, 3).join(' | ')}` : ''}`);
}

async function popupStage() {
  const g = flat.findIndex((f) => f.action.popup);
  const P = flat[g].action.popup;
  const page = s1.page;
  const popup = page.locator('[data-pl="popup"]');
  const replay = page.locator('[data-pl="guide"] [data-act="popup"]');
  const waitPopup = () => popup.waitFor({ state: 'visible', timeout: 8000 });
  const waitClosed = () => popup.waitFor({ state: 'detached', timeout: 8000 });
  const focusInside = () => page.evaluate(() => Boolean(document.querySelector('[data-pl="popup"]')?.contains(document.activeElement)));
  const lefts = () => popup.locator('.pl-compare__col').evaluateAll((cols) => cols.map((c) => Math.round(c.getBoundingClientRect().left)));
  const server = async () => (await triple(s1)).join();

  await playTo(s1, g);
  const base = await triple(s1);
  const expected = [g + 1, base[1], base[2]].join();
  const shown0 = await counters(page);
  check((await popup.count()) === 0 && (await replay.count()) === 0, `${flat[g].stepId}: 클릭 전에는 팝업도 "설명 다시 보기" 버튼도 없어요`);

  // ① 클릭 직후(서버가 받은 뒤) 팝업이 떠요
  const t0 = Date.now();
  await readyHotspot(page);
  await hit(page);
  await waitPopup();
  const ms = Date.now() - t0;
  check((await server()) === expected, `"${flat[g].action.label}" 클릭 → 팝업이 뜬 시점에 서버는 이미 그 액션을 받았고(${expected}) 오답·힌트는 그대로예요 (클릭→팝업 ${ms}ms)`);
  const dialogEl = popup.locator('[role="dialog"]');
  const titleId = await dialogEl.getAttribute('aria-labelledby');
  check((await dialogEl.getAttribute('aria-modal')) === 'true' && (await page.locator(`#${titleId}`).innerText()).trim() === P.title, `팝업: role=dialog aria-modal, 제목 "${P.title}"`);
  check(/방금 고른/.test(await popup.locator('.pl-popup__lead').innerText()), '팝업 lead 문장이 있어요');
  check((await popup.locator('[data-popup="ok"]').innerText()).trim() === (P.confirmLabel || '알겠어요'), `확인 버튼 문구 "${(await popup.locator('[data-popup="ok"]').innerText()).trim()}"`);
  const cols = await lefts();
  check(cols.length === 2 && new Set(cols).size === 2, `비교 카드 ${cols.length}열이 가로로 나란히 (왼쪽 x: ${cols.join(', ')})`);
  check((await page.evaluate(() => document.querySelector('.pl').inert)) === true && (await focusInside()), '팝업이 떠 있는 동안 뒤 화면은 inert, 포커스는 팝업 안에 있어요');
  const open1440 = await popupProblems(page);
  check(open1440.length === 0, `팝업(1440) 카드·제목·lead·확인 버튼 오버플로 0건${open1440.length ? ` — ${open1440.slice(0, 3).join(' | ')}` : ''}`);
  await shot(page, '12-popup-class-1440');

  // ② 떠 있는 동안 캡처 화면은 눌리지 않아요 (핫스팟 무시: 진행·오답·힌트 불변)
  await page.evaluate(() => {
    document.querySelector('.pl [data-pl="hotspot"]')?.click();
    document.querySelector('.pl [data-pl="viewport"]')?.click();
  });
  await sleep(900);
  check((await popup.count()) === 1 && (await server()) === expected && JSON.stringify(await counters(page)) === JSON.stringify(shown0), `팝업이 떠 있는 동안 핫스팟을 눌러도 무시돼요: 서버 ${await server()}, 화면 오답/힌트 표시 그대로`);

  // ③ 배경 클릭으로 닫기
  await page.mouse.click(6, 450);
  await waitClosed();
  check((await server()) === expected && (await page.evaluate(() => !document.querySelector('.pl').inert && !document.documentElement.classList.contains('pl-popup-open'))), '배경 클릭으로 닫혀요 (inert 해제, 서버 진행·오답·힌트 불변)');

  // ④ "설명 다시 보기": 버튼 → 재오픈 → Tab 가둠 → Esc/Enter/확인 버튼 → 포커스 복귀
  await replay.waitFor({ timeout: 8000 });
  check(/설명 다시 보기/.test(await replay.innerText()), `끝낸 액션의 가이드에 "${(await replay.innerText()).trim()}" 버튼이 생겨요`);
  await replay.focus();
  await page.keyboard.press('Enter');
  await waitPopup();
  check((await server()) === expected, '"설명 다시 보기"로 다시 열어도 서버 이벤트는 없어요');
  let trapped = true;
  for (let i = 0; i < 4; i++) {
    await page.keyboard.press('Tab');
    trapped &&= await focusInside();
  }
  await page.keyboard.press('Shift+Tab');
  trapped &&= await focusInside();
  check(trapped, '포커스 트랩: Tab ×4 / Shift+Tab 이 팝업 안에서만 돌아요');
  await page.keyboard.press('Escape');
  await waitClosed();
  check(await page.evaluate(() => Boolean(document.activeElement?.matches?.('[data-pl="guide"] [data-act="popup"]'))), 'Esc 로 닫으면 "설명 다시 보기" 버튼으로 포커스가 돌아와요');
  await replay.click();
  await waitPopup();
  await page.keyboard.press('Enter'); // 초점이 확인 버튼 → Enter 로 닫힘
  await waitClosed();
  await replay.click();
  await waitPopup();
  await popup.locator('[data-popup="ok"]').click();
  await waitClosed();
  check((await server()) === expected, 'Enter · 확인 버튼 · Esc · 배경 클릭 모두로 닫혀요 (서버 불변)');

  // ⑤ 새로고침: 팝업이 열린 채로 새로고침해도 자동으로 다시 뜨지 않아요 (버튼으로만)
  await replay.click();
  await waitPopup();
  await page.reload({ waitUntil: 'domcontentloaded' });
  await waitPhase(page, 'play');
  await readyHotspot(page);
  await sleep(1200);
  check((await popup.count()) === 0 && (await replay.count()) === 1 && (await server()) === expected, '새로고침 뒤에는 자동으로 뜨지 않고 "설명 다시 보기" 버튼만 남아요');

  // ⑥ 다음 액션(입력) · 스텝 끝까지 정상 진행 → 서버 카운트 증가
  await playTo(s1, g + 3);
  check((await server()) === [g + 3, base[1], base[2]].join(), `이어서 입력·보내기까지 정상 진행: ${await server()} (오답·힌트 불변)`);

  // ⑦ 복습(읽기 전용): 자동으로 안 뜨고 버튼으로만, 접힌 안내에서는 프레임 막대 버튼으로
  // 7 단계 ⑥ 직후엔 wait 프레임(AI 답변 생성 화면)이 돌고 있을 수 있어요 — 화면이 잠잠해진 뒤에 뒤로가기를 눌러요
  await readyHotspot(page);
  await page.locator('.pl-tool--prev').click();
  await page.waitForFunction(() => document.querySelector('.pl')?.dataset.phase === 'review', undefined, { timeout: 15000 }).catch(async (error) => {
    throw new Error(`복습 모드로 못 들어갔어요 (${JSON.stringify(await dataset(page).catch(() => ({})))}): ${String(error.message).split('\n')[0]}`);
  });
  check(/복습 중이에요/.test(await page.locator('.pl-reviewbar').innerText()), '복습 모드로 들어갔어요');
  await sleep(700);
  check((await popup.count()) === 0 && (await replay.count()) === 1, '복습 중에는 팝업이 자동으로 뜨지 않고 가이드에 다시 보기 버튼이 있어요');
  await replay.click();
  await waitPopup();
  check((await server()) === [g + 3, base[1], base[2]].join(), '복습 중 다시 보기도 서버 이벤트가 없어요 (진행·오답·힌트 불변)');
  await auditOpenPopup(page, '복습 중 다시 보기로 연 팝업');
  await shot(page, '13-popup-review-1440');
  await popup.locator('[data-popup="ok"]').click();
  await waitClosed();

  // 폰: 바닥 시트 (프레임 막대 또는 가이드의 버튼으로 열기)
  for (const [width, height] of [[390, 844], [360, 640]]) {
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(300);
    const opener = page.locator('.pl-tool--popup:visible, [data-pl="guide"] [data-act="popup"]:visible').first();
    await opener.click();
    await waitPopup();
    await page.waitForTimeout(500);
    const panel = await popup.locator('.pl-popup__panel').boundingBox();
    const stacked = new Set(await lefts()).size === 1;
    const okBox = await popup.locator('[data-popup="ok"]').boundingBox();
    const problems = await popupProblems(page);
    check(Math.abs(panel.y + panel.height - height) <= 2 && panel.width >= width - 2 && stacked && okBox.height >= 44 && okBox.y + okBox.height <= height + 1 && problems.length === 0,
      `폰 ${width}x${height}: 바닥 시트(아래 붙음·가로 꽉 참), 비교 세로 쌓임, 확인 버튼 ${Math.round(okBox.height)}px 보임, 오버플로 ${problems.length}건${problems.length ? ` — ${problems[0]}` : ''}`);
    if (width === 390) await shot(page, '14-popup-phone-390');
    await popup.locator('[data-popup="ok"]').click();
    await waitClosed();
  }
  await resize(page, { width: 1440, scheme: 'light' });

  const fold = page.locator('.pl-tool--guide');
  await fold.click();
  await page.waitForFunction(() => document.querySelector('.pl')?.dataset.guide === 'min', undefined, { timeout: 8000 });
  const tool = page.locator('.pl-tool--popup');
  check(await tool.isVisible(), '안내를 접으면 프레임 막대에 "설명 다시 보기" 버튼이 나와요');
  await tool.click();
  await waitPopup();
  await page.keyboard.press('Escape');
  await waitClosed();
  await fold.click();
  await page.waitForFunction(() => document.querySelector('.pl')?.dataset.guide === 'open', undefined, { timeout: 8000 });
  check(!(await tool.isVisible()), '안내를 다시 펼치면 버튼은 가이드로 돌아가요');
  await page.locator('[data-pl="guide"] [data-act="resume"]').click();
  await waitLive(s1, 'play');
  check((await server()) === [g + 3, base[1], base[2]].join(), '복습에서 돌아와도 진행·오답·힌트 그대로 (오답 1은 앞 단계에서 일부러 낸 것)');
}

/* ═════════════════════════ 7. 완주: 섹션 2 · 3 ═════════════════════════ */
await stage('7. 완주 수강생: 게이트 1-2 → 1-3 순서대로 열고 76액션 끝까지 (파일 대화상자·복붙·wait 프레임 포함)', async () => {
  for (const [i, section] of lab.sections.entries()) {
    if (i > 0) {
      await setGateUi(instructor.page, section.id, true);
      await until(async () => !(await s1.page.locator('.pl-screen [data-act="continue"]').isDisabled()), { timeout: 40000, message: `섹션 ${section.id} 열림이 학생 화면에 반영` });
      await continueFromScreen(s1.page);
      await waitPhase(s1.page, 'intro');
      const title = (await s1.page.locator('.pl-intro__title').innerText()).trim();
      check(title === section.intro.title, `섹션 ${section.id} 소개: "${title}"`);
      const compare = await s1.page.locator('.pl-intro .pl-compare__col').count();
      const cards = await s1.page.locator('.pl-intro .pl-cards__item').count();
      const flow = await s1.page.locator('.pl-intro .pl-flow').count();
      console.log(`   소개 블록: 비교 ${compare}열 · 카드 ${cards}장 · 흐름 ${flow}`);
      await auditPage(s1.page, `플레이어 · 섹션 ${section.id} 소개 (비교 ${compare} · 카드 ${cards} · 흐름 ${flow})`);
      if (i === 1) await shot(s1.page, '09-intro-compare');
      const before = (await snap(s1)).participant.progress.doneActions;
      await passIntro(s1.page);
      await waitPhase(s1.page, 'play');
      check((await snap(s1)).participant.progress.doneActions === before, `섹션 ${section.id} "시작하기"는 서버 진도에 안 들어가요`);
    }
    const end = bounds(section.id).end;
    const kinds = flat.filter((f) => f.sectionId === section.id).reduce((m, f) => ({ ...m, [f.action.kind]: (m[f.action.kind] ?? 0) + 1 }), {});
    if (flat.some((f) => f.sectionId === section.id && f.action.popup)) {
      await stage(`7a. 액션 직후 팝업 (섹션 ${section.id}, 실제 서버 클래스 모드)`, popupStage);
      await dismissPopup(s1.page).catch(() => {});
      await resize(s1.page, { width: 1440, scheme: 'light' });
    }
    await playTo(s1, end);
    const last = i === lab.sections.length - 1;
    await waitPhase(s1.page, last ? 'labDone' : 'sectionDone');
    const s = await snap(s1);
    check(s.participant.progress.doneActions === end, `섹션 ${section.id} 완료 ${end}/76 (${JSON.stringify(kinds)})`);
    if (!last) await waitRow(instructor.page, NICK.s1, (r) => r.pct.startsWith(`${end}/76`) && r.doneSections === i + 1, { timeout: 30000, message: `명단: 섹션 ${i + 1} 완료` });
  }
  const done = await snap(s1);
  check(done.participant.status === 'finished' && done.participant.progress.doneActions === 76 && done.participant.metrics.completedSections.join() === '1-1,1-2,1-3', `76/76 완주 · 상태 finished · 완료 섹션 ${done.participant.metrics.completedSections.join(',')}`);
  console.log(`   입력 액션: 붙여넣기 ${s1.pastes ?? 0}회 · 직접 입력 ${s1.typed ?? 0}회`);
  check((s1.pastes ?? 0) >= 1, `입력 액션을 복사 버튼 → 클립보드 → 붙여넣기로 통과 (${s1.pastes ?? 0}회, 직접 입력 ${s1.typed ?? 0}회)`);
  const row = await waitRow(instructor.page, NICK.s1, (r) => r.status === '완료' && r.pct.startsWith('76/76') && r.doneSections === 3, { timeout: 40000, message: '명단: 완료 76/76' });
  check(/100%/.test(row.pct), `강사 명단: ${row.status} ${row.pct}`);
  await shot(instructor.page, '10-roster-finished', { fullPage: true });
  await shot(s1.page, '11-lab-done');
});

/* ═════════════════════════ 7b. 혼자 해보기(solo)에서도 같은 팝업 ═════════════════════════ */
await stage('7b. 혼자 해보기(solo): 팝업 · 새로고침 · 폭 × 라이트/다크 오버플로', async () => {
  const solo = await newActor('solo');
  const page = solo.page;
  const g = flat.findIndex((f) => f.action.popup);
  const apiCalls = [];
  page.on('request', (r) => r.url().startsWith(apiBase) && apiCalls.push(`${r.method()} ${new URL(r.url()).pathname}`));
  await openPopupAt(page, BASE, LAB_ID, lab, flat, { g, action: flat[g].action });
  const popup = page.locator('[data-pl="popup"]');
  check((await popup.count()) === 1 && (await popup.locator('.pl-popup__title').innerText()).trim() === flat[g].action.popup.title, `solo: "${flat[g].action.label}" 클릭 직후 팝업 "${flat[g].action.popup.title}"`);
  const cols = await popup.locator('.pl-compare__col').evaluateAll((c) => c.map((n) => Math.round(n.getBoundingClientRect().left)));
  check(cols.length === 2 && new Set(cols).size === 2, `solo: 비교 ${cols.length}열이 나란히`);
  await auditOpenPopup(page, 'solo 에서 클릭 직후 뜬 팝업');
  await shot(page, '15-popup-solo');
  await page.keyboard.press('Escape');
  await popup.waitFor({ state: 'detached' });
  const saved = await page.evaluate(([key]) => JSON.parse(localStorage.getItem(key) || 'null')?.done, [`hl.player.solo.v1.${LAB_ID}`]);
  check(saved === g + 1, `solo: 진행 저장 ${saved}/${g + 1} — 팝업은 진행에 영향이 없어요`);
  check(apiCalls.every((c) => !/progress|\/me\//.test(c)), `solo: 서버 진행 API 호출 없음 (${apiCalls.join(', ') || '없음'})`);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.locator('.pl-screen [data-act="continue"]').click();
  await passIntro(page);
  await waitPhase(page, 'play');
  await sleep(900);
  check((await popup.count()) === 0 && (await page.locator('[data-pl="guide"] [data-act="popup"]').count()) === 1, 'solo: 새로고침 뒤에는 자동으로 안 뜨고 다시 보기 버튼만 있어요');
  await solo.context.close();
});

/* ═════════════════════════ 8. 인증 · 접속 상태 · 닫힘/종료 ═════════════════════════ */
await stage('8. 인증/예외: 권한 · 접속 점 · 오프라인 · 참여 닫힘 · 종료 클래스', async () => {
  const asStudent = await apiFetch('/api/admin/classes', { bearer: studentTokens[NICK.s2] });
  check([401, 403].includes(asStudent.status), `수강생 토큰으로 강사 API → ${asStudent.status} ${asStudent.json?.code ?? ''}`);
  const asAdmin = await apiFetch('/api/me', { bearer: adminToken });
  check([401, 403].includes(asAdmin.status), `강사 토큰으로 수강생 API → ${asAdmin.status}`);
  const asStudentHelp = await apiFetch(`/api/admin/classes/${classId}/participants/p_x/help/resolve`, { method: 'POST', bearer: studentTokens[NICK.s2] });
  check([401, 403].includes(asStudentHelp.status), `수강생 토큰으로 해결 API → ${asStudentHelp.status}`);
  const forged = await apiFetch('/api/me', { bearer: `${studentTokens[NICK.s2].slice(0, -3)}abc` });
  check(forged.status === 401, `변조 토큰 → ${forged.status}`);

  // 수강생 브라우저가 강사 화면에 들어가면 로그인 화면 → 다시 수업으로 돌아와도 세션 유지
  const here = s2.page.url();
  await s2.page.goto(url('admin/'), { waitUntil: 'domcontentloaded' });
  await s2.page.locator('#adminKey').waitFor();
  check((await s2.page.locator('#newClass').count()) === 0, '수강생 브라우저로 /admin/ → 강사 로그인 화면 (강사 기능 노출 없음)');
  await s2.page.goto(here, { waitUntil: 'domcontentloaded' });
  await waitLive(s2, 'play');
  check(true, '수업 화면으로 돌아오면 세션이 그대로예요 (play)');

  // 접속 점: 2초 폴링으로 온라인 유지, 탭을 닫으면 ~10초 후 오프라인
  const row1 = await readRow(instructor.page, NICK.s1);
  check(row1?.online === true, `강사 명단: ${NICK.s1} 접속 중 (온라인 점)`);
  await s3.context.close();
  const offline = await waitRow(instructor.page, NICK.s3, (r) => r.online === false, { timeout: 60000, message: '탭을 닫은 수강생이 오프라인으로' }).catch((e) => ({ error: e.message }));
  check(!offline.error, `탭을 닫으면 ~10초 후 오프라인 표시${offline.error ? ` — ${offline.error}` : ''}`);
  check((await readRow(instructor.page, NICK.s2))?.online === true, `다른 수강생(${NICK.s2})은 계속 접속 중`);

  // 참여 닫힘
  await instructor.page.locator('#enrollToggle').uncheck();
  await until(async () => !(await apiFetch('/api/classes/open')).json?.classes?.some((c) => c.id === classId), { message: '등록 닫힘 반영' });
  const late = await apiFetch(`/api/classes/${classId}/join`, { method: 'POST', body: { nickname: `늦은${tag}` } });
  check(late.status === 403 && late.json?.code === 'enrollment_closed', `참여 닫힘 후 새 참여 거절 (${late.status} ${late.json?.code})`);
  const lateUi = await newActor('late');
  await lateUi.page.goto(url(`join/?class=${classId}`), { waitUntil: 'domcontentloaded' });
  await sleep(1500);
  check((await lateUi.page.locator('#nick').count()) === 0 || (await lateUi.page.locator('#submit').isDisabled().catch(() => true)) || (await lateUi.page.locator('.hl-alert, [role="alert"], .jn-empty').count()) > 0, '입장 화면: 닫힌 클래스는 참여 폼이 비활성/안내');
  await lateUi.context.close();
  const stillOk = await snap(s2);
  check(stillOk.participant.nickname === NICK.s2, '참여를 닫아도 이미 들어온 수강생은 계속 진행해요');
});

/* ═════════════════════════ 9. 화면 오버플로 (포털 · 입장 · 강사) ═════════════════════════ */
await stage('9. 화면: 포털 · 입장 · 강사 홈/클래스 오버플로 점검 + 스크린샷', async () => {
  const visitor = await newActor('visitor');
  await visitor.page.goto(url(), { waitUntil: 'domcontentloaded' });
  await visitor.page.locator('.ptl-topic').first().waitFor();
  await visitor.page.locator('#labs[aria-busy="false"]').waitFor();
  await auditPage(visitor.page, '포털');
  await shot(visitor.page, '01-portal');
  await visitor.page.goto(url('join/'), { waitUntil: 'domcontentloaded' });
  await sleep(1200);
  await auditPage(visitor.page, '입장(join) 화면');
  await shot(visitor.page, '02-join');
  await visitor.context.close();

  const login = await newActor('login');
  await login.page.goto(url('admin/'), { waitUntil: 'domcontentloaded' });
  await login.page.locator('#adminKey').waitFor();
  await auditPage(login.page, '강사 로그인 화면');
  await login.context.close();

  await instructor.page.goto(url('admin/'), { waitUntil: 'domcontentloaded' });
  await instructor.page.locator('#newClass').waitFor();
  await sleep(1000);
  await auditPage(instructor.page, '강사 홈(클래스 목록)');
  await shot(instructor.page, '03-instructor-home');
  await classView();
  await rowOf(instructor.page, NICK.s1).first().waitFor();
  await auditPage(instructor.page, '강사 클래스 화면(3명 · 완주/진행/오프라인)');
  await shot(instructor.page, '04-instructor-class', { fullPage: true });
  await auditPage(s1.page, '플레이어 · 완료 화면');
});

/* ═════════════════════════ 10. 종료(archive) 클래스 ═════════════════════════ */
await stage('10. 종료한 클래스: 수강생 화면 archived · 진행/손들기 API 403 · 강사의 해결은 계속', async () => {
  await instructor.page.locator('[data-act="archive"]').click();
  await dialog(instructor.page).getByRole('button', { name: '종료하기', exact: true }).click();
  await s2.page.waitForFunction(() => document.querySelector('.pl')?.dataset.phase === 'archived', undefined, { timeout: 20000 });
  check(true, '클래스 종료 → 수강생 화면 phase archived');
  check((await helpState(s2)) === 'off' && (await s2.page.locator('.pl [data-act="help"]').count()) === 0, '종료된 클래스에서는 손들기 버튼이 사라져요');
  const p = await callApi(s2.page, BASE, (client) => client.me.progress({ sectionId: '1-1', stepId: 'x', actionIndex: 0, event: 'action' }));
  check(p.ok === false && p.status === 403 && p.code === 'class_archived', `종료된 클래스 진행 이벤트 → ${p.status} ${p.code}`);
  const h = await callApi(s2.page, BASE, (client) => client.me.help(true));
  check(h.ok === false && h.status === 403 && h.code === 'class_archived', `종료된 클래스 손들기 → ${h.status} ${h.code}`);
  const part = await serverPart(NICK.s2);
  const resolved = await adminApi((client, [cid, pid]) => client.admin.resolveHelp(cid, pid), [classId, part.id]);
  check(resolved.participant.help.raised === false, '종료된 클래스에서도 강사의 해결은 계속 돼요 (200)');
  check((await snap(s2)).class.archived === true, '/api/me 는 종료 뒤에도 200 (class.archived true)');
});

/* ═════════════════════════ 11. 정리 ═════════════════════════ */
await stage('11. 정리: 참가자 삭제 + 클래스 보관, 남은 테스트 데이터 확인', async () => {
  if (!classId) return;
  const detail = await apiFetch(`/api/admin/classes/${classId}`, { bearer: adminToken });
  const roster = detail.json?.roster ?? [];
  for (const p of roster) await apiFetch(`/api/admin/classes/${classId}/participants/${p.id}`, { method: 'DELETE', bearer: adminToken });
  const archived = await apiFetch(`/api/admin/classes/${classId}`, { method: 'PATCH', bearer: adminToken, body: { archived: true } });
  check(archived.status === 200 && archived.json?.class?.archived === true, `정리: 참가자 ${roster.length}명 삭제 + 클래스 보관`);
  const after = await apiFetch('/api/me', { bearer: studentTokens[NICK.s1] });
  check(after.status === 401, `삭제된 참가자의 토큰은 401 (${after.status})`);
  const list = await apiFetch('/api/admin/classes?archived=true', { bearer: adminToken });
  const mine = (list.json?.classes ?? []).filter((c) => /^live-(qa|e2e|smoke)/.test(c.title));
  console.log(`   남은 보관 클래스(테스트): ${mine.map((c) => `${c.title}(${c.participantCount}명)`).join(', ') || '없음'}`);
  const open = await apiFetch('/api/admin/classes', { bearer: adminToken });
  check((open.json?.classes ?? []).filter((c) => /^live-/.test(c.title)).length === 0, '진행 중(보관 안 된) 테스트 클래스 0개');
});

/* ═════════════════════════ 12. 로그인 속도 제한 (마지막) ═════════════════════════ */
if (!flag('--no-ratelimit')) {
  await stage('12. 강사 로그인 속도 제한(IP 당 1분 5회) → 429 → 풀린 뒤 정상 로그인', async () => {
    await sleep(62000);
    const statuses = [];
    let retryAfter = 0;
    // 첫 시도는 흔한 기본값 'demo'(mock 모드의 키)로 해서 실서버가 거절하는지도 함께 확인해요
    for (let i = 0; i < 7; i++) {
      const res = await apiFetch('/api/admin/login', { method: 'POST', body: { key: i === 0 ? 'demo' : `wrong-key-attempt-${i}` } });
      statuses.push(res.status);
      if (res.status === 429) {
        retryAfter = res.json?.retryAfterSec ?? Number(res.headers.get('retry-after'));
        break;
      }
    }
    check(statuses.slice(0, 5).every((s) => s === 401) && statuses.at(-1) === 429, `잘못된 키 5번 401, 그다음 429 (${statuses.join(', ')}) retryAfterSec=${retryAfter}`);
    await sleep((retryAfter + 3) * 1000);
    const ok = await apiFetch('/api/admin/login', { method: 'POST', body: { key: KEY } });
    check(ok.status === 200 && Boolean(ok.json?.token), `제한이 풀린 뒤 올바른 키로 로그인 (${ok.status})`);
  });
}

/* ═════════════════════════ 마무리 ═════════════════════════ */
const unexpected = watched.filter((w) => !/Failed to load resource/.test(w));
check(unexpected.length === 0, `브라우저 콘솔 오류·CORS·404·5xx·실패 요청 0건${unexpected.length ? ` — ${unexpected.length}건: ${unexpected.slice(0, 6).join(' | ')}` : ''}`);
console.log(`   의도한 4xx 응답(잘못된 키·권한·건너뛰기·속도 제한 등): ${[...deliberateSeen].map(([k, v]) => `${k}×${v}`).join(', ') || '없음'}`);
await Promise.race([browser.close(), sleep(10000)]);
const passed = results.filter((r) => r.ok).length;
console.log(`\n${problems.length ? `실패/예외 ${problems.length}건` : '모두 통과'} — 통과 ${passed}/${results.length}  · 스크린샷: ${OUT}`);
if (problems.length) console.log(problems.map((p) => ` - ${p}`).join('\n'));
void clickAt;
process.exit(problems.length ? 1 : 0);
