import { api } from '../assets/js/shared/api-client.js';
import { icon } from '../assets/js/shared/icons.js';
import { $, $$, html, on, raw, render } from '../assets/js/shared/dom.js';
import { siteUrl } from '../assets/js/shared/registry.js';
import { relativeTime, formatMinutes } from '../assets/js/shared/format.js';
import { startPolling } from '../assets/js/shared/poll.js';
import { toast } from '../assets/js/shared/ui.js';
import { banner, emptyState, labChip, openFormModal } from '../portal/kit.js';

const POLL_MS = 5000;

const enrollChip = (c) =>
  c.archived
    ? html`<span class="hl-chip">종료됨</span>`
    : c.enrollmentOpen
      ? html`<span class="hl-chip hl-chip--green hl-chip--pulse"><span class="hl-chip__dot"></span>참여 받는 중</span>`
      : html`<span class="hl-chip hl-chip--outline">참여 닫힘</span>`;

function classCard(c) {
  const counts = c.statusCounts ?? {};
  const total = c.participantCount ?? 0;
  const done = counts.finished ?? 0;
  const pct = total ? Math.round((done / total) * 100) : 0;
  const waiting = counts.waiting_gate ?? 0;
  return html`<a class="hl-card hl-card--interactive adm-cc" href="?class=${encodeURIComponent(c.id)}" data-nav data-class="${c.id}">
    <div>${enrollChip(c)}</div>
    <div class="adm-cc__main">
      <div class="adm-cc__text">
        <h4 class="adm-cc__title">${c.title}</h4>
        <p class="adm-cc__sub">${c.labTitle} · ${relativeTime(c.createdAt)} 만듦</p>
      </div>
      <div class="adm-cc__ring" title="완료한 수강생 비율">
        <div class="hl-ring" style="--value: ${pct}" role="img" aria-label="완료율 ${pct}%"><span class="hl-ring__label">${pct}%</span></div>
        <small>완료율</small>
      </div>
    </div>
    <div class="adm-cc__foot">
      <span class="hl-chip hl-chip--blue">${raw(icon('users'))}${total}명 참여</span>
      ${done ? html`<span class="hl-chip hl-chip--green">완료 ${done}명</span>` : ''}
      ${waiting ? html`<span class="hl-chip hl-chip--amber">대기 ${waiting}명</span>` : ''}
      ${c.helpCount > 0 ? html`<span class="hl-chip hl-chip--amber adm-cc__hand" data-f="help-count">${raw(icon('hand'))}손 든 학생 ${c.helpCount}명</span>` : ''}
    </div>
  </a>`;
}

const skeleton = html`<div class="adm-skel-grid" aria-hidden="true">${[0, 1, 2].map(
  () => html`<div class="adm-skel-card"><span class="hl-skeleton hl-skeleton--text" style="width: 40%"></span><span class="hl-skeleton hl-skeleton--title"></span><span class="hl-skeleton hl-skeleton--text" style="width: 70%"></span></div>`,
)}</div>`;

export function mountHome({ root, labMap, focusLab, navigate }) {
  const labs = [...labMap.values()];
  let tab = 'active';
  let data = null;
  let lastSig = '';
  let poller = null;
  let failures = 0;

  render(
    root,
    html`<div class="adm-stack">
      <div class="adm-hello">
        <div class="adm-hello__copy">
          <span class="kit-eyebrow">강사 관리</span>
          <h1 class="kit-title">오늘은 어떤 주제로 시작할까요?</h1>
          <p class="kit-lead">주제를 고르면 새 클래스가 만들어져요. 참여를 열고 링크를 공유하면 수강생이 들어와요.</p>
        </div>
        <button class="hl-btn hl-btn--primary hl-btn--lg hl-btn--glow" type="button" id="newClass">${raw(icon('plus'))}새 클래스 만들기</button>
      </div>
      <div id="homeBanner"></div>
      <section class="hl-stack" style="--hl-gap: 20px" aria-labelledby="topicsTitle">
        <div class="kit-sechead">
          <div><h2 id="topicsTitle">주제 고르기</h2><p>한 주제에 하나의 핸즈온 랩이 있어요.</p></div>
        </div>
        <div class="adm-topics" id="topics"></div>
      </section>
      <section class="hl-stack" style="--hl-gap: 20px" aria-labelledby="classesTitle">
        <div class="adm-tabs-row">
          <h2 id="classesTitle">내 클래스</h2>
          <div class="hl-tabs" role="tablist" aria-label="클래스 보기">
            <button class="hl-tab" role="tab" type="button" id="tab-active" data-tab="active" aria-selected="true" aria-controls="classes">진행 중<span class="adm-tab-count" data-count="active">0</span></button>
            <button class="hl-tab" role="tab" type="button" id="tab-archived" data-tab="archived" aria-selected="false" aria-controls="classes" tabindex="-1">종료됨<span class="adm-tab-count" data-count="archived">0</span></button>
          </div>
        </div>
        <div id="classes" role="tabpanel" aria-labelledby="tab-active"></div>
      </section>
      <div id="demoTools"></div>
    </div>`,
  );

  const renderTopics = () => {
    const activeByLab = new Map();
    for (const c of data?.active ?? []) activeByLab.set(c.labId, (activeByLab.get(c.labId) ?? 0) + 1);
    if (!labs.length) {
      render('#topics', html`<div style="grid-column: 1 / -1">${banner({ tone: 'warn', icon: 'alert', title: '주제 목록을 불러오지 못했어요', text: 'labs/index.json 을 확인해 주세요.' })}</div>`);
      return;
    }
    render(
      '#topics',
      html`${labs.map(
        (lab) => html`<article class="hl-card adm-topic ${lab.id === focusLab ? 'is-focus' : ''}" data-lab="${lab.id}">
          <div class="adm-topic__thumb">
            ${lab.thumbnail ? html`<img src="${siteUrl(lab.thumbnail)}" alt="" loading="lazy" />` : ''}
            <span class="adm-topic__badge">${labChip(lab)}</span>
          </div>
          <div class="adm-topic__body">
            <h3 class="adm-topic__title">${lab.title}</h3>
            <div class="adm-topic__meta">
              <span class="hl-chip hl-chip--blue">섹션 ${lab.totals.sections}개</span>
              <span class="hl-chip">${raw(icon('clock'))}${formatMinutes(lab.totals.estMinutes)}</span>
              ${data ? html`<span class="hl-chip ${activeByLab.get(lab.id) ? 'hl-chip--green' : 'hl-chip--outline'}">진행 중 클래스 ${activeByLab.get(lab.id) ?? 0}개</span>` : ''}
            </div>
          </div>
          <button class="hl-btn ${lab.id === focusLab ? 'hl-btn--primary hl-btn--glow' : 'hl-btn--secondary'}" type="button" data-create="${lab.id}">이 주제로 클래스 만들기</button>
        </article>`,
      )}`,
    );
  };

  const renderClasses = () => {
    $$('[data-count]', root).forEach((n) => (n.textContent = String(data?.[n.dataset.count]?.length ?? 0)));
    const box = $('#classes', root);
    if (!data) return render(box, skeleton);
    const list = data[tab];
    if (!list.length) {
      return render(
        box,
        tab === 'active'
          ? emptyState({
              iconName: 'users',
              title: '아직 진행 중인 클래스가 없어요',
              text: '주제를 고르고 새 클래스를 만들어 보세요. 수강생 링크는 바로 만들어져요.',
              action: html`<button class="hl-btn hl-btn--primary" type="button" data-create="${focusLab ?? labs[0]?.id ?? ''}">첫 클래스 만들기</button>`,
            })
          : emptyState({ iconName: 'archive', title: '종료된 클래스가 없어요', text: '클래스를 종료하면 이곳에 보관돼요. 언제든 다시 열 수 있어요.' }),
      );
    }
    const groups = new Map();
    for (const lab of labs) groups.set(lab.id, { title: lab.title, items: [] });
    for (const c of list) {
      if (!groups.has(c.labId)) groups.set(c.labId, { title: c.labTitle || c.labId, items: [] });
      groups.get(c.labId).items.push(c);
    }
    render(
      box,
      html`<div class="adm-stack" style="gap: 32px">${[...groups.entries()]
        .filter(([, g]) => g.items.length)
        .map(
          ([labId, g]) => html`<section class="adm-group" aria-label="${g.title}">
            <div class="adm-group__head">
              <h3 class="adm-group__title">${g.title}<span class="hl-chip hl-chip--blue">${g.items.length}개</span></h3>
              ${tab === 'active' && labMap.has(labId) ? html`<button class="hl-btn hl-btn--ghost hl-btn--sm" type="button" data-create="${labId}">${raw(icon('plus'))}이 주제로 추가</button>` : ''}
            </div>
            <div class="adm-cards">${g.items.map(classCard)}</div>
          </section>`,
        )}</div>`,
    );
  };

  const renderAll = () => {
    renderTopics();
    renderClasses();
  };

  const showError = (error) => {
    if (!data) render('#classes', '');
    render(
      '#homeBanner',
      banner({
        tone: 'error',
        icon: 'alert',
        title: data ? '목록을 새로고치지 못했어요' : '클래스 목록을 불러오지 못했어요',
        text: data ? `${error.message} 마지막으로 불러온 내용을 보여 드리고 있어요.` : error.message,
        action: html`<button class="hl-btn hl-btn--secondary hl-btn--sm" type="button" data-retry>다시 시도</button>`,
      }),
    );
  };

  async function load() {
    const [active, archived] = await Promise.all([api.admin.listClasses({ archived: false }), api.admin.listClasses({ archived: true })]);
    const next = { active: active.classes, archived: archived.classes };
    const sig = JSON.stringify(next);
    failures = 0;
    render('#homeBanner', '');
    data = next;
    if (sig !== lastSig) {
      lastSig = sig;
      renderAll();
    }
  }

  async function createClass(labId) {
    if (!labs.length) return toast('만들 수 있는 주제가 없어요.', { tone: 'error' });
    const initial = labMap.has(labId) ? labId : labs[0].id;
    const today = new Date();
    const defaultTitle = (lab) => `${today.getMonth() + 1}월 ${today.getDate()}일 ${lab.title}`.slice(0, 60);
    const choice = (lab) => html`<label class="kit-choice">
      <input class="kit-choice__input" type="radio" name="lab" value="${lab.id}" ${lab.id === initial ? 'checked' : ''} />
      <span class="kit-choice__lead">${raw(icon('layers'))}</span>
      <span class="kit-choice__body"><span class="kit-choice__title">${lab.title}</span><br /><span class="kit-choice__sub">섹션 ${lab.totals.sections}개 · ${formatMinutes(lab.totals.estMinutes)}</span></span>
      <span class="kit-choice__check">${raw(icon('check'))}</span>
    </label>`;
    const result = openFormModal({
      title: '새 클래스 만들기',
      description: '이름을 정하고 주제를 골라 주세요. 수강생 참여는 만든 뒤에 직접 열어요.',
      submitLabel: '만들기',
      fields: html`<div class="hl-field">
          <label class="hl-label" for="newTitle">클래스 이름</label>
          <input class="hl-input" id="newTitle" name="title" type="text" maxlength="60" autocomplete="off" placeholder="예: 11월 Copilot 교육" value="${defaultTitle(labMap.get(initial))}" data-autofocus data-auto="1" />
        </div>
        <fieldset class="adm-fieldset">
          <legend class="hl-label">주제</legend>
          <div class="hl-stack hl-gap-3">${labs.map(choice)}</div>
        </fieldset>`,
      onSubmit: async (form) => {
        const title = String(form.get('title') ?? '').trim();
        if (!title) throw new Error('클래스 이름을 입력해 주세요.');
        if ([...title].length > 60) throw new Error('클래스 이름은 60자 이하로 입력해 주세요.');
        const lab = String(form.get('lab') ?? '');
        if (!lab) throw new Error('주제를 골라 주세요.');
        return (await api.admin.createClass({ title, labId: lab })).class;
      },
    });
    const dialog = $('.kit-modal');
    const titleInput = $('#newTitle', dialog);
    titleInput.addEventListener('input', () => (titleInput.dataset.auto = '0'));
    dialog.addEventListener('change', (event) => {
      if (event.target.name === 'lab' && titleInput.dataset.auto === '1') titleInput.value = defaultTitle(labMap.get(event.target.value));
    });
    const created = await result;
    if (created?.id) {
      toast('클래스를 만들었어요. 참여를 열면 수강생이 들어올 수 있어요.', { tone: 'success', duration: 4000 });
      navigate(`?class=${encodeURIComponent(created.id)}`);
    }
  }

  const offs = [
    on(root, 'click', '[data-create]', (_e, btn) => createClass(btn.dataset.create)),
    on(root, 'click', '#newClass', () => createClass(focusLab)),
    on(root, 'click', '[data-retry]', () => poller?.trigger()),
    on(root, 'click', '[data-tab]', (_e, btn) => setTab(btn.dataset.tab, true)),
    on(root, 'keydown', '[data-tab]', (event, btn) => {
      if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
      event.preventDefault();
      setTab(btn.dataset.tab === 'active' ? 'archived' : 'active', true);
    }),
  ];

  function setTab(next, focus = false) {
    tab = next;
    $$('[data-tab]', root).forEach((b) => {
      const on = b.dataset.tab === tab;
      b.setAttribute('aria-selected', String(on));
      b.tabIndex = on ? 0 : -1;
      if (on && focus) b.focus();
    });
    $('#classes', root).setAttribute('aria-labelledby', `tab-${tab}`);
    renderClasses();
  }

  if (api.mode() === 'mock') {
    render(
      '#demoTools',
      html`<div class="adm-demo">
        <div><strong>데모 도구</strong><p>목(mock) 모드에서만 보여요. 가상 수강생이 들어 있는 클래스를 만들어 화면을 미리 볼 수 있어요.</p></div>
        <button class="hl-btn hl-btn--secondary hl-btn--sm" type="button" id="seedDemo">데모 클래스 만들기</button>
      </div>`,
    );
    offs.push(
      on(root, 'click', '#seedDemo', async (_e, btn) => {
        btn.classList.add('is-loading');
        try {
          const mock = await api.devtools();
          const id = await mock.seedDemo({ labId: focusLab ?? undefined });
          toast('데모 클래스를 만들었어요', { tone: 'success' });
          navigate(`?class=${encodeURIComponent(id)}`);
        } catch (error) {
          toast(error.message, { tone: 'error' });
        } finally {
          btn.classList.remove('is-loading');
        }
      }),
    );
  }

  renderAll();
  poller = startPolling(load, {
    interval: POLL_MS,
    onError: (error) => {
      failures += 1;
      if (error.status !== 401 && (failures >= 2 || !data)) showError(error);
    },
  });

  return {
    destroy() {
      poller?.stop();
      offs.forEach((off) => off());
    },
  };
}
