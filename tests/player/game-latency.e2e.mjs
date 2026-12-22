/*
 * Slow server, real game (npm run test:game — needs a GPU like game-real.e2e.mjs): the judge request goes out shortly BEFORE the gate arrives, so
 * a verdict that comes back in time makes nobody wait; a late one is a visible wait ("정답을 확인하는 중이에요…") that never counts anything early.
 * The delay is injected on the browser's way to the REAL API (0.2 / 1 / 4 s per judge request) — what the player feels is what HL_GAME.metrics says.
 * Contract: docs/game-challenge.md "판정 지연".
 */
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { openGame, playRound, startGameEnv, gameFrame, TRACK_NAMES, answerOf } from './game-harness.mjs';

let h;
before(async () => {
  h = await startGameEnv();
});
after(async () => h?.close());

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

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

/** Presses the key of the right lane the moment the gate is up, and samples what the game counts while the verdict is on its way. */
async function playTimed(page, round, options) {
  const frame = gameFrame(page);
  await frame.evaluate(() => {
    window.__watch = { pill: 0, counted: [], timer: 0 };
    clearInterval(window.__watch.timer);
    window.__watch.timer = setInterval(() => {
      const note = document.querySelector('.hl-note.visible');
      if (note && note.textContent.includes('정답을 확인하는 중')) window.__watch.pill += 1;
      const s = window.HL_GAME.state;
      if (window.HL_GAME.locked) window.__watch.counted.push([s.clearedCount, s.correctCount, s.streak]);
    }, 25);
  });
  const result = await playRound(page, round, options);
  const watch = await frame.evaluate(() => {
    clearInterval(window.__watch.timer);
    return window.__watch;
  });
  return { ...result, pill: watch.pill, counted: watch.counted };
}

const report = (label, rows) => console.log(`${label}\n${rows.map((r) => `  round ${r.round}: lead ${r.leadMs} ms · server ${r.rttMs} ms · visible wait ${Math.round(r.stallMs)} ms · lock→result ${Math.round(r.shownMs)} ms · rebuild ${r.rebuildMs} ms${r.late ? ' · LATE' : ''}`).join('\n')}`);

describe('the judge request goes out before the gate arrives', () => {
  it('start screen: the judge endpoint is warmed (refused at once, nothing counted) and the game got a round-trip guess', async () => {
    const { page, user, seen } = await slowPlayer();
    await openGame(page, h.env.base);
    const warm = seen.filter((request) => request.method === 'POST');
    assert.ok(warm.length >= 1, 'a warm-up request to the judge endpoint before the first round');
    assert.equal(warm[0].status, 401, 'refused at once (no sign-in)');
    assert.ok(!warm[0].auth.includes(user.token), 'the warm-up carries no real token');
    const before = await h.serverOf(user);
    assert.equal(before.row?.state.doneActions ?? 0, 0, 'nothing is counted');
    const guess = await gameFrame(page).evaluate(() => window.HL_GAME.metrics.rttGuessMs);
    assert.ok(guess >= 300 && guess <= 5000, `commit lead guess ${guess} ms`);
  });

  it('server delay 0 / 0.2 / 1 / 4 s: in time → no wait and no "확인하는 중"; late → a visible wait of about (delay − lead) and the pill; nothing is counted before the verdict; the lane is final from the commit', async () => {
    const { page, user, delay } = await slowPlayer();
    await openGame(page, h.env.base);
    const frame = gameFrame(page);
    await frame.locator('#btn-start').click();
    await frame.waitForFunction(() => window.HL_GAME.state?.phase === 'running');

    const plan = [0, 200, 1000, 4000];
    const played = [];
    for (let round = 1; round <= plan.length; round++) {
      delay.ms = plan[round - 1];
      played.push(await playTimed(page, round));
      // the round is on the server (and counted by the game) only after its verdict
      await frame.waitForFunction((n) => window.HL_GAME.state.clearedCount === n, round, { timeout: 20000 });
    }
    const rows = await metricsOf(page);
    report('commit on (judge before arrival):', rows);
    assert.equal(rows.length, plan.length);

    for (const [i, row] of rows.entries()) {
      assert.ok(row.leadMs >= 200 && row.leadMs <= 650, `round ${row.round}: the request went out ${row.leadMs} ms before the gate arrived`);
      assert.ok(row.rebuildMs < 60, `round ${row.round}: swapping in the real answer took ${row.rebuildMs} ms`);
      if (plan[i] <= 200) {
        assert.equal(row.late, false, `round ${row.round}: the verdict was there when the gate arrived`);
        assert.ok(row.stallMs < 50, `round ${row.round}: no visible wait`);
        assert.equal(played[i].pill, 0, `round ${row.round}: no "정답을 확인하는 중" note`);
      } else {
        assert.equal(row.late, true, `round ${row.round}: the verdict is late`);
        assert.ok(row.stallMs >= plan[i] - row.leadMs - 350 && row.stallMs <= plan[i] + 400, `round ${row.round}: waited ${Math.round(row.stallMs)} ms for a ${plan[i]} ms server`);
        assert.ok(played[i].pill > 0, `round ${row.round}: the wait says what it waits for`);
      }
      // while the verdict is on its way nothing is counted: cleared · correct · streak stay at the previous round's values
      for (const [cleared, correct, streak] of played[i].counted) assert.deepEqual([cleared, correct, streak], [i, i, i], `round ${row.round}: counted before the verdict`);
    }

    // the lane is final once the request went out: a second key press in that window changes nothing and the judged lane wins
    delay.ms = 1000;
    const round = plan.length + 1;
    await frame.waitForFunction((n) => window.HL_GAME.state.quizIndex === n - 1 && window.HL_GAME.state.quizActive, round, { timeout: 60000 });
    const qid = await frame.evaluate(() => window.HL_GAME.state.quizList[window.HL_GAME.state.quizIndex].qid);
    const right = answerOf(qid);
    await page.keyboard.press(String(right + 1));
    await frame.waitForFunction(() => window.HL_GAME.locked === true, null, { timeout: 15000 });
    const committedTag = await frame.evaluate(() => getComputedStyle(document.querySelector('.lane-card.active'), '::before').content);
    assert.match(committedTag, /확정/, 'the chosen lane card says it is final');
    await page.keyboard.press(String(((right + 1) % 4) + 1));
    assert.equal(await frame.evaluate(() => window.HL_GAME.state.lane), right, 'a key press after the commit does not move the runner');
    await frame.waitForFunction((n) => window.HL_GAME.state.clearedCount === n, round, { timeout: 20000 });
    assert.equal(await frame.evaluate(() => window.HL_GAME.locked), false, 'unlocked once the result is shown');

    const server = await h.serverOf(user);
    assert.equal(server.row.state.doneActions, round);
  });

  it('a wrong answer on a slow server: the crash comes after the verdict, with the server\'s answer; nothing was shown early', async () => {
    const { page, user, delay } = await slowPlayer();
    await openGame(page, h.env.base);
    const frame = gameFrame(page);
    await frame.locator('#btn-start').click();
    await frame.waitForFunction(() => window.HL_GAME.state?.phase === 'running');
    delay.ms = 1000;
    const wrong = await playTimed(page, 1, { wrong: true });
    await frame.locator('#overlay-gameover.visible').waitFor({ timeout: 15000 });
    assert.equal(await frame.locator('#crash-answer').innerText(), `정답 트랙: ${TRACK_NAMES[wrong.right]}`);
    for (const [cleared] of wrong.counted) assert.equal(cleared, 0);
    const [row] = await metricsOf(page);
    assert.equal(row.late, true);
    assert.equal((await h.serverOf(user)).row.misses, 1);
  });
});

describe('the slow way (commit off) — what the player felt before', () => {
  it('server delay 0 / 0.2 / 1 / 4 s: the request goes out when the gate arrives, so the wait is the whole round trip', async () => {
    const { page, delay } = await slowPlayer();
    await openGame(page, h.env.base);
    const frame = gameFrame(page);
    await frame.evaluate(() => {
      window.HL_GAME.config.commit = false;
    });
    await frame.locator('#btn-start').click();
    await frame.waitForFunction(() => window.HL_GAME.state?.phase === 'running');
    const plan = [0, 200, 1000, 4000];
    for (let round = 1; round <= plan.length; round++) {
      delay.ms = plan[round - 1];
      await playTimed(page, round);
      await frame.waitForFunction((n) => window.HL_GAME.state.clearedCount === n, round, { timeout: 20000 });
    }
    const rows = await metricsOf(page);
    report('commit off (judge at arrival):', rows);
    for (const [i, row] of rows.entries()) {
      assert.equal(row.leadMs, 0);
      assert.equal(row.late, true);
      assert.ok(row.stallMs >= plan[i], `round ${row.round}: the whole ${plan[i]} ms is a visible wait (${Math.round(row.stallMs)} ms)`);
    }
  });
});
