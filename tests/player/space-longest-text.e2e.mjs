/*
 * The longest and the shortest question of the bank and the longest explanation of the key, at every desktop window size: they fit the question card, the explanation panel
 * and the wrong-answer card of the REAL arcade fighter quiz (labs/ch-copilot-quiz-space/game) — nothing cut off, overlapping or outside the screen (tests/player/space-audit.mjs).
 * The layout does not depend on WHICH question the server drew, only on the text, so the texts of the bank are put into the cards of a normal run.
 * Run on its own: `node --test tests/player/space-longest-text.e2e.mjs`. HL_SIZES="1024x600" limits the sizes, HL_SHOTS=<dir> saves screenshots.
 */
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { assert } from './helpers.mjs';
import { auditPageLayout } from './game-audit.mjs';
import { auditArcadeLayout } from './space-audit.mjs';
import { KEY, gameFrame, openGame, playRound, startRun, startSpaceEnv, tune, waitForQuiz } from './space-harness.mjs';

const SHOTS = process.env.HL_SHOTS;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const ALL_SIZES = [[1024, 600], [1100, 760], [1280, 720], [1440, 900], [1920, 1080]];
const SIZES = process.env.HL_SIZES ? process.env.HL_SIZES.split(',').map((s) => s.split('x').map(Number)) : ALL_SIZES;
const SCHEMES = process.env.HL_SCHEMES ? process.env.HL_SCHEMES.split(',') : ['light', 'dark'];

let h;
before(async () => {
  h = await startSpaceEnv({ extraEnv: { CHALLENGE_MIN_SECONDS_PER_ACTION: '0' } });
});
after(async () => h?.close());

async function audit(page, state, size, scheme) {
  const frame = gameFrame(page);
  await page.waitForTimeout(350); // the card animations
  const issues = await frame.evaluate(auditArcadeLayout);
  issues.push(...(await page.evaluate(auditPageLayout)).map((issue) => `page: ${issue}`));
  if (SHOTS) await page.screenshot({ path: join(SHOTS, `text-${size.join('x')}-${scheme}-${state}.png`) });
  return issues.map((issue) => `[${state} @${size.join('x')} ${scheme}] ${issue}`);
}

describe('the longest texts of the bank fit the cards of the game', () => {
  for (const scheme of SCHEMES) {
    it(`${SIZES.map((s) => s.join('x')).join(' ')} in the ${scheme} theme: the longest and the shortest question, the longest explanation (answer panel and wrong-answer card) and the longest "the one you picked" text`, async () => {
      const problems = [];
      for (const size of SIZES) {
        const [width, height] = size;
        const { page } = await h.player({ viewport: { width, height }, scheme, user: h.mint() });
        await openGame(page, h.env.base);
        const frame = gameFrame(page);
        const bank = await frame.evaluate(() => ({ questions: window.SPACE_DATA.questions.map((q) => q.question), choices: window.SPACE_DATA.choices }));
        const questions = [...bank.questions].sort((a, b) => a.length - b.length);
        const explanation = [...KEY.questions].sort((a, b) => b.explanation.length - a.explanation.length)[0].explanation;
        const choice = [...bank.choices].sort((a, b) => b.means.length + b.name.length - (a.means.length + a.name.length))[0];
        const picked = `${choice.name}: ${choice.means}\n이 문제의 설명과 맞지 않아서 정답이 아니에요.`;
        const setText = (id, text) => frame.evaluate(([el, value]) => { document.getElementById(el).textContent = value; }, [id, text]);

        // the question card (nothing is eaten while it is looked at)
        await startRun(page, { battle: 600, invincible: true });
        await frame.evaluate(() => (window.HL_GAME.config.packArmSeconds = 1000));
        await tune(page, { battle: 0.3 });
        await waitForQuiz(page, 1);
        await page.waitForTimeout(1200);
        await setText('quiz-text', questions.at(-1));
        problems.push(...(await audit(page, 'question-longest', size, scheme)));
        await setText('quiz-text', questions[0]);
        problems.push(...(await audit(page, 'question-shortest', size, scheme)));
        // the explanation panel over the battle after a right pack
        await frame.evaluate(() => { document.getElementById('quiz-card').dataset.mode = 'explain'; });
        await setText('quiz-text', explanation);
        problems.push(...(await audit(page, 'explain-longest', size, scheme)));

        // the time is up: the card with the answer and the longest explanation
        await frame.evaluate(() => (window.HL_GAME.state.timeLeft = 0.05));
        await frame.locator('#overlay-gameover.visible').waitFor({ timeout: 15000 });
        await frame.waitForFunction(() => !document.getElementById('gameover-answer-box').hidden && document.getElementById('gameover-explain').textContent.length > 20);
        await setText('gameover-explain', explanation);
        problems.push(...(await audit(page, 'timeout-longest', size, scheme)));

        // a wrong pack: the longest card (answer + explanation + the one that was eaten)
        await frame.waitForFunction(() => !document.getElementById('btn-retry').disabled);
        await frame.locator('#btn-retry').click();
        await frame.waitForFunction(() => window.HL_GAME.state.phase === 'battle' && window.HL_GAME.events.filter((e) => e.type === 'start').length === 2);
        await tune(page, { fast: true, invincible: true });
        await frame.evaluate(() => (window.HL_GAME.config.packArmSeconds = 1));
        await playRound(page, 1, { wrong: true, teleport: true });
        await frame.locator('#overlay-gameover.visible').waitFor({ timeout: 15000 });
        await frame.waitForFunction(() => !document.getElementById('gameover-answer-box').hidden && document.getElementById('gameover-explain').textContent.length > 20);
        await setText('gameover-explain', explanation);
        await setText('gameover-picked', picked);
        problems.push(...(await audit(page, 'wrong-longest', size, scheme)));

        assert.deepEqual(page.errors, [], `@${size.join('x')}`);
        await page.context().close();
      }
      assert.deepEqual(problems, []);
    });
  }
});
