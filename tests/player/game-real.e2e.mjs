/*
 * The REAL game (labs/ch-copilot-quiz-surfer/game, 3D, WebGL) played end to end inside the challenge player against the REAL API handlers
 * (AUTH_MODE=dev): the server draws the question order and judges every round — the browser has no answers. Run on its own:
 * `npm run test:game` (about 1.5 minutes with a GPU: the game runs in real time, 5 s per question; not part of `npm run test:player`).
 * Without a GPU set HL_GAME_STUB=1: draw calls are skipped and WebGL comes from the software renderer — the game logic, events and the
 * server flow are still real, but it takes about 6 minutes.
 * Covers: no answer in the page before the verdict · a wrong answer (crash screen with the server's answer + explanation, run reset on the server) ·
 * retry → all 15 right answers → the best score goes up to 150 (+130 after the 20 of the first attempt) · every attempt (retry after a wrong answer, "다시 달리기" after
 * a full score) gets a newly drawn question order · the plain-action hole is closed · the hub shows the card done.
 */
import { after, before, describe, it } from 'node:test';
import { assert, } from './helpers.mjs';
import { ID, KEY, PER, ROUNDS, TRACK_NAMES, answerOf, explanationOf, gameEvents, gameFrame, openGame, playRound, startGameEnv } from './game-harness.mjs';

let h;
const IDS = KEY.questions.map((q) => q.id);
/** An order the server drew: all questions once, never the same right lane twice in a row. */
function assertDrawnOrder(order) {
  assert.deepEqual([...order].sort((a, b) => a - b), IDS);
  order.forEach((qid, i) => assert.ok(i === 0 || answerOf(qid) !== answerOf(order[i - 1]), `question ${i + 1}: the same right lane as the one before`));
}
before(async () => {
  h = await startGameEnv();
});
after(async () => h?.close());

describe('the real game inside the player, judged by the real server', () => {
  it(`a wrong answer crashes the train with the server's answer; a retry with ${ROUNDS} right answers raises the best score to 150; the hub shows it done`, async () => {
    const { page, user } = await h.player();
    await openGame(page, h.env.base);
    assert.match(await page.locator('#topTitle').innerText(), /최대 150점/);
    assert.equal(await page.locator('[data-pl="saved"]').innerText(), `저장된 진행 0 / ${ROUNDS} 문제`);

    const frame = gameFrame(page);
    // a learner with no score yet: no "내 최고" line; the start screen says 15 questions (the original HTML says 10)
    assert.match(await frame.locator('#overlay-start .subtitle').innerText(), new RegExp(`${ROUNDS}문제 돌파`));
    assert.equal(await frame.locator('#overlay-start .hl-mybest').count(), 0);
    assert.equal(await frame.evaluate(() => window.HL_GAME.bestRounds), 0);
    await frame.locator('#btn-start').click();
    await frame.waitForFunction(() => window.HL_GAME.state?.phase === 'running');
    assert.deepEqual((await gameEvents(page)).filter((e) => e.type === 'start').map((e) => e.rounds), [ROUNDS]);

    // the answers are not in the page: before the verdict nothing in the question list knows them
    const leaks = await frame.evaluate(() => {
      const list = window.HL_GAME.state.quizList;
      return { answers: list.filter((q) => 'answer' in q).length, explanations: list.filter((q) => 'explanation' in q).length, levels: list.filter((q) => 'level' in q).length, total: list.length, haystack: JSON.stringify(list) };
    });
    assert.deepEqual([leaks.answers, leaks.explanations, leaks.levels, leaks.total], [0, 0, 0, ROUNDS]);
    for (const q of KEY.questions) assert.ok(!leaks.haystack.includes(q.explanation));
    // the questions come in a random order of all 15 (no difficulty ramp), the same right lane never twice in a row
    const order = await frame.evaluate(() => window.HL_GAME.state.quizList.map((q) => q.qid));
    assertDrawnOrder(order);

    // first attempt: two right, one wrong → the train crash screen with the server's answer and explanation; the server run is back at 0 with 1 miss
    await playRound(page, 1);
    await playRound(page, 2);
    const wrong = await playRound(page, 3, { wrong: true });
    await frame.locator('#overlay-gameover.visible').waitFor({ timeout: 15000 });
    assert.equal(await frame.locator('#crash-answer').innerText(), `정답 트랙: ${TRACK_NAMES[answerOf(wrong.qid)]}`);
    assert.equal(await frame.locator('#crash-picked').innerText(), `내 선택: ${TRACK_NAMES[wrong.target]}`);
    assert.equal(await frame.locator('#crash-explain').innerText(), explanationOf(wrong.qid));
    await page.waitForFunction((text) => document.querySelector('[data-pl="saved"]')?.textContent === text, `저장된 진행 0 / ${ROUNDS} 문제`);
    // the two right rounds before the crash are the best score so far (20 of 150); the crash card says it in one line
    assert.equal(await frame.locator('#overlay-gameover .hl-best').innerText(), `최고 점수가 올랐어요 · 0점 → ${2 * PER}점 (+${2 * PER}점)`);
    await page.waitForFunction((text) => new RegExp(text).test(document.querySelector('#topTitle')?.textContent ?? ''), `최고 ${2 * PER}점`);
    let { row, points } = await h.serverOf(user);
    assert.deepEqual([row.state.doneActions, row.misses, row.state.completed, row.state.bestRounds, row.state.bestPoints, points.total], [0, 1, false, 2, 2 * PER, 2 * PER]);
    assert.equal(await page.locator('[data-pl="result"]').isHidden(), true);

    // second attempt from the game's own retry button (the next question order was fetched while the crash screen was up)
    await frame.waitForFunction(() => !document.getElementById('btn-retry').disabled);
    await frame.locator('#btn-retry').click();
    await frame.waitForFunction(() => window.HL_GAME.state.phase === 'running' && window.HL_GAME.events.filter((e) => e.type === 'start').length === 2);
    await page.waitForFunction(() => document.querySelector('[data-pl="attempt"]')?.textContent === '2번째 도전');
    // the retry got a newly drawn order from the server, not the one of the crashed attempt
    const retryOrder = await frame.evaluate(() => window.HL_GAME.state.quizList.map((q) => q.qid));
    assertDrawnOrder(retryOrder);
    assert.notDeepEqual(retryOrder, order, 'the retry after a wrong answer has a new question order');
    for (let round = 1; round <= ROUNDS; round++) await playRound(page, round);
    await frame.waitForFunction(() => window.HL_GAME.events.some((e) => e.type === 'victory'), null, { timeout: 60000 });

    const result = page.locator('[data-pl="result"][data-kind="full"]');
    await result.waitFor({ timeout: 15000 });
    assert.match(await result.locator('[data-pl="award-points"]').innerText(), new RegExp(`\\+${150 - 2 * PER}`), 'only what the first attempt had not earned yet');
    assert.equal(await result.locator('[data-pl="best-points"]').innerText(), '150');
    assert.equal(await result.locator('[data-pl="total-points"]').innerText(), '150');
    assert.equal(await frame.locator('#overlay-victory .hl-best').innerText(), `만점이에요! 최고 점수 150점 달성 (+${150 - 2 * PER}점)`);
    await page.waitForFunction(() => /만점 150점/.test(document.querySelector('#topTitle')?.textContent ?? '') && /내 포인트 150점/.test(document.querySelector('#topTitle')?.textContent ?? ''));
    assert.equal(await page.locator('[data-pl="saved"]').innerText(), `저장된 진행 ${ROUNDS} / ${ROUNDS} 문제`);
    // the victory screen's review list comes from the verdicts of this attempt
    assert.equal(await frame.locator('#victory-review .review-row').count(), ROUNDS);

    const done = await h.serverOf(user);
    assert.deepEqual([done.row.state.doneActions, done.row.state.completed, done.row.state.pointsAwarded, done.row.state.bestRounds], [ROUNDS, true, 150, ROUNDS]);
    assert.equal(done.points.total, 150);

    // "다시 달리기" on the victory screen: a third order, different from the two before (the points stay: the ledger holds the best score)
    await frame.evaluate(() => document.getElementById('btn-play-again').click()); // the button sits under the 15-row review list; the click itself is what matters here
    await frame.waitForFunction(() => window.HL_GAME.state.phase === 'running' && window.HL_GAME.events.filter((e) => e.type === 'start').length === 3);
    await page.waitForFunction(() => document.querySelector('[data-pl="attempt"]')?.textContent === '3번째 도전');
    const replayOrder = await frame.evaluate(() => window.HL_GAME.state.quizList.map((q) => q.qid));
    assertDrawnOrder(replayOrder);
    assert.notDeepEqual(replayOrder, retryOrder, 'the run after a full score has a new question order');
    assert.notDeepEqual(replayOrder, order);
    assert.equal((await h.serverOf(user)).points.total, 150);
    // the old way is closed on the real server: ten plain actions never pay
    const intruder = h.mint();
    for (let k = 0; k < 3; k++) {
      const res = await h.call('POST', `/api/challenges/${ID}/progress`, { token: intruder.token, body: { stepId: '1-1-01', actionIndex: 0, event: 'action' } });
      assert.deepEqual([res.status, res.body.code], [400, 'judge_required']);
    }

    await page.goto(`${h.env.base}/challenges/`);
    const hubCard = page.locator(`[data-challenge="${ID}"]`);
    await hubCard.waitFor();
    assert.equal(await hubCard.getAttribute('data-state'), 'completed');
    assert.match(await hubCard.innerText(), /최고 점수 150점 달성/);
    assert.equal(await hubCard.locator('[data-badge="game"]').count(), 1);
    assert.deepEqual(page.errors.filter((e) => !/WebGL|GPU|swiftshader/i.test(e)), []);
  });
});
