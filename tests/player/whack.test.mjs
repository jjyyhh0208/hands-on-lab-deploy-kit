/*
 * Whack-a-mole quiz (lab/?challenge=ch-copilot-quiz-whack, challenge 13): the REAL 3D game (labs/ch-copilot-quiz-whack/game: three.js + HTML signs) in the
 * challenge page, judged by the browser mock API with the key this test hands it (window.HL_CONFIG.mockGameKeys — the answers are never part of the site).
 * It needs a browser with WebGL (the GPU; HL_GAME_STUB=1 for the software renderer without drawing) and runs in a few minutes: the title card, a full run with
 * taps (+150 at real pace, so the pace floor of 3 s per round is proven too), a wrong answer (nothing but "where to read" comes back, the run starts over),
 * keyboard, moles that move and tap on a hole that is empty, reduced motion (and that nothing is drawn while nothing moves), touch, sound (AudioContext state,
 * mute, hidden tab), no WebGL / no 3D library (a Korean card, nothing sent to the server), reload recovery and the layout from 320 to 1440 px in both themes and
 * both orientations. Against the real API (and Firefox/WebKit): tests/player/whack-real.e2e.mjs (`npm run test:game`).
 */
import { readFileSync } from 'node:fs';
import { after, before, describe, it } from 'node:test';
import { chromium } from 'playwright';
import { assert, newContext, newPage, open, reqLog, startEnv } from './helpers.mjs';
import { auditPageLayout } from './game-audit.mjs';

const ID = 'ch-copilot-quiz-whack';
const EMAIL = 'whacker@example.com';
const KEY = JSON.parse(readFileSync(new URL('../../api/src/game-keys/ch-copilot-quiz-whack.json', import.meta.url), 'utf8'));
const BANK = (() => {
  const win = {};
  new Function('window', readFileSync(new URL('../../labs/ch-copilot-quiz-whack/game/questions.js', import.meta.url), 'utf8'))(win);
  return win.WHACK_QUESTIONS;
})();
const keyOf = (qid) => KEY.questions.find((q) => q.id === qid);
const rightText = (qid) => BANK.find((q) => q.id === qid).choices[keyOf(qid).answer];
const flat = (text) => text.replace(/\s+/g, ' ').trim();

/* The game is 3D (three.js): these tests need a browser with WebGL — the GPU when there is one; HL_GAME_STUB=1 = the software renderer with the draw calls
   skipped (the game logic, the DOM and the server flow stay real; the picture is not drawn). */
const STUB = process.env.HL_GAME_STUB === '1';
const GL_ARGS = ['--no-first-run', '--disable-background-networking', '--ignore-gpu-blocklist', ...(STUB ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--enable-webgl'] : ['--enable-gpu-rasterization'])];
const skipDraw = () => {
  if (!location.pathname.includes('/game/')) return;
  for (const proto of [WebGL2RenderingContext.prototype, WebGLRenderingContext.prototype]) {
    for (const fn of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced', 'drawRangeElements']) if (proto[fn]) proto[fn] = () => {};
  }
};
async function launchGl() {
  for (const options of [process.env.PW_CHANNEL ? { channel: process.env.PW_CHANNEL } : null, { channel: 'chrome' }, { channel: 'msedge' }, {}].filter(Boolean)) {
    try {
      return await chromium.launch({ ...options, args: GL_ARGS });
    } catch {}
  }
  throw new Error('브라우저를 실행할 수 없어요. `npx playwright install chromium` 을 실행해 보세요.');
}

let env; // the static site + the test helpers' own browser (no WebGL needed there)
let gl; // the same site with a browser that has WebGL
before(async () => {
  env = await startEnv();
  gl = { ...env, browser: await launchGl() };
});
after(async () => {
  await Promise.race([gl?.browser.close().catch(() => {}), new Promise((resolve) => setTimeout(resolve, 5000))]);
  await env?.stop();
});

async function withPage(options, fn, { ignoreErrors = false } = {}) {
  const { config = {}, ...rest } = options;
  const context = await newContext(gl, {
    viewport: { width: 1100, height: 860 },
    config: { mockChallengeMinSecondsPerAction: 0, mockGameKeys: { [ID]: KEY }, ...config },
    ...rest,
  });
  if (STUB) await context.addInitScript(skipDraw);
  const page = await newPage(context);
  try {
    await fn(page, context);
    if (!ignoreErrors) assert.deepEqual(page.errors, [], `console/page errors: ${page.errors.join(' | ')}`);
  } finally {
    await context.close();
  }
}

async function signIn(page, email = EMAIL) {
  await open(page, env, '/lab/');
  await page.locator('.pl-error, .hl-list').first().waitFor();
  await page.evaluate(async (e) => (await import('/assets/js/shared/auth.js')).auth.signIn({ email: e }), email);
}
const frameOf = (page) => page.frames().find((frame) => frame.url().includes('/game/index.html'));
const inGame = (page, fn, arg) => frameOf(page).evaluate(fn, arg);

async function openGame(page) {
  await open(page, env, `/lab/?challenge=${ID}`);
  await page.waitForSelector('.pl-game iframe');
  await page.waitForFunction(() => document.querySelector('.pl-game iframe')?.contentWindow?.HL_GAME?.events.some((e) => e.type === 'ready'), null, { timeout: 30000 });
  await frameOf(page).waitForFunction(() => !document.getElementById('btn-start').disabled, null, { timeout: 15000 });
}
async function start(page, id = 'btn-start') {
  await frameOf(page).locator(`#${id}`).click();
  await frameOf(page).waitForFunction(() => window.HL_GAME.state.phase === 'play' && performance.now() >= window.HL_GAME.state.armedAt);
}
const phase = (page) => inGame(page, () => window.HL_GAME.state.phase);
const waitPhase = (page, name, timeout = 15000) => frameOf(page).waitForFunction((p) => window.HL_GAME.state.phase === p, name, { timeout });
/** The question on screen: its id, the choices in screen order and the position of the right one (the test reads the key; the browser never has it). */
async function question(page) {
  const q = await inGame(page, () => {
    const s = window.HL_GAME.state;
    return { round: s.round, qid: s.questions[s.round].qid, shown: s.questions[s.round].shown };
  });
  return { ...q, right: q.shown.indexOf(rightText(q.qid)) };
}
const mole = (page, idx) => frameOf(page).locator(`.wk-mole[data-c="${idx}"]`);
/** Taps the mole with sign number idx+1 like a mouse user (waits until it is up and still). */
async function tap(page, idx) {
  await mole(page, idx).locator('.wk-sign').click();
}
async function answer(page, { wrong = false } = {}) {
  const q = await question(page);
  const target = wrong ? (q.right + 1) % 4 : q.right;
  await tap(page, target);
  return q;
}
const mockDb = (page) =>
  page.evaluate(
    async ([e, id]) => {
      const m = await import('/assets/js/shared/mock-api.js');
      const db = m.dump();
      const uid = m.userIdFor(e);
      return { run: db.challengeProgress[uid]?.[id] ?? null, ledger: db.pointLedger[uid]?.[id] ?? null };
    },
    [EMAIL, ID],
  );
const calls = async (page, part) => (await reqLog(page)).list.filter((r) => r.path.includes(part));
const positions = (page) => inGame(page, () => [...document.querySelectorAll('.wk-hole')].map((h, i) => (h.querySelector('.wk-mole') ? i : -1)).filter((i) => i >= 0));

describe('the page and the title card', () => {
  it('opens the game in an iframe (autoplay allowed) with the easy rules, the start button after the server handed over the questions, and the tip line from lab.json', async () => {
    await withPage({}, async (page) => {
      await signIn(page);
      await openGame(page);
      const top = await page.locator('#topTitle').innerText();
      assert.match(top, /두더지 퀴즈/);
      assert.match(top, /최대 150점/);
      assert.equal(await page.locator('[data-pl="saved"]').innerText(), '저장된 진행 0 / 10 문제');
      assert.equal(await page.locator('[data-pl="best"]').innerText(), '아직 점수가 없어요');
      assert.match(await page.locator('.pl-game__frame').getAttribute('allow'), /autoplay/);
      assert.match(await page.locator('.pl-game__tip').innerText(), /정답이 적힌 두더지를 눌러요.*숫자 1~4.*한 문제에 10초.*시간이 지나면 틀린 걸로.*최고 점수는 남아요/);
      const frame = frameOf(page);
      const card = await frame.locator('#card-start').innerText();
      assert.match(card, /한 문제에 10초예요[\s\S]*맞힌 만큼 점수가 쌓여요[\s\S]*틀리면 1번부터 다시/);
      assert.doesNotMatch(card, /챌린지|배운|시간 제한이 없어요/, 'the game stands on its own: nothing about other challenges, and it has a time limit');
      assert.equal(flat(await frame.locator('#streak').innerText()), '지금 0문제 연속 정답 · 내 최고 기록은 아직 없어요');
      assert.equal(await frame.locator('#btn-start').innerText(), '시작하기');
      assert.equal((await calls(page, '/game/attempt')).length, 1, 'one set of questions was asked for');
      // what the game got: 10 question ids of the 30 and a choice layout of 4 per round — no answer, no explanation
      const received = await inGame(page, () => window.HL_GAME.state.attempt);
      assert.equal(received.order.length, 10);
      assert.equal(new Set(received.order).size, 10);
      assert.equal(received.layout.length, 10);
      assert.deepEqual(Object.keys(received).sort(), ['layout', 'order']);
    });
  });

  it('the hub marks both games as games, and the new one is on it', async () => {
    await withPage({}, async (page) => {
      await signIn(page);
      await open(page, env, '/challenges/');
      await page.locator('[data-badge="game"]').first().waitFor();
      assert.ok((await page.locator('[data-badge="game"]').count()) >= 2, 'both games are marked as games on the hub');
      assert.match(await page.locator('body').innerText(), /두더지 퀴즈/);
    });
  });
});

describe('a full run', () => {
  it('10 right taps at real pace: every right answer shows its explanation and raises the best score (15 each), the win card lists all ten and says "만점", the strip says +150 and the server counted the best score (the floor of 3 s per round holds)', async () => {
    await withPage({ config: { mockChallengeMinSecondsPerAction: 0.8 } }, async (page) => {
      await signIn(page);
      await openGame(page);
      await start(page);
      for (let round = 0; round < 10; round++) {
        await frameOf(page).waitForFunction((n) => window.HL_GAME.state.phase === 'play' && window.HL_GAME.state.round === n && performance.now() >= window.HL_GAME.state.armedAt, round);
        assert.equal(flat(await frameOf(page).locator('#hud-round').innerText()), `문제 ${round + 1} / 10`);
        assert.equal(flat(await frameOf(page).locator('#streak').innerText()), `지금 ${round}문제 연속 정답 · ${round > 0 ? `내 최고 ${round}문제` : '내 최고 기록은 아직 없어요'}`);
        const q = await answer(page);
        if (round < 9) {
          await waitPhase(page, 'right');
          assert.equal(flat(await frameOf(page).locator('#fb-text').innerText()), flat(keyOf(q.qid).explanation), `round ${round + 1}: the explanation comes with the right answer`);
          assert.equal(await frameOf(page).locator('#btn-next').isDisabled(), true, 'the explanation stays a moment before "next" works');
          assert.equal(await page.locator('[data-pl="best"]').innerText(), `최고 점수 ${(round + 1) * 15}점`, 'every right round raises the best score at once');
          await frameOf(page).locator('#btn-next').click();
        }
      }
      await waitPhase(page, 'win');
      await frameOf(page).locator('#card-win').waitFor({ state: 'visible' });
      assert.equal(await frameOf(page).locator('#win-review li').count(), 10);
      assert.equal(flat(await frameOf(page).locator('#win-best').innerText()), '만점이에요! 최고 점수 150점 달성 (+150점)');
      assert.equal(await frameOf(page).locator('#win-best').getAttribute('data-kind'), 'full');
      assert.equal(flat(await frameOf(page).locator('#streak').innerText()), '지금 10문제 연속 정답 · 내 최고 10문제');
      await page.locator('[data-pl="result"][data-kind="full"]').waitFor({ timeout: 15000 });
      assert.match(await page.locator('[data-pl="award-points"]').innerText(), /\+150/);
      await page.waitForFunction(() => /만점 150점/.test(document.querySelector('#topTitle')?.textContent ?? '') && /내 포인트 150점/.test(document.querySelector('#topTitle')?.textContent ?? ''));
      const db = await mockDb(page);
      assert.equal(db.ledger.points, 150);
      assert.equal(db.run.done, 10);
      const progress = (await calls(page, '/progress')).filter((c) => c.event === 'action');
      assert.equal(progress.length, 10);
      assert.ok(progress.every((c) => c.status === 200));
      assert.equal(await inGame(page, () => window.HL_GAME.events.filter((e) => e.type === 'victory').length), 1);
    });
  });
});

describe('best score over several attempts', () => {
  /** One attempt: `right` right taps (each explained, then "다음 문제"), then a wrong one. Resolves when the game-over card is open. */
  async function attemptWith(page, right) {
    await frameOf(page).waitForFunction(() => !document.getElementById('btn-start').disabled || !document.getElementById('btn-retry').disabled, null, { timeout: 15000 });
    await frameOf(page).locator('#card-start:not([hidden]) #btn-start, #card-over:not([hidden]) #btn-retry').first().click();
    for (let round = 0; round < right; round++) {
      await frameOf(page).waitForFunction((n) => window.HL_GAME.state.phase === 'play' && window.HL_GAME.state.round === n && performance.now() >= window.HL_GAME.state.armedAt, round);
      await answer(page);
      await waitPhase(page, 'right');
      await frameOf(page).locator('#btn-next').click();
    }
    await frameOf(page).waitForFunction((n) => window.HL_GAME.state.phase === 'play' && window.HL_GAME.state.round === n && performance.now() >= window.HL_GAME.state.armedAt, right);
    await answer(page, { wrong: true });
    await waitPhase(page, 'over');
    await frameOf(page).locator('#card-over').waitFor({ state: 'visible' });
    return { text: flat(await frameOf(page).locator('#over-best').innerText()), kind: await frameOf(page).locator('#over-best').getAttribute('data-kind') };
  }

  it('a wrong answer keeps the rounds before it as the best score; a worse or equal attempt says "stays", a better one raises it by the difference; the game shows "지금 N문제 연속 정답 · 내 최고 N문제" and, on a new page load, the best from the server', async () => {
    await withPage({}, async (page) => {
      await signIn(page);
      await openGame(page);
      assert.deepEqual(await attemptWith(page, 2), { kind: 'improved', text: '최고 점수가 올랐어요 · 0점 → 30점 (+30점)' });
      assert.equal(await page.locator('[data-pl="best"]').innerText(), '최고 점수 30점');
      assert.equal(flat(await frameOf(page).locator('#streak').innerText()), '지금 2문제 연속 정답 · 내 최고 2문제');
      let db = await mockDb(page);
      assert.deepEqual([db.ledger.points, db.ledger.bestRounds, db.run.done, db.run.misses], [30, 2, 0, 1]);
      assert.match(await page.locator('#topTitle').innerText(), /최대 150점 · 최고 30점/);

      assert.deepEqual(await attemptWith(page, 1), { kind: 'same', text: '이번 1/10문제 · 최고 점수 30점은 그대로예요 · 더 높이면 올라가요' });
      assert.equal(flat(await frameOf(page).locator('#streak').innerText()), '지금 1문제 연속 정답 · 내 최고 2문제');
      assert.deepEqual(await attemptWith(page, 4), { kind: 'improved', text: '최고 점수가 올랐어요 · 30점 → 60점 (+30점)' });
      db = await mockDb(page);
      assert.deepEqual([db.ledger.points, db.ledger.bestRounds, db.run.misses], [60, 4, 3]);
      assert.equal(await page.locator('[data-pl="attempt"]').innerText(), '3번째 도전');

      // a new page load: the game learns "my best" from the page (the server's best score), before any tap
      await openGame(page);
      assert.equal(flat(await frameOf(page).locator('#streak').innerText()), '지금 0문제 연속 정답 · 내 최고 4문제');
      assert.equal(await page.locator('[data-pl="best"]').innerText(), '최고 점수 60점');
    });
  });

  it('a learner with the full score: the best stays (a wrong tap says so), the game shows 내 최고 10문제, and the wrong tap is explained like any other', async () => {
    await withPage({}, async (page) => {
      await signIn(page);
      await page.evaluate(async ([e, id]) => (await import('/assets/js/shared/mock-api.js')).completeChallenge({ email: e, challengeId: id, nickname: '만점러' }), [EMAIL, ID]);
      assert.equal((await mockDb(page)).ledger.points, 150);
      await openGame(page);
      assert.equal(flat(await frameOf(page).locator('#streak').innerText()), '지금 0문제 연속 정답 · 내 최고 10문제');
      const { text, kind } = await attemptWith(page, 0);
      assert.deepEqual([kind, text], ['max', '최고 점수 150점 달성 · 다시 해도 점수는 줄지 않아요']);
      assert.equal((await mockDb(page)).ledger.points, 150);
      const miss = flat(await frameOf(page).locator('#over-miss').innerText());
      assert.match(miss, /내가 고른 보기/);
      assert.equal(await frameOf(page).locator('#over-review').isVisible(), false, 'nothing answered right yet: no empty list');
      assert.equal(await page.locator('[data-pl="best"]').innerText(), '최고 점수 150점');
    });
  });
});

describe('the time limit of one question (10 seconds, the server keeps the clock)', () => {
  const clock = (page) => inGame(page, () => ({ left: window.HL_GAME.clock.left, state: window.HL_GAME.clock.state, sec: document.getElementById('timer-sec').textContent, fill: getComputedStyle(document.getElementById('timer-fill')).transform }));
  const asked = async (page) => (await calls(page, '/game/round')).length;

  it('shows a bar with the seconds that runs down from 10; the last 3 seconds change colour; it starts when the moles can be tapped and tells the page (one ticket per question)', async () => {
    await withPage({}, async (page) => {
      await signIn(page);
      await openGame(page);
      await start(page);
      const first = await clock(page);
      assert.equal(first.state, 'run');
      assert.ok(first.left <= 10000 && first.left > 9000, `the countdown just started: ${first.left}`);
      assert.match(await frameOf(page).locator('#timer').innerText(), /남은 시간\s*\d+초/);
      await page.waitForFunction(() => (window.__reqLog?.list ?? []).filter((r) => r.path.includes('/game/round')).length >= 1, null, { timeout: 5000 });
      assert.equal(await asked(page), 1, 'the page asked the server for the clock of question 1 when the countdown started');
      await page.waitForTimeout(2200);
      const later = await clock(page);
      assert.ok(Number(later.sec) <= 8 && Number(later.sec) >= 7, `about 8 seconds left: ${later.sec}`);
      assert.notEqual(later.fill, first.fill, 'the bar got shorter');
      await frameOf(page).waitForFunction(() => window.HL_GAME.clock.state === 'warn', null, { timeout: 12000 });
      const warn = await frameOf(page).locator('#timer-sec').evaluate((el) => ({ color: getComputedStyle(el.parentElement).color, secs: Number(el.textContent) }));
      assert.ok(warn.secs <= 3, `warning in the last 3 seconds: ${warn.secs}`);
      assert.notEqual(warn.color, await frameOf(page).locator('#timer-label, .wk-timer__label').first().evaluate((el) => getComputedStyle(el).color), 'the number changes colour');
    });
  });

  it('time runs out: the question counts as wrong at once (the server says `timeout`), the right choice and the explanation are shown without a "picked" line, the run starts over', async () => {
    await withPage({}, async (page) => {
      await signIn(page);
      await openGame(page);
      await start(page);
      await answer(page); // question 1 right, inside the time
      await waitPhase(page, 'right');
      await frameOf(page).locator('#btn-next').click();
      await frameOf(page).waitForFunction(() => window.HL_GAME.state.phase === 'play' && window.HL_GAME.state.round === 1 && window.HL_GAME.clock.left !== null);
      const q = await question(page);
      await waitPhase(page, 'over', 20000); // the bar runs out by itself
      const frame = frameOf(page);
      await frame.locator('#card-over').waitFor({ state: 'visible' });
      assert.equal(flat(await frame.locator('#over-title').innerText()), '문제 2 에서 시간이 지났어요');
      assert.match(await frame.locator('#over-lead').innerText(), /시간 안에 고르지 못하면 틀린 걸로 쳐요/);
      assert.equal(await frame.locator('#over-miss .picks .is-picked').count(), 0, 'nothing was picked');
      assert.equal(flat(await frame.locator('#over-miss .picks .is-right').innerText()).replace('정답', '').trim(), rightText(q.qid), 'the right choice');
      for (const line of keyOf(q.qid).explanation.split('\n')) assert.ok(flat(await frame.locator('#over-miss').innerText()).includes(flat(line)), `the explanation line: ${line}`);
      assert.equal(await frame.locator('#over-miss .why').count(), 0, 'no "why that choice is not it": nothing was chosen');
      assert.deepEqual(await inGame(page, () => ({ timeout: window.HL_GAME.state.miss.timeout, answer: window.HL_GAME.state.miss.verdict.answer })), { timeout: true, answer: q.right });
      const db = await mockDb(page);
      assert.deepEqual([db.run.misses, db.run.done], [1, 0]);
      assert.equal(db.ledger.points, 15, 'the first question stays as the best score');
      const judged = (await calls(page, '/progress')).filter((c) => c.event === 'action');
      assert.equal(judged.length, 2);
      assert.equal(await frame.locator('#timer').evaluate((el) => getComputedStyle(el).visibility), 'hidden', 'no bar while a card is open');
      // again: a new run starts with a full bar and a new ticket
      await frame.waitForFunction(() => !document.getElementById('btn-retry').disabled);
      await frame.locator('#btn-retry').click();
      await frame.waitForFunction(() => window.HL_GAME.state.phase === 'play' && window.HL_GAME.state.round === 0 && window.HL_GAME.clock.left !== null);
      // the ticket request leaves a moment after the bar starts (the game posts `round`, the page queues the call): wait for it, then check nobody asked twice
      for (let i = 0; i < 50 && (await asked(page)) < 3; i++) await page.waitForTimeout(100);
      assert.equal(await asked(page), 3);
    });
  });

  it('a short bar (the test hook, reduced motion): the bar and the number stay visible, and a tap inside the time counts', async () => {
    await withPage({ reducedMotion: 'reduce' }, async (page) => {
      await signIn(page);
      await page.addInitScript(() => {
        if (location.pathname.includes('/game/')) window.HL_WHACK_SECONDS = 4;
      });
      await openGame(page);
      await start(page);
      const bar = await frameOf(page).locator('#timer').evaluate((el) => ({ visibility: getComputedStyle(el).visibility, width: el.querySelector('.wk-timer__bar').getBoundingClientRect().width }));
      assert.equal(bar.visibility, 'visible');
      assert.ok(bar.width > 80, `the bar has a width: ${bar.width}`);
      assert.match(await frameOf(page).locator('#timer-sec').innerText(), /^[1-4]$/);
      await answer(page);
      await waitPhase(page, 'right');
      assert.equal((await mockDb(page)).run.done, 1);
    });
  });
});

describe('a wrong answer', () => {
  it('ends the attempt and explains it at once: the right choice, the easy explanation, why the picked choice is not it, where to read more (small) — the right ones are reviewed, the server counts a miss, and "다시 도전하기" starts over from question 1', async () => {
    await withPage({}, async (page) => {
      await signIn(page);
      await openGame(page);
      await start(page);
      const seen = [];
      for (let round = 0; round < 2; round++) {
        await frameOf(page).waitForFunction((n) => window.HL_GAME.state.phase === 'play' && window.HL_GAME.state.round === n && performance.now() >= window.HL_GAME.state.armedAt, round);
        seen.push(await answer(page));
        await waitPhase(page, 'right');
        await frameOf(page).locator('#btn-next').click();
      }
      await frameOf(page).waitForFunction(() => window.HL_GAME.state.phase === 'play' && window.HL_GAME.state.round === 2 && performance.now() >= window.HL_GAME.state.armedAt);
      const q = await answer(page, { wrong: true });
      const picked = q.shown[(q.right + 1) % 4];
      await waitPhase(page, 'over');
      const frame = frameOf(page);
      await frame.locator('#card-over').waitFor({ state: 'visible' });
      assert.equal(flat(await frame.locator('#over-title').innerText()), '문제 3 에서 틀렸어요');
      const k = keyOf(q.qid);
      const own = BANK.find((b) => b.id === q.qid).choices.indexOf(picked); // the picked choice in the question's own order
      const lines = k.explanation.split('\n');
      const miss = flat(await frame.locator('#over-miss').innerText());
      assert.ok(miss.includes(picked), 'the picked choice');
      assert.equal(flat(await frame.locator('#over-miss .picks .is-right').innerText()).replace('정답', '').trim(), rightText(q.qid), 'the right choice');
      for (const line of lines) assert.ok(miss.includes(flat(line)), `the explanation line: ${line}`);
      assert.equal(flat(await frame.locator('#over-miss .why-e').innerText()), flat(k.notWhy[own]), 'why the picked choice is not it');
      assert.equal(await frame.locator('#over-miss .s').count(), 0, 'no "더 자세히 보기" pointer: the explanation stands on its own');
      assert.equal(await inGame(page, () => window.HL_GAME.state.miss.verdict.answer), q.right);
      const items = frame.locator('#over-review li');
      assert.equal(await items.count(), 2);
      for (const s of seen) assert.ok(flat(await frame.locator('#over-review').innerText()).includes(flat(keyOf(s.qid).explanation.split('\n')[0])), 'the questions answered right are explained');
      const db = await mockDb(page);
      assert.equal(db.run.misses, 1);
      assert.equal(db.run.done, 0);

      // again from the start, with fresh questions from the server
      await frame.waitForFunction(() => !document.getElementById('btn-retry').disabled);
      await frame.locator('#btn-retry').click();
      await frame.waitForFunction(() => window.HL_GAME.state.phase === 'play' && window.HL_GAME.state.round === 0);
      assert.equal(flat(await frame.locator('#hud-round').innerText()), '문제 1 / 10');
      assert.equal(await page.locator('[data-pl="attempt"]').innerText(), '2번째 도전');
    });
  });
});

describe('waiting for the server is hidden (the server still decides everything)', () => {
  const tapTiming = (page) => inGame(page, () => ({ ...window.HL_GAME.state.timing }));
  const noteOn = (page) => inGame(page, () => document.getElementById('note').classList.contains('is-on') ? document.getElementById('note').textContent : '');

  it('the questions are asked for while the title card is up (before "시작하기"), so the first tap does not pay for a cold start', async () => {
    await withPage({}, async (page) => {
      await signIn(page);
      await openGame(page);
      assert.equal(await phase(page), 'title');
      assert.ok((await calls(page, '/game/attempt')).length >= 1, 'the attempt was fetched on the title card');
      assert.equal((await calls(page, '/progress')).filter((c) => c.event === 'action').length, 0);
    });
  });

  it('a fast server: the question is sent at the tap, the result waits for the end of the hit (about 0.4 s), "확인하는 중…" never flashes', async () => {
    await withPage({ config: { mockLatencyMs: 0 } }, async (page) => {
      await signIn(page);
      await openGame(page);
      await start(page);
      await inGame(page, () => {
        window.__notes = [];
        new MutationObserver(() => window.__notes.push(document.getElementById('note').classList.contains('is-on') ? document.getElementById('note').textContent : '')).observe(document.getElementById('note'), { attributes: true, childList: true, characterData: true, subtree: true });
      });
      await answer(page);
      assert.equal(await inGame(page, () => window.HL_GAME.events.filter((e) => e.type === 'judge').length), 1, 'the question left at the tap');
      await waitPhase(page, 'right');
      const t = await tapTiming(page);
      assert.ok(t.sent <= 20, `sent at the tap (${t.sent} ms)`);
      assert.ok(t.got > 0 && t.got < 350, `the fast answer was already there (${t.got} ms)`);
      assert.ok(t.shown >= 400 && t.shown < 1500, `the result waited for the end of the hit (${t.shown} ms)`);
      assert.equal(t.checkingAt, 0, 'no "확인하는 중…" when the answer was there in time');
      assert.deepEqual((await inGame(page, () => window.__notes)).filter(Boolean), []);
    });
  });

  it('a slow server (1.5 s): the hit plays, "확인하는 중…" comes only after it, nothing counts meanwhile, the next question is made ready, and the right answer is then shown at once', async () => {
    await withPage({}, async (page) => {
      await signIn(page);
      await openGame(page);
      await start(page);
      await page.evaluate(() => (window.HL_CONFIG.mockLatencyMs = 1500));
      const before = await inGame(page, () => ({ qText: document.getElementById('q-text').textContent, round: document.getElementById('hud-round').textContent }));
      const q = await answer(page);
      await page.waitForTimeout(200);
      assert.equal(await phase(page), 'asking');
      assert.equal(await noteOn(page), '', 'the hit is still playing: no waiting note yet');
      await frameOf(page).waitForFunction(() => document.getElementById('note').classList.contains('is-on'), null, { timeout: 5000 });
      assert.match(await noteOn(page), /정답을 확인하는 중/);
      const waiting = await inGame(page, () => {
        const s = window.HL_GAME.state;
        window.__prep = window.HL_GAME.prepared;
        return {
          phase: s.phase,
          done: s.done.length,
          round: s.round,
          preparedIndex: s.preparedIndex,
          doneDots: document.querySelectorAll('#hud-dots .is-done').length,
          roundText: document.getElementById('hud-round').textContent,
          qText: document.getElementById('q-text').textContent,
          feedbackShown: !document.getElementById('card-feedback').hidden,
          prepConnected: window.__prep.filter((el) => el.isConnected).length,
          prepCount: window.__prep.length,
          timing: { ...s.timing },
        };
      });
      assert.equal(waiting.phase, 'asking');
      assert.equal(waiting.done, 0, 'no progress before the server says right');
      assert.equal(waiting.doneDots, 0, 'no progress dot before the server says right');
      assert.equal(waiting.round, 0);
      assert.equal(flat(waiting.roundText), flat(before.round), 'the round number did not move');
      assert.equal(waiting.qText, before.qText, 'the question on screen did not change');
      assert.equal(waiting.feedbackShown, false, 'no result card yet');
      assert.equal(waiting.preparedIndex, 1, 'the next question was made ready while waiting');
      assert.equal(waiting.prepCount, 4);
      assert.equal(waiting.prepConnected, 0, 'it is not on the screen yet');
      assert.ok(waiting.timing.checkingAt >= 400, `the waiting note came after the hit (${waiting.timing.checkingAt} ms)`);
      assert.equal(waiting.timing.got, 0);

      await waitPhase(page, 'right', 10000);
      const t = await tapTiming(page);
      assert.ok(t.got >= 1400, `the slow answer (${t.got} ms)`);
      assert.ok(t.shown - t.got < 300, `the result came right after the answer (${t.shown - t.got} ms)`);
      assert.equal(await noteOn(page), '', 'the waiting note is gone with the result');
      assert.equal(flat(await frameOf(page).locator('#fb-text').innerText()), flat(keyOf(q.qid).explanation));
      assert.equal(await inGame(page, () => window.HL_GAME.state.done.length), 1);

      await page.evaluate(() => (window.HL_CONFIG.mockLatencyMs = 15));
      await frameOf(page).waitForFunction(() => !document.getElementById('btn-next').disabled, null, { timeout: 10000 });
      await frameOf(page).locator('#btn-next').click();
      await frameOf(page).waitForFunction(() => window.HL_GAME.state.phase === 'play' && window.HL_GAME.state.round === 1);
      const used = await inGame(page, () => window.__prep.every((el) => el.isConnected));
      assert.equal(used, true, 'the next question is the one that was made ready');
      assert.equal(await inGame(page, () => window.HL_GAME.state.preparedIndex), -1);
      assert.equal(await inGame(page, () => window.__prep.filter((el) => el.isConnected).length), 4);
    });
  });

  it('a slow server and a WRONG tap: the wrong result is shown when it arrives, the prepared question is thrown away, nothing was counted', async () => {
    await withPage({}, async (page) => {
      await signIn(page);
      await openGame(page);
      await start(page);
      await page.evaluate(() => (window.HL_CONFIG.mockLatencyMs = 1200));
      await answer(page, { wrong: true });
      await frameOf(page).waitForFunction(() => document.getElementById('note').classList.contains('is-on'), null, { timeout: 5000 });
      const waiting = await inGame(page, () => ({ done: window.HL_GAME.state.done.length, preparedIndex: window.HL_GAME.state.preparedIndex, phase: window.HL_GAME.state.phase }));
      assert.deepEqual(waiting, { done: 0, preparedIndex: 1, phase: 'asking' });
      await waitPhase(page, 'over', 10000);
      assert.equal(await inGame(page, () => window.HL_GAME.state.preparedIndex), -1, 'thrown away with the wrong answer');
      assert.equal(await inGame(page, () => window.HL_GAME.state.done.length), 0);
      await frameOf(page).locator('#card-over').waitFor({ state: 'visible' });
      await page.evaluate(() => (window.HL_CONFIG.mockLatencyMs = 15));
      const db = await mockDb(page);
      assert.equal(db.run.misses, 1);
      assert.equal(db.run.done, 0);
    });
  });

  it('reduced motion: no mallet, so the result waits only a short beat (about 0.12 s) after a fast answer', async () => {
    await withPage({ reducedMotion: 'reduce', config: { mockLatencyMs: 0 } }, async (page) => {
      await signIn(page);
      await openGame(page);
      await start(page);
      await answer(page);
      await waitPhase(page, 'right');
      const t = await tapTiming(page);
      assert.ok(t.shown >= 100 && t.shown < 400, `a short beat (${t.shown} ms)`);
      assert.equal(t.checkingAt, 0);
    });
  });

  it('a graphics context lost while the server is judging: the late answer does not wake the game up again', async () => {
    await withPage({}, async (page) => {
      await signIn(page);
      await openGame(page);
      await start(page);
      await page.evaluate(() => (window.HL_CONFIG.mockLatencyMs = 1200));
      await answer(page);
      await inGame(page, () => window.HL_GAME.scene.canvas.dispatchEvent(new Event('webglcontextlost', { cancelable: true })));
      await waitPhase(page, 'fatal', 5000);
      await page.waitForTimeout(1800);
      assert.equal(await phase(page), 'fatal', 'the late answer is ignored');
      assert.equal(await inGame(page, () => window.HL_GAME.state.done.length), 0);
    }, { ignoreErrors: true });
  });
});

describe('keyboard', () => {
  it('number keys 1~4 pick the sign with that number; arrow keys move between the holes, Enter picks the mole in the hole; keyboard players get moles that stand still', async () => {
    await withPage({}, async (page) => {
      await signIn(page);
      await openGame(page);
      await start(page);
      let q = await question(page);
      await page.keyboard.press(String(((q.right + 1) % 4) + 1)); // a wrong number is judged too
      await waitPhase(page, 'over');
      await frameOf(page).locator('#card-over').waitFor({ state: 'visible' });
      await frameOf(page).waitForFunction(() => !document.getElementById('btn-retry').disabled);
      await page.keyboard.press('Enter'); // the focus is on the retry button
      await frameOf(page).waitForFunction(() => window.HL_GAME.state.phase === 'play' && performance.now() >= window.HL_GAME.state.armedAt);
      q = await question(page);
      assert.equal(await inGame(page, () => window.HL_GAME.state.keyboard), true);

      // arrows between the holes (a 3x3 grid, one tab stop)
      await frameOf(page).locator('.wk-hole').first().focus();
      const focused = () => inGame(page, () => document.activeElement?.dataset?.hole);
      await page.keyboard.press('ArrowRight');
      assert.equal(await focused(), '1');
      await page.keyboard.press('ArrowDown');
      assert.equal(await focused(), '4');
      await page.keyboard.press('ArrowLeft');
      await page.keyboard.press('ArrowLeft');
      assert.equal(await focused(), '3');
      await page.keyboard.press('ArrowLeft');
      assert.equal(await focused(), '3', 'stays at the edge');
      await page.keyboard.press('End');
      assert.equal(await focused(), '5');

      // the moles do not move while the keyboard is in use
      const before = await positions(page);
      await page.waitForTimeout(6500);
      assert.deepEqual(await positions(page), before);

      // Enter on the hole of the right mole
      const hole = await inGame(page, (idx) => [...document.querySelectorAll('.wk-hole')].findIndex((h) => h.querySelector(`.wk-mole[data-c="${idx}"]`)), q.right);
      await frameOf(page).locator('.wk-hole').nth(hole).focus();
      await page.keyboard.press('Enter');
      await waitPhase(page, 'right');
      assert.match(await frameOf(page).locator('#fb-text').innerText(), /\S/);
      await frameOf(page).locator('#btn-next').waitFor({ state: 'visible' });
      await frameOf(page).waitForFunction(() => !document.getElementById('btn-next').disabled);
      await page.keyboard.press('Enter'); // the focus moved to "next"
      await frameOf(page).waitForFunction(() => window.HL_GAME.state.phase === 'play' && window.HL_GAME.state.round === 1);
    });
  });
});

describe('moles that move', () => {
  it('a mole that has been up for a while dips and comes back in another hole; a tap on a hole that is empty does nothing — no judge, no penalty', async () => {
    await withPage({}, async (page) => {
      await signIn(page);
      await openGame(page);
      await start(page);
      const before = await positions(page);
      assert.equal(before.length, 4);
      const judgesBefore = await inGame(page, () => window.HL_GAME.events.filter((e) => e.type === 'judge').length);
      const empty = await inGame(page, () => [...document.querySelectorAll('.wk-hole')].findIndex((h) => h.dataset.empty === 'true'));
      await frameOf(page).locator('.wk-hole').nth(empty).click();
      assert.equal(await phase(page), 'play');
      assert.equal(await inGame(page, () => window.HL_GAME.events.filter((e) => e.type === 'judge').length), judgesBefore);
      await frameOf(page).waitForFunction((was) => JSON.stringify([...document.querySelectorAll('.wk-hole')].map((h, i) => (h.querySelector('.wk-mole') ? i : -1)).filter((i) => i >= 0)) !== was, JSON.stringify(before), { timeout: 15000 });
      assert.equal((await positions(page)).length, 4, 'still four moles');
      assert.equal(await phase(page), 'play');
      assert.equal((await mockDb(page)).run, null, 'nothing was recorded');
    });
  });

  it('reduced motion (or the button) stops the moles: they stay in their holes, and the button says so', async () => {
    await withPage({ reducedMotion: 'reduce' }, async (page) => {
      await signIn(page);
      await openGame(page);
      assert.equal(await frameOf(page).locator('#btn-still').getAttribute('aria-pressed'), 'true');
      await start(page);
      const before = await positions(page);
      await page.waitForTimeout(6500);
      assert.deepEqual(await positions(page), before);
      await frameOf(page).locator('#btn-still').click();
      assert.equal(await frameOf(page).locator('#btn-still').getAttribute('aria-pressed'), 'false');
    });
  });
});

describe('sound', () => {
  it('no AudioContext before the first tap; it runs after it; mute stops new sounds; a hidden tab suspends it and a visible one resumes it; the mute choice is remembered', async () => {
    await withPage({}, async (page) => {
      await signIn(page);
      await openGame(page);
      assert.deepEqual(await inGame(page, () => window.HL_GAME.audio.states()), [], 'nothing before a user action');
      await start(page);
      await frameOf(page).waitForFunction(() => window.HL_GAME.audio.states().join() === 'running');
      const sounds = () => inGame(page, () => window.HL_GAME.audio.oscillators);
      assert.ok((await sounds()) >= 1, 'the question pops');

      // a hidden tab: sound off; back: on
      await inGame(page, () => {
        Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
        Object.defineProperty(document, 'hidden', { value: true, configurable: true });
        document.dispatchEvent(new Event('visibilitychange'));
      });
      await frameOf(page).waitForFunction(() => window.HL_GAME.audio.states().join() === 'suspended');
      await inGame(page, () => {
        delete document.visibilityState;
        delete document.hidden;
        document.dispatchEvent(new Event('visibilitychange'));
      });
      await frameOf(page).waitForFunction(() => window.HL_GAME.audio.states().join() === 'running');

      // mute: the context is suspended and a right answer makes no new sound
      await frameOf(page).locator('#btn-sound').click();
      assert.equal(flat(await frameOf(page).locator('#sound-label').innerText()), '소리 꺼짐');
      await frameOf(page).waitForFunction(() => window.HL_GAME.audio.states().join() === 'suspended');
      const quiet = await sounds();
      await answer(page);
      await waitPhase(page, 'right');
      assert.equal(await sounds(), quiet);

      // remembered after a reload
      await page.reload();
      await page.waitForSelector('.pl-game iframe');
      await page.waitForFunction(() => document.querySelector('.pl-game iframe')?.contentWindow?.document.getElementById('sound-label')?.textContent === '소리 꺼짐', null, { timeout: 30000 });
    });
  });
});

describe('touch', () => {
  it('a real finger tap picks a mole; the page does not scroll or zoom (touch-action: manipulation, no overscroll)', async () => {
    await withPage({ touch: true, viewport: { width: 390, height: 844 } }, async (page) => {
      await signIn(page);
      await openGame(page);
      await start(page);
      const css = await inGame(page, () => ({ touch: getComputedStyle(document.documentElement).touchAction, over: getComputedStyle(document.documentElement).overscrollBehaviorY, select: getComputedStyle(document.body).userSelect }));
      assert.deepEqual(css, { touch: 'manipulation', over: 'none', select: 'none' });
      const scrollBefore = await page.evaluate(() => window.scrollY);
      const q = await question(page);
      const box = await mole(page, q.right).locator('.wk-sign').boundingBox();
      await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
      await waitPhase(page, 'right');
      assert.equal(await page.evaluate(() => window.scrollY), scrollBefore, 'the page did not scroll');
      assert.equal(await page.evaluate(() => window.visualViewport?.scale ?? 1), 1, 'no zoom');
      assert.equal((await calls(page, '/progress')).filter((c) => c.event === 'action').length, 1);
    });
  });
});

describe('trouble with the connection', () => {
  it('offline while the server is judging: the page and the game say so in Korean, nothing is lost, and the same tap is judged when the connection is back', async () => {
    await withPage({}, async (page) => {
      await signIn(page);
      await openGame(page);
      await start(page);
      await page.evaluate(() => (window.__hlFault = true));
      await answer(page);
      await page.locator('[data-pl="note"]').filter({ hasText: '연결이 불안정해요' }).waitFor({ timeout: 10000 });
      assert.equal(await phase(page), 'asking', 'the game waits for the verdict (input is locked)');
      await frameOf(page).locator('#note.is-on').waitFor({ timeout: 10000 });
      assert.match(await frameOf(page).locator('#note').innerText(), /연결|확인/);
      await page.evaluate(() => (window.__hlFault = false));
      await waitPhase(page, 'right', 30000);
      assert.equal((await mockDb(page)).run.done, 1);
      await page.locator('[data-pl="note"]').filter({ hasText: '연결이 불안정해요' }).waitFor({ state: 'hidden', timeout: 10000 });
    }, { ignoreErrors: true });
  });

  it('too many requests (429): the page says to wait, the game keeps waiting, then the tap is judged', async () => {
    await withPage({}, async (page) => {
      await signIn(page);
      await openGame(page);
      await start(page);
      await page.evaluate(() => (window.__hlRate = { n: 1, retryAfterSec: 1 }));
      await answer(page);
      await page.locator('[data-pl="note"]').filter({ hasText: '요청이 많아서 잠깐 쉬어 가요' }).waitFor({ timeout: 10000 });
      await waitPhase(page, 'right', 30000);
      assert.equal((await mockDb(page)).run.done, 1);
    }, { ignoreErrors: true });
  });
});

describe('reload and the way back', () => {
  it('a reload in the middle of a run says so, and the next start begins at question 1 on the server too', async () => {
    await withPage({}, async (page) => {
      await signIn(page);
      await openGame(page);
      await start(page);
      await answer(page);
      await waitPhase(page, 'right');
      assert.equal((await mockDb(page)).run.done, 1);
      await page.reload();
      await page.waitForSelector('.pl-game iframe');
      await page.getByText('지난번 도전이 중간에 끊겼어요').waitFor({ timeout: 15000 });
      await frameOf(page).waitForFunction(() => !document.getElementById('btn-start').disabled, null, { timeout: 15000 });
      await start(page);
      await frameOf(page).waitForFunction(() => window.HL_GAME.state.round === 0);
      assert.equal((await calls(page, '/restart')).length >= 1, true, 'the server run was reset by the start');
      assert.equal((await mockDb(page)).run.done, 0);
      await answer(page);
      await waitPhase(page, 'right');
      assert.equal((await mockDb(page)).run.done, 1);
    });
  });

  it('a game that cannot get its questions says so in Korean and the start button stays shut (no key on the server)', async () => {
    await withPage({ config: { mockGameKeys: {} } }, async (page) => {
      await signIn(page);
      await open(page, env, `/lab/?challenge=${ID}`);
      await page.waitForSelector('.pl-game iframe');
      await page.locator('[data-pl="note"]').filter({ hasText: /정답 키가 없어서|서버 설정이 끝나지 않아/ }).waitFor({ timeout: 15000 });
      assert.equal(await frameOf(page).locator('#btn-start').isDisabled(), true);
    }, { ignoreErrors: true });
  });
});

describe('a device that cannot do 3D', () => {
  it('without WebGL the game says so in Korean (no restart button, nothing to retry) and sends nothing to the server', async () => {
    await withPage({}, async (page, context) => {
      await context.addInitScript(() => {
        const original = HTMLCanvasElement.prototype.getContext;
        HTMLCanvasElement.prototype.getContext = function (type, ...rest) {
          return /webgl/i.test(String(type)) ? null : original.call(this, type, ...rest);
        };
      });
      await signIn(page);
      await open(page, env, `/lab/?challenge=${ID}`);
      await page.waitForSelector('.pl-game iframe');
      const frame = () => frameOf(page);
      await page.waitForFunction(() => document.querySelector('.pl-game iframe')?.contentDocument?.getElementById('card-fatal')?.hidden === false, null, { timeout: 30000 });
      assert.equal(flat(await frame().locator('#fatal-title').innerText()), '이 기기에서는 3D 게임을 켤 수 없어요');
      assert.match(await frame().locator('#fatal-text').innerText(), /하드웨어 가속[\s\S]*다른 챌린지는 챌린지 목록에서/);
      assert.equal(await frame().locator('#btn-reload').isHidden(), true);
      const events = await inGame(page, () => window.HL_GAME.events.map((e) => [e.type, e.code]));
      assert.deepEqual(events, [['error', 'webgl']], 'no ready, no start, no judge: only the error');
      await page.locator('[data-pl="note"]').filter({ hasText: '하드웨어 가속' }).waitFor();
      assert.deepEqual(
        (await reqLog(page)).list.filter((r) => /\/game\/attempt|\/progress|\/restart/.test(r.path)).map((r) => r.path),
        [],
        'nothing was asked of the server',
      );
      assert.equal((await mockDb(page)).run, null);
    }, { ignoreErrors: true });
  });

  it('a 3D library that cannot be loaded says so in Korean and offers a restart', async () => {
    await withPage({}, async (page, context) => {
      await context.route('**/labs/ch-copilot-quiz-whack/game/three-lib.js', (route) => route.fulfill({ status: 404, body: 'not found' }));
      await signIn(page);
      await open(page, env, `/lab/?challenge=${ID}`);
      await page.waitForSelector('.pl-game iframe');
      await page.waitForFunction(() => document.querySelector('.pl-game iframe')?.contentDocument?.getElementById('card-fatal')?.hidden === false, null, { timeout: 30000 });
      assert.match(await frameOf(page).locator('#fatal-text').innerText(), /게임 자료\(3D\)를 불러오지 못했어요/);
      assert.equal(await frameOf(page).locator('#btn-reload').isVisible(), true);
      assert.equal((await calls(page, '/game/attempt')).length, 0);
    }, { ignoreErrors: true });
  });

  it('a lost graphics context stops the game with a Korean card and a restart button', async () => {
    await withPage({}, async (page) => {
      await signIn(page);
      await openGame(page);
      await start(page);
      await inGame(page, () => window.HL_GAME.scene.canvas.dispatchEvent(new Event('webglcontextlost', { cancelable: true })));
      await frameOf(page).locator('#card-fatal').waitFor({ state: 'visible' });
      assert.match(await frameOf(page).locator('#fatal-text').innerText(), /그래픽 연결이 끊겼어요/);
      assert.equal(await frameOf(page).locator('#btn-reload').isVisible(), true);
    });
  });
});

describe('the 3D scene: quality steps and a restful canvas', () => {
  it('reports its quality, steps down to a lighter one on request and never draws more than the pixel ratio of the level allows', async () => {
    await withPage({}, async (page) => {
      await signIn(page);
      await openGame(page);
      await start(page);
      await page.waitForTimeout(2200);
      const first = await inGame(page, () => window.HL_GAME.state.gfx);
      assert.ok(['low', 'medium', 'high'].includes(first.level), JSON.stringify(first));
      assert.ok(first.frames > 10 && first.pixelRatio <= 2, JSON.stringify(first));
      await inGame(page, () => window.HL_GAME.scene.setLevel(0));
      await page.waitForTimeout(200);
      const low = await inGame(page, () => window.HL_GAME.state.gfx);
      assert.equal(low.level, 'low');
      assert.ok(low.pixelRatio <= 1, `the lightest level draws at most 1 pixel per CSS pixel (${low.pixelRatio})`);
      // still playable at the lightest level
      await answer(page);
      await waitPhase(page, 'right');
    });
  });

  it('with reduced motion nothing is drawn while nothing moves (and the moles snap into place)', async () => {
    await withPage({ reducedMotion: 'reduce' }, async (page) => {
      await signIn(page);
      await openGame(page);
      await start(page);
      await page.waitForTimeout(1800);
      assert.equal(await inGame(page, () => window.HL_GAME.state.gfx.motion), false);
      const before = await inGame(page, () => window.HL_GAME.state.gfx.frames);
      await page.waitForTimeout(1500);
      assert.equal(await inGame(page, () => window.HL_GAME.state.gfx.frames), before, 'no frames while everything stands still');
      // a tap still shows the answer without animation
      await answer(page);
      await waitPhase(page, 'right');
    });
  });

  it('a hidden tab draws nothing', async () => {
    await withPage({}, async (page) => {
      await signIn(page);
      await openGame(page);
      await start(page);
      await page.waitForTimeout(800);
      await inGame(page, () => {
        Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
        Object.defineProperty(document, 'hidden', { value: true, configurable: true });
        document.dispatchEvent(new Event('visibilitychange'));
      });
      await page.waitForTimeout(300);
      const frames = await inGame(page, () => window.HL_GAME.state.gfx.frames);
      await page.waitForTimeout(1000);
      assert.equal(await inGame(page, () => window.HL_GAME.state.gfx.frames), frames);
      await inGame(page, () => {
        delete document.visibilityState;
        delete document.hidden;
        document.dispatchEvent(new Event('visibilitychange'));
      });
      await frameOf(page).waitForFunction((n) => window.HL_GAME.state.gfx.frames > n, frames);
    });
  });
});

/* ───────── layout: nothing cut off, nothing overlapping, nothing sideways — every size, both themes, both orientations ───────── */
function auditWhack() {
  const issues = [];
  const vw = document.documentElement.clientWidth;
  const vh = window.innerHeight;
  const TOL = 1.5;
  const rect = (el) => el.getBoundingClientRect();
  const label = (el) => `${el.id ? `#${el.id}` : el.tagName.toLowerCase()}${el.classList.length ? `.${[...el.classList].join('.')}` : ''}("${el.textContent.trim().replace(/\s+/g, ' ').slice(0, 20)}")`;
  const shown = (el) => {
    for (let n = el; n && n !== document.documentElement; n = n.parentElement) {
      const cs = getComputedStyle(n);
      if (cs.display === 'none' || cs.visibility === 'hidden') return false;
    }
    const r = rect(el);
    return r.width > 0 && r.height > 0;
  };
  const scroller = (el) => {
    for (let n = el.parentElement; n && n !== document.documentElement; n = n.parentElement) {
      const cs = getComputedStyle(n);
      if (/(auto|scroll)/.test(cs.overflowY) && n.scrollHeight > n.clientHeight + 1) return n;
    }
    return null;
  };
  if (document.documentElement.scrollWidth > vw + 1) issues.push(`the page scrolls sideways (${document.documentElement.scrollWidth} > ${vw})`);
  const parts = [...document.querySelectorAll('.wk-hud, .wk-chip, .wk-tool, .wk-dots, .wk-question, .wk-qtag, .wk-qtext, .wk-timer, .wk-timer__bar, .wk-timer__num, .wk-hint, .wk-canvas, .wk-mole[data-state="up"] .wk-sign, .wk-card:not([hidden]), .wk-card:not([hidden]) :is(svg, .wk-badge, .wk-card__title, .wk-card__lead, .wk-explain, .wk-btn, .wk-rules li, .wk-review, .wk-card__note, .wk-over-scroll, .wk-miss, .wk-miss p, .wk-miss .picks span, .wk-miss .why)')].filter(shown);
  for (const el of parts) {
    const r = rect(el);
    if (r.left < -TOL || r.right > vw + TOL) issues.push(`${label(el)} sticks out sideways (${Math.round(r.left)}..${Math.round(r.right)} of ${vw})`);
    if (!scroller(el) && (r.top < -TOL || r.bottom > vh + TOL)) issues.push(`${label(el)} sticks out vertically (${Math.round(r.top)}..${Math.round(r.bottom)} of ${vh})`);
    if (el.matches('.wk-qtext, .wk-card__title, .wk-card__lead, .wk-explain, .wk-miss p, .wk-miss .picks span') && el.scrollWidth > el.clientWidth + 1) issues.push(`${label(el)} text is cut (${el.scrollWidth} > ${el.clientWidth})`);
  }
  // the field must be fully visible without scrolling the stage, and the 3D scene must really have been drawn
  const stage = document.getElementById('stage');
  if (stage && stage.scrollHeight > stage.clientHeight + 1 && shown(document.getElementById('field'))) issues.push(`the game area needs scrolling (${stage.scrollHeight} > ${stage.clientHeight})`);
  if (!(window.HL_GAME?.state?.gfx?.frames > 0)) issues.push('the 3D scene was not drawn');
  // every sign (a mole that is up) is inside the 3D area, whole (not cut off by the board's edge), and its text is not cut
  const field = rect(document.getElementById('fieldwrap'));
  for (const sign of document.querySelectorAll('.wk-mole[data-state="up"] .wk-sign')) {
    const s = rect(sign);
    if (s.left < field.left - TOL || s.right > field.right + TOL || s.top < field.top - TOL || s.bottom > field.bottom + TOL) issues.push(`${label(sign)} is outside the 3D area`);
    if (parseFloat(sign.closest('.wk-mole').style.getPropertyValue('--clip') || '0') > 1) issues.push(`${label(sign)} is cut off by the board (${sign.closest('.wk-mole').style.getPropertyValue('--clip')})`);
    const t = sign.querySelector('.wk-sign__t');
    if (t.scrollWidth > t.clientWidth + 1) issues.push(`${label(t)} sign text is cut sideways`);
    const tr = rect(t);
    if (tr.left < s.left - TOL || tr.right > s.right + TOL || tr.bottom > s.bottom + TOL) issues.push(`${label(t)} sign text sticks out of its sign`);
  }
  // the pieces of the top bar and the question card never overlap each other or the 3D area
  const q = (sel) => [...document.querySelectorAll(sel)].filter(shown);
  const modal = q('.wk-card--start, .wk-card--over, .wk-card--win, .wk-card--fatal').length > 0; // a card that dims the game: what is behind it is not for touching
  const overlaps = (list, what) => {
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        if (list[i].contains(list[j]) || list[j].contains(list[i])) continue;
        const a = rect(list[i]);
        const b = rect(list[j]);
        const w = Math.min(a.right, b.right) - Math.max(a.left, b.left);
        const h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
        if (w > 2 && h > 2) issues.push(`${what}: ${label(list[i])} overlaps ${label(list[j])} (${Math.round(w)}x${Math.round(h)})`);
      }
    }
  };
  overlaps(q('.wk-hud .wk-chip, .wk-hud .wk-tool, .wk-hud .wk-dots'), 'top bar');
  overlaps([...q('.wk-hud'), ...q('.wk-question'), ...q('.wk-fieldwrap'), ...q('.wk-hint')], 'game');
  overlaps(q('.wk-mole[data-state="up"] .wk-sign'), 'signs');
  overlaps([...q('.wk-card--feedback'), ...q('.wk-question'), ...q('.wk-hud')], 'explanation card'); // the explanation covers the ducked moles, never the question or the top bar
  // buttons are reachable: their centre is on the screen (or in a scrolling card) and nothing covers it
  for (const button of q(modal ? '.wk-card:not([hidden]) .wk-btn' : '.wk-card:not([hidden]) .wk-btn, .wk-tool')) {
    if (button.disabled && button.id !== 'btn-start') continue;
    const r = rect(button);
    const x = r.left + r.width / 2;
    const y = r.top + r.height / 2;
    if (x < 0 || y < 0 || x > vw || y > vh) {
      if (!scroller(button)) issues.push(`${label(button)} has its centre outside the screen`);
      continue;
    }
    const top = document.elementFromPoint(x, y);
    if (top && top !== button && !button.contains(top)) issues.push(`${label(button)} is covered by ${label(top)}`);
  }
  return [...new Set(issues)];
}

describe('the page around the game (header chips, bar, note, strip) — the shared page audit of tests/player/game-audit.mjs', () => {
  const PAGE_SIZES = [[1440, 900], [768, 1024], [412, 915], [390, 844], [360, 740], [320, 640]];
  /** Partial score on the page: `right` right taps, then a wrong one (a wrong answer ends the attempt; the best score keeps the rounds before it). */
  async function partialScore(page, right) {
    await start(page);
    for (let round = 0; round < right; round++) {
      await frameOf(page).waitForFunction((n) => window.HL_GAME.state.phase === 'play' && window.HL_GAME.state.round === n && performance.now() >= window.HL_GAME.state.armedAt, round);
      await answer(page);
      await waitPhase(page, 'right');
      await frameOf(page).locator('#btn-next').click();
    }
    await frameOf(page).waitForFunction((n) => window.HL_GAME.state.phase === 'play' && window.HL_GAME.state.round === n && performance.now() >= window.HL_GAME.state.armedAt, right);
    await answer(page, { wrong: true });
    await waitPhase(page, 'over');
    await frameOf(page).locator('#card-over').waitFor({ state: 'visible' });
  }
  const auditOf = async (page, label) => assert.deepEqual(await page.evaluate(auditPageLayout), [], `${label}: the page around the game`);

  for (const scheme of ['light', 'dark']) {
    it(`${scheme}: nothing around the game is cut off, outside the screen or overlapping — first look, partial score, full score and a 4-digit total, at ${PAGE_SIZES.map((s) => s.join('x')).join(' ')}`, async () => {
      for (const [width, height] of PAGE_SIZES) {
        await withPage({ scheme, viewport: { width, height }, touch: width < 800 }, async (page) => {
          await signIn(page);
          await openGame(page);
          await auditOf(page, `${width}x${height} first look`);
          await partialScore(page, 2);
          assert.equal(await page.locator('[data-pl="best"]').innerText(), '최고 점수 30점');
          await auditOf(page, `${width}x${height} partial score (best 30)`);
        });
        // a full score and a 4-digit total in the header (the chips come in steps on a phone)
        await withPage({ scheme, viewport: { width, height }, touch: width < 800 }, async (page) => {
          await signIn(page);
          await page.evaluate(async ([email, id]) => {
            const m = await import('/assets/js/shared/mock-api.js');
            await m.completeChallenge({ email, challengeId: id });
            for (const other of ['ch-first-prompt', 'ch-workspace-doc', 'ch-code-managed-app', 'ch-copilot-studio-agent', 'ch-cowork-name-contest', 'ch-agent-builder-onboarding', 'ch-copilot-home-briefing', 'ch-agent365-admin', 'ch-planner-workweek']) {
              try {
                await m.completeChallenge({ email, challengeId: other });
              } catch {}
            }
          }, [EMAIL, ID]);
          await openGame(page);
          assert.match(await page.locator('#topTitle').evaluate((el) => el.textContent.replace(/\s+/g, ' ')), /내 포인트 \d{4}점/, 'a 4-digit total');
          await auditOf(page, `${width}x${height} full score in the header`);
          assert.equal(await frameOf(page).locator('#streak').innerText().then(flat), '지금 0문제 연속 정답 · 내 최고 10문제');
        });
      }
    });
  }

  it('the offline note on top of the game fits a phone, and the game gets "내 최고" from the page after a reload (always sent with every attempt)', async () => {
    await withPage({ viewport: { width: 360, height: 740 }, touch: true }, async (page) => {
      await signIn(page);
      await openGame(page);
      await partialScore(page, 3);
      await openGame(page); // a reload: the best comes from the server through the page
      assert.equal(flat(await frameOf(page).locator('#streak').innerText()), '지금 0문제 연속 정답 · 내 최고 3문제');
      const attempt = await inGame(page, () => window.HL_GAME.state.attempt);
      assert.deepEqual(Object.keys(attempt).sort(), ['layout', 'order'], 'the game keeps its own copy of what it needs');
      await start(page);
      await page.evaluate(() => (window.__hlFault = true));
      await answer(page);
      await page.locator('[data-pl="note"]').filter({ hasText: '연결이 불안정해요' }).waitFor({ timeout: 10000 });
      await auditOf(page, 'offline note');
      await page.evaluate(() => (window.__hlFault = false));
      await waitPhase(page, 'right', 30000);
    }, { ignoreErrors: true });
  });
});

describe('layout', () => {
  const SIZES = [
    [320, 568], [360, 640], [360, 740], [390, 844], [412, 915], [768, 1024], [1440, 900],
    [844, 390], [740, 360], [667, 375],
  ];
  const GAME_URL = (query) => `/labs/${ID}/game/index.html${query}`;
  const CARDS = ['feedback', 'over', 'win', 'fatal'];

  for (const scheme of ['light', 'dark']) {
    it(`${scheme}: the title card, a question with its moles and every card fit from 320 px wide and 360 px high (portrait and landscape)`, async () => {
      const failures = [];
      for (const [width, height] of SIZES) {
        const context = await newContext(gl, { scheme, viewport: { width, height }, config: { mockGameKeys: { [ID]: KEY } } });
        if (STUB) await context.addInitScript(skipDraw);
        const page = await newPage(context);
        try {
          for (const state of ['title', 'play', ...CARDS]) {
            await page.goto(env.base + GAME_URL(state === 'title' ? '' : '?cover'), { waitUntil: 'domcontentloaded' });
            await page.waitForFunction(() => window.HL_GAME?.events.some((e) => e.type === 'ready'));
            await page.waitForFunction(() => window.HL_GAME.state.gfx?.frames > 0);
            if (state !== 'title') {
              await page.waitForFunction(() => [...document.querySelectorAll('.wk-mole')].length === 4 && [...document.querySelectorAll('.wk-mole')].every((m) => m.dataset.state === 'up'));
              await page.waitForTimeout(900); // the moles have finished rising
            }
            if (CARDS.includes(state)) {
              await page.evaluate((name) => window.HL_GAME.preview(name), state);
              await page.waitForTimeout(150);
            }
            if (state === 'play') {
              // the longest choices that exist, on the signs
              await page.evaluate(() => {
                const texts = ['Copilot Managed Runtime', '할 일 목록에 오르지 못한 일', '받는 사람이 볼 수 있는 문서', '코드 없이 에이전트를 만들어요'];
                document.querySelectorAll('.wk-sign__t').forEach((n, i) => {
                  n.textContent = texts[i % 4];
                  n.parentElement.classList.toggle('is-long', n.textContent.length > 10);
                });
                document.getElementById('q-text').textContent = '열려 있는 표를 읽고 새 시트와 차트까지 만들어 주는 것은 어디의 Copilot 인가요? 아주 긴 질문도 줄이 바뀌어야 해요.';
              });
            }
            const issues = await page.evaluate(auditWhack);
            for (const issue of issues) failures.push(`${width}x${height} ${scheme} ${state}: ${issue}`);
          }
        } finally {
          await context.close();
        }
      }
      assert.deepEqual(failures, [], `layout problems:\n${failures.join('\n')}`);
    });
  }
});

/* The game is played on a PC (mouse and keyboard): the new parts — the countdown bar (full, in its last seconds), the time-out card and the signs with the new, longer
   choices — are audited at the PC widths only. */
describe('layout on a PC: the countdown bar, the time-out card and the new choices', () => {
  const PC = [[1024, 768], [1280, 720], [1440, 900], [1920, 1080]];
  const longest = (list, n) => [...new Set(list)].sort((a, b) => b.length - a.length).slice(0, n);
  const CHOICES = longest(BANK.flatMap((q) => q.choices), 4); // the longest real choices, on the four signs
  const QUESTION = longest(BANK.map((q) => q.question), 1)[0];

  for (const scheme of ['light', 'dark']) {
    it(`${scheme}: the bar (full and in its last seconds) with the longest question, the longest real choices on the signs, and the time-out card fit at ${PC.map((s) => s.join('x')).join(' ')}`, async () => {
      const failures = [];
      for (const [width, height] of PC) {
        const context = await newContext(gl, { scheme, viewport: { width, height }, config: { mockGameKeys: { [ID]: KEY } } });
        if (STUB) await context.addInitScript(skipDraw);
        const page = await newPage(context);
        try {
          for (const state of ['bar', 'warn', 'timeout']) {
            await page.goto(`${env.base}/labs/${ID}/game/index.html?cover`, { waitUntil: 'domcontentloaded' });
            await page.waitForFunction(() => window.HL_GAME?.events.some((e) => e.type === 'ready'));
            await page.waitForFunction(() => window.HL_GAME.state.gfx?.frames > 0);
            await page.waitForFunction(() => [...document.querySelectorAll('.wk-mole')].length === 4 && [...document.querySelectorAll('.wk-mole')].every((m) => m.dataset.state === 'up'));
            await page.waitForTimeout(900);
            if (state === 'timeout') {
              await page.evaluate(() => window.HL_GAME.preview('timeout'));
              await page.waitForTimeout(150);
            } else {
              if (state === 'warn') await page.evaluate(() => window.HL_GAME.preview('timer'));
              await page.evaluate(([texts, question]) => {
                document.querySelectorAll('.wk-sign__t').forEach((n, i) => {
                  n.textContent = texts[i % 4];
                  n.parentElement.classList.toggle('is-long', n.textContent.length > 10);
                });
                document.getElementById('q-text').textContent = question;
              }, [CHOICES, QUESTION]);
            }
            const issues = await page.evaluate(auditWhack);
            for (const issue of issues) failures.push(`${width}x${height} ${scheme} ${state}: ${issue}`);
            if (state !== 'timeout') {
              const bar = await page.evaluate(() => {
                const t = document.getElementById('timer');
                const cs = (el) => getComputedStyle(el);
                return { visibility: cs(t).visibility, state: t.dataset.state, width: t.querySelector('.wk-timer__bar').getBoundingClientRect().width, num: document.getElementById('timer-sec').textContent, numColor: cs(t.querySelector('.wk-timer__num')).color, labelColor: cs(t.querySelector('.wk-timer__label')).color };
              });
              if (bar.visibility !== 'visible') failures.push(`${width}x${height} ${scheme} ${state}: the bar is hidden`);
              if (bar.width < 200) failures.push(`${width}x${height} ${scheme} ${state}: the bar is only ${Math.round(bar.width)} px wide`);
              if (state === 'warn' && (bar.state !== 'warn' || bar.num !== '2' || bar.numColor === bar.labelColor)) failures.push(`${width}x${height} ${scheme} warn: ${JSON.stringify(bar)}`);
              if (state === 'bar' && bar.num !== '10') failures.push(`${width}x${height} ${scheme} bar: shows ${bar.num} before the countdown starts`);
            }
          }
        } finally {
          await context.close();
        }
      }
      assert.deepEqual(failures, [], `layout problems:\n${failures.join('\n')}`);
    });
  }
});
