/*
 * The course of the block runner (challenge 15): which obstacles and monsters come at the character — in the seconds of running between two questions, and (new) while a
 * question is up. Pure arithmetic — no drawing, no DOM, no network — so it can be tested on its own (tests/build/game-blocks-course.test.mjs, game-blocks-solvable.test.mjs)
 * and the game (game.js) only places what this returns.
 *
 * RUNNING (plan): a pattern is planned BY ARRIVAL TIME: it is set to reach the character at second T of the run, and its place in the world is worked out from how far the camera
 * will have scrolled by then. That keeps the time to react the same at every window size and lets the spacing be written in seconds: the parts of a pattern are `dt` seconds apart
 * and after a pattern there is always time to land and get ready for the next one (RECOVER). Patterns of several parts are the "set pieces" that ask for a rhythm of hops and ducks.
 *
 * QUESTION (planQuestion): the camera stands still while the blocks hang there, so the things that come at the character fly or walk in from the right edge by themselves
 * (a roller on the ground, a slime, a beetle, low / mid-height bats, a diagonal wasp). They never depend on the question, the answer or the place of the blocks (no hint), come with a warning
 * mark at the right edge before they enter, and are spaced so that — at every place of the arena — two of them never reach the same spot closer than SEPARATION seconds:
 * there is always room to dodge one, walk on, and jump to a block.
 *
 * The hazards (the keys are the sprite names of sprites.js):
 *   cactus (S small · T tall · C three together)   jump over            pipe (S short · T tall)   jump over              log   jump over
 *   pit (a gap in the ground, 34–52 px wide)       jump across          slime   walks at you — jump over it or STOMP it from above (the only one that can be)
 *   beetle  a faster walker with spikes on the shell — jump over it     bat (low · high)   flies at you: low → jump over, high → duck (↓) or jump
 *   boulder  rolls at you along the ground, faster than the world — jump over it
 *   wasp     a diagonal flyer: it dives from the sky to a low pass (jump), or climbs from the ground to head height (duck / jump)
 */
(() => {
  'use strict';

  /** How fast the world scrolls (game pixels per second of RUNNING; the time spent on a question does not count): it starts brisk and gains all the time. */
  const SPEED = { base: 150, gain: 4.5, max: 290 };
  const speedAt = (runSeconds) => Math.min(SPEED.max, SPEED.base + SPEED.gain * Math.max(0, runSeconds));

  const RECOVER = { min: 0.4, max: 0.7 }; // seconds between the end of one pattern and the next one (after the jump over the first has been made)
  const MIN_RECOVER = 0.34; // … and never less than this, however hard the question
  const FIRST = { min: 1.0, max: 1.3 }; // the first pattern of a stretch reaches the character after this many seconds
  const CALM = 0.9; // nothing is still on its way in the last 0.9 s before the question
  const MAX_PATTERNS = 7;

  /**
   * Patterns. `from` = the first round (question number) it may come in · `weight` = how often · `lvl` = 0 easy (rarer later), 1 normal, 2 hard (rarer early) · `after` = extra
   * seconds of room after it. `parts(rand, T)` returns the hazards of the pattern (T = the second at which its first part reaches the character):
   *   sprite, dt (seconds after the first part reaches the character), vw (world speed in px/s, negative = towards the character), y (px above the ground when it reaches
   *   the character), vy (px/s it climbs, negative = dives), fly ('low' | 'high' | 'dive' | 'rise'), w (a pit's width).
   */
  const rnd = (rand, a, b) => a + rand() * (b - a);
  const PATTERNS = {
    cactusS: { from: 1, weight: 3, lvl: 0, parts: () => [{ sprite: 'cactusS' }] },
    cactusT: { from: 2, weight: 2, lvl: 1, parts: () => [{ sprite: 'cactusT' }] },
    cactusC: { from: 3, weight: 2, lvl: 1, after: 0.12, parts: () => [{ sprite: 'cactusC' }] },
    pipeS: { from: 1, weight: 3, lvl: 0, parts: () => [{ sprite: 'pipeS' }] },
    pipeT: { from: 2, weight: 2, lvl: 1, parts: () => [{ sprite: 'pipeT' }] },
    log: { from: 1, weight: 2, lvl: 0, parts: () => [{ sprite: 'log' }] },
    pit: { from: 2, weight: 2, lvl: 1, after: 0.1, parts: (rand) => [{ sprite: 'pit', w: Math.round(rnd(rand, 34, 52)) }] },
    slime: { from: 1, weight: 3, lvl: 0, parts: () => [{ sprite: 'slime', vw: -22 }] },
    slimes: { from: 4, weight: 1, lvl: 1, after: 0.1, parts: () => [{ sprite: 'slime', vw: -22 }, { sprite: 'slime', vw: -22, dt: 0.2 }] },
    beetle: { from: 2, weight: 2, lvl: 1, parts: () => [{ sprite: 'beetle', vw: -50 }] },
    roller: { from: 2, weight: 2, lvl: 1, parts: (rand) => [{ sprite: 'boulder', vw: -Math.round(rnd(rand, 72, 92)) }] },
    batLow: { from: 2, weight: 2, lvl: 1, parts: (rand) => [{ sprite: 'bat', vw: -30, y: Math.round(rnd(rand, 2, 5)), fly: 'low' }] },
    batHigh: { from: 2, weight: 2, lvl: 1, parts: (rand) => [{ sprite: 'bat', vw: -30, y: Math.round(rnd(rand, 14, 16)), fly: 'high' }] },
    waspDive: { from: 3, weight: 1.6, lvl: 1, parts: (rand) => [{ sprite: 'wasp', vw: -60, y: Math.round(rnd(rand, 2, 5)), vy: -Math.round(rnd(rand, 34, 42)), fly: 'dive' }] },
    waspRise: {
      from: 4,
      weight: 1.4,
      lvl: 1,
      parts: (rand) => {
        const y = Math.round(rnd(rand, 14, 16));
        return [{ sprite: 'wasp', vw: -60, y, vy: Math.round(((y - 1) / 1.15) * 10) / 10, fly: 'rise' }];
      },
    },
    pipeSlime: { from: 3, weight: 1.5, lvl: 1, parts: () => [{ sprite: 'pipeS' }, { sprite: 'slime', vw: -22, dt: 0.48 }] },
    stairs: { from: 4, weight: 1, lvl: 1, after: 0.1, parts: () => [{ sprite: 'pipeS' }, { sprite: 'pipeT', dt: 0.12 }] },
    hop2: { from: 3, weight: 1.6, lvl: 1, parts: () => [{ sprite: 'cactusS' }, { sprite: 'cactusS', dt: 0.62 }] },
    logPipe: { from: 3, weight: 1.4, lvl: 1, parts: () => [{ sprite: 'log' }, { sprite: 'pipeS', dt: 0.58 }] },
    pitCactus: { from: 4, weight: 1.3, lvl: 2, parts: (rand) => [{ sprite: 'pit', w: Math.round(rnd(rand, 34, 44)) }, { sprite: 'cactusS', dt: 0.74 }] },
    duckJump: { from: 4, weight: 1.5, lvl: 2, parts: (rand) => [{ sprite: 'bat', vw: -30, y: Math.round(rnd(rand, 14, 16)), fly: 'high' }, { sprite: 'cactusS', dt: 0.74 }] },
    jumpDuck: { from: 4, weight: 1.5, lvl: 2, parts: (rand) => [{ sprite: 'pipeS' }, { sprite: 'bat', vw: -30, y: Math.round(rnd(rand, 14, 16)), fly: 'high', dt: 0.74 }] },
    batPair: { from: 5, weight: 1.3, lvl: 2, parts: (rand) => [{ sprite: 'bat', vw: -30, y: Math.round(rnd(rand, 2, 5)), fly: 'low' }, { sprite: 'bat', vw: -30, y: Math.round(rnd(rand, 14, 16)), fly: 'high', dt: 0.8 }] },
    rollTwin: { from: 5, weight: 1.3, lvl: 2, parts: () => [{ sprite: 'boulder', vw: -80 }, { sprite: 'boulder', vw: -80, dt: 0.56 }] },
    slimeBeetle: { from: 5, weight: 1.3, lvl: 2, parts: () => [{ sprite: 'slime', vw: -22 }, { sprite: 'beetle', vw: -50, dt: 0.55 }] },
    triple: { from: 6, weight: 1.3, lvl: 2, parts: () => [{ sprite: 'log' }, { sprite: 'cactusS', dt: 0.56 }, { sprite: 'pipeS', dt: 1.12 }] },
    gauntlet: { from: 7, weight: 1.2, lvl: 2, parts: (rand) => [{ sprite: 'cactusS' }, { sprite: 'bat', vw: -30, y: Math.round(rnd(rand, 14, 16)), fly: 'high', dt: 0.7 }, { sprite: 'log', dt: 1.4 }] },
  };
  const IDS = Object.keys(PATTERNS);

  /** Kinds of hazards (cactus, pipe, log, pit, slime, beetle, bat, boulder, wasp) — what the player sees; several patterns share one. */
  const kindOf = (sprite) => (sprite.startsWith('cactus') ? 'cactus' : sprite.startsWith('pipe') ? 'pipe' : sprite);

  /**
   * How far the camera has scrolled after t seconds when it starts at `v0` px/s, speeds up by at most `ramp` px/s² and wants to go at speedAt(runBefore + t):
   * { at(t) }. Numeric (1/60 s steps), the same law the game moves its camera by.
   */
  function distances({ v0 = 0, ramp = 420, runBefore = 0, horizon = 8 }) {
    const step = 1 / 60;
    const list = [0];
    let v = v0;
    let d = 0;
    for (let t = 0; t < horizon; t += step) {
      const want = speedAt(runBefore + t);
      v = v < want ? Math.min(want, v + ramp * step) : Math.max(want, v - 1200 * step);
      d += v * step;
      list.push(d);
    }
    return { at: (t) => list[Math.min(list.length - 1, Math.max(0, Math.round(t * 60)))] ?? 0 };
  }

  const pickWeighted = (pool, rand, weightOf) => {
    const total = pool.reduce((sum, id) => sum + weightOf(id), 0);
    let pick = rand() * total;
    for (const id of pool) {
      pick -= weightOf(id);
      if (pick <= 0) return id;
    }
    return pool[pool.length - 1];
  };
  /** The weight of a pattern in question `round`: the easy ones get rarer and the hard ones commoner as the questions go on. */
  const weightIn = (pattern, tight) => pattern.weight * (pattern.lvl === 0 ? 1 - 0.55 * tight : pattern.lvl === 2 ? 0.35 + 1.5 * tight : 1);

  /**
   * Plans the hazards of one stretch of running.
   *   round      the question that comes after this stretch (1 = the first): decides which patterns may appear and how tight they are
   *   runSeconds how long the stretch lasts
   *   camX       where the camera is now (world pixels) · playerX = where the character stands on the screen
   *   v0 / runBefore   the camera's speed now · seconds already run in this attempt (the speed grows with them)
   *   sizes      { sprite: { w, h } } collision sizes of the sprites (Art.hazards)
   *   rand       () => [0,1)
   *   recent     ids of the last patterns (kept by the game across stretches): none of them comes again straight away
   *   forced     (tests) a list of pattern ids to use in this order instead of drawing them
   * Returns { hazards: [...], ids: [pattern ids in order], arrivals: [seconds] }.
   */
  function plan({ round = 1, runSeconds = 6, camX = 0, playerX = 70, v0 = 0, runBefore = 0, sizes, rand = Math.random, recent = [], forced = null }) {
    const dist = distances({ v0, runBefore, horizon: runSeconds + 3 });
    const ids = [];
    const arrivals = [];
    const hazards = [];
    const limit = runSeconds - CALM; // the last hazard has passed the character by then
    const tight = Math.min(1, Math.max(0, (round - 1) / 9)); // 0 at the first question, 1 at the tenth
    let t = FIRST.min + rand() * (FIRST.max - FIRST.min);
    let n = 0;
    const history = [...recent];
    const place = (id, at0) => {
      const pattern = PATTERNS[id];
      const parts = pattern.parts(rand, at0);
      const made = [];
      let tail = at0;
      for (const part of parts) {
        const at = at0 + (part.dt ?? 0);
        const size = part.sprite === 'pit' ? { w: part.w, h: 0 } : sizes[part.sprite];
        const vw = part.vw ?? 0;
        const lead = camX + dist.at(at) + playerX; // where the character is in the world at second `at`
        const vy = part.vy ?? 0;
        made.push({
          pattern: id,
          sprite: part.sprite,
          kind: kindOf(part.sprite),
          fly: part.fly ?? null,
          cx: lead - vw * at,
          hw: size.w / 2,
          h: size.h,
          y: (part.y ?? 0) - vy * at, // vy ≠ 0: the height it has NOW is such that it has `part.y` when it reaches the character
          vy,
          vw,
          stomp: part.sprite === 'slime',
          at,
        });
        tail = Math.max(tail, at + (size.w / 2 + 6) / Math.max(40, speedAt(runBefore + at) - vw));
      }
      return { made, tail };
    };
    while (t <= limit && n < MAX_PATTERNS) {
      let id;
      let placed;
      if (forced?.length) {
        id = forced[n % forced.length];
        placed = place(id, t);
      } else {
        const pool = IDS.filter((candidate) => PATTERNS[candidate].from <= round && !history.slice(-2).includes(candidate));
        // only patterns that are over (landed, ready) before the end of the stretch
        const fits = new Map();
        for (const candidate of pool) {
          const attempt = place(candidate, t);
          if (attempt.tail <= limit) fits.set(candidate, attempt);
        }
        if (!fits.size) break;
        id = pickWeighted([...fits.keys()], rand, (candidate) => weightIn(PATTERNS[candidate], tight));
        placed = fits.get(id);
      }
      history.push(id);
      ids.push(id);
      arrivals.push(Math.round(t * 1000) / 1000);
      hazards.push(...placed.made);
      const pattern = PATTERNS[id];
      // room after a pattern: generous in the first questions (a hop every second, so a first-time player gets through them), shrinking quickly to the tight rhythm of the last ones
      const room = Math.max(1.35 - 0.95 * tight ** 0.7, 1.9 - 3 * tight);
      const recover = (RECOVER.min + rand() * (RECOVER.max - RECOVER.min)) * room + (pattern.after ?? 0);
      t = placed.tail + Math.max(MIN_RECOVER + (pattern.after ?? 0), recover);
      n += 1;
    }
    return { hazards, ids, arrivals };
  }

  /* ───────── while a question is up ───────── */

  /**
   * What flies or walks in from the right edge while a question is up (screen frame: the camera stands still). `vx` px/s (negative = leftwards), `y` px above the ground when
   * it enters, `vy` px/s it climbs, `fly`: 'low' (jump over) · 'mid' (passes over a character that stands — a jump into it hurts, so let it go by first). Whatever is diagonal stays
   * in ONE class over the whole arena (the glider of a wasp stays high): a hazard whose height crossed the head band would hit a character at one place and not at another, which cannot be read.
   * They are all slow enough to be seen ≥ 1.5 s before they can reach any block (together with the warning mark) and none of them is faster than a walk of the character by more than 90 px/s.
   */
  const QUESTION_TYPES = {
    roller: { from: 1, weight: 3, lvl: 0, make: (rand, k) => ({ sprite: 'boulder', vx: -Math.round(rnd(rand, 82, 94) + 14 * k), y: 0 }) },
    slime: { from: 1, weight: 2.4, lvl: 0, make: (rand, k) => ({ sprite: 'slime', vx: -Math.round(rnd(rand, 44, 54) + 10 * k), y: 0, stomp: true }) },
    batLow: { from: 2, weight: 2, lvl: 1, make: (rand, k) => ({ sprite: 'bat', vx: -Math.round(rnd(rand, 80, 92) + 14 * k), y: Math.round(rnd(rand, 3, 6)), fly: 'low' }) },
    batMid: { from: 2, weight: 2.2, lvl: 1, make: (rand, k) => ({ sprite: 'bat', vx: -Math.round(rnd(rand, 80, 92) + 14 * k), y: Math.round(rnd(rand, 26, 31)), fly: 'mid' }) },
    beetle: { from: 3, weight: 1.8, lvl: 1, make: (rand, k) => ({ sprite: 'beetle', vx: -Math.round(rnd(rand, 68, 78) + 12 * k), y: 0 }) },
    waspGlide: { from: 4, weight: 1.8, lvl: 2, make: (rand, k) => ({ sprite: 'wasp', vx: -Math.round(rnd(rand, 84, 94) + 10 * k), y: Math.round(rnd(rand, 41, 45)), vy: -Math.round(rnd(rand, 3, 4)), fly: 'mid' }) },
  };
  const QUESTION = {
    FIRST: { min: 1.0, max: 1.35 }, // seconds after the countdown starts: the first one is spawned (its warning mark shows WARN seconds earlier)
    GAP: { min: 1.3, max: 1.9, tight: 0.4 }, // seconds between two spawns (shorter with the question number)
    WARN: 0.85, // the warning mark at the right edge
    SEPARATION: 0.8, // two hazards never reach the same place of the arena closer than this (seconds)
    WIDTH: 360, // the widest arena (game pixels) the spacing is worked out for
    ENTER: 16, // px beyond the right edge where a hazard is created
  };

  /**
   * Plans what comes while a question is up.
   *   round      the question number (1 = the first): decides the types and how tight (speeds, gaps)
   *   seconds    how long the countdown lasts
   *   W          the width of the arena (game pixels)
   *   rand       () => [0,1)
   *   sizes      { sprite: { w, h } }
   * Returns [{ t (seconds after the countdown started), warnAt, id, sprite, kind, fly, vx, y, vy, hw, h, stomp, x0 }] in order of spawn.
   */
  function planQuestion({ round = 1, seconds = 20, W = QUESTION.WIDTH, rand = Math.random, sizes }) {
    const tight = Math.min(1, Math.max(0, (round - 1) / 9));
    const x0 = W + QUESTION.ENTER;
    const list = [];
    let t = rnd(rand, QUESTION.FIRST.min, QUESTION.FIRST.max);
    let previous = null;
    let guard = 0;
    while (t < seconds - 2.5 && guard++ < 60) {
      const pool = Object.keys(QUESTION_TYPES).filter((id) => QUESTION_TYPES[id].from <= round && id !== previous);
      const id = pickWeighted(pool, rand, (candidate) => weightIn(QUESTION_TYPES[candidate], tight));
      const spec = QUESTION_TYPES[id].make(rand, tight);
      const size = sizes[spec.sprite];
      const entry = { t, warnAt: Math.max(0, t - QUESTION.WARN), id, sprite: spec.sprite, kind: kindOf(spec.sprite), fly: spec.fly ?? null, vx: spec.vx, y: spec.y, vy: spec.vy ?? 0, hw: size.w / 2, h: size.h, stomp: Boolean(spec.stomp), x0 };
      // when does it pass x = 0 and x = W (the two ends of the arena): after every hazard before it and ≥ SEPARATION apart at both ends — or it is drawn again a little later
      const at = (hz, x) => hz.t + (hz.x0 - x) / -hz.vx;
      const ok = list.every((other) => at(entry, 0) - at(other, 0) >= QUESTION.SEPARATION && at(entry, W) - at(other, W) >= QUESTION.SEPARATION);
      if (!ok) {
        t += 0.25;
        continue;
      }
      list.push(entry);
      previous = id;
      t += rnd(rand, QUESTION.GAP.min, QUESTION.GAP.max) * Math.max(1 - QUESTION.GAP.tight * tight, 1.5 - 2.5 * tight);
    }
    return list;
  }

  /**
   * Plan questions: a test can script what flies in (`HL_GAME.config.questionCourse` = [{ id, t, vx?, y?, vy? }]) instead of the drawn list. Types are the keys of course.js QUESTION_TYPES.
   */
  function planQuestionFrom(list, { W, sizes }) {
    const x0 = W + QUESTION.ENTER;
    return list.map((item) => {
      const spec = { ...QUESTION_TYPES[item.id].make(() => 0.5, 0), ...item };
      const size = sizes[spec.sprite];
      return { t: item.t, warnAt: Math.max(0, item.t - QUESTION.WARN), id: item.id, sprite: spec.sprite, kind: kindOf(spec.sprite), fly: spec.fly ?? null, vx: spec.vx, y: spec.y, vy: spec.vy ?? 0, hw: size.w / 2, h: size.h, stomp: Boolean(spec.stomp), x0 };
    });
  }

  const api = { SPEED, RECOVER, MIN_RECOVER, FIRST, CALM, PATTERNS, IDS, QUESTION, QUESTION_TYPES, speedAt, distances, plan, planQuestion, planQuestionFrom, kindOf };
  (typeof window !== 'undefined' ? window : globalThis).BLK_COURSE = api;
})();
