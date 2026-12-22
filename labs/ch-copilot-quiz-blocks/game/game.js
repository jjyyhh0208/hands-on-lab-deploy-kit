/*
 * Block runner (challenge 15) — a side-scrolling pixel runner on a 2D canvas, with a question every few seconds.
 *
 *   RUN      the character runs by itself for about 6 seconds; jump (Space / ↑ / W, held longer = higher) over obstacles and monsters (cactus, pipe, log, pit, slime, beetle, bat, boulder, wasp),
 *            duck (↓ / S) under the high bats, or stomp a slime from above. A hit costs a heart (3 hearts in all — one pool shared with the wrong answers; a second of protection after a hit);
 *            with no heart left the run is over and starts again from question 1 — a plain game-over of this game, the server does not know about it (the next `start` resets the server run).
 *   QUESTION when the ground ahead is clear the question appears and the four name blocks run in and stop; then, like before: walk (← →) under a block and hit it from below with the
 *            head. WHILE THE QUESTION IS UP things still come at the character: rollers, walkers, bats, wasps fly in from the right edge by themselves (course.js planQuestion; a warning mark
 *            shows at the edge first) — dodge them (jump over the low ones, let the high ones pass overhead) while reading and walking. They do not depend on the question or the answer.
 *            The moment a block is hit (or the time is up) they vanish and cannot hurt any more; running out of hearts during a question is the same plain game-over of the screen as while running
 *            (nothing is judged, nothing is sent: the server keeps its run until the next `start`). The SERVER judges every hit (HL_GAME.judge → the challenge page → POST /api/challenges/{id}/progress):
 *            a right block pops a coin and gives back a heart that a hazard took (never one that a wrong answer took), a wrong block — or no block before the time is up — costs a heart too:
 *            the card shows the right choice with a short explanation. The server FORGIVES the first HP_MAX − 1 (2) wrong answers of a run (`ended: false` in the verdict): the character is only hurt, the card
 *            says that a ♥ was lost and how many are left, and the next question follows (this one is not asked again). The third wrong answer ends the run (`ended: true`: the character spins
 *            and falls out of the screen, back to question 1), and so does a wrong answer with no heart left (a hazard took the rest). Nothing about the answers is in this browser.
 *
 * Contract of the shared game challenges (docs/game-challenge.md): the verdict is asked for the moment a block is hit and the game waits for it during its own bump
 * animation (it only says "정답을 확인하는 중이에요…" when it is still missing afterwards); score, streak and the screen's right/wrong marks change only after the
 * verdict came; the countdown starts with a `round` message (the server keeps the clock: game.maxSecondsPerRound) — ONCE per question, when the blocks have stopped; the end of
 * the time is a `judge` with timeout:true. The running part and the dodging (the seconds run, the hearts, the "피하기" count) are never part of any score or clock of the server.
 *
 * Pixels: the world is drawn small (one game pixel = a whole number of device pixels, nearest-neighbour) and the text — question, signs, cards — is HTML on top.
 * The loop runs on requestAnimationFrame with a fixed 1/60 s step and stops while the tab is hidden. The course (what comes when) is planned by course.js.
 */
(() => {
  'use strict';
  const HL = window.HL_GAME;
  const Art = window.BLK_ART;
  const Sound = window.BLK_SOUND;
  const Course = window.BLK_COURSE;
  const BANK = window.BLOCK_QUESTIONS;
  const $ = (id) => document.getElementById(id);

  /* ───────── numbers of the game (game pixels and seconds) ───────── */
  const STEP = 1 / 60;
  const POINTS_FULL = 150; // = points of the challenge (lab.json): the score on screen is floor(150 × right ÷ rounds), the server computes the same
  const CHOICES = 4;
  const GROUND_H = 34;
  const LIFT = 56; // from the ground to the underside of a block
  const BLOCK = Art.BLOCK;
  const BODY = { halfW: 5, h: 20 };
  const HIT = { halfW: 4, top: 18, duckTop: 11 }; // the box that can be hurt: a little smaller than the picture (a graze is not a hit), 11 rows high while ducking
  const MOVE = { max: 120, accel: 720, friction: 950, air: 0.6 };
  const JUMP = { v: 250, gHold: 520, gFall: 1500, cut: 120, coyote: 0.09, buffer: 0.11 };
  const FAST_FALL = 2200; // extra gravity while ↓ is held in the air
  const HP_MAX = 3; // lives (♥): one pool — a hit by a hazard costs one, a wrong answer (or a time-out) costs one. The same number is `game.lives` of lab.json: the server forgives HP_MAX − 1 wrong answers per run
  const WRONG_ORDINAL = ['첫', '두', '세', '네', '다섯']; // "N번째로 틀려서" for the wrong answer that ends a run (HP_MAX-th)
  const INVUL = 1.4; // seconds of protection (the character blinks) after a hit
  const STUMBLE = 0.45; // seconds the world slows down after a hit
  const NEAR = 4; // px between the character and a hazard it passes: a "아슬아슬" dodge
  const INTRO_V = 200; // the least speed at which the blocks run in
  const EXPLANATION_LINES = 3; // the server key has 3 lines of explanation; after a wrong block a 4th line says why that block is not the answer
  const HIT_MS = 0.3; // the bump of the block: the verdict is waited for during it
  const SLOW_NOTE_AT = 0.2; // seconds after the bump: no verdict yet → say that it is being checked
  const FOCUS_NOTE = '게임 화면을 한 번 눌러 주세요. 눌러야 키보드로 움직일 수 있어요.';
  const PAUSE_NOTE = '잠깐 멈췄어요. 게임 화면을 눌러 이어서 달려요.';

  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  const dark = window.matchMedia('(prefers-color-scheme: dark)');
  /** { sprite: { w, h } } collision sizes for course.js (animated sprites are lists of frames of the same size). */
  const HAZARD_SIZES = Object.fromEntries(Object.entries(Art.hazards).map(([name, sprite]) => [name, Array.isArray(sprite) ? sprite[0] : sprite]));

  /* ───────── state (also what the tests read: HL_GAME.state) ───────── */
  const state = {
    phase: 'loading', // loading | ready | running | over | victory | fatal
    sub: 'idle', // idle | run (dodging) | runin (the blocks come in) | play (the clock runs) | hit | await | correct | wrong (the run is over) | slip (a wrong answer that cost a ♥ but the run goes on) | down | card
    round: 0, // the question on screen or the last one answered (the stretch of running before question n has round n-1)
    total: 10,
    quizList: [], // [{ qid, question, choices }] of the attempt (no answers)
    quizIndex: -1,
    layout: [],
    quizActive: false, // the blocks can be hit (the countdown runs)
    score: 0,
    streak: 0,
    bestRounds: 0,
    bestPoints: 0,
    timeLeft: 0,
    roundSeconds: 20,
    judging: false,
    waiting: false,
    paused: false, // the window lost the focus while only running (no server clock): the run waits
    focused: true, // the keyboard reaches the game (false after a click outside it: things that fly in during a question do no harm then)
    ticks: 0, // steps of 1/60 s in which the world moved
    hp: HP_MAX,
    maxHp: HP_MAX,
    wrongs: 0, // wrong answers (and time-outs) of this run so far: each one took a ♥ for good — the hearts that come back for a right answer stop at maxHp − wrongs
    downIn: '', // where the hearts ran out: 'run' | 'question'
    qWarnings: [], // [{ x, y }] warning marks at the right edge: something is about to fly in during the question
    dodges: 0, // "피하기": hazards avoided (+2 for a close one or a stomp) — for fun only, it is not a score of the challenge
    combo: 0,
    hits: 0,
    runClock: 0, // seconds of this stretch of running
    runSeconds: 5,
    speed: 0, // px/s the world scrolls by
    zone: 'day',
    hazards: [], // [{ kind, sprite, fly, x (screen centre), w, h, y, state }]
    player: { x: -24, y: 0, vx: 0, vy: 0, onGround: true, face: 1, anim: 'idle', jumpHeld: false, duck: false, invul: 0, hurt: 0, dead: false },
    blocks: [], // [{ pos, x (screen), label, state }]
    reviews: [], // [{ n, qid, right, lines }] of the verdicts of this run
    view: { u: 0, dpr: 1, cssPerPx: 0, W: 0, H: 0, gy: 0, spacing: 0, signW: 120 },
    muted: false,
    night: false,
    reduced: reduced.matches,
    camX: 0,
    target: -1, // the block right above the character (a jump would hit it)
    pose: 'idle0', // the frame of the character that is drawn (eyes: open · blink · jump · squint · happy · dead = X)
    lastHit: null, // { pos, label }
    lastVerdict: null,
  };
  HL.attach(state);

  const app = $('app');
  const canvas = $('px');
  const ctx = canvas.getContext('2d');
  const signs = [...document.querySelectorAll('.sign')];
  const signsBox = $('signs');
  const quiz = $('quiz-card');
  const noteNode = $('note');
  const hint = $('keys-hint');
  const hearts = [...document.querySelectorAll('#hearts .heart')];
  const OVERLAYS = ['overlay-start', 'overlay-correct', 'overlay-miss', 'overlay-gameover', 'overlay-down', 'overlay-victory'];

  const keys = { left: false, right: false, jump: false, down: false };
  let jumpBuffer = 0;
  let coyote = 0;
  let roundStartedAt = 0; // performance.now() when the countdown of the round on screen began (the same moment the page asks the server for its ticket)
  let time = 0;
  let acc = 0;
  let last = 0;
  let runId = 0;
  let attemptNo = 0;
  let origin = 0;
  let camTarget = 0;
  let camV = 0; // px/s the camera moves by
  let runTotal = 0; // seconds spent running in this attempt (the speed grows with it; the time on questions does not count)
  let recentPatterns = [];
  let hazards = [];
  let qPlan = []; // what is still to fly in during the question on screen (course.js planQuestion): [{ t, warnAt, … , warned }]
  let hazardSerial = 0; // every hazard gets its own number (the tests tell them apart by it)
  let qClock = 0; // seconds of this question's countdown (game time)
  let order = [];
  let blocks = [];
  let oldBlocks = [];
  let particles = [];
  let hitT = 0;
  let awaitT = 0;
  let celebrateT = 0;
  let slipT = 0;
  let fallT = 0;
  let shake = 0;
  let hurtFlash = 0;
  let dustT = 0;
  let stepT = 0;
  let animT = 0;
  let verdict = null; // the server's answer for the round that is being judged: { correct, timeout, answer, explanation, best }
  let verdictError = null;
  let judgeStart = 0;
  let animEnd = 0;
  let pickedPos = -1;
  let timedOut = false;
  let lastTick = -1;
  let birds = [];
  let stars = [];
  let noteTimer = 0;
  let freeze = 0; // a short stop of the picture at the moment of an impact
  let scoreView = 0; // the score on the bar counts up to the real one
  let dodgeView = 0; // … and the dodges
  let victoryT = 0;
  let sweatT = 0;
  let balloon = null;
  let flowers = [];
  let pendingResult = null; // the verdict of the round on screen with its explanation lines, for the card that follows the animation
  let timeShown = '';
  let hintShown = '';

  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  const rand = (a, b) => a + Math.random() * (b - a);
  const approach = (v, target, up, down, dt) => (v < target ? Math.min(target, v + up * dt) : Math.max(target, v - down * dt));
  const rounds = () => state.quizList.length || HL.attemptRounds || 10;
  const scoreOf = (n) => Math.floor((POINTS_FULL * n) / rounds());
  const roundSeconds = () => Math.max(3, Number(HL.config.roundSeconds) || 20);
  const runSeconds = () => Math.max(0.5, Number(HL.config.runSeconds) || 6);
  /** Things fly in during the question unless a test (or `hazards: false`) switches them off. */
  const questionHazardsOn = () => HL.config.hazards !== false && HL.config.questionHazards !== false;
  const modalOpen = () => OVERLAYS.some((id) => $(id).classList.contains('visible')) || $('fatal').classList.contains('visible');
  const runLike = () => state.sub === 'run' || state.sub === 'runin';

  /* ───────── layout: whole-number pixel scale, the arena in the middle ───────── */
  const view = state.view;
  function fit() {
    const cw = app.clientWidth;
    const ch = app.clientHeight;
    if (!cw || !ch) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const cssFit = Math.min((ch - 256) / (GROUND_H + LIFT + BLOCK), cw / 300);
    const u = Math.max(2, Math.floor(cssFit * dpr)); // device pixels per game pixel: a whole number
    const cssPerPx = u / dpr;
    const W = Math.ceil(cw / cssPerPx);
    const H = Math.ceil(ch / cssPerPx);
    if (canvas.width !== W || canvas.height !== H) {
      canvas.width = W;
      canvas.height = H;
    }
    canvas.style.width = `${W * cssPerPx}px`;
    canvas.style.height = `${H * cssPerPx}px`;
    ctx.imageSmoothingEnabled = false;
    view.u = u;
    view.dpr = dpr;
    view.cssPerPx = cssPerPx;
    view.W = W;
    view.H = H;
    view.gy = H - GROUND_H;
    view.spacing = clamp(Math.floor((W - 72) / 4), 60, 88);
    view.signW = Math.round(view.spacing * cssPerPx - 12);
    app.style.setProperty('--u', `${cssPerPx}px`);
    app.classList.toggle('is-compact', ch < 560);
    app.style.setProperty('--sign-w', `${view.signW}px`);
    // the cards sit between the bar and the character
    const feet = view.gy * cssPerPx;
    app.style.setProperty('--zone-top', `${Math.round(Math.min(64, ch * 0.1))}px`);
    app.style.setProperty('--zone-bottom', `${Math.round(Math.max(60, ch - feet + BODY.h * cssPerPx + 8))}px`);
    app.style.setProperty('--zone-bottom-gap', `${Math.round(Math.max(14, (GROUND_H * cssPerPx) / 3))}px`);
    quiz.style.top = `${Math.round(Math.max(48, $('hud').getBoundingClientRect().bottom + 8))}px`;
    layoutBlocks();
    state.player.x = clamp(state.player.x, -40, W - 10);
  }
  const arenaStart = () => Math.max(30, Math.round(view.W / 2 - 1.5 * view.spacing - view.spacing * 0.9));
  const runX = () => arenaStart() + 34; // where the character runs while dodging
  const blockCx = (pos) => Math.round(view.W / 2 + (pos - 1.5) * view.spacing);
  function layoutBlocks() {
    for (const list of [blocks, oldBlocks]) for (const b of list) b.wx = (b.origin ?? origin) + blockCx(b.pos);
  }

  /* ───────── world (sky, hills, ground): one palette per question, cross-faded ───────── */
  const worlds = new Map();
  let world = null; // the world that is drawn
  let worldPrev = null; // the one it fades in over (a new question = a new palette)
  let fadeT = 1;
  let zoneIndex = 0;
  const getWorld = (index) => {
    const names = state.night ? Art.zones.night : Art.zones.day;
    const key = `${state.night ? 'n' : 'd'}${index % names.length}`;
    if (!worlds.has(key)) worlds.set(key, Art.world(names[index % names.length], GROUND_H, index % names.length));
    return worlds.get(key);
  };
  function buildWorlds() {
    const r = Art.rng(9);
    stars = Array.from({ length: 90 }, () => ({ x: Math.floor(r() * 900), y: Math.floor(r() * 130), s: r() < 0.2 ? 2 : 1, ph: r() * 6 }));
    flowers = Array.from({ length: 26 }, () => ({ x: Math.floor(r() * 640), h: 5 + Math.floor(r() * 4), ph: r() * 6, c: Math.floor(r() * 3) }));
    pickWorld();
  }
  /** Night when the page is dark: the page's own light / dark switch (html[data-theme]) wins over the system setting. */
  const isDark = () => {
    const chosen = document.documentElement.dataset.theme;
    return chosen ? chosen === 'dark' : dark.matches;
  };
  function pickWorld() {
    state.night = isDark();
    for (let i = 0; i < Art.zones.day.length; i++) getWorld(i); // all five palettes are drawn now, not in the middle of a run
    setZone(zoneIndex, true);
    document.documentElement.dataset.sky = state.night ? 'night' : 'day';
  }
  /** The palette of question `index` (0 = the first): a cross-fade over the first second and a half of the stretch of running. */
  function setZone(index, instant = false) {
    zoneIndex = index;
    const next = getWorld(index);
    if (next === world) return;
    worldPrev = instant || !world || reduced.matches ? null : world;
    world = next;
    fadeT = worldPrev ? 0 : 1;
    state.zone = next.name;
  }

  /* ───────── effects ───────── */
  function burst(kind, x, y, n, opts = {}) {
    if (reduced.matches) n = Math.ceil(n / 3);
    for (let i = 0; i < n && particles.length < 260; i++) {
      const angle = opts.angle ?? rand(0, Math.PI * 2);
      const speed = rand(opts.min ?? 20, opts.max ?? 80);
      particles.push({ kind, x, y, vx: Math.cos(angle) * speed + (opts.vx ?? 0), vy: Math.sin(angle) * speed + (opts.vy ?? 0), g: opts.g ?? 0, life: 0, max: rand(opts.life ?? 0.4, (opts.life ?? 0.4) * 1.5), color: opts.color, size: opts.size ?? 2, frame: Math.floor(rand(0, 4)) });
    }
  }
  const dustColor = () => (state.night ? '#9aa6d8' : '#f4f1e4');
  function pop(text, x, y, tone = '') {
    const node = document.createElement('div');
    node.className = `pop${tone ? ` pop--${tone}` : ''}`;
    node.textContent = text;
    node.style.left = `${Math.round(x * view.cssPerPx)}px`;
    node.style.top = `${Math.round(y * view.cssPerPx)}px`;
    app.appendChild(node);
    setTimeout(() => node.remove(), 1000);
  }
  function banner(text, tone = 'bad') {
    const node = document.createElement('div');
    node.className = `banner banner--${tone}`;
    node.textContent = text;
    app.appendChild(node);
    setTimeout(() => node.remove(), 1500);
  }
  function note(text, ms = 0) {
    clearTimeout(noteTimer);
    noteNode.textContent = text || '';
    noteNode.hidden = !text;
    if (text && ms) noteTimer = setTimeout(() => (noteNode.hidden = true), ms);
  }
  const announce = (text) => {
    $('sr-status').textContent = '';
    setTimeout(() => ($('sr-status').textContent = text), 30);
  };

  /* ───────── overlays ───────── */
  function show(id) {
    for (const other of OVERLAYS) if (other !== id) $(other).classList.remove('visible');
    $(id).classList.add('visible');
    const button = $(id).querySelector('button:not(:disabled)');
    setTimeout(() => button?.focus({ preventScroll: true }), 30);
  }
  function hide(id) {
    $(id).classList.remove('visible');
    if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur();
  }
  function showFatal(title, text) {
    state.phase = 'fatal';
    state.quizActive = false;
    $('fatal-title').textContent = title;
    $('fatal-text').textContent = text;
    $('fatal').classList.add('visible');
    setTimeout(() => $('fatal-btn').focus({ preventScroll: true }), 30);
  }
  $('fatal-btn').addEventListener('click', () => location.reload());

  function updateTexts() {
    for (const node of document.querySelectorAll('[data-rounds]')) node.textContent = String(rounds());
    for (const node of document.querySelectorAll('[data-seconds]')) node.textContent = String(roundSeconds());
    for (const node of document.querySelectorAll('[data-run]')) node.textContent = String(runSeconds());
    for (const node of document.querySelectorAll('[data-bank]')) node.textContent = String(BANK.length);
    $('hud-total').textContent = String(rounds());
    $('quiz-total').textContent = String(rounds());
    const best = bestRoundsNow();
    $('start-best').hidden = best <= 0;
    $('start-best').textContent = best > 0 ? `내 최고 ${best} / ${rounds()}문제` : '';
  }
  const bestRoundsNow = () => Math.max(HL.hostBest, state.bestRounds);
  function updateButtons() {
    const ready = HL.hasAttempt;
    const start = $('btn-start');
    start.disabled = !ready;
    start.textContent = ready ? '시작하기' : HL.attemptNote ? '문제를 다시 받는 중…' : '문제를 불러오는 중…';
    start.title = ready ? '' : HL.attemptNote;
    for (const id of ['btn-retry', 'btn-retry-down', 'btn-play-again']) {
      const button = $(id);
      button.disabled = !ready;
      button.textContent = ready ? '다시 도전하기' : '문제를 불러오는 중…';
    }
    updateTexts();
    // a card whose button just became usable: the keyboard is there at once (Enter / Space start the next try)
    const openCard = [...OVERLAYS, 'fatal'].map($).find((el) => el.classList.contains('visible'));
    const primary = openCard?.querySelector('.btn-primary:not(:disabled)');
    if (primary && (!document.activeElement || document.activeElement === document.body)) primary.focus({ preventScroll: true });
  }
  HL.on((event) => {
    if (event.type === 'attempt-changed') updateButtons();
    else if (event.type === 'wait') note(event.message);
  });

  /* ───────── HUD ───────── */
  function updateHud() {
    state.bestRounds = Math.max(state.bestRounds, state.streak);
    state.bestPoints = scoreOf(bestRoundsNow());
    $('hud-best').textContent = String(state.bestPoints);
    $('hud-streak').textContent = String(state.streak);
    updateTexts();
  }
  function updateHearts() {
    const cap = state.maxHp - state.wrongs; // the most hearts this run can still have
    hearts.forEach((heart, i) => {
      heart.toggleAttribute('hidden', i >= state.maxHp);
      heart.classList.toggle('is-lost', i >= state.hp && i < cap); // lost to a hazard: a right answer gives it back
      heart.classList.toggle('is-gone', i >= cap); // lost to a wrong answer: gone for this run
    });
    $('stat-hp').setAttribute('aria-label', `목숨 ${state.hp} / ${cap}`);
  }
  /** The clock of the bar: while running it counts down to the next question (nothing to do with the server); once the blocks are out it is the round's own clock. */
  function updateTime() {
    const running = state.sub === 'run';
    const left = running ? Math.max(0, runSeconds() - state.runClock) : Math.max(0, state.timeLeft);
    const shown = running ? Math.max(1, Math.ceil(left - 1e-6)) : Math.ceil(left - 1e-6);
    const total = roundSeconds();
    const low = left <= 5 && state.quizActive;
    const urgent = left <= 3 && state.quizActive;
    const key = `${running}/${shown}/${total}/${low}/${urgent}`;
    if (key !== timeShown) {
      timeShown = key;
      $('time-label').textContent = running ? '다음 문제까지' : '남은 시간';
      $('hud-time').textContent = String(shown);
      $('stat-time').classList.toggle('is-low', low && !urgent);
      $('stat-time').classList.toggle('is-urgent', urgent);
      $('stat-time').classList.toggle('is-run', running);
      app.classList.toggle('is-urgent', urgent);
      const bar = $('timebar');
      bar.classList.toggle('is-low', low && !urgent);
      bar.classList.toggle('is-urgent', urgent);
      bar.setAttribute('aria-valuemax', String(total));
      bar.setAttribute('aria-valuenow', String(shown));
    }
    $('timebar-fill').style.setProperty('--left', String(clamp(state.timeLeft / total, 0, 1)));
  }
  function updateHint() {
    const which = state.phase !== 'running' ? '' : state.sub === 'run' || state.sub === 'runin' ? 'run' : state.sub === 'play' ? 'play' : '';
    if (which === hintShown) return;
    hintShown = which;
    hint.hidden = !which;
    $('hint-run').hidden = which !== 'run';
    $('hint-play').hidden = which !== 'play';
  }

  /* ───────── a run, the stretches of running and the questions ───────── */
  function startRun() {
    Sound.unlock();
    const taken = HL.takeAttempt();
    if (!taken) return updateButtons();
    const byId = new Map(BANK.map((q) => [q.id, q]));
    const list = taken.order.map((id) => byId.get(id));
    if (list.some((q) => !q) || taken.order.length < 1) {
      return showFatal('문제 목록이 서버와 맞지 않아요', '화면이 오래된 것 같아요. 새로고침한 뒤 다시 시작해 주세요.');
    }
    runId += 1;
    attemptNo += 1;
    const hpMax = clamp(Math.round(Number(HL.config.hp)) || HP_MAX, 1, HP_MAX);
    order = taken.order;
    state.quizList = list.map((q) => ({ qid: q.id, question: q.question, choices: [...q.choices] }));
    state.layout = taken.layout ?? list.map(() => [0, 1, 2, 3]);
    state.total = list.length;
    Object.assign(state, {
      round: 0, quizIndex: -1, score: 0, streak: 0, reviews: [], judging: false, waiting: false, lastHit: null, lastVerdict: null, roundSeconds: roundSeconds(), target: -1,
      hp: hpMax, maxHp: hpMax, wrongs: 0, dodges: 0, combo: 0, hits: 0, paused: false, runSeconds: runSeconds(),
    });
    state.phase = 'running';
    particles = [];
    hazards = [];
    qPlan = [];
    qClock = 0;
    state.qWarnings = [];
    state.downIn = '';
    blocks = [];
    oldBlocks = [];
    recentPatterns = [];
    runTotal = Math.max(0, Number(HL.config.runStart) || 0); // (tests: start as if this many seconds had been run already — the speed grows with them)
    camV = 0;
    victoryT = 0;
    scoreView = 0;
    dodgeView = 0;
    hurtFlash = 0;
    $('hud-score').textContent = '0';
    $('hud-dodge').textContent = '0';
    verdict = null;
    verdictError = null;
    app.dataset.phase = 'running';
    for (const id of OVERLAYS) $(id).classList.remove('visible');
    if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur();
    const p = state.player;
    Object.assign(p, { x: -20, y: view.gy, vx: 0, vy: 0, onGround: true, face: 1, dead: false, duck: false, invul: 0, hurt: 0, stumble: 0, pitFall: false, jumpHeld: false });
    setZone(0, true);
    updateHud();
    updateHearts();
    updateTime();
    HL.emit('start', { rounds: list.length });
    beginRun();
  }

  /** The stretch of running before the next question: plan what comes, hide the last question's signs. */
  function beginRun() {
    const upcoming = state.round + 1;
    state.sub = 'run';
    state.quizActive = false;
    state.runClock = 0;
    state.runSeconds = runSeconds();
    state.timeLeft = roundSeconds();
    state.target = -1;
    oldBlocks = oldBlocks.concat(blocks).slice(-8);
    blocks = [];
    state.blocks = [];
    quiz.classList.remove('is-in');
    signsBox.classList.remove('is-in');
    signs.forEach((sign) => (sign.className = 'sign'));
    note('');
    verdict = null;
    verdictError = null;
    pickedPos = -1;
    timedOut = false;
    jumpBuffer = 0;
    const p = state.player;
    p.dead = false;
    p.face = 1;
    p.y = view.gy;
    p.vy = 0;
    p.onGround = true;
    setZone(Math.max(0, upcoming - 1));
    hazards = [];
    qPlan = [];
    state.qWarnings = [];
    if (HL.config.hazards !== false && HL.config.runHazards !== false) {
      const seed = Number(HL.config.seed) || 0;
      const plan = Course.plan({
        round: upcoming,
        runSeconds: runSeconds(),
        camX: state.camX,
        playerX: runX(),
        v0: camV,
        runBefore: runTotal,
        sizes: HAZARD_SIZES,
        rand: seed ? Art.rng(seed * 1009 + attemptNo * 31 + upcoming) : Math.random,
        recent: recentPatterns,
        forced: Array.isArray(HL.config.course) ? HL.config.course.filter((id) => Course.PATTERNS[id]) : null,
      });
      recentPatterns = [...recentPatterns, ...plan.ids].slice(-2);
      hazards = plan.hazards.map((spec) => ({ ...spec, id: ++hazardSerial, state: 'live', age: 0, minClear: Infinity, fade: 0, bridged: false, fell: false, touched: false }));
    }
    updateTime();
    updateHint();
    announce(`달려요. 곧 문제 ${upcoming}번이 나와요.`);
  }

  function makeBlocks(index) {
    const entry = state.quizList[index];
    const row = state.layout[index] ?? [0, 1, 2, 3];
    return Array.from({ length: CHOICES }, (_, pos) => ({ pos, origin, wx: origin + blockCx(pos), sx: 0, label: entry.choices[row[pos]], state: 'idle', bump: 0, used: false, glow: 0 }));
  }
  /** The ground ahead is clear: the question appears at once (the clock does not start yet) and the four blocks run in. */
  function startQuestion() {
    state.round += 1;
    state.quizIndex += 1;
    const entry = state.quizList[state.quizIndex];
    const distance = view.W + 40;
    origin = Math.round(state.camX) + distance;
    camTarget = origin;
    blocks = makeBlocks(state.quizIndex);
    Object.assign(state, { sub: 'runin', quizActive: false, timeLeft: roundSeconds(), lastHit: null, target: -1 });
    verdict = null;
    verdictError = null;
    pickedPos = -1;
    timedOut = false;
    lastTick = -1;
    jumpBuffer = 0;
    note('');
    $('quiz-n').textContent = String(state.round);
    $('quiz-text').textContent = entry.question;
    signs.forEach((sign, pos) => {
      sign.querySelector('.sign__text').textContent = blocks[pos].label;
      sign.className = 'sign';
    });
    quiz.classList.add('is-in');
    updateTime();
    updateHint();
    syncBlocks();
    announce(`문제 ${state.round}. ${entry.question}`);
  }

  function beginPlay() {
    state.sub = 'play';
    state.quizActive = true;
    state.timeLeft = roundSeconds();
    state.roundSeconds = roundSeconds();
    roundStartedAt = performance.now();
    state.camX = camTarget;
    camV = 0;
    qClock = 0;
    qPlan = [];
    state.qWarnings = [];
    if (questionHazardsOn()) {
      const seed = Number(HL.config.seed) || 0;
      qPlan = Course.planQuestion({
        round: state.round,
        seconds: roundSeconds(),
        W: view.W,
        rand: seed ? Art.rng(seed * 2003 + attemptNo * 53 + state.round * 7 + 5) : Math.random,
        sizes: HAZARD_SIZES,
      }).map((entry) => ({ ...entry, warned: false, spawned: false }));
      if (Array.isArray(HL.config.questionCourse)) qPlan = Course.planQuestionFrom(HL.config.questionCourse, { W: view.W, sizes: HAZARD_SIZES }).map((entry) => ({ ...entry, warned: false, spawned: false }));
    }
    HL.emit('round', { round: state.round, qid: state.quizList[state.quizIndex].qid });
    updateTime();
    updateHint();
  }

  /** The head hit block `pos`: the verdict is asked for at once and the game waits for it during its own bump animation. */
  function hitBlock(block) {
    state.quizActive = false;
    state.sub = 'hit';
    vanishQuestionHazards();
    pickedPos = block.pos;
    block.state = 'hit';
    block.bump = 1;
    hitT = 0;
    awaitT = 0;
    shake = reduced.matches ? 0 : 0.14;
    freeze = reduced.matches ? 0 : 0.06;
    state.lastHit = { pos: block.pos, label: block.label };
    const entry = state.quizList[state.quizIndex];
    Sound.play('bonk');
    burst('star', block.sx, view.gy - LIFT, 1, { min: 0, max: 0, life: 0.22, color: '#ffffff', size: 7 });
    burst('debris', block.sx, view.gy - LIFT, 6, { angle: -Math.PI / 2 + rand(-0.9, 0.9), min: 30, max: 70, g: 300, color: '#a79bff', life: 0.5 });
    updateHint();
    askServer({ round: state.round, qid: entry.qid, lane: block.pos });
  }
  function timeIsUp() {
    state.quizActive = false;
    state.sub = 'await';
    vanishQuestionHazards();
    timedOut = true;
    pickedPos = -1;
    state.timeLeft = 0;
    keys.left = keys.right = keys.jump = keys.down = false;
    updateTime();
    updateHint();
    Sound.play('timeup');
    banner('시간이 끝났어요!');
    shake = reduced.matches ? 0 : 0.15;
    awaitT = 0;
    const entry = state.quizList[state.quizIndex];
    askServer({ round: state.round, qid: entry.qid, timeout: true });
  }
  function askServer(payload) {
    const id = runId;
    verdict = null;
    verdictError = null;
    state.judging = true;
    judgeStart = performance.now();
    animEnd = 0;
    HL.judge(payload).then(
      (result) => {
        if (id !== runId) return;
        result.rttMs = Math.round(performance.now() - judgeStart);
        verdict = result;
      },
      (error) => {
        if (id !== runId) return;
        verdictError = error ?? { code: 'error', message: '서버와 연결하지 못했어요.' };
      },
    );
  }

  /** The verdict is in: the right block pays a coin and a heart, anything else is the fall. */
  function applyVerdict() {
    note('');
    state.judging = false;
    state.waiting = false;
    const result = verdict;
    verdict = null;
    if (result.correct && !blocks[pickedPos]) result.correct = false; // a block that was never hit cannot be right
    state.lastVerdict = { correct: result.correct, timeout: result.timeout };
    const entry = state.quizList[state.quizIndex];
    HL.metrics.rounds.push({ round: state.round, rttMs: result.rttMs, waitedMs: Math.max(0, Math.round(performance.now() - animEnd)), timeout: result.timeout, correct: result.correct });
    const lines = String(result.explanation ?? '').split('\n');
    const rightPos = result.answer;
    const rightLabel = blocks[rightPos]?.label ?? '';
    if (result.correct) {
      state.streak += 1;
      const before = state.score;
      state.score = scoreOf(state.streak);
      state.reviews.push({ n: state.round, qid: entry.qid, question: entry.question, right: rightLabel, lines: lines.slice(0, EXPLANATION_LINES) });
      updateHud();
      const block = blocks[pickedPos];
      block.state = 'right';
      block.used = true;
      block.glow = 1;
      state.sub = 'correct';
      celebrateT = 0;
      Sound.play('coin');
      setTimeout(() => Sound.play('fanfare'), 120);
      burst('coin', block.sx, view.gy - LIFT - BLOCK + 2, 1, { angle: -Math.PI / 2, min: 175, max: 175, g: 540, life: 0.62 });
      burst('star', block.sx, view.gy - LIFT - BLOCK / 2, 9, { min: 30, max: 90, life: 0.7, color: '#ffe27a', size: 5 });
      pop(`+${state.score - before}점`, block.sx, view.gy - LIFT - BLOCK - 34);
      if (state.hp < state.maxHp - state.wrongs) {
        state.hp += 1;
        updateHearts();
        setTimeout(() => state.phase === 'running' && Sound.play('heal'), 420);
        pop('♥ +1', state.player.x, state.player.y - 30, 'heart');
      }
      const cheers = { 3: '좋아요! 3문제 맞혔어요', 5: '5문제 맞혔어요! 대단해요', 7: '7문제 맞혔어요! 거의 다 왔어요', 9: '9문제 맞혔어요! 한 문제만 더!' };
      if (cheers[state.streak] && state.streak < rounds()) {
        setTimeout(() => state.phase === 'running' && banner(cheers[state.streak], 'good'), 350);
        burst('star', state.player.x, state.player.y - 12, 14, { min: 40, max: 120, life: 0.8, color: '#7ee7ff', size: 5 });
      }
      state.player.vy = state.player.onGround ? -150 : state.player.vy;
      state.player.onGround = false;
      HL.emit('pass', { round: state.round, qid: entry.qid });
      announce('맞아요!');
      const row = signs[pickedPos];
      row.classList.add('is-right');
      row.querySelector('.sign__tag').textContent = '정답';
      pendingResult = { result, lines, rightLabel };
    } else {
      // A wrong block (or the time up) takes a ♥ for good. The server says whether the run goes on (`ended: false`: it forgave this one — the next question comes, this one is never asked again)
      // or is over (`ended: true`, or a verdict without the field: the first wrong answer ends it). With no ♥ left the run is over for the screen too, whatever the server says (it then keeps its run until the next `start`).
      state.wrongs = Number.isInteger(result.wrong) ? result.wrong : state.wrongs + 1;
      const ended = result.ended !== false;
      state.hp = ended ? 0 : Math.max(0, state.hp - 1);
      const carryOn = state.hp > 0;
      state.reviews.push({ n: state.round, qid: entry.qid, question: entry.question, right: rightLabel, lines: lines.slice(0, EXPLANATION_LINES), missed: true });
      const p = state.player;
      if (pickedPos >= 0 && blocks[pickedPos]) {
        blocks[pickedPos].state = 'wrong';
        blocks[pickedPos].used = true;
        signs[pickedPos].classList.add('is-wrong');
        signs[pickedPos].querySelector('.sign__tag').textContent = '틀림';
      }
      if (blocks[rightPos]) {
        blocks[rightPos].glow = 1;
        signs[rightPos].classList.add('is-right');
        signs[rightPos].querySelector('.sign__tag').textContent = '정답';
      }
      signs.forEach((sign, pos) => sign.classList.toggle('is-dim', pos !== rightPos && pos !== pickedPos));
      Sound.play('wrong');
      shake = reduced.matches ? 0 : 0.3;
      if (carryOn) {
        // one ♥ gone, the run goes on: the character is only hurt (it does not fall out of the picture) and the card tells what happened and that the next question follows
        state.sub = 'slip';
        slipT = 0;
        p.hurt = 0.5;
        p.stumble = STUMBLE;
        if (p.onGround) {
          p.vy = -140;
          p.onGround = false;
        }
        hurtFlash = reduced.matches ? 0 : 0.35;
        pop('목숨 -1', p.x, p.y - 30, 'hurt');
        updateHearts();
        $('stat-hp').classList.remove('is-hit');
        void $('stat-hp').offsetWidth;
        $('stat-hp').classList.add('is-hit');
        HL.record('slip', { hp: state.hp, wrongs: state.wrongs, round: state.round, timeout: Boolean(result.timeout) });
        announce(result.timeout ? `시간이 끝났어요. 목숨 하나를 잃었어요. 남은 목숨 ${state.hp}개. 다음 문제로 이어져요.` : `틀렸어요. 목숨 하나를 잃었어요. 남은 목숨 ${state.hp}개. 다음 문제로 이어져요.`);
      } else {
        state.sub = 'wrong';
        fallT = 0;
        p.dead = true;
        p.vy = -190;
        p.vx = 0;
        p.onGround = false;
        updateHearts();
        announce(result.timeout ? '시간이 끝났어요. 오답이에요.' : '틀렸어요.');
      }
      HL.emit('fail', { round: state.round, qid: entry.qid, timeout: Boolean(result.timeout), carryOn });
      pendingResult = { result, lines, rightLabel, carryOn };
    }
  }

  function showCorrectCard() {
    const { lines, rightLabel } = pendingResult;
    state.sub = 'card';
    const last = state.round >= rounds();
    if (last) return showVictory();
    $('correct-points').textContent = `+${scoreOf(state.streak) - scoreOf(state.streak - 1)}점`;
    $('correct-chip').textContent = rightLabel;
    $('correct-q').textContent = `문제 ${state.round}. ${state.quizList[state.quizIndex].question}`;
    $('correct-explain').textContent = lines.slice(0, EXPLANATION_LINES).join('\n');
    quiz.classList.remove('is-in');
    show('overlay-correct');
  }
  /** A wrong answer that cost a ♥ while the run goes on: what happened (one ♥ lost, how many are left), the right block with its explanation, and that the next question follows — the same question is never asked again in this run. */
  function showMissCard() {
    const { result, lines, rightLabel } = pendingResult;
    state.sub = 'card';
    if (state.round >= rounds()) return showVictory(); // the last question: the run ends here and its end card lists every question, this one marked
    const timeout = Boolean(result.timeout);
    const explain = lines.slice(0, EXPLANATION_LINES);
    const why = !timeout && lines.length > EXPLANATION_LINES ? lines.slice(EXPLANATION_LINES).join('\n') : '';
    $('miss-title').textContent = timeout ? '시간이 끝났어요' : '틀렸어요';
    $('miss-life').textContent = `목숨(♥) 1개를 잃었어요 · 남은 목숨 ♥ ${state.hp}개`;
    $('miss-sub').textContent = '같은 문제는 다시 나오지 않아요. 정답을 읽고 다음 문제로 이어서 달려요. 남은 목숨까지 잃으면 처음부터 다시 해요. 장애물에 부딪혀도, 한 번 더 틀려도 1개씩 잃어요.';
    $('miss-chip').textContent = rightLabel;
    $('miss-q').textContent = `문제 ${state.round}. ${state.quizList[state.quizIndex].question}`;
    $('miss-explain').textContent = explain.join('\n');
    const pickedBox = $('miss-picked-box');
    pickedBox.hidden = !(pickedPos >= 0 && why);
    $('miss-cols').classList.toggle('is-single', pickedBox.hidden);
    $('miss-picked').textContent = pickedPos >= 0 ? why : '';
    quiz.classList.remove('is-in');
    show('overlay-miss');
  }
  function showVictory() {
    state.phase = 'victory';
    state.sub = 'idle';
    const { result } = pendingResult;
    const perfect = state.streak >= rounds();
    Sound.play('victory');
    $('victory-title').textContent = perfect ? `완주! ${rounds()}문제를 모두 맞혔어요` : `끝까지 달렸어요! ${rounds()}문제 중 ${state.streak}문제를 맞혔어요`;
    $('victory-sub').textContent = perfect
      ? '이번에 나온 문제의 정답과 해설이에요. 결과는 게임 위쪽 띠에서 확인해요.'
      : `목숨(♥)이 남아 있어서 마지막 문제까지 왔어요. 맞힌 문제 수만큼 점수가 쌓여요. ${rounds()}문제를 모두 맞히면 만점(${POINTS_FULL}점)이에요. 틀린 문제는 아래에 ‘틀렸어요’로 표시했어요.`;
    const list = $('victory-review');
    list.replaceChildren(
      ...state.reviews.map((item) => {
        const li = document.createElement('li');
        li.className = item.missed ? 'review-row is-miss' : 'review-row';
        const q = document.createElement('p');
        q.className = 'review-row__q';
        q.textContent = `${item.n}. ${item.question}${item.missed ? ' — 틀렸어요' : ''}`;
        const chip = document.createElement('span');
        chip.className = 'chip';
        chip.textContent = item.right;
        const text = document.createElement('p');
        text.className = 'explain';
        text.textContent = item.lines.join('\n');
        li.append(q, chip, text);
        return li;
      }),
    );
    const best = $('victory-best');
    best.hidden = !result.best;
    if (result.best) {
      best.dataset.kind = result.best.kind;
      best.textContent = result.best.text;
    }
    updateButtons();
    show('overlay-victory');
    HL.emit('victory', { rounds: rounds(), right: state.streak });
    announce(perfect ? '완주! 모두 맞혔어요.' : `끝까지 달렸어요. ${state.streak}문제를 맞혔어요.`);
    updateHint();
  }
  function showGameOver() {
    state.phase = 'over';
    state.sub = 'idle';
    const { result, lines, rightLabel } = pendingResult;
    const timeout = Boolean(result.timeout);
    // 3 lines of explanation; a 4th line (only after a wrong block) says why the block that was hit is not the answer
    const explain = lines.slice(0, EXPLANATION_LINES);
    const why = !timeout && lines.length > EXPLANATION_LINES ? lines.slice(EXPLANATION_LINES).join('\n') : '';
    $('gameover-title').textContent = timeout ? '시간이 끝났어요' : '아쉬워요, 오답이에요';
    const best = bestRoundsNow();
    // why the last ♥ went: the last wrong answer a run may have (the third), or a wrong answer after hazards (and maybe an earlier wrong answer) had already taken the others
    const what = timeout ? `${roundSeconds()}초 안에 블록을 치지 못했어요.` : '틀렸어요.';
    const cause = state.wrongs >= HP_MAX ? `이번 판에서 ${WRONG_ORDINAL[HP_MAX - 1]} 번째로 틀려서` : state.wrongs > 1 ? '앞에서 틀린 데다 장애물에 부딪혀 목숨이 줄어 있어서' : '장애물에 부딪혀 목숨이 줄어 있어서';
    $('gameover-sub').textContent = `문제 ${state.round}번에서 ${what} ${cause} 목숨(♥)을 모두 잃었어요. 이번에는 ${state.streak}문제를 맞혔고, 내 최고는 ${best}문제예요. 처음부터 다시 해요.`;
    $('gameover-answer-chip').textContent = rightLabel;
    $('gameover-q').textContent = `문제 ${state.round}. ${state.quizList[state.quizIndex].question}`;
    quiz.classList.remove('is-in');
    $('gameover-explain').textContent = explain.join('\n');
    const pickedBox = $('gameover-picked-box');
    pickedBox.hidden = !(pickedPos >= 0 && why);
    $('gameover-cols').classList.toggle('is-single', pickedBox.hidden);
    // the "why not" line of the server starts with the name of the hit block (‘Autopilot’은 아니에요. …), so the name is not written twice
    $('gameover-picked').textContent = pickedPos >= 0 ? why : '';
    const bestNode = $('gameover-best');
    bestNode.hidden = !result.best;
    if (result.best) {
      bestNode.dataset.kind = result.best.kind;
      bestNode.textContent = result.best.text;
    }
    updateButtons();
    show('overlay-gameover');
    updateHint();
  }
  /** No heart left: the run is over without any question being judged wrong. Only the screen knows — the server run is reset by the next `start` like after a wrong answer. */
  function showDown() {
    state.phase = 'over';
    state.sub = 'idle';
    const best = bestRoundsNow();
    const where = state.downIn === 'question' ? `문제 ${state.round}번을 푸는 중에 날아온 것에 ${state.hits}번 부딪혔어요.` : `문제 ${state.round + 1}번을 만나기 전에 장애물에 ${state.hits}번 부딪혔어요.`;
    const earlier = state.wrongs > 0 ? ' 앞에서 틀려서 목숨이 이미 줄어 있었어요.' : '';
    $('down-sub').textContent = `${where}${earlier} 목숨(♥)을 모두 잃었어요. 이번에는 ${state.streak}문제를 맞혔고, 내 최고는 ${best}문제예요. 처음부터 다시 해요.`;
    quiz.classList.remove('is-in');
    updateButtons();
    show('overlay-down');
    updateHint();
  }

  /* ───────── hazards ───────── */
  const playerWorldX = () => state.camX + state.player.x;
  function rewardDodge(hz, near) {
    state.combo += 1;
    state.dodges += near ? 3 : 1;
    HL.record('dodge', { sprite: hz.sprite, near, combo: state.combo });
    const x = hz.cx - state.camX;
    burst('star', x, view.gy - hz.y - hz.h - 2, near ? 8 : 3, { min: 20, max: near ? 70 : 40, life: near ? 0.55 : 0.4, color: near ? '#7ee7ff' : '#ffe27a', size: near ? 5 : 3 });
    if (near) {
      Sound.play('near');
      pop('아슬아슬! +3', state.player.x, state.player.y - 34, 'near');
    } else Sound.play('dodge', state.combo);
    if (state.combo > 0 && state.combo % 5 === 0) {
      banner(`${state.combo}번 연속 피했어요!`, 'good');
      burst('star', state.player.x, state.player.y - 12, 14, { min: 40, max: 120, life: 0.8, color: '#7ee7ff', size: 5 });
    }
    $('stat-dodge').classList.remove('is-up');
    void $('stat-dodge').offsetWidth;
    $('stat-dodge').classList.add('is-up');
  }
  function stomp(hz) {
    const p = state.player;
    hz.state = 'squashed';
    hz.fade = 0;
    state.combo += 1;
    state.dodges += 3;
    HL.record('stomp', { sprite: hz.sprite });
    p.vy = keys.jump ? -260 : -190;
    p.onGround = false;
    p.jumpHeld = keys.jump;
    freeze = reduced.matches ? 0 : 0.04;
    Sound.play('stomp');
    burst('star', hz.cx - state.camX, view.gy - hz.h, 9, { min: 30, max: 90, life: 0.5, color: '#b6f2a2', size: 5 });
    pop('밟았다! +3', state.player.x, state.player.y - 34, 'near');
    $('stat-dodge').classList.remove('is-up');
    void $('stat-dodge').offsetWidth;
    $('stat-dodge').classList.add('is-up');
  }
  function hurt(reason, hz) {
    const p = state.player;
    state.hp = Math.max(0, state.hp - 1);
    state.hits += 1;
    state.combo = 0;
    p.invul = INVUL;
    p.hurt = 0.5;
    p.stumble = STUMBLE;
    p.jumpHeld = false;
    if (hz) hz.touched = true;
    if (p.onGround && !p.pitFall) {
      p.vy = -140;
      p.onGround = false;
    }
    freeze = reduced.matches ? 0 : 0.07;
    shake = reduced.matches ? 0 : 0.25;
    hurtFlash = reduced.matches ? 0 : 0.35;
    Sound.play('hurt');
    burst('debris', p.x, p.y - 10, 8, { min: 40, max: 110, g: 300, color: '#ff5d73', life: 0.5 });
    pop('아야!', p.x, p.y - 30, 'hurt');
    updateHearts();
    $('stat-hp').classList.remove('is-hit');
    void $('stat-hp').offsetWidth;
    $('stat-hp').classList.add('is-hit');
    HL.record('hurt', { hp: state.hp, reason, round: state.round, pattern: hz?.pattern ?? null, q: Boolean(hz?.q), phase: state.sub });
    announce(`부딪혔어요. 목숨 ${state.hp}`);
    if (state.hp <= 0) knockedOut();
  }
  function knockedOut() {
    const p = state.player;
    // the hearts can run out while running AND while a question is up (nothing is judged then either: the question is simply abandoned like by closing the tab)
    state.downIn = state.sub === 'play' ? 'question' : 'run';
    state.sub = 'down';
    state.quizActive = false;
    qPlan = [];
    state.qWarnings = [];
    vanishQuestionHazards();
    keys.left = keys.right = keys.jump = keys.down = false;
    p.dead = true;
    p.vy = -190;
    p.vx = 0;
    p.onGround = false;
    p.pitFall = false;
    fallT = 0;
    Sound.play('down');
    HL.record('down', { round: state.round, streak: state.streak, inQuestion: state.downIn === 'question' });
    announce('목숨이 다 떨어졌어요. 처음부터 다시 해요.');
    updateTime();
    updateHint();
  }

  function updateHazards(dt) {
    const p = state.player;
    const pwx = playerWorldX();
    const feetH = view.gy - p.y;
    const topH = feetH + (p.duck ? HIT.duckTop : HIT.top);
    // hazards act while running and while a question is up (until a block is hit or the time is up); a window that lost the keyboard cannot dodge, so what flies in then does no harm
    const acting = state.sub === 'run' || (state.sub === 'play' && state.quizActive);
    const harmful = state.sub === 'run' || state.focused;
    for (const hz of hazards) {
      hz.age += dt;
      if (hz.state === 'squashed') {
        hz.fade += dt;
        continue;
      }
      hz.cx += hz.vw * dt;
      if (hz.vy) {
        hz.y += hz.vy * dt;
        if (hz.vy < 0 && hz.y <= 0) {
          hz.y = 0; // a diving wasp levels out just above the ground
          hz.vy = 0;
        }
      }
      if (hz.state === 'vanish') {
        hz.fade += dt;
        continue;
      }
      if (hz.state === 'passed' || !acting) continue;
      const dx = hz.cx - pwx;
      if (hz.kind === 'pit') {
        const inside = Math.abs(dx) < hz.hw - 2;
        if (!hz.bridged && inside) hz.minClear = Math.min(hz.minClear, feetH);
        if (!hz.bridged && p.onGround && !p.pitFall && state.sub === 'run' && Math.abs(dx) < hz.hw - 4) {
          p.pitFall = true;
          p.pitHz = hz;
          p.vy = 80;
          p.vx = 0;
          hz.fell = true;
          hurt('pit', hz);
        } else if (dx < -(hz.hw + HIT.halfW)) {
          hz.state = 'passed';
          if (!hz.fell && !hz.touched) rewardDodge(hz, hz.minClear <= NEAR);
        }
        continue;
      }
      const hazardTop = hz.y + hz.h;
      const side = hz.hw - 2 + HIT.halfW;
      const near = Math.abs(dx) < side + 3;
      if (near && p.invul <= 0) {
        if (feetH >= hazardTop - 1) hz.minClear = Math.min(hz.minClear, feetH - hazardTop);
        else if (topH <= hz.y + 1) hz.minClear = Math.min(hz.minClear, hz.y - topH);
      }
      if (Math.abs(dx) < side && feetH < hazardTop - 1 && topH > hz.y + 1 && !hz.touched) {
        if (hz.stomp && p.vy > 0 && feetH >= hazardTop - 7) stomp(hz);
        else if (p.invul > 0 || !harmful) hz.touched = true;
        else hurt(hz.kind, hz);
        if (state.sub === 'down') return;
      }
      if (dx < -(hz.hw + HIT.halfW + 1)) {
        hz.state = 'passed';
        if (!hz.touched) rewardDodge(hz, Number.isFinite(hz.minClear) && hz.minClear <= NEAR);
      }
    }
    hazards = hazards.filter((hz) => (hz.state === 'vanish' ? hz.fade < 0.45 : hz.cx - state.camX > -80 || (hz.state === 'live' && !hz.q)));
  }
  /** Nothing of this stretch is still on its way to the character (the question can come). */
  const courseClear = () => !hazards.some((hz) => hz.state === 'live' && hz.cx + hz.hw + 6 > playerWorldX());

  /* ───────── things that fly in while a question is up ───────── */
  let qSerial = 1000;
  /** The warning marks and the spawns of the question on screen (course.js planQuestion): called every step while the countdown runs. */
  function updateQuestionSpawns(dt) {
    qClock += dt;
    const marks = [];
    for (const entry of qPlan) {
      if (entry.spawned) continue;
      if (!entry.warned && qClock >= entry.warnAt) {
        entry.warned = true;
        Sound.play('warn');
      }
      if (qClock >= entry.t) {
        entry.spawned = true;
        hazards.push({
          id: ++hazardSerial, pattern: `q:${entry.id}`, q: true, sprite: entry.sprite, kind: entry.kind, fly: entry.fly, cx: state.camX + entry.x0, hw: entry.hw, h: entry.h, y: entry.y, vy: entry.vy, vw: entry.vx,
          stomp: entry.stomp, at: entry.t, state: 'live', age: 0, minClear: Infinity, fade: 0, bridged: false, fell: false, touched: false,
        });
      } else if (entry.warned) marks.push({ x: view.W - 7, y: entry.y + entry.h / 2, left: Math.round((entry.t - qClock) * 100) / 100 });
    }
    state.qWarnings = marks;
  }
  /** A block was hit, the time is up or the hearts are gone: what is still flying in poofs away and nothing new comes. */
  function vanishQuestionHazards() {
    qPlan = [];
    state.qWarnings = [];
    for (const hz of hazards) {
      if (!hz.q || hz.state !== 'live') continue;
      hz.state = 'vanish';
      hz.fade = 0;
      const sx = hz.cx - state.camX;
      if (sx > -10 && sx < view.W + 10) burst('dust', sx, view.gy - hz.y - hz.h / 2, 5, { min: 10, max: 40, vy: -10, color: dustColor(), life: 0.35 });
    }
  }

  /* ───────── physics ───────── */
  function movePlayer(dt) {
    const p = state.player;
    const walking = state.sub === 'play';
    const running = runLike();
    const act = walking || running;
    const dir = walking ? (keys.right ? 1 : 0) - (keys.left ? 1 : 0) : 0;
    const factor = p.onGround ? 1 : MOVE.air;
    if (walking) {
      if (dir !== 0) {
        if (Math.sign(p.vx) === -dir && p.onGround && Math.abs(p.vx) > 70 && dustT <= 0) {
          burst('dust', p.x, p.y - 1, 4, { angle: dir > 0 ? Math.PI : 0, min: 10, max: 40, vy: -12, g: -10, color: dustColor(), life: 0.3 });
          dustT = 0.1;
        }
        p.vx += dir * MOVE.accel * factor * dt * (Math.sign(p.vx) === -dir ? 1.6 : 1);
        p.face = dir;
      } else {
        const drop = MOVE.friction * (p.onGround ? 1 : 0.25) * dt;
        p.vx = Math.abs(p.vx) <= drop ? 0 : p.vx - Math.sign(p.vx) * drop;
      }
    } else if (!running) {
      const drop = MOVE.friction * (p.onGround ? 1 : 0.25) * dt;
      p.vx = Math.abs(p.vx) <= drop ? 0 : p.vx - Math.sign(p.vx) * drop;
    } else p.vx = 0;
    p.vx = clamp(p.vx, -MOVE.max, MOVE.max);
    const prevTop = p.y - BODY.h;
    if (!running) {
      p.x = clamp(p.x + p.vx * dt, 10, view.W - 10);
      if (p.x <= 10 || p.x >= view.W - 10) p.vx = 0;
    }

    // ducking: only on the ground; in the air ↓ makes the fall faster
    p.duck = act && p.onGround && keys.down && !p.pitFall && state.sub === 'run';
    // jump: buffered a little before landing, forgiven a little after leaving the ground; holding it makes the jump higher
    jumpBuffer = Math.max(0, jumpBuffer - dt);
    coyote = p.onGround ? JUMP.coyote : Math.max(0, coyote - dt);
    if (act && !p.pitFall && jumpBuffer > 0 && coyote > 0) {
      p.vy = -JUMP.v;
      p.onGround = false;
      p.duck = false;
      coyote = 0;
      jumpBuffer = 0;
      p.jumpHeld = true;
      Sound.play('jump');
      burst('dust', p.x, p.y - 1, 4, { angle: -Math.PI / 2, min: 6, max: 30, color: dustColor(), life: 0.28 });
    }
    if (!keys.jump && p.jumpHeld) {
      // let go early: the rise is cut short (a tap is a small hop, only a held key goes high)
      p.jumpHeld = false;
      if (p.vy < -JUMP.cut) p.vy = -JUMP.cut;
    }
    let g = p.vy < 0 && p.jumpHeld && act ? JUMP.gHold : JUMP.gFall;
    if (act && keys.down && !p.onGround && !p.pitFall && p.vy > -60) g += FAST_FALL;
    p.vy += g * dt;
    p.y += p.vy * dt;
    if (p.pitFall) {
      // into the pit and out again: a plank is laid over it, and the character drops back onto the ground beyond
      if (p.y > view.gy + 20) {
        p.pitFall = false;
        p.y = view.gy - 34;
        p.vy = -30;
        p.onGround = false;
        if (p.pitHz) p.pitHz.bridged = true;
        burst('dust', p.x, view.gy - 2, 8, { angle: -Math.PI / 2, min: 20, max: 60, color: dustColor(), life: 0.4 });
      }
    } else if (p.y >= view.gy) {
      if (!p.onGround && p.vy > 60) {
        Sound.play('land');
        burst('dust', p.x - 4, view.gy - 1, 3, { angle: Math.PI, min: 12, max: 38, vy: -8, color: dustColor(), life: 0.3 });
        burst('dust', p.x + 4, view.gy - 1, 3, { angle: 0, min: 12, max: 38, vy: -8, color: dustColor(), life: 0.3 });
      }
      p.y = view.gy;
      p.vy = 0;
      p.onGround = true;
    } else if (p.y < view.gy - 0.5) p.onGround = false;

    if (walking) {
      const underside = view.gy - LIFT;
      if (p.vy < 0) {
        const top = p.y - BODY.h;
        for (const b of blocks) {
          if (Math.abs(p.x - b.sx) < BLOCK / 2 + BODY.halfW - 1 && prevTop >= underside - 0.01 && top < underside) {
            p.y = underside + BODY.h;
            p.vy = 80;
            p.vx *= 0.3;
            hitBlock(b);
            return;
          }
        }
      }
      let target = -1;
      if (p.onGround) for (const b of blocks) if (Math.abs(p.x - b.sx) < BLOCK / 2 + BODY.halfW - 3) target = b.pos;
      state.target = target;
    }

    const speedNow = running || state.sub === 'run' ? camV : Math.abs(p.vx);
    if (p.onGround && speedNow > 50) {
      dustT -= dt;
      stepT -= dt;
      if (dustT <= 0) {
        burst('dust', p.x - p.face * 4, view.gy - 1, 1, { angle: p.face > 0 ? Math.PI : 0, min: 6, max: 22, vy: -14, color: dustColor(), life: 0.32, size: 2 });
        dustT = 0.075;
      }
      if (stepT <= 0) {
        Sound.play('step');
        stepT = running ? 0.17 : 0.2;
      }
    } else dustT -= dt;
    animT += dt * (running ? Math.max(0.4, camV / 36) : Math.max(0.4, Math.abs(p.vx) / 60));
  }

  function update(dt) {
    if (freeze > 0) {
      freeze -= dt;
      updateParticles(dt * 0.2);
      return;
    }
    if (state.paused && runLike()) return;
    state.ticks += 1; // steps in which the world moved (the dodging learner of the tests counts its frames by this)
    time += dt;
    shake = Math.max(0, shake - dt);
    hurtFlash = Math.max(0, hurtFlash - dt);
    fadeT = Math.min(1, fadeT + dt / 1.5);
    if (fadeT >= 1) worldPrev = null;
    const p = state.player;
    p.invul = Math.max(0, p.invul - dt);
    p.hurt = Math.max(0, p.hurt - dt);
    p.stumble = Math.max(0, (p.stumble ?? 0) - dt);
    app.classList.toggle('is-hurt', hurtFlash > 0);
    for (const list of [blocks, oldBlocks]) {
      for (const b of list) {
        b.bump = Math.max(0, b.bump - dt / 0.26);
        b.glow = b.glow > 0 && b.state !== 'answer' ? Math.max(0, b.glow - dt * 0.4) : b.glow;
      }
    }
    const subBefore = state.sub;
    switch (subBefore) {
      case 'run': {
        const want = Course.speedAt(runTotal) * (p.stumble > 0 ? STUMBLE + 0.1 : 1);
        camV = approach(camV, want, p.stumble > 0 ? 0 : 420, 1500, dt);
        state.camX += camV * dt;
        runTotal += dt;
        state.runClock += dt;
        p.x += (runX() - p.x) * (1 - Math.exp(-6 * dt));
        p.face = 1;
        movePlayer(dt);
        updateHazards(dt);
        if (state.sub === 'run' && state.runClock >= runSeconds() && courseClear()) startQuestion();
        // speed lines: the faster the world runs past, the more streaks fly by
        if (!reduced.matches && camV > 110 && Math.random() < dt * 26) burst('line', view.W + 4, rand(20, view.gy - 8), 1, { angle: Math.PI, min: camV * 1.4, max: camV * 2.1, life: 0.55, size: Math.floor(rand(8, 24)) });
        updateTime();
        break;
      }
      case 'runin': {
        const remaining = camTarget - state.camX;
        const cap = Math.max(Course.speedAt(runTotal), INTRO_V);
        const want = Math.min(cap, remaining * 6 + 14);
        camV = approach(camV, want, 600, 1800, dt);
        state.camX = Math.min(camTarget, state.camX + camV * dt);
        p.x += (arenaStart() - p.x) * (1 - Math.exp(-4 * dt));
        p.face = 1;
        movePlayer(dt);
        runTotal += dt;
        if (!reduced.matches && camV > 90 && Math.random() < dt * 26) burst('line', view.W + 4, rand(20, view.gy - 8), 1, { angle: Math.PI, min: camV * 1.4, max: camV * 2.1, life: 0.55, size: Math.floor(rand(8, 24)) });
        const progress = 1 - remaining / (view.W + 40);
        if (progress > 0.45) signsBox.classList.add('is-in');
        if (remaining < 0.6) {
          state.camX = camTarget;
          p.vx = 0;
          beginPlay();
        }
        break;
      }
      case 'play':
        // the clock is the wall clock (the server keeps the same one): a tab that was away, or a slow frame, cannot stop it
        state.timeLeft = state.roundSeconds - (performance.now() - roundStartedAt) / 1000;
        {
          const seconds = Math.ceil(state.timeLeft - 1e-6);
          if (seconds !== lastTick) {
            lastTick = seconds;
            if (seconds <= 3 && seconds > 0) Sound.play('tick');
          }
        }
        movePlayer(dt);
        if (state.sub === 'play') updateQuestionSpawns(dt);
        updateHazards(dt);
        if (state.sub === 'play' && state.timeLeft <= 0) timeIsUp();
        // the last seconds: a drop of sweat now and then
        if (state.sub === 'play' && state.timeLeft < 5) {
          sweatT -= dt;
          if (sweatT <= 0 && p.onGround && Math.abs(p.vx) < 30) {
            burst('sweat', p.x + p.face * 6, p.y - 17, 1, { angle: -Math.PI / 2 + p.face * 0.7, min: 28, max: 42, g: 280, life: 0.5, color: '#8fd3ff' });
            sweatT = 0.75;
          }
        }
        updateTime();
        break;
      case 'hit':
        movePlayer(dt);
        hitT += dt;
        if (hitT >= HIT_MS) {
          animEnd = performance.now();
          state.sub = 'await';
          awaitT = 0;
        }
        break;
      case 'await':
        movePlayer(dt);
        if (!animEnd) animEnd = performance.now();
        awaitT += dt;
        if (verdict) applyVerdict();
        else if (verdictError) failed(verdictError);
        else if (awaitT > SLOW_NOTE_AT && !state.waiting) {
          state.waiting = true;
          note('정답을 확인하는 중이에요…');
        }
        break;
      case 'correct':
        movePlayer(dt);
        celebrateT += dt;
        if (celebrateT > 0.9) showCorrectCard();
        break;
      case 'slip':
        movePlayer(dt);
        slipT += dt;
        if (slipT > 1.1) showMissCard();
        break;
      case 'wrong':
        fallT += dt;
        p.vy += 900 * dt;
        p.y += p.vy * dt;
        p.x += p.vx * dt;
        if (fallT > 1.9 || p.y > view.gy + 90) {
          state.sub = 'card';
          showGameOver();
        }
        break;
      case 'down':
        camV = approach(camV, 0, 0, 900, dt);
        state.camX += camV * dt;
        fallT += dt;
        p.vy += 900 * dt;
        p.y += p.vy * dt;
        updateHazards(dt);
        if (fallT > 1.7 || p.y > view.gy + 90) {
          state.sub = 'card';
          showDown();
        }
        break;
      default:
        camV = approach(camV, 0, 0, 900, dt);
        if (!p.dead) movePlayer(dt); // a character that fell out of the picture stays out while the card is up
    }
    // what is left of the things that flew in during a question poofs away on its own
    if (subBefore !== 'run' && subBefore !== 'play' && subBefore !== 'down') updateHazards(dt);
    state.speed = Math.round(camV);
    updateParticles(dt);
    if (!reduced.matches && state.phase === 'running' && birds.length === 0 && Math.random() < dt / 14 && !state.night) birds.push({ x: view.W + 10, y: rand(30, 70), v: rand(26, 40) });
    for (const bird of birds) bird.x -= bird.v * dt;
    birds = birds.filter((b) => b.x > -12);
    if (!reduced.matches && !balloon && state.phase !== 'loading' && Math.random() < dt / 24) balloon = { x: view.W + 14, y: rand(40, 84), v: rand(7, 11) };
    if (balloon) {
      balloon.x -= balloon.v * dt;
      if (balloon.x < -26) balloon = null;
    }
    if (state.phase === 'victory') {
      // confetti rain and a happy hop
      victoryT += dt;
      if (!reduced.matches && victoryT < 4.5 && Math.random() < dt * 45) burst('confetti', rand(0, view.W), -4, 1, { angle: Math.PI / 2, min: 20, max: 60, g: 45, life: 3.2, color: ['#7ee7ff', '#ffe27a', '#f472b6', '#a79bff', '#5eead4'][Math.floor(rand(0, 5))] });
      if (p.onGround && victoryT % 0.8 < dt) {
        p.vy = -175;
        p.onGround = false;
        Sound.play('jump');
      }
    }
    // the score on the bar counts up to the real one, the dodges too
    if (scoreView !== state.score) {
      const diff = state.score - scoreView;
      scoreView = reduced.matches ? state.score : scoreView + Math.sign(diff) * Math.min(Math.abs(diff), Math.max(1, Math.abs(diff) * 0.22));
      $('hud-score').textContent = String(Math.round(scoreView));
    }
    if (dodgeView !== state.dodges) {
      const diff = state.dodges - dodgeView;
      dodgeView = reduced.matches ? state.dodges : dodgeView + Math.sign(diff) * Math.min(Math.abs(diff), Math.max(0.5, Math.abs(diff) * 0.3));
      $('hud-dodge').textContent = String(Math.round(dodgeView));
    }
    syncBlocks();
    syncSigns();
    syncHazards();
  }
  function failed(error) {
    state.judging = false;
    verdictError = null;
    note('');
    showFatal('게임을 이어갈 수 없어요', error?.message || '서버와 연결하지 못했어요. 다시 시작해 주세요.');
  }
  function updateParticles(dt) {
    for (const q of particles) {
      q.life += dt;
      q.vy += q.g * dt;
      q.x += q.vx * dt;
      q.y += q.vy * dt;
    }
    particles = particles.filter((q) => q.life < q.max);
  }
  function syncBlocks() {
    for (const list of [blocks, oldBlocks]) for (const b of list) b.sx = b.wx - state.camX;
    state.blocks = blocks.map((b) => ({ pos: b.pos, x: Math.round(b.sx * 10) / 10, label: b.label, state: b.state }));
  }
  function syncHazards() {
    state.hazards = hazards
      .filter((hz) => hz.state !== 'passed' || hz.cx - state.camX > -20)
      .map((hz) => ({ id: hz.id, kind: hz.kind, sprite: hz.sprite, fly: hz.fly, pattern: hz.pattern ?? null, q: Boolean(hz.q), x: Math.round((hz.cx - state.camX) * 10) / 10, w: hz.hw * 2, h: hz.h, y: Math.round(hz.y * 10) / 10, vy: hz.vy || 0, vw: hz.vw, state: hz.state, stomp: hz.stomp, bridged: hz.bridged }));
  }
  function syncSigns() {
    const cp = view.cssPerPx;
    const width = view.signW;
    blocks.forEach((b, pos) => {
      const sign = signs[pos];
      const bob = reduced.matches ? 0 : Math.round(Math.sin(time * 2 + pos * 0.9) * 1.2);
      const x = b.sx * cp - width / 2 - 2;
      const y = (view.gy - LIFT - BLOCK - b.bump * 6 - bob) * cp - 12;
      sign.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translateY(-100%)`;
      sign.classList.toggle('is-target', state.target === pos && state.sub === 'play');
      sign.classList.toggle('is-picked', pickedPos === pos && state.sub !== 'wrong' && state.sub !== 'correct' && state.sub !== 'slip');
    });
  }

  /* ───────── drawing ───────── */
  function layer(img, factor, top, extra = 0) {
    const w = img.width;
    let x = -((((state.camX * factor + extra) % w) + w) % w);
    for (; x < view.W; x += w) ctx.drawImage(img, Math.round(x), Math.round(top));
  }
  function drawSky(w) {
    const t = w.theme;
    const n = t.sky.length;
    const band = Math.ceil(view.gy / n);
    for (let i = 0; i < n; i++) {
      ctx.fillStyle = t.sky[i];
      ctx.fillRect(0, i * band, view.W, band + 1);
    }
    ctx.fillStyle = t.sky[n - 1];
    ctx.fillRect(0, view.gy, view.W, view.H - view.gy);
    if (w.night) {
      for (const s of stars) {
        const tw = Math.sin(time * 1.8 + s.ph);
        if (tw < -0.6) continue;
        ctx.fillStyle = tw > 0.7 ? '#ffffff' : '#b9c4ff';
        ctx.fillRect((s.x - Math.round(state.camX * 0.02)) % (view.W + 40), s.y, s.s, s.s);
      }
      const mx = Math.round(view.W * 0.82 - state.camX * 0.01);
      Art.ellipse(ctx, t.sun, mx, 40, 10, 10);
      Art.ellipse(ctx, t.sky[1], mx + 5, 37, 8, 8);
      ctx.fillStyle = '#e1e4ff';
      ctx.fillRect(mx - 6, 40, 2, 2);
    } else {
      const sx = Math.round(view.W * 0.82 - state.camX * 0.01);
      Art.ellipse(ctx, '#ffe27a', sx, 40, 12, 12);
      Art.ellipse(ctx, t.sun, sx, 40, 9, 9);
      ctx.fillStyle = '#ffe27a';
      const spin = reduced.matches ? 0 : time * 0.4;
      for (let i = 0; i < 8; i++) {
        const a = spin + (i * Math.PI) / 4;
        ctx.fillRect(Math.round(sx + Math.cos(a) * 19), Math.round(40 + Math.sin(a) * 19), 2, 2);
      }
    }
  }
  function drawWorld(w) {
    const tilt = (state.player.x - arenaStart()) * 0.3;
    const drift = reduced.matches ? 0 : time * 7;
    layer(w.clouds, 0.05, 14, drift);
    layer(w.city, 0.1, view.gy - 74 + 6, tilt * 0.1);
    layer(w.hillFar, 0.22, view.gy - 70 + 4, tilt * 0.22);
    layer(w.hillNear, 0.42, view.gy - 56 + 2, tilt * 0.42);
    layer(w.bushes, 0.75, view.gy - 56 + 4, tilt * 0.75);
  }
  function drawProps() {
    for (const bird of birds) {
      const flap = Math.floor(time * 6) % 2;
      ctx.fillStyle = '#2b3a6b';
      ctx.fillRect(Math.round(bird.x) - 3, Math.round(bird.y) + (flap ? -1 : 1), 3, 1);
      ctx.fillRect(Math.round(bird.x), Math.round(bird.y), 1, 1);
      ctx.fillRect(Math.round(bird.x) + 1, Math.round(bird.y) + (flap ? -1 : 1), 3, 1);
    }
    if (balloon) ctx.drawImage(Art.balloon, Math.round(balloon.x), Math.round(balloon.y + (reduced.matches ? 0 : Math.sin(time * 1.3) * 2)));
  }
  /** The scenery in front of the ground: tufts and signposts, flowers that sway in the wind. */
  function drawFront(w) {
    layer(w.decor, 1, view.gy - 20);
    const colors = w.theme.flower;
    const base = Math.round(state.camX);
    for (const f of flowers) {
      for (let x = f.x - (((base % 640) + 640) % 640); x < view.W; x += 640) {
        if (x < -4) continue;
        const lean = reduced.matches ? 0 : Math.round(Math.sin(time * 2.2 + f.ph) * 1.2);
        const top = view.gy - f.h;
        ctx.fillStyle = w.theme.grass[2];
        ctx.fillRect(x, top + 2, 1, f.h - 2);
        ctx.fillStyle = colors[f.c];
        ctx.fillRect(x + lean - 1, top, 3, 1);
        ctx.fillRect(x + lean, top - 1, 1, 3);
        ctx.fillStyle = '#ffd23f';
        ctx.fillRect(x + lean, top, 1, 1);
      }
    }
  }
  function drawGround(w) {
    let gx = -((Math.round(state.camX) % 64) + 64) % 64;
    for (; gx < view.W; gx += 64) ctx.drawImage(w.ground, gx, view.gy);
  }
  /** Everything behind the character that has the palette of a zone: sky, hills, ground. The new zone fades in over the old one. */
  function drawScenery() {
    const layers = worldPrev ? [worldPrev, world] : [world];
    layers.forEach((w, i) => {
      ctx.globalAlpha = worldPrev && i === 1 ? fadeT : 1;
      drawSky(w);
      drawWorld(w);
      if (i === layers.length - 1) drawProps();
      drawFront(w);
      drawGround(w);
    });
    ctx.globalAlpha = 1;
    for (const b of oldBlocks) drawBlock(b);
  }
  function drawBlock(b) {
    const bob = reduced.matches ? 0 : Math.round(Math.sin(time * 2 + b.pos * 0.9) * 1.2);
    const x = Math.round(b.sx - BLOCK / 2);
    const bump = b.bump > 0 ? Math.round(Math.sin(Math.min(1, b.bump) * Math.PI) * 7) : 0;
    const y = Math.round(view.gy - LIFT - BLOCK - bump - bob);
    if (x > view.W || x < -BLOCK - 2) return;
    let image = Art.block.question;
    if (b.used) image = Art.block.used;
    else if (!reduced.matches) {
      const cycle = (time + b.pos * 0.28) % 3.4;
      const frame = Math.floor(cycle / 0.1);
      if (frame < Art.block.shine.length) image = Art.block.shine[frame];
    }
    ctx.drawImage(image, x, y);
    const mark = b.state === 'right' ? '#35d07f' : b.state === 'wrong' ? '#ff5d73' : b.glow > 0 && b.state === 'answer' ? '#35d07f' : null;
    if (mark) {
      ctx.fillStyle = mark;
      ctx.fillRect(x - 1, y - 1, BLOCK + 2, 1);
      ctx.fillRect(x - 1, y + BLOCK, BLOCK + 2, 1);
      ctx.fillRect(x - 1, y, 1, BLOCK);
      ctx.fillRect(x + BLOCK, y, 1, BLOCK);
    }
    if (state.target === b.pos && state.sub === 'play') {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(x, y - 1, BLOCK, 1);
      ctx.fillRect(x, y + BLOCK, BLOCK, 1);
      ctx.fillRect(x - 1, y, 1, BLOCK);
      ctx.fillRect(x + BLOCK, y, 1, BLOCK);
      const jig = reduced.matches ? 0 : Math.round(Math.sin(time * 9) * 1.2);
      const ax = Math.round(b.sx);
      const ay = y + BLOCK + 4 + jig;
      ctx.fillStyle = '#1b2a6b';
      for (let i = 0; i < 4; i++) ctx.fillRect(ax - i, ay + i, i * 2 + 1, 1);
      ctx.fillStyle = '#ffffff';
      for (let i = 0; i < 3; i++) ctx.fillRect(ax - i, ay + 1 + i, i * 2 + 1, 1);
    }
  }
  /** The gaps in the ground: a dark hole with a lip of earth, or the plank that was laid over it after the character fell in. */
  function drawPits() {
    for (const hz of hazards) {
      if (hz.kind !== 'pit') continue;
      const x = Math.round(hz.cx - hz.hw - state.camX);
      const w = Math.round(hz.hw * 2);
      if (x > view.W || x + w < 0) continue;
      if (hz.bridged) {
        ctx.fillStyle = '#7c4a26';
        ctx.fillRect(x, view.gy, w, 3);
        ctx.fillStyle = '#c58a52';
        ctx.fillRect(x, view.gy, w, 1);
        ctx.fillStyle = '#4a2c14';
        for (let nx = x + 4; nx < x + w - 2; nx += 8) ctx.fillRect(nx, view.gy + 1, 1, 1);
        continue;
      }
      ctx.fillStyle = '#150d26';
      ctx.fillRect(x, view.gy, w, GROUND_H);
      ctx.fillStyle = '#241640';
      ctx.fillRect(x, view.gy + 6, w, 3);
      ctx.fillRect(x, view.gy + 16, w, 3);
      ctx.fillStyle = world.theme.dirtDark;
      ctx.fillRect(x - 1, view.gy, 1, GROUND_H);
      ctx.fillRect(x + w, view.gy, 1, GROUND_H);
      ctx.fillStyle = world.theme.grass[2];
      ctx.fillRect(x - 2, view.gy, 2, 2);
      ctx.fillRect(x + w, view.gy, 2, 2);
      // two eyes that glow at the bottom of the pit, now and then
      if (!reduced.matches && Math.floor(time * 1.3 + hz.id) % 3 === 0) {
        ctx.fillStyle = '#ff5d73';
        ctx.fillRect(x + Math.round(w / 2) - 3, view.gy + 24, 2, 2);
        ctx.fillRect(x + Math.round(w / 2) + 2, view.gy + 24, 2, 2);
      }
    }
  }
  function drawHazards() {
    for (const hz of hazards) {
      if (hz.kind === 'pit') continue;
      const sprite = Art.hazards[hz.sprite];
      const sx = Math.round(hz.cx - state.camX);
      if (sx < -30 || sx > view.W + 30) continue;
      let img;
      let bob = 0;
      if (hz.state === 'squashed') {
        if (hz.fade > 0.5) continue;
        img = Art.hazards.slimeFlat.img;
      } else if (hz.sprite === 'slime') img = sprite[Math.floor((hz.age * 5 + hz.id) % 2)].img;
      else if (hz.sprite === 'beetle') img = sprite[Math.floor(hz.age * 8) % 2].img;
      else if (hz.sprite === 'boulder') img = sprite[(3 - (Math.floor(hz.age * 10 + hz.id) % 4) + 4) % 4].img; // it rolls to the left: the cracks turn anticlockwise
      else if (hz.sprite === 'wasp') {
        img = sprite[Math.floor(hz.age * 16) % 2].img;
        bob = reduced.matches ? 0 : Math.round(Math.sin(hz.age * 9 + hz.id) * 0.9);
      } else if (hz.sprite === 'bat') {
        img = sprite[[0, 1, 2, 1][Math.floor(hz.age * 11) % 4]].img;
        bob = reduced.matches ? 0 : Math.round(Math.sin(hz.age * 5 + hz.id) * 1.4);
      } else img = sprite.img;
      if ((hz.state === 'squashed' && hz.fade > 0.3 && Math.floor(hz.fade * 30) % 2) || (hz.state === 'vanish' && (hz.fade > 0.3 || Math.floor(hz.fade * 40) % 2))) continue;
      ctx.drawImage(img, sx - Math.floor(img.width / 2), Math.round(view.gy - hz.y - (img.height - 1) - bob));
    }
  }
  /** While a question is up: a blinking arrow at the right edge, at the height of what is about to fly in. */
  function drawWarnings() {
    if (!state.qWarnings.length) return;
    for (const mark of state.qWarnings) {
      const blink = mark.left < 0.3 ? Math.floor(time * 20) % 2 === 0 : Math.floor(time * 8) % 2 === 0;
      if (!blink && !reduced.matches) continue;
      const x0 = Math.round(mark.x) - 5; // the tip of the arrow points left, into the screen
      const cy = clamp(Math.round(view.gy - mark.y), 8, view.gy - 7);
      ctx.fillStyle = '#1a1030';
      for (let i = -1; i <= 5; i++) ctx.fillRect(x0 + i, cy - Math.max(0, i) - 1, 1, 2 * Math.max(0, i) + 3);
      ctx.fillStyle = '#ffd23f';
      for (let i = 0; i <= 4; i++) ctx.fillRect(x0 + i, cy - i, 1, 2 * i + 1);
      ctx.fillStyle = '#ff7a3c';
      ctx.fillRect(x0 + 3, cy, 2, 1);
    }
  }
  function drawPlayer() {
    const p = state.player;
    if (p.x < -30 && state.sub !== 'wrong' && state.sub !== 'down') return;
    if (p.dead && state.sub === 'card') return;
    let name = 'idle0';
    const moving = p.onGround && (Math.abs(p.vx) > 14 || (camV > 30 && (state.sub === 'run' || state.sub === 'runin')));
    if (state.sub === 'wrong' || state.sub === 'down') name = ['dead', 'dead90', 'dead180', 'dead270'][Math.floor(fallT / 0.1) % 4];
    else if (p.hurt > 0 && (state.sub === 'run' || state.sub === 'play' || state.sub === 'slip')) name = 'hit';
    else if (state.sub === 'hit' || state.sub === 'await') name = 'hit';
    else if (state.sub === 'correct' || (state.sub === 'card' && state.phase === 'running')) name = 'happy';
    else if (!p.onGround) name = p.vy < 0 ? 'jump' : 'fall';
    else if (p.duck) name = `duck${Math.floor(animT * 1.6) % 2}`;
    else if (moving) name = `run${Math.floor(animT * 1.6) % 4}`;
    else name = Math.floor(time / 0.5) % 2 ? 'idle1' : time % 3.1 < 0.12 ? 'blink' : 'idle0';
    const frame = Art.frames[name];
    state.pose = name;
    const dead = name.startsWith('dead');
    const w = frame.width;
    const h = frame.height;
    if (dead) {
      const cx = Math.round(p.x);
      const cy = Math.round(p.y - 10);
      ctx.drawImage(frame, cx - Math.floor(w / 2), cy - Math.floor(h / 2));
      if (fallT < 0.9 && !reduced.matches) {
        for (let i = 0; i < 3; i++) {
          const a = time * 9 + (i * Math.PI * 2) / 3;
          ctx.drawImage(Art.star('#ffe27a', 5), Math.round(cx + Math.cos(a) * 11) - 2, Math.round(cy - 14 + Math.sin(a) * 4) - 2);
        }
      }
      return;
    }
    // protected after a hit: the character blinks
    if (p.invul > 0 && (state.sub === 'run' || state.sub === 'play') && Math.floor(time * 14) % 2 === 0) return;
    const ax = Art.PLAYER.anchor.x;
    const ay = Art.PLAYER.anchor.y;
    const x = Math.round(p.x);
    const y = Math.round(p.y);
    if (p.face < 0) {
      ctx.save();
      ctx.translate(x, 0);
      ctx.scale(-1, 1);
      ctx.drawImage(frame, -ax, y - ay);
      ctx.restore();
    } else ctx.drawImage(frame, x - ax, y - ay);
  }
  function drawParticles() {
    for (const q of particles) {
      const k = q.life / q.max;
      if (q.kind === 'dust') {
        const s = Math.max(1, Math.round(q.size * (1 - k * 0.6)));
        ctx.globalAlpha = 1 - k;
        ctx.fillStyle = q.color;
        ctx.fillRect(Math.round(q.x), Math.round(q.y), s, s);
        ctx.globalAlpha = 1;
      } else if (q.kind === 'debris') {
        ctx.fillStyle = q.color;
        ctx.fillRect(Math.round(q.x), Math.round(q.y), 2, 2);
      } else if (q.kind === 'coin') {
        const img = Art.coins[Math.floor(q.life * 14) % 4];
        ctx.globalAlpha = k > 0.75 ? Math.max(0, 1 - (k - 0.75) * 4) : 1;
        ctx.drawImage(img, Math.round(q.x - 5), Math.round(q.y - 5));
        ctx.globalAlpha = 1;
      } else if (q.kind === 'star') {
        ctx.globalAlpha = 1 - k * k;
        ctx.drawImage(Art.star(q.color, q.size), Math.round(q.x - 2), Math.round(q.y - 2));
        ctx.globalAlpha = 1;
      } else if (q.kind === 'line') {
        ctx.globalAlpha = 0.55 * (1 - k);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(Math.round(q.x), Math.round(q.y), q.size, 1);
        ctx.globalAlpha = 1;
      } else if (q.kind === 'confetti') {
        ctx.fillStyle = q.color;
        const wob = Math.floor(q.life * 8 + q.x) % 2;
        ctx.fillRect(Math.round(q.x), Math.round(q.y), wob ? 3 : 2, wob ? 2 : 3);
      } else if (q.kind === 'sweat') {
        ctx.globalAlpha = 1 - k * k;
        ctx.fillStyle = q.color;
        ctx.fillRect(Math.round(q.x), Math.round(q.y), 2, 3);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(Math.round(q.x), Math.round(q.y), 1, 1);
        ctx.globalAlpha = 1;
      }
    }
  }
  function render() {
    if (!world || !view.W) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.imageSmoothingEnabled = false;
    ctx.save();
    if (shake > 0 && !reduced.matches) ctx.translate(Math.round(rand(-2, 2)), Math.round(rand(-2, 2)));
    drawScenery();
    drawPits();
    for (const b of blocks) drawBlock(b);
    drawHazards();
    drawWarnings();
    drawPlayer();
    drawParticles();
    ctx.restore();
  }

  /* ───────── loop ───────── */
  function frame(now) {
    requestAnimationFrame(frame);
    if (!last) last = now;
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    if (document.hidden || state.phase === 'loading') return;
    if (state.phase === 'ready') {
      time += dt;
      updateIdle(dt);
      render();
      return;
    }
    acc += dt;
    let steps = 0;
    while (acc >= STEP && steps < 5) {
      update(STEP);
      acc -= STEP;
      steps += 1;
    }
    if (steps === 5) acc = 0;
    render();
  }
  /** Before the first run: the character waits in the arena and the clouds drift. */
  function updateIdle() {
    particles = [];
    state.player.x = arenaStart();
    state.player.y = view.gy;
  }

  /* ───────── input ───────── */
  const KEYS = { ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right', Space: 'jump', ArrowUp: 'jump', KeyW: 'jump', ArrowDown: 'down', KeyS: 'down' };
  window.addEventListener('keydown', (event) => {
    const action = KEYS[event.code];
    if (action) {
      if (!modalOpen()) event.preventDefault();
      if (event.repeat) return;
      keys[action] = true;
      state.focused = true;
      if (action === 'jump') jumpBuffer = JUMP.buffer;
      Sound.unlock();
    } else if (event.code === 'KeyM') {
      if (!event.repeat) toggleMute();
    }
  });
  window.addEventListener('keyup', (event) => {
    const action = KEYS[event.code];
    if (action) keys[action] = false;
  });
  const releaseKeys = () => {
    keys.left = keys.right = keys.jump = keys.down = false;
  };
  // the keyboard only reaches the game while the game has the focus (a click on the page around it takes it away). While only running there is no clock that matters
  // (the 5 seconds are not the server's), so the run waits; while a question is up the clock does not wait, and the note says so
  window.addEventListener('blur', () => {
    releaseKeys();
    state.focused = false;
    if (state.phase !== 'running') return;
    if (runLike()) {
      state.paused = true;
      note(PAUSE_NOTE);
    } else if (state.sub === 'play') note(FOCUS_NOTE);
  });
  window.addEventListener('focus', () => {
    state.focused = true;
    if (state.paused) {
      state.paused = false;
      note('');
    } else if (noteNode.textContent === FOCUS_NOTE) note('');
  });
  document.addEventListener(
    'pointerdown',
    () => {
      Sound.unlock();
      state.focused = true;
      if (state.paused) {
        state.paused = false;
        note('');
      }
    },
    { capture: true },
  );

  function toggleMute() {
    const on = !Sound.muted;
    Sound.setMuted(on);
    state.muted = on;
    const button = $('btn-mute');
    button.setAttribute('aria-pressed', String(on));
    button.setAttribute('aria-label', on ? '소리 켜기' : '소리 끄기');
    if (!on) Sound.play('click');
  }
  $('btn-mute').addEventListener('click', toggleMute);
  $('btn-start').addEventListener('click', startRun);
  $('btn-retry').addEventListener('click', startRun);
  $('btn-retry-down').addEventListener('click', startRun);
  $('btn-play-again').addEventListener('click', startRun);
  $('btn-next').addEventListener('click', () => {
    if (state.sub !== 'card') return;
    hide('overlay-correct');
    Sound.play('click');
    beginRun();
  });
  $('btn-next-miss').addEventListener('click', () => {
    if (state.sub !== 'card') return;
    hide('overlay-miss');
    Sound.play('click');
    beginRun();
  });
  // a hidden tab shows no pictures and makes no sound (the browser stops the animation, bridge.js suspends the audio), but the clock of a round does NOT wait:
  // the server keeps it (docs/game-challenge.md "라운드 시간 제한"), so the countdown follows the wall clock and the time away counts
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) releaseKeys();
    else last = 0;
  });

  /* ───────── start ───────── */
  const onMedia = () => {
    state.reduced = reduced.matches;
    pickWorld();
  };
  reduced.addEventListener?.('change', onMedia);
  dark.addEventListener?.('change', onMedia);
  // the page's light / dark switch (html[data-theme] of the challenge page) is followed inside the game: the cards by the CSS tokens, the world by day / night
  const syncTheme = () => {
    try {
      const chosen = window.parent.document.documentElement.dataset.theme;
      if (chosen) document.documentElement.dataset.theme = chosen;
      else delete document.documentElement.dataset.theme;
    } catch {}
  };
  if (!HL.standalone) {
    syncTheme();
    try {
      new MutationObserver(syncTheme).observe(window.parent.document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    } catch {}
  }
  new MutationObserver(pickWorld).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  if (typeof ResizeObserver === 'function') new ResizeObserver(fit).observe(app);
  window.addEventListener('resize', fit);
  buildWorlds();
  fit();
  updateButtons();
  updateHearts();
  state.player.x = arenaStart();
  state.player.y = view.gy;
  requestAnimationFrame(frame);
  // the first picture is drawn, then the page is told that the game is ready (it hands over the questions)
  requestAnimationFrame(() => {
    render();
    $('loader-overlay').classList.add('is-done');
    state.phase = 'ready';
    app.dataset.phase = 'ready';
    window.__blkReady = true;
    HL.emit('ready', { features: ['bestRounds', 'round'] });
    window.focus();
  });
})();
