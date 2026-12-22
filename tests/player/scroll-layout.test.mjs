/*
 * Layout of scroll regions at every width × light/dark: the window stays on its pixels (percent of the stage), nothing overflows the page,
 * the cue / direction arrow stay inside the window, the hotspot inside the content stays exactly on its content coordinates and is on top.
 * Fixture: tests/fixtures/labs-ext/e2e-scroll (800x480 window over an 800x2400 capture, 1280x720 frame).
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { after, before, describe, it } from 'node:test';
import { assert, clickAt, counters, dataset, newContext, newPage, open, scrollInfo, scrollWin, startEnv, wheelTo } from './helpers.mjs';

const LAB = JSON.parse(readFileSync(fileURLToPath(new URL('../fixtures/labs-ext/e2e-scroll/lab.json', import.meta.url)), 'utf8'));
const BOX = LAB.sections[0].steps[0].actions[0].scroll.box;
const CONTENT_H = LAB.sections[0].steps[0].actions[0].scroll.contentHeight;
const HOT = LAB.sections[0].steps[0].actions[1].box;
const VP = LAB.viewport;
const SIZES = [
  { width: 1920, height: 1080 },
  { width: 1440, height: 900 },
  { width: 1280, height: 720 },
  { width: 1024, height: 768 },
  { width: 820, height: 1180 },
  { width: 390, height: 844 },
  { width: 360, height: 740 },
];
const embed = (query = '') => `/tests/player/embed.html?lab=e2e-scroll${query}`;

let env;
before(async () => {
  env = await startEnv();
});
after(async () => env?.stop());

const near = (actual, expected, tol, what) => assert.ok(Math.abs(actual - expected) <= tol, `${what}: ${actual} is not within ${tol} of ${expected}`);

const geometry = (page) =>
  page.evaluate(() => {
    const rect = (node) => {
      const r = node?.getBoundingClientRect();
      return r ? { l: r.left, t: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height } : null;
    };
    const q = (s) => document.querySelector(s);
    const hot = q('.pl [data-pl="hotspot"]');
    const inner = q('[data-pl="scroll-inner"]');
    const ir = rect(inner);
    const hr = rect(hot);
    const arrow = q('[data-pl="scroll-arrow"]');
    const cue = q('[data-pl="scroll-cue"]');
    const guide = q('.pl-guide');
    let top = null;
    if (hr) {
      const w = rect(q('[data-pl="scroll-win"]'));
      const l = Math.max(hr.l, w.l);
      const r = Math.min(hr.r, w.r);
      const t = Math.max(hr.t, w.t);
      const b = Math.min(hr.b, w.b);
      if (r > l && b > t) top = document.elementFromPoint((l + r) / 2, (t + b) / 2)?.closest('[data-pl="hotspot"]') ? 'hotspot' : document.elementFromPoint((l + r) / 2, (t + b) / 2)?.className;
    }
    const lum = (css) => {
      const m = css.match(/[\d.]+/g)?.map(Number);
      if (!m || m.length < 3) return null;
      const [r, g, b] = m.slice(0, 3).map((v) => {
        const c = v / 255;
        return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const contrast = (node) => {
      if (!node) return null;
      const s = getComputedStyle(node);
      const a = lum(s.color);
      const b = lum(s.backgroundColor);
      return a == null || b == null ? null : (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    };
    return {
      iw: innerWidth,
      overflowX: document.documentElement.scrollWidth - innerWidth,
      stage: rect(q('[data-pl="viewport"]')),
      win: rect(q('[data-pl="scroll-win"]')),
      inner: ir,
      hot: hr && { rect: hr, rel: { x: (hr.l - ir.l) / ir.w, y: (hr.t - ir.t) / ir.h, w: hr.w / ir.w, h: hr.h / ir.h }, top },
      cue: cue && !cue.classList.contains('is-gone') ? rect(cue) : null,
      arrow: arrow && !arrow.hidden ? { rect: rect(arrow), dir: arrow.dataset.dir, text: arrow.textContent.trim(), contrast: contrast(arrow) } : null,
      guide: rect(guide),
      guideFixed: guide ? getComputedStyle(guide).position === 'fixed' : false,
      scheme: document.documentElement.dataset.theme || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'),
    };
  });

function checkWindow(m, where) {
  assert.equal(m.overflowX, 0, `${where}: no horizontal overflow`);
  near(m.win.w / m.stage.w, BOX[2] / VP.w, 0.003, `${where}: window width follows the stage`);
  near(m.win.h / m.stage.h, BOX[3] / VP.h, 0.003, `${where}: window height follows the stage`);
  near((m.win.l - m.stage.l) / m.stage.w, BOX[0] / VP.w, 0.003, `${where}: window x`);
  near((m.win.t - m.stage.t) / m.stage.h, BOX[1] / VP.h, 0.003, `${where}: window y`);
  assert.ok(m.win.l >= m.stage.l - 0.5 && m.win.r <= m.stage.r + 0.5 && m.win.t >= m.stage.t - 0.5 && m.win.b <= m.stage.b + 0.5, `${where}: window is inside the stage`);
  if (!m.guideFixed) assert.ok(m.guide.r <= m.stage.l - 4, `${where}: the guide is left of the stage and does not overlap it`);
}

for (const scheme of ['light', 'dark']) {
  describe(`scroll region layout (${scheme})`, () => {
    it(`kind "scroll": window, ring, cue and the direction arrow at ${SIZES.map((s) => s.width).join(' / ')}`, async () => {
      const context = await newContext(env, { scheme, viewport: SIZES[1] });
      const page = await newPage(context);
      try {
        await open(page, env, embed());
        await page.waitForSelector('[data-pl="scroll-win"]');
        await page.waitForFunction(() => document.querySelector('[data-pl="scroll-img"]')?.complete && document.querySelector('[data-pl="scroller"]').clientWidth > 0);
        for (const size of SIZES) {
          await page.setViewportSize(size);
          await page.waitForTimeout(350);
          const m = await geometry(page);
          const where = `${scheme}@${size.width}x${size.height}`;
          checkWindow(m, where);
          assert.ok(m.cue, `${where}: the cue is shown`);
          assert.ok(m.cue.l >= m.win.l && m.cue.r <= m.win.r && m.cue.t >= m.win.t && m.cue.b <= m.win.b, `${where}: cue inside the window`);
        }
        // two misses on the static frame (below the window) → arrow toward the reveal; it stays inside the window at every size
        await page.setViewportSize(SIZES[1]);
        await page.waitForTimeout(250);
        await clickAt(page, 60, 650, VP);
        await clickAt(page, 90, 660, VP);
        await page.waitForFunction(() => document.querySelector('[data-pl="scroll-arrow"]:not([hidden])'));
        assert.equal((await counters(page)).misses, 2);
        for (const size of SIZES) {
          await page.setViewportSize(size);
          await page.waitForTimeout(350);
          const m = await geometry(page);
          const where = `${scheme}@${size.width}x${size.height}`;
          checkWindow(m, where);
          assert.ok(m.arrow, `${where}: arrow`);
          assert.equal(m.arrow.dir, 'down');
          assert.ok(!m.cue || m.cue.w === 0, `${where}: the arrow replaces the cue`);
          const a = m.arrow.rect;
          assert.ok(a.l >= m.win.l + 2 && a.r <= m.win.r - 2 && a.b <= m.win.b - 2 && a.t >= m.win.t, `${where}: arrow inside the window (${JSON.stringify(a)} in ${JSON.stringify(m.win)})`);
          assert.ok(m.arrow.contrast >= 4.5, `${where}: arrow text contrast ${m.arrow.contrast}`);
        }
        assert.equal((await scrollInfo(page, BOX)).scrollTop, 0, 'resizing and hints never scroll the window by themselves');
      } finally {
        await context.close();
      }
    });

    it(`click in the region: the hotspot stays on its content pixels, on top, at every width (position kept by ratio)`, async () => {
      const context = await newContext(env, { scheme, viewport: SIZES[1] });
      const page = await newPage(context);
      try {
        await open(page, env, embed('&start=1'));
        await page.waitForFunction(() => document.querySelector('.pl [data-pl="hotspot"]') && document.querySelector('[data-pl="scroller"]').clientWidth > 0);
        await wheelTo(page, BOX, CONTENT_H - BOX[3]);
        const before = (await scrollInfo(page, BOX)).top;
        for (const size of SIZES) {
          await page.setViewportSize(size);
          await page.waitForTimeout(350);
          const m = await geometry(page);
          const where = `${scheme}@${size.width}x${size.height}`;
          checkWindow(m, where);
          assert.ok(m.hot, `${where}: hotspot exists`);
          near(m.hot.rel.x, HOT[0] / BOX[2], 0.003, `${where}: hotspot x`);
          near(m.hot.rel.y, HOT[1] / CONTENT_H, 0.003, `${where}: hotspot y`);
          near(m.hot.rel.w, HOT[2] / BOX[2], 0.003, `${where}: hotspot w`);
          near(m.hot.rel.h, HOT[3] / CONTENT_H, 0.003, `${where}: hotspot h`);
          assert.equal(m.hot.top, 'hotspot', `${where}: nothing covers the hotspot (${m.hot.top})`);
          near((await scrollInfo(page, BOX)).top, before, 3, `${where}: scroll position kept`);
        }
        assert.equal((await dataset(page)).done, '1');
      } finally {
        await context.close();
      }
    });
  });
}

describe('scroll region layout: the window of every action of the lab, review included', () => {
  it('review frames and the plain click frame (no scroller) keep the page free of overflow at 390 and 1440', async () => {
    const context = await newContext(env, { viewport: SIZES[1] });
    const page = await newPage(context);
    try {
      await open(page, env, embed('&start=4'));
      await page.waitForFunction(() => document.querySelector('.pl')?.dataset.done === '4');
      assert.equal(await scrollWin(page).count(), 0, 'a plain click action has no scroller');
      await page.locator('.pl [data-tool="prev"]').click(); // review of the previous step (scroll up, startAt 1920)
      await page.waitForSelector('[data-pl="scroll-win"]');
      for (const size of [SIZES[1], SIZES[5]]) {
        await page.setViewportSize(size);
        await page.waitForTimeout(350);
        const m = await geometry(page);
        checkWindow(m, `review@${size.width}`);
      }
    } finally {
      await context.close();
    }
  });
});
