import { api } from '../assets/js/shared/api-client.js';
import { icon } from '../assets/js/shared/icons.js';
import { $, $$, html, on, raw, render } from '../assets/js/shared/dom.js';
import { siteUrl } from '../assets/js/shared/registry.js';
import { formatDate, relativeTime } from '../assets/js/shared/format.js';
import { startPolling } from '../assets/js/shared/poll.js';
import { confirmDialog, copyText, toast } from '../assets/js/shared/ui.js';
import { banner, emptyState, openFormModal } from '../portal/kit.js';
import { isHandUp, sectionStats, summarize } from './model.js';
import { createRoster } from './roster.js';

const enc = encodeURIComponent;
const TILES = [
  { id: 'all', key: 'joined', label: '참여', tone: '' },
  { id: 'working', key: 'working', label: '진행 중', tone: '' },
  { id: 'waiting', key: 'waiting', label: '기다리는 중', tone: 'amber' },
  { id: 'finished', key: 'finished', label: '완료', tone: 'green' },
  { id: 'hand', key: 'hands', label: '손 든 학생', tone: 'hand' },
  { id: 'stuck', key: 'stuck', label: '도움 필요', tone: 'red' },
];

export function mountClassView({ root, classId, labMap, navigate }) {
  const s = { cls: null, roster: [], serverTime: null, lastOk: 0, failures: 0, pending: 0, patchedAt: 0, stop: null, conn: 'live', bannerSig: '', hands: null };
  const resolving = new Set();
  const gateRows = new Map();
  let poller = null;
  let roster = null;
  let liveTimer = null;
  let destroyed = false;
  const offs = [];

  const backHref = location.pathname;
  render(
    root,
    html`<div class="adm-stack" style="gap: 20px">
      <a class="kit-link-quiet adm-back" href="${backHref}" data-nav>← 클래스 목록으로</a>
      <div id="cvLoading" class="adm-stack" style="gap: 20px" aria-busy="true">
        <div class="hl-card adm-head"><div class="adm-head__main"><span class="hl-skeleton hl-skeleton--text" style="width: 30%"></span><span class="hl-skeleton hl-skeleton--title"></span></div></div>
        <div class="adm-tiles">${[0, 1, 2, 3, 4].map(() => html`<span class="hl-skeleton" style="height: 92px; border-radius: 24px"></span>`)}</div>
        <span class="hl-skeleton" style="height: 320px; border-radius: 24px"></span>
      </div>
      <div id="cvMissing" hidden></div>
      <div id="cv" class="adm-stack" style="gap: 20px" hidden>
        <header class="hl-card adm-head">
          <div class="adm-head__main">
            <div class="hl-cluster" data-f="chips"></div>
            <h1 class="adm-head__title" data-f="title"></h1>
            <p class="adm-head__meta" data-f="meta"></p>
          </div>
          <div class="adm-head__actions">
            <span class="kit-live" data-f="live" data-state="live" role="status"><span class="kit-live__dot"></span><span data-f="liveText">실시간 연결 중</span></span>
            <button class="hl-btn hl-btn--secondary hl-btn--sm" type="button" data-act="rename">이름 바꾸기</button>
            <button class="hl-btn hl-btn--secondary hl-btn--sm" type="button" data-act="archive" data-f="archiveBtn">종료하기</button>
          </div>
        </header>
        <div class="hl-stack hl-gap-3" data-f="banners"></div>
        <div class="adm-layout">
          <section class="adm-tiles" aria-label="한눈에 보기">${TILES.map(
            (t) => html`<button type="button" class="adm-tile" data-tile="${t.id}" data-tone="${t.tone}" aria-pressed="false"><span class="adm-tile__label">${t.label}</span><span class="adm-tile__value" data-f="tile-${t.id}">0<small>명</small></span></button>`,
          )}</section>
          <aside class="adm-side">
            <section class="hl-card adm-enroll" data-f="enroll" aria-label="수강생 참여">
              <div class="adm-enroll__row">
                <div><div class="kit-eyebrow">수강생 참여</div><div class="adm-enroll__state" data-f="enrollState"></div></div>
                <input class="kit-switch" type="checkbox" role="switch" id="enrollToggle" aria-label="수강생 참여 받기" />
              </div>
              <p data-f="enrollText"></p>
            </section>
            <section class="hl-card adm-share" aria-label="수강생 초대 링크">
              <div><h3>수강생 초대 링크</h3><p>이 링크로 들어오면 이 클래스가 미리 선택돼요.</p></div>
              <div class="adm-share__box" data-f="link"></div>
              <div class="adm-share__actions">
                <button class="hl-btn hl-btn--primary" type="button" data-act="copy">${raw(icon('copy'))}링크 복사</button>
                <a class="hl-btn hl-btn--secondary" data-f="open" target="_blank" rel="noopener">수강생 화면 열기</a>
              </div>
              <p data-f="shareHint"></p>
            </section>
            <section class="hl-card adm-gates" aria-label="섹션 열기">
              <div class="adm-gates__head"><h3>섹션 열기</h3><p>열어 준 섹션까지만 수강생이 진행할 수 있어요. 자동으로 열리지 않아요.</p></div>
              <ul class="adm-gates__list" data-f="gates"></ul>
            </section>
          </aside>
          <section class="hl-card adm-roster" data-f="roster"></section>
        </div>
        <div data-f="demo"></div>
      </div>
    </div>`,
  );

  const f = (name) => $(`[data-f="${name}"]`, root);
  const labMeta = () => labMap.get(s.cls?.labId);
  const joinLink = () => siteUrl(`join/?lab=${enc(s.cls.labId)}&class=${enc(s.cls.id)}`);
  const stepTitles = new Map();

  roster = createRoster({
    host: f('roster'),
    onReset: (p) => resetParticipant(p),
    onRemove: (p) => removeParticipant(p),
    onResolve: (p) => resolveHand(p),
    onOpenEnrollment: () => patch({ enrollmentOpen: true }, { toggle: $('#enrollToggle', root) }),
    onFilter: (id) => $$('[data-tile]', root).forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.tile === id && id !== 'all'))),
  });

  /* ───────── painting ───────── */

  function paintHeader() {
    const c = s.cls;
    f('title').textContent = c.title;
    const hands = s.roster.filter(isHandUp).length;
    document.title = `${hands ? `(손 ${hands}) ` : ''}${c.title} · 강사 · 핸즈온 랩`;
    f('meta').textContent = `${formatDate(c.createdAt)} 만듦 · 참여 ${s.roster.length}명`;
    render(
      f('chips'),
      html`<span class="hl-chip hl-chip--blue">${c.labTitle}</span>${
        c.archived
          ? html`<span class="hl-chip">종료됨</span>`
          : c.enrollmentOpen
            ? html`<span class="hl-chip hl-chip--green hl-chip--pulse"><span class="hl-chip__dot"></span>참여 받는 중</span>`
            : html`<span class="hl-chip hl-chip--outline">참여 닫힘</span>`
      }`,
    );
    const btn = f('archiveBtn');
    btn.textContent = c.archived ? '다시 열기' : '종료하기';
    btn.dataset.act = c.archived ? 'unarchive' : 'archive';
  }

  function paintEnroll() {
    const c = s.cls;
    const toggle = $('#enrollToggle', root);
    toggle.checked = c.enrollmentOpen;
    toggle.disabled = c.archived;
    f('enroll').classList.toggle('is-open', c.enrollmentOpen);
    f('enrollState').textContent = c.archived ? '종료된 클래스' : c.enrollmentOpen ? '참여 받는 중' : '참여 닫힘';
    f('enrollText').textContent = c.archived
      ? '종료된 클래스는 참여를 받을 수 없어요. 다시 열면 이어서 쓸 수 있어요.'
      : c.enrollmentOpen
        ? '수강생이 초대 링크로 들어올 수 있어요. 이미 들어온 수강생은 닫아도 계속 진행해요.'
        : '새 수강생은 아직 들어올 수 없어요. 준비가 끝나면 켜 주세요.';
  }

  function paintShare() {
    const c = s.cls;
    f('link').textContent = joinLink();
    f('open').href = joinLink();
    f('shareHint').textContent = c.archived ? '종료된 클래스라 이 링크로는 들어올 수 없어요.' : c.enrollmentOpen ? '화면에 띄워 두거나 메신저로 보내 주세요.' : "지금은 참여가 닫혀 있어요. '수강생 참여'를 켜야 이 링크로 들어올 수 있어요.";
  }

  function buildGate(st, i) {
    const li = document.createElement('li');
    li.className = 'adm-gate';
    li.dataset.sec = st.id;
    li.innerHTML = `
      <span class="adm-gate__no">${i + 1}</span>
      <div class="adm-gate__body"><label class="adm-gate__title" for="gate-${i}"></label><div class="adm-gate__meta"></div></div>
      <input class="kit-switch" type="checkbox" role="switch" id="gate-${i}" />
      <div class="adm-gate__nudge" hidden><span></span><button class="hl-btn hl-btn--primary hl-btn--sm" type="button">지금 열기</button></div>`;
    li.querySelector('label').textContent = st.title;
    li.querySelector('input').dataset.gate = st.id;
    li.querySelector('button').dataset.openGate = st.id;
    return li;
  }

  function paintGates() {
    const stats = sectionStats(s.cls, s.roster);
    const list = f('gates');
    if (gateRows.size !== stats.length) {
      gateRows.clear();
      list.replaceChildren(
        ...stats.map((st, i) => {
          const li = buildGate(st, i);
          gateRows.set(st.id, li);
          return li;
        }),
      );
    }
    const metaSections = new Map((labMeta()?.sections ?? []).map((m) => [m.id, m]));
    for (const st of stats) {
      const li = gateRows.get(st.id);
      const input = $('input', li);
      if (!input.classList.contains('is-pending')) input.checked = st.open;
      input.disabled = s.cls.archived;
      li.classList.toggle('is-open', st.open);
      li.classList.toggle('is-waiting', !st.open && st.waiting > 0);
      const est = metaSections.get(st.id)?.estMinutes;
      render(
        $('.adm-gate__meta', li),
        html`${est ? html`<span class="hl-chip">${raw(icon('clock'))}약 ${est}분</span>` : ''}<span class="hl-chip ${st.allDone ? 'hl-chip--green' : 'hl-chip--outline'}">완료 ${st.completed}/${st.total}명</span>${st.waiting ? html`<span class="hl-chip hl-chip--amber">대기 ${st.waiting}명</span>` : ''}${st.active ? html`<span class="hl-chip hl-chip--blue">진행 ${st.active}명</span>` : ''}`,
      );
      const nudge = $('.adm-gate__nudge', li);
      const show = !st.open && !s.cls.archived && (st.nudge || st.waiting > 0);
      nudge.hidden = !show;
      if (show) {
        $('span', nudge).textContent = st.nudge
          ? st.waiting
            ? `앞 섹션을 모두 마쳤고 ${st.waiting}명이 기다려요. 열어 볼까요?`
            : '앞 섹션을 모두 마쳤어요. 이어서 열어 볼까요?'
          : `${st.waiting}명이 열리길 기다리고 있어요.`;
      }
    }
  }

  function paintTiles() {
    const sum = summarize(s.roster, s.serverTime);
    for (const t of TILES) {
      const el = f(`tile-${t.id}`);
      el.firstChild.textContent = String(sum[t.key]);
      el.classList.toggle('is-on', sum[t.key] > 0);
    }
  }

  function paintBanners() {
    const sig = `${s.cls.archived}|${s.conn}|${s.failures >= 2}`;
    if (sig === s.bannerSig) return;
    s.bannerSig = sig;
    render(
      f('banners'),
      html`${s.cls.archived ? banner({ tone: 'warn', icon: 'archive', title: '종료된 클래스예요', text: '수강생은 더 이상 진행할 수 없어요. 다시 열면 이어서 쓸 수 있어요.', action: html`<button class="hl-btn hl-btn--secondary hl-btn--sm" type="button" data-act="unarchive">다시 열기</button>` }) : ''}${
        s.failures >= 2
          ? banner({ tone: 'error', icon: 'alert', title: '서버와 연결이 불안정해요', text: '마지막으로 받은 정보를 보여 드리고 있어요. 자동으로 다시 시도하는 중이에요.', action: html`<button class="hl-btn hl-btn--secondary hl-btn--sm" type="button" data-act="retry">지금 다시 시도</button>` })
          : ''
      }`,
    );
  }

  function paintLive() {
    const live = f('live');
    live.dataset.state = s.conn;
    f('liveText').textContent = s.conn === 'live' ? `실시간 · ${relativeTime(s.lastOk)} 갱신` : s.conn === 'retry' ? '다시 연결하는 중…' : '연결이 끊겼어요';
  }

  function paintAll() {
    paintHeader();
    paintEnroll();
    paintShare();
    paintGates();
    paintTiles();
    paintBanners();
    paintLive();
    roster.update({ cls: s.cls, roster: s.roster, serverTime: s.serverTime, stepTitles, resolving });
  }

  /** A hand that was not up in the previous poll: a quiet toast (not on the first load, so opening a class is silent). */
  function announceHands() {
    const now = new Map(s.roster.filter(isHandUp).map((p) => [p.id, p]));
    const fresh = s.hands ? [...now.values()].filter((p) => !s.hands.has(p.id)) : [];
    s.hands = new Set(now.keys());
    if (!fresh.length) return;
    const names = fresh.length === 1 ? `${fresh[0].nickname}님이` : `${fresh[0].nickname}님 외 ${fresh.length - 1}명이`;
    toast(`${names} 손을 들었어요`, { tone: 'warn', duration: 4500 });
  }

  async function resolveHand(p) {
    if (resolving.has(p.id)) return;
    resolving.add(p.id);
    s.pending += 1;
    paintAll();
    try {
      const { participant } = await api.admin.resolveHelp(classId, p.id);
      const i = s.roster.findIndex((x) => x.id === p.id);
      if (i >= 0 && participant) s.roster[i] = participant;
      toast(`${p.nickname}님의 도움 요청을 해결로 표시했어요`, { tone: 'success' });
    } catch (error) {
      if (error.status !== 401) toast(error.message, { tone: 'error' });
    } finally {
      resolving.delete(p.id);
      s.pending -= 1;
      s.patchedAt = Date.now();
      if (!destroyed && s.cls) {
        s.hands = new Set(s.roster.filter(isHandUp).map((x) => x.id));
        paintAll();
        poller?.trigger();
      }
    }
  }

  /* ───────── data ───────── */

  function apply(data) {
    s.cls = data.class;
    s.roster = data.roster;
    s.serverTime = data.serverTime;
    stepTitles.clear();
    for (const sec of labMeta()?.sections ?? []) for (const step of sec.steps ?? []) stepTitles.set(step.id, step.title);
    if (f('demo') && !f('demo').dataset.ready) mountDemo();
    $('#cvLoading', root).hidden = true;
    $('#cv', root).hidden = false;
    announceHands();
    paintAll();
  }

  async function fetchOnce() {
    const startedAt = Date.now();
    const data = await api.admin.getClass(classId);
    s.failures = 0;
    s.conn = 'live';
    s.lastOk = Date.now();
    if (s.pending > 0 || startedAt < s.patchedAt) return;
    apply(data);
  }

  function showMissing() {
    poller?.stop();
    $('#cvLoading', root).hidden = true;
    $('#cv', root).hidden = true;
    const box = $('#cvMissing', root);
    box.hidden = false;
    render(box, emptyState({ iconName: 'alert', title: '클래스를 찾을 수 없어요', text: '삭제됐거나 주소가 잘못됐을 수 있어요.', action: html`<a class="hl-btn hl-btn--primary" href="${backHref}" data-nav>클래스 목록으로</a>` }));
  }

  async function patch(body, { toggle } = {}) {
    s.pending += 1;
    toggle?.classList.add('is-pending');
    try {
      const { class: c } = await api.admin.updateClass(classId, body);
      s.cls = { ...s.cls, ...c };
      return true;
    } catch (error) {
      if (error.status !== 401) toast(error.message, { tone: 'error' });
      return false;
    } finally {
      s.pending -= 1;
      s.patchedAt = Date.now();
      toggle?.classList.remove('is-pending');
      if (!destroyed && s.cls) {
        paintAll();
        poller?.trigger();
      }
    }
  }

  async function resetParticipant(p) {
    const ok = await confirmDialog({ title: `${p.nickname}님의 진도를 초기화할까요?`, body: '지금까지의 진행도와 오답·힌트 기록이 모두 지워져요. 닉네임은 그대로 유지돼요.', confirmLabel: '초기화', danger: true });
    if (!ok) return;
    try {
      await api.admin.resetParticipant(classId, p.id);
      toast(`${p.nickname}님의 진도를 초기화했어요`, { tone: 'success' });
      poller?.trigger();
    } catch (error) {
      if (error.status !== 401) toast(error.message, { tone: 'error' });
    }
  }

  async function removeParticipant(p) {
    const ok = await confirmDialog({ title: `${p.nickname}님을 내보낼까요?`, body: '이 수강생은 바로 로그아웃되고 더 이상 진행할 수 없어요. 같은 닉네임으로 다시 들어올 수는 있어요.', confirmLabel: '내보내기', danger: true });
    if (!ok) return;
    try {
      await api.admin.removeParticipant(classId, p.id);
      toast(`${p.nickname}님을 내보냈어요`, { tone: 'success' });
      poller?.trigger();
    } catch (error) {
      if (error.status !== 401) toast(error.message, { tone: 'error' });
    }
  }

  async function rename() {
    const updated = await openFormModal({
      title: '클래스 이름 바꾸기',
      submitLabel: '저장',
      fields: html`<div class="hl-field"><label class="hl-label" for="renameTitle">클래스 이름</label><input class="hl-input" id="renameTitle" name="title" type="text" maxlength="60" autocomplete="off" value="${s.cls.title}" data-autofocus /></div>`,
      onSubmit: async (form) => {
        const title = String(form.get('title') ?? '').trim();
        if (!title) throw new Error('클래스 이름을 입력해 주세요.');
        if ([...title].length > 60) throw new Error('클래스 이름은 60자 이하로 입력해 주세요.');
        if (title === s.cls.title) return s.cls;
        s.pending += 1;
        try {
          return (await api.admin.updateClass(classId, { title })).class;
        } finally {
          s.pending -= 1;
          s.patchedAt = Date.now();
        }
      },
    });
    if (updated) {
      s.cls = { ...s.cls, ...updated };
      paintAll();
      toast('이름을 바꿨어요', { tone: 'success' });
      poller?.trigger();
    }
  }

  async function archive(next) {
    if (next) {
      const ok = await confirmDialog({ title: '이 클래스를 종료할까요?', body: '종료하면 참여가 닫히고 수강생은 더 이상 진행할 수 없어요. 기록은 남아 있고 나중에 다시 열 수 있어요.', confirmLabel: '종료하기', danger: true });
      if (!ok) return;
    }
    if (await patch({ archived: next })) toast(next ? '클래스를 종료했어요' : '클래스를 다시 열었어요', { tone: 'success' });
  }

  async function toggleGate(input) {
    const id = input.dataset.gate;
    const open = input.checked;
    const st = sectionStats(s.cls, s.roster).find((x) => x.id === id);
    if (!open && st?.active > 0) {
      const ok = await confirmDialog({ title: '이 섹션을 다시 닫을까요?', body: `${st.active}명이 이 섹션을 진행 중이에요. 닫으면 다음 클릭부터 막혀요.`, confirmLabel: '닫기', danger: true });
      if (!ok) {
        input.checked = true;
        return;
      }
    }
    input.classList.add('is-pending');
    await patch({ gates: { [id]: open } }, { toggle: input });
  }

  /* ───────── events ───────── */

  const enrollToggle = $('#enrollToggle', root);
  enrollToggle.addEventListener('change', async () => {
    const wantOpen = enrollToggle.checked;
    if (await patch({ enrollmentOpen: wantOpen }, { toggle: enrollToggle })) {
      toast(wantOpen ? '참여를 열었어요. 이제 수강생이 들어올 수 있어요.' : '참여를 닫았어요.', { tone: 'success' });
    }
  });
  offs.push(
    on(root, 'change', '[data-gate]', (_e, input) => toggleGate(input)),
    on(root, 'click', '[data-open-gate]', async (_e, btn) => {
      const input = $(`[data-gate="${CSS.escape(btn.dataset.openGate)}"]`, root);
      if (await patch({ gates: { [btn.dataset.openGate]: true } }, { toggle: input })) toast('섹션을 열었어요', { tone: 'success' });
    }),
    on(root, 'click', '[data-tile]', (_e, btn) => roster.setFilter(roster.filter === btn.dataset.tile ? 'all' : btn.dataset.tile)),
    on(root, 'click', '[data-act="rename"]', rename),
    on(root, 'click', '[data-act="archive"]', () => archive(true)),
    on(root, 'click', '[data-act="unarchive"]', () => archive(false)),
    on(root, 'click', '[data-act="retry"]', () => poller?.trigger()),
    on(root, 'click', '[data-act="reload"]', () => {
      $('#cvMissing', root).hidden = true;
      $('#cvLoading', root).hidden = false;
      poller?.trigger();
    }),
    on(root, 'click', '[data-act="copy"]', async () => {
      const ok = await copyText(joinLink());
      toast(ok ? '링크를 복사했어요' : '복사하지 못했어요. 링크를 직접 선택해 주세요.', { tone: ok ? 'success' : 'error' });
    }),
  );

  function mountDemo() {
    f('demo').dataset.ready = '1';
    if (api.mode() !== 'mock') return;
    render(
      f('demo'),
      html`<div class="adm-demo-tools">
        <div><strong>데모 도구</strong><br />데모 클래스의 가상 수강생을 자동으로 움직여요. (목 모드 전용)</div>
        <label class="hl-switch"><input class="hl-switch__input" type="checkbox" id="simToggle" />시뮬레이션</label>
      </div>`,
    );
    $('#simToggle', root).addEventListener('change', async (event) => {
      if (event.target.checked) s.stop = (await api.devtools()).simulate({ classId, everyMs: 1500 });
      else s.stop?.();
    });
  }

  liveTimer = setInterval(() => s.cls && paintLive(), 1000);
  poller = startPolling(fetchOnce, {
    interval: window.HL_CONFIG?.pollMs || 2000,
    onError: (error) => {
      if (error.status === 401) return;
      if (error.status === 404) return showMissing();
      s.failures += 1;
      s.conn = s.failures >= 4 ? 'offline' : 'retry';
      if (!s.cls) {
        $('#cvLoading', root).hidden = true;
        const box = $('#cvMissing', root);
        box.hidden = false;
        render(box, emptyState({ iconName: 'alert', title: '클래스를 불러오지 못했어요', text: error.message, action: html`<button class="hl-btn hl-btn--primary" type="button" data-act="reload">다시 시도</button>` }));
        return;
      }
      paintBanners();
      paintLive();
    },
  });

  return {
    destroy() {
      destroyed = true;
      poller?.stop();
      clearInterval(liveTimer);
      s.stop?.();
      roster.destroy();
      offs.forEach((off) => off());
    },
  };
}
