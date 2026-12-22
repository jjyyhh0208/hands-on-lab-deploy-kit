/*
 * Sound of the arcade fighter game (challenge 14): short WebAudio beeps and noise bursts made in code — no audio files.
 * Rules: nothing plays before the first click / key press of the player, nothing plays while muted or while the tab is hidden, and the shots are kept quiet.
 *   const sound = ARCADE_AUDIO.create(() => muted);  sound.unlock();  sound.sfx.boom('M');
 * (bridge.js remembers every AudioContext created here, so a test can read the states and suspends them when the tab is hidden.)
 */
(() => {
  'use strict';
  function create(isMuted) {
    const audio = { ctx: null, master: null, noise: null };
    const last = {};

    function unlock() {
      if (isMuted()) return;
      if (!audio.ctx) {
        const Ctx = window.AudioContext || window.webkitAudioContext;
        if (!Ctx) return;
        try {
          audio.ctx = new Ctx();
          audio.master = audio.ctx.createGain();
          audio.master.gain.value = 0.5;
          audio.master.connect(audio.ctx.destination);
          const length = audio.ctx.sampleRate; // one second of noise, reused by every explosion
          audio.noise = audio.ctx.createBuffer(1, length, audio.ctx.sampleRate);
          const data = audio.noise.getChannelData(0);
          for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
        } catch {
          audio.ctx = null;
          return;
        }
      }
      if (audio.ctx.state === 'suspended' && !document.hidden) audio.ctx.resume().catch(() => {});
    }
    const ready = () => !isMuted() && audio.ctx && !document.hidden && audio.ctx.state !== 'closed';
    /** Do not repeat a sound sooner than `gap` ms (many explosions in one frame are one sound). */
    const allow = (name, gap) => {
      const now = performance.now();
      if (now - (last[name] ?? -1e9) < gap) return false;
      last[name] = now;
      return true;
    };
    function tone(freq, { to = freq, dur = 0.12, type = 'sine', gain = 0.2, at = 0 } = {}) {
      if (!ready()) return;
      const ctx = audio.ctx;
      const start = ctx.currentTime + at;
      const osc = ctx.createOscillator();
      const amp = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, start);
      if (to !== freq) osc.frequency.exponentialRampToValueAtTime(Math.max(20, to), start + dur);
      amp.gain.setValueAtTime(0.0001, start);
      amp.gain.exponentialRampToValueAtTime(gain, start + 0.01);
      amp.gain.exponentialRampToValueAtTime(0.0001, start + dur);
      osc.connect(amp);
      amp.connect(audio.master);
      osc.start(start);
      osc.stop(start + dur + 0.03);
    }
    function burst({ dur = 0.3, gain = 0.25, from = 2400, to = 200, at = 0 } = {}) {
      if (!ready() || !audio.noise) return;
      const ctx = audio.ctx;
      const start = ctx.currentTime + at;
      const source = ctx.createBufferSource();
      source.buffer = audio.noise;
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(from, start);
      filter.frequency.exponentialRampToValueAtTime(Math.max(60, to), start + dur);
      const amp = ctx.createGain();
      amp.gain.setValueAtTime(gain, start);
      amp.gain.exponentialRampToValueAtTime(0.0001, start + dur);
      source.connect(filter);
      filter.connect(amp);
      amp.connect(audio.master);
      source.start(start);
      source.stop(start + dur + 0.05);
    }

    const sfx = {
      shoot: () => allow('shoot', 160) && tone(880, { to: 420, dur: 0.05, type: 'square', gain: 0.018 }),
      hit: () => allow('hit', 45) && tone(300, { to: 180, dur: 0.04, type: 'square', gain: 0.04 }),
      boom: (size = 'M') => {
        if (!allow(`boom${size}`, size === 'S' ? 50 : 90)) return;
        const big = size === 'L' ? 1 : size === 'M' ? 0.6 : 0.35;
        burst({ dur: 0.25 + 0.5 * big, gain: 0.1 + 0.2 * big, from: 3000, to: 140 });
        tone(120, { to: 40, dur: 0.2 + 0.3 * big, type: 'triangle', gain: 0.12 + 0.15 * big });
      },
      hurt: () => allow('hurt', 120) && (tone(220, { to: 90, dur: 0.22, type: 'sawtooth', gain: 0.16 }), burst({ dur: 0.18, gain: 0.12, from: 1500, to: 200 })),
      pick: () => [660, 880, 1175].forEach((freq, index) => tone(freq, { dur: 0.09, type: 'triangle', gain: 0.16, at: index * 0.05 })),
      heal: () => [523, 659, 784, 1047].forEach((freq, index) => tone(freq, { dur: 0.16, type: 'triangle', gain: 0.18, at: index * 0.07 })),
      right: () => [784, 988, 1319].forEach((freq, index) => tone(freq, { dur: 0.18, type: 'sine', gain: 0.2, at: index * 0.08 })),
      wrong: () => {
        tone(300, { to: 60, dur: 0.6, type: 'sawtooth', gain: 0.2 });
        burst({ dur: 0.7, gain: 0.3, from: 3200, to: 100 });
      },
      bomb: () => {
        burst({ dur: 0.7, gain: 0.3, from: 4000, to: 120 });
        tone(90, { to: 30, dur: 0.6, type: 'triangle', gain: 0.25 });
      },
      warn: () => allow('warn', 200) && tone(440, { dur: 0.08, type: 'square', gain: 0.05 }),
      tick: () => tone(520, { dur: 0.05, type: 'sine', gain: 0.1 }),
      win: () => [523, 659, 784, 1047, 1319].forEach((freq, index) => tone(freq, { dur: 0.22, type: 'triangle', gain: 0.2, at: index * 0.11 })),
    };
    return { unlock, sfx, get context() { return audio.ctx; } };
  }
  window.ARCADE_AUDIO = { create };
})();
