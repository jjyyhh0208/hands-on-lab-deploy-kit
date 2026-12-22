// Player layout screenshots of the REAL Lab 1 on the real /lab/ page (solo mode, resumed at a given step):
//   node tests/e2e/stage-shots.mjs --tag before|after [--out <dir>] [--lab copilot-superapp]
// Saves <tag>-<WxH>-<scheme>-<scenario>.png, and prints how much of the window the captured screen (stage) occupies.
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { launchBrowser } from './lib/env.mjs';
import { ROOT, startSite } from './lib/site.mjs';
import { flatActions, loadLabFile } from './lib/ui.mjs';

const args = process.argv.slice(2);
const value = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback);
const TAG = value('--tag', 'after');
const LAB_ID = value('--lab', 'copilot-superapp');
const OUT = value('--out', join(ROOT, '.tmp', 'stage-shots'));
mkdirSync(OUT, { recursive: true });

const lab = loadLabFile(LAB_ID);
const flat = flatActions(lab);
const gOf = (stepId, ai) => flat.find((f) => f.stepId === stepId && f.ai === ai).g;
const SCENARIOS = { filepick: gOf('1-1-12', 1), input: gOf('1-1-16', 0), click: gOf('1-2-07', 0) };
/* one entry = one screenshot: window size, colour scheme, scenario (+ optional saved view preferences, touch emulation, deliberate misses) */
const RUNS = [
  { w: 1600, h: 1000, scheme: 'light', scenario: 'filepick' },
  { w: 1600, h: 1000, scheme: 'dark', scenario: 'input' },
  { w: 1440, h: 900, scheme: 'light', scenario: 'filepick' },
  { w: 1440, h: 900, scheme: 'dark', scenario: 'input' },
  { w: 1440, h: 900, scheme: 'light', scenario: 'input', ui: { guide: 'min' }, misses: 2, name: 'collapsed-hint' },
  { w: 1280, h: 720, scheme: 'light', scenario: 'input' },
  { w: 1280, h: 720, scheme: 'dark', scenario: 'click' },
  { w: 1920, h: 1080, scheme: 'light', scenario: 'filepick' },
  { w: 1920, h: 1080, scheme: 'dark', scenario: 'click' },
  { w: 1920, h: 1080, scheme: 'light', scenario: 'filepick', ui: { guide: 'min' }, name: 'collapsed' },
  { w: 820, h: 1180, scheme: 'light', scenario: 'filepick' },
  { w: 390, h: 844, scheme: 'light', scenario: 'filepick', ui: { zoom: 1 }, name: 'fit' },
  { w: 390, h: 844, scheme: 'light', scenario: 'filepick', touch: true, name: 'touch-2x' },
  { w: 390, h: 844, scheme: 'dark', scenario: 'input', touch: true, name: 'touch-2x' },
];

const site = await startSite({ fixtures: false });
const browser = await launchBrowser();

for (const run of RUNS) {
  const context = await browser.newContext({ viewport: { width: run.w, height: run.h }, colorScheme: run.scheme, deviceScaleFactor: 1, ...(run.touch ? { hasTouch: true, isMobile: true } : {}) });
  await context.route('https://cdn.jsdelivr.net/**', (r) => r.fulfill({ status: 200, contentType: 'text/css', body: '' }));
  context.setDefaultTimeout(30000);
  const page = await context.newPage();
  const done = SCENARIOS[run.scenario];
  await page.goto(`${site.base}/lab/`, { waitUntil: 'domcontentloaded' });
  await page.evaluate(
    ([key, saved, ui]) => {
      localStorage.setItem(key, JSON.stringify(saved));
      if (ui) localStorage.setItem('hl.player.ui.v1', JSON.stringify(ui));
    },
    [`hl.player.solo.v1.${LAB_ID}`, { v: 1, version: lab.version, total: flat.length, done, stats: { ms: 0, misses: 0, hints: 0, sections: {} }, updatedAt: Date.now() }, run.ui ?? null],
  );
  await page.goto(`${site.base}/lab/?lab=${LAB_ID}`, { waitUntil: 'domcontentloaded' });
  await page.locator('.pl-screen [data-act="continue"]').click();
  await page.locator('.pl [data-pl="hotspot"]').waitFor();
  await page.waitForFunction(() => document.querySelector('.pl [data-pl="viewport"] img')?.complete);
  for (let i = 0; i < (run.misses ?? 0); i++) {
    const box = await page.locator('[data-pl="viewport"]').boundingBox();
    await page.mouse.click(box.x + box.width * 0.9, box.y + box.height * 0.1);
  }
  await page.waitForTimeout(900);
  const m = await page.evaluate(() => {
    const v = document.querySelector('.pl [data-pl="viewport"]').getBoundingClientRect();
    const f = document.querySelector('.pl-browser').getBoundingClientRect();
    return { stage: `${Math.round(v.width)}x${Math.round(v.height)}`, pctW: Math.round((v.width / innerWidth) * 100), pctArea: Math.round(((v.width * v.height) / (innerWidth * innerHeight)) * 100), scrollY: document.documentElement.scrollHeight - innerHeight, frameBottom: Math.round(f.bottom) };
  });
  const label = `${TAG}-${run.w}x${run.h}-${run.scheme}-${run.scenario}${run.name ? `-${run.name}` : ''}`;
  console.log(`${label}: stage ${m.stage}px = ${m.pctW}% of the width, ${m.pctArea}% of the window area, page scroll ${m.scrollY}px`);
  await page.screenshot({ path: join(OUT, `${label}.png`) });
  await context.close();
}await Promise.race([browser.close(), new Promise((r) => setTimeout(r, 5000))]);
site.close();
process.exit(0);
