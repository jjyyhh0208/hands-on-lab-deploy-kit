/*
 * Slow server, real arcade fighter quiz (a 2D canvas: no GPU needed): the judge request goes out in the same moment as the touch of a heal pack, the pick animation plays
 * meanwhile, and the result is shown when the animation is over — or when the verdict is there, if that is later. A late verdict is a visible wait ("정답을 확인하는 중이에요…",
 * said only after the animation) and nothing is counted (score · progress · health · explanation · wrong mark) before it. The delay is injected on the browser's way to the
 * REAL API (0 / 0.2 / 1 / 4 s per judge request); what the player feels is what HL_GAME.metrics says. Contract: docs/game-challenge.md "판정이 느리게 느껴지지 않게".
 * Run on its own: `node --test tests/player/space-latency.e2e.mjs`. The server's per-round floor is off here (this is about the screen).
 */
import { after, before, describe, it } from 'node:test';
import { assert } from './helpers.mjs';
import { NAMES, answerOf, flyIntoPack, gameEvents, gameFrame, gameState, openGame, playRound, sleep, startRun, startSpaceEnv, tune, waitForQuiz } from './space-harness.mjs';

const ANIMATION_MS = 520; // the pick animation (MIN_JUDGE_MS in game.js)

let h;
before(async () => {
  h = await startSpaceEnv({ extraEnv: { CHALLENGE_MIN_SECONDS_PER_ACTION: '0' } });
});
after(async () => h?.close());

/** A learner whose judge requests (POST …/progress) wait `delay.ms` before they reach the server; `seen` lists every request to that URL. */
async function slowPlayer() {
  const delay = { ms: 0 };
  const seen = [];
  const entries = new Map();
  const { page, user } = await h.player({
    routes: (context) =>
      context.route('**/api/challenges/*/progress', async (route) => {
        const request = route.request();
        const entry = { at: Date.now(), method: request.method(), auth: request.headers().authorization ?? '' };
        seen.push(entry);
        entries.set(request, entry);
        if (request.method() === 'POST') await sleep(delay.ms);
        await route.continue().catch(() => {});
      }),
  });
  page.on('response', (response) => {
    const entry = entries.get(response.request());
    if (entry) entry.status = response.status();
  });
  return { page, user, delay, seen };
}

const metricsOf = (page) => gameFrame(page).evaluate(() => window.HL_GAME.metrics.rounds.map((row) => ({ ...row })));

/** Starts sampling every 25 ms what the game counts and shows while the verdict is on its way; `stopWatching` returns the samples. */
async function watch(page) {
  await gameFrame(page).evaluate(() => {
    window.__watch = { pill: 0, counted: [], timer: 0 };
    window.__watch.timer = setInterval(() => {
      const note = document.getElementById('note');
      if (note && !note.hidden && note.textContent.includes('정답을 확인하는 중')) window.__watch.pill += 1;
      if (window.HL_GAME.locked) {
        const s = window.HL_GAME.state;
        window.__watch.counted.push({
          cleared: s.cleared,
          points: s.points,
          hp: s.hp,
          phase: s.phase,
          streak: document.getElementById('quiz-streak').textContent,
          panel: document.getElementById('quiz-card').dataset.mode,
          marked: document.querySelectorAll('.pack.is-answer, .pack.is-miss').length,
          card: document.querySelectorAll('.overlay.visible').length,
          over: s.over,
        });
      }
    }, 25);
  });
}
const stopWatching = (page) =>
  gameFrame(page).evaluate(() => {
    clearInterval(window.__watch.timer);
    return window.__watch;
  });

/** Eats the right (or a wrong) pack and samples what the game counts while the verdict is on its way. */
async function eatTimed(page, round, options) {
  await watch(page);
  const result = await playRound(page, round, options);
  const sampled = await stopWatching(page);
  return { ...result, pill: sampled.pill, counted: sampled.counted };
}

const report = (label, rows) => console.log(`${label}\n${rows.map((r) => `  round ${r.round}: server ${r.rttMs} ms · visible wait ${Math.round(r.stallMs)} ms · touch→result ${Math.round(r.shownMs)} ms${r.late ? ' · LATE' : ''}`).join('\n')}`);

describe('the judge request goes out with the touch of the heal pack', () => {
  it('start screen: the judge endpoint is warmed by the page (refused at once, nothing counted)', async () => {
    const { page, user, seen } = await slowPlayer();
    await openGame(page, h.env.base);
    const warm = seen.filter((request) => request.method === 'POST');
    assert.ok(warm.length >= 1, 'a warm-up request to the judge endpoint before the first round');
    assert.equal(warm[0].status, 401, 'refused at once (no sign-in)');
    assert.ok(!warm[0].auth.includes(user.token), 'the warm-up carries no real token');
    assert.equal((await h.serverOf(user)).row?.state.doneActions ?? 0, 0, 'nothing is counted');
  });

  it('server delay 0 / 0.2 / 1 / 4 s: in time → no wait and no "확인하는 중"; late → a visible wait of about (server time − animation) with the note; nothing is counted before the verdict', async () => {
    const { page, user, delay } = await slowPlayer();
    await openGame(page, h.env.base);
    await startRun(page, { fast: true, invincible: true });
    const frame = gameFrame(page);

    const plan = [0, 0, 200, 1000, 4000];
    const played = [];
    for (const [index, ms] of plan.entries()) {
      delay.ms = ms;
      await waitForQuiz(page, index + 1);
      await frame.evaluate(() => window.HL_GAME.test.setHp(50)); // a heal would show as more than 50
      played.push(await eatTimed(page, index + 1));
    }
    const rows = await metricsOf(page);
    report('judge at the touch:', rows);
    assert.equal(rows.length, plan.length);

    for (const [i, row] of rows.entries()) {
      assert.ok(row.rttMs >= plan[i], `round ${row.round}: the server took ${row.rttMs} ms for a ${plan[i]} ms delay`);
      // the result waits for the animation and for the verdict, whichever is later — never shorter, and the wait is only what the verdict is late by
      assert.equal(row.late, row.rttMs > ANIMATION_MS, `round ${row.round}: late means the verdict came after the animation`);
      assert.ok(Math.abs(row.stallMs - Math.max(0, row.rttMs - ANIMATION_MS)) < 5, `round ${row.round}: the visible wait is the lateness (${Math.round(row.stallMs)} ms for ${row.rttMs} ms)`);
      assert.ok(row.shownMs >= Math.max(row.rttMs, ANIMATION_MS) - 5, `round ${row.round}: the result is not shown before the verdict and the animation (${Math.round(row.shownMs)} ms)`);
      // "정답을 확인하는 중" only when the verdict is still missing 0.2 s after the animation ended (the margins keep this steady on a busy machine)
      if (row.rttMs <= ANIMATION_MS + 150) assert.equal(played[i].pill, 0, `round ${row.round}: no "정답을 확인하는 중" note for a ${row.rttMs} ms server`);
      if (row.rttMs >= ANIMATION_MS + 450) assert.ok(played[i].pill > 0, `round ${row.round}: the wait says what it waits for`);
      if (plan[i] === 0 && i > 0) assert.equal(row.late, false, `round ${row.round}: a fast server is not waited for (the very first request is a cold one: it may take longer)`);
      if (plan[i] >= 1000) assert.ok(row.late && row.stallMs >= plan[i] - ANIMATION_MS - 100, `round ${row.round}: waited ${Math.round(row.stallMs)} ms for a ${plan[i]} ms server`);
      // while the verdict is on its way nothing is counted or shown as a result: cleared · points · health · streak stay at the previous round's values, the question is still up, no mark, no card
      assert.ok(played[i].counted.length > 0 || plan[i] === 0, `round ${row.round}: sampled while locked`);
      for (const sample of played[i].counted) {
        assert.equal(sample.cleared, i, `round ${row.round}: cleared counted before the verdict`);
        assert.equal(sample.points, i * 15, `round ${row.round}: points before the verdict`);
        assert.equal(sample.hp, 50, `round ${row.round}: health healed before the verdict`);
        assert.ok(sample.streak.startsWith(`지금 ${i}문제 연속 정답`), `round ${row.round}: streak "${sample.streak}" before the verdict`);
        assert.equal(sample.phase, 'judging', `round ${row.round}: still judging`);
        assert.equal(sample.panel, 'question', `round ${row.round}: the explanation is not shown before the verdict`);
        assert.equal(sample.marked, 0, `round ${row.round}: right / wrong mark before the verdict`);
        assert.equal(sample.card, 0, `round ${row.round}: a result card before the verdict`);
        assert.equal(sample.over, null, `round ${row.round}: the fighter did not blow up before the verdict`);
      }
    }
    const server = await h.serverOf(user);
    assert.equal(server.row.state.doneActions, plan.length);
    assert.equal((await gameState(page)).hp, 90, 'healed after the verdict');
  });

  it('the choice is final from the touch: the pack is marked, the fighter hangs on it, flying on to another pack sends nothing more, the judged pack is the one that was touched', async () => {
    const { page, delay } = await slowPlayer();
    await openGame(page, h.env.base);
    await startRun(page, { fast: true, invincible: true });
    const frame = gameFrame(page);
    delay.ms = 1500;
    await waitForQuiz(page, 1);
    const { qid, layout } = await frame.evaluate(() => ({ qid: window.HL_GAME.state.quizList[0].qid, layout: [...window.HL_GAME.state.layout] }));
    const right = answerOf(qid);
    // start at the bottom edge under the pack's column (no other pack to cross), then fly up into it with the mouse
    await frame.evaluate((c) => {
      const pack = window.HL_GAME.state.packs.find((p) => p.choice === c);
      if (pack) window.HL_GAME.test.place(pack.x, 300);
    }, right);
    await flyIntoPack(page, right);
    await frame.waitForFunction(() => window.HL_GAME.locked === true, null, { timeout: 15000 });
    assert.deepEqual(await frame.evaluate(() => [...document.querySelectorAll('.pack.is-picked')].map((el) => Number(el.dataset.choice))), [right]);
    assert.equal(await frame.locator('.pack.is-dim').count(), 4, 'the others are dimmed');
    const hanging = (await gameState(page)).plane;
    // the player tries another pack while the server thinks: nothing happens, the fighter does not move, no second request
    const other = (right + 1) % 5;
    const target = await frame.locator(`.pack[data-choice="${other}"]`).boundingBox();
    await page.mouse.move(target.x + target.width / 2, target.y + 3, { steps: 6 });
    await sleep(500);
    const still = (await gameState(page)).plane;
    assert.ok(Math.hypot(still.x - hanging.x, still.y - hanging.y) < 2, 'the fighter hangs on the touched pack');
    await frame.waitForFunction(() => window.HL_GAME.events.some((e) => e.type === 'pass'), null, { timeout: 20000 });
    const judges = (await gameEvents(page)).filter((e) => e.type === 'judge').map((e) => ({ round: e.round, lane: e.lane }));
    assert.deepEqual(judges, [{ round: 1, lane: right }], 'one request, for the touched pack');
    assert.equal(await frame.evaluate(() => window.HL_GAME.locked), false, 'unlocked once the result is shown');
    assert.ok(layout.includes(right));
  });

  it('a wrong pack on a slow server: the explosion, the right pack and the explanation come after the verdict — nothing was shown early', async () => {
    const { page, user, delay } = await slowPlayer();
    await openGame(page, h.env.base);
    await startRun(page, { fast: true, invincible: true });
    const frame = gameFrame(page);
    delay.ms = 1000;
    const wrong = await eatTimed(page, 1, { wrong: true });
    await frame.locator('#overlay-gameover.visible').waitFor({ timeout: 15000 });
    assert.equal(await frame.locator('#gameover-answer-chip').innerText(), NAMES[wrong.right]);
    for (const sample of wrong.counted) assert.deepEqual([sample.marked, sample.card, sample.over], [0, 0, null], 'no wrong mark, card or explosion before the verdict');
    assert.ok(wrong.pill > 0);
    const [row] = await metricsOf(page);
    assert.equal(row.late, true);
    assert.equal((await h.serverOf(user)).row.misses, 1);
  });

  it('the countdown running out on a slow server: "time up" and the wait are shown, the explosion, the answer and the explanation only after the verdict', async () => {
    const { page, user, delay } = await slowPlayer();
    await openGame(page, h.env.base);
    await startRun(page, { fast: true, invincible: true, seconds: 2 });
    const frame = gameFrame(page);
    delay.ms = 1200;
    await frame.evaluate(() => (window.HL_GAME.config.packArmSeconds = 100)); // nobody touches a pack by accident
    await waitForQuiz(page, 1);
    await watch(page);
    await frame.waitForFunction(() => window.HL_GAME.state.phase === 'gameover', null, { timeout: 15000 });
    const sampled = await stopWatching(page);
    assert.ok(sampled.counted.length > 10, 'sampled while the verdict was on its way');
    for (const sample of sampled.counted) assert.deepEqual([sample.marked, sample.card, sample.over], [0, 0, null], 'no explosion, answer or card before the verdict');
    assert.ok(sampled.pill > 0, 'the wait says what it waits for');
    await frame.locator('#overlay-gameover.visible').waitFor({ timeout: 15000 });
    assert.equal(await frame.locator('#gameover-title').innerText(), '시간이 지났어요');
    const [row] = await metricsOf(page);
    assert.deepEqual([row.late, row.timeout], [true, true]);
    assert.equal((await h.serverOf(user)).row.misses, 1);
  });
});
