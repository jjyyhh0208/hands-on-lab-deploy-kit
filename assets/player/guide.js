import { html, raw } from '../js/shared/dom.js';
import { icon } from '../js/shared/icons.js';
import { copyText, openModal } from '../js/shared/ui.js';
import { block, copyBlock } from './blocks.js';
import { helpButton, helpStatus } from './help.js';
import { KIND_LABEL, normalizeText } from './model.js';

const KIND_CHIP = { click: 'hl-chip--blue', input: 'hl-chip--violet', filepick: 'hl-chip--amber', folderpick: 'hl-chip--amber', scroll: 'hl-chip--green' };
const KIND_ICON = { click: 'cursor', input: 'keyboard', filepick: 'file', folderpick: 'folder' };

/** First text the learner is expected to type/paste for the current action (for the mobile peek). */
export function copyTextFor(step, action) {
  if (action?.kind !== 'input') return null;
  const blocks = step.body.filter((b) => b.t === 'copy');
  const hit = blocks.find((b) => action.value && normalizeText(b.text) === normalizeText(action.value));
  return (hit || (blocks.length === 1 ? blocks[0] : null))?.text ?? action.value ?? null;
}

export class Guide {
  constructor(root, { onHint, onReviewStep, onReviewIntro, onPrev, onNext, onResume, onPopup, onHelp, onRestart, canRestart }) {
    this.root = root;
    this.handlers = { onHint, onReviewStep, onReviewIntro, onPrev, onNext, onResume, onPopup, onHelp, onRestart };
    this.canRestart = canRestart;
    this.keys = {};
    this.outlineOpen = false;
    this.sheetOpen = false;
    root.classList.add('pl-guide');
    root.setAttribute('aria-label', '실습 안내');
    root.dataset.sheet = 'peek';
    root.innerHTML = `
      <button type="button" class="pl-grab" data-act="sheet" aria-expanded="false" aria-controls="pl-guide-body">
        <span class="pl-grab__bar"></span>
        <span class="pl-grab__label">안내 펼치기</span>
      </button>
      <div class="pl-guide__head hl-card hl-card--tight" data-seg="head"></div>
      <div class="pl-guide__body" id="pl-guide-body">
        <div class="hl-card pl-card" data-seg="body"></div>
        <div class="hl-card pl-card" data-seg="todo"></div>
        <div class="hl-card hl-card--soft pl-card" data-seg="outline"></div>
        <div class="pl-guide__foot" data-seg="foot"></div>
      </div>`;
    this.seg = Object.fromEntries([...root.querySelectorAll('[data-seg]')].map((n) => [n.dataset.seg, n]));
    root.addEventListener('click', (event) => this._click(event));
    if (typeof ResizeObserver !== 'undefined') {
      this._ro = new ResizeObserver(() => {
        const fixed = getComputedStyle(root).position === 'fixed';
        document.documentElement.style.setProperty('--pl-sheet-h', fixed ? `${Math.round(root.getBoundingClientRect().height)}px` : '0px');
      });
      this._ro.observe(root);
    }
  }

  destroy() {
    this._ro?.disconnect();
    document.documentElement.style.removeProperty('--pl-sheet-h');
  }

  _set(name, key, render) {
    if (this.keys[name] === key) return;
    this.keys[name] = key;
    this.seg[name].innerHTML = String(render());
  }

  _click(event) {
    const node = event.target.closest('[data-act]');
    if (!node || !this.root.contains(node)) return;
    const act = node.dataset.act;
    if (act === 'sheet') this.setSheet(!this.sheetOpen);
    else if (act === 'hint') this.handlers.onHint();
    else if (act === 'outline') this.toggleOutline();
    else if (act === 'review-step') this.handlers.onReviewStep(Number(node.dataset.g));
    else if (act === 'review-intro') this.handlers.onReviewIntro(Number(node.dataset.si));
    else if (act === 'prev') this.handlers.onPrev();
    else if (act === 'next') this.handlers.onNext();
    else if (act === 'resume') this.handlers.onResume();
    else if (act === 'help') this.handlers.onHelp?.();
    else if (act === 'popup') this.handlers.onPopup?.(Number(node.dataset.ai));
    else if (act === 'restart') this.handlers.onRestart();
    else if (act === 'blk-zoom') this._zoomBlock(node.closest('.pl-blk'));
    else if (act === 'copy') this._copy(node);
  }

  /** A comparison / cards / flow block read in the narrow guide can be opened full size (same markup, so it lays itself out wide). */
  _zoomBlock(el) {
    if (!el) return;
    const clone = el.cloneNode(true);
    const title = clone.querySelector('.pl-blk__title')?.textContent || '자세히 보기';
    clone.querySelector('.pl-blk__head')?.remove();
    openModal({ title, body: raw(clone.outerHTML), className: 'pl-zoomdlg', actions: [{ label: '닫기', value: true, variant: 'primary' }] });
  }

  async _copy(button) {
    if (!(await copyText(button.dataset.copy))) return;
    const label = button.querySelector('span');
    const original = label.dataset.original || label.textContent;
    label.dataset.original = original;
    label.textContent = '복사됨';
    button.classList.add('is-copied');
    clearTimeout(button._t);
    button._t = setTimeout(() => {
      label.textContent = original;
      button.classList.remove('is-copied');
    }, 1600);
  }

  setSheet(open) {
    this.sheetOpen = open;
    this.root.dataset.sheet = open ? 'open' : 'peek';
    const grab = this.root.querySelector('.pl-grab');
    grab.setAttribute('aria-expanded', String(open));
    grab.querySelector('.pl-grab__label').textContent = open ? '안내 접기' : '안내 펼치기';
  }

  toggleOutline(force) {
    this.outlineOpen = force ?? !this.outlineOpen;
    const wrap = this.seg.outline.querySelector('[data-pl="outline-body"]');
    const btn = this.seg.outline.querySelector('[data-act="outline"]');
    if (wrap) wrap.hidden = !this.outlineOpen;
    btn?.setAttribute('aria-expanded', String(this.outlineOpen));
    this.seg.outline.classList.toggle('is-open', this.outlineOpen);
  }

  /** vm: see Player._guideModel() */
  update(vm) {
    const { step, section } = vm;
    // a new step starts at the top of the guide (a scrolled guide would open the next step in the middle of its text)
    if (this.keys.body !== undefined && this.keys.body !== step.id) {
      this.root.scrollTop = 0;
      this.root.querySelector('.pl-guide__body').scrollTop = 0;
    }
    this._set('head', JSON.stringify([step.id, vm.review, vm.finished, vm.stepNo, vm.percent, vm.current?.label, vm.peekCopy, vm.hint.shown, vm.help]), () => this._head(vm));
    this._set('body', step.id, () => html`
      <div class="pl-card__eyebrow">${raw(icon('info'))}따라 해 보세요</div>
      <div class="pl-body">${step.body.map(block)}</div>`);
    this.seg.body.hidden = step.body.length === 0;
    this._set('todo', JSON.stringify([step.id, vm.review, vm.states, vm.pickPhase, vm.hint.shown, vm.nav, vm.popups.map((p) => p.ready)]), () => this._todo(vm));
    this._set('outline', JSON.stringify(vm.outline.map((s) => [s.id, s.state, s.locked, s.intro?.clickable ?? null, s.steps.map((t) => t.state)])), () => this._outline(vm));
    this._set('foot', vm.canRestart ? 'r' : '', () => (vm.canRestart ? html`<button type="button" class="hl-btn hl-btn--ghost hl-btn--sm" data-act="restart">${raw(icon('refresh'))}처음부터 다시 하기</button>` : ''));
    this.toggleOutline(this.outlineOpen);
    this._counters(vm);
    this.root.dataset.section = section.id;
  }

  _head(vm) {
    const { step, section } = vm;
    return html`
      ${vm.review ? html`<div class="pl-reviewbar" role="status"><span class="hl-chip hl-chip--amber">${raw(icon('clock'))}복습 중이에요 · 읽기 전용</span><button type="button" class="hl-btn hl-btn--primary hl-btn--sm" data-act="resume">${raw(icon('play'))}${vm.finished ? '완료 화면으로' : '지금 단계로 돌아가기'}</button></div>` : ''}
      <div class="pl-head__row">
        <span class="hl-chip hl-chip--blue" data-pl="section-chip">${section.id} · ${section.title}</span>
        <span class="hl-chip pl-pill" data-pl="progress-pill">${vm.stepNo} / ${vm.stepTotal} 단계</span>
      </div>
      <h2 class="pl-head__title" data-pl="step-title">${step.title}</h2>
      <div class="pl-head__bar">
        <div class="hl-progress" style="--value: ${vm.percent}" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${vm.percent}" aria-label="전체 진행률"><div class="hl-progress__bar"></div></div>
        <span class="pl-head__pct hl-nums">${vm.percent}%</span>
      </div>
      <div class="pl-counters" data-pl="counters"></div>
      ${vm.help ? html`<div class="pl-helprow">${helpButton(vm.help)}${helpStatus(vm.help)}</div>` : ''}
      ${!vm.review && vm.current
        ? html`<div class="pl-peek">
            <span class="hl-chip ${KIND_CHIP[vm.current.kind]}">${KIND_LABEL[vm.current.kind]}</span>
            <span class="pl-peek__label">${vm.current.label}</span>
            ${vm.peekCopy ? html`<button type="button" class="hl-btn hl-btn--secondary hl-btn--sm pl-copybtn" data-act="copy" data-copy="${vm.peekCopy}">${raw(icon('copy'))}<span>복사</span></button>` : ''}
            <button type="button" class="hl-btn hl-btn--ghost hl-btn--sm" data-act="hint">${raw(icon('bulb'))}힌트</button>
          </div>
          ${vm.hint.shown ? html`<div class="pl-peek-hint" role="note">${raw(icon('bulb'))}<span>${vm.hint.text}</span></div>` : ''}`
        : ''}`;
  }

  _counters(vm) {
    const node = this.seg.head.querySelector('[data-pl="counters"]');
    if (!node) return;
    const sig = `${vm.totals.misses}/${vm.totals.hints}`;
    if (node.dataset.sig === sig) return;
    const first = node.dataset.sig === undefined;
    node.dataset.sig = sig;
    node.innerHTML = html`<span class="hl-chip ${vm.totals.misses ? 'hl-chip--red' : 'hl-chip--outline'}" data-pl="misses">오답 <b class="hl-nums">${vm.totals.misses}</b></span><span class="hl-chip ${vm.totals.hints ? 'hl-chip--amber' : 'hl-chip--outline'}" data-pl="hints">힌트 <b class="hl-nums">${vm.totals.hints}</b></span>`.toString();
    if (!first) node.classList.remove('is-bump'), void node.offsetWidth, node.classList.add('is-bump');
  }

  _todo(vm) {
    const { step } = vm;
    const items = step.actions.map((action, i) => {
      const state = vm.states[i];
      const kindChip = html`<span class="hl-chip ${KIND_CHIP[action.kind]}">${KIND_LABEL[action.kind]}</span>`;
      const isPick = action.kind === 'filepick' || action.kind === 'folderpick';
      const showSub = isPick && state !== 'todo';
      const confirmLabel = action.choices?.confirm?.label || '확인';
      const extraCopy =
        action.kind === 'input' && action.value && state === 'current' && !step.body.some((b) => b.t === 'copy' && normalizeText(b.text) === normalizeText(action.value))
          ? copyBlock('입력할 내용', action.value)
          : '';
      return html`<li class="pl-todo__item is-${state}" data-i="${i}" ${state === 'current' ? raw('aria-current="step"') : ''}>
        <span class="pl-todo__mark" aria-hidden="true">${state === 'done' ? raw(icon('check')) : i + 1}</span>
        <div class="pl-todo__main">
          <div class="pl-todo__line">${kindChip}<span class="pl-todo__label">${action.label}</span><span class="hl-sr-only">${state === 'done' ? ' (완료)' : state === 'current' ? ' (지금 할 일)' : ''}</span></div>
          ${isPick
            ? html`<div class="pl-target">${raw(icon(KIND_ICON[action.kind]))}<span>${action.kind === 'folderpick' ? '고를 폴더' : '고를 파일'}</span><code class="hl-code">${action.choices?.target}</code></div>`
            : ''}
          ${showSub
            ? html`<ul class="pl-sub">
                <li class="${vm.pickPhase > 0 || state === 'done' ? 'is-done' : 'is-current'}">① 목록에서 고르기</li>
                <li class="${state === 'done' ? 'is-done' : vm.pickPhase > 0 ? 'is-current' : ''}">② ‘${confirmLabel}’ 누르기</li>
              </ul>`
            : ''}
          ${extraCopy}
        </div>
      </li>`;
    });
    const hintBlock = vm.review || !vm.current
      ? ''
      : html`<div class="pl-hint">
          <button type="button" class="hl-btn hl-btn--ghost hl-btn--sm" data-act="hint" aria-expanded="${String(vm.hint.shown)}">${raw(icon('bulb'))}${vm.hint.shown ? '힌트 접기' : '힌트 보기'}</button>
          ${vm.hint.shown ? html`<div class="pl-hint__box" role="note">${raw(icon('bulb'))}<p>${vm.hint.text}</p></div>` : ''}
        </div>`;
    const ready = vm.popups.filter((p) => p.ready);
    const navRow = html`<div class="pl-navrow">
      <button type="button" class="hl-btn hl-btn--secondary hl-btn--sm" data-act="prev" ${vm.nav.canPrev ? '' : raw('disabled')} title="${vm.nav.prevTitle ? `이전: ${vm.nav.prevTitle} ( [ 키 )` : '이전 단계가 없어요'}">${raw(icon('arrow-left'))}이전 단계</button>
      ${vm.review ? html`<button type="button" class="hl-btn hl-btn--secondary hl-btn--sm" data-act="next" title="${vm.nav.nextIsLive ? '지금 단계로' : '다음 단계'} ( ] 키 )">${vm.nav.nextIsLive ? '지금 단계로' : '다음 단계'}${raw(icon('arrow-right'))}</button>` : ''}
      ${ready.map((p) => html`<button type="button" class="hl-btn hl-btn--secondary hl-btn--sm pl-popupbtn" data-act="popup" data-ai="${p.ai}" aria-haspopup="dialog">${raw(icon('info'))}${vm.popups.length > 1 ? `${p.title} 다시 보기` : '설명 다시 보기'}</button>`)}
    </div>`;
    return html`<div class="pl-card__eyebrow">${raw(icon('check-circle'))}이 단계에서 할 일</div><ol class="pl-todo">${items}</ol>${hintBlock}${navRow}`;
  }

  _outline(vm) {
    const sections = vm.outline.map((s) => {
      const header = html`<div class="pl-outline__sec is-${s.state}">
        <span class="pl-outline__dot">${s.locked ? raw(icon('lock')) : s.state === 'done' ? raw(icon('check')) : s.si + 1}</span>
        <span class="pl-outline__title">${s.title}</span>
        ${s.locked ? html`<span class="hl-chip hl-chip--outline">대기 중</span>` : ''}
      </div>`;
      const steps = s.locked
        ? ''
        : html`<ul class="pl-outline__steps">${s.intro
          ? html`<li>${s.intro.clickable
              ? html`<button type="button" class="pl-outline__step pl-outline__step--intro" data-act="review-intro" data-si="${s.si}" aria-label="${s.title} 섹션 소개 다시 보기"><span class="pl-outline__tick pl-outline__tick--intro">${raw(icon('info'))}</span>섹션 소개 다시 보기</button>`
              : html`<span class="pl-outline__step pl-outline__step--intro" aria-disabled="true"><span class="pl-outline__tick pl-outline__tick--intro">${raw(icon('info'))}</span>섹션 소개</span>`}</li>`
          : ''}${s.steps.map(
            (t) => html`<li>${t.clickable
              ? html`<button type="button" class="pl-outline__step is-${t.state}" data-act="review-step" data-g="${t.g}" aria-label="${t.title} ${t.state === 'current' ? '(지금 단계)' : '다시 보기'}"><span class="pl-outline__tick">${t.state === 'done' ? raw(icon('check')) : ''}</span>${t.title}</button>`
              : html`<span class="pl-outline__step is-${t.state}" aria-disabled="true"><span class="pl-outline__tick"></span>${t.title}</span>`}</li>`,
          )}</ul>`;
      return html`<div class="pl-outline__group">${header}${steps}</div>`;
    });
    return html`<button type="button" class="pl-outline__toggle" data-act="outline" aria-expanded="false">
        <span class="pl-card__eyebrow">${raw(icon('layers'))}전체 목차</span><span class="pl-outline__chev">${raw(icon('chevron-right'))}</span>
      </button>
      <div data-pl="outline-body" hidden>${sections}</div>`;
  }
}
