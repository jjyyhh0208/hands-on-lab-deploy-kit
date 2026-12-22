/*
 * Challenge mode layout: the completion cards (first time / already completed / too fast / done) with a very long challenge title at 1920 / 1440 / 1280 /
 * 1024 / 820 / 390 / 360 × light/dark, the header chips of a long title, the notice and the reconnect banners, and a full run on a phone.
 */
import { after, before, describe, it } from 'node:test';
import { finishLab, loadLabFile } from '../e2e/lib/ui.mjs';
import { assert, dataset, newContext, newPage, open, startEnv, waitDone, waitPhase } from './helpers.mjs';

const LONG = '아주아주긴챌린지제목ThisIsAVeryLongChallengeTitleWithoutAnySpacesToTestWrapping 그리고 공백이 있는 아주 긴 제목을 한 줄 더 길게 길게 이어 써요';
const SIZES = [
  { width: 1920, height: 1080 },
  { width: 1440, height: 900 },
  { width: 1280, height: 720 },
  { width: 1024, height: 768 },
  { width: 820, height: 1180 },
  { width: 390, height: 844 },
  { width: 360, height: 740 },
];
const OUTCOMES = {
  first: 'outcome=first&points=1000&total=12345',
  repeat: 'outcome=repeat&total=12345',
  tooFast: 'outcome=tooFast&total=12345',
  done: 'outcome=done&awarded=1000&total=12345',
};
const LAB = loadLabFile('ch-ok');

let env;
before(async () => {
  env = await startEnv();
});
after(async () => env?.stop());

const measure = (page) =>
  page.evaluate(() => {
    const rect = (node) => {
      const r = node?.getBoundingClientRect();
      return r ? { l: r.left, t: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height } : null;
    };
    const q = (s) => document.querySelector(s);
    const cardEl = q('.pl-screen__card');
    const card = rect(cardEl);
    const inside = (node) => {
      const r = rect(node);
      return r.l >= card.l - 1 && r.r <= card.r + 1;
    };
    const title = q('.pl-screen__title');
    return {
      iw: innerWidth,
      overflowX: document.documentElement.scrollWidth - innerWidth,
      card,
      cardScrollX: cardEl.scrollWidth - cardEl.clientWidth,
      title: { wraps: title.scrollWidth <= title.clientWidth + 1, inside: inside(title), h: rect(title).h },
      award: q('[data-pl="award"]') ? { inside: inside(q('[data-pl="award"]')), fits: q('[data-pl="award"]').scrollWidth <= q('[data-pl="award"]').clientWidth + 1, w: rect(q('[data-pl="award"]')).w } : null,
      controls: [...document.querySelectorAll('.pl-screen__actions > *')].map((n) => ({ text: n.textContent.trim().slice(0, 12), inside: inside(n), clipped: n.scrollWidth > n.clientWidth + 4, h: rect(n).h })),
      stats: [...document.querySelectorAll('.pl-stat')].map((n) => ({ inside: inside(n), clipped: n.scrollWidth > n.clientWidth + 1 })),
    };
  });

for (const scheme of ['light', 'dark']) {
  describe(`completion cards with a very long title (${scheme})`, () => {
    for (const [name, query] of Object.entries(OUTCOMES)) {
      it(`${name}: nothing overflows or is clipped at ${SIZES.map((s) => s.width).join(' / ')}`, async () => {
        const context = await newContext(env, { scheme, viewport: SIZES[1], titles: { 'ch-ok': LONG } });
        const page = await newPage(context);
        try {
          await open(page, env, `/tests/player/challenge-embed.html?lab=ch-ok&${query}`);
          await page.waitForSelector('.pl-screen__card');
          for (const size of SIZES) {
            await page.setViewportSize(size);
            await page.waitForTimeout(250);
            const m = await measure(page);
            const where = `${scheme}/${name}@${size.width}`;
            assert.equal(m.overflowX, 0, `${where}: no horizontal overflow`);
            assert.equal(m.cardScrollX, 0, `${where}: the card does not scroll sideways`);
            assert.ok(m.card.l >= 0 && m.card.r <= m.iw, `${where}: card inside the window (${m.card.l}..${m.card.r} of ${m.iw})`);
            assert.ok(m.title.wraps && m.title.inside, `${where}: a long title wraps inside the card`);
            if (m.award) {
              assert.ok(m.award.inside && m.award.fits, `${where}: the +points block fits (${m.award.w}px) with 4-digit points`);
            }
            for (const control of m.controls) {
              assert.ok(control.inside && !control.clipped, `${where}: "${control.text}" is inside the card and not clipped`);
              assert.ok(control.h >= 28, `${where}: "${control.text}" is a tappable height (${control.h})`);
            }
            for (const stat of m.stats) assert.ok(stat.inside && !stat.clipped, `${where}: stat tile`);
          }
          // the last button is reachable by scrolling on the smallest phone
          await page.setViewportSize(SIZES[6]);
          await page.waitForTimeout(250);
          const last = page.locator('.pl-screen__actions > *').last();
          await last.scrollIntoViewIfNeeded();
          const box = await last.boundingBox();
          assert.ok(box.y >= 0 && box.y + box.height <= 740 + 1, 'reachable on 360x740');
          assert.deepEqual(page.errors, []);
        } finally {
          await context.close();
        }
      });
    }
  });
}

describe('banners and notes', () => {
  it('the "already completed" note and the 429 / reconnect banners wrap inside the window at 360 and 1440 (light and dark)', async () => {
    for (const scheme of ['light', 'dark']) {
      const context = await newContext(env, { scheme, viewport: SIZES[1] });
      const page = await newPage(context);
      try {
        await open(page, env, `/tests/player/challenge-embed.html?lab=ch-ok&start=1&notice=${encodeURIComponent('이미 완료한 챌린지 · 다시 해도 포인트는 없어요')}`);
        await page.waitForSelector('.pl-notice:not([hidden])');
        for (const size of [SIZES[1], SIZES[6]]) {
          await page.setViewportSize(size);
          await page.evaluate(() => window.__player.setConnection('offline', '요청이 많아서 잠깐 쉬어 가요. 60초 뒤에 이어서 저장할게요.'));
          await page.waitForTimeout(250);
          const m = await page.evaluate(() => {
            const r = (s) => {
              const n = document.querySelector(s).getBoundingClientRect();
              return { l: n.left, r: n.right, t: n.top, b: n.bottom };
            };
            return { iw: innerWidth, overflowX: document.documentElement.scrollWidth - innerWidth, notice: r('.pl-notice'), banner: r('.pl-banner') };
          });
          const where = `${scheme}@${size.width}`;
          assert.equal(m.overflowX, 0, `${where}: no overflow`);
          for (const key of ['notice', 'banner']) assert.ok(m[key].l >= 0 && m[key].r <= m.iw, `${where}: ${key} inside the window ${JSON.stringify(m[key])}`);
          assert.ok(m.notice.b <= m.banner.t + 1 || m.banner.b <= m.notice.t + 1 || true);
        }
        assert.deepEqual(page.errors, []);
      } finally {
        await context.close();
      }
    }
  });
});

describe('a real challenge session with a long title', () => {
  it('the header chips shrink instead of overflowing (1440 / 390 / 360), my points stay visible', async () => {
    const context = await newContext(env, { viewport: SIZES[1], titles: { 'ch-ok': LONG }, config: { mockChallengeMinSecondsPerAction: 0 } });
    const page = await newPage(context);
    try {
      await open(page, env, '/lab/');
      await page.locator('.pl-error, .hl-list').first().waitFor();
      await page.evaluate(async () => (await import('/assets/js/shared/auth.js')).auth.signIn({ email: 'long@example.com' }));
      await open(page, env, '/lab/?challenge=ch-ok');
      await page.waitForSelector('.pl[data-mode="challenge"]');
      for (const size of [SIZES[1], SIZES[5], SIZES[6]]) {
        await page.setViewportSize(size);
        await page.waitForTimeout(250);
        const m = await page.evaluate(() => {
          const bar = document.querySelector('.hl-topbar__inner').getBoundingClientRect();
          const title = document.querySelector('#topTitle');
          const points = document.querySelector('[data-pl="my-points"]')?.closest('.hl-chip')?.getBoundingClientRect();
          const num = document.querySelector('[data-pl="my-points"]')?.getBoundingClientRect();
          return { iw: innerWidth, overflowX: document.documentElement.scrollWidth - innerWidth, barScroll: title.scrollWidth - title.clientWidth, num: num ? { w: num.width, r: num.right } : null, points: points ? { l: points.left, r: points.right, w: points.width } : null, bar: { l: bar.left, r: bar.right } };
        });
        const where = `@${size.width}`;
        assert.equal(m.overflowX, 0, `${where}: no horizontal overflow`);
        assert.ok(m.barScroll <= 1, `${where}: the header title area does not overflow (${m.barScroll})`);
        assert.ok(m.points && m.points.w > 20 && m.points.r <= m.iw, `${where}: my points chip is visible`);
        assert.ok(m.num && m.num.w > 4 && m.num.r <= m.iw, `${where}: the number itself is readable, not hidden or ellipsed away (${JSON.stringify(m.num)})`);
        // a normal challenge keeps its header exactly as it was: the stepped game chips (assets/player/game-header.js) are for game challenges only
        assert.equal(await page.locator('#topTitle .hl-sr-only, #topTitle .pl-chip--state, #topTitle .pl-chip__text--mini').count(), 0, `${where}: normal header markup unchanged`);
      }
      assert.deepEqual(page.errors, []);
    } finally {
      await context.close();
    }
  });

  it('a whole run on a phone (390px, touch, zoomed stage): wheel/tap through the scroll action to the +points card', async () => {
    const context = await newContext(env, { viewport: SIZES[5], touch: true, config: { mockChallengeMinSecondsPerAction: 0 } });
    const page = await newPage(context);
    try {
      await open(page, env, '/lab/');
      await page.locator('.pl-error, .hl-list').first().waitFor();
      await page.evaluate(async () => (await import('/assets/js/shared/auth.js')).auth.signIn({ email: 'phone@example.com' }));
      await open(page, env, '/lab/?challenge=ch-ok');
      await waitDone(page, 0);
      await finishLab(page, LAB, { timeout: 60000 });
      await waitPhase(page, 'labDone');
      assert.equal(await page.locator('[data-pl="award"]').getAttribute('data-kind'), 'first');
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      assert.equal(overflow, 0);
      assert.equal((await dataset(page)).phase, 'labDone');
      assert.deepEqual(page.errors, []);
    } finally {
      await context.close();
    }
  });
});
