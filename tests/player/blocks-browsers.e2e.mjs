/*
 * The block runner in Firefox and in WebKit (Safari's engine) on the desktop, against the real API: the page opens, the game loads, the server hands over the questions, START
 * works, a right block (real key presses: run, jump) is judged and counted. Sound: where the engine has WebAudio the context must start; where it has none (the Playwright WebKit
 * build) the game must still run silently. Skips a browser that is not installed (`npx playwright install firefox webkit`). A PC game: no phone checks.
 * What it cannot say: real Safari on a Mac, the sound itself.
 */
import { firefox, webkit } from 'playwright';
import { after, describe, it } from 'node:test';
import { assert } from './helpers.mjs';
import { ID, gameFrame, openGame, playRound, startBlocksEnv, startRun, stateOf } from './blocks-harness.mjs';

const WANTED = (process.env.HL_BROWSERS ?? 'firefox,webkit').split(',');
const TYPES = { firefox, webkit };
const serverRound = async (h, user) => (await h.call('GET', `/api/admin/users/${user.oid}`, { token: h.adminToken })).body.challenges?.find((c) => c.id === ID)?.state.doneActions;

for (const name of WANTED) {
  describe(`${name}: the block runner opens, starts and counts a right block`, () => {
    let h;
    after(async () => h?.close());
    it(`${name} (desktop)`, async (t) => {
      try {
        h = await startBlocksEnv({ browserType: TYPES[name] });
      } catch (error) {
        return t.skip(`${name} is not available: ${String(error.message).split('\n')[0]}`);
      }
      const { page, user } = await h.player({ viewport: { width: 1280, height: 720 } });
      await openGame(page, h.env.base);
      assert.deepEqual(await gameFrame(page).evaluate(() => window.HL_GAME.audio.states()), [], 'no sound system before a click');
      await startRun(page);
      const first = await playRound(page, 1);
      await page.waitForFunction((n) => document.querySelector('[data-pl="saved"]')?.textContent === n, '저장된 진행 1 / 10 문제', { timeout: 30000 });
      assert.equal(await serverRound(h, user), 1, 'the server counted the round');
      const frame = gameFrame(page);
      await frame.locator('#overlay-correct.visible').waitFor({ timeout: 15000 });
      assert.match(await frame.locator('#correct-explain').innerText(), /\S/, 'the explanation came with the right block');
      const state = await stateOf(page);
      assert.deepEqual([state.score, state.streak, first.type], [15, 1, 'pass']);
      // the picture is a whole number of device pixels per game pixel, the canvas covers the game
      assert.ok(Number.isInteger(state.view.u) && state.view.u >= 2);
      const hasWebAudio = await frame.evaluate(() => typeof window.AudioContext === 'function');
      if (hasWebAudio) assert.equal(await frame.evaluate(() => window.HL_GAME.audio.states().length > 0), true, `${name}: the sound system started`);
      else t.diagnostic(`${name} (this Playwright build) has no WebAudio at all: the game runs without sound`);
      assert.deepEqual(page.errors, []);
    });
  });
}
