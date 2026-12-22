// Takes the hub-card picture of challenge 14: the space quiz's cover mode (?cover=1) at 1280x720, 1:1 with the lab viewport.
//   node tools/game/capture-space-cover.mjs [labs/ch-copilot-quiz-space/shots/cover.png]
// No GPU needed (the game is 2D). Chrome / Edge / Playwright's Chromium.
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { chromium } from 'playwright';
import { startServer } from '../build/serve.mjs';
import { ROOT } from '../build/lib.mjs';

const ID = 'ch-copilot-quiz-space';
const out = resolve(process.argv[2] ?? `${ROOT}/labs/${ID}/shots/cover.png`);

async function launch() {
  const args = ['--no-first-run', '--ignore-gpu-blocklist', '--enable-webgl'];
  for (const options of [{ channel: 'chrome' }, { channel: 'msedge' }, {}]) {
    try {
      return await chromium.launch({ ...options, args });
    } catch {}
  }
  throw new Error('브라우저를 실행할 수 없어요. `npx playwright install chromium` 을 실행해 보세요.');
}

const server = await startServer(0);
const browser = await launch();
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1, colorScheme: 'dark' });
  page.on('pageerror', (error) => console.error('pageerror:', error.message));
  await page.goto(`http://localhost:${server.address().port}/labs/${ID}/game/index.html?cover=1`);
  await page.waitForFunction(() => window.HL_GAME?.events.some((e) => e.type === 'ready'), null, { timeout: 30000 });
  await page.waitForTimeout(1500); // a few frames: the scene is drawn after the first animation frames
  mkdirSync(dirname(out), { recursive: true });
  await page.screenshot({ path: out });
  console.log(`✔ ${out}`);
} finally {
  await browser.close().catch(() => {});
  server.closeAllConnections?.();
  server.close();
}
