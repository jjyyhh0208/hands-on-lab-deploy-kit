import { ApiError, api } from '../js/shared/api-client.js';
import { auth, authLinks } from '../js/shared/auth.js';
import { html, raw, render, sleep } from '../js/shared/dom.js';
import { icon } from '../js/shared/icons.js';
import { labAssetUrl, labLinks, loadLab, pageLinks } from '../js/shared/registry.js';
import { LabError } from './model.js';
import { statusOf } from './challenge-session.js';
import { bestOf, bestSummary } from './game-score.js';
import { CIRCLED, PAGE_W, buildAnswerPages, buildCover, buildPage, composePaper, paginate, paperFontsReady } from './exam-paper.js';

const STORE_VERSION = 1;
const RETRY_DELAYS = [1000, 2000, 4000, 8000];
const MAX_TRIES = 6;
const MIN_SCALE = 0.5;
const MAX_SCALE = 1.7;
// 503 game_unavailable is a permanent answer (the server has no answer key for this exam), not a hiccup to retry
const isTransient = (error) => !(error instanceof ApiError) || error.status === 0 || (error.status >= 500 && error.code !== 'game_unavailable');
const isRateLimited = (error) => error instanceof ApiError && (error.status === 429 || error.code === 'rate_limited');
const PAPER_CODES = ['attempt_invalid', 'attempt_expired'];

const RESULT_CHIPS = {
  full: ['green', 'check-circle', '챌린지 완료 · 만점'],
  max: ['green', 'check-circle', '최고 점수 달성'],
  improved: ['green', 'check-circle', '최고 점수가 올랐어요'],
  same: ['blue', 'refresh', '최고 점수는 그대로예요'],
  none: ['blue', 'refresh', '다시 풀어 볼까요?'],
  tooFast: ['amber', 'clock', '이번에는 점수로 인정되지 않았어요'],
};

/** The user id inside a signed paper (it is in the public part of the token): a paper that belongs to somebody else is not used. */
function paperOwner(token) {
  try {
    const body = String(token).split('.')[0].replaceAll('-', '+').replaceAll('_', '/');
    return JSON.parse(atob(body.padEnd(Math.ceil(body.length / 4) * 4, '='))).u ?? null;
  } catch {
    return null;
  }
}

const readStore = (key) => {
  try {
    const value = JSON.parse(localStorage.getItem(key) ?? 'null');
    return value && value.v === STORE_VERSION ? value : null;
  } catch {
    return null;
  }
};
const writeStore = (key, value) => {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // no storage (private mode, full): the paper still works, it just does not survive a reload
  }
};

/**
 * Exam-challenge controller (lab/?challenge=<id> for a lab with `game.kind: "exam"`, docs/exam-challenge.md). The page shows the paper of the original test
 * (assets/player/exam-paper.js): the cover, then two-column pages. A click on a choice marks the answer on the paper at once; the marks live in this
 * browser (localStorage, one paper per user and challenge) and survive a reload — saving every click on the server would cost a request per click and would
 * hand the server a half-finished sheet that it cannot grade anyway. Handing in (the answer sheet next to the paper) sends ALL answers once;
 * the SERVER grades them (api/src/exam.ts) and answers with the right answers and the explanations, which are shown as the answer pages of the paper.
 *   server calls: GET challenge · POST …/exam/attempt (a new signed paper) · POST …/exam/submit
 * Resolves { snapshot, lab, stop }. Throws ApiError (401 → also redirects to the login page), LabError, or the loader's error.
 *   options.client     the challenge client (default api.challenges) — swappable in tests
 *   options.onStatus   called with statusOf(snapshot) after every answer from the server
 *   options.redirect   navigation (default location.replace)
 */
export async function startExamSession(root, { challengeId, redirect = (url) => location.replace(url), onStatus = () => {}, client = api.challenges } = {}) {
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
  let bank;
  try {
    lab = await loadLab(challengeId);
    const steps = lab.sections?.[0]?.steps ?? [];
    if (lab.game?.kind !== 'exam' || lab.sections.length !== 1 || snapshot.challenge.totalActions !== lab.game.rounds || steps.length !== lab.game.rounds) {
      throw new LabError(['시험 챌린지 내용이 서버 기록과 맞지 않아요. 잠시 후 다시 시도해 주세요.']);
    }
    const res = await fetch(labAssetUrl(challengeId, 'exam/questions.json'), { cache: 'no-cache' });
    if (!res.ok) throw new LabError(['시험지를 불러오지 못했어요. 잠시 후 다시 시도해 주세요.']);
    bank = await res.json();
    await paperFontsReady();
  } catch (error) {
    window.removeEventListener('hl:unauthorized', onUnauthorized);
    throw error;
  }
  live = true;

  const rounds = lab.game.rounds;
  const points = snapshot.challenge.points ?? lab.points ?? 0;
  const perPoint = Math.floor(points / rounds);
  const hubUrl = pageLinks.hub();
  let account = null;
  try {
    account = auth.getAccount();
  } catch {}
  const storeKey = `hl-exam:v${STORE_VERSION}:${challengeId}:${account?.id || 'anon'}`;
  const stopped = { value: false };

  /* ───── state (what survives a reload) ───── */
  const saved = readStore(storeKey);
  const state = {
    v: STORE_VERSION,
    paper: null, // { token, bundles, questions } — the paper the server signed
    answers: Array(rounds).fill(null), // one choice index (0–4) or null per question of the paper
    started: false, // the cover was turned
    page: 0,
    student: { name: '', no: '' },
    result: null, // { data (the server's result), before (best points when the paper was handed in) }
    ...(saved ?? {}),
  };
  const persist = () => writeStore(storeKey, state);
  const run = { last: snapshot, busy: false, note: '' };
  const paperOk = (paper) =>
    paper &&
    typeof paper.token === 'string' &&
    Array.isArray(paper.bundles) &&
    paper.bundles.every((id) => bank.bundles.some((b) => b.id === id)) &&
    (!account?.id || !paperOwner(paper.token) || paperOwner(paper.token) === account.id);
  if (!paperOk(state.paper) || !Array.isArray(state.answers) || state.answers.length !== rounds) {
    state.paper = null;
    state.answers = Array(rounds).fill(null);
    state.result = null;
  }

  render(
    root,
    html`<div class="pl-exam" data-pl="exam">
      <div class="pl-game__bar">
        <div class="pl-game__chips">
          <a class="hl-btn hl-btn--ghost hl-btn--sm pl-game__back" href="${hubUrl}" data-act="challenge-hub">${raw(icon('arrow-left'))}챌린지 목록</a>
          <span class="hl-chip hl-chip--blue" data-pl="saved"></span>
          <span class="hl-chip hl-chip--green" data-pl="best"></span>
        </div>
      </div>
      <p class="pl-game__note" data-pl="note" role="status" hidden></p>
      <section class="pl-game__result" data-pl="result" aria-live="polite" hidden></section>
      <div class="ex-layout" data-pl="layout">
        <div class="ex-stage" data-pl="stage">
          <div class="ex-pager" data-pl="pager">
            <div class="ex-tabs" role="tablist" aria-label="시험지 쪽" data-pl="tabs"></div>
            <button type="button" class="hl-btn hl-btn--secondary hl-btn--sm" data-pl="prev">${raw(icon('arrow-left'))}이전 쪽</button>
            <button type="button" class="hl-btn hl-btn--secondary hl-btn--sm" data-pl="next">다음 쪽${raw(icon('arrow-right'))}</button>
          </div>
          <div class="ex-pagewrap" data-pl="pagewrap"></div>
          <div class="ex-flip" data-pl="flip"></div>
        </div>
        <aside class="ex-omr" data-pl="omr" aria-label="답안지"></aside>
      </div>
      <p class="hl-hint pl-game__tip">${lab.game.tip ?? '번호를 누르면 답이 저장돼요. 다 풀었으면 답안지에서 제출해요.'}</p>
      <div class="ex-modal" data-pl="modal" hidden>
        <div class="ex-dialog" role="dialog" aria-modal="true" aria-labelledby="exModalTitle" data-pl="dialog">
          <h3 id="exModalTitle" data-pl="modal-title"></h3>
          <p data-pl="modal-body"></p>
          <div class="ex-dialog-actions">
            <button type="button" class="hl-btn hl-btn--secondary" data-pl="modal-cancel"></button>
            <button type="button" class="hl-btn hl-btn--primary" data-pl="modal-ok"></button>
          </div>
        </div>
      </div>
      <p class="hl-sr-only" aria-live="polite" data-pl="live"></p>
    </div>`,
  );
  const $ = (name) => root.querySelector(`[data-pl="${name}"]`);
  const stage = $('stage');
  const wrap = $('pagewrap');
  const tabs = $('tabs');

  const setNote = (message) => {
    const note = $('note');
    note.textContent = message || '';
    note.hidden = !message;
    run.note = message || '';
  };
  const announce = (message) => {
    $('live').textContent = message;
  };

  /* ───── server calls (a hiccup is retried, the answers stay where they are) ───── */
  async function withRetry(task) {
    for (let tryNo = 0; ; tryNo++) {
      try {
        const result = await task();
        if (run.note.startsWith('연결') || run.note.startsWith('요청이 많아서')) setNote('');
        return result;
      } catch (error) {
        if (stopped.value || redirected) throw error;
        if (error instanceof ApiError && error.status === 401) throw error;
        if (isRateLimited(error)) {
          const wait = Math.min(60, Math.max(1, Number(error.retryAfterSec ?? error.data?.retryAfterSec) || 2));
          setNote(`요청이 많아서 잠깐 쉬어 가요. ${wait}초 뒤에 이어서 보낼게요.`);
          await sleep(wait * 1000 + 50);
          continue;
        }
        if (!isTransient(error) || tryNo + 1 >= MAX_TRIES) throw error;
        setNote('연결이 불안정해요. 다시 연결하는 중이에요… 답은 그대로 남아 있어요.');
        await sleep(RETRY_DELAYS[Math.min(tryNo, RETRY_DELAYS.length - 1)]);
      }
    }
  }

  const apply = (snap) => {
    run.last = snap;
    paintStatus();
    onStatus(statusOf(snap));
  };

  /* ───── pages ───── */
  let pages = []; // [{ kind: 'cover' | 'paper' | 'answers', no?, el, label }]
  let questionPage = new Map(); // question number → index in pages
  let current = 0;
  let scale = 1;

  const answered = () => state.answers.filter((a) => a !== null).length;
  const resultData = () => state.result?.data ?? null;
  const done = () => Boolean(resultData());

  function buildPages() {
    const list = [];
    const cover = buildCover(state.student, (student) => {
      state.student = student;
      persist();
      paintOmrId();
    });
    cover.dataset.pl = 'exam-cover';
    list.push({ kind: 'cover', el: cover, label: '표지' });
    questionPage = new Map();
    if (state.paper) {
      const { units, questions } = composePaper(bank, state.paper.bundles);
      const laid = paginate(units);
      laid.forEach((cols, i) => {
        const no = i + 2;
        const el = buildPage(no, cols);
        el.dataset.pl = 'exam-page';
        list.push({ kind: 'paper', no, el, label: String(no) });
        for (const q of el.querySelectorAll('.ex-q')) questionPage.set(Number(q.dataset.n), list.length - 1);
      });
      state.paper.questions = questions.map((q) => q.id);
    }
    if (done()) {
      const first = list.length + 1;
      const answerPages = buildAnswerPages(resultData(), { best: bestOf(run.last), points, perPoint }, first);
      answerPages.forEach((el, i) => {
        el.dataset.pl = 'exam-answers';
        list.push({ kind: 'answers', no: first + i, el, label: answerPages.length > 1 ? `정답·해설 ${i + 1}` : '정답·해설' });
      });
    }
    pages = list;
  }

  function paintTabs() {
    tabs.replaceChildren(
      ...pages.map((p, i) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = `ex-tab${p.kind === 'answers' ? ' is-answers' : ''}`;
        b.textContent = p.label;
        b.dataset.pl = 'exam-tab';
        b.dataset.index = String(i);
        b.setAttribute('role', 'tab');
        if (i === current) b.setAttribute('aria-current', 'page');
        b.setAttribute('aria-selected', i === current ? 'true' : 'false');
        return b;
      }),
    );
    $('prev').disabled = current <= 0;
    $('next').disabled = current >= pages.length - 1;
  }

  function fitScale() {
    const width = stage.clientWidth;
    if (!width) return;
    scale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, width / PAGE_W));
    stage.style.setProperty('--ex-s', scale.toFixed(4));
  }

  function showPage(index, { scroll = true } = {}) {
    current = Math.min(pages.length - 1, Math.max(0, index));
    const p = pages[current];
    wrap.replaceChildren(p.el);
    wrap.dataset.kind = p.kind;
    wrap.dataset.page = String(p.no ?? 1);
    p.el.classList.toggle('ex-readonly', done() || p.kind !== 'paper');
    state.page = current;
    persist();
    paintTabs();
    paintFlip();
    if (scroll) {
      const top = stage.getBoundingClientRect().top;
      const bar = (document.querySelector('.hl-topbar')?.getBoundingClientRect().height ?? 0) + 6;
      if (top < bar || top > window.innerHeight * 0.6) window.scrollTo({ top: Math.max(0, window.scrollY + top - bar), behavior: 'auto' });
    }
  }

  function paintFlip() {
    const flip = $('flip');
    flip.replaceChildren();
    const p = pages[current];
    if (p.kind === 'cover') {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'hl-btn hl-btn--primary ex-start';
      button.dataset.pl = 'exam-start';
      button.textContent = done() ? '시험지 보기' : state.started ? '시험지로 돌아가기' : '표지를 넘기고 시험 시작';
      flip.append(button);
    }
  }

  /* ───── marks ───── */
  function syncMarks() {
    for (const p of pages) {
      if (p.kind !== 'paper') continue;
      for (const group of p.el.querySelectorAll('.ex-choices')) {
        const rows = [...group.querySelectorAll('.ex-ch')];
        const n = Number(rows[0]?.dataset.q);
        const chosen = state.answers[n - 1];
        rows.forEach((row, c) => {
          const on = chosen === c;
          row.setAttribute('aria-checked', on ? 'true' : 'false');
          const mk = row.querySelector('.ex-mk');
          mk.classList.toggle('is-on', on);
          mk.textContent = on ? String(c + 1) : CIRCLED[c];
          row.tabIndex = chosen === null ? (c === 0 ? 0 : -1) : on ? 0 : -1;
        });
      }
    }
    paintOmr();
    paintStatus();
  }

  function pick(n, c, { announceIt = true } = {}) {
    if (done() || run.busy) return;
    const same = state.answers[n - 1] === c;
    state.answers[n - 1] = same ? null : c;
    persist();
    syncMarks();
    if (announceIt) announce(same ? `${n}번 문항의 답을 지웠어요.` : `${n}번 문항의 답으로 ${CIRCLED[c]}번을 골랐어요.`);
  }

  /* ───── the answer sheet ───── */
  const omr = $('omr');
  function buildOmr() {
    const grid = document.createElement('div');
    grid.className = 'ex-omr-grid';
    for (let n = 1; n <= rounds; n++) {
      const row = document.createElement('div');
      row.className = 'ex-omr-row';
      row.dataset.n = String(n);
      const no = document.createElement('button');
      no.type = 'button';
      no.className = 'ex-omr-no';
      no.dataset.pl = 'omr-go';
      no.dataset.n = String(n);
      no.textContent = String(n);
      no.setAttribute('aria-label', `${n}번 문항으로 이동`);
      row.append(no);
      for (let c = 0; c < 5; c++) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'ex-omr-b';
        b.dataset.pl = 'omr-bubble';
        b.dataset.n = String(n);
        b.dataset.c = String(c);
        b.textContent = String(c + 1);
        b.setAttribute('aria-label', `${n}번 문항 ${c + 1}번`);
        b.setAttribute('aria-pressed', 'false');
        row.append(b);
      }
      grid.append(row);
    }
    const title = document.createElement('h3');
    title.textContent = '답안지';
    const id = document.createElement('p');
    id.className = 'ex-omr-id';
    id.dataset.pl = 'omr-id';
    const count = document.createElement('p');
    count.className = 'ex-omr-count';
    count.dataset.pl = 'omr-count';
    count.setAttribute('role', 'status');
    const actions = document.createElement('div');
    actions.className = 'ex-omr-actions';
    actions.dataset.pl = 'omr-actions';
    omr.replaceChildren(title, id, grid, count, actions);
  }

  function paintOmrId() {
    const id = omr.querySelector('[data-pl="omr-id"]');
    const parts = [];
    if (state.student.name.trim()) parts.push(`성명 ${state.student.name.trim()}`);
    if (state.student.no) parts.push(`수험 번호 ${state.student.no.slice(0, 5)}${state.student.no.length > 5 ? `-${state.student.no.slice(5)}` : ''}`);
    id.textContent = parts.join(' · ');
  }

  function paintOmr() {
    const items = resultData()?.items ?? null;
    for (const row of omr.querySelectorAll('.ex-omr-row')) {
      const n = Number(row.dataset.n);
      const chosen = state.answers[n - 1];
      const item = items?.find((i) => i.n === n);
      if (item) row.dataset.ok = String(item.correct);
      else delete row.dataset.ok;
      for (const b of row.querySelectorAll('.ex-omr-b')) {
        const c = Number(b.dataset.c);
        b.setAttribute('aria-pressed', chosen === c ? 'true' : 'false');
        b.classList.toggle('is-right', Boolean(item) && item.answer === c);
        b.disabled = done() || run.busy;
      }
    }
    const count = omr.querySelector('[data-pl="omr-count"]');
    const actions = omr.querySelector('[data-pl="omr-actions"]');
    actions.replaceChildren();
    if (done()) {
      const r = resultData();
      count.replaceChildren(document.createTextNode('맞힌 문항 '), Object.assign(document.createElement('b'), { textContent: String(r.correct) }), document.createTextNode(` / ${r.total}`));
      const again = Object.assign(document.createElement('button'), { type: 'button', className: 'hl-btn hl-btn--primary', textContent: '다시 풀기' });
      again.dataset.pl = 'exam-again';
      actions.append(again);
    } else {
      count.replaceChildren(document.createTextNode(`${rounds}문항 중 `), Object.assign(document.createElement('b'), { textContent: String(answered()) }), document.createTextNode('문항 답함'));
      const submit = Object.assign(document.createElement('button'), { type: 'button', className: 'hl-btn hl-btn--primary', textContent: run.busy ? '채점하는 중…' : '제출하기' });
      submit.dataset.pl = 'exam-submit';
      submit.disabled = run.busy || !state.paper;
      actions.append(submit);
    }
    paintOmrId();
  }

  function paintStatus() {
    $('saved').textContent = done() ? `이번 ${resultData().correct} / ${rounds}문항 · ${resultData().score}점` : `답한 문항 ${answered()} / ${rounds}`;
    const best = bestOf(run.last);
    $('best').textContent = best > 0 ? `최고 점수 ${best}점` : '아직 점수가 없어요';
  }

  /* ───── dialogs ───── */
  function ask({ title, body, ok, cancel }) {
    const modal = $('modal');
    $('modal-title').textContent = title;
    $('modal-body').textContent = body;
    $('modal-ok').textContent = ok;
    const cancelButton = $('modal-cancel');
    cancelButton.textContent = cancel;
    cancelButton.hidden = !cancel;
    modal.hidden = false;
    const opener = document.activeElement;
    (cancel ? cancelButton : $('modal-ok')).focus();
    return new Promise((resolve) => {
      const finish = (value) => {
        modal.hidden = true;
        modal.removeEventListener('click', onClick);
        document.removeEventListener('keydown', onKey, true);
        opener?.focus?.();
        resolve(value);
      };
      const onClick = (event) => {
        const target = event.target;
        if (target === $('modal-ok')) finish(true);
        else if (target === cancelButton || target === modal) finish(false);
      };
      const onKey = (event) => {
        if (event.key === 'Escape') {
          event.stopPropagation();
          finish(false);
        } else if (event.key === 'Tab') {
          const focusables = [cancelButton, $('modal-ok')].filter((b) => !b.hidden);
          const at = focusables.indexOf(document.activeElement);
          const next = focusables[(at + (event.shiftKey ? -1 : 1) + focusables.length) % focusables.length];
          event.preventDefault();
          next.focus();
        }
      };
      modal.addEventListener('click', onClick);
      document.addEventListener('keydown', onKey, true);
    });
  }

  /* ───── the strip after a paper was graded ───── */
  const resultStrip = $('result');
  const hideStrip = () => {
    resultStrip.hidden = true;
    resultStrip.replaceChildren();
  };
  function showStrip() {
    const r = resultData();
    if (!r) return hideStrip();
    const snap = run.last;
    const tooFast = r.credit?.reason === 'too_fast';
    const summary = bestSummary({ before: state.result.before ?? 0, after: bestOf(snap), reached: r.correct, total: rounds, points, tooFast });
    const [tone, glyph, label] = RESULT_CHIPS[summary.kind] ?? RESULT_CHIPS.same;
    const line =
      summary.gain > 0
        ? html`<p class="pl-game__award" data-kind="${summary.kind}"><b class="hl-nums" data-pl="award-points">+${summary.gain}</b><span>점이 더해졌어요!</span></p>`
        : html`<p class="pl-game__award" data-kind="${summary.kind}"><span>${summary.text}</span></p>`;
    const again = html`<button type="button" class="hl-btn hl-btn--secondary" data-pl="exam-again">${raw(icon('refresh'))}다시 풀기</button>`;
    const back = html`<a class="hl-btn hl-btn--primary" href="${hubUrl}" data-act="challenge-hub">${raw(icon('arrow-left'))}챌린지 목록으로</a>`;
    resultStrip.dataset.kind = summary.kind;
    render(
      resultStrip,
      html`<div class="pl-game__result-main">
          <span class="hl-chip hl-chip--${tone}">${raw(icon(glyph))}${label}</span>${line}
          <p class="pl-game__total" data-pl="exam-score">이번 <b class="hl-nums">${r.correct}</b> / ${r.total}문항 · 이번 점수 <b class="hl-nums">${r.score}</b>점 · 최고 점수 <b class="hl-nums" data-pl="best-points">${bestOf(snap)}</b>점 · 내 포인트 <b class="hl-nums" data-pl="total-points">${snap.points.total}</b>점</p>
          ${r.replayed ? html`<p class="pl-game__total">이미 채점한 시험지예요. 점수는 그대로 저장돼 있어요.</p>` : ''}
        </div>
        <div class="pl-game__result-actions">${back}${again}</div>`,
    );
    resultStrip.hidden = false;
  }

  /** A paper that cannot be handed in (expired, used): says so and offers a new one. */
  function showCard(message) {
    resultStrip.dataset.kind = 'unsaved';
    render(
      resultStrip,
      html`<div class="pl-game__result-main"><span class="hl-chip hl-chip--amber">${raw(icon('alert'))}이 시험지는 낼 수 없어요</span><p class="pl-game__award"><span>${message}</span></p></div>
        <div class="pl-game__result-actions"><button type="button" class="hl-btn hl-btn--primary" data-pl="exam-again">${raw(icon('refresh'))}새 시험지 받기</button></div>`,
    );
    resultStrip.hidden = false;
  }

  /* ───── actions ───── */
  async function newPaper({ keepPage = false } = {}) {
    const previous = state.paper?.token;
    run.busy = true;
    paintOmr();
    try {
      const res = await withRetry(() => client.examAttempt(challengeId, previous ? { previous } : {}));
      state.paper = { token: res.attempt, bundles: res.bundles, questions: res.questions };
      state.answers = Array(rounds).fill(null);
      state.result = null;
      state.page = keepPage || state.started ? 1 : 0;
      persist();
      setNote('');
      hideStrip();
      buildPages();
      syncMarks();
      showPage(state.page, { scroll: true });
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) return toLogin();
      setNote(error instanceof ApiError ? error.message : '시험지를 받지 못했어요. 잠시 후 다시 시도해 주세요.');
      throw error;
    } finally {
      run.busy = false;
      paintOmr();
    }
  }

  async function submit() {
    if (run.busy || done() || !state.paper) return;
    const blanks = state.answers.flatMap((a, i) => (a === null ? [i + 1] : []));
    if (blanks.length > 0) {
      const ok = await ask({
        title: `아직 답하지 않은 문항이 ${blanks.length}개 있어요`,
        body: `${blanks.join('번, ')}번 문항이 비어 있어요. 이대로 제출하면 비어 있는 문항은 틀린 것으로 채점해요. 그래도 제출할까요?`,
        ok: '그래도 제출하기',
        cancel: '계속 풀기',
      });
      if (!ok) {
        const first = questionPage.get(blanks[0]);
        if (first !== undefined) showPage(first);
        return;
      }
    }
    run.busy = true;
    setNote('');
    paintOmr();
    const before = bestOf(run.last);
    try {
      const res = await withRetry(() => client.examSubmit(challengeId, { attempt: state.paper.token, answers: state.answers }));
      apply(res);
      state.result = { data: res.result, before };
      persist();
      buildPages();
      syncMarks();
      showStrip();
      showPage(pages.findIndex((p) => p.kind === 'answers'), { scroll: true });
      announce(`채점했어요. ${res.result.total}문항 중 ${res.result.correct}문항을 맞혔어요.`);
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) return toLogin();
      if (error instanceof ApiError && PAPER_CODES.includes(error.code)) showCard('시험지를 받은 지 너무 오래됐거나 정보가 맞지 않아요. 새 시험지를 받아서 다시 풀어 주세요.');
      else if (error instanceof ApiError && error.code === 'attempt_used') {
        showCard('이 시험지는 이미 제출했거나 더 새로운 시험지가 있어요. 점수는 서버에 저장돼 있어요. 새 시험지를 받아서 다시 풀 수 있어요.');
        client.get(challengeId).then(apply, () => {});
      } else setNote(error instanceof ApiError ? error.message : '서버와 연결하지 못했어요. 답은 그대로 남아 있으니 다시 제출해 주세요.');
    } finally {
      run.busy = false;
      paintOmr();
    }
  }

  async function again() {
    try {
      await newPaper({ keepPage: true });
    } catch {}
  }

  /* ───── events ───── */
  stage.addEventListener('click', (event) => {
    const target = event.target instanceof Element ? event.target : null;
    if (!target) return;
    const choice = target.closest('.ex-ch');
    if (choice && wrap.contains(choice)) return pick(Number(choice.dataset.q), Number(choice.dataset.c));
    const tab = target.closest('[data-pl="exam-tab"]');
    if (tab) return showPage(Number(tab.dataset.index));
    if (target.closest('[data-pl="exam-start"]')) {
      state.started = true;
      return showPage(pages.length > 1 ? (done() ? pages.findIndex((p) => p.kind === 'answers') : 1) : 0);
    }
    if (target.closest('[data-pl="prev"]')) return showPage(current - 1);
    if (target.closest('[data-pl="next"]')) {
      if (current === 0) state.started = true;
      return showPage(current + 1);
    }
  });
  stage.addEventListener('keydown', (event) => {
    const row = event.target instanceof Element ? event.target.closest('.ex-ch') : null;
    if (!row || !wrap.contains(row)) return;
    const n = Number(row.dataset.q);
    const c = Number(row.dataset.c);
    if (event.key === ' ' || event.key === 'Enter') {
      event.preventDefault();
      pick(n, c);
    } else if (['ArrowDown', 'ArrowRight', 'ArrowUp', 'ArrowLeft'].includes(event.key) && !done()) {
      event.preventDefault();
      const next = (c + (event.key === 'ArrowDown' || event.key === 'ArrowRight' ? 1 : 4)) % 5;
      if (state.answers[n - 1] !== next) pick(n, next);
      row.closest('.ex-choices')?.querySelector(`.ex-ch[data-c="${next}"]`)?.focus();
    }
  });
  omr.addEventListener('click', (event) => {
    const target = event.target instanceof Element ? event.target : null;
    if (!target) return;
    const bubble = target.closest('[data-pl="omr-bubble"]');
    if (bubble) return pick(Number(bubble.dataset.n), Number(bubble.dataset.c));
    const go = target.closest('[data-pl="omr-go"]');
    if (go) {
      const n = Number(go.dataset.n);
      const index = questionPage.get(n);
      if (index === undefined) return;
      showPage(index);
      const target = pages[index].el.querySelector(`.ex-q[data-n="${n}"]`);
      target?.animate?.([{ background: 'rgba(37,99,235,0.18)' }, { background: 'transparent' }], { duration: 1200 });
      return;
    }
    if (target.closest('[data-pl="exam-submit"]')) return void submit();
    if (target.closest('[data-pl="exam-again"]')) return void again();
  });
  resultStrip.addEventListener('click', (event) => {
    if (event.target instanceof Element && event.target.closest('[data-pl="exam-again"]')) void again();
  });

  const resizeObserver = new ResizeObserver(fitScale);
  resizeObserver.observe(stage);
  window.addEventListener('resize', fitScale);
  // back/forward cache: a restored page would show a paper that no longer matches the server
  const onPageShow = (event) => event.persisted && location.reload();
  window.addEventListener('pageshow', onPageShow);

  /* ───── start ───── */
  buildOmr();
  fitScale();
  paintStatus();
  onStatus(statusOf(snapshot));
  if (!state.paper) {
    wrap.textContent = '시험지를 불러오는 중이에요…';
    try {
      await newPaper();
    } catch {
      // the note says why; the page stays (reload to try again)
    }
  } else {
    buildPages();
    syncMarks();
    if (done()) showStrip();
    const startAt = state.started ? Math.min(pages.length - 1, Math.max(1, state.page)) : 0;
    showPage(done() && !state.started ? 0 : startAt, { scroll: false });
  }
  if (!state.paper) paintOmr();

  const stop = () => {
    stopped.value = true;
    resizeObserver.disconnect();
    window.removeEventListener('resize', fitScale);
    window.removeEventListener('pageshow', onPageShow);
    window.removeEventListener('hl:unauthorized', onUnauthorized);
  };
  return { snapshot, lab, stop, state };
}
