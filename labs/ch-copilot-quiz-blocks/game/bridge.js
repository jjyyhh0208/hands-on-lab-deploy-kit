/*
 * HL bridge of the block runner — runs INSIDE the game page (labs/ch-copilot-quiz-blocks/game/index.html) and talks to the challenge page
 * (assets/player/game-session.js) with postMessage. Same protocol (v2) as the other game challenges (docs/game-challenge.md):
 *   game → page  { hl:'game', v:2, type, … }: ready · start {rounds} · round {round, qid} · judge {req, round, qid, lane | timeout:true} · pass · fail · victory · error {code, message}
 *   page → game  { hl:'host', v:2, type, … }: attempt {order, layout, bestRounds} · attempt-error {message} · verdict {req, correct, timeout?, answer, explanation, wrong?, ended?, best? | error} · wait {message} · rtt {ms}
 *   (`wrong` · `ended`: with lives — the wrong answers of the run so far, this one included, and whether this verdict ended the run. `ended: false` on a wrong answer = the server forgave it: the run goes on.)
 * The ANSWERS ARE NOT IN THE BROWSER: the page hands over the question order and the choice layout of an attempt, the game asks for a verdict for every block that is
 * hit (or for the time that ran out), the server judges. This file also remembers every AudioContext (tests read HL_GAME.audio), suspends the sound while the tab is
 * hidden and keeps the events the game sent (tests read HL_GAME.events).
 */
(() => {
  'use strict';
  const events = [];
  const standalone = window.parent === window;
  const targetOrigin = location.origin === 'null' ? '*' : location.origin;
  const listeners = new Set();

  /* ───────── audio: every context is remembered so it can be checked, suspended and resumed ───────── */
  const audio = { contexts: [], suspendedByUs: new Set() };
  const NativeAudio = window.AudioContext || window.webkitAudioContext;
  if (NativeAudio) {
    const Tracked = function (...args) {
      const context = new NativeAudio(...args);
      audio.contexts.push(context);
      return context;
    };
    Tracked.prototype = NativeAudio.prototype;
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

  let attempt = null; // { order: [question id …], layout: [[…]] | null } for the next play-through, given by the page
  let attemptNote = '';
  let hostBest = 0; // rounds of the best attempt, when the page tells (attempt.bestRounds)
  let reqSeq = 0;
  const pending = new Map();
  const notify = (detail) => listeners.forEach((listener) => listener(detail));
  const isRow = (row) => Array.isArray(row) && row.length === 4 && row.every((n) => Number.isInteger(n) && n >= 0 && n < 4);

  const hl = {
    version: 2,
    events,
    state: null, // the game's live state (set by the game through attach())
    standalone,
    /**
     * Tests may change these before a run starts (the real values are in the game: roundSeconds = game.maxSecondsPerRound of the lab).
     * runSeconds = how long the character runs between two questions (6); hazards = false lets nothing come at the character, neither while running nor while a question is up (tests of the quiz part);
     * questionHazards = false only silences what flies in during a question; questionCourse = a list [{ id, t, vx?, y?, vy? }] (course.js QUESTION_TYPES) that flies in at those seconds of the countdown instead of the drawn ones;
     * seed ≠ 0 draws the same course every time; course = a list of pattern ids (course.js) that come in this order instead of drawn ones; hp = hearts at the start (1–3).
     */
    config: { roundSeconds: 20, runSeconds: 6, hazards: true, questionHazards: true, questionCourse: null, seed: 0, course: null, hp: 3 },
    audio: {
      /** AudioContext states, e.g. ['running'] (tests read this). */
      states: () => audio.contexts.map((context) => context.state),
      suspend: suspendAudio,
      resume: resumeAudio,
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
    /** Tests: one row per judged round { round, rttMs (hit → verdict), waitedMs (how long the game had to wait for the verdict after its own animation), timeout }. */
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
    /** An event that only this game and its tests know about (hp lost, down …): it is kept in `events` but NOT sent to the page (the shared protocol has no such message). */
    record(type, data = {}) {
      events.push({ hl: 'game', v: 2, type, local: true, ...data });
    },
    /** The question order and choice layout of the next play-through (and forget it: the next one is fetched by the page when the run starts). */
    takeAttempt() {
      const taken = attempt;
      attempt = null;
      notify({ type: 'attempt-changed' });
      return taken;
    },
    /**
     * Asks the page (and the server behind it) about one round: `lane` = the block that was hit (its place on screen), or `timeout: true` when the time ran out.
     * Resolves { correct, timeout, answer, explanation, wrong?, ended?, best }; rejects { code, message }.
     */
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
      const layout = Array.isArray(data.layout) && data.layout.length === data.order.length && data.layout.every(isRow) ? data.layout : null;
      attempt = { order: data.order, layout };
      attemptNote = '';
      // the most rounds the learner got right in one attempt so far (the page sends it with every attempt: 0 when there is no record; it only grows)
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
        request.resolve({
          correct: Boolean(data.correct),
          timeout: data.timeout === true,
          answer: Number(data.answer),
          explanation: String(data.explanation ?? ''),
          // lives (`game.lives`): the wrong answers of this run so far and whether this verdict ended the run; absent = the first wrong answer ends it
          ...(Number.isInteger(data.wrong) ? { wrong: data.wrong } : {}),
          ...(typeof data.ended === 'boolean' ? { ended: data.ended } : {}),
          best,
        });
      }
    }
  });

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      suspendAudio();
      notify({ type: 'hidden' });
    } else {
      resumeAudio();
      notify({ type: 'visible' });
    }
  });
  window.addEventListener('blur', () => notify({ type: 'blur' }));
})();
