import { clamp, sleep } from '../js/shared/dom.js';
import { icon } from '../js/shared/icons.js';
import { labAssetUrl } from '../js/shared/registry.js';
import { confirmDialog, copyText, toast } from '../js/shared/ui.js';
import { Guide, copyTextFor } from './guide.js';
import { HELP_TEXT, helpBlock, helpLabel } from './help.js';
import { buildModel, matchInput } from './model.js';
import { openPopup } from './popup.js';
import { screens } from './screens.js';
import { Stage } from './stage.js';

const MISS_MESSAGES = ['앗, 거기가 아니에요', '반짝이는 곳을 눌러 보세요', '조금만 더 찾아봐요', '괜찮아요, 다시 해봐요'];
const FX_MS = 420;
const reducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
const inBox = (p, [x, y, w, h]) => p.x >= x && p.x <= x + w && p.y >= y && p.y <= y + h;
const emptyStats = () => ({ ms: 0, misses: 0, hints: 0, sections: {} });
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[ch]);

/* Learner's view preferences (not progress): guide collapsed on wide screens, zoom on small ones. Remembered per browser. */
const UI_KEY = 'hl.player.ui.v1';
const readUi = () => {
  try {
    return JSON.parse(localStorage.getItem(UI_KEY)) || {};
  } catch {
    return {};
  }
};
const writeUi = (patch) => {
  try {
    localStorage.setItem(UI_KEY, JSON.stringify({ ...readUi(), ...patch }));
  } catch {}
};
const ZOOM_STEPS = [1, 2, 3];
/* phones/tablets in portrait start zoomed in: a 1440px capture squeezed into ~390px has tap targets of a few pixels */
const defaultZoom = () => (window.matchMedia?.('(max-width: 900px) and (pointer: coarse)').matches ? 2 : 1);

/**
 * createPlayer(rootEl, { lab, mode, startCursor, onEvent, ... }) — strict click-through player.
 *
 *  lab           lab.json object (validated; throws LabError when unplayable)
 *  mode          'solo' | 'class'
 *  startCursor   done-action count | {sectionId, stepId, actionIndex} | null (= finished)
 *  onEvent(ev)   ev = { type: 'action'|'miss'|'hint'|'sectionComplete'|'labComplete', sectionId, stepId, actionIndex, at, ... }
 *                May return a Promise. For 'action' the player waits for it before advancing (reject = not accepted).
 *                A scroll action (kind 'scroll') is one 'action' like any other; scroll positions are never reported. A 'miss' inside a scroll window carries x/y in
 *                content coordinates and space: 'content'.
 *  onPersist({done, stats})   called after every state change worth saving
 *  onRestart()   async; when set (or in solo) a "처음부터 다시" button is offered
 *  onHelp(raised)  class mode: async; sends the raise-hand request and resolves { help, serverTime } (rejects with the ApiError).
 *                The button shows the server's answer only. help = initial state ({ raised, count, lastResolvedAt, ... }); player.setHelp() feeds later polls.
 *  stats         initial { ms, misses, hints, sections }
 *  openSections  class mode: array/Set of gate-open section ids (omit = all open)
 *  assetUrl(rel) image URL resolver (default labs/<id>/<rel>)
 *  resumePrompt  solo: ask before resuming (default true)
 */
export function createPlayer(root, options) {
  return new Player(root, options).api;
}

class Player {
  constructor(root, options) {
    this.opts = { mode: 'solo', resumePrompt: true, ...options };
    this.model = buildModel(this.opts.lab);
    this.mode = ['class', 'challenge'].includes(this.opts.mode) ? this.opts.mode : 'solo';
    this.outcome = this.opts.outcome ?? null; // challenge mode: what the host says about the finished run (first time / again / too fast), see setOutcome()
    this.root = root;
    this.assetUrl = this.opts.assetUrl || ((rel) => labAssetUrl(this.model.lab.id, rel));
    this.stats = { ...emptyStats(), ...(this.opts.stats || {}), sections: { ...(this.opts.stats?.sections || {}) } };
    this.done = this.model.indexOf(this.opts.startCursor === undefined ? 0 : this.opts.startCursor);
    this.open = this.opts.openSections ? new Set(this.opts.openSections) : null;
    this.archived = Boolean(this.opts.archived);
    this.view = { kind: 'live' };
    this.hold = null;
    this.pickPhase = 0;
    this.actionMisses = 0;
    this.hintUsed = false;
    this.hintVisible = false;
    this.busy = false;
    this.pending = null;
    this.gen = 0;
    this.clock = null;
    this.frameKey = '';
    this.destroyed = false;
    this.lastMissToast = null;
    this.introSeen = new Set();
    this.popup = null; // the open action popup (openPopup controller)
    this.pendingPopup = null; // an action with a popup was just accepted: shown once the next screen is on
    this.helpEnabled = this.mode === 'class' && typeof this.opts.onHelp === 'function';
    this.help = { raised: false, since: null, count: 0, lastResolvedAt: null, busy: false, notice: null, stamp: 0 };
    this.helpTimer = null;
    this.helpNoticeTimer = null;
    if (this.helpEnabled && this.opts.help) this._setHelp(this.opts.help, null, { quiet: true });
    this._buildPages();

    this._buildDom();
    this._initTools();
    if (this.mode === 'solo' && this.opts.resumePrompt && this.done > 0 && this.done < this.model.total) this.hold = { kind: 'resume' };
    if (this.done >= this.model.total) this.hold = { kind: 'labDone' };

    this._onVisibility = () => this._clock(document.hidden ? null : this._clockSection());
    document.addEventListener('visibilitychange', this._onVisibility);
    this._onKey = (event) => {
      if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || this.archived) return;
      if (document.querySelector('.hl-modal') || this.popup) return;
      const target = event.target;
      if (target?.closest?.('input, textarea, select, [contenteditable="true"]')) return;
      if (event.key === 'Escape' && this.view.kind === 'review') this._exitReview();
      else if (event.key === '[') this._goPrev();
      else if (event.key === ']' && this.view.kind === 'review') this._goNext();
    };
    document.addEventListener('keydown', this._onKey);

    this.api = {
      el: root,
      model: this.model,
      getState: () => this._state(),
      getStats: () => this._statsCopy(),
      sync: (patch) => this._sync(patch),
      restart: () => this._restart(),
      setConnection: (state, message) => this._setConnection(state, message),
      setHelp: (help, serverTime) => this._setHelp(help, serverTime),
      reviewStep: (stepId) => this._reviewById(stepId),
      setOutcome: (outcome) => this._setOutcome(outcome),
      setNotice: (text) => this._setNotice(text),
      goBack: () => this._goPrev(),
      goForward: () => this._goNext(),
      destroy: () => this.destroy(),
    };
    this._render();
  }

  /* ───────── DOM ───────── */

  _buildDom() {
    const { root } = this;
    root.classList.add('pl');
    root.dataset.mode = this.mode;
    root.style.setProperty('--vw', String(this.model.viewport.w));
    root.style.setProperty('--vh', String(this.model.viewport.h));
    root.innerHTML = `
      <div class="pl-banner" data-pl="banner" role="status" hidden></div>
      <div class="pl-notice" data-pl="notice" role="note" hidden></div>
      <div class="pl-main" data-pl="main">
        <aside data-pl="guide"></aside>
        <section class="pl-stagecol" aria-label="학습 화면">
          <div data-pl="stage"></div>
          <div class="pl-stagefoot" data-pl="foot" hidden></div>
        </section>
      </div>
      <div class="pl-screen" data-pl="screen" hidden><div class="pl-screen__card hl-card" data-pl="screen-card"></div></div>
      <div class="hl-sr-only" aria-live="polite" data-pl="live"></div>`;
    const q = (k) => root.querySelector(`[data-pl="${k}"]`);
    this.mainEl = q('main');
    this.screenEl = q('screen');
    this.screenCard = q('screen-card');
    this.footEl = q('foot');
    this.bannerEl = q('banner');
    this.noticeEl = q('notice');
    this.liveEl = q('live');

    this.stage = new Stage(q('stage'), {
      viewport: this.model.viewport,
      assetUrl: this.assetUrl,
      onHit: (target) => this._hit(target),
      onOutside: (point) => this._outside(point),
      onDirection: (dir) => this._onDirection(dir),
      validateInput: (value) => this._cursor() && matchInput(this._cursor().action, value),
      onInputInvalid: () => this._miss({ reason: 'input' }),
    });
    this.guide = new Guide(q('guide'), {
      onHint: () => this._toggleHint(),
      onReviewStep: (g) => this._reviewByStart(g),
      onReviewIntro: (si) => this._reviewIntro(si),
      onPrev: () => this._goPrev(),
      onNext: () => this._goNext(),
      onResume: () => this._exitReview(),
      onPopup: (ai) => this._replayPopup(ai),
      onHelp: () => this._toggleHelp(),
      onRestart: () => this._restart(),
      canRestart: this._canRestart(),
    });
    this.screenCard.addEventListener('click', (event) => {
      const node = event.target.closest('[data-act]');
      if (node && !node.disabled) this._screenAction(node.dataset.act);
    });
    this.footEl.addEventListener('click', (event) => {
      const node = event.target.closest('[data-pager], [data-rev]');
      if (!node || node.disabled) return;
      if (node.dataset.rev === 'prev') this._goPrev();
      else if (node.dataset.rev === 'next') this._goNext();
      else if (node.dataset.rev === 'live') this._exitReview();
      else if (node.dataset.pager) this._page(node.dataset.pager === 'next' ? 1 : -1);
    });
  }

  /* the guide column and — for the collapsed guide — the "what to do now" bar inside the browser frame share one view model */
  _updateGuide() {
    const vm = this._guideModel();
    this.guide.update(vm);
    this._renderNow(vm);
    this._renderTools();
  }

  _renderNow(vm) {
    const el = this.stage.nowEl;
    const cur = vm.current;
    const sig = JSON.stringify([vm.review, vm.finished, cur?.label, cur?.kind, vm.peekCopy, vm.hint.shown, vm.hint.text, vm.percent, vm.totals]);
    if (el.dataset.sig === sig) return;
    el.dataset.sig = sig;
    const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[ch]);
    const chip = { click: 'hl-chip--blue', input: 'hl-chip--violet', filepick: 'hl-chip--amber', folderpick: 'hl-chip--amber', scroll: 'hl-chip--green' };
    const kind = { click: '클릭', input: '입력', filepick: '파일 선택', folderpick: '폴더 선택', scroll: '스크롤' };
    const meta = `<span class="pl-now__meta hl-nums">${vm.percent}% · 오답 ${vm.totals.misses} · 힌트 ${vm.totals.hints}</span>`;
    if (vm.review) {
      el.innerHTML = `<span class="hl-chip hl-chip--amber">복습 중이에요 · 읽기 전용</span><span class="pl-now__space"></span><button type="button" class="pl-tool" data-now="resume">${icon('play')}${vm.finished ? '완료 화면으로' : '지금 단계로 돌아가기'}</button>${meta}`;
    } else if (cur) {
      el.innerHTML = `
        <span class="hl-chip ${chip[cur.kind] || ''}">${kind[cur.kind] || ''}</span>
        <span class="pl-now__label" title="${esc(cur.label)}">${esc(cur.label)}</span>
        ${vm.hint.shown ? `<span class="pl-now__hint" role="note" title="${esc(vm.hint.text)}">${icon('bulb')}<span>${esc(vm.hint.text)}</span></span>` : '<span class="pl-now__space"></span>'}
        ${vm.peekCopy ? `<button type="button" class="pl-tool" data-now="copy" data-copy="${esc(vm.peekCopy)}" aria-label="입력할 내용 복사">${icon('copy')}복사</button>` : ''}
        <button type="button" class="pl-tool" data-now="hint" aria-expanded="${String(vm.hint.shown)}">${icon('bulb')}${vm.hint.shown ? '힌트 접기' : '힌트'}</button>
        ${meta}`;
    } else {
      el.innerHTML = meta;
    }
  }

  async _nowClick(event) {
    const node = event.target.closest('[data-now]');
    if (!node) return;
    const act = node.dataset.now;
    if (act === 'hint') this._toggleHint();
    else if (act === 'resume') this._exitReview();
    else if (act === 'copy' && (await copyText(node.dataset.copy))) toast('복사했어요', { tone: 'info', duration: 1400 });
  }

  /* ───────── view tools (guide toggle · full screen · zoom) ───────── */
  _initTools() {
    const saved = readUi();
    this.ui = { guide: saved.guide === 'min' ? 'min' : 'open', zoom: ZOOM_STEPS.includes(saved.zoom) ? saved.zoom : defaultZoom() };
    this._applyUi();
    const onTool = (event) => {
      const node = event.target.closest('[data-tool]');
      if (!node) return;
      const tool = node.dataset.tool;
      if (tool === 'prev') this._goPrev();
      else if (tool === 'popup') this._replayPopup(Number(node.dataset.ai));
      else if (tool === 'help') this._toggleHelp();
      else if (tool === 'guide') this._setGuide(this.ui.guide === 'min' ? 'open' : 'min');
      else if (tool === 'zoom') this._setZoom(ZOOM_STEPS[(ZOOM_STEPS.indexOf(this.ui.zoom) + 1) % ZOOM_STEPS.length]);
      else if (tool === 'full') this._toggleFullscreen();
    };
    this.stage.toolsEl.addEventListener('click', onTool);
    this.stage.guideToolEl.addEventListener('click', onTool);
    this.stage.nowEl.addEventListener('click', (event) => this._nowClick(event));
    this._onFullscreen = () => {
      document.documentElement.classList.toggle('pl-fs', Boolean(document.fullscreenElement));
      this._renderTools();
    };
    document.addEventListener('fullscreenchange', this._onFullscreen);
    this._onFullscreen();
  }

  _applyUi() {
    this.root.dataset.guide = this.ui.guide;
    this.stage.setZoom(this.ui.zoom);
    this._renderTools();
  }

  _setGuide(value) {
    this.ui.guide = value;
    writeUi({ guide: value });
    this._applyUi();
    this._say(value === 'min' ? '안내를 접었어요. 캡처 화면이 더 커졌어요.' : '안내를 펼쳤어요.');
  }

  _setZoom(value) {
    this.ui.zoom = value;
    writeUi({ zoom: value });
    this._applyUi();
    this._say(`화면 확대 ${value}배`);
  }

  async _toggleFullscreen() {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
    } catch {
      toast('이 브라우저에서는 전체 화면을 켤 수 없어요', { tone: 'warn' });
    }
  }

  _renderTools() {
    const el = this.stage?.toolsEl;
    if (!el) return;
    const collapsed = this.ui.guide === 'min';
    const full = Boolean(document.fullscreenElement);
    const next = ZOOM_STEPS[(ZOOM_STEPS.indexOf(this.ui.zoom) + 1) % ZOOM_STEPS.length];
    const fullLabel = full ? '전체 화면 끄기' : '전체 화면';
    const nav = this._nav();
    const help = this._helpModel();
    const popups = this._popups().filter((p) => p.ready);
    const key = `${collapsed}|${full}|${this.ui.zoom}|${nav.canPrev}|${nav.prevTitle}|${JSON.stringify(help)}|${popups.map((p) => p.ai)}`;
    this._renderGuideTool(collapsed);
    if (el.dataset.key === key) return;
    el.dataset.key = key;
    const popupTool = popups.length
      ? `<button type="button" class="pl-tool pl-tool--popup" data-tool="popup" data-ai="${popups[0].ai}" aria-haspopup="dialog" aria-label="${esc(popups.length > 1 ? `${popups[0].title} 다시 보기` : '설명 다시 보기')}" title="설명 다시 보기">${icon('info')}<span class="pl-tool__text">설명 다시 보기</span></button>`
      : '';
    const helpTool = help
      ? `<button type="button" class="pl-tool pl-tool--help${help.raised ? ' is-raised' : ''}" data-tool="help" aria-pressed="${String(help.raised)}" ${help.busy || help.locked ? 'disabled' : ''} aria-label="${help.raised ? '도움 요청 취소 (강사에게 알린 상태)' : '강사에게 도움 요청하기 (손들기)'}" title="${help.raised ? HELP_TEXT.tipRaised : HELP_TEXT.tip}">${icon('hand')}<span class="pl-tool__text">${helpLabel(help)}</span></button>`
      : '';
    el.innerHTML = `
      <button type="button" class="pl-tool pl-tool--prev" data-tool="prev" ${nav.canPrev ? '' : 'disabled'} aria-label="이전 단계로 돌아가기" title="${nav.canPrev ? `이전 단계: ${esc(nav.prevTitle)} ( [ 키 )` : '이전 단계가 없어요'}">${icon('arrow-left')}<span class="pl-tool__text">이전 단계</span></button>
      ${popupTool}
      ${helpTool}
      <button type="button" class="pl-tool pl-tool--zoom" data-tool="zoom" aria-label="화면 확대: 지금 ${this.ui.zoom}배, 누르면 ${next}배" title="화면 확대">${icon('zoom-in')}<span class="pl-tool__zoomval hl-nums">${this.ui.zoom}×</span></button>
      ${document.fullscreenEnabled ? `<button type="button" class="pl-tool pl-tool--full" data-tool="full" aria-pressed="${String(full)}" aria-label="${fullLabel}" title="${fullLabel}">${icon(full ? 'minimize' : 'maximize')}<span class="pl-tool__text">${fullLabel}</span></button>` : ''}`;
  }

  /* the guide toggle sits at the left end of the frame bar, next to the guide it folds; it is updated in place so keyboard focus stays on it */
  _renderGuideTool(collapsed) {
    const host = this.stage.guideToolEl;
    const label = collapsed ? '안내 펼치기' : '안내 접기';
    if (!host.firstElementChild) {
      host.innerHTML = `<button type="button" class="pl-tool pl-tool--guide" data-tool="guide">${icon('panel-left')}<span class="pl-tool__text"></span></button>`;
    }
    const button = host.firstElementChild;
    button.setAttribute('aria-expanded', String(!collapsed));
    button.setAttribute('aria-label', label);
    button.title = label;
    button.querySelector('.pl-tool__text').textContent = label;
  }

  _canRestart() {
    return this.mode === 'solo' || typeof this.opts.onRestart === 'function';
  }

  _say(text) {
    this.liveEl.textContent = '';
    requestAnimationFrame(() => (this.liveEl.textContent = text));
  }

  _setConnection(state, message) {
    const banner = this.bannerEl;
    clearTimeout(this.bannerTimer);
    if (state === 'offline') {
      banner.hidden = false;
      banner.className = 'pl-banner pl-banner--warn';
      banner.innerHTML = `<span class="pl-banner__spin"></span><span>${message || '연결이 불안정해요. 다시 연결하는 중이에요… 진행 상황은 연결되면 저장돼요.'}</span>`;
    } else if (state === 'online' && !banner.hidden) {
      banner.className = 'pl-banner pl-banner--ok';
      banner.innerHTML = `${icon('check-circle')}<span>다시 연결됐어요</span>`;
      this.bannerTimer = setTimeout(() => (banner.hidden = true), 1800);
    } else {
      banner.hidden = true;
    }
  }

  /* ───────── state helpers ───────── */

  _cursor() {
    return this.model.flat[this.done] || null;
  }

  _isOpen(si) {
    return !this.open || this.open.has(this.model.sections[si].id);
  }

  _statsCopy() {
    this._clock(this._clockSection());
    return JSON.parse(JSON.stringify(this.stats));
  }

  _sectionStats(id) {
    return (this.stats.sections[id] ||= { ms: 0, misses: 0, hints: 0, done: false });
  }

  _state() {
    const c = this._cursor();
    return {
      done: this.done,
      total: this.model.total,
      cursor: this.model.cursorAt(this.done),
      screen: this.root.dataset.phase,
      review: this.view.kind === 'review',
      finished: !c,
      stats: this._statsCopy(),
    };
  }

  _persist() {
    this.opts.onPersist?.({ done: this.done, stats: this._statsCopy() });
  }

  _event(type, c, extra = {}) {
    const base = c ? { sectionId: c.sectionId, stepId: c.stepId, actionIndex: c.ai } : {};
    return { type, ...base, at: new Date().toISOString(), ...extra };
  }

  _emit(event) {
    try {
      return Promise.resolve(this.opts.onEvent?.(event));
    } catch (error) {
      return Promise.reject(error);
    }
  }

  _fire(event) {
    this._emit(event).catch(() => {});
  }

  /* ───────── clock ───────── */

  _clockSection() {
    return this.root.dataset.phase === 'play' && !this.busy ? this._cursor()?.sectionId ?? null : null;
  }

  _clock(sectionId) {
    const now = Date.now();
    if (this.clock) {
      const ms = now - this.clock.t;
      this.stats.ms += ms;
      this._sectionStats(this.clock.sectionId).ms += ms;
    }
    this.clock = sectionId && !document.hidden ? { t: now, sectionId } : null;
  }

  /* ───────── rendering ───────── */

  _screenKind() {
    if (this.archived) return 'archived';
    if (this.view.kind === 'review') return this.view.introSi != null ? 'intro' : 'play';
    if (this.hold) return this.hold.kind;
    const c = this._cursor();
    if (!c) {
      this.hold = { kind: 'labDone' };
      return 'labDone';
    }
    if (!this._isOpen(c.si)) {
      this.hold = c.g === 0 ? { kind: 'ready' } : c.ti === 0 && c.ai === 0 ? { kind: 'sectionDone', si: c.si - 1 } : { kind: 'paused' };
      return this.hold.kind;
    }
    if (this._introPending(c)) return 'intro';
    return 'play';
  }

  _render() {
    if (this.destroyed || this.busy) return;
    // the instructor closed the gate of the section being revisited: leave the review instead of showing a closed section
    if (this.view.kind === 'review' && !this._isOpen(this.pages[this.view.page]?.si ?? 0)) this.view = { kind: 'live' };
    this.root.dataset.review = String(this.view.kind === 'review');
    const kind = this._screenKind();
    if (kind === 'play') this._showPlay().then(() => this._flushPopup()).catch((error) => console.error(error));
    else {
      this._showScreen(kind);
      this._flushPopup();
    }
  }

  _toggleScreen(showScreen) {
    this.mainEl.hidden = showScreen;
    this.screenEl.hidden = !showScreen;
  }

  _showScreen(kind) {
    this._clock(null);
    this.frameKey = '';
    this._toggleScreen(true);
    this.footEl.hidden = true;
    this.root.dataset.phase = kind;
    this.root.dataset.done = String(this.done);
    this.root.dataset.total = String(this.model.total);
    const { model } = this;
    const c = this._cursor();
    const sectionAt = (si) => model.sections[clamp(si, 0, model.sections.length - 1)];
    let content;
    if (kind === 'resume') {
      content = screens.resume({ lab: model.lab, percent: Math.round((this.done / model.total) * 100), stepTitle: c?.step.title });
    } else if (kind === 'sectionDone') {
      const si = this.hold?.si ?? 0;
      const section = sectionAt(si);
      const next = model.sections[si + 1];
      if (!next) return this._enterLabDone();
      content = screens.sectionDone({ section, stats: this._sectionStats(section.id), next, nextOpen: this._isOpen(si + 1), classMode: this.mode === 'class' });
    } else if (kind === 'labDone') {
      content =
        this.mode === 'challenge'
          ? screens.challengeDone({ lab: model.lab, outcome: this.outcome, stats: this._statsCopy(), canRestart: this._canRestart(), hubUrl: this.opts.hubUrl })
          : screens.labDone({
              lab: model.lab,
              sections: model.sections.map((s) => ({ title: s.title, ...this._sectionStats(s.id) })),
              stats: this._statsCopy(),
              canRestart: this._canRestart(),
            });
    } else if (kind === 'ready') {
      content = screens.ready({ lab: model.lab, section: model.sections[0], open: this._isOpen(0) });
    } else if (kind === 'paused') {
      content = screens.paused({ section: sectionAt(c?.si ?? 0), open: c ? this._isOpen(c.si) : true });
    } else if (kind === 'intro') {
      const review = this.view.kind === 'review';
      const section = review ? model.sections[this.view.introSi] : c.section;
      this.introKey = `${section.si}|${review}|${JSON.stringify(this._nav())}`;
      content = screens.intro({ section, no: section.si + 1, total: model.sections.length, intro: section.intro, review, nav: this._nav() });
    } else {
      content = screens.archived({ stats: this._statsCopy() });
    }
    const key = `${kind}|${this.hold?.si ?? ''}|${this.open ? [...this.open].sort().join(',') : '*'}|${kind === 'intro' ? this.introKey : ''}|${kind === 'labDone' && this.mode === 'challenge' ? JSON.stringify(this.outcome) : ''}`;
    if (this.screenKey !== key) {
      this.screenKey = key;
      this.screenCard.innerHTML = String(content);
      this.screenCard.dataset.kind = kind;
      this.screenCard.scrollTop = 0;
      this._say(this.screenCard.querySelector('.pl-screen__title')?.textContent || '');
      this._animateCounts();
    }
    this._fillHelpSlot();
  }

  /** Challenge mode: the host's word on how the finished run went ({ kind: 'first' | 'repeat' | 'tooFast' | 'done', points?, total? }). Re-renders the completion screen when it is showing. */
  _setOutcome(outcome) {
    this.outcome = outcome ?? null;
    if (this.root.dataset.phase === 'labDone') this._showScreen('labDone');
  }

  /** A calm one-line note above the stage (challenge mode: "이미 완료한 챌린지 · 다시 해도 포인트는 없어요"). null hides it. */
  _setNotice(text) {
    this.noticeEl.hidden = !text;
    this.noticeEl.textContent = text || '';
  }

  /** Numbers marked data-count-to count up from data-count-from (default 0) — skipped for reduced motion; the final value is already in the markup. */
  _animateCounts() {
    const nodes = [...this.screenCard.querySelectorAll('[data-count-to]')];
    if (!nodes.length || reducedMotion()) return;
    const start = performance.now();
    const DURATION = 1100;
    const tick = (now) => {
      if (this.destroyed || !nodes[0].isConnected) return;
      const t = Math.min(1, (now - start) / DURATION);
      const eased = 1 - (1 - t) ** 3;
      for (const node of nodes) {
        const to = Number(node.dataset.countTo);
        const from = Number(node.dataset.countFrom || 0);
        node.textContent = String(Math.round(from + (to - from) * eased));
      }
      if (t < 1) requestAnimationFrame(tick);
    };
    for (const node of nodes) node.textContent = node.dataset.countFrom || '0';
    requestAnimationFrame(tick);
  }

  _enterLabDone() {
    this.hold = { kind: 'labDone' };
    this._showScreen('labDone');
  }

  _guideModel() {
    const { model } = this;
    const review = this.view.kind === 'review';
    const live = this._cursor();
    const step = review ? model.steps[this.view.stepIdx] : (live || model.flat[model.total - 1]).step;
    const section = step.section;
    const states = step.actions.map((_, i) => {
      if (review || !live) return 'done';
      const g = step.start + i;
      return g < this.done ? 'done' : g === this.done ? 'current' : 'todo';
    });
    const current = !review && live ? live.action : null;
    const doneSteps = model.steps.filter((t) => t.start + t.total <= this.done).length;
    const outline = model.sections.map((s) => {
      const locked = !this._isOpen(s.si);
      const complete = s.start + s.total <= this.done;
      const introPage = this.pageOfIntro.get(s.si);
      return {
        id: s.id,
        title: s.title,
        si: s.si,
        locked,
        intro: s.intro ? { clickable: !locked && introPage < this._livePage() } : null,
        state: complete ? 'done' : live && live.si === s.si ? 'current' : 'todo',
        steps: s.steps.map((t) => {
          const done = t.start + t.total <= this.done;
          const isCurrent = live && live.step === t;
          return { g: t.start, title: t.title, state: done ? 'done' : isCurrent ? 'current' : 'todo', clickable: !locked && (done || isCurrent) };
        }),
      };
    });
    return {
      step,
      section,
      review,
      finished: !live,
      nav: this._nav(),
      stepNo: review ? model.steps.indexOf(step) + 1 : Math.min(doneSteps + 1, model.steps.length),
      stepTotal: model.steps.length,
      percent: Math.round((this.done / model.total) * 100),
      states,
      pickPhase: this.pickPhase,
      current,
      peekCopy: current ? copyTextFor(step, current) : null,
      hint: { text: current?.hint ?? '', shown: this.hintVisible },
      totals: { misses: this.stats.misses, hints: this.stats.hints },
      outline,
      canRestart: this._canRestart(),
      help: this._helpModel(),
      popups: this._popups(),
    };
  }

  _liveFrame(c) {
    const a = c.action;
    const base = { url: c.step.url, alt: `${c.step.title} 화면`, stepId: c.stepId };
    if (a.scroll) {
      // the target of a scroll region lives in content coordinates (the window moves it); kind "scroll" has no box, its window is what is highlighted
      const scroll = { region: a.scroll, label: a.label, arrow: this.actionMisses >= 2 };
      if (a.kind === 'scroll') return { ...base, img: a.img, scroll, target: { type: 'scroll', box: a.scroll.box, reveal: a.reveal, tolerancePx: a.tolerancePx, label: a.label, action: a } };
      return { ...base, img: a.img, scroll, target: { type: 'click', box: a.box, space: 'content', label: a.label } };
    }
    if (a.kind === 'click') return { ...base, img: a.img, target: { type: 'click', box: a.box, label: a.label } };
    if (a.kind === 'input') return { ...base, img: a.img, target: { type: 'input', box: a.box, label: a.label, action: a } };
    if (this.pickPhase === 0) return { ...base, img: a.img, target: { type: 'pick', box: a.box, label: a.label } };
    const confirm = a.choices.confirm;
    return { ...base, img: a.choices.selectedImg || a.img, target: { type: 'confirm', box: confirm.box, label: confirm.label || '확인' } };
  }

  async _showPlay() {
    this._toggleScreen(false);
    this.screenKey = '';
    const review = this.view.kind === 'review';
    this.root.dataset.phase = review ? 'review' : 'play';
    this._markState();
    if (review) this._clock(null);
    else this._clock(this._cursor().sectionId);
    this._updateGuide();

    const key = review ? `r|${this.view.stepIdx}|${this.view.frame}` : `p|${this.done}|${this.pickPhase}`;
    this.footEl.hidden = !review;
    if (review) this._renderPager();
    if (key === this.frameKey) return;
    this.frameKey = key;
    this.stage.setLocked(false);
    this.stage.setBusy(null);

    if (review) {
      await this.stage.show(this._reviewFrames(this.model.steps[this.view.stepIdx])[this.view.frame]);
    } else {
      const c = this._cursor();
      const ok = await this.stage.show(this._liveFrame(c));
      if (ok && key === this.frameKey) {
        this.stage.focusTarget();
        const a = c.action;
        const note = a.kind === 'scroll' ? ' 이 영역을 직접 스크롤해서 계속해요.' : a.scroll ? ' 이 영역은 스크롤할 수 있어요.' : '';
        this._say(`${c.step.title}. ${a.label}.${note}`);
      }
      this._preload();
    }
  }

  _markState() {
    const c = this._cursor();
    const d = this.root.dataset;
    d.done = String(this.done);
    d.total = String(this.model.total);
    d.stepId = c?.stepId ?? '';
    d.actionIndex = c ? String(c.ai) : '';
    d.sectionId = c?.sectionId ?? '';
    d.pick = String(this.pickPhase);
  }

  _preload() {
    const { model } = this;
    const c = this._cursor();
    if (!c) return;
    const paths = [];
    const from = model.steps.indexOf(c.step);
    for (const t of model.steps.slice(from, from + 3)) {
      for (const a of t.actions) paths.push(a.img, a.choices?.selectedImg, a.wait?.img);
    }
    this.stage.preload(paths);
    // long scroll captures are heavy once decoded: only this step's and the next step's
    this.stage.preloadLong([...new Set(model.steps.slice(from, from + 2).flatMap((t) => t.actions.map((a) => a.scroll?.img)))]);
  }

  /** The target moved off one side of a scroll window (shown after two misses): say it, since the arrow itself is only a picture. */
  _onDirection(dir) {
    if (!dir || this.destroyed) return;
    this._say(dir === 'down' ? '대상이 창 아래쪽에 있어요. 아래로 스크롤해 보세요.' : '대상이 창 위쪽에 있어요. 위로 스크롤해 보세요.');
  }

  /* ───────── review ───────── */

  _reviewFrames(step) {
    const frames = [];
    step.actions.forEach((a, i) => {
      const base = { url: step.url, alt: `${step.title} 화면 (복습)`, tag: '복습 · 읽기 전용', stepId: step.id, review: true };
      if (a.scroll) {
        // read-only: the window can be scrolled (from startAt), the box / reveal is only marked
        frames.push({ ...base, img: a.img, scroll: { region: a.scroll, label: a.label }, target: { type: 'done', box: a.kind === 'scroll' ? a.reveal : a.box, space: 'content' } });
      } else if (a.kind === 'filepick' || a.kind === 'folderpick') {
        frames.push({ ...base, img: a.img, target: { type: 'done', box: a.box, text: a.choices?.target } });
        frames.push({ ...base, img: a.choices.selectedImg || a.img, target: { type: 'done', box: a.choices.confirm.box, text: a.choices.confirm.label || '확인' } });
      } else {
        frames.push({ ...base, img: a.img, target: { type: 'done', box: a.box, text: a.kind === 'input' ? a.value || '입력함' : undefined } });
      }
      if (a.wait) frames.push({ ...base, img: a.wait.img, tag: '복습 · 불러오는 화면', target: null });
    });
    return frames;
  }

  _renderPager() {
    const { model } = this;
    const frames = this._reviewFrames(model.steps[this.view.stepIdx]);
    const f = this.view.frame;
    const nav = this._nav();
    const pos = `${this.view.stepIdx + 1} / ${model.steps.length} 단계`;
    this.footEl.innerHTML = `
      <div class="pl-revbar" role="group" aria-label="복습 이동">
        <div class="pl-revbar__nav">
          <button type="button" class="hl-btn hl-btn--secondary hl-btn--sm" data-rev="prev" ${nav.canPrev ? '' : 'disabled'} title="이전 단계 ( [ 키 )">${icon('arrow-left')}이전 단계</button>
          <span class="pl-revbar__pos hl-nums" aria-live="polite">${pos}</span>
          <button type="button" class="hl-btn hl-btn--secondary hl-btn--sm" data-rev="next" ${nav.nextIsLive ? 'disabled' : ''} title="다음 단계 ( ] 키 )">다음 단계${icon('arrow-right')}</button>
        </div>
        ${frames.length > 1
          ? `<div class="pl-pager" role="group" aria-label="이 단계의 화면">
              <button type="button" class="hl-btn hl-btn--ghost hl-btn--sm" data-pager="prev" ${f === 0 ? 'disabled' : ''}>이전 화면</button>
              <span class="pl-pager__count hl-nums" aria-live="polite">${f + 1} / ${frames.length}</span>
              <button type="button" class="hl-btn hl-btn--ghost hl-btn--sm" data-pager="next" ${f >= frames.length - 1 ? 'disabled' : ''}>다음 화면</button>
            </div>`
          : ''}
        <button type="button" class="hl-btn hl-btn--primary hl-btn--sm pl-revbar__live" data-rev="live">${icon('play')}${this._cursor() ? '지금 단계로 돌아가기' : '완료 화면으로'}</button>
      </div>`;
  }

  _page(delta) {
    if (this.view.kind !== 'review' || this.view.stepIdx == null) return;
    const frames = this._reviewFrames(this.model.steps[this.view.stepIdx]);
    this.view = { ...this.view, frame: clamp(this.view.frame + delta, 0, frames.length - 1) };
    this._render();
  }

  /* ───────── pages: [intro of a section?] + its steps — the order a learner moves through, and what "back" walks over ───────── */

  _buildPages() {
    const { model } = this;
    this.pages = [];
    this.pageOfStep = new Map();
    this.pageOfIntro = new Map();
    model.sections.forEach((section) => {
      if (section.intro) {
        this.pageOfIntro.set(section.si, this.pages.length);
        this.pages.push({ kind: 'intro', si: section.si });
      }
      section.steps.forEach((step) => {
        this.pageOfStep.set(model.steps.indexOf(step), this.pages.length);
        this.pages.push({ kind: 'step', stepIdx: model.steps.indexOf(step), si: section.si });
      });
    });
  }

  /** The section intro is shown once, before the first action of a section, as soon as that section is open. */
  _introPending(c) {
    return Boolean(c && c.section.intro && c.ti === 0 && c.ai === 0 && !this.introSeen.has(c.sectionId) && this._isOpen(c.si));
  }

  /** Index of the page the learner is "at" (the furthest point they may view). Everything before it can be revisited, nothing after it. */
  _livePage() {
    const c = this._cursor();
    if (!c) return this.pages.length;
    const firstOfSection = this.pageOfIntro.get(c.si) ?? this.pageOfStep.get(this.model.steps.indexOf(c.section.steps[0]));
    // a closed section has not been entered yet (waiting screen): "back" goes to the end of the section before it
    if (!this._isOpen(c.si)) return firstOfSection;
    if (this._introPending(c)) return this.pageOfIntro.get(c.si);
    return this.pageOfStep.get(this.model.steps.indexOf(c.step));
  }

  _currentPage() {
    return this.view.kind === 'review' ? this.view.page : this._livePage();
  }

  _canReview(p) {
    const pg = this.pages[p];
    return Boolean(pg) && p < this._livePage() && this._isOpen(pg.si);
  }

  _pageTitle(p) {
    const pg = this.pages[p];
    if (!pg) return '';
    return pg.kind === 'intro' ? `${this.model.sections[pg.si].intro.title}` : this.model.steps[pg.stepIdx].title;
  }

  /** Navigation state shared by the guide, the bar tools, the review bar and the intro screen. */
  _nav() {
    const cur = this._currentPage();
    const reviewing = this.view.kind === 'review';
    const canPrev = !this.busy && this._canReview(cur - 1);
    return { canPrev, prevTitle: canPrev ? this._pageTitle(cur - 1) : '', nextIsLive: reviewing ? cur + 1 >= this._livePage() : true };
  }

  _openReview(p, { frame = 0 } = {}) {
    const pg = this.pages[p];
    if (!pg || !this._canReview(p)) return;
    this.hold = null;
    this.view = pg.kind === 'intro' ? { kind: 'review', page: p, introSi: pg.si, frame: 0 } : { kind: 'review', page: p, stepIdx: pg.stepIdx, frame };
    this.frameKey = '';
    this.screenKey = '';
    this.guide.setSheet(false);
    this._render();
    this._say(`복습 중이에요. ${this._pageTitle(p)}`);
  }

  _goPrev() {
    if (this.destroyed || this.busy || this.archived) return;
    const p = this._currentPage() - 1;
    if (this._canReview(p)) this._openReview(p);
  }

  _goNext() {
    if (this.destroyed || this.view.kind !== 'review') return;
    const p = this.view.page + 1;
    if (p >= this._livePage()) this._exitReview();
    else this._openReview(p);
  }

  _reviewIntro(si) {
    const p = this.pageOfIntro.get(si);
    if (p != null) this._openReview(p);
  }

  _reviewStepIdx(stepIdx) {
    const step = this.model.steps[stepIdx];
    if (!step || !this._isOpen(step.si)) return;
    const p = this.pageOfStep.get(stepIdx);
    if (!this._canReview(p)) return this._exitReview();
    this._openReview(p);
  }

  _reviewByStart(g) {
    const idx = this.model.steps.findIndex((t) => t.start === g);
    if (idx >= 0) this._reviewStepIdx(idx);
  }

  _reviewById(stepId) {
    const idx = this.model.steps.findIndex((t) => t.id === stepId);
    if (idx >= 0) this._reviewStepIdx(idx);
  }

  _exitReview() {
    if (this.view.kind !== 'review') return;
    this.view = { kind: 'live' };
    this.frameKey = '';
    this.screenKey = '';
    if (!this._cursor()) this.hold = { kind: 'labDone' };
    this._render();
    this._say('지금 단계로 돌아왔어요');
  }

  _screenAction(act) {
    if (act === 'continue') {
      this.hold = null;
      this.view = { kind: 'live' };
      this.frameKey = '';
      this._render();
    } else if (act === 'start-section') {
      const c = this._cursor();
      if (c) this.introSeen.add(c.sectionId);
      this.frameKey = '';
      this._render();
    } else if (act === 'go-prev' || act === 'review-prev') {
      this._goPrev();
    } else if (act === 'review-next') {
      this._goNext();
    } else if (act === 'resume-live') {
      this._exitReview();
    } else if (act === 'restart') {
      this._restart();
    } else if (act === 'challenge-again') {
      // the completion card's own button: it already says what it does, so no extra "are you sure"
      this._restart({ confirm: false });
    } else if (act === 'help') {
      this._toggleHelp();
    } else if (act === 'review-section') {
      const si = this.hold?.si ?? 0;
      this._openReview(this.pageOfIntro.get(si) ?? this.pageOfStep.get(this.model.steps.indexOf(this.model.sections[si].steps[0])));
    } else if (act === 'review-lab') {
      this._openReview(0);
    }
  }

  /* ───────── interaction ───────── */

  _hit(target) {
    if (this.busy || this.popup || this.view.kind !== 'live') return;
    const c = this._cursor();
    if (!c) return;
    if (target.type === 'pick') {
      this.busy = true;
      this.stage.setLocked(true);
      this.stage.success();
      setTimeout(() => {
        this.busy = false;
        this.pickPhase = 1;
        this.pickAt = performance.now();
        this._render();
      }, reducedMotion() ? 60 : 260);
      return;
    }
    this._complete(c);
  }

  _outside(point) {
    if (this.busy || this.popup || this.view.kind !== 'live') return;
    const c = this._cursor();
    if (!c) return;
    const a = c.action;
    const isPick = a.kind === 'filepick' || a.kind === 'folderpick';
    if (isPick && this.pickPhase === 1 && inBox(point, a.box)) return;
    const decoy = isPick ? a.choices.decoys?.find((d) => inBox(point, d.box)) : null;
    // a miss inside a scroll window: reported in content coordinates (space: 'content'), the ripple goes where the learner clicked on the stage
    const inWindow = point.space === 'content';
    this._miss({ point: inWindow ? { x: point.vx, y: point.vy } : point, at: inWindow ? { x: point.x, y: point.y, space: 'content' } : undefined, reason: decoy ? 'decoy' : 'outside', decoy });
  }

  _miss({ point, at, reason, decoy }) {
    const c = this._cursor();
    if (!c || this.busy) return;
    this.actionMisses++;
    this.stats.misses++;
    this._sectionStats(c.sectionId).misses++;
    if (point) this.stage.miss(point);
    else this.stage.nudge();
    this.lastMissToast?.();
    const base = MISS_MESSAGES[(this.stats.misses - 1) % MISS_MESSAGES.length];
    const message = reason === 'input' ? '입력한 내용이 안내와 달라요. 다시 확인해 보세요' : decoy ? `${decoy.label ? `‘${decoy.label}’ 말고, ` : ''}다른 항목이에요` : base;
    this.lastMissToast = toast(message, { tone: 'warn', duration: 1800 });
    this._say(message);
    const reported = at || point;
    this._fire(this._event('miss', c, { reason, ...(reported ? { x: Math.round(reported.x), y: Math.round(reported.y), ...(reported.space ? { space: reported.space } : {}) } : {}) }));
    if (this.actionMisses >= 2 && !this.hintUsed) this._revealHint(true);
    else this._refreshGuide();
    // second miss on a scroll action: show on which side of the window the target is (never scrolls for the learner)
    if (c.action.scroll && this.actionMisses >= 2) this.stage.setArrow(true);
    this._persist();
  }

  _revealHint(auto) {
    const c = this._cursor();
    if (!c) return;
    this.hintVisible = true;
    if (!this.hintUsed) {
      this.hintUsed = true;
      this.stats.hints++;
      this._sectionStats(c.sectionId).hints++;
      this._fire(this._event('hint', c, { auto }));
      this._persist();
    }
    this._refreshGuide();
    this._say(`힌트: ${c.action.hint}`);
  }

  _toggleHint() {
    if (this.view.kind !== 'live' || !this._cursor()) return;
    if (this.hintVisible) {
      this.hintVisible = false;
      this._refreshGuide();
    } else {
      this._revealHint(false);
    }
  }

  _refreshGuide() {
    if (this.root.dataset.phase === 'play' || this.root.dataset.phase === 'review') this._updateGuide();
  }

  async _complete(c) {
    this.busy = true;
    const gen = this.gen;
    this.stage.setLocked(true);
    this.stage.success();
    this._clock(null);
    const action = c.action;
    const slow = setTimeout(() => !this.destroyed && this.stage.setBusy('진행 상황을 저장하고 있어요'), 700);
    this.pending = { g: c.g };
    let accepted = true;
    try {
      await Promise.all([this._emit(this._event('action', c)), sleep(reducedMotion() ? 80 : FX_MS)]);
    } catch {
      accepted = false;
    }
    clearTimeout(slow);
    if (this.destroyed || gen !== this.gen) return;
    this.pending = null;
    this.stage.setBusy(null);

    if (!accepted) {
      this.busy = false;
      this.frameKey = '';
      this._render();
      return;
    }

    this.done = Math.max(this.done, c.g + 1);
    this.pickPhase = 0;
    this.actionMisses = 0;
    this.hintUsed = false;
    this.hintVisible = false;
    this._markState();
    this._persist();

    const sectionDone = this.done === c.section.start + c.section.total;
    const labDone = this.done === this.model.total;
    if (sectionDone) {
      this._sectionStats(c.sectionId).done = true;
      this._fire({ type: 'sectionComplete', sectionId: c.sectionId, at: new Date().toISOString() });
      if (labDone) this._fire({ type: 'labComplete', at: new Date().toISOString() });
    }

    if (action.wait) {
      const ok = await this._wait(c, gen);
      if (!ok) return;
    }

    this.busy = false;
    if (sectionDone) this.hold = labDone ? { kind: 'labDone' } : { kind: 'sectionDone', si: c.si };
    // the action was accepted (class mode: by the server): its popup, if any, opens once the next screen is on
    if (action.popup) this.pendingPopup = { popup: action.popup };
    this.frameKey = '';
    this._persist();
    this._render();
  }

  async _wait(c, gen) {
    const { wait } = c.action;
    await this.stage.show({ img: wait.img, url: c.step.url, alt: wait.label || '불러오는 중', stepId: c.stepId, target: null, busy: wait.label || '불러오는 중이에요' });
    this.stage.setLocked(true);
    this.stage.setBusy(wait.label || '불러오는 중이에요');
    this._say(wait.label || '불러오는 중이에요');
    await sleep(wait.ms);
    return !this.destroyed && gen === this.gen;
  }

  /* ───────── popup right after an action (action.popup) ───────── */

  /** The popups of a step: { ai, title, ready }. ready = the learner has finished that action (or is reviewing/finished), so "설명 다시 보기" may open it. */
  _popups() {
    const review = this.view.kind === 'review';
    if (review && this.view.stepIdx == null) return [];
    const live = this._cursor();
    const step = review ? this.model.steps[this.view.stepIdx] : (live || this.model.flat[this.model.total - 1])?.step;
    if (!step) return [];
    return step.actions.flatMap((a, ai) => (a.popup ? [{ ai, title: a.popup.title, ready: review || !live || this.done > step.start + ai }] : []));
  }

  _openPopup(popup, { replay = false } = {}) {
    if (this.popup || this.destroyed) return;
    const previous = document.activeElement;
    this.root.inert = true;
    this.root.dataset.popup = 'open';
    this.popup = openPopup(popup, {
      onClose: () => {
        this.popup = null;
        this.root.inert = false;
        this.root.dataset.popup = 'closed';
        if (this.destroyed) return;
        if (replay && previous?.isConnected) previous.focus({ preventScroll: true });
        else if (this.view.kind === 'live' && this.root.dataset.phase === 'play') this.stage.focusTarget();
        this._say('설명을 닫았어요');
      },
    });
    this._say(`${popup.title}. 설명이에요. 확인 버튼을 눌러 닫아요`);
  }

  /** The action that was just accepted has a popup: open it now that the next screen is showing. Never while reviewing (read-only). */
  _flushPopup() {
    const pending = this.pendingPopup;
    if (!pending || this.popup || this.destroyed) return;
    this.pendingPopup = null;
    if (this.view.kind !== 'live' || this.archived) return;
    this._openPopup(pending.popup);
  }

  _replayPopup(ai) {
    const hit = this._popups().find((p) => p.ai === ai && p.ready);
    if (!hit) return;
    const review = this.view.kind === 'review';
    const step = review ? this.model.steps[this.view.stepIdx] : (this._cursor() || this.model.flat[this.model.total - 1]).step;
    this._openPopup(step.actions[ai].popup, { replay: true });
  }

  /** A reset/restart or the end of the class makes a pending or open popup meaningless. */
  _dropPopup() {
    this.pendingPopup = null;
    this.popup?.close();
  }

  /* ───────── raise hand (class mode) ───────── */

  /** What the guide, the tool bar and the waiting screens draw. null = no raise-hand here (solo mode, ended class). */
  _helpModel() {
    if (!this.helpEnabled || this.archived) return null;
    const { raised, busy, notice } = this.help;
    const left = notice?.kind === 'rate' ? Math.max(0, Math.ceil((notice.until - Date.now()) / 1000)) : 0;
    const shown = notice?.kind === 'rate' ? (left > 0 ? { kind: 'rate', text: `잠깐만요. ${left}초 뒤에 다시 눌러 주세요` } : null) : notice;
    return { raised, busy, locked: left > 0, notice: shown };
  }

  /**
   * Takes the server's word for the state: from the answer to our own request (fromRequest) or from the ~2s poll.
   * Polls are ignored while a request is in flight and when older than what is already shown. "강사가 확인했어요" appears
   * only when the hand went down because the instructor resolved it (lastResolvedAt moved), never for our own cancel.
   */
  _setHelp(help, serverTime, { fromRequest = false, quiet = false } = {}) {
    if (this.destroyed || !this.helpEnabled || !help || typeof help !== 'object') return;
    const prev = this.help;
    if (prev.busy && !fromRequest) return;
    const stamp = Date.parse(serverTime) || 0;
    if (stamp && stamp < prev.stamp) return;
    const next = { ...prev, raised: Boolean(help.raised), since: help.since ?? null, count: Number(help.count) || 0, lastResolvedAt: help.lastResolvedAt ?? null, stamp: stamp || prev.stamp };
    const resolved = !quiet && prev.raised && !next.raised && Boolean(next.lastResolvedAt) && next.lastResolvedAt !== prev.lastResolvedAt;
    if (resolved) {
      next.notice = { kind: 'resolved' };
      clearTimeout(this.helpNoticeTimer);
      this.helpNoticeTimer = setTimeout(() => {
        if (this.help.notice?.kind === 'resolved') {
          this.help = { ...this.help, notice: null };
          this._applyHelp();
        }
      }, 20000);
      this._say(HELP_TEXT.resolvedStatus);
      toast('강사가 확인했어요', { tone: 'success', duration: 3200 });
    } else if (next.raised !== prev.raised) {
      next.notice = null;
    }
    const changed = ['raised', 'since', 'count', 'lastResolvedAt', 'notice', 'busy'].some((k) => JSON.stringify(prev[k]) !== JSON.stringify(next[k]));
    this.help = next;
    if (changed && !quiet && this.guide) this._applyHelp();
  }

  async _toggleHelp() {
    if (!this.helpEnabled || this.archived || this.help.busy || this._helpModel()?.locked) return;
    const want = !this.help.raised;
    const active = document.activeElement;
    const refocus = active?.matches?.('[data-act="help"]') ? (active.closest('[data-pl="guide"]') ? '[data-pl="guide"] [data-act="help"]' : '[data-pl="screen-card"] [data-act="help"]') : active?.matches?.('[data-tool="help"]') ? '[data-tool="help"]' : null;
    const restoreFocus = () => {
      const button = refocus && this.root.querySelector(refocus);
      if (button && !button.disabled) button.focus({ preventScroll: true });
    };
    clearTimeout(this.helpNoticeTimer);
    this.help = { ...this.help, busy: true, notice: null };
    this._applyHelp();
    try {
      const answer = await this.opts.onHelp(want);
      if (this.destroyed) return;
      this.help = { ...this.help, busy: false };
      this._setHelp(answer?.help ?? answer, answer?.serverTime, { fromRequest: true });
      const message = this.help.raised ? '강사에게 알렸어요' : '도움 요청을 취소했어요';
      if (this.help.notice?.kind !== 'resolved') {
        this._say(message);
        toast(message, { tone: 'info', duration: 2000 });
      }
    } catch (error) {
      if (this.destroyed) return;
      let notice = null;
      if (error?.code === 'rate_limited') {
        notice = { kind: 'rate', until: Date.now() + Math.max(1, Number(error?.data?.retryAfterSec) || 3) * 1000 };
      } else if (error?.code !== 'class_archived' && error?.status !== 401) {
        notice = { kind: 'error', text: error?.status === 0 ? '연결이 불안정해요. 연결되면 다시 눌러 주세요' : HELP_TEXT.errorStatus };
        toast(notice.text, { tone: 'warn', duration: 3000 });
      }
      this.help = { ...this.help, busy: false, notice };
    }
    this._applyHelp();
    restoreFocus();
  }

  /** Repaints every place the raise-hand button lives; the ticking countdown after a 429 runs only while it is needed. */
  _applyHelp() {
    if (this.destroyed) return;
    const vm = this._helpModel();
    this.root.dataset.help = !vm ? 'off' : vm.busy ? 'busy' : vm.raised ? 'raised' : 'idle';
    const phase = this.root.dataset.phase;
    if (phase === 'play' || phase === 'review') this._updateGuide();
    else this._renderTools();
    this._fillHelpSlot();
    if (this.help.notice?.kind === 'rate' && !vm?.locked) this.help = { ...this.help, notice: null };
    if (vm?.locked && !this.helpTimer) this.helpTimer = setInterval(() => this._applyHelp(), 1000);
    else if (!vm?.locked && this.helpTimer) (clearInterval(this.helpTimer), (this.helpTimer = null));
  }

  _fillHelpSlot() {
    const slot = this.screenCard?.querySelector('[data-pl="help-slot"]');
    if (!slot) return;
    const vm = this._helpModel();
    const sig = JSON.stringify(vm);
    if (slot.dataset.sig === sig) return;
    slot.dataset.sig = sig;
    slot.innerHTML = vm ? String(helpBlock(vm)) : '';
  }

  /* ───────── host sync (class mode) ───────── */

  _sync({ done, openSections, archived, stats, help, helpAt } = {}) {
    if (this.destroyed) return;
    let changed = false;
    if (help !== undefined) this._setHelp(help, helpAt);
    if (openSections !== undefined) {
      const next = openSections ? new Set(openSections) : null;
      const same = (!next && !this.open) || (next && this.open && next.size === this.open.size && [...next].every((id) => this.open.has(id)));
      if (!same) {
        this.open = next;
        changed = true;
      }
    }
    if (archived !== undefined && Boolean(archived) !== this.archived) {
      this.archived = Boolean(archived);
      changed = true;
      this._applyHelp();
    }
    if (stats) {
      if (Number.isFinite(stats.misses) && stats.misses > this.stats.misses) (this.stats.misses = stats.misses), (changed = true);
      if (Number.isFinite(stats.hints) && stats.hints > this.stats.hints) (this.stats.hints = stats.hints), (changed = true);
    }
    if (Number.isFinite(done)) {
      const next = clamp(Math.trunc(done), 0, this.model.total);
      const settlesPending = this.pending && next <= this.pending.g + 1;
      if (next !== this.done && !settlesPending) {
        const back = next < this.done;
        this._dropPopup();
        this.gen++;
        this.pending = null;
        this.busy = false;
        this.done = next;
        this.pickPhase = 0;
        this.actionMisses = 0;
        this.hintUsed = false;
        this.hintVisible = false;
        this.view = { kind: 'live' };
        if (back) this.introSeen.clear();
        this.hold = next >= this.model.total ? { kind: 'labDone' } : null;
        if (back) this.stage.resetScroll();
        this.stage.setLocked(false);
        this.stage.setBusy(null);
        this.frameKey = '';
        changed = true;
        if (back) toast('진행 상황이 처음 상태로 맞춰졌어요', { tone: 'info' });
      }
    }
    if (changed) {
      if (this.screenKey) this.screenKey = '';
      this._render();
    }
  }

  /* ───────── restart ───────── */

  async _restart({ confirm = true } = {}) {
    if (confirm) {
      const body =
        this.mode === 'class'
          ? '지금까지의 진행 상황이 사라지고, 강사 화면에도 처음부터로 보여요.'
          : this.mode === 'challenge'
            ? '이번 진행만 처음으로 돌아가요. 이미 받은 포인트와 완료 기록은 그대로예요.'
            : '지금까지의 진행 상황이 사라져요.';
      const ok = await confirmDialog({ title: '처음부터 다시 할까요?', body, confirmLabel: '처음부터', cancelLabel: '취소', danger: true });
      if (!ok || this.destroyed) return;
    }
    try {
      await this.opts.onRestart?.();
    } catch (error) {
      toast(error?.message || '다시 시작하지 못했어요. 잠시 후 다시 시도해 주세요.', { tone: 'error' });
      return;
    }
    this._dropPopup();
    this.outcome = null;
    this.gen++;
    this.stats = emptyStats();
    this.done = 0;
    this.pickPhase = 0;
    this.actionMisses = 0;
    this.hintUsed = false;
    this.hintVisible = false;
    this.pending = null;
    this.busy = false;
    this.view = { kind: 'live' };
    this.introSeen.clear();
    if (this.helpEnabled && this.help.raised) this.help = { ...this.help, raised: false, since: null, notice: null };
    this.hold = null;
    this.frameKey = '';
    this.screenKey = '';
    this.stage.resetScroll();
    this.stage.setLocked(false);
    this.guide.setSheet(false);
    this._persist();
    this._render();
    toast('처음부터 시작해요', { tone: 'success' });
  }

  destroy() {
    this.destroyed = true;
    this._dropPopup();
    this.gen++;
    clearTimeout(this.bannerTimer);
    clearTimeout(this.helpNoticeTimer);
    clearInterval(this.helpTimer);
    document.removeEventListener('visibilitychange', this._onVisibility);
    document.removeEventListener('keydown', this._onKey);
    document.removeEventListener('fullscreenchange', this._onFullscreen);
    this._clock(null);
    this.guide.destroy();
    this.stage.destroy();
    this.root.replaceChildren();
    this.root.classList.remove('pl');
  }
}
