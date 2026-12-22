import { api } from '../assets/js/shared/api-client.js';
import { classModeOn } from '../assets/js/shared/features.js';
import { hasToken } from '../assets/js/shared/token-store.js';
import { icon } from '../assets/js/shared/icons.js';
import { $, html, on, param, raw, render } from '../assets/js/shared/dom.js';
import { pageLinks, siteUrl } from '../assets/js/shared/registry.js';
import { formatMinutes } from '../assets/js/shared/format.js';
import { startPolling } from '../assets/js/shared/poll.js';
import { confirmDialog, toast } from '../assets/js/shared/ui.js';
import { banner, emptyState, initialOf, loadLabMap, mountChrome, toneOf } from '../portal/kit.js';
import { JOIN_ERRORS, NICKNAME_MAX, nicknameSuggestions, validateNickname } from './validate.js';

mountChrome();

const POLL_MS = 5000;
const stage = $('#stage');
const wantedClass = param('class');
let filterLab = param('lab');
let labMap = new Map();
let poller = null;
let redirectTimer = null;
let resume = null;
const state = { classes: [], loaded: false, selectedId: null, sig: '', busy: false, classNotice: false };

const labUrl = (classId) => siteUrl(`lab/?class=${encodeURIComponent(classId)}`);
const stopPoll = () => {
  poller?.stop();
  poller = null;
};

function setHead(titleHtml, lead) {
  $('#pageTitle').innerHTML = titleHtml;
  $('#pageLead').textContent = lead;
}

function go(url) {
  clearTimeout(redirectTimer);
  location.assign(url);
}

/* ───────── join form ───────── */

function showForm({ notice = '' } = {}) {
  stopPoll();
  clearTimeout(redirectTimer);
  Object.assign(state, { classes: [], loaded: false, selectedId: null, sig: '' });
  setHead('어떤 클래스에<br />참여할까요?', '강사가 열어 둔 클래스를 고르고, 닉네임만 정하면 바로 시작해요.');
  stage.setAttribute('aria-busy', 'false');
  render(
    stage,
    html`<form id="joinForm" class="jn-fieldset" style="gap: 28px" novalidate>
      <div id="notice">${notice}</div>
      <div id="liveNotice"></div>
      <section class="jn-step" aria-labelledby="step1">
        <h2 class="jn-step__title" id="step1"><span class="jn-step__no">1</span>클래스 고르기</h2>
        <div id="filterRow"></div>
        <div id="classes"><span class="hl-skeleton" style="height: 76px; border-radius: 20px"></span></div>
      </section>
      <section class="jn-step" id="nickStep" aria-labelledby="step2" hidden>
        <h2 class="jn-step__title" id="step2"><span class="jn-step__no">2</span>닉네임 정하기</h2>
        <div class="hl-card jn-nick">
          <div class="hl-field">
            <label class="hl-label" for="nick">닉네임</label>
            <input class="hl-input" id="nick" name="nickname" type="text" autocomplete="nickname" autocapitalize="off" spellcheck="false" placeholder="예: 민지, 코파일럿러" aria-describedby="nickHint" />
            <div class="jn-nick__row"><span class="hl-hint" id="nickHint">강사 화면에 이 이름으로 보여요.</span><span class="jn-count" id="nickCount">0/${NICKNAME_MAX}</span></div>
          </div>
          <div class="jn-suggest" id="suggest" hidden></div>
        </div>
      </section>
      <div class="jn-cta" id="cta" hidden>
        <div id="formError" role="alert"></div>
        <button class="hl-btn hl-btn--primary hl-btn--lg hl-btn--block hl-btn--glow" id="submit" type="submit">참여하기</button>
        <p>닉네임은 강사 화면에 그대로 보여요.</p>
      </div>
    </form>`,
  );
  poller = startPolling(refreshClasses, {
    interval: POLL_MS,
    onError: (error) => {
      if (!state.loaded) renderListError(error);
      else render('#liveNotice', banner({ tone: 'warn', icon: 'alert', title: '목록을 새로고치지 못했어요', text: '자동으로 다시 시도하는 중이에요.' }));
    },
  });
}

async function refreshClasses() {
  const { classes } = await api.classes.listOpen();
  const first = !state.loaded;
  const hadAny = !first && visibleClasses().length > 0;
  state.loaded = true;
  state.classes = classes;
  if (!state.classNotice) $('#liveNotice')?.replaceChildren();

  const visible = visibleClasses();
  if (state.selectedId && !classes.some((c) => c.id === state.selectedId)) {
    state.selectedId = null;
    if (!first) toast('선택한 클래스의 참여가 닫혔어요', { tone: 'warn' });
  }
  if (!state.selectedId && !hadAny) {
    const wanted = wantedClass && visible.find((c) => c.id === wantedClass);
    if (wanted) state.selectedId = wanted.id;
    else if (visible.length === 1) state.selectedId = visible[0].id;
  }
  const invited = Boolean(wantedClass) && !classes.some((c) => c.id === wantedClass);
  if (first && invited) {
    state.classNotice = true;
    render('#liveNotice', banner({ tone: 'warn', icon: 'lock', title: '초대받은 클래스가 지금은 참여를 받지 않아요', text: visible.length ? '아래에서 다른 클래스를 고르거나, 강사에게 참여를 열어 달라고 부탁해 보세요.' : '강사가 참여를 열면 이 화면에 바로 나타나요.' }));
  } else if (!invited && state.classNotice) {
    state.classNotice = false;
    $('#liveNotice').replaceChildren();
  }

  if (first || computeSig() !== state.sig) {
    state.sig = computeSig();
    renderClasses();
    if (first && state.selectedId) $('#nick')?.focus();
  }
}

function computeSig() {
  return JSON.stringify([visibleClasses().map((c) => [c.id, c.title, c.labId]), filterLab, state.selectedId]);
}

function visibleClasses() {
  return filterLab ? state.classes.filter((c) => c.labId === filterLab) : state.classes;
}

function renderListError(error) {
  render(
    '#classes',
    html`<div class="jn-empty">
      <div class="kit-art">${raw(icon('alert'))}</div>
      <h2>클래스 목록을 불러오지 못했어요</h2>
      <p>${error.message}</p>
      <button class="hl-btn hl-btn--secondary" type="button" data-act="reload">다시 시도</button>
    </div>`,
  );
}

function renderClasses() {
  const list = visibleClasses();
  const hasHidden = filterLab && state.classes.length > list.length;
  const nickStep = $('#nickStep');
  const cta = $('#cta');
  nickStep.hidden = !list.length;
  cta.hidden = !list.length;

  render(
    '#filterRow',
    filterLab && list.length
      ? html`<div class="jn-filter"><span class="hl-chip hl-chip--blue">${labMap.get(filterLab)?.title ?? '선택한 주제'}</span>${hasHidden ? html`<button class="hl-btn hl-btn--ghost hl-btn--sm" type="button" data-act="clear-lab">다른 주제도 보기</button>` : ''}</div>`
      : '',
  );

  if (!list.length) {
    render(
      '#classes',
      html`<div class="jn-empty kit-pop">
        <div class="kit-art">${raw(icon('lock'))}</div>
        <h2>지금 참여할 수 있는 클래스가 없어요</h2>
        <p>강사가 참여를 열면 여기에 바로 나타나요. 이 화면을 켜 두면 자동으로 확인해요.</p>
        <span class="jn-live"><span class="jn-live__dot"></span>자동으로 확인하는 중</span>
        <button class="hl-btn hl-btn--secondary" type="button" data-act="reload">지금 확인하기</button>
        ${hasHidden ? html`<button class="hl-btn hl-btn--ghost" type="button" data-act="clear-lab">다른 주제 클래스 보기</button>` : ''}
      </div>`,
    );
    return;
  }

  const groups = new Map();
  for (const lab of labMap.values()) if (list.some((c) => c.labId === lab.id)) groups.set(lab.id, []);
  for (const c of list) {
    if (!groups.has(c.labId)) groups.set(c.labId, []);
    groups.get(c.labId).push(c);
  }
  render(
    '#classes',
    html`<fieldset class="jn-fieldset">
      <legend class="hl-sr-only">참여할 클래스</legend>
      ${[...groups.entries()].map(([labId, items]) => {
        const lab = labMap.get(labId);
        const sub = lab ? `섹션 ${lab.totals.sections}개 · ${formatMinutes(lab.totals.estMinutes)}` : '';
        return html`<div class="jn-group">
          <div class="jn-group__head"><h3 class="jn-group__title">${lab?.title ?? items[0].labTitle ?? labId}</h3></div>
          <div class="jn-group__list">${items.map(
            (c) => html`<label class="kit-choice jn-class">
              <input class="kit-choice__input" type="radio" name="class" value="${c.id}" ${c.id === state.selectedId ? 'checked' : ''} />
              <span class="kit-choice__lead">${raw(icon('users'))}</span>
              <span class="kit-choice__body"><span class="kit-choice__title">${c.title}</span><br /><span class="kit-choice__sub">${sub || c.labTitle}</span></span>
              <span class="kit-choice__check">${raw(icon('check'))}</span>
            </label>`,
          )}</div>
        </div>`;
      })}
    </fieldset>`,
  );
}

/* ───────── nickname + submit ───────── */

const hint = (text = '', error = false) => {
  const el = $('#nickHint');
  if (!el) return;
  el.textContent = text || '강사 화면에 이 이름으로 보여요.';
  el.className = `hl-hint${error ? ' hl-hint--error' : ''}`;
  $('#nick').setAttribute('aria-invalid', String(error));
};
const formError = (message = '') => {
  const el = $('#formError');
  if (!el) return;
  render(el, message ? banner({ tone: 'error', icon: 'alert', title: message }) : '');
};
const suggest = (value) => {
  const box = $('#suggest');
  const options = value ? nicknameSuggestions(value) : [];
  box.hidden = !options.length;
  render(box, options.length ? html`<span class="hl-hint">이런 이름은 어때요?</span>${options.map((o) => html`<button type="button" data-suggest="${o}">${o}</button>`)}` : '');
};

function onNickInput() {
  const { length, error } = validateNickname($('#nick').value);
  const count = $('#nickCount');
  count.textContent = `${length}/${NICKNAME_MAX}`;
  count.classList.toggle('is-over', length > NICKNAME_MAX);
  suggest('');
  if (error && error.code !== 'empty') hint(error.message, true);
  else hint();
  formError();
}

async function submit(event) {
  event.preventDefault();
  if (state.busy) return;
  if (!state.selectedId) {
    formError('참여할 클래스를 먼저 골라 주세요.');
    $('.kit-choice__input')?.focus();
    return;
  }
  const { value, error } = validateNickname($('#nick').value);
  if (error) {
    hint(error.message, true);
    $('#nick').focus();
    return;
  }
  const btn = $('#submit');
  const cls = state.classes.find((c) => c.id === state.selectedId);
  state.busy = true;
  btn.classList.add('is-loading');
  formError();
  try {
    const { participant } = await api.classes.join(state.selectedId, value);
    showDone(participant, cls);
  } catch (e) {
    handleJoinError(e, value);
  } finally {
    state.busy = false;
    btn.classList.remove('is-loading');
  }
}

function handleJoinError(error, value) {
  switch (error.code) {
    case 'nickname_taken':
      hint('이미 쓰고 있는 닉네임이에요. 다른 이름을 써 주세요.', true);
      suggest(value);
      $('#nick').focus();
      break;
    case 'bad_request':
      hint(error.message, true);
      $('#nick').focus();
      break;
    case 'enrollment_closed':
    case 'not_found':
    case 'class_archived':
      formError(JOIN_ERRORS[error.code]);
      poller?.trigger();
      break;
    default:
      formError(JOIN_ERRORS[error.code] ?? error.message);
  }
}

/* ───────── done / resume ───────── */

function showDone(participant, cls) {
  stopPoll();
  const url = labUrl(cls?.id ?? state.selectedId);
  setHead('참여가 끝났어요', '이제 실습 화면으로 이동해요.');
  render(
    stage,
    html`<section class="hl-card jn-card kit-pop" aria-label="참여 완료">
      <span class="hl-avatar kit-avatar kit-t${toneOf(participant.nickname)}">${initialOf(participant.nickname)}</span>
      <h2>${participant.nickname}님, 환영해요!</h2>
      <div class="jn-card__meta">
        ${cls ? html`<span class="hl-chip hl-chip--blue">${cls.title}</span><span class="hl-chip">${cls.labTitle}</span>` : ''}
      </div>
      <p>강사가 섹션을 열어 주는 순서대로 진행해요. 준비가 되면 바로 시작할 수 있어요.</p>
      <div class="jn-card__actions"><a class="hl-btn hl-btn--primary hl-btn--lg hl-btn--glow" href="${url}">실습 화면으로 가기</a></div>
      <span class="jn-redirect"><span class="hl-spinner"></span>잠시 후 자동으로 이동해요</span>
    </section>`,
  );
  redirectTimer = setTimeout(() => go(url), 1600);
}

function showResume(snapshot) {
  stopPoll();
  const { class: cls, participant: p } = snapshot;
  const archived = cls.archived;
  const otherClass = Boolean(wantedClass) && wantedClass !== cls.id;
  setHead('다시 오셨네요,<br />이어서 할까요?', archived ? '이 기기에 남아 있던 클래스는 이미 종료됐어요.' : '이 기기에 남아 있는 참여 기록을 찾았어요.');
  stage.setAttribute('aria-busy', 'false');
  const cont = html`<a class="hl-btn hl-btn--primary hl-btn--lg ${otherClass ? '' : 'hl-btn--glow'}" href="${labUrl(cls.id)}" data-act="continue">이어서 하기</a>`;
  const contSecondary = html`<a class="hl-btn hl-btn--secondary" href="${labUrl(cls.id)}" data-act="continue">이어서 하기 (${cls.title})</a>`;
  render(
    stage,
    html`<section class="hl-card jn-card kit-pop" aria-label="이어하기">
      <span class="hl-avatar kit-avatar kit-t${toneOf(p.nickname)}">${initialOf(p.nickname)}</span>
      <h2>${p.nickname}님</h2>
      <div class="jn-card__meta">
        <span class="hl-chip hl-chip--blue">${cls.title}</span>
        <span class="hl-chip">${cls.labTitle}</span>
        <span class="hl-chip ${p.status === 'finished' ? 'hl-chip--green' : ''}">${p.status === 'finished' ? '모두 완료' : `진도 ${p.progress.percent}%`}</span>
      </div>
      ${archived ? banner({ tone: 'warn', icon: 'archive', title: '종료된 클래스예요', text: '더 이상 진행할 수 없어요. 다른 클래스에 참여해 보세요.' }) : ''}
      ${otherClass && !archived ? html`<p>초대받은 다른 클래스가 있어요. 새로 참여하면 이 기기의 기록은 로그아웃돼요.</p>` : html`<p>지금까지 진행한 곳에서 바로 이어서 할 수 있어요.</p>`}
      <div class="jn-card__actions">
        ${archived ? '' : otherClass ? html`<button class="hl-btn hl-btn--primary hl-btn--lg hl-btn--glow" type="button" data-act="switch">새 클래스에 참여하기</button>${contSecondary}` : html`${cont}<button class="hl-btn hl-btn--secondary" type="button" data-act="restart">처음부터 다시 하기</button>`}
        ${archived ? html`<button class="hl-btn hl-btn--primary hl-btn--lg" type="button" data-act="switch">다른 클래스에 참여하기</button>` : otherClass ? '' : html`<button class="hl-btn hl-btn--ghost" type="button" data-act="switch">다른 닉네임으로 참여하기</button>`}
      </div>
    </section>`,
  );
  resume = snapshot;
}

async function restart() {
  const p = resume.participant;
  const ok = await confirmDialog({ title: '처음부터 다시 할까요?', body: `지금까지의 진도(${p.progress.percent}%)가 0%로 돌아가요. 닉네임은 그대로예요.`, confirmLabel: '처음부터', danger: true });
  if (!ok) return;
  try {
    await api.me.restart();
    go(labUrl(resume.class.id));
  } catch (error) {
    toast(JOIN_ERRORS[error.code] ?? error.message, { tone: 'error' });
  }
}

async function switchIdentity() {
  const p = resume.participant;
  const ok = await confirmDialog({ title: '다른 닉네임으로 참여할까요?', body: `이 기기에서 '${p.nickname}'(으)로 참여한 기록이 로그아웃돼요. 강사 화면에는 이전 닉네임이 남아 있을 수 있어요.`, confirmLabel: '다른 닉네임으로 참여' });
  if (!ok) return;
  api.me.leave();
  resume = null;
  showForm();
}

/* ───────── events + boot ───────── */

on(stage, 'submit', '#joinForm', submit);
on(stage, 'input', '#nick', onNickInput);
on(stage, 'change', 'input[name="class"]', (_e, input) => {
  state.selectedId = input.value;
  state.sig = computeSig();
  formError();
});
on(stage, 'click', '[data-suggest]', (_e, btn) => {
  $('#nick').value = btn.dataset.suggest;
  onNickInput();
  $('#nick').focus();
});
on(stage, 'click', '[data-act="reload"]', () => {
  render('#classes', html`<span class="hl-skeleton" style="height: 76px; border-radius: 20px"></span>`);
  poller?.trigger();
});
on(stage, 'click', '[data-act="clear-lab"]', () => {
  filterLab = null;
  const url = new URL(location.href);
  url.searchParams.delete('lab');
  history.replaceState(null, '', url);
  state.sig = '';
  if (state.loaded) refreshClasses().catch(() => {});
});
on(stage, 'click', '[data-act="restart"]', restart);
on(stage, 'click', '[data-act="switch"]', switchIdentity);
on(stage, 'click', '[data-act="resume-retry"]', start);

async function start() {
  stage.setAttribute('aria-busy', 'true');
  labMap = await loadLabMap();
  if (hasToken('student')) {
    try {
      showResume(await api.me.get());
      return;
    } catch (error) {
      if (error.status !== 401) {
        showForm({ notice: banner({ tone: 'warn', icon: 'alert', title: '이전 참여 기록을 확인하지 못했어요', text: error.message, action: html`<button class="hl-btn hl-btn--secondary hl-btn--sm" type="button" data-act="resume-retry">다시 확인</button>` }) });
        return;
      }
    }
  }
  showForm();
}

/* Class mode hidden (HL_CONFIG.features.classMode off): an old class link or the bookmarked /join/ lands on a short pointer to the challenge hub. */
function showClassClosed() {
  document.title = '챌린지 안내 · 핸즈온 랩';
  $('.kit-eyebrow').textContent = '안내';
  setHead('지금은 챌린지만<br />열려 있어요', '클래스 참여는 지금 받지 않아요. 챌린지에 도전해 포인트를 모아 보세요.');
  stage.setAttribute('aria-busy', 'false');
  render(
    stage,
    emptyState({
      iconName: 'sparkle',
      title: '챌린지로 시작해 보세요',
      text: '10분 안팎의 챌린지를 끝까지 해내면 포인트를 받아요. 이메일로 로그인하면 진행 상황이 저장돼요.',
      action: html`<a class="hl-btn hl-btn--primary hl-btn--lg" id="toChallenges" href="${pageLinks.hub()}">챌린지 보러 가기</a>`,
    }),
  );
}

if (classModeOn()) start();
else showClassClosed();
