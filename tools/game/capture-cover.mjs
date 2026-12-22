// Takes the hub-card picture of a game challenge: the game's own title screen, 1:1 with the lab viewport.
//   node tools/game/capture-cover.mjs [labs/<challenge>/shots/cover.png]   (default: ch-copilot-quiz-surfer)
// Needs a browser with WebGL: Chrome/Edge are started with the software renderer (SwiftShader) so it also works without a GPU.
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { chromium } from 'playwright';
import { startServer } from '../build/serve.mjs';
import { ROOT } from '../build/lib.mjs';

const ID = 'ch-copilot-quiz-surfer';
const out = resolve(process.argv[2] ?? `${ROOT}/labs/${ID}/shots/cover.png`);
const labId = /labs[/\\]([^/\\]+)[/\\]shots/.exec(out)?.[1] ?? ID;
const ARGS = ['--no-first-run', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl'];

async function launch() {
  for (const options of [{ channel: 'chrome' }, { channel: 'msedge' }, {}]) {
    try {
      return await chromium.launch({ ...options, args: ARGS });
    } catch {}
  }
  throw new Error('브라우저를 실행할 수 없어요. `npx playwright install chromium` 을 실행해 보세요.');
}

const server = await startServer(0);
const browser = await launch();
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
  page.on('pageerror', (error) => console.error('pageerror:', error.message));
  // the 3D game shows its title screen; the whack quiz has none worth a card, so ?cover opens its first question with the moles up
  const query = labId === ID ? '' : '?cover';
  await page.goto(`http://localhost:${server.address().port}/labs/${labId}/game/index.html${query}`);
  await page.waitForFunction(() => window.HL_GAME?.events.some((e) => e.type === 'ready'), null, { timeout: 120000 });
  await page.waitForTimeout(labId === ID ? 2500 : 300); // the title screen's camera settles
  // the whack quiz: all four moles up and still (not caught while they rise)
  if (labId !== ID) {
    await page.waitForFunction(() => document.querySelectorAll('.wk-mole[data-state="up"]').length === 4);
    await page.waitForTimeout(1200);
  }
  mkdirSync(dirname(out), { recursive: true });
  await page.screenshot({ path: out });
  console.log(`✔ ${out}`);
} finally {
  await browser.close().catch(() => {});
  server.closeAllConnections?.();
  server.close();
}
