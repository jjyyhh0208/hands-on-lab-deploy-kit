/*
 * "Can it be passed honestly?" for the block runner (labs/ch-copilot-quiz-blocks/game/course.js), checked without a browser with the game's own jump law (tests/player/blocks-model.js):
 *   · every stretch of running the planner can draw — all ten questions, thousands of dice — has a way through with ≥ 3 frames (50 ms) of room for timing error on both sides of every
 *     hazard (average ≥ 6 frames), and none is impossible; every pattern alone has room at the speeds it comes at;
 *   · while a question is up there is never a stretch of more than 1.1 s in which a jump to the blocks is blocked — at ANY place of the arena — and at least 45 % of the time is free.
 * The same model is the brain of the bot of tests/player/blocks-fair.e2e.mjs, which plays the real game with it.
 * Run: node --test tests/build/game-blocks-solvable.test.mjs
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { SIZES } from '../player/blocks-sizes.mjs';

await import('../../labs/ch-copilot-quiz-blocks/game/course.js');
await import('../player/blocks-model.js');
const Course = globalThis.BLK_COURSE;
const M = globalThis.BLK_MODEL;
const rng = (seed) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const PLAYER_X = 64;
const RUN = 6;

/** The collision windows (frames from the start of the stretch) of the hazards of a plan at the character's place. */
function windowsOfPlan(hazards, { camX, runBefore, v0 = 0 }) {
  const dist = Course.distances({ v0, runBefore, horizon: 9 });
  const out = [];
  for (const hz of hazards) {
    const pit = hz.kind === 'pit';
    const side = pit ? hz.hw - 4 : hz.hw - 2 + M.PHYS.halfW;
    let f0 = null;
    let f1 = null;
    let lo = Infinity;
    let hi = 0;
    for (let f = 1; f <= 540; f++) {
      const t = f / 60;
      const dx = hz.cx + hz.vw * t - (camX + dist.at(t) + PLAYER_X);
      if (Math.abs(dx) < side) {
        if (f0 === null) f0 = f;
        f1 = f;
        const y = Math.max(0, hz.y + hz.vy * t);
        lo = Math.min(lo, y);
        hi = Math.max(hi, y);
      }
    }
    if (f0 === null) continue;
    out.push({ f0, f1, bottom: pit ? 0 : lo, top: pit ? 0 : hi + hz.h, pit });
  }
  return out;
}

describe('the jump model', () => {
  it('is the game\'s jump: a tap is a 4 px hop, the longest hold reaches 58 px and stays in the air 46 frames (0.77 s); a hold of 10 frames reaches 37 px (a block hangs at 56 − 20 = 36)', () => {
    assert.ok(M.apexOf(0) > 3 && M.apexOf(0) < 5);
    assert.ok(Math.abs(M.apexOf(30) - 58) < 0.6, `${M.apexOf(30)}`);
    assert.equal(M.takeoff(30).length, 46);
    assert.ok(M.apexOf(8) < 36 && M.apexOf(10) > 36, 'a hop of 8 frames stays below the blocks, 10 does not');
    assert.ok(M.apexOf(12) > M.apexOf(8) && M.apexOf(20) > M.apexOf(12));
  });
});

describe('running: every stretch has a way through, with room for a person', () => {
  it('all ten questions × 400 dice: passable exactly, ≥ 3 frames (50 ms) of room each side in every stretch, ≥ 6 frames on average', () => {
    let sum = 0;
    let n = 0;
    let worst = 99;
    for (let round = 1; round <= 10; round++) {
      for (let seed = 1; seed <= 400; seed++) {
        const runBefore = Math.min(70, (round - 1) * 8.5 + (seed % 5));
        const camX = 1000;
        const p = Course.plan({ round, runSeconds: RUN, camX, playerX: PLAYER_X, v0: 0, runBefore, sizes: SIZES, rand: rng(seed * 31 + round) });
        const m = M.margin(windowsOfPlan(p.hazards, { camX, runBefore }), 12);
        assert.ok(m >= 3, `question ${round}, dice ${seed}: ${p.ids.join(' > ')} has only ${m} frames of room`);
        worst = Math.min(worst, m);
        sum += m;
        n += 1;
      }
    }
    assert.ok(sum / n >= 6, `${(sum / n).toFixed(1)} frames on average`);
    console.log(`      room for timing error over ${n} stretches: worst ${worst} frames (${Math.round((worst / 60) * 1000)} ms), average ${(sum / n).toFixed(1)}`);
  });

  it('every pattern alone, at the lowest and at the top speed it comes at, can be passed with ≥ 5 frames of room (the hardest set pieces included)', () => {
    for (const [id, pattern] of Object.entries(Course.PATTERNS)) {
      const parts = pattern.parts(rng(7), 1.2).length;
      for (const runBefore of [(pattern.from - 1) * 8.5, 80]) {
        for (let seed = 1; seed <= 25; seed++) {
          const camX = 1000;
          const p = Course.plan({ round: pattern.from, runSeconds: RUN, camX, playerX: PLAYER_X, v0: 0, runBefore, sizes: SIZES, rand: rng(seed * 13), forced: [id] });
          const m = M.margin(windowsOfPlan(p.hazards.slice(0, parts), { camX, runBefore }), 12);
          assert.ok(m >= 5, `${id} (${Math.round(Course.speedAt(runBefore))} px/s, dice ${seed}) has ${m} frames of room`);
        }
      }
    }
  });

  it('the model finds the duck and the long hop where they are the only way: a high bat is passed on the ground, a pit only in the air, a wall of 100 px cannot be passed', () => {
    const high = M.windowsOf([{ x: 90, w: 14, h: 9, y: 15, vy: 0, vw: -30, kind: 'bat' }], { camV: 200, px: 64 });
    const a = M.analyse(high, 0);
    const duckMove = M.nextMove(high, 2);
    assert.ok(duckMove.ok && duckMove.duck, `a high bat is passed by ducking (${JSON.stringify(duckMove)})`);
    assert.ok(!a.stand(high[0].f0 + 1) && a.ok(high[0].f0 + 1), 'standing is hit in the window of a high bat, ducking is not');
    const pit = M.windowsOf([{ x: 220, w: 40, h: 0, y: 0, vy: 0, vw: 0, kind: 'pit' }], { camV: 200, px: 64 });
    const move = M.nextMove(pit, 2);
    assert.ok(move.ok && move.t !== undefined && move.hold >= 5, `a pit needs a jump (${JSON.stringify(move)})`);
    const none = M.windowsOf([{ x: 100, w: 18, h: 100, y: 0, vy: 0, vw: 0, kind: 'pipe' }], { camV: 200, px: 64 });
    assert.equal(M.margin(none), -1, 'a wall of 100 px cannot be passed');
  });
});

describe('while a question is up: a jump to a block is never blocked for long, anywhere', () => {
  /** Hazards of a question plan as the model wants them (position and height NOW = at the start of the countdown). */
  const hazardsAt = (list) => list.map((hz) => ({ x: hz.x0 + -hz.vx * hz.t, w: hz.hw * 2, h: hz.h, y: hz.y - (hz.vy || 0) * hz.t, vy: hz.vy || 0, vw: hz.vx, kind: hz.kind }));

  it('for every question and every place of the arena: no stretch of more than 1.1 s without a safe moment to jump (a safe moment = the first 12 frames of the jump hit nothing, with 4 frames of room), and ≥ 45 % of the time is safe', () => {
    let worstRun = 0;
    let worstFree = 1;
    for (let round = 1; round <= 10; round++) {
      for (let seed = 1; seed <= 12; seed++) {
        const W = [320, 342, 360][seed % 3];
        const plan = Course.planQuestion({ round, seconds: 20, W, rand: rng(seed * 101 + round), sizes: SIZES });
        const wins = M.windowsOf(hazardsAt(plan), { camV: 0, px: 0 });
        for (const x of [20, 70, 120, 170, 220, 270, 320]) {
          const here = M.windowsOf(hazardsAt(plan), { camV: 0, px: x });
          const a = M.analyse(here, 4, 1400);
          const full = M.takeoff(30);
          let run = 0;
          let longest = 0;
          let free = 0;
          const frames = 12 * 60;
          for (let t = 0; t < frames; t++) {
            let safe = true;
            for (let f = 0; f < 12; f++) if (a.hits(t + 1 + f, full[f])) safe = false;
            if (safe) {
              free += 1;
              run = 0;
            } else {
              run += 1;
              longest = Math.max(longest, run);
            }
          }
          assert.ok(longest / 60 <= 1.1, `question ${round}, dice ${seed}, x=${x}: ${(longest / 60).toFixed(2)} s with no safe moment to jump`);
          worstRun = Math.max(worstRun, longest / 60);
          worstFree = Math.min(worstFree, free / frames);
          assert.ok(free / frames >= 0.45, `question ${round}, dice ${seed}, x=${x}: only ${Math.round((free / frames) * 100)} % safe`);
        }
        assert.ok(wins.length >= 0);
      }
    }
    console.log(`      longest wait for a safe moment: ${worstRun.toFixed(2)} s, smallest share of safe time: ${Math.round(worstFree * 100)} %`);
  });
});
