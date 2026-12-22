/*
 * Sound of the block runner (challenge 15): every sound is made on the spot with WebAudio (oscillators and a little noise) — no sound file, and nothing
 * that imitates a known game's effects or music. The AudioContext is only created after the first key press or click (browsers need a user gesture), the
 * mute button stops new sounds, and bridge.js suspends the context while the tab is hidden.
 */
(() => {
  'use strict';
  let ctx = null;
  let master = null;
  let muted = false;
  let count = 0;
  let started = 0; // sounds that really began (not asked while muted, not before the first gesture, not while the context is suspended)
  const log = [];

  const AudioCtor = window.AudioContext || window.webkitAudioContext;

  /** Creates (or resumes) the context. Call it from a user gesture. */
  function unlock() {
    if (!AudioCtor) return false;
    if (!ctx) {
      ctx = new AudioCtor();
      master = ctx.createGain();
      master.gain.value = 0.55;
      master.connect(ctx.destination);
    }
    if (ctx.state === 'suspended' && document.visibilityState === 'visible') ctx.resume().catch(() => {});
    return true;
  }
  const ready = () => Boolean(ctx) && !muted && ctx.state === 'running';

  /** One tone: `freq` (Hz, may glide to `to`), `dur` seconds, a wave, a volume and a start delay. */
  function tone({ freq, to, dur = 0.12, type = 'square', vol = 0.18, at = 0 }) {
    if (!ready()) return;
    started += 1;
    const t0 = ctx.currentTime + at;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (to) osc.frequency.exponentialRampToValueAtTime(Math.max(1, to), t0 + dur);
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.exponentialRampToValueAtTime(vol, t0 + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(gain).connect(master);
    osc.start(t0);
    osc.stop(t0 + dur + 0.03);
  }
  function noise({ dur = 0.1, vol = 0.12, at = 0, low = 400 }) {
    if (!ready()) return;
    started += 1;
    const t0 = ctx.currentTime + at;
    const frames = Math.max(1, Math.floor(ctx.sampleRate * dur));
    const buffer = ctx.createBuffer(1, frames, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < frames; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / frames);
    const source = ctx.createBufferSource();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();
    filter.type = 'lowpass';
    filter.frequency.value = low;
    gain.gain.value = vol;
    source.buffer = buffer;
    source.connect(filter).connect(gain).connect(master);
    source.start(t0);
  }

  const SOUNDS = {
    jump: () => tone({ freq: 300, to: 620, dur: 0.16, type: 'square', vol: 0.1 }),
    land: () => noise({ dur: 0.07, vol: 0.09, low: 500 }),
    step: () => noise({ dur: 0.03, vol: 0.035, low: 900 }),
    bonk: () => {
      tone({ freq: 190, to: 70, dur: 0.16, type: 'triangle', vol: 0.3 });
      noise({ dur: 0.08, vol: 0.12, low: 700 });
    },
    coin: () => {
      tone({ freq: 988, dur: 0.07, type: 'square', vol: 0.1 });
      tone({ freq: 1319, dur: 0.3, type: 'square', vol: 0.1, at: 0.07 });
    },
    fanfare: () => {
      [523, 659, 784, 1047].forEach((freq, i) => tone({ freq, dur: 0.13, type: 'square', vol: 0.09, at: i * 0.085 }));
      tone({ freq: 1047, dur: 0.4, type: 'triangle', vol: 0.12, at: 0.34 });
      tone({ freq: 784, dur: 0.4, type: 'triangle', vol: 0.08, at: 0.34 });
    },
    victory: () => {
      [523, 659, 784, 659, 784, 1047, 1319].forEach((freq, i) => tone({ freq, dur: 0.14, type: 'square', vol: 0.09, at: i * 0.1 }));
      tone({ freq: 1319, dur: 0.6, type: 'triangle', vol: 0.13, at: 0.7 });
    },
    wrong: () => {
      tone({ freq: 392, to: 330, dur: 0.18, type: 'sawtooth', vol: 0.11 });
      tone({ freq: 330, to: 262, dur: 0.2, type: 'sawtooth', vol: 0.11, at: 0.18 });
      tone({ freq: 262, to: 98, dur: 0.5, type: 'sawtooth', vol: 0.1, at: 0.38 });
    },
    timeup: () => {
      tone({ freq: 220, dur: 0.18, type: 'square', vol: 0.12 });
      tone({ freq: 165, dur: 0.4, type: 'square', vol: 0.12, at: 0.2 });
    },
    tick: () => tone({ freq: 880, dur: 0.05, type: 'square', vol: 0.05 }),
    click: () => tone({ freq: 660, dur: 0.05, type: 'triangle', vol: 0.1 }),
    /** A hazard went by: a short blip that climbs with the number of dodges in a row (`combo`). */
    dodge: (combo = 1) => tone({ freq: 620 + 55 * Math.min(8, combo), dur: 0.07, type: 'square', vol: 0.05 }),
    /** Something is about to fly in from the right edge while a question is up: a soft double blip (quiet, so it does not talk over reading). */
    warn: () => {
      tone({ freq: 420, dur: 0.05, type: 'triangle', vol: 0.06 });
      tone({ freq: 520, dur: 0.07, type: 'triangle', vol: 0.06, at: 0.07 });
    },
    near: () => {
      tone({ freq: 740, to: 1480, dur: 0.12, type: 'triangle', vol: 0.1 });
      tone({ freq: 1480, dur: 0.1, type: 'square', vol: 0.06, at: 0.1 });
    },
    stomp: () => {
      tone({ freq: 220, to: 90, dur: 0.1, type: 'square', vol: 0.12 });
      tone({ freq: 520, to: 1040, dur: 0.12, type: 'triangle', vol: 0.09, at: 0.06 });
    },
    hurt: () => {
      tone({ freq: 300, to: 110, dur: 0.22, type: 'sawtooth', vol: 0.13 });
      noise({ dur: 0.1, vol: 0.12, low: 900 });
    },
    heal: () => [660, 880, 1175].forEach((freq, i) => tone({ freq, dur: 0.09, type: 'triangle', vol: 0.09, at: i * 0.07 })),
    down: () => {
      tone({ freq: 330, to: 70, dur: 0.6, type: 'sawtooth', vol: 0.11 });
      tone({ freq: 247, to: 60, dur: 0.7, type: 'triangle', vol: 0.1, at: 0.2 });
    },
  };

  window.BLK_SOUND = {
    unlock,
    play(name, arg) {
      const sound = SOUNDS[name];
      if (!sound) return;
      count += 1;
      log.push(name);
      if (log.length > 60) log.shift();
      try {
        sound(arg);
      } catch {}
    },
    setMuted(value) {
      muted = Boolean(value);
    },
    get muted() {
      return muted;
    },
    /** For tests: how many sounds were asked for, how many really began, the last names, and the state of the context. */
    get played() {
      return count;
    },
    get started() {
      return started;
    },
    get log() {
      return [...log];
    },
    get state() {
      return ctx ? ctx.state : 'none';
    },
  };
})();
