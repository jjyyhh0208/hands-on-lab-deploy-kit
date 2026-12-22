// 시험 유형 챌린지(코파일럿 수능, docs/exam-challenge.md)와 챌린지 목록 구간 분류(docs/challenges.md)를 사이트에서 로그인 없이 점검하는 시험.
//   node tests/live/challenge-exam.mjs https://<사이트> [static|hub|play] [--lab <시험 챌린지 id>]      (기본 --lab ch-copilot-exam)
//   로컬 리허설: npm run serve -- --port 8099 → node tests/live/challenge-exam.mjs http://127.0.0.1:8099 hub
// 시험지 채점은 서버(API)가 하고 로그인(Entra)이 필요해서, 라이브 사이트로는 아래만 해요. 서버에는 아무것도 쓰지 않아요.
//   static: 브라우저 없이. ① 매니페스트(챌린지 전부 category · 구간별 개수 · 수능 = 마지막 · 150점 · game.kind exam) ② 시험 파일(글꼴 woff2 3개 · OFL · 플레이어 js/css · 문제 글 · 표지)이
//           200 · 올바른 content-type · nosniff · 내 저장소와 같은 바이트 ③ 공개 문제 글에 정답/해설 필드 · 해설 문장이 없고 문제 id · 묶음이 서버 키와 같아요 ④ 정답 키가 서비스되지 않아요
//           ⑤ API: 로그인 없이 exam/attempt · exam/submit · progress · game/attempt · game/round 가 401 이고 preflight 가 허용돼요 (404 면 API 코드가 아직 안 올라간 거예요)
//   hub:    허브(수강생) · 강사 화면의 구간 분류를 브라우저 안 mock 모드(서버 호출 · 로그인 없음)로: 구간 제목 · 구간별 카드 · 순서 · "시험" 칩 · 접기/펼치기 ·
//           PC 폭 1920/1440/1280/1024 × 라이트/다크에서 오버플로 · 레이아웃 감사 0
//   play:   **라이브 사이트의 파일**(HTML · JS · CSS · 글꼴 · 문제 글)을 그대로 쓰는 시험지 화면을, 내 컴퓨터에서 띄운 실제 API 핸들러(AUTH_MODE=dev, 메모리 저장소)에 연결해서 처음부터 끝까지 풀어 봐요:
//           표지 → 시험지 2단 → 번호 클릭 저장 · 해제 · 변경 → 새로고침 유지 → 미응답 확인 → 제출 → 맞힌 개수 × 15 · 정답 및 해설 쪽 → 다시 풀기(다른 구성) → 만점 완료 → PC 폭 × 라이트/다크 레이아웃.
//           라이브 API(로그인 필요)는 쓰지 않아요: 브라우저의 `<사이트>/api/**` 요청만 내 컴퓨터 API 로 보내요. 내려받은 모든 사이트 파일에 해설 문장이 없는지도 확인해요.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { ROOT } from '../e2e/lib/site.mjs';
import { auditPageLayout } from '../player/game-audit.mjs';
import { CHALLENGE_CATEGORIES } from '../../assets/js/shared/challenge-categories.js';

const args = process.argv.slice(2);
const BASE = args.find((a) => /^https:\/\/|^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?/.test(a))?.replace(/\/+$/, '');
const LOCAL = /^http:/.test(BASE ?? '');
const MODE = args.find((a) => a === 'static' || a === 'hub' || a === 'play') ?? 'static';
const ID = args.includes('--lab') ? args[args.indexOf('--lab') + 1] : 'ch-copilot-exam';
if (!BASE) {
  console.error('사용법: node tests/live/challenge-exam.mjs https://<사이트> [static|hub|play] [--lab <시험 챌린지 id>]');
  process.exit(2);
}
const OUT = join(ROOT, '.tmp', 'challenge-exam');
mkdirSync(OUT, { recursive: true });
const ARGS = ['--no-first-run', '--disable-background-networking', '--disable-gpu'];
const WIDTHS = [[1920, 1080], [1440, 900], [1280, 800], [1024, 768]];
const SCHEMES = ['light', 'dark'];

let failures = 0;
const check = (ok, message) => {
  if (!ok) failures++;
  console.log(`${ok ? '✔' : '✖'} ${message}`);
};
const flat = (text) => text.replace(/\s+/g, ' ').trim();
const sha = (buffer) => createHash('sha256').update(buffer).digest('hex').slice(0, 16);

const manifest = await (await fetch(`${BASE}/labs/index.json`)).json();
const meta = manifest.labs.find((l) => l.id === ID);
const keyFile = join(ROOT, 'api', 'src', 'game-keys', `${ID}.json`);
if (!existsSync(keyFile)) {
  console.error(`정답 키 파일이 없어요 → ${keyFile} (저장소의 이 시험 키가 있는 커밋에서 실행하세요; 키는 이 시험 안에서만 읽고 출력하지 않아요)`);
  process.exit(2);
}
const KEY = JSON.parse(readFileSync(keyFile, 'utf8'));
const byQid = new Map(KEY.questions.map((q) => [q.id, q]));

// 브라우저가 내려받는 어떤 사이트 파일에도 들어 있으면 안 되는 문장: 해설(전체 · 한 줄 8자 이상, JSON 이스케이프 모양 포함)과 근거 자료 제목
const secretStrings = [...KEY.questions.map((q) => q.explanation), ...Object.values(KEY.sources ?? {})].filter((s) => typeof s === 'string' && s.trim().length >= 8);
const forms = (s) => [s, JSON.stringify(s).slice(1, -1)];
const SECRETS = [...new Set([...secretStrings.map((s) => s.trim()), ...secretStrings.flatMap((s) => s.split('\n')).map((s) => s.trim()).filter((s) => s.length >= 8)].flatMap(forms))];
const leaksIn = (text) => SECRETS.filter((s) => text.includes(s)).length;
const fieldsIn = (text) => /["']?(answer|explanation|notWhy|study|correct)["']?\s*:/.test(text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, ''));

if (MODE === 'static') {
  // ① 매니페스트
  const challenges = manifest.labs.filter((l) => l.kind === 'challenge').sort((a, b) => a.order - b.order);
  const known = CHALLENGE_CATEGORIES.map((c) => c.id);
  check(Boolean(meta) && meta.game?.kind === 'exam' && meta.order === 17 && meta.points === 150 && meta.game.rounds === 10, `매니페스트 ${ID}: order ${meta?.order} (퀴즈 구간 맨 끝, 전체 ${challenges.length}개 중) · ${meta?.points}점 · game.kind ${meta?.game?.kind} · rounds ${meta?.game?.rounds} · 최소 ${meta?.game?.minSecondsPerRound}초/문항`);
  const missing = challenges.filter((c) => !known.includes(c.category));
  check(missing.length === 0, `챌린지 ${challenges.length}개 전부 category 가 알려진 값이에요 (빠진/모르는 값 ${missing.length}개)`);
  const counts = known.map((id) => challenges.filter((c) => c.category === id).length);
  console.log(`  구간별 개수: ${known.map((id, i) => `${id} ${counts[i]}`).join(' · ')}`);
  check(JSON.stringify(counts) === JSON.stringify([9, 4, 2, 5]), `구간별 개수 ${counts.join('/')} (코파일럿·코워크 9 / 코드 4 / Studio·Agent 365 2 / 퀴즈 5)`);
  const quiz = challenges.filter((c) => c.category === 'quiz');
  check(quiz.at(-1)?.id === ID, `퀴즈 구간 마지막 = ${quiz.at(-1)?.id}`);

  // ② 시험 파일: 200 · content-type · nosniff · 내 저장소와 같은 바이트
  const wanted = [
    ...readdirSync(join(ROOT, 'assets', 'fonts'), { recursive: true }).map((f) => `assets/fonts/${f.replaceAll('\\', '/')}`).filter((rel) => statSync(join(ROOT, rel)).isFile()),
    'assets/player/exam-paper.js',
    'assets/player/exam-session.js',
    'assets/player/exam.css',
    `labs/${ID}/lab.json`,
    `labs/${ID}/exam/questions.json`,
    `labs/${ID}/shots/cover.png`,
  ];
  const typeOf = (p) => (/\.woff2$/.test(p) ? /^font\/woff2/ : /\.js$/.test(p) ? /javascript/ : /\.css$/.test(p) ? /^text\/css/ : /\.json$/.test(p) ? /json/ : /\.png$/.test(p) ? /^image\/png/ : /\.txt$/.test(p) ? /^text\/plain/ : /./);
  const texts = new Map();
  for (const rel of wanted) {
    const res = await fetch(`${BASE}/${rel}`);
    const body = Buffer.from(await res.arrayBuffer());
    const local = join(ROOT, rel);
    const same = existsSync(local) && sha(readFileSync(local)) === sha(body);
    // 로컬 개발 서버(npm run serve)는 content-type 표가 짧고 nosniff 헤더가 없어요 — 헤더는 실제 사이트에서만 확인해요
    const headersOk = LOCAL || (typeOf(rel).test(res.headers.get('content-type') ?? '') && res.headers.get('x-content-type-options') === 'nosniff');
    const ok = res.status === 200 && headersOk && same && body.length < 1_000_000;
    check(ok, `${rel} → ${res.status} · ${res.headers.get('content-type')} · nosniff ${res.headers.get('x-content-type-options') === 'nosniff'} · ${body.length} B · 내 저장소와 ${same ? '같음' : '다름'}`);
    if (/\.(js|css|json|txt)$/.test(rel)) texts.set(rel, body.toString('utf8'));
  }

  // ③ 공개 문제 글: 정답/해설 필드 · 해설 문장 없음, 문제 id · 묶음 = 서버 키
  const bank = JSON.parse(texts.get(`labs/${ID}/exam/questions.json`) ?? '{}');
  let leaks = 0;
  for (const [rel, text] of texts) {
    const n = leaksIn(text);
    if (n) {
      leaks += n;
      console.log(`  유출: ${rel} (${n}개 문장)`);
    }
  }
  check(leaks === 0, `시험 텍스트 파일 ${texts.size}개에 해설 · 근거 자료 문장 유출 ${leaks}건 (검사한 문장 ${SECRETS.length}개)`);
  check(!fieldsIn(texts.get(`labs/${ID}/exam/questions.json`) ?? ''), '공개 문제 글에 answer / explanation / notWhy / study / correct 필드 없음');
  const publicQ = (bank.bundles ?? []).flatMap((b) => b.questions.map((q) => q.id));
  const keyQ = KEY.questions.map((q) => q.id);
  const sameBundles = JSON.stringify((bank.bundles ?? []).map((b) => [b.id, b.questions.map((q) => q.id)])) === JSON.stringify(KEY.bundles.map((b) => [b.id, b.questions]));
  check(JSON.stringify([...publicQ].sort((a, b) => a - b)) === JSON.stringify([...keyQ].sort((a, b) => a - b)) && sameBundles, `공개 문제 id ${publicQ.length}개 · 묶음 ${bank.bundles?.length}개 = 서버 키 (${keyQ.length}개 · ${KEY.bundles.length}묶음)`);
  check((bank.bundles ?? []).every((b) => b.questions.every((q) => (q.choices?.length ?? q.table?.rows?.length) === KEY.choices)), `모든 문제의 보기 ${KEY.choices}개 (12번은 표의 5행)`);

  // ④ 정답 키 파일이 서비스되지 않아요
  for (const path of [`/api/src/game-keys/${ID}.json`, `/game-keys/${ID}.json`, `/labs/${ID}/${ID}.json`, `/labs/${ID}/exam/key.json`, `/labs/${ID}/exam/answers.json`]) {
    if (LOCAL && path.startsWith('/api/')) continue;
    const res = await fetch(`${BASE}${path}`, { redirect: 'manual' });
    const body = res.status === 200 ? await res.text() : '';
    check(!(res.status === 200 && (leaksIn(body) > 0 || /"questions"\s*:\s*\[/.test(body) || /"explanation"/.test(body))), `사이트 ${path} → ${res.status} (정답 키가 서비스되지 않아요)`);
  }

  // ⑤ API
  const config = await (await fetch(`${BASE}/assets/js/shared/config.js`)).text();
  const apiBase = config.match(/apiBase:\s*'([^']*)'/)?.[1]?.replace(/\/+$/, '');
  if (!apiBase && LOCAL) console.log('  (로컬 mock 서버라 apiBase 가 없어요 — API 점검은 건너뛰어요)');
  else check(Boolean(apiBase), `config.js 의 apiBase = ${apiBase || '(없음)'}`);
  if (apiBase) {
    const send = (method, path, { origin, token, body } = {}) =>
      fetch(`${apiBase}${path}`, { method, headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(origin ? { Origin: origin } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
    const health = await (await send('GET', '/api/health')).json().catch(() => ({}));
    check(health.status === 'ok', `/api/health → ${health.status} (labs ${health.checks?.labs})`);
    const paths = [
      ['POST', `/api/challenges/${ID}/exam/attempt`],
      ['POST', `/api/challenges/${ID}/exam/submit`],
      ['POST', `/api/challenges/${ID}/progress`],
      ['POST', `/api/challenges/${ID}/game/attempt`],
      ['POST', `/api/challenges/${ID}/game/round`],
      ['GET', '/api/challenges'],
    ];
    for (const [method, path] of paths) {
      const res = await send(method, path, method === 'POST' ? { body: {} } : {});
      check(res.status === 401, `${method} ${path} 로그인 없이 → ${res.status} (401 이어야 해요; 404 면 API 코드가 아직 안 올라간 거예요)`);
    }
    for (const path of [`/api/challenges/${ID}/exam/attempt`, `/api/challenges/${ID}/exam/submit`]) {
      const forged = await send('POST', path, { token: 'x.y.z', body: {} });
      check(forged.status === 401, `POST ${path} 위조 토큰 → ${forged.status}`);
      const pre = await fetch(`${apiBase}${path}`, { method: 'OPTIONS', headers: { Origin: BASE, 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'authorization,content-type' } });
      const methods = (pre.headers.get('access-control-allow-methods') ?? '').toUpperCase();
      check(pre.status === 204 && pre.headers.get('access-control-allow-origin') === BASE && methods.includes('POST'), `preflight POST ${path} → ${pre.status}, 허용 오리진 ${pre.headers.get('access-control-allow-origin')}, 메서드 ${methods}`);
    }
    const evil = await fetch(`${apiBase}/api/challenges/${ID}/exam/submit`, { method: 'OPTIONS', headers: { Origin: 'https://evil.example', 'Access-Control-Request-Method': 'POST' } });
    check(!evil.headers.get('access-control-allow-origin'), `다른 오리진 preflight → 허용 헤더 없음 (${evil.status})`);
  }
}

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

const track = (page) => {
  page.errs = [];
  page.on('console', (m) => m.type() === 'error' && !/Failed to load resource/.test(m.text()) && page.errs.push(`console: ${m.text()}`));
  page.on('pageerror', (e) => page.errs.push(`pageerror: ${e.message}`));
  page.on('response', (r) => r.status() >= 400 && !/jsdelivr/.test(r.url()) && page.errs.push(`HTTP ${r.status()} ${r.url()}`));
  page.on('requestfailed', (r) => !/jsdelivr/.test(r.url()) && r.failure()?.errorText !== 'net::ERR_ABORTED' && page.errs.push(`requestfailed ${r.url()} ${r.failure()?.errorText}`));
};
const errorsOf = (page) => (page.errs.length ? ` ${page.errs.slice(0, 2).join(' | ')}` : '');

if (MODE === 'hub') {
  const challenges = manifest.labs.filter((l) => l.kind === 'challenge').sort((a, b) => a.order - b.order);
  const groups = CHALLENGE_CATEGORIES.map((c) => ({ ...c, items: challenges.filter((l) => l.category === c.id) })).filter((g) => g.items.length);
  const newCtx = async (viewport, scheme) => {
    const context = await browser.newContext({ viewport, colorScheme: scheme, deviceScaleFactor: 1 });
    context.setDefaultTimeout(30000);
    await context.route('https://cdn.jsdelivr.net/**', (r) => r.fulfill({ status: 200, contentType: 'text/css', body: '' }));
    await context.route('**/assets/js/shared/config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: `window.HL_CONFIG = { apiBase: '', timeoutMs: 10000, pollMs: 2000, mockAdminKey: 'demo', mockLatencyMs: 15 };` }));
    await context.addInitScript(() => sessionStorage.setItem('hl.ch.nickAsked', '1'));
    const page = await context.newPage();
    track(page);
    return { context, page };
  };
  for (const scheme of SCHEMES) {
    for (const [w, h] of WIDTHS) {
      const tag = `${w}x${h} ${scheme}`;
      const { context, page } = await newCtx({ width: w, height: h }, scheme);
      await page.goto(`${BASE}/login/`, { waitUntil: 'domcontentloaded' });
      await page.evaluate(async () => (await import('/assets/js/shared/auth.js')).auth.signIn({ email: 'probe@example.com' }));
      await page.goto(`${BASE}/challenges/`, { waitUntil: 'domcontentloaded' });
      await page.locator('.hl-ch-sec').first().waitFor();
      const ids = await page.locator('.hl-ch-sec').evaluateAll((els) => els.map((e) => e.dataset.category));
      const titles = await page.locator('.hl-ch-sec__title').allInnerTexts();
      const counts = await page.locator('.hl-ch-sec__count').allInnerTexts();
      check(JSON.stringify(ids) === JSON.stringify(groups.map((g) => g.id)) && JSON.stringify(titles.map(flat)) === JSON.stringify(groups.map((g) => g.label)), `허브 ${tag}: 구간 ${ids.length}개 [${titles.map(flat).join(' / ')}] 개수 [${counts.map(flat).join(' / ')}]`);
      let orderOk = true;
      for (const g of groups) {
        const got = await page.locator(`.hl-ch-sec[data-category="${g.id}"] .hl-ch-card`).evaluateAll((els) => els.map((e) => e.dataset.challenge));
        if (JSON.stringify(got) !== JSON.stringify(g.items.map((l) => l.id))) {
          orderOk = false;
          console.log(`  순서 다름 ${g.id}: ${got.join(',')}`);
        }
      }
      check(orderOk, `허브 ${tag}: 구간별 카드 순서 = 매니페스트 order (${groups.map((g) => g.items.length).join('/')})`);
      const examCard = page.locator(`.hl-ch-card[data-challenge="${ID}"]`);
      const examChip = flat(await examCard.locator('[data-badge="exam"]').innerText().catch(() => ''));
      const gameChips = await page.locator('.hl-ch-card [data-badge="game"]').count();
      const last = await page.locator('.hl-ch-sec[data-category="quiz"] .hl-ch-card').last().getAttribute('data-challenge');
      check(examChip === '시험' && gameChips === 4 && last === ID, `허브 ${tag}: 수능 카드 "시험" 칩 · 게임 칩 ${gameChips}개 · 퀴즈 구간 맨 끝 ${last}`);
      await examCard.scrollIntoViewIfNeeded();
      await page.waitForFunction((id) => { const i = document.querySelector(`.hl-ch-card[data-challenge="${id}"] img`); return i && i.complete && i.naturalWidth > 0; }, ID, { timeout: 20000 }).catch(() => {});
      const imgOk = await examCard.locator('img').evaluate((i) => i.complete && i.naturalWidth > 0).catch(() => false);
      const over = await page.evaluate(() => {
        const cards = [...document.querySelectorAll('.hl-ch-card')].filter((c) => c.scrollWidth - c.clientWidth > 1).length;
        return { page: document.documentElement.scrollWidth - document.documentElement.clientWidth, cards };
      });
      check(imgOk && over.page <= 0 && over.cards === 0 && page.errs.length === 0, `허브 ${tag}: 수능 표지 그림 ${imgOk} · 페이지 오버플로 ${over.page} · 넘치는 카드 ${over.cards} · 오류 ${page.errs.length}${errorsOf(page)}`);
      const issues = await page.evaluate(auditPageLayout, { roots: ['.hl-ch-sec', '#points'], header: false });
      check(issues.length === 0, `허브 ${tag}: 레이아웃 감사 ${issues.length === 0 ? '문제 0' : issues.slice(0, 3).join(' | ')}`);
      if (w === 1440 && scheme === 'light') {
        // 접기/펼치기: 기본은 모두 펼침 → 한 구간만 접어도 다른 구간은 그대로 → 새로고침해도 기억 → 다시 펼침
        const head = page.locator('.hl-ch-sec[data-category="quiz"] .hl-ch-sec__toggle');
        const open0 = await page.locator('.hl-ch-sec__toggle[aria-expanded="true"]').count();
        await head.click();
        const folded = await page.locator('.hl-ch-sec[data-category="quiz"] .hl-ch-card:visible').count();
        const others = await page.locator('.hl-ch-sec[data-category="copilot-cowork"] .hl-ch-card:visible').count();
        await page.reload({ waitUntil: 'domcontentloaded' });
        await page.locator('.hl-ch-sec').first().waitFor();
        const kept = await page.locator('.hl-ch-sec[data-category="quiz"] .hl-ch-sec__toggle').getAttribute('aria-expanded');
        await page.locator('.hl-ch-sec[data-category="quiz"] .hl-ch-sec__toggle').click();
        const back = await page.locator('.hl-ch-sec[data-category="quiz"] .hl-ch-card:visible').count();
        check(open0 === groups.length && folded === 0 && others === groups[0].items.length && kept === 'false' && back === 5, `허브 접기/펼치기: 기본 펼침 ${open0}/${groups.length} · 접으면 퀴즈 카드 ${folded} · 다른 구간 ${others} · 새로고침 뒤 aria-expanded ${kept} · 다시 펼치면 ${back}`);
      }
      await context.close();
    }
  }
  for (const scheme of SCHEMES) {
    for (const [w, h] of WIDTHS) {
      const tag = `${w}x${h} ${scheme}`;
      const { context, page } = await newCtx({ width: w, height: h }, scheme);
      await page.goto(`${BASE}/admin/`, { waitUntil: 'domcontentloaded' });
      await page.getByLabel('강사 키').fill('demo');
      await page.getByRole('button', { name: '로그인', exact: true }).click();
      await page.locator('.adm-ch-sec').first().waitFor();
      const ids = await page.locator('.adm-ch-sec').evaluateAll((els) => els.map((e) => e.dataset.category));
      const titles = await page.locator('.adm-ch-sec__title').allInnerTexts();
      check(JSON.stringify(ids) === JSON.stringify(groups.map((g) => g.id)) && JSON.stringify(titles.map(flat)) === JSON.stringify(groups.map((g) => g.label)), `강사 ${tag}: 구간 ${ids.length}개 [${titles.map(flat).join(' / ')}]`);
      let orderOk = true;
      for (const g of groups) {
        const got = (await page.locator(`.adm-ch-sec[data-category="${g.id}"] .adm-ch-card__title`).allInnerTexts()).map(flat);
        const want = g.items.map((l) => flat(l.title));
        if (JSON.stringify(got) !== JSON.stringify(want)) {
          orderOk = false;
          console.log(`  순서 다름 ${g.id}: ${got.join(' | ')}`);
        }
      }
      check(orderOk, `강사 ${tag}: 구간별 카드 순서 = 매니페스트 order`);
      const examTitle = flat(meta.title);
      const card = page.locator('.adm-ch-sec[data-category="quiz"] .adm-ch-card').last();
      const chip = flat(await card.locator('[data-f="game"]').innerText().catch(() => ''));
      const text = flat(await card.innerText());
      const gameChips = (await page.locator('.adm-ch-card [data-f="game"]:visible').allInnerTexts()).map(flat);
      check(chip === '시험' && text.includes(examTitle) && gameChips.filter((c) => c === '게임').length === 4 && /최대 150점/.test(text) && /만점률/.test(text), `강사 ${tag}: 퀴즈 구간 맨 끝 카드 = 수능 · 칩 "${chip}" · 게임 칩 ${gameChips.filter((c) => c === '게임').length}개 · "최대 150점" · "만점률"`);
      const over = await page.evaluate(() => ({ page: document.documentElement.scrollWidth - document.documentElement.clientWidth, cards: [...document.querySelectorAll('.adm-ch-card')].filter((c) => c.scrollWidth - c.clientWidth > 1).length }));
      const issues = await page.evaluate(auditPageLayout, { roots: ['.adm-ch-sec'], header: false });
      check(over.page <= 0 && over.cards === 0 && issues.length === 0 && page.errs.length === 0, `강사 ${tag}: 오버플로 ${over.page} · 넘치는 카드 ${over.cards} · 레이아웃 감사 ${issues.length === 0 ? '문제 0' : issues.slice(0, 3).join(' | ')} · 오류 ${page.errs.length}${errorsOf(page)}`);
      await context.close();
    }
  }
}

if (MODE === 'play') {
  const { startRealApi } = await import('../e2e/lib/api.mjs');
  const { devAuthEnv, makeDevKeys, mintUser } = await import('../e2e/lib/devauth.mjs');
  const { AUTH_CFG, fakeMsal, msalAccount } = await import('../e2e/lib/fake-msal.mjs');
  const keys = makeDevKeys();
  // AUTH_MODE=dev 의 API 는 localhost 가 아닌 오리진을 허용 목록에 둘 수 없어요(안전장치): 브라우저의 /api 요청은 이 시험이 같은 오리진으로 받아서 localhost 오리진 헤더로 바꿔 보내요
  const API_ORIGIN = 'http://localhost:5173';
  const api = await startRealApi({ origins: [API_ORIGIN], env: devAuthEnv(keys, { CHALLENGE_MIN_SECONDS_PER_ACTION: '0' }) });
  const downloads = [];
  const fonts = [];
  let userNo = 0;
  const call = async (method, path, { token, body } = {}) => {
    const res = await fetch(`${api.base}${path}`, { method, headers: { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}), Origin: API_ORIGIN }, body: body !== undefined ? JSON.stringify(body) : undefined });
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : null };
  };
  async function open(user, { width = 1440, height = 900, scheme = 'light' } = {}) {
    const context = await browser.newContext({ viewport: { width, height }, colorScheme: scheme, deviceScaleFactor: 1 });
    context.setDefaultTimeout(30000);
    await context.route('https://cdn.jsdelivr.net/**', (r) => r.fulfill({ status: 200, contentType: 'text/css', body: '' }));
    await context.route('**/assets/js/shared/config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: `window.HL_CONFIG = ${JSON.stringify({ apiBase: BASE, timeoutMs: 10000, pollMs: 600, auth: AUTH_CFG })};` }));
    // 사이트(라이브)의 /api/** 요청만 내 컴퓨터의 실제 API 핸들러로 보내요 (같은 오리진이라 CORS 가 없어요). 라이브 API 로는 아무것도 가지 않아요.
    await context.route(`${BASE}/api/**`, async (route) => {
      const url = new URL(route.request().url());
      try {
        await route.fulfill({ response: await route.fetch({ url: `${api.base}${url.pathname}${url.search}`, headers: { ...route.request().headers(), origin: API_ORIGIN, referer: `${API_ORIGIN}/` } }) });
      } catch (error) {
        await route.abort().catch(() => {});
      }
    });
    await context.addInitScript(fakeMsal, { token: user.token, account: msalAccount(user), signedIn: true });
    const page = await context.newPage();
    track(page);
    page.apiCalls = [];
    page.on('request', (req) => req.url().startsWith(`${BASE}/api/`) && req.method() !== 'OPTIONS' && page.apiCalls.push(`${req.method()} ${new URL(req.url()).pathname}`));
    page.on('response', async (res) => {
      try {
        const url = res.url();
        if (!url.startsWith(`${BASE}/`) || url.startsWith(`${BASE}/api/`) || url.includes('/assets/js/shared/config.js')) return;
        const type = res.headers()['content-type'] ?? '';
        if (/\.woff2(\?|$)/.test(url)) fonts.push({ url, status: res.status(), nosniff: res.headers()['x-content-type-options'] === 'nosniff', type: res.headers()['content-type'] ?? '' });
        else if (/json|text|javascript|html|css/.test(type)) downloads.push({ url, body: await res.text() });
      } catch {}
    });
    await page.goto(`${BASE}/lab/?challenge=${ID}`, { waitUntil: 'domcontentloaded' });
    await page.locator('[data-pl="exam"] [data-pl="exam-cover"], [data-pl="exam"] [data-pl="exam-page"]').first().waitFor();
    return { context, page };
  }
  const newUser = () => mintUser(keys, { email: `exam-probe-${++userNo}@example.com` });
  const stateOf = (page) => page.evaluate(() => JSON.parse(JSON.stringify(window.hlExam.state)));
  const paperOf = (page) => page.evaluate(() => window.hlExam.state.paper);
  const count = (page) => page.locator('[data-pl="omr-count"]').innerText();
  const toQuestion = async (page, n) => {
    await page.locator(`[data-pl="omr-go"][data-n="${n}"]`).click();
    await page.locator(`.ex-page .ex-q[data-n="${n}"]`).waitFor();
  };
  const rightOf = (paper, n) => byQid.get(paper.questions[n - 1]).answer;
  const wrongOf = (paper, n) => (rightOf(paper, n) + 1) % KEY.choices;
  async function answerAll(page, paper, right) {
    for (let n = 1; n <= 10; n++) await page.locator(`[data-pl="omr-bubble"][data-n="${n}"][data-c="${n <= right ? rightOf(paper, n) : wrongOf(paper, n)}"]`).click();
  }
  const handIn = async (page) => {
    await page.locator('[data-pl="exam-submit"]').click();
    await page.locator('[data-pl="result"]:not([hidden])').waitFor();
  };
  const startExam = async (page) => {
    if (await page.locator('[data-pl="exam-start"]').count()) await page.locator('[data-pl="exam-start"]').click();
    await page.locator('[data-pl="exam-page"]').waitFor();
  };
  const again = async (page, oldToken) => {
    await page.locator('[data-pl="omr-actions"] [data-pl="exam-again"]').click();
    await page.waitForFunction((old) => window.hlExam.state.paper.token !== old, oldToken);
    await page.locator('[data-pl="exam-page"]').waitFor();
  };

  try {
    // 1) 표지 → 시험지 쪽, 글꼴
    {
      const { context, page } = await open(newUser());
      const cover = page.locator('[data-pl="exam-cover"]');
      await cover.waitFor();
      const coverText = flat(await cover.innerText());
      check(/2027학년도 대학수학능력시험 문제지/.test(coverText) && /응시 유의 사항/.test(coverText) && /총 10문항이며, 맞힌 문항 하나당 15점, 만점은 150점/.test(coverText), '표지: "2027학년도 대학수학능력시험 문제지" · 응시 유의 사항 · 10문항 · 문항당 15점 · 만점 150점');
      await page.locator('[data-pl="exam-name"]').fill('김수능');
      for (const [i, d] of [...'20270123'].entries()) await page.locator('[data-pl="exam-no"]').nth(i).fill(d);
      check(/성명 김수능 · 수험 번호 20270-123/.test(flat(await page.locator('[data-pl="omr-id"]').innerText())) && /10문항 중 0문항 답함/.test(await count(page)), '성명 · 수험 번호 입력이 답안지에 보이고 "10문항 중 0문항 답함"');
      await page.locator('[data-pl="exam-start"]').click();
      const sheet = page.locator('[data-pl="exam-page"]');
      await sheet.waitFor();
      const facts = {
        page: await sheet.getAttribute('data-page'),
        title: await sheet.locator('.ex-title').innerText(),
        badge: await sheet.locator('.ex-badge').innerText(),
        rules: await sheet.locator('.ex-r1, .ex-r2').count(),
        div: await sheet.locator('.ex-div').count(),
        cols: await sheet.locator('.ex-col').count(),
        foot: flat(await sheet.locator('.ex-foot').innerText()),
        tabs: await page.locator('[data-pl="exam-tab"]').allInnerTexts(),
      };
      check(facts.page === '2' && facts.title === '코파일럿 영역' && facts.badge === '홀수형' && facts.rules === 2 && facts.div === 1 && facts.cols === 2 && /저작권은 Copilot 평가원에 있습니다/.test(facts.foot) && facts.tabs[0] === '표지', `시험지 쪽: 2쪽 · "${facts.title}" · "${facts.badge}" · 이중 가로줄 ${facts.rules} · 세로선 ${facts.div} · 2단 ${facts.cols} · 맨 아래 저작권 줄 · 탭 [${facts.tabs.join(', ')}]`);
      const fam = await page.evaluate(async () => {
        await document.fonts.ready;
        const loaded = [...document.fonts].filter((f) => f.status === 'loaded').map((f) => `${f.family.replace(/"/g, '')} ${f.weight}`);
        const q = document.querySelector('.ex-page .ex-stem, .ex-page .ex-q, .ex-page p');
        return { loaded, body: q ? getComputedStyle(q).fontFamily : '' };
      });
      const loadedAll = ['HL Exam Serif 400', 'HL Exam Serif 700', 'HL Exam Sans 700'].every((f) => fam.loaded.includes(f));
      check(fonts.length >= 3 && fonts.every((f) => f.status === 200 && (LOCAL || (f.nosniff && /^font\/woff2/.test(f.type)))) && loadedAll && /HL Exam Serif/.test(fam.body), `글꼴(Noto Serif KR · Sans KR 서브셋의 @font-face 별칭): woff2 요청 ${fonts.length}회 모두 200${LOCAL ? '' : ' · font/woff2 · nosniff'} · 로드된 서체 [${[...new Set(fam.loaded)].join(', ')}] · 본문 font-family 시작 "${fam.body.split(',')[0].replace(/"/g, '')}" (바탕 느낌 서체)`);
      const ratio = await page.evaluate(() => { const r = document.querySelector('[data-pl="pagewrap"] > .ex-page').getBoundingClientRect(); return r.height / r.width; });
      check(Math.abs(ratio - 841.89 / 595.28) < 0.01, `시험지 쪽 비율 ${ratio.toFixed(3)} (원본 ${(841.89 / 595.28).toFixed(3)})`);
      await page.screenshot({ path: join(OUT, 'paper-page2.png') });
      await context.close();
    }

    // 2) 번호 클릭: 저장 · 해제 · 변경 (서버 요청 없음) · 새로고침 유지 · 정답/해설은 화면에 없음
    {
      const user = newUser();
      const { context, page } = await open(user);
      await startExam(page);
      await page.waitForTimeout(300);
      const before = page.apiCalls.length;
      const paper = await paperOf(page);
      await toQuestion(page, 1);
      const choice = (c) => page.locator(`.ex-ch[data-q="1"][data-c="${c}"]`);
      await choice(2).click();
      const marked = (await choice(2).getAttribute('aria-checked')) === 'true' && (await choice(2).locator('.ex-mk').innerText()) === '3' && (await page.locator('[data-pl="omr-bubble"][data-n="1"][data-c="2"]').getAttribute('aria-pressed')) === 'true' && /10문항 중 1문항 답함/.test(await count(page));
      await choice(2).click();
      const cleared = (await choice(2).getAttribute('aria-checked')) === 'false' && /10문항 중 0문항 답함/.test(await count(page));
      await choice(1).click();
      await choice(4).click();
      const changed = (await choice(1).getAttribute('aria-checked')) === 'false' && (await choice(4).getAttribute('aria-checked')) === 'true' && (await stateOf(page)).answers[0] === 4;
      await page.locator('[data-pl="omr-bubble"][data-n="1"][data-c="0"]').click();
      const sheetMarks = (await choice(0).getAttribute('aria-checked')) === 'true' && (await choice(4).getAttribute('aria-checked')) === 'false';
      check(marked && cleared && changed && sheetMarks, `번호 클릭: 표시(원문자 → 번호) ${marked} · 같은 번호 다시 누르면 해제 ${cleared} · 다른 번호로 변경 ${changed} · 답안지 클릭도 같은 표시 ${sheetMarks}`);
      check(page.apiCalls.slice(before).length === 0, `답을 표시하는 동안 서버 요청 ${page.apiCalls.slice(before).length}건 (0건이어야 해요)`);
      await choice(0).focus();
      await page.keyboard.press('ArrowDown');
      const arrow = (await stateOf(page)).answers[0];
      await page.keyboard.press('Space');
      const space = (await stateOf(page)).answers[0];
      check(arrow === 1 && space === null, `키보드: 아래 화살표 → 번호 ${arrow} · 스페이스 → ${space}(해제)`);
      await toQuestion(page, 3);
      await page.locator('.ex-ch[data-q="3"][data-c="1"]').click();
      await toQuestion(page, 7);
      await page.locator('.ex-ch[data-q="7"][data-c="4"]').click();
      const text = await page.locator('body').innerText();
      check(KEY.questions.every((q) => !text.includes(q.explanation.split(/(?<=[.!?])\s/)[0])), '제출 전 화면에 해설 문장이 없어요');
      await page.reload();
      await page.locator('[data-pl="exam-page"], [data-pl="exam-cover"]').first().waitFor();
      const after = await stateOf(page);
      check(JSON.stringify(after.paper.questions) === JSON.stringify(paper.questions) && after.paper.token === paper.token && after.answers[2] === 1 && after.answers[6] === 4 && /10문항 중 2문항 답함/.test(await count(page)), `새로고침 뒤: 같은 시험지(문항 순서 · 토큰) · 3번 ②, 7번 ⑤ 표시 유지 · ${flat(await count(page))}`);
      await context.close();
    }

    // 3) 미응답 확인 → 제출 → 채점 → 정답 및 해설 쪽 → 서버 점수
    let bestUser;
    {
      const user = newUser();
      bestUser = user;
      const { context, page } = await open(user);
      await startExam(page);
      const paper = await paperOf(page);
      for (let n = 1; n <= 7; n++) await page.locator(`[data-pl="omr-bubble"][data-n="${n}"][data-c="${rightOf(paper, n)}"]`).click();
      await page.locator(`[data-pl="omr-bubble"][data-n="8"][data-c="${wrongOf(paper, 8)}"]`).click();
      await page.locator('[data-pl="exam-submit"]').click();
      const dialog = page.locator('[data-pl="dialog"]');
      await dialog.waitFor();
      const first = flat(await dialog.innerText());
      const calls = page.apiCalls.length;
      await page.locator('[data-pl="modal-cancel"]').click();
      await dialog.waitFor({ state: 'hidden' });
      check(/아직 답하지 않은 문항이 2개 있어요/.test(first) && /9번, 10번/.test(first) && page.apiCalls.slice(calls).filter((c) => /submit/.test(c)).length === 0, `빈 문항 확인: "${first.slice(0, 60)}…" · 취소하면 제출 요청 0건`);
      await page.locator('[data-pl="omr-bubble"][data-n="9"][data-c="0"]').click();
      await page.locator('[data-pl="exam-submit"]').click();
      await dialog.waitFor();
      const second = flat(await dialog.innerText());
      await page.locator('[data-pl="modal-ok"]').click();
      await page.locator('[data-pl="result"]:not([hidden])').waitFor();
      const result = (await stateOf(page)).result.data;
      const correct = 7 + (byQid.get(paper.questions[8]).answer !== 0 ? 0 : 1);
      const scoreText = flat(await page.locator('[data-pl="exam-score"]').innerText());
      const award = (await page.locator('[data-pl="award-points"]').innerText()).trim();
      check(/1개 있어요/.test(second) && result.correct === correct && result.score === correct * 15 && scoreText.includes(`이번 ${correct} / 10문항 · 이번 점수 ${correct * 15}점 · 최고 점수 ${correct * 15}점`) && award === `+${correct * 15}`, `제출(빈 문항 ${second.includes('1개') ? '1개 남김' : '?'}): 맞힌 ${result.correct}개 → ${result.score}점 = 맞힌 개수 × 15 · "${scoreText}" · 포인트 ${award}`);
      const answers = page.locator('[data-pl="exam-answers"]').first();
      await answers.waitFor();
      const tabs = page.locator('[data-pl="exam-tab"]');
      const tabNames = (await tabs.allInnerTexts()).slice(-2);
      check(/코파일럿 영역 정답 및 해설/.test(await answers.locator('.ex-title').innerText()) && /■ 정답표/.test(await answers.innerText()) && /■ 문항별 해설/.test(await answers.innerText()) && JSON.stringify(tabNames) === JSON.stringify(['정답·해설 1', '정답·해설 2']), `정답 및 해설 쪽: 정답표 · 문항별 해설 · 탭 [${tabNames.join(', ')}]`);
      let explOk = (await answers.locator('.ex-exp').count()) === 10;
      for (const item of result.items) explOk &&= (await answers.locator('.ex-exp').nth(item.n - 1).innerText()).includes(byQid.get(item.qid).explanation);
      await tabs.last().click();
      const sources = /■ 근거 자료 \(Microsoft 공식 지원 문서/.test(await page.locator('[data-pl="exam-answers"]').first().innerText());
      check(explOk && sources, `해설 10개가 서버 키의 해설과 같고(채점 결과로만 내려와요) · 근거 자료 쪽 ${sources}`);
      const best = (await call('GET', `/api/challenges/${ID}`, { token: user.token })).body.challenge.state.bestPoints;
      const total = (await call('GET', '/api/account', { token: user.token })).body.points.total;
      check(best === correct * 15 && total === correct * 15, `서버: 최고 점수 ${best} · 내 포인트 ${total} (둘 다 ${correct * 15} 이어야 해요)`);
      await page.reload();
      await page.locator('[data-pl="result"]:not([hidden])').waitFor();
      check((await stateOf(page)).result.data.correct === correct, '새로고침 뒤에도 채점 결과 · 정답 및 해설 쪽이 남아요');
      check(page.errs.length === 0, `콘솔 · 네트워크 오류 ${page.errs.length}건${errorsOf(page)}`);
      await context.close();
    }

    // 4) 다시 풀기: 다른 구성 · 최고 점수 유지 · 만점 완료
    {
      const user = newUser();
      const { context, page } = await open(user);
      await startExam(page);
      let paper = await paperOf(page);
      await answerAll(page, paper, 5);
      await handIn(page);
      const s1 = (await stateOf(page)).result.data.score;
      const comp1 = paper.bundles.slice().sort().join();
      await again(page, paper.token);
      let next = await paperOf(page);
      const fresh = (await stateOf(page)).answers.every((a) => a === null) && /10문항 중 0문항 답함/.test(await count(page));
      check(s1 === 75 && next.token !== paper.token && next.bundles.slice().sort().join() !== comp1 && fresh, `다시 풀기: 첫 시험 5개 = ${s1}점 → 새 시험지(다른 토큰 · 다른 묶음 구성 · 표시 모두 지워짐)`);
      paper = next;
      const comp2 = paper.bundles.slice().sort().join();
      await answerAll(page, paper, 2);
      await handIn(page);
      const lowText = flat(await page.locator('.pl-game__result').innerText());
      const lowScore = flat(await page.locator('[data-pl="exam-score"]').innerText());
      check(/최고 점수는 그대로예요/.test(lowText) && /이번 2 \/ 10문항 · 이번 점수 30점 · 최고 점수 75점/.test(lowScore) && /75/.test(await page.locator('#topTitle').innerText()), `낮은 시험지(2개=30점): "${lowScore}" · 최고 점수 75점 유지`);
      await again(page, paper.token);
      paper = await paperOf(page);
      check(paper.bundles.slice().sort().join() !== comp2, '그다음 시험지도 직전과 다른 구성');
      await answerAll(page, paper, 10);
      await handIn(page);
      const resultText = flat(await page.locator('.pl-game__result').innerText());
      const award = (await page.locator('[data-pl="award-points"]').innerText()).trim();
      const state = (await call('GET', `/api/challenges/${ID}`, { token: user.token })).body.challenge.state;
      const total = (await call('GET', '/api/account', { token: user.token })).body.points.total;
      check(/챌린지 완료 · 만점/.test(resultText) && award === '+75' && state.completed === true && state.bestPoints === 150 && total === 150, `만점(10개): "챌린지 완료 · 만점" · 못 받은 점수만 ${award} · 서버 완료 ${state.completed} · 최고 ${state.bestPoints} · 포인트 ${total}`);
      await page.screenshot({ path: join(OUT, 'result-full.png') });
      check(page.errs.length === 0, `콘솔 · 네트워크 오류 ${page.errs.length}건${errorsOf(page)}`);
      await context.close();
    }

    // 5) PC 폭 × 라이트/다크: 표지 · 시험지 쪽 · 답안지 · 정답 및 해설 쪽
    for (const scheme of SCHEMES) {
      for (const [w, h] of WIDTHS) {
        const tag = `${w}x${h} ${scheme}`;
        const { context, page } = await open(newUser(), { width: w, height: h, scheme });
        const audit = async (label) => {
          const problems = await page.evaluate(auditPageLayout, { roots: ['#topTitle', '.pl-exam > :not(.ex-layout):not(.ex-modal):not(.hl-sr-only)', '.ex-omr', '.ex-pager'], header: true });
          const shape = await page.evaluate(() => {
            const wrap = document.querySelector('[data-pl="pagewrap"]').getBoundingClientRect();
            const stage = document.querySelector('[data-pl="stage"]').getBoundingClientRect();
            const pageEl = document.querySelector('[data-pl="pagewrap"] > .ex-page');
            const out = [];
            for (const col of pageEl.querySelectorAll('.ex-col')) {
              const c = col.getBoundingClientRect();
              for (const unit of col.children) {
                const u = unit.getBoundingClientRect();
                if (u.bottom > c.bottom + 1) out.push(`칸 아래로 ${Math.round(u.bottom - c.bottom)}px`);
                if (u.right > c.right + 2 || u.left < c.left - 2) out.push('칸 옆으로 삐져나옴');
              }
            }
            for (const el of pageEl.querySelectorAll('.ex-passage, .ex-bogi, .ex-ch, .ex-table')) if (el.scrollWidth > el.clientWidth + 2) out.push(`${el.className} 가 상자보다 넓음`);
            return { w: wrap.width, h: wrap.height, fit: wrap.width <= stage.width + 1, out, over: document.documentElement.scrollWidth - document.documentElement.clientWidth };
          });
          const ratioOk = Math.abs(shape.h / shape.w - 841.89 / 595.28) < 0.01;
          // 답안지 번호 칸: 두 자리 "10" 이 한 줄이고 1~10번 행 높이가 모두 같아요 (실제 글꼴 그대로 + 폭이 넓은 시험 글꼴로 바꿔서 한 번 더)
          const omr = await page.evaluate(async () => {
            await document.fonts.ready;
            const rows = [...document.querySelectorAll('.ex-omr-row')];
            const heights = () => rows.map((r) => Math.round(r.getBoundingClientRect().height));
            const ten = document.querySelector('.ex-omr-no[data-n="10"]');
            const probe = (el) => {
              const range = document.createRange();
              range.selectNodeContents(el);
              const rects = [...range.getClientRects()];
              const row = el.closest('.ex-omr-row').getBoundingClientRect();
              const bubble = el.closest('.ex-omr-row').querySelector('.ex-omr-b')?.getBoundingClientRect();
              return { lines: new Set(rects.map((r) => Math.round(r.top))).size, left: Math.round(Math.min(...rects.map((r) => r.left)) - row.left), gap: bubble ? Math.round(bubble.left - Math.max(...rects.map((r) => r.right))) : 0 };
            };
            const base = { rows: rows.length, heights: heights(), ten: ten ? probe(ten) : null };
            let wide = null;
            if (ten) {
              await document.fonts.load('700 14px "HL Exam Sans"', '10');
              const saved = ten.style.fontFamily;
              ten.style.fontFamily = '"HL Exam Sans", sans-serif';
              wide = { heights: heights(), ten: probe(ten) };
              ten.style.fontFamily = saved;
            }
            return { base, wide };
          });
          const rowOk = (x) => x && new Set(x.heights).size === 1 && x.ten.lines === 1 && x.ten.left >= 0 && x.ten.gap >= -1;
          const omrOk = omr.base.rows === 10 && rowOk(omr.base) && rowOk(omr.wide);
          const readable = shape.w >= (w >= 1280 ? 560 : 430);
          const ok = problems.length === 0 && shape.out.length === 0 && ratioOk && shape.fit && readable && shape.over <= 0 && omrOk;
          check(ok, `레이아웃 ${tag} ${label}: 감사 ${problems.length}${problems.length ? ' ' + problems.slice(0, 2).join(' | ') : ''} · 쪽 ${Math.round(shape.w)}x${Math.round(shape.h)} 비율 ${ratioOk} · 칸 문제 ${shape.out.length}${shape.out.length ? ' ' + shape.out.slice(0, 2).join(' | ') : ''} · 가로 오버플로 ${shape.over} · 답안지 ${omr.base.rows}행 높이 ${[...new Set(omr.base.heights)].join('/')}px(넓은 글꼴 ${[...new Set(omr.wide?.heights ?? [])].join('/')}px) · "10" ${omr.base.ten?.lines}줄 · 번호~첫 칸 간격 ${omr.base.ten?.gap}px`);
        };
        await audit('표지');
        await startExam(page);
        await audit('2쪽');
        const tabs = await page.locator('[data-pl="exam-tab"]').count();
        for (let i = 2; i < tabs; i++) {
          await page.locator('[data-pl="exam-tab"]').nth(i).click();
          await audit(`${i + 1}쪽`);
        }
        await answerAll(page, await paperOf(page), 6);
        await handIn(page);
        await audit('정답 및 해설');
        if (w === 1440) await page.screenshot({ path: join(OUT, `answers-${scheme}.png`) });
        await context.close();
      }
    }

    // 6) 내려받은 모든 사이트 파일(라이브)에 해설 · 근거 자료 문장이 없어요
    const unique = [...new Map(downloads.map((d) => [d.url, d])).values()];
    const leaked = unique.filter((d) => leaksIn(d.body) > 0);
    check(leaked.length === 0, `내려받은 사이트 텍스트 파일 ${unique.length}개(HTML · JS · CSS · JSON, 글꼴 ${fonts.length}회)에 해설 · 근거 자료 문장 ${leaked.length}개 파일 (${leaked.map((d) => d.url.replace(BASE, '')).join(', ') || '없음'})`);
    check(unique.every((d) => !(d.url.endsWith('/exam/questions.json') && fieldsIn(d.body))), '내려받은 공개 문제 글에 정답 · 해설 필드 없음');
  } finally {
    await api.stop();
  }
}

await browser?.close();
console.log(failures === 0 ? '✔ 모두 통과' : `✖ 실패 ${failures}건`);
process.exit(failures ? 1 : 0);
