/*
 * The REAL game in Firefox and in WebKit (Safari's engine), played one round against the real API: the page opens, the game loads (8.8 MB with the
 * progress bar), the server hands over the questions, START works, a right answer is judged and counted. WebKit also as an iPhone (touch tap).
 * Skips a browser that is not installed (`npx playwright install firefox webkit`). Chromium (Chrome/Edge) is covered by game-real/game-device.
 * What it cannot say: real Safari on real iOS (the Playwright WebKit build on Windows is not Safari), sound, and the speed on a phone.
 */
import { devices, firefox, webkit } from 'playwright';
import { after, describe, it } from 'node:test';
import { assert } from './helpers.mjs';
import { ID, gameFrame, openGame, playRound, startGameEnv } from './game-harness.mjs';

const WANTED = (process.env.HL_BROWSERS ?? 'firefox,webkit').split(',');
const TYPES = { firefox, webkit };

for (const name of WANTED) {
  describe(`${name}: the game opens, starts and counts a right answer`, () => {
    let h;
    after(async () => h?.close());
    it(`${name} (desktop)`, async (t) => {
      try {
        h = await startGameEnv({ browserType: TYPES[name] });
      } catch (error) {
        return t.skip(`${name} is not available: ${String(error.message).split('\n')[0]}`);
      }
      const { page, user } = await h.player();
      await page.goto(`${h.env.base}/lab/?challenge=${ID}`, { waitUntil: 'domcontentloaded' });
      await page.waitForSelector('.pl-game iframe');
      // no WebGL → the Korean card (that is the answer too: say so instead of hanging)
      const outcome = await Promise.race([
        page.waitForFunction(() => document.querySelector('.pl-game iframe')?.contentWindow?.HL_GAME?.events.some((e) => e.type === 'ready'), null, { timeout: 150000 }).then(() => 'ready'),
        page.waitForFunction(() => document.querySelector('.pl-game iframe')?.contentDocument?.querySelector('.hl-fatal.visible'), null, { timeout: 150000 }).then(() => 'fatal'),
      ]);
      assert.equal(outcome, 'ready', `${name}: ${outcome === 'fatal' ? await gameFrame(page).locator('.hl-fatal').innerText() : 'the game did not become ready'}`);
      await gameFrame(page).waitForFunction(() => !document.getElementById('btn-start').disabled, null, { timeout: 30000 });
      await gameFrame(page).locator('#btn-start').click();
      await gameFrame(page).waitForFunction(() => window.HL_GAME.state.phase === 'running', null, { timeout: 30000 });
      await playRound(page, 1);
      await page.waitForFunction(() => document.querySelector('[data-pl="saved"]')?.textContent === '저장된 진행 1 / 15 문제', null, { timeout: 30000 });
      assert.equal((await h.serverOf(user)).row.state.doneActions, 1, 'the server counted the round');
      const hasWebAudio = await gameFrame(page).evaluate(() => typeof window.AudioContext === 'function');
      if (hasWebAudio) assert.equal(await gameFrame(page).evaluate(() => window.HL_GAME.audio.states().length > 0), true, `${name}: the sound system started`);
      else t.diagnostic(`${name} (this Playwright build) has no WebAudio at all: the game runs without sound`);
    });

    if (name === 'webkit') {
      it('webkit as an iPhone (touch tap to start)', async (t) => {
        if (!h) return t.skip('webkit is not available');
        const { page } = await h.player({ device: devices['iPhone 13'], viewport: { width: 390, height: 664 } });
        await page.goto(`${h.env.base}/lab/?challenge=${ID}`, { waitUntil: 'domcontentloaded' });
        await page.waitForSelector('.pl-game iframe');
        await page.waitForFunction(() => document.querySelector('.pl-game iframe')?.contentWindow?.HL_GAME?.events.some((e) => e.type === 'ready'), null, { timeout: 150000 });
        await gameFrame(page).waitForFunction(() => !document.getElementById('btn-start').disabled, null, { timeout: 30000 });
        await gameFrame(page).locator('#btn-start').tap();
        await gameFrame(page).waitForFunction(() => window.HL_GAME.state.phase === 'running', null, { timeout: 30000 });
      });
    }
  });
}
