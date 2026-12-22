import { api, ApiError } from '../assets/js/shared/api-client.js';
import { auth, authLinks } from '../assets/js/shared/auth.js';
import { $, $$, html, on, raw, render } from '../assets/js/shared/dom.js';
import { loadCollapsed, saveCollapsed } from '../assets/js/shared/challenge-categories.js';
import { classModeOn } from '../assets/js/shared/features.js';
import { formatMinutes } from '../assets/js/shared/format.js';
import { icon } from '../assets/js/shared/icons.js';
import { labLinks, loadIndex, siteUrl } from '../assets/js/shared/registry.js';
import { toast } from '../assets/js/shared/ui.js';
import { validateNickname } from '../join/validate.js';
import { banner, emptyState, initialOf, mountChrome, openFormModal, toneOf } from '../portal/kit.js';
import { extraIcon } from './icons.js';
import { displayName, formatPoints, mergeChallenges, pointsSummary, sectionsOf, shortEmail, staticChallenges, stateView } from './model.js';

mountChrome();
$('#classFootLink').hidden = !classModeOn();

const listEl = $('#list');
const NICK_ASKED = 'hl.ch.nickAsked';
const COLLAPSED_KEY = 'hl.ch.collapsed';
const REFRESH_AFTER_MS = 20000;

const view = {
  signedIn: false, // a usable session exists
  accountsOff: false, // the server answered 404 accounts_disabled
  account: null, // GET /api/account
  items: [],
  total: 0,
  progressFailed: false,
  loadedAt: 0,
  collapsed: loadCollapsed(COLLAPSED_KEY), // category ids the visitor folded (kept in this browser)
};
let loadSeq = 0;

/* ───────── rendering ───────── */

const skeleton = html`<div class="hl-ch-grid">${[0, 1, 2].map(
  () => html`<div class="hl-ch-card hl-ch-card--skeleton" aria-hidden="true">
    <span class="hl-skeleton hl-ch-card__thumb"></span>
    <div class="hl-ch-card__body"><span class="hl-skeleton hl-skeleton--title"></span><span class="hl-skeleton hl-skeleton--text"></span><span class="hl-skeleton hl-skeleton--text" style="width: 70%"></span></div>
    <div class="hl-ch-card__foot"><span class="hl-skeleton" style="height: 48px"></span></div>
  </div>`,
)}</div>`;

const ring = (percent, size = 'sm') => html`<span class="hl-ring hl-ring--${size}" style="--value: ${percent}" role="img" aria-label="${percent}% 진행"><span class="hl-ring__label">${percent}%</span></span>`;

function stateStrip(item, v) {
  if (item.game && v.kind === 'completed') {
    return html`<div class="hl-ch-state"><span class="hl-ch-state__ico">${raw(icon('check'))}</span><span class="hl-ch-state__text"><span class="hl-ch-state__title">최고 점수 ${formatPoints(v.bestPoints)} 달성</span><span class="hl-ch-state__sub">만점이에요 · 다시 도전해도 점수는 줄지 않아요</span></span></div>`;
  }
  if (item.game && v.kind === 'in_progress') {
    const title = v.bestPoints > 0 ? `최고 점수 ${formatPoints(v.bestPoints)}` : '도전하는 중이에요';
    const sub = v.bestRounds > 0 ? `${v.total}문제 중 ${v.bestRounds}문제까지 맞혔어요 · 더 높이면 올라가요` : '문제를 맞히면 점수가 쌓여요 · 틀려도 다시 도전할 수 있어요';
    return html`<div class="hl-ch-state">${ring(v.percent)}<span class="hl-ch-state__text"><span class="hl-ch-state__title">${title}</span><span class="hl-ch-state__sub">${sub}</span></span></div>`;
  }
  if (v.kind === 'completed') {
    const again = v.replaying ? `다시 하는 중 · ${v.done}/${v.total}` : '다시 해도 포인트는 더 받지 않아요';
    return html`<div class="hl-ch-state"><span class="hl-ch-state__ico">${raw(icon('check'))}</span><span class="hl-ch-state__text"><span class="hl-ch-state__title">완료했어요 · +${formatPoints(v.points || item.points)}</span><span class="hl-ch-state__sub">${again}</span></span></div>`;
  }
  if (v.kind === 'retry') {
    return html`<div class="hl-ch-state"><span class="hl-ch-state__ico">${raw(icon('clock'))}</span><span class="hl-ch-state__text"><span class="hl-ch-state__title">너무 빨라서 포인트가 인정되지 않았어요</span><span class="hl-ch-state__sub">천천히 읽으면서 다시 해 볼까요?</span></span></div>`;
  }
  if (v.kind === 'in_progress') {
    return html`<div class="hl-ch-state">${ring(v.percent)}<span class="hl-ch-state__text"><span class="hl-ch-state__title">진행 중이에요</span><span class="hl-ch-state__sub">${v.total} 단계 중 ${v.done} 단계를 끝냈어요</span></span></div>`;
  }
  return '';
}

function actionButton(item, v) {
  const challengeHref = labLinks(item.id).challenge;
  if (view.accountsOff) return html`<span class="hl-btn hl-btn--primary" aria-disabled="true">준비 중이에요</span>`;
  if (!view.signedIn) {
    return html`<a class="hl-btn hl-btn--primary" data-act="login-start" href="${authLinks.login(`lab/?challenge=${encodeURIComponent(item.id)}`)}">로그인하고 시작하기</a>`;
  }
  if (item.game) {
    // always "play again": no points are lost, the best score stays
    const label = v.kind === 'not_started' ? (item.exam ? '시험 보기' : '게임 시작하기') : '다시 도전하기';
    return html`<a class="hl-btn ${v.kind === 'completed' ? 'hl-btn--secondary' : 'hl-btn--primary'}" href="${challengeHref}">${label}</a>`;
  }
  if (v.action === 'restart-start') {
    const label = v.kind === 'retry' ? '다시 해 보기' : '다시 하기 (포인트 없음)';
    return html`<button class="hl-btn ${v.kind === 'completed' ? 'hl-btn--secondary' : 'hl-btn--primary'}" type="button" data-act="restart-start" data-id="${item.id}">${label}</button>`;
  }
  if (v.kind === 'completed') {
    return html`<a class="hl-btn hl-btn--secondary" href="${challengeHref}">${v.action === 'resume' ? '이어서 다시 하기' : '다시 하기 (포인트 없음)'}</a>`;
  }
  return html`<a class="hl-btn hl-btn--primary" href="${challengeHref}">${v.kind === 'in_progress' ? '이어서 하기' : '시작하기'}</a>`;
}

function card(item) {
  const v = stateView(item);
  const done = v.kind === 'completed';
  const text = item.summary || item.subtitle;
  const tags = item.tags.slice(0, 3);
  return html`<article class="hl-ch-card hl-ch-card--${done ? 'done' : v.kind === 'retry' ? 'retry' : 'plain'}" data-challenge="${item.id}" data-state="${v.kind}">
    <div class="hl-ch-card__thumb">
      <span class="hl-ch-card__thumb-empty">${raw(icon('layers'))}</span>
      ${item.thumbnail ? html`<img src="${siteUrl(item.thumbnail)}" alt="" loading="lazy" />` : ''}
      <span class="hl-chip hl-ch-card__badge">${raw(extraIcon('star'))}${item.game ? '최대 ' : ''}${formatPoints(item.points)}</span>
      ${done ? html`<span class="hl-ch-card__check" role="img" aria-label="완료">${raw(icon('check'))}</span>` : ''}
    </div>
    <div class="hl-ch-card__body">
      <h3 class="hl-ch-card__title">${item.title}</h3>
      ${text ? html`<p class="hl-ch-card__text">${text}</p>` : ''}
      <div class="hl-ch-card__meta">
        ${item.game ? html`<span class="hl-chip hl-chip--violet" data-badge="${item.exam ? 'exam' : 'game'}">${raw(extraIcon(item.exam ? 'pencil' : 'gamepad'))}${item.exam ? '시험' : '게임'}</span>` : ''}
        ${item.estMinutes ? html`<span class="hl-chip">${raw(icon('clock'))}${formatMinutes(item.estMinutes)}</span>` : ''}
        ${tags.map((tag) => html`<span class="hl-chip hl-chip--outline">${tag}</span>`)}
      </div>
    </div>
    <div class="hl-ch-card__foot">${stateStrip(item, v)}<div class="hl-ch-actions">${actionButton(item, v)}</div></div>
  </article>`;
}

function renderUser() {
  const slot = $('#userSlot');
  if (view.accountsOff || (!view.signedIn && auth.status().state === 'unconfigured')) return render(slot, '');
  if (!view.signedIn) return render(slot, ''); // the points card below carries the login button
  const user = view.account?.user ?? { email: auth.getAccount()?.email ?? null, nickname: null };
  const name = displayName(user);
  render(
    slot,
    html`<div class="hl-ch-user">
      <button class="hl-ch-user__btn" type="button" id="userBtn" aria-haspopup="menu" aria-expanded="false" aria-controls="userMenu" data-act="menu" title="${user.email ?? name}">
        <span class="hl-avatar hl-avatar--sm kit-avatar kit-t${toneOf(name)}">${initialOf(name)}</span>
        <span class="hl-ch-user__who"><span class="hl-ch-user__name">${name}</span>${user.email ? html`<span class="hl-ch-user__mail">${shortEmail(user.email)}</span>` : ''}</span>
        <span class="hl-chip hl-chip--amber hl-ch-user__pts">${raw(extraIcon('star'))}${formatPoints(view.total)}</span>
        <span class="hl-ch-user__caret">${raw(extraIcon('chevron-down'))}</span>
      </button>
      <div class="hl-ch-menu" role="menu" id="userMenu" aria-labelledby="userBtn" hidden>
        <div class="hl-ch-menu__head"><strong>${name}</strong>${user.email ? html`<span>${user.email}</span>` : ''}</div>
        <button class="hl-ch-menu__item" type="button" role="menuitem" data-act="nickname">${raw(extraIcon('pencil'))}닉네임 바꾸기</button>
        <button class="hl-ch-menu__item" type="button" role="menuitem" data-act="logout">${raw(extraIcon('log-out'))}로그아웃</button>
      </div>
    </div>`,
  );
}

/** Two fixed lines right under the points card (same wording for everyone); it is rendered inside the card's host, so it is only there while the card is. */
const pointsNote = html`<div class="hl-ch-points-note">
  <p><strong>Copilot Challenge Lab에서는 동일한 이메일 주소로 재참여하시면 점수가 계속 누적됩니다.</strong></p>
  <p><strong>기념품은 마지막 체험을 마치신 후, 최종 누적 점수를 기준으로 1인 1회만 수령해 주세요.</strong></p>
</div>`;

function renderPoints() {
  const host = $('#points');
  if (view.accountsOff) return render(host, '');
  if (!view.signedIn) {
    if (auth.status().state === 'unconfigured') return render(host, '');
    return render(
      host,
      html`<div class="hl-ch-points hl-ch-points--guest">
        <div class="hl-ch-points__main">
          <span class="hl-ch-points__label">${raw(extraIcon('star'))}내 포인트</span>
          <div class="hl-ch-points__value">로그인하고 포인트를 모아 보세요</div>
          <p class="hl-ch-points__hint">목록은 로그인 없이도 볼 수 있어요. 시작할 때 이메일로 로그인해요.</p>
        </div>
        <a class="hl-btn hl-btn--primary hl-btn--lg" href="${authLinks.login(null)}">로그인</a>
      </div>${pointsNote}`,
    );
  }
  const sum = pointsSummary(view.items, view.total);
  const hint = !sum.count ? '챌린지가 열리면 여기에 포인트가 쌓여요.' : sum.completed === sum.count ? '모든 챌린지를 완료했어요! 🎉' : `남은 챌린지를 끝내면 ${formatPoints(sum.remainingPoints)}을 더 받을 수 있어요.`;
  render(
    host,
    html`<div class="hl-ch-points" data-total="${sum.total}">
      <div class="hl-ch-points__main">
        <span class="hl-ch-points__label">${raw(extraIcon('star'))}내 포인트</span>
        <div class="hl-ch-points__value" id="myPoints"><span>${sum.total.toLocaleString('ko-KR')}</span><span class="hl-ch-points__unit">점</span></div>
        <p class="hl-ch-points__hint">${sum.count ? `${sum.count}개 중 ${sum.completed}개 완료 · ` : ''}${hint}</p>
      </div>
      ${sum.count ? html`<div><span class="hl-ring hl-ch-points__ring" style="--value: ${sum.percent}" role="img" aria-label="완료 ${sum.completed}/${sum.count}"><span class="hl-ring__label">${sum.completed}/${sum.count}</span></span></div>` : ''}
    </div>${pointsNote}`,
  );
}

const sectionId = (id) => `cat-${id}`;

/** "완료 n / 전체 m" for a signed-in visitor, else just how many challenges the section has. */
const sectionCount = (s) => (view.signedIn ? `완료 ${s.completed} / ${s.total}` : `${s.total}개`);

/** Shortcut chips (one per section, jump + expand) and the fold-all switch; only when there is more than one section. */
function jumpBar(sections) {
  const allFolded = sections.every((s) => view.collapsed.has(s.id));
  return html`<nav class="hl-ch-jump" aria-label="구간 바로가기">
    ${sections.map(
      (s) => html`<a class="hl-ch-jump__chip" href="#${sectionId(s.id)}" data-act="jump" data-cat="${s.id}"><span class="hl-ch-jump__ico" aria-hidden="true">${raw(icon(s.icon))}</span><span class="hl-ch-jump__label">${s.label}</span><span class="hl-ch-jump__count">${view.signedIn ? `${s.completed}/${s.total}` : s.total}</span></a>`,
    )}
    <button class="hl-ch-jump__all" type="button" data-act="fold-all">${allFolded ? '모두 펼치기' : '모두 접기'}</button>
  </nav>`;
}

/** One category: title row (folds the cards away) + the cards in `order`. */
function section(s) {
  const folded = view.collapsed.has(s.id);
  const id = sectionId(s.id);
  const percent = s.total ? Math.round((s.completed / s.total) * 100) : 0;
  const complete = view.signedIn && s.completed === s.total;
  return html`<section class="hl-ch-sec" id="${id}" data-category="${s.id}" data-folded="${String(folded)}" aria-labelledby="${id}-title">
    <h3 class="hl-ch-sec__head" id="${id}-title">
      <button class="hl-ch-sec__toggle${view.signedIn ? '' : ' is-plain'}" type="button" data-act="toggle-cat" data-cat="${s.id}" aria-expanded="${String(!folded)}" aria-controls="${id}-body">
        <span class="hl-ch-sec__ico" aria-hidden="true">${raw(icon(s.icon))}</span>
        <span class="hl-ch-sec__title">${s.label}</span>
        ${view.signedIn ? html`<span class="hl-ch-sec__meter${complete ? ' is-complete' : ''}" aria-hidden="true"><span style="width: ${percent}%"></span></span>` : ''}
        <span class="hl-chip hl-ch-sec__count${complete ? ' hl-chip--green' : ''}" data-f="count">${complete ? raw(icon('check')) : ''}${sectionCount(s)}</span>
        <span class="hl-ch-sec__caret" aria-hidden="true">${raw(extraIcon('chevron-down'))}</span>
      </button>
    </h3>
    <div class="hl-ch-sec__body" id="${id}-body"${folded ? raw(' hidden') : ''}>
      <div class="hl-ch-grid">${s.items.map(card)}</div>
    </div>
  </section>`;
}

function renderList() {
  const items = view.items;
  listEl.setAttribute('aria-busy', 'false');
  $('#listCount').hidden = !items.length;
  $('#listCount').textContent = `${items.length}개`;
  $('#listSub').textContent = view.signedIn ? '끝낸 챌린지는 초록색으로 표시돼요.' : '로그인 없이 둘러보고, 시작할 때 로그인해요.';
  if (!items.length) {
    return render(listEl, emptyState({ iconName: 'sparkle', title: '아직 열린 챌린지가 없어요', text: '곧 새로운 챌린지가 올라올 거예요. 조금만 기다려 주세요.' }));
  }
  const sections = sectionsOf(items);
  render(listEl, html`${sections.length > 1 ? jumpBar(sections) : ''}<div class="hl-ch-secs">${sections.map(section)}</div>`);
}

function renderNotice({ message = '' } = {}) {
  const parts = [];
  if (view.accountsOff) parts.push(banner({ icon: 'info', title: '아직 계정 기능이 준비되지 않았어요', text: '챌린지 목록은 볼 수 있고, 시작은 준비되는 대로 열려요.' }));
  else if (!view.signedIn && auth.status().state === 'unconfigured') parts.push(banner({ icon: 'info', title: '로그인이 아직 설정되지 않았어요', text: '챌린지 목록은 볼 수 있고, 시작은 로그인이 준비되면 열려요.' }));
  if (view.progressFailed) {
    parts.push(banner({ tone: 'warn', icon: 'alert', title: '내 진행 상황을 불러오지 못했어요', text: message || '네트워크 연결을 확인하고 다시 시도해 주세요.', action: html`<button class="hl-btn hl-btn--secondary hl-btn--sm" type="button" data-act="retry">다시 시도</button>` }));
  }
  render('#notice', html`<div class="hl-stack" style="--hl-gap: 12px">${parts}</div>`);
}

function renderAll({ message } = {}) {
  renderUser();
  renderPoints();
  renderList();
  renderNotice({ message });
}

function renderFatal(error) {
  listEl.setAttribute('aria-busy', 'false');
  $('#listCount').hidden = true;
  render('#points', '');
  render('#notice', '');
  renderUser();
  const offline = error instanceof ApiError ? ['network', 'timeout'].includes(error.code) : navigator.onLine === false;
  render(
    listEl,
    emptyState({
      iconName: 'alert',
      title: '챌린지를 불러오지 못했어요',
      text: offline ? '인터넷 연결을 확인하고 다시 시도해 주세요.' : '잠시 후 다시 시도해 주세요.',
      action: html`<button class="hl-btn hl-btn--secondary" type="button" data-act="retry">다시 시도</button>`,
    }),
  );
}

/* ───────── data ───────── */

const goLogin = (reason) => location.replace(authLinks.login('challenges/', { reason }));

async function load({ silent = false } = {}) {
  const seq = ++loadSeq;
  if (!silent) {
    listEl.setAttribute('aria-busy', 'true');
    render(listEl, skeleton);
  }
  await auth.init();
  const signedIn = Boolean(auth.getAccount());

  const [labsResult, accountResult, listResult] = await Promise.allSettled([
    loadIndex({ force: true }),
    signedIn ? api.account.get() : Promise.resolve(null),
    signedIn ? api.challenges.list() : Promise.resolve(null),
  ]);
  if (seq !== loadSeq) return;

  const failure = [accountResult, listResult].find((r) => r.status === 'rejected')?.reason;
  if (failure instanceof ApiError && failure.status === 401) return goLogin('expired');

  Object.assign(view, { signedIn, accountsOff: false, account: null, items: [], total: 0, progressFailed: false, loadedAt: Date.now() });
  const labs = labsResult.status === 'fulfilled' ? labsResult.value.labs : null;

  if (failure instanceof ApiError && failure.code === 'accounts_disabled') {
    Object.assign(view, { signedIn: false, accountsOff: true });
  } else if (failure) {
    view.progressFailed = true;
  } else if (signedIn) {
    view.account = accountResult.value;
    view.items = mergeChallenges(listResult.value.challenges, labs);
    view.total = listResult.value.points.total;
  }

  if (!signedIn || view.accountsOff || view.progressFailed) {
    if (!labs) {
      if (view.progressFailed && failure) return renderFatal(failure);
      return renderFatal(labsResult.reason);
    }
    view.items = staticChallenges(labs);
  }

  renderAll({ message: failure instanceof ApiError ? failure.message : '' });
  if (view.signedIn && !view.progressFailed && view.account && !view.account.user.nickname) askNickname();
}

/* ───────── account UI ───────── */

const closeMenu = () => {
  const menu = $('#userMenu');
  if (!menu || menu.hidden) return;
  menu.hidden = true;
  $('#userBtn')?.setAttribute('aria-expanded', 'false');
};
const toggleMenu = () => {
  const menu = $('#userMenu');
  if (!menu) return;
  menu.hidden = !menu.hidden;
  $('#userBtn').setAttribute('aria-expanded', String(!menu.hidden));
  if (!menu.hidden) $('[role="menuitem"]', menu)?.focus();
};

async function editNickname({ first = false } = {}) {
  const current = view.account?.user?.nickname ?? '';
  const result = await openFormModal({
    title: first ? '닉네임을 정해 볼까요?' : '닉네임 바꾸기',
    description: first ? '챌린지에서 나를 부르는 이름이에요. 다른 사람에게는 보이지 않고, 나중에 언제든 바꿀 수 있어요.' : '1~20자로 입력해 주세요. 다른 사람에게는 보이지 않아요.',
    fields: html`<label class="hl-field"><span class="hl-label">닉네임</span><input class="hl-input" name="nickname" type="text" autocomplete="nickname" placeholder="예: 민지" value="${current}" data-autofocus /><span class="hl-hint">1~20자</span></label><p class="hl-ch-pickup">${raw(icon('info'))}<span><b>기념품을 받을 때 말씀해 주실 닉네임으로 정해 주세요.</b> 수령할 때 이 닉네임으로 확인해요.</span></p>`,
    submitLabel: '저장',
    cancelLabel: first ? '나중에' : '취소',
    onSubmit: async (data, form) => {
      const checked = validateNickname(data.get('nickname'));
      if (checked.error) throw new Error(checked.error.message);
      try {
        return await api.account.update({ nickname: checked.value });
      } catch (error) {
        if (error?.code === 'nickname_taken') form.elements.nickname?.focus();
        throw new Error(error?.message || '잠시 후 다시 시도해 주세요.');
      }
    },
  });
  if (result && result !== true) {
    view.account = result;
    renderUser();
    toast('닉네임을 저장했어요.', { tone: 'success' });
  }
}

function askNickname() {
  try {
    if (sessionStorage.getItem(NICK_ASKED)) return;
    sessionStorage.setItem(NICK_ASKED, '1');
  } catch {}
  setTimeout(() => editNickname({ first: true }), 350);
}

async function logout() {
  try {
    await auth.signOut();
  } catch (error) {
    console.error(error);
    await auth.signOut({ local: true }).catch(() => {});
  }
  if (auth.mode() !== 'mock') return; // Entra: already on its way to the Microsoft sign-out page
  toast('로그아웃했어요.', { tone: 'info' });
  load();
}

async function restartAndStart(id, button) {
  button.classList.add('is-loading');
  try {
    await api.challenges.restart(id);
    location.assign(labLinks(id).challenge);
  } catch (error) {
    button.classList.remove('is-loading');
    if (error instanceof ApiError && error.status === 401) return goLogin('expired');
    toast(error?.message || '잠시 후 다시 시도해 주세요.', { tone: 'error' });
  }
}

/* ───────── category sections ───────── */

const sectionEl = (id) => $$('.hl-ch-sec', listEl).find((el) => el.dataset.category === id);

/** Folds/unfolds one section in place (no re-render, so focus and scroll stay) and remembers it in view.collapsed. */
function setFolded(id, folded) {
  if (folded) view.collapsed.add(id);
  else view.collapsed.delete(id);
  const sec = sectionEl(id);
  if (!sec) return;
  sec.dataset.folded = String(folded);
  $('[data-act="toggle-cat"]', sec).setAttribute('aria-expanded', String(!folded));
  $('.hl-ch-sec__body', sec).hidden = folded;
}

function commitFolds() {
  saveCollapsed(COLLAPSED_KEY, view.collapsed);
  const all = $('[data-act="fold-all"]', listEl);
  if (all) all.textContent = $$('.hl-ch-sec', listEl).every((sec) => sec.dataset.folded === 'true') ? '모두 펼치기' : '모두 접기';
}

function toggleSection(id) {
  setFolded(id, !view.collapsed.has(id));
  commitFolds();
}

function foldAll() {
  const ids = $$('.hl-ch-sec', listEl).map((sec) => sec.dataset.category);
  const fold = !ids.every((id) => view.collapsed.has(id));
  for (const id of ids) setFolded(id, fold);
  commitFolds();
}

function jumpTo(id) {
  setFolded(id, false);
  commitFolds();
  sectionEl(id)?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
}

/* ───────── events ───────── */

on(document, 'click', '[data-act]', (event, el) => {
  const act = el.dataset.act;
  if (act === 'menu') return toggleMenu();
  if (act === 'retry') return load();
  closeMenu();
  if (act === 'toggle-cat') return toggleSection(el.dataset.cat);
  if (act === 'fold-all') return foldAll();
  if (act === 'jump') {
    event.preventDefault();
    return jumpTo(el.dataset.cat);
  }
  if (act === 'nickname') return editNickname();
  if (act === 'logout') return logout();
  if (act === 'restart-start') return restartAndStart(el.dataset.id, el);
});
document.addEventListener('click', (event) => {
  if (!event.target.closest?.('.hl-ch-user')) closeMenu();
});
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && !$('#userMenu')?.hidden) {
    closeMenu();
    $('#userBtn')?.focus();
  }
});
// a thumbnail that fails to load falls back to the gradient placeholder behind it
document.addEventListener('error', (event) => event.target instanceof HTMLImageElement && event.target.closest('.hl-ch-card__thumb') && event.target.remove(), true);
window.addEventListener('hl:unauthorized', (event) => event.detail?.role === 'user' && goLogin('expired'));
window.addEventListener('pageshow', (event) => event.persisted && load({ silent: true }));
document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && Date.now() - view.loadedAt > REFRESH_AFTER_MS && load({ silent: true }));
window.addEventListener('online', () => $('[data-act="retry"]') && load());

load();
