/* Scroll captures, part 1: how the player model treats action.scroll / kind "scroll", and the pure scroll math (no browser). */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { KINDS, LabError, buildModel, validateLab } from '../../assets/player/model.js';
import {
  LINE_PX, MAX_TOLERANCE_PX, PAGE_RATIO, SETTLE_MS, clampTop, clientToContent, contentPlacement, directionTo, isOnScrollbar, isRevealed, keyScroll, keyTarget, maxTop, pxToTop, regionKey, topToPx, visibility, windowPlacement,
} from '../../assets/player/scroll.js';

const EXT = fileURLToPath(new URL('../fixtures/labs-ext/', import.meta.url));
const readJson = (path) => JSON.parse(readFileSync(`${EXT}${path}`, 'utf8'));
const scrollLab = () => readJson('e2e-scroll/lab.json');
const clone = (value) => structuredClone(value);
const firstAction = (lab, si = 0, ti = 0, ai = 0) => lab.sections[si].steps[ti].actions[ai];

/* ───────── model ───────── */

test('the contract fixtures (scroll lab, challenge) are playable', () => {
  assert.deepEqual(validateLab(scrollLab()), []);
  assert.deepEqual(validateLab(readJson('ch-ok/lab.json')), []);
  assert.ok(KINDS.includes('scroll'));
});

test('a scroll action is ONE action: the model counts the same actions as the manifest (server totals)', () => {
  const lab = scrollLab();
  const model = buildModel(lab);
  const entry = readJson('index.json').labs.find((l) => l.id === 'e2e-scroll');
  assert.equal(model.total, 5);
  assert.equal(model.total, entry.totals.actions);
  assert.deepEqual(model.steps.map((t) => t.total), entry.sections[0].steps.map((t) => t.actions));
  assert.deepEqual(model.flat.map((f) => f.action.kind), ['scroll', 'click', 'click', 'scroll', 'click']);
});

test('buildModel fills startAt and tolerancePx and keeps content coordinates untouched', () => {
  const model = buildModel(scrollLab());
  const [scrollEnd, pressEnd, , scrollTop] = model.flat.map((f) => f.action);
  assert.equal(scrollEnd.scroll.startAt, 0);
  assert.equal(scrollEnd.tolerancePx, 0);
  assert.deepEqual(scrollEnd.reveal, [120, 2220, 680, 120]);
  assert.equal(scrollTop.scroll.startAt, 1920);
  assert.deepEqual(pressEnd.box, [300, 2250, 200, 60]); // content coordinates, not viewport
  assert.equal(pressEnd.tolerancePx, undefined); // tolerance is a scroll-action field
});

test('kind "scroll" needs scroll + reveal, has no box, and tolerancePx is 0..64', () => {
  const lab = scrollLab();
  assert.equal(firstAction(lab).box, undefined);

  const noScroll = clone(lab);
  delete firstAction(noScroll).scroll;
  assert.ok(validateLab(noScroll).some((p) => /scroll 영역이 필요/.test(p)));

  const noReveal = clone(lab);
  delete firstAction(noReveal).reveal;
  assert.ok(validateLab(noReveal).some((p) => /reveal/.test(p)));

  for (const tolerancePx of [-1, MAX_TOLERANCE_PX + 1, 'x']) {
    const bad = clone(lab);
    firstAction(bad).tolerancePx = tolerancePx;
    assert.ok(validateLab(bad).some((p) => /tolerancePx/.test(p)), String(tolerancePx));
  }
  const ok = clone(lab);
  firstAction(ok).tolerancePx = MAX_TOLERANCE_PX;
  assert.deepEqual(validateLab(ok), []);
  assert.throws(() => buildModel(noScroll), LabError);
});

test('scroll regions are validated structurally; click inside a region still needs its (content) box; other kinds cannot have one', () => {
  const lab = scrollLab();
  const region = (mutate) => {
    const bad = clone(lab);
    mutate(firstAction(bad).scroll);
    return validateLab(bad);
  };
  assert.ok(region((s) => (s.box = [1, 2, 3])).some((p) => /scroll\.box/.test(p)));
  assert.ok(region((s) => delete s.img).some((p) => /scroll\.img/.test(p)));
  assert.ok(region((s) => (s.contentHeight = 100)).some((p) => /contentHeight/.test(p)), 'shorter than the window');
  assert.ok(region((s) => (s.startAt = 2000)).some((p) => /startAt/.test(p)), 'past the end');
  assert.ok(region((s) => (s.startAt = -1)).some((p) => /startAt/.test(p)));

  const noBox = clone(lab);
  delete firstAction(noBox, 0, 0, 1).box;
  assert.ok(validateLab(noBox).some((p) => /box 는/.test(p)));

  const onInput = clone(readJson('ch-ok/lab.json'));
  firstAction(onInput, 0, 1, 0).scroll = clone(firstAction(scrollLab()).scroll);
  assert.ok(validateLab(onInput).some((p) => /click 이나 scroll/.test(p)));
});

/* ───────── math ───────── */

const REGION = { box: [240, 120, 800, 480], img: 'shots/feed-2400.png', contentHeight: 2400 };

test('placement is percent of the lab viewport for the window and percent of the content for what is inside it', () => {
  assert.deepEqual(windowPlacement(REGION.box, { w: 1280, h: 720 }), { x: 18.75, y: 16.6667, w: 62.5, h: 66.6667 });
  // a button at content (300, 2250, 200, 60): x / 800, y / 2400 — independent of the window position and of the scroll position
  assert.deepEqual(contentPlacement([300, 2250, 200, 60], REGION), { x: 37.5, y: 93.75, w: 25, h: 2.5 });
  assert.deepEqual(contentPlacement([0, 0, 800, 2400], REGION), { x: 0, y: 0, w: 100, h: 100 });
});

test('visibility: full / partial / none inside the window, with a sub-pixel eps', () => {
  const view = { top: 1000, viewH: 480 }; // window shows 1000..1480
  assert.equal(visibility({ ...view, rect: [0, 1100, 100, 100] }), 'full');
  assert.equal(visibility({ ...view, rect: [0, 1000, 100, 480] }), 'full', 'exactly the window');
  assert.equal(visibility({ ...view, rect: [0, 950, 100, 100] }), 'partial');
  assert.equal(visibility({ ...view, rect: [0, 1450, 100, 100] }), 'partial');
  assert.equal(visibility({ ...view, rect: [0, 500, 100, 100] }), 'none');
  assert.equal(visibility({ ...view, rect: [0, 1480, 100, 100] }), 'none', 'touching the edge is not visible');
  assert.equal(visibility({ ...view, rect: [0, 999.4, 100, 100], eps: 1 }), 'full', 'rounding of a css pixel');
  assert.equal(visibility({ ...view, rect: [0, 998, 100, 100], eps: 1 }), 'partial');
});

test('kind "scroll" completes only when the whole reveal rectangle is inside (± tolerancePx, ± eps)', () => {
  const reveal = [120, 2220, 680, 120]; // 2220..2340
  const at = (top, extra = {}) => isRevealed({ top, viewH: 480, reveal, ...extra });
  assert.equal(at(1920), true, 'bottom of the list: 1920..2400');
  assert.equal(at(1860), true, '1860..2340: exactly fits');
  assert.equal(at(1859), false, 'one pixel short at the bottom');
  assert.equal(at(1859, { tolerancePx: 8 }), true, 'tolerance lets the rectangle be cut off by 8px');
  assert.equal(at(1850, { tolerancePx: 8 }), false);
  assert.equal(at(1859.4, { eps: 1 }), true);
  assert.equal(at(0), false);
  // the top edge: reveal at y=120..220
  assert.equal(isRevealed({ top: 120, viewH: 480, reveal: [120, 120, 680, 100] }), true);
  assert.equal(isRevealed({ top: 121, viewH: 480, reveal: [120, 120, 680, 100] }), false, 'cut off at the top');
  assert.equal(isRevealed({ top: 121, viewH: 480, reveal: [120, 120, 680, 100], tolerancePx: 4 }), true);
  // the tolerance has the validator's cap
  assert.equal(isRevealed({ top: 1000, viewH: 480, reveal: [0, 900, 10, 10], tolerancePx: 1000 }), false, 'tolerance is capped at 64px');
  assert.equal(SETTLE_MS, 150);
});

test('the window shown by a native scrollbar (a little taller in content px) can still reach the very end', () => {
  const contentHeight = 2400;
  const viewH = 480 * 1.017; // scrollbar 12px: clientWidth is smaller, so a window of box.h css px shows more content px
  const bottom = clampTop(99999, contentHeight, viewH);
  assert.ok(isRevealed({ top: bottom, viewH, reveal: [0, 2280, 100, 120] }), 'a reveal that ends exactly at the content end is reachable');
  assert.ok(!isRevealed({ top: bottom, viewH: 480, reveal: [0, 2280, 100, 120] }), '…which is why the check uses the real window height');
});

test('directionTo: which way the target is (null when inside, or when it is taller than the window)', () => {
  const view = { top: 1000, viewH: 480 };
  assert.equal(directionTo({ ...view, rect: [0, 200, 10, 10] }), 'up');
  assert.equal(directionTo({ ...view, rect: [0, 2000, 10, 10] }), 'down');
  assert.equal(directionTo({ ...view, rect: [0, 1100, 10, 10] }), null);
  assert.equal(directionTo({ ...view, rect: [0, 900, 10, 200] }), 'up', 'cut off at the top: still needs going up');
  assert.equal(directionTo({ ...view, rect: [0, 1450, 10, 100] }), 'down');
  assert.equal(directionTo({ ...view, rect: [0, 900, 10, 900] }), null, 'cannot fit at all');
});

test('clampTop / maxTop / regionKey / px ↔ content conversions (resize keeps the position)', () => {
  assert.equal(maxTop(2400, 480), 1920);
  assert.equal(maxTop(300, 480), 0);
  assert.equal(clampTop(-5, 2400, 480), 0);
  assert.equal(clampTop(5000, 2400, 480), 1920);
  assert.equal(clampTop(Number.NaN, 2400, 480), 0);
  assert.equal(clampTop(700, 2400, 480), 700);

  const a = regionKey('1-1-01', { img: 'shots/feed.png', box: [240, 120, 800, 480] });
  assert.equal(a, '1-1-01|shots/feed.png|240,120,800,480');
  assert.notEqual(a, regionKey('1-1-02', { img: 'shots/feed.png', box: [240, 120, 800, 480] }), 'another step: another region');
  assert.notEqual(a, regionKey('1-1-01', { img: 'shots/other.png', box: [240, 120, 800, 480] }), 'another image');
  assert.notEqual(a, regionKey('1-1-01', { img: 'shots/feed.png', box: [240, 120, 800, 400] }), 'another window');

  // 700 content px at a 400px wide window (scale .5) and at 800px (scale 1)
  assert.equal(topToPx(700, 0.5), 350);
  assert.equal(topToPx(700, 1), 700);
  assert.equal(pxToTop(topToPx(700, 0.4375), 0.4375), 700);
  assert.equal(pxToTop(100, 0), 0);
});

test('clientToContent and scrollbar detection', () => {
  // the content is 400 css px wide for an 800px capture (scale .5), scrolled so that its top is 300px above the window
  const rect = { left: 100, top: 20 - 300, width: 400, height: 1200 };
  assert.deepEqual(clientToContent({ clientX: 100, clientY: 320 }, rect, REGION), { x: 0, y: 1200 });
  assert.deepEqual(clientToContent({ clientX: 300, clientY: 20 }, rect, REGION), { x: 400, y: 600 });
  assert.equal(isOnScrollbar(495, { left: 100 }, 388), true, 'right of the client area');
  assert.equal(isOnScrollbar(450, { left: 100 }, 388), false);
});

test('keys: ↑↓ one line, Page keys most of a window, Space (Shift = up), Home/End; anything else is not ours', () => {
  const viewPx = 400;
  assert.deepEqual(keyScroll('ArrowDown', false, { viewPx }), { by: LINE_PX });
  assert.deepEqual(keyScroll('ArrowUp', false, { viewPx }), { by: -LINE_PX });
  assert.deepEqual(keyScroll('PageDown', false, { viewPx }), { by: Math.round(viewPx * PAGE_RATIO) });
  assert.deepEqual(keyScroll('PageUp', false, { viewPx }), { by: -Math.round(viewPx * PAGE_RATIO) });
  assert.deepEqual(keyScroll(' ', false, { viewPx }), { by: 350 });
  assert.deepEqual(keyScroll(' ', true, { viewPx }), { by: -350 });
  assert.deepEqual(keyScroll('Home', false, { viewPx }), { to: 'start' });
  assert.deepEqual(keyScroll('End', false, { viewPx }), { to: 'end' });
  for (const key of ['Enter', 'Tab', 'a', 'ArrowLeft', 'Escape']) assert.equal(keyScroll(key, false, { viewPx }), null, key);

  assert.equal(keyTarget({ by: 350 }, { current: 100, maxPx: 1000 }), 450);
  assert.equal(keyTarget({ by: 350 }, { current: 900, maxPx: 1000 }), 1000, 'clamped at the end');
  assert.equal(keyTarget({ by: -350 }, { current: 100, maxPx: 1000 }), 0, 'clamped at the start');
  assert.equal(keyTarget({ to: 'end' }, { current: 0, maxPx: 1000 }), 1000);
  assert.equal(keyTarget({ to: 'start' }, { current: 500, maxPx: 1000 }), 0);
  assert.equal(keyTarget({ by: 10 }, { current: 0, maxPx: -5 }), 0, 'a window that does not scroll');
});
