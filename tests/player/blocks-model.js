/*
 * A learner for the block runner (challenge 15) that only DODGES — used by the fairness checks (tests/build/game-blocks-solvable.test.mjs, tests/player/blocks-fair.e2e.mjs) and by the
 * blocks-* browser tests that have to get through the hazards. It is a plain script (no imports) that publishes BLK_BOT, so it runs in Node (the pure model) and inside the game page (the bot).
 *
 * MODEL: the character's jump is the game's own law (game.js movePlayer, 1/60 s steps): a takeoff at 250 px/s, gravity 520 while the key is held and the character still rises, 1500 otherwise,
 * the rise cut to 120 px/s when the key is let go. A hazard hurts when the character's box (feet … feet + 18, or + 11 while ducking) overlaps its box (y … y + h) at the same time as |dx| < w/2 + 2.
 * `solve` finds out whether the hazards that are coming can be passed at all — by standing, ducking (only on the ground) or jumping with any hold — and WITH HOW MUCH ROOM FOR TIMING ERROR (every
 * collision window is made `delta` frames longer on both sides).
 *
 * BOT: a dodger with a human's limits: a hazard is only noticed 150–250 ms after it appears on the screen, its timing is perceived with an error, the keys are pressed and let go with a jitter.
 * In a question it also reads for a while, walks under a block and jumps to hit it when that is safe.
 */
(() => {
  'use strict';
  const STEP = 1 / 60;
  const PHYS = { v: 250, gHold: 520, gFall: 1500, cut: 120, top: 18, duckTop: 11, halfW: 4, lift: 56, block: 20, walkMax: 120, friction: 950 };
  const HOLDS = [30, 20, 14, 10, 7, 5, 3, 2, 1, 0]; // frames the jump key is held, the longest first (a person takes the big jump when it is enough)

  /** Heights (px above the ground) after each step of a jump until it lands (the last entry is 0). `held` frames counted from the takeoff step. */
  const cache = new Map();
  function takeoff(held) {
    if (cache.has(held)) return cache.get(held);
    const list = flightFrom(0, PHYS.v, true, held);
    cache.set(held, list);
    return list;
  }
  function flightFrom(h, vu, isHeld, heldLeft) {
    const out = [];
    for (let s = 0; s < 240; s++) {
      if (isHeld && s >= heldLeft) {
        isHeld = false;
        if (vu > PHYS.cut) vu = PHYS.cut;
      }
      const g = vu > 0 && isHeld ? PHYS.gHold : PHYS.gFall;
      vu -= g * STEP;
      h += vu * STEP;
      if (h <= 0) {
        out.push(0);
        break;
      }
      out.push(h);
    }
    return out;
  }
  const apexOf = (held) => Math.max(...takeoff(held));

  /**
   * The collision windows of hazards, in frames from now (frame 1 = the next step): { f0, f1, bottom, top, pit }.
   * `hazards`: [{ x (screen centre), w, h, y, vy, vw, kind }] · `camV` px/s the world scrolls · `px`, `pvx` where the character is and how fast it walks (px, px/s).
   */
  function windowsOf(hazards, { camV = 0, px, pvx = 0, shift = () => 0 }) {
    const out = [];
    for (const hz of hazards) {
      const pit = hz.kind === 'pit';
      const side = pit ? hz.w / 2 - 4 : hz.w / 2 - 2 + PHYS.halfW;
      if (side <= 0) continue;
      const dx0 = hz.x - px;
      const rel = hz.vw - camV - pvx; // px/s of the hazard relative to the character
      let ta;
      let tb;
      if (Math.abs(rel) < 1e-6) {
        if (Math.abs(dx0) >= side) continue;
        ta = 0;
        tb = 1e3;
      } else {
        const t1 = (-side - dx0) / rel;
        const t2 = (side - dx0) / rel;
        ta = Math.min(t1, t2);
        tb = Math.max(t1, t2);
      }
      if (tb < 0) continue;
      const sh = shift(hz);
      const f0 = Math.max(1, Math.floor(ta * 60) + sh);
      const f1 = Math.ceil(tb * 60) + sh;
      if (f1 < 1) continue;
      let bottom = hz.y;
      let top = hz.y + hz.h;
      if (hz.vy) {
        const lo = Math.max(0, hz.y + hz.vy * Math.max(0, ta));
        const hi = Math.max(0, hz.y + hz.vy * Math.min(tb, 3));
        bottom = Math.min(lo, hi);
        top = Math.max(lo, hi) + hz.h;
      }
      out.push({ f0, f1, bottom, top, pit });
    }
    return out;
  }

  /**
   * Can the character get through `windows`? Returns { ok[f] (ground at frame f is safe standing or ducking), stand[f], solvable[f] (from the ground at frame f the rest can be passed),
   * canJump(t, hold) → the landing frame or -1 }. `delta` frames of room are added to both ends of every window.
   */
  function analyse(windows, delta = 0, horizon = 600, canDuck = true) {
    const end = Math.min(horizon, windows.reduce((m, w) => Math.max(m, w.f1 + delta), 0) + 2);
    const standBad = new Uint8Array(end + 2);
    const duckBad = new Uint8Array(end + 2);
    const at = Array.from({ length: end + 2 }, () => []);
    for (const w of windows) {
      for (let f = Math.max(0, w.f0 - delta); f <= Math.min(end, w.f1 + delta); f++) {
        at[f].push(w);
        if (w.pit) standBad[f] = duckBad[f] = 1;
        else if (w.top > 1) {
          if (PHYS.top > w.bottom + 1) standBad[f] = 1;
          if (PHYS.duckTop > w.bottom + 1) duckBad[f] = 1;
        }
      }
    }
    if (!canDuck) duckBad.set(standBad); // (while a question is up the game has no duck)
    const groundOk = (f) => f > end || !(standBad[f] && duckBad[f]);
    const hits = (f, h) => {
      if (f > end) return false;
      for (const w of at[f]) if (!w.pit && h < w.top - 1 && h + PHYS.top > w.bottom + 1) return true;
      return false;
    };
    const solvable = new Uint8Array(end + 62);
    solvable.fill(1, end + 1);
    const jumpFrom = (t, hold) => {
      // takeoff at frame t: frames t … t+len-2 are in the air, t+len-1 is the landing (a ground frame). Returns the landing frame, or -1 when it hits something on the way.
      const list = takeoff(hold);
      for (let s = 0; s < list.length - 1; s++) if (hits(t + s, list[s])) return -1;
      return t + list.length - 1;
    };
    const overlaps = (t, hold) => {
      const list = takeoff(hold);
      for (let s = 0; s < list.length - 1; s++) if (t + s <= end && at[t + s].length) return true;
      return false;
    };
    for (let f = end; f >= 0; f--) {
      if (!groundOk(f)) {
        solvable[f] = 0;
        continue;
      }
      let ok = solvable[f + 1] === 1;
      for (let i = 0; !ok && i < HOLDS.length; i++) {
        if (!overlaps(f + 1, HOLDS[i])) continue;
        const land = jumpFrom(f + 1, HOLDS[i]);
        if (land >= 0 && (land > end || solvable[land])) ok = true;
      }
      solvable[f] = ok ? 1 : 0;
    }
    return { end, solvable, stand: (f) => f > end || !standBad[f], ok: groundOk, jumpFrom, hits, overlaps, solvableAt: (f) => (f > end ? true : solvable[f] === 1) };
  }

  /** Is the whole set of windows passable from the ground now (frame 0)? With `delta` frames of room. */
  const passable = (windows, delta = 0) => {
    const a = analyse(windows, delta);
    return a.solvable[0] === 1;
  };
  /** The most room for timing error (in frames) with which `windows` can be passed: 0 … max, or -1 when they cannot be passed even exactly. */
  function margin(windows, max = 12) {
    if (!passable(windows, 0)) return -1;
    let lo = 0;
    let hi = max;
    while (lo < hi) {
      const mid = Math.ceil((lo + hi) / 2);
      if (passable(windows, mid)) lo = mid;
      else hi = mid - 1;
    }
    return lo;
  }

  /**
   * The next move from the ground: { t (frame), hold } of the jump to take, or { duck: true }, or {} to carry on. The jump chosen is the middle of the frames at which it still works
   * (so a mistimed press has room on both sides), with the longest hold that works.
   */
  function nextMove(windows, delta, holds = HOLDS, minRoom = 6, canDuck = true) {
    if (!windows.length) return { ok: true };
    const a = analyse(windows, delta, 600, canDuck);
    // does the next stretch of the ground need a duck?
    let duck = false;
    for (let f = 1; f <= 10; f++) if (!a.stand(f) && a.ok(f)) duck = true;
    // a path on the ground alone (standing / ducking)? Then no jump is needed.
    let groundOnly = true;
    for (let f = 1; f <= a.end; f++) if (!a.ok(f)) groundOnly = false;
    if (groundOnly) return { ok: true, duck };
    if (a.solvable[0] !== 1) return { ok: false, duck: false };
    // the SHORTEST jump that leaves `minRoom` frames to press it in: a long jump lands where hazards are still out of sight
    let best = null;
    for (const hold of [...holds].sort((x, y) => x - y)) {
      const valid = [];
      for (let t = 1; t <= a.end; t++) {
        if (!a.ok(t - 1) && t > 1) break; // the ground before the takeoff must be passable
        if (!a.overlaps(t, hold)) continue;
        const land = a.jumpFrom(t, hold);
        if (land >= 0 && a.solvableAt(land)) valid.push(t);
      }
      if (!valid.length) continue;
      const move = { ok: true, t: valid[Math.floor((valid.length - 1) / 2)], hold, first: valid[0], last: valid[valid.length - 1], room: valid.length, duck };
      if (valid.length >= minRoom) return move;
      if (!best || move.room > best.room) best = move;
    }
    return best ?? { ok: false, duck };
  }

  /**
   * In the air with the jump key still held: how many more frames to hold it. The options are tried from the one closest to `plan` (frames) outwards; null when none of them
   * gets through (the learner then lets the plan stand).
   */
  function holdLeft(windows, delta, state, plan) {
    const a = analyse(windows, delta);
    const order = Array.from({ length: 31 }, (_, i) => i).sort((x, y) => Math.abs(x - plan) - Math.abs(y - plan) || x - y);
    for (const left of order) {
      const list = flightFrom(state.h, state.vu, true, left);
      let ok = true;
      for (let s = 0; s < list.length - 1; s++) if (a.hits(1 + s, list[s])) ok = false;
      if (ok && a.solvableAt(list.length)) return left;
    }
    return null;
  }

  const api = { STEP, PHYS, HOLDS, takeoff, flightFrom, apexOf, windowsOf, analyse, passable, margin, nextMove, holdLeft };
  (typeof window !== 'undefined' ? window : globalThis).BLK_MODEL = api;
})();
