/*
 * WHAT FLIES IN WHILE A QUESTION IS UP in the block runner (labs/ch-copilot-quiz-blocks/game, docs/game-blocks.md) in the real challenge player against the real API handlers:
 * a warning mark at the right edge, then a roller / walker / bat comes at the character while it reads and walks; a hit costs a heart without touching the verdict, the score, the clock or
 * the round ticket; the moment a block is hit everything poofs away; a window that lost the keyboard is left alone; and running out of hearts DURING a question is a game over of the screen
 * alone — nothing is judged or sent, the server keeps its run until the next start, which resets it, and the new attempt gets a new round ticket that the server accepts.
 * `questionOnly()` scripts what flies in (course.js QUESTION_TYPES), the running part is short and empty.
 * Run on its own: `node --test tests/player/blocks-question.e2e.mjs` (2D canvas: no GPU needed).
 */
import { after, before, describe, it } from 'node:test';
import { assert } from './helpers.mjs';
import { ID, MAX_SECONDS, gameEvents, gameFrame, nextQuestion, openGame, playRound, quick, questionOnly, sleep, startBlocksEnv, startRun, stateOf, waitForPlay } from './blocks-harness.mjs';

let h;
before(async () => {
  h = await startBlocksEnv();
});
after(async () => h?.close());

const recorded = (page, type) => gameEvents(page).then((events) => events.filter((e) => e.type === type));
/** Remembers every POST of a challenge call: { path, body }. */
const listen = (page) => {
  const posts = [];
  page.on('request', (request) => {
    if (request.method() === 'POST' && request.url().includes(`/api/challenges/${ID}`)) posts.push({ path: request.url().split(`${ID}`)[1], body: request.postData() ?? '' });
  });
  return posts;
};
const count = (posts, path) => posts.filter((p) => p.path === path).length;
/** A judged request carries a lane or a time-out (the page's own /progress calls do not). */
const judged = (posts) => posts.filter((p) => p.path === '/progress' && /"lane"|"timeout"/.test(p.body)).length;
const hazardState = (page) =>
  gameFrame(page).evaluate(() => {
    const s = window.HL_GAME.state;
    return { sub: s.sub, hp: s.hp, timeLeft: s.timeLeft, warnings: s.qWarnings.map((m) => ({ ...m })), hazards: s.hazards.filter((x) => x.q).map((x) => ({ ...x })), W: s.view.W, invul: s.player.invul, focused: s.focused };
  });

/** Samples the state every `ms` until `until(sample)`; returns all the samples. */
async function watch(page, until, { ms = 30, timeout = 20000 } = {}) {
  const samples = [];
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    const s = { ...(await hazardState(page)), wall: Date.now() };
    samples.push(s);
    if (until(s)) return samples;
    await sleep(ms);
  }
  throw new Error(`the condition did not come true in ${timeout} ms (last: ${JSON.stringify(samples.at(-1))})`);
}

describe('things fly in while a question is up', () => {
  it('a warning mark first, then the thing itself from the right edge; the question stays readable; the countdown does not wait; a hit costs a heart and nothing else (no verdict, no score, no new round ticket)', async () => {
    const { page, user } = await h.player({ viewport: { width: 1280, height: 720 } });
    const posts = listen(page);
    await openGame(page, h.env.base);
    await questionOnly(page, [{ id: 'roller', t: 1.2 }, { id: 'batMid', t: 4.5 }]);
    await startRun(page, { dodge: false });
    const frame = gameFrame(page);
    await waitForPlay(page, 1, 20000);
    const t0 = Date.now();
    const samples = await watch(page, (s) => s.hp < 3, { timeout: 15000 });
    // the mark came before the thing: at the right edge, ≥ 0.4 s ahead
    const marked = samples.find((s) => s.warnings.length);
    const seen = samples.find((s) => s.hazards.length);
    assert.ok(marked && seen, 'a warning mark and then a hazard');
    assert.ok(seen.wall - marked.wall >= 400, `the warning came ${seen.wall - marked.wall} ms before the roller`);
    assert.ok(marked.warnings[0].x > seen.W - 14, 'the mark sits at the right edge');
    assert.ok(seen.hazards[0].x >= seen.W - 4 && seen.hazards[0].q && seen.hazards[0].pattern === 'q:roller', JSON.stringify(seen.hazards[0]));
    assert.ok(samples.at(-1).warnings.length === 0, 'the mark is gone once it has flown in');
    // the countdown ran by the wall clock (nobody paused it)
    const left = (await hazardState(page)).timeLeft;
    assert.ok(Math.abs(MAX_SECONDS - left - (Date.now() - t0) / 1000) < 1.5, `the clock follows the wall clock (${left})`);
    // the hit: one heart, the hurt record says where and by what; the verdict side of the game did not notice
    const hurt = (await recorded(page, 'hurt')).at(-1);
    assert.deepEqual([hurt.hp, hurt.reason, hurt.pattern, hurt.q, hurt.phase], [2, 'boulder', 'q:roller', true, 'play']);
    assert.equal(await frame.locator('#stat-hp').getAttribute('aria-label'), '목숨 2 / 3');
    assert.equal((await recorded(page, 'judge')).length, 0, 'nothing was judged');
    assert.equal((await recorded(page, 'round')).length, 1, 'one round message');
    assert.deepEqual(posts.filter((p) => p.path === '/game/round').length, 1, 'only the one round ticket was asked for');
    assert.equal(judged(posts), 0, 'no judged request went out');
    assert.equal((await h.serverOf(user)).row?.state?.doneActions ?? 0, 0);
    // the text of the question and the time are HTML above the picture: a hazard cannot cover them
    const stacking = await frame.evaluate(() => {
      const canvas = document.getElementById('px');
      const covered = [];
      for (const id of ['quiz-text', 'hud-time']) {
        const r = document.getElementById(id).getBoundingClientRect();
        const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        if (top === canvas) covered.push(id);
      }
      return { covered, canvasZ: getComputedStyle(canvas).zIndex };
    });
    assert.deepEqual(stacking.covered, [], 'the picture is never above the question or the time');
    // then the question is answered like always; the moment the block is hit every hazard is gone and cannot hurt
    await playRound(page, 1);
    const after = await watch(page, (s) => s.sub === 'correct' || s.sub === 'card', { timeout: 8000 });
    assert.ok(after.every((s) => s.hazards.every((x) => x.state !== 'live')), 'nothing live flies after the block was hit');
    const server = await h.serverOf(user);
    assert.deepEqual([server.row.state.doneActions, server.points.total], [1, 15]);
    assert.equal((await recorded(page, 'judge')).length, 1);
    assert.deepEqual(page.errors, []);
  });

  it('a window that lost the keyboard cannot dodge, so what flies in does no harm; it hurts again once the keyboard is back', async () => {
    const { page } = await h.player({ viewport: { width: 1280, height: 720 } });
    await openGame(page, h.env.base);
    await questionOnly(page, [{ id: 'roller', t: 1.0 }, { id: 'roller', t: 8.5 }]);
    await startRun(page, { dodge: false });
    const frame = gameFrame(page);
    await waitForPlay(page, 1, 20000);
    await frame.evaluate(() => window.dispatchEvent(new Event('blur')));
    assert.equal((await hazardState(page)).focused, false);
    // the first roller passes through the character without a heart lost
    let flown = false;
    const first = await watch(
      page,
      (s) => {
        if (s.hazards.some((x) => x.state === 'live')) flown = true;
        return flown && s.hazards.every((x) => x.state !== 'live');
      },
      { timeout: 12000 },
    );
    assert.ok(first.every((s) => s.hp === 3), 'no heart lost while the window had no keyboard');
    assert.match(await frame.locator('#note').innerText(), /게임 화면을 한 번 눌러 주세요/);
    // a key reaches the game again: the second one hurts (the character stands in its way)
    await frame.evaluate(() => window.dispatchEvent(new KeyboardEvent('keydown', { code: 'ArrowRight' })));
    await frame.evaluate(() => window.dispatchEvent(new KeyboardEvent('keyup', { code: 'ArrowRight' })));
    assert.equal((await hazardState(page)).focused, true);
    const second = await watch(page, (s) => s.hp < 3, { timeout: 12000 });
    assert.equal(second.at(-1).hp, 2);
  });

  it('the time runs out while things are flying in: the verdict is the usual time-out (the server\'s clock) — the first one costs a heart and the run goes on (card "시간이 끝났어요"), the hazards poof away and nothing hurts afterwards', async () => {
    const { page, user } = await h.player({ viewport: { width: 1280, height: 720 } });
    await openGame(page, h.env.base);
    await questionOnly(page, [{ id: 'roller', t: 1.0 }, { id: 'batMid', t: 2.6 }, { id: 'slime', t: 4.2 }], { roundSeconds: 3 });
    await startRun(page, { dodge: false });
    const frame = gameFrame(page);
    await waitForPlay(page, 1, 20000);
    await frame.locator('#overlay-miss.visible').waitFor({ timeout: 15000 });
    const events = await gameEvents(page);
    const judges = events.filter((e) => e.type === 'judge');
    assert.deepEqual(judges.map((e) => e.timeout === true), [true], 'the end of the time was judged as a time-out');
    assert.equal(await frame.locator('#miss-title').innerText(), '시간이 끝났어요');
    const state = await hazardState(page);
    assert.ok(state.hazards.every((x) => x.state !== 'live'), 'nothing live is left on the screen');
    const hearts = state.hp;
    await sleep(1200);
    assert.equal((await hazardState(page)).hp, hearts, 'nothing hurt after the time was up');
    const server = await h.serverOf(user);
    assert.deepEqual([server.row.state.doneActions, server.row.misses], [1, 1], 'forgiven: the run is at question 2 with one miss');
  });
});

describe('no heart left DURING a question', () => {
  it('a game over of the screen alone: no verdict, no extra request; the server keeps its run until the NEXT start, which resets it; the new attempt gets a new round ticket that the server accepts; the best score stays', async () => {
    const { page, user } = await h.player({ viewport: { width: 1280, height: 720 } });
    const posts = listen(page);
    await openGame(page, h.env.base);
    const frame = gameFrame(page);
    await frame.evaluate(() => (window.HL_GAME.config.hp = 1)); // one heart: the first hit is the end
    await quick(page);
    await startRun(page, { dodge: false });
    // one right answer first: the server holds a run at 1 and a best of 1 round
    await playRound(page, 1);
    await nextQuestion(page);
    assert.equal((await h.serverOf(user)).row.state.doneActions, 1);
    // question 2: a roller hits the standing character
    await questionOnly(page, [{ id: 'roller', t: 1.0 }]);
    await waitForPlay(page, 2, 30000);
    await frame.waitForFunction(() => window.HL_GAME.events.filter((e) => e.type === 'round').length === 2);
    // the round ticket of this question is asked for when its countdown starts: wait for it, everything after it is what the hearts running out causes
    for (let i = 0; i < 100 && count(posts, '/game/round') < 2; i++) await sleep(50);
    assert.equal(count(posts, '/game/round'), 2, 'the ticket of question 2');
    const before = posts.length;
    const judges = (await recorded(page, 'judge')).length;
    await frame.waitForFunction(() => window.HL_GAME.state.sub === 'down', null, { timeout: 15000 });
    const down = (await recorded(page, 'down')).at(-1);
    assert.deepEqual([down.round, down.inQuestion], [2, true]);
    await frame.locator('#overlay-down.visible').waitFor({ timeout: 10000 });
    const card = await frame.locator('#overlay-down').innerText();
    assert.match(card, /쓰러졌어요/);
    assert.match(card, /문제 2번을 푸는 중에 날아온 것에 1번 부딪혔어요\. 목숨\(♥\)을 모두 잃었어요\. 이번에는 1문제를 맞혔고, 내 최고는 1문제예요/);
    assert.match(card, /점수\(최고 점수\)는 줄지 않아요/);
    assert.equal((await recorded(page, 'judge')).length, judges, 'nothing was judged');
    assert.equal((await recorded(page, 'fail')).length, 0, 'no wrong answer');
    assert.equal((await hazardState(page)).hazards.filter((x) => x.state === 'live').length, 0, 'nothing keeps flying');
    // only the round ticket of this question had gone out (when the countdown started): nothing since
    assert.deepEqual(posts.slice(before), [], 'the server was not called at all by the hearts running out');
    let server = await h.serverOf(user);
    assert.deepEqual([server.row.state.doneActions, server.row.state.bestRounds, server.row.state.bestPoints, server.row.misses ?? 0], [1, 1, 15, 0], 'the run stays at 1; the best score is safe; no miss');
    // the NEXT start resets the server run (like after a wrong answer) and a new attempt works: its ticket is newer than the reset
    await frame.waitForFunction(() => !document.getElementById('btn-retry-down').disabled);
    await frame.evaluate(() => Object.assign(window.HL_GAME.config, { questionHazards: false, questionCourse: null }));
    await frame.locator('#btn-retry-down').click();
    await frame.waitForFunction(() => window.HL_GAME.events.filter((e) => e.type === 'start').length === 2 && window.HL_GAME.state.phase === 'running');
    await page.waitForFunction((n) => document.querySelector('[data-pl="saved"]')?.textContent === n, '저장된 진행 0 / 10 문제', { timeout: 15000 });
    server = await h.serverOf(user);
    assert.deepEqual([server.row.state.doneActions, server.row.state.bestRounds], [0, 1], 'the run was reset by the start, the best score is kept');
    assert.equal(count(posts, '/restart'), 1, 'one restart');
    await playRound(page, 1);
    server = await h.serverOf(user);
    assert.deepEqual([server.row.state.doneActions, server.row.state.bestRounds, server.points.total], [1, 1, 15], 'the new attempt counts (its round ticket was accepted), the best stays at 15');
    assert.equal((await recorded(page, 'round')).length, 3, 'one round ticket per question: 1, 2 and the first of the new attempt');
    assert.deepEqual(page.errors, []);
  });

  it('the hearts running out in the FIRST question (nothing judged yet) leaves a clean server run: the next attempt needs no reset and counts from the start', async () => {
    const { page, user } = await h.player({ viewport: { width: 1280, height: 720 } });
    const posts = listen(page);
    await openGame(page, h.env.base);
    const frame = gameFrame(page);
    await frame.evaluate(() => (window.HL_GAME.config.hp = 1));
    await questionOnly(page, [{ id: 'roller', t: 1.0 }]);
    await startRun(page, { dodge: false });
    await frame.waitForFunction(() => window.HL_GAME.state.sub === 'down', null, { timeout: 25000 });
    await frame.locator('#overlay-down.visible').waitFor({ timeout: 10000 });
    assert.match(await frame.locator('#overlay-down').innerText(), /문제 1번을 푸는 중에 날아온 것에 1번 부딪혔어요/);
    assert.equal((await h.serverOf(user)).row?.state?.doneActions ?? 0, 0);
    await frame.waitForFunction(() => !document.getElementById('btn-retry-down').disabled);
    await frame.evaluate(() => Object.assign(window.HL_GAME.config, { questionHazards: false, questionCourse: null }));
    await frame.locator('#btn-retry-down').click();
    await frame.waitForFunction(() => window.HL_GAME.events.filter((e) => e.type === 'start').length === 2 && window.HL_GAME.state.phase === 'running');
    await playRound(page, 1);
    assert.equal(count(posts, '/restart'), 0, 'a clean run needs no reset');
    const server = await h.serverOf(user);
    assert.deepEqual([server.row.state.doneActions, server.points.total], [1, 15]);
  });
});
