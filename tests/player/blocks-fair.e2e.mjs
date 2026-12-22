/*
 * FAIRNESS of the block runner (labs/ch-copilot-quiz-blocks/game, docs/game-blocks.md) in a REAL Chromium, with a learner that plays on a fake clock (tests/player/blocks-sim.mjs):
 * the learner of blocks-bot.js reads the game's state like a person reads the screen (it only knows what is on the screen, and only after a reaction time), plans with the game's own jump law
 * (blocks-model.js), and presses key events. The server is a stub that calls every block right — what is measured here is the DODGING, the walking and the time.
 *   · every running pattern — alone, over and over, at (nearly) the top speed — is passed by a learner with a perfect eye: nothing is impossible;
 *   · everything that flies in during a question is passed by a learner with a human's reaction time;
 *   · whole attempts of a learner with a human's limits (reaction time 150–250 ms, timing error, 1.5–3.5 s reading): hard enough to cost hearts, fair enough to be cleared, every question
 *     answered well inside the time limit;
 *   · the collision sizes the tests plan with are the real ones.
 * Run on its own: `node --test --test-timeout=900000 tests/player/blocks-fair.e2e.mjs` (2D canvas: no GPU needed; a few minutes). The numbers are printed.
 */
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { PROFILES, many, patternTable, questionTable, startSim, summarize } from './blocks-sim.mjs';
import { SIZES } from './blocks-sizes.mjs';
import { MAX_SECONDS } from './blocks-harness.mjs';

let sim;
before(async () => {
  sim = await startSim({ root: process.cwd() });
});
after(async () => sim?.close());

describe('the same sizes everywhere', () => {
  it('the collision sizes the planners are tested with are the real sprites\' (Art.hazards)', async () => {
    const real = await sim.sizes();
    assert.deepEqual(real, SIZES);
  });
});

describe('running: no pattern is impossible', () => {
  it('every pattern, repeated through a whole stretch at (nearly) the top speed, is passed without a hit in most stretches by a learner with a perfect eye — and not one pattern is always hit', async (t) => {
    const rows = await patternTable(sim, { profile: PROFILES.perfect, runs: 8, start: 60 });
    for (const row of rows) t.diagnostic(`${row.id.padEnd(12)} hits/stretch ${row.hitsPerStretch}  clean ${Math.round(row.clean * 100)} %`);
    for (const row of rows) assert.ok(row.clean >= 0.5, `${row.id}: only ${Math.round(row.clean * 100)} % of the stretches were passed without a hit`);
    const mean = rows.reduce((sum, row) => sum + row.clean, 0) / rows.length;
    assert.ok(mean >= 0.9, `${Math.round(mean * 100)} % of all the stretches were clean`);
    assert.ok(rows.every((row) => row.down === 0), 'no stretch cost all hearts');
  });
});

describe('a question: what flies in can be passed', () => {
  it('each kind of thing, three in a row, is passed without a hit in most questions by a learner with a human reaction time, and the question is still answered long before the limit', async (t) => {
    const rows = await questionTable(sim, { profile: PROFILES.human, runs: 12 });
    for (const row of rows) t.diagnostic(`${row.id.padEnd(10)} hits/question ${row.hitsPerQuestion}  clean ${Math.round(row.clean * 100)} %  median ${row.medianSecs} s  timeouts ${row.timeouts}`);
    for (const row of rows) {
      assert.ok(row.clean >= 0.6, `${row.id}: only ${Math.round(row.clean * 100)} % of the questions were passed without a hit`);
      assert.equal(row.timeouts, 0, `${row.id}: the time ran out`);
      assert.ok(row.medianSecs < MAX_SECONDS * 0.6, `${row.id}: ${row.medianSecs} s to answer`);
    }
  });
});

describe('whole attempts', () => {
  it('a learner with a human\'s limits: hearts are lost on the way (it is not trivial), most attempts are cleared (it is fair), every question is answered well inside the time limit', async (t) => {
    const results = await many(sim, 24, { profile: PROFILES.human, rounds: 10, seed: 3000, lives: 3 }, 12);
    const s = summarize(results);
    t.diagnostic(JSON.stringify(s));
    assert.deepEqual(s.errors, [], 'no page error');
    assert.ok(s.hitsPerAttempt >= 1.8, `hearts lost per attempt: ${s.hitsPerAttempt.toFixed(2)} — too easy`);
    assert.ok(s.clearRate >= 0.7, `cleared: ${Math.round(s.clearRate * 100)} % — too hard`);
    assert.equal(s.timeouts, 0, 'no time-out');
    assert.ok(s.secsP90 < MAX_SECONDS * 0.6, `90 % of the questions were answered within ${s.secsP90} s`);
    assert.ok(s.secsMax < MAX_SECONDS, `the slowest question took ${s.secsMax} s`);
    assert.ok(s.topSpeed >= 280, `the top speed reached ${s.topSpeed}`);
  });

  it('a slow learner that reads the whole question first (4–7 s) and notices late is still not run out of time by what flies in', async (t) => {
    const results = await many(sim, 18, { profile: PROFILES.reader, rounds: 10, seed: 4000, lives: 3 }, 12);
    const s = summarize(results);
    t.diagnostic(JSON.stringify(s));
    assert.equal(s.timeouts, 0, 'no time-out');
    assert.ok(s.secsMax < MAX_SECONDS, `the slowest question took ${s.secsMax} s of ${MAX_SECONDS}`);
  });
});
