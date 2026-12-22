/*
 * HL bridge of the arcade fighter quiz — runs INSIDE the game page (labs/ch-copilot-quiz-space/game/index.html) and talks to the challenge page
 * (assets/player/game-session.js) with postMessage. Same protocol (v2) as the other game challenges (docs/game-challenge.md):
 *   game → page  { hl:'game', v:2, type, … }: ready · start {rounds} · round {round, qid} (the countdown of a question starts: the page gets the server's round ticket) · judge {req, round, qid, lane | timeout:true} · pass · fail · victory · error {code, message}
 *   page → game  { hl:'host', v:2, type, … }: attempt {order, bestRounds?} · attempt-error {message} · verdict {req, correct, timeout?, answer, explanation, best? | error} · wait {message}
 * The ANSWERS ARE NOT IN THE BROWSER: the page hands over the question order of an attempt, the game asks for a verdict when the fighter touches a heal pack, the server judges.
 * This file also remembers every AudioContext (tests read HL_GAME.audio), suspends the sound while the tab is hidden and keeps the last events.
 */
(() => {
  'use strict';
  const events = [];
  const standalone = window.parent === window;
  const targetOrigin = location.origin === 'null' ? '*' : location.origin;
  const listeners = new Set();

  /* ───────── audio: every context is remembered so it can be checked, suspended and resumed ───────── */
  const audio = { contexts: [], oscillators: 0, suspendedByUs: new Set() };
  const NativeAudio = window.AudioContext || window.webkitAudioContext;
  if (NativeAudio) {
    const proto = NativeAudio.prototype;
    const createOscillator = proto.createOscillator;
    proto.createOscillator = function (...args) {
      audio.oscillators += 1;
      return createOscillator.apply(this, args);
    };
    const Tracked = function (...args) {
      const context = new NativeAudio(...args);
      audio.contexts.push(context);
      return context;
    };
    Tracked.prototype = proto;
    window.AudioContext = Tracked;
    window.webkitAudioContext = Tracked;
  }
  const suspendAudio = () => {
    for (const context of audio.contexts) {
      if (context.state === 'running') {
        audio.suspendedByUs.add(context);
        context.suspend().catch(() => {});
      }
    }
  };
  const resumeAudio = () => {
    for (const context of audio.suspendedByUs) context.resume().catch(() => {});
    audio.suspendedByUs.clear();
  };

  let attempt = null; // { order: [question id …] } for the next play-through, given by the page
  let attemptNote = '';
  let hostBest = 0; // rounds of the best attempt, when the page tells (attempt.bestRounds)
  let locked = false;
  let reqSeq = 0;
  const pending = new Map();
  const notify = (detail) => listeners.forEach((listener) => listener(detail));

  const hl = {
    version: 2,
    events,
    state: null, // the game's live state (set by the game through attach())
    standalone,
    audio: {
      get oscillators() {
        return audio.oscillators;
      },
      /** AudioContext states, e.g. ['running'] (tests read this). */
      states: () => audio.contexts.map((context) => context.state),
      suspend: suspendAudio,
      resume: resumeAudio,
    },
    get locked() {
      return locked;
    },
    setLocked(on) {
      locked = Boolean(on);
    },
    get hasAttempt() {
      return Boolean(attempt);
    },
    get attemptNote() {
      return attemptNote;
    },
    /** Questions of the attempt the page handed over for the next play-through (0 while there is none): the game shows THIS number, not a fixed one. */
    get attemptRounds() {
      return attempt ? attempt.order.length : 0;
    },
    /** Tests: one row per judged shot { round, rttMs (shot → verdict), stallMs (wait after the animation), shownMs (shot → result on screen), late }. */
    metrics: { rounds: [] },
    get hostBest() {
      return hostBest;
    },
    attach(state) {
      hl.state = state;
    },
    on(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    emit(type, data = {}) {
      const message = { hl: 'game', v: 2, type, ...data };
      events.push(message);
      if (standalone) return;
      try {
        window.parent.postMessage(message, targetOrigin);
      } catch {}
    },
    /** The question order of the next play-through (and forget it: the next one is fetched by the page when the run starts). */
    takeAttempt() {
      const taken = attempt;
      attempt = null;
      notify({ type: 'attempt-changed' });
      return taken ? taken.order : null;
    },
    /** Asks the page (and the server behind it) whether `lane` is the right choice of question `qid`. Resolves { correct, answer, explanation }; rejects { code, message }. */
    judge(payload) {
      const req = ++reqSeq;
      return new Promise((resolve, reject) => {
        pending.set(req, { resolve, reject });
        hl.emit('judge', { req, ...payload });
      });
    },
  };
  window.HL_GAME = hl;

  window.addEventListener('message', (event) => {
    const data = event.data;
    if (!data || data.hl !== 'host' || event.source !== window.parent || (location.origin !== 'null' && event.origin !== location.origin)) return;
    if (data.type === 'attempt' && Array.isArray(data.order) && data.order.every((id) => Number.isInteger(id))) {
      attempt = { order: data.order };
      attemptNote = '';
      // optional: the most rounds the learner got right in one attempt so far (the page tells when the game asks for it: ready.features ['bestRounds']; it only grows)
      if (Number.isInteger(data.bestRounds) && data.bestRounds >= 0) hostBest = Math.max(hostBest, data.bestRounds);
      notify({ type: 'attempt-changed' });
    } else if (data.type === 'attempt-error') {
      attempt = null;
      attemptNote = String(data.message || '문제를 불러오지 못했어요. 다시 시도하는 중이에요…');
      notify({ type: 'attempt-changed' });
    } else if (data.type === 'wait') {
      if (pending.size) notify({ type: 'wait', message: String(data.message || '정답을 확인하는 중이에요…') });
    } else if (data.type === 'verdict') {
      const request = pending.get(data.req);
      if (!request) return;
      pending.delete(data.req);
      if (data.error) request.reject(data.error);
      else {
        // `best` {kind, text} comes only with the verdict that ENDS an attempt: what it meant for the best score (docs/game-challenge.md)
        const best = data.best && typeof data.best.text === 'string' ? { kind: String(data.best.kind ?? ''), text: data.best.text.slice(0, 200) } : null;
        request.resolve({ correct: Boolean(data.correct), ...(data.timeout ? { timeout: true } : {}), answer: Number(data.answer), explanation: String(data.explanation ?? ''), best });
      }
    }
  });

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      suspendAudio();
      notify({ type: 'hidden' });
    } else {
      resumeAudio();
    }
  });
  window.addEventListener('blur', () => notify({ type: 'blur' }));
})();
