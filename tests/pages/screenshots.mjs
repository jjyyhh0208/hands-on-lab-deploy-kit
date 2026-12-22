// Visual review: portal / admin / join in light+dark at desktop and 390px.
// Usage: node tests/pages/screenshots.mjs [outDir] [--only=portal,admin-class]
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT } from '../../tools/build/lib.mjs';
import { ROSTER_12, adminLogin, buildDb, installKeepAlive, launchBrowser, seedDb, startSite, useFixtureLabs, watchErrors } from './helpers.mjs';

const args = process.argv.slice(2);
const outDir = args.find((a) => !a.startsWith('--')) ?? join(ROOT, '.tmp', 'pages-shots');
const only = (args.find((a) => a.startsWith('--only=')) ?? '').slice(7).split(',').filter(Boolean);
const clipArg = args.find((a) => a.startsWith('--clip='));
const clip = clipArg ? clipArg.slice(7).split(',').map(Number) : null;
const schemeOnly = (args.find((a) => a.startsWith('--scheme=')) ?? '').slice(9);
const sizeOnly = (args.find((a) => a.startsWith('--size=')) ?? '').slice(7);
mkdirSync(outDir, { recursive: true });

const demoDb = () =>
  buildDb({
    classes: [
      { id: 'c_seed1', title: '11월 Copilot 교육 · 오전반', labId: 'copilot-superapp', open: 2, ageMin: 42, students: ROSTER_12 },
      { id: 'c_seed2', title: '오후반 · 신입 온보딩', labId: 'copilot-superapp', open: 1, ageMin: 190, students: ROSTER_12.slice(0, 4) },
      { id: 'c_seed3', title: 'AI Foundry 입문', labId: 'azure-foundry', open: 0, enrollmentOpen: false, ageMin: 1500, students: [] },
      { id: 'c_seed4', title: '10월 Copilot 교육', labId: 'copilot-superapp', open: 4, archived: true, enrollmentOpen: false, ageMin: 60 * 24 * 20, students: ROSTER_12.slice(0, 6).map((s) => ({ ...s, done: 17, seen: 99999 })) },
    ],
  });

async function adminReady(page, base, path) {
  await page.goto(`${base}/admin/`);
  await seedDb(page, demoDb());
  await page.reload();
  await adminLogin(page);
  await page.waitForSelector('#logout:not([hidden])');
  if (path) await page.goto(`${base}/admin/${path}`);
}

const scenarios = {
  portal: async (page, base) => {
    await page.goto(`${base}/`);
    await page.waitForSelector('.ptl-topic');
  },
  'admin-login': async (page, base) => {
    await page.goto(`${base}/admin/`);
    await page.waitForSelector('#loginForm');
  },
  'admin-home': async (page, base) => {
    await adminReady(page, base, '?lab=copilot-superapp');
    await page.waitForSelector('.adm-cc');
  },
  'admin-class': async (page, base) => {
    await adminReady(page, base, '?class=c_seed1');
    await page.waitForFunction(() => document.querySelectorAll('.adm-row').length === 12);
    await page.waitForTimeout(400);
  },
  'join-list': async (page, base) => {
    await page.goto(`${base}/join/`);
    await page.evaluate(([k, v]) => localStorage.setItem(k, v), ['hl.mock.db.v1', JSON.stringify(demoDb())]);
    await page.goto(`${base}/join/?class=c_seed1`);
    await page.waitForSelector('.jn-class');
    await page.locator('#nick').fill('코파일럿');
  },
  'join-empty': async (page, base) => {
    await page.goto(`${base}/join/`);
    await page.waitForSelector('.jn-empty');
  },
  'join-welcome': async (page, base) => {
    await page.goto(`${base}/join/`);
    await seedDb(page, demoDb());
    await page.goto(`${base}/join/?class=c_seed1`);
    await page.locator('#nick').fill('코파일럿');
    await page.locator('#submit').click();
    await page.waitForSelector('.jn-card');
  },
  'join-resume': async (page, base) => {
    await page.goto(`${base}/join/`);
    await seedDb(page, demoDb());
    await page.goto(`${base}/join/?class=c_seed1`);
    await page.locator('#nick').fill('코파일럿');
    await page.locator('#submit').click();
    await page.waitForSelector('.jn-card');
    await page.goto(`${base}/join/`);
    await page.waitForSelector('.jn-card[aria-label="이어하기"]');
  },
  'admin-create': async (page, base) => {
    await adminReady(page, base, '?lab=copilot-superapp');
    await page.locator('#newClass').click();
    await page.waitForSelector('.kit-modal');
  },
};

const site = await startSite();
const browser = await launchBrowser();
let problems = 0;

for (const [name, run] of Object.entries(scenarios)) {
  if (only.length && !only.includes(name)) continue;
  for (const scheme of ['light', 'dark']) {
    if (schemeOnly && scheme !== schemeOnly) continue;
    for (const [label, viewport] of [['desktop', { width: 1280, height: 900 }], ['mobile', { width: 390, height: 844 }]]) {
      if (sizeOnly && label !== sizeOnly) continue;
      const context = await browser.newContext({ viewport, colorScheme: scheme, deviceScaleFactor: 1 });
      await useFixtureLabs(context);
      await installKeepAlive(context);
      const page = await context.newPage();
      const errors = watchErrors(page);
      try {
        await run(page, site.base);
        await page.waitForTimeout(500);
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
        const file = join(outDir, `${name}.${scheme}.${label}.png`);
        await page.screenshot({ path: file, fullPage: true, ...(clip ? { clip: { x: 0, y: clip[0], width: viewport.width, height: clip[1] } } : {}) });
        console.log(`${overflow > 0 ? '✖' : '✔'} ${file}${overflow > 0 ? `  (가로 ${overflow}px 넘침)` : ''}`);
        if (overflow > 0) problems++;
      } catch (error) {
        console.error(`✖ ${name} (${scheme}/${label}): ${error.message.split('\n')[0]}`);
        problems++;
      }
      for (const e of errors) {
        console.error(`  ${e}`);
        problems++;
      }
      await context.close();
    }
  }
}

await browser.close();
site.close();
process.exit(problems ? 1 : 0);
