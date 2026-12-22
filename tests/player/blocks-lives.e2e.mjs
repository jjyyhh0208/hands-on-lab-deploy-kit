/*
 * THREE LIVES of the block runner (labs/ch-copilot-quiz-blocks `game.lives: 3`, docs/game-blocks.md "목숨 3개") in the real challenge player against the real API handlers.
 * One pool of ♥ for the hazards and the wrong answers: a hazard costs one, a wrong answer (or a time-out) costs one. The SERVER forgives the first two wrong answers of a run (the run goes on with the
 * next question, which is never asked again) and ends the run with the third — so whatever the screen believes, a third wrong answer is the end. What the screen adds on its own:
 * the hearts that a right answer gives back stop at "3 − wrong answers", and a wrong answer with no ♥ left ends the run for the screen (the server then keeps its run until the next start,
 * which resets it — and gives the next run its forgiven wrong answers back).
 * Run on its own: `node --test tests/player/blocks-lives.e2e.mjs` (2D canvas: no GPU needed). The server rules themselves: api/test/game-blocks.test.ts.
 */
import { after, before, describe, it } from 'node:test';
import { assert } from './helpers.mjs';
import { ID, course, gameEvents, gameFrame, missToNext, nextQuestion, openGame, playRound, quick, startBlocksEnv, startRun, stateOf } from './blocks-harness.mjs';

let h;
before(async () => {
  h = await startBlocksEnv();
});
after(async () => h?.close());

const recorded = (page, type) => gameEvents(page).then((events) => events.filter((e) => e.type === type));
const hearts = (frame) =>
  frame.evaluate(() => ({
    hp: window.HL_GAME.state.hp,
    wrongs: window.HL_GAME.state.wrongs,
    lost: document.querySelectorAll('#hearts .heart.is-lost').length,
    gone: document.querySelectorAll('#hearts .heart.is-gone').length,
    label: document.getElementById('stat-hp').getAttribute('aria-label'),
  }));

describe('three lives: hazards and wrong answers take from the same hearts', () => {
  it('two wrong blocks each cost a ♥ and the run goes on; the ♥ they took do not come back with a right answer; a hazard after them takes the last one — and the next start gives the forgiven wrong answers back', async () => {
    const { page, user } = await h.player({ viewport: { width: 1280, height: 720 } });
    await openGame(page, h.env.base);
    const frame = gameFrame(page);
    await quick(page);
    await startRun(page, { dodge: false });
    assert.deepEqual(await hearts(frame), { hp: 3, wrongs: 0, lost: 0, gone: 0, label: '목숨 3 / 3' });

    const wrong = await playRound(page, 1, { wrong: true });
    await frame.locator('#overlay-miss.visible').waitFor({ timeout: 15000 });
    assert.deepEqual(await hearts(frame), { hp: 2, wrongs: 1, lost: 0, gone: 1, label: '목숨 2 / 2' }, 'one ♥ gone for this run');
    const slip = (await recorded(page, 'slip')).at(-1);
    assert.deepEqual([slip.hp, slip.wrongs, slip.round], [2, 1, 1]);
    assert.equal((await recorded(page, 'fail')).at(-1).carryOn, true);
    let row = (await h.serverOf(user)).row;
    assert.deepEqual([row.state.doneActions, row.misses], [1, 1], 'the server moved on to question 2');
    await missToNext(page);

    // the second wrong block is forgiven as well: question 2 is a different question, one more ♥ is gone, and the run goes on again
    const wrong2 = await playRound(page, 2, { wrong: true });
    assert.notEqual(wrong2.qid, wrong.qid, 'the question that was missed is not asked again');
    await frame.locator('#overlay-miss.visible').waitFor({ timeout: 15000 });
    assert.deepEqual(await hearts(frame), { hp: 1, wrongs: 2, lost: 0, gone: 2, label: '목숨 1 / 1' }, 'two ♥ gone for this run');
    assert.equal((await recorded(page, 'fail')).at(-1).carryOn, true, 'still going on after the second wrong answer');
    row = (await h.serverOf(user)).row;
    assert.deepEqual([row.state.doneActions, row.misses], [2, 2], 'the server moved on to question 3');
    await missToNext(page);

    // a right answer gives no ♥ back (the cap is 1 now)
    const right = await playRound(page, 3);
    assert.ok(![wrong.qid, wrong2.qid].includes(right.qid), 'neither missed question is asked again');
    await frame.locator('#overlay-correct.visible').waitFor();
    assert.deepEqual(await hearts(frame), { hp: 1, wrongs: 2, lost: 0, gone: 2, label: '목숨 1 / 1' }, 'a right answer does not give back what wrong ones took');
    assert.equal((await stateOf(page)).streak, 1, 'one right answer counted (the score is the right answers, not a streak)');

    // a hazard now takes the last ♥: the run is over for the screen, nothing is sent
    await course(page, ['cactusS'], { hazards: true, runSeconds: 14 });
    await frame.locator('#btn-next').click();
    await frame.waitForFunction(() => window.HL_GAME.state.sub === 'down', null, { timeout: 25000 });
    await frame.locator('#overlay-down.visible').waitFor({ timeout: 10000 });
    const card = await frame.locator('#overlay-down').innerText();
    assert.match(card, /앞에서 틀려서 목숨이 이미 줄어 있었어요\. 목숨\(♥\)을 모두 잃었어요\. 이번에는 1문제를 맞혔고, 내 최고는 1문제예요/);
    row = (await h.serverOf(user)).row;
    assert.deepEqual([row.state.doneActions, row.state.bestRounds, row.misses], [3, 1, 2], 'the server keeps its run until the next start');

    // the next start resets it, and the next run has its forgiven wrong answers again
    await frame.waitForFunction(() => !document.getElementById('btn-retry-down').disabled);
    await quick(page);
    await frame.locator('#btn-retry-down').click();
    await frame.waitForFunction(() => window.HL_GAME.events.filter((e) => e.type === 'start').length === 2 && window.HL_GAME.state.phase === 'running');
    assert.deepEqual(await hearts(frame), { hp: 3, wrongs: 0, lost: 0, gone: 0, label: '목숨 3 / 3' }, 'a new attempt: three ♥ again');
    await playRound(page, 1, { wrong: true });
    await frame.locator('#overlay-miss.visible').waitFor({ timeout: 15000 });
    row = (await h.serverOf(user)).row;
    assert.deepEqual([row.state.doneActions, row.misses, row.state.bestRounds], [1, 1, 1], 'forgiven again: one miss in this run (the reset cleared the old ones), the best score kept');
    await missToNext(page);
    await playRound(page, 2, { wrong: true });
    await frame.locator('#overlay-miss.visible').waitFor({ timeout: 15000 });
    row = (await h.serverOf(user)).row;
    assert.deepEqual([row.state.doneActions, row.misses, row.state.bestRounds], [2, 2, 1], 'and a second time: the reset gave back both forgiven wrong answers');
    assert.deepEqual(page.errors, []);
  });

  it('a right answer gives back a ♥ that a hazard took, but never one that a wrong answer took: the cap is 3 − the wrong answers of the run', async () => {
    const { page } = await h.player({ viewport: { width: 1280, height: 720 } });
    await openGame(page, h.env.base);
    const frame = gameFrame(page);
    await quick(page);
    await startRun(page, { dodge: false });
    await playRound(page, 1, { wrong: true });
    await missToNext(page);
    assert.deepEqual(await hearts(frame), { hp: 2, wrongs: 1, lost: 0, gone: 1, label: '목숨 2 / 2' });
    // a hazard took a ♥ (the hearts are the screen's own business: it is set the way a hit sets it)
    await frame.evaluate(() => {
      window.HL_GAME.state.hp = 1;
    });
    await playRound(page, 2);
    await frame.locator('#overlay-correct.visible').waitFor();
    assert.deepEqual(await hearts(frame), { hp: 2, wrongs: 1, lost: 0, gone: 1, label: '목숨 2 / 2' }, 'the ♥ of the hazard came back, up to the cap');
    await nextQuestion(page);
    await playRound(page, 3);
    await frame.locator('#overlay-correct.visible').waitFor();
    assert.deepEqual(await hearts(frame), { hp: 2, wrongs: 1, lost: 0, gone: 1, label: '목숨 2 / 2' }, 'nothing above the cap');
    assert.deepEqual(page.errors, []);
  });

  it('the THIRD wrong block ends the run (the server says so): the card says "세 번째로 틀려서", the server is back at round 1 with three misses', async () => {
    const { page, user } = await h.player({ viewport: { width: 1280, height: 720 } });
    await openGame(page, h.env.base);
    const frame = gameFrame(page);
    await quick(page);
    await startRun(page, { dodge: false });
    await playRound(page, 1);
    await nextQuestion(page);
    await playRound(page, 2, { wrong: true });
    await missToNext(page);
    await playRound(page, 3, { wrong: true });
    await missToNext(page);
    assert.deepEqual(await hearts(frame), { hp: 1, wrongs: 2, lost: 0, gone: 2, label: '목숨 1 / 1' });
    await playRound(page, 4, { wrong: true });
    await frame.locator('#overlay-gameover.visible').waitFor({ timeout: 15000 });
    assert.equal((await recorded(page, 'fail')).at(-1).carryOn, false, 'the run is over');
    assert.deepEqual(await hearts(frame), { hp: 0, wrongs: 3, lost: 0, gone: 3, label: '목숨 0 / 0' });
    assert.match(await frame.locator('#gameover-sub').innerText(), /문제 4번에서 틀렸어요\. 이번 판에서 세 번째로 틀려서 목숨\(♥\)을 모두 잃었어요\. 이번에는 1문제를 맞혔고, 내 최고는 1문제예요/);
    const row = (await h.serverOf(user)).row;
    assert.deepEqual([row.state.doneActions, row.misses, row.state.bestRounds], [0, 3, 1], 'back at round 1, three misses, the best score kept');
    assert.deepEqual(page.errors, []);
  });

  it('a wrong block with no ♥ left (hazards took the others) ends the run for the screen although the server forgave it; the card says why; the next start resets the server run', async () => {
    const { page, user } = await h.player({ viewport: { width: 1280, height: 720 } });
    const posts = [];
    page.on('request', (request) => {
      if (request.method() === 'POST' && request.url().includes(`/api/challenges/${ID}`)) posts.push(request.url().split(`${ID}`)[1]);
    });
    await openGame(page, h.env.base);
    const frame = gameFrame(page);
    await quick(page);
    await startRun(page, { dodge: false });
    await playRound(page, 1);
    await nextQuestion(page);
    // hazards took two ♥ (the hearts are the screen's own business: it is set the way a hit sets it)
    await frame.evaluate(() => {
      window.HL_GAME.state.hp = 1;
    });
    await playRound(page, 2, { wrong: true });
    await frame.locator('#overlay-gameover.visible').waitFor({ timeout: 15000 });
    assert.equal(await frame.locator('#gameover-title').innerText(), '아쉬워요, 오답이에요');
    assert.match(await frame.locator('#gameover-sub').innerText(), /문제 2번에서 틀렸어요\. 장애물에 부딪혀 목숨이 줄어 있어서 목숨\(♥\)을 모두 잃었어요\. 이번에는 1문제를 맞혔고, 내 최고는 1문제예요/);
    assert.equal((await recorded(page, 'fail')).at(-1).carryOn, false);
    assert.deepEqual(await hearts(frame), { hp: 0, wrongs: 1, lost: 2, gone: 1, label: '목숨 0 / 2' }, 'two ♥ lost to hazards, one gone to the wrong answer');
    // the server counted a forgiven wrong answer and holds its run at question 3 until the next start
    let row = (await h.serverOf(user)).row;
    assert.deepEqual([row.state.doneActions, row.misses, row.state.bestRounds], [2, 1, 1]);
    const before = posts.length;
    await frame.waitForFunction(() => !document.getElementById('btn-retry').disabled);
    await quick(page);
    await frame.locator('#btn-retry').click();
    await frame.waitForFunction(() => window.HL_GAME.events.filter((e) => e.type === 'start').length === 2 && window.HL_GAME.state.phase === 'running');
    await page.waitForFunction((n) => document.querySelector('[data-pl="saved"]')?.textContent === n, '저장된 진행 0 / 10 문제', { timeout: 15000 });
    assert.ok(posts.slice(before).includes('/restart'), 'the start reset the server run');
    row = (await h.serverOf(user)).row;
    assert.deepEqual([row.state.doneActions, row.state.bestRounds], [0, 1]);
    assert.deepEqual(page.errors, []);
  });

  it('after an earlier wrong answer, a second wrong block with no ♥ left ends the run for the screen (the server forgave it, 2 of 3): the card names both causes', async () => {
    const { page, user } = await h.player({ viewport: { width: 1280, height: 720 } });
    await openGame(page, h.env.base);
    const frame = gameFrame(page);
    await quick(page);
    await startRun(page, { dodge: false });
    await playRound(page, 1, { wrong: true });
    await missToNext(page);
    await frame.evaluate(() => {
      window.HL_GAME.state.hp = 1;
    });
    await playRound(page, 2, { wrong: true });
    await frame.locator('#overlay-gameover.visible').waitFor({ timeout: 15000 });
    assert.match(await frame.locator('#gameover-sub').innerText(), /문제 2번에서 틀렸어요\. 앞에서 틀린 데다 장애물에 부딪혀 목숨이 줄어 있어서 목숨\(♥\)을 모두 잃었어요/);
    assert.equal((await recorded(page, 'fail')).at(-1).carryOn, false);
    const row = (await h.serverOf(user)).row;
    assert.deepEqual([row.state.doneActions, row.misses], [2, 2], 'the server forgave both wrong answers and keeps its run until the next start');
    assert.deepEqual(page.errors, []);
  });

  it('the screen of the deploy before this one (two hearts: config.hp = 2) on the three-lives server: the second wrong block ends the screen while the server forgave it — the next start resets the server run, the best score is kept', async () => {
    const { page, user } = await h.player({ viewport: { width: 1280, height: 720 } });
    const posts = [];
    page.on('request', (request) => {
      if (request.method() === 'POST' && request.url().includes(`/api/challenges/${ID}`)) posts.push(request.url().split(`${ID}`)[1]);
    });
    await openGame(page, h.env.base);
    const frame = gameFrame(page);
    await frame.evaluate(() => (window.HL_GAME.config.hp = 2));
    await quick(page);
    await startRun(page, { dodge: false });
    await playRound(page, 1);
    await nextQuestion(page);
    await playRound(page, 2, { wrong: true });
    await missToNext(page);
    await playRound(page, 3, { wrong: true });
    await frame.locator('#overlay-gameover.visible').waitFor({ timeout: 15000 });
    assert.equal((await recorded(page, 'fail')).at(-1).carryOn, false, 'the old screen has no ♥ left: its run is over');
    let row = (await h.serverOf(user)).row;
    assert.deepEqual([row.state.doneActions, row.misses, row.state.bestRounds, row.state.bestPoints], [3, 2, 1, 15], 'the server forgave the second wrong answer and goes on (2 of 3)');
    const before = posts.length;
    await frame.waitForFunction(() => !document.getElementById('btn-retry').disabled);
    await frame.locator('#btn-retry').click();
    await frame.waitForFunction(() => window.HL_GAME.events.filter((e) => e.type === 'start').length === 2 && window.HL_GAME.state.phase === 'running');
    await page.waitForFunction((n) => document.querySelector('[data-pl="saved"]')?.textContent === n, '저장된 진행 0 / 10 문제', { timeout: 15000 });
    assert.ok(posts.slice(before).includes('/restart'), 'the start reset the server run');
    row = (await h.serverOf(user)).row;
    assert.deepEqual([row.state.doneActions, row.state.bestRounds, row.state.bestPoints], [0, 1, 15], 'the run is back at round 1, the best score is kept');
    assert.deepEqual(page.errors, []);
  });

  it('the screen cannot give itself more chances: with the hearts forged back to three after every wrong block, the third wrong block still ends the run (the server says so)', async () => {
    const { page, user } = await h.player({ viewport: { width: 1280, height: 720 } });
    await openGame(page, h.env.base);
    const frame = gameFrame(page);
    await quick(page);
    await startRun(page, { dodge: false });
    // forge: three hearts, no wrong answer counted — what a changed game file or the developer tools could do
    const forge = () =>
      frame.evaluate(() => {
        Object.assign(window.HL_GAME.state, { hp: 3, wrongs: 0 });
      });
    await playRound(page, 1, { wrong: true });
    await missToNext(page);
    await forge();
    await playRound(page, 2, { wrong: true });
    await missToNext(page);
    let row = (await h.serverOf(user)).row;
    assert.deepEqual([row.state.doneActions, row.misses], [2, 2], 'two wrong answers: the server forgave both');
    await forge();
    await playRound(page, 3, { wrong: true });
    await frame.locator('#overlay-gameover.visible').waitFor({ timeout: 15000 });
    const body = (await recorded(page, 'fail')).at(-1);
    assert.equal(body.carryOn, false, 'the run is over: the server said ended');
    assert.match(await frame.locator('#gameover-sub').innerText(), /이번 판에서 세 번째로 틀려서 목숨\(♥\)을 모두 잃었어요/);
    row = (await h.serverOf(user)).row;
    assert.deepEqual([row.state.doneActions, row.misses], [0, 3], 'back at round 1, three misses: the server allowed two forgiven wrong answers, not more');
  });
});

describe('the last question', () => {
  it('a forgiven wrong block as the LAST question ends the run there: the end card lists the ten questions with the missed one marked, the strip says best 135 (9 right), and the challenge is not completed', async () => {
    const { page, user } = await h.player({ viewport: { width: 1280, height: 720 } });
    await openGame(page, h.env.base);
    const frame = gameFrame(page);
    await quick(page);
    await startRun(page, { dodge: false });
    for (let round = 1; round <= 9; round++) {
      await playRound(page, round);
      await nextQuestion(page);
    }
    const last = await playRound(page, 10, { wrong: true });
    await frame.waitForFunction(() => window.HL_GAME.state.phase === 'victory', null, { timeout: 15000 });
    await frame.locator('#overlay-victory.visible').waitFor({ timeout: 10000 });
    assert.equal(await frame.locator('#victory-title').innerText(), '끝까지 달렸어요! 10문제 중 9문제를 맞혔어요');
    assert.match(await frame.locator('#victory-sub').innerText(), /목숨\(♥\)이 남아 있어서 마지막 문제까지 왔어요.*10문제를 모두 맞히면 만점\(150점\)이에요/);
    const rows = frame.locator('#victory-review .review-row');
    assert.equal(await rows.count(), 10);
    assert.equal(await frame.locator('#victory-review .review-row.is-miss').count(), 1, 'one question is marked as missed');
    assert.match(await frame.locator('#victory-review .review-row.is-miss').innerText(), /10\. .* — 틀렸어요/);
    assert.equal((await recorded(page, 'victory')).at(-1).right, 9);
    assert.equal(await frame.locator('#victory-best').getAttribute('data-kind'), 'improved');
    assert.match(await frame.locator('#victory-best').innerText(), /0점 → 135점 \(\+135점\)/);
    // the page's strip says the same, and the challenge is NOT completed: only a full score completes it
    const strip = page.locator('[data-pl="result"][data-kind="improved"]');
    await strip.waitFor({ timeout: 15000 });
    assert.match(await strip.locator('[data-pl="award-points"]').innerText(), /\+135/);
    assert.equal(await page.locator('[data-pl="best"]').innerText(), '최고 점수 135점');
    const server = await h.serverOf(user);
    assert.deepEqual(
      [server.row.state.doneActions, server.row.state.runFinished, server.row.state.completed, server.row.state.bestRounds, server.row.state.bestPoints, server.row.misses, server.points.total],
      [10, true, false, 9, 135, 1, 135],
    );
    assert.notEqual(last.qid, undefined);
    // the end card has its own retry button; a new run starts clean
    await frame.waitForFunction(() => !document.getElementById('btn-play-again').disabled);
    await frame.locator('#btn-play-again').click();
    await frame.waitForFunction(() => window.HL_GAME.events.filter((e) => e.type === 'start').length === 2 && window.HL_GAME.state.phase === 'running');
    await page.waitForFunction((n) => document.querySelector('[data-pl="saved"]')?.textContent === n, '저장된 진행 0 / 10 문제', { timeout: 15000 });
    assert.deepEqual(page.errors, []);
  });

  it('two forgiven wrong blocks (questions 9 and 10) end the run at the last question with 8 right: best 120, not completed', async () => {
    const { page, user } = await h.player({ viewport: { width: 1280, height: 720 } });
    await openGame(page, h.env.base);
    const frame = gameFrame(page);
    await quick(page);
    await startRun(page, { dodge: false });
    for (let round = 1; round <= 8; round++) {
      await playRound(page, round);
      await nextQuestion(page);
    }
    await playRound(page, 9, { wrong: true });
    await missToNext(page);
    await playRound(page, 10, { wrong: true });
    await frame.waitForFunction(() => window.HL_GAME.state.phase === 'victory', null, { timeout: 15000 });
    await frame.locator('#overlay-victory.visible').waitFor({ timeout: 10000 });
    assert.equal(await frame.locator('#victory-title').innerText(), '끝까지 달렸어요! 10문제 중 8문제를 맞혔어요');
    assert.equal(await frame.locator('#victory-review .review-row.is-miss').count(), 2, 'two questions are marked as missed');
    assert.match(await frame.locator('#victory-best').innerText(), /0점 → 120점 \(\+120점\)/);
    const server = await h.serverOf(user);
    assert.deepEqual(
      [server.row.state.doneActions, server.row.state.completed, server.row.state.bestRounds, server.row.state.bestPoints, server.row.misses, server.points.total],
      [10, false, 8, 120, 2, 120],
    );
    assert.deepEqual(page.errors, []);
  });
});
