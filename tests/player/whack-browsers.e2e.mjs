/*
 * The whack quiz in Firefox and in WebKit (Safari's engine), against the real API: the page opens, the game loads, the server hands over the questions, START works,
 * a right tap is judged and counted — in WebKit also as an iPhone with a real touch tap. Sound: where the engine has WebAudio the context must start; where it has
 * none (the Playwright WebKit build) the game must still run silently. Skips a browser that is not installed (`npx playwright install firefox webkit`).
 * What it cannot say: real Safari on real iOS, the sound itself, and the speed on a phone.
 */
import { readFileSync } from 'node:fs';
import { devices, firefox, webkit } from 'playwright';
import { after, describe, it } from 'node:test';
import { assert } from './helpers.mjs';
import { gameFrame, startGameEnv } from './game-harness.mjs';

const ID = 'ch-copilot-quiz-whack';
const KEY = JSON.parse(readFileSync(new URL('../../api/src/game-keys/ch-copilot-quiz-whack.json', import.meta.url), 'utf8'));
const BANK = (() => {
  const win = {};
  new Function('window', readFileSync(new URL('../../labs/ch-copilot-quiz-whack/game/questions.js', import.meta.url), 'utf8'))(win);
  return win.WHACK_QUESTIONS;
})();
const rightText = (qid) => BANK.find((q) => q.id === qid).choices[KEY.questions.find((q) => q.id === qid).answer];
const WANTED = (process.env.HL_BROWSERS ?? 'firefox,webkit').split(',');
const TYPES = { firefox, webkit };

async function openAndStart(page, h) {
  await page.goto(`${h.env.base}/lab/?challenge=${ID}`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.pl-game iframe');
  await page.waitForFunction(() => document.querySelector('.pl-game iframe')?.contentWindow?.HL_GAME?.events.some((e) => e.type === 'ready'), null, { timeout: 60000 });
  await gameFrame(page).waitForFunction(() => !document.getElementById('btn-start').disabled, null, { timeout: 30000 });
}
async function rightMole(page) {
  const q = await gameFrame(page).evaluate(() => {
    const s = window.HL_GAME.state;
    return { qid: s.questions[s.round].qid, shown: s.questions[s.round].shown };
  });
  return gameFrame(page).locator(`.wk-mole[data-c="${q.shown.indexOf(rightText(q.qid))}"] .wk-sign`);
}
const serverRound = async (h, user) => (await h.call('GET', `/api/admin/users/${user.oid}`, { token: h.adminToken })).body.challenges?.find((c) => c.id === ID)?.state.doneActions;
const armed = (page) => gameFrame(page).waitForFunction(() => window.HL_GAME.state.phase === 'play' && performance.now() >= window.HL_GAME.state.armedAt, null, { timeout: 30000 });

for (const name of WANTED) {
  describe(`${name}: the whack quiz opens, starts and counts a right tap`, () => {
    let h;
    after(async () => h?.close());
    it(`${name} (desktop)`, async (t) => {
      try {
        h = await startGameEnv({ browserType: TYPES[name] });
      } catch (error) {
        return t.skip(`${name} is not available: ${String(error.message).split('\n')[0]}`);
      }
      const { page, user } = await h.player();
      await openAndStart(page, h);
      assert.deepEqual(await gameFrame(page).evaluate(() => window.HL_GAME.audio.states()), [], 'no sound system before a tap');
      await gameFrame(page).locator('#btn-start').click();
      await armed(page);
      await (await rightMole(page)).click();
      await page.waitForFunction(() => document.querySelector('[data-pl="saved"]')?.textContent === '저장된 진행 1 / 10 문제', null, { timeout: 30000 });
      assert.equal(await serverRound(h, user), 1, 'the server counted the round');
      await gameFrame(page).waitForFunction(() => window.HL_GAME.state.phase === 'right', null, { timeout: 15000 }); // the result waits for the end of the hit
      assert.match(await gameFrame(page).locator('#fb-text').innerText(), /\S/, 'the explanation came with the right tap');
      const hasWebAudio = await gameFrame(page).evaluate(() => typeof window.AudioContext === 'function');
      if (hasWebAudio) assert.equal(await gameFrame(page).evaluate(() => window.HL_GAME.audio.states().length > 0), true, `${name}: the sound system started`);
      else t.diagnostic(`${name} (this Playwright build) has no WebAudio at all: the game runs without sound`);
      assert.deepEqual(page.errors, []);
    });

    if (name === 'webkit') {
      it('webkit as an iPhone (touch taps: start, then a mole)', async (t) => {
        if (!h) return t.skip('webkit is not available');
        const { page, user } = await h.player({ device: devices['iPhone 13'], viewport: { width: 390, height: 664 } });
        await openAndStart(page, h);
        await gameFrame(page).locator('#btn-start').tap();
        await armed(page);
        await (await rightMole(page)).tap();
        await page.waitForFunction(() => document.querySelector('[data-pl="saved"]')?.textContent === '저장된 진행 1 / 10 문제', null, { timeout: 30000 });
        assert.equal(await serverRound(h, user), 1);
        assert.deepEqual(page.errors, []);
      });
    }
  });
}
