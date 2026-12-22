// Takes the hub-card picture of the block runner (challenge 15): the game's first question with the four names on the four blocks, 1:1 with the lab viewport.
//   node tools/game/capture-blocks-cover.mjs [labs/ch-copilot-quiz-blocks/shots/<name>.png] [light|dark]
// The game page is opened on its own and a small stand-in for the challenge page hands it an attempt (nothing is judged: no block is hit).
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { chromium } from 'playwright';
import { startServer } from '../build/serve.mjs';
import { ROOT } from '../build/lib.mjs';

const ID = 'ch-copilot-quiz-blocks';
const out = resolve(process.argv[2] ?? `${ROOT}/labs/${ID}/shots/cover.png`);
const scheme = process.argv[3] === 'dark' ? 'dark' : 'light';
// question 61 first (a short question: two lines), the names in a mixed order on the blocks
const ORDER = [61, 63, 66, 71, 64, 69, 75, 77, 82, 87];
const LAYOUT = [[1, 2, 0, 3], [0, 3, 2, 1], [2, 0, 1, 3], [3, 1, 0, 2], [1, 0, 3, 2], [0, 2, 3, 1], [3, 0, 2, 1], [2, 1, 3, 0], [1, 3, 0, 2], [0, 1, 2, 3]];

async function launch() {
  for (const options of [{ channel: 'chrome' }, { channel: 'msedge' }, {}]) {
    try {
      return await chromium.launch({ ...options, args: ['--no-first-run', '--disable-gpu'] });
    } catch {}
  }
  throw new Error('브라우저를 실행할 수 없어요. `npx playwright install chromium` 을 실행해 보세요.');
}

const server = await startServer(0);
const browser = await launch();
try {
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1, colorScheme: scheme });
  const page = await context.newPage();
  page.on('pageerror', (error) => console.error('pageerror:', error.message));
  await page.goto(`http://localhost:${server.address().port}/labs/${ID}/game/index.html`);
  await page.waitForFunction(() => window.HL_GAME?.events.some((e) => e.type === 'ready'), null, { timeout: 60000 });
  await page.evaluate(([order, layout]) => window.postMessage({ hl: 'host', v: 2, type: 'attempt', order, layout, bestRounds: 0 }, location.origin), [ORDER, LAYOUT]);
  await page.waitForFunction(() => !document.getElementById('btn-start').disabled);
  await page.locator('#btn-start').click();
  await page.waitForFunction(() => window.HL_GAME.state.sub === 'play', null, { timeout: 30000 });
  // the character runs toward the blocks and the clock is a little down
  await page.keyboard.down('ArrowRight');
  await page.waitForTimeout(1400);
  mkdirSync(dirname(out), { recursive: true });
  await page.screenshot({ path: out });
  await page.keyboard.up('ArrowRight');
  console.log(`✔ ${out}`);
} finally {
  await browser.close().catch(() => {});
  server.closeAllConnections?.();
  server.close();
}
