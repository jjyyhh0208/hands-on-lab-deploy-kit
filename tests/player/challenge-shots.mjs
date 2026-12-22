/*
 * Screenshots for review: challenge completion cards (first time / already completed / too fast) and the scroll window with its direction arrow,
 * at 1440 and 390, light and dark — all through the real flow (mock API + mock sign-in), nothing is faked.
 *   node tests/player/challenge-shots.mjs [outDir]
 */
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { finishLab, loadLabFile, missClick, playAction } from '../e2e/lib/ui.mjs';
import { dataset, newContext, newPage, open, startEnv, waitDone, waitPhase, clickAt } from './helpers.mjs';

const OUT = process.argv[2] || 'tests/player/_shots';
mkdirSync(OUT, { recursive: true });
const LAB = loadLabFile('ch-ok');
const VIEWS = [
  { name: '1440', viewport: { width: 1440, height: 900 }, touch: false },
  { name: '390', viewport: { width: 390, height: 844 }, touch: true },
];

const env = await startEnv();
const shot = (page, name) => page.screenshot({ path: join(OUT, `${name}.png`) });

async function session({ scheme, view, config = {} }, fn) {
  const context = await newContext(env, { scheme, viewport: view.viewport, touch: view.touch, config: { mockChallengeMinSecondsPerAction: 0, ...config } });
  context.setDefaultTimeout(45000);
  const page = await newPage(context);
  try {
    await open(page, env, '/lab/');
    await page.locator('.pl-error, .hl-list').first().waitFor();
    await page.evaluate(async () => (await import('/assets/js/shared/auth.js')).auth.signIn({ email: 'minji@example.com' }));
    await open(page, env, '/lab/?challenge=ch-ok');
    await waitDone(page, 0);
    await fn(page);
    if (page.errors.length) console.log('page errors', page.errors);
  } finally {
    await context.close();
  }
}

try {
  for (const scheme of ['light', 'dark']) {
    for (const view of VIEWS) {
      const tag = `${view.name}-${scheme}`;

      // first time: +points
      await session({ scheme, view }, async (page) => {
        await finishLab(page, LAB, { timeout: 60000 });
        await page.waitForFunction(() => document.querySelector('[data-pl="award-points"]')?.textContent === '50');
        await page.waitForTimeout(2400);
        await shot(page, `completion-first-${tag}`);
      });

      // already completed → again → finished again: points are given once
      await session({ scheme, view }, async (page) => {
        await page.evaluate(async () => (await import('/assets/js/shared/mock-api.js')).completeChallenge({ email: 'minji@example.com', challengeId: 'ch-ok', nickname: '민지' }));
        await page.reload({ waitUntil: 'domcontentloaded' });
        await waitPhase(page, 'labDone');
        await page.locator('[data-act="challenge-again"]').click();
        await waitDone(page, 0);
        await shot(page, `already-completed-note-${tag}`);
        await finishLab(page, LAB, { timeout: 60000 });
        await page.waitForTimeout(600);
        await shot(page, `completion-repeat-${tag}`);
      });

      // too fast
      await session({ scheme, view, config: { mockChallengeMinSecondsPerAction: 10 } }, async (page) => {
        await finishLab(page, LAB, { timeout: 60000 });
        await page.waitForTimeout(600);
        await shot(page, `completion-toofast-${tag}`);
      });

      // scroll window + direction arrow after two misses (on the static frame, outside the window)
      await session({ scheme, view }, async (page) => {
        for (let g = 0; g < 3; g++) await playAction(page, LAB, g);
        await waitDone(page, 3);
        await page.waitForSelector('[data-pl="scroll-win"]');
        await page.waitForTimeout(500);
        await shot(page, `scroll-window-${tag}`);
        await clickAt(page, 420, 650, LAB.viewport);
        await clickAt(page, 560, 662, LAB.viewport);
        await page.waitForSelector('[data-pl="scroll-arrow"]:not([hidden])');
        await page.waitForTimeout(300);
        await shot(page, `scroll-arrow-${tag}`);
      });
    }
  }
} finally {
  await env.stop();
}
console.log('screenshots in', OUT);
