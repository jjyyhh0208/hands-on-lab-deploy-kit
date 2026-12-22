// 챌린지 시간 표시 · 포인트 차등(docs/challenges.md "포인트 · 시간 구간")을 사이트에서 로그인 없이 점검하는 시험.
//   node tests/live/challenge-tiers.mjs https://<사이트> [static|browser]      로컬 리허설: npm run serve -- --port 8099 → node tests/live/challenge-tiers.mjs http://127.0.0.1:8099 browser
// 규칙: 이미지 클릭스루는 동작(actions) 30개 미만 = 100점 · 약 5분, 30개 이상 = 150점 · 약 10분. 게임 · 수능은 최대 150점(시간은 각자 그대로).
//   static : 브라우저 없이. 매니페스트 19개 챌린지의 points · estMinutes 가 아래 기대표와 같고(규칙으로도 다시 계산), 각 lab.json 의 점수 · 시간 · 버전이 매니페스트와 같아요. 게시 19개.
//   browser: 브라우저 안 mock 모드(서버 호출 · 로그인 없음)로 PC 폭 1440 · 1024 × 라이트/다크: 허브 카드 19개의 점수 배지 · "약 N분" 칩이 기대표와 같고 카드가 넘치지 않아요.
//            플레이어 시작(섹션 소개) 칩 "섹션 1 / 1 · 약 N분": 짧은 것(ch-workspace-doc, 5분)과 긴 것(ch-planner-workweek-2, 10분).
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { ROOT } from '../e2e/lib/site.mjs';

const args = process.argv.slice(2);
const BASE = args.find((a) => /^https:\/\/|^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?/.test(a))?.replace(/\/+$/, '');
const MODE = args.find((a) => a === 'static' || a === 'browser') ?? 'static';
if (!BASE) {
  console.error('사용법: node tests/live/challenge-tiers.mjs https://<사이트> [static|browser]');
  process.exit(2);
}
const OUT = join(ROOT, '.tmp', 'challenge-tiers');
mkdirSync(OUT, { recursive: true });

// id → [points, estMinutes]
const EXPECT = {
  'ch-workspace-doc': [100, 5],
  'ch-code-managed-app': [100, 5],
  'ch-automation-daily': [100, 5],
  'ch-copilot-studio-agent': [150, 10],
  'ch-copilot-excel-shortlist': [100, 5],
  'ch-cowork-name-contest': [100, 5],
  'ch-agent-builder-onboarding': [150, 10],
  'ch-copilot-home-briefing': [150, 10],
  'ch-agent365-admin': [150, 10],
  'ch-planner-workweek': [150, 10],
  'ch-planner-workweek-2': [150, 10],
  'ch-code-equipment-booking': [150, 10],
  'ch-copilot-quiz-surfer': [150, 5],
  'ch-copilot-quiz-whack': [150, 10],
  'ch-copilot-quiz-space': [150, 7],
  'ch-copilot-quiz-blocks': [150, 10],
  'ch-copilot-exam': [150, 15],
  'ch-agent-notice-image': [150, 10],
  'ch-code-business-report-app': [150, 10],
  'ch-code-cert-result-app': [100, 5],
};
let failures = 0;
const check = (ok, message) => {
  if (!ok) failures++;
  console.log(`${ok ? '✔' : '✖'} ${message}`);
};
const flat = (text) => text.replace(/\s+/g, ' ').trim();

const manifest = await (await fetch(`${BASE}/labs/index.json`)).json();
const challenges = manifest.labs.filter((l) => l.kind === 'challenge').sort((a, b) => a.order - b.order);
const published = challenges.filter((l) => l.status === 'published');

if (MODE === 'static') {
  check(published.length === 20 && challenges.length === 20, `매니페스트 챌린지 ${challenges.length}개 · 게시 ${published.length}개`);
  const wrong = [];
  const table = [];
  for (const l of challenges) {
    const want = EXPECT[l.id];
    const actions = l.totals?.actions ?? l.game?.rounds;
    const isGame = Boolean(l.game);
    const rule = isGame ? [150, null] : actions < 30 ? [100, 5] : [150, 10];
    const ok = want && l.points === want[0] && l.estMinutes === want[1] && l.points === rule[0] && (rule[1] === null || l.estMinutes === rule[1]) && l.sections?.[0]?.estMinutes === l.estMinutes;
    table.push(`${String(l.order).padStart(2)} ${l.id.padEnd(30)} 동작 ${String(actions).padStart(2)}${isGame ? ' (게임/시험)' : ''} → ${l.points}점 · 약 ${l.estMinutes}분${ok ? '' : '  ✖ 기대 ' + (want ?? ['?']).join('/')}`);
    if (!ok) wrong.push(l.id);
  }
  console.log(table.map((t) => `  ${t}`).join('\n'));
  check(wrong.length === 0 && Object.keys(EXPECT).length === challenges.length, `매니페스트 points · estMinutes 가 기대표와 같고 규칙(동작 30개 미만 100점 5분 / 이상 150점 10분 / 게임·수능 150점)과도 맞아요 (다른 것 ${wrong.length}개 ${wrong.join(', ')})`);
  const diffs = [];
  for (const l of challenges) {
    const lab = await (await fetch(`${BASE}/labs/${l.id}/lab.json`)).json();
    if (lab.points !== l.points || lab.estMinutes !== l.estMinutes || lab.sections?.[0]?.estMinutes !== l.estMinutes || lab.version !== l.version) diffs.push(`${l.id}(lab.json ${lab.points}/${lab.estMinutes}/${lab.sections?.[0]?.estMinutes} v${lab.version} ≠ 매니페스트 ${l.points}/${l.estMinutes} v${l.version})`);
  }
  check(diffs.length === 0, `각 lab.json(20개)의 points · estMinutes · 섹션 estMinutes · version 이 매니페스트와 같아요 ${diffs.join(' | ')}`);
  const games = challenges.filter((l) => l.game);
  check(games.length === 5 && games.every((l) => l.points === 150), `게임 · 수능 ${games.length}개는 모두 최대 150점 (${games.map((l) => `${l.id.replace(/^ch-copilot-/, '')} ${l.points}`).join(', ')})`);
}

if (MODE === 'browser') {
  let browser;
  for (const options of [process.env.PW_CHANNEL ? { channel: process.env.PW_CHANNEL } : null, { channel: 'chrome' }, { channel: 'msedge' }, {}].filter(Boolean)) {
    try {
      browser = await chromium.launch({ ...options, args: ['--no-first-run', '--disable-background-networking', '--disable-gpu'] });
      break;
    } catch {}
  }
  if (!browser) {
    console.error('브라우저를 실행할 수 없어요');
    process.exit(2);
  }
  const newCtx = async (viewport, scheme) => {
    const context = await browser.newContext({ viewport, colorScheme: scheme, deviceScaleFactor: 1 });
    context.setDefaultTimeout(30000);
    await context.route('https://cdn.jsdelivr.net/**', (r) => r.fulfill({ status: 200, contentType: 'text/css', body: '' }));
    await context.route('**/assets/js/shared/config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: `window.HL_CONFIG = { apiBase: '', timeoutMs: 10000, pollMs: 2000, mockAdminKey: 'demo', mockLatencyMs: 15 };` }));
    await context.addInitScript(() => sessionStorage.setItem('hl.ch.nickAsked', '1'));
    const page = await context.newPage();
    page.errs = [];
    page.on('console', (m) => m.type() === 'error' && !/Failed to load resource/.test(m.text()) && page.errs.push(`console: ${m.text()}`));
    page.on('pageerror', (e) => page.errs.push(`pageerror: ${e.message}`));
    page.on('response', (r) => r.status() >= 400 && !/jsdelivr/.test(r.url()) && page.errs.push(`HTTP ${r.status()} ${r.url()}`));
    return { context, page };
  };
  const SIZES = [[1440, 900], [1024, 768]];
  for (const scheme of ['light', 'dark']) {
    for (const [w, h] of SIZES) {
      const tag = `${w}x${h} ${scheme}`;
      const { context, page } = await newCtx({ width: w, height: h }, scheme);
      await page.goto(`${BASE}/login/`, { waitUntil: 'domcontentloaded' });
      await page.evaluate(async () => (await import('/assets/js/shared/auth.js')).auth.signIn({ email: 'probe@example.com' }));
      await page.goto(`${BASE}/challenges/`, { waitUntil: 'domcontentloaded' });
      await page.locator('.hl-ch-card').first().waitFor();
      await page.waitForFunction(() => document.querySelectorAll('.hl-ch-card[data-challenge]').length >= 20, undefined, { timeout: 30000 }).catch(() => {});
      const cards = await page.locator('.hl-ch-card[data-challenge]').evaluateAll((els) =>
        els.map((c) => ({
          id: c.dataset.challenge,
          badge: c.querySelector('.hl-ch-card__badge')?.textContent.replace(/\s+/g, ' ').trim() ?? '',
          time: [...c.querySelectorAll('.hl-ch-card__meta .hl-chip')].map((x) => x.textContent.replace(/\s+/g, ' ').trim()).find((t) => /^약 \d+분$/.test(t)) ?? '',
          over: c.scrollWidth - c.clientWidth,
        })),
      );
      const bad = [];
      for (const c of cards) {
        const want = EXPECT[c.id];
        if (!want || !c.badge.includes(`${want[0]}점`) || c.time !== `약 ${want[1]}분` || c.over > 1) bad.push(`${c.id}: 배지 "${c.badge}" 시간 "${c.time}" 넘침 ${c.over} (기대 ${want?.join('/')})`);
      }
      const pageOver = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      check(cards.length === 20 && bad.length === 0 && pageOver <= 0 && page.errs.length === 0, `허브 ${tag}: 카드 ${cards.length}개 점수 배지 · "약 N분" 칩이 기대표와 같음 (다른 것 ${bad.length}${bad.length ? ': ' + bad.slice(0, 2).join(' | ') : ''}) · 페이지 오버플로 ${pageOver} · 오류 ${page.errs.length}`);
      if (w === 1440 && scheme === 'light') {
        const sample = cards.filter((c) => ['ch-workspace-doc', 'ch-copilot-excel-shortlist', 'ch-planner-workweek-2', 'ch-copilot-exam'].includes(c.id)).map((c) => `${c.id.replace(/^ch-/, '')}: ${c.badge} · ${c.time}`);
        console.log(`  예: ${sample.join(' / ')}`);
        await page.screenshot({ path: join(OUT, 'hub-1440-light.png') });
      }
      for (const id of ['ch-workspace-doc', 'ch-planner-workweek-2']) {
        const want = EXPECT[id];
        await page.goto(`${BASE}/lab/?challenge=${id}`, { waitUntil: 'domcontentloaded' });
        await page.waitForFunction(() => ['intro', 'play'].includes(document.querySelector('.pl')?.dataset.phase), undefined, { timeout: 45000 });
        const chip = flat(await page.locator('.pl-intro__head .hl-chip--blue').first().innerText().catch(() => ''));
        const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        check(chip === `섹션 1 / 1 · 약 ${want[1]}분` && over <= 0 && page.errs.length === 0, `플레이어 시작 ${tag} ${id}: 칩 "${chip}" (기대 "섹션 1 / 1 · 약 ${want[1]}분") · 오버플로 ${over} · 오류 ${page.errs.length}${page.errs.length ? ' ' + page.errs[0] : ''}`);
      }
      await context.close();
    }
  }
  await browser.close();
}

console.log(failures === 0 ? '✔ 모두 통과' : `✖ 실패 ${failures}건`);
process.exit(failures ? 1 : 0);
