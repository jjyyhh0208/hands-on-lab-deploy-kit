/*
 * Time limit per round in the game challenge player (manifest `game.maxSecondsPerRound`, docs/game-challenge.md "라운드 시간 제한"). The 3D game is replaced by
 * tests/fixtures/game-stub.html and the browser mock API judges with the key the test hands it, exactly as in game.test.mjs; the lab is the surfer's with the limit
 * switched on in the manifest (the routes below add it) — and untouched for the "no limit" control. What this checks is the page's part: the `round` message starts
 * the server's clock (POST …/game/round), the judged request carries the ticket, "no choice in time" is a wrong answer and not an error, a late request comes back as
 * `timeout`, and a game without the setting never asks for a ticket.
 */
import { readFileSync } from 'node:fs';
import { after, before, describe, it } from 'node:test';
import { assert, newContext, newPage, open, reqLog, startEnv } from './helpers.mjs';

const ID = 'ch-copilot-quiz-surfer';
const EMAIL = 'timer@example.com';
const STUB = readFileSync(new URL('../fixtures/game-stub.html', import.meta.url), 'utf8');
const KEY = JSON.parse(readFileSync(new URL('../../api/src/game-keys/ch-copilot-quiz-surfer.json', import.meta.url), 'utf8'));
const ROUNDS = 15;
const MAX = 10;
const answerOf = (qid) => KEY.questions.find((q) => q.id === qid).answer;
const explanationOf = (qid) => KEY.questions.find((q) => q.id === qid).explanation;

let env;
before(async () => {
  env = await startEnv();
});
after(async () => env?.stop());

/** `limit` switches maxSecondsPerRound on in the manifest the page and the mock read. The clock of the page can be pushed forward (window.__skew, ms). */
async function withPage({ limit = true }, fn) {
  const context = await newContext(env, { viewport: { width: 1440, height: 900 }, config: { mockChallengeMinSecondsPerAction: 0, mockGameKeys: { [ID]: KEY } } });
  await context.addInitScript(() => {
    const real = Date.now.bind(Date);
    window.__skew = 0;
    Date.now = () => real() + window.__skew;
  });
  if (limit) {
    const patch = (edit) => async (route) => {
      const response = await route.fetch();
      const json = await response.json();
      edit(json);
      await route.fulfill({ response, json });
    };
    const withMax = (lab) => lab && (lab.game = { ...lab.game, maxSecondsPerRound: MAX });
    await context.route(/\/labs\/index\.json(\?.*)?$/, patch((json) => withMax(json.labs.find((lab) => lab.id === ID))));
    await context.route(new RegExp(`/labs/${ID}/lab\\.json(\\?.*)?$`), patch((json) => withMax(json)));
  }
  await context.route(`**/labs/${ID}/game/index.html`, (route) => route.fulfill({ contentType: 'text/html; charset=utf-8', body: STUB }));
  const page = await newPage(context);
  try {
    await fn(page);
    assert.deepEqual(page.errors, [], `console/page errors: ${page.errors.join(' | ')}`);
  } finally {
    await context.close();
  }
}

async function signIn(page) {
  await open(page, env, '/lab/');
  await page.locator('.pl-error, .hl-list').first().waitFor();
  await page.evaluate(async (e) => (await import('/assets/js/shared/auth.js')).auth.signIn({ email: e }), EMAIL);
}
const frameOf = (page) => page.frames().find((frame) => frame.url().includes('/game/index.html'));
const waitOrder = (page) => page.waitForFunction(() => Array.isArray(document.querySelector('.pl-game iframe')?.contentWindow?.HL_GAME?.pending), null, { timeout: 15000 });
async function openGame(page) {
  await open(page, env, `/lab/?challenge=${ID}`);
  await page.waitForSelector('.pl-game iframe');
  await page.waitForFunction(() => document.querySelector('.pl-game iframe')?.contentWindow?.HL_GAME?.events.some((e) => e.type === 'ready'));
  await waitOrder(page);
}
async function start(page) {
  await waitOrder(page);
  return frameOf(page).evaluate((n) => {
    HL_GAME.start(n);
    return HL_GAME.order;
  }, ROUNDS);
}
const calls = async (page, part) => (await reqLog(page)).list.filter((r) => r.path.includes(part));
const mockRun = (page) =>
  page.evaluate(
    async ([e, id]) => {
      const m = await import('/assets/js/shared/mock-api.js');
      const db = m.dump();
      return db.challengeProgress[m.userIdFor(e)]?.[id] ?? null;
    },
    [EMAIL, ID],
  );
/** The countdown of `round` starts (the game says so) and the page has the server's ticket for it. */
async function startRound(page, order, round) {
  const before = (await calls(page, '/game/round')).length;
  await frameOf(page).evaluate(([r, q]) => HL_GAME.round(r, q), [round, order[round - 1]]);
  await page.waitForFunction(async (n) => (window.__reqLog?.list ?? []).filter((r) => r.path.includes('/game/round')).length > n, before);
  await page.waitForTimeout(100); // the ticket is stored when the response is read
}
const judge = (page, order, round, lane, extra) => frameOf(page).evaluate(([r, q, l, x]) => HL_GAME.judge(r, q, l ?? undefined, x ?? {}), [round, order[round - 1], lane ?? null, extra ?? null]);

describe('a game with maxSecondsPerRound', () => {
  it('asks the server for the round ticket when the countdown starts and sends it with the answer: a right answer inside the limit counts', async () => {
    await withPage({}, async (page) => {
      await signIn(page);
      await openGame(page);
      const order = await start(page);
      for (let round = 1; round <= 3; round++) {
        await startRound(page, order, round);
        const verdict = await judge(page, order, round, answerOf(order[round - 1]));
        assert.equal(verdict.correct, true);
        assert.equal(verdict.timeout, undefined);
      }
      assert.equal((await calls(page, '/game/round')).length, 3, 'one ticket per round');
      assert.equal((await mockRun(page)).done, 3);
    });
  });

  it('a request that comes after max + 4 s is a time-out: wrong even with the right lane, the game gets the answer, the explanation and `timeout`, the run starts over', async () => {
    await withPage({}, async (page) => {
      await signIn(page);
      await openGame(page);
      const order = await start(page);
      await startRound(page, order, 1);
      assert.equal((await judge(page, order, 1, answerOf(order[0]))).correct, true);
      await startRound(page, order, 2);
      await page.evaluate((ms) => (window.__skew = ms), (MAX + 4) * 1000 + 1000);
      const verdict = await judge(page, order, 2, answerOf(order[1]));
      assert.equal(verdict.correct, false);
      assert.equal(verdict.timeout, true);
      assert.equal(verdict.answer, answerOf(order[1]));
      assert.equal(verdict.explanation, explanationOf(order[1]));
      const run = await mockRun(page);
      assert.deepEqual([run.done, run.misses], [0, 1]);
    });
  });

  it('inside the 4 s of grace it still counts', async () => {
    await withPage({}, async (page) => {
      await signIn(page);
      await openGame(page);
      const order = await start(page);
      await startRound(page, order, 1);
      await page.evaluate((ms) => (window.__skew = ms), (MAX + 2) * 1000);
      assert.equal((await judge(page, order, 1, answerOf(order[0]))).correct, true);
    });
  });

  it('no choice in time (`timeout: true` or no lane) is a wrong answer with `timeout`, not an error — also without a ticket', async () => {
    await withPage({}, async (page) => {
      await signIn(page);
      await openGame(page);
      let order = await start(page);
      await startRound(page, order, 1);
      assert.equal((await judge(page, order, 1, answerOf(order[0]))).correct, true);
      for (const extra of [{ timeout: true }, {}]) {
        const verdict = await judge(page, order, 2, undefined, extra);
        assert.equal(verdict.error, undefined, JSON.stringify(extra));
        assert.equal(verdict.correct, false);
        assert.equal(verdict.timeout, true);
        assert.equal(verdict.answer, answerOf(order[1]));
        assert.equal((await mockRun(page)).done, 0);
        order = await start(page);
        await startRound(page, order, 1);
        assert.equal((await judge(page, order, 1, answerOf(order[0]))).correct, true);
      }
      assert.equal(await page.locator('[data-pl="note"]').isHidden(), true, 'nothing is wrong with the connection or the record');
    });
  });

  it('a lane without a ticket for that round is refused by the server and the page says the run cannot go on (no silent points)', async () => {
    await withPage({}, async (page) => {
      await signIn(page);
      await openGame(page);
      const order = await start(page);
      const verdict = await judge(page, order, 1, answerOf(order[0])); // the game never said `round`
      assert.equal(verdict.error?.code, 'attempt');
      assert.match(await page.locator('[data-pl="note"]').innerText(), /시간 정보/);
      assert.equal((await mockRun(page))?.done ?? 0, 0);
    });
  });
});

describe('a game without maxSecondsPerRound (the surfer, unchanged)', () => {
  it('never asks for a ticket (a `round` message is ignored) and still needs a lane', async () => {
    await withPage({ limit: false }, async (page) => {
      await signIn(page);
      await openGame(page);
      const order = await start(page);
      await frameOf(page).evaluate(([q]) => HL_GAME.round(1, q), [order[0]]);
      await page.waitForTimeout(300);
      assert.equal((await calls(page, '/game/round')).length, 0);
      const noLane = await judge(page, order, 1, undefined, { timeout: true });
      assert.equal(noLane.error?.code, 'attempt', 'no lane is a mistake of the game here, as before');
      await start(page);
      const order2 = await frameOf(page).evaluate(() => HL_GAME.order);
      assert.equal((await judge(page, order2, 1, answerOf(order2[0]))).correct, true);
      const progress = (await calls(page, '/progress')).length;
      assert.ok(progress >= 1);
    });
  });
});
