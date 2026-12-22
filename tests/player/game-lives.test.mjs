/*
 * Lives in the game challenge player (manifest `game.lives` ≥ 2, docs/game-challenge.md "목숨"): the first `lives − 1` wrong answers of a run are forgiven by the SERVER and the run goes on.
 * The 3D game is replaced by tests/fixtures/game-stub.html and the browser mock API judges with the key the test hands it, as in game.test.mjs; the lab is the surfer's with
 * `lives: 3` switched on in the manifest (the routes below add it, the number the block runner has). What this checks is the page's part: a forgiven wrong answer is told to the game (`wrong: 1` or `2`,
 * `ended: false`, no end-of-attempt line), the run goes on and the best score follows the RIGHT answers, the third wrong answer ends the run (`ended: true`, with what it meant for the best score),
 * and a forgiven wrong answer at the last round ends the run there with the same strip as any finished run. The real game: tests/player/blocks-lives.e2e.mjs.
 */
import { readFileSync } from 'node:fs';
import { after, before, describe, it } from 'node:test';
import { assert, newContext, newPage, open, startEnv } from './helpers.mjs';

const ID = 'ch-copilot-quiz-surfer';
const EMAIL = 'lives@example.com';
const STUB = readFileSync(new URL('../fixtures/game-stub.html', import.meta.url), 'utf8');
const KEY = JSON.parse(readFileSync(new URL('../../api/src/game-keys/ch-copilot-quiz-surfer.json', import.meta.url), 'utf8'));
const ROUNDS = 15;
const answerOf = (qid) => KEY.questions.find((q) => q.id === qid).answer;

let env;
before(async () => {
  env = await startEnv();
});
after(async () => env?.stop());

async function withPage(fn) {
  const context = await newContext(env, { viewport: { width: 1440, height: 900 }, config: { mockChallengeMinSecondsPerAction: 0, mockGameKeys: { [ID]: KEY } } });
  const patch = (edit) => async (route) => {
    const response = await route.fetch();
    const json = await response.json();
    edit(json);
    await route.fulfill({ response, json });
  };
  const withLives = (lab) => lab && (lab.game = { ...lab.game, lives: 3 });
  await context.route(/\/labs\/index\.json(\?.*)?$/, patch((json) => withLives(json.labs.find((lab) => lab.id === ID))));
  await context.route(new RegExp(`/labs/${ID}/lab\\.json(\\?.*)?$`), patch((json) => withLives(json)));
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
/** Round `round` answered right, or wrong (the next lane): resolves with the page's verdict. */
async function answer(page, round, { wrong = false } = {}) {
  const order = await frameOf(page).evaluate(() => HL_GAME.order);
  const qid = order[round - 1];
  const lane = wrong ? (answerOf(qid) + 1) % 4 : answerOf(qid);
  return frameOf(page).evaluate(([r, q, l]) => HL_GAME.judge(r, q, l), [round, qid, lane]);
}
const mock = (page) =>
  page.evaluate(
    async ([e, id]) => {
      const m = await import('/assets/js/shared/mock-api.js');
      const db = m.dump();
      const uid = m.userIdFor(e);
      return { run: db.challengeProgress[uid]?.[id] ?? null, ledger: db.pointLedger[uid]?.[id] ?? null };
    },
    [EMAIL, ID],
  );

describe('a game with lives', () => {
  it('the first two wrong answers are forgiven (the game is told, there is no end-of-attempt line, the run goes on and the best score follows the RIGHT answers); the third one ends the run', async () => {
    await withPage(async (page) => {
      await signIn(page);
      await openGame(page);
      const order = await start(page);
      await answer(page, 1);
      await answer(page, 2);
      const forgiven = await answer(page, 3, { wrong: true });
      assert.deepEqual([forgiven.correct, forgiven.wrong, forgiven.ended], [false, 1, false]);
      assert.equal(forgiven.answer, answerOf(order[2]), 'the right answer is told');
      assert.equal(forgiven.best, undefined, 'the attempt is not over: no "what it meant for the best score" yet');
      let { run, ledger } = await mock(page);
      assert.deepEqual([run.done, run.misses, run.wrongInRun], [3, 1, 1], 'the run is on at round 4');
      assert.equal(ledger.points, 20, 'two right answers so far');
      assert.equal(await page.locator('[data-pl="saved"]').innerText(), `저장된 진행 3 / ${ROUNDS} 문제`);

      const right = await answer(page, 4);
      assert.deepEqual([right.correct, right.wrong, right.ended], [true, 1, false]);
      assert.equal((await mock(page)).ledger.points, 30, 'the best score is the number of right answers of the run: 3');
      assert.equal(await page.locator('[data-pl="best"]').innerText(), '최고 점수 30점');

      const forgiven2 = await answer(page, 5, { wrong: true });
      assert.deepEqual([forgiven2.correct, forgiven2.wrong, forgiven2.ended], [false, 2, false], 'the second wrong answer of the run is forgiven too');
      assert.equal(forgiven2.best, undefined, 'still not over');
      ({ run, ledger } = await mock(page));
      assert.deepEqual([run.done, run.misses, run.wrongInRun], [5, 2, 2], 'the run is on at round 6');
      assert.equal(ledger.points, 30, 'a wrong answer adds nothing');

      const right2 = await answer(page, 6);
      assert.deepEqual([right2.correct, right2.wrong, right2.ended], [true, 2, false]);
      assert.equal((await mock(page)).ledger.points, 40, 'four right answers');

      const over = await answer(page, 7, { wrong: true });
      assert.deepEqual([over.correct, over.wrong, over.ended], [false, 3, true]);
      assert.deepEqual(over.best, { kind: 'improved', text: '최고 점수가 올랐어요 · 0점 → 40점 (+40점)' }, 'the end of the attempt says what it meant for the best score');
      ({ run, ledger } = await mock(page));
      assert.deepEqual([run.done, run.misses, run.wrongInRun], [0, 3, 0], 'back at round 1');
      assert.equal(ledger.points, 40, 'the best score is kept');
      assert.equal(await page.locator('[data-pl="saved"]').innerText(), `저장된 진행 0 / ${ROUNDS} 문제`);
    });
  });

  it('a forgiven wrong answer at the LAST round ends the run there: the verdict carries the best-score line, the strip says so and the challenge is not completed', async () => {
    await withPage(async (page) => {
      await signIn(page);
      await openGame(page);
      await start(page);
      for (let round = 1; round < ROUNDS; round++) await answer(page, round);
      const last = await answer(page, ROUNDS, { wrong: true });
      assert.deepEqual([last.correct, last.wrong, last.ended], [false, 1, false]);
      assert.deepEqual(last.best, { kind: 'improved', text: '최고 점수가 올랐어요 · 0점 → 140점 (+140점)' }, '14 of 15 right = 140');
      await frameOf(page).evaluate((r) => HL_GAME.emit('victory', { rounds: r }), ROUNDS);
      const strip = page.locator('[data-pl="result"][data-kind="improved"]');
      await strip.waitFor();
      assert.match(await strip.locator('[data-pl="award-points"]').innerText(), /\+140/);
      assert.equal(await page.locator('[data-pl="saved"]').innerText(), `저장된 진행 ${ROUNDS} / ${ROUNDS} 문제`);
      const { run, ledger } = await mock(page);
      assert.deepEqual([run.done, ledger.points, ledger.bestRounds, ledger.partial], [ROUNDS, 140, 14, true]);
    });
  });
});
