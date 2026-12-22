/*
 * Pure math of scroll regions (action.scroll, docs/lab-contract.md "스크롤 캡처"). No DOM access, so it is unit-tested in Node.
 *
 * Vocabulary:
 *   region        action.scroll = { box:[x,y,w,h] (viewport px), img, contentHeight, startAt? }
 *   content px    pixels of region.img (0..contentHeight, width region.box[2]) — the coordinate space of click `box` and scroll `reveal`
 *   top           the scroll position in content px (what is at the top edge of the window)
 *   viewH         the height of the window in content px (clientHeight / scale; a native scrollbar makes it a little taller than box.h)
 *   scale         css px per content px = scroller.clientWidth / box.w
 */
import { pct } from './model.js';

/** A scroll action completes once its reveal rectangle has stayed fully inside the window this long (inertia is over). */
export const SETTLE_MS = 150;
export const MAX_TOLERANCE_PX = 64;
export const LINE_PX = 40;
export const PAGE_RATIO = 0.875;

/** Identifies the scroll region of an action inside its step: scroll positions are kept per this key while the step is active. */
export const regionKey = (stepId, scroll) => `${stepId}|${scroll.img}|${scroll.box.join(',')}`;

export const maxTop = (contentHeight, viewH) => Math.max(0, contentHeight - viewH);
export const clampTop = (top, contentHeight, viewH) => Math.min(maxTop(contentHeight, viewH), Math.max(0, Number.isFinite(top) ? top : 0));

/** Where the window sits in the (percent-based) stage: percentages of the lab viewport. */
export function windowPlacement(box, viewport) {
  const [x, y, w, h] = box;
  return { x: pct(x, viewport.w), y: pct(y, viewport.h), w: pct(w, viewport.w), h: pct(h, viewport.h) };
}

/** Where a content-space box sits inside the scroller: percentages of region.box[2] × contentHeight (so it scales with the content). */
export function contentPlacement(box, region) {
  const [x, y, w, h] = box;
  return { x: pct(x, region.box[2]), y: pct(y, region.contentHeight), w: pct(w, region.box[2]), h: pct(h, region.contentHeight) };
}

/**
 * How much of a content-space rectangle [x,y,w,h] is inside the window: 'full' | 'partial' | 'none'. eps (content px) absorbs sub-pixel rounding.
 * Only the vertical range matters (the image is exactly as wide as the window).
 */
export function visibility({ top, viewH, rect, eps = 0 }) {
  const a = rect[1];
  const b = rect[1] + rect[3];
  if (a >= top - eps && b <= top + viewH + eps) return 'full';
  return b > top && a < top + viewH ? 'partial' : 'none';
}

/** kind "scroll": the reveal rectangle, up to `tolerancePx` cut off above or below, is inside the window. */
export function isRevealed({ top, viewH, reveal, tolerancePx = 0, eps = 0 }) {
  const tol = Math.min(Math.max(0, tolerancePx || 0), MAX_TOLERANCE_PX) + eps;
  return reveal[1] >= top - tol && reveal[1] + reveal[3] <= top + viewH + tol;
}

/** Which way to scroll to bring `rect` into the window: 'up' | 'down' | null (already inside, or taller than the window). */
export function directionTo({ top, viewH, rect, eps = 0 }) {
  const above = rect[1] < top - eps;
  const below = rect[1] + rect[3] > top + viewH + eps;
  if (above === below) return null;
  return above ? 'up' : 'down';
}

/** Content px at the pointer of a mouse/touch event, given the on-screen rectangle of the content (it moves with the scroll position). */
export function clientToContent({ clientX, clientY }, rect, region) {
  return { x: ((clientX - rect.left) / rect.width) * region.box[2], y: ((clientY - rect.top) / rect.height) * region.contentHeight };
}

/** Whether a pointer at clientX is on the scroller's own (vertical) scrollbar: the part of the box right of the client area. */
export const isOnScrollbar = (clientX, rect, clientWidth) => clientX - rect.left >= clientWidth;

/**
 * The scroll a key press means, or null for other keys. Returns { to: 'start' | 'end' } or { by: css px }.
 * Arrow ↑↓ = one line, PageUp/PageDown = most of a window, Space = PageDown (Shift+Space = PageUp), Home/End = the ends.
 */
export function keyScroll(key, shift, { viewPx }) {
  switch (key) {
    case 'ArrowDown':
      return { by: LINE_PX };
    case 'ArrowUp':
      return { by: -LINE_PX };
    case 'PageDown':
      return { by: Math.round(viewPx * PAGE_RATIO) };
    case 'PageUp':
      return { by: -Math.round(viewPx * PAGE_RATIO) };
    case ' ':
    case 'Spacebar':
      return { by: (shift ? -1 : 1) * Math.round(viewPx * PAGE_RATIO) };
    case 'Home':
      return { to: 'start' };
    case 'End':
      return { to: 'end' };
    default:
      return null;
  }
}

/** Where a key press leads, in css px (clamped to [0, maxPx]). */
export function keyTarget(action, { current, maxPx }) {
  const raw = action.to === 'start' ? 0 : action.to === 'end' ? maxPx : current + action.by;
  return Math.min(Math.max(0, raw), Math.max(0, maxPx));
}

/** The same scroll position at another size: content px ↔ css px of the scroller. */
export const topToPx = (top, scale) => top * scale;
export const pxToTop = (px, scale) => (scale > 0 ? px / scale : 0);
