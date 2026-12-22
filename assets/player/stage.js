import { icon } from '../js/shared/icons.js';
import { pct } from './model.js';
import { SETTLE_MS, clampTop, clientToContent, contentPlacement, directionTo, isOnScrollbar, isRevealed, keyScroll, keyTarget, regionKey, visibility, windowPlacement } from './scroll.js';

const BURST_DOTS = 10;
/** Long scroll captures are big once decoded (≤ 12 M px = 48 MB each): keep only the one on screen and one more (the next step's) in the cache. */
const MAX_LONG_IMAGES = 2;
const svg = (body, stroke = 2.4) => `<svg class="hl-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${stroke}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
const ARROW_ICON = { up: svg('<path d="M12 19V5"/><path d="m6 11 6-6 6 6"/>'), down: svg('<path d="M12 5v14"/><path d="m6 13 6 6 6-6"/>') };
const CUE_ICON = svg('<path d="M12 3v18"/><path d="m8 7 4-4 4 4"/><path d="m8 17 4 4 4-4"/>', 2.2);
const ARROW_TEXT = { up: '위로 스크롤', down: '아래로 스크롤' };

/** True after the last interaction was a keyboard one: only then do we move focus onto the hotspot automatically. */
let keyboardMode = false;
if (typeof document !== 'undefined') {
  document.addEventListener('keydown', (event) => event.key !== 'Escape' && (keyboardMode = true), true);
  document.addEventListener('pointerdown', () => (keyboardMode = false), true);
}

/** Browser-frame viewport: screenshot + percent-positioned overlays (hotspot, input, pick). */
export class Stage {
  static get keyboardMode() {
    return keyboardMode;
  }

  constructor(root, { viewport, assetUrl, onHit, onOutside, validateInput, onInputInvalid, onDirection }) {
    this.vp = viewport;
    this.assetUrl = assetUrl;
    this.onHit = onHit;
    this.onOutside = onOutside;
    this.validateInput = validateInput;
    this.onInputInvalid = onInputInvalid;
    this.onDirection = onDirection;
    this.cache = new Map();
    this.longCache = new Map();
    this.sc = null; // the mounted scroll region (see _mountScroller)
    this.carry = null; // { stepId, tops: Map<regionKey, top> }: scroll positions kept while a step is active
    this.token = 0;
    this.locked = false;
    this.interactive = false;
    this.last = null;

    root.classList.add('hl-browser', 'pl-browser');
    root.innerHTML = `
      <div class="hl-browser__bar">
        <span class="hl-browser__dots"><i></i><i></i><i></i></span>
        <span class="pl-bar-guide" data-pl="guidetool"></span>
        <span class="hl-browser__url">${icon('lock')}<span data-pl="url"></span></span>
        <span class="pl-now" data-pl="now"></span>
        <span class="pl-bar-tag" data-pl="tag" hidden></span>
        <span class="pl-bar-tools" data-pl="tools"></span>
      </div>
      <div class="pl-zoom" data-pl="zoom">
        <div class="hl-browser__viewport pl-viewport" data-pl="viewport">
          <img class="hl-browser__img" data-pl="img" alt="" draggable="false" />
          <div class="pl-layer" data-pl="layer"></div>
          <div class="pl-busy" data-pl="busy" role="status" hidden>
            <span class="pl-busy__spin"></span><span class="pl-busy__label" data-pl="busy-label"></span><span class="pl-busy__dots" aria-hidden="true"><i></i><i></i><i></i></span>
          </div>
          <div class="pl-imgerr" data-pl="imgerr" hidden>
            ${icon('alert')}<strong>화면 이미지를 불러오지 못했어요</strong>
            <button type="button" class="hl-btn hl-btn--secondary hl-btn--sm" data-pl="retry">다시 시도</button>
          </div>
        </div>
      </div>`;
    this.root = root;
    const q = (k) => root.querySelector(`[data-pl="${k}"]`);
    this.urlEl = q('url');
    this.tagEl = q('tag');
    this.viewportEl = q('viewport');
    this.zoomEl = q('zoom');
    this.toolsEl = q('tools');
    this.guideToolEl = q('guidetool');
    this.nowEl = q('now');
    this.zoom = 1;
    this.img = q('img');
    this.layer = q('layer');
    this.busyEl = q('busy');
    this.busyLabel = q('busy-label');
    this.errEl = q('imgerr');
    this.setViewport(viewport);

    this.viewportEl.addEventListener('click', (event) => this._outside(event));
    q('retry').addEventListener('click', () => this.last && this.show(this.last, { retry: true }));
  }

  setViewport(vp) {
    this.vp = vp;
    for (const node of [this.root, this.viewportEl]) {
      node.style.setProperty('--vw', String(vp.w));
      node.style.setProperty('--vh', String(vp.h));
    }
  }

  /** 1 = fit the frame; 2/3 = the frame is that many times wider than its box and is panned inside it (small screens only, see player.css). */
  setZoom(level) {
    this.zoom = [1, 2, 3].includes(level) ? level : 1;
    this.root.dataset.zoom = String(this.zoom);
    this.root.style.setProperty('--pl-zoom', String(this.zoom));
    const pan = this.last && this._panBox(this.last);
    if (this.zoom > 1 && pan) this.reveal(pan, { smooth: false });
    else this.zoomEl.scrollTo(0, 0);
  }

  /** What the zoomed frame pans to: the target, or the whole window of a scroll region (its target moves with the scroll position). */
  _panBox(frame) {
    return frame.scroll ? frame.scroll.region.box : frame.target?.box;
  }

  /** Pans the zoomed frame so that `box` (captured pixels) is centred; a no-op when the frame is not wider than its box. */
  reveal(box, { smooth = true } = {}) {
    const wrap = this.zoomEl;
    if (!box || wrap.scrollWidth <= wrap.clientWidth + 1 && wrap.scrollHeight <= wrap.clientHeight + 1) return;
    const W = this.viewportEl.offsetWidth;
    const H = this.viewportEl.offsetHeight;
    // centre the target; when it is wider/taller than the window (a whole list row), keep its start edge in view instead
    const place = (start, size, extent, view, client) => {
      const a = (start / extent) * view;
      const s = (size / extent) * view;
      return s > client - 24 ? a - 12 : a + s / 2 - client / 2;
    };
    const left = place(box[0], box[2], this.vp.w, W, wrap.clientWidth);
    const top = place(box[1], box[3], this.vp.h, H, wrap.clientHeight);
    const calm = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    wrap.scrollTo({ left: Math.max(0, left), top: Math.max(0, top), behavior: smooth && !calm ? 'smooth' : 'auto' });
  }

  preload(paths) {
    for (const path of paths) if (path) this._load(this.assetUrl(path)).catch(() => {});
  }

  /** Scroll captures are preloaded lazily (the current step's and the next one's): see MAX_LONG_IMAGES. */
  preloadLong(paths) {
    for (const path of paths) if (path) this._loadLong(this.assetUrl(path)).catch(() => {});
  }

  _load(src) {
    if (!this.cache.has(src)) {
      const promise = new Promise((resolve, reject) => {
        const image = new Image();
        image.onload = () => resolve(image);
        image.onerror = () => reject(new Error(`image failed: ${src}`));
        image.src = src;
      });
      promise.catch(() => this.cache.delete(src));
      this.cache.set(src, promise);
    }
    return this.cache.get(src);
  }

  /** Long image: decoded off the main thread before it is shown (decode() falls back to onload), at most MAX_LONG_IMAGES kept (LRU). */
  _loadLong(src) {
    let promise = this.longCache.get(src);
    if (!promise) {
      promise = new Promise((resolve, reject) => {
        const image = new Image();
        image.decoding = 'async';
        image.onload = () => resolve(image);
        image.onerror = () => reject(new Error(`image failed: ${src}`));
        image.src = src;
      }).then(async (image) => {
        await image.decode?.().catch(() => {});
        return image;
      });
      promise.catch(() => this.longCache.delete(src));
    }
    this.longCache.delete(src);
    this.longCache.set(src, promise);
    while (this.longCache.size > MAX_LONG_IMAGES) this.longCache.delete(this.longCache.keys().next().value);
    return promise;
  }

  /**
   * frame = { img, url, alt, tag?, stepId, review?, scroll?, target?, busy? }
   *   target: { type:'click'|'pick'|'confirm'|'input'|'scroll'|'done', box, label, action?, text?, space?: 'content', reveal?, tolerancePx? }
   *   scroll: { region: action.scroll, label, arrow?: boolean }   — a scroller is laid over the base frame; `space: 'content'` boxes are in its content coordinates
   * Interactive only when target.type is click/pick/confirm/input/scroll.
   */
  async show(frame, { retry = false } = {}) {
    const token = ++this.token;
    this.last = frame;
    this.interactive = false;
    this._clearLayer();
    this.urlEl.textContent = frame.url || '';
    this.tagEl.hidden = !frame.tag;
    this.tagEl.textContent = frame.tag || '';
    this.setBusy(frame.busy || null);
    this.errEl.hidden = true;

    const src = this.assetUrl(frame.img);
    const longSrc = frame.scroll ? this.assetUrl(frame.scroll.region.img) : null;
    if (retry) {
      this.cache.delete(src);
      if (longSrc) this.longCache.delete(longSrc);
    }
    try {
      await Promise.all([this._load(src), longSrc ? this._loadLong(longSrc) : null]);
    } catch {
      if (token === this.token) this.errEl.hidden = false;
      return false;
    }
    if (token !== this.token) return false;
    if (this.img.getAttribute('src') !== src) this.img.src = src;
    this.img.alt = frame.alt || '';
    this._syncScroller(frame, longSrc);
    if (frame.target) this._buildTarget(frame.target);
    const pan = this._panBox(frame);
    if (pan && this.zoom > 1) this.reveal(pan);
    this.interactive = ['click', 'pick', 'confirm', 'input', 'scroll'].includes(frame.target?.type);
    this.viewportEl.dataset.frame = frame.target?.type || 'none';
    this._refresh();
    return true;
  }

  _clearLayer() {
    clearTimeout(this.checkTimer);
    clearTimeout(this.mismatchTimer);
    clearTimeout(this.sc?.settle);
    this.layer.replaceChildren();
    this.sc?.contentLayer.replaceChildren();
    this.field = null;
    this.viewportEl.dataset.frame = 'none';
  }

  _place(node, box) {
    const [x, y, w, h] = box;
    node.style.setProperty('--x', String(pct(x, this.vp.w)));
    node.style.setProperty('--y', String(pct(y, this.vp.h)));
    node.style.setProperty('--w', String(pct(w, this.vp.w)));
    node.style.setProperty('--h', String(pct(h, this.vp.h)));
  }

  /** Content coordinates → percentages of the scroller's content, so a resize keeps the box on its pixels. */
  _placeContent(node, box) {
    const at = contentPlacement(box, this.sc.region);
    for (const [name, value] of Object.entries(at)) node.style.setProperty(`--${name}`, String(value));
  }

  /* ───────── scroll region ─────────
   * DOM: .pl-scroll (the window, percent of the stage, clips) > .pl-scroll__view (the scroller) > .pl-scroll__inner (content, aspect ratio of the long image)
   *      > img + .pl-scroll__layer (hotspot / done mark, percent of the content). The position is kept in content px (`topC`) and converted with
   *      scale = clientWidth / box.w, so resizing, the guide fold and full screen keep it. Nothing here ever scrolls by itself except to restore that position. */

  _syncScroller(frame, longSrc) {
    const info = frame.scroll;
    if (frame.review || (this.carry && this.carry.stepId !== frame.stepId)) this.carry = null;
    if (!info) return this._unmountScroller();
    const rkey = regionKey(frame.stepId, info.region);
    const key = frame.review ? `${rkey}|review` : rkey;
    // review frames (read-only) always open at startAt, even when the previous frame used the same region
    if (this.sc?.key === key && !frame.review) {
      this.sc.arrowOn = Boolean(info.arrow);
      this.sc.scroller.setAttribute('aria-label', info.label || '스크롤 영역');
      this.sc.label = info.label;
      return;
    }
    const saved = frame.review ? undefined : this.carry?.tops.get(rkey);
    const top = clampTop(saved ?? info.region.startAt ?? 0, info.region.contentHeight, info.region.box[3]);
    this._mountScroller({ frame, key, rkey, longSrc, top });
  }

  _mountScroller({ frame, key, rkey, longSrc, top }) {
    this._unmountScroller();
    const { region, label, arrow } = frame.scroll;
    const win = document.createElement('div');
    win.className = 'pl-scroll';
    win.dataset.pl = 'scroll-win';
    const at = windowPlacement(region.box, this.vp);
    for (const [name, value] of Object.entries(at)) win.style.setProperty(`--${name}`, String(value));
    win.innerHTML = `
      <div class="pl-scroll__view" data-pl="scroller" role="region" tabindex="0">
        <div class="pl-scroll__inner" data-pl="scroll-inner" style="aspect-ratio: ${region.box[2]} / ${region.contentHeight}">
          <img class="pl-scroll__img" data-pl="scroll-img" alt="" draggable="false" decoding="async" />
          <div class="pl-scroll__layer" data-pl="scroll-layer"></div>
        </div>
      </div>
      <div class="pl-scroll__cue" data-pl="scroll-cue" aria-hidden="true">${CUE_ICON}<span>이 안을 스크롤해요</span></div>
      <div class="pl-scroll__arrow" data-pl="scroll-arrow" aria-hidden="true" hidden></div>`;
    const q = (k) => win.querySelector(`[data-pl="${k}"]`);
    const scroller = q('scroller');
    scroller.setAttribute('aria-label', label || '스크롤 영역');
    const s = (this.sc = {
      key, rkey, stepId: frame.stepId, review: Boolean(frame.review), region, label, win, scroller,
      inner: q('scroll-inner'), contentLayer: q('scroll-layer'), cue: q('scroll-cue'), arrow: q('scroll-arrow'),
      topC: top, startTop: top, scale: 0, w: 0, viewH: region.box[3], eps: 1, programmatic: null, settle: null, kbd: false, barDown: false, moved: false, dir: null, arrowOn: Boolean(arrow),
    });
    scroller.addEventListener('scroll', () => this._onScroll(s));
    scroller.addEventListener('wheel', () => this._settle(false), { passive: true });
    scroller.addEventListener('keydown', (event) => this._onKey(s, event));
    scroller.addEventListener('pointerdown', (event) => (s.barDown = event.target === scroller && isOnScrollbar(event.clientX, scroller.getBoundingClientRect(), scroller.clientWidth)));
    if (typeof ResizeObserver !== 'undefined') {
      s.ro = new ResizeObserver(() => this.sc === s && this._applyTop());
      s.ro.observe(scroller);
    }
    q('scroll-img').src = longSrc;
    this.viewportEl.insertBefore(win, this.layer);
    this.viewportEl.dataset.scroll = 'true';
    this._remember();
    this._applyTop();
  }

  _unmountScroller() {
    const s = this.sc;
    if (!s) return;
    this._remember();
    clearTimeout(s.settle);
    s.ro?.disconnect();
    s.win.remove();
    this.sc = null;
    delete this.viewportEl.dataset.scroll;
  }

  /** The learner's positions are kept (client only, never sent) for as long as the step is active — see docs/lab-contract.md "위치 보존". */
  _remember() {
    const s = this.sc;
    if (!s || s.review) return;
    if (!this.carry || this.carry.stepId !== s.stepId) this.carry = { stepId: s.stepId, tops: new Map() };
    this.carry.tops.set(s.rkey, s.topC);
  }

  /** Forgets every kept position and removes the scroller (restart, or the host moved the learner back). */
  resetScroll() {
    this.carry = null;
    this._unmountScroller();
  }

  /** Puts the scroller at the kept position for its current size (content px × scale). Also what a resize runs. */
  _applyTop() {
    const s = this.sc;
    if (!s) return;
    const w = s.scroller.clientWidth;
    if (!w) return;
    s.w = w;
    s.scale = w / s.region.box[2];
    const max = Math.max(0, s.scroller.scrollHeight - s.scroller.clientHeight);
    const want = Math.min(max, Math.max(0, s.topC * s.scale));
    if (Math.abs(s.scroller.scrollTop - want) > 0.5) {
      s.programmatic = want;
      s.scroller.scrollTop = want;
    }
    this._refresh();
  }

  _onScroll(s) {
    if (this.sc !== s) return;
    const w = s.scroller.clientWidth;
    if (!w || w !== s.w) return; // the size changed: _applyTop (ResizeObserver) restores the kept position first
    const px = s.scroller.scrollTop;
    if (s.programmatic != null && Math.abs(px - s.programmatic) <= 1.5) {
      s.programmatic = null; // our own restore, not the learner
      return this._refresh();
    }
    s.programmatic = null;
    s.topC = px / s.scale;
    this._remember();
    if (!s.moved && Math.abs(s.topC - s.startTop) > 2) {
      s.moved = true;
      s.cue.classList.add('is-gone');
    }
    const kbd = s.kbd;
    s.kbd = false;
    this._refresh();
    this._settle(kbd);
  }

  /** ↑ ↓ PageUp PageDown Space Home End on the focused scroller: instant (no smooth scrolling, reduced-motion friendly), so a key move is "settled" at once. */
  _onKey(s, event) {
    if (this.sc !== s || event.target !== s.scroller || event.altKey || event.ctrlKey || event.metaKey) return;
    const act = keyScroll(event.key, event.shiftKey, { viewPx: s.scroller.clientHeight });
    if (!act) return;
    event.preventDefault();
    const from = s.scroller.scrollTop;
    const to = keyTarget(act, { current: from, maxPx: s.scroller.scrollHeight - s.scroller.clientHeight });
    if (Math.abs(to - from) < 0.5) return this._settle(true); // already at that end: the key press is the learner's action
    s.kbd = true;
    s.scroller.scrollTo({ top: to, behavior: 'auto' });
  }

  _revealed() {
    const s = this.sc;
    const t = this.last?.target;
    return Boolean(s && t?.type === 'scroll' && s.scale && isRevealed({ top: s.topC, viewH: s.viewH, reveal: t.reveal, tolerancePx: t.tolerancePx, eps: s.eps }));
  }

  /** kind "scroll": done once the reveal rectangle is fully inside the window and has stayed there SETTLE_MS (immediately after a key move). Only the learner's own scrolling gets here. */
  _settle(immediate) {
    const s = this.sc;
    if (!s) return;
    clearTimeout(s.settle);
    if (this.last?.target?.type !== 'scroll' || !this.interactive || this.locked || !this._revealed()) return;
    if (immediate) this._finishScroll(false);
    else s.settle = setTimeout(() => this._finishScroll(true), SETTLE_MS);
  }

  _finishScroll(recheck) {
    const t = this.last?.target;
    if (!this.sc || t?.type !== 'scroll' || !this.interactive || this.locked || (recheck && !this._revealed())) return;
    this.onHit({ type: 'scroll', label: t.label });
  }

  /** Visibility of the target inside the window (hotspot focusability), the direction arrow, "more above/below" shading and test-friendly data-* attributes. */
  _refresh() {
    const s = this.sc;
    if (!s || !s.scale) return;
    s.viewH = s.scroller.clientHeight / s.scale;
    // 3 css px: scrollHeight/clientHeight are integers while the content is scaled by a fraction, so the very end can stay 1-2 px out of reach (seen at 1440x900)
    s.eps = 3 / s.scale;
    const { topC: top, viewH, eps, region } = s;
    s.win.dataset.top = (Math.round(top * 10) / 10).toString();
    s.win.dataset.more = [top > eps ? 'up' : '', top < region.contentHeight - viewH - eps ? 'down' : ''].filter(Boolean).join(' ');
    const t = this.last?.target;
    let dir = null;
    if (t?.space === 'content' && t.type === 'click') {
      // an off-screen hotspot is neither clickable nor focusable: focusing it would make the browser scroll to it (= doing it for the learner)
      const node = s.contentLayer.querySelector('[data-pl="hotspot"]');
      const vis = visibility({ top, viewH, rect: t.box, eps });
      if (node) {
        node.dataset.vis = vis;
        node.tabIndex = vis === 'full' ? 0 : -1;
        if (vis === 'none') node.setAttribute('aria-hidden', 'true');
        else node.removeAttribute('aria-hidden');
      }
      if (vis === 'none') dir = directionTo({ top, viewH, rect: t.box, eps });
    } else if (t?.type === 'scroll' && !this._revealed()) {
      dir = directionTo({ top, viewH, rect: t.reveal, eps });
    }
    this._showArrow(s.arrowOn ? dir : null);
  }

  /** The direction hint shown after 2 misses: a pill at the window edge on the side of the target. Purely informative (pointer-events: none, aria-hidden). */
  _showArrow(dir) {
    const s = this.sc;
    if (!s || dir === s.dir) return;
    s.dir = dir;
    s.arrow.hidden = !dir;
    if (dir) {
      s.arrow.dataset.dir = dir;
      s.arrow.innerHTML = `${ARROW_ICON[dir]}<span>${ARROW_TEXT[dir]}</span>`;
    }
    this.onDirection?.(dir);
  }

  /** Called by the player when the learner has missed twice on this action. */
  setArrow(on) {
    if (!this.sc) return;
    this.sc.arrowOn = Boolean(on);
    this._refresh();
  }

  direction() {
    return this.sc?.dir ?? null;
  }

  _buildTarget(target) {
    if (target.type === 'input') return this._buildInput(target);
    if (target.type === 'scroll') return this._buildRing(target);
    const inScroll = target.space === 'content' && this.sc;
    const parent = inScroll ? this.sc.contentLayer : this.layer;
    const place = (node) => (inScroll ? this._placeContent(node, target.box) : this._place(node, target.box));
    if (target.type === 'done') {
      const mark = document.createElement('div');
      mark.className = 'hl-hotspot hl-hotspot--done pl-static';
      mark.dataset.pl = 'done';
      mark.setAttribute('aria-hidden', 'true');
      place(mark);
      if (target.text) {
        const chip = document.createElement('span');
        chip.className = 'pl-static__text';
        chip.textContent = target.text;
        mark.append(chip);
      }
      parent.append(mark);
      return;
    }
    const button = document.createElement('button');
    button.type = 'button';
    button.className = `hl-hotspot${target.type === 'pick' ? ' hl-hotspot--pick' : ''}`;
    button.dataset.pl = 'hotspot';
    button.dataset.kind = target.type;
    button.setAttribute('aria-label', target.label);
    button.title = target.label;
    place(button);
    button.addEventListener('click', (event) => {
      event.stopPropagation();
      if (!this.interactive || this.locked) return;
      this.onHit(target);
    });
    parent.append(button);
  }

  /** kind "scroll" has no box: the window itself is what the learner is asked to act on. A ring around it, not clickable. */
  _buildRing(target) {
    const ring = document.createElement('div');
    ring.className = 'pl-scrollring';
    ring.dataset.pl = 'scroll-ring';
    ring.setAttribute('aria-hidden', 'true');
    this._place(ring, target.box);
    this.layer.append(ring);
  }

  _buildInput(target) {
    const { action, box } = target;
    const multiline = /\n/.test(action.value || '') || box[3] >= 110;
    const wrap = document.createElement('div');
    wrap.className = 'hl-hotspot hl-hotspot--input pl-inputbox';
    wrap.dataset.pl = 'hotspot';
    wrap.dataset.kind = 'input';
    this._place(wrap, box);
    wrap.style.setProperty('--fs', String(Math.max(0.6, ((box[3] * 0.4) / this.vp.w) * 100).toFixed(3)));
    const field = document.createElement(multiline ? 'textarea' : 'input');
    if (!multiline) field.type = 'text';
    field.className = 'pl-field';
    field.dataset.pl = 'input';
    field.setAttribute('aria-label', target.label);
    field.setAttribute('autocomplete', 'off');
    field.setAttribute('autocapitalize', 'off');
    field.setAttribute('autocorrect', 'off');
    field.spellcheck = false;
    field.enterKeyHint = multiline ? 'enter' : 'done';
    wrap.append(field);
    wrap.addEventListener('click', (event) => event.stopPropagation());

    let composing = false;
    const schedule = (delay) => {
      clearTimeout(this.checkTimer);
      clearTimeout(this.mismatchTimer);
      wrap.dataset.state = '';
      if (composing || this.locked) return;
      this.checkTimer = setTimeout(() => this._check(field, wrap, false), delay);
      this.mismatchTimer = setTimeout(() => {
        if (field.value.trim() && !this.validateInput(field.value)) wrap.dataset.state = 'mismatch';
      }, 1300);
    };
    field.addEventListener('input', () => schedule(350));
    field.addEventListener('paste', () => schedule(60));
    field.addEventListener('compositionstart', () => (composing = true));
    field.addEventListener('compositionend', () => {
      composing = false;
      schedule(350);
    });
    field.addEventListener('keydown', (event) => {
      const commit = multiline ? event.key === 'Enter' && (event.ctrlKey || event.metaKey) : event.key === 'Enter' && !event.isComposing;
      if (!commit) return;
      event.preventDefault();
      this._check(field, wrap, true);
    });
    this.layer.append(wrap);
    this.field = field;
  }

  _check(field, wrap, explicit) {
    if (this.locked || !this.field || this.field !== field) return;
    const value = field.value;
    if (this.validateInput(value)) {
      this.onHit({ type: 'input', value });
    } else if (explicit) {
      wrap.dataset.state = 'mismatch';
      this.onInputInvalid?.(value);
    }
  }

  _outside(event) {
    if (!this.interactive || this.locked) return;
    if (event.target.closest?.('[data-pl="hotspot"]')) return;
    const rect = this.viewportEl.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const vx = ((event.clientX - rect.left) / rect.width) * this.vp.w;
    const vy = ((event.clientY - rect.top) / rect.height) * this.vp.h;
    const s = this.sc;
    if (s && event.target instanceof Node && s.win.contains(event.target)) {
      if (s.barDown) return void (s.barDown = false); // dragging the scrollbar is scrolling, never a miss
      if (this.last?.target?.type === 'scroll') return; // working the window of a scroll action (tap, drag, select) is never a miss
      // inside the window: the point is reported in content coordinates (it moves with the scroll position), vx/vy place the ripple
      const at = clientToContent(event, s.inner.getBoundingClientRect(), s.region);
      return this.onOutside({ x: at.x, y: at.y, space: 'content', vx, vy });
    }
    this.onOutside({ x: vx, y: vy });
  }

  /** The element the learner is asked to act on: the hotspot (in the stage layer or inside the scroller) or the ring around a scroll window. */
  hotspot() {
    return this.viewportEl.querySelector('[data-pl="hotspot"]');
  }

  _marker() {
    return this.hotspot() || this.layer.querySelector('[data-pl="scroll-ring"]');
  }

  focusTarget({ force = false } = {}) {
    let node = this.field || this.hotspot();
    // an off-screen (or half-visible) hotspot must not take focus; arrow keys / PageDown then scroll the focused window instead
    if (node && this.sc && this.sc.win.contains(node) && node.dataset.vis !== 'full') node = this.sc.scroller;
    if (!node && this.last?.target?.type === 'scroll') node = this.sc?.scroller;
    if (!node || (!this.interactive && !force)) return;
    const active = document.activeElement;
    const free = !active || active === document.body || this.root.contains(active);
    const wantsFocus = this.field || Stage.keyboardMode;
    if ((free && wantsFocus) || force) node.focus({ preventScroll: true });
  }

  setLocked(value) {
    this.locked = value;
    this.viewportEl.classList.toggle('is-locked', value);
    for (const node of this.viewportEl.querySelectorAll('[data-pl="hotspot"]')) node.setAttribute('aria-disabled', String(value));
    if (this.field) this.field.readOnly = value;
  }

  setBusy(label) {
    this.busyEl.hidden = !label;
    if (label && this.zoom > 1) this.reveal([this.vp.w * 0.4, this.vp.h * 0.86, this.vp.w * 0.2, this.vp.h * 0.08]);
    this.busyLabel.textContent = label || '';
    this.viewportEl.classList.toggle('is-busy', Boolean(label));
    this.viewportEl.setAttribute('aria-busy', String(Boolean(label)));
  }

  success() {
    const node = this._marker();
    if (!node) return;
    node.classList.add('hl-hotspot--done', 'is-success');
    node.dataset.state = 'done';
    const rect = { x: node.style.getPropertyValue('--x'), y: node.style.getPropertyValue('--y'), w: node.style.getPropertyValue('--w'), h: node.style.getPropertyValue('--h') };
    const burst = document.createElement('div');
    burst.className = 'pl-burst';
    burst.setAttribute('aria-hidden', 'true');
    burst.style.left = `${Number(rect.x) + Number(rect.w) / 2}%`;
    burst.style.top = `${Number(rect.y) + Number(rect.h) / 2}%`;
    for (let i = 0; i < BURST_DOTS; i++) {
      const dot = document.createElement('i');
      dot.style.setProperty('--a', `${(360 / BURST_DOTS) * i}deg`);
      dot.style.setProperty('--d', `${34 + (i % 3) * 12}px`);
      dot.style.setProperty('--c', ['var(--hl-grad-blue)', 'var(--hl-grad-violet)', 'var(--hl-grad-pink)'][i % 3]);
      burst.append(dot);
    }
    // the burst lives in the same coordinate space as the marker (stage layer, or the scroller's content layer)
    node.parentElement.append(burst);
    setTimeout(() => burst.remove(), 900);
  }

  /** point = viewport pixels (where the ripple goes). */
  miss(point) {
    const ripple = document.createElement('span');
    ripple.className = 'pl-ripple';
    ripple.style.left = `${pct(point.x, this.vp.w)}%`;
    ripple.style.top = `${pct(point.y, this.vp.h)}%`;
    this.layer.append(ripple);
    setTimeout(() => ripple.remove(), 700);
    this.nudge();
  }

  nudge() {
    const node = this._marker();
    if (!node) return;
    node.classList.remove('is-miss');
    void node.offsetWidth;
    node.classList.add('is-miss');
    node.addEventListener('animationend', () => node.classList.remove('is-miss'), { once: true });
  }

  destroy() {
    this.token++;
    clearTimeout(this.checkTimer);
    clearTimeout(this.mismatchTimer);
    this._unmountScroller();
    this.longCache.clear();
    this.root.replaceChildren();
  }
}
