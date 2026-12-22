import { ApiError, api } from '../js/shared/api-client.js';
import { auth, authLinks } from '../js/shared/auth.js';
import { html, raw, render, sleep } from '../js/shared/dom.js';
import { icon } from '../js/shared/icons.js';
import { labAssetUrl, labLinks, loadLab, pageLinks } from '../js/shared/registry.js';
import { toast } from '../js/shared/ui.js';
import { LabError } from './model.js';
import { statusOf } from './challenge-session.js';
import { bestOf, bestRoundsOf, bestSummary } from './game-score.js';

const RETRY_DELAYS = [1000, 2000, 4000, 8000];
const RESULT_FALLBACK_MS = 8000; // the game shows its own victory screen first and then says "victory": the points strip follows; this is only the safety net
const SLOW_LOAD_MS = 75000;
// 503 game_unavailable is a permanent answer (the server has no answer key for this game), not a hiccup to retry
const isTransient = (error) => !(error instanceof ApiError) || error.status === 0 || (error.status >= 500 && error.code !== 'game_unavailable');
const isRateLimited = (error) => error instanceof ApiError && (error.status === 429 || error.code === 'rate_limited');
const DESYNC_NOTE = '이번 도전은 서버 기록과 맞지 않아서 저장하지 못했어요. 새로 시작하면 처음부터 다시 기록해요.';
const ATTEMPT_CODES = ['attempt_invalid', 'attempt_expired', 'question_mismatch'];

/**
 * Game-challenge controller (lab/?challenge=<id> for a lab with `game`, docs/game-challenge.md). Same sign-in + server rules as the click-through
 * challenge (startChallengeSession): the game runs in an iframe and talks to this page through postMessage (tools/game/hl-game.js), and the
 * SERVER judges every round — the answers are not in the browser:
 *   ready → this page asks for an attempt (POST …/game/attempt: signed question order) and hands the order to the game (also again after each start)
 *   start → the run on the server is reset if it is not clean (POST /restart) and the attempt becomes the active one
 *   judge {round, qid, lane} → POST …/progress with the attempt, the question and the lane; the answer (right/wrong + the answer + the explanation)
 *     goes back to the game as `verdict` — a wrong answer resets the server run to round 1, except in a game with `game.lives` ≥ 2: there the first wrong answers
 *     are forgiven (the verdict says `ended: false` and the run goes on with the next round), the `lives`-th ends the run (`ended: true`)
 *   round {round, qid} → (games with `game.maxSecondsPerRound` only) the countdown of that round starts: POST …/game/round gets the server's ROUND TICKET, which the
 *     next `judge` carries; a `judge` with `timeout: true` (or no lane) is "no choice in time" — a wrong answer with `timeout` in its `verdict`
 *   victory → the points strip (server `completion`: +points / already completed / too fast).
 * Server calls go through one strictly serial queue (a 429 waits Retry-After, a network error retries and the game shows "reconnecting").
 *
 * Resolves { snapshot, lab, stop }. Throws ApiError (401 → also redirects to the login page), LabError, or the loader's error.
 *   options.client     the challenge client (default api.challenges) — swappable in tests
 *   options.onStatus   called with statusOf(snapshot) after every answer from the server
 *   options.redirect   navigation (default location.replace)
 */
export async function startGameSession(root, { challengeId, redirect = (url) => location.replace(url), onStatus = () => {}, client = api.challenges } = {}) {
  const loginUrl = (expired) => authLinks.login(labLinks(challengeId).challenge, expired ? { reason: 'expired' } : {});
  let redirected = false;
  const toLogin = ({ expired = true } = {}) => {
    if (redirected) return;
    redirected = true;
    redirect(loginUrl(expired));
  };
  let live = false;
  const onUnauthorized = (event) => live && event.detail?.role === 'user' && toLogin();
  window.addEventListener('hl:unauthorized', onUnauthorized);

  let snapshot;
  try {
    snapshot = await client.get(challengeId);
  } catch (error) {
    window.removeEventListener('hl:unauthorized', onUnauthorized);
    if (error instanceof ApiError && error.status === 401) {
      let known = false;
      try {
        known = Boolean(auth.getAccount());
      } catch {}
      toLogin({ expired: known });
    }
    throw error;
  }

  let lab;
  try {
    lab = await loadLab(challengeId);
    const steps = lab.sections?.[0]?.steps ?? [];
    if (!lab.game || lab.sections.length !== 1 || snapshot.challenge.totalActions !== lab.game.rounds || steps.length !== lab.game.rounds) {
      throw new LabError(['게임 챌린지 내용이 서버 기록과 맞지 않아요. 잠시 후 다시 시도해 주세요.']);
    }
  } catch (error) {
    window.removeEventListener('hl:unauthorized', onUnauthorized);
    throw error;
  }
  live = true;

  const rounds = lab.game.rounds;
  const maxSeconds = lab.game.maxSecondsPerRound ?? 0; // 0 = no time limit (the server keeps the clock: docs/game-challenge.md "라운드 시간 제한")
  const stepIds = lab.sections[0].steps.map((step) => step.id);
  const hubUrl = pageLinks.hub();
  const stopped = { value: false };
  const run = {
    attempt: 0,
    desync: false, // this attempt can no longer be recorded (409 / wrong number of rounds / bad attempt); its judgements are refused until the next start
    note: '', // what the page says about that (empty = the generic text)
    last: snapshot,
    completion: null, // the snapshot that carried the `completion` of the finished run
    startBest: bestOf(snapshot), // the best score when the attempt that is running began (what "better" is measured against)
    summary: null, // what the last finished attempt meant for the best score (bestSummary), also told to the game
    resultTimer: 0,
    next: null, // { token, order } handed to the game, used by its next start
    active: null, // the attempt of the play-through that is running
    ticket: null, // games with a time limit: { round, question, token } — the server's clock of the round on screen, used by its judged request
    fetching: false,
    judging: false,
  };
  /** The server holds a run that is not a clean start (rounds done, or finished): the next start resets it first. */
  const isDirty = () => run.last.challenge.state.doneActions > 0 || Boolean(run.last.challenge.state.runFinished);

  render(
    root,
    html`<div class="pl-game" data-pl="game">
      <div class="pl-game__bar">
        <div class="pl-game__chips">
          <a class="hl-btn hl-btn--ghost hl-btn--sm pl-game__back" href="${hubUrl}" data-act="challenge-hub">${raw(icon('arrow-left'))}챌린지 목록</a>
          <span class="hl-chip hl-chip--blue" data-pl="saved"></span>
          <span class="hl-chip hl-chip--green" data-pl="best"></span>
          <span class="hl-chip hl-chip--outline pl-game__attempt is-idle" data-pl="attempt">1번째 도전</span>
        </div>
        <button type="button" class="hl-btn hl-btn--secondary hl-btn--sm" data-pl="fullscreen" aria-label="전체 화면" hidden>${raw(icon('maximize'))}<span class="pl-game__fs-label">전체 화면</span></button>
      </div>
      <p class="pl-game__note" data-pl="note" role="status" hidden></p>
      <section class="pl-game__result" data-pl="result" aria-live="polite" hidden></section>
      <div class="pl-game__stage" data-pl="stage">
        <iframe class="pl-game__frame" data-pl="frame" title="${lab.title}" allow="autoplay; fullscreen" allowfullscreen src="${labAssetUrl(challengeId, lab.game.entry)}"></iframe>
      </div>
      <p class="hl-hint pl-game__tip">${lab.game.tip ?? '방향키(← →)나 숫자 1~4로 선로를 옮기고, 화면에서는 좌우로 밀어요. 5초 안에 정답 트랙에 들어가야 해요. 정답은 서버가 확인하고, 맞힌 문제 수만큼 점수가 쌓여요. 틀려도 다시 도전할 수 있고 최고 점수는 남아요.'}</p>
    </div>`,
  );
  const $ = (name) => root.querySelector(`[data-pl="${name}"]`);
  const frame = $('frame');
  const fullscreenButton = $('fullscreen');
  if (document.fullscreenEnabled) fullscreenButton.hidden = false;
  fullscreenButton.addEventListener('click', () => $('stage').requestFullscreen?.().catch(() => {}));

  /*
   * The game area is as high as the screen allows: what is left under the bar when that is enough for a comfortable game (the start button is
   * visible without scrolling); on a small screen (a phone held sideways, a short window) the whole screen under the top bar — the page then
   * scrolls the game into view when it is ready / started. Swipes on the game never scroll the page; the top bar and the bar above the
   * game are outside the iframe and scroll it.
   */
  const stage = $('stage');
  const FIT_MIN = 460;
  const topbarHeight = () => document.querySelector('.hl-topbar')?.getBoundingClientRect().height ?? 0;
  const fitStage = () => {
    if (document.fullscreenElement) return;
    const viewport = window.innerHeight;
    // where the game area starts when no note / result strip is shown: the bar's bottom + the 12px gap
    const top = root.querySelector('.pl-game__bar').getBoundingClientRect().bottom + window.scrollY + 12;
    const fits = viewport - top - 12;
    const scrolling = fits < FIT_MIN;
    const height = scrolling ? viewport - topbarHeight() - 12 : fits;
    stage.style.setProperty('--pl-game-h', `${Math.round(Math.min(900, Math.max(240, height)))}px`);
    stage.dataset.fit = scrolling ? 'scroll' : 'top';
  };
  const revealStage = () => {
    if (document.fullscreenElement) return;
    const box = stage.getBoundingClientRect();
    const barH = topbarHeight();
    if (box.top < barH || box.bottom > window.innerHeight) window.scrollTo({ top: Math.max(0, window.scrollY + box.top - barH - 6), behavior: 'auto' });
  };
  const barObserver = new ResizeObserver(fitStage);
  barObserver.observe(root.querySelector('.pl-game__bar'));
  window.addEventListener('resize', fitStage);
  window.visualViewport?.addEventListener('resize', fitStage);
  fitStage();

  let lastToast = 0;
  const notify = (message, tone = 'info') => {
    if (Date.now() - lastToast < 1500) return;
    lastToast = Date.now();
    toast(message, { tone });
  };
  const setNote = (message) => {
    const note = $('note');
    note.textContent = message || '';
    note.hidden = !message;
  };

  const paint = () => {
    const state = run.last.challenge.state;
    $('saved').textContent = `저장된 진행 ${state.doneActions} / ${rounds} 문제`;
    const best = bestOf(run.last);
    $('best').textContent = best > 0 ? `최고 점수 ${best}점` : '아직 점수가 없어요';
    const attempt = $('attempt');
    attempt.classList.toggle('is-idle', run.attempt === 0); // keeps its room: the bar (and so the game area) never changes height during a run
    attempt.textContent = `${Math.max(1, run.attempt)}번째 도전`;
  };
  const apply = (snap) => {
    run.last = snap;
    paint();
    onStatus(statusOf(snap));
  };

  /* ───── results ───── */
  const hideResult = () => {
    clearTimeout(run.resultTimer);
    run.resultTimer = 0;
    const result = $('result');
    result.hidden = true;
    result.replaceChildren();
  };
  /** What the attempt that just ended means for the best score: the server's snapshot against the best at its start. */
  const summarize = (snap, reached, { tooFast = false } = {}) =>
    bestSummary({ before: run.startBest, after: bestOf(snap), reached, total: rounds, points: snap.challenge.points ?? lab.points ?? 0, tooFast });

  const RESULT_CHIPS = {
    full: ['green', 'check-circle', '챌린지 완료 · 만점'],
    max: ['green', 'check-circle', '최고 점수 달성'],
    improved: ['green', 'check-circle', '최고 점수가 올랐어요'],
    same: ['blue', 'refresh', '최고 점수는 그대로예요'],
    none: ['blue', 'refresh', '다시 도전해 볼까요?'],
    tooFast: ['amber', 'clock', '이번에는 점수로 인정되지 않았어요'],
  };
  /** The strip after a finished run (all rounds right): the best score, what this run added, the total. A run that could not be recorded says so. */
  const showResult = () => {
    clearTimeout(run.resultTimer);
    run.resultTimer = 0;
    const snap = run.last;
    const state = snap.challenge.state;
    const finished = Boolean(state.runFinished) && !run.desync;
    const summary = run.summary ?? summarize(snap, state.doneActions, { tooFast: run.completion?.completion?.reason === 'too_fast' });
    const total = snap.points.total;
    const again = html`<button type="button" class="hl-btn hl-btn--secondary" data-pl="again">${raw(icon('refresh'))}다시 도전하기</button>`;
    const back = html`<a class="hl-btn hl-btn--primary" href="${hubUrl}" data-act="challenge-hub">${raw(icon('arrow-left'))}챌린지 목록으로</a>`;
    let body;
    let kind = 'unsaved';
    if (finished) {
      kind = summary.kind;
      const [tone, glyph, label] = RESULT_CHIPS[kind] ?? RESULT_CHIPS.same;
      const line =
        summary.gain > 0
          ? html`<p class="pl-game__award" data-kind="${kind}"><b class="hl-nums" data-pl="award-points">+${summary.gain}</b><span>점이 더해졌어요!</span></p>`
          : html`<p class="pl-game__award" data-kind="${kind}"><span>${summary.text}</span></p>`;
      body = html`<span class="hl-chip hl-chip--${tone}">${raw(icon(glyph))}${label}</span>${line}
        <p class="pl-game__total">최고 점수 <b class="hl-nums" data-pl="best-points">${bestOf(snap)}</b>점 · 내 포인트 <b class="hl-nums" data-pl="total-points">${total}</b>점</p>`;
    } else {
      body = html`<span class="hl-chip hl-chip--amber">${raw(icon('alert'))}기록을 확인하지 못했어요</span>
        <p class="pl-game__award"><span>이번 도전은 서버에 저장되지 않았어요. 다시 도전하면 처음부터 기록해요. 지금까지의 최고 점수 ${bestOf(snap)}점은 그대로예요.</span></p>`;
    }
    const result = $('result');
    result.dataset.kind = kind;
    render(result, html`<div class="pl-game__result-main">${body}</div><div class="pl-game__result-actions">${back}${again}</div>`);
    result.hidden = false;
    result.querySelector('[data-pl="again"]').addEventListener('click', restartGame);
    result.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' });
  };
  const restartGame = () => {
    hideResult();
    setNote('');
    frame.contentWindow.location.replace(labAssetUrl(challengeId, lab.game.entry)); // a fresh game page; the run on the server is reset by the next `start`
  };

  /* ───── serial server queue ───── */
  const postToGame = (message) => {
    try {
      frame.contentWindow?.postMessage({ hl: 'host', v: 2, ...message }, location.origin);
    } catch {}
  };
  /**
   * The next play-through for the game: the question order (+ the choice layout, for games that shuffle the choices) plus `bestRounds`, the most rounds one
   * attempt got right as the SERVER knows it (0 when none), always sent, so the game can show "내 최고 N문제" right after a reload. It is the best at the moment the
   * message is sent: an attempt is fetched when the previous one starts, so a game that keeps its own count during a page session shows the larger of the two
   * (docs/game-challenge.md).
   */
  const attemptMessage = (next) => ({ type: 'attempt', order: next.order, ...(next.layout ? { layout: next.layout } : {}), bestRounds: bestRoundsOf(run.last, rounds) });
  const queue = [];
  let draining = false;
  let banner = '';
  const showBanner = (message) => {
    if (banner === message) return;
    banner = message;
    setNote(message || (run.desync ? run.note || DESYNC_NOTE : ''));
    if (run.judging && message) postToGame({ type: 'wait', message });
  };

  async function runTask(task) {
    for (let attempt = 0; !stopped.value; attempt++) {
      try {
        const result = await task.run();
        showBanner('');
        return task.resolve(result);
      } catch (error) {
        if (redirected) return task.reject(error);
        if (isRateLimited(error)) {
          const wait = Math.min(60, Math.max(1, Number(error.retryAfterSec ?? error.data?.retryAfterSec) || 2));
          showBanner(`요청이 많아서 잠깐 쉬어 가요. ${wait}초 뒤에 이어서 저장할게요.`);
          await sleep(wait * 1000 + 50);
          continue;
        }
        if (isTransient(error)) {
          showBanner('연결이 불안정해요. 다시 연결하는 중이에요… 진행 상황은 연결되면 저장돼요.');
          await sleep(RETRY_DELAYS[Math.min(attempt, RETRY_DELAYS.length - 1)]);
          continue;
        }
        return task.reject(error);
      }
    }
    task.reject(new Error('stopped'));
  }
  async function drain() {
    if (draining) return;
    draining = true;
    while (queue.length && !stopped.value) await runTask(queue.shift());
    draining = false;
  }
  const enqueue = (job) =>
    new Promise((resolve, reject) => {
      queue.push({ run: job, resolve, reject });
      drain();
    });
  const idle = async () => {
    while (draining || queue.length) await sleep(25);
  };

  /* ───── attempts: the server draws the question order of each play-through ───── */
  async function fetchAttempt() {
    if (run.fetching || stopped.value) return;
    run.fetching = true;
    try {
      for (let tryNo = 0; !stopped.value; tryNo++) {
        try {
          const res = await client.gameAttempt(challengeId);
          run.next = { token: res.attempt, order: res.order, layout: res.layout };
          postToGame(attemptMessage(run.next));
          if (!run.desync) setNote('');
          return;
        } catch (error) {
          if (error instanceof ApiError && error.status === 401) return toLogin();
          if (!isTransient(error) && !isRateLimited(error)) {
            const message = error instanceof ApiError && error.code === 'game_unavailable' ? error.message : `문제를 받지 못했어요. ${error.message || ''}`.trim();
            postToGame({ type: 'attempt-error', message });
            setNote(message);
            return;
          }
          const wait = isRateLimited(error) ? Math.min(60, Math.max(1, Number(error.retryAfterSec ?? error.data?.retryAfterSec) || 2)) * 1000 : RETRY_DELAYS[Math.min(tryNo, RETRY_DELAYS.length - 1)];
          const message = isRateLimited(error) ? '요청이 많아서 잠깐 쉬어 가요. 곧 문제를 받아 올게요.' : '연결이 불안정해서 문제를 받지 못했어요. 다시 연결하는 중이에요…';
          postToGame({ type: 'attempt-error', message });
          setNote(message);
          await sleep(wait + 50);
        }
      }
    } finally {
      run.fetching = false;
    }
  }

  /** Round `round` of the active attempt, judged by the server: resolves { snap } or { error } (a permanent answer); transient trouble is retried by the queue. */
  const judgeRound = (round, question, lane, timeout) =>
    enqueue(async () => {
      try {
        // a game with a time limit sends the round's ticket (read when the request goes out, so a retry keeps it) and says so when no choice was made in time
        const ticket = maxSeconds && run.ticket && run.ticket.round === round && run.ticket.question === question ? run.ticket.token : undefined;
        const snap = await client.progress(challengeId, {
          stepId: stepIds[round - 1],
          actionIndex: 0,
          event: 'action',
          attempt: run.active.token,
          question,
          lane: timeout ? undefined : lane,
          ...(maxSeconds ? { ticket, timeout } : {}),
        });
        if (maxSeconds) run.ticket = null; // used: the server counts a ticket once
        apply(snap);
        run.completion = snap.completion ? snap : null;
        return { snap };
      } catch (error) {
        if (isTransient(error) || isRateLimited(error)) throw error;
        if (maxSeconds) run.ticket = null;
        return { error };
      }
    }).catch((error) => ({ error }));

  /** The countdown of a round starts (games with a time limit): the server's clock of that round — it measures the limit from the moment it hands the ticket out. */
  function onRound(data) {
    if (!maxSeconds || !run.active || run.desync) return;
    const round = Number(data.round);
    const question = Number(data.qid);
    if (!Number.isInteger(round) || round < 1 || round > rounds || !Number.isInteger(question)) return;
    const attempt = run.active.token;
    run.ticket = null;
    // a failure is not handled here: the judged request that comes without a ticket is refused (round_invalid) and says so
    enqueue(async () => {
      try {
        const res = await client.gameRound(challengeId, { attempt, round, question });
        if (run.active?.token === attempt) run.ticket = { round, question, token: res.ticket };
        return res;
      } catch (error) {
        if (isTransient(error) || isRateLimited(error)) throw error;
        return null;
      }
    }).catch(() => null);
  }

  const fail = (code, message) => ({ error: { code, message } });

  async function onJudge(data) {
    const req = data.req;
    const reply = (body) => postToGame({ type: 'verdict', req, ...body });
    const round = Number(data.round);
    const question = Number(data.qid);
    const lane = Number(data.lane);
    // a game with a time limit: no lane (or `timeout: true`) = the countdown ran out without a choice
    const timeout = Boolean(maxSeconds) && (data.timeout === true || data.lane === undefined || data.lane === null);
    if (!run.active || !Number.isInteger(round) || round < 1 || round > rounds || !Number.isInteger(question) || (!timeout && !Number.isInteger(lane))) {
      return reply(fail('attempt', '이번 도전의 문제 정보가 없어요. 새로 시작해 주세요.'));
    }
    if (run.desync) return reply(fail('desync', run.note || DESYNC_NOTE));

    run.judging = true;
    const { snap, error } = await judgeRound(round, question, lane, timeout);
    run.judging = false;
    if (snap?.judge) {
      const correct = snap.judge.correct;
      // A game with lives (`game.lives`) says whether a wrong answer ended the run (`ended`): `ended: false` = forgiven, the attempt goes on with the next round
      const over = !correct && snap.judge.ended !== false;
      const wrongs = Number.isInteger(snap.judge.wrong) ? snap.judge.wrong : correct ? 0 : 1; // wrong answers of the run so far
      const last = !over && round >= rounds; // the last round of a run answered: right, or a forgiven wrong one
      // What the attempt means for the best score is told to the game with the verdict that ENDS the attempt (a wrong answer that ends it, or the last round): it shows it in its own end card
      let best;
      if (over || last) {
        run.summary = summarize(snap, round - wrongs, { tooFast: last && correct && snap.completion?.reason === 'too_fast' });
        best = { kind: run.summary.kind, text: run.summary.text };
      }
      if (last && !run.resultTimer) run.resultTimer = setTimeout(showResult, RESULT_FALLBACK_MS);
      return reply({
        correct,
        ...(snap.judge.timeout ? { timeout: true } : {}),
        answer: snap.judge.answer,
        explanation: snap.judge.explanation,
        ...(snap.judge.study ? { study: snap.judge.study } : {}),
        ...(Number.isInteger(snap.judge.wrong) ? { wrong: snap.judge.wrong } : {}),
        ...(typeof snap.judge.ended === 'boolean' ? { ended: snap.judge.ended } : {}),
        ...(best ? { best } : {}),
      });
    }
    if (error instanceof ApiError && error.status === 401) {
      toLogin();
      return reply(fail('auth', '로그인이 필요해요. 로그인 화면으로 이동할게요.'));
    }
    if (error instanceof ApiError && error.code === 'cursor_mismatch') {
      const server = error.snapshot;
      if (server) apply(server);
      // the server already counted this very round (a re-sent request whose answer was lost): it was right — unless the game has lives: a forgiven wrong answer moves the run on too, so nobody can tell
      if (server && server.challenge.state.doneActions >= round && !(lab.game.lives > 1)) return reply({ correct: true, answer: lane, explanation: '' });
      run.desync = true;
      run.note = DESYNC_NOTE;
      setNote(DESYNC_NOTE);
      return reply(fail('desync', DESYNC_NOTE));
    }
    run.desync = true;
    if (error instanceof ApiError && error.code === 'round_invalid') {
      run.note = '이번 라운드의 시간 정보가 서버와 맞지 않아요. 새로 시작해 주세요.';
      setNote(run.note);
      return reply(fail('attempt', run.note));
    }
    if (error instanceof ApiError && ATTEMPT_CODES.includes(error.code)) {
      run.note = '이번 도전의 문제 정보가 만료됐어요. 새로 시작해 주세요.';
      setNote(run.note);
      return reply(fail('attempt', run.note));
    }
    run.note = error instanceof ApiError ? error.message : '서버와 연결하지 못했어요.';
    setNote(run.note);
    return reply(fail(error instanceof ApiError && error.code === 'game_unavailable' ? 'unavailable' : 'error', run.note));
  }

  /* ───── events from the game ───── */
  function onStart(data) {
    run.attempt += 1;
    revealStage();
    run.desync = false;
    run.note = '';
    run.completion = null;
    run.ticket = null;
    run.summary = null;
    run.startBest = bestOf(run.last); // "better" is measured against the best score at the start of THIS attempt
    clearTimeout(run.resultTimer);
    run.resultTimer = 0;
    hideResult();
    setNote('');
    run.active = run.next;
    run.next = null;
    if (!run.active) {
      run.desync = true;
      run.note = '이번 도전의 문제 정보를 받지 못해서 저장되지 않아요. 새로고침해 주세요.';
      setNote(run.note);
    } else if (Number.isFinite(Number(data?.rounds)) && Number(data.rounds) !== rounds) {
      // the game was changed (a different number of questions) without the challenge settings: its rounds cannot be recorded
      run.desync = true;
      run.note = `게임의 문제 수(${data.rounds}개)와 챌린지 설정(${rounds}개)이 달라서 이번 도전은 저장되지 않아요. 운영자에게 알려 주세요.`;
      setNote(run.note);
    }
    if (isDirty()) {
      // a finished or cut-off run is reset before the first round of this one (the queue keeps the order)
      enqueue(async () => {
        try {
          const snap = await client.restart(challengeId);
          apply(snap);
          return snap;
        } catch (error) {
          if (isTransient(error) || isRateLimited(error)) throw error;
          if (error instanceof ApiError && error.status === 401) toLogin();
          else {
            run.desync = true;
            run.note = error.message || DESYNC_NOTE;
            setNote(run.note);
          }
          return null;
        }
      }).catch(() => null);
    }
    paint();
    fetchAttempt(); // the next play-through's questions, ready before the game over / victory screen is read
  }

  async function onVictory() {
    await idle();
    if (!stopped.value) showResult();
  }

  let ready = false;
  // warm the way to the judge endpoint while the game downloads (DNS, TLS, the preflight the browser caches); the game gets the round trip as its first guess
  let warmMs = null;
  Promise.resolve(client.warm?.(challengeId))
    .then((ms) => {
      if (!Number.isFinite(ms)) return;
      warmMs = ms;
      if (ready) postToGame({ type: 'rtt', ms });
    })
    .catch(() => {});
  const slowTimer = setTimeout(() => !ready && setNote('아직 게임을 불러오는 중이에요. 연결이 느리면 조금 더 걸릴 수 있어요.'), SLOW_LOAD_MS);
  const onMessage = (event) => {
    const data = event.data;
    if (!data || data.hl !== 'game' || event.source !== frame.contentWindow) return;
    if (location.origin !== 'null' && event.origin !== location.origin) return;
    switch (data.type) {
      case 'ready':
        ready = true;
        clearTimeout(slowTimer);
        if (!run.desync) setNote('');
        fitStage();
        if (stage.dataset.fit === 'scroll') revealStage();
        frame.contentWindow?.focus();
        if (warmMs !== null) postToGame({ type: 'rtt', ms: warmMs });
        if (run.next) postToGame(attemptMessage(run.next));
        else fetchAttempt();
        return;
      case 'start':
        return onStart(data);
      case 'round':
        return onRound(data);
      case 'judge':
        return void onJudge(data);
      case 'victory':
        return void onVictory();
      case 'error':
        setNote(data.message || '게임을 불러오지 못했어요. 새로고침해 주세요.');
        return;
    }
  };
  window.addEventListener('message', onMessage);
  // back/forward cache: a restored page would show a game and a run that no longer match the server
  const onPageShow = (event) => event.persisted && location.reload();
  window.addEventListener('pageshow', onPageShow);

  paint();
  onStatus(statusOf(snapshot));
  if (snapshot.challenge.state.doneActions > 0 && !snapshot.challenge.state.runFinished) notify('지난번 도전이 중간에 끊겼어요. 게임은 매번 처음부터 시작해요.', 'info');

  const stop = () => {
    stopped.value = true;
    clearTimeout(run.resultTimer);
    clearTimeout(slowTimer);
    window.removeEventListener('message', onMessage);
    window.removeEventListener('pageshow', onPageShow);
    window.removeEventListener('resize', fitStage);
    window.visualViewport?.removeEventListener('resize', fitStage);
    barObserver.disconnect();
    window.removeEventListener('hl:unauthorized', onUnauthorized);
  };
  return { snapshot, lab, stop };
}
