/*
 * The REAL arcade fighter quiz in Firefox and in WebKit (Safari's engine), desktop windows, played against the real API: the page opens, the game is ready, the server hands
 * over the questions, START works, the fighter flies with the keyboard and with the mouse, a right heal pack is judged and counted, a wrong one ends the attempt, and the
 * sound system starts after the first click. Skips a browser that is not installed (`npx playwright install firefox webkit`).
 * Chromium (Chrome / Edge) is covered by space-real / space-device. What this cannot say: real Safari on a Mac, sound you can hear, speed on a real machine.
 * Run on its own: `node --test tests/player/space-browsers.e2e.mjs` (HL_BROWSERS=firefox limits it).
 */
import { firefox, webkit } from 'playwright';
import { after, describe, it } from 'node:test';
import { assert } from './helpers.mjs';
import { auditArcadeLayout } from './space-audit.mjs';
import { gameFrame, gameState, openGame, playRound, sleep, startRun, startSpaceEnv } from './space-harness.mjs';

const WANTED = (process.env.HL_BROWSERS ?? 'firefox,webkit').split(',');
const TYPES = { firefox, webkit };

for (const name of WANTED) {
  describe(`${name}: the arcade fighter quiz opens, starts, flies, counts a right heal pack and ends on a wrong one`, () => {
    let h;
    after(async () => h?.close());
    it(`${name} (desktop)`, async (t) => {
      try {
        h = await startSpaceEnv({ browserType: TYPES[name], extraEnv: { CHALLENGE_MIN_SECONDS_PER_ACTION: '0' } });
      } catch (error) {
        return t.skip(`${name} is not available: ${String(error.message).split('\n')[0]}`);
      }
      const { page, user } = await h.player({ viewport: { width: 1280, height: 800 } });
      await openGame(page, h.env.base);
      const frame = gameFrame(page);
      assert.deepEqual(await frame.locator('#legend-start .legend__name').allInnerTexts(), ['Copilot', 'Code', 'Cowork', 'Autopilot', 'Copilot Studio']);
      assert.deepEqual(await frame.evaluate(auditArcadeLayout), [], `${name}: the start screen`);
      await startRun(page, { fast: true, invincible: true });

      // the keyboard flies it, and the missiles fire by themselves
      const x0 = (await gameState(page)).plane.x;
      await page.keyboard.down('ArrowLeft');
      await sleep(350);
      await page.keyboard.up('ArrowLeft');
      const flown = await gameState(page);
      assert.ok(flown.plane.x < x0 - 15, `${name}: ArrowLeft flies the fighter (${x0.toFixed(0)} → ${flown.plane.x.toFixed(0)})`);
      assert.ok(flown.shots >= 4, `${name}: missiles fired by themselves (${flown.shots})`);

      // the mouse flies it into the right heal pack; the server counts the round
      await playRound(page, 1);
      await page.waitForFunction(() => document.querySelector('[data-pl="saved"]')?.textContent === '저장된 진행 1 / 10 문제', null, { timeout: 30000 });
      assert.equal((await h.serverOf(user)).row.state.doneActions, 1, 'the server counted the round');
      assert.equal((await gameState(page)).hp, 100);
      await frame.waitForFunction(() => document.getElementById('quiz-card').dataset.mode === 'explain');
      assert.ok((await frame.locator('#quiz-text').innerText()).length > 20, `${name}: the panel explains the right answer`);

      // the question screen: names whole and inside the screen
      await playRound(page, 2, { wrong: true }).catch(() => {});
      await frame.locator('#overlay-gameover.visible').waitFor({ timeout: 15000 });
      await frame.waitForFunction(() => !document.getElementById('gameover-answer-box').hidden, null, { timeout: 15000 });
      assert.ok((await frame.locator('#gameover-explain').innerText()).split('\n').length >= 2, `${name}: the card explains the right choice`);
      assert.deepEqual(await frame.evaluate(auditArcadeLayout), [], `${name}: the end card`);
      const row = (await h.serverOf(user)).row;
      assert.deepEqual([row.state.doneActions, row.misses], [0, 1]);
      const hasWebAudio = await frame.evaluate(() => typeof window.AudioContext === 'function');
      if (hasWebAudio) assert.equal(await frame.evaluate(() => window.HL_GAME.audio.states().length > 0), true, `${name}: the sound system started`);
      else t.diagnostic(`${name} (this Playwright build) has no WebAudio at all: the game runs without sound`);
      assert.deepEqual(page.errors, []);
    });
  });
}
