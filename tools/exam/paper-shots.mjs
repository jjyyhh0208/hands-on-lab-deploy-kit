// Draws the pages of the exam paper (tests/fixtures/exam-paper.html) to PNG files — at the size of a PDF page rendered at 130 dpi (scale 130/72), so they can be put
// next to the pages of the original paper.   node tools/exam/paper-shots.mjs --out <folder> [--scale 1.8056] [--dark] [--bundles b1,b2,…]
import { mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { chromium } from 'playwright';
import { startSite } from '../../tests/e2e/lib/site.mjs';

const args = process.argv.slice(2);
const value = (flag, fallback) => (args.includes(flag) ? args[args.indexOf(flag) + 1] : fallback);
const out = resolve(value('--out', '.tmp/exam-shots'));
const scale = Number(value('--scale', 130 / 72));
const bundles = value('--bundles', '');
mkdirSync(out, { recursive: true });

const site = await startSite({ fixtures: false });
const browser = await chromium.launch({ args: ['--disable-gpu'] }).catch(() => chromium.launch({ channel: 'chrome', args: ['--disable-gpu'] }));
try {
  const context = await browser.newContext({ viewport: { width: Math.ceil(595.28 * scale) + 20, height: Math.ceil(841.89 * scale) + 20 }, deviceScaleFactor: 1, colorScheme: args.includes('--dark') ? 'dark' : 'light' });
  await context.route('https://cdn.jsdelivr.net/**', (route) => route.fulfill({ status: 200, contentType: 'text/css', body: '' }));
  const page = await context.newPage();
  const url = (which) => `${site.base}/tests/fixtures/exam-paper.html?s=${scale}&page=${which}${bundles ? `&bundles=${bundles}` : ''}`;
  await page.goto(url('cover'));
  await page.waitForSelector('body[data-ready="1"]');
  const names = await page.evaluate(() => window.__exam.pages);
  for (const name of names) {
    await page.goto(url(name));
    await page.waitForSelector('body[data-ready="1"]');
    await page.locator('#holder').screenshot({ path: join(out, `page-${name}.png`) });
    console.log('✔', join(out, `page-${name}.png`));
  }
} finally {
  await browser.close();
  site.close();
}
