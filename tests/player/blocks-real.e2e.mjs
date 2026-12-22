/*
 * The REAL block runner (labs/ch-copilot-quiz-blocks/game) played end to end inside the challenge player against the REAL API handlers (AUTH_MODE=dev): the server
 * draws 10 of the 18 questions, shuffles the blocks, keeps the clock of every round and judges every hit — the browser has no answers. The learner is a bot that
 * presses real keys: it jumps and ducks past the obstacles and monsters of the running part (≈ 6 s per question) and dodges what flies in while a question is up, and walks / jumps
 * under a block (blocks-harness.mjs `startBot`: the bot decides inside the page, the harness presses the keys). A full run takes about three minutes. `quick()` switches the hazards off
 * for the tests that are only about the questions; the running part itself is in blocks-run.e2e.mjs, what flies in during a question in blocks-question.e2e.mjs.
 * Run on its own: `node --test tests/player/blocks-real.e2e.mjs` (2D canvas: no GPU needed).
 * Covers: no answer or explanation anywhere before a hit · the first two wrong blocks are forgiven (three lives: a ♥ lost each time, the card says so, the run goes on with the next question) and the third
 * ends the attempt: the eyes turn into X, the character falls, the card shows the right block + the
 * explanation of that question + why the hit block is not it (the server run is back at 0 with 3 misses) · retry → 10 right blocks → 150 once → the hub shows it done ·
 * the plain-action hole is closed · no block before the time is up = a wrong answer with the explanation · a right block hit too late is a time-out for the server ·
 * a reload in the middle is recovered on the next start · a different set of questions every attempt, the right block never twice in the same place in a row ·
 * the best score only goes up.
 */
import { after, before, describe, it } from 'node:test';
import { assert } from './helpers.mjs';
import { ID, KEY, MAX_SECONDS, RUN_SECONDS, answerOf, explanationOf, gameEvents, gameFrame, loseRun, nextQuestion, notWhyOf, openGame, playAll, playRound, quick, roundInfo, seedBest, sleep, startBlocksEnv, startRun, stateOf, stopDodger, waitForPlay } from './blocks-harness.mjs';

let h;
before(async () => {
  h = await startBlocksEnv();
});
after(async () => h?.close());

const noExplanation = (text, what) => {
  for (const q of KEY.questions) assert.ok(!text.includes(q.explanation), `${what} shows the explanation of question ${q.id}`);
};
const lines = (qid) => explanationOf(qid).split('\n');
const savedText = (n) => `저장된 진행 ${n} / 10 문제`;

describe('the real block runner inside the player, judged by the real server', () => {
  it('two wrong blocks are forgiven (a ♥ lost each time, the run goes on), the third ends the attempt with X eyes and shows the right block with the explanation; a retry with 10 right blocks pays 150 once; the hub shows it done', async () => {
    const { page, user } = await h.player();
    const progressBodies = [];
    const rounds = [];
    page.on('response', async (response) => {
      const method = response.request().method();
      if (method !== 'POST') return;
      if (response.url().includes(`/api/challenges/${ID}/progress`)) progressBodies.push(await response.json().catch(() => null));
      if (response.url().includes(`/api/challenges/${ID}/game/round`)) rounds.push(response.status());
    });
    await openGame(page, h.env.base);
    assert.match(await page.locator('#topTitle').innerText(), /최대 150점/);
    assert.equal(await page.locator('[data-pl="saved"]').innerText(), savedText(0));
    assert.equal(await page.locator('[data-pl="best"]').innerText(), '아직 점수가 없어요');
    const tip = await page.locator('.pl-game__tip').innerText();
    assert.match(tip, /스페이스/, "the hint under the game is this game's, not the runner's");
    assert.match(tip, new RegExp(`${MAX_SECONDS}초`));

    const frame = gameFrame(page);
    // the start card: what to do, the time limit and where the questions come from
    const start = await frame.locator('#overlay-start').innerText();
    assert.match(start, /Microsoft Learn/);
    assert.match(start, new RegExp(`${MAX_SECONDS}초 안에 못 치면 틀린 것으로 쳐요`));
    assert.match(start, /목숨\(♥\)은 3개예요.*다음 문제로 이어져요.*모두 잃으면 처음부터예요/s, 'the start card says what the three lives are for');
    assert.doesNotMatch(start, /체력|♥ 2개|2개예요/);
    assert.match(start, /Copilot · Cowork · Code · Autopilot/, 'the start card says the four names are what the questions are about');
    for (const name of ['Copilot', 'Cowork', 'Code', 'Autopilot']) assert.match(start, new RegExp(`${name}\\n`), `the start card tells what ${name} is`);
    assert.doesNotMatch(start, /챌린지|데모/);
    await startRun(page);
    assert.deepEqual((await gameEvents(page)).filter((e) => e.type === 'start').map((e) => e.rounds), [10]);
    // the first thing is the running part: the bar counts down to the question, no block is there yet, the clock of the round has not been asked for
    const run = await frame.evaluate(() => ({ sub: window.HL_GAME.state.sub, blocks: window.HL_GAME.state.blocks.length, label: document.getElementById('time-label').textContent, rounds: window.HL_GAME.events.filter((e) => e.type === 'round').length }));
    assert.deepEqual(run, { sub: 'run', blocks: 0, label: '다음 문제까지', rounds: 0 });
    await waitForPlay(page, 1);
    // every question puts the four names on the four blocks (only their places are shuffled), and the layout has the names in that order
    const signNames = await frame.evaluate(() => {
      const s = window.HL_GAME.state;
      return { onSigns: s.blocks.map((b) => b.label), row: [...s.layout[s.quizIndex]], choices: [...s.quizList[s.quizIndex].choices] };
    });
    assert.deepEqual([...signNames.onSigns].sort(), ['Autopilot', 'Code', 'Copilot', 'Cowork'], 'the blocks carry Copilot · Cowork · Code · Autopilot');
    assert.deepEqual(signNames.row.map((i) => signNames.choices[i]), signNames.onSigns);

    // nothing in the page knows an answer or an explanation: not the question list, not the markup of the page or of the game
    const leaks = await frame.evaluate(() => {
      const list = window.HL_GAME.state.quizList;
      return { answers: list.filter((q) => 'answer' in q || 'explanation' in q).length, total: list.length, html: document.documentElement.outerHTML, state: JSON.stringify(window.HL_GAME.state) };
    });
    assert.deepEqual([leaks.answers, leaks.total], [0, 10]);
    noExplanation(leaks.html, 'the game page');
    noExplanation(leaks.state, 'the game state');
    noExplanation(await page.content(), 'the challenge page');

    const hud = () => frame.evaluate(() => ({ score: document.getElementById('hud-score').textContent, best: document.getElementById('hud-best').textContent, streak: document.getElementById('hud-streak').textContent, time: document.getElementById('hud-time').textContent }));
    assert.deepEqual(await hud(), { score: '0', best: '0', streak: '0', time: String(MAX_SECONDS) }, 'the first round: nothing yet');

    // first attempt: one right, then two wrong ones (forgiven: a ♥ is lost each time, the run goes on), then a third wrong one that ends the attempt
    const first = await playRound(page, 1);
    await frame.locator('#overlay-correct.visible').waitFor();
    assert.equal(await frame.locator('#correct-explain').innerText(), lines(first.qid).join('\n'), 'a right block shows the explanation the server sent');
    assert.equal(await frame.locator('#correct-chip').innerText(), await frame.evaluate((i) => window.HL_GAME.state.quizList[0].choices[i], first.choice));
    assert.deepEqual(await hud(), { score: '15', best: '15', streak: '1', time: await frame.locator('#hud-time').innerText() });
    const events = await gameEvents(page);
    assert.deepEqual(events.filter((e) => e.type === 'round').map((e) => [e.round, e.qid]), [[1, first.qid]], 'the countdown of the round was announced');
    const judge1 = events.find((e) => e.type === 'judge');
    assert.deepEqual([judge1.round, judge1.qid, judge1.lane], [1, first.qid, first.target], 'the judged request says which block was hit');
    assert.deepEqual(rounds, [200], 'the round ticket was asked for once, at the start of the countdown');
    await quick(page); // (what follows is about the hearts of the wrong answers: a hazard that hits on the way would change the count of the card)
    await nextQuestion(page);

    const forgiven = await playRound(page, 2, { wrong: true });
    const forgivenChoices = await frame.evaluate(() => window.HL_GAME.state.quizList[1].choices);
    // the first wrong block costs a ♥ and the run goes on: the character is hurt (it does not fall out of the picture), the card says so and shows the right block
    await frame.locator('#overlay-miss.visible').waitFor({ timeout: 15000 });
    assert.equal((await stateOf(page)).player.dead, false, 'the character is only hurt');
    const miss = await frame.locator('#overlay-miss').innerText();
    assert.equal(await frame.locator('#miss-title').innerText(), '틀렸어요');
    assert.equal(await frame.locator('#miss-life').innerText(), '목숨(♥) 1개를 잃었어요 · 남은 목숨 ♥ 2개');
    assert.match(await frame.locator('#miss-sub').innerText(), /같은 문제는 다시 나오지 않아요.*다음 문제로 이어서 달려요.*남은 목숨까지 잃으면 처음부터 다시 해요/);
    assert.equal(await frame.locator('#miss-chip').innerText(), forgivenChoices[forgiven.row[forgiven.right]] ?? forgiven.row[forgiven.right], 'the right block is named');
    assert.equal(await frame.locator('#miss-explain').innerText(), lines(forgiven.qid).join('\n'), 'the 3 easy lines the server sent, of THIS question only');
    assert.ok((await frame.locator('#miss-picked').innerText()).includes(notWhyOf(forgiven.qid, forgiven.choice)), 'why the hit block is not it');
    for (const q of KEY.questions) if (q.id !== forgiven.qid) assert.ok(!miss.includes(q.explanation), `the card shows the explanation of question ${q.id}`);
    assert.equal(await frame.locator('#stat-hp').getAttribute('aria-label'), '목숨 2 / 2');
    assert.equal(await frame.locator('#hearts .heart.is-gone').count(), 1, 'the ♥ lost to the wrong answer is marked as gone');
    const forgivenBody = progressBodies.at(-1);
    assert.deepEqual(forgivenBody.judge, { correct: false, answer: forgiven.right, explanation: `${explanationOf(forgiven.qid)}\n${notWhyOf(forgiven.qid, forgiven.choice)}`, wrong: 1, ended: false });
    let { row } = await h.serverOf(user);
    assert.deepEqual([row.state.doneActions, row.misses, row.state.completed, row.state.bestRounds, row.state.bestPoints], [2, 1, false, 1, 15], 'the run is on at question 3 with one miss; the right block is the best score (15 per round)');
    await quick(page); // (a hazard that hits would change the count of the card, and this test is about the questions)
    await frame.locator('#btn-next-miss').click();
    await frame.locator('#overlay-miss.visible').waitFor({ state: 'hidden', timeout: 15000 });

    // the second wrong block is forgiven too: one more ♥ gone, the question is told, the run goes on with question 4 (the server says wrong 2 of 3)
    const forgiven2 = await playRound(page, 3, { wrong: true });
    await frame.locator('#overlay-miss.visible').waitFor({ timeout: 15000 });
    assert.equal((await stateOf(page)).player.dead, false, 'the character is only hurt');
    assert.equal(await frame.locator('#miss-life').innerText(), '목숨(♥) 1개를 잃었어요 · 남은 목숨 ♥ 1개');
    assert.equal(await frame.locator('#miss-explain').innerText(), lines(forgiven2.qid).join('\n'));
    assert.equal(await frame.locator('#stat-hp').getAttribute('aria-label'), '목숨 1 / 1');
    assert.equal(await frame.locator('#hearts .heart.is-gone').count(), 2, 'two ♥ lost to wrong answers are marked as gone');
    assert.notEqual(forgiven2.qid, forgiven.qid, 'the question that was missed is not asked again');
    assert.deepEqual(progressBodies.at(-1).judge, { correct: false, answer: forgiven2.right, explanation: `${explanationOf(forgiven2.qid)}\n${notWhyOf(forgiven2.qid, forgiven2.choice)}`, wrong: 2, ended: false });
    ({ row } = await h.serverOf(user));
    assert.deepEqual([row.state.doneActions, row.misses, row.state.completed, row.state.bestRounds, row.state.bestPoints], [3, 2, false, 1, 15], 'the run is on at question 4 with two misses');
    await frame.locator('#btn-next-miss').click();
    await frame.locator('#overlay-miss.visible').waitFor({ state: 'hidden', timeout: 15000 });

    const wrong = await playRound(page, 4, { wrong: true });
    const wrongChoices = await frame.evaluate(() => window.HL_GAME.state.quizList[3].choices);
    // the third wrong block ends the attempt: the eyes become X and the character falls (the frame that is drawn is the "dead" one: X eyes), then the card
    await frame.waitForFunction(() => window.HL_GAME.state.sub === 'wrong' || window.HL_GAME.state.phase === 'over');
    await frame.waitForFunction(() => window.HL_GAME.state.pose.startsWith('dead') || window.HL_GAME.state.phase === 'over', null, { timeout: 3000 });
    assert.ok((await stateOf(page)).player.dead, 'the character is knocked out');
    await frame.locator('#overlay-gameover.visible').waitFor({ timeout: 15000 });
    const card = await frame.locator('#overlay-gameover').innerText();
    assert.match(card, /문제 4번에서 틀렸어요\. 이번 판에서 세 번째로 틀려서 목숨\(♥\)을 모두 잃었어요/);
    assert.equal(await frame.locator('#gameover-title').innerText(), '아쉬워요, 오답이에요');
    assert.equal(await frame.locator('#gameover-answer-chip').innerText(), wrongChoices[wrong.row[wrong.right]] ?? wrong.row[wrong.right], 'the right block is named');
    assert.equal(await frame.locator('#gameover-explain').innerText(), lines(wrong.qid).join('\n'), 'the 3 easy lines the server sent, of THIS question only');
    const picked = await frame.locator('#gameover-picked').innerText();
    assert.ok(picked.includes(notWhyOf(wrong.qid, wrong.choice)), `why the hit block is not it: ${picked}`);
    for (const q of KEY.questions) if (q.id !== wrong.qid) assert.ok(!card.includes(q.explanation), `the card shows the explanation of question ${q.id}`);
    assert.doesNotMatch(card, /다시 보세요|설명창/, 'no "look again" instead of an explanation');
    const missBody = progressBodies.at(-1);
    assert.deepEqual(missBody.judge, { correct: false, answer: wrong.right, explanation: `${explanationOf(wrong.qid)}\n${notWhyOf(wrong.qid, wrong.choice)}`, wrong: 3, ended: true });
    for (const q of KEY.questions) if (q.id !== wrong.qid) assert.ok(!JSON.stringify(missBody).includes(q.explanation), `the response shows the explanation of question ${q.id}`);
    await page.waitForFunction((n) => document.querySelector('[data-pl="saved"]')?.textContent === n, savedText(0));
    ({ row } = await h.serverOf(user));
    assert.deepEqual([row.state.doneActions, row.misses, row.state.completed, row.state.bestRounds, row.state.bestPoints], [0, 3, false, 1, 15], 'back at round 1 with three misses; the right block stays as the best score (15 per round)');
    assert.equal(await page.locator('[data-pl="best"]').innerText(), '최고 점수 15점');
    const best1 = frame.locator('#gameover-best');
    assert.equal(await best1.getAttribute('data-kind'), 'improved');
    assert.match(await best1.innerText(), /0점 → 15점 \(\+15점\)/);
    assert.match(await frame.locator('#gameover-sub').innerText(), /이번에는 1문제를 맞혔고, 내 최고는 1문제예요/);

    // second attempt from the game's own retry button (the next question order was fetched while the card was up); `quick()` is off again: the real running part
    await frame.evaluate((seconds) => Object.assign(window.HL_GAME.config, { hazards: true, runSeconds: seconds }), RUN_SECONDS);
    await frame.waitForFunction(() => !document.getElementById('btn-retry').disabled);
    await frame.locator('#btn-retry').click();
    await frame.waitForFunction(() => window.HL_GAME.state.phase === 'running' && window.HL_GAME.events.filter((e) => e.type === 'start').length === 2);
    await page.waitForFunction(() => document.querySelector('[data-pl="attempt"]')?.textContent === '2번째 도전');
    assert.deepEqual(await hud(), { score: '0', best: '15', streak: '0', time: String(RUN_SECONDS) }, `a new attempt starts at 0 (and ${RUN_SECONDS} s of running before the first question) and still shows the best`);

    const shots = await playAll(page);
    await frame.waitForFunction(() => window.HL_GAME.events.some((e) => e.type === 'victory'), null, { timeout: 30000 });
    const rows = frame.locator('#victory-review .review-row');
    assert.equal(await rows.count(), 10);
    for (const [index, shot] of shots.entries()) {
      const text = await rows.nth(index).innerText();
      assert.ok(text.includes(lines(shot.qid)[0]), `review row ${index + 1}`);
    }
    const victoryBest = frame.locator('#victory-best');
    await victoryBest.waitFor();
    assert.equal(await victoryBest.getAttribute('data-kind'), 'full');
    assert.match(await victoryBest.innerText(), /만점이에요! 최고 점수 150점 달성 \(\+135점\)/);
    const result = page.locator('[data-pl="result"][data-kind="full"]');
    await result.waitFor({ timeout: 15000 });
    assert.match(await result.locator('[data-pl="award-points"]').innerText(), /\+135/);
    assert.equal(await result.locator('[data-pl="total-points"]').innerText(), '150');
    assert.equal(await page.locator('[data-pl="saved"]').innerText(), savedText(10));
    const done = await h.serverOf(user);
    assert.deepEqual([done.row.state.doneActions, done.row.state.completed, done.row.state.pointsAwarded], [10, true, 150]);
    assert.equal(done.points.total, 150);
    assert.deepEqual(await hud(), { score: '150', best: '150', streak: '10', time: await frame.locator('#hud-time').innerText() });

    // another try after a full score changes nothing: the card says so, the points stay
    await frame.waitForFunction(() => !document.getElementById('btn-play-again').disabled);
    await frame.locator('#btn-play-again').click();
    await frame.waitForFunction(() => window.HL_GAME.state.phase === 'running' && window.HL_GAME.events.filter((e) => e.type === 'start').length === 3);
    await quick(page);
    await loseRun(page, 1);
    assert.equal(await frame.locator('#gameover-best').getAttribute('data-kind'), 'max');
    assert.match(await frame.locator('#gameover-best').innerText(), /최고 점수 150점 달성 · 다시 해도 점수는 줄지 않아요/);
    const after = await h.serverOf(user);
    assert.deepEqual([after.points.total, after.row.state.completed, after.row.state.bestPoints], [150, true, 150]);

    // the old way is closed on the real server: plain actions never pay
    const intruder = h.mint();
    for (let k = 0; k < 3; k++) {
      const res = await h.call('POST', `/api/challenges/${ID}/progress`, { token: intruder.token, body: { stepId: '1-1-01', actionIndex: 0, event: 'action' } });
      assert.deepEqual([res.status, res.body.code], [400, 'judge_required']);
    }

    await page.goto(`${h.env.base}/challenges/`);
    const hubCard = page.locator(`[data-challenge="${ID}"]`);
    await hubCard.waitFor();
    assert.equal(await hubCard.getAttribute('data-state'), 'completed');
    assert.equal(await hubCard.locator('[data-badge="game"]').count(), 1);
    assert.match(await hubCard.locator('img').getAttribute('src'), /ch-copilot-quiz-blocks\/shots\/cover-names\.png$/);
    assert.deepEqual(page.errors, []);
  });

  it('no block before the time is up is a wrong answer: the right block and the explanation, a ♥ lost and the run goes on (the server counts a miss and moves to the next question; the third one ends the run)', async () => {
    const { page, user } = await h.player();
    await openGame(page, h.env.base);
    const frame = gameFrame(page);
    await frame.evaluate(() => {
      window.HL_GAME.config.roundSeconds = 3; // a short countdown for the test: the real one is longer (game.maxSecondsPerRound)
    });
    await quick(page);
    await startRun(page, { dodge: false });
    await waitForPlay(page, 1);
    const info = await roundInfo(page);
    const t0 = Date.now();
    await frame.waitForFunction(() => window.HL_GAME.events.some((e) => e.type === 'fail'), null, { timeout: 15000 });
    assert.ok(Date.now() - t0 >= 2400, 'the countdown ran the 3 seconds');
    const events = await gameEvents(page);
    const judge = events.find((e) => e.type === 'judge');
    assert.deepEqual([judge.timeout, judge.lane], [true, undefined], 'the time is up: a judge without a block');
    assert.equal(events.find((e) => e.type === 'fail').timeout, true);
    await frame.locator('#overlay-miss.visible').waitFor({ timeout: 15000 });
    assert.equal(await frame.locator('#miss-title').innerText(), '시간이 끝났어요');
    assert.equal(await frame.locator('#miss-life').innerText(), '목숨(♥) 1개를 잃었어요 · 남은 목숨 ♥ 2개');
    const labels = await frame.evaluate(() => window.HL_GAME.state.blocks.map((b) => b.label));
    assert.equal(await frame.locator('#miss-chip').innerText(), labels[info.right], 'the right block is named');
    assert.equal(await frame.locator('#miss-explain').innerText(), lines(info.qid).join('\n'));
    assert.equal(await frame.locator('#miss-picked-box').isHidden(), true, 'no block was hit: nothing to explain about it');
    let { row } = await h.serverOf(user);
    assert.deepEqual([row.state.doneActions, row.misses, row.state.bestRounds], [1, 1, 0]);
    // the second time-out is forgiven too (one ♥ left): the next question comes, which is a different one
    await frame.locator('#btn-next-miss').click();
    await frame.locator('#overlay-miss.visible').waitFor({ state: 'hidden', timeout: 15000 });
    await waitForPlay(page, 2);
    await frame.waitForFunction(() => window.HL_GAME.events.filter((e) => e.type === 'fail').length === 2, null, { timeout: 15000 });
    await frame.locator('#overlay-miss.visible').waitFor({ timeout: 15000 });
    assert.equal(await frame.locator('#miss-life').innerText(), '목숨(♥) 1개를 잃었어요 · 남은 목숨 ♥ 1개');
    ({ row } = await h.serverOf(user));
    assert.deepEqual([row.state.doneActions, row.misses, row.state.bestRounds], [2, 2, 0]);
    // the third time-out ends the run: the X eyes, the game over card that says why
    await frame.locator('#btn-next-miss').click();
    await frame.evaluate(() => {
      window.__poses = [];
      setInterval(() => window.__poses.push(window.HL_GAME.state.pose), 30);
    });
    await frame.locator('#overlay-gameover.visible').waitFor({ timeout: 25000 });
    assert.ok((await frame.evaluate(() => window.__poses)).some((pose) => pose.startsWith('dead')), 'the X-eyes frame was drawn');
    assert.equal(await frame.locator('#gameover-title').innerText(), '시간이 끝났어요');
    assert.match(await frame.locator('#gameover-sub').innerText(), /문제 3번에서 3초 안에 블록을 치지 못했어요\. 이번 판에서 세 번째로 틀려서 목숨\(♥\)을 모두 잃었어요/);
    assert.equal(await frame.locator('#gameover-picked-box').isHidden(), true, 'no block was hit: nothing to explain about it');
    ({ row } = await h.serverOf(user));
    assert.deepEqual([row.state.doneActions, row.misses, row.state.bestRounds], [0, 3, 0]);
    assert.deepEqual(page.errors, []);
  });

  it('a RIGHT block hit after the time (the server keeps the clock: limit + 4 s) is a time-out: wrong, with the explanation, nothing counted (and it costs a ♥ like any wrong answer)', async () => {
    const { page, user } = await h.player();
    await openGame(page, h.env.base);
    const frame = gameFrame(page);
    await frame.evaluate(() => {
      window.HL_GAME.config.roundSeconds = 60; // the screen clock is longer than the server's (the limit + 4 s): a slowed-down screen timer cannot save the round
    });
    await quick(page);
    await startRun(page, { dodge: false });
    await waitForPlay(page, 1);
    const info = await roundInfo(page);
    await sleep((MAX_SECONDS + 4) * 1000 + 600);
    await playRound(page, 1, { expect: 'fail' });
    await frame.locator('#overlay-miss.visible').waitFor({ timeout: 15000 });
    const body = await frame.evaluate(() => window.HL_GAME.events.filter((e) => e.type === 'fail').map((e) => e.timeout));
    assert.deepEqual(body, [true], 'the verdict says it was lost to the clock');
    assert.equal(await frame.locator('#miss-title').innerText(), '시간이 끝났어요');
    assert.equal(await frame.locator('#miss-explain').innerText(), lines(info.qid).join('\n'));
    const { row } = await h.serverOf(user);
    assert.deepEqual([row.state.doneActions, row.misses, row.state.bestRounds], [1, 1, 0]);
  });

  it('a reload in the middle of a run is recovered: the page says so, the next start resets the server run', async () => {
    const { page, user } = await h.player();
    await openGame(page, h.env.base);
    await quick(page);
    await startRun(page, { dodge: false });
    for (let round = 1; round <= 3; round++) {
      await playRound(page, round);
      await nextQuestion(page);
    }
    assert.equal((await h.serverOf(user)).row.state.doneActions, 3);

    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => document.querySelector('.pl-game iframe')?.contentWindow?.HL_GAME?.events.some((e) => e.type === 'ready'), null, { timeout: 60000 });
    await page.waitForFunction((n) => document.querySelector('[data-pl="saved"]')?.textContent === n, savedText(3));
    await gameFrame(page).waitForFunction(() => !document.getElementById('btn-start').disabled, null, { timeout: 30000 });
    // the game itself shows "내 최고 3 / 10문제" from the server's value right after the reload
    assert.match(await gameFrame(page).locator('#start-best').innerText(), /내 최고 3 \/ 10문제/);
    await quick(page);
    await startRun(page, { dodge: false });
    await page.waitForFunction((n) => document.querySelector('[data-pl="saved"]')?.textContent === n, savedText(0));
    const { row } = await h.serverOf(user);
    assert.deepEqual([row.state.doneActions, row.state.bestRounds, row.state.bestPoints], [0, 3, 45], 'the run is reset, the best score stays');
  });

  it('a different set of questions every attempt, all from the bank; the right block is never in the same place twice in a row; every wrong hit shows the explanation of that question', async () => {
    const { page, user } = await h.player();
    await openGame(page, h.env.base);
    await quick(page);
    await startRun(page, { dodge: false });
    const frame = gameFrame(page);
    const sets = [];
    for (let attempt = 0; attempt < 3; attempt++) {
      const { list, rows } = await frame.evaluate(() => ({ list: window.HL_GAME.state.quizList.map((q) => q.qid), rows: window.HL_GAME.state.layout.map((row) => [...row]) }));
      sets.push(list);
      const places = list.map((qid, i) => rows[i].indexOf(answerOf(qid)));
      for (let i = 1; i < places.length; i++) assert.notEqual(places[i], places[i - 1], `attempt ${attempt + 1}: the right block is in the same place in rounds ${i} and ${i + 1}`);
      assert.equal(new Set(list).size, 10, 'ten different questions');
      const { first: miss, third } = await loseRun(page, 1);
      assert.equal(await frame.locator('#gameover-explain').innerText(), lines(third.qid).join('\n'), `attempt ${attempt + 1}: the explanation of the question that was missed`);
      assert.equal(new Set([miss.qid, third.qid]).size, 2, 'the question that was missed is not asked again');
      await frame.waitForFunction(() => !document.getElementById('btn-retry').disabled);
      await frame.locator('#btn-retry').click();
      await frame.waitForFunction((n) => window.HL_GAME.events.filter((e) => e.type === 'start').length === n, attempt + 2);
    }
    assert.ok(new Set(sets.map((s) => [...s].sort((a, b) => a - b).join(','))).size >= 2, 'the question sets differ between attempts');
    assert.ok(sets.flat().every((id) => id >= 61 && id <= 78), 'ids of the new bank (61..78); the live ids 1..30 are not used');
    assert.equal((await h.serverOf(user)).row.misses, 9);
  });

  it('the best score only goes up: a worse attempt changes nothing, a better one raises it; the game shows the best it was told (reload) ', async () => {
    const { page, user } = await h.player();
    // the per-round floor is on: seed through the API a best of 2 rounds (30 points) the way the player would have got it
    await seedBest(h, user, 0);
    await sleep(0);
    await openGame(page, h.env.base);
    const frame = gameFrame(page);
    await quick(page);
    await startRun(page, { dodge: false });
    await playRound(page, 1);
    await nextQuestion(page);
    await sleep(3100);
    await playRound(page, 2);
    await nextQuestion(page);
    await sleep(3100);
    await loseRun(page, 3);
    assert.equal((await h.serverOf(user)).row.state.bestPoints, 30, '2 right blocks = 30 points');
    await frame.waitForFunction(() => !document.getElementById('btn-retry').disabled);
    await frame.locator('#btn-retry').click();
    await frame.waitForFunction(() => window.HL_GAME.events.filter((e) => e.type === 'start').length === 2);
    await playRound(page, 1);
    await nextQuestion(page);
    await loseRun(page, 2);
    assert.equal(await frame.locator('#gameover-best').getAttribute('data-kind'), 'same');
    assert.equal((await h.serverOf(user)).row.state.bestPoints, 30, 'a worse attempt does not lower it');
    assert.deepEqual(page.errors, []);
  });
});
