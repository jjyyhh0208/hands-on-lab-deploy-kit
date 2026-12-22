/*
 * Layout of the player on the REAL Lab 1 (labs/copilot-superapp, 1600x1000 captures): the captured screen fills the free area at every
 * window size, boxes stay exactly on their UI at every size, nothing overlaps or is clipped, and the view tools (guide toggle,
 * full screen, zoom) never weaken the strict click-through.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { after, before, describe, it } from 'node:test';
import { assert, clickAt, counters, dataset, hit, newContext, newPage, open, readyHotspot, startEnv, typeInto, waitDone } from './helpers.mjs';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const LAB_ID = 'copilot-superapp';
const LAB = JSON.parse(readFileSync(join(ROOT, 'labs', LAB_ID, 'lab.json'), 'utf8'));
const FLAT = LAB.sections.flatMap((s) => s.steps.flatMap((t) => t.actions.map((action, ai) => ({ stepId: t.id, ai, action }))));
const gOf = (stepId, ai) => FLAT.findIndex((f) => f.stepId === stepId && f.ai === ai);
const VP = LAB.viewport;
const SCENARIOS = {
  click: gOf('1-1-01', 0),
  input: gOf('1-1-09', 0),
  filepick: gOf('1-1-12', 1),
  wait: gOf('1-1-13', 0),
};

let env;
before(async () => {
  env = await startEnv();
});
after(async () => env?.stop());

async function openLab(page, done) {
  await open(page, env, '/lab/');
  await page.evaluate(([key, saved]) => localStorage.setItem(key, JSON.stringify(saved)), [
    `hl.player.solo.v1.${LAB_ID}`,
    { v: 1, version: LAB.version, total: FLAT.length, done, stats: { ms: 0, misses: 0, hints: 0, sections: {} }, updatedAt: Date.now() },
  ]);
  await open(page, env, `/lab/?lab=${LAB_ID}`);
  if (done > 0) await page.locator('.pl-screen [data-act="continue"]').click();
  // a section's first action opens on its intro screen (section.intro): press its start button
  await page.locator('.pl-screen [data-act="start-section"]').click({ timeout: 2500 }).catch(() => {});
  await readyHotspot(page);
  await page.waitForFunction(() => document.querySelector('.pl [data-pl="viewport"] img')?.complete);
}

/** Waits until the zoom window has stopped scrolling (the player pans smoothly to the next target). */
async function settle(page) {
  let last = '';
  for (let i = 0; i < 40; i++) {
    const now = await page.evaluate(() => {
      const z = document.querySelector('.pl-zoom');
      return `${Math.round(z.scrollLeft)},${Math.round(z.scrollTop)}`;
    });
    if (now === last) return;
    last = now;
    await page.waitForTimeout(120);
  }
}

/** Geometry of everything that matters, in CSS pixels of the current window. */
const measure = (page) =>
  page.evaluate(() => {
    const rect = (node) => {
      const r = node?.getBoundingClientRect();
      return r ? { x: r.x, y: r.y, w: r.width, h: r.height, l: r.left, t: r.top, r: r.right, b: r.bottom } : null;
    };
    const q = (s) => document.querySelector(s);
    const spot = q('.pl [data-pl="hotspot"]');
    const hr = rect(spot);
    // the part of the hotspot that is actually on screen (inside the window and the zoom window): that is where a finger can hit it
    const zr = q('.pl-zoom').getBoundingClientRect();
    const vl = Math.max(hr.l, zr.left, 0);
    const vr = Math.min(hr.r, zr.right, innerWidth);
    const vt = Math.max(hr.t, zr.top, 0);
    const vb = Math.min(hr.b, zr.bottom, innerHeight);
    const visible = vr > vl && vb > vt ? { x: (vl + vr) / 2, y: (vt + vb) / 2, w: vr - vl, h: vb - vt } : null;
    const top = visible ? document.elementFromPoint(visible.x, visible.y) : null;
    return {
      iw: innerWidth,
      ih: innerHeight,
      overflowX: document.documentElement.scrollWidth - innerWidth,
      scrollY: document.documentElement.scrollHeight - innerHeight,
      stage: rect(q('[data-pl="viewport"]')),
      frame: rect(q('.pl-browser')),
      zoomBox: rect(q('.pl-zoom')),
      col: rect(q('.pl-stagecol')),
      guide: rect(q('.pl-guide')),
      guideVisible: getComputedStyle(q('.pl-guide')).display !== 'none',
      guidePos: getComputedStyle(q('.pl-guide')).position,
      spot: hr,
      visible,
      onTop: Boolean(top?.closest('[data-pl="hotspot"]')),
      topTag: top ? `${top.tagName}.${top.className}`.slice(0, 60) : null,
      zoom: q('.pl-browser').dataset.zoom,
    };
  });

function expectSpot(m, box, where) {
  const rx = (m.spot.l - m.stage.l) / m.stage.w;
  const ry = (m.spot.t - m.stage.t) / m.stage.h;
  assert.ok(Math.abs(rx - box[0] / VP.w) < 0.003, `${where}: x ${rx} vs ${box[0] / VP.w}`);
  assert.ok(Math.abs(ry - box[1] / VP.h) < 0.003, `${where}: y ${ry} vs ${box[1] / VP.h}`);
  assert.ok(Math.abs(m.spot.w / m.stage.w - box[2] / VP.w) < 0.003, `${where}: w`);
  assert.ok(Math.abs(m.spot.h / m.stage.h - box[3] / VP.h) < 0.003, `${where}: h`);
}

const DESKTOP = [
  { width: 1920, height: 1080, minStage: 1400 },
  { width: 1440, height: 900, minStage: 1000 },
  { width: 1280, height: 720, minStage: 900 },
];

describe('desktop: the captured screen fills the free area', () => {
  for (const [name, done] of Object.entries(SCENARIOS)) {
    it(`${name}: boxes exact, nothing overlaps, no page scroll at 1920x1080 / 1440x900 / 1280x720`, async () => {
      const context = await newContext(env, { viewport: { width: 1440, height: 900 } });
      const page = await newPage(context);
      try {
        await openLab(page, done);
        const box = FLAT[done].action.box;
        for (const size of DESKTOP) {
          await page.setViewportSize({ width: size.width, height: size.height });
          await page.waitForTimeout(250);
          const m = await measure(page);
          const where = `${name}@${size.width}x${size.height}`;
          assert.ok(Math.abs(m.stage.w / m.stage.h - VP.w / VP.h) < 0.01, `${where}: aspect ratio kept`);
          assert.ok(m.stage.w >= size.minStage, `${where}: stage ${Math.round(m.stage.w)}px is at least ${size.minStage}px (was 918px before)`);
          assert.equal(m.overflowX, 0, `${where}: no horizontal overflow`);
          assert.equal(m.scrollY, 0, `${where}: the whole player fits the window, no page scroll`);
          assert.ok(m.guide.r <= m.stage.l - 8, `${where}: the guide (right ${m.guide.r}) is left of the stage (left ${m.stage.l}), not overlapping it`);
          // "full": limited by the width of its column, or by the height of the window — never by a leftover cap
          const widthBound = m.col.r - m.stage.r <= 2;
          const heightBound = m.ih - m.frame.b <= 24;
          assert.ok(widthBound || heightBound, `${where}: stage neither fills its column (${m.col.r - m.stage.r}px short) nor the window height (${m.ih - m.frame.b}px short)`);
          expectSpot(m, box, where);
          assert.ok(m.onTop, `${where}: the hotspot is not covered (${m.topTag})`);
        }
      } finally {
        await context.close();
      }
    });
  }

  it('file dialog: select the row, then the confirm button, at 1920x1080 (hotspots stay inside the dialog)', async () => {
    const context = await newContext(env, { viewport: { width: 1920, height: 1080 } });
    const page = await newPage(context);
    try {
      const g = SCENARIOS.filepick;
      await openLab(page, g);
      const a = FLAT[g].action;
      const m = await measure(page);
      expectSpot(m, a.box, 'row');
      // the row hotspot ends at the dialog's right edge (x=1355 of 1600), not at the image edge
      assert.ok(a.box[0] + a.box[2] <= 1356, `row box right edge ${a.box[0] + a.box[2]}`);
      await clickAt(page, a.box[0] + a.box[2] / 2, a.box[1] + a.box[3] / 2, VP);
      await page.waitForFunction(() => document.querySelector('.pl [data-pl="hotspot"]')?.dataset.kind === 'confirm');
      const confirm = await measure(page);
      expectSpot(confirm, a.choices.confirm.box, 'confirm');
      assert.ok(confirm.onTop);
      await hit(page);
      await waitDone(page, g + 1);
    } finally {
      await context.close();
    }
  });

  it('wait frame: the "generating" pill stays inside the stage and blocks clicks', async () => {
    const context = await newContext(env, { viewport: { width: 1440, height: 900 } });
    const page = await newPage(context);
    try {
      await openLab(page, SCENARIOS.wait);
      await hit(page);
      await page.locator('.pl-busy').waitFor({ state: 'visible' });
      const r = await page.evaluate(() => {
        const b = document.querySelector('.pl-busy').getBoundingClientRect();
        const v = document.querySelector('[data-pl="viewport"]').getBoundingClientRect();
        return { inside: b.left >= v.left && b.right <= v.right && b.top >= v.top && b.bottom <= v.bottom, misses: Number(document.querySelector('[data-pl="misses"] b')?.textContent) };
      });
      assert.ok(r.inside, 'busy pill is inside the stage');
      await clickAt(page, 300, 300, VP);
      assert.equal((await counters(page)).misses, r.misses, 'clicks during the wait frame are not misses');
    } finally {
      await context.close();
    }
  });
});

describe('guide: collapse, remember, full screen — strictness unchanged', () => {
  it('collapsing the guide gives the stage the whole window; "what to do now" moves into the browser bar; hint/copy/state survive', async () => {
    const context = await newContext(env, { viewport: { width: 1440, height: 900 } });
    const page = await newPage(context);
    try {
      const g = SCENARIOS.input;
      await openLab(page, g);
      const open1 = await measure(page);
      assert.equal(await page.locator('.pl[data-guide]').getAttribute('data-guide'), 'open');
      assert.equal(await page.locator('.pl-now').isVisible(), false, 'the in-bar strip is only for the collapsed guide');
      const order = await page.evaluate(() => ({
        guideFirstInDom: Boolean(document.querySelector('.pl-guide').compareDocumentPosition(document.querySelector('.pl-stagecol')) & Node.DOCUMENT_POSITION_FOLLOWING),
        toggleLeftOfTools: document.querySelector('[data-tool="guide"]').getBoundingClientRect().right <= document.querySelector('[data-tool="prev"]').getBoundingClientRect().left,
      }));
      assert.ok(order.guideFirstInDom, 'the guide comes before the stage in the DOM: Tab and screen-reader order follow the visual order (guide → screen)');
      assert.ok(order.toggleLeftOfTools, 'the guide toggle sits at the left end of the frame bar, next to the guide');

      // ask for the hint while the guide is open, then collapse
      await page.locator('.pl-hint [data-act="hint"]').click();
      await page.locator('.pl-hint__box').waitFor();
      assert.deepEqual(await counters(page), { misses: 0, hints: 1 });

      await page.locator('[data-tool="guide"]').click();
      assert.equal(await page.locator('.pl').getAttribute('data-guide'), 'min');
      await page.waitForTimeout(200);
      const closed = await measure(page);
      assert.equal(closed.guideVisible, false);
      assert.ok(closed.stage.w > open1.stage.w + 100, `stage grew ${Math.round(open1.stage.w)} → ${Math.round(closed.stage.w)}`);
      assert.equal(closed.scrollY, 0);
      expectSpot(closed, FLAT[g].action.box, 'collapsed');
      assert.ok(closed.onTop);
      assert.ok(closed.ih - closed.frame.b <= 24, 'collapsed: limited only by the window height');

      const now = page.locator('.pl-now');
      assert.equal(await now.isVisible(), true);
      assert.match(await now.innerText(), /입력/);
      assert.equal(await now.locator('.pl-now__hint').count(), 1, 'the hint that was already asked for is shown in the bar');
      assert.deepEqual(await counters(page), { misses: 0, hints: 1 }, 'collapsing does not count as a hint');
      assert.equal(await now.locator('[data-now="copy"]').count(), 1, 'copy button for the text to type');

      // strict: wrong click is still a miss; typing still advances
      await clickAt(page, 900, 100, VP);
      await page.waitForFunction(() => document.querySelector('[data-pl="misses"] b')?.textContent === '1');
      assert.equal((await dataset(page)).done, String(g));
      await typeInto(page, FLAT[g].action.value);
      await waitDone(page, g + 1);

      // remembered after a reload
      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.locator('.pl-screen [data-act="continue"]').click();
      await readyHotspot(page);
      assert.equal(await page.locator('.pl').getAttribute('data-guide'), 'min');

      // expand again: the checklist and the earlier state are all there
      await page.locator('[data-tool="guide"]').click();
      assert.equal(await page.locator('.pl').getAttribute('data-guide'), 'open');
      await page.locator('.pl-guide .pl-todo').waitFor({ state: 'visible' });
      assert.equal(await page.locator('.pl-now').isVisible(), false);
    } finally {
      await context.close();
    }
  });

  it('full screen: the top bar goes away and the stage grows; leaving restores everything', async (t) => {
    const context = await newContext(env, { viewport: { width: 1440, height: 900 } });
    const page = await newPage(context);
    try {
      await openLab(page, SCENARIOS.click);
      if (!(await page.evaluate(() => document.fullscreenEnabled))) return t.skip('Fullscreen API is not available in this browser');
      const before = await measure(page);
      await page.locator('[data-tool="full"]').click();
      await page.waitForFunction(() => Boolean(document.fullscreenElement), undefined, { timeout: 5000 }).catch(() => {});
      if (!(await page.evaluate(() => Boolean(document.fullscreenElement)))) return t.skip('headless browser refused full screen');
      await page.waitForFunction(() => document.documentElement.classList.contains('pl-fs'));
      await page.waitForTimeout(300);
      assert.equal(await page.locator('.hl-topbar').isVisible(), false);
      const full = await measure(page);
      assert.ok(full.stage.w >= before.stage.w, `full screen stage ${Math.round(full.stage.w)} ≥ ${Math.round(before.stage.w)}`);
      assert.equal(full.scrollY, 0);
      expectSpot(full, FLAT[SCENARIOS.click].action.box, 'fullscreen');
      assert.equal(await page.locator('[data-tool="full"]').getAttribute('aria-pressed'), 'true');
      await hit(page); // still playable
      await waitDone(page, SCENARIOS.click + 1);
      await page.locator('[data-tool="full"]').click();
      await page.waitForFunction(() => !document.fullscreenElement);
      await page.waitForFunction(() => !document.documentElement.classList.contains('pl-fs'));
      assert.equal(await page.locator('.hl-topbar').isVisible(), true);
    } finally {
      await context.close();
    }
  });
});

describe('tablet and phone: edge-to-edge stage above the sheet, zoom keeps the targets tappable', () => {
  for (const size of [{ width: 820, height: 1180 }, { width: 390, height: 844 }]) {
    for (const [name, done] of Object.entries(SCENARIOS)) {
      it(`${size.width}px ${name}: stage fills the width, hotspot reachable and not covered by the sheet`, async () => {
        const context = await newContext(env, { viewport: size });
        const page = await newPage(context);
        try {
          await openLab(page, done);
          const m = await measure(page);
          const where = `${name}@${size.width}`;
          assert.equal(m.zoom, '1', 'a mouse/desktop-sized context starts at 1x');
          assert.equal(m.overflowX, 0, `${where}: no horizontal overflow`);
          assert.ok(Math.abs(m.stage.w - m.iw) <= 1 && m.stage.l >= -0.5, `${where}: stage ${Math.round(m.stage.w)}px spans the whole ${m.iw}px width`);
          assert.equal(m.guidePos, 'fixed', `${where}: guide is the bottom sheet`);
          assert.ok(m.frame.b <= m.guide.t + 1, `${where}: stage ends above the sheet`);
          expectSpot(m, FLAT[done].action.box, where);
          assert.ok(m.onTop, `${where}: hotspot covered by ${m.topTag}`);
          assert.ok(m.spot.l >= m.stage.l - 1 && m.spot.r <= m.stage.r + 1, `${where}: hotspot inside the stage`);
        } finally {
          await context.close();
        }
      });
    }
  }

  it('390px touch phone: starts at 2x, the next target is panned into view after every step, zoom cycles 2 → 3 → 1, taps outside are misses', async () => {
    const context = await newContext(env, { viewport: { width: 390, height: 844 }, touch: true });
    const page = await newPage(context);
    try {
      const g = SCENARIOS.filepick;
      await openLab(page, g);
      let m = await measure(page);
      await settle(page);
      m = await measure(page);
      assert.equal(m.zoom, '2', 'coarse pointer + narrow screen defaults to 2x');
      assert.ok(Math.abs(m.stage.w - 2 * m.iw) <= 2, `zoomed stage ${Math.round(m.stage.w)}px = 2 × ${m.iw}`);
      assert.ok(m.stage.h > 450, 'the zoomed frame is taller than the 1x frame');
      expectSpot(m, FLAT[g].action.box, '2x');
      assert.ok(m.onTop, `target is visible and tappable (${m.topTag})`);
      assert.ok(m.visible && m.visible.h >= m.spot.h - 1, 'the whole height of the target row is inside the visible window');
      assert.ok(m.visible.w >= Math.min(m.spot.w, m.iw * 0.8) - 2, 'a wide row shows at least most of the window width');
      assert.ok(m.spot.h >= 14, `at 2x the row is ${Math.round(m.spot.h)}px tall (it was ${Math.round((FLAT[g].action.box[3] / VP.h) * 223)}px at 1x)`);

      // a tap that misses every box is counted, it never advances
      const tap = { x: m.zoomBox.l + 20, y: m.zoomBox.t + 30 };
      await page.touchscreen.tap(tap.x, tap.y);
      await page.waitForFunction(() => document.querySelector('[data-pl="misses"] b')?.textContent === '1');
      assert.equal((await dataset(page)).done, String(g));

      // select the row (tap on the hotspot), then the confirm button appears and is panned into view
      await page.touchscreen.tap(m.visible.x, m.visible.y);
      await page.waitForFunction(() => document.querySelector('.pl [data-pl="hotspot"]')?.dataset.kind === 'confirm');
      await settle(page);
      m = await measure(page);
      assert.ok(m.onTop, `confirm button visible after the pan (${m.topTag})`);
      assert.ok(Math.abs(m.visible.w - m.spot.w) <= 1 && Math.abs(m.visible.h - m.spot.h) <= 1, 'confirm button fully inside the window');
      await page.touchscreen.tap(m.visible.x, m.visible.y);
      await waitDone(page, g + 1);

      // zoom cycle
      const labelOf = () => page.locator('[data-tool="zoom"]').innerText();
      assert.equal((await labelOf()).trim(), '2×');
      await page.locator('[data-tool="zoom"]').tap();
      assert.equal((await page.locator('.pl-browser').getAttribute('data-zoom')), '3');
      await page.locator('[data-tool="zoom"]').tap();
      await page.waitForTimeout(250);
      m = await measure(page);
      assert.equal(m.zoom, '1');
      assert.ok(Math.abs(m.stage.w - m.iw) <= 1, 'back to fit-to-width');
      assert.equal(m.overflowX, 0);
    } finally {
      await context.close();
    }
  });
});
