import { api } from '../assets/js/shared/api-client.js';
import { loadCollapsed, saveCollapsed } from '../assets/js/shared/challenge-categories.js';
import { classModeOn } from '../assets/js/shared/features.js';
import { icon } from '../assets/js/shared/icons.js';
import { $, html, on, raw, render } from '../assets/js/shared/dom.js';
import { pageLinks } from '../assets/js/shared/registry.js';
import { formatDate, formatTime, relativeTime } from '../assets/js/shared/format.js';
import { startPolling } from '../assets/js/shared/poll.js';
import { copyText, toast } from '../assets/js/shared/ui.js';
import { banner, emptyState, toneOf } from '../portal/kit.js';
import { q as part, reconcile, setText } from './keyed.js';
import {
  PAGE_SIZE,
  QUERY_MAX,
  SEARCH_DEBOUNCE_MS,
  SORTS,
  STATS_POLL_MS,
  USERS_POLL_MS,
  appendPage,
  debounce,
  distributionRows,
  emailOf,
  errorView as errorViewOf,
  formatNumber,
  formatSeconds,
  initialOfUser,
  labelOf,
  mergeFirstPage,
  nameOf,
  rateOf,
  rowSignature,
  sectionsOf,
  summarize,
} from './challenge-model.js';
import { openUserDrawer } from './challenge-user.js';
import { PRIZE_FILTERS, createPrizeStore, keepNewerPrizes, keepPinned, prizeFilterLabel, prizeOf, prizeSignature, receivedClock } from './challenge-prize.js';

const MAX_CHIPS = 3;
const COLLAPSED_KEY = 'hl.adm.ch.collapsed';
const errorView = (error) => errorViewOf(error, { classMode: classModeOn() });
const TILES = [
  { id: 'users', label: '가입한 사용자', unit: '명', pick: (t) => t.users },
  { id: 'active', label: '최근 7일 활동', unit: '명', pick: (t) => t.active },
  { id: 'completions', label: '챌린지 완주', unit: '회', pick: (t) => t.completions },
  { id: 'points', label: '지급한 포인트', unit: '점', pick: (t) => t.points },
];
const SKELETON_ROWS = [0, 1, 2, 3, 4, 5, 6, 7]; // fills the fixed-height list box; the box clips the rest

/**
 * Challenge mode of the instructor page: statistics, points distribution and the user list.
 * setMode(mode) switches back to class mode (used by the "accounts off" screen).
 */
export function mountChallengeAdmin({ root, labMap, setMode }) {
  const s = {
    stats: null,
    statsErr: null,
    statsFail: 0,
    users: [],
    matched: 0,
    nextCursor: null,
    usersLoaded: false,
    usersLoading: false,
    usersErr: null,
    usersFail: 0,
    moreBusy: false,
    q: '',
    sort: 'lastSeenAt',
    prizeFilter: '', // '' | 'received' | 'pending' (the prize chips)
    prizeCounts: null, // { received, pending } of the current search, from the server
    prizeSettledAt: 0, // last time a local prize save was confirmed: an older list response must not reset the counts
    pinned: new Set(), // rows changed here while a prize filter is on: kept in place until the filter/search/sort changes
    ghosts: new Set(), // pinned rows the server no longer returns for the filter
    gen: 0,
    lastOk: 0,
    conn: 'live',
    off: false,
    publishUnsupported: false,
    collapsed: loadCollapsed(COLLAPSED_KEY), // category ids the instructor folded (kept in this browser)
    patchedAt: 0,
    bannerSig: '',
    liveSig: '',
  };
  const publishing = new Set();
  const hubUrl = pageLinks.hub();
  let statsPoller = null;
  let usersPoller = null;
  let liveTimer = null;
  let drawer = null;
  let destroyed = false;
  const offs = [];

  const titleOf = (id) => labMap.get(id)?.title ?? s.stats?.challenges?.find((c) => c.id === id)?.title ?? id;

  render(
    root,
    html`<div class="adm-stack adm-ch">
      <header class="adm-ch-head">
        <div class="adm-ch-head__copy">
          <span class="kit-eyebrow">챌린지</span>
          <h1 class="kit-title">챌린지 현황</h1>
          <p class="kit-lead">사용자가 얼마나 도전하고 있는지 한눈에 볼 수 있어요.</p>
        </div>
        <span class="kit-live" data-f="live" data-state="retry">
          <span class="kit-live__dot"></span>
          <span data-f="liveText" aria-hidden="true">불러오는 중…</span>
          <span class="adm-sr" role="status" data-f="liveSr">불러오는 중</span>
        </span>
      </header>

      <div class="hl-stack hl-gap-3" data-f="banners"></div>
      <div data-f="off" hidden></div>

      <div class="adm-stack adm-ch-body" data-f="body">
        <section class="hl-card adm-ch-users" aria-labelledby="chUsersTitle">
          <div class="adm-ch-users__head">
            <h2 id="chUsersTitle">사용자 <small data-f="matched"></small></h2>
            <p class="adm-ch-privacy">${raw(icon('lock'))}<span>이메일은 강사에게만 보여요. 화면을 공유할 때는 주의해 주세요.</span></p>
          </div>
          <div class="adm-toolbar adm-ch-toolbar">
            <div class="adm-search">
              ${raw(icon('users'))}
              <input class="hl-input" id="chSearch" type="search" maxlength="${QUERY_MAX}" autocomplete="off" spellcheck="false" placeholder="이메일이나 닉네임으로 찾기" aria-label="이메일이나 닉네임으로 사용자 찾기" />
              <button class="adm-search__clear" type="button" data-act="clear-search" aria-label="검색어 지우기" hidden>${raw(icon('x'))}</button>
            </div>
            <div class="adm-prize-filter" role="group" aria-label="상품 수령 여부로 거르기">${PRIZE_FILTERS.map(
              (p) => html`<button class="adm-prize-chip" type="button" data-act="prize-filter" data-v="${p.value}" aria-pressed="${p.value === '' ? 'true' : 'false'}"><span>${p.label}</span><b data-f="prizeCount-${p.value || 'all'}"></b></button>`,
            )}</div>
            <select class="hl-select adm-sort" id="chSort" aria-label="정렬">${SORTS.map((o) => html`<option value="${o.value}">${o.label}</option>`)}</select>
          </div>
          <div class="adm-sr" role="status" aria-live="polite" data-f="prizeLive"></div>
          <div class="adm-ch-list" data-f="list">
            <div class="adm-ch-skel" data-f="usersSkel" aria-hidden="true">${SKELETON_ROWS.map(() => html`<span class="hl-skeleton adm-skel-row"></span>`)}</div>
            <div data-f="usersState" hidden></div>
            <div data-f="table" hidden>
              <div class="adm-ch-head-row" aria-hidden="true"><div class="adm-ch-head-cols"><span>사용자</span><span>포인트</span><span>완료한 챌린지</span><span>마지막 활동</span><span></span></div><span class="adm-prize-headcell">상품 수령</span></div>
              <ul class="adm-ch-rows" data-f="rows" aria-label="사용자 목록"></ul>
            </div>
            <div class="adm-ch-more" data-f="more" hidden></div>
          </div>
        </section>

        <section class="adm-ch-tiles" aria-label="한눈에 보기">${TILES.map(
          (t) => html`<div class="adm-ch-tile" data-tile="${t.id}">
            <span class="adm-ch-tile__label">${t.label}</span>
            <span class="adm-ch-tile__value"><b data-f="tile-${t.id}"><span class="hl-skeleton adm-ch-skel-num"></span></b><small>${t.unit}</small></span>
          </div>`,
        )}</section>

        <section class="hl-stack" style="--hl-gap: 18px" aria-labelledby="chCardsTitle">
          <div class="kit-sechead">
            <div>
              <h2 id="chCardsTitle">챌린지별 현황</h2>
              <p data-f="cardsHint">시작한 사람과 끝까지 마친 사람을 챌린지마다 보여 드려요.</p>
            </div>
          </div>
          <div data-f="cardsState"></div>
          <div class="adm-ch-secs" data-f="cards" hidden></div>
        </section>

        <div class="adm-ch-split">
          <section class="hl-card adm-ch-panel" aria-labelledby="chDistTitle">
            <div>
              <h2 id="chDistTitle">포인트 분포</h2>
              <p class="adm-ch-sub" data-f="distSub">사용자가 가진 포인트를 구간별로 나눠 봤어요.</p>
            </div>
            <ul class="adm-ch-dist" data-f="dist" aria-label="포인트 구간별 사용자 수"></ul>
          </section>
          <section class="hl-card adm-ch-panel adm-ch-hub" aria-labelledby="chHubTitle">
            <div>
              <h2 id="chHubTitle">챌린지 허브 링크</h2>
              <p class="adm-ch-sub">이 링크를 공유하면 사용자가 챌린지를 고를 수 있어요.</p>
            </div>
            <div class="adm-share__box" data-f="hubLink">${hubUrl}</div>
            <div class="adm-share__actions">
              <button class="hl-btn hl-btn--primary" type="button" data-act="copy-hub">${raw(icon('copy'))}링크 복사</button>
              <a class="hl-btn hl-btn--secondary" href="${hubUrl}" target="_blank" rel="noopener">허브 열기</a>
            </div>
            <p class="adm-ch-hint">사용자는 이메일로 받은 일회용 코드로 로그인해요. 따로 가입하지 않아도 처음 로그인하면 계정이 만들어져요.</p>
          </section>
        </div>
      </div>
    </div>`,
  );

  const f = (name) => part(root, name);
  const search = $('#chSearch', root);
  const sortSelect = $('#chSort', root);
  const clearBtn = $('[data-act="clear-search"]', root);

  /* ───────── connection state ───────── */

  function connState() {
    const worst = Math.max(s.statsFail, s.usersFail);
    return worst >= 4 ? 'offline' : worst >= 1 ? 'retry' : 'live';
  }

  function paintLive() {
    s.conn = connState();
    const live = f('live');
    const waiting = !s.lastOk && s.conn === 'live';
    live.dataset.state = waiting ? 'retry' : s.conn;
    const text = waiting ? '불러오는 중…' : s.conn === 'live' ? `실시간 · ${relativeTime(s.lastOk)} 갱신` : s.conn === 'retry' ? '다시 연결하는 중…' : '연결이 끊겼어요';
    setText(f('liveText'), text);
    const sr = waiting ? '불러오는 중' : s.conn === 'live' ? '실시간으로 갱신하고 있어요' : s.conn === 'retry' ? '다시 연결하는 중이에요' : '연결이 끊겼어요';
    setText(f('liveSr'), sr);
  }

  function paintBanners() {
    const hasData = Boolean(s.stats) || s.usersLoaded;
    const worst = Math.max(s.statsFail, s.usersFail);
    const show = hasData && worst >= 2 && !s.off;
    const err = errorView(s.statsFail >= s.usersFail ? s.statsErr : s.usersErr);
    const sig = show ? `${err.kind}|${err.title}` : '';
    if (sig === s.bannerSig) return;
    s.bannerSig = sig;
    render(
      f('banners'),
      show
        ? banner({
            tone: 'error',
            icon: 'alert',
            title: err.kind === 'error' ? '서버와 연결이 불안정해요' : err.title,
            text: err.kind === 'error' ? '마지막으로 받은 정보를 보여 드리고 있어요. 자동으로 다시 시도하는 중이에요.' : `${err.text} 마지막으로 받은 정보를 보여 드리고 있어요.`,
            action: html`<button class="hl-btn hl-btn--secondary hl-btn--sm" type="button" data-act="retry">지금 다시 시도</button>`,
          })
        : '',
    );
  }

  /* ───────── statistics ───────── */

  function createCard() {
    const node = document.createElement('article');
    node.className = 'hl-card adm-ch-card';
    node.innerHTML = `
      <div class="adm-ch-card__top">
        <div class="adm-ch-card__id">
          <h3 class="adm-ch-card__title" data-f="title"></h3>
          <div class="adm-ch-card__chips">
            <span class="hl-chip hl-chip--blue" data-f="points"></span>
            <span class="hl-chip hl-chip--violet" data-f="game" hidden>게임</span>
            <span class="hl-chip hl-chip--outline" data-f="hidden" hidden>허브에서 숨김</span>
          </div>
        </div>
        <label class="hl-switch adm-ch-pub" data-f="pubWrap" hidden><input class="hl-switch__input" type="checkbox" role="switch" data-f="pub" /><span>공개</span></label>
      </div>
      <div class="adm-ch-rate">
        <div class="adm-ch-rate__head"><span data-f="rateLabel">완주율</span><b data-f="rate"></b></div>
        <div class="hl-progress" role="progressbar" aria-valuemin="0" aria-valuemax="100" data-f="bar"><div class="hl-progress__bar" data-f="fill"></div></div>
      </div>
      <dl class="adm-ch-nums">
        <div><dt>시작</dt><dd data-f="started"></dd></div>
        <div><dt data-f="completedLabel">완주</dt><dd data-f="completed"></dd></div>
        <div><dt>평균 시간</dt><dd data-f="avg"></dd></div>
        <div data-f="p50Wrap"><dt>중앙값</dt><dd data-f="p50"></dd></div>
        <div data-f="scoredWrap" hidden><dt>점수가 있는 사람</dt><dd data-f="scored"></dd></div>
        <div data-f="avgBestWrap" hidden><dt>평균 최고 점수</dt><dd data-f="avgBest"></dd></div>
      </dl>`;
    return node;
  }

  function updateCard(node, c) {
    const title = c.title || titleOf(c.id);
    const rate = rateOf(c);
    const game = c.game === true || Boolean(labMap.get(c.id)?.game);
    const exam = labMap.get(c.id)?.game?.kind === 'exam';
    const hasSwitch = typeof c.published === 'boolean' && !s.publishUnsupported;
    setText(part(node, 'title'), title);
    setText(part(node, 'points'), `${game ? '최대 ' : '+'}${formatNumber(c.points ?? 0)}점`);
    part(node, 'game').hidden = !game;
    setText(part(node, 'game'), exam ? '시험' : '게임');
    // a game challenge keeps a best score per user: "만점" = a full score; everyone with any score is listed separately
    setText(part(node, 'rateLabel'), game ? '만점률' : '완주율');
    setText(part(node, 'completedLabel'), game ? '만점' : '완주');
    part(node, 'scoredWrap').hidden = !(game && Number.isFinite(c.scored));
    part(node, 'avgBestWrap').hidden = !(game && Number.isFinite(c.avgBestPoints));
    if (game && Number.isFinite(c.scored)) setText(part(node, 'scored'), `${formatNumber(c.scored)}명`);
    if (game && Number.isFinite(c.avgBestPoints)) setText(part(node, 'avgBest'), `${formatNumber(c.avgBestPoints)}점`);
    part(node, 'hidden').hidden = c.published !== false;
    part(node, 'pubWrap').hidden = !hasSwitch;
    const pub = part(node, 'pub');
    pub.dataset.id = c.id;
    pub.setAttribute('aria-label', `${title} 허브에 공개`);
    pub.disabled = publishing.has(c.id);
    if (!publishing.has(c.id)) pub.checked = c.published !== false;
    setText(part(node, 'rate'), `${rate}%`);
    const bar = part(node, 'bar');
    bar.setAttribute('aria-valuenow', String(rate));
    bar.setAttribute('aria-label', `${title} 완주율 ${rate}%`);
    part(node, 'fill').style.setProperty('--value', String(rate));
    bar.style.setProperty('--value', String(rate));
    setText(part(node, 'started'), `${formatNumber(c.started ?? 0)}명`);
    setText(part(node, 'completed'), `${formatNumber(c.completed ?? 0)}명`);
    const avg = formatSeconds(c.avgSeconds);
    setText(part(node, 'avg'), avg ?? '아직 없어요');
    const p50 = formatSeconds(c.p50Seconds);
    part(node, 'p50Wrap').hidden = !p50;
    setText(part(node, 'p50'), p50 ?? '');
    node.classList.toggle('is-hidden', c.published === false);
    node.classList.toggle('is-busy', publishing.has(c.id));
  }

  /** One category ("구간") of the cards: a title row that folds its cards away, then the cards in `order`. */
  function createSection(group) {
    const id = `adm-sec-${group.id}`;
    const node = document.createElement('section');
    node.className = 'adm-ch-sec';
    node.setAttribute('aria-labelledby', `${id}-title`);
    node.innerHTML = `<h3 class="adm-ch-sec__head" id="${id}-title">
        <button type="button" class="adm-ch-sec__toggle" data-act="toggle-sec" data-cat="${group.id}" data-f="secToggle" aria-controls="${id}-body">
          <span class="adm-ch-sec__ico" data-f="secIco" aria-hidden="true"></span>
          <span class="adm-ch-sec__title" data-f="secTitle"></span>
          <span class="hl-chip" data-f="secCount"></span>
          <span class="hl-chip hl-chip--blue" data-f="secDone"></span>
          <span class="adm-ch-sec__caret" aria-hidden="true">${icon('chevron-right')}</span>
        </button>
      </h3>
      <div class="adm-ch-cards" id="${id}-body" data-f="secGrid"></div>`;
    return node;
  }

  function updateSection(node, group) {
    const folded = s.collapsed.has(group.id);
    node.dataset.category = group.id;
    node.dataset.folded = String(folded);
    part(node, 'secToggle').setAttribute('aria-expanded', String(!folded));
    const ico = part(node, 'secIco');
    if (ico.dataset.icon !== group.icon) {
      ico.innerHTML = icon(group.icon);
      ico.dataset.icon = group.icon;
    }
    setText(part(node, 'secTitle'), group.label);
    setText(part(node, 'secCount'), `${group.items.length}개`);
    setText(part(node, 'secDone'), `완주 ${formatNumber(group.items.reduce((sum, c) => sum + (c.completed || 0), 0))}회`);
    const grid = part(node, 'secGrid');
    grid.hidden = folded;
    reconcile(grid, group.items, { key: (c) => c.id, create: createCard, update: updateCard });
  }

  function toggleSection(id) {
    if (s.collapsed.has(id)) s.collapsed.delete(id);
    else s.collapsed.add(id);
    saveCollapsed(COLLAPSED_KEY, s.collapsed);
    paintStats();
  }

  function paintStats() {
    const stats = s.stats;
    const sums = stats ? summarize(stats) : null;
    for (const t of TILES) {
      const cell = f(`tile-${t.id}`);
      if (sums) {
        cell.replaceChildren(document.createTextNode(formatNumber(t.pick(sums))));
      } else if (s.statsErr) {
        cell.replaceChildren(document.createTextNode('–'));
      }
    }

    const cardsHint = f('cardsHint');
    const canPublish = Boolean(stats?.challenges?.some((c) => typeof c.published === 'boolean')) && !s.publishUnsupported;
    setText(cardsHint, canPublish ? '공개를 끄면 허브에서 숨겨져요. 이미 받은 포인트와 기록은 그대로예요.' : '시작한 사람과 끝까지 마친 사람을 챌린지마다 보여 드려요.');

    const stateBox = f('cardsState');
    const cards = f('cards');
    if (!stats) {
      cards.hidden = true;
      if (s.statsErr) {
        const v = errorView(s.statsErr);
        render(stateBox, emptyState({ iconName: 'alert', title: v.title, text: v.text, action: html`<button class="hl-btn hl-btn--primary" type="button" data-act="retry">다시 시도</button>` }));
      } else if (!stateBox.firstElementChild) {
        render(stateBox, html`<div class="adm-ch-cards" aria-hidden="true">${[0, 1].map(() => html`<span class="hl-skeleton adm-ch-skel-card"></span>`)}</div>`);
      }
      return paintDistribution();
    }

    const groups = sectionsOf(stats.challenges, labMap);
    if (!groups.length) {
      cards.hidden = true;
      render(stateBox, emptyState({ iconName: 'layers', title: '아직 챌린지가 없어요', text: '챌린지 랩이 추가되면 이곳에 현황이 나타나요.' }));
    } else {
      if (stateBox.firstElementChild) render(stateBox, '');
      cards.hidden = false;
      reconcile(cards, groups, { key: (g) => g.id, create: createSection, update: updateSection });
    }
    paintDistribution();
  }

  function paintDistribution() {
    const list = f('dist');
    const stats = s.stats;
    if (!stats) {
      render(list, html`${[0, 1, 2, 3, 4, 5].map(() => html`<li class="adm-ch-dist__row" aria-hidden="true"><span class="hl-skeleton hl-skeleton--text" style="width: 100%"></span></li>`)}`);
      return;
    }
    const rows = distributionRows(stats.pointsDistribution, stats.users?.total);
    reconcile(list, rows, {
      key: (r) => r.key,
      create: () => {
        const li = document.createElement('li');
        li.className = 'adm-ch-dist__row';
        li.innerHTML = `<span class="adm-ch-dist__label" data-f="label"></span>
          <span class="adm-ch-dist__track" aria-hidden="true"><span class="adm-ch-dist__bar" data-f="bar"></span></span>
          <span class="adm-ch-dist__count"><b data-f="users"></b><small data-f="share"></small></span>`;
        return li;
      },
      update: (li, r) => {
        setText(part(li, 'label'), r.label);
        part(li, 'bar').style.width = `${r.width}%`;
        setText(part(li, 'users'), `${formatNumber(r.users)}명`);
        setText(part(li, 'share'), `${r.share}%`);
      },
    });
    const total = stats.pointsDistribution?.totalPointsAwarded;
    setText(f('distSub'), Number.isFinite(total) ? `지금까지 ${formatNumber(total)}점이 지급됐어요. 사용자 수를 구간별로 보여 드려요.` : '사용자가 가진 포인트를 구간별로 나눠 봤어요.');
  }

  async function fetchStats() {
    const startedAt = Date.now();
    const data = await api.admin.challengeStats();
    if (destroyed || s.off) return;
    s.statsFail = 0;
    s.statsErr = null;
    s.lastOk = Date.now();
    // a switch was flipped while this request was on its way: it may describe the state before the change
    if (publishing.size || startedAt < s.patchedAt) return paintLive();
    s.stats = data;
    paintStats();
    paintLive();
    paintBanners();
  }

  /* ───────── users ───────── */

  const chipHtml = (id) => {
    const title = titleOf(id);
    return html`<span class="adm-ch-chip" title="${title}">${raw(icon('check'))}<span class="adm-ch-chip__t">${title}</span></span>`;
  };

  function chipsHtml(ids) {
    if (!ids.length) return html`<span class="adm-ch-none">아직 없어요</span>`;
    const shown = ids.slice(0, MAX_CHIPS);
    const rest = ids.slice(MAX_CHIPS);
    return html`<span class="adm-sr">완료한 챌린지 </span>${shown.map(chipHtml)}${rest.length ? html`<span class="adm-ch-chip adm-ch-chip--more" title="${rest.map(titleOf).join(', ')}">+${rest.length}</span>` : ''}`;
  }

  function createRow() {
    const li = document.createElement('li');
    li.className = 'adm-ch-item';
    li.innerHTML = `<button type="button" class="adm-ch-row" data-open>
      <span class="adm-ch-who">
        <span class="hl-avatar hl-avatar--sm kit-avatar" data-f="avatar" aria-hidden="true"></span>
        <span class="adm-ch-who__text"><span class="adm-ch-nick" data-f="nick"></span><span class="adm-ch-mail" data-f="mail"></span></span>
      </span>
      <span class="adm-ch-pts"><span class="adm-sr">포인트 </span><b data-f="pts"></b><small>점</small></span>
      <span class="adm-ch-chips" data-f="chips"></span>
      <span class="adm-ch-seen"><span class="adm-sr">마지막 활동 </span><span data-f="seen"></span></span>
      <span class="adm-ch-go" aria-hidden="true">${icon('chevron-right')}</span>
    </button>
    <div class="adm-prize-cell" data-f="prizeCell">
      <label class="adm-prize-check"><input class="adm-prize-check__box" type="checkbox" data-act="prize-toggle" data-f="prizeBox" /><span class="adm-prize-check__text">수령 완료</span></label>
      <span class="adm-prize-note" data-f="prizeNote" hidden>${icon('chat')}<span class="adm-sr">메모 있음</span></span>
      <span class="adm-prize-state" data-f="prizeState" aria-hidden="true"></span>
      <button class="adm-prize-retry" type="button" data-act="prize-retry" data-f="prizeRetry" hidden>다시 시도</button>
    </div>`;
    return li;
  }

  /** The prize part of a row: checkbox, memo mark and one line of state ("14:03 수령", "저장 중…", "저장 안 됨"). */
  function paintPrize(li, u, view) {
    const box = part(li, 'prizeBox');
    if (box.checked !== view.received) box.checked = view.received;
    const label = labelOf(u);
    box.setAttribute('aria-label', `${label} 상품 수령 완료`);
    li.classList.toggle('is-received', view.received);
    li.classList.toggle('has-error', view.status === 'error');
    const note = part(li, 'prizeNote');
    note.hidden = !view.note;
    note.title = view.note;
    const state = part(li, 'prizeState');
    const text =
      view.status === 'error' ? '저장 안 됨' : view.status === 'saving' ? '저장 중…' : view.status === 'saved' ? '저장됨' : view.received && view.receivedAt ? `${receivedClock(view.receivedAt)} 수령` : '';
    setText(state, text);
    state.dataset.state = view.status;
    state.title = view.status === 'error' ? view.error : '';
    part(li, 'prizeRetry').hidden = view.status !== 'error';
  }

  function updateRow(li, u) {
    const view = prizes.view(u.id, u.prize);
    const sig = rowSignature(u, `${prizeSignature(view)}${s.ghosts.has(u.id) ? '~ghost' : ''}`);
    const seen = part(li, 'seen');
    seen.dataset.ts = u.lastSeenAt ?? '';
    setText(seen, u.lastSeenAt ? relativeTime(u.lastSeenAt) : '-');
    seen.title = u.lastSeenAt ? `${formatDate(u.lastSeenAt)} ${formatTime(u.lastSeenAt)}` : '';
    if (li.dataset.sig === sig) return;
    li.dataset.sig = sig;
    li.dataset.uid = u.id;
    li.classList.toggle('is-ghost', s.ghosts.has(u.id));
    paintPrize(li, u, view);
    const name = nameOf(u);
    const mail = emailOf(u);
    const avatar = part(li, 'avatar');
    avatar.className = `hl-avatar hl-avatar--sm kit-avatar kit-t${toneOf(name ?? mail ?? u.id)}`;
    setText(avatar, initialOfUser(u));
    const nick = part(li, 'nick');
    setText(nick, name ?? '닉네임 없음');
    nick.classList.toggle('is-empty', !name);
    nick.title = name ?? '';
    const mailEl = part(li, 'mail');
    setText(mailEl, mail ?? '이메일 없음');
    mailEl.classList.toggle('is-empty', !mail);
    mailEl.title = mail ?? '';
    setText(part(li, 'pts'), formatNumber(u.totalPoints ?? 0));
    render(part(li, 'chips'), chipsHtml(u.completedChallenges ?? []));
    li.querySelector('[data-open]').dataset.user = u.id;
  }

  function paintUsers() {
    const showSkeleton = !s.usersLoaded && !s.usersErr;
    f('usersSkel').hidden = !showSkeleton;
    const stateBox = f('usersState');
    const table = f('table');
    const hasRows = s.users.length > 0;
    f('list').classList.toggle('is-busy', s.usersLoading && s.usersLoaded);
    f('list').classList.toggle('is-skel', showSkeleton);
    f('rows').setAttribute('aria-busy', String(s.usersLoading));

    if (!s.usersLoaded && s.usersErr) {
      const v = errorView(s.usersErr);
      render(stateBox, emptyState({ iconName: 'alert', title: v.title, text: v.text, action: html`<button class="hl-btn hl-btn--primary" type="button" data-act="retry-users">다시 시도</button>` }));
      stateBox.hidden = false;
      table.hidden = true;
    } else if (s.usersLoaded && !hasRows) {
      const shortQ = s.q.length > 40 ? `${s.q.slice(0, 40)}…` : s.q;
      const showAll = html`<button class="hl-btn hl-btn--secondary" type="button" data-act="prize-filter" data-v="">전체 보기</button>`;
      render(
        stateBox,
        s.prizeFilter
          ? emptyState({
              iconName: 'users',
              title: s.q ? '찾는 사용자가 없어요' : s.prizeFilter === 'received' ? '아직 수령 완료한 사용자가 없어요' : '미수령 사용자가 없어요',
              text: s.q
                ? `'${shortQ}'와 맞는 ${prizeFilterLabel(s.prizeFilter)} 사용자가 없어요.`
                : s.prizeFilter === 'received'
                  ? '사용자 행에서 "수령 완료"를 체크하면 이곳에 모여요.'
                  : '모든 사용자가 상품을 받았어요.',
              action: showAll,
            })
          : s.q
            ? emptyState({ iconName: 'users', title: '찾는 사용자가 없어요', text: `'${shortQ}'와 맞는 이메일이나 닉네임이 없어요. 다른 검색어를 입력해 보세요.`, action: html`<button class="hl-btn hl-btn--secondary" type="button" data-act="clear-search">검색어 지우기</button>` })
            : emptyState({ iconName: 'users', title: '아직 가입한 사용자가 없어요', text: '챌린지 허브 링크를 공유하면 사용자가 이메일로 로그인해서 시작할 수 있어요.', action: html`<button class="hl-btn hl-btn--primary" type="button" data-act="copy-hub">${raw(icon('copy'))}허브 링크 복사</button>` }),
      );
      stateBox.hidden = false;
      table.hidden = true;
    } else {
      stateBox.hidden = true;
      table.hidden = !hasRows;
    }
    if (hasRows) reconcile(f('rows'), s.users, { key: (u) => u.id, create: createRow, update: updateRow });
    else f('rows').replaceChildren();

    const label = s.prizeFilter ? prizeFilterLabel(s.prizeFilter) : '';
    setText(f('matched'), s.usersLoaded ? (s.q ? `검색 결과 ${formatNumber(s.matched)}명${label ? ` · ${label}` : ''}` : `${label ? `${label} ` : ''}${formatNumber(s.matched)}명`) : '');
    paintFilter();
    paintMore();
  }

  /** The three prize chips: pressed state and the counts of the current search (they follow the search text, not the chip). */
  function paintFilter() {
    for (const button of root.querySelectorAll('[data-act="prize-filter"][data-v]')) {
      if (!button.closest('.adm-prize-filter')) continue;
      const value = button.dataset.v;
      button.setAttribute('aria-pressed', String(s.prizeFilter === value));
      const counts = s.prizeCounts;
      const n = !counts ? null : value === 'received' ? counts.received : value === 'pending' ? counts.pending : counts.received + counts.pending;
      setText(button.querySelector('b'), n === null ? '' : formatNumber(Math.max(0, n)));
    }
  }

  function paintMore() {
    const more = f('more');
    const loaded = s.users.length - s.ghosts.size;
    const remaining = Math.max(0, s.matched - loaded);
    const show = Boolean(s.nextCursor) && s.usersLoaded && s.users.length > 0;
    more.hidden = !show;
    if (!show) return;
    const label = remaining > 0 ? `더 보기 · 남은 ${formatNumber(remaining)}명` : '더 보기';
    if (!more.firstElementChild) render(more, html`<button class="hl-btn hl-btn--secondary hl-btn--block" type="button" data-act="more"></button>`);
    const btn = more.firstElementChild;
    setText(btn, label);
    btn.disabled = s.moreBusy;
    btn.classList.toggle('is-loading', s.moreBusy);
  }

  const usersQuery = (extra = {}) => ({ query: s.q || undefined, sort: s.sort, prize: s.prizeFilter || undefined, limit: PAGE_SIZE, ...extra });

  /** Counts of the chips come with every list response; one that was requested before a local save was confirmed would reset them. */
  const takeCounts = (res, startedAt) => {
    if (res?.prizeCounts && s.prizeSettledAt < startedAt) s.prizeCounts = res.prizeCounts;
  };

  /** The first page for the current search/sort (user action). Rows already on screen stay until the new ones arrive. */
  async function loadFirst() {
    const gen = ++s.gen;
    s.usersLoading = true;
    s.moreBusy = false;
    s.usersErr = s.usersLoaded ? s.usersErr : null;
    paintUsers();
    const startedAt = Date.now();
    try {
      const res = await api.admin.listUsers(usersQuery());
      if (destroyed || gen !== s.gen) return;
      s.users = keepNewerPrizes(res.users ?? [], s.users, prizes.touchedAt, startedAt);
      s.pinned.clear();
      s.ghosts.clear();
      s.matched = res.matched ?? s.users.length;
      s.nextCursor = res.nextCursor ?? null;
      takeCounts(res, startedAt);
      s.usersLoaded = true;
      s.usersErr = null;
      s.usersFail = 0;
      s.lastOk = Date.now();
    } catch (error) {
      if (destroyed || gen !== s.gen) return;
      failure('users', error);
    } finally {
      if (!destroyed && gen === s.gen) {
        s.usersLoading = false;
        paintUsers();
        paintLive();
        paintBanners();
      }
    }
  }

  /** Poll: refresh the first page in place (merge), unless the search changed meanwhile. */
  async function pollUsers() {
    const gen = s.gen;
    if (s.usersLoading) return;
    const startedAt = Date.now();
    const res = await api.admin.listUsers(usersQuery());
    if (destroyed || gen !== s.gen || s.off) return;
    // rows that were only kept for a changed prize are not part of the loaded pages
    const loaded = s.users.filter((u) => !s.ghosts.has(u.id));
    const loadedMore = loaded.length > PAGE_SIZE;
    const merged = mergeFirstPage(loaded, keepNewerPrizes(res.users ?? [], s.users, prizes.touchedAt, startedAt));
    const kept = keepPinned(merged, s.users, s.pinned);
    s.users = kept.users;
    s.ghosts = kept.ghosts;
    s.matched = res.matched ?? s.users.length;
    if (!loadedMore) s.nextCursor = res.nextCursor ?? null;
    takeCounts(res, startedAt);
    s.usersLoaded = true;
    s.usersErr = null;
    s.usersFail = 0;
    s.lastOk = Date.now();
    paintUsers();
    paintLive();
    paintBanners();
  }

  async function loadMore() {
    if (!s.nextCursor || s.moreBusy) return;
    const gen = s.gen;
    s.moreBusy = true;
    paintMore();
    try {
      const res = await api.admin.listUsers(usersQuery({ cursor: s.nextCursor }));
      if (destroyed || gen !== s.gen) return;
      s.users = appendPage(s.users, res.users ?? []);
      s.nextCursor = res.nextCursor ?? null;
      s.matched = res.matched ?? s.matched;
    } catch (error) {
      if (destroyed || gen !== s.gen) return;
      if (error.code === 'accounts_disabled') failure('users', error);
      else if (error.status !== 401) toast(`${errorView(error).title}. 다시 눌러 주세요.`, { tone: 'error' });
    } finally {
      if (!destroyed && gen === s.gen) {
        s.moreBusy = false;
        paintUsers();
      }
    }
  }

  /* ───────── failures, accounts-off ───────── */

  function failure(kind, error) {
    if (destroyed || error?.status === 401) return;
    if (error?.code === 'accounts_disabled') return goOff();
    s[`${kind}Fail`] += 1;
    s[`${kind}Err`] = error;
    if (kind === 'stats') paintStats();
    else paintUsers();
    paintLive();
    paintBanners();
  }

  function goOff() {
    if (s.off) return;
    s.off = true;
    statsPoller?.stop();
    usersPoller?.stop();
    drawer?.destroy();
    drawer = null;
    const v = errorView({ code: 'accounts_disabled' });
    f('body').hidden = true;
    f('live').hidden = true;
    render(f('banners'), '');
    s.bannerSig = '';
    const box = f('off');
    box.hidden = false;
    render(
      box,
      html`<section class="adm-ch-off">${emptyState({
        iconName: 'lock',
        title: v.title,
        text: v.text,
        action: html`<div class="adm-ch-off__actions">${classModeOn() ? html`<button class="hl-btn hl-btn--primary" type="button" data-act="to-class">클래스 모드로 가기</button>` : ''}<button class="hl-btn hl-btn--${classModeOn() ? 'secondary' : 'primary'}" type="button" data-act="recheck">다시 확인</button></div>`,
      })}</section>`,
    );
  }

  function recheck() {
    s.off = false;
    s.stats = null;
    s.statsErr = null;
    s.statsFail = 0;
    s.usersErr = null;
    s.usersFail = 0;
    s.usersLoaded = false;
    s.users = [];
    f('off').hidden = true;
    render(f('off'), '');
    f('body').hidden = false;
    f('live').hidden = false;
    paintStats();
    paintUsers();
    paintLive();
    startPollers();
  }

  /* ───────── publish switch ───────── */

  async function setPublished(id, next, input) {
    if (publishing.has(id)) return;
    publishing.add(id);
    input.disabled = true;
    input.closest('.adm-ch-card')?.classList.add('is-busy');
    try {
      const res = await api.admin.setChallengePublished(id, next);
      const row = s.stats?.challenges?.find((c) => c.id === id);
      if (row) row.published = typeof res?.challenge?.published === 'boolean' ? res.challenge.published : next;
      toast(next ? '허브에 공개했어요' : '허브에서 숨겼어요. 받은 포인트는 그대로예요.', { tone: 'success' });
    } catch (error) {
      if (error.status === 401) return;
      if (error.code === 'accounts_disabled') return goOff();
      if (error.status === 404) {
        s.publishUnsupported = true;
        toast('이 서버에서는 공개 여부를 바꿀 수 없어요', { tone: 'info' });
      } else {
        toast(error.message, { tone: 'error' });
      }
    } finally {
      publishing.delete(id);
      s.patchedAt = Date.now();
      if (!destroyed && s.stats) {
        paintStats();
        statsPoller?.trigger();
      }
    }
  }

  /* ───────── user detail ───────── */

  function patchRowFrom(detail) {
    const i = s.users.findIndex((u) => u.id === detail.user.id);
    if (i < 0) return;
    s.users[i] = {
      ...s.users[i],
      totalPoints: detail.points?.total ?? s.users[i].totalPoints,
      completedChallenges: (detail.challenges ?? []).filter((c) => c.state?.completed).map((c) => c.id).sort(),
      lastSeenAt: detail.user?.lastSeenAt ?? s.users[i].lastSeenAt,
      ...(detail.prize && !prizes.pending(detail.user.id) ? { prize: detail.prize } : {}),
    };
    paintUsers();
  }

  function removeRow(id) {
    const before = s.users.length;
    s.users = s.users.filter((u) => u.id !== id);
    if (s.users.length < before) s.matched = Math.max(0, s.matched - 1);
    paintUsers();
  }

  /** After a delete the cursor of the loaded pages points one row too far: reload what is on screen in one request (max 100). */
  async function reloadLoaded() {
    const gen = ++s.gen;
    s.usersLoading = true;
    const startedAt = Date.now();
    try {
      const limit = Math.min(100, Math.max(PAGE_SIZE, s.users.length));
      const res = await api.admin.listUsers(usersQuery({ limit }));
      if (destroyed || gen !== s.gen) return;
      if (s.users.length <= 100) {
        s.users = keepNewerPrizes(res.users ?? [], s.users, prizes.touchedAt, startedAt);
        s.nextCursor = res.nextCursor ?? null;
        s.pinned.clear();
        s.ghosts.clear();
      }
      s.matched = res.matched ?? s.matched;
      takeCounts(res, startedAt);
    } catch (error) {
      if (!destroyed && gen === s.gen) failure('users', error);
    } finally {
      if (!destroyed && gen === s.gen) {
        s.usersLoading = false;
        paintUsers();
      }
    }
  }

  function openDetail(id, opener) {
    const user = s.users.find((u) => u.id === id);
    if (!user) return;
    drawer?.destroy();
    drawer = openUserDrawer({
      user,
      labMap,
      opener,
      prizes,
      onChanged: (detail) => {
        patchRowFrom(detail);
        statsPoller?.trigger();
      },
      onDeleted: (deleted) => {
        removeRow(deleted.id);
        statsPoller?.trigger();
        reloadLoaded();
      },
      onClosed: () => {
        drawer = null;
      },
    });
  }

  /* ───────── prize hand-out ───────── */

  const rowUser = (id) => s.users.find((u) => u.id === id);
  const rowNode = (id) => f('rows').querySelector(`[data-key="${CSS.escape(id)}"]`);
  const lastPrizeStatus = new Map();

  /** The save queue: the list checkbox and the drawer both go through it, so they cannot disagree. */
  const prizes = createPrizeStore({
    save: (id, patch) => api.admin.saveUserPrize(id, patch),
    onChange: onPrizeChange,
    onSaved: onPrizeSaved,
  });

  function onPrizeChange(id) {
    const user = rowUser(id);
    const view = prizes.view(id, user?.prize);
    const before = lastPrizeStatus.get(id);
    lastPrizeStatus.set(id, view.status);
    const li = user ? rowNode(id) : null;
    if (li) updateRow(li, user);
    drawer?.refreshPrize(id);
    if (view.status === before) return;
    const who = labelOf(user ?? {});
    if (view.status === 'error') {
      toast(`${who}님: ${view.error}`, { tone: 'error' });
      setText(f('prizeLive'), `${who}님의 상품 수령 정보: ${view.error} 다시 시도해 주세요.`);
    } else if (view.status === 'saved') {
      setText(f('prizeLive'), `${who}님의 상품 수령 정보를 저장했어요.`);
    }
  }

  /** The server confirmed a save: the row keeps the confirmed value once the local entry is gone, and the chip counts follow. */
  function onPrizeSaved(id, prize) {
    s.prizeSettledAt = Date.now();
    const i = s.users.findIndex((u) => u.id === id);
    if (i >= 0) {
      const was = prizeOf(s.users[i]).received;
      s.users[i] = { ...s.users[i], prize };
      if (was !== prize.received) {
        const delta = prize.received ? 1 : -1;
        if (s.prizeCounts) s.prizeCounts = { received: Math.max(0, s.prizeCounts.received + delta), pending: Math.max(0, s.prizeCounts.pending - delta) };
        if (s.prizeFilter) s.pinned.add(id);
        paintFilter();
      }
    }
    drawer?.adoptPrize(id, prize);
  }

  function setPrizeFilter(value, { refocus = false } = {}) {
    if (value === s.prizeFilter) return;
    s.prizeFilter = value;
    loadFirst();
    if (refocus) root.querySelector(`.adm-prize-filter [data-v="${value}"]`)?.focus({ preventScroll: true });
  }

  /* ───────── events ───────── */

  const commitQuery = (value) => {
    const next = value.trim();
    if (next === s.q) return;
    s.q = next;
    loadFirst();
  };
  const debouncedSearch = debounce(commitQuery, SEARCH_DEBOUNCE_MS);

  search.addEventListener('input', () => {
    clearBtn.hidden = !search.value;
    debouncedSearch(search.value);
  });
  search.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      debouncedSearch.cancel();
      commitQuery(search.value);
    } else if (event.key === 'Escape' && search.value) {
      event.preventDefault();
      search.value = '';
      clearBtn.hidden = true;
      debouncedSearch.cancel();
      commitQuery('');
    }
  });
  sortSelect.addEventListener('change', () => {
    s.sort = sortSelect.value;
    loadFirst();
  });

  const clearSearch = () => {
    search.value = '';
    clearBtn.hidden = true;
    debouncedSearch.cancel();
    commitQuery('');
    search.focus();
  };

  offs.push(
    on(root, 'click', '[data-act="clear-search"]', clearSearch),
    on(root, 'click', '[data-act="retry"]', () => {
      statsPoller?.trigger();
      if (!s.usersLoaded) loadFirst();
      else usersPoller?.trigger();
    }),
    on(root, 'click', '[data-act="retry-users"]', () => loadFirst()),
    on(root, 'click', '[data-act="more"]', () => loadMore()),
    on(root, 'click', '[data-act="to-class"]', () => setMode?.('class')),
    on(root, 'click', '[data-act="recheck"]', () => recheck()),
    on(root, 'click', '[data-act="copy-hub"]', async () => {
      const ok = await copyText(hubUrl);
      toast(ok ? '허브 링크를 복사했어요' : '복사하지 못했어요. 링크를 직접 선택해 주세요.', { tone: ok ? 'success' : 'error' });
    }),
    on(root, 'click', '[data-act="toggle-sec"]', (event, button) => toggleSection(button.dataset.cat)),
    on(root, 'click', '[data-open]', (event, button) => openDetail(button.dataset.user, button)),
    on(root, 'change', '[data-act="prize-toggle"]', (event, input) => {
      const id = input.closest('.adm-ch-item')?.dataset.uid;
      const user = id ? rowUser(id) : null;
      if (user) prizes.set(id, 'received', input.checked, user.prize);
    }),
    on(root, 'click', '[data-act="prize-retry"]', (event, button) => {
      const id = button.closest('.adm-ch-item')?.dataset.uid;
      if (id) prizes.retry(id);
    }),
    on(root, 'click', '[data-act="prize-filter"]', (event, button) => setPrizeFilter(button.dataset.v ?? '', { refocus: !button.closest('.adm-prize-filter') })),
    on(root, 'change', '[data-f="pub"]', (event, input) => setPublished(input.dataset.id, input.checked, input)),
  );

  /* ───────── lifecycle ───────── */

  function startPollers() {
    statsPoller?.stop();
    usersPoller?.stop();
    statsPoller = startPolling(fetchStats, { interval: STATS_POLL_MS, maxInterval: 30000, onError: (error) => failure('stats', error) });
    usersPoller = startPolling(pollUsers, { interval: USERS_POLL_MS, maxInterval: 30000, immediate: false, onError: (error) => failure('users', error) });
    if (!s.usersLoaded) loadFirst();
  }

  /** Relative times ("3분 전") and the live label tick without repainting any rows. */
  function tick() {
    if (document.hidden || s.off) return;
    paintLive();
    for (const node of root.querySelectorAll('[data-f="seen"][data-ts]')) {
      if (node.dataset.ts) setText(node, relativeTime(node.dataset.ts));
    }
  }

  paintStats();
  paintUsers();
  paintLive();
  startPollers();
  liveTimer = setInterval(tick, 1000);

  return {
    destroy() {
      destroyed = true;
      statsPoller?.stop();
      usersPoller?.stop();
      clearInterval(liveTimer);
      debouncedSearch.cancel();
      prizes.destroy();
      drawer?.destroy();
      drawer = null;
      offs.forEach((off) => off());
    },
  };
}
