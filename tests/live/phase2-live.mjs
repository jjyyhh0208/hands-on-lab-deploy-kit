// Phase 2(계정 · 챌린지 · 포인트) 라이브 점검 — **사용자 로그인(Entra) 없이** 할 수 있는 것만. 아무것도 stub 하지 않아요.
//   [LIVE_ADMIN_KEY=<강사 키>] node tests/live/phase2-live.mjs https://<사이트> [--out dir]
// 강사 키가 있으면 강사 "챌린지 모드"(통계·사용자 목록)도 열어 봐요(로그인 1번). 키는 환경 변수로만 받고 어디에도 남기지 않아요.
// 【여기에 입력】 기대하는 로그인(Entra) 값(테넌트 ID · 서브도메인 · SPA/API 클라이언트 ID)은 tools/deploy/entra.config.json 에서 읽어요 — 다른 값으로 배포했다면 HOL_ENTRA_* 환경 변수로 주세요(tests/live/lib/entra-config.mjs).
// 진짜 Entra 로그인(이메일 코드)은 하지 않아요: 로그인 버튼이 Microsoft 로그인 화면으로 가는 것까지만 보고(이메일 입력 없음) 돌아와요.
import { createHash, createSign, generateKeyPairSync } from 'node:crypto';
import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { launchBrowser } from '../e2e/lib/env.mjs';
import { openSoloAt } from '../e2e/lib/layoutcheck.mjs';
import { freeze, measureOverflow, resize } from '../e2e/lib/overflow.mjs';
import { ROOT } from '../e2e/lib/site.mjs';
import { flatActions } from '../e2e/lib/ui.mjs';
import { loadExpectedEntra } from './lib/entra-config.mjs';

const args = process.argv.slice(2);
const value = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback);
let BASE = args.find((a) => /^https:\/\//.test(a));
if (!BASE) {
  console.error('사용법: [LIVE_ADMIN_KEY=<키>] node tests/live/phase2-live.mjs https://<사이트> [--out dir]');
  process.exit(2);
}
BASE = BASE.replace(/\/+$/, '');
const OUT = value('--out', join(ROOT, '.tmp', 'phase2-live'));
const KEY = process.env.LIVE_ADMIN_KEY;
// 클래스(핸즈온) 화면 스위치(config.js 의 features.classMode). 기본 기대값은 off(숨김). 다시 켠 배포를 점검할 때만 `--class-mode on`.
const CLASS_ON = value('--class-mode', 'off') === 'on';
mkdirSync(OUT, { recursive: true });
const url = (path = '') => new URL(path, `${BASE}/`).href;

// 배포된 사이트가 이 로그인(Entra) 공개 식별자로 설정돼 있어야 해요. 값은 tools/deploy/entra.config.json · deploy.local.json · HOL_ENTRA_* 에서 읽어요(tests/live/lib/entra-config.mjs).
let expected;
try {
  expected = loadExpectedEntra();
} catch (error) {
  console.error(error.message);
  process.exit(2);
}
const { tenantId: TENANT, spaClientId: SPA, apiClientId: API_APP, scope: SCOPE, authorityHost: AUTHORITY_HOST } = expected;

const problems = [];
let total = 0;
const check = (ok, message) => {
  total++;
  if (!ok) problems.push(message);
  console.log(`${ok ? '✔' : '✖'} ${message}`);
};
async function stage(name, fn) {
  console.log(`\n── ${name}`);
  try {
    await fn();
  } catch (error) {
    const message = String(error?.message ?? error).split('\n').slice(0, 3).join(' | ');
    problems.push(`${name}: 예외 — ${message}`);
    console.log(`✖ ${name} — 예외: ${message}`);
  }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const sha = (buf) => createHash('sha256').update(buf).digest('hex');

let apiBase = '';
let authBlock = null;
let manifest = null;

/* ───────── 1. 파일 · 헤더 · 설정 ───────── */
await stage('1. 새 페이지 · MSAL 번들 · config.js(auth) · 매니페스트', async () => {
  for (const path of ['', 'login/', 'challenges/', 'admin/', 'join/', 'lab/']) {
    const res = await fetch(url(path));
    const type = res.headers.get('content-type') ?? '';
    check(res.status === 200 && /text\/html/.test(type) && /no-cache/.test(res.headers.get('cache-control') ?? ''), `/${path} → ${res.status} ${type.split(';')[0]}, Cache-Control ${res.headers.get('cache-control')}`);
  }
  const bundle = await fetch(url('assets/vendor/msal/msal-browser.min.js'));
  const bytes = Buffer.from(await bundle.arrayBuffer());
  check(bundle.status === 200 && /javascript/.test(bundle.headers.get('content-type') ?? '') && sha(bytes) === sha(readFileSync(join(ROOT, 'assets/vendor/msal/msal-browser.min.js'))), `MSAL 번들 200 ${bundle.headers.get('content-type')}, ${Math.round(bytes.length / 1024)}KB, 저장소 파일과 SHA-256 동일`);
  const sizeOk = bytes.length > 100_000;
  check(sizeOk, 'MSAL 번들이 잘리지 않았어요 (100KB 초과)');

  // 방금 배포한 플레이어/화면 파일이 라이브에서 저장소와 바이트 단위로 같은지(= 이번 배포본이 실제로 서빙되는지) + 재검증 헤더
  for (const file of ['assets/player/guide.js', 'assets/player/stage.js', 'assets/player/player.js', 'assets/player/player.css', 'assets/player/popup.js', 'assets/js/shared/auth.js', 'assets/js/shared/features.js', 'assets/js/shared/token-store.js', 'login/main.js', 'login/index.html', 'challenges/main.js', 'portal/main.js', 'index.html', 'join/main.js', 'lab/main.js', 'admin/main.js', 'admin/challenges.js']) {
    const res = await fetch(url(file));
    const same = sha(Buffer.from(await res.arrayBuffer())) === sha(readFileSync(join(ROOT, file)));
    check(res.status === 200 && same && /no-cache/.test(res.headers.get('cache-control') ?? ''), `${file}: ${res.status}, 저장소와 ${same ? '동일' : '다름!'}, Cache-Control ${res.headers.get('cache-control')}`);
  }
  // 스크롤 챌린지/가이드 수정이 라이브 파일에 실제로 들어 있는지(QA 가 찾은 결함 3건의 규칙)
  const liveText = async (file) => (await fetch(url(file))).text();
  const [stageJs, guideJs, css] = await Promise.all([liveText('assets/player/stage.js'), liveText('assets/player/guide.js'), liveText('assets/player/player.css')]);
  check(/s\.eps\s*=\s*3\s*\/\s*s\.scale/.test(stageJs), '라이브 stage.js: 스크롤 캡처 끝 허용 오차 3 css px (끝까지 닿지 않던 문제)');
  check(/\.pl-guide code\s*\{\s*overflow-wrap:\s*anywhere/.test(css), '라이브 player.css: 가이드 안 코드 토큰 줄바꿈 규칙');
  check(/\.pl-guide__head\s*\{[^}]*grid-template-columns:\s*minmax\(0,\s*1fr\)/.test(css) && /\.pl-peek__label\s*\{[^}]*overflow-wrap:\s*anywhere/.test(css), '라이브 player.css: 가이드 머리/폰 시트 머리 줄 잘림 수정 규칙');
  check(/this\.root\.scrollTop\s*=\s*0/.test(guideJs), '라이브 guide.js: 새 스텝은 가이드 맨 위에서 시작');
  // 사용자 본인의 계정 삭제는 막혀 있어요: 허브 메뉴 항목과 삭제 뒤 안내(sessionStorage 표시)가 라이브에 없어야 해요
  const [authJs, loginJs, challengesJs] = await Promise.all([liveText('assets/js/shared/auth.js'), liveText('login/main.js'), liveText('challenges/main.js')]);
  check(!/accountDeleted|hl\.auth\.accountDeleted/.test(authJs + loginJs + challengesJs) && !/data-act="delete"|계정 삭제/.test(challengesJs) && !/지우는 방법/.test(await liveText('login/index.html')), '라이브 auth.js · login · challenges: 본인 계정 삭제 항목/안내 코드가 없어요');
  check(/cacheLocation:\s*'sessionStorage'/.test(authJs) && /prompt:\s*signUp\s*\?\s*'create'\s*:\s*'login'/.test(authJs) && !/ssoSilent\(/.test(authJs), '라이브 auth.js: MSAL cacheLocation=sessionStorage 고정 · 로그인 prompt=login · ssoSilent 호출 없음');

  const source = await (await fetch(url('assets/js/shared/config.js'))).text();
  const window = {};
  new Function('window', source)(window);
  const config = window.HL_CONFIG;
  apiBase = config?.apiBase ?? '';
  authBlock = config?.auth ?? null;
  check((config?.features?.classMode === true) === CLASS_ON, `config.js features.classMode = ${config?.features?.classMode} (기대: ${CLASS_ON ? 'true(클래스 화면 켜짐)' : 'false(클래스 화면 숨김, 챌린지 전용)'})`);
  check(/^https:\/\/[^/]+$/.test(apiBase), `config.js apiBase = ${apiBase} (경로 없는 https 오리진)`);
  check(authBlock?.mode === 'entra', `config.js auth.mode = ${authBlock?.mode}`);
  check(authBlock?.authority === `https://${AUTHORITY_HOST}/`, `auth.authority = ${authBlock?.authority}`);
  check(authBlock?.clientId === SPA, `auth.clientId = SPA 앱 (${authBlock?.clientId})`);
  check(JSON.stringify(authBlock?.scopes) === JSON.stringify([SCOPE]), `auth.scopes = ["${authBlock?.scopes?.[0]}"] (API 범위 하나)`);
  check(authBlock?.redirectUri === url('login/') && authBlock?.postLogoutRedirectUri === url('login/'), `auth.redirectUri · postLogoutRedirectUri = ${authBlock?.redirectUri} (끝 슬래시 포함, Entra 등록값과 같아야 해요)`);
  check(Object.keys(authBlock ?? {}).every((k) => ['mode', 'authority', 'clientId', 'scopes', 'redirectUri', 'postLogoutRedirectUri', 'knownAuthorities', 'uiLocales'].includes(k)) && !('cacheLocation' in (authBlock ?? {})), `auth 키 = ${Object.keys(authBlock ?? {}).join(', ')} (공개 식별자뿐, cacheLocation 은 설정 불가 — 항상 sessionStorage)`);
  check(!/secret|password|token|key/i.test(JSON.stringify(authBlock)), 'auth 블록에 비밀로 보이는 이름/값이 없어요');
  check(!/LAB_ADMIN_KEY|TOKEN_SECRET|AccountKey=|client_secret|ENTRA_GRAPH/i.test(source), 'config.js 에 서버 비밀 이름이 없어요');

  manifest = await (await fetch(url('labs/index.json'))).json();
  const challenges = manifest.labs.filter((l) => l.kind === 'challenge');
  const classLabs = manifest.labs.filter((l) => l.kind !== 'challenge' && l.status === 'published');
  check(challenges.length >= 3 && challenges.every((c) => c.status === 'published' && c.points > 0), `매니페스트 챌린지 ${challenges.length}개 게시: ${challenges.map((c) => `${c.id}(${c.points}점)`).join(', ')}`);
  check(classLabs.length === 1 && classLabs[0].id === 'copilot-superapp', `클래스 랩(게시) ${classLabs.map((l) => l.id).join(', ')} — 챌린지는 클래스 랩 목록에 섞이지 않아요`);
  for (const c of challenges) {
    const res = await fetch(url(`labs/${c.id}/lab.json`));
    const lab = await res.json();
    // 게임 챌린지는 액션에 이미지가 없어요: 허브 카드 그림(thumbnail)과 게임 진입 파일(game.entry)을 대신 확인해요
    const shots = lab.game ? [lab.thumbnail] : lab.sections.flatMap((s) => s.steps.flatMap((st) => st.actions.map((a) => a.img))).filter(Boolean);
    const first = await fetch(url(`labs/${c.id}/${shots[0]}`));
    const last = await fetch(url(`labs/${c.id}/${shots.at(-1)}`));
    const entry = lab.game ? await fetch(url(`labs/${c.id}/${lab.game.entry}`)) : null;
    const entryOk = !entry || (entry.status === 200 && /text\/html/.test(entry.headers.get('content-type') ?? ''));
    check(res.status === 200 && /json/.test(res.headers.get('content-type') ?? '') && first.status === 200 && last.status === 200 && /image\/png/.test(first.headers.get('content-type') ?? '') && entryOk, `${c.id}: lab.json 200 · 캡처 첫/끝 장 200 PNG (${shots.length}장 중)${lab.game ? ' · 게임 진입 파일 200 HTML' : ''}`);
  }
});

/* ───────── 2. API: 로그인 없이 ───────── */
async function api(path, { method = 'GET', bearer, body, origin } = {}) {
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
  return { status: res.status, json, headers: res.headers, text };
}
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
/** 임의 키로 서명한 가짜 Entra 토큰(헤더 kid 는 임의) — 서버가 키를 못 찾으면 401, JWKS 를 못 가져오면 503 이에요. */
function forgedToken(kid, claims = {}) {
  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const head = b64({ alg: 'RS256', typ: 'JWT', kid });
  const now = Math.floor(Date.now() / 1000);
  const body = b64({ iss: `https://${TENANT}.ciamlogin.com/${TENANT}/v2.0`, aud: API_APP, tid: TENANT, oid: '11111111-2222-3333-4444-555555555555', ver: '2.0', scp: 'access_as_user', iat: now, nbf: now - 5, exp: now + 3600, ...claims });
  return `${head}.${body}.${createSign('RSA-SHA256').update(`${head}.${body}`).sign(privateKey).toString('base64url')}`;
}

let adminToken = null;
await stage('2. API(로그인 없이): health · 401 · 위조 토큰(401, 503 아님) · 역할 경계 · CORS', async () => {
  const health = await api('/api/health');
  check(health.status === 200 && health.json?.accounts === 'entra' && health.json?.checks?.storage === 'ok', `/api/health → ${health.status} ${health.text.slice(0, 110)}`);
  for (const path of ['/api/account', '/api/challenges']) {
    const res = await api(path);
    check(res.status === 401 && res.json?.code === 'unauthorized', `GET ${path} 토큰 없음 → ${res.status} ${res.json?.code}`);
  }
  for (const [method, path] of [['PATCH', '/api/account'], ['DELETE', '/api/account'], ['POST', '/api/challenges/ch-workspace-doc/progress'], ['POST', '/api/challenges/ch-workspace-doc/restart']]) {
    const res = await api(path, { method, body: method === 'POST' || method === 'PATCH' ? {} : undefined });
    check(res.status === 401, `${method} ${path} 토큰 없음 → ${res.status}`);
  }
  // 위조 토큰: 401 이면 서버가 Entra JWKS 를 실제로 가져와서 "그런 kid 는 없다"고 판단한 거예요(아웃바운드 OK). 503 auth_unavailable 이면 *.ciamlogin.com:443 이 막힌 거예요.
  for (const [label, token] of [['임의 kid', forgedToken(`forged-${Date.now()}`)], ['다른 임의 kid', forgedToken('another-kid')], ['오래된 토큰(exp 과거)', forgedToken('k', { exp: Math.floor(Date.now() / 1000) - 7200, nbf: 1 })]]) {
    const res = await api('/api/account', { bearer: token });
    check(res.status === 401 && res.status !== 503, `위조 JWT(${label}) → ${res.status} ${res.json?.code ?? ''}${res.status === 503 ? ' ← JWKS 아웃바운드 막힘!' : ''}`);
  }
  for (const token of ['abc', 'a.b.c', 'eyJhbGciOiJub25lIn0.eyJzdWIiOiIxIn0.']) {
    const res = await api('/api/account', { bearer: token });
    check(res.status === 401, `쓰레기/alg=none 토큰 "${token.slice(0, 14)}…" → ${res.status}`);
  }
  const forgedAdmin = await api('/api/admin/users', { bearer: forgedToken('k') });
  check(forgedAdmin.status === 401, `사용자(위조) JWT 로 /api/admin/users → ${forgedAdmin.status}`);
  check((await api('/api/admin/users')).status === 401, '토큰 없이 /api/admin/users → 401');

  const origin = BASE;
  for (const [method, path] of [['PATCH', '/api/account'], ['DELETE', '/api/account'], ['POST', '/api/challenges/ch-workspace-doc/progress'], ['PATCH', '/api/admin/challenges/ch-workspace-doc'], ['DELETE', '/api/admin/users/u_x'], ['POST', '/api/me/help']]) {
    const res = await fetch(`${apiBase}${path}`, { method: 'OPTIONS', headers: { Origin: origin, 'Access-Control-Request-Method': method, 'Access-Control-Request-Headers': 'authorization,content-type' } });
    const methods = res.headers.get('access-control-allow-methods') ?? '';
    const headers = (res.headers.get('access-control-allow-headers') ?? '').toLowerCase();
    check(res.status === 204 && res.headers.get('access-control-allow-origin') === origin && methods.toUpperCase().includes(method) && headers.includes('authorization') && headers.includes('content-type'), `preflight ${method} ${path} → ${res.status}, 허용 오리진 ${res.headers.get('access-control-allow-origin')}, 메서드 ${methods}`);
  }
  const evil = await fetch(`${apiBase}/api/account`, { method: 'OPTIONS', headers: { Origin: 'https://evil.example', 'Access-Control-Request-Method': 'PATCH' } });
  check(!evil.headers.get('access-control-allow-origin'), `다른 오리진 preflight → 허용 헤더 없음 (${evil.status})`);
  const evilGet = await api('/api/challenges', { origin: 'https://evil.example' });
  check(!evilGet.headers.get('access-control-allow-origin'), `다른 오리진의 실제 요청에도 CORS 허용 헤더 없음 (${evilGet.status})`);

  if (KEY) {
    const login = await api('/api/admin/login', { method: 'POST', body: { key: KEY } });
    adminToken = login.json?.token ?? null;
    check(login.status === 200 && Boolean(adminToken), `강사 키 로그인 → ${login.status}`);
    for (const path of ['/api/account', '/api/challenges']) {
      const res = await api(path, { bearer: adminToken });
      check(res.status === 403, `강사 토큰으로 사용자 API ${path} → ${res.status} ${res.json?.code ?? ''}`);
    }
    const stats = await api('/api/admin/challenges/stats', { bearer: adminToken });
    check(stats.status === 200 && stats.json?.challenges?.length === manifest.labs.filter((l) => l.kind === 'challenge').length && stats.json.challenges.every((c) => c.published === true), `강사 /api/admin/challenges/stats → ${stats.status}, 챌린지 ${stats.json?.challenges?.length}개 모두 게시됨`);
    const users = await api('/api/admin/users', { bearer: adminToken });
    check(users.status === 200 && Array.isArray(users.json?.users), `강사 /api/admin/users → ${users.status} (${users.json?.users?.length}명)`);
    const unknown = await api('/api/admin/users/00000000-0000-0000-0000-000000000000', { bearer: adminToken });
    check(unknown.status === 404, `없는 사용자 조회 → ${unknown.status}`);
  } else {
    console.log('  (LIVE_ADMIN_KEY 없음 — 강사 토큰 경계/통계 점검은 건너뛰어요)');
  }
});

/* ───────── 3. 브라우저 ───────── */
const browser = await launchBrowser();
const watched = [];
async function newPage(name, { width = 1440, height = 900, scheme = 'light' } = {}) {
  const context = await browser.newContext({ viewport: { width, height }, colorScheme: scheme, deviceScaleFactor: 1 });
  await context.route('https://cdn.jsdelivr.net/**', (route) => route.fulfill({ status: 200, contentType: 'text/css', body: '' }));
  context.setDefaultTimeout(30000);
  const page = await context.newPage();
  page.on('pageerror', (e) => watched.push(`[${name}] pageerror: ${e.message}`));
  page.on('console', (m) => m.type() === 'error' && !/Failed to load resource/.test(m.text()) && watched.push(`[${name}] console: ${m.text()}`));
const THIRD_PARTY = /jsdelivr|ciamlogin|microsoftonline|msauth|live\.com|events\.data\.microsoft\.com|msecnd|aadcdn|msftauth/; // 우리 것이 아닌 주소(Microsoft 로그인 화면 · 텔레메트리 · 폰트 CDN)
  page.on('response', (r) => r.status() >= 400 && !THIRD_PARTY.test(r.url()) && watched.push(`[${name}] HTTP ${r.status()} ${r.request().method()} ${r.url()}`));
  page.on('requestfailed', (r) => !THIRD_PARTY.test(r.url()) && r.failure()?.errorText !== 'net::ERR_ABORTED' && watched.push(`[${name}] requestfailed ${r.method()} ${r.url()} ${r.failure()?.errorText}`)); // ERR_ABORTED = 새로고침/탭 닫기로 브라우저가 스스로 끊은 요청
  return { context, page };
}
const WIDTHS = [1920, 1440, 1024, 820, 640, 390, 360];
async function audit(page, label, { widths = WIDTHS, ignore = null } = {}) {
  const found = [];
  await freeze(page);
  for (const scheme of ['light', 'dark']) {
    for (const width of widths) {
      await resize(page, { width, scheme });
      const { violations } = await page.evaluate(measureOverflow);
      for (const v of violations) if (!ignore?.test(`${v.what} — ${v.detail}`)) found.push(`${scheme} ${width}px [${v.kind}] ${v.what} — ${v.detail}`);
    }
  }
  await resize(page, { width: 1440, scheme: 'light' });
  check(found.length === 0, `오버플로 점검: ${label} (폭 ${widths.join('/')} × 라이트/다크)${found.length ? ` — ${found.length}건: ${found.slice(0, 3).join(' | ')}` : ''}`);
}
const shot = (page, name, options = {}) => page.screenshot({ path: join(OUT, `${name}.png`), ...options });

await stage('3. 로그인 화면: 설정됨 · MSAL 로드 · Microsoft 로그인으로 이동(리디렉션 URI 등록 확인) · 오버플로', async () => {
  const { context, page } = await newPage('login');
  await page.goto(url('login/'), { waitUntil: 'domcontentloaded' });
  await page.locator('#msSignIn').waitFor({ timeout: 30000 });
  const text = await page.locator('main, body').first().innerText();
  check(!/아직 설정되지 않았어요/.test(text) && (await page.locator('#msSignUp').count()) === 1, '로그인 화면: "이메일로 로그인" · "이메일로 가입하기" 버튼, "설정되지 않았어요" 없음');
  check(await page.evaluate(() => typeof window.msal?.PublicClientApplication === 'function'), 'window.msal(MSAL 번들)이 로드됐어요');
  check((await page.locator('#demoNote:visible').count()) === 0, '"체험 환경" 안내(mock)가 보이지 않아요');
  // 삭제 안내 강조 박스(행사 후 이메일 삭제) + 옛 "개인 이메일만" 경고가 없어졌는지
  const notice = page.locator('#emailNotice');
  const noticeText = (await notice.innerText().catch(() => '')).replace(/\s+/g, ' ');
  check((await notice.isVisible()) && /행사가 끝나면 이메일은 삭제돼요/.test(noticeText) && /가입한 이메일은 로그인에만 쓰이고, 행사 종료 후 운영자가 삭제해요/.test(noticeText), `강조 박스: "${noticeText}"`);
  check((await page.locator('#personalNotice').count()) === 0 && !/개인 이메일로 가입해 주세요|지원되지 않아요/.test(text), '옛 "Gmail·Naver 같은 개인 이메일로 가입해 주세요 / 회사·학교 계정은 지원되지 않아요" 경고가 없어요');
  const stored = await page.evaluate(() => ({ local: Object.keys(localStorage), session: Object.keys(sessionStorage) }));
  const tokenLike = /^msal[.-]|token|hl\.auth|hl\.student|hl\.admin\.token/i;
  check(!stored.local.some((k) => tokenLike.test(k)), `로그인 화면을 열어도 localStorage 에 로그인/토큰 키가 없어요 (localStorage 키: ${stored.local.join(', ') || '없음'})`);
  await shot(page, '01-login');
  await audit(page, '로그인 화면(강조 박스 포함)');

  // 로그인 버튼 → Microsoft(ciamlogin) 로그인 화면. 이메일은 입력하지 않아요.
  const params = async (selector, label) => {
    await page.goto(url('login/'), { waitUntil: 'domcontentloaded' });
    await page.locator(selector).waitFor();
    await Promise.all([page.waitForURL(/ciamlogin\.com/, { timeout: 45000 }), page.locator(selector).click()]);
    const target = new URL(page.url());
    await page.waitForLoadState('domcontentloaded');
    await sleep(2500);
    const body = (await page.locator('body').innerText().catch(() => '')).slice(0, 4000);
    const aadsts = /AADSTS\d+/.exec(body)?.[0] ?? null;
    check(target.hostname === AUTHORITY_HOST && target.pathname.includes(`/${TENANT}/`) && target.searchParams.get('client_id') === SPA, `${label}: ${target.hostname}${target.pathname.slice(0, 48)}… client_id=SPA`);
    check(target.searchParams.get('redirect_uri') === url('login/'), `${label}: redirect_uri = ${target.searchParams.get('redirect_uri')} (등록된 값과 문자 그대로 같아야 해요)`);
    check(target.searchParams.get('response_type') === 'code' && Boolean(target.searchParams.get('code_challenge')) && target.searchParams.get('code_challenge_method') === 'S256', `${label}: 인가 코드 + PKCE(S256)`);
    check(String(target.searchParams.get('scope')).includes(SCOPE), `${label}: scope 에 API 범위 포함`);
    check(!aadsts, `${label}: Microsoft 화면에 AADSTS 오류 없음${aadsts ? ` ← ${aadsts}` : ''} (미등록 리디렉션 URI 면 AADSTS50011)`);
    return { target, body };
  };
  const signIn = await params('#msSignIn', '이메일로 로그인');
  await shot(page, '02-microsoft-signin', { fullPage: false });
  const signUp = await params('#msSignUp', '이메일로 가입하기');
  check(signUp.target.searchParams.get('prompt') === 'create', `가입하기: prompt=create (${signUp.target.searchParams.get('prompt')})`);
  check(String(signUp.target.searchParams.get('ui_locales') ?? '').startsWith('ko'), `가입하기: ui_locales=${signUp.target.searchParams.get('ui_locales')}`);
  check(signIn.target.searchParams.get('prompt') === 'login', `로그인: prompt=login — 같은 PC 에 남은 Microsoft 로그인(SSO)을 무시하고 이메일부터 다시 물어요 (${signIn.target.searchParams.get('prompt')})`);
  check(String(signIn.target.searchParams.get('ui_locales') ?? '').startsWith('ko'), `로그인: ui_locales=${signIn.target.searchParams.get('ui_locales')}`);
  await context.close();

  // 예전 버전이 localStorage 에 남긴 로그인 흔적(MSAL 캐시 · 모의 세션 · 강사/수강생 토큰)은 페이지를 열 때 지워져요
  const legacy = await newPage('legacy');
  await legacy.context.addInitScript(() => {
    if (sessionStorage.getItem('__seeded')) return;
    sessionStorage.setItem('__seeded', '1');
    localStorage.setItem('msal.legacy.test', '{"x":1}');
    localStorage.setItem('hl.auth.mock', '{"x":1}');
    localStorage.setItem('hl.student.token', '{"token":"x"}');
    localStorage.setItem('hl.admin.token', '{"token":"x"}');
  });
  await legacy.page.goto(url('login/'), { waitUntil: 'domcontentloaded' });
  await legacy.page.locator('#msSignIn').waitFor({ timeout: 30000 });
  await sleep(500);
  const left = await legacy.page.evaluate(() => Object.keys(localStorage).filter((k) => /^msal[.-]|^hl\.(auth|student|admin\.token)/i.test(k)));
  check(left.length === 0, `예전 localStorage 로그인 흔적(msal.* · hl.auth.mock · hl.student.token · hl.admin.token)을 시작할 때 지워요 (남은 것: ${left.join(', ') || '없음'})`);
  await legacy.context.close();
});

await stage('4. 챌린지 목록(로그아웃 상태) · 포털 · 챌린지 시작은 로그인으로', async () => {
  const { context, page } = await newPage('challenges');
  await page.goto(url('challenges/'), { waitUntil: 'domcontentloaded' });
  await page.locator('#list[aria-busy="false"]').waitFor({ timeout: 30000 });
  const cards = await page.locator('#list .hl-card, #list article, #list [data-challenge]').count();
  const body = await page.locator('main, body').first().innerText();
  const challenges = manifest.labs.filter((l) => l.kind === 'challenge');
  check(challenges.every((c) => body.includes(c.title.replace(/^챌린지:\s*/, ''))) && cards >= challenges.length, `챌린지 목록에 게시된 ${challenges.length}개가 모두 보여요 (카드 ${cards}개): ${challenges.map((c) => c.id).join(', ')}`);
  check(!/아직 설정되지 않았어요/.test(body), '"로그인이 아직 설정되지 않았어요" 배너 없음');
  const startLink = page.locator('[data-act="login-start"]').first();
  const href = await startLink.getAttribute('href');
  check(/login\/\?/.test(href ?? '') && /next=/.test(href ?? ''), `"로그인하고 시작하기" → ${href}`);
  await shot(page, '03-challenges-loggedout');
  await audit(page, '챌린지 목록(로그아웃)');

  await page.goto(url('lab/?challenge=ch-workspace-doc'), { waitUntil: 'domcontentloaded' });
  await page.waitForURL(/\/login\//, { timeout: 30000 });
  check(/next=/.test(page.url()), `로그인 없이 챌린지 플레이어를 열면 로그인으로 보내요 → ${new URL(page.url()).pathname}${new URL(page.url()).search.slice(0, 60)}`);
  await context.close();

  // 포털
  const portal = await newPage('portal');
  const openedClassList = [];
  portal.page.on('request', (r) => /\/api\/classes\/open/.test(r.url()) && openedClassList.push(r.url()));
  await portal.page.goto(url(), { waitUntil: 'domcontentloaded' });
  const links = await portal.page.locator('a[href^="challenges/"]').count();
  check(links >= 1, `포털에 챌린지 진입 링크 ${links}개`);
  if (!CLASS_ON) {
    await portal.page.locator('#challengeList[aria-busy="false"]').waitFor({ timeout: 30000 });
    await sleep(800);
    const shown = await portal.page.locator('#challengeList [data-challenge]').evaluateAll((n) => n.map((x) => x.dataset.challenge));
    check(shown.length === challenges.length && challenges.every((c) => shown.includes(c.id)), `포털은 챌린지 중심: "지금 열린 챌린지" 카드 ${shown.length}개 (${shown.join(', ')})`);
    const visibleClass = await portal.page.evaluate(() => [...document.querySelectorAll('[data-class-only]')].filter((el) => el.offsetParent !== null || el.getClientRects().length > 0).map((el) => el.id || el.getAttribute('href') || el.tagName));
    check(visibleClass.length === 0, `포털에 클래스 전용 요소(클래스 참여하기 · 주제 목록 · 클래스 진행 안내)가 보이지 않아요${visibleClass.length ? ` — 보임: ${visibleClass.join(', ')}` : ''}`);
    const hrefs = await portal.page.evaluate(() => [...document.querySelectorAll('a[href]')].filter((a) => a.getClientRects().length > 0).map((a) => a.getAttribute('href')));
    check(!hrefs.some((h) => /^(\.\/)?join\/|lab\/\?(lab|class)=/.test(h)), `보이는 링크 중 /join/ · /lab/?lab= · ?class= 로 가는 것이 없어요 (링크 ${hrefs.length}개)`);
    check(/챌린지/.test(await portal.page.locator('#heroLead').innerText()) && !/강사가 연 클래스/.test(await portal.page.locator('#heroLead').innerText()), '히어로 문구는 챌린지 기준이에요(클래스 안내 없음)');
    check(openedClassList.length === 0, '포털이 클래스 열린 목록(/api/classes/open)을 요청하지 않아요');
    await shot(portal.page, '04-portal');
    await audit(portal.page, '포털(챌린지 중심)', { widths: [1920, 1440, 1024, 820, 390, 360] });
  } else {
    await portal.page.locator('#labs[aria-busy="false"]').waitFor({ timeout: 30000 });
    const topics = await portal.page.locator('#labs .ptl-topic').count();
    const topicNames = await portal.page.locator('#labs .ptl-topic').evaluateAll((n) => n.map((x) => x.dataset.lab));
    check(topics === 1 && topicNames[0] === 'copilot-superapp', `포털 클래스 주제 카드(#labs) = ${topics}개 (${topicNames.join(', ')}) — 챌린지는 섞이지 않아요`);
    await shot(portal.page, '04-portal');
    await audit(portal.page, '포털(클래스 켜짐)', { widths: [1920, 1440, 1024, 820, 390, 360] });
  }
  await portal.context.close();
});

if (!CLASS_ON) {
  await stage('4a. 클래스(핸즈온) 화면이 닫혀 있어요: /join/ · /lab/?lab= · /lab/?class= 는 "지금은 챌린지만 열려 있어요" 안내', async () => {
    const { context, page } = await newPage('class-closed');
    const classApi = [];
    page.on('request', (r) => /\/api\/(classes|me)\b/.test(r.url()) && classApi.push(`${r.method()} ${new URL(r.url()).pathname}`));
    for (const [path, what] of [['join/', '/join/'], [`join/?class=c_example`, '/join/?class= (예전 초대 링크)'], ['lab/?lab=copilot-superapp', '/lab/?lab= (혼자 해보기)'], ['lab/?class=c_example', '/lab/?class= (수강생 화면)'], ['lab/', '/lab/ (랩 선택)']]) {
      await page.goto(url(path), { waitUntil: 'domcontentloaded' });
      await page.waitForFunction(() => /챌린지만/.test(document.body.innerText), undefined, { timeout: 30000 });
      const body = await page.locator('main, body').first().innerText();
      const toHub = await page.locator('a[href*="challenges/"]').first().getAttribute('href').catch(() => null);
      check(/챌린지만/.test(body) && Boolean(toHub), `${what} → "지금은 챌린지만 열려 있어요" + 챌린지 목록 링크 (${toHub})`);
    }
    check(classApi.length === 0, `닫힌 화면들은 클래스/수강생 API 를 부르지 않아요 (${classApi.join(', ') || '요청 없음'})`);
    await shot(page, '04a-join-closed');
    await page.goto(url('join/'), { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => /챌린지만/.test(document.body.innerText));
    await audit(page, '/join/ 안내 화면', { widths: [1920, 1440, 1024, 820, 390, 360] });
    await page.goto(url('lab/?lab=copilot-superapp'), { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => /챌린지만/.test(document.body.innerText));
    await shot(page, '04b-lab-closed');
    await audit(page, '/lab/?lab= 안내 화면', { widths: [1920, 1440, 1024, 820, 390, 360] });
    await context.close();
  });
}

if (CLASS_ON) await stage('4b. 코드 챌린지 마지막 스크롤 스텝: 끝까지 밀면 완료돼요 (로그인 없이 혼자 해보기 주소로 같은 플레이어 확인) · 가이드 가로 넘침', async () => {
  const labId = 'ch-code-managed-app';
  const lab = await (await fetch(url(`labs/${labId}/lab.json`))).json();
  const flat = flatActions(lab);
  const g = flat.findIndex((f) => f.stepId === '1-1-14' && f.action.kind === 'scroll'); // 끝 위치(reveal)가 캡처 맨 끝과 같은 마지막 스크롤 액션
  check(g > 0 && flat[g].action.reveal[1] + flat[g].action.reveal[3] === flat[g].action.scroll.contentHeight, `마지막 스크롤 액션 #${g}: reveal 이 캡처 맨 끝(${flat[g]?.action.scroll.contentHeight}px)에서 끝나요`);
  const failed = [];
  for (const width of [1440, 1366, 1280, 1024, 914, 1920]) {
    const { context, page } = await newPage(`scroll-${width}`, { width, height: 900 });
    await openSoloAt(page, BASE, labId, lab, flat, g);
    await page.locator('.pl [data-pl="scroller"]').waitFor({ timeout: 30000 });
    await page.waitForFunction(() => document.querySelector('[data-pl="scroll-img"]')?.complete);
    await sleep(500);
    const box = await page.locator('.pl [data-pl="scroll-win"]').boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    for (let i = 0; i < 60; i++) {
      await page.mouse.wheel(0, 300);
      await sleep(40);
    }
    await sleep(1200);
    const done = await page.evaluate(() => document.querySelector('.pl')?.dataset.done);
    if (done !== String(g + 1)) failed.push(`${width}px(done=${done})`);
    await context.close();
  }
  check(failed.length === 0, `1440×900 를 포함한 6개 폭에서 마지막 스크롤 스텝을 끝까지 밀면 완료돼요${failed.length ? ` — 완료 안 됨: ${failed.join(', ')}` : ''}`);

  // 가이드 패널 가로 넘침(코드 토큰) · 폰 시트 머리: 같은 스텝(1-1-14)의 안내에 긴 코드 `managedapps.cloud.microsoft` 가 있어요 — 폭 × 라이트/다크
  const { context, page } = await newPage('guide-code', { width: 1440, height: 900 });
  await openSoloAt(page, BASE, labId, lab, flat, g);
  await page.locator('.pl [data-pl="guide"]').waitFor({ timeout: 30000 });
  await sleep(800);
  // 스크롤 창은 캡처 이미지가 창보다 길어서 안쪽이 잘려 보이는 게 설계예요(그 안을 스크롤) — 그 한 줄만 빼고 나머지(가이드·머리·시트)는 그대로 점검해요
  await audit(page, '코드 챌린지 플레이어(가이드 · 폰 시트; 스크롤 창 안쪽 잘림은 설계라 제외)', { widths: [1920, 1440, 1024, 820, 640, 390, 360], ignore: /div\.pl-scroll__inner — cut off by div\.pl-scroll /});
  const guideBox = await page.evaluate(() => {
    const g = document.querySelector('.pl [data-pl="guide"]');
    return g ? { sw: g.scrollWidth, cw: g.clientWidth } : null;
  });
  check(guideBox && guideBox.sw <= guideBox.cw + 1, `가이드 패널 가로 스크롤 없음 (scrollWidth ${guideBox?.sw} ≤ clientWidth ${guideBox?.cw})`);
  await context.close();
});

if (KEY) {
  await stage('5. 강사 "챌린지 모드": 통계 · 사용자 목록(비어 있음) · 오버플로', async () => {
    const { context, page } = await newPage('admin');
    await page.goto(url('admin/'), { waitUntil: 'domcontentloaded' });
    await page.locator('#adminKey').waitFor();
    await page.locator('#adminKey').fill(KEY);
    await page.locator('#adminKey').press('Enter');
    if (CLASS_ON) {
      await page.locator('#modeBar:not([hidden])').waitFor({ timeout: 30000 });
      check((await page.locator('#mode-class').count()) === 1 && (await page.locator('#mode-challenge').count()) === 1, '강사 화면에 [클래스 | 챌린지] 전환이 있어요');
      await page.locator('#mode-challenge').click();
    }
    await page.locator('.adm-ch-tiles').waitFor({ timeout: 30000 });
    await page.locator('[data-f="cards"]:not([hidden]) .adm-ch-card').first().waitFor({ timeout: 30000 });
    if (!CLASS_ON) {
      check((await page.locator('#modeBar').isVisible()) === false && (await page.locator('#mode-class:visible').count()) === 0, '강사 로그인 직후 바로 챌린지 현황 — [클래스 | 챌린지] 전환 탭이 없어요');
      const session = await page.evaluate(() => ({ local: Object.keys(localStorage).filter((k) => /token/i.test(k)), session: Object.keys(sessionStorage).filter((k) => /hl\.admin\.token/.test(k)) }));
      check(session.local.length === 0 && session.session.length === 1, `강사 토큰은 sessionStorage 에만 있어요 (localStorage 토큰 키 ${session.local.length}개, sessionStorage hl.admin.token ${session.session.length}개)`);
      for (const search of ['?mode=class', '?class=c_example', '?lab=copilot-superapp']) {
        await page.goto(url(`admin/${search}`), { waitUntil: 'domcontentloaded' });
        await page.locator('.adm-ch-tiles').waitFor({ timeout: 30000 });
        check(new URL(page.url()).search === '' && (await page.locator('#modeBar').isVisible()) === false, `/admin/${search} → 챌린지 현황 (주소 정리됨: "${new URL(page.url()).search}")`);
      }
      await page.goto(url('admin/'), { waitUntil: 'domcontentloaded' });
      await page.locator('.adm-ch-tiles').waitFor({ timeout: 30000 });
      await page.locator('[data-f="cards"]:not([hidden]) .adm-ch-card').first().waitFor({ timeout: 30000 });
      // 같은 탭을 새로고침해도 강사 로그인이 유지돼요 (sessionStorage)
      check((await page.locator('#adminKey').count()) === 0, '같은 탭에서 /admin/ 을 다시 열어도(새로고침) 로그인이 유지돼요');
    }
    const cards = await page.locator('.adm-ch-card').count();
    const text = await page.locator('#app').innerText();
    check(cards === manifest.labs.filter((l) => l.kind === 'challenge' && l.status === 'published').length, `챌린지 카드 ${cards}개 (게시된 챌린지 수와 같아요)`);
    check(!/계정 기능이 아직 꺼져 있어요/.test(text), '"계정 기능이 아직 꺼져 있어요" 안내 없음 (서버 accounts=entra)');
    check(/로그인|사용자|가입/.test(text), '통계 · 사용자 영역이 보여요');
    await shot(page, '05-admin-challenge-mode', { fullPage: true });
    await audit(page, '강사 챌린지 모드', { widths: [1920, 1440, 1024, 820, 640, 390] });
    if (CLASS_ON) {
      await page.locator('#mode-class').click();
      await page.locator('#newClass, #classList, .adm-home').first().waitFor({ timeout: 30000 });
      check(true, '다시 [클래스] 로 돌아와도 정상');
    }
    // 새 탭은 로그아웃 상태(토큰이 sessionStorage 라서 탭마다 따로)
    const second = await context.newPage();
    await second.goto(url('admin/'), { waitUntil: 'domcontentloaded' });
    await second.locator('#adminKey').waitFor({ timeout: 30000 });
    check(true, '새 탭의 /admin/ 은 로그인 화면이에요 (강사 로그인은 탭마다 따로)');
    await second.close();
    await context.close();
  });
}

const unexpected = watched.filter((w) => !/Failed to load resource/.test(w));
check(unexpected.length === 0, `브라우저 콘솔 오류·404·5xx·실패 요청 0건${unexpected.length ? ` — ${unexpected.length}건: ${unexpected.slice(0, 6).join(' | ')}` : ''}`);
await Promise.race([browser.close(), sleep(10000)]);
console.log(`\n${problems.length ? `실패/예외 ${problems.length}건` : '모두 통과'} — 통과 ${total - problems.length}/${total}  · 스크린샷: ${OUT}`);
if (problems.length) console.log(problems.map((p) => ` - ${p}`).join('\n'));
process.exit(problems.length ? 1 : 0);
