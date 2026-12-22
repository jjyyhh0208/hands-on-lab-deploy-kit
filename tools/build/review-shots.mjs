// Visual review helper: screenshots pages in light/dark at desktop + 390px.  Usage: npm run review-shots [-- /index.html /docs/design-system.html]
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { ROOT } from './lib.mjs';
import { startServer } from './serve.mjs';

const pages = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const targets = pages.length ? pages : ['/', '/docs/design-system.html', '/admin/', '/join/', '/lab/?lab=_example'];
const out = join(ROOT, '.tmp', 'review');
mkdirSync(out, { recursive: true });

async function launch() {
  for (const options of [{ channel: 'msedge' }, { channel: 'chrome' }, {}]) {
    try {
      return await chromium.launch(options);
    } catch {}
  }
  throw new Error('브라우저를 실행할 수 없어요. `npx playwright install chromium` 을 실행해 보세요.');
}

const server = await startServer(0, { classMode: true }); // reviews cover the class screens too (the shipped default hides them)
const base = `http://localhost:${server.address().port}`;
const browser = await launch();

for (const target of targets) {
  const name = target.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '') || 'index';
  for (const scheme of ['light', 'dark']) {
    for (const [label, viewport] of [['desktop', { width: 1280, height: 900 }], ['mobile', { width: 390, height: 844 }]]) {
      const context = await browser.newContext({ viewport, colorScheme: scheme, deviceScaleFactor: 1 });
      const page = await context.newPage();
      page.on('console', (msg) => msg.type() === 'error' && console.error(`  [console] ${target}: ${msg.text()}`));
      page.on('pageerror', (err) => console.error(`  [pageerror] ${target}: ${err.message}`));
      await page.goto(base + target, { waitUntil: 'networkidle' });
      await page.waitForTimeout(500);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      if (overflow > 0) console.error(`  [overflow] ${target} (${scheme}/${label}): 가로로 ${overflow}px 넘쳐요`);
      const file = join(out, `${name}.${scheme}.${label}.png`);
      await page.screenshot({ path: file, fullPage: true });
      console.log(`✔ ${file}`);
      await context.close();
    }
  }
}

await browser.close();
server.close();
