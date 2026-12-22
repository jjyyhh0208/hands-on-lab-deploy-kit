/*
 * Slow server, real block runner: the judge request goes out in the same moment as the hit, the block bumps meanwhile, and the result is shown when the bump is over — or when
 * the verdict is there, if that is later. A late verdict is a visible wait ("정답을 확인하는 중이에요…", said only after the bump) and nothing is counted (score · streak · the
 * block marks · the character's face) before it; the countdown does not run while the server answers. The delay is injected on the browser's way to the REAL API (0 / 0.2 / 1 / 4 s per
 * judge request); what the player feels is what HL_GAME.metrics says. Contract: docs/game-challenge.md "판정이 느리게 느껴지지 않게".
 * Run on its own: `node --test tests/player/blocks-latency.e2e.mjs`. The server's per-round floor is off here (this is about the screen).
 */
import { after, before, describe, it } from 'node:test';
import { assert } from './helpers.mjs';
import { gameFrame, nextQuestion, openGame, playRound, quick, sleep, startBlocksEnv, startRun, stateOf } from './blocks-harness.mjs';

const BUMP_MS = 300; // the block's own bump (HIT_MS in game.js): the verdict is waited for during it

let h;
before(async () => {
  h = await startBlocksEnv({ extraEnv: { CHALLENGE_MIN_SECONDS_PER_ACTION: '0' } });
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

/** Hits the right block and samples, every 25 ms until the result is on screen, the "확인하는 중" note and what the game counts or shows while the verdict is on its way. */
async function hitTimed(page, round) {
  const frame = gameFrame(page);
  await frame.evaluate(() => {
    window.__watch = { pill: 0, counted: [], timer: 0 };
    window.__watch.timer = setInterval(() => {
      const s = window.HL_GAME.state;
      const note = document.getElementById('note');
      if (note && !note.hidden && note.textContent.includes('정답을 확인하는 중')) window.__watch.pill += 1;
      if (s.judging) {
        window.__watch.counted.push({
          score: s.score,
          streak: s.streak,
          hud: document.getElementById('hud-score').textContent + '/' + document.getElementById('hud-streak').textContent,
          marked: s.blocks.filter((b) => b.state === 'right' || b.state === 'wrong' || b.state === 'answer').length,
          signs: document.querySelectorAll('.sign.is-right, .sign.is-wrong').length,
          pose: s.pose,
          card: document.querySelectorAll('.overlay.visible').length,
          timeLeft: s.timeLeft,
          sub: s.sub,
        });
      }
    }, 25);
  });
  const result = await playRound(page, round);
  const watch = await frame.evaluate(() => {
    clearInterval(window.__watch.timer);
    return window.__watch;
  });
  return { ...result, pill: watch.pill, counted: watch.counted };
}

const report = (label, rows) => console.log(`${label}\n${rows.map((r) => `  round ${r.round}: server ${r.rttMs} ms · visible wait ${Math.round(r.waitedMs)} ms`).join('\n')}`);

describe('the judge request goes out with the hit', () => {
  it('start screen: the judge endpoint is warmed by the page (refused at once, nothing counted)', async () => {
    const { page, user, seen } = await slowPlayer();
    await openGame(page, h.env.base);
    const warm = seen.filter((request) => request.method === 'POST');
    assert.ok(warm.length >= 1, 'a warm-up request to the judge endpoint before the first round');
    assert.equal(warm[0].status, 401, 'refused at once (no sign-in)');
    assert.ok(!warm[0].auth.includes(user.token), 'the warm-up carries no real token');
    assert.equal((await h.serverOf(user)).row?.state.doneActions ?? 0, 0, 'nothing is counted');
  });

  it('server delay 0 / 0.2 / 1 / 4 s: fast → no visible wait and no "확인하는 중"; late → a visible wait of about (server time − bump) with the note; nothing is counted or shown before the verdict; the clock waits too', async () => {
    const { page, delay } = await slowPlayer();
    await openGame(page, h.env.base);
    await quick(page); // the running part is not what is measured here (blocks-run.e2e.mjs): a short empty stretch
    await startRun(page, { dodge: false });

    const plan = [0, 200, 1000, 4000];
    const played = [];
    for (const [index, ms] of plan.entries()) {
      delay.ms = ms;
      played.push(await hitTimed(page, index + 1));
      if (index < plan.length - 1) await nextQuestion(page);
    }
    const rows = await metricsOf(page);
    report('judge at the hit:', rows);
    assert.equal(rows.length, plan.length);

    for (const [i, row] of rows.entries()) {
      assert.ok(row.rttMs >= plan[i], `round ${row.round}: the server took ${row.rttMs} ms for a ${plan[i]} ms delay`);
      // the result waits for the bump and for the verdict, whichever is later — and the wait the player sees is only what the verdict is late by
      const lateBy = Math.max(0, row.rttMs - BUMP_MS);
      assert.ok(Math.abs(row.waitedMs - lateBy) < 160, `round ${row.round}: the visible wait is the lateness (${Math.round(row.waitedMs)} ms for ${row.rttMs} ms)`);
      // "정답을 확인하는 중" only when the verdict is still missing 0.2 s after the bump ended
      if (row.rttMs <= BUMP_MS + 120) assert.equal(played[i].pill, 0, `round ${row.round}: no "정답을 확인하는 중" note for a ${row.rttMs} ms server`);
      if (row.rttMs >= BUMP_MS + 450) assert.ok(played[i].pill > 0, `round ${row.round}: the wait says what it waits for`);
      if (plan[i] === 0) assert.ok(row.waitedMs < 120, `round ${row.round}: a fast server is not waited for (${Math.round(row.waitedMs)} ms)`);
      if (plan[i] >= 1000) assert.ok(row.waitedMs >= plan[i] - BUMP_MS - 100, `round ${row.round}: waited ${Math.round(row.waitedMs)} ms for a ${plan[i]} ms server`);
      // while the verdict is on its way nothing is counted or shown as a result: score · streak · the HUD · marks on blocks and signs · the face stay as they were, no card; the countdown stands still
      assert.ok(played[i].counted.length > 0, `round ${row.round}: sampled while judging`);
      const first = played[i].counted[0];
      for (const sample of played[i].counted) {
        assert.equal(sample.score, i * 15, `round ${row.round}: score changed before the verdict`);
        assert.equal(sample.streak, i, `round ${row.round}: streak changed before the verdict`);
        assert.equal(sample.hud, `${i * 15}/${i}`, `round ${row.round}: the bar changed before the verdict (${sample.hud})`);
        assert.equal(sample.marked, 0, `round ${row.round}: right / wrong mark on a block before the verdict`);
        assert.equal(sample.signs, 0, `round ${row.round}: right / wrong mark on a sign before the verdict`);
        assert.ok(!sample.pose.startsWith('dead') && sample.pose !== 'happy', `round ${row.round}: the face shows a result (${sample.pose}) before the verdict`);
        assert.equal(sample.card, 0, `round ${row.round}: a card before the verdict`);
        assert.equal(sample.timeLeft, first.timeLeft, `round ${row.round}: the clock runs while the server answers`);
      }
    }
    // once the verdict was in, everything counted
    const state = await stateOf(page);
    assert.deepEqual([state.score, state.streak], [60, 4]);
  });

  it('a late verdict that says WRONG: the same wait, then the hurt character (the first wrong block costs a ♥ and the run goes on) — nothing about the result was shown before', async () => {
    const { page, delay } = await slowPlayer();
    await openGame(page, h.env.base);
    await quick(page);
    await startRun(page, { dodge: false });
    delay.ms = 1000;
    const frame = gameFrame(page);
    await frame.evaluate(() => {
      window.__poses = [];
      setInterval(() => window.__poses.push({ pose: window.HL_GAME.state.pose, judging: window.HL_GAME.state.judging, hp: window.HL_GAME.state.hp, wrongs: window.HL_GAME.state.wrongs, miss: document.getElementById('overlay-miss').classList.contains('visible') }), 25);
    });
    await playRound(page, 1, { wrong: true });
    await frame.locator('#overlay-miss.visible').waitFor({ timeout: 15000 });
    const poses = await frame.evaluate(() => window.__poses);
    const firstHurt = poses.findIndex((p) => p.hp < 3);
    assert.ok(firstHurt > 0, 'the ♥ was taken');
    assert.ok(poses.slice(0, firstHurt).every((p) => p.hp === 3 && p.wrongs === 0 && !p.miss), 'nothing about the result (a ♥ gone, the card) before the verdict');
    assert.equal(poses[firstHurt].judging, false, 'only after the verdict came');
    assert.ok(poses.filter((p) => p.judging).length > 20, 'the wait was real (~1 s of samples)');
    assert.ok(poses.every((p) => !p.pose.startsWith('dead')), 'the character is hurt, not knocked out: the run goes on');
  });
});
