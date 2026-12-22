/*
 * The learner (see blocks-model.js): BLK_BOT.create(options) → { tick(), result(), stop() }. Call tick() about every frame while the game runs; it reads HL_GAME.state and presses real
 * key events (keydown / keyup on window) — never anything the game does not offer a person. Options (defaults are an average person):
 *   dMin, dMax  seconds before a hazard that appeared on the screen is noticed (0.15 … 0.25) · sigma  seconds of error in the perceived timing of a hazard (0.03)
 *   pressJit    frames of jitter when pressing a key (1.5) · holdJit  frames of error in how long the jump key is held (1)
 *   delta       frames of room the bot asks for around every hazard (3 = 50 ms) · read  [min, max] seconds spent reading before it walks (1.5 … 3.5) · readDelay  extra seconds before a hazard that
 *               appears WHILE it reads is noticed (0.2: the eyes are on the question)
 *   target      'random' | 0…3 (the block it walks to) | null (none: it only dodges and stands; `setTarget` names one later) · seed · step (frames between two looks, 1) · stompSlimes (false)
 *   autoNext    true (default): it clicks "다음 문제" itself and stops at the end of an attempt (the fake-clock runs) · false: the browser tests click, and it goes on with the next attempt
 *   emit        (code, on) => … gets the key presses instead of window events (the browser tests press the keys through the browser themselves)
 * A perfect learner is dMin = dMax = sigma = pressJit = holdJit = 0, read = [0, 0], delta = 0.
 */
(() => {
  'use strict';
  const M = window.BLK_MODEL;
  const mulberry32 = (a) => () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  function create(options = {}) {
    const o = { dMin: 0.15, dMax: 0.25, sigma: 0.03, pressJit: 1.5, holdJit: 1, delta: 3, read: [1.5, 3.5], readDelay: 0.2, target: 'random', seed: 1, step: 1, ...options };
    const rnd = mulberry32(o.seed * 7919 + 13);
    const gauss = () => {
      const u = Math.max(1e-9, rnd());
      return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rnd());
    };
    const HL = window.HL_GAME;
    const memo = new Map();
    const down = {};
    let ownTicks = 0;
    let cardTicks = 0;
    let sched = null; // the press that is planned: { base (tick of the planned takeoff − 1), tick (when the learner really presses), hold, n }
    let duckUntil = 0;
    let releaseAt = -1; // tick at which the jump key is let go
    let q = null; // the question being worked on
    let seen = 0; // events already looked at
    let outcome = null;
    const log = { questions: [], hurts: [], rounds: 0, times: [], wrongs: 0 };

    const key = (code, on) => {
      if ((down[code] || false) === on) return;
      down[code] = on;
      if (typeof o.emit === 'function') o.emit(code, on);
      else window.dispatchEvent(new KeyboardEvent(on ? 'keydown' : 'keyup', { code, bubbles: true, cancelable: true }));
    };
    const releaseAll = () => {
      for (const code of ['Space', 'ArrowDown', 'ArrowLeft', 'ArrowRight']) key(code, false);
      releaseAt = -1;
    };

    /** The hazards the learner knows about: on the screen for longer than its reaction time. */
    function known(s, now) {
      const out = [];
      for (const hz of s.hazards) {
        if (hz.state !== 'live') continue;
        if (hz.x - hz.w / 2 > s.view.W + 2) continue; // not on the screen yet
        let m = memo.get(hz.id);
        if (!m) {
          const reading = q !== null && s.sub === 'play' && now - q.start < q.read; // eyes on the question: a hazard is noticed later
          m = { seen: now, wait: Math.round((o.dMin + rnd() * (o.dMax - o.dMin) + (reading ? o.readDelay : 0)) * 60), shift: Math.round(gauss() * o.sigma * 60) };
          memo.set(hz.id, m);
        }
        if (now - m.seen >= m.wait) out.push({ ...hz, _m: m });
      }
      return out;
    }

    function dodge(s, now, { holds, walking = false } = {}) {
      const p = s.player;
      const wins = M.windowsOf(known(s, now), { camV: s.speed, px: p.x, pvx: walking ? p.vx : 0, shift: (hz) => hz._m.shift });
      const duckable = s.sub === 'run';
      if (!p.onGround) {
        // in the air with the key held: how long to hold it may be changed when something new came into sight (a shorter jump lands before it)
        if (down.Space) {
          const left = M.holdLeft(wins, o.delta, { h: s.view.gy - p.y, vu: -p.vy }, Math.max(0, releaseAt - now));
          if (left !== null) releaseAt = now + left;
          if (now >= releaseAt) key('Space', false);
        }
        return wins;
      }
      const move = M.nextMove(wins, o.delta, holds, 6, duckable);
      // ducking: down a little before the hazard and kept down a little after it (a person does not time a duck to the frame)
      if (move.duck && duckable) duckUntil = Math.max(duckUntil, now + 6);
      if (move.t !== undefined && !move.duck) duckUntil = 0;
      key('ArrowDown', duckable && now < duckUntil);
      if (move.t !== undefined && !move.duck) {
        // the press is scheduled for the middle of the frames at which the jump works, plus the learner's own timing error (late or early), and kept until it is made
        const base = now + move.t - 1;
        if (!sched || Math.abs(sched.base - base) > 3 || sched.hold !== move.hold) sched = { base, tick: base + Math.round(gauss() * o.pressJit), hold: move.hold, n: Math.max(0, Math.min(30, move.hold + Math.round(gauss() * o.holdJit))) };
        if (now >= sched.tick - (o.step - 1) / 2) {
          key('Space', true);
          releaseAt = now + sched.n;
          if (sched.n === 0) key('Space', false);
          sched = null;
        }
      } else if (!move.ok && wins.some((w) => w.f0 <= 9 && !w.pit && w.bottom < 17 && !(p.duck))) {
        // no way through that the learner can see: the biggest jump it has
        key('Space', true);
        releaseAt = now + 30;
      } else if (down.Space && now >= releaseAt) key('Space', false);
      if (move.t === undefined) sched = null;
      return wins;
    }

    function question(s, now) {
      const p = s.player;
      if (!q || q.round !== s.round) {
        q = {
          round: s.round,
          start: now,
          read: Math.round((o.read[0] + rnd() * (o.read[1] - o.read[0])) * 60),
          pick: Math.floor(rnd() * 4), // the block it walks to when the target is 'random'
          hurts: log.hurts.length,
        };
        log.questions.push(q);
      }
      // a jump to hit the block is the best way out of anything that comes — when the first moments of it are free
      const wins = M.windowsOf(known(s, now), { camV: 0, px: p.x, pvx: p.vx, shift: (hz) => hz._m.shift });
      const target = o.target === 'random' ? q.pick : o.target;
      const block = target === null || target === undefined ? null : s.blocks[Number(target)];
      if (!block) {
        // no block named: only dodge and stand (the test decides when to go)
        key('ArrowRight', false);
        key('ArrowLeft', false);
        dodge(s, now, { holds: [8, 7, 6, 5, 3, 2, 1, 0], walking: true });
        return;
      }
      const reading = now - q.start < q.read;
      const dx = block.x - p.x;
      const remaining = dx - (p.vx * Math.abs(p.vx)) / (2 * 950);
      const atBlock = Math.abs(dx) < 4 && Math.abs(p.vx) < 25 && p.onGround;
      if (!reading && !atBlock && p.onGround) {
        const want = Math.abs(remaining) < 3 ? 0 : Math.sign(remaining);
        key('ArrowRight', want > 0);
        key('ArrowLeft', want < 0);
      } else if (atBlock || reading) {
        key('ArrowRight', false);
        key('ArrowLeft', false);
      }
      if (atBlock && !reading) {
        const a = M.analyse(wins, 2);
        const full = M.takeoff(30);
        let safe = true;
        for (let f = 0; f < 12; f++) if (a.hits(1 + f, full[f])) safe = false;
        if (safe) {
          key('Space', true);
          releaseAt = now + 30;
          return;
        }
      }
      // otherwise dodge with jumps that stay below the blocks (a hop of 32 px at most, else the head would hit a wrong block on the way)
      dodge(s, now, { holds: [8, 7, 6, 5, 3, 2, 1, 0], walking: true });
    }

    function tick() {
      const s = HL.state;
      ownTicks += 1;
      const now = s.ticks ?? ownTicks;
      for (; seen < HL.events.length; seen++) {
        const e = HL.events[seen];
        if (e.type === 'hurt') log.hurts.push({ ...e, tick: now });
        else if (e.type === 'round') log.times.push({ round: e.round, start: now, end: null });
        else if (e.type === 'pass' || e.type === 'fail') {
          const last = log.times.at(-1);
          if (last && last.end === null) last.end = now;
          if (e.type === 'pass') log.rounds += 1;
        }
        if (e.type === 'victory') outcome = outcome ?? { kind: 'victory', right: e.right ?? null };
        else if (e.type === 'fail' && e.carryOn) log.wrongs += 1; // a wrong answer the server forgave (the lives of the game): the run goes on after the card
        else if (e.type === 'fail') outcome = outcome ?? { kind: e.timeout ? 'timeout' : 'wrong', round: e.round };
        else if (e.type === 'down') outcome = outcome ?? { kind: 'down', round: e.round, inQuestion: Boolean(e.inQuestion) };
        else if (e.type === 'start' && o.autoNext === false) outcome = null; // (the tests of the browser play attempt after attempt)
      }
      if (outcome) {
        releaseAll();
        return { done: true, outcome };
      }
      const card = s.sub === 'card' ? ['overlay-correct', 'overlay-miss'].find((id) => document.getElementById(id)?.classList.contains('visible')) : null;
      if (card) {
        cardTicks += 1;
        releaseAll();
        if (o.autoNext !== false && cardTicks > 30) {
          document.getElementById(card === 'overlay-correct' ? 'btn-next' : 'btn-next-miss').click();
          cardTicks = 0;
        }
        return { done: false };
      }
      cardTicks = 0;
      if (s.sub === 'run') {
        q = null;
        dodge(s, now);
      } else if (s.sub === 'play') question(s, now);
      else releaseAll();
      if (releaseAt >= 0 && now >= releaseAt) {
        key('Space', false);
        releaseAt = -1;
      }
      return { done: false };
    }

    return {
      tick,
      stop: releaseAll,
      /** The block (0–3) to walk to and hit; null = only dodge. */
      setTarget(pos) {
        o.target = pos;
      },
      result() {
        return {
          outcome,
          rounds: log.rounds,
          wrongs: log.wrongs,
          hurts: log.hurts.map(({ reason, round, pattern, q: inQ, phase, hp }) => ({ reason, round, pattern, q: Boolean(inQ), phase, hp })),
          questions: log.questions.length,
          seconds: log.times.filter((t) => t.end !== null).map((t) => ({ round: t.round, secs: Math.round(((t.end - t.start) / 60) * 100) / 100 })),
        };
      },
    };
  }

  window.BLK_BOT = { create };
})();
