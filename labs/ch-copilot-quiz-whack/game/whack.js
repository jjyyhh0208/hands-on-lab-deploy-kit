/*
 * Whack-a-mole quiz (challenge 13) — the game AND its bridge to the challenge page (assets/player/game-session.js), in one file.
 *
 * The ANSWERS ARE NOT HERE. The page asks the server for an attempt (10 of the 30 questions in random order, the choices of every question in a
 * random order too) and hands it to this game (host message `attempt {order, layout}`). When the player taps a mole the game asks the page to have
 * the server judge it (`judge {req, round, qid, lane}` → host message `verdict`), where `lane` is the position of the choice on screen (1st..4th mole sign).
 * The question goes out at the moment of the tap and the hit plays while the answer is on its way; the result shows when both are done (nothing is counted
 * before the server says "right"; the next question is only prepared meanwhile). The page asks the server for the attempt as soon as the title card is up.
 * A right answer comes back with its explanation; a wrong one with the right choice, the explanation and a last line on why the picked choice is not it —
 * for that one question only. The answers of the other questions stay on the server (docs/game-whack.md, "정답 노출").
 *
 * TIME LIMIT (lab.json game.maxSecondsPerRound = 10): every question has SECONDS seconds. The countdown starts when the moles can be tapped; the game tells the
 * page (`round {round, qid}`) so the SERVER starts its own clock — the bar on the screen is only a picture of it. When the bar runs out the game sends
 * `judge {req, round, qid, timeout: true}` (no lane): the server answers a time-out like a wrong answer (`verdict.timeout`), with the right choice and the explanation.
 *
 * Game → page messages  { hl:'game', v:2, type, … }: ready · start {rounds} · round {round, qid} · judge {req, round, qid, lane | timeout} · victory · error {code, message}.
 * Page → game messages  { hl:'host', v:2, type, … }: attempt {order, layout} · attempt-error {message} · verdict {req, correct, timeout?, answer?, explanation?, study? | error} · wait {message}.
 * Test hooks: window.HL_GAME = { events, state, audio: { states(), oscillators }, locked, clock }; window.HL_WHACK_SECONDS (before load) changes the length of the bar only — the server keeps its own limit.
 */
(() => {
  'use strict';

  const ROUNDS = 10;
  const CHOICES = 4;
  const HOLES = 9;
  const SECONDS = Number(window.HL_WHACK_SECONDS) > 0 ? Number(window.HL_WHACK_SECONDS) : 10; // the time limit of one question (the same number as lab.json game.maxSecondsPerRound)
  const WARN_SECONDS = 3; // the last seconds: the bar and the number change colour (and pulse, unless motion is reduced)
  const TICK_MS = 100;
  const MIN_READ_MS = 2400; // an explanation stays this long before "다음 문제" works: nobody races through the reading (and the server's per-round minimum has room)
  const ARM_MS = 700; // moles can be tapped this long after they came up
  // The server is asked the moment a mole is tapped; the hit (mallet 0.36 s + squash) plays while the answer is on its way, and the result is shown when the
  // hit is over — a fast server costs nothing, a slow one only costs what is left. "정답을 확인하는 중…" shows only if the answer is still missing then.
  const HIT_MS = 420;
  const HIT_REDUCED_MS = 120; // reduced motion: no mallet, just a short beat so the tap and the result are not the same instant
  const SLOW_NOTE_MS = 9000;
  const ROAM_MS = [3400, 5200]; // a mole dips and comes back in another hole after this long (unless motion is off)
  const DIP_MS = 340;
  const PICK_NOTE = `정답이 적힌 두더지를 눌러요. 키보드는 숫자 1~4 예요. 한 문제에 ${SECONDS}초예요.`;

  const standalone = window.parent === window;
  const coverMode = standalone && /[?&]cover\b/.test(location.search);
  const events = [];
  const $ = (id) => document.getElementById(id);
  const rand = (min, max) => min + Math.random() * (max - min);
  const pickFrom = (list) => list[Math.floor(Math.random() * list.length)];

  const bank = new Map((window.WHACK_QUESTIONS ?? []).map((question) => [question.id, question]));

  const clock = { begin: 0, tick: 0, deadline: 0 }; // the countdown of the question on screen (a picture of the server's clock)

  const S = {
    phase: 'loading', // loading | title | play | asking | right | over | win | fatal
    attempt: null, // the next play-through's { order, layout }, given by the page
    attemptNote: '',
    questions: [], // the running attempt: [{ qid, text, shown: [choice text on screen …] }]
    round: 0,
    done: [], // right answers of this attempt: [{ n, text, picked, explanation }]
    miss: null, // the wrong answer that ended the attempt
    armedAt: 0,
    still: false,
    keyboard: false,
    muted: false,
    unlocked: false,
    token: 0,
    waitMsg: false, // the page said something about the connection while a verdict is pending (it replaces "정답을 확인하는 중…")
    bestRounds: 0, // my best run so far, in rounds (from the page, raised by what this page plays): "내 최고 N문제"
    lastBest: null, // what the attempt that just ended meant for the best score: { kind, text } from the page (told with the verdict that ends the attempt)
    preparedIndex: -1, // the round whose signs were built while the server was still judging the one before (test hook)
    timing: null, // the last tap, in ms since it: { sent, got, shown, checkingAt } — `got` (answer arrived), `shown` (result on screen), `checkingAt` ("확인하는 중…" on screen) are 0 until they happen (test hook)
  };

  /* ───────── the bridge ───────── */
  const hl = {
    version: 2,
    events,
    state: S,
    standalone,
    audio: {
      get oscillators() {
        return audio.oscillators;
      },
      states: () => audio.contexts.map((context) => context.state),
    },
    get locked() {
      return S.phase === 'asking';
    },
    /** test hooks: the length of the bar and what is left of it (ms; null when no countdown runs) */
    clock: {
      seconds: SECONDS,
      get left() {
        return clock.deadline ? Math.max(0, Math.round(clock.deadline - performance.now())) : null;
      },
      get state() {
        return timerNode.dataset.state;
      },
    },
    /** test hook: the sign elements of the question made ready while the server was judging (not on the screen yet) */
    get prepared() {
      return prepared ? prepared.built.map((mole) => mole.el) : [];
    },
  };
  window.HL_GAME = hl;

  function emit(type, data = {}) {
    const message = { hl: 'game', v: 2, type, ...data };
    events.push(message);
    if (standalone) return;
    try {
      window.parent.postMessage(message, location.origin === 'null' ? '*' : location.origin);
    } catch {}
  }

  let reqSeq = 0;
  const pending = new Map();
  const ask = (payload) =>
    new Promise((resolve, reject) => {
      const req = ++reqSeq;
      pending.set(req, { resolve, reject });
      emit('judge', { req, ...payload });
    });

  window.addEventListener('message', (event) => {
    const data = event.data;
    if (!data || data.hl !== 'host' || event.source !== window.parent || (location.origin !== 'null' && event.origin !== location.origin)) return;
    if (data.type === 'attempt' && Array.isArray(data.order)) {
      S.attempt = { order: data.order, layout: Array.isArray(data.layout) ? data.layout : null };
      S.attemptNote = '';
      if (Number.isInteger(data.bestRounds) && data.bestRounds > S.bestRounds) S.bestRounds = Math.min(ROUNDS, data.bestRounds);
      renderStreak();
      syncButtons();
    } else if (data.type === 'attempt-error') {
      S.attempt = null;
      S.attemptNote = String(data.message || '문제를 불러오지 못했어요. 다시 시도하는 중이에요…');
      syncButtons();
    } else if (data.type === 'wait') {
      if (pending.size) {
        S.waitMsg = true;
        note(String(data.message || '정답을 확인하는 중이에요…'));
      }
    } else if (data.type === 'verdict') {
      const request = pending.get(data.req);
      if (!request) return;
      pending.delete(data.req);
      if (data.error) request.reject(data.error);
      else
        request.resolve({
          correct: Boolean(data.correct),
          timeout: Boolean(data.timeout),
          answer: Number.isInteger(data.answer) ? data.answer : null,
          explanation: String(data.explanation ?? ''),
          best: data.best && typeof data.best.text === 'string' ? { kind: String(data.best.kind ?? ''), text: data.best.text.slice(0, 200) } : null,
        });
    }
  });

  /* the page's light/dark choice (html[data-theme]) is followed; without one the system decides */
  const mirrorTheme = () => {
    try {
      const theme = window.parent.document.documentElement.getAttribute('data-theme');
      if (theme) document.documentElement.setAttribute('data-theme', theme);
      else document.documentElement.removeAttribute('data-theme');
    } catch {}
  };
  if (!standalone) {
    mirrorTheme();
    try {
      new MutationObserver(mirrorTheme).observe(window.parent.document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    } catch {}
  }

  /* ───────── sound: short WebAudio blips, only after the first tap or key, stopped when the tab is hidden ───────── */
  const audio = { contexts: [], ctx: null, oscillators: 0, suspendedByUs: false };
  const NativeAudio = window.AudioContext || window.webkitAudioContext;
  try {
    S.muted = localStorage.getItem('hl-whack-muted') === '1';
  } catch {}

  function audioContext() {
    if (!NativeAudio || !S.unlocked) return null;
    if (!audio.ctx) {
      try {
        audio.ctx = new NativeAudio();
        audio.contexts.push(audio.ctx);
      } catch {
        return null;
      }
    }
    return audio.ctx;
  }
  function tone(freq, start, duration, { type = 'sine', gain = 0.16, slide = 0 } = {}) {
    if (S.muted || document.hidden) return;
    const ctx = audioContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    audio.oscillators += 1;
    const t0 = ctx.currentTime + start;
    const osc = ctx.createOscillator();
    const amp = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (slide) osc.frequency.exponentialRampToValueAtTime(Math.max(40, freq * slide), t0 + duration);
    amp.gain.setValueAtTime(0.0001, t0);
    amp.gain.exponentialRampToValueAtTime(gain, t0 + 0.012);
    amp.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
    osc.connect(amp).connect(ctx.destination);
    osc.start(t0);
    osc.stop(t0 + duration + 0.03);
  }
  const NOTES = [523.25, 659.25, 783.99, 1046.5, 1318.5];
  const sfx = {
    pop: () => tone(420, 0, 0.08, { slide: 1.6, gain: 0.1 }),
    tap: () => tone(240, 0, 0.07, { type: 'triangle', slide: 0.6 }),
    right: () => NOTES.slice(0, 3).forEach((freq, i) => tone(freq, i * 0.09, 0.17)),
    wrong: () => tone(210, 0, 0.3, { type: 'sawtooth', gain: 0.09, slide: 0.55 }),
    win: () => NOTES.forEach((freq, i) => tone(freq, i * 0.11, 0.22)),
  };
  const unlock = () => {
    if (S.unlocked) return;
    S.unlocked = true;
    if (!S.muted) audioContext();
  };
  for (const type of ['pointerdown', 'keydown', 'touchend', 'click']) window.addEventListener(type, unlock, { capture: true, passive: true });

  /* ───────── DOM ───────── */
  const app = $('app');
  const field = $('field');
  const hudN = $('hud-n');
  const hudDots = $('hud-dots');
  const stillButton = $('btn-still');
  const soundButton = $('btn-sound');
  const cards = { start: $('card-start'), feedback: $('card-feedback'), over: $('card-over'), win: $('card-win'), fatal: $('card-fatal') };
  const sr = $('sr');
  const timerNode = $('timer');
  const timerFill = $('timer-fill');
  const timerSec = $('timer-sec');
  let noteNode = $('note');
  let noteTimer = 0;

  const holes = [];
  let view = null; // the 3D scene (whack-scene.js), created at the end of this file
  for (let h = 0; h < HOLES; h++) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'wk-hole';
    button.dataset.hole = String(h);
    button.tabIndex = h === 0 ? 0 : -1;
    button.innerHTML = '<span class="wk-hole__window"></span>'; // the hole itself is 3D (whack-scene.js); this button is its touch/keyboard target and carries the mole's sign
    field.append(button);
    holes.push({ el: button, win: button.querySelector('.wk-hole__window'), mole: null, reserved: null, rect: { left: 0, top: 0, width: 0, height: 0 } });
  }
  for (let i = 0; i < ROUNDS; i++) hudDots.append(document.createElement('i'));
  $('hud-total').textContent = String(ROUNDS);
  for (const node of document.querySelectorAll('[data-rounds]')) node.textContent = String(ROUNDS); // the number of questions comes from one place
  for (const node of document.querySelectorAll('[data-seconds]')) node.textContent = String(SECONDS); // so does the time limit

  let moles = []; // the 4 moles of the question on screen: { idx (position/number), text, el, hole, state, nextAt }

  const say = (text) => {
    sr.textContent = '';
    setTimeout(() => (sr.textContent = text), 30);
  };
  function note(text, ms = 0) {
    clearTimeout(noteTimer);
    noteNode.textContent = text;
    noteNode.classList.toggle('is-on', Boolean(text));
    if (text && ms) noteTimer = setTimeout(() => noteNode.classList.remove('is-on'), ms);
  }

  function setPhase(phase) {
    S.phase = phase;
    app.dataset.phase = phase;
    if (phase !== 'play' && phase !== 'asking') stopClock('idle'); // no question on screen: no bar
  }
  function showCard(name) {
    for (const [key, card] of Object.entries(cards)) card.hidden = key !== name;
    if (name === 'start') $('btn-start').focus({ preventScroll: true });
  }

  function labelHole(h) {
    const hole = holes[h];
    const mole = hole.mole;
    const out = mole && mole.state === 'up';
    hole.el.dataset.empty = out ? 'false' : 'true';
    hole.el.setAttribute('aria-label', out ? `구멍 ${h + 1}: ${mole.idx + 1}번 보기 ${mole.text}` : `구멍 ${h + 1}: 비어 있어요`);
  }
  holes.forEach((_, h) => labelHole(h));

  function setMoleState(mole, state) {
    mole.state = state;
    mole.el.dataset.state = state;
    view.setState(mole.idx, state);
    labelHole(mole.hole);
  }

  function renderHud() {
    hudN.textContent = String(Math.min(S.round + 1, ROUNDS));
    [...hudDots.children].forEach((dot, i) => {
      dot.className = i < S.done.length ? 'is-done' : i === S.round && S.phase !== 'over' ? 'is-now' : '';
    });
    renderStreak();
  }
  /** "지금 N문제 연속 정답 · 내 최고 N문제": the rounds right in a row in this run, and the best run (the server keeps the best score; this is its round count). */
  function renderStreak() {
    const node = $('streak');
    if (!node) return;
    node.textContent = `지금 ${S.done.length}문제 연속 정답 · ${S.bestRounds > 0 ? `내 최고 ${S.bestRounds}문제` : '내 최고 기록은 아직 없어요'}`;
  }

  /* ───────── buttons that wait for the server's next question set ───────── */
  function syncButtons() {
    const ready = Boolean(S.attempt) || coverMode;
    const label = (text) => (ready ? text : S.attemptNote || '문제를 불러오는 중…');
    for (const [id, text] of [['btn-start', '시작하기'], ['btn-retry', '다시 도전하기'], ['btn-again', '한 번 더 해 보기']]) {
      const button = $(id);
      button.disabled = !ready || (standalone && !coverMode);
      button.textContent = standalone && !coverMode ? '챌린지 화면에서 시작해요' : label(text);
    }
    $('start-note').textContent = standalone && !coverMode ? '이 게임은 챌린지 화면에서만 할 수 있어요. 문제를 서버가 채점해요.' : S.attemptNote;
  }

  /* ───────── the countdown of one question ───────── */
  function paintClock(leftMs) {
    const left = Math.max(0, leftMs);
    timerFill.style.setProperty('--wk-left', (left / (SECONDS * 1000)).toFixed(3));
    const secs = String(Math.ceil(left / 1000));
    if (timerSec.textContent !== secs) timerSec.textContent = secs;
  }
  /** Stops the countdown (the bar stays where it is). `state`: 'hold' (a verdict is on its way) · 'idle' (no question on screen: the bar is hidden). */
  function stopClock(state = 'hold') {
    clearTimeout(clock.begin);
    clearInterval(clock.tick);
    clock.begin = 0;
    clock.tick = 0;
    clock.deadline = 0;
    timerNode.dataset.state = state;
  }
  /**
   * A new question: a full bar at once; the countdown itself starts when the moles can be tapped (`delayMs` from now). A beginner has to read the question AND four
   * signs, and nothing can be tapped before the moles are up, so that first second is not taken from the limit. The page is told (`round`) at that moment:
   * the server starts its own clock then, and judges a request that comes later than the limit (+ a few seconds for the connection) as a time-out.
   */
  function armClock(delayMs, round, qid) {
    stopClock('ready');
    paintClock(SECONDS * 1000);
    if (coverMode) return;
    const token = S.token;
    clock.begin = setTimeout(() => {
      if (S.token !== token || S.phase !== 'play') return;
      clock.deadline = performance.now() + SECONDS * 1000;
      timerNode.dataset.state = 'run';
      emit('round', { round, qid });
      let warned = false;
      clock.tick = setInterval(() => {
        if (S.token !== token || S.phase !== 'play') return stopClock('hold');
        const left = clock.deadline - performance.now();
        paintClock(left);
        if (left <= WARN_SECONDS * 1000) {
          timerNode.dataset.state = 'warn';
          if (!warned) {
            warned = true;
            say(`남은 시간 ${WARN_SECONDS}초`);
          }
        }
        if (left <= 0) timeUp();
      }, TICK_MS);
    }, Math.max(0, delayMs));
  }

  /* ───────── one question ───────── */
  function clearMoles() {
    for (const hole of holes) {
      hole.mole = null;
      hole.reserved = null;
      hole.win.replaceChildren();
    }
    moles = [];
    view.clearMoles();
    holes.forEach((_, h) => labelHole(h));
  }

  /** The signs of one question, built but not on the screen: 4 random holes, one mole (= sign) per choice, in the order the server's layout gave. */
  function buildRound(index) {
    const question = S.questions[index];
    const free = [...holes.keys()].sort(() => Math.random() - 0.5).slice(0, CHOICES);
    const built = free.map((h, idx) => {
      const el = document.createElement('span');
      el.className = 'wk-mole';
      el.dataset.c = String(idx); // sign number = the position the server's layout gave the choice; only the hole is random
      el.dataset.state = 'down';
      const text = question.shown[idx];
      el.innerHTML = `<span class="wk-sign${text.length > 10 ? ' is-long' : ''}"><i class="wk-sign__n">${idx + 1}</i><span class="wk-sign__t"></span></span>`;
      el.querySelector('.wk-sign__t').textContent = text;
      return { idx, text, el, hole: h, state: 'down', nextAt: Infinity };
    });
    return { index, question, built };
  }
  /* While the server is still judging a tap, the NEXT question is made ready (nothing on the screen changes and nothing counts yet: no score, no progress,
     no round number — all of that waits for the server's "right"). A wrong answer throws it away. */
  let prepared = null;
  function prepareRound(index) {
    prepared = index < ROUNDS ? buildRound(index) : null;
    S.preparedIndex = prepared ? index : -1;
  }
  function dropPrepared() {
    prepared = null;
    S.preparedIndex = -1;
  }

  function startRound(index) {
    S.round = index;
    S.token += 1;
    setPhase('play');
    const question = S.questions[index];
    const round = prepared && prepared.index === index && prepared.question === question ? prepared : buildRound(index);
    dropPrepared();
    $('q-tag').textContent = `문제 ${index + 1}`;
    $('q-text').textContent = question.text;
    $('hint').textContent = PICK_NOTE;
    renderHud();
    clearMoles();
    for (const mole of round.built) {
      moles.push(mole);
      holes[mole.hole].mole = mole;
      holes[mole.hole].win.append(mole.el);
      view.placeMole(mole.idx, mole.hole);
    }
    holes.forEach((_, h) => labelHole(h));
    const token = S.token;
    moles.forEach((mole, k) =>
      setTimeout(() => {
        if (S.token !== token) return;
        setMoleState(mole, 'up');
        mole.nextAt = performance.now() + rand(...ROAM_MS) + k * 400;
      }, 60 + k * 90),
    );
    S.armedAt = performance.now() + ARM_MS + 4 * 90;
    armClock(S.armedAt - performance.now(), index + 1, question.qid);
    sfx.pop();
    say(`문제 ${index + 1}. ${question.text}`);
  }

  /* a mole that is up for a while dips and comes back in another hole: nobody is penalised for a mole that was gone */
  function roam(now) {
    if (S.phase !== 'play' || S.still || S.keyboard || document.hidden) return;
    for (const mole of moles) {
      if (mole.state !== 'up' || now < mole.nextAt) continue;
      const targets = [...holes.keys()].filter((h) => !holes[h].mole && !holes[h].reserved);
      if (!targets.length) continue;
      const target = pickFrom(targets);
      const from = mole.hole;
      const token = S.token;
      holes[target].reserved = mole;
      setMoleState(mole, 'down');
      setTimeout(() => {
        if (S.token !== token) return;
        holes[from].mole = null;
        holes[target].reserved = null;
        holes[target].mole = mole;
        mole.hole = target;
        holes[target].win.append(mole.el);
        view.placeMole(mole.idx, target);
        labelHole(from);
        requestAnimationFrame(() => {
          if (S.token !== token) return;
          setMoleState(mole, 'up');
          mole.nextAt = performance.now() + rand(...ROAM_MS);
        });
      }, DIP_MS);
    }
  }
  setInterval(() => roam(performance.now()), 250);

  function choose(mole) {
    if (S.phase !== 'play' || !mole || performance.now() < S.armedAt) return;
    submit(mole);
  }
  /** The countdown ran out: the question is sent without a choice — the server counts it as a wrong answer (`timeout`) and tells the right choice. */
  function timeUp() {
    if (S.phase !== 'play') return;
    submit(null);
  }

  /** `mole` = the tapped one, or null when the time ran out. */
  function submit(mole) {
    S.token += 1; // stops the moles
    setPhase('asking');
    stopClock('hold');
    S.waitMsg = false;
    const t0 = performance.now();
    const since = () => Math.round(performance.now() - t0);
    const timing = { sent: 0, got: 0, shown: 0, checkingAt: 0 };
    S.timing = timing;
    const holdMs = reduce?.matches ? HIT_REDUCED_MS : HIT_MS;
    const question = S.questions[S.round];

    // 1. the tap: the server is asked at once, then the hit plays (no tap: the moles duck and a short beat passes)
    const verdictRequest = ask(mole ? { round: S.round + 1, qid: question.qid, lane: mole.idx } : { round: S.round + 1, qid: question.qid, timeout: true });
    timing.sent = since();
    if (mole) {
      view.hit(mole.hole);
      setMoleState(mole, 'hit');
      sfx.tap();
      // 2. while the server decides, the next question is made ready (no score, no progress: they wait for the verdict)
      prepareRound(S.round + 1);
    } else {
      for (const other of moles) if (other.state === 'up') setMoleState(other, 'down');
      sfx.wrong();
      say('시간이 지났어요.');
    }
    // 3. the result is shown when the hit is over AND the answer is here. "확인하는 중…" only if the answer is still missing when the hit is over.
    let outcome = null;
    verdictRequest.then(
      (verdict) => ((outcome = { verdict }), (timing.got = since() || 1)),
      (error) => ((outcome = { error }), (timing.got = since() || 1)),
    );
    const held = new Promise((resolve) => setTimeout(resolve, holdMs));
    const timers = [
      setTimeout(() => {
        if (outcome || S.phase !== 'asking' || S.waitMsg) return;
        timing.checkingAt = since();
        note('정답을 확인하는 중이에요…');
      }, holdMs),
      setTimeout(() => {
        if (outcome || S.phase !== 'asking' || S.waitMsg) return;
        note('서버 응답이 늦어요. 조금만 기다려 주세요…');
      }, SLOW_NOTE_MS),
    ];
    Promise.all([held, verdictRequest.catch(() => {})]).then(() => {
      timers.forEach(clearTimeout);
      note('');
      S.waitMsg = false;
      if (S.phase !== 'asking') return; // the game stopped meanwhile (graphics lost …): a late answer must not wake it up
      timing.shown = since();
      if (outcome.error) fatal(outcome.error);
      else onVerdict(mole, outcome.verdict);
    });
  }

  function onVerdict(mole, verdict) {
    const question = S.questions[S.round];
    if (verdict.correct) {
      setPhase('right');
      setMoleState(mole, 'cheer');
      view.burst(mole.hole, 'ok');
      for (const other of moles) if (other !== mole) setMoleState(other, 'down');
      sfx.right();
      S.done.push({ n: S.round + 1, text: question.text, picked: question.shown[mole.idx], explanation: verdict.explanation });
      S.bestRounds = Math.max(S.bestRounds, S.done.length); // the server raises the best score with every right round
      S.lastBest = verdict.best;
      renderHud();
      if (S.round + 1 === ROUNDS) return win();
      return showFeedback(verdict.explanation);
    }
    dropPrepared();
    setPhase('over');
    if (mole && !verdict.timeout) {
      setMoleState(mole, 'oops');
      view.burst(mole.hole, 'bad');
      sfx.wrong();
    } else {
      // out of time (nothing tapped in time, or the answer came too late for the server's clock): no wrong mole, every sign ducks
      for (const other of moles) if (other.state !== 'down') setMoleState(other, 'down');
      if (mole) sfx.wrong();
    }
    S.miss = { n: S.round + 1, text: question.text, picked: mole ? question.shown[mole.idx] : '', verdict, shown: question.shown, timeout: Boolean(verdict.timeout) };
    S.lastBest = verdict.best;
    renderHud();
    setTimeout(showOver, 750);
    say(verdict.timeout ? '시간이 지났어요.' : '틀렸어요.');
  }

  function showFeedback(explanation) {
    $('fb-text').textContent = explanation || '';
    $('fb-text').hidden = !explanation;
    const next = $('btn-next');
    next.disabled = true;
    next.classList.add('is-wait');
    next.style.setProperty('--wk-wait', `${MIN_READ_MS}ms`);
    showCard('feedback');
    const round = S.round;
    setTimeout(() => {
      if (S.phase !== 'right' || S.round !== round) return;
      next.disabled = false;
      next.classList.remove('is-wait');
      next.focus({ preventScroll: true });
    }, MIN_READ_MS);
    say(`맞아요! ${explanation || ''}`);
  }
  function nextRound() {
    if (S.phase !== 'right' || $('btn-next').disabled) return;
    showCard('');
    startRound(S.round + 1);
  }

  function reviewItem(item) {
    const li = document.createElement('li');
    const line = (cls, text) => {
      const span = document.createElement('span');
      span.className = cls;
      span.textContent = text;
      li.append(span);
    };
    line('q', `문제 ${item.n}. ${item.text}`);
    line('a', `맞힌 보기: ${item.picked}`);
    return { li, line };
  }
  /** The questions answered right: what was asked, what was picked, the explanation. */
  function renderReview(list) {
    list.replaceChildren();
    for (const item of S.done) {
      const { li, line } = reviewItem(item);
      if (item.explanation) line('e', item.explanation);
      list.append(li);
    }
  }
  /**
   * The question that was missed, at the top of the card: the picked choice (none when the time ran out), the right one, the explanation and — when the server's
   * last line starts with the picked choice — why that choice is not it, in its own block.
   */
  function renderMiss() {
    const miss = S.miss;
    const box = $('over-miss');
    box.replaceChildren();
    const add = (cls, text, parent = box) => {
      const el = document.createElement('p');
      el.className = cls;
      el.textContent = text;
      parent.append(el);
      return el;
    };
    const v = miss.verdict;
    add('q', `문제 ${miss.n}. ${miss.text}`);
    const picks = document.createElement('p');
    picks.className = 'picks';
    for (const [label, text, cls] of [['내가 고른 보기', miss.picked, 'is-picked'], ['정답', v.answer !== null ? miss.shown[v.answer] : '', 'is-right']]) {
      if (!text) continue;
      const row = document.createElement('span');
      row.className = cls;
      const tag = document.createElement('b');
      tag.textContent = label;
      row.append(tag, text);
      picks.append(row);
    }
    box.append(picks);
    const lines = v.explanation.split('\n').filter(Boolean);
    const why = lines.length > 1 && lines[lines.length - 1].startsWith(`‘${miss.picked}’`) ? lines.pop() : '';
    if (lines.length) add('e', lines.join('\n'));
    if (why) {
      const block = document.createElement('div');
      block.className = 'why';
      add('why-t', '내가 고른 보기는 왜 아닐까요?', block);
      add('why-e', why, block);
      box.append(block);
    }
  }

  /** One line under the title of an end card: what the attempt meant for the best score (the page's words, the same as on the page's result strip). */
  function showBest(node, best) {
    node.hidden = !best;
    node.textContent = best ? best.text : '';
    if (best) node.dataset.kind = best.kind;
  }

  function showOver() {
    if (S.phase !== 'over') return;
    const late = Boolean(S.miss.timeout);
    $('over-title').textContent = late ? `문제 ${S.miss.n} 에서 시간이 지났어요` : `문제 ${S.miss.n} 에서 틀렸어요`;
    $('over-lead').textContent = late ? '시간 안에 고르지 못하면 틀린 걸로 쳐요. 정답과 해설이에요. 읽어 보고 다시 도전해요.' : '정답과 해설이에요. 읽어 보고 다시 도전해요.';
    showBest($('over-best'), S.lastBest);
    renderMiss();
    renderReview($('over-review'));
    const hasDone = S.done.length > 0;
    $('over-sub').hidden = !hasDone;
    $('over-review').hidden = !hasDone;
    showCard('over');
    $('card-over').scrollTop = 0;
    $('over-review').scrollTop = 0;
    $('btn-retry').focus({ preventScroll: true });
    say(`도전이 끝났어요. 정답은 ${S.miss.shown[S.miss.verdict.answer] ?? ''}. 해설을 확인해 보세요.`);
  }

  function win() {
    setPhase('win');
    sfx.win();
    emit('victory', { rounds: ROUNDS });
    renderReview($('win-review'));
    showBest($('win-best'), S.lastBest);
    setTimeout(() => {
      if (S.phase !== 'win') return;
      showCard('win');
      $('btn-again').focus({ preventScroll: true });
    }, 900);
    say(`${ROUNDS}문제를 모두 맞혔어요!`);
  }

  function fatal(error) {
    const { code = 'error', message = '게임에 문제가 생겼어요.' } = error ?? {};
    note('');
    setPhase('fatal');
    // no WebGL: a card that says so (nothing is sent to the server, there is nothing to retry); everything else: a restart button
    const noWebgl = code === 'webgl';
    $('fatal-title').textContent = noWebgl ? '이 기기에서는 3D 게임을 켤 수 없어요' : '게임을 이어갈 수 없어요';
    $('fatal-text').textContent = message;
    $('btn-reload').hidden = noWebgl;
    emit('error', { code, message });
    showCard('fatal');
    if (!noWebgl) $('btn-reload').focus({ preventScroll: true });
  }

  /* ───────── start / restart ───────── */
  function begin() {
    if (S.phase === 'play' || S.phase === 'asking') return;
    if (!S.attempt && !coverMode) return note('문제를 불러오는 중이에요. 잠깐만 기다려 주세요…', 3000);
    let order;
    let layout;
    if (coverMode) {
      order = [...bank.keys()].slice(0, ROUNDS);
      layout = null;
    } else {
      ({ order, layout } = S.attempt);
      S.attempt = null;
    }
    try {
      if (order.length !== ROUNDS) throw new Error('rounds');
      S.questions = order.map((qid, i) => {
        const question = bank.get(qid);
        const perm = layout?.[i] ?? [0, 1, 2, 3];
        if (!question || perm.length !== CHOICES || question.choices.length !== CHOICES) throw new Error('questions');
        return { qid, text: question.question, shown: perm.map((k) => question.choices[k]) };
      });
    } catch {
      return fatal({ code: 'questions', message: '문제 목록이 서버와 맞지 않아요. 새로고침해 주세요.' });
    }
    S.done = [];
    S.miss = null;
    S.lastBest = null;
    S.timing = null;
    dropPrepared();
    syncButtons();
    if (!coverMode) emit('start', { rounds: ROUNDS });
    showCard('');
    startRound(0);
  }
  for (const id of ['btn-start', 'btn-retry', 'btn-again']) $(id).addEventListener('click', begin);
  $('btn-next').addEventListener('click', nextRound);
  $('btn-reload').addEventListener('click', () => location.reload());

  /* ───────── input: tap/click on a hole, number keys, arrow keys between holes ───────── */
  field.addEventListener('click', (event) => {
    const button = event.target.closest('.wk-hole');
    if (!button) return;
    const hole = holes[Number(button.dataset.hole)];
    if (S.phase !== 'play') return;
    if (!hole.mole || hole.mole.state !== 'up') return; // a mole that has gone: nothing happens, no penalty
    choose(hole.mole);
  });
  field.addEventListener('contextmenu', (event) => event.preventDefault());
  window.addEventListener('pointerdown', () => (S.keyboard = false), { capture: true, passive: true });

  const focusHole = (h) => {
    holes.forEach((hole, i) => (hole.el.tabIndex = i === h ? 0 : -1));
    holes[h].el.focus();
  };
  window.addEventListener('keydown', (event) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    S.keyboard = true; // keyboard players get still moles
    const digit = /^[1-4]$/.test(event.key) ? Number(event.key) : 0;
    if (digit && S.phase === 'play') {
      event.preventDefault();
      return choose(moles[digit - 1]);
    }
    if (S.phase === 'right' && (event.key === 'Enter' || event.key === ' ') && document.activeElement !== $('btn-next')) {
      event.preventDefault();
      return nextRound();
    }
    const inField = document.activeElement?.classList?.contains('wk-hole');
    if (!inField) return;
    const h = Number(document.activeElement.dataset.hole);
    const row = Math.floor(h / 3);
    const col = h % 3;
    const move = { ArrowLeft: col > 0 ? h - 1 : h, ArrowRight: col < 2 ? h + 1 : h, ArrowUp: row > 0 ? h - 3 : h, ArrowDown: row < 2 ? h + 3 : h, Home: row * 3, End: row * 3 + 2 }[event.key];
    if (move !== undefined) {
      event.preventDefault();
      focusHole(move);
    }
  });
  window.addEventListener('keydown', (event) => {
    if (S.phase === 'asking' && event.key !== 'Tab') event.preventDefault(); // while the verdict is on its way
  }, true);

  /* ───────── toggles ───────── */
  const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)');
  const paintToggles = () => {
    stillButton.setAttribute('aria-pressed', String(S.still));
    $('still-label').textContent = S.still ? '움직임 멈춤' : '움직임 멈추기';
    soundButton.dataset.muted = String(S.muted);
    $('sound-label').textContent = S.muted ? '소리 꺼짐' : '소리 켬';
    soundButton.setAttribute('aria-label', S.muted ? '소리 꺼짐. 누르면 소리를 켜요' : '소리 켬. 누르면 소리를 꺼요');
  };
  S.still = Boolean(reduce?.matches);
  reduce?.addEventListener?.('change', (event) => {
    S.still = event.matches;
    paintToggles();
  });
  stillButton.addEventListener('click', () => {
    S.still = !S.still;
    paintToggles();
  });
  soundButton.addEventListener('click', () => {
    S.muted = !S.muted;
    try {
      localStorage.setItem('hl-whack-muted', S.muted ? '1' : '0');
    } catch {}
    if (S.muted) audio.ctx?.suspend().catch(() => {});
    else {
      audioContext()?.resume().catch(() => {});
      sfx.pop();
    }
    paintToggles();
  });
  paintToggles();

  /* the sound stops when the tab is hidden and comes back with it; the 3D stops drawing */
  document.addEventListener('visibilitychange', () => {
    view?.setActive(document.visibilityState !== 'hidden');
    if (document.visibilityState === 'hidden') {
      for (const context of audio.contexts) {
        if (context.state === 'running') {
          audio.suspendedByUs = true;
          context.suspend().catch(() => {});
        }
      }
    } else if (audio.suspendedByUs) {
      audio.suspendedByUs = false;
      if (!S.muted) for (const context of audio.contexts) context.resume().catch(() => {});
    }
  });

  /* test hook (layout checks): shows a card with sample content — the real explanations only exist on the server */
  hl.preview = (name) => {
    const sample = '이 문제의 해설이에요. 한 줄에 한 가지씩, 쉬운 말로 적어요.\n두 번째 줄은 조금 더 길게 적어서 카드 안에서 줄이 잘 바뀌는지 봐요. 세 번째 줄도 있어요.';
    if (!S.questions.length) S.questions = [...bank.values()].slice(0, ROUNDS).map((q) => ({ qid: q.id, text: q.question, shown: q.choices }));
    const q = S.questions;
    S.done = q.slice(0, name === 'win' ? ROUNDS : 9).map((item, i) => ({ n: i + 1, text: item.text, picked: item.shown[0], explanation: sample }));
    S.round = Math.min(S.done.length, ROUNDS - 1);
    if (name === 'feedback') {
      setPhase('right');
      showFeedback(sample);
    } else if (name === 'over' || name === 'timeout') {
      setPhase('over');
      const late = name === 'timeout';
      const picked = late ? '' : q[9].shown[0];
      const rightAt = 1; // sample only: the real right choice is on the server
      const verdict = {
        answer: rightAt,
        timeout: late,
        explanation: `(시험용 글) 정답을 쉬운 말로 풀어 쓴 해설이 이 자리에 나와요.\n한 줄에 한 가지씩 적고, 조금 긴 줄은 카드 안에서 줄이 잘 바뀌는지 봐요.${late ? '' : `\n‘${picked}’ 는 아니에요. (시험용 글) 고른 보기가 왜 아닌지 한 줄로 나와요.`}`,
      };
      S.miss = { n: S.done.length + 1, text: q[9].text, picked, shown: q[9].shown, verdict, timeout: late };
      S.lastBest = { kind: 'same', text: '(시험용 글) 이번 9/10문제 · 최고 점수 135점은 그대로예요 · 더 높이면 올라가요' };
      S.bestRounds = 9;
      renderStreak();
      showOver();
    } else if (name === 'timer') {
      // a question on screen with the bar in its last seconds (the countdown itself does not run)
      S.round = 0;
      setPhase('play');
      $('q-tag').textContent = '문제 1';
      $('q-text').textContent = q[0].text;
      stopClock('warn');
      paintClock(2000);
      showCard('');
    } else if (name === 'win') {
      setPhase('win');
      renderReview($('win-review'));
      S.lastBest = { kind: 'full', text: '(시험용 글) 만점이에요! 최고 점수 150점 달성 (+150점)' };
      S.bestRounds = 10;
      showBest($('win-best'), S.lastBest);
      renderStreak();
      showCard('win');
    } else if (name === 'fatal') fatal({ code: 'preview', message: '서버 기록과 맞지 않아서 이번 도전을 이어갈 수 없어요. 새로 시작해 주세요.' });
  };

  /* ───────── 3D: the scene lives in whack-scene.js; the nine buttons are laid over it, the signs are pinned to the moles ───────── */
  const isDark = () => {
    const theme = document.documentElement.getAttribute('data-theme');
    return theme ? theme === 'dark' : Boolean(window.matchMedia?.('(prefers-color-scheme: dark)').matches);
  };
  function layoutHoles() {
    view.resize();
    view.layout().forEach((rect, h) => {
      const hole = holes[h];
      hole.rect = rect;
      Object.assign(hole.el.style, { left: `${rect.left}px`, top: `${rect.top}px`, width: `${rect.width}px`, height: `${rect.height}px` });
    });
  }
  /** After every drawn frame: each sign goes to the 3D point of its mole (relative to its hole's button); the part below the rim is cut off. */
  function pinSigns(anchors) {
    for (const mole of moles) {
      const anchor = anchors[mole.idx];
      if (!anchor) continue;
      const rect = holes[anchor.hole]?.rect;
      if (!rect) continue;
      const style = mole.el.style;
      style.setProperty('--sx', `${(anchor.x - rect.left).toFixed(1)}px`);
      style.setProperty('--sy', `${(anchor.y - rect.top).toFixed(1)}px`);
      style.setProperty('--clip', `${anchor.clip.toFixed(1)}px`);
    }
  }
  function initScene() {
    if (!window.THREE || !window.WhackScene) throw { code: 'assets', message: '게임 자료(3D)를 불러오지 못했어요. 인터넷 연결을 확인하고 새로고침해 주세요.' };
    if (!window.WhackScene.supported()) throw { code: 'webgl', message: '하드웨어 가속을 켜거나 Chrome · Edge · Safari 최신 버전으로 열어 주세요. 다른 챌린지는 챌린지 목록에서 그대로 할 수 있어요.' };
    try {
      view = window.WhackScene.create({
        canvas: $('scene'),
        container: $('fieldwrap'),
        onLost: () => fatal({ code: 'context-lost', message: '그래픽 연결이 끊겼어요. 다시 시작해 주세요. (이 기기에서 계속 생기면 다른 브라우저로 열어 보세요)' }),
      });
    } catch {
      throw { code: 'webgl', message: '3D 화면을 시작하지 못했어요. 브라우저의 하드웨어 가속을 켜거나 Chrome · Edge 최신 버전으로 열어 주세요.' };
    }
    view.onFrame = pinSigns;
    view.setTheme(isDark());
    view.setMotion(!(reduce?.matches ?? false));
    reduce?.addEventListener?.('change', (event) => view.setMotion(!event.matches));
    window.matchMedia?.('(prefers-color-scheme: dark)').addEventListener?.('change', () => view.setTheme(isDark()));
    new MutationObserver(() => view.setTheme(isDark())).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    new ResizeObserver(layoutHoles).observe($('fieldwrap'));
    window.addEventListener('resize', layoutHoles);
    layoutHoles();
    Object.defineProperty(S, 'gfx', { get: () => view.stats(), enumerable: false });
    hl.scene = view;
  }

  /* ───────── go ───────── */
  if (!window.WHACK_QUESTIONS || bank.size < ROUNDS) {
    fatal({ code: 'questions', message: '문제 목록을 읽지 못했어요. 새로고침해 주세요.' });
  } else {
    let ok = true;
    try {
      initScene();
    } catch (error) {
      ok = false;
      fatal(error);
    }
    if (ok) {
      setPhase('title');
      syncButtons();
      showCard('start');
      emit('ready');
      if (coverMode) {
        $('btn-start').click();
      }
    }
  }
})();
