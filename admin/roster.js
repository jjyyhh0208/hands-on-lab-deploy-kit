import { icon } from '../assets/js/shared/icons.js';
import { $, $$, html, on, raw, render } from '../assets/js/shared/dom.js';
import { DEFAULT_SORT, FILTERS, SORTS, STATUS, filterCounts, isHandUp, isOnline, isStuck, matchesFilter, matchesQuery, relativeSeen, sortRoster, stuckReason, waitedLabel } from './model.js';
import { initialOf, toneOf } from '../portal/kit.js';

const SEARCH_ICON = '<svg class="hl-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>';
const DEFAULT_DIR = { name: 'asc', progress: 'desc', status: 'asc' };

const ROW_HTML = `
  <div class="adm-cell adm-who" role="cell">
    <span class="hl-avatar kit-avatar"><span data-f="initial"></span><i class="kit-presence" data-f="presence"></i></span>
    <div class="adm-who__text"><strong class="adm-nick" data-f="nick"></strong><span class="adm-sub" data-f="seen"></span></div>
  </div>
  <div class="adm-cell adm-prog" role="cell">
    <div class="adm-prog__where"><span data-f="section"></span><span class="adm-sub" data-f="step"></span></div>
    <div class="adm-prog__bar"><div class="hl-progress hl-progress--sm" data-f="bar" role="progressbar" aria-valuemin="0" aria-valuemax="100"><div class="hl-progress__bar"></div></div><span class="adm-prog__pct" data-f="pct"></span></div>
  </div>
  <div class="adm-cell adm-stat" role="cell"><span class="hl-chip" data-f="status"></span><span class="hl-chip hl-chip--red kit-tip" data-f="stuck" role="img" tabindex="0" hidden>도움 필요</span></div>
  <div class="adm-cell adm-secs" role="cell" data-f="secs"></div>
  <div class="adm-cell adm-acts" role="cell">
    <button type="button" class="hl-btn hl-btn--ghost hl-btn--icon hl-btn--sm" data-act="reset">${icon('refresh')}</button>
    <button type="button" class="hl-btn hl-btn--ghost hl-btn--icon hl-btn--sm" data-act="remove">${icon('trash')}</button>
  </div>
  <div class="adm-handline" role="cell" data-f="handline" hidden>
    <span class="hl-chip hl-chip--amber adm-handline__chip">${icon('hand')}손 들었어요</span>
    <span class="adm-handline__where" data-f="handwhere"></span>
    <span class="adm-handline__time hl-nums" data-f="handtime"></span>
    <button type="button" class="hl-btn hl-btn--primary hl-btn--sm adm-handline__btn" data-act="resolve">${icon('check')}해결</button>
  </div>`;

/**
 * Live roster: keyed DOM (rows are reused, never re-created per poll) so hover/focus survive and
 * changed rows can flash. host is filled once; call update({ cls, roster, serverTime, stepTitles }) per poll.
 */
export function createRoster({ host, onReset, onRemove, onResolve, onOpenEnrollment, onFilter }) {
  const state = { filter: 'all', query: '', sort: { ...DEFAULT_SORT }, ctx: null, ready: false };
  const rows = new Map();

  render(
    host,
    html`<div class="adm-roster__head"><h2>수강생<small data-f="count"></small></h2></div>
      <div class="adm-toolbar">
        <div class="adm-search">
          ${raw(SEARCH_ICON)}
          <input class="hl-input" type="search" data-f="query" placeholder="닉네임으로 찾기" aria-label="닉네임 검색" autocomplete="off" />
          <button type="button" class="adm-search__clear" data-act="clear-query" aria-label="검색어 지우기" hidden>${raw(icon('x'))}</button>
        </div>
        <select class="hl-select adm-sort" data-f="sort" aria-label="정렬">${SORTS.map((s) => html`<option value="${s.id}">${s.label}</option>`)}</select>
      </div>
      <div class="adm-filters" role="group" aria-label="상태로 걸러보기">${FILTERS.map(
        (f) => html`<button type="button" class="adm-filter" data-filter="${f.id}" aria-pressed="${String(f.id === 'all')}">${f.label}<b data-f="n-${f.id}">0</b></button>`,
      )}</div>
      <div class="adm-table" role="table" aria-label="수강생 진도">
        <div class="adm-head-row" role="row">
          <div role="columnheader" aria-sort="none"><button type="button" class="adm-sort-btn" data-sortkey="name">수강생</button></div>
          <div role="columnheader" aria-sort="none"><button type="button" class="adm-sort-btn" data-sortkey="progress">현재 위치 · 진도</button></div>
          <div role="columnheader" aria-sort="none"><button type="button" class="adm-sort-btn" data-sortkey="status">상태</button></div>
          <div role="columnheader">완료 섹션</div>
          <div role="columnheader"><span class="hl-sr-only">관리</span></div>
        </div>
        <div class="adm-rows" role="rowgroup" aria-live="off">${[0, 1, 2, 3].map(() => html`<span class="hl-skeleton adm-skel-row" data-skel></span>`)}</div>
        <div data-f="empty"></div>
      </div>`,
  );

  const q = (sel) => $(sel, host);
  const rowsEl = q('.adm-rows');
  const queryEl = q('[data-f="query"]');
  const sortEl = q('[data-f="sort"]');

  function buildRow(p) {
    const row = document.createElement('div');
    row.className = 'adm-row';
    row.setAttribute('role', 'row');
    row.dataset.id = p.id;
    row.innerHTML = ROW_HTML;
    row.f = Object.fromEntries($$('[data-f]', row).map((n) => [n.dataset.f, n]));
    row.f.resetBtn = $('[data-act="reset"]', row);
    row.f.removeBtn = $('[data-act="remove"]', row);
    row.f.resolveBtn = $('[data-act="resolve"]', row);
    row.f.avatar = $('.kit-avatar', row);
    return row;
  }

  function updateRow(row, p, ctx) {
    const f = row.f;
    const online = isOnline(p, ctx.serverTime);
    const stuck = isStuck(p);
    const meta = STATUS[p.status] ?? STATUS.not_started;
    const sections = ctx.cls.sections ?? [];
    const secIndex = sections.findIndex((s) => s.id === p.cursor?.sectionId);

    f.nick.textContent = p.nickname;
    f.initial.textContent = initialOf(p.nickname);
    f.avatar.className = `hl-avatar kit-avatar kit-t${toneOf(p.nickname)}`;
    f.presence.classList.toggle('is-online', online);
    f.seen.textContent = online ? '접속 중' : `${relativeSeen(p, ctx.serverTime)} 접속`;
    f.seen.title = online ? '10초 안에 접속한 기록이 있어요' : '10초 넘게 접속 기록이 없어요';
    row.classList.toggle('is-offline', !online);
    row.classList.toggle('is-stuck', stuck);
    row.setAttribute('aria-label', `${p.nickname}, ${meta.label}, 진도 ${p.progress.percent}퍼센트, ${online ? '접속 중' : '오프라인'}${isHandUp(p) ? ', 손 들었어요' : ''}`);

    if (p.cursor) {
      f.section.textContent = `${secIndex + 1}. ${sections[secIndex]?.title ?? p.cursor.sectionId}`;
      f.step.textContent = p.status === 'waiting_gate' ? '강사가 열어 주길 기다려요' : (ctx.stepTitles.get(p.cursor.stepId) ?? p.cursor.stepId);
    } else {
      f.section.textContent = '모든 섹션 완료';
      f.step.textContent = '수고했어요';
    }
    f.bar.style.setProperty('--value', p.progress.percent);
    f.bar.setAttribute('aria-valuenow', p.progress.percent);
    f.bar.setAttribute('aria-label', `${p.nickname} 진도`);
    f.pct.textContent = `${p.progress.doneActions}/${p.progress.totalActions} · ${p.progress.percent}%`;

    f.status.className = `hl-chip ${meta.tone ? `hl-chip--${meta.tone}` : ''}`;
    f.status.textContent = meta.label;
    f.stuck.hidden = !stuck;
    if (stuck) {
      const reason = stuckReason(p);
      f.stuck.dataset.tip = reason;
      f.stuck.setAttribute('aria-label', `도움 필요. ${reason}`);
    }

    const hand = isHandUp(p);
    row.classList.toggle('is-hand', hand);
    f.handline.hidden = !hand;
    if (hand) {
      const secId = p.help.sectionId ?? p.cursor?.sectionId;
      const stepId = p.help.stepId ?? p.cursor?.stepId;
      const si = sections.findIndex((s) => s.id === secId);
      const where = secId ? `${si + 1}. ${sections[si]?.title ?? secId}${stepId ? ` · ${ctx.stepTitles.get(stepId) ?? stepId}` : ''}` : '모든 실습을 마친 뒤';
      f.handwhere.textContent = where;
      f.handwhere.title = `손을 든 곳: ${where}`;
      f.handtime.textContent = waitedLabel(p, ctx.serverTime);
      const busy = Boolean(ctx.resolving?.has(p.id));
      f.resolveBtn.disabled = busy;
      f.resolveBtn.toggleAttribute('aria-busy', busy);
      f.resolveBtn.setAttribute('aria-label', `${p.nickname}님의 도움 요청을 해결로 표시`);
    }

    if (f.secs.children.length !== sections.length) {
      f.secs.replaceChildren(...sections.map((_, i) => Object.assign(document.createElement('span'), { className: 'adm-sec-pill', textContent: String(i + 1) })));
    }
    sections.forEach((s, i) => {
      const done = Boolean(p.progress.sections?.[s.id]?.completed);
      const pill = f.secs.children[i];
      pill.classList.toggle('is-done', done);
      pill.title = `${i + 1}. ${s.title} — ${done ? '완료' : '아직'}`;
    });

    f.resetBtn.setAttribute('aria-label', `${p.nickname}님 진도 초기화`);
    f.resetBtn.title = '진도 초기화';
    f.removeBtn.setAttribute('aria-label', `${p.nickname}님 내보내기`);
    f.removeBtn.title = '내보내기';

    const sig = [p.status, p.progress.doneActions, p.metrics.misses, p.metrics.hints, p.cursor?.stepId ?? '', ...(isHandUp(p) ? [p.help.since] : [])].join('|');
    if (row.dataset.sig && row.dataset.sig !== sig) {
      row.classList.remove('is-flash');
      void row.offsetWidth;
      row.classList.add('is-flash');
    }
    row.dataset.sig = sig;
  }

  function renderEmpty(visibleCount) {
    const { roster, cls } = state.ctx;
    const slot = q('[data-f="empty"]');
    if (visibleCount) return render(slot, '');
    if (!roster.length) {
      const text = cls.archived ? '종료된 클래스예요. 기록은 그대로 남아 있어요.' : cls.enrollmentOpen ? '위의 초대 링크를 수강생에게 공유해 주세요. 들어오면 바로 여기에 나타나요.' : "'참여 받기'를 켜면 수강생이 들어올 수 있어요.";
      return render(
        slot,
        html`<div class="adm-empty-inline"><div class="kit-art">${raw(icon('users'))}</div><h3>아직 아무도 들어오지 않았어요</h3><p>${text}</p>${!cls.archived && !cls.enrollmentOpen ? html`<button class="hl-btn hl-btn--primary" type="button" data-act="open-enrollment">참여 열기</button>` : ''}</div>`,
      );
    }
    render(slot, html`<div class="adm-empty-inline"><div class="kit-art">${raw(SEARCH_ICON)}</div><h3>조건에 맞는 수강생이 없어요</h3><p>검색어나 필터를 바꿔 보세요.</p><button class="hl-btn hl-btn--secondary" type="button" data-act="clear-filters">필터 초기화</button></div>`);
  }

  function syncControls() {
    $$('[data-filter]', host).forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.filter === state.filter)));
    q('[data-act="clear-query"]').hidden = !state.query;
    sortEl.value = `${state.sort.key}:${state.sort.dir}`;
    if (sortEl.value !== `${state.sort.key}:${state.sort.dir}`) sortEl.selectedIndex = -1;
    $$('.adm-sort-btn', host).forEach((b) => {
      const active = b.dataset.sortkey === state.sort.key;
      if (active) b.dataset.dir = state.sort.dir;
      else delete b.dataset.dir;
      b.parentElement.setAttribute('aria-sort', active ? (state.sort.dir === 'asc' ? 'ascending' : 'descending') : 'none');
    });
  }

  function paint() {
    if (!state.ctx) return;
    const ctx = state.ctx;
    const counts = filterCounts(ctx.roster, ctx.serverTime);
    for (const f of FILTERS) q(`[data-f="n-${f.id}"]`).textContent = String(counts[f.id]);

    const visible = sortRoster(
      ctx.roster.filter((p) => matchesFilter(p, state.filter, ctx.serverTime) && matchesQuery(p, state.query)),
      state.sort,
    );
    q('[data-f="count"]').textContent = visible.length === ctx.roster.length ? ` ${ctx.roster.length}명` : ` ${visible.length}/${ctx.roster.length}명`;
    $$('[data-skel]', host).forEach((n) => n.remove());

    const present = new Set(ctx.roster.map((p) => p.id));
    for (const [id, row] of rows) {
      if (!present.has(id)) {
        row.remove();
        rows.delete(id);
      }
    }
    for (const p of visible) {
      let row = rows.get(p.id);
      if (!row) {
        row = buildRow(p);
        rows.set(p.id, row);
        if (state.ready) row.classList.add('is-new');
      }
      updateRow(row, p, ctx);
    }

    const same = rowsEl.children.length === visible.length && visible.every((p, i) => rowsEl.children[i] === rows.get(p.id));
    if (!same) {
      const active = document.activeElement;
      const restore = active && rowsEl.contains(active) ? { id: active.closest('.adm-row')?.dataset.id, act: active.dataset.act } : null;
      rowsEl.replaceChildren(...visible.map((p) => rows.get(p.id)));
      if (restore?.id) $(`.adm-row[data-id="${CSS.escape(restore.id)}"] [data-act="${restore.act}"]`, rowsEl)?.focus();
    }
    renderEmpty(visible.length);
    syncControls();
    state.ready = true;
  }

  function setFilter(id) {
    state.filter = FILTERS.some((f) => f.id === id) ? id : 'all';
    onFilter?.(state.filter);
    paint();
  }

  const offs = [
    on(host, 'click', '[data-filter]', (_e, b) => setFilter(state.filter === b.dataset.filter ? 'all' : b.dataset.filter)),
    on(host, 'click', '[data-sortkey]', (_e, b) => {
      const key = b.dataset.sortkey;
      state.sort = state.sort.key === key ? { key, dir: state.sort.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: DEFAULT_DIR[key] };
      paint();
    }),
    on(host, 'click', '[data-act="clear-query"]', () => {
      state.query = '';
      queryEl.value = '';
      paint();
      queryEl.focus();
    }),
    on(host, 'click', '[data-act="clear-filters"]', () => {
      state.query = '';
      queryEl.value = '';
      state.sort = { ...DEFAULT_SORT };
      setFilter('all');
    }),
    on(host, 'click', '[data-act="open-enrollment"]', () => onOpenEnrollment?.()),
    on(host, 'click', '.adm-row [data-act]', (_e, b) => {
      const p = state.ctx?.roster.find((x) => x.id === b.closest('.adm-row').dataset.id);
      if (!p) return;
      if (b.dataset.act === 'reset') onReset?.(p);
      else if (b.dataset.act === 'remove') onRemove?.(p);
      else if (b.dataset.act === 'resolve') onResolve?.(p);
    }),
  ];
  queryEl.addEventListener('input', () => {
    state.query = queryEl.value;
    paint();
  });
  sortEl.addEventListener('change', () => {
    const next = SORTS.find((s) => s.id === sortEl.value);
    if (next) state.sort = { key: next.key, dir: next.dir };
    paint();
  });

  return {
    update(ctx) {
      state.ctx = ctx;
      paint();
    },
    setFilter,
    get filter() {
      return state.filter;
    },
    destroy: () => offs.forEach((off) => off()),
  };
}
