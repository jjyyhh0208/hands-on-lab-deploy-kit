import { after, before, describe, it } from 'node:test';
import {
  assert, clickAt, counters, dataset, events, hit, hotspot, newContext, newPage, open, readyHotspot, startEnv, typeInto, viewport, waitDone, waitImg, waitPhase,
} from './helpers.mjs';
import { VP } from './fixtures.mjs';

const EX = { w: 1280, h: 720 };
let env;
before(async () => {
  env = await startEnv();
});
after(async () => {
  await env.stop();
});

async function withPage(options, fn) {
  const context = await newContext(env, options);
  const page = await newPage(context);
  try {
    await fn(page, context);
    assert.deepEqual(page.errors, [], `console/page errors: ${page.errors.join(' | ')}`);
  } finally {
    await context.close();
  }
}
const embed = (lab, query = '') => `/tests/player/embed.html?lab=${lab}${query}`;

async function rects(page) {
  return page.evaluate(() => {
    const v = document.querySelector('[data-pl="viewport"]').getBoundingClientRect();
    const h = document.querySelector('.pl [data-pl="hotspot"]').getBoundingClientRect();
    return { rx: (h.x - v.x) / v.width, ry: (h.y - v.y) / v.height, rw: h.width / v.width, rh: h.height / v.height, vw: v.width, vh: v.height, bottom: v.bottom };
  });
}

describe('stage geometry', () => {
  it('hotspot sits on the captured box and stays accurate on resize (16:9 lab)', async () => {
    await withPage({}, async (page) => {
      await open(page, env, '/lab/?lab=_example');
      await readyHotspot(page);
      const style = await hotspot(page).evaluate((el) => ({ x: el.style.getPropertyValue('--x'), y: el.style.getPropertyValue('--y'), w: el.style.getPropertyValue('--w'), h: el.style.getPropertyValue('--h') }));
      assert.equal(Number(style.x), 20.3125);
      assert.ok(Math.abs(Number(style.y) - 61.1111) < 0.001);
      for (const size of [{ width: 1280, height: 860 }, { width: 980, height: 760 }, { width: 600, height: 900 }]) {
        await page.setViewportSize(size);
        await page.waitForTimeout(150);
        const r = await rects(page);
        assert.ok(Math.abs(r.rx - 260 / EX.w) < 0.003, `x@${size.width}`);
        assert.ok(Math.abs(r.ry - 440 / EX.h) < 0.003, `y@${size.width}`);
        assert.ok(Math.abs(r.rw - 220 / EX.w) < 0.003);
        assert.ok(Math.abs(r.rh - 60 / EX.h) < 0.003);
        assert.ok(Math.abs(r.vw / r.vh - EX.w / EX.h) < 0.01, 'aspect ratio');
      }
    });
  });

  it('portrait lab keeps its aspect ratio, fits the window and positions boxes in percent', async () => {
    await withPage({ viewport: { width: 1280, height: 800 } }, async (page) => {
      await open(page, env, '/lab/?lab=_synthetic');
      await readyHotspot(page);
      const r = await rects(page);
      assert.ok(Math.abs(r.vw / r.vh - VP.w / VP.h) < 0.01, `aspect ${r.vw / r.vh}`);
      assert.ok(r.bottom <= 800, `stage bottom ${r.bottom} fits the window`);
      assert.ok(Math.abs(r.rx - 100 / VP.w) < 0.003 && Math.abs(r.ry - 200 / VP.h) < 0.003);
    });
  });
});

describe('strict click-through', () => {
  it('outside clicks are misses (never advance), 2 misses auto-show the hint, hint counts once', async () => {
    await withPage({}, async (page) => {
      await open(page, env, '/lab/?lab=_example');
      await readyHotspot(page);
      assert.equal((await dataset(page)).done, '0');

      await clickAt(page, 900, 200, EX);
      await page.waitForFunction(() => document.querySelector('[data-pl="misses"] b')?.textContent === '1');
      assert.equal((await dataset(page)).done, '0');
      assert.ok(await page.locator('.hl-toast').count(), 'miss toast shown');
      assert.equal(await page.locator('.pl-hint__box').count(), 0, 'hint hidden after one miss');

      await clickAt(page, 700, 600, EX);
      await page.locator('.pl-hint__box').waitFor();
      assert.deepEqual(await counters(page), { misses: 2, hints: 1 });

      await clickAt(page, 100, 100, EX);
      await page.waitForFunction(() => document.querySelector('[data-pl="misses"] b')?.textContent === '3');
      const hintBtn = page.locator('.pl [data-act="hint"][aria-expanded]');
      await hintBtn.click();
      await hintBtn.click();
      assert.deepEqual(await counters(page), { misses: 3, hints: 1 }, 'hint is counted once per action');
      assert.equal((await dataset(page)).done, '0');
      assert.ok(await page.locator('.pl-ripple, .hl-hotspot').count());
    });
  });

  it('there is no skip/do-it-for-me control and future steps cannot be opened', async () => {
    await withPage({}, async (page) => {
      await open(page, env, '/lab/?lab=_example');
      await readyHotspot(page);
      const labels = await page.locator('.pl button, .pl a').allTextContents();
      assert.ok(!labels.some((t) => /건너|스킵|대신|다음 단계|skip/i.test(t)), `unexpected controls: ${labels}`);

      await page.locator('.pl [data-act="outline"]').click();
      const clickable = await page.locator('.pl button.pl-outline__step').count();
      assert.equal(clickable, 1, 'only the current step is reachable at the start');
      assert.ok((await page.locator('.pl span.pl-outline__step[aria-disabled="true"]').count()) >= 4, 'future steps are inert');

      await page.evaluate(() => window.hlPlayer.reviewStep('1-2-02'));
      assert.equal((await dataset(page)).phase, 'play');
      assert.equal((await dataset(page)).done, '0');
    });
  });

  it('keyboard: Tab reaches the hotspot with a visible focus ring and Enter advances', async () => {
    await withPage({}, async (page) => {
      await open(page, env, '/lab/?lab=_example');
      await readyHotspot(page);
      let focused = false;
      for (let i = 0; i < 10 && !focused; i++) {
        await page.keyboard.press('Tab');
        focused = await page.evaluate(() => document.activeElement?.matches('[data-pl="hotspot"]'));
      }
      assert.ok(focused, 'hotspot is in the tab order');
      const outline = await page.evaluate(() => {
        const s = getComputedStyle(document.activeElement);
        return { style: s.outlineStyle, width: parseFloat(s.outlineWidth) };
      });
      assert.ok(outline.style !== 'none' && outline.width >= 2, 'visible focus ring');
      await page.keyboard.press('Enter');
      await waitDone(page, 1);
      assert.equal((await dataset(page)).stepId, '1-1-02');
    });
  });

  it('review: completed steps are replayable read-only; returning keeps the cursor', async () => {
    await withPage({}, async (page) => {
      await open(page, env, '/lab/?lab=_example');
      await hit(page);
      await waitDone(page, 1);
      await page.locator('.pl [data-act="outline"]').click();
      assert.equal(await page.locator('.pl button.pl-outline__step').count(), 2, 'done + current step are clickable');
      await page.locator('.pl button.pl-outline__step').first().click();
      await waitPhase(page, 'review');
      assert.equal(await page.locator('.pl [data-pl="hotspot"]').count(), 0, 'no live hotspot in review');
      assert.ok(await page.locator('.pl [data-pl="done"]').count(), 'read-only marker');
      const before = await counters(page);
      await clickAt(page, 900, 200, EX);
      await clickAt(page, 270, 450, EX);
      await page.waitForTimeout(200);
      assert.deepEqual(await counters(page), before, 'review clicks are not misses');
      assert.equal((await dataset(page)).done, '1');
      await page.keyboard.press('Escape');
      await waitPhase(page, 'play');
      assert.equal((await dataset(page)).stepId, '1-1-02');
      assert.equal((await dataset(page)).done, '1');
    });
  });
});

describe('action kinds (embed harness, events)', () => {
  it('walks the whole _example lab and emits ordered events', async () => {
    await withPage({}, async (page) => {
      await open(page, env, embed('_example'));
      await hit(page); // start
      await waitDone(page, 1);

      await typeInto(page, 'wrong text', { enter: true });
      await page.waitForFunction(() => document.querySelector('[data-pl="misses"] b')?.textContent === '1');
      assert.equal((await dataset(page)).done, '1');
      await typeInto(page, '  hello   COPILOT ');
      await waitDone(page, 2);

      const t0 = Date.now();
      await hit(page); // send → wait frame
      await page.locator('.pl-busy').waitFor({ state: 'visible' });
      assert.match(await page.locator('.pl-busy').innerText(), /Copilot이 답을 만드는 중/);
      assert.equal(await hotspot(page).count(), 0, 'wait frame has no hotspot');
      const missesDuringWait = await counters(page);
      await clickAt(page, 500, 300, EX);
      assert.deepEqual(await counters(page), missesDuringWait, 'wait frame is not clickable');
      await page.locator('.pl-busy').waitFor({ state: 'hidden' });
      assert.ok(Date.now() - t0 >= 1300, 'wait frame lasted ~1.5s');
      await waitDone(page, 3);

      await hit(page); // share → section complete
      await waitPhase(page, 'sectionDone');
      assert.match(await page.locator('.pl-screen__title').innerText(), /클릭과 입력 해보기/);
      await page.locator('.pl [data-act="continue"]').click();
      await waitDone(page, 4);

      await hit(page); // upload button
      await waitDone(page, 5);
      await waitImg(page, 'file-dialog.png');
      await readyHotspot(page);
      await clickAt(page, 500, 210, EX); // decoy
      await page.waitForFunction(() => document.querySelector('[data-pl="misses"] b')?.textContent === '2');
      await clickAt(page, 500, 296, EX); // target row
      await waitImg(page, 'file-dialog-selected');
      assert.equal(await hotspot(page).getAttribute('aria-label'), '열기');
      await clickAt(page, 500, 296, EX); // clicking the chosen row again is neutral
      assert.deepEqual(await counters(page), { misses: 2, hints: 0 });
      await hit(page); // confirm
      await waitDone(page, 6);

      await hit(page); // folder button
      await waitDone(page, 7);
      await hit(page); // folder row
      await waitImg(page, 'folder-dialog-selected');
      assert.equal((await dataset(page)).done, '7', 'select alone is not an action');
      await hit(page); // confirm
      await waitPhase(page, 'labDone');
      assert.match(await page.locator('.pl-screen__title').innerText(), /모든 실습을 마쳤어요/);

      const log = await events(page);
      const actions = log.filter((e) => e.type === 'action').map((e) => `${e.stepId}:${e.actionIndex}`);
      assert.deepEqual(actions, ['1-1-01:0', '1-1-02:0', '1-1-02:1', '1-1-03:0', '1-2-01:0', '1-2-01:1', '1-2-02:0', '1-2-02:1']);
      assert.deepEqual(log.filter((e) => e.type === 'sectionComplete').map((e) => e.sectionId), ['1-1', '1-2']);
      assert.equal(log.filter((e) => e.type === 'labComplete').length, 1);
      const misses = log.filter((e) => e.type === 'miss');
      assert.deepEqual(misses.map((e) => e.reason), ['input', 'decoy']);
      assert.equal(log.at(-1).type, 'labComplete');
      assert.ok(await page.locator('.pl-donelist li').count() === 2);
    });
  });

  it('input matching: exact, contains, normalized, any text, textarea — advances only when valid', async () => {
    await withPage({}, async (page) => {
      await open(page, env, embed('_synthetic', '&start=1'));
      const stayed = async (done) => {
        await page.waitForTimeout(650);
        assert.equal((await dataset(page)).done, String(done));
      };

      await typeInto(page, 'hello copilot', { enter: true });
      await stayed(1);
      assert.equal((await counters(page)).misses, 1);
      await typeInto(page, 'Hello Copilot ');
      await stayed(1);
      await typeInto(page, 'Hello Copilot');
      await waitDone(page, 2);

      await typeInto(page, 'COP');
      await stayed(2);
      await typeInto(page, 'a copilot b');
      await waitDone(page, 3);

      await typeInto(page, 'helloworld');
      await stayed(3);
      await typeInto(page, '  hello   WORLD ');
      await waitDone(page, 4);

      await typeInto(page, '   ');
      await stayed(4);
      await typeInto(page, 'anything');
      await waitDone(page, 5);

      const tag = await page.locator('.pl [data-pl="input"]').evaluate((el) => el.tagName);
      assert.equal(tag, 'TEXTAREA');
      await typeInto(page, 'line1\nline2 ');
      await stayed(5);
      await typeInto(page, 'line1\nline2');
      await waitDone(page, 6);
      assert.equal((await events(page)).filter((e) => e.type === 'action').length, 5);
    });
  });

  it('file and folder picks: decoys and early confirm are misses, select + confirm is one action; wait frame blocks', async () => {
    await withPage({ viewport: { width: 1280, height: 900 } }, async (page) => {
      await open(page, env, embed('_synthetic', '&start=6'));
      await waitImg(page, 'dialog.png');
      await readyHotspot(page);

      await clickAt(page, 300, 250, VP);
      await page.locator('.hl-toast', { hasText: '위쪽 파일' }).waitFor();
      await clickAt(page, 300, 410, VP);
      await clickAt(page, 660, 1025, VP); // confirm before choosing
      await page.waitForFunction(() => document.querySelector('[data-pl="misses"] b')?.textContent === '3');
      assert.equal((await dataset(page)).done, '6');

      await clickAt(page, 300, 330, VP); // target
      await waitImg(page, 'dialog-selected');
      assert.match(await page.locator('.pl-sub li.is-done').first().innerText(), /고르기/);
      await clickAt(page, 300, 250, VP); // decoy after selecting is still a miss
      await page.waitForFunction(() => document.querySelector('[data-pl="misses"] b')?.textContent === '4');
      await clickAt(page, 660, 1025, VP);
      await waitDone(page, 7);

      await hit(page);
      await readyHotspot(page);
      await hit(page);
      await waitDone(page, 8);

      const t0 = Date.now();
      await hit(page); // generate
      await page.locator('.pl-busy').waitFor({ state: 'visible' });
      assert.match(await page.locator('.pl-busy').innerText(), /만드는 중/);
      assert.equal((await dataset(page)).done, '9');
      const m = await counters(page);
      await clickAt(page, 300, 300, VP);
      assert.deepEqual(await counters(page), m);
      await waitPhase(page, 'sectionDone');
      assert.ok(Date.now() - t0 >= 600, 'wait frame is not skippable');
    });
  });

  it('an action event that is not accepted never advances the player', async () => {
    await withPage({}, async (page) => {
      await open(page, env, embed('_example'));
      await readyHotspot(page);
      await page.evaluate(() => (window.__rejectActions = true));
      await hit(page);
      await page.waitForTimeout(900);
      assert.equal((await dataset(page)).done, '0');
      await readyHotspot(page);
      await page.evaluate(() => (window.__rejectActions = false));
      await hit(page);
      await waitDone(page, 1);
    });
  });
});

describe('guide panel', () => {
  it('renders sanitized html, copy feedback, todo states and outline', async () => {
    await withPage({}, async (page) => {
      await open(page, env, '/lab/?lab=_synthetic');
      await readyHotspot(page);
      assert.equal(await page.evaluate(() => window.__xss), undefined);
      assert.equal(await page.locator('.pl-body script').count(), 0);
      assert.equal(await page.locator('.pl-body li').count(), 2);
      assert.equal(await page.locator('.pl-body .hl-note--warn').count(), 1);
      assert.equal(await page.locator('.pl-todo__item.is-current').count(), 1);
      assert.match(await page.locator('[data-pl="progress-pill"]').innerText(), /1 \/ 6 단계/);

      await hit(page);
      await waitDone(page, 1);
      const copy = page.locator('.pl-body .pl-copybtn');
      await copy.waitFor();
      await copy.click();
      await page.locator('.pl-body .pl-copybtn.is-copied').waitFor();
      assert.match(await copy.innerText(), /복사됨/);
      assert.equal(await page.locator('.pl-todo__item').count(), 5);
      assert.equal(await page.locator('.pl-todo__item.is-current').count(), 1);
      const bar = await page.locator('.pl-head__bar .hl-progress').getAttribute('aria-valuenow');
      assert.equal(bar, String(Math.round((1 / 11) * 100)));
    });
  });
});

describe('solo persistence and errors', () => {
  it('resumes from localStorage and restarts after confirmation', async () => {
    await withPage({}, async (page) => {
      await open(page, env, '/lab/?lab=_example');
      await hit(page);
      await waitDone(page, 1);
      await clickAt(page, 900, 200, EX);
      await page.waitForFunction(() => document.querySelector('[data-pl="misses"] b')?.textContent === '1');

      await page.reload({ waitUntil: 'domcontentloaded' });
      await waitPhase(page, 'resume');
      assert.match(await page.locator('.pl-screen__title').innerText(), /이어서/);
      await page.locator('.pl [data-act="continue"]').click();
      await waitDone(page, 1);
      assert.equal((await counters(page)).misses, 1, 'stats survive reload');

      await page.locator('.pl-guide [data-act="restart"]').click();
      await page.locator('.hl-modal').waitFor();
      await page.locator('.hl-modal [data-i="1"]').click();
      await waitDone(page, 0);
      assert.deepEqual(await counters(page), { misses: 0, hints: 0 });
    });
  });

  it('shows friendly cards for unplayable, missing and unspecified labs', async () => {
    await withPage({}, async (page) => {
      await open(page, env, '/lab/?lab=_broken');
      await page.locator('.pl-error').waitFor();
      assert.match(await page.locator('.pl-error__list').innerText(), /box/);
      assert.equal(await page.locator('.pl [data-pl="hotspot"]').count(), 0);

      await open(page, env, '/lab/?lab=no-such-lab');
      await page.locator('.pl-error h2').waitFor();
      assert.match(await page.locator('.pl-error h2').innerText(), /찾을 수 없어요/);

      await open(page, env, '/lab/');
      await page.locator('.hl-list .hl-row').first().waitFor();
      assert.ok((await page.locator('.hl-list .hl-row').count()) >= 2);
      page.errors.length = 0; // the 404 above logs an expected resource error
    });
  });
});

describe('mobile (390px)', () => {
  it('stage on top, guide as bottom sheet, no overflow, hotspot usable', async () => {
    await withPage({ viewport: { width: 390, height: 844 } }, async (page) => {
      await open(page, env, '/lab/?lab=_example');
      await readyHotspot(page);
      const layout = await page.evaluate(() => {
        const guide = document.querySelector('.pl-guide').getBoundingClientRect();
        const view = document.querySelector('[data-pl="viewport"]').getBoundingClientRect();
        return { guideTop: guide.top, guideBottom: guide.bottom, viewBottom: view.bottom, viewTop: view.top, overflow: document.documentElement.scrollWidth - innerWidth, pos: getComputedStyle(document.querySelector('.pl-guide')).position, vh: innerHeight };
      });
      assert.equal(layout.overflow, 0);
      assert.equal(layout.pos, 'fixed');
      assert.ok(layout.viewTop < layout.guideTop && layout.viewBottom <= layout.guideTop, 'stage above the sheet');
      assert.ok(Math.abs(layout.guideBottom - layout.vh) <= 1, 'sheet is pinned to the bottom');

      await page.locator('.pl-grab').click();
      assert.equal(await page.locator('.pl-guide').getAttribute('data-sheet'), 'open');
      await page.locator('.pl .pl-todo').waitFor({ state: 'visible' });
      await page.locator('.pl-grab').click();
      assert.equal(await page.locator('.pl-guide').getAttribute('data-sheet'), 'peek');

      await hit(page);
      await waitDone(page, 1);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0);
    });
  });

  it('auto hint after two misses shows in the collapsed sheet without covering the stage', async () => {
    await withPage({ viewport: { width: 390, height: 844 } }, async (page) => {
      await open(page, env, '/lab/?lab=_example');
      await readyHotspot(page);
      await clickAt(page, 900, 200, EX);
      await clickAt(page, 700, 600, EX);
      await page.locator('.pl-peek-hint').waitFor({ state: 'visible' });
      assert.equal(await page.locator('.pl-guide').getAttribute('data-sheet'), 'peek');
      await hit(page);
      await waitDone(page, 1);
    });
  });
});

describe('reduced motion', () => {
  it('still plays through with decorative effects disabled', async () => {
    await withPage({ reducedMotion: 'reduce' }, async (page) => {
      await open(page, env, '/lab/?lab=_example');
      await hit(page);
      await waitDone(page, 1);
      assert.equal(await page.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches), true);
      const burst = await page.locator('.pl-burst').evaluateAll((nodes) => nodes.map((n) => getComputedStyle(n).display));
      assert.ok(burst.every((d) => d === 'none'));
    });
  });
});
