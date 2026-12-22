import { api } from '../assets/js/shared/api-client.js';
import { icon } from '../assets/js/shared/icons.js';
import { $, html, on, raw, render } from '../assets/js/shared/dom.js';
import { formatDate, formatTime, relativeTime } from '../assets/js/shared/format.js';
import { startPolling } from '../assets/js/shared/poll.js';
import { toast } from '../assets/js/shared/ui.js';
import { emptyState, openFormModal, toneOf } from '../portal/kit.js';
import { setText } from './keyed.js';
import { canReset, deletePhrase, emailOf, errorView, formatNumber, formatSeconds, initialOfUser, labelOf, nameOf, phraseMatches, stateView } from './challenge-model.js';
import { NOTE_MAX, NOTE_PAUSE_MS, normalizeNote, prizeOf } from './challenge-prize.js';

const DETAIL_POLL_MS = 8000;
let drawerSeq = 0;

const dateTime = (value) => (value ? `${formatDate(value)} ${formatTime(value)}` : '-');

/** Progress of one challenge for the user (state chip, bar, counts, reset button). */
function progressItem(row, labMap) {
  const state = row.state ?? {};
  const view = stateView(state);
  const total = labMap.get(row.id)?.totals?.actions;
  const done = state.doneActions ?? 0;
  const game = Number.isFinite(state.bestPoints);
  const rerun = Boolean(state.completed) && done > 0 && !state.runFinished;
  const bar = state.completed && !rerun ? 100 : (state.percent ?? 0);
  const title = row.title || labMap.get(row.id)?.title || row.id;
  const parts = [];
  if (game) {
    // best score first; "다시 하는 중" is the run that is going on now
    parts.push(html`<span>최고 ${formatNumber(state.bestPoints ?? 0)}점${total && Number.isFinite(state.bestRounds) ? ` · ${total}문제 중 ${state.bestRounds}문제` : ''}</span>`);
    if (state.completed && state.completedAt) parts.push(html`<span>${formatDate(state.completedAt)} 만점</span>`);
    if (done > 0) parts.push(html`<span>지금 도전 중 · ${done}문제째</span>`);
  } else if (state.completed && !rerun) parts.push(html`<span>${state.completedAt ? `${formatDate(state.completedAt)} 완료` : '완료했어요'}</span>`);
  else if (done > 0) parts.push(html`<span>${rerun ? '다시 하는 중 · ' : ''}${total ? `${total}개 중 ${done}개` : `${done}개`} 마쳤어요</span>`);
  else parts.push(html`<span>아직 시작하지 않았어요</span>`);
  if (Number.isFinite(row.durationSec)) parts.push(html`<span>${formatSeconds(row.durationSec)} 걸렸어요</span>`);
  if (row.misses > 0 || row.hints > 0) parts.push(html`<span>오답 ${row.misses ?? 0} · 힌트 ${row.hints ?? 0}</span>`);
  parts.push(
    game
      ? html`<span class="adm-ch-prog__pts ${state.bestPoints > 0 ? 'is-got' : ''}">${state.bestPoints > 0 ? `최고 ${formatNumber(state.bestPoints)}점` : `만점 ${formatNumber(row.points ?? 0)}점`}</span>`
      : state.completed
        ? html`<span class="adm-ch-prog__pts is-got">+${formatNumber(state.pointsAwarded ?? row.points ?? 0)}점 받음</span>`
        : html`<span class="adm-ch-prog__pts">완주하면 ${formatNumber(row.points ?? 0)}점</span>`,
  );
  return html`<li class="adm-ch-prog" data-cid="${row.id}">
    <div class="adm-ch-prog__top">
      <h4 class="adm-ch-prog__title">${title}</h4>
      <span class="hl-chip ${view.tone === 'outline' ? 'hl-chip--outline' : `hl-chip--${view.tone}`}">${state.completed ? raw(icon('check')) : ''}${view.label}</span>
    </div>
    <div class="hl-progress hl-progress--sm ${state.completed ? 'is-done' : ''}" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${bar}" aria-label="${title} 진행 ${bar}%" style="--value: ${bar}"><div class="hl-progress__bar" style="--value: ${bar}"></div></div>
    <div class="adm-ch-prog__meta">${parts}${row.published === false ? html`<span class="adm-ch-prog__hidden">허브에서 숨김</span>` : ''}</div>
    <div class="adm-ch-prog__acts"><button class="hl-btn hl-btn--secondary hl-btn--sm" type="button" data-act="reset" data-cid="${row.id}" ${canReset(row) ? '' : raw('disabled title="초기화할 진행이 없어요"')}>진행 초기화</button></div>
  </li>`;
}

/**
 * Side drawer with one user's challenge progress; reset a challenge (optionally revoking the points) or delete the user.
 * `user` is the list row (shown instantly), the detail is fetched and kept fresh while the drawer is open.
 * The prize hand-out (checkbox + memo) sits on top and goes through the shared `prizes` store of the list, so both always show the same values.
 * Returns { destroy, close, refreshPrize, adoptPrize }. Callbacks: onChanged(detail), onDeleted(user), onClosed().
 */
export function openUserDrawer({ user, labMap, opener = null, prizes, onChanged, onDeleted, onClosed }) {
  const id = `chDrawer${++drawerSeq}`;
  const name = nameOf(user);
  const mail = emailOf(user);
  const overlay = document.createElement('div');
  overlay.className = 'adm-ch-drawer';
  overlay.innerHTML = `
    <div class="adm-ch-drawer__scrim" data-scrim></div>
    <aside class="adm-ch-drawer__panel" role="dialog" aria-modal="true" aria-labelledby="${id}-title" tabindex="-1">
      <header class="adm-ch-drawer__head">
        <div class="adm-ch-who adm-ch-who--lg">
          <span class="hl-avatar hl-avatar--lg kit-avatar kit-t${toneOf(name ?? mail ?? user.id)}" aria-hidden="true"></span>
          <span class="adm-ch-who__text"><h2 class="adm-ch-nick" id="${id}-title"></h2><span class="adm-ch-mail"></span></span>
        </div>
        <button class="hl-btn hl-btn--ghost hl-btn--icon" type="button" data-close aria-label="닫기">${icon('x')}</button>
      </header>
      <div class="adm-ch-drawer__body" data-f="body" aria-busy="true">
        <section class="adm-prize" aria-labelledby="${id}-prize">
          <div class="adm-prize__head">
            <h3 id="${id}-prize">상품 수령</h3>
            <span class="adm-prize__state" data-f="pState" aria-hidden="true"></span>
          </div>
          <label class="adm-ch-check adm-prize__check">
            <input class="adm-ch-check__box" type="checkbox" data-f="pBox" />
            <span class="adm-ch-check__text"><b>상품 수령 완료</b><small data-f="pAt"></small></span>
          </label>
          <div class="hl-field">
            <label class="hl-label" for="${id}-note">메모</label>
            <textarea class="hl-textarea adm-prize__note" id="${id}-note" data-f="pNote" rows="3" maxlength="${NOTE_MAX}" placeholder="예: 팀원 대리 수령, 현장에서 직접 받음"></textarea>
            <div class="adm-prize__foot">
              <span class="hl-hint adm-prize__count" data-f="pCount"></span>
              <span class="hl-hint adm-prize__hint" data-f="pHint"></span>
              <button class="hl-btn hl-btn--secondary hl-btn--sm" type="button" data-act="prize-save" data-f="pSave">저장</button>
            </div>
          </div>
          <p class="adm-prize__error" role="alert" data-f="pError" hidden><span data-f="pErrorText"></span><button class="hl-btn hl-btn--danger hl-btn--sm" type="button" data-act="prize-retry">다시 시도</button></p>
        </section>
        <div class="adm-ch-detail" data-f="detail">
          <div class="adm-ch-skel" aria-hidden="true"><span class="hl-skeleton adm-skel-row"></span><span class="hl-skeleton adm-skel-row"></span><span class="hl-skeleton adm-skel-row"></span></div>
        </div>
      </div>
      <footer class="adm-ch-drawer__foot">
        <p>사용자를 삭제하면 모든 기록이 지워져요.</p>
        <button class="hl-btn hl-btn--danger" type="button" data-act="delete">${icon('trash')}사용자 삭제</button>
      </footer>
    </aside>`;
  const panel = $('.adm-ch-drawer__panel', overlay);
  $('.hl-avatar', overlay).textContent = initialOfUser(user);
  const nickEl = $('.adm-ch-nick', overlay);
  nickEl.textContent = name ?? '닉네임 없음';
  nickEl.classList.toggle('is-empty', !name);
  const mailEl = $('.adm-ch-mail', overlay);
  mailEl.textContent = mail ?? '이메일 없음';
  mailEl.classList.toggle('is-empty', !mail);
  const body = $('[data-f="body"]', overlay);
  const detailEl = $('[data-f="detail"]', overlay);
  const pBox = $('[data-f="pBox"]', overlay);
  const pNote = $('[data-f="pNote"]', overlay);

  let detail = null;
  let sig = '';
  let version = 0;
  let poller = null;
  let closed = false;
  let known = prizeOf(user); // the prize as the server last told (row, then detail); the store overlays what is not saved yet
  let baseline = known.note; // the memo as last shown from the server: text that differs from it is the instructor's own edit
  let noteTimer = null;
  let discarded = false; // the user was deleted: nothing left to save
  const inertNodes = [];
  pNote.value = known.note;

  /* ───────── prize hand-out ───────── */

  function paintPrize() {
    const view = prizes.view(user.id, known);
    if (pBox.checked !== view.received) pBox.checked = view.received;
    const typed = normalizeNote(pNote.value);
    const edited = typed !== baseline;
    // another admin's change (poll) is shown only while the instructor is not typing, so the caret never jumps
    if (!edited && document.activeElement !== pNote && view.note !== baseline) {
      pNote.value = view.note;
      baseline = view.note;
    } else if (typed === view.note) {
      baseline = view.note;
    }
    const unsaved = normalizeNote(pNote.value) !== view.note;
    setText($('[data-f="pCount"]', overlay), `${[...pNote.value].length}/${NOTE_MAX}`);
    setText($('[data-f="pAt"]', overlay), view.received ? (view.receivedAt ? `${dateTime(view.receivedAt)}에 받았어요` : '받은 시각을 저장하는 중이에요') : '아직 받지 않았어요');
    const state = $('[data-f="pState"]', overlay);
    const label = view.status === 'error' ? '저장 안 됨' : view.status === 'saving' ? '저장 중…' : view.status === 'saved' ? '저장됨' : unsaved ? '저장 전' : '';
    setText(state, label);
    state.dataset.state = view.status === 'idle' && unsaved ? 'unsaved' : view.status;
    setText($('[data-f="pHint"]', overlay), unsaved && view.status !== 'error' ? '입력을 멈추면 자동으로 저장돼요' : '');
    const fail = $('[data-f="pError"]', overlay);
    fail.hidden = view.status !== 'error';
    setText($('[data-f="pErrorText"]', overlay), view.status === 'error' ? `${view.error} 입력한 내용은 그대로 남아 있어요.` : '');
    $('[data-f="pSave"]', overlay).setAttribute('aria-disabled', String(!(unsaved || view.status === 'error')));
  }

  /** Saves the memo now (focus left, pause in typing, 저장 button, drawer closing). Nothing is sent when the text did not change. */
  function commitNote() {
    clearTimeout(noteTimer);
    noteTimer = null;
    if (discarded) return;
    const view = prizes.view(user.id, known);
    const typed = normalizeNote(pNote.value);
    if (typed === view.note) {
      if (view.status === 'error') prizes.retry(user.id);
      return;
    }
    prizes.set(user.id, 'note', typed, known);
  }

  pBox.addEventListener('change', () => prizes.set(user.id, 'received', pBox.checked, known));
  pNote.addEventListener('input', () => {
    paintPrize();
    clearTimeout(noteTimer);
    noteTimer = setTimeout(commitNote, NOTE_PAUSE_MS);
  });
  pNote.addEventListener('blur', () => {
    if (!closed) commitNote();
  });

  const sync = (next, startedAt) => {
    detail = next;
    const u = next.user ?? {};
    const nameNow = nameOf(u);
    const mailNow = emailOf(u);
    nickEl.textContent = nameNow ?? '닉네임 없음';
    nickEl.classList.toggle('is-empty', !nameNow);
    mailEl.textContent = mailNow ?? '이메일 없음';
    mailEl.classList.toggle('is-empty', !mailNow);
    // a response that was requested before a prize save was confirmed still shows the older value
    if (next.prize && !prizes.pending(user.id) && (startedAt === undefined || prizes.touchedAt(user.id) < startedAt)) known = prizeOf(next);
    paintPrize();
    paintBody();
  };

  function paintBody() {
    const next = JSON.stringify([detail.points, detail.challenges, detail.user]);
    const lastSeen = detail.user?.lastSeenAt;
    const meta = $('[data-f="meta"]', detailEl);
    if (meta && next === sig) {
      meta.textContent = metaText();
      return;
    }
    sig = next;
    const focusedCid = document.activeElement?.closest?.('[data-cid]')?.dataset.cid;
    const rows = detail.challenges ?? [];
    const completed = rows.filter((c) => c.state?.completed).length;
    render(
      detailEl,
      html`<div class="adm-ch-sum">
          <div class="adm-ch-sum__chips">
            <span class="hl-chip hl-chip--blue hl-chip--lg">${formatNumber(detail.points?.total ?? 0)}점</span>
            <span class="hl-chip hl-chip--green hl-chip--lg">${raw(icon('check'))}완료 ${completed}개</span>
          </div>
          <p class="adm-ch-meta" data-f="meta">${metaText(lastSeen)}</p>
        </div>
        <section class="adm-ch-progwrap" aria-labelledby="${id}-prog">
          <h3 id="${id}-prog">챌린지별 진행</h3>
          ${rows.length ? html`<ul class="adm-ch-progs">${rows.map((row) => progressItem(row, labMap))}</ul>` : html`<p class="adm-ch-sub">공개된 챌린지가 아직 없어요.</p>`}
        </section>`,
    );
    body.setAttribute('aria-busy', 'false');
    if (focusedCid) {
      const target = $(`[data-cid="${CSS.escape(focusedCid)}"] [data-act="reset"]`, detailEl);
      (target && !target.disabled ? target : panel).focus({ preventScroll: true });
    }
  }

  function metaText(lastSeen = detail?.user?.lastSeenAt) {
    const joined = detail?.user?.createdAt ?? user.createdAt;
    return `가입 ${joined ? formatDate(joined) : '-'} · 마지막 활동 ${lastSeen ? relativeTime(lastSeen) : '-'}`;
  }

  function showError(error) {
    const v = errorView(error);
    const gone = error.status === 404;
    render(
      detailEl,
      emptyState({
        iconName: 'alert',
        title: gone ? '사용자를 찾을 수 없어요' : v.title,
        text: gone ? '이미 삭제됐을 수 있어요. 목록은 곧 새로 고쳐져요.' : v.text,
        action: gone ? '' : html`<button class="hl-btn hl-btn--primary" type="button" data-act="retry">다시 시도</button>`,
      }),
    );
    body.setAttribute('aria-busy', 'false');
    sig = '';
    if (gone) poller?.stop();
  }

  async function fetchDetail() {
    const started = version;
    const startedAt = Date.now();
    const res = await api.admin.getUser(user.id);
    if (closed || started !== version) return;
    sync(res, startedAt);
  }

  /* ───────── lifecycle ───────── */

  function setInert(on_) {
    if (on_) {
      for (const node of [document.querySelector('.hl-topbar'), document.querySelector('main')]) {
        if (node && !node.inert) {
          node.inert = true;
          inertNodes.push(node);
        }
      }
    } else {
      for (const node of inertNodes.splice(0)) node.inert = false;
    }
  }

  function close({ restore = true } = {}) {
    if (closed) return;
    commitNote(); // an unsaved memo is sent now; the store keeps saving (and reports a failure) after the drawer is gone
    closed = true;
    poller?.stop();
    overlay.removeEventListener('keydown', onKey);
    overlay.remove();
    document.documentElement.classList.remove('adm-ch-lock');
    setInert(false);
    // a form dialog that is still open (session expired, mode switched) would outlive the view: dismiss it once its own request settled
    if (document.querySelector('.hl-modal')) setTimeout(() => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })), 0);
    if (restore) {
      const target = opener?.isConnected ? opener : document.querySelector('#chSearch');
      target?.focus?.({ preventScroll: true });
    }
    onClosed?.();
  }

  function onKey(event) {
    if (document.querySelector('.hl-modal')) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      close();
    } else if (event.key === 'Tab') {
      const items = [...panel.querySelectorAll('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])')].filter((n) => !n.disabled && n.offsetParent !== null);
      if (!items.length) return;
      const first = items[0];
      const last = items[items.length - 1];
      if (event.shiftKey && (document.activeElement === first || document.activeElement === panel)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }
  }

  /* ───────── actions ───────── */

  async function resetChallenge(row) {
    const title = row.title || labMap.get(row.id)?.title || row.id;
    const got = Number(row.state?.pointsAwarded) || 0;
    const hasPoints = Boolean(row.state?.completed) || got > 0;
    const result = await openFormModal({
      title: `'${title}' 진행을 초기화할까요?`,
      description: '지금 하고 있던 진행도와 오답·힌트 기록이 0으로 돌아가요. 이미 받은 포인트와 완료 표시는 그대로 남아요.',
      fields: hasPoints
        ? html`<label class="adm-ch-check"><input class="adm-ch-check__box" type="checkbox" name="revokePoints" /><span class="adm-ch-check__text"><b>받은 포인트도 회수해요</b><small>체크하면 이 챌린지로 받은 ${formatNumber(got || row.points || 0)}점이 사라지고 완료 표시도 풀려요. 다시 끝까지 하면 포인트를 다시 받을 수 있어요.</small></span></label>`
        : html``,
      submitLabel: '초기화',
      danger: true,
      onSubmit: async (form) => {
        const revoke = form.get('revokePoints') === 'on';
        return { revoke, detail: await api.admin.resetUserChallenge(user.id, row.id, { revokePoints: revoke }) };
      },
    });
    if (!result || closed) return;
    version += 1;
    sync(result.detail);
    onChanged?.(result.detail);
    toast(result.revoke && hasPoints ? `진행을 초기화하고 ${formatNumber(got || row.points || 0)}점을 회수했어요` : '진행을 초기화했어요. 받은 포인트는 그대로예요.', { tone: 'success' });
  }

  async function deleteUser() {
    const who = { email: detail?.user?.email ?? user.email, nickname: detail?.user?.nickname ?? user.nickname };
    const phrase = deletePhrase(who);
    const pending = openFormModal({
      title: `${labelOf(who)}님을 삭제할까요?`,
      description: '닉네임, 챌린지 진행도, 받은 포인트가 모두 지워져요. 되돌릴 수 없어요. 같은 이메일로 다시 로그인하면 빈 새 계정으로 시작해요.',
      fields: html`<div class="hl-field">
        <label class="hl-label" for="${id}-confirm">확인을 위해 아래 내용을 똑같이 입력해 주세요</label>
        <div class="adm-ch-phrase">${phrase}</div>
        <input class="hl-input" id="${id}-confirm" name="confirm" type="text" autocomplete="off" autocapitalize="off" spellcheck="false" data-autofocus />
      </div>`,
      submitLabel: '삭제',
      danger: true,
      onSubmit: async (form) => {
        if (!phraseMatches(form.get('confirm'), phrase)) throw new Error('입력한 내용이 달라요. 그대로 입력해 주세요.');
        await api.admin.removeUser(user.id);
        return true;
      },
    });
    const dialogs = document.querySelectorAll('.kit-modal');
    const dialog = dialogs[dialogs.length - 1];
    const submit = dialog?.querySelector('[type="submit"]');
    const input = dialog?.querySelector('[name="confirm"]');
    if (submit && input) {
      submit.disabled = true;
      input.addEventListener('input', () => {
        submit.disabled = !phraseMatches(input.value, phrase);
      });
    }
    if ((await pending) !== true) return;
    toast(`${labelOf(who)}님의 계정을 삭제했어요`, { tone: 'success' });
    discarded = true;
    close({ restore: false });
    onDeleted?.(user);
    document.querySelector('#chSearch')?.focus({ preventScroll: true });
  }

  overlay.addEventListener('keydown', onKey);
  on(overlay, 'click', '[data-close]', () => close());
  on(overlay, 'click', '[data-scrim]', () => close());
  on(overlay, 'click', '[data-act="reset"]', (event, button) => {
    const row = detail?.challenges?.find((c) => c.id === button.dataset.cid);
    if (row && !button.disabled) resetChallenge(row);
  });
  on(overlay, 'click', '[data-act="delete"]', () => deleteUser());
  on(overlay, 'click', '[data-act="prize-save"]', (event, button) => {
    if (button.getAttribute('aria-disabled') !== 'true') commitNote();
  });
  on(overlay, 'click', '[data-act="prize-retry"]', () => prizes.retry(user.id));
  on(overlay, 'click', '[data-act="retry"]', () => {
    render(detailEl, html`<div class="adm-ch-skel" aria-hidden="true"><span class="hl-skeleton adm-skel-row"></span><span class="hl-skeleton adm-skel-row"></span></div>`);
    body.setAttribute('aria-busy', 'true');
    poller?.trigger();
  });

  document.body.append(overlay);
  document.documentElement.classList.add('adm-ch-lock');
  setInert(true);
  paintPrize();
  panel.focus();

  poller = startPolling(fetchDetail, {
    interval: DETAIL_POLL_MS,
    maxInterval: 30000,
    onError: (error) => {
      if (closed || error.status === 401) return;
      if (error.code === 'accounts_disabled') return close({ restore: false });
      if (!detail || error.status === 404) showError(error);
    },
  });

  return {
    destroy: () => close({ restore: false }),
    close,
    /** The shared store changed this user's prize (a save started, finished or failed). */
    refreshPrize: (userId) => {
      if (!closed && userId === user.id) paintPrize();
    },
    /** The server confirmed a save of this user. */
    adoptPrize: (userId, prize) => {
      if (closed || userId !== user.id) return;
      known = prizeOf(prize);
      paintPrize();
    },
  };
}
