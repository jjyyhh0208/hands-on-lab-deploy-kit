/*
 * Arcade fighter quiz (challenge 14) — the game. A vertical-scrolling shooter on a 240x320 pixel canvas (sprites.js draws every picture, audio.js every sound):
 * the green fighter always flies where the player steers it (arrow keys / WASD, or the mouse) and its missiles fire by themselves. Planes and a bomber come down and
 * meteors have to be dodged. After 5 seconds of battle a question appears and five heal packs (Copilot, Code, Cowork, Autopilot, Copilot Studio) parachute down:
 * flying into the right one heals the fighter and the battle goes on; flying into a wrong one blows the fighter up.
 * The answers are NOT in the browser: the moment a pack is touched the game asks the server (bridge.js → challenge page → API) whether it is the right one.
 * Nothing (score, progress, health) changes before the server has answered; the pick animation hides the wait.
 */
(() => {
  'use strict';
  const hl = window.HL_GAME;
  const data = window.SPACE_DATA;
  const art = window.ARCADE_ART;
  const $ = (id) => document.getElementById(id);

  const bootFailed = (message) => {
    console.error(message);
    window.__spaceReady = true;
    const text = $('loader-text');
    if (text) text.textContent = '게임을 시작하지 못했어요. 새로고침해 주세요.';
    document.querySelector('#loader-overlay .loader-spinner')?.remove();
    if ($('loader-retry')) $('loader-retry').hidden = false;
    hl?.emit('error', { code: 'boot', message: String(message) });
  };
  if (!hl || !data || !art || !window.ARCADE_AUDIO || !Array.isArray(data.choices) || data.choices.length !== 5 || !Array.isArray(data.questions) || !data.questions.length) {
    bootFailed('missing HL_GAME, SPACE_DATA, ARCADE_ART or ARCADE_AUDIO');
    return;
  }

  /* a browser that cannot make a 2D canvas: a clear Korean card (no restart button), no `ready` — so the page asks the server for nothing */
  if (!document.createElement('canvas').getContext?.('2d')) {
    window.__spaceReady = true;
    document.querySelector('#loader-overlay .loader-spinner')?.remove();
    $('loader-text').textContent = '이 브라우저에서는 게임 화면(캔버스)을 쓸 수 없어요.';
    $('fatal-title').textContent = '이 브라우저에서는 게임을 켤 수 없어요';
    $('fatal-text').textContent = 'Chrome · Edge · Firefox · Safari 최신 버전으로 열어 주세요. 다른 챌린지는 챌린지 목록에서 그대로 할 수 있어요.';
    $('fatal-btn').hidden = true;
    $('fatal').classList.add('visible');
    hl.emit('error', { code: 'canvas', message: '2D canvas is not available' });
    return;
  }

  const { W, H } = art;
  const CHOICES = data.choices;
  const TONES = [
    ['#4f74ff', '#2a3fb0'], // Copilot
    ['#12a58f', '#0a5a54'], // Code
    ['#e07a14', '#7c3a06'], // Cowork
    ['#e0307a', '#8a1048'], // Autopilot
    ['#8a5cff', '#4a24a8'], // Copilot Studio
  ];
  const bank = new Map(data.questions.map((question) => [question.id, question]));
  const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
  const rand = (low, high) => low + Math.random() * (high - low);
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const shuffle = (list) => {
    for (let i = list.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [list[i], list[j]] = [list[j], list[i]];
    }
    return list;
  };
  const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
  const reduced = () => motionQuery.matches;

  /* ───────── the numbers of the game (tests may change `hl.config`; nothing else is a setting) ───────── */
  const cfg = {
    battleSeconds: 5, // fighting time before each question
    maxSeconds: 12, // time to answer one question = lab.json game.maxSecondsPerRound (the server keeps the clock: it counts the limit +4 s from the `round` message); the heal packs fall as slowly as this allows
    points: 150, // the challenge's points (lab.json): points of one question = points / questions
    hpMax: 100,
    heal: 40,
    bombs: 3,
    speed: 125, // keyboard speed, game pixels per second
    accel: 1100,
    brake: 900,
    mouseSpeed: 300,
    fireInterval: 0.14,
    packArmSeconds: 1, // heal packs blink and cannot be eaten for this long after they appear
  };
  hl.config = cfg;
  const POINTS = () => cfg.points;
  const MIN_JUDGE_MS = 520; // how long the pick animation lasts at least (the server is asked at the same moment; the result is shown after both)

  const app = $('app');
  const arcade = $('arcade');
  const canvas = $('screen');
  const packsEl = $('packs');
  const quizEl = $('quiz-card');
  const noteEl = $('note');
  const overlays = { start: $('overlay-start'), pause: $('overlay-pause'), gameover: $('overlay-gameover'), victory: $('overlay-victory') };

  const art2 = art.build();
  const S = art2.sprites;
  const shadowCache = new Map();
  const shadowOf = (sprite) => {
    let shadow = shadowCache.get(sprite);
    if (!shadow) {
      shadow = document.createElement('canvas');
      shadow.width = sprite.width;
      shadow.height = sprite.height;
      const g = shadow.getContext('2d');
      g.drawImage(sprite, 0, 0);
      g.globalCompositeOperation = 'source-atop';
      g.fillStyle = '#001030';
      g.fillRect(0, 0, shadow.width, shadow.height);
      shadowCache.set(sprite, shadow);
    }
    return shadow;
  };

  /* ───────── state (tests read it through HL_GAME.state; it never holds an answer) ───────── */
  let storedMute = false;
  try {
    storedMute = localStorage.getItem('hl-space-muted') === '1';
  } catch {}
  const state = {
    phase: 'title', // title · battle · quiz · judging · gameover · victory · fatal
    round: 0, // the question of this battle / quiz (1-based)
    total: 10,
    quizIndex: -1,
    quizActive: false, // heal packs are falling and can be eaten
    quizList: [], // [{ id, qid, question }]
    layout: [], // layout[slot] = the choice (key order 0..4) of the pack in that place; the server gets the choice number
    paused: false,
    muted: storedMute,
    cleared: 0, // questions right in a row in this attempt
    best: 0, // the most questions right in one attempt seen in this visit (or told by the page)
    picked: -1,
    review: [],
    hp: cfg.hpMax,
    hpMax: cfg.hpMax,
    bombs: cfg.bombs,
    kills: 0,
    shots: 0, // missiles fired in this attempt
    points: 0, // points of this attempt: the server confirmed right answers x points of one question
    battleLeft: 0,
    quizLeft: 0, // seconds until the heal packs are all gone (shown by the packs themselves)
    timeLeft: 0, // seconds left to answer the question that is up (counted down by the game, kept by the server: see `round` in docs/game-challenge.md)
    maxSeconds: cfg.maxSeconds,
    plane: { x: W / 2, y: H - 60 },
    packs: [],
    enemies: [],
    counts: { enemies: 0, bombers: 0, meteors: 0, shots: 0, enemyShots: 0, packs: 0 },
    over: null, // { reason: 'wrong' | 'hp' | 'timeout' }
    hurts: 0,
  };
  hl.attach(state);

  /* ───────── fatal cards ───────── */
  let noteTimer = 0;
  let judgingTimers = [];
  function showFatal({ code, title, message, reload = true }) {
    watchJudging(false);
    hl.setLocked(false);
    state.phase = 'fatal';
    state.quizActive = false;
    hl.emit('error', { code, message });
    $('fatal-title').textContent = title;
    $('fatal-text').textContent = message;
    $('fatal-btn').hidden = !reload;
    $('fatal').classList.add('visible');
    if (reload) $('fatal-btn').focus({ preventScroll: true });
  }
  /** The page says this run cannot be recorded (or the game is broken). */
  const fatal = (error) => {
    const { code = 'error', message = '게임에 문제가 생겼어요.' } = error ?? {};
    showFatal({ code, title: '게임을 이어갈 수 없어요', message });
  };
  $('fatal-btn').addEventListener('click', () => location.reload());

  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) return bootFailed('no 2D context');
  const buffer = document.createElement('canvas');
  buffer.width = W;
  buffer.height = H;
  const g = buffer.getContext('2d', { alpha: false });
  g.imageSmoothingEnabled = false;

  /* ───────── small pieces: legend, note ───────── */
  const setTone = (element, choice) => {
    element.style.setProperty('--rock', TONES[choice][0]);
    element.style.setProperty('--rock-dark', TONES[choice][1]);
  };
  function renderLegend(list, picked = -1) {
    list.replaceChildren(
      ...CHOICES.map((choice, index) => {
        const item = document.createElement('li');
        item.className = 'legend__item';
        item.dataset.choice = String(index);
        setTone(item, index);
        item.classList.toggle('is-picked', index === picked);
        const dot = document.createElement('span');
        dot.className = 'legend__dot';
        const text = document.createElement('span');
        text.className = 'legend__text';
        const name = document.createElement('b');
        name.className = 'legend__name';
        name.textContent = choice.name;
        if (index === picked) {
          const tag = document.createElement('span');
          tag.className = 'legend__tag';
          tag.textContent = '내가 먹은 것';
          name.append(tag);
        }
        const means = document.createElement('span');
        means.className = 'legend__means';
        means.textContent = choice.means;
        text.append(name, means);
        item.append(dot, text);
        return item;
      }),
    );
  }
  /** The most questions right in one attempt: this visit's, or what the page told (the server's best), and the attempt that is running. */
  const bestRounds = () => Math.max(state.best, hl.hostBest ?? 0, state.cleared);
  const pointsOf = (rounds) => Math.floor((POINTS() * rounds) / Math.max(1, state.total));
  function note(text, ms = 0) {
    clearTimeout(noteTimer);
    noteEl.dataset.kind = '';
    noteEl.textContent = text || '';
    noteEl.hidden = !text;
    if (text && ms) noteTimer = setTimeout(() => (noteEl.hidden = true), ms);
  }
  /** The pick animation: the server is asked at the touch and the result comes after this time — or when the verdict is there, if that is later. */
  function watchJudging(on) {
    judgingTimers.forEach(clearTimeout);
    judgingTimers = [];
    // the wait is only said out loud when the verdict is still missing after the animation has ended (docs/game-challenge.md "판정이 느리게 느껴지지 않게")
    if (on) judgingTimers = [setTimeout(() => note('정답을 확인하는 중이에요…'), MIN_JUDGE_MS + 200), setTimeout(() => note('서버 응답이 늦어요. 조금만 기다려 주세요…'), 9000)];
    else note('');
  }

  /* ───────── the question panel ───────── */
  let panelBottom = 24; // where the panel ends, in game pixels (the fighter keeps below it)
  function showPanel(mode, { kicker, text, tone } = {}) {
    if (kicker !== undefined) $('quiz-kicker').textContent = kicker;
    if (text !== undefined) $('quiz-text').textContent = text;
    quizEl.dataset.mode = mode;
    if (tone) quizEl.style.setProperty('--tone', tone);
    paintStreak();
    measurePanel();
  }
  function measurePanel() {
    panelBottom = quizEl.dataset.mode === 'off' ? 24 : Math.ceil((quizEl.offsetTop + quizEl.offsetHeight) / u);
  }
  function paintStreak() {
    const best = bestRounds();
    const part = (text, strong = false) => {
      const node = document.createElement(strong ? 'b' : 'span');
      node.textContent = text;
      return node;
    };
    $('quiz-streak').replaceChildren(part('지금 '), part(String(state.cleared), true), part('문제 연속 정답'), ...(best > 0 ? [part(' · 내 최고 '), part(String(best), true), part('문제')] : []));
    $('hud-n').textContent = String(Math.max(1, state.round));
    $('hud-total').textContent = String(state.total);
  }

  /* ───────── cards ───────── */
  function syncInert() {
    const modal = ['start', 'pause', 'gameover', 'victory'].some((name) => overlays[name].classList.contains('visible'));
    const running = ['battle', 'quiz'].includes(state.phase);
    // the time of a question is the server's clock: while a question is up nothing can stop it (no pause, no meanings card)
    const stoppable = state.phase === 'battle';
    $('btn-help').disabled = !stoppable;
    $('btn-pause').disabled = !stoppable;
    $('btn-help').title = state.phase === 'quiz' ? '문제가 나온 동안에는 멈출 수 없어요' : '뜻풀이 보기';
    $('btn-pause').title = state.phase === 'quiz' ? '문제가 나온 동안에는 멈출 수 없어요' : '잠깐 멈추기 (P)';
    $('btn-bomb').disabled = !running || state.bombs <= 0;
    arcade.inert = modal;
  }
  function show(name, focusId) {
    for (const [key, element] of Object.entries(overlays)) element.classList.toggle('visible', key === name);
    app.dataset.phase = state.phase;
    syncInert();
    if (focusId) $(focusId).focus({ preventScroll: true });
  }
  /** The numbers in the texts are this game's own: the questions of one attempt (what the page handed over) and the size of the bank. */
  function paintCounts() {
    const rounds = String(hl.attemptRounds || state.total);
    for (const element of document.querySelectorAll('[data-rounds]')) element.textContent = rounds;
    for (const element of document.querySelectorAll('[data-bank]')) element.textContent = String(bank.size);
    for (const element of document.querySelectorAll('[data-seconds]')) element.textContent = String(cfg.maxSeconds);
  }
  function syncStartButtons() {
    paintCounts();
    const waiting = !hl.standalone && !hl.hasAttempt;
    for (const id of ['btn-start', 'btn-retry', 'btn-play-again']) {
      const button = $(id);
      button.disabled = waiting;
      button.dataset.label ??= button.textContent;
      button.textContent = waiting ? '문제를 불러오는 중…' : button.dataset.label;
    }
    if (hl.standalone || hl.hasAttempt) {
      if (['title', 'gameover', 'victory'].includes(state.phase) && noteEl.dataset.kind === 'attempt') note('');
    } else if (hl.attemptNote && ['title', 'gameover', 'victory'].includes(state.phase)) {
      note(hl.attemptNote);
      noteEl.dataset.kind = 'attempt';
    }
  }

  /* ───────── sound ───────── */
  const sound = window.ARCADE_AUDIO.create(() => state.muted);
  const sfx = sound.sfx;
  function paintMute() {
    const button = $('btn-mute');
    button.setAttribute('aria-pressed', String(state.muted));
    button.setAttribute('aria-label', state.muted ? '소리 켜기' : '소리 끄기');
  }
  $('btn-mute').addEventListener('click', (event) => {
    state.muted = !state.muted;
    try {
      localStorage.setItem('hl-space-muted', state.muted ? '1' : '0');
    } catch {}
    paintMute();
    if (!state.muted) {
      sound.unlock();
      sfx.tick();
    }
    event.currentTarget.blur();
  });
  paintMute();
  window.addEventListener('pointerdown', () => sound.unlock(), true);
  window.addEventListener('keydown', () => sound.unlock(), true);

  /* ───────── size: the 3:4 screen as big as the window allows ───────── */
  let u = 2; // css pixels of one game pixel
  let dpr = 1;
  let scaleK = 2; // device pixels of one game pixel on the canvas (a whole number)
  let quality = 0; // 0 full · 1 lighter · 2 minimal (lowered when the frame rate stays low)
  function measure() {
    const availW = app.clientWidth - 12;
    const availH = app.clientHeight - 12;
    if (availW <= 0 || availH <= 0) return;
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    let cssH = Math.min(availH, (availW * 4) / 3);
    const scale = (cssH * dpr) / H;
    const whole = Math.floor(scale);
    if (whole >= 1 && (scale - whole) / scale < 0.12) cssH = (whole * H) / dpr; // a whole number of device pixels per game pixel: perfectly sharp
    u = cssH / H;
    app.style.setProperty('--u', u.toFixed(4));
    scaleK = clamp(Math.round(u * dpr), 1, quality === 0 ? 4 : quality === 1 ? 2 : 1);
    if (canvas.width !== W * scaleK || canvas.height !== H * scaleK) {
      canvas.width = W * scaleK;
      canvas.height = H * scaleK;
    }
    ctx.imageSmoothingEnabled = false;
    measurePanel();
    for (const pack of packs) measurePack(pack);
  }

  /* ───────── the world ───────── */
  const player = { x: W / 2, y: H - 60, vx: 0, vy: 0, inv: 0, glow: 0, hit: 0, alive: true, bank: 0 };
  let bullets = [];
  let enemyShots = [];
  let enemies = [];
  let meteors = [];
  let packs = [];
  let booms = [];
  let sparks = [];
  let popups = [];
  let rings = [];
  const world = { scroll: 0, cloud: 0, shake: 0, flash: 0, fireTimer: 0, spawnPink: 0, spawnMeteor: 0, bomberAt: -1, battleIndex: 0, healFx: 0, explainLeft: 0, dyingLeft: 0, timeUp: 0 };
  let lastSlots = null; // the place of every name at the last question: a name never shows up in the same place twice in a row
  const SLOTS = [30, 75, 120, 165, 210];
  const ROW_GAP = 46;

  const modalOpen = () => ['start', 'pause', 'gameover', 'victory'].some((name) => overlays[name].classList.contains('visible'));
  const simulating = () => ['battle', 'quiz', 'judging'].includes(state.phase) && !state.paused;
  const difficulty = () => Math.min(1.6, 1 + (Math.max(1, state.round) - 1) * 0.06);

  /* effects */
  function spark(x, y, count = 3, colors = ['#fff6b0', '#ffc83c', '#ff8a1e']) {
    const n = quality === 0 ? count : Math.ceil(count / 2);
    for (let i = 0; i < n; i++) sparks.push({ x, y, vx: rand(-60, 60), vy: rand(-70, 30), life: rand(0.2, 0.45), t: 0, color: colors[Math.floor(Math.random() * colors.length)] });
    if (sparks.length > 220) sparks.splice(0, sparks.length - 220);
  }
  function boom(x, y, size = 'M', { silent = false } = {}) {
    const dur = size === 'L' ? 0.75 : size === 'M' ? 0.5 : 0.34;
    booms.push({ x, y, size, t: 0, dur });
    spark(x, y, size === 'L' ? 16 : size === 'M' ? 9 : 4, ['#fff6b0', '#ffc83c', '#ff8a1e', '#d1451c']);
    if (!reduced()) world.shake = Math.max(world.shake, size === 'L' ? 5 : size === 'M' ? 2 : 0.8);
    if (!silent) sfx.boom(size);
  }
  function popup(text, x, y, color) {
    popups.push({ text, x, y, t: 0, color });
  }

  /* spawning */
  function spawnPink(x, y, delay = 0) {
    enemies.push({ kind: 'pink', x, y: y - delay * 55, baseX: x, hp: 4, max: 4, t: rand(0, 3), vy: rand(46, 58) * Math.min(1.25, difficulty()), amp: rand(10, 26), w: rand(1.6, 2.6), ph: rand(0, 6), cool: rand(0.9, 2.2), flash: 0, hw: 8, hh: 7 });
  }
  function spawnFormation() {
    if (enemies.length > 7) return;
    const x = rand(50, W - 50);
    const type = Math.random();
    if (type < 0.2) {
      // a wide V of five
      spawnPink(x, -12);
      spawnPink(x - 20, -12, 0.3);
      spawnPink(x + 20, -12, 0.3);
      spawnPink(x - 40, -12, 0.6);
      spawnPink(x + 40, -12, 0.6);
    } else if (type < 0.55) {
      // a V of three
      spawnPink(x, -12);
      spawnPink(x - 22, -12, 0.35);
      spawnPink(x + 22, -12, 0.35);
    } else if (type < 0.85) {
      spawnPink(x - 18, -12);
      spawnPink(x + 18, -12);
    } else spawnPink(x, -12);
  }
  function spawnBomber() {
    if (enemies.some((e) => e.kind === 'bomber')) return;
    const x = rand(70, W - 70);
    enemies.push({ kind: 'bomber', x, y: -24, baseX: x, hp: 140, max: 140, t: 0, vy: 15, amp: 22, w: 0.5, ph: rand(0, 6), cool: 1.6, flash: 0, hw: 34, hh: 14 });
  }
  function spawnMeteor() {
    if (meteors.length > 4) return;
    const big = Math.random() < 0.45;
    const r = big ? 10 : 6;
    meteors.push({ x: rand(14, W - 14), y: -r - 4, vx: rand(-16, 16), vy: rand(62, 92) * Math.min(1.2, difficulty()), r, sprite: (big ? S.meteorM : S.meteorS)[Math.floor(Math.random() * 3)] });
  }
  function enemyFire(e, scale = 1) {
    const slow = reduced() ? 0.85 : 1;
    if (e.kind === 'pink') {
      const dx = player.x - e.x;
      const dy = Math.max(30, player.y - e.y);
      const angle = clamp(Math.atan2(dx, dy), -0.6, 0.6);
      const speed = 78 * slow * Math.min(1.2, difficulty());
      enemyShots.push({ x: e.x, y: e.y + 8, vx: Math.sin(angle) * speed, vy: Math.cos(angle) * speed, big: false });
    } else {
      for (const angle of [-0.3, 0, 0.3]) {
        const speed = 66 * slow;
        enemyShots.push({ x: e.x + angle * 40, y: e.y + 16, vx: Math.sin(angle) * speed, vy: Math.cos(angle) * speed, big: true });
      }
    }
    void scale;
  }

  /* the fighter */
  const input = { mode: 'keys', target: null, pressedAt: {} };
  const HELD = {
    left: ['ArrowLeft', 'KeyA'],
    right: ['ArrowRight', 'KeyD'],
    up: ['ArrowUp', 'KeyW'],
    down: ['ArrowDown', 'KeyS'],
  };
  const held = new Set();
  /** -1 / 0 / 1 of one axis; when both opposite keys are down the one pressed LAST wins (so a quick change of direction never feels stuck). */
  function axis(negative, positive) {
    const latest = (codes) => codes.reduce((best, code) => (held.has(code) ? Math.max(best, input.pressedAt[code] ?? 0) : best), -1);
    const n = latest(negative);
    const p = latest(positive);
    if (n >= 0 && p >= 0) return p > n ? 1 : -1;
    return n >= 0 ? -1 : p >= 0 ? 1 : 0;
  }
  const minY = () => Math.max(34, ['question', 'explain'].includes(quizEl.dataset.mode) ? panelBottom + 12 : 0);
  function movePlayer(dt) {
    const p = player;
    const ix = axis(HELD.left, HELD.right);
    const iy = axis(HELD.up, HELD.down);
    let tvx = 0;
    let tvy = 0;
    let limit = cfg.brake;
    if (ix || iy) {
      input.mode = 'keys';
      const length = Math.hypot(ix, iy);
      tvx = (ix / length) * cfg.speed; // a diagonal is not faster than a straight line
      tvy = (iy / length) * cfg.speed;
      limit = cfg.accel;
    } else if (input.mode === 'mouse' && input.target) {
      const dx = input.target.x - p.x;
      const dy = clamp(input.target.y, minY(), H - 14) - p.y;
      const dist = Math.hypot(dx, dy);
      if (dist > 0.5) {
        const speed = Math.min(cfg.mouseSpeed, dist * 10);
        tvx = (dx / dist) * speed;
        tvy = (dy / dist) * speed;
      }
      limit = cfg.accel * 2.4;
    }
    const dvx = tvx - p.vx;
    const dvy = tvy - p.vy;
    const dv = Math.hypot(dvx, dvy);
    const step = limit * dt;
    if (dv <= step) {
      p.vx = tvx;
      p.vy = tvy;
    } else {
      p.vx += (dvx / dv) * step;
      p.vy += (dvy / dv) * step;
    }
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    const top = minY();
    if (p.x < 11) (p.x = 11), (p.vx = Math.max(0, p.vx));
    if (p.x > W - 11) (p.x = W - 11), (p.vx = Math.min(0, p.vx));
    if (p.y < top) {
      p.y = Math.min(p.y + 160 * dt, top); // when the question panel comes down over the fighter it is eased out from under it
      p.vy = Math.max(0, p.vy);
    }
    if (p.y > H - 14) (p.y = H - 14), (p.vy = Math.min(0, p.vy));
  }

  function fire(dt) {
    world.fireTimer -= dt;
    let guard = 0;
    while (world.fireTimer <= 0 && guard++ < 4) {
      world.fireTimer += cfg.fireInterval;
      for (const dx of [-12, -4, 4, 12]) bullets.push({ x: player.x + dx, y: player.y - 12 + (Math.abs(dx) > 8 ? 3 : 0), vy: -300 });
      state.shots += 4;
      sfx.shoot();
    }
    if (bullets.length > 150) bullets.splice(0, bullets.length - 150);
  }

  function hurt(damage) {
    if (player.inv > 0 || !player.alive || state.phase === 'judging' || !['battle', 'quiz'].includes(state.phase)) return false;
    state.hp = Math.max(0, state.hp - damage);
    state.hurts += 1;
    player.inv = 1.3;
    player.hit = 0.25;
    if (!reduced()) world.shake = Math.max(world.shake, 3);
    popup(`-${damage}`, player.x, player.y - 16, '#ff6a7a');
    sfx.hurt();
    if (state.hp <= 0) die('hp');
    return true;
  }

  /* ───────── the battle ───────── */
  function resetWorld() {
    bullets = [];
    enemyShots = [];
    enemies = [];
    meteors = [];
    booms = [];
    sparks = [];
    popups = [];
    rings = [];
    clearPacks();
    Object.assign(player, { x: W / 2, y: H - 60, vx: 0, vy: 0, inv: 0, glow: 0, hit: 0, alive: true });
    Object.assign(world, { shake: 0, flash: 0, fireTimer: 0.1, spawnPink: 0.3, spawnMeteor: 1.2, bomberAt: -1, battleIndex: 0, healFx: 0, explainLeft: 0, dyingLeft: 0 });
    input.target = null;
  }
  function startBattle() {
    state.phase = 'battle';
    state.quizActive = false;
    state.round += 1;
    state.quizIndex = state.round - 1;
    state.battleLeft = cfg.battleSeconds;
    world.spawnPink = 0.25;
    world.spawnMeteor = 1.0;
    world.bomberAt = world.battleIndex % 2 === 1 ? cfg.battleSeconds - 0.7 : -1; // the 2nd, 4th … battle brings a bomber
    world.battleIndex += 1;
    clearPacks();
    app.dataset.phase = state.phase;
    syncInert();
    paintStreak();
  }
  function updateBattle(dt) {
    const quiz = state.phase === 'quiz';
    const scale = quiz ? 0.35 : 1; // fewer new enemies while a question is up, those already there keep flying
    world.spawnPink -= dt * scale;
    if (world.spawnPink <= 0) {
      spawnFormation();
      world.spawnPink = rand(1.3, 2.0) / difficulty();
    }
    world.spawnMeteor -= dt * (quiz ? 0.5 : 1);
    if (world.spawnMeteor <= 0) {
      spawnMeteor();
      world.spawnMeteor = rand(1.1, 1.9) / difficulty();
    }
    if (!quiz && world.bomberAt >= 0 && state.battleLeft <= world.bomberAt) {
      world.bomberAt = -1;
      spawnBomber();
    }
  }

  function destroyEnemy(e) {
    boom(e.x, e.y, e.kind === 'bomber' ? 'L' : 'M');
    if (e.kind === 'bomber') for (let i = 0; i < 4; i++) setTimeout(() => state.phase !== 'title' && boom(e.x + rand(-26, 26), e.y + rand(-10, 10), 'S', { silent: true }), 90 * (i + 1));
    state.kills += 1;
    enemies = enemies.filter((other) => other !== e);
  }

  function updateWorld(dt) {
    const judging = state.phase === 'judging';
    const fireScale = judging ? 0 : state.phase === 'quiz' ? 0.6 : 1;
    // enemies
    for (const e of enemies) {
      e.t += dt;
      e.y += e.vy * dt;
      e.x = e.baseX + Math.sin(e.t * e.w + e.ph) * e.amp;
      e.flash = Math.max(0, e.flash - dt);
      if (e.y > 10 && e.y < H * 0.72) {
        e.cool -= dt * fireScale;
        if (e.cool <= 0) {
          enemyFire(e);
          e.cool = e.kind === 'bomber' ? rand(2.0, 2.6) : rand(1.7, 2.9);
        }
      }
    }
    enemies = enemies.filter((e) => e.y < H + 40);
    // a hurt bomber smokes
    for (const e of enemies) if (e.kind === 'bomber' && e.hp < e.max * 0.55 && quality < 2 && Math.random() < dt * 14) sparks.push({ x: e.x + rand(-30, 30), y: e.y + rand(-8, 8), vx: rand(-6, 6), vy: -rand(4, 16), life: 0.7, t: 0, color: Math.random() < 0.5 ? '#3a3a44' : '#6b6b78' });
    // meteors
    for (const m of meteors) {
      m.x += m.vx * dt;
      m.y += m.vy * dt;
      if (Math.random() < dt * 22 && quality < 2) sparks.push({ x: m.x + rand(-m.r, m.r) * 0.5, y: m.y - m.r, vx: rand(-8, 8), vy: -rand(8, 24), life: 0.35, t: 0, color: Math.random() < 0.5 ? '#ff9a2e' : '#ffd24a' });
    }
    meteors = meteors.filter((m) => m.y < H + 30 && m.x > -30 && m.x < W + 30);
    // enemy bullets
    for (const b of enemyShots) {
      b.x += b.vx * dt;
      b.y += b.vy * dt;
    }
    enemyShots = enemyShots.filter((b) => b.y < H + 8 && b.y > -10 && b.x > -8 && b.x < W + 8);
    // missiles
    for (const b of bullets) b.y += b.vy * dt;
    bullets = bullets.filter((b) => b.y > -14);
    const kept = [];
    for (const b of bullets) {
      let used = false;
      for (const e of enemies) {
        if (Math.abs(b.x - e.x) <= e.hw && Math.abs(b.y - e.y) <= e.hh) {
          e.hp -= 1;
          e.flash = 0.07;
          spark(b.x, b.y, 2);
          sfx.hit();
          if (e.hp <= 0) destroyEnemy(e);
          used = true;
          break;
        }
      }
      if (!used) for (const m of meteors) if (Math.hypot(b.x - m.x, b.y - m.y) < m.r) (used = true), spark(b.x, b.y, 1, ['#ffd24a', '#ff9a2e']);
      if (!used) kept.push(b);
    }
    bullets = kept;
    // the fighter against what flies at it
    if (player.alive && !judging) {
      for (const b of enemyShots) {
        if (Math.abs(b.x - player.x) < 4 + (b.big ? 3.5 : 2.5) && Math.abs(b.y - player.y) < 5 + (b.big ? 3.5 : 2.5) && hurt(10)) {
          spark(b.x, b.y, 3);
          b.y = H + 99;
        }
      }
      for (const m of meteors) {
        if (Math.hypot(m.x - player.x, (m.y - player.y) * 0.9) < m.r + 4 && hurt(20)) {
          boom(m.x, m.y, 'S');
          m.y = H + 99;
        }
      }
      for (const e of enemies) {
        if (Math.abs(e.x - player.x) < e.hw + 3 && Math.abs(e.y - player.y) < e.hh + 4 && hurt(15) && e.kind === 'pink') destroyEnemy(e);
      }
    }
    player.inv = Math.max(0, player.inv - dt);
    player.hit = Math.max(0, player.hit - dt);
  }

  /* ───────── heal packs ───────── */
  function clearPacks() {
    for (const pack of packs) pack.el.remove();
    packs = [];
    state.layout = [];
    state.quizActive = false;
  }
  function measurePack(pack) {
    pack.lw = pack.el.offsetWidth / u;
    pack.lh = pack.el.offsetHeight / u;
  }
  /** Where each name goes: random, and never the same place as at the last question. */
  function drawSlots() {
    let order;
    for (let tries = 0; tries < 200; tries++) {
      order = shuffle([0, 1, 2, 3, 4]); // order[slot] = choice
      const slotOf = [];
      order.forEach((choice, slot) => (slotOf[choice] = slot));
      if (!lastSlots || slotOf.every((slot, choice) => slot !== lastSlots[choice])) {
        lastSlots = slotOf;
        return order;
      }
    }
    return order;
  }
  function spawnPacks() {
    clearPacks();
    const order = drawSlots();
    state.layout = order;
    const flip = Math.random() < 0.5;
    const top = panelBottom + 2;
    packs = order.map((choice, slot) => {
      const el = document.createElement('div');
      el.className = 'pack';
      el.dataset.choice = String(choice);
      el.dataset.slot = String(slot);
      el.setAttribute('role', 'img');
      el.setAttribute('aria-label', `${CHOICES[choice].name} 힐팩`);
      el.style.setProperty('--tone', TONES[choice][0]);
      const name = document.createElement('span');
      name.className = 'pack__name';
      name.textContent = CHOICES[choice].name;
      el.append(name);
      packsEl.append(el);
      const pack = { choice, slot, x: SLOTS[slot], baseX: SLOTS[slot], y: top + ((slot % 2 === 0) !== flip ? 0 : ROW_GAP), el, taken: false, age: 0, lw: 60, lh: 12, t: rand(0, 6) };
      measurePack(pack);
      return pack;
    });
    state.quizActive = true;
  }
  /** The packs are in view from just under the question; the first row has left the bottom edge a little before the countdown ends. */
  const packSpeed = () => (H + 18 - (panelBottom + 2)) / Math.max(1, cfg.maxSeconds - 0.4);
  function updatePacks(dt) {
    const speed = packSpeed();
    for (const pack of packs) {
      pack.t += dt;
      pack.age += dt;
      pack.el.classList.toggle('is-arming', pack.age < cfg.packArmSeconds);
      pack.y += speed * dt;
      pack.x = pack.baseX + Math.sin(pack.t * 1.4 + pack.slot) * 2;
    }
    state.quizLeft = Math.max(0, ...packs.map((pack) => (H + 20 - pack.y) / speed));
  }
  function placeLabels() {
    for (const pack of packs) {
      const lx = clamp(pack.x, pack.lw / 2 + 2, W - pack.lw / 2 - 2);
      pack.labelX = lx;
      pack.labelY = pack.y + 17;
      pack.el.style.transform = `translate3d(${((lx - pack.lw / 2) * u).toFixed(1)}px, ${(pack.labelY * u).toFixed(1)}px, 0)`;
    }
  }
  /** The fighter touches a heal pack when it overlaps the picture of the pack or its name. */
  function packUnder() {
    const p = { l: player.x - 5, r: player.x + 5, t: player.y - 6, b: player.y + 6 };
    for (const pack of packs) {
      if (pack.taken || pack.age < cfg.packArmSeconds) continue; // a fresh pack is not touchable for a moment: a fighter that happens to hang there is not punished
      const box = (l, r, t, b) => p.r > l && p.l < r && p.b > t && p.t < b;
      const crate = box(pack.x - 11, pack.x + 11, pack.y - 14, pack.y + 15);
      const label = box(pack.labelX - pack.lw / 2 + 6, pack.labelX + pack.lw / 2 - 6, pack.labelY, pack.labelY + pack.lh); // a little forgiving at the ends: flying past a neighbour's long name is not an answer
      if (crate || label) return pack;
    }
    return null;
  }

  /* ───────── the run ───────── */
  function startRun() {
    if (hl.standalone) {
      note('이 게임은 챌린지 화면에서만 할 수 있어요. 문제를 서버가 채점해요.', 3500);
      return;
    }
    const order = hl.takeAttempt();
    if (!order) {
      note(hl.attemptNote || '문제를 불러오는 중이에요. 잠깐만 기다려 주세요…', 3500);
      return;
    }
    const list = [];
    for (const [index, qid] of order.entries()) {
      const question = bank.get(qid);
      if (!question) return fatal({ code: 'questions', message: '문제 목록이 서버와 맞지 않아요. 새로고침해 주세요.' });
      list.push({ id: index + 1, qid, question: question.question });
    }
    state.quizList = list;
    state.total = list.length;
    state.cleared = 0;
    state.points = 0;
    state.picked = -1;
    state.review = [];
    state.round = 0;
    state.hp = cfg.hpMax;
    state.hpMax = cfg.hpMax;
    state.bombs = cfg.bombs;
    state.kills = 0;
    state.shots = 0;
    state.hurts = 0;
    state.over = null;
    held.clear();
    resetWorld();
    showPanel('off');
    paintStreak();
    syncStartButtons();
    hl.emit('start', { rounds: list.length });
    startBattle();
    show(null);
    note('');
  }

  function startQuiz() {
    const item = state.quizList[state.quizIndex];
    state.phase = 'quiz';
    state.battleLeft = 0;
    state.maxSeconds = cfg.maxSeconds;
    state.timeLeft = cfg.maxSeconds;
    lastTick = Math.ceil(state.timeLeft);
    showPanel('question', { kicker: '알맞은 이름의 힐팩을 먹으세요', text: item.question });
    spawnPacks();
    placeLabels();
    paintTime();
    app.dataset.phase = state.phase;
    syncInert();
    sfx.warn();
    // the countdown of this question starts now: the page gets the server's clock of the round (a ticket) for it
    hl.emit('round', { round: state.round, qid: item.qid });
  }

  /** The time left, in the question panel: the number of seconds and a bar that runs down (red in the last three seconds). */
  let lastTick = 0;
  function paintTime() {
    const left = Math.max(0, state.timeLeft);
    const seconds = Math.ceil(left);
    const bar = $('quiz-bar');
    bar.style.transform = `scaleX(${clamp(left / Math.max(1, cfg.maxSeconds), 0, 1).toFixed(3)})`;
    quizEl.dataset.urgent = left > 0 && left <= 3 ? '1' : '0';
    const text = $('quiz-time');
    if (text.dataset.s !== String(seconds)) {
      text.dataset.s = String(seconds);
      text.replaceChildren(Object.assign(document.createElement('b'), { textContent: String(seconds) }), '초');
      text.setAttribute('aria-label', `남은 시간 ${seconds}초`);
    }
  }

  /**
   * The fighter touched a heal pack (`pack`), or the time ran out without a choice (`pack` is null): the server is asked at once — a touched pack is the final choice, no lane
   * goes out when the time is up (`timeout: true`) — and the pick / time-up animation hides the wait. Nothing is counted before the verdict.
   */
  async function submit(pack) {
    if (state.phase !== 'quiz' || !state.quizActive || state.paused || hl.locked) return;
    const item = state.quizList[state.quizIndex];
    state.quizActive = false;
    state.phase = 'judging';
    hl.setLocked(true);
    if (pack) {
      pack.taken = true;
      player.glow = 1;
      for (const other of packs) other.el.classList.toggle('is-dim', other !== pack);
      pack.el.classList.add('is-picked');
      spark(pack.x, pack.y, 10, ['#ffffff', '#9ad3ff', '#62b0ff']);
      sfx.pick();
    } else {
      state.timeLeft = 0;
      paintTime();
      for (const other of packs) other.el.classList.add('is-dim');
      world.timeUp = 1;
      popup('TIME UP', W / 2, player.y - 30, '#ff6a6a');
      sfx.hurt();
    }
    app.dataset.phase = state.phase;
    syncInert();
    const startedAt = performance.now();
    watchJudging(true);
    let verdict = null;
    let failure = null;
    try {
      verdict = await hl.judge(pack ? { round: state.round, qid: item.qid, lane: pack.choice } : { round: state.round, qid: item.qid, timeout: true });
    } catch (error) {
      failure = error;
    }
    const arrivedMs = performance.now() - startedAt;
    watchJudging(false);
    const remaining = MIN_JUDGE_MS - arrivedMs;
    if (remaining > 0) await sleep(remaining);
    hl.setLocked(false);
    hl.metrics.rounds.push({ round: state.round, rttMs: Math.round(arrivedMs), stallMs: Math.max(0, arrivedMs - MIN_JUDGE_MS), shownMs: performance.now() - startedAt, late: arrivedMs > MIN_JUDGE_MS, timeout: !pack });
    if (failure) return fatal(failure);
    if (pack && verdict.correct) onRight(pack, item, verdict);
    else onWrong(pack, item, verdict);
  }

  /** What the attempt meant for the best score, told by the page with the verdict that ends it (server truth, in points); a full score also means the best is every question. */
  function paintBest(id, best) {
    const line = $(id);
    line.hidden = !best;
    if (!best) return;
    line.textContent = best.text;
    line.dataset.kind = best.kind;
    if (best.kind === 'full' || best.kind === 'max') state.best = state.total;
  }

  function onRight(pack, item, verdict) {
    state.cleared += 1;
    state.best = Math.max(state.best, state.cleared);
    state.points = pointsOf(state.cleared);
    state.review.push({ qid: item.qid, question: item.question, choice: pack.choice, explanation: verdict.explanation || '정답이에요!' });
    state.hp = Math.min(state.hpMax, state.hp + cfg.heal);
    world.healFx = 0.9;
    player.glow = 0;
    pack.el.classList.remove('is-picked');
    pack.el.classList.add('is-answer');
    popup(`HEAL +${cfg.heal}`, player.x, player.y - 18, '#4ade80');
    for (let i = 0; i < (quality === 0 ? 14 : 6); i++) sparks.push({ x: player.x + rand(-10, 10), y: player.y + rand(-4, 10), vx: rand(-14, 14), vy: -rand(30, 70), life: rand(0.5, 0.9), t: 0, color: Math.random() < 0.5 ? '#4ade80' : '#d6ffe3' });
    sfx.heal();
    hl.emit('pass', { round: state.round, qid: item.qid });
    paintStreak();
    if (state.round >= state.total) return win(verdict);
    showPanel('explain', { kicker: `정답이에요! ${CHOICES[pack.choice].name}`, text: state.review[state.review.length - 1].explanation });
    world.explainLeft = 4;
    startBattle();
    // the panel stays up for a few seconds with the easy explanation, then the battle goes on without it
  }

  /**
   * A wrong pack, or the time ran out: the fighter blows up; the server says which pack was right and why (easy words); the card explains it. A touched pack that the
   * server counts too late (`verdict.timeout`) is the same as no choice in time.
   */
  function onWrong(pack, item, verdict) {
    const timedOut = !pack || Boolean(verdict.timeout);
    if (pack) {
      state.picked = pack.choice;
      pack.el.classList.remove('is-picked');
      pack.el.classList.add('is-miss');
    }
    const answer = verdict.answer;
    const known = Number.isInteger(answer) && answer >= 0 && answer < CHOICES.length;
    if (known) {
      const right = packs.find((other) => other.choice === answer);
      for (const other of packs) other.el.classList.toggle('is-dim', other !== pack && other !== right);
      right?.el.classList.add('is-answer');
    }
    const reason = timedOut ? 'timeout' : 'wrong';
    sfx.wrong();
    hl.emit('fail', { round: state.round, qid: item.qid, reason });
    die(reason, { verdict, known, answer, pack, item, announced: true });
  }

  /** The fighter explodes and the attempt is over: a wrong pack or the time up (the server judged), or no health left (nothing to judge). */
  function die(reason, extra = {}) {
    if (state.phase === 'gameover' || state.phase === 'victory') return;
    state.phase = 'gameover';
    state.quizActive = false;
    state.over = { reason };
    player.alive = false;
    world.dyingLeft = 1.4;
    for (let i = 0; i < 5; i++) setTimeout(() => boom(player.x + rand(-12, 12), player.y + rand(-10, 10), i === 0 ? 'L' : 'M', { silent: i > 0 }), i * 130);
    if (!extra.announced) {
      sfx.wrong();
      hl.emit('fail', { round: state.round, qid: state.quizList[state.quizIndex]?.qid, reason });
    }
    app.dataset.phase = state.phase;
    syncInert();
    watchJudging(false);
    hl.setLocked(false);
    paintStreak();
    setTimeout(() => state.phase === 'gameover' && showGameover(reason, extra), reduced() ? 400 : 1500);
  }

  function showGameover(reason, { verdict, known, answer, pack } = {}) {
    showPanel('off');
    const best = bestRounds();
    const tail = `이번에는 ${state.cleared}문제를 연속으로 맞혔${best > 0 ? `고, 내 최고는 ${best}문제예요` : '어요'}. 다시 도전하면 1번부터 시작해요.`;
    $('gameover-title').textContent = reason === 'wrong' ? '아쉬워요, 오답이에요' : reason === 'hp' ? '체력이 다 떨어졌어요' : '시간이 지났어요';
    $('gameover-sub').textContent =
      reason === 'wrong'
        ? `문제 ${state.round}번에서 틀린 힐팩을 먹어서 전투기가 터졌어요. ${tail}`
        : reason === 'hp'
          ? `문제 ${state.round}번을 풀기 전에 전투기가 터졌어요. ${tail}`
          : `문제 ${state.round}번을 ${cfg.maxSeconds}초 안에 풀지 못해서 전투기가 터졌어요. 시간이 지나면 틀린 것으로 해요. ${tail}`;
    paintBest('gameover-best', verdict?.best ?? null);
    const judged = reason === 'wrong' || reason === 'timeout';
    $('gameover-answer-box').hidden = !(judged && known);
    if (judged && known) {
      const chip = $('gameover-answer-chip');
      chip.style.setProperty('--tone', TONES[answer][0]);
      chip.textContent = CHOICES[answer].name;
      $('gameover-explain').textContent = verdict.explanation || '이번에는 해설을 받아 오지 못했어요. 처음부터 다시 도전하면 새로 받아요.';
    }
    const showPicked = reason === 'wrong' && pack;
    $('gameover-picked-box').hidden = !showPicked;
    if (showPicked) $('gameover-picked').textContent = `${CHOICES[pack.choice].name}: ${CHOICES[pack.choice].means}\n이 문제의 설명과 맞지 않아서 정답이 아니에요.`;
    syncStartButtons();
    show('gameover', 'btn-retry');
  }

  function win(verdict) {
    state.phase = 'victory';
    state.quizActive = false;
    paintBest('victory-best', verdict.best);
    paintStreak();
    $('victory-review').replaceChildren(
      ...state.review.map((entry, index) => {
        const row = document.createElement('li');
        row.className = 'review-row';
        const q = document.createElement('p');
        q.className = 'review-row__q';
        q.textContent = `문제 ${index + 1}. ${entry.question}`;
        const chip = document.createElement('span');
        chip.className = 'chip chip--tone';
        chip.style.setProperty('--tone', TONES[entry.choice][0]);
        chip.textContent = CHOICES[entry.choice].name;
        const answer = document.createElement('p');
        answer.className = 'review-row__a';
        answer.textContent = entry.explanation;
        row.append(q, chip, answer);
        return row;
      }),
    );
    syncStartButtons();
    sfx.win();
    showPanel('off');
    setTimeout(() => state.phase === 'victory' && show('victory', 'btn-play-again'), reduced() ? 200 : 900);
    hl.emit('victory', { rounds: state.total });
  }

  /* bomb: wipes the enemy shots and meteors, hurts every enemy */
  function useBomb() {
    if (!['battle', 'quiz'].includes(state.phase) || state.paused || state.bombs <= 0) return;
    state.bombs -= 1;
    world.flash = reduced() ? 0 : 0.35;
    rings.push({ x: player.x, y: player.y, t: 0 });
    for (const b of enemyShots) spark(b.x, b.y, 2);
    enemyShots = [];
    for (const m of meteors) boom(m.x, m.y, 'S', { silent: true });
    meteors = [];
    for (const e of [...enemies]) {
      e.hp -= 14;
      e.flash = 0.12;
      if (e.hp <= 0) destroyEnemy(e);
    }
    player.inv = Math.max(player.inv, 1);
    if (!reduced()) world.shake = 4;
    sfx.bomb();
    syncInert();
  }

  /* ───────── pause / meanings ───────── */
  /** Only the fight between two questions can be stopped. A question runs on the server's clock (the ticket of `round`): stopping the game's countdown would not stop it. */
  function openPause(kind = 'pause') {
    if (state.paused) return;
    if (state.phase === 'quiz') {
      if (kind !== 'auto') note('문제가 나온 동안에는 멈출 수 없어요. 시간이 계속 가요.', 2500);
      return;
    }
    if (state.phase !== 'battle') return;
    state.paused = true;
    held.clear();
    $('pause-title').textContent = kind === 'help' ? '다섯 가지 한눈에 보기' : '잠깐 멈췄어요';
    $('pause-sub').textContent = kind === 'help' ? '헷갈리면 다시 읽어 보세요. 정답을 알려 주지는 않아요. 문제가 나오면 멈출 수 없어요.' : '전투 시간이 멈춰 있어요. 문제가 나오면 멈출 수 없고 시간이 계속 가요.';
    renderLegend($('legend-pause'));
    hl.audio.suspend();
    show('pause', 'btn-resume');
  }
  function closePause() {
    if (!state.paused) return;
    state.paused = false;
    hl.audio.resume();
    show(null);
    arcade.focus?.({ preventScroll: true });
  }

  /* ───────── buttons, keys, mouse ───────── */
  $('btn-start').addEventListener('click', startRun);
  $('btn-retry').addEventListener('click', startRun);
  $('btn-play-again').addEventListener('click', startRun);
  $('btn-resume').addEventListener('click', closePause);
  $('btn-help').addEventListener('click', (event) => (openPause('help'), event.currentTarget.blur()));
  $('btn-pause').addEventListener('click', (event) => (openPause('pause'), event.currentTarget.blur()));
  $('btn-bomb').addEventListener('click', (event) => (useBomb(), event.currentTarget.blur()));

  const MOVE_KEYS = new Set([...HELD.left, ...HELD.right, ...HELD.up, ...HELD.down]);
  window.addEventListener('keydown', (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey || state.phase === 'fatal') return;
    if (event.code === 'KeyP' || event.code === 'Escape') {
      if (state.paused) closePause();
      else openPause('pause');
      event.preventDefault();
      return;
    }
    if (MOVE_KEYS.has(event.code)) {
      if (!['battle', 'quiz', 'judging'].includes(state.phase) || state.paused || modalOpen()) return;
      event.preventDefault();
      if (!held.has(event.code)) input.pressedAt[event.code] = performance.now();
      held.add(event.code);
      return;
    }
    if ((event.code === 'Space' || event.code === 'KeyB') && ['battle', 'quiz'].includes(state.phase) && !state.paused) {
      event.preventDefault();
      if (!event.repeat) useBomb();
    }
  });
  window.addEventListener('keyup', (event) => held.delete(event.code));
  const releaseKeys = () => held.clear();
  window.addEventListener('blur', releaseKeys);
  /** The mouse: the fighter flies after the pointer (keys take over again as soon as one is pressed). */
  window.addEventListener('pointermove', (event) => {
    if (event.pointerType === 'touch' || modalOpen() || !['battle', 'quiz', 'judging'].includes(state.phase) || state.paused) return;
    const box = canvas.getBoundingClientRect();
    if (!box.width) return;
    input.target = { x: ((event.clientX - box.left) / box.width) * W, y: ((event.clientY - box.top) / box.height) * H };
    input.mode = 'mouse';
  });
  hl.on((event) => {
    if (event.type === 'attempt-changed') syncStartButtons();
    else if (event.type === 'wait') note(event.message);
    else if (event.type === 'hidden' || event.type === 'blur') {
      releaseKeys();
      openPause('auto'); // a question in progress goes on (its time is the server's)
    }
  });

  /* the theme of the challenge page (its light / dark switch) also applies in here */
  const syncTheme = () => {
    try {
      const theme = window.parent.document.documentElement.dataset.theme;
      if (theme) document.documentElement.dataset.theme = theme;
      else delete document.documentElement.dataset.theme;
    } catch {}
  };
  if (!hl.standalone) {
    syncTheme();
    try {
      new MutationObserver(syncTheme).observe(window.parent.document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    } catch {}
  }

  /* ───────── drawing ───────── */
  const px = (v) => Math.round(v);
  const blit = (sprite, x, y) => g.drawImage(sprite, px(x - sprite.width / 2), px(y - sprite.height / 2));

  function drawBackground(dt) {
    const speed = reduced() ? 16 : 46;
    const live = !state.paused && ['title', 'battle', 'quiz', 'judging', 'gameover', 'victory'].includes(state.phase);
    if (live) {
      world.scroll = (world.scroll + dt * speed) % art2.BG_H;
      world.cloud = (world.cloud + dt * speed * 1.7) % art2.BG_H;
    }
    // the picture moves down (the fighter flies up): two copies one above the other make it wrap without a seam; the clouds are a second, faster layer
    const bgY = Math.floor(world.scroll);
    g.drawImage(art2.bg, 0, bgY - art2.BG_H);
    g.drawImage(art2.bg, 0, bgY);
    if (quality < 1) {
      const cy = Math.floor(world.cloud);
      g.drawImage(art2.cloud, 0, cy - art2.BG_H);
      g.drawImage(art2.cloud, 0, cy);
    }
  }

  function drawPlayer(time) {
    if (!player.alive) return;
    const frame = Math.floor(time * 18) % 2;
    const blink = player.inv > 0 && player.inv < 1e8 && !reduced() && Math.floor(time * 16) % 2 === 0;
    if (blink) return;
    const sprite = S.player[frame];
    if (quality < 1) {
      g.globalAlpha = 0.28;
      g.drawImage(shadowOf(sprite), px(player.x - sprite.width / 2 + 9), px(player.y - sprite.height / 2 + 12));
      g.globalAlpha = 1;
    }
    g.drawImage(S.flame[Math.floor(time * 24) % 3], px(player.x - 4.5 - 7), px(player.y + 9));
    g.drawImage(S.flame[(Math.floor(time * 24) + 1) % 3], px(player.x - 4.5 + 7), px(player.y + 9));
    blit(sprite, player.x, player.y);
    if (player.hit > 0 && reduced() === false) {
      g.globalAlpha = 0.6;
      blit(S.playerHit[0], player.x, player.y);
      g.globalAlpha = 1;
    }
    if (player.glow > 0 || world.healFx > 0) {
      const heal = world.healFx > 0;
      const pulse = 0.5 + 0.5 * Math.sin(time * 18);
      g.strokeStyle = heal ? '#4ade80' : '#9ad3ff';
      g.globalAlpha = heal ? clamp(world.healFx, 0, 1) : 0.6 + 0.3 * pulse;
      g.lineWidth = 1;
      const r = heal ? 12 + (1 - world.healFx) * 12 : 14 + pulse * 3;
      g.beginPath();
      g.arc(px(player.x) + 0.5, px(player.y) + 0.5, r, 0, Math.PI * 2);
      g.stroke();
      g.globalAlpha = 1;
    }
  }

  function drawEntities(time) {
    for (const m of meteors) blit(m.sprite, m.x, m.y);
    for (const pack of packs) {
      const sprite = S.pack[pack.choice];
      const dim = pack.el.classList.contains('is-dim') ? 0.35 : 1;
      const fade = pack.age < cfg.packArmSeconds ? 0.5 + 0.2 * Math.sin(time * 24) : 1; // blinking while it cannot be eaten yet
      g.globalAlpha = dim * fade;
      if (quality < 1) {
        g.globalAlpha = dim * fade * 0.25;
        g.drawImage(shadowOf(sprite), px(pack.x - 12 + 9), px(pack.y - 15 + 12));
        g.globalAlpha = dim * fade;
      }
      blit(sprite, pack.x, pack.y);
      g.globalAlpha = 1;
    }
    const frame = Math.floor(time * 14) % 2;
    for (const e of enemies) {
      const set = e.kind === 'bomber' ? [S.bomber, S.bomberHit] : [S.pink, S.pinkHit];
      const sprite = set[0][frame];
      if (quality < 1) {
        g.globalAlpha = 0.25;
        g.drawImage(shadowOf(sprite), px(e.x - sprite.width / 2 + (e.kind === 'bomber' ? 14 : 9)), px(e.y - sprite.height / 2 + (e.kind === 'bomber' ? 20 : 12)));
        g.globalAlpha = 1;
      }
      blit(sprite, e.x, e.y);
      if (e.flash > 0 && !reduced() && (e.kind !== 'bomber' || Math.floor(time * 30) % 2 === 0)) {
        g.globalAlpha = e.kind === 'bomber' ? 0.35 : 0.7; // a bomber under steady fire keeps blinking: it is only tinted, and only every other frame
        blit(set[1][frame], e.x, e.y);
        g.globalAlpha = 1;
      }
      if (e.kind === 'bomber') {
        const w = 40;
        const x = px(e.x - w / 2);
        const y = px(e.y - e.hh - 10);
        g.fillStyle = '#10081c';
        g.fillRect(x - 1, y - 1, w + 2, 5);
        g.fillStyle = '#5a1a22';
        g.fillRect(x, y, w, 3);
        g.fillStyle = e.hp / e.max > 0.5 ? '#4ade80' : e.hp / e.max > 0.25 ? '#ffd23c' : '#ff4a4a';
        g.fillRect(x, y, Math.max(1, Math.round((w * e.hp) / e.max)), 3);
      }
    }
    for (const b of enemyShots) blit(b.big ? S.enemyShotBig[0] : S.enemyShot[0], b.x, b.y);
    const shot = S.shot[Math.floor(time * 20) % 2];
    for (const b of bullets) g.drawImage(shot, px(b.x - 3), px(b.y - 6));
  }

  function drawEffects(dt) {
    for (const ring of rings) {
      ring.t += dt;
      const r = ring.t * 300;
      g.strokeStyle = '#fff6b0';
      g.globalAlpha = clamp(1 - ring.t / 0.6, 0, 1);
      g.lineWidth = 2;
      g.beginPath();
      g.arc(ring.x, ring.y, r, 0, Math.PI * 2);
      g.stroke();
      g.globalAlpha = 1;
    }
    rings = rings.filter((ring) => ring.t < 0.6);
    for (const b of booms) {
      b.t += dt;
      const frames = art2.explosions[b.size];
      const sprite = frames[Math.min(frames.length - 1, Math.floor((b.t / b.dur) * frames.length))];
      blit(sprite, b.x, b.y);
    }
    booms = booms.filter((b) => b.t < b.dur);
    for (const s of sparks) {
      s.t += dt;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.vy += 90 * dt;
      g.fillStyle = s.color;
      g.globalAlpha = clamp(1 - s.t / s.life, 0, 1);
      g.fillRect(px(s.x), px(s.y), 2, 2);
    }
    g.globalAlpha = 1;
    sparks = sparks.filter((s) => s.t < s.life);
    for (const p of popups) {
      p.t += dt;
      const label = art2.text(p.text, p.color);
      g.globalAlpha = clamp(1.6 - p.t, 0, 1);
      g.drawImage(label, px(p.x - label.width / 2), px(p.y - p.t * 22));
    }
    g.globalAlpha = 1;
    popups = popups.filter((p) => p.t < 1.4);
  }

  const pad = (value, length) => String(Math.max(0, Math.floor(value))).padStart(length, '0');
  function drawHud(time) {
    const T = art2.text;
    g.drawImage(T('1P', '#ffe14a'), 4, 2);
    g.drawImage(T(pad(state.points, 5), '#ffffff'), 4, 11);
    g.drawImage(T('HI-SCORE', '#ffb830'), 62, 2);
    g.drawImage(T(pad(pointsOf(bestRounds()), 6), '#ffffff'), 68, 11);
    g.drawImage(T('QUIZ', '#ffe14a'), 128, 2);
    g.drawImage(T(`${state.cleared}/${state.total}`, state.cleared > 0 ? '#7dffb0' : '#ffffff'), 128, 11);
    // bombs (bottom left)
    for (let i = 0; i < cfg.bombs; i++) {
      g.globalAlpha = i < state.bombs ? 1 : 0.25;
      g.drawImage(S.bomb[0], 3 + i * 15, H - 16);
    }
    g.globalAlpha = 1;
    // health bar
    const low = state.hp / state.hpMax <= 0.3;
    g.drawImage(T('HP', low && Math.floor(time * 6) % 2 === 0 && !reduced() ? '#ff6a6a' : '#ffe14a'), 52, H - 14);
    const segments = 10;
    const filled = Math.ceil((state.hp / state.hpMax) * segments);
    for (let i = 0; i < segments; i++) {
      g.fillStyle = '#10081c';
      g.fillRect(68 + i * 10 - 1, H - 15, 10, 9);
      g.fillStyle = i < filled ? (state.hp / state.hpMax > 0.5 ? '#4ade80' : state.hp / state.hpMax > 0.3 ? '#ffd23c' : '#ff4a4a') : '#2a2440';
      g.fillRect(68 + i * 10, H - 14, 8, 7);
      if (i < filled) {
        g.fillStyle = 'rgba(255,255,255,0.35)';
        g.fillRect(68 + i * 10, H - 14, 8, 2);
      }
    }
    g.drawImage(T(String(Math.max(0, Math.ceil(state.hp))), '#ffffff'), 170, H - 14);
    // planes shot down (bottom right)
    g.drawImage(S.planeIcon[0], 204, H - 16);
    g.drawImage(T(`x${state.kills}`, '#ffffff'), 214, H - 14);
  }

  function render(dt, time) {
    drawBackground(dt);
    drawEntities(time);
    drawPlayer(time);
    drawEffects(dt);
    if (world.flash > 0) {
      g.fillStyle = `rgba(255,250,220,${clamp(world.flash * 2.2, 0, 0.8)})`;
      g.fillRect(0, 0, W, H);
    }
    if (state.phase === 'gameover' && !player.alive && world.dyingLeft > 0 && !reduced()) {
      g.fillStyle = `rgba(255,60,40,${clamp(world.dyingLeft * 0.1, 0, 0.18)})`;
      g.fillRect(0, 0, W, H);
    }
    if (world.timeUp > 0 && !reduced()) {
      g.fillStyle = `rgba(255,60,40,${clamp(world.timeUp * 0.25, 0, 0.25)})`;
      g.fillRect(0, 0, W, H);
    }
    drawHud(time);
    // to the screen: whole-number enlargement, smoothing off; the screen shake moves the picture inside the frame
    const k = scaleK;
    const sx = world.shake > 0 && !reduced() ? Math.round((Math.random() * 2 - 1) * world.shake * k) : 0;
    const sy = world.shake > 0 && !reduced() ? Math.round((Math.random() * 2 - 1) * world.shake * k) : 0;
    ctx.imageSmoothingEnabled = false;
    if (sx || sy) {
      ctx.fillStyle = '#0a1a44';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }
    ctx.drawImage(buffer, 0, 0, W, H, sx, sy, W * k, H * k);
  }

  /* ───────── the loop ───────── */
  let last = 0;
  let clock = 0;
  const fps = { avg: 60, low: 0, since: 0 };
  hl.perf = () => ({ fps: Math.round(fps.avg), quality, scale: scaleK, dpr, cssWidth: Math.round(W * u), particles: sparks.length, bullets: bullets.length });
  function syncState() {
    state.plane.x = player.x;
    state.plane.y = player.y;
    state.packs = packs.map((pack) => ({ choice: pack.choice, slot: pack.slot, x: pack.x, y: pack.y, taken: pack.taken, armed: pack.age >= cfg.packArmSeconds }));
    state.enemies = enemies.map((e) => ({ kind: e.kind, hp: e.hp, max: e.max, x: e.x, y: e.y }));
    state.counts = { enemies: enemies.length, bombers: enemies.filter((e) => e.kind === 'bomber').length, meteors: meteors.length, shots: bullets.length, enemyShots: enemyShots.length, packs: packs.length };
    const hp = Math.ceil(state.hp);
    if ($('hud-hp').textContent !== String(hp)) $('hud-hp').textContent = String(hp);
  }
  function frame(now) {
    requestAnimationFrame(frame);
    const raw = last ? (now - last) / 1000 : 0;
    last = now;
    const dt = Math.min(0.05, raw);
    if (raw > 0 && !state.paused && !document.hidden) {
      fps.avg += (1 / raw - fps.avg) * 0.05;
      fps.since += raw;
      // the effects get lighter when the frame rate stays low (never heavier again, so it does not go up and down)
      if (fps.since > 3 && fps.avg < 36 && quality < 2) {
        fps.low += raw;
        if (fps.low > 1.5) {
          quality += 1;
          fps.low = 0;
          fps.since = 0;
          measure();
        }
      } else fps.low = 0;
    }
    if (!state.paused) {
      clock += dt;
      world.shake = Math.max(0, world.shake - dt * 14);
      world.flash = Math.max(0, world.flash - dt);
      world.healFx = Math.max(0, world.healFx - dt);
      world.timeUp = Math.max(0, world.timeUp - dt);
      if (state.phase === 'gameover') world.dyingLeft = Math.max(0, world.dyingLeft - dt);
      if (simulating()) {
        if (state.phase !== 'judging') movePlayer(dt); // while the server judges the touched pack the fighter hangs on it
        else (player.vx = 0), (player.vy = 0);
        if (player.alive) fire(dt);
        updateBattle(dt);
        updateWorld(dt);
        if (state.phase === 'battle') {
          state.battleLeft = Math.max(0, state.battleLeft - dt);
          if (world.explainLeft > 0) {
            world.explainLeft -= dt;
            if (world.explainLeft <= 0 && quizEl.dataset.mode === 'explain') showPanel('off');
          }
          if (state.battleLeft <= 0) startQuiz();
        } else if (state.phase === 'quiz') {
          // the time of a question is the wall clock (the server counts it the same way): a slow frame or a hidden tab (no frames at all) still uses up its time
          const qdt = Math.max(dt, raw);
          updatePacks(qdt);
          placeLabels();
          state.timeLeft = Math.max(0, state.timeLeft - qdt);
          paintTime();
          const left = Math.ceil(state.timeLeft);
          if (left <= 3 && left > 0 && left !== lastTick) sfx.warn(); // a beep in each of the last three seconds
          lastTick = left;
          const hit = player.alive ? packUnder() : null;
          if (state.timeLeft <= 0 && player.alive) submit(null); // the countdown ran out without a choice: the same wrong answer as a wrong pack, judged by the server
          else if (hit) submit(hit);
        } else if (state.phase === 'judging') {
          placeLabels(); // the packs hang still while the server judges
        }
      } else if (['gameover', 'victory'].includes(state.phase)) {
        // the world goes on behind the end card
        updateWorld(dt);
      }
    }
    syncState();
    render(state.paused ? 0 : dt, clock);
  }
  measure();
  new ResizeObserver(measure).observe(app);
  window.addEventListener('resize', measure);
  motionQuery.addEventListener?.('change', () => {});

  /* ───────── tests: a few handles (nothing here reads or grants an answer) ───────── */
  hl.test = {
    /** the fighter cannot be hurt (tests that fly to a pack do not depend on the enemies) */
    invincible(on = true) {
      state.hp = Math.max(state.hp, 1);
      player.inv = on ? 1e9 : 0;
    },
    setHp(value) {
      state.hp = clamp(value, 0, state.hpMax);
    },
    spawn(kind, x = W / 2, y = 40) {
      if (kind === 'bomber') spawnBomber();
      else if (kind === 'pink') spawnPink(x, y);
      else if (kind === 'meteor') meteors.push({ x, y, vx: 0, vy: 70, r: 10, sprite: S.meteorM[0] });
      return enemies.length;
    },
    clearEnemies() {
      enemies = [];
      enemyShots = [];
      meteors = [];
    },
    /** jump to the question now instead of waiting for the battle to end */
    skipBattle() {
      if (state.phase === 'battle') state.battleLeft = 0.001;
    },
    geometry() {
      const box = canvas.getBoundingClientRect();
      return { left: box.left, top: box.top, width: box.width, height: box.height, u, scale: scaleK };
    },
    input: () => ({ mode: input.mode, target: input.target, held: [...held], vx: player.vx, vy: player.vy, minY: minY(), panelBottom }),
    /** how far the sea has scrolled and the shake now (tests: reduced motion) */
    world: () => ({ scroll: world.scroll, cloud: world.cloud, shake: world.shake }),
    /** put the fighter somewhere (and make the mouse / keys stay there) */
    place(x, y) {
      player.x = clamp(x, 11, W - 11);
      player.y = clamp(y, 34, H - 14);
      player.vx = 0;
      player.vy = 0;
      input.target = null;
    },
  };

  /* ───────── start up ───────── */
  renderLegend($('legend-start'));
  $('hud-total').textContent = String(state.total);
  showPanel('off');
  paintStreak();
  const cover = new URLSearchParams(location.search).has('cover');
  if (cover) {
    // the picture of the hub card (tools/game/capture-space-cover.mjs): the screen alone, in the middle of a fight
    app.dataset.cover = '1';
    state.phase = 'battle';
    world.scroll = 180;
    world.cloud = 60;
    Object.assign(player, { x: 118, y: 262 });
    for (const dx of [-12, -4, 4, 12]) for (const y of [236, 206, 176]) bullets.push({ x: 118 + dx, y, vy: 0 });
    enemies.push({ kind: 'bomber', x: 84, y: 64, baseX: 84, hp: 100, max: 140, t: 0, vy: 0, amp: 0, w: 0, ph: 0, cool: 9, flash: 0, hw: 34, hh: 14 });
    enemies.push({ kind: 'pink', x: 176, y: 110, baseX: 176, hp: 4, max: 4, t: 0, vy: 0, amp: 0, w: 0, ph: 0, cool: 9, flash: 0, hw: 8, hh: 7 });
    enemies.push({ kind: 'pink', x: 40, y: 150, baseX: 40, hp: 4, max: 4, t: 0, vy: 0, amp: 0, w: 0, ph: 0, cool: 9, flash: 0, hw: 8, hh: 7 });
    enemyShots.push({ x: 150, y: 140, vx: 0, vy: 0, big: false }, { x: 100, y: 118, vx: 0, vy: 0, big: true });
    meteors.push({ x: 196, y: 200, vx: 0, vy: 0, r: 10, sprite: S.meteorM[1] });
    booms.push({ x: 146, y: 150, size: 'L', t: 0.18, dur: 0.75 }, { x: 70, y: 200, size: 'M', t: 0.12, dur: 0.5 });
    state.points = 60;
    state.cleared = 4;
    state.kills = 12;
    state.hp = 72;
    state.paused = true; // a still picture
  } else {
    show('start', 'btn-start');
  }
  syncStartButtons();
  requestAnimationFrame(frame);
  $('loader-overlay').classList.add('is-done');
  window.__spaceReady = true;
  hl.emit('ready'); // the page tells the rounds of my best attempt with every attempt (attempt.bestRounds, "내 최고 N문제")
})();
