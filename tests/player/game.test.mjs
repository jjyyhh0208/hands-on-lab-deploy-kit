/*
 * Game challenge player (lab/?challenge=ch-copilot-quiz-surfer): the game iframe talks to the page with postMessage and the SERVER judges every round
 * (docs/game-challenge.md). Here the 3D game is replaced by tests/fixtures/game-stub.html (same HL_GAME contract) and the browser mock API judges with the
 * key the test hands it (window.HL_CONFIG.mockGameKeys — the answers are never part of the site), so the whole file runs in seconds: sign-in, the question
 * order from the server, 15 judged rounds → +150 once, a wrong answer (reset), already completed, too fast, a cut-off run, a skipped round (409), an expired
 * attempt, a rate limit, a network failure, a game without key, the solo refusal, the back link and the layout from phone to desktop in both themes.
 * The real 3D game against the real API is played by tests/player/game-real.e2e.mjs (`npm run test:game`), phones/touch/audio by game-device.e2e.mjs.
 */
import { readFileSync } from 'node:fs';
import { after, before, describe, it } from 'node:test';
import { assert, newContext, newPage, open, reqLog, startEnv } from './helpers.mjs';
import { auditPageLayout } from './game-audit.mjs';

const ID = 'ch-copilot-quiz-surfer';
const EMAIL = 'runner@example.com';
const STUB = readFileSync(new URL('../fixtures/game-stub.html', import.meta.url), 'utf8');
const KEY = JSON.parse(readFileSync(new URL('../../api/src/game-keys/ch-copilot-quiz-surfer.json', import.meta.url), 'utf8'));
const ROUNDS = 15;
const PER = 10; // points of one round (150 / 15)
const answerOf = (qid) => KEY.questions.find((q) => q.id === qid).answer;

let env;
before(async () => {
  env = await startEnv();
});
after(async () => env?.stop());

async function withPage(options, fn, { ignoreErrors = false, key = KEY } = {}) {
  const { config = {}, ...rest } = options;
  const context = await newContext(env, {
    viewport: { width: 1440, height: 900 },
    config: { mockChallengeMinSecondsPerAction: 0, ...(key ? { mockGameKeys: { [ID]: key } } : {}), ...config },
    ...rest,
  });
  await context.route(`**/labs/${ID}/game/index.html`, (route) => route.fulfill({ contentType: 'text/html; charset=utf-8', body: STUB }));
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
const waitReady = (page, count = 1) =>
  page.waitForFunction((n) => (document.querySelector('.pl-game iframe')?.contentWindow?.HL_GAME?.events.filter((e) => e.type === 'ready').length ?? 0) >= n, count);
/** The page handed the game a question order (the real game enables its start button then). */
const waitOrder = (page) => page.waitForFunction(() => Array.isArray(document.querySelector('.pl-game iframe')?.contentWindow?.HL_GAME?.pending), null, { timeout: 15000 });

async function openGame(page) {
  await open(page, env, `/lab/?challenge=${ID}`);
  await page.waitForSelector('.pl-game iframe');
  await waitReady(page);
  await waitOrder(page);
}

/** Starts the game's next run (the order the server gave) and returns that order. */
async function start(page, rounds = ROUNDS) {
  await waitOrder(page);
  return frameOf(page).evaluate((n) => {
    HL_GAME.start(n);
    return HL_GAME.order;
  }, rounds);
}
/** Answers round `round` of the running attempt the way a player would: the right lane (or `lane`), judged by the server; resolves with the page's reply. */
async function answer(page, round, { lane, wrong = false } = {}) {
  const order = await frameOf(page).evaluate(() => HL_GAME.order);
  const qid = order[round - 1];
  const target = lane ?? (wrong ? (answerOf(qid) + 1) % 4 : answerOf(qid));
  return frameOf(page).evaluate(([r, q, l]) => HL_GAME.judge(r, q, l), [round, qid, target]);
}
/** A whole run: start, `n` right answers, then the victory event when all of them were answered. */
async function play(page, n = ROUNDS) {
  await start(page);
  for (let round = 1; round <= n; round++) await answer(page, round);
  if (n === ROUNDS) await frameOf(page).evaluate((r) => HL_GAME.emit('victory', { rounds: r }), ROUNDS);
}

const mock = (page, email = EMAIL) =>
  page.evaluate(
    async ([e, id]) => {
      const m = await import('/assets/js/shared/mock-api.js');
      const db = m.dump();
      const uid = m.userIdFor(e);
      return { run: db.challengeProgress[uid]?.[id] ?? null, ledger: db.pointLedger[uid]?.[id] ?? null };
    },
    [email, ID],
  );

// the strip after a finished run: 'first' = a full score for the first time (kind "full"), 'repeat' = already at the full score (kind "max"); other kinds are the page's own
const KINDS = { first: 'full', repeat: 'max' };
const result = (page, kind) => page.locator(kind ? `[data-pl="result"][data-kind="${KINDS[kind] ?? kind}"]` : '[data-pl="result"]');
const saved = (page) => page.locator('[data-pl="saved"]');
const bestChip = (page) => page.locator('[data-pl="best"]');
/** What the page told the game about the attempt that just ended (the `best` of the verdict that ended it). */
const lastBest = (page) => frameOf(page).evaluate(() => HL_GAME.received.filter((m) => m.type === 'verdict' && m.best).at(-1)?.best ?? null);
const note = (page) => page.locator('[data-pl="note"]');
const calls = async (page, part) => (await reqLog(page)).list.filter((r) => r.path.includes(part));

describe('sign-in and the first look', () => {
  it('without a signed-in user the page goes to login/?next=<this url> and shows no game', async () => {
    await withPage({}, async (page) => {
      await open(page, env, `/lab/?challenge=${ID}`);
      await page.waitForURL(/\/login\/\?/);
      assert.equal(new URL(page.url()).searchParams.get('next'), `lab/?challenge=${ID}`);
      assert.equal(await page.locator('.pl-game').count(), 0);
    }, { ignoreErrors: true });
  });

  it('opens the game in an iframe (autoplay allowed) with the title, the 150 points, my points, the saved progress and the way back to the hub; the server hands over the order', async () => {
    await withPage({}, async (page) => {
      await signIn(page);
      await openGame(page);
      const top = await page.locator('#topTitle').innerText();
      assert.match(top, /Copilot 퀴즈 러너/);
      assert.match(top, /최대 150점/);
      assert.match(top, /내 포인트 0점/);
      assert.equal(await saved(page).innerText(), `저장된 진행 0 / ${ROUNDS} 문제`);
      assert.equal(await bestChip(page).innerText(), '아직 점수가 없어요');
      assert.equal(await page.locator('[data-pl="attempt"]').isHidden(), true, 'no attempt yet');
      assert.equal(await result(page).isHidden(), true);
      assert.match(await page.locator('.pl-game__frame').getAttribute('src'), new RegExp(`/labs/${ID}/game/index\\.html$`));
      assert.equal(await page.locator('.pl-game__frame').getAttribute('title'), 'Copilot 퀴즈 러너: 4개 선로에서 정답 고르기');
      assert.match(await page.locator('.pl-game__frame').getAttribute('allow'), /autoplay/);
      assert.match(await page.locator('.pl-game__back').getAttribute('href'), /\/challenges\/$/);
      assert.equal((await calls(page, '/restart')).length + (await calls(page, '/progress')).length, 0, 'opening the page sends no event');
      assert.equal((await calls(page, '/game/attempt')).length, 1, 'one question order was asked for');
      // the order is ids only: neither the answers nor the explanations travel to the game
      const received = await frameOf(page).evaluate(() => HL_GAME.received.filter((m) => m.type === 'attempt'));
      assert.deepEqual(Object.keys(received[0]).sort(), ['bestRounds', 'hl', 'order', 'type', 'v']);
      assert.equal(received[0].bestRounds, 0, 'no round right yet: bestRounds is 0, not missing');
      assert.deepEqual([...received[0].order].sort((a, b) => a - b), KEY.questions.map((q) => q.id));
    });
  });
});

describe('bestRounds in the attempt message (what the server knows of my best attempt)', () => {
  const attemptMessages = (page) => frameOf(page).evaluate(() => HL_GAME.received.filter((m) => m.type === 'attempt').map((m) => ({ bestRounds: m.bestRounds, order: m.order.length })));

  it('a partial score is sent as the number of rounds; a full score (also an old 150-point row without bestRounds) as all of them', async () => {
    for (const [seed, expected] of [[{ best: { [ID]: 9 } }, 9], [{ completed: [ID] }, ROUNDS], [{ best: { [ID]: 1 } }, 1]]) {
      await withPage({}, async (page) => {
        await signIn(page);
        await page.evaluate(
          async ([email, spec]) => {
            const m = await import('/assets/js/shared/mock-api.js');
            for (const [challengeId, rounds] of Object.entries(spec.best ?? {})) await m.setChallengeBest({ email, challengeId, rounds });
            for (const challengeId of spec.completed ?? []) await m.completeChallenge({ email, challengeId });
          },
          [EMAIL, seed],
        );
        await openGame(page);
        assert.deepEqual(await attemptMessages(page), [{ bestRounds: expected, order: ROUNDS }], JSON.stringify(seed));
        assert.equal(await frameOf(page).evaluate(() => HL_GAME.bestRounds), expected, 'the game got the same number');
      });
    }
  });

  it('right after a reload the number is the server\'s best of the attempts before; it is an integer from 0 to the number of rounds', async () => {
    await withPage({}, async (page) => {
      await signIn(page);
      await openGame(page);
      await start(page);
      for (let round = 1; round <= 3; round++) await answer(page, round);
      await answer(page, 4, { wrong: true });
      await page.reload();
      await page.waitForSelector('.pl-game iframe');
      await waitReady(page);
      await waitOrder(page);
      const [message] = await attemptMessages(page);
      assert.deepEqual(message, { bestRounds: 3, order: ROUNDS });
      assert.ok(Number.isInteger(message.bestRounds) && message.bestRounds >= 0 && message.bestRounds <= ROUNDS);
    });
  });

  it('every attempt message has it (the next play-through fetched during a run too); it is the best at the moment of sending, never more than the server holds', async () => {
    await withPage({}, async (page) => {
      await signIn(page);
      await openGame(page);
      await start(page);
      for (let round = 1; round <= 2; round++) await answer(page, round);
      await answer(page, 3, { wrong: true });
      const messages = await attemptMessages(page);
      assert.equal(messages.length, 2, 'one at the page load, one fetched when the run started');
      assert.deepEqual(messages.map((m) => m.bestRounds), [0, 0]);
      const server = (await mock(page)).ledger;
      for (const m of messages) assert.ok(m.bestRounds <= server.bestRounds);
    });
  });
});

describe('a full run', () => {
  it(`${ROUNDS} right answers are ${ROUNDS} serial judged events; every right round raises the best score, the strip shows the full score, the header follows`, async () => {
    await withPage({}, async (page) => {
      await signIn(page);
      await openGame(page);
      await start(page);
      for (let round = 1; round <= ROUNDS; round++) {
        const verdict = await answer(page, round);
        assert.equal(verdict.correct, true);
        assert.equal(verdict.answer, answerOf((await frameOf(page).evaluate(() => HL_GAME.order))[round - 1]));
        assert.equal(typeof verdict.explanation, 'string');
        assert.equal(await bestChip(page).innerText(), `최고 점수 ${round * PER}점`, `after round ${round}`);
        assert.equal(verdict.best == null, round < ROUNDS, 'only the verdict that ends the attempt tells what it meant for the best score');
      }
      assert.deepEqual(await lastBest(page), { kind: 'full', text: '만점이에요! 최고 점수 150점 달성 (+150점)' });
      await frameOf(page).evaluate((r) => HL_GAME.emit('victory', { rounds: r }), ROUNDS);

      const strip = result(page, 'first');
      await strip.waitFor();
      assert.match(await strip.locator('[data-pl="award-points"]').innerText(), /\+150/);
      assert.equal(await strip.locator('[data-pl="best-points"]').innerText(), '150');
      assert.equal(await strip.locator('[data-pl="total-points"]').innerText(), '150');
      assert.match(await strip.innerText(), /챌린지 완료 · 만점/);
      assert.match(await strip.locator('[data-act="challenge-hub"]').getAttribute('href'), /\/challenges\/$/);
      assert.equal(await saved(page).innerText(), `저장된 진행 ${ROUNDS} / ${ROUNDS} 문제`);
      await page.waitForFunction(() => /만점 150점/.test(document.querySelector('#topTitle')?.textContent ?? '') && /내 포인트 150점/.test(document.querySelector('#topTitle')?.textContent ?? ''));

      const { run, ledger } = await mock(page);
      assert.equal(run.done, ROUNDS);
      assert.equal(run.misses, 0);
      assert.equal(ledger.points, 150);
      const log = await reqLog(page);
      const progress = await calls(page, '/progress');
      assert.equal(progress.length, ROUNDS);
      assert.ok(progress.every((r) => r.status === 200 && r.event === 'action'), 'every round was accepted in order (a parallel send would be refused with 409)');
      assert.equal((await calls(page, '/restart')).length, 0, 'a clean run needs no reset');
      assert.ok(log.max <= 2, `at most one judged round plus the next question order at a time (max in flight ${log.max})`);
    });
  });

  it('a wrong answer: the game gets the right answer + the explanation + what it meant for the best score; the rounds before it stay as the best score; the next attempt adds only the difference', async () => {
    await withPage({}, async (page) => {
      await signIn(page);
      await openGame(page);
      const first = await start(page);
      await answer(page, 1);
      await answer(page, 2);
      const verdict = await answer(page, 3, { wrong: true });
      assert.equal(verdict.correct, false);
      assert.equal(verdict.answer, answerOf(first[2]));
      assert.equal(verdict.explanation, KEY.questions.find((q) => q.id === first[2]).explanation);
      assert.deepEqual(verdict.best, { kind: 'improved', text: '최고 점수가 올랐어요 · 0점 → 20점 (+20점)' });
      let { run, ledger } = await mock(page);
      assert.deepEqual([run.done, run.misses], [0, 1]);
      assert.deepEqual([ledger.points, ledger.bestRounds], [20, 2]);
      assert.equal(await saved(page).innerText(), `저장된 진행 0 / ${ROUNDS} 문제`);
      assert.equal(await bestChip(page).innerText(), '최고 점수 20점');
      assert.match(await page.locator('#topTitle').innerText(), /최대 150점 · 최고 20점/);
      assert.match(await page.locator('#topTitle').innerText(), /내 포인트 20점/);
      assert.equal(await result(page).isHidden(), true, 'the game shows its own game-over screen (with the best-score line); the strip is for a finished run');

      await play(page); // second attempt with a new order from the server
      const strip = result(page, 'first');
      await strip.waitFor();
      assert.match(await strip.locator('[data-pl="award-points"]').innerText(), /\+130/, 'only the difference to the best so far');
      assert.equal(await page.locator('[data-pl="attempt"]').innerText(), '2번째 도전');
      ({ run, ledger } = await mock(page));
      assert.equal(run.done, ROUNDS);
      assert.equal(run.misses, 1, 'the miss of the first attempt stays on the record');
      assert.equal(ledger.points, 150);
      assert.equal((await calls(page, '/restart')).length, 0, 'a wrong answer already reset the run on the server');
      assert.equal((await calls(page, '/game/attempt')).length, 3, 'order at the page load, then one after each start');
    });
  });

  it('every run has its own order drawn by the server: the retry after a wrong answer, the run after a full score and the one after "다시 도전하기" never repeat the order before', async () => {
    await withPage({}, async (page) => {
      await signIn(page);
      await openGame(page);
      const ids = KEY.questions.map((q) => q.id);
      const orders = [await start(page)];
      await answer(page, 1);
      await answer(page, 2, { wrong: true });
      orders.push(await start(page)); // the retry after a wrong answer
      for (let round = 1; round <= ROUNDS; round++) await answer(page, round);
      await frameOf(page).evaluate((r) => HL_GAME.emit('victory', { rounds: r }), ROUNDS);
      await result(page, 'first').waitFor();
      orders.push(await start(page)); // the game's own "다시 달리기" after a full score
      await answer(page, 1);
      await frameOf(page).evaluate(() => (window.__old = true));
      await page.evaluate(() => document.querySelector('.pl-game iframe').contentWindow.location.reload());
      await page.waitForFunction(() => {
        const w = document.querySelector('.pl-game iframe').contentWindow;
        return !w.__old && w.HL_GAME?.events.some((e) => e.type === 'ready');
      });
      await waitOrder(page);
      orders.push(await start(page)); // a reloaded game page
      for (const order of orders) assert.deepEqual([...order].sort((a, b) => a - b), ids, 'every run asks all questions once');
      assert.equal(new Set(orders.map((order) => order.join())).size, orders.length, `four runs, four different orders: ${orders.map((order) => order.join(',')).join(' | ')}`);
      assert.equal(new Set(orders.map((order) => order.slice(0, 5).sort((a, b) => a - b).join())).size > 1, true, 'the first five questions are not always the same set');
    });
  });

  it('best score over several attempts: a worse or equal one says "stays", a better one raises it by the difference, a full score stays when it is played again', async () => {
    await withPage({}, async (page) => {
      await signIn(page);
      await openGame(page);
      const attempt = async (right) => {
        await start(page);
        for (let round = 1; round <= right; round++) await answer(page, round);
        if (right < ROUNDS) return (await answer(page, right + 1, { wrong: true })).best;
        await frameOf(page).evaluate((r) => HL_GAME.emit('victory', { rounds: r }), ROUNDS);
        return lastBest(page);
      };
      assert.equal((await attempt(3)).kind, 'improved');
      assert.deepEqual(await attempt(2), { kind: 'same', text: `이번 2/${ROUNDS}문제 · 최고 점수 30점은 그대로예요 · 더 높이면 올라가요` });
      assert.equal(await bestChip(page).innerText(), '최고 점수 30점');
      assert.deepEqual(await attempt(0), { kind: 'same', text: `이번 0/${ROUNDS}문제 · 최고 점수 30점은 그대로예요 · 더 높이면 올라가요` });
      assert.deepEqual(await attempt(5), { kind: 'improved', text: '최고 점수가 올랐어요 · 30점 → 50점 (+20점)' });
      assert.match(await page.locator('#topTitle').innerText(), /최대 150점 · 최고 50점/);
      assert.deepEqual([(await mock(page)).ledger.points, (await mock(page)).ledger.partial], [50, true]);
      assert.deepEqual(await attempt(ROUNDS), { kind: 'full', text: '만점이에요! 최고 점수 150점 달성 (+100점)' });
      await result(page, 'full').waitFor();
      assert.deepEqual(await attempt(4), { kind: 'max', text: '최고 점수 150점 달성 · 다시 해도 점수는 줄지 않아요' });
      assert.equal(await bestChip(page).innerText(), '최고 점수 150점');
      assert.equal((await mock(page)).ledger.points, 150);
    });
  });

  it('the page cannot get points without answers: plain actions, misses and hints are refused for a game challenge; an all-wrong run never passes round 1', async () => {
    await withPage({}, async (page) => {
      await signIn(page);
      await openGame(page);
      const refused = await page.evaluate(async (id) => {
        const { api } = await import('/assets/js/shared/api-client.js');
        const out = [];
        for (const event of ['action', 'miss', 'hint']) {
          try {
            await api.challenges.progress(id, { stepId: '1-1-01', actionIndex: 0, event });
            out.push('accepted');
          } catch (error) {
            out.push(error.code);
          }
        }
        return out;
      }, ID);
      assert.deepEqual(refused, ['judge_required', 'judge_required', 'judge_required']);
      for (let attempt = 0; attempt < 3; attempt++) {
        await start(page);
        assert.equal((await answer(page, 1, { wrong: true })).correct, false);
      }
      const { run, ledger } = await mock(page);
      assert.deepEqual([run.done, run.misses, ledger], [0, 3, null]);
    });
  });

  it('after a full score, "다시 도전하기" reloads the game; a repeat run keeps the full score and says so (no "no points" warning)', async () => {
    await withPage({}, async (page) => {
      await signIn(page);
      await openGame(page);
      await play(page);
      await result(page, 'first').waitFor();
      await frameOf(page).evaluate(() => (window.__old = true));
      await result(page).locator('[data-pl="again"]').click();
      await page.waitForFunction(() => {
        const w = document.querySelector('.pl-game iframe').contentWindow;
        return !w.__old && w.HL_GAME?.events.some((e) => e.type === 'ready'); // a new page of the game, not the old one
      });
      await page.waitForFunction(() => document.querySelector('[data-pl="result"]')?.hidden === true);

      await play(page);
      const strip = result(page, 'repeat');
      await strip.waitFor();
      assert.match(await strip.innerText(), /최고 점수 150점 달성 · 다시 해도 점수는 줄지 않아요/);
      assert.doesNotMatch(await strip.innerText(), /포인트는 없어요|포인트는 한 번만|이미 완료한 챌린지/);
      assert.equal(await strip.locator('[data-pl="award-points"]').count(), 0, 'nothing was added');
      assert.equal(await strip.locator('[data-pl="total-points"]').innerText(), '150');
      assert.equal((await mock(page)).ledger.points, 150);
      assert.equal((await calls(page, '/restart')).length, 1, 'the finished run was reset before the second run');
    });
  });

  it('finishing faster than the game allows (floor from the manifest) is not credited beyond round 1 and says "too fast"', async () => {
    await withPage({ config: { mockChallengeMinSecondsPerAction: 0.8 } }, async (page) => {
      await signIn(page);
      await openGame(page);
      await play(page);
      const strip = result(page, 'tooFast');
      await strip.waitFor();
      assert.match(await strip.innerText(), /너무 빨라서/);
      assert.equal((await mock(page)).ledger.points, PER, 'round 1 has no gap before it: the only round credited');
      assert.match(await page.locator('#topTitle').innerText(), new RegExp(`내 포인트 ${PER}점`));
      assert.equal(await strip.locator('[data-pl="again"]').count(), 1, 'it can be tried again');
    });
  });
});

describe('trouble', () => {
  it('a run that was cut off is reset by the next start and the page says so', async () => {
    await withPage({}, async (page) => {
      await signIn(page);
      await openGame(page);
      await start(page);
      for (let round = 1; round <= 4; round++) await answer(page, round);
      await page.waitForFunction((text) => document.querySelector('[data-pl="saved"]')?.textContent === text, `저장된 진행 4 / ${ROUNDS} 문제`);

      await page.reload(); // an answer-less new page: the old attempt belongs to the old page
      await page.waitForSelector('.pl-game iframe');
      await waitReady(page);
      assert.equal(await saved(page).innerText(), `저장된 진행 4 / ${ROUNDS} 문제`);
      await page.getByText('지난번 도전이 중간에 끊겼어요').waitFor();

      await play(page);
      await result(page, 'first').waitFor();
      assert.equal((await mock(page)).run.done, ROUNDS);
      assert.equal((await calls(page, '/restart')).length, 1);
    });
  });

  it('a round that skips ahead (409) cannot be recorded: the page says so, the game gets an error, the result is "not saved", the next start works', async () => {
    await withPage({}, async (page) => {
      await signIn(page);
      await openGame(page);
      await start(page);
      const reply = await answer(page, 3);
      assert.equal(reply.error.code, 'desync');
      await page.getByText('서버 기록과 맞지 않아서').waitFor();
      await frameOf(page).evaluate((r) => HL_GAME.emit('victory', { rounds: r }), ROUNDS);
      await result(page, 'unsaved').waitFor();
      assert.equal((await mock(page)).ledger, null);

      await play(page);
      await result(page, 'first').waitFor();
      assert.equal(await note(page).isHidden(), true);
      assert.equal((await mock(page)).ledger.points, 150);
    });
  });

  it('an old question order (older than a day) is refused: the game gets an error and the page asks to start again; the next start has a fresh order', async () => {
    await withPage({}, async (page) => {
      await signIn(page);
      await openGame(page);
      await start(page);
      await page.evaluate(() => {
        const now = Date.now;
        Date.now = () => now() + 25 * 3600 * 1000;
      });
      const reply = await answer(page, 1);
      assert.equal(reply.error.code, 'attempt');
      await page.getByText('문제 정보가 만료됐어요').waitFor();
      await play(page);
      await result(page, 'first').waitFor();
    });
  });

  it('a 429 waits and re-sends the same answer; the game is told to wait; nothing is lost or doubled', async () => {
    await withPage({}, async (page) => {
      await signIn(page);
      await openGame(page);
      await start(page);
      await page.evaluate(() => (window.__hlRate = { n: 1, retryAfterSec: 1 }));
      const verdict = await answer(page, 1);
      assert.equal(verdict.correct, true);
      assert.ok((await frameOf(page).evaluate(() => HL_GAME.waits)).some((m) => /잠깐 쉬어 가요/.test(m)), 'the game was told why it waits');
      for (let round = 2; round <= ROUNDS; round++) await answer(page, round);
      await frameOf(page).evaluate((r) => HL_GAME.emit('victory', { rounds: r }), ROUNDS);
      await result(page, 'first').waitFor({ timeout: 15000 });
      assert.equal((await mock(page)).run.done, ROUNDS);
      assert.equal((await calls(page, '/progress')).filter((r) => r.status === 200).length, ROUNDS);
    });
  });

  it('a lost connection while answering: the answer waits for the network (the game is told why), then is judged once', async () => {
    await withPage({}, async (page) => {
      await signIn(page);
      await openGame(page);
      await start(page);
      await waitOrder(page); // the next order is already there
      await page.evaluate(() => (window.__hlFault = true));
      const pending = answer(page, 1);
      await page.getByText('연결이 불안정해요').first().waitFor();
      assert.match((await frameOf(page).evaluate(() => HL_GAME.waits)).join(' '), /연결이 불안정해요/);
      assert.equal((await mock(page)).run, null, 'nothing reached the server yet');
      await page.evaluate(() => (window.__hlFault = false));
      const verdict = await pending;
      assert.equal(verdict.correct, true);
      assert.equal((await calls(page, '/progress')).filter((r) => r.status === 200).length, 1, 'judged once');
      assert.equal((await mock(page)).run.done, 1);
      await page.waitForFunction(() => document.querySelector('[data-pl="note"]').hidden, null, { timeout: 15000 });
    });
  });

  it('a lost connection while asking for the questions: the game is told in Korean and gets them when the network is back', async () => {
    await withPage({}, async (page) => {
      await signIn(page);
      await openGame(page);
      await page.evaluate(() => (window.__hlFault = true));
      await start(page); // uses the order it has; the order of the NEXT run cannot be fetched now
      await page.waitForFunction(() => document.querySelector('.pl-game iframe').contentWindow.HL_GAME.attemptErrors.length > 0);
      assert.match((await frameOf(page).evaluate(() => HL_GAME.attemptErrors))[0], /연결이 불안정해서 문제를 받지 못했어요/);
      assert.equal(await frameOf(page).evaluate(() => HL_GAME.pending), null);
      await page.evaluate(() => (window.__hlFault = false));
      await waitOrder(page);
      assert.deepEqual(await frameOf(page).evaluate(() => HL_GAME.attemptErrors), [], 'the warning is cleared by the order');
      await page.waitForFunction(() => document.querySelector('[data-pl="note"]').hidden, null, { timeout: 15000 });
    });
  });

  it('a game whose number of questions differs from the challenge cannot be recorded: the page says so and the game gets an error', async () => {
    await withPage({}, async (page) => {
      await signIn(page);
      await openGame(page);
      await start(page, 12);
      await page.getByText(`문제 수(12개)와 챌린지 설정(${ROUNDS}개)이 달라서`).waitFor();
      const reply = await answer(page, 1);
      assert.equal(reply.error.code, 'desync');
      await frameOf(page).evaluate(() => HL_GAME.emit('victory', { rounds: 12 }));
      await result(page, 'unsaved').waitFor();
      assert.equal((await calls(page, '/progress')).length, 0);
      await play(page); // a correct start clears the note and records normally
      await result(page, 'first').waitFor();
      assert.equal(await note(page).isHidden(), true);
    });
  });

  it('a server without the answer key for this game: the game is told, the page explains, nothing can be played for points', async () => {
    await withPage({}, async (page) => {
      await signIn(page);
      await open(page, env, `/lab/?challenge=${ID}`);
      await page.waitForSelector('.pl-game iframe');
      await waitReady(page);
      await page.waitForFunction(() => document.querySelector('.pl-game iframe').contentWindow.HL_GAME.attemptErrors.length > 0);
      assert.match(await note(page).innerText(), /서버 설정이 끝나지 않아|정답 키/);
      assert.equal(await frameOf(page).evaluate(() => HL_GAME.pending), null);
      assert.equal((await calls(page, '/progress')).length, 0);
    }, { ignoreErrors: true, key: null });
  });

  it('messages that do not come from the game frame are ignored', async () => {
    await withPage({}, async (page) => {
      await signIn(page);
      await openGame(page);
      await page.evaluate(() => {
        window.postMessage({ hl: 'game', v: 2, type: 'start', rounds: 10 }, location.origin);
        window.postMessage({ hl: 'game', v: 2, type: 'judge', req: 1, round: 1, qid: 1, lane: 0 }, location.origin);
      });
      await page.waitForTimeout(300);
      assert.equal((await calls(page, '/progress')).length, 0);
      assert.equal(await page.locator('[data-pl="attempt"]').isHidden(), true);
    });
  });

  it('as a solo/class lab address the game explains where to start instead of breaking', async () => {
    await withPage({}, async (page) => {
      await open(page, env, `/lab/?lab=${ID}`);
      await page.locator('.pl-error').waitFor();
      assert.match(await page.locator('.pl-error').innerText(), /게임 챌린지는 챌린지 목록에서 시작해요/);
      assert.equal(await page.locator('.pl-error a[href$="/challenges/"]').count(), 1);
    });
  });

  it('the back link goes to the hub; coming back from the history reloads the page (no stale game)', async () => {
    await withPage({}, async (page) => {
      await signIn(page);
      await openGame(page);
      await page.locator('.pl-game__back').click();
      await page.waitForURL(/\/challenges\/$/);
      await page.goBack();
      await page.waitForSelector('.pl-game iframe');
      await waitReady(page);
      await waitOrder(page);
      assert.equal(await saved(page).innerText(), `저장된 진행 0 / ${ROUNDS} 문제`);
    });
  });
});

describe('layout', () => {
  const SIZES = [
    [1440, 900],
    [768, 1024],
    [412, 915],
    [390, 844],
    [360, 740],
    [320, 640],
    [844, 390], // phone held sideways
    [667, 375],
  ];
  // other challenges that are done: the total in the header is then 4 digits ("내 포인트 1350점")
  const OTHERS = ['ch-workspace-doc', 'ch-code-managed-app', 'ch-automation-daily', 'ch-copilot-studio-agent', 'ch-copilot-excel-shortlist', 'ch-cowork-name-contest', 'ch-agent-builder-onboarding', 'ch-copilot-home-briefing', 'ch-agent365-admin'];
  const seedOthers = (page) =>
    page.evaluate(
      async ([email, ids]) => {
        const m = await import('/assets/js/shared/mock-api.js');
        for (const challengeId of ids) await m.completeChallenge({ email, challengeId });
      },
      [EMAIL, OTHERS],
    );
  /** Everything a learner sees around the game in this state, checked at this size: nothing cut off, outside the screen or overlapping — the header chips included. */
  const checkPage = async (page, what, width, height, scheme) => {
    const m = await page.evaluate(() => {
      const root = document.documentElement;
      const stage = document.querySelector('[data-pl="stage"]').getBoundingClientRect();
      const widest = [...document.querySelectorAll('.pl-game *')].reduce((max, el) => Math.max(max, el.getBoundingClientRect().right), 0);
      return { overflow: root.scrollWidth - root.clientWidth, stageW: stage.width, stageH: stage.height, widest, vw: root.clientWidth };
    });
    const label = `${what} @${width}x${height} ${scheme}`;
    assert.ok(m.overflow <= 0, `${label}: page is ${m.overflow}px too wide`);
    assert.ok(m.widest <= m.vw + 1, `${label}: something reaches ${m.widest} > ${m.vw}`);
    assert.ok(m.stageW >= Math.min(300, width - 40), `${label}: the game area is ${m.stageW}px wide`);
    assert.ok(m.stageH >= Math.min(260, height - 120), `${label}: the game area is only ${m.stageH}px high`);
    assert.deepEqual(await page.evaluate(auditPageLayout), [], `${label}: the page around the game (header chips, bar, note, strip)`);
  };
  for (const scheme of ['light', 'dark']) {
    for (const big of [false, true]) {
      it(`${big ? 'with a 4-digit total in the header: ' : ''}no horizontal overflow, nothing cut off and a usable game area at ${SIZES.map((s) => s.join('x')).join(' ')} in the ${scheme} theme: first look, partial score, wrong answer, note and every result strip`, async () => {
        for (const [width, height] of SIZES) {
          await withPage({ scheme, viewport: { width, height }, touch: width < 800 }, async (page) => {
            await signIn(page);
            if (big) await seedOthers(page);
            await openGame(page);
            const check = (what) => checkPage(page, what, width, height, scheme);
            await check('first look');
            await start(page);
            for (let round = 1; round <= 3; round++) await answer(page, round);
            await check('partial score');
            await answer(page, 4, { wrong: true });
            await check('after a wrong answer');
            await start(page);
            for (let round = 1; round <= 3; round++) await answer(page, round);
            await answer(page, 6); // a round the server cannot accept yet (it expects round 4) → 409 → the note
            await note(page).waitFor();
            await check('note');
            await frameOf(page).evaluate((r) => HL_GAME.emit('victory', { rounds: r }), ROUNDS);
            await result(page, 'unsaved').waitFor();
            await check('not saved');
            await play(page);
            await result(page, 'first').waitFor();
            await check('first completion');
            await play(page);
            await result(page, 'repeat').waitFor();
            await check('full score played again');
          });
        }
      });
    }
  }

  it('the header chips come in steps: the full words where there is room, shorter ones on a phone — and the full words stay for screen readers', async () => {
    const steps = {};
    for (const [width, height] of [[1440, 900], [412, 915], [360, 740], [320, 640]]) {
      await withPage({ viewport: { width, height }, config: {} }, async (page) => {
        await signIn(page);
        await seedOthers(page);
        await page.evaluate(async ([email, id]) => (await import('/assets/js/shared/mock-api.js')).completeChallenge({ email, challengeId: id }), [EMAIL, ID]);
        await openGame(page);
        const header = page.locator('#topTitle');
        steps[width] = await header.evaluate((el) => [...el.querySelectorAll('.hl-chip')].map((chip) => chip.querySelector('.pl-chip__text').textContent.replace(/\s+/g, ' ').trim()).join(' | '));
        // the words a screen reader gets are the full ones in every step
        const spoken = await header.evaluate((el) => el.textContent.replace(/\s+/g, ' '));
        assert.match(spoken, /만점 150점/, `@${width}`);
        assert.match(spoken, /내 포인트 1350점/, `@${width}`);
        assert.equal((await page.locator('[data-pl="my-points"]').first().textContent()).trim(), '1350', `@${width}: the number is findable in every step`);
        assert.equal(await header.locator('.hl-chip--violet').getAttribute('title'), '내 포인트 1350점');
      });
    }
    assert.equal(steps[1440], '만점 150점 | 내 포인트 1350점');
    assert.equal(steps[412], '만점 | 내 포인트 1350점', 'a phone: the status gets short, the points keep their words');
    assert.equal(steps[360], '만점 | 1350점', 'a narrower phone: the points get an icon instead of the words');
    assert.equal(steps[320], '1350점', 'the narrowest phone: only the points (the full score is also in the bar above the game)');
  });

  it('control: the audit does see the old header (full words squeezed into a phone strip) as cut off', async () => {
    await withPage({ viewport: { width: 390, height: 844 }, touch: true }, async (page) => {
      await signIn(page);
      await openGame(page);
      assert.deepEqual(await page.evaluate(auditPageLayout), []);
      // what the header was before the steps: both chips with their full words, nothing shortened
      await page.evaluate(() => {
        document.querySelector('#topTitle').innerHTML =
          '<span class="hl-chip hl-chip--green"><span class="pl-chip__text">만점 150점</span></span><span class="hl-chip hl-chip--violet" title="내 포인트 1350점"><span class="pl-chip__text">내 포인트 <span class="hl-nums" data-pl="my-points">1350</span>점</span></span>';
      });
      const issues = await page.evaluate(auditPageLayout);
      assert.ok(issues.some((issue) => /text is cut/.test(issue)), `the cut-off chips are reported: ${JSON.stringify(issues)}`);
    });
  });

  it('the too-fast strip and its note fit the same way on a phone', async () => {
    for (const [width, height] of [[390, 844], [320, 640]]) {
      await withPage({ viewport: { width, height }, touch: true, config: { mockChallengeMinSecondsPerAction: 0.8 } }, async (page) => {
        await signIn(page);
        await openGame(page);
        await play(page);
        await result(page, 'tooFast').waitFor();
        await checkPage(page, 'too fast', width, height, 'light');
      });
    }
  });
});
