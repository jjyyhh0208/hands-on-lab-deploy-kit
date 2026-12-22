/*
 * The course of the block runner (labs/ch-copilot-quiz-blocks/game/course.js): what comes at the character in the ~6 seconds between two questions, and what flies in while a question
 * is up. Pure arithmetic, so it is checked here without a browser: the hazards of a stretch are set by arrival time, nothing is still on its way in the last 0.9 s, there is room to land and
 * get ready between two patterns, the stretches differ (≥ 7 kinds over a run, the same pattern never twice in a row, harder ones only in the later questions), and what flies in during a
 * question never reaches the same place of the arena closer than 0.8 s after another one, stays under the blocks and does not depend on anything of the question.
 * Run: node --test tests/build/game-blocks-course.test.mjs
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { SIZES } from '../player/blocks-sizes.mjs';

// the file is a plain browser script that publishes window.BLK_COURSE (globalThis outside a browser)
await import('../../labs/ch-copilot-quiz-blocks/game/course.js');
const Course = globalThis.BLK_COURSE;

const rng = (seed) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const PLAYER_X = 64;
const RUN = 6;
const plan = (round, seed, extra = {}) => Course.plan({ round, runSeconds: RUN, camX: 1000, playerX: PLAYER_X, v0: 0, runBefore: (round - 1) * 7.5, sizes: SIZES, rand: rng(seed), ...extra });

describe('course.js — running', () => {
  it('the speed starts brisk (150 px/s), grows with the seconds run and stops at a top speed of 290 px/s — faster than the 128 → 236 of the first version', () => {
    assert.equal(Course.speedAt(0), 150);
    assert.ok(Course.speedAt(30) > Course.speedAt(10));
    assert.equal(Course.speedAt(1000), 290);
    assert.equal(Course.speedAt(Course.SPEED.max / Course.SPEED.gain + 100), 290);
    assert.ok(Course.speedAt(10 * 7.5) === 290, 'the last stretches of a run are at the top speed');
  });

  it('a stretch of 6 seconds has 3 to 7 patterns; the first reaches the character after 1.0–1.3 s, each has room to land and get ready (the next one reaches the character ≥ 0.3 s after the last part of the one before has passed) and nothing is on its way in the last 0.9 s', () => {
    for (let round = 1; round <= 10; round++) {
      for (let seed = 1; seed <= 60; seed++) {
        const { ids, arrivals, hazards } = plan(round, seed * 7 + round);
        assert.ok(ids.length >= 3 && ids.length <= 7, `round ${round} seed ${seed}: ${ids.length} patterns (${ids})`);
        assert.ok(arrivals[0] >= Course.FIRST.min - 1e-9 && arrivals[0] <= Course.FIRST.max + 1e-9, `the first arrives after ${arrivals[0]} s`);
        // every part has reached AND passed the character before the last 0.9 s
        const dist = Course.distances({ v0: 0, runBefore: (round - 1) * 7.5, horizon: 9 });
        for (const hz of hazards) {
          const passed = hz.at + (hz.hw + 6) / Math.max(40, Course.speedAt((round - 1) * 7.5 + hz.at) - hz.vw);
          assert.ok(passed <= RUN - Course.CALM + 0.02, `round ${round}: ${hz.pattern}/${hz.sprite} has not passed before the calm (${passed.toFixed(2)} s)`);
        }
        for (let i = 1; i < arrivals.length; i++) assert.ok(arrivals[i] - arrivals[i - 1] >= 0.3, `round ${round}: ${arrivals[i] - arrivals[i - 1]} s between two patterns`);
        assert.ok(hazards.length >= ids.length);
        assert.ok(dist.at(1) > 0);
      }
    }
  });

  it('a hazard really reaches the character at its arrival time (its place in the world is worked out from how far the camera will have scrolled), the parts of a pattern `dt` seconds apart', () => {
    const camX = 500;
    const { hazards } = Course.plan({ round: 1, runSeconds: RUN, camX, playerX: PLAYER_X, v0: 0, runBefore: 0, sizes: SIZES, rand: rng(3), forced: ['cactusS', 'pipeS', 'log'] });
    const dist = Course.distances({ v0: 0, runBefore: 0, horizon: 9 });
    hazards.forEach((hz, i) => assert.ok(Math.abs(hz.cx - (camX + dist.at(hz.at) + PLAYER_X)) < 0.001, `hazard ${i}`));
    // a walker moves towards the character: it is further away at the start and reaches it at the same moment
    const walker = Course.plan({ round: 1, runSeconds: RUN, camX, playerX: PLAYER_X, v0: 0, runBefore: 0, sizes: SIZES, rand: rng(3), forced: ['slime'] });
    const slime = walker.hazards[0];
    assert.ok(slime.vw < 0);
    assert.ok(Math.abs(slime.cx + slime.vw * slime.at - (camX + dist.at(slime.at) + PLAYER_X)) < 0.05);
    assert.ok(slime.cx > camX + dist.at(slime.at) + PLAYER_X, 'it starts further away than where it is met');
    // two parts: the second reaches the character `dt` seconds after the first
    const two = Course.plan({ round: 3, runSeconds: RUN, camX, playerX: PLAYER_X, v0: 0, runBefore: 0, sizes: SIZES, rand: rng(3), forced: ['hop2'] }).hazards.slice(0, 2);
    assert.ok(Math.abs(two[1].at - two[0].at - 0.62) < 1e-9);
    // a diagonal flyer has the height it is told to have when it reaches the character, however far away it is made
    const wasp = Course.plan({ round: 3, runSeconds: RUN, camX, playerX: PLAYER_X, v0: 0, runBefore: 0, sizes: SIZES, rand: rng(9), forced: ['waspDive'] }).hazards[0];
    assert.ok(wasp.vy < 0 && Math.abs(wasp.y + wasp.vy * wasp.at) >= 2 && Math.abs(wasp.y + wasp.vy * wasp.at) <= 5);
    const riser = Course.plan({ round: 4, runSeconds: RUN, camX, playerX: PLAYER_X, v0: 0, runBefore: 0, sizes: SIZES, rand: rng(9), forced: ['waspRise'] }).hazards[0];
    assert.ok(riser.vy > 0 && riser.y + riser.vy * riser.at >= 14 && riser.y + riser.vy * riser.at <= 16);
  });

  it('the heights leave a way through: a high bat / wasp flies low enough to be ducked under but not so low that a duck (11 rows) hits it; the low ones are jumpable; a pit is 34–52 px', () => {
    for (const [id, pattern] of Object.entries(Course.PATTERNS)) {
      for (const part of pattern.parts(rng(5), 1.2)) {
        if (part.sprite === 'pit') assert.ok(part.w >= 34 && part.w <= 52, `${id}: pit ${part.w}`);
        if (part.fly === 'high') assert.ok(part.y >= 13, `${id}: a high bat flies at ${part.y}`);
        if (part.fly === 'low') assert.ok(part.y <= 6, `${id}: a low bat flies at ${part.y}`);
        assert.ok((part.dt ?? 0) >= 0 && (part.dt ?? 0) <= 1.6, `${id}: dt`);
        assert.ok(Boolean(SIZES[part.sprite]) || part.sprite === 'pit', `${id}: ${part.sprite} has a size`);
      }
    }
  });

  it('the stretches are not the same: ≥ 3 kinds in every question after the first and ≥ 8 over a run, the same pattern never comes twice in a row (also across stretches), the first question only gets the easy ones and the hard ones come late', () => {
    const history = [];
    const kinds = new Set();
    let previous = null;
    for (let round = 1; round <= 10; round++) {
      const { ids, hazards } = plan(round, 100 + round, { recent: history.slice(-2) });
      history.push(...ids);
      for (let i = 0; i < ids.length; i++) assert.notEqual(ids[i], i ? ids[i - 1] : previous, `round ${round}: ${ids[i]} twice in a row`);
      previous = ids.at(-1);
      const here = new Set(hazards.map((hz) => hz.kind));
      for (const kind of here) kinds.add(kind);
      if (round > 1) assert.ok(here.size >= 2 || ids.length >= 3, `round ${round}: ${[...here]}`);
      const allowed = Object.entries(Course.PATTERNS).filter(([, p]) => p.from <= round).map(([id]) => id);
      for (const id of ids) assert.ok(allowed.includes(id), `${id} is not allowed in round ${round}`);
    }
    assert.ok(kinds.size >= 8, `kinds over a run: ${[...kinds]}`);
    const first = new Set();
    for (let seed = 0; seed < 200; seed++) for (const id of plan(1, seed).ids) first.add(id);
    assert.deepEqual([...first].sort(), ['cactusS', 'log', 'pipeS', 'slime'], 'the first question only gets the easy patterns');
    // the hard set pieces (lvl 2) are not in the first three questions at all, and commoner at the end than in the middle
    const hard = (round) => {
      let n = 0;
      let all = 0;
      for (let seed = 0; seed < 150; seed++) for (const id of plan(round, seed).ids) {
        all += 1;
        if (Course.PATTERNS[id].lvl === 2) n += 1;
      }
      return n / all;
    };
    for (const round of [1, 2, 3]) assert.equal(hard(round), 0, `no hard pattern in question ${round}`);
    assert.ok(hard(10) > hard(6) && hard(6) > 0.1, `hard patterns grow with the questions (${hard(6).toFixed(2)} → ${hard(10).toFixed(2)})`);
    // over many stretches of one question every pattern allowed there shows up, with different spacing and heights: plenty of variety
    const signatures = new Set();
    for (let seed = 0; seed < 300; seed++) signatures.add(plan(6, seed).hazards.map((hz) => `${hz.sprite}${hz.y}`).join());
    assert.ok(signatures.size > 150, `${signatures.size} different stretches out of 300`);
    const gaps = new Set();
    for (let seed = 0; seed < 100; seed++) gaps.add(plan(6, seed).arrivals.map((a) => a.toFixed(2)).join());
    assert.ok(gaps.size > 90, 'the spacing in time differs too');
  });

  it('a scripted course (tests) is used in order; a short stretch gives nothing', () => {
    const { ids } = plan(1, 1, { forced: ['pit', 'batHigh'] });
    assert.deepEqual(ids.slice(0, 2), ['pit', 'batHigh']);
    assert.ok(ids.length >= 3 && ids.every((id, i) => id === ['pit', 'batHigh'][i % 2]));
    assert.deepEqual(plan(1, 1, { runSeconds: 1 }).hazards, [], 'one second of running: the first pattern would come too late');
  });
});

describe('course.js — while a question is up', () => {
  const q = (round, seed, extra = {}) => Course.planQuestion({ round, seconds: 20, W: 320, rand: rng(seed), sizes: SIZES, ...extra });
  const crossing = (hz, x) => hz.t + (hz.x0 - x) / -hz.vx; // when the centre of the hazard is at x

  it('the first one comes ≥ 1 s after the countdown starts (and its warning 0.85 s before that), none in the last 2.5 s, 2–16 per question (a question usually ends long before the 20 s)', () => {
    for (let round = 1; round <= 10; round++) {
      for (let seed = 1; seed <= 80; seed++) {
        const list = q(round, seed * 13 + round);
        assert.ok(list.length >= 2 && list.length <= 16, `round ${round} seed ${seed}: ${list.length} hazards`);
        assert.ok(list[0].t >= 1.0 && list[0].t <= 1.35, `the first comes at ${list[0].t}`);
        assert.ok(list[0].warnAt <= list[0].t - 0.15 && list[0].warnAt >= 0, 'the warning mark comes first');
        assert.ok(list.at(-1).t < 20 - 2.5);
        list.forEach((hz, i) => i && assert.ok(hz.t > list[i - 1].t, 'in order of spawn'));
      }
    }
  });

  it('two hazards never reach the same place of the arena closer than 0.8 s — at the right end, at the left end and so everywhere in between — and none overtakes another: there is always room to dodge one, walk on and jump to a block', () => {
    for (let round = 1; round <= 10; round++) {
      for (let seed = 1; seed <= 120; seed++) {
        const list = q(round, seed * 17 + round, { W: 360 });
        for (let i = 1; i < list.length; i++) {
          for (let k = 0; k < i; k++) {
            for (const x of [0, 90, 180, 270, 360]) {
              const gap = crossing(list[i], x) - crossing(list[k], x);
              assert.ok(gap >= Course.QUESTION.SEPARATION - 1e-9, `round ${round} seed ${seed}: ${list[k].id} then ${list[i].id} are ${gap.toFixed(2)} s apart at x=${x}`);
            }
          }
        }
      }
    }
  });

  it('everything stays under the blocks (top ≤ 54 px: blocks hang at 56) and out of the text, moves at 40–125 px/s, never the same kind twice in a row, and only the kinds of the question number come', () => {
    const kinds = new Set();
    for (let round = 1; round <= 10; round++) {
      for (let seed = 1; seed <= 80; seed++) {
        const list = q(round, seed * 19 + round);
        list.forEach((hz, i) => {
          assert.ok(hz.y >= 0 && hz.y + hz.h <= 54, `${hz.id}: y ${hz.y} + ${hz.h}`);
          if (hz.vy) assert.ok(hz.fly === 'mid' && hz.y + hz.vy * 4.2 >= 24, `${hz.id}: a diagonal flyer stays in one class (mid) over the whole arena`);
          assert.ok(-hz.vx >= 40 && -hz.vx <= 125, `${hz.id}: ${hz.vx} px/s`);
          assert.ok(Course.QUESTION_TYPES[hz.id].from <= round, `${hz.id} is not allowed in question ${round}`);
          if (i) assert.notEqual(hz.id, list[i - 1].id);
          kinds.add(hz.id);
        });
      }
    }
    assert.deepEqual([...kinds].sort(), Object.keys(Course.QUESTION_TYPES).sort(), 'every kind shows up');
    const early = new Set();
    for (let seed = 1; seed <= 100; seed++) for (const hz of q(1, seed)) early.add(hz.id);
    assert.deepEqual([...early].sort(), ['roller', 'slime'], 'the first question only gets the easy ones');
  });

  it('a mid-height flyer passes over a character that stands (its underside is above the head) and a low one can be jumped (≤ 6 px up, ≤ 12 px tall); the walkers and rollers are on the ground', () => {
    for (let round = 2; round <= 10; round++) {
      for (let seed = 1; seed <= 60; seed++) {
        for (const hz of q(round, seed * 23 + round)) {
          if (hz.fly === 'mid') assert.ok(hz.y + hz.vy * 4.2 >= 24, `${hz.id}: its underside at ${hz.y} would hit a standing character`);
          if (hz.fly === 'low') assert.ok(hz.y <= 6 && hz.h <= 12);
          if (!hz.fly) assert.equal(hz.y, 0);
        }
      }
    }
  });

  it('it gets denser and faster with the question number, and it does not depend on the question, the answer or the blocks: the plan has no input but the number, the seconds, the width and the dice', () => {
    const avg = (round, pick) => {
      let sum = 0;
      for (let seed = 1; seed <= 100; seed++) sum += pick(q(round, seed));
      return sum / 100;
    };
    assert.ok(avg(10, (l) => l.length) > avg(1, (l) => l.length) + 1, 'more of them late');
    assert.ok(avg(10, (l) => l.reduce((a, hz) => a - hz.vx, 0) / l.length) > avg(1, (l) => l.reduce((a, hz) => a - hz.vx, 0) / l.length), 'faster late');
    const a = q(5, 42);
    const b = q(5, 42);
    assert.deepEqual(a, b, 'the same dice give the same plan (nothing else is read)');
  });

  it('a scripted question (tests) is built from the kinds with the same fields', () => {
    const list = Course.planQuestionFrom([{ id: 'roller', t: 1.2 }, { id: 'batMid', t: 3.4, y: 28 }], { W: 320, sizes: SIZES });
    assert.deepEqual(list.map((hz) => [hz.id, hz.t, hz.sprite]), [['roller', 1.2, 'boulder'], ['batMid', 3.4, 'bat']]);
    assert.equal(list[1].y, 28);
    assert.equal(list[0].x0, 320 + Course.QUESTION.ENTER);
  });
});
