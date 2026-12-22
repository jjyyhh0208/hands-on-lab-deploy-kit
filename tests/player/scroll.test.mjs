/*
 * Scrollable captures (action.scroll / kind "scroll") on the contract fixture tests/fixtures/labs-ext/e2e-scroll:
 * a 800x2400 capture shown in a 800x480 window of a 1280x720 frame. Every scroll here is the learner's own (wheel / touch / keys / scrollbar);
 * the player must never scroll for them. Layout at every width is in scroll-layout.test.mjs.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { after, before, describe, it } from 'node:test';
import { loadLabFile, finishLab } from '../e2e/lib/ui.mjs';
import {
  apiCall, assert, clickAt, counters, dataset, events, hit, newContext, newPage, open, readyHotspot, reqLog, scrollInfo, scrollWin, scroller, startEnv, waitDone, waitPhase, wheelScroll, wheelTo,
} from './helpers.mjs';

const LAB = JSON.parse(readFileSync(fileURLToPath(new URL('../fixtures/labs-ext/e2e-scroll/lab.json', import.meta.url)), 'utf8'));
const BOX = LAB.sections[0].steps[0].actions[0].scroll.box; // [240, 120, 800, 480]
const CONTENT_H = LAB.sections[0].steps[0].actions[0].scroll.contentHeight; // 2400
const HOT_END = LAB.sections[0].steps[0].actions[1].box; // [300, 2250, 200, 60]
const MAX_TOP = CONTENT_H - BOX[3]; // 1920
const VP = LAB.viewport;
const embed = (query = '') => `/tests/player/embed.html?lab=e2e-scroll${query}`;

let env;
before(async () => {
  env = await startEnv();
});
after(async () => env?.stop());

async function withPage(options, fn, { lab } = {}) {
  const context = await newContext(env, options);
  if (lab) await context.route('**/labs/e2e-scroll/lab.json', (route) => route.fulfill({ contentType: 'application/json', body: JSON.stringify(lab) }));
  const page = await newPage(context);
  try {
    await fn(page, context);
    assert.deepEqual(page.errors, [], `console/page errors: ${page.errors.join(' | ')}`);
  } finally {
    await context.close();
  }
}

async function openScroll(page, query = '') {
  await open(page, env, embed(query));
  await page.waitForSelector('[data-pl="scroll-win"]');
  await page.waitForFunction(() => document.querySelector('[data-pl="scroll-img"]')?.complete);
  // the window applies its start position on the first layout
  await page.waitForFunction(() => document.querySelector('[data-pl="scroller"]').clientWidth > 0);
}

const doneNow = async (page) => Number((await dataset(page)).done);
const evs = async (page, type) => (await events(page)).filter((e) => !type || e.type === type);

/** The hotspot (it lives inside the scroller, in content coordinates) as a learner could hit it. */
async function hotInfo(page) {
  return page.evaluate(() => {
    const h = document.querySelector('.pl [data-pl="hotspot"]');
    const w = document.querySelector('.pl [data-pl="scroll-win"]');
    const inner = document.querySelector('.pl [data-pl="scroll-inner"]');
    if (!h || !w) return null;
    const r = h.getBoundingClientRect();
    const wr = w.getBoundingClientRect();
    const ir = inner.getBoundingClientRect();
    const l = Math.max(r.left, wr.left);
    const rr = Math.min(r.right, wr.right);
    const t = Math.max(r.top, wr.top);
    const b = Math.min(r.bottom, wr.bottom);
    return {
      vis: h.dataset.vis,
      tab: h.tabIndex,
      hidden: h.getAttribute('aria-hidden'),
      rect: { l: r.left, t: r.top, w: r.width, h: r.height },
      win: { l: wr.left, t: wr.top, r: wr.right, b: wr.bottom },
      rel: { x: (r.left - ir.left) / ir.width, y: (r.top - ir.top) / ir.height, w: r.width / ir.width, h: r.height / ir.height },
      visible: rr > l && b > t ? { x: (l + rr) / 2, y: (t + b) / 2 } : null,
    };
  });
}

const near = (actual, expected, tol, what) => assert.ok(Math.abs(actual - expected) <= tol, `${what}: ${actual} is not within ${tol} of ${expected}`);

describe('kind "scroll": scroll until the rectangle is visible', () => {
  it('starts at startAt with a cue; completes only once the reveal is fully inside AND has settled (wheel)', async () => {
    await withPage({ viewport: { width: 1440, height: 900 } }, async (page) => {
      await openScroll(page);
      let info = await scrollInfo(page, BOX);
      assert.equal(info.top, 0);
      assert.equal(info.cue, true, 'a "scroll in here" cue is shown until the learner first scrolls');
      assert.equal(info.more, 'down', 'soft edge on the side that has more');
      assert.equal(await page.locator('.pl [data-pl="hotspot"]').count(), 0, 'a scroll action has no box to press');
      assert.equal(await page.locator('.pl [data-pl="scroll-ring"]').count(), 1, 'the window itself is ringed');

      info = await wheelTo(page, BOX, 1700);
      near(info.top, 1700, 3, 'wheel moved the window');
      assert.equal(info.cue, false, 'the cue goes away after the first scroll');
      await page.waitForTimeout(450);
      assert.equal(await doneNow(page), 0, 'reveal 2220..2340 is not inside 1700..2180');

      info = await wheelTo(page, BOX, 1850, { tol: 2 });
      await page.waitForTimeout(450);
      assert.ok(info.top + info.viewH < 2340 - 1, `window ${info.top}..${info.top + info.viewH} stops short of the reveal (2340)`);
      assert.equal(await doneNow(page), 0, 'a few pixels short is still not done');
      assert.deepEqual(await evs(page), [], 'scrolling sends nothing to the host');

      await wheelTo(page, BOX, MAX_TOP);
      await waitDone(page, 1);
      const actions = await evs(page, 'action');
      assert.equal(actions.length, 1, 'ONE action event for the scroll action');
      assert.deepEqual([actions[0].stepId, actions[0].actionIndex], ['1-1-01', 0]);
      assert.equal((await evs(page, 'miss')).length, 0, 'scrolling is never a miss');
    });
  });

  it('a reveal that ends exactly at the end of the capture can be completed at any window width (scrollHeight/clientHeight rounding must not leave the last pixels out of reach)', async () => {
    const lab = structuredClone(LAB);
    lab.sections[0].steps[0].actions[0].reveal = [120, CONTENT_H - 120, 680, 120];
    // 914px is one of the widths where the rounded scroll range stays ~2 css px short of the true end (seen at 1440x900 in the real "Managed App" challenge)
    for (const width of [914, 1440]) {
      await withPage({ viewport: { width, height: 900 } }, async (page) => {
        await openScroll(page);
        await wheelTo(page, BOX, MAX_TOP);
        await waitDone(page, 1);
      }, { lab });
    }
  });

  it('passing through the reveal without stopping does not count (150 ms settle)', async () => {
    await withPage({}, async (page) => {
      await openScroll(page);
      await page.evaluate(() => {
        const view = document.querySelector('[data-pl="scroller"]');
        view.scrollTop = view.scrollHeight; // reveal fully visible…
        setTimeout(() => (view.scrollTop = 0), 60); // …but gone again before 150 ms
      });
      await page.waitForTimeout(500);
      assert.equal(await doneNow(page), 0);
      assert.equal((await evs(page, 'action')).length, 0);
      await wheelTo(page, BOX, MAX_TOP);
      await waitDone(page, 1);
    });
  });

  it('keyboard: the scroller is focusable with a visible ring; ↑ ↓ PageUp PageDown Space Home End scroll it exactly; End completes', async () => {
    await withPage({}, async (page) => {
      await openScroll(page);
      let focused = false;
      for (let i = 0; i < 12 && !focused; i++) {
        await page.keyboard.press('Tab');
        focused = await page.evaluate(() => document.activeElement?.dataset?.pl === 'scroller');
      }
      assert.ok(focused, 'Tab reaches the scroller');
      const ring = await page.evaluate(() => {
        const s = getComputedStyle(document.activeElement);
        return { style: s.outlineStyle, width: parseFloat(s.outlineWidth) };
      });
      assert.notEqual(ring.style, 'none');
      assert.ok(ring.width >= 2, `focus ring ${ring.width}px`);

      const scrollTop = async () => (await scrollInfo(page, BOX)).scrollTop;
      await page.keyboard.press('ArrowDown');
      near(await scrollTop(), 40, 1.5, 'ArrowDown = one line');
      await page.keyboard.press('ArrowUp');
      near(await scrollTop(), 0, 1.5, 'ArrowUp');
      const { clientHeight } = await scrollInfo(page, BOX);
      await page.keyboard.press('PageDown');
      near(await scrollTop(), Math.round(clientHeight * 0.875), 1.5, 'PageDown');
      await page.keyboard.press('Space');
      near(await scrollTop(), 2 * Math.round(clientHeight * 0.875), 1.5, 'Space = PageDown');
      await page.keyboard.press('Shift+Space');
      near(await scrollTop(), Math.round(clientHeight * 0.875), 1.5, 'Shift+Space = PageUp');
      await page.keyboard.press('PageUp');
      await page.keyboard.press('Home');
      assert.equal(await scrollTop(), 0);
      assert.equal(await doneNow(page), 0);
      await page.keyboard.press('End');
      await waitDone(page, 1);
      assert.equal((await evs(page, 'action')).length, 1);
    });
  });

  it('a reveal that is already visible from an inherited position is NOT auto-completed: the learner has to act (key / wheel)', async () => {
    const lab = structuredClone(LAB);
    const step = lab.sections[0].steps[0];
    step.actions.splice(1, 1, { ...structuredClone(step.actions[0]), id: 'scroll-again', label: '맨 아래 다시', reveal: [120, 2000, 680, 100] }); // visible at the bottom
    delete step.actions[1].popup;
    await withPage({}, async (page) => {
      await openScroll(page);
      await wheelTo(page, BOX, MAX_TOP);
      await waitDone(page, 1);
      await page.waitForFunction(() => document.querySelector('.pl')?.dataset.actionIndex === '1');
      await page.waitForTimeout(700);
      assert.equal(await doneNow(page), 1, 'still waiting: nothing the learner did');
      near((await scrollInfo(page, BOX)).top, MAX_TOP, 2, 'the window kept its position into the next action');
      await scroller(page).focus();
      await page.keyboard.press('End'); // already at the end: the key press itself is the learner's action
      await waitDone(page, 2);
    }, { lab });
  });

  it('tap/click inside the window is never a miss; a click on the fixed frame outside it is', async () => {
    await withPage({}, async (page) => {
      await openScroll(page);
      const r = await scrollWin(page).boundingBox();
      await page.mouse.click(r.x + r.width / 2, r.y + r.height / 2);
      await page.mouse.click(r.x + 30, r.y + 30);
      assert.equal((await counters(page)).misses, 0);
      assert.equal((await evs(page, 'miss')).length, 0);
      await clickAt(page, 60, 640, VP); // below the window, on the static frame
      assert.equal((await counters(page)).misses, 1);
      const misses = await evs(page, 'miss');
      assert.equal(misses.length, 1);
      assert.equal(misses[0].space, undefined, 'outside the window: viewport coordinates');
      near(misses[0].x, 60, 3, 'miss x (viewport px)');
      near(misses[0].y, 640, 3, 'miss y (viewport px)');
    });
  });

  it('dragging the window\'s scrollbar is scrolling, not a miss (mouse down + up on the scrollbar track)', async () => {
    await withPage({}, async (page) => {
      await openScroll(page);
      const info = await page.evaluate(() => {
        const v = document.querySelector('[data-pl="scroller"]');
        const r = v.getBoundingClientRect();
        return { bar: r.width - v.clientWidth, right: r.right, top: r.top, h: r.height };
      });
      if (info.bar > 1) {
        // headless Chrome may use overlay scrollbars (width 0); when there is a classic one, press on its track
        await page.mouse.click(info.right - info.bar / 2, info.top + info.h - 20);
        assert.equal((await evs(page, 'miss')).length, 0);
      }
      assert.equal((await counters(page)).misses, 0);
    });
  });

  it('touch: a vertical swipe scrolls the window only and never the page behind it; swiping to the end completes', async () => {
    await withPage({ viewport: { width: 390, height: 844 }, touch: true }, async (page, context) => {
      await openScroll(page);
      const cdp = await context.newCDPSession(page);
      // finger gestures through the DevTools protocol (touchStart → touchMove… → touchEnd): a real swipe that the browser turns into a scroll
      const swipe = async (dy) => {
        const r = await scrollWin(page).boundingBox();
        const x = Math.round(r.x + r.width / 2);
        const y0 = Math.round(r.y + r.height / 2 - dy / 2);
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y: y0 }] });
        for (let i = 1; i <= 10; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: Math.round(y0 + (dy * i) / 10) }] });
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        await page.waitForTimeout(250);
      };
      const pageY = () => page.evaluate(() => Math.round(window.scrollY));
      assert.equal(await pageY(), 0);
      await swipe(-200);
      const first = await scrollInfo(page, BOX);
      assert.ok(first.scrollTop > 50, `the window scrolled (${first.scrollTop})`);
      assert.equal(await pageY(), 0, 'the page behind did not move');
      for (let i = 0; i < 16; i++) await swipe(-250);
      await waitDone(page, 1);
      for (let i = 0; i < 3; i++) await swipe(-250); // past the end: contained, nothing chains to the page
      assert.equal(await pageY(), 0, 'overscroll at the end does not scroll the page');
      assert.equal((await counters(page)).misses, 0);
    });
  });
});

describe('click in a scroll region (content coordinates, visible part only)', () => {
  it('an off-screen target is not pressable: a click is a miss (content coords), 2 misses show the direction arrow, nothing ever scrolls by itself', async () => {
    await withPage({ viewport: { width: 1440, height: 900 } }, async (page) => {
      await openScroll(page, '&start=1');
      await page.waitForFunction(() => document.querySelector('.pl [data-pl="hotspot"]'));
      let hot = await hotInfo(page);
      assert.equal(hot.vis, 'none');
      assert.equal(hot.tab, -1, 'an off-screen hotspot cannot take focus (the browser would scroll to it)');
      assert.equal(hot.hidden, 'true');
      assert.ok(hot.rect.t >= hot.win.b - 1, 'it sits below the window, clipped');
      assert.equal(hot.visible, null);

      const r = await scrollWin(page).boundingBox();
      await page.mouse.click(r.x + r.width / 2, r.y + r.height / 2);
      assert.equal(await doneNow(page), 1);
      let misses = await evs(page, 'miss');
      assert.equal(misses.length, 1);
      assert.equal(misses[0].space, 'content');
      assert.equal(misses[0].reason, 'outside');
      near(misses[0].x, 400, 8, 'content x of the click (window centre)');
      near(misses[0].y, 240, 10, 'content y of the click (top = 0)');
      assert.equal((await scrollInfo(page, BOX)).arrow, null, 'no arrow after one miss');

      await page.mouse.click(r.x + r.width / 2 + 40, r.y + r.height / 2 + 40);
      misses = await evs(page, 'miss');
      assert.equal(misses.length, 2);
      await page.waitForFunction(() => document.querySelector('[data-pl="scroll-arrow"]:not([hidden])'));
      const info = await scrollInfo(page, BOX);
      assert.equal(info.arrow, 'down', 'the target is below the window');
      assert.equal(info.scrollTop, 0, 'two misses, the hint and the arrow never scroll the window');
      assert.equal((await evs(page, 'hint')).length, 1, 'the auto hint');
      assert.match(await page.locator('.pl [data-pl="scroll-arrow"]').innerText(), /아래로 스크롤/);
      assert.equal(await page.locator('.pl [data-pl="scroll-arrow"]').getAttribute('aria-hidden'), 'true');
      assert.match(await page.locator('.pl .hl-sr-only[aria-live]').innerText(), /아래/, 'the same meaning is spoken');

      // Tab never lands on the hidden hotspot, so it cannot scroll the target into view
      for (let i = 0; i < 8; i++) await page.keyboard.press('Tab');
      assert.equal(await page.evaluate(() => document.activeElement?.dataset?.pl === 'hotspot'), false);
      assert.equal((await scrollInfo(page, BOX)).scrollTop, 0);

      // now the learner scrolls: the arrow goes away and the hotspot is exactly on its content coordinates
      await wheelTo(page, BOX, MAX_TOP);
      await page.waitForFunction(() => document.querySelector('[data-pl="scroll-arrow"]')?.hidden);
      hot = await hotInfo(page);
      assert.equal(hot.vis, 'full');
      assert.equal(hot.tab, 0);
      near(hot.rel.x, HOT_END[0] / BOX[2], 0.003, 'hotspot x in content %');
      near(hot.rel.y, HOT_END[1] / CONTENT_H, 0.003, 'hotspot y in content %');
      near(hot.rel.w, HOT_END[2] / BOX[2], 0.003, 'hotspot w in content %');
      near(hot.rel.h, HOT_END[3] / CONTENT_H, 0.003, 'hotspot h in content %');
      await page.mouse.click(hot.visible.x, hot.visible.y);
      await waitDone(page, 2);
      const actions = await evs(page, 'action');
      assert.deepEqual(actions.map((a) => [a.stepId, a.actionIndex]), [['1-1-01', 1]]);
    });
  });

  it('a half-visible target: only the visible part is pressable; the clipped part (on the static frame) is a miss', async () => {
    await withPage({ viewport: { width: 1440, height: 900 } }, async (page) => {
      await openScroll(page, '&start=1');
      await page.waitForFunction(() => document.querySelector('.pl [data-pl="hotspot"]'));
      const info = await wheelTo(page, BOX, 1800, { tol: 2 }); // window 1800..2280, the button is 2250..2310
      near(info.top, 1800, 3, 'positioned');
      const hot = await hotInfo(page);
      assert.equal(hot.vis, 'partial');
      assert.ok(hot.visible && hot.visible.y < hot.win.b, 'part of it is inside the window');
      // the clipped half lies below the window: that is the static frame, not the button
      const below = { x: hot.rect.l + hot.rect.w / 2, y: hot.win.b + 4 };
      await page.mouse.click(below.x, below.y);
      assert.equal(await doneNow(page), 1, 'clicking where the clipped part would be does nothing');
      assert.equal((await evs(page, 'miss')).length, 1);
      await page.mouse.click(hot.visible.x, hot.visible.y);
      await waitDone(page, 2);
    });
  });

  it('a hotspot keeps working when the stage is resized and the window keeps its scroll position by ratio', async () => {
    await withPage({ viewport: { width: 1440, height: 900 } }, async (page) => {
      await openScroll(page, '&start=1');
      await page.waitForFunction(() => document.querySelector('.pl [data-pl="hotspot"]'));
      await wheelTo(page, BOX, 1000);
      const before = (await scrollInfo(page, BOX)).top;
      for (const size of [{ width: 1000, height: 800 }, { width: 1920, height: 1080 }, { width: 820, height: 900 }]) {
        await page.setViewportSize(size);
        await page.waitForTimeout(250);
        const info = await scrollInfo(page, BOX);
        near(info.top, before, 3, `position kept at ${size.width}px`);
        const hot = await hotInfo(page);
        near(hot.rel.x, HOT_END[0] / BOX[2], 0.003, `hotspot x@${size.width}`);
        near(hot.rel.y, HOT_END[1] / CONTENT_H, 0.003, `hotspot y@${size.width}`);
      }
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.waitForTimeout(250);
      await wheelTo(page, BOX, MAX_TOP);
      const hot = await hotInfo(page);
      assert.equal(hot.vis, 'full');
    });
  });
  it('folding the guide (a wider stage) keeps the hotspot on its content pixels and the window where it was', async () => {
    await withPage({ viewport: { width: 1440, height: 900 } }, async (page) => {
      await openScroll(page, '&start=1');
      await page.waitForFunction(() => document.querySelector('.pl [data-pl="hotspot"]'));
      await wheelTo(page, BOX, 1000);
      const before = await scrollInfo(page, BOX);
      const stageW = () => page.evaluate(() => document.querySelector('[data-pl="viewport"]').getBoundingClientRect().width);
      const w0 = await stageW();
      await page.locator('.pl [data-tool="guide"]').click(); // 안내 접기
      await page.waitForTimeout(400);
      assert.ok((await stageW()) > w0 + 20, 'the stage got wider');
      const after = await scrollInfo(page, BOX);
      near(after.top, before.top, 3, 'position kept when the guide folds');
      const hot = await hotInfo(page);
      near(hot.rel.x, HOT_END[0] / BOX[2], 0.003, 'hotspot x');
      near(hot.rel.y, HOT_END[1] / CONTENT_H, 0.003, 'hotspot y');
      await page.locator('.pl [data-tool="guide"]').click(); // 안내 펼치기
      await page.waitForTimeout(400);
      near((await scrollInfo(page, BOX)).top, before.top, 3, 'and when it opens again');
    });
  });
});

describe('position of the window', () => {
  it('is inherited by the next action of the same step and starts at startAt for another step', async () => {
    await withPage({ viewport: { width: 1440, height: 900 } }, async (page) => {
      await openScroll(page);
      await wheelTo(page, BOX, MAX_TOP);
      await waitDone(page, 1);
      await page.waitForFunction(() => document.querySelector('.pl [data-pl="hotspot"]'));
      let info = await scrollInfo(page, BOX);
      near(info.top, MAX_TOP, 3, 'press-end opens where scroll-end left the window');
      const hot = await hotInfo(page);
      assert.equal(hot.vis, 'full', 'so the button is already there');
      await page.mouse.click(hot.visible.x, hot.visible.y);
      await page.locator('[data-pl="popup"] [data-popup="ok"]').click(); // "맨 아래까지 왔어요"
      await waitDone(page, 2);
      assert.equal((await dataset(page)).stepId, '1-1-02');
      info = await scrollInfo(page, BOX);
      near(info.top, 0, 2, 'another step starts at startAt (0)');
      await readyHotspot(page);
      assert.equal((await hotInfo(page)).vis, 'none', 'the blue item is below the window');
      await wheelTo(page, BOX, 1300);
      const blue = await hotInfo(page);
      assert.equal(blue.vis, 'full');
      await page.mouse.click(blue.visible.x, blue.visible.y);
      await waitDone(page, 3);
      assert.equal((await dataset(page)).stepId, '1-1-03');
      info = await scrollInfo(page, BOX);
      near(info.top, 1920, 3, 'startAt 1920 of the "scroll up" action');
      await wheelTo(page, BOX, 0);
      await waitDone(page, 4);
      assert.equal((await dataset(page)).stepId, '1-1-04');
      assert.equal(await page.locator('.pl [data-pl="scroll-win"]').count(), 0, 'a plain click has no scroller');
      await hit(page);
      await waitPhase(page, 'labDone');
      assert.equal((await evs(page, 'action')).length, 5, 'five actions → five events (a scroll action is one)');
      assert.equal((await counters(page)).misses ?? 0, 0);
    });
  });

  it('is kept per region: another region of the same step starts at its own startAt, coming back restores the first', async () => {
    const lab = structuredClone(LAB);
    const step = lab.sections[0].steps[0];
    const region2 = { box: [240, 120, 800, 400], img: 'shots/feed-2400.png', contentHeight: 2400 };
    step.actions = [
      step.actions[0],
      { id: 'other-region', kind: 'click', img: 'shots/base-a.png', box: [300, 40, 200, 60], label: '위쪽 버튼', hint: '위쪽 버튼', scroll: region2 },
      { id: 'back', kind: 'click', img: 'shots/base-a.png', box: [300, 2250, 200, 60], label: '초록 버튼', hint: '초록 버튼', scroll: structuredClone(step.actions[0].scroll) },
    ];
    await withPage({ viewport: { width: 1440, height: 900 } }, async (page) => {
      await openScroll(page);
      await wheelTo(page, BOX, MAX_TOP);
      await waitDone(page, 1);
      await page.waitForFunction(() => document.querySelector('[data-pl="scroll-win"]') && document.querySelector('.pl')?.dataset.actionIndex === '1');
      near((await scrollInfo(page, [240, 120, 800, 400])).top, 0, 2, 'a different window (other box) starts at startAt');
      const hot = await hotInfo(page);
      assert.equal(hot.vis, 'full');
      await page.mouse.click(hot.visible.x, hot.visible.y);
      await waitDone(page, 2);
      near((await scrollInfo(page, BOX)).top, MAX_TOP, 3, 'back in the first region: its position was kept');
    }, { lab });
  });

  it('survives a wait frame (the window is hidden meanwhile) and a popup', async () => {
    const lab = structuredClone(LAB);
    const step = lab.sections[0].steps[0];
    step.actions[0].wait = { img: 'shots/base-b.png', ms: 400, label: '불러오는 중' };
    await withPage({ viewport: { width: 1440, height: 900 } }, async (page) => {
      await openScroll(page);
      await wheelTo(page, BOX, MAX_TOP);
      await page.waitForFunction(() => document.querySelector('.pl [data-pl="viewport"]')?.classList.contains('is-busy'));
      assert.equal(await page.locator('.pl [data-pl="scroll-win"]').count(), 0, 'no scroller while the wait frame is shown');
      await waitDone(page, 1);
      await page.waitForFunction(() => document.querySelector('.pl [data-pl="hotspot"]'));
      near((await scrollInfo(page, BOX)).top, MAX_TOP, 3, 'inherited after the wait frame');
    }, { lab });
  });

  it('solo: a reload starts every region at startAt (positions are never persisted)', async () => {
    await withPage({}, async (page) => {
      await open(page, env, '/lab/?lab=e2e-scroll');
      await page.waitForSelector('[data-pl="scroll-win"]');
      await wheelTo(page, BOX, MAX_TOP);
      await waitDone(page, 1);
      await page.waitForFunction(() => document.querySelector('.pl [data-pl="hotspot"]'));
      const stored = await page.evaluate(() => JSON.stringify({ ...localStorage }));
      assert.ok(!/scrollTop|"top"|topC/.test(stored), 'no scroll position in local progress');
      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.locator('.pl-screen [data-act="continue"]').click(); // "이어서 하기"
      await page.waitForSelector('[data-pl="scroll-win"]');
      await page.waitForFunction(() => document.querySelector('[data-pl="scroller"]').clientWidth > 0);
      assert.equal(await doneNow(page), 1);
      near((await scrollInfo(page, BOX)).top, 0, 2, 'back at startAt');
    });
  });
});

describe('review (read-only) and popups', () => {
  it('review: the window can be scrolled, nothing is pressable, no events and no misses; coming back starts at startAt', async () => {
    await withPage({ viewport: { width: 1440, height: 900 } }, async (page) => {
      await openScroll(page);
      await wheelTo(page, BOX, MAX_TOP);
      await waitDone(page, 1);
      await page.waitForFunction(() => document.querySelector('.pl [data-pl="hotspot"]'));
      const hot = await hotInfo(page);
      await page.mouse.click(hot.visible.x, hot.visible.y);
      await page.locator('[data-pl="popup"] [data-popup="ok"]').click();
      await waitDone(page, 2);
      const sent = (await events(page)).length;

      await page.locator('.pl [data-tool="prev"]').click();
      await page.waitForFunction(() => document.querySelector('.pl')?.dataset.review === 'true');
      assert.equal(await page.locator('.pl [data-pl="hotspot"]').count(), 0, 'no hotspots in review');
      assert.equal(await page.locator('.pl [data-pl="scroll-layer"] [data-pl="done"]').count(), 1, 'the revealed rectangle is marked inside the content');
      near((await scrollInfo(page, BOX)).top, 0, 2, 'review starts at startAt');
      await wheelScroll(page, 300);
      await page.waitForTimeout(150);
      assert.ok((await scrollInfo(page, BOX)).scrollTop > 100, 'scrolling is allowed (read-only)');
      await wheelTo(page, BOX, MAX_TOP);
      await page.waitForTimeout(500);
      const r = await scrollWin(page).boundingBox();
      await page.mouse.click(r.x + r.width / 2, r.y + r.height / 2);
      await page.waitForTimeout(100);
      assert.equal((await events(page)).length, sent, 'review sends nothing');
      assert.equal((await counters(page)).misses, 0);
      assert.equal(await doneNow(page), 2, 'and never advances');

      // second frame of the step (the press): marked at its box
      await page.locator('[data-pager="next"]').click();
      await page.waitForFunction(() => document.querySelector('[data-pl="scroll-layer"] [data-pl="done"]'));
      near((await scrollInfo(page, BOX)).top, 0, 2, 'each frame of the review starts at startAt');
      await page.locator('.pl-revbar__live').click();
      await page.waitForFunction(() => document.querySelector('.pl')?.dataset.review === 'false');
      near((await scrollInfo(page, BOX)).top, 0, 2, 'returning to the live step starts at startAt');
    });
  });

  it('a popup right after the action makes the window inert until it is closed; the next window then scrolls normally', async () => {
    await withPage({ viewport: { width: 1440, height: 900 } }, async (page) => {
      await openScroll(page, '&start=1');
      await page.waitForFunction(() => document.querySelector('.pl [data-pl="hotspot"]'));
      await wheelTo(page, BOX, MAX_TOP);
      const hot = await hotInfo(page);
      await page.mouse.click(hot.visible.x, hot.visible.y);
      await page.locator('[data-pl="popup"]').waitFor();
      assert.equal(await page.evaluate(() => document.querySelector('.pl').inert), true);
      await page.waitForSelector('[data-pl="scroll-win"]');
      const before = (await scrollInfo(page, BOX)).scrollTop;
      await wheelScroll(page, -300);
      await page.waitForTimeout(150);
      assert.equal((await scrollInfo(page, BOX)).scrollTop, before, 'the popup is modal: the window behind does not move');
      await page.keyboard.press('Escape');
      await page.locator('[data-pl="popup"]').waitFor({ state: 'detached' });
      await waitDone(page, 2);
      await wheelScroll(page, 200);
      await page.waitForTimeout(150);
      assert.ok((await scrollInfo(page, BOX)).scrollTop > 50, 'scrolls again');
    });
  });
});

describe('accessibility and motion', () => {
  it('390px phone (zoomed stage): the window scales with the stage; vertical swipes scroll it, horizontal ones pan the page; a tap presses the target', async () => {
    await withPage({ viewport: { width: 390, height: 844 }, touch: true }, async (page, context) => {
      await openScroll(page, '&start=1');
      await page.waitForFunction(() => document.querySelector('.pl [data-pl="hotspot"]'));
      await page.waitForTimeout(500); // the zoomed frame pans to the window
      const m = await page.evaluate(() => {
        const q = (s) => document.querySelector(s).getBoundingClientRect();
        const w = q('[data-pl="scroll-win"]');
        const v = q('[data-pl="viewport"]');
        return { overflowX: document.documentElement.scrollWidth - innerWidth, ratioW: w.width / v.width, ratioH: w.height / v.height, zoom: document.querySelector('.pl-browser').dataset.zoom };
      });
      assert.equal(m.overflowX, 0, 'no horizontal page overflow');
      near(m.ratioW, BOX[2] / VP.w, 0.003, 'window width follows the stage');
      near(m.ratioH, BOX[3] / VP.h, 0.003, 'window height follows the stage');

      const cdp = await context.newCDPSession(page);
      const drag = async (dx, dy) => {
        const r = await scrollWin(page).boundingBox();
        const x0 = Math.round(Math.max(r.x, 0) + 40);
        const y0 = Math.round(r.y + r.height / 2 - dy / 2);
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: x0, y: y0 }] });
        for (let i = 1; i <= 10; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: Math.round(x0 + (dx * i) / 10), y: Math.round(y0 + (dy * i) / 10) }] });
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        await page.waitForTimeout(700); // a flick keeps rolling for a moment
      };
      const zoomX = () => page.evaluate(() => Math.round(document.querySelector('.pl-zoom').scrollLeft));
      const x0 = await zoomX();
      await drag(0, -250);
      assert.ok((await scrollInfo(page, BOX)).scrollTop > 50, 'vertical swipe scrolls the window');
      assert.equal(await zoomX(), x0, 'and does not pan the zoomed frame');
      const top = (await scrollInfo(page, BOX)).scrollTop;
      await drag(120, 0);
      assert.ok((await zoomX()) < x0, 'a horizontal swipe on the window pans the zoomed frame (touch-action is not pan-y only)');
      assert.equal((await scrollInfo(page, BOX)).scrollTop, top, 'without moving the window');

      for (let i = 0; i < 12; i++) await drag(0, -250);
      const hot = await page.evaluate(() => {
        const h = document.querySelector('.pl [data-pl="hotspot"]').getBoundingClientRect();
        const w = document.querySelector('[data-pl="scroll-win"]').getBoundingClientRect();
        const z = document.querySelector('.pl-zoom').getBoundingClientRect();
        const l = Math.max(h.left, w.left, z.left, 0);
        const r = Math.min(h.right, w.right, z.right, innerWidth);
        const t = Math.max(h.top, w.top, z.top);
        const b = Math.min(h.bottom, w.bottom, z.bottom);
        return { vis: document.querySelector('.pl [data-pl="hotspot"]').dataset.vis, x: (l + r) / 2, y: (t + b) / 2, ok: r > l && b > t };
      });
      assert.equal(hot.vis, 'full');
      assert.ok(hot.ok, 'part of the target is on screen');
      await page.touchscreen.tap(hot.x, hot.y);
      await waitDone(page, 2);
      assert.equal((await counters(page)).misses, 0, 'swiping never produced a miss');
    });
  });

  it('a narrow window (a chat side panel) on a 390px screen: the cue and the direction arrow stay inside it — icon only when the text cannot fit', async () => {
    const lab = structuredClone(LAB);
    for (const s of lab.sections) for (const st of s.steps) for (const a of st.actions) if (a.scroll) a.scroll.box = [240, 120, 280, 480];
    await withPage({ viewport: { width: 390, height: 844 } }, async (page) => {
      await openScroll(page, '&start=1');
      const measure = (key) => page.evaluate((k) => {
        const el = document.querySelector(`[data-pl="${k}"]`);
        const win = document.querySelector('[data-pl="scroll-win"]').getBoundingClientRect();
        const r = el.getBoundingClientRect();
        const text = el.querySelector('span');
        return { winW: win.width, shown: !el.hidden && getComputedStyle(el).display !== 'none', left: r.left - win.left, right: win.right - r.right, textShown: getComputedStyle(text).display !== 'none', textRight: text.getBoundingClientRect().right - win.right };
      }, key);

      const cue = await measure('scroll-cue');
      assert.ok(cue.winW < 150, `precondition: the window is narrow (${cue.winW}px)`);
      assert.ok(cue.shown, 'the cue is shown');
      assert.ok(cue.left >= -0.5 && cue.right >= -0.5, `the cue pill is inside the window (${cue.left}/${cue.right})`);
      assert.equal(cue.textShown, false, 'the text is dropped when it cannot fit; the icon stays');

      const r = await scrollWin(page).boundingBox();
      await page.mouse.click(r.x + r.width / 2, r.y + r.height / 2);
      await page.mouse.click(r.x + r.width / 2 + 10, r.y + r.height / 2 + 10);
      await page.waitForFunction(() => document.querySelector('[data-pl="scroll-arrow"]:not([hidden])'));
      const arrow = await measure('scroll-arrow');
      assert.ok(arrow.left >= -0.5 && arrow.right >= -0.5, `the arrow pill is inside the window (${arrow.left}/${arrow.right})`);
      assert.equal(arrow.textShown, false, 'the arrow keeps only its icon (the direction is also spoken by the live region)');
    }, { lab });
  });

  it('a wide enough window keeps the cue text', async () => {
    await withPage({ viewport: { width: 1440, height: 900 } }, async (page) => {
      await openScroll(page);
      const shown = await page.evaluate(() => getComputedStyle(document.querySelector('[data-pl="scroll-cue"] span')).display !== 'none');
      assert.equal(shown, true);
    });
  });

  it('the window is a labelled focusable region; the picture is decorative; the hint is announced politely; the arrow is hidden from AT', async () => {
    await withPage({}, async (page) => {
      await openScroll(page);
      const attrs = await page.evaluate(() => {
        const v = document.querySelector('[data-pl="scroller"]');
        return {
          role: v.getAttribute('role'),
          label: v.getAttribute('aria-label'),
          tab: v.tabIndex,
          alt: document.querySelector('[data-pl="scroll-img"]').getAttribute('alt'),
          cue: document.querySelector('[data-pl="scroll-cue"]').getAttribute('aria-hidden'),
          arrow: document.querySelector('[data-pl="scroll-arrow"]').getAttribute('aria-hidden'),
          live: document.querySelector('.hl-sr-only[aria-live]').getAttribute('aria-live'),
        };
      });
      assert.deepEqual(attrs, { role: 'region', label: '긴 목록', tab: 0, alt: '', cue: 'true', arrow: 'true', live: 'polite' });
      await page.waitForFunction(() => /스크롤해서 계속/.test(document.querySelector('.hl-sr-only[aria-live]').textContent));
      // the kind chip says what to do in the guide, in words
      assert.match(await page.locator('.pl-todo__item.is-current').innerText(), /스크롤/);
    });
  });

  it('reduced motion: no pulsing/bobbing, no smooth scrolling, still plays through', async () => {
    await withPage({ reducedMotion: 'reduce' }, async (page) => {
      await openScroll(page);
      const styles = await page.evaluate(() => ({
        ring: getComputedStyle(document.querySelector('[data-pl="scroll-ring"]')).animationName,
        cue: getComputedStyle(document.querySelector('[data-pl="scroll-cue"]')).animationName,
        behavior: getComputedStyle(document.querySelector('[data-pl="scroller"]')).scrollBehavior,
      }));
      assert.deepEqual(styles, { ring: 'none', cue: 'none', behavior: 'auto' });
      await scroller(page).focus();
      await page.keyboard.press('End');
      await waitDone(page, 1);
    });
  });
});

describe('class mode: the server counts one action per scroll action', () => {
  it('plays the whole lab; progress events are strictly serial, exactly one `action` per action, misses/hints counted, snapshot total = manifest total', async () => {
    const lab = loadLabFile('e2e-scroll');
    const total = lab.sections[0].steps.reduce((n, t) => n + t.actions.length, 0);
    await withPage({ viewport: { width: 1440, height: 900 }, pollMs: 600000 }, async (student, context) => {
      await open(student, env, '/lab/');
      await student.locator('.pl-error, .hl-list').first().waitFor();
      const classId = await apiCall(
        student,
        async (api) => {
          await api.admin.login('demo');
          const { class: cls } = await api.admin.createClass({ title: '스크롤 클래스', labId: 'e2e-scroll' });
          await api.admin.updateClass(cls.id, { enrollmentOpen: true, gates: { '1-1': true } });
          await api.classes.join(cls.id, '민지');
          return cls.id;
        },
        null,
      );
      await open(student, env, `/lab/?class=${classId}`);
      await waitDone(student, 0);
      await student.waitForSelector('[data-pl="scroll-win"]');
      // a miss inside the window of a click action and one hint, like a real learner
      await wheelTo(student, BOX, MAX_TOP);
      await waitDone(student, 1);
      await student.waitForFunction(() => document.querySelector('.pl [data-pl="hotspot"]'));
      const r = await scrollWin(student).boundingBox();
      await student.mouse.click(r.x + 20, r.y + 20);
      await student.locator('.pl [data-tool="prev"]').waitFor();
      await finishLab(student, lab);

      const log = await reqLog(student);
      assert.equal(log.max, 1, 'requests are never concurrent');
      const sent = log.list.filter((r2) => r2.path === '/api/me/progress');
      assert.equal(sent.filter((r2) => r2.event === 'action').length, total, 'one `action` per action — the scroll actions included');
      assert.equal(sent.filter((r2) => r2.event === 'miss').length, 1);
      assert.ok(sent.every((r2) => r2.status === 200), JSON.stringify(sent));
      const snap = await apiCall(student, (api) => api.me.get());
      assert.equal(snap.participant.progress.doneActions, total);
      assert.equal(snap.participant.progress.totalActions, total);
      assert.equal(snap.participant.metrics.misses, 1);
      assert.equal(snap.participant.status, 'finished');
    });
  });
});
