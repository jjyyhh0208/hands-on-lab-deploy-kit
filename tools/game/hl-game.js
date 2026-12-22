/*
 * HL game bridge — runs INSIDE the game page (labs/<challenge>/game/index.html), copied there by tools/game/pack-game.mjs.
 * It connects the game to the challenge page (assets/player/game-session.js), where the server lives:
 *   1. loads the game's binary assets (split into files <= 1 MB, assets/manifest.json) with a progress bar and hands them to the game
 *      as `window.__EMBEDDED_ASSETS__` — exactly the shape the original single-file HTML had;
 *   2. the ANSWERS ARE NOT IN THE BROWSER: the page gives each attempt its question order (host message `attempt`), and this bridge asks the
 *      page to have the server judge the lane the player stands on (`judge` → host message `verdict`). The judge request is sent a moment
 *      BEFORE the gate arrives (the "commit lead": about one server round trip, 0.25–0.6 s; the lane is final from then on) so the verdict is
 *      usually there when the gate arrives and nothing waits; the gate is rebuilt with the real answer when the verdict is in, and the game
 *      goes on exactly as before (hooks: tools/game/pack-game.mjs HOOKS). Nothing counts before the server said so: score, progress and the
 *      result on screen only change after the verdict. A verdict that is late shows "정답을 확인하는 중…" only after the gate has arrived;
 *   3. keeps the player safe on real devices: no WebGL → a clear message, input is locked from the commit until the verdict is applied, the game
 *      pauses and the audio stops when the tab is hidden or the page loses focus, a lost graphics context asks for a restart.
 * Game → page messages  { hl:'game', v:2, type, … }: ready · start {rounds} · judge {req, round, qid, lane} · pass · fail · victory (info) · error {code, message}.
 * Page → game messages  { hl:'host', v:2, type, … }: attempt {order, bestRounds} · attempt-error {message} · verdict {req, correct, answer, explanation, best? | error} · wait {message} · rtt {ms}.
 *   `attempt.bestRounds` (a whole number, 0 when none): the most rounds one attempt got right, as the server knows it — shown as "내 최고 N / M문제" on the start screen.
 *   `best` {kind, text} comes with the verdict that ENDS an attempt (a wrong answer, or the last right one): what it meant for the best score, shown as one line in the end card.
 *   `rtt` {ms}: how long a first (warm-up) request to the server took — the starting guess for the commit lead.
 * HL_GAME.metrics (tests, support): per round { round, leadMs, rttMs, stallMs, shownMs, rebuildMs, late } — see docs/game-challenge.md "판정 지연".
 * Contract: docs/game-challenge.md.
 */
(() => {
  const base = new URL('.', document.currentScript.src);
  const events = [];
  const standalone = window.parent === window;
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const byId = (id) => document.getElementById(id);

  /* ───────── audio: remember every context so it can be checked, suspended and resumed ───────── */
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

  /* ───────── the bridge object (tests and the game hooks use it) ───────── */
  let attempt = null; // { order: [question id …] } for the next play-through, given by the page
  let attemptNote = '';
  let locked = false;
  let reqSeq = 0;
  const pending = new Map();
  let manifest = null;
  let rttGuess = 300; // ms a judge round trip takes: a guess at first, then what was measured (the commit lead follows it)
  const METRICS_KEEP = 40;
  const LEAD_MIN = 0.25; // s before the gate arrives at which the lane becomes final and the judge request goes out
  const LEAD_MAX = 0.6;
  const commitLead = () => Math.min(LEAD_MAX, Math.max(LEAD_MIN, (rttGuess * 1.25 + 50) / 1000));

  const hl = {
    version: 2,
    events, // everything emitted so far (tests read this)
    state: null, // the game's live state object, set by the game through attach()
    standalone,
    /** The most rounds one attempt got right, as the server knows it (`bestRounds` of the `attempt` message; it never goes down). */
    bestRounds: 0,
    /** `commit: false` sends the judge request only when the gate arrives (the slow way; measurements compare against it). */
    config: { commit: true },
    /** Per round of the current attempt (see the header): how early the request went out and how long anything waited. */
    metrics: { rounds: [], get rttGuessMs() { return Math.round(rttGuess); } },
    audio: {
      get oscillators() {
        return audio.oscillators;
      },
      /** AudioContext states, e.g. ['running'] (tests read this). */
      states: () => audio.contexts.map((context) => context.state),
    },
    get locked() {
      return locked;
    },
    attach(state) {
      hl.state = state;
    },
    emit(type, data = {}) {
      const message = { hl: 'game', v: 2, type, ...data };
      events.push(message);
      if (standalone) return;
      try {
        window.parent.postMessage(message, location.origin === 'null' ? '*' : location.origin);
      } catch {}
    },

    /* The game calls these through the hooks. */
    canStart() {
      if (attempt) return true;
      note(standalone ? '이 게임은 챌린지 화면에서만 할 수 있어요. 문제를 서버가 채점해요.' : attemptNote || '문제를 불러오는 중이에요. 잠깐만 기다려 주세요…', 3500);
      return false;
    },
    begin() {
      const order = attempt.order;
      attempt = null;
      hl.metrics.rounds = [];
      committed(false);
      syncStartButtons();
      const bank = questionBank();
      return order.map((qid, index) => {
        const question = bank.get(qid);
        if (!question) throw fatal({ code: 'questions', message: '문제 목록이 서버와 맞지 않아요. 새로고침해 주세요.' });
        return { ...question, id: index + 1, qid };
      });
    },
    gate(gate, create) {
      hl.create = create;
      gate.revealed = true; // nothing is shown before the server has judged: the early reveal would only show a guess
      gate.hl = { phase: 'idle' };
    },
    /** Every frame while a gate approaches: at the commit lead the lane becomes final and the server is asked (the answer comes while the gate is still on its way). */
    tick(gate) {
      const info = gate.hl;
      const state = hl.state;
      if (!info || info.phase !== 'idle' || gate.resolved || !hl.config.commit || state?.phase !== 'running' || gate !== state.activeGate) return;
      if (state.quizTimeLeft > commitLead()) return;
      commit(gate, info, state.quizTimeLeft);
    },
    /** The gate has arrived (time is up): judge now with the lane the player stands on — unless the verdict is already here. */
    resolve(gate, resolve) {
      const info = (gate.hl ??= { phase: 'idle' });
      if (info.phase === 'waiting' || info.phase === 'failed') return;
      if (info.phase === 'idle') commit(gate, info, 0); // commit is off, or the round was too short to reach the lead: ask now
      if (info.phase === 'asked') {
        info.phase = 'waiting';
        info.arrivedAt = performance.now();
        showJudging(); // only now: a verdict that is still on its way when the gate arrives is a visible wait
        return;
      }
      // 'done': this gate was rebuilt with the server's answer — the game judges as it always did
      hideJudging();
      committed(false);
      lock(false);
      if (Number.isInteger(info.lane)) hl.state.lane = info.lane; // the lane that was judged
      const now = performance.now();
      record(info, { stallMs: info.arrivedAt ? Math.max(0, now - info.arrivedAt) : 0, shownMs: now - info.committedAt, late: Boolean(info.arrivedAt) });
      resolve(gate);
    },
  };
  window.HL_GAME = hl;

  /** Lane final → ask the server now; when the verdict is in, rebuild the gate with the real answer (it is still approaching, or has just arrived). */
  function commit(gate, info, left) {
    info.phase = 'asked';
    info.lane = hl.state.lane;
    info.round = hl.state.quizIndex + 1;
    info.leadMs = Math.round(left * 1000);
    info.committedAt = performance.now();
    lock(true);
    committed(true);
    ask({ round: info.round, qid: gate.quiz.qid, lane: info.lane }).then(
      (verdict) => {
        info.rttMs = Math.round(performance.now() - info.committedAt);
        rttGuess = Math.max(info.rttMs, rttGuess * 0.7 + info.rttMs * 0.3);
        if (hl.state?.activeGate !== gate || gate.resolved) return; // the run was restarted meanwhile
        const started = performance.now();
        const quiz = gate.quiz;
        quiz.answer = verdict.answer;
        quiz.explanation = verdict.explanation;
        const fresh = hl.create(quiz, gate.group.position.z);
        fresh.hl = { phase: 'done', lane: info.lane, round: info.round, leadMs: info.leadMs, rttMs: info.rttMs, committedAt: info.committedAt, arrivedAt: info.arrivedAt };
        gate.group.parent?.remove(gate.group);
        gate.topBannerTex?.dispose?.();
        hl.state.activeGate = fresh;
        fresh.hl.rebuildMs = Math.round((performance.now() - started) * 10) / 10;
        info.phase = 'applied';
      },
      (error) => {
        info.phase = 'failed';
        fatal(error);
      },
    );
  }

  function record(info, extra) {
    const row = { round: info.round, leadMs: info.leadMs, rttMs: info.rttMs, rebuildMs: info.rebuildMs, ...extra };
    hl.metrics.rounds.push(row);
    if (hl.metrics.rounds.length > METRICS_KEEP) hl.metrics.rounds.shift();
  }

  /** The "▲ 확정" cue on the chosen lane card (CSS: body.hl-committed). */
  function committed(on) {
    document.body.classList.toggle('hl-committed', on);
  }

  function questionBank() {
    const path = manifest?.questions;
    const list = path ? path.split('.').reduce((object, key) => object?.[key], window) : null;
    if (!Array.isArray(list)) throw fatal({ code: 'questions', message: '문제 목록을 읽지 못했어요. 새로고침해 주세요.' });
    return new Map(list.map((question) => [question.id, question]));
  }

  /* ───────── small UI of the bridge: note pill, fatal card, start buttons ───────── */
  const element = (tag, className, attrs = {}) => {
    const node = document.createElement(tag);
    node.className = className;
    for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
    return node;
  };
  let noteNode;
  let noteTimer = 0;
  function note(text, ms = 0) {
    noteNode ??= document.body.appendChild(element('div', 'hl-note', { role: 'status', 'aria-live': 'polite' }));
    clearTimeout(noteTimer);
    noteNode.textContent = text;
    noteNode.classList.toggle('visible', Boolean(text));
    if (text && ms) noteTimer = setTimeout(() => noteNode.classList.remove('visible'), ms);
  }

  let judgingTimers = [];
  function showJudging() {
    judgingTimers.forEach(clearTimeout);
    judgingTimers = [setTimeout(() => note('정답을 확인하는 중이에요…'), 200), setTimeout(() => note('서버 응답이 늦어요. 조금만 기다려 주세요…'), 9000)];
  }
  function hideJudging() {
    judgingTimers.forEach(clearTimeout);
    judgingTimers = [];
    note('');
  }

  /** What the attempt meant for the best score (told by the page with the verdict that ends it): one line in the game's own end card. */
  function showBest(best, victory) {
    const modal = byId(victory ? 'overlay-victory' : 'overlay-gameover')?.querySelector('.modal');
    const row = modal?.querySelector('.btn-row');
    if (!modal || !row) return;
    let line = modal.querySelector('.hl-best');
    if (!line) {
      line = element('p', 'hl-best', { role: 'status' });
      row.before(line);
    }
    line.textContent = best.text;
    line.dataset.kind = best.kind;
  }

  /**
   * The game's own start screen (and HUD) say "10문제" in their HTML. The real number of questions is the length of the order the server gave: put it there,
   * so a game with 15 questions does not announce 10. Only the number changes, and only while the text is still the game's own.
   */
  function showRounds(total) {
    for (const strong of document.querySelectorAll('#overlay-start .subtitle strong')) if (/^\d+문제 돌파$/.test(strong.textContent.trim())) strong.textContent = `${total}문제 돌파`;
    const stage = byId('hud-stage');
    if (stage && /^0 \/ \d+$/.test(stage.textContent.trim())) stage.textContent = `0 / ${total}`;
    const tag = byId('quiz-tag');
    if (tag && /^QUIZ 1 \/ \d+$/.test(tag.textContent.trim())) tag.textContent = `QUIZ 1 / ${total}`;
  }

  /** The most rounds one attempt got right as the server knows it (the page sends it with the attempt): "내 최고 N / M문제" on the start screen, right after a reload too. */
  function setBestRounds(value, total) {
    const n = Math.floor(Number(value));
    if (!Number.isFinite(n) || n < 0) return;
    hl.bestRounds = Math.max(hl.bestRounds, Math.min(n, total)); // it never goes down
    const modal = byId('overlay-start')?.querySelector('.modal');
    const row = modal?.querySelector('.btn-row');
    if (!modal || !row) return;
    let line = modal.querySelector('.hl-mybest');
    if (hl.bestRounds <= 0) return line?.remove();
    if (!line) {
      line = element('p', 'hl-mybest', { 'aria-live': 'polite' });
      row.before(line);
    }
    line.textContent = `내 최고 ${hl.bestRounds} / ${total}문제`;
  }

  let fatalNode;
  function fatal(error) {
    const { code = 'error', message = '게임에 문제가 생겼어요.' } = error ?? {};
    hideJudging();
    committed(false);
    lock(false);
    hl.emit('error', { code, message });
    fatalNode ??= document.body.appendChild(element('div', 'hl-fatal', { role: 'alertdialog', 'aria-modal': 'true', 'aria-labelledby': 'hl-fatal-title' }));
    const reload = code !== 'webgl';
    fatalNode.innerHTML = `<div class="hl-fatal__card"><h2 id="hl-fatal-title"></h2><p></p>${reload ? '<button type="button" class="hl-fatal__btn">다시 시작하기</button>' : ''}</div>`;
    fatalNode.querySelector('h2').textContent = code === 'webgl' ? '이 기기에서는 3D 게임을 켤 수 없어요' : '게임을 이어갈 수 없어요';
    fatalNode.querySelector('p').textContent = message;
    fatalNode.querySelector('button')?.addEventListener('click', () => location.reload());
    fatalNode.classList.add('visible');
    return Object.assign(new Error(message), { code });
  }

  const startButtons = ['btn-start', 'btn-retry', 'btn-play-again', 'btn-restart-pause'];
  function syncStartButtons() {
    if (standalone) return; // opened by itself (e.g. the cover shot): look like the normal game
    for (const id of startButtons) {
      const button = byId(id);
      if (!button) continue;
      button.disabled = !attempt;
      if (id === 'btn-start') {
        button.dataset.label ??= button.textContent;
        button.textContent = attempt ? button.dataset.label : '문제를 불러오는 중…';
      }
    }
  }

  /* ───────── asking the page (and the server behind it) ───────── */
  function ask(payload) {
    const req = ++reqSeq;
    return new Promise((resolve, reject) => {
      pending.set(req, { resolve, reject });
      hl.emit('judge', { req, ...payload });
    });
  }

  window.addEventListener('message', (event) => {
    const data = event.data;
    if (!data || data.hl !== 'host' || event.source !== window.parent || (location.origin !== 'null' && event.origin !== location.origin)) return;
    if (data.type === 'attempt' && Array.isArray(data.order)) {
      attempt = { order: data.order };
      attemptNote = '';
      showRounds(data.order.length);
      setBestRounds(data.bestRounds, data.order.length);
      syncStartButtons();
    } else if (data.type === 'attempt-error') {
      attempt = null;
      attemptNote = String(data.message || '문제를 불러오지 못했어요. 다시 시도하는 중이에요…');
      syncStartButtons();
    } else if (data.type === 'wait') {
      if (pending.size) note(String(data.message || '정답을 확인하는 중이에요…'));
    } else if (data.type === 'rtt') {
      // the page's warm-up request to the server: the first guess of the commit lead (a judge round also reads and writes the store, hence the margin)
      const ms = Number(data.ms);
      if (Number.isFinite(ms) && ms >= 0 && !hl.metrics.rounds.length) rttGuess = Math.min(5000, Math.max(300, ms + 150));
    } else if (data.type === 'verdict') {
      const request = pending.get(data.req);
      if (!request) return;
      pending.delete(data.req);
      if (data.error) request.reject(data.error);
      else {
        const best = data.best && typeof data.best.text === 'string' ? { kind: String(data.best.kind ?? ''), text: data.best.text.slice(0, 200) } : null;
        if (best) showBest(best, Boolean(data.correct));
        request.resolve({ correct: Boolean(data.correct), answer: Number(data.answer), explanation: String(data.explanation ?? ''), best });
      }
    }
  });

  /* ───────── input lock while the verdict is on its way ───────── */
  function lock(on) {
    locked = on;
  }
  window.addEventListener(
    'keydown',
    (event) => {
      if (locked && event.code !== 'KeyP' && event.code !== 'Escape') {
        event.preventDefault();
        event.stopImmediatePropagation();
      }
    },
    true,
  );
  for (const type of ['touchstart', 'touchend']) window.addEventListener(type, (event) => locked && event.stopImmediatePropagation(), true);
  document.addEventListener(
    'click',
    (event) => {
      if (locked && event.target instanceof Element && event.target.closest('.lane-card')) event.stopImmediatePropagation();
    },
    true,
  );

  /* ───────── tab hidden / focus lost: pause the run and stop the sound ───────── */
  const pauseRun = () => {
    if (hl.state?.phase === 'running') window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyP', key: 'p' }));
  };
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
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      pauseRun();
      suspendAudio();
    } else {
      resumeAudio();
    }
  });
  window.addEventListener('blur', pauseRun);

  /* ───────── loading: WebGL check, assets with a progress bar, then the game code ───────── */
  const say = (message) => {
    const text = byId('loader-text');
    if (text) text.textContent = message;
  };
  const dropSpinner = () => byId('loader-overlay')?.querySelector('.loader-spinner')?.remove();
  let bar;
  const progress = (fraction) => {
    const loader = byId('loader-overlay');
    if (!loader) return;
    if (!bar) {
      const track = loader.appendChild(element('div', 'hl-loadbar', { role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-label': '게임 자료 불러오기' }));
      bar = track.appendChild(document.createElement('i'));
    }
    const percent = Math.max(0, Math.min(100, Math.round(fraction * 100)));
    bar.style.width = `${percent}%`;
    bar.parentElement.setAttribute('aria-valuenow', String(percent));
  };

  const hasWebGL = () => {
    try {
      const canvas = document.createElement('canvas');
      return Boolean(canvas.getContext('webgl2') || canvas.getContext('webgl'));
    } catch {
      return false;
    }
  };

  /** Network trouble while loading: say what to do, offer a retry — the page must never just stay on a spinner. */
  function loadFailed(error) {
    console.error(error);
    dropSpinner();
    const message = navigator.onLine === false ? '인터넷에 연결돼 있지 않아요. 연결을 확인한 뒤 다시 시도해 주세요.' : '연결이 불안정해서 게임 자료를 다 받지 못했어요. 잠시 뒤에 다시 시도해 주세요.';
    say(message);
    const loader = byId('loader-overlay');
    if (loader && !loader.querySelector('.hl-fatal__btn')) {
      const button = loader.appendChild(element('button', 'hl-fatal__btn', { type: 'button' }));
      button.textContent = '다시 시도';
      button.addEventListener('click', () => location.reload());
    }
    hl.emit('error', { code: 'assets', message });
  }

  async function fetchPart(url) {
    for (let tryNo = 0; ; tryNo++) {
      try {
        const response = await fetch(url);
        if (!response.ok) throw new Error(`${response.status} ${url}`);
        return await response.arrayBuffer();
      } catch (error) {
        if (tryNo >= 2) throw error;
        await sleep(700 * 2 ** tryNo);
      }
    }
  }

  /** Blob -> the exact `data:<mime>;base64,<data>` string (raw assets: just the base64 part). */
  const encode = (blob, raw) =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(raw ? String(reader.result).slice(String(reader.result).indexOf(',') + 1) : reader.result);
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(blob);
    });

  async function loadAssets() {
    const response = await fetch(new URL('assets/manifest.json', base), { cache: 'no-cache' });
    if (!response.ok) throw new Error(`assets/manifest.json ${response.status}`);
    manifest = await response.json();
    const queue = Object.entries(manifest.assets);
    const totalBytes = queue.reduce((sum, [, asset]) => sum + asset.size, 0);
    let loadedBytes = 0;
    const out = {};
    const worker = async () => {
      while (queue.length) {
        const [key, asset] = queue.shift();
        const buffers = [];
        for (const part of asset.parts) {
          const buffer = await fetchPart(new URL(`assets/${part}`, base));
          buffers.push(buffer);
          loadedBytes += buffer.byteLength;
          progress(loadedBytes / totalBytes);
          say(`게임 자료를 불러오는 중… ${Math.round((loadedBytes / totalBytes) * 100)}% (${(loadedBytes / 1048576).toFixed(1)} / ${(totalBytes / 1048576).toFixed(1)} MB)`);
        }
        const blob = new Blob(buffers, { type: asset.kind === 'dataurl' ? asset.mime : 'application/octet-stream' });
        if (blob.size !== asset.size) throw new Error(`assets ${key}: ${blob.size} bytes, expected ${asset.size}`);
        out[key] = await encode(blob, asset.kind === 'raw');
      }
    };
    await Promise.all(Array.from({ length: 6 }, worker));
    return out;
  }

  /** The game reports its own start-up failures into the loader text ("로딩 오류: …"): say it in plain words. */
  function watchLoader() {
    const text = byId('loader-text');
    if (!text) return;
    new MutationObserver(() => {
      if (!text.textContent.startsWith('로딩 오류')) return;
      console.error(text.textContent);
      dropSpinner();
      text.textContent = '3D 화면을 시작하지 못했어요. 브라우저의 하드웨어 가속을 켜거나 Chrome · Edge 최신 버전으로 열어 주세요.';
      hl.emit('error', { code: 'webgl', message: text.textContent });
    }).observe(text, { childList: true, characterData: true, subtree: true });
  }

  const readyTimer = setInterval(() => {
    if (!events.some((event) => event.type === 'ready')) return;
    clearInterval(readyTimer);
    syncStartButtons();
    byId('game-canvas')?.addEventListener('webglcontextlost', (event) => {
      event.preventDefault();
      fatal({ code: 'context-lost', message: '그래픽 연결이 끊겼어요. 다시 시작해 주세요. (이 기기에서 계속 생기면 다른 브라우저로 열어 보세요)' });
    });
  }, 200);

  /* The quiz card and the toast sit right below the HUD, whatever its height is (1 row on a desktop, 2–3 on a phone): CSS reads --hl-hud-h. */
  const hudTop = document.querySelector('.hud-top');
  const measureHud = () => hudTop && document.documentElement.style.setProperty('--hl-hud-h', `${Math.ceil(hudTop.getBoundingClientRect().bottom + 6)}px`);
  if (hudTop) {
    new ResizeObserver(measureHud).observe(hudTop);
    window.addEventListener('resize', measureHud);
    measureHud();
  }

  if (!hasWebGL()) {
    clearInterval(readyTimer);
    dropSpinner();
    say('이 브라우저·기기에서는 3D 화면(WebGL)을 쓸 수 없어요.');
    fatal({ code: 'webgl', message: '하드웨어 가속을 켜거나 Chrome · Edge · Safari 최신 버전으로 열어 주세요. 다른 챌린지는 챌린지 목록에서 그대로 할 수 있어요.' });
  } else {
    watchLoader();
    loadAssets().then((assets) => {
      window.__EMBEDDED_ASSETS__ = assets;
      const script = document.createElement('script');
      script.src = new URL('game.js', base).href;
      script.onerror = () => loadFailed(new Error('game.js'));
      document.body.append(script);
    }, loadFailed);
  }
})();
