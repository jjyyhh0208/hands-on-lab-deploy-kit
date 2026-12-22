// 게임 유형 챌린지(docs/game-challenge.md)를 사이트에서 로그인 없이 점검하는 시험. 게임 4종(선로 · 두더지 · 오락실 전투기 · 블록 러너)을 같은 도구로 돌려요.
//   node tests/live/challenge-game.mjs https://<사이트> [static|layout|play] [--lab <게임 챌린지 id>]      (기본 --lab ch-copilot-quiz-surfer)
//   로컬 리허설: npm run serve -- --port 8099 → node tests/live/challenge-game.mjs http://127.0.0.1:8099 layout --lab ch-copilot-quiz-whack
// 게임 랩은 클래스 화면(?lab=)으로 열 수 없어서 tests/live/challenge-solo.mjs 로는 점검할 수 없어요. layout · play 는 **브라우저 안에서만** config.js 를 mock 모드로 바꿔서
// (서버 호출·로그인 없음, 운영 데이터에 아무것도 쓰지 않아요) 사이트의 JS/CSS/lab.json/게임 파일을 그대로 쓰고 아래를 확인해요.
// 게임 챌린지는 서버(API)가 정답을 판정하고 브라우저 mock 에는 정답 키가 없어서(없으면 503), 이 시험은 **내 컴퓨터의 저장소에 있는** api/src/game-keys/<id>.json 을 이 브라우저의
// mock 설정(mockGameKeys)에만 넣어요 — 서버에는 아무것도 보내지 않고, 서버의 판정 경로(로그인 필요)는 이 시험으로 확인할 수 없어요.
// 게임 종류는 게임 화면의 요소로 알아내요: #signs = 블록 러너, #card-start = 두더지, #quiz-card = 오락실 전투기(마우스로 전투기를 힐팩에 날려요), #hud-stage = 선로. 새 게임이 이 중 하나가 아니면 "unknown" 으로 멈춰요(어댑터를 추가하세요).
//   static: 브라우저 없이. ① 게임 파일에 정답 키(해설 · 왜 아닌지 · 더 읽기 문장)가 없어요 ② 정답 키 파일이 사이트로 서비스되지 않아요 ③ API 의 게임 경로가 로그인 없이는 401 이고
//           CORS preflight 가 허용돼요(404 면 API 코드가 아직 안 올라간 거예요; 로컬 mock 서버는 API 가 없어서 건너뛰어요)
//   layout: ① 플레이어에서 게임이 열리고(iframe → ready → 시작 버튼이 눌러져요) 폭 1920/1440/820/390/360 × 라이트/다크에서 넘치지 않고 시작 화면 · HUD 가 실제 문제 수를 말해요
//           ② 플레이어 위쪽 칩 · 막대 레이아웃 감사(auditPageLayout) ③ 허브 카드(게임 표시 · 커버 그림 · "최대 N점") ④ 강사 챌린지 카드("만점률") — 모두 콘솔/네트워크 오류 0건
//   play:   게임을 끝까지 플레이(오답 1번 → 다시 → 문제 전부 정답): 화면에 정답/해설이 없다가 판정 뒤에만 나와요 · 오답 뒤에도 맞힌 만큼 "최고 점수 N점"이 남고 · 만점 때 결과 띠(+못 받은 점수만) ·
//           저장된 진행 · 허브 카드 완료 · 새로고침 뒤 "내 최고" · 내려받은 모든 파일에 정답 문장이 없어요. 문제당 서버 하한(game.minSecondsPerRound)보다 빠르게 답하지 않아요 (약 1.5~3분)
import { existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { ROOT } from '../e2e/lib/site.mjs';
import { auditPageLayout } from '../player/game-audit.mjs';

const args = process.argv.slice(2);
const BASE = args.find((a) => /^https:\/\/|^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?/.test(a))?.replace(/\/+$/, '');
const LOCAL = /^http:/.test(BASE ?? '');
const MODE = args.find((a) => a === 'static' || a === 'layout' || a === 'play') ?? 'layout';
const ID = args.includes('--lab') ? args[args.indexOf('--lab') + 1] : 'ch-copilot-quiz-surfer';
if (!BASE) {
  console.error('사용법: node tests/live/challenge-game.mjs https://<사이트> [static|layout|play] [--lab <게임 챌린지 id>]');
  process.exit(2);
}
const OUT = join(ROOT, '.tmp', 'challenge-game', ID);
mkdirSync(OUT, { recursive: true });
const EMAIL = 'probe@example.com';
const ARGS = ['--no-first-run', '--disable-background-networking', '--ignore-gpu-blocklist', '--enable-gpu-rasterization'];

let browser;
if (MODE !== 'static') {
  for (const options of [process.env.PW_CHANNEL ? { channel: process.env.PW_CHANNEL } : null, { channel: 'chrome' }, { channel: 'msedge' }, {}].filter(Boolean)) {
    try {
      browser = await chromium.launch({ ...options, args: ARGS });
      break;
    } catch {}
  }
  if (!browser) {
    console.error('브라우저를 실행할 수 없어요');
    process.exit(2);
  }
}

const manifest = await (await fetch(`${BASE}/labs/index.json`)).json();
const meta = manifest.labs.find((l) => l.id === ID);
if (!meta?.game) {
  console.error(`${ID} 는 게임 챌린지가 아니에요 (매니페스트에 game 이 없어요)`);
  process.exit(2);
}
const rounds = meta.game.rounds;
const minSec = Number(meta.game.minSecondsPerRound) || 0;
// 블록 러너의 목숨(game.lives, 매니페스트): 앞의 (LIVES − 1)번 오답은 서버가 봐주고 LIVES 번째 오답이 도전을 끝내요. 없으면 1 = 첫 오답에서 끝나요. 블록 러너는 3개예요(play 점검이 이 값을 확인해요)
const LIVES = Number.isInteger(meta.game.lives) && meta.game.lives > 1 ? meta.game.lives : 1;
const keyFile = join(ROOT, 'api', 'src', 'game-keys', `${ID}.json`);
if (!existsSync(keyFile)) {
  console.error(`정답 키 파일이 없어요 → ${keyFile} (저장소의 이 게임 챌린지 키가 있는 커밋에서 실행하세요)`);
  process.exit(2);
}
const KEY = JSON.parse(readFileSync(keyFile, 'utf8'));
const answerOf = (qid) => KEY.questions.find((q) => q.id === qid)?.answer;
const keyOf = (qid) => KEY.questions.find((q) => q.id === qid);
const CHOICES = Number.isInteger(KEY.choices) && KEY.choices > 1 ? KEY.choices : 4;
const EXPECT_REVEAL = KEY.reveal !== 'after'; // 'after' 키는 오답에도 정답을 숨겨요
// 브라우저가 내려받는 어떤 파일에도 들어 있으면 안 되는 문장: 해설 · "왜 아닌지" · "더 읽기".
//  - 전체 문장(그리고 JSON 으로 이스케이프된 모양)은 어느 파일에서든 안 돼요.
//  - 여러 줄 문장의 한 줄(8자 이상)도 안 돼요 — 다만 다른 랩 폴더(/labs/<이 게임이 아닌 랩>/)의 글은 빼요: 게임 해설은 학습 랩의 글에서 나와서 줄 하나가 우연히 같을 수 있어요(일부러 공개하는 내용).
const secretStrings = KEY.questions.flatMap((q) => [q.explanation, q.study, ...(Array.isArray(q.notWhy) ? q.notWhy : [])]).filter((s) => typeof s === 'string' && s.trim().length >= 8);
const forms = (s) => [s, JSON.stringify(s).slice(1, -1)];
const FULL = [...new Set(secretStrings.map((s) => s.trim()).flatMap(forms))];
const LINES = [...new Set(secretStrings.flatMap((s) => s.split('\n')).map((s) => s.trim()).filter((s) => s.length >= 8).flatMap(forms))];
const SECRETS = [...new Set([...FULL, ...LINES])];
/** `text` 안에 든 정답 문장 수. `url` 이 다른 랩 폴더 안이면 줄 단위 조각은 세지 않아요. */
const textsLeft = (text, url = '') => {
  const lab = /\/labs\/([^/]+)\//.exec(url)?.[1];
  return (lab && lab !== ID ? FULL : SECRETS).filter((s) => text.includes(s)).length;
};
const flat = (text) => text.replace(/\s+/g, ' ').trim();
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

let failures = 0;
const check = (ok, message) => {
  if (!ok) failures++;
  console.log(`${ok ? '✔' : '✖'} ${message}`);
};

async function newCtx(viewport, scheme = 'light') {
  const context = await browser.newContext({ viewport, colorScheme: scheme, deviceScaleFactor: 1 });
  context.setDefaultTimeout(30000);
  await context.route('https://cdn.jsdelivr.net/**', (r) => r.fulfill({ status: 200, contentType: 'text/css', body: '' }));
  await context.route('**/assets/js/shared/config.js', (r) =>
    r.fulfill({ contentType: 'text/javascript', body: `window.HL_CONFIG = { apiBase: '', timeoutMs: 10000, pollMs: 2000, mockAdminKey: 'demo', mockLatencyMs: 15, mockChallengeMinSecondsPerAction: 0.8, mockGameKeys: ${JSON.stringify({ [ID]: KEY })}, features: { classMode: false } };` }),
  );
  await context.addInitScript(() => sessionStorage.setItem('hl.ch.nickAsked', '1'));
  const page = await context.newPage();
  page.errs = [];
  page.on('console', (m) => m.type() === 'error' && !/Failed to load resource/.test(m.text()) && page.errs.push(`console: ${m.text()}`));
  page.on('pageerror', (e) => page.errs.push(`pageerror: ${e.message}`));
  page.on('response', (r) => r.status() >= 400 && !/jsdelivr/.test(r.url()) && page.errs.push(`HTTP ${r.status()} ${r.url()}`));
  page.on('requestfailed', (r) => !/jsdelivr/.test(r.url()) && r.failure()?.errorText !== 'net::ERR_ABORTED' && page.errs.push(`requestfailed ${r.url()} ${r.failure()?.errorText}`));
  return { context, page };
}
const signIn = async (page) => {
  await page.goto(`${BASE}/login/`, { waitUntil: 'domcontentloaded' });
  await page.evaluate(async (e) => (await import('/assets/js/shared/auth.js')).auth.signIn({ email: e }), EMAIL);
};
const gameFrame = (page) => page.frames().find((f) => f.url().includes('/game/index.html'));
const readyEvent = (page) => page.waitForFunction(() => document.querySelector('.pl-game iframe')?.contentWindow?.HL_GAME?.events.some((e) => e.type === 'ready'), null, { timeout: 120000 });
const errorsOf = (page) => (page.errs.length ? ` ${page.errs.slice(0, 2).join(' | ')}` : '');
const detectKind = (frame) => frame.evaluate(() => (document.getElementById('signs') ? 'blocks' : document.getElementById('card-start') ? 'whack' : document.getElementById('quiz-card') ? 'space' : document.getElementById('hud-stage') ? 'surfer' : 'unknown'));
const openGame = async (page) => {
  await page.goto(`${BASE}/lab/?challenge=${ID}`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.pl-game iframe');
  await readyEvent(page);
  const frame = gameFrame(page);
  // 시작 버튼은 서버(여기서는 mock)가 첫 문제 순서를 줘야 눌러져요: 눌러질 때까지 기다린 뒤 확인해요
  await frame.waitForFunction(() => !document.getElementById('btn-start')?.disabled, null, { timeout: 30000 }).catch(() => {});
  return frame;
};

if (MODE === 'layout') {
  for (const scheme of ['light', 'dark']) {
    // 게임은 PC 전용이에요(사용자 지시): 게임 화면은 PC 폭만 확인해요. 허브 · 강사 카드(아래)는 일반 페이지라 좁은 폭도 그대로 봐요.
    for (const [w, h] of [[1920, 1080], [1440, 900], [1280, 800], [1024, 768]]) {
      const { context, page } = await newCtx({ width: w, height: h }, scheme);
      await signIn(page);
      const frame = await openGame(page);
      const kind = await detectKind(frame);
      const info = await frame.evaluate(() => {
        const view = (document.querySelector('canvas') ?? document.body).getBoundingClientRect();
        const b = document.querySelector('#btn-start');
        const strong = [...document.querySelectorAll('#overlay-start .subtitle strong')].map((s) => s.textContent.trim()).join(' ');
        return {
          cw: Math.round(view.width),
          ch: Math.round(view.height),
          startBtn: Boolean(b) && !b.disabled,
          intro: strong,
          hud: document.getElementById('hud-stage')?.textContent.trim() ?? '',
          total: document.getElementById('hud-total')?.textContent.trim() ?? '',
          dataRounds: [...document.querySelectorAll('[data-rounds]')].map((n) => n.textContent.trim()),
          dataBank: [...document.querySelectorAll('[data-bank]')].map((n) => n.textContent.trim()),
        };
      });
      const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      const box = await page.locator('.pl-game iframe').boundingBox();
      const inside = box.x >= -1 && box.x + box.width <= w + 1;
      await page.screenshot({ path: join(OUT, `game-${w}-${scheme}.png`) });
      check(kind !== 'unknown' && info.cw > 100 && info.ch > 100 && info.startBtn && over <= 0 && inside && page.errs.length === 0, `게임(${kind}) ${w}x${h} ${scheme}: 화면 ${info.cw}x${info.ch} · 시작 버튼 ${info.startBtn} · 페이지 오버플로 ${over} · iframe 이 창 안 ${inside} · 오류 ${page.errs.length}${errorsOf(page)}`);
      // 시작 화면과 HUD 가 실제 문제 수(서버가 준 순서의 길이)를 말해요 — 게임 HTML 의 옛 숫자가 남아 있으면 안 돼요
      const countOk =
        kind === 'surfer'
          ? info.intro.includes(`${rounds}문제 돌파`) && info.hud === `0 / ${rounds}`
          : info.dataRounds.length > 0 && info.dataRounds.every((n) => n === String(rounds)) && info.total === String(rounds) && info.dataBank.every((n) => n === String(KEY.questions.length));
      const countText = kind === 'surfer' ? `시작 화면 "${info.intro}" · HUD "${info.hud}"` : `문제 수 표시 ${JSON.stringify(info.dataRounds)} · HUD 전체 "${info.total}"${info.dataBank.length ? ` · 문제 은행 ${JSON.stringify(info.dataBank)}` : ''}`;
      check(countOk, `게임(${kind}) ${w}x${h} ${scheme}: ${countText} (${rounds}문제${info.dataBank.length ? ` · 은행 ${KEY.questions.length}개` : ''}여야 해요)`);
      // 플레이어 위쪽 칩 · 막대 · 안내가 잘리거나 삐져나오거나 겹치지 않아요 (말줄임 0)
      const pageIssues = await page.evaluate(auditPageLayout);
      check(pageIssues.length === 0, `게임(${kind}) ${w}x${h} ${scheme}: 위쪽 칩 · 막대 레이아웃 감사 ${pageIssues.length === 0 ? '문제 0' : pageIssues.slice(0, 3).join(' | ')}`);
      await context.close();
    }
  }
  for (const scheme of ['light', 'dark']) {
    for (const [w, h] of [[1440, 900], [390, 844], [360, 740]]) {
      const { context, page } = await newCtx({ width: w, height: h }, scheme);
      await signIn(page);
      await page.goto(`${BASE}/challenges/`, { waitUntil: 'domcontentloaded' });
      const card = page.locator(`.hl-ch-card[data-challenge="${ID}"]`);
      await card.waitFor();
      await card.scrollIntoViewIfNeeded();
      // 그림은 lazy 라서 카드가 보인 뒤에 불러와요: 불러올 때까지 기다린 다음 확인해요
      await page.waitForFunction((id) => { const i = document.querySelector(`.hl-ch-card[data-challenge="${id}"] img`); return i && i.complete && i.naturalWidth > 0; }, ID, { timeout: 20000 }).catch(() => {});
      const imgOk = await card.locator('img').evaluate((i) => i.complete && i.naturalWidth > 0);
      const m = await page.evaluate((id) => { const c = document.querySelector(`.hl-ch-card[data-challenge="${id}"]`); return { page: document.documentElement.scrollWidth - document.documentElement.clientWidth, card: c.scrollWidth - c.clientWidth }; }, ID);
      const badge = await card.locator('[data-badge="game"]').count();
      const state = await card.getAttribute('data-state');
      const text = (await card.innerText()).replace(/\s+/g, ' ');
      const maxOk = new RegExp(`최대 ${meta.points}점`).test(text);
      check(badge === 1 && imgOk && state === 'not_started' && m.page <= 0 && m.card <= 1 && maxOk && page.errs.length === 0, `허브 카드 ${w}x${h} ${scheme}: 게임 표시 ${badge} · 커버 그림 ${imgOk} · 상태 ${state} · "최대 ${meta.points}점" ${maxOk} · 오버플로 페이지 ${m.page}/카드 ${m.card} · 오류 ${page.errs.length}${errorsOf(page)}`);
      const cardIssues = await page.evaluate(auditPageLayout, { roots: [`.hl-ch-card[data-challenge="${ID}"]`, '#points'], header: false });
      check(cardIssues.length === 0, `허브 카드 ${w}x${h} ${scheme}: 레이아웃 감사 ${cardIssues.length === 0 ? '문제 0' : cardIssues.slice(0, 3).join(' | ')}`);
      await context.close();
    }
  }
  for (const scheme of ['light', 'dark']) {
    for (const [w, h] of [[1440, 900], [390, 844], [360, 740]]) {
      const { context, page } = await newCtx({ width: w, height: h }, scheme);
      await page.goto(`${BASE}/admin/`, { waitUntil: 'domcontentloaded' });
      await page.getByLabel('강사 키').fill('demo');
      await page.getByRole('button', { name: '로그인', exact: true }).click();
      await page.locator('#session').waitFor();
      const card = page.locator('.adm-ch-card', { hasText: meta.title.split(':')[0] });
      await card.waitFor();
      const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      const badge = await card.locator('[data-f="game"]').isVisible();
      const adminText = (await card.innerText()).replace(/\s+/g, ' ');
      const labelled = /만점률/.test(adminText) && new RegExp(`최대 ${meta.points}점`).test(adminText);
      check(badge && labelled && over <= 0 && page.errs.length === 0, `강사 카드 ${w}x${h} ${scheme}: 게임 표시 ${badge} · "만점률" · "최대 ${meta.points}점" ${labelled} · 오버플로 ${over} · 오류 ${page.errs.length}${errorsOf(page)}`);
      const adminIssues = await page.evaluate(auditPageLayout, { roots: ['.adm-ch-card'], header: false });
      check(adminIssues.length === 0, `강사 카드 ${w}x${h} ${scheme}: 레이아웃 감사 ${adminIssues.length === 0 ? '문제 0' : adminIssues.slice(0, 3).join(' | ')}`);
      await context.close();
    }
  }
}

if (MODE === 'static') {
  // 브라우저 없이, 로그인 없이: ① 게임 파일에 정답이 없어요 ② 정답 키 파일이 서비스되지 않아요 ③ API 의 게임 경로 (401 / preflight)
  const folder = join(ROOT, 'labs', ID, 'game');
  const files = [];
  const walk = (dir, base = '') => {
    for (const name of (existsSync(dir) ? readdirSync(dir, { withFileTypes: true }) : [])) {
      const rel = base ? `${base}/${name.name}` : name.name;
      if (name.isDirectory()) walk(join(dir, name.name), rel);
      else if (/\.(js|css|html|json|txt)$/i.test(name.name)) files.push(rel);
    }
  };
  walk(folder);
  let leaks = 0;
  let missing = 0;
  for (const rel of files) {
    const res = await fetch(`${BASE}/labs/${ID}/game/${rel}`);
    if (res.status !== 200) {
      missing++;
      continue;
    }
    const text = await res.text();
    // 문제 데이터 파일에는 answer / explanation / notWhy / study 필드도 없어야 해요 (게임 코드의 판정 메시지 처리는 필드 이름이 나와도 괜찮아요)
    const dataFile = /(^|\/)(questions|manifest)[^/]*\.(js|json)$/i.test(rel);
    const fields = dataFile && /["']?(answer|explanation|notWhy|study)["']?\s*:/.test(text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, ''));
    if (SECRETS.some((e) => text.includes(e)) || fields) {
      leaks++;
      console.log(`  유출: ${rel}`);
    }
  }
  check(files.length > 0 && missing === 0 && leaks === 0, `${ID} 게임 텍스트 파일 ${files.length}개(js/css/html/json/txt): 전부 200 · 정답/해설/왜 아닌지/더 읽기 문장 유출 ${leaks}건 (못 받은 파일 ${missing}) · 검사한 문장 ${SECRETS.length}개`);
  // 로컬 서버(npm run serve)는 저장소 전체를 서비스해서 api/ 아래 키 파일이 200 으로 보여요 — 실제 사이트 산출물에는 api/ 가 없으니 로컬에서는 이 경로만 건너뛰어요
  for (const path of [`/api/src/game-keys/${ID}.json`, `/game-keys/${ID}.json`, `/labs/${ID}/game-keys/${ID}.json`, `/labs/${ID}/${ID}.json`]) {
    if (LOCAL && path.startsWith('/api/')) continue;
    const res = await fetch(`${BASE}${path}`, { redirect: 'manual' });
    const body = res.status === 200 ? await res.text() : '';
    check(!(res.status === 200 && (SECRETS.some((e) => body.includes(e)) || /"questions"\s*:/.test(body))), `사이트 ${path} → ${res.status} (정답 키가 서비스되지 않아요)`);
  }
  const config = await (await fetch(`${BASE}/assets/js/shared/config.js`)).text();
  const apiBase = config.match(/apiBase:\s*'([^']*)'/)?.[1]?.replace(/\/+$/, '');
  if (!apiBase && LOCAL) console.log('  (로컬 mock 서버라 apiBase 가 없어요 — API 점검은 건너뛰어요)');
  else check(Boolean(apiBase), `config.js 의 apiBase = ${apiBase || '(없음)'}`);
  if (apiBase) {
    const send = (method, path, { origin, token, body } = {}) =>
      fetch(`${apiBase}${path}`, { method, headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(origin ? { Origin: origin } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
    const health = await (await send('GET', '/api/health')).json().catch(() => ({}));
    check(health.status === 'ok', `/api/health → ${health.status} (labs ${health.checks?.labs})`);
    const attemptPath = `/api/challenges/${ID}/game/attempt`;
    const noAuth = await send('POST', attemptPath, { body: {} });
    check(noAuth.status === 401, `POST ${attemptPath} 로그인 없이 → ${noAuth.status} (401 이어야 해요; 404 면 API 코드가 아직 안 올라간 거예요)`);
    const forged = await send('POST', attemptPath, { token: 'x.y.z', body: {} });
    check(forged.status === 401, `POST ${attemptPath} 위조 토큰 → ${forged.status}`);
    const progress = await send('POST', `/api/challenges/${ID}/progress`, { body: { stepId: '1-1-01', actionIndex: 0, event: 'action' } });
    check(progress.status === 401, `POST /api/challenges/${ID}/progress 로그인 없이 → ${progress.status}`);
    const roundPath = `/api/challenges/${ID}/game/round`;
    const roundNoAuth = await send('POST', roundPath, { body: {} });
    check(roundNoAuth.status === 401, `POST ${roundPath} 로그인 없이 → ${roundNoAuth.status} (401 이어야 해요; 404 면 라운드 티켓 API 가 아직 안 올라간 거예요)`);
    const roundForged = await send('POST', roundPath, { token: 'x.y.z', body: {} });
    check(roundForged.status === 401, `POST ${roundPath} 위조 토큰 → ${roundForged.status}`);
    const pre = await fetch(`${apiBase}${attemptPath}`, { method: 'OPTIONS', headers: { Origin: BASE, 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'authorization,content-type' } });
    const methods = (pre.headers.get('access-control-allow-methods') ?? '').toUpperCase();
    check(pre.status === 204 && pre.headers.get('access-control-allow-origin') === BASE && methods.includes('POST'), `preflight POST ${attemptPath} → ${pre.status}, 허용 오리진 ${pre.headers.get('access-control-allow-origin')}, 메서드 ${methods}`);
    const evil = await fetch(`${apiBase}${attemptPath}`, { method: 'OPTIONS', headers: { Origin: 'https://evil.example', 'Access-Control-Request-Method': 'POST' } });
    check(!evil.headers.get('access-control-allow-origin'), `다른 오리진 preflight → 허용 헤더 없음 (${evil.status})`);
  }
}

if (MODE === 'play') {
  const { context, page } = await newCtx({ width: 1100, height: 760 });
  // 내려받은 모든 텍스트 파일(게임 · lab.json · 매니페스트 · 플레이어 JS …)에 정답 문장이 없어요 (이 시험이 브라우저에 직접 넣어 주는 config.js 만 빼요)
  const downloads = [];
  page.on('response', async (response) => {
    try {
      const type = response.headers()['content-type'] ?? '';
      if (!/json|text|javascript|html|css/.test(type) || response.url().includes('/assets/js/shared/config.js')) return;
      downloads.push({ url: response.url(), body: await response.text() });
    } catch {}
  });
  await signIn(page);
  const frame = await openGame(page);
  const kind = await detectKind(frame);
  check(kind !== 'unknown', `게임 종류: ${kind}`);
  if (kind === 'unknown') process.exit(1);
  console.log(`  (${ID}: ${rounds}문제 · 은행 ${KEY.questions.length}개 · 선택지 ${CHOICES}개 · 문제당 하한 ${minSec}초 · ${EXPECT_REVEAL ? '오답에 정답 공개' : '오답에도 정답 숨김'})`);
  const bank = kind === 'whack' ? await loadBank() : [];
  check(new RegExp(`최대 ${meta.points}점`).test(await page.locator('#topTitle').innerText()), `플레이어 머리글에 "최대 ${meta.points}점"`);
  const PER = meta.points / rounds;
  const partial = (n) => Math.floor((meta.points * n) / rounds);

  // 서버 하한: 한 도전 안에서 연속한 두 답 사이는 minSecondsPerRound 이상이어야 점수가 인정돼요 (사람처럼 읽고 답하는 속도)
  let lastAnswerAt = 0;
  const gap = async () => {
    const wait = lastAnswerAt + minSec * 1000 + 150 - Date.now();
    if (wait > 0) await sleep(wait);
  };
  const waitRound = (round) =>
    ({
      surfer: () => frame.waitForFunction((n) => window.HL_GAME.state.quizIndex === n - 1 && window.HL_GAME.state.quizActive, round, { timeout: 60000 }),
      space: () => frame.waitForFunction((n) => window.HL_GAME.state.round === n && window.HL_GAME.state.phase === 'quiz' && window.HL_GAME.state.quizActive, round, { timeout: 60000 }),
      whack: () => frame.waitForFunction((n) => window.HL_GAME.state.phase === 'play' && window.HL_GAME.state.round === n - 1 && performance.now() >= window.HL_GAME.state.armedAt, round, { timeout: 60000 }),
      blocks: () =>
        frame
          .waitForFunction((n) => window.HL_GAME.state.round === n && window.HL_GAME.state.sub === 'play' && window.HL_GAME.state.quizActive, round, { timeout: 60000 })
          .catch(async (error) => {
            // 시간 안에 문제가 안 나왔으면 왜인지 화면 상태를 같이 알려 줘요 (목숨 0 으로 쓰러졌는지, 달리기에서 멈췄는지)
            const now = await frame.evaluate(() => {
              const s = window.HL_GAME.state;
              return { round: s.round, sub: s.sub, hp: s.hp, hits: s.hits, dodges: s.dodges, quizActive: s.quizActive, runClock: Math.round(s.runClock * 10) / 10, speed: Math.round(s.speed) };
            }).catch(() => null);
            throw new Error(`블록 러너: ${round}번째 문제가 안 나왔어요 (${error.message.split('\n')[0]}) 지금 상태 ${JSON.stringify(now)}`);
          }),
    })[kind]();
  const count = (type) => frame.evaluate((t) => window.HL_GAME.events.filter((e) => e.type === t).length, type);
  const waitCount = (type, before) => frame.waitForFunction(([t, n]) => window.HL_GAME.events.filter((e) => e.type === t).length > n, [type, before], { timeout: 60000 });
  /** 블록 러너: 진짜 키(← →, 스페이스)로 블록 `pos` 아래까지 걸어가서(마찰로 멈출 때까지) 서요. 라운드가 끝났으면 false. */
  async function walkTo(pos) {
    for (let i = 0; i < 700; i++) {
      const s = await frame.evaluate((p) => {
        const st = window.HL_GAME.state;
        return { sub: st.sub, dx: st.blocks[p].x - st.player.x, vx: st.player.vx, ground: st.player.onGround };
      }, pos);
      if (s.sub !== 'play') return false;
      if (Math.abs(s.dx) < 6 && Math.abs(s.vx) < 25 && s.ground) break;
      const remaining = s.dx - (s.vx * Math.abs(s.vx)) / (2 * 950);
      if (Math.abs(remaining) < 3) {
        await page.keyboard.up('ArrowRight');
        await page.keyboard.up('ArrowLeft');
      } else if (remaining > 0) {
        await page.keyboard.up('ArrowLeft');
        await page.keyboard.down('ArrowRight');
      } else {
        await page.keyboard.up('ArrowRight');
        await page.keyboard.down('ArrowLeft');
      }
      await sleep(14);
    }
    await page.keyboard.up('ArrowRight');
    await page.keyboard.up('ArrowLeft');
    return true;
  }
  const explainSeen = []; // 오른 답마다 "게임이 서버의 해설을 보여 줬나" (한 번에 모아서 보고해요)
  let spaceKickerChecked = false;
  let blocksZoneChecked = false;
  let questionHazardProbed = false;
  /** 블록 러너 2번째 문제가 나온 뒤 2.4초 동안 화면 상태를 읽어요: 화살표 경고 → 오른쪽에서 바위가 날아옴 · 남은 시간이 계속 줄어요 (장애물이 시계를 멈추지 않아요). */
  async function probeQuestionHazard() {
    const seen = { warn: null, boulder: null, left0: null, left1: null, hp0: null, hp1: null, samples: 0 };
    const until = Date.now() + 2400;
    while (Date.now() < until) {
      const s = await frame.evaluate(() => {
        const st = window.HL_GAME.state;
        return { left: st.timeLeft, hp: st.hp, marks: st.qWarnings.map((m) => ({ x: m.x, left: m.left })), live: st.hazards.filter((h) => h.q && h.state === 'live').map((h) => ({ sprite: h.sprite, x: h.x })) };
      });
      seen.samples++;
      if (seen.left0 === null) {
        seen.left0 = s.left;
        seen.hp0 = s.hp;
      }
      seen.left1 = s.left;
      seen.hp1 = s.hp;
      if (!seen.warn && s.marks.length) seen.warn = { ...s.marks[0], at: Date.now() };
      if (!seen.boulder && s.live.length) seen.boulder = { ...s.live[0], at: Date.now() };
      await sleep(120);
    }
    return seen;
  }

  /**
   * 블록 러너(달리기 구간이 있는 판): 달리는 동안 장애물을 피하는 사람 흉내. 진짜 키만 눌러요: 스페이스(점프, 장애물이 발 앞에 오면) · ↓(높이 나는 박쥐는 숙이기).
   * 장애물은 화면을 읽듯이 HL_GAME.state.hazards 에서 읽어요(서버 · 정답과 무관). 페이지가 닫히거나 이동하면 저절로 멈춰요.
   */
  let dodger = null;
  function startDodger() {
    if (kind !== 'blocks') return;
    stopDodger();
    const box = { stopped: false, down: new Set() };
    dodger = box;
    const press = async (key, on) => {
      if (on === box.down.has(key)) return;
      if (on) box.down.add(key);
      else box.down.delete(key);
      await (on ? page.keyboard.down(key) : page.keyboard.up(key)).catch(() => {});
    };
    const read = () => {
      const s = window.HL_GAME.state;
      return { sub: s.sub, speed: s.speed, p: { x: s.player.x }, list: s.hazards.filter((h) => h.state === 'live').map((h) => ({ kind: h.kind, fly: h.fly, x: h.x, w: h.w, vw: h.vw })) };
    };
    box.done = (async () => {
      while (!box.stopped) {
        let s;
        try {
          s = await frame.evaluate(read);
        } catch {
          break;
        }
        if (s.sub !== 'run') {
          await press('Space', false);
          await press('ArrowDown', false);
          await sleep(25);
          continue;
        }
        const ahead = s.list.filter((h) => h.x + h.w / 2 > s.p.x - 7).sort((a, b) => a.x - b.x)[0];
        let jumpNow = false;
        let duck = false;
        if (ahead) {
          const front = ahead.x - ahead.w / 2 - (s.p.x + 5);
          const t = front / Math.max(60, s.speed - (ahead.vw ?? 0));
          if (ahead.fly === 'high') duck = t < 0.36;
          else jumpNow = t < (ahead.kind === 'pit' ? 0.12 : 0.2);
        }
        await press('ArrowDown', duck);
        await press('Space', jumpNow && !duck);
        await sleep(6);
      }
      await press('Space', false);
      await press('ArrowDown', false);
    })();
  }
  function stopDodger() {
    if (dodger) dodger.stopped = true;
    dodger = null;
  }

  /** 한 문제에 답해요(맞는 보기 또는 `wrong` 이면 그 다음 보기). 판정 결과 화면이 뜰 때까지 기다리고 어느 문제 · 어느 보기였는지 돌려줘요. */
  async function shoot(round, wrong = false) {
    // 블록 러너 2번째 문제(정답을 칠 문제): 문제가 나오기 전에 괴물 하나(굴러오는 바위)를 정해 둬요 — 문제가 나오면 카운트다운 0.9초에 오른쪽에서 날아오고 그 전에 화살표 경고가 떠요.
    // 목숨(♥)은 장애물과 오답이 나눠 쓰는 한 풀이라(game.lives = 3) 바위에 맞으면 ♥ 1개를 잃어요 → 오답을 치는 3번째 문제가 아니라 정답을 치는 문제에 둬요(정답을 치면 장애물로 잃은 ♥ 가 다시 차요).
    if (kind === 'blocks' && round === 2 && !questionHazardProbed) {
      await frame.evaluate(() => Object.assign(window.HL_GAME.config, { questionHazards: true, questionCourse: [{ id: 'roller', t: 0.9 }] }));
    }
    await waitRound(round);
    let qProbe = null;
    if (kind === 'blocks' && round === 2 && !questionHazardProbed) {
      questionHazardProbed = true;
      qProbe = await probeQuestionHazard();
    }
    await gap();
    let q;
    if (kind === 'surfer') {
      const qid = await frame.evaluate(() => window.HL_GAME.state.quizList[window.HL_GAME.state.quizIndex].qid);
      const right = answerOf(qid);
      const target = wrong ? (right + 1) % CHOICES : right;
      const type = wrong ? 'fail' : 'pass';
      const before = await count(type);
      await page.keyboard.press(String(target + 1));
      await waitCount(type, before);
      q = { qid, right, target };
    } else if (kind === 'blocks') {
      // 보기는 네 블록: 서버가 정한 자리(layout)에서 맞는 보기가 선 자리를 찾아 그 아래로 걸어가 점프로 머리로 쳐요
      const { qid, row } = await frame.evaluate(() => {
        const s = window.HL_GAME.state;
        return { qid: s.quizList[s.quizIndex].qid, row: [...s.layout[s.quizIndex]] };
      });
      const rightChoice = answerOf(qid);
      const right = row.indexOf(rightChoice);
      const target = wrong ? (right + 1) % CHOICES : right;
      const type = wrong ? 'fail' : 'pass';
      const before = await count(type);
      if (!blocksZoneChecked) {
        // 문제가 나오는 순간: 장애물이 한 개도 없고(첫 것은 시계가 간 뒤 1초 이상 지나서 와요), 블록 네 개에 네 이름이 있고, 시계 이름표가 "남은 시간" 으로 바뀌어요
        blocksZoneChecked = true;
        const z = await frame.evaluate(() => ({ live: window.HL_GAME.state.hazards.filter((h) => h.state === 'live').length, labels: window.HL_GAME.state.blocks.map((b) => String(b.label).trim()), label: document.getElementById('time-label')?.textContent ?? '', secs: Number(document.getElementById('hud-time')?.textContent), cardText: document.getElementById('quiz-text')?.textContent ?? '' }));
        check(z.live === 0 && z.label === '남은 시간' && z.secs > 0 && z.secs <= (meta.game.maxSecondsPerRound ?? 99) && z.cardText.length >= 10, `문제가 나온 순간: 장애물 ${z.live}개 · 시계 "${z.label}" ${z.secs}초 · 문제 글 ${z.cardText.length}자`);
        check(z.labels.length === 4 && [...z.labels].sort().join() === BLOCK_NAMES.join(), `블록 4개의 이름: ${JSON.stringify(z.labels)} (Copilot · Cowork · Code · Autopilot 이 한 번씩)`);
        const ran = await frame.evaluate(() => ({ dodges: window.HL_GAME.state.dodges, hits: window.HL_GAME.state.hits, hp: window.HL_GAME.state.hp }));
        check(ran.dodges + ran.hits > 0, `달리기 구간에 장애물이 나왔어요: 피한 것 ${ran.dodges}개 · 부딪힌 것 ${ran.hits}개 · 목숨 ${ran.hp} (둘 다 0 이면 달리기에 장애물이 없는 거예요)`);
        // 장애물이 나오는 것은 확인했어요. 목숨이 3개뿐이라 이 점검의 달리기 봇(장애물을 100% 못 피해요)이 이어지는 달리기에서 쓰러지면 오답 · 봐주기 점검까지 못 가요 → 이후 달리기 구간은 장애물을 꺼요(이 브라우저 안의 게임 설정, 서버 · 정답과 무관)
        await frame.evaluate(() => (window.HL_GAME.config.runHazards = false));
      }
      if (!(await walkTo(target))) {
        const st = await frame.evaluate(() => ({ hp: window.HL_GAME.state.hp, wrongs: window.HL_GAME.state.wrongs, hits: window.HL_GAME.state.hits, sub: window.HL_GAME.state.sub, downIn: window.HL_GAME.state.downIn, round: window.HL_GAME.state.round, left: window.HL_GAME.state.timeLeft })).catch(() => null);
        throw new Error(`라운드 ${round}: 걷는 동안 라운드가 끝났어요 — 게임 상태 ${JSON.stringify(st)}`);
      }
      await sleep(60);
      await page.keyboard.down('Space');
      await sleep(340);
      await page.keyboard.up('Space');
      await waitCount(type, before);
      if (qProbe) {
        const after = await frame.evaluate(() => ({ live: window.HL_GAME.state.hazards.filter((h) => h.q && h.state === 'live').length, marks: window.HL_GAME.state.qWarnings.length, hp: window.HL_GAME.state.hp }));
        check(
          Boolean(qProbe.warn) && Boolean(qProbe.boulder) && qProbe.warn.at <= qProbe.boulder.at && qProbe.boulder.sprite === 'boulder' && qProbe.boulder.x > qProbe.warn.x - 45,
          `문제 중 장애물(2번째 문제): 오른쪽 가장자리에 화살표 경고(x ${qProbe.warn?.x}) → 바위(boulder)가 오른쪽 끝에서 날아옴(처음 본 x ${qProbe.boulder?.x}) · 경고가 먼저 ${Boolean(qProbe.warn && qProbe.boulder && qProbe.warn.at <= qProbe.boulder.at)}`,
        );
        check(qProbe.left0 - qProbe.left1 > 1.2 && qProbe.samples >= 8, `장애물이 날아오는 동안에도 남은 시간이 계속 줄어요 (${qProbe.left0.toFixed(1)}초 → ${qProbe.left1.toFixed(1)}초, 읽은 횟수 ${qProbe.samples}) · 목숨 ${qProbe.hp0} → ${qProbe.hp1}`);
        check(after.live === 0 && after.marks === 0, `블록을 치는 순간 날아오던 것이 사라져요 (남은 장애물 ${after.live}개 · 경고 ${after.marks}개) · 판정 ${type} (장애물은 판정 · 점수와 무관)`);
        await frame.evaluate(() => Object.assign(window.HL_GAME.config, { questionHazards: false, questionCourse: null }));
      }
      q = { qid, right, target, choice: row[target] };
    } else if (kind === 'space') {
      // 오락실 전투기: 전투기를 마우스로 날려 보내 힐팩에 닿게 해요 (아래 → 옆 → 위로: 다른 힐팩을 지나치지 않게)
      const { qid } = await frame.evaluate(() => ({ qid: window.HL_GAME.state.quizList[window.HL_GAME.state.quizIndex].qid }));
      const right = answerOf(qid);
      const target = wrong ? (right + 1) % CHOICES : right;
      const type = wrong ? 'fail' : 'pass';
      const before = await count(type);
      if (!spaceKickerChecked) {
        spaceKickerChecked = true;
        const kicker = flat(await frame.locator('#quiz-kicker').innerText().catch(() => ''));
        check(kicker === '알맞은 이름의 힐팩을 먹으세요', `문제 칸 머리글: "${kicker}"`);
      }
      await flyIntoPack(target);
      await waitCount(type, before);
      q = { qid, right, target };
    } else {
      const { qid, shown } = await frame.evaluate(() => {
        const s = window.HL_GAME.state;
        return { qid: s.questions[s.round].qid, shown: [...s.questions[s.round].shown] };
      });
      const rightText = bank.find((b) => b.id === qid).choices[answerOf(qid)];
      const right = shown.indexOf(rightText);
      const target = wrong ? (right + 1) % CHOICES : right;
      await frame.locator(`.wk-mole[data-c="${target}"] .wk-sign`).click();
      await frame.waitForFunction((p) => window.HL_GAME.state.phase === p, wrong ? 'over' : round === rounds ? 'win' : 'right', { timeout: 60000 });
      q = { qid, right, target, shown, rightText };
    }
    lastAnswerAt = Date.now();
    return q;
  }
  /** 맞힌 뒤(마지막 문제가 아니면): 게임이 서버가 보내 준 해설을 보여 주는지 보고, 다음 문제로 넘어가요. */
  async function advance(round, q) {
    if (round >= rounds) return;
    if (kind === 'whack') {
      explainSeen.push(flat(await frame.locator('#fb-text').innerText()) === flat(keyOf(q.qid).explanation));
      await frame.locator('#btn-next').click();
    } else if (kind === 'space') {
      // 정답 해설은 문제 칸이 "해설" 로 바뀌어 다음 전투 동안 나와요 (다음 문제는 5초 전투 뒤에 저절로 나와요)
      await frame.waitForFunction(() => document.getElementById('quiz-card')?.dataset.mode === 'explain', null, { timeout: 15000 });
      explainSeen.push(flat(await frame.locator('#quiz-text').innerText()) === flat(keyOf(q.qid).explanation));
    } else if (kind === 'blocks') {
      await frame.locator('#overlay-correct.visible').waitFor({ timeout: 15000 });
      explainSeen.push(flat(await frame.locator('#correct-explain').innerText()) === flat(keyOf(q.qid).explanation));
      await frame.locator('#btn-next').click();
      await frame.locator('#overlay-correct.visible').waitFor({ state: 'hidden', timeout: 15000 });
    }
  }

  /** 오락실 전투기: 전투기를 힐팩으로 날려요: 화면 아래 가장자리로 내려가 → 그 힐팩의 줄까지 옆으로 → 위로 올라가며 닿을 때까지 (마우스로 움직여요). */
  async function flyIntoPack(choice) {
    const box = await frame.locator('#screen').boundingBox();
    const toPage = (gx, gy) => ({ x: box.x + (gx / 240) * box.width, y: box.y + (gy / 320) * box.height });
    const state = () => frame.evaluate(() => ({ phase: window.HL_GAME.state.phase, plane: window.HL_GAME.state.plane, packs: window.HL_GAME.state.packs }));
    const go = async (gx, gy) => {
      const p = toPage(gx, gy);
      await page.mouse.move(p.x + 3, p.y + 3);
      await page.mouse.move(p.x, p.y, { steps: 5 });
      await frame.waitForFunction(([x, y]) => Math.hypot(window.HL_GAME.state.plane.x - x, window.HL_GAME.state.plane.y - y) <= 4, [gx, gy], { timeout: 8000 }).catch(() => {});
    };
    let s = await state();
    await go(s.plane.x, 300);
    for (let i = 0; i < 40; i++) {
      s = await state();
      const pack = s.packs.find((p) => p.choice === choice);
      if (s.phase !== 'quiz' || !pack || pack.taken) return;
      if (Math.abs(s.plane.x - pack.x) > 3) await go(pack.x, s.plane.y);
      else {
        const p = toPage(pack.x, Math.max(60, pack.y + 4));
        await page.mouse.move(p.x, p.y, { steps: 3 });
        await sleep(250);
      }
    }
  }

  // 오락실 전투기(개념 문제): 시작 카드 제목과 문제 칸 머리글이 "이름을 고르는" 문구예요 (옛 "이 일에는 무엇을 쓸까요?" · "이 일에 알맞은 힐팩" 이 남아 있으면 안 돼요)
  let startTitle = '';
  if (kind === 'space') startTitle = flat(await frame.locator('#start-title').innerText().catch(() => ''));
  // 블록 러너: 시작 카드가 네 이름(Copilot · Cowork · Code · Autopilot)과 뜻을 보여 주고, 옛 "Microsoft 365 기능" 문구가 없어요
  const BLOCK_NAMES = ['Autopilot', 'Code', 'Copilot', 'Cowork'];
  let startCard = null;
  if (kind === 'blocks') startCard = await frame.evaluate(() => ({ text: document.getElementById('overlay-start')?.innerText ?? '', names: [...document.querySelectorAll('#overlay-start .names__list dt')].map((n) => n.textContent.trim()) }));
  await frame.locator('#btn-start').click();
  await (kind === 'whack' ? waitRound(1) : frame.waitForFunction(() => ['running', 'battle'].includes(window.HL_GAME.state?.phase)));
  if (kind === 'space') check(startTitle === '이 설명은 무엇일까요?', `시작 카드 제목: "${startTitle}"`);
  if (kind === 'blocks') {
    const text = flat(startCard.text);
    check(text.includes('Copilot · Cowork · Code · Autopilot') && text.includes('네 가지는 이렇게 달라요') && [...startCard.names].sort().join() === BLOCK_NAMES.join() && !/Microsoft 365|Word|Outlook/.test(text), `시작 카드: 네 이름 ${JSON.stringify(startCard.names)} · 뜻풀이 · 옛 Microsoft 365 문구 없음`);
    const limit = meta.game.maxSecondsPerRound;
    check(new RegExp(`${limit}\\s*초`).test(text) && !/15\s*초/.test(text) && /푸는 동안에도 오른쪽에서 괴물이 날아와요/.test(text), `시작 카드: 문제당 "${limit}초"(매니페스트 game.maxSecondsPerRound) · "푸는 동안에도 오른쪽에서 괴물이 날아와요" 안내 · 옛 15초 문구 없음`);
    startDodger(); // 달리는 동안 장애물을 피해요 (진짜 키)
    // 문제를 푸는 동안에는 오른쪽에서 괴물이 날아와요(게임 규칙). 이 점검의 흐름(걷고 점프해서 블록 치기)은 그것에 안 휘둘리게 이 브라우저 안의 게임에서만 끄고(HL_GAME.config.questionHazards — 서버 · 정답과 무관), 날아오는 것 자체는 아래 2번째 문제에서 정해 둔 괴물 하나(questionCourse)로 따로 확인해요
    await frame.evaluate(() => {
      window.HL_GAME.config.questionHazards = false;
    });
    await frame.waitForFunction(() => window.HL_GAME.state.sub === 'run', null, { timeout: 10000 }).catch(() => {});
    const run = await frame.evaluate(() => {
      const s = window.HL_GAME.state;
      const $ = (id) => document.getElementById(id);
      return { sub: s.sub, quizActive: s.quizActive, label: $('time-label')?.textContent ?? '', secs: Number($('hud-time')?.textContent), hpLabel: $('stat-hp')?.getAttribute('aria-label') ?? '', score: $('hud-score')?.textContent, best: $('hud-best')?.textContent, streak: $('hud-streak')?.textContent, dodge: $('hud-dodge')?.textContent, total: $('hud-total')?.textContent };
    });
    check(run.sub === 'run' && !run.quizActive && run.label === '다음 문제까지' && run.secs > 0 && run.secs <= 6, `달리기 구간 HUD: "${run.label}" ${run.secs}초 · 문제는 아직 없어요(달리는 중)`);
    check(run.hpLabel === `목숨 ${LIVES} / ${LIVES}` && LIVES === 3 && run.score === '0' && run.best === '0' && run.streak === '0' && run.dodge === '0' && Number(run.total) === rounds, `HUD: 목숨 "${run.hpLabel}" (매니페스트 game.lives ${LIVES}, 블록 러너는 3) · 점수 ${run.score} · 내 최고 점수 ${run.best} · 맞힌 문제 ${run.streak}/${run.total} · 피하기 ${run.dodge}`);
  }
  // 정답은 화면(브라우저)에 없어요: 판정 전에는 문제 목록에 answer/explanation 이 없고 해설 문장도 없어요
  const known = await frame.evaluate((k) => {
    const list = k === 'whack' ? window.HL_GAME.state.questions : window.HL_GAME.state.quizList;
    return { fields: list.filter((q) => 'answer' in q || 'explanation' in q || 'notWhy' in q || 'study' in q).length, total: list.length, haystack: JSON.stringify(list) + JSON.stringify(window.HL_GAME.state) };
  }, kind);
  check(known.fields === 0 && known.total === rounds && textsLeft(known.haystack) === 0, `판정 전 문제 목록 ${known.total}개: answer/explanation/notWhy/study 필드 ${known.fields}개 · 게임 상태에 정답 문장 ${textsLeft(known.haystack)}개 (모두 0 이어야 해요)`);

  const first = await shoot(1);
  await advance(1, first);
  const second = await shoot(2);
  await advance(2, second);
  let wrong = await shoot(3, true);
  if (kind === 'blocks') {
    // 목숨 3개(game.lives): 앞의 오답 2번은 서버가 봐줘요 — 그때마다 목숨(♥) 1개를 잃고 다음 문제로 이어져요(같은 문제는 다시 안 나와요). 세 번째 오답이 이번 도전을 끝내요
    for (let forgiven = 1; forgiven < LIVES; forgiven++) {
      await frame.locator('#overlay-miss.visible').waitFor({ state: 'visible', timeout: 15000 }).catch(async () => {
        const st = await frame.evaluate(() => ({ hp: window.HL_GAME.state.hp, wrongs: window.HL_GAME.state.wrongs, sub: window.HL_GAME.state.sub, phase: window.HL_GAME.state.phase, overlays: [...document.querySelectorAll('.overlay.visible')].map((o) => o.id) })).catch(() => null);
        check(false, `${forgiven}번째 오답(봐줌): 오답 카드(#overlay-miss)가 안 떠요 — 게임 상태 ${JSON.stringify(st)} (목숨이 이미 다 줄어 있었다면 "처음부터" 카드가 떠요: 장애물에 맞았는지 확인)`);
        throw new Error(`${forgiven}번째 오답이 봐주기로 이어지지 않았어요`);
      });
      const missCard = flat(await frame.locator('#overlay-miss').innerText());
      const missExplain = flat(await frame.locator('#miss-explain').innerText());
      check(missCard.includes(`목숨(♥) 1개를 잃었어요 · 남은 목숨 ♥ ${LIVES - forgiven}개`) && missCard.includes('같은 문제는 다시 나오지 않아요') && (!EXPECT_REVEAL || missExplain === flat(keyOf(wrong.qid).explanation)), `${forgiven}번째 오답(봐줌): "${missCard.slice(0, 48)}…" · 정답 · 해설(그 문제 것)이 나오고 다음 문제로 이어져요`);
      const server = await page.evaluate(() => document.querySelector('[data-pl="saved"]')?.textContent ?? '');
      check(server === `저장된 진행 ${2 + forgiven} / ${rounds} 문제`, `${forgiven}번째 봐준 오답 뒤 저장된 진행: "${server}" (이어지는 중이라 0 으로 돌아가지 않아요)`);
      // 이 점검의 달리기 봇은 장애물을 100% 못 피해서, 목숨이 줄어든 채 이어지는 달리기 구간에서 맞으면 마지막 오답 점검에 못 가요 → 이 구간은 장애물을 꺼요(HL_GAME.config.runHazards — 이 브라우저 안에서만, 서버 · 정답과 무관)
      await frame.evaluate(() => (window.HL_GAME.config.runHazards = false));
      await frame.locator('#btn-next-miss').click();
      wrong = await shoot(3 + forgiven, true);
    }
  }
  lastAnswerAt = 0; // 틀리면 서버가 이 도전의 시계를 지워요: 다음 도전은 새로 시작
  // 틀리면 이번 도전은 처음(0)으로 돌아가요. 그래도 맞힌 2문제만큼은 "최고 점수"로 남아요 (무제한 재도전 + 최고 점수)
  const card = { surfer: '#overlay-gameover', space: '#overlay-gameover', blocks: '#overlay-gameover', whack: '#card-over' }[kind];
  await frame.locator(kind === 'whack' ? card : `${card}.visible`).waitFor({ state: 'visible', timeout: 15000 });
  await page.waitForFunction((n) => document.querySelector('[data-pl="saved"]')?.textContent === `저장된 진행 0 / ${n} 문제`, rounds);
  let revealOk;
  if (kind === 'surfer') revealOk = (await frame.locator('#crash-explain').innerText()).length > 0;
  else if (kind === 'space' || kind === 'blocks') {
    await frame.waitForFunction(() => !document.getElementById('gameover-answer-chip').hidden, null, { timeout: 15000 }).catch(() => {});
    const shownText = flat(await frame.locator('#gameover-explain').innerText());
    revealOk = EXPECT_REVEAL ? shownText === flat(keyOf(wrong.qid).explanation) && (await frame.locator('#gameover-answer-chip').innerText()).length > 0 : !shownText.includes(flat(keyOf(wrong.qid).explanation));
    if (kind === 'space') {
      // 오답 카드의 "내가 먹은 힐팩" 칸: 그 이름의 뜻풀이 + "이 문제의 설명과 맞지 않아서 정답이 아니에요" (옛 "그런 일이 아니라서" 가 남아 있으면 안 돼요)
      const picked = flat(await frame.locator('#gameover-picked').innerText().catch(() => ''));
      revealOk = revealOk && picked.includes('이 문제의 설명과 맞지 않아서 정답이 아니에요') && !picked.includes('그런 일이 아니라서');
    }
    if (kind === 'blocks') {
      // 틀린 블록을 치면 X 눈(쓰러진 자세)이 돼요 — 그 뒤에 카드가 떠요
      const dead = await frame.waitForFunction(() => String(window.HL_GAME.state.pose ?? '').startsWith('dead') || window.HL_GAME.state.phase === 'over', null, { timeout: 4000 }).then(() => true).catch(() => false);
      check(dead, '오답: 캐릭터가 X 눈(쓰러진 자세)이 돼요');
      // 친 블록이 왜 아닌지(그 보기 것만)도 카드에 나와요
      const notWhy = keyOf(wrong.qid).notWhy?.[wrong.choice];
      const picked = flat(await frame.locator('#gameover-picked').innerText());
      revealOk = revealOk && (!EXPECT_REVEAL || !notWhy || picked.includes(flat(notWhy)));
    }
  } else {
    const screen = flat(await frame.locator('#over-miss').innerText());
    const lines = keyOf(wrong.qid).explanation.split('\n').map(flat).filter(Boolean);
    revealOk = EXPECT_REVEAL ? screen.includes(flat(wrong.rightText)) && lines.every((line) => screen.includes(line)) : !lines.some((line) => screen.includes(line));
    const own = bank.find((b) => b.id === wrong.qid).choices.indexOf(wrong.shown[wrong.target]);
    const notWhy = keyOf(wrong.qid).notWhy?.[own];
    const whole = flat(await frame.locator(card).innerText());
    revealOk = revealOk && (!EXPECT_REVEAL || !notWhy || whole.includes(flat(notWhy))) && (!EXPECT_REVEAL || !keyOf(wrong.qid).study || whole.includes(keyOf(wrong.qid).study));
  }
  check(revealOk, `오답 → ${EXPECT_REVEAL ? '정답 · 해설(그 문제 것만)이 나와요' : '정답은 숨겨요'} (판정 뒤에만), 저장된 진행 0 / ${rounds}`);
  const bestSel = { surfer: '#overlay-gameover .hl-best', space: '#gameover-best', blocks: '#gameover-best', whack: '#over-best' }[kind];
  const crashBest = flat(await frame.locator(bestSel).innerText());
  check(crashBest.includes(`0점 → ${partial(2)}점 (+${partial(2)}점)`), `오답 뒤 카드: "${crashBest}"`);
  await page.waitForFunction((text) => document.querySelector('[data-pl="best"]')?.textContent === text, `최고 점수 ${partial(2)}점`);
  check(true, `플레이어 칩: "최고 점수 ${partial(2)}점"`);
  await frame.waitForFunction(() => !document.getElementById('btn-retry')?.disabled);
  // 블록 러너: 두 번째 도전(10문제 전부)은 달리기 구간을 비워서(HL_GAME.config.runHazards = false) 이 시험의 키 입력 봇이 새 코스의 속도를 못 따라가 목숨 0 으로 끝나는 일이 없게 해요 —
  // 달리기 구간에 장애물이 나오는 것 자체는 첫 도전의 달리기에서 이미 확인했어요(피한 것 · 부딪힌 것 > 0)
  if (kind === 'blocks') await frame.evaluate(() => (window.HL_GAME.config.runHazards = false));
  await frame.locator('#btn-retry').click();
  await (kind === 'whack' ? waitRound(1) : frame.waitForFunction(() => ['running', 'battle'].includes(window.HL_GAME.state.phase) && window.HL_GAME.events.filter((e) => e.type === 'start').length === 2));
  await page.waitForFunction(() => document.querySelector('[data-pl="attempt"]')?.textContent === '2번째 도전');
  const run = [];
  for (let r = 1; r <= rounds; r++) {
    const q = await shoot(r);
    run.push(q);
    await advance(r, q);
  }
  await (kind === 'whack' ? frame.waitForFunction(() => window.HL_GAME.state.phase === 'win', null, { timeout: 60000 }) : frame.waitForFunction(() => window.HL_GAME.events.some((e) => e.type === 'victory'), null, { timeout: 60000 }));
  check(explainSeen.every(Boolean), explainSeen.length ? `맞힌 문제마다 게임이 서버가 보낸 해설을 보여 줘요 (${explainSeen.filter(Boolean).length}/${explainSeen.length})` : '맞힌 뒤 해설 카드 확인은 해당 없음 (이 게임은 맞힌 뒤 해설 카드가 없어요)');
  const result = page.locator('[data-pl="result"][data-kind="full"]');
  await result.waitFor({ timeout: 20000 });
  const pts = await result.locator('[data-pl="award-points"]').innerText();
  check(new RegExp(`\\+${meta.points - partial(2)}`).test(pts), `만점 → 결과 띠 ${pts.trim()} (첫 도전에서 못 받은 점수만 더해져요)`);
  check((await result.locator('[data-pl="best-points"]').innerText()) === String(meta.points) && (await result.locator('[data-pl="total-points"]').innerText()) === String(meta.points), `최고 점수 ${meta.points} · 내 포인트 ${meta.points}`);
  const winSel = { surfer: '#overlay-victory .hl-best', space: '#victory-best', blocks: '#victory-best', whack: '#win-best' }[kind];
  const winBest = flat(await frame.locator(winSel).innerText());
  check(winBest === `만점이에요! 최고 점수 ${meta.points}점 달성 (+${meta.points - partial(2)}점)`, `만점 뒤 승리 카드: "${winBest}"`);
  const reviewSel = { surfer: '#victory-review .review-row', space: '#victory-review .review-row', blocks: '#victory-review .review-row', whack: '#win-review li' }[kind];
  check((await frame.locator(reviewSel).count()) === rounds, `승리 카드의 문제 복습 ${await frame.locator(reviewSel).count()}줄 (${rounds}줄이어야 해요)`);
  check((await page.locator('[data-pl="saved"]').innerText()) === `저장된 진행 ${rounds} / ${rounds} 문제`, `저장된 진행 ${rounds} / ${rounds}`);
  check((await page.locator('[data-pl="best"]').innerText()) === `최고 점수 ${meta.points}점`, `플레이어 칩: "최고 점수 ${meta.points}점"`);
  stopDodger();
  await page.screenshot({ path: join(OUT, 'victory.png') });
  await page.goto(`${BASE}/challenges/`, { waitUntil: 'domcontentloaded' });
  const hub = page.locator(`.hl-ch-card[data-challenge="${ID}"]`);
  await hub.waitFor();
  check((await hub.getAttribute('data-state')) === 'completed', '허브 카드 = 완료');
  const cardText = await hub.innerText();
  check(new RegExp(`최고 점수 ${meta.points}점 달성`).test(cardText) && /최대/.test(cardText), `허브 카드 문구: "최고 점수 ${meta.points}점 달성" · "최대 ${meta.points}점" 표시`);
  // 새로고침 뒤: 서버(여기서는 mock)가 아는 최고 기록을 게임이 "내 최고" 로 바로 보여 주고, 위쪽 칩은 "만점" 상태로 잘리지 않아요
  await page.goto(`${BASE}/lab/?challenge=${ID}`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.pl-game iframe');
  await readyEvent(page);
  const again = gameFrame(page);
  await again.waitForFunction(() => !document.getElementById('btn-start')?.disabled, null, { timeout: 30000 });
  let mybest;
  if (kind === 'surfer') {
    await again.waitForFunction(() => document.querySelector('#overlay-start .hl-mybest'), null, { timeout: 10000 }).catch(() => {});
    mybest = await again.evaluate(() => document.querySelector('#overlay-start .hl-mybest')?.textContent.trim() ?? '');
    check(mybest === `내 최고 ${rounds} / ${rounds}문제`, `새로고침 뒤 시작 화면: "${mybest}"`);
  } else if (kind === 'blocks') {
    await again.waitForFunction(() => /내 최고/.test(document.getElementById('start-best')?.textContent ?? ''), null, { timeout: 15000 }).catch(() => {});
    mybest = flat(await again.locator('#start-best').innerText());
    check(mybest === `내 최고 ${rounds} / ${rounds}문제`, `새로고침 뒤 시작 화면: "${mybest}"`);
    // 이어지는 점검(시간 초과 · 목숨 0)은 달리기 구간을 짧게(1초) · 장애물 없이 돌려요: 게임의 시험용 설정(HL_GAME.config) — 이 브라우저 안에서만, 서버 · 정답과 무관
    await again.evaluate(() => {
      window.HL_GAME.config.hazards = false;
      window.HL_GAME.config.runSeconds = 1;
    });
    await again.locator('#btn-start').click();
    await again.waitForFunction(() => window.HL_GAME.state?.phase === 'running');
    const hudBest = flat(await again.locator('#stat-best').innerText());
    check(new RegExp(`내 최고 점수 ${meta.points}\\s*점`).test(hudBest), `새로고침 뒤 게임 위쪽 띠: "${hudBest}"`);
  } else {
    await again.locator('#btn-start').click();
    const streakSel = kind === 'space' ? '#quiz-streak' : '#streak';
    await again.waitForFunction((sel) => /내 최고/.test(document.querySelector(sel)?.textContent ?? ''), streakSel, { timeout: 15000 }).catch(() => {});
    mybest = flat(await again.evaluate((sel) => document.querySelector(sel)?.textContent ?? '', streakSel)); // textContent: the panel is hidden during the first battle of the arcade fighter
    check(new RegExp(`내 최고 ${rounds}문제`).test(mybest), `새로고침 뒤 게임: "${mybest}"`);
  }
  const doneIssues = await page.evaluate(auditPageLayout);
  check(doneIssues.length === 0, `만점 상태 위쪽 칩 레이아웃 감사 ${doneIssues.length === 0 ? '문제 0' : doneIssues.slice(0, 3).join(' | ')}`);
  if (kind === 'space' && meta.game.maxSecondsPerRound) {
    // 문제당 시간 제한(game.maxSecondsPerRound): 문제가 나오면 카운트다운이 돌고 그동안은 멈출 수 없어요(일시정지 단추 꺼짐 · 안내). 아무것도 안 먹고 시간이 지나면 전투기가 터지고 정답 힐팩 · 해설을 알려 줘요.
    // 이 브라우저 안의 게임에서만: 가만히 서 있는 동안 적에게 안 맞게(invincible) · 우연히 힐팩을 먹지 않게(packArmSeconds) 시험용 훅을 써요 (서버 · 정답과 무관).
    const max = meta.game.maxSecondsPerRound;
    await again.evaluate(() => {
      window.HL_GAME.test.invincible(true);
      window.HL_GAME.config.packArmSeconds = 100;
    });
    await again.waitForFunction(() => window.HL_GAME.state.phase === 'quiz' && window.HL_GAME.state.quizActive && window.HL_GAME.state.round === 1, null, { timeout: 30000 }).catch(() => {});
    const qid = await again.evaluate(() => window.HL_GAME.state.quizList[window.HL_GAME.state.quizIndex].qid);
    const t0 = Date.now();
    const bar = await again.evaluate(() => ({ time: Number(document.querySelector('#quiz-time b')?.textContent), left: window.HL_GAME.state.timeLeft, pauseOff: document.getElementById('btn-pause').disabled, title: document.getElementById('btn-pause').getAttribute('title') ?? '' }));
    check(bar.time > 0 && bar.time <= max && bar.left > 0 && bar.left <= max, `카운트다운: 남은 ${bar.time}초 (최대 ${max}초)`);
    check(bar.pauseOff && /문제가 나온 동안에는 멈출 수 없어요/.test(bar.title), `문제가 나온 동안 일시정지 단추가 꺼져 있고 안내가 있어요 (단추 꺼짐 ${bar.pauseOff} · "${bar.title}")`);
    await page.keyboard.press('p');
    await page.keyboard.press('Escape');
    await again.locator('#note:not([hidden])').waitFor({ timeout: 4000 }).catch(() => {});
    const note = flat(await again.locator('#note').innerText().catch(() => ''));
    const pauseCard = await again.locator('#overlay-pause.visible').count();
    const goingOn = await again.evaluate(() => ({ paused: window.HL_GAME.state.paused, left: window.HL_GAME.state.timeLeft }));
    check(/문제가 나온 동안에는 멈출 수 없어요/.test(note) && pauseCard === 0 && !goingOn.paused && goingOn.left < bar.left, `P · Esc 로도 멈출 수 없어요: 안내 "${note.slice(0, 24)}…" · 멈춤 카드 ${pauseCard}개 · 시간은 계속 가요 (${bar.left.toFixed(1)} → ${goingOn.left.toFixed(1)})`);
    await again.waitForFunction(() => window.HL_GAME.state.phase === 'gameover', null, { timeout: (max + 8) * 1000 }).catch(() => {});
    const waited = (Date.now() - t0) / 1000;
    await again.locator('#overlay-gameover.visible').waitFor({ timeout: 10000 }).catch(() => {});
    const out = await again.evaluate(() => ({ reason: window.HL_GAME.state.over?.reason ?? '', title: document.getElementById('gameover-title')?.textContent ?? '', sub: document.getElementById('gameover-sub')?.textContent ?? '', chip: document.getElementById('gameover-answer-chip')?.textContent ?? '', explain: document.getElementById('gameover-explain')?.innerText ?? '', judgeTimeout: window.HL_GAME.events.some((e) => e.type === 'judge' && e.timeout === true && !('lane' in e)) }));
    const pickedHidden = await again.locator('#gameover-picked-box').isHidden();
    check(out.reason === 'timeout' && out.judgeTimeout && out.title === '시간이 지났어요' && waited <= max + 3 && new RegExp(`문제 1번을 ${max}초 안에 풀지 못해서`).test(out.sub), `시간 초과: 아무것도 안 먹으면 ${waited.toFixed(1)}초 뒤(제한 ${max}초) 전투기가 터져요 (제목 "${out.title}" · 이유 ${out.reason} · lane 없는 판정 ${out.judgeTimeout})`);
    check(out.chip.length > 0 && flat(out.explain) === flat(keyOf(qid).explanation) && pickedHidden, `시간 초과 카드에 정답 힐팩 "${out.chip.slice(0, 14)}…" 와 해설(그 문제 것)이 나오고 먹은 힐팩은 없어요 (먹은 힐팩 칸 숨김 ${pickedHidden})`);
  }
  if (kind === 'blocks' && meta.game.maxSecondsPerRound) {
    // 문제당 시간 제한(game.maxSecondsPerRound): 카운트다운(남은 시간 숫자 · 막대)이 돌고, 블록을 안 치고 시간이 지나면 틀린 걸로 쳐서 X 눈 · 정답 블록 · 해설을 알려 줘요 (방금 시작한 첫 문제를 그대로 둬요)
    const max = meta.game.maxSecondsPerRound;
    await again.waitForFunction(() => window.HL_GAME.state.round === 1 && window.HL_GAME.state.sub === 'play' && window.HL_GAME.state.quizActive, null, { timeout: 20000 }).catch(() => {});
    const qid = await again.evaluate(() => window.HL_GAME.state.quizList[window.HL_GAME.state.quizIndex].qid);
    const bar = await again.evaluate(() => ({ time: Number(document.getElementById('hud-time')?.textContent), label: document.getElementById('time-label')?.textContent ?? '', visible: Boolean(document.getElementById('timebar')?.getBoundingClientRect().width), role: document.getElementById('timebar')?.getAttribute('role') }));
    check(bar.visible && bar.label === '남은 시간' && bar.time > 0 && bar.time <= max, `카운트다운: "${bar.label}" ${bar.time}초 (최대 ${max}초) · 막대 보임 ${bar.visible}`);
    // 목숨 3개(game.lives): 앞의 시간 초과 2번은 서버가 봐줘요 → "시간이 끝났어요" 오답 카드(#overlay-miss)로 정답 · 해설을 알려 주고 다음 문제로 이어져요. 세 번째 시간 초과가 이번 도전을 끝내요(#overlay-gameover)
    const timedOut = async (n, qidNow, carryOn, cardId, prefix) => {
      const t0 = Date.now();
      await again.waitForFunction((count) => window.HL_GAME.events.filter((e) => e.type === 'fail').length >= count, n, { timeout: (max + 12) * 1000 }).catch(() => {});
      const waited = (Date.now() - t0) / 1000;
      await again.locator(`#${cardId}.visible`).waitFor({ timeout: 15000 }).catch(() => {});
      const out = await again.evaluate(({ count, p }) => {
        const fail = window.HL_GAME.events.filter((e) => e.type === 'fail')[count - 1];
        const judge = window.HL_GAME.events.filter((e) => e.type === 'judge')[count - 1];
        const el = (id) => document.getElementById(`${p}-${id}`);
        return { timeout: Boolean(fail?.timeout), carryOn: fail?.carryOn, judgeTimeout: judge?.timeout === true && judge?.lane === undefined, title: el('title')?.textContent ?? '', chip: el(p === 'miss' ? 'chip' : 'answer-chip')?.textContent ?? '', explain: el('explain')?.innerText ?? '', life: document.getElementById('miss-life')?.textContent ?? '', hp: window.HL_GAME.state.hp };
      }, { count: n, p: prefix });
      const pickedHidden = await again.locator(`#${prefix}-picked-box`).isHidden();
      return { out, waited, pickedHidden, qid: qidNow };
    };
    const seenQids = [qid];
    for (let n = 1; n < LIVES; n++) {
      const qidNow = seenQids.at(-1);
      const forgiven = await timedOut(n, qidNow, true, 'overlay-miss', 'miss');
      check(forgiven.out.timeout && forgiven.out.judgeTimeout && forgiven.out.carryOn === true && forgiven.out.title === '시간이 끝났어요' && forgiven.out.hp === LIVES - n && forgiven.waited <= max + 6, `${n}번째 시간 초과(봐줌): 블록을 안 치면 ${forgiven.waited.toFixed(1)}초 뒤(제한 ${max}초) 오답 카드가 떠요 (제목 "${forgiven.out.title}" · timeout ${forgiven.out.timeout} · 이어감 ${forgiven.out.carryOn} · 목숨 ${forgiven.out.hp} · lane 없는 판정 ${forgiven.out.judgeTimeout})`);
      check(forgiven.out.life.includes(`남은 목숨 ♥ ${LIVES - n}개`) && forgiven.out.chip.length > 0 && flat(forgiven.out.explain) === flat(keyOf(qidNow).explanation) && forgiven.pickedHidden, `${n}번째 시간 초과 카드: "${forgiven.out.life}" · 정답 블록 "${forgiven.out.chip.slice(0, 14)}…" 와 해설(그 문제 것)이 나오고 친 블록은 없어요 (친 블록 칸 숨김 ${forgiven.pickedHidden})`);
      await again.locator('#btn-next-miss').click();
      await again.waitForFunction((r) => window.HL_GAME.state.round === r && window.HL_GAME.state.sub === 'play' && window.HL_GAME.state.quizActive, n + 1, { timeout: 20000 }).catch(() => {});
      seenQids.push(await again.evaluate(() => window.HL_GAME.state.quizList[window.HL_GAME.state.quizIndex].qid));
    }
    const lastQid = seenQids.at(-1);
    const ended = await timedOut(LIVES, lastQid, false, 'overlay-gameover', 'gameover');
    check(ended.out.timeout && ended.out.judgeTimeout && ended.out.carryOn === false && ended.out.title === '시간이 끝났어요' && new Set(seenQids).size === LIVES && ended.waited <= max + 6, `${LIVES}번째 시간 초과: ${ended.waited.toFixed(1)}초 뒤 이번 도전이 끝나요 (제목 "${ended.out.title}" · 이어감 ${ended.out.carryOn} · 서로 다른 문제 ${new Set(seenQids).size}개)`);
    check(ended.out.chip.length > 0 && flat(ended.out.explain) === flat(keyOf(lastQid).explanation) && ended.pickedHidden, `끝난 카드에 정답 블록 "${ended.out.chip.slice(0, 14)}…" 와 해설(마지막 문제 것)이 나오고 친 블록은 없어요 (친 블록 칸 숨김 ${ended.pickedHidden})`);
  }
  if (kind === 'blocks') {
    // 목숨(♥) 0: 달리는 동안 장애물에 LIVES(3)번 부딪히면 "쓰러졌어요" 카드가 떠요 — 화면만 아는 일이라 서버로 가는 판정 · 라운드 시계가 하나도 없고, 다시 도전하면 목숨 3개로 새로 시작해요.
    // 선인장 코스(HL_GAME.config.course = ['cactusS'])를 길게(20초) 깔고 캐릭터는 가만히 서 있어요 (이 브라우저 안의 게임 설정, 서버 · 정답과 무관)
    const evs = () => again.evaluate(() => { const e = window.HL_GAME.events; return { judge: e.filter((x) => x.type === 'judge').length, round: e.filter((x) => x.type === 'round').length, pass: e.filter((x) => x.type === 'pass').length, fail: e.filter((x) => x.type === 'fail').length, start: e.filter((x) => x.type === 'start').length, hurt: e.filter((x) => x.type === 'hurt').map((x) => x.hp), down: e.filter((x) => x.type === 'down').length }; });
    await again.waitForFunction(() => !document.getElementById('btn-retry')?.disabled, null, { timeout: 20000 }).catch(() => {});
    const e0 = await evs();
    await again.evaluate(() => Object.assign(window.HL_GAME.config, { course: ['cactusS'], hazards: true, runSeconds: 20 }));
    await again.locator('#btn-retry').click();
    await again.waitForFunction(() => window.HL_GAME.state.sub === 'down', null, { timeout: 60000 }).catch(() => {});
    await again.locator('#overlay-down.visible').waitFor({ timeout: 10000 }).catch(() => {});
    const e1 = await evs();
    const downCard = flat(await again.locator('#overlay-down').innerText().catch(() => ''));
    const hurts = e1.hurt.slice(e0.hurt.length);
    check(hurts.join() === Array.from({ length: LIVES }, (_, i) => LIVES - 1 - i).join() && e1.down === e0.down + 1, `목숨 0: 장애물에 ${hurts.length}번 부딪혀(목숨 ${hurts.join(' → ')}) 쓰러졌어요 (down ${e1.down - e0.down}번)`);
    check(downCard.includes('쓰러졌어요') && downCard.includes('줄지 않아요') && new RegExp(`문제 1번을 만나기 전에 장애물에 ${LIVES}번 부딪혔어요`).test(downCard), `쓰러짐 카드: "${downCard.slice(0, 70)}…" (이미 맞힌 점수는 줄지 않는다는 안내 포함)`);
    check(e1.judge === e0.judge && e1.round === e0.round && e1.pass === e0.pass && e1.fail === e0.fail, `쓰러짐은 화면만 아는 일: 판정 ${e1.judge - e0.judge}개 · 라운드 시계 ${e1.round - e0.round}개 · 정답 ${e1.pass - e0.pass} · 오답 ${e1.fail - e0.fail} (모두 0 이어야 해요)`);
    await again.waitForFunction(() => !document.getElementById('btn-retry-down')?.disabled, null, { timeout: 20000 }).catch(() => {});
    await again.evaluate(() => Object.assign(window.HL_GAME.config, { course: undefined, hazards: false, runSeconds: 1 }));
    await again.locator('#btn-retry-down').click();
    await again.waitForFunction((n) => window.HL_GAME.events.filter((x) => x.type === 'start').length === n + 1 && window.HL_GAME.state.phase === 'running', e1.start, { timeout: 20000 }).catch(() => {});
    const again1 = await again.evaluate(() => ({ phase: window.HL_GAME.state.phase, hp: window.HL_GAME.state.hp, maxHp: window.HL_GAME.state.maxHp, dodges: window.HL_GAME.state.dodges, streak: window.HL_GAME.state.streak, start: window.HL_GAME.events.filter((x) => x.type === 'start').length }));
    check(again1.phase === 'running' && again1.start === e1.start + 1 && again1.hp === LIVES && again1.maxHp === LIVES && again1.dodges === 0 && again1.streak === 0, `다시 도전: 새 도전이 시작돼요 · 목숨 ${again1.hp}/${again1.maxHp} · 피하기 ${again1.dodges} · 맞힌 문제 ${again1.streak}`);
  }
  if (kind === 'whack' && meta.game.maxSecondsPerRound) {
    // 문제당 시간 제한(game.maxSecondsPerRound): 카운트다운 막대가 돌고, 아무것도 안 누르고 시간이 지나면 틀린 걸로 쳐서 정답 · 해설을 알려 줘요 (방금 시작한 첫 문제를 그대로 둬요)
    const max = meta.game.maxSecondsPerRound;
    await again.waitForFunction(() => window.HL_GAME.state.phase === 'play' && ['run', 'warn'].includes(document.getElementById('timer')?.dataset.state), null, { timeout: 15000 }).catch(() => {});
    const bar = await again.evaluate(() => ({ state: document.getElementById('timer')?.dataset.state ?? '', sec: Number(document.getElementById('timer-sec')?.textContent), visible: Boolean(document.getElementById('timer')?.getBoundingClientRect().width) }));
    check(bar.visible && ['run', 'warn'].includes(bar.state) && bar.sec <= max, `카운트다운 막대: 상태 "${bar.state}" · 남은 ${bar.sec}초 (최대 ${max}초)`);
    const t0 = Date.now();
    await again.waitForFunction(() => window.HL_GAME.state.phase === 'over', null, { timeout: (max + 12) * 1000 }).catch(() => {});
    const waited = (Date.now() - t0) / 1000;
    await again.locator('#card-over').waitFor({ state: 'visible', timeout: 8000 }).catch(() => {});
    const out = await again.evaluate(() => {
      const s = window.HL_GAME.state;
      const card = document.getElementById('over-miss');
      return { phase: s.phase, timeout: Boolean(s.miss?.timeout), pickedCount: card?.querySelectorAll('.picks .is-picked').length ?? -1, whyCount: card?.querySelectorAll('.why').length ?? -1, rightText: card?.querySelector('.picks .is-right')?.innerText ?? '', shownRight: s.miss ? s.miss.shown[s.miss.verdict.answer] : null, explain: card?.innerText ?? '', timerState: document.getElementById('timer')?.dataset.state ?? '' };
    });
    check(out.phase === 'over' && out.timeout && waited <= max + 6, `시간 초과: 아무것도 안 누르면 ${waited.toFixed(1)}초 뒤(제한 ${max}초) 오답 카드가 떠요 (timeout ${out.timeout})`);
    const rightShown = flat(out.rightText).replace('정답', '').trim();
    check(Boolean(out.shownRight) && out.pickedCount === 0 && out.whyCount === 0 && rightShown === flat(out.shownRight) && flat(out.explain).length > flat(out.shownRight).length + 20, `시간 초과 카드에 정답 "${(out.shownRight ?? '').slice(0, 14)}…" 와 해설이 나오고 고른 보기는 없어요 (고른 보기 ${out.pickedCount}개 · 왜 아닌지 ${out.whyCount}개 · 정답 줄 "${rightShown.slice(0, 14)}" · 카드 글자 ${flat(out.explain).length}자)`);
  }
  const leaky = downloads.filter((d) => textsLeft(d.body, d.url) > 0);
  check(leaky.length === 0 && downloads.some((d) => d.url.includes(`/labs/${ID}/lab.json`)), `내려받은 텍스트 파일 ${downloads.length}개에 정답/해설/왜 아닌지/더 읽기 문장 0개${leaky.length ? ` — 유출: ${leaky.slice(0, 3).map((d) => d.url).join(', ')}` : ''}`);
  const errors = page.errs.filter((e) => !/WebGL|GPU|swiftshader/i.test(e));
  check(errors.length === 0, `콘솔/네트워크 오류 ${errors.length}건${errors.length ? ` ${errors.slice(0, 3).join(' | ')}` : ''}`);
  await context.close();

  /** 두더지 게임의 문제 은행(게임 폴더의 questions.js): 서버가 정한 보기 순서에서 맞는 보기 글을 찾는 데 써요. */
  async function loadBank() {
    const text = await (await fetch(`${BASE}/labs/${ID}/game/questions.js`)).text();
    const win = {};
    new Function('window', text)(win);
    const data = Object.values(win).find((v) => Array.isArray(v) || Array.isArray(v?.questions));
    return Array.isArray(data) ? data : data?.questions ?? [];
  }
}

await browser?.close();
console.log(failures ? `실패 ${failures}건` : '모두 통과');
process.exit(failures ? 1 : 0);
