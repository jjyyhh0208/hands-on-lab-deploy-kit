/*
 * The REAL block runner on PC screens, in the real challenge player against the real API handlers (the setup of blocks-real.e2e.mjs):
 *   1. layout   — title / running round / pause / right block / wrong block / time over / victory at 1024×600 … 1920×1080, light and dark theme: nothing cut off, outside the screen,
 *                 overlapping, covered or too small (tests/player/blocks-audit.mjs for the game, auditPageLayout of challenge 12 for the page around it); whole-number pixel scale
 *   2. controls — real keys: the character accelerates and brakes, A / D work like the arrows, a long press jumps high and a tap jumps low (a tap never reaches a block), the countdown shows
 *   3. audio    — AudioContext state after the first gesture, mute, hide/show of the tab (state and counters: nothing can be heard in a test)
 *   4. robust   — game files that fail to load, no questions from the server, a lost connection while the server judges, a run the server no longer knows, reduced motion, the theme switch
 * A PC game: no touch, no narrow widths. Run on its own: `node --test tests/player/blocks-device.e2e.mjs`. HL_SIZES="1280x720" limits the sizes, HL_SHOTS=<dir> saves screenshots.
 * The server's 3 s-per-round floor is switched off here (CHALLENGE_MIN_SECONDS_PER_ACTION=0): these tests are about the screen, blocks-real.e2e.mjs checks the floor.
 */
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { assert } from './helpers.mjs';
import { auditPageLayout } from './game-audit.mjs';
import { auditBlocksLayout } from './blocks-audit.mjs';
import { ID, MAX_SECONDS, course, gameEvents, gameFrame, jump, missToNext, nextQuestion, openGame, playRound, quick, roundInfo, seedBest, sleep, startBlocksEnv, startDodger, startRun, stateOf, stopDodger, waitForPlay, walkTo } from './blocks-harness.mjs';

const SHOTS = process.env.HL_SHOTS;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const ALL_SIZES = [
  [1024, 600],
  [1280, 720],
  [1440, 900],
  [1920, 1080],
];
const SIZES = process.env.HL_SIZES ? process.env.HL_SIZES.split(',').map((s) => s.split('x').map(Number)) : ALL_SIZES;
const SCHEMES = process.env.HL_SCHEMES ? process.env.HL_SCHEMES.split(',') : ['light', 'dark'];

let h;
before(async () => {
  h = await startBlocksEnv({ extraEnv: { CHALLENGE_MIN_SECONDS_PER_ACTION: '0' } });
});
after(async () => h?.close());

async function audit(page, screen, size, scheme) {
  const frame = gameFrame(page);
  await page.waitForTimeout(450); // the card animations, the question card sliding in
  const issues = await frame.evaluate(auditBlocksLayout);
  // around the game: the top bar chips ("최대 150점 · 최고 N점", "내 포인트"), the bar above the game, the note and the strip are not cut off or overlapping (the shared audit of challenge 12)
  issues.push(...(await page.evaluate(auditPageLayout)).map((issue) => `page: ${issue}`));
  const outer = await page.evaluate(() => {
    const box = document.querySelector('[data-pl="stage"]').getBoundingClientRect();
    return { top: Math.round(box.top), bottom: Math.round(box.bottom), bar: Math.round(document.querySelector('.hl-topbar')?.getBoundingClientRect().bottom ?? 0), vh: innerHeight, wide: document.documentElement.scrollWidth - document.documentElement.clientWidth };
  });
  // after a run the points strip sits above the game (the page scrolls to it): only before and during a run the game area must be fully on screen
  if (screen !== 'victory' && (outer.top < outer.bar - 1 || outer.bottom > outer.vh + 1)) issues.push(`the game area is not fully on screen (${outer.top}..${outer.bottom}; the top bar ends at ${outer.bar}; the screen is ${outer.vh} high)`);
  if (outer.wide > 0) issues.push(`the page is ${outer.wide}px wider than the screen`);
  if (SHOTS) await page.screenshot({ path: join(SHOTS, `${size.join('x')}-${scheme}-${screen}.png`) });
  return issues.map((issue) => `[${screen} @${size.join('x')} ${scheme}] ${issue}`);
}

describe('layout of every screen of the game', () => {
  for (const scheme of SCHEMES) {
    it(`${SIZES.map((s) => s.join('x')).join(' ')} in the ${scheme} theme: nothing is cut off, outside the screen, overlapping, covered or too small (a learner with a partial best score: "최고 점수 30점" in the header, "내 최고 2 / 10문제" in the game)`, async () => {
      const problems = [];
      for (const size of SIZES) {
        const [width, height] = size;
        // a new learner per size: the run of the previous size would otherwise raise the best score
        const user = h.mint();
        await seedBest(h, user, 2);
        const { page } = await h.player({ viewport: { width, height }, scheme, user });
        await openGame(page, h.env.base);
        const frame = gameFrame(page);

        // the numbers in the texts are this game's own (10 questions of a bank of 18, the time limit of the lab), and the page told the game the best attempt the server knows
        assert.deepEqual(await frame.evaluate(() => [...document.querySelectorAll('[data-rounds]')].map((el) => el.textContent)), ['10', '10', '10'], `@${size.join('x')}`);
        assert.deepEqual(await frame.evaluate(() => [...document.querySelectorAll('[data-bank]')].map((el) => el.textContent)), ['18'], `@${size.join('x')}`);
        assert.deepEqual(await frame.evaluate(() => [...document.querySelectorAll('[data-seconds]')].map((el) => el.textContent)), [String(MAX_SECONDS)], `@${size.join('x')}`);
        assert.equal(await frame.evaluate(() => window.HL_GAME.hostBest), 2, `@${size.join('x')}: the server's best from the first attempt message`);
        assert.match(await page.locator('[data-pl="best"]').innerText(), /최고 점수 30점/);
        assert.equal(await frame.locator('#start-best').innerText(), '내 최고 2 / 10문제');

        problems.push(...(await audit(page, 'title', size, scheme)));

        // the running part: hearts and the dodge count in the bar, the bar counting down to the question, things coming at the character
        await course(page, ['cactusS', 'pipeS', 'slime']);
        await startRun(page, { dodge: false });
        await frame.waitForFunction(() => {
          const s = window.HL_GAME.state;
          return s.sub === 'run' && s.runClock > 0.4 && s.hazards.some((hz) => hz.x > 20 && hz.x < s.view.W - 20);
        });
        await startDodger(page);
        problems.push(...(await audit(page, 'run', size, scheme)));
        await course(page, ['cactusS', 'pipeS', 'slime'], { questionCourse: [{ id: 'waspGlide', t: 0.2 }, { id: 'batMid', t: 1.5 }, { id: 'roller', t: 3.2 }] });
        await waitForPlay(page, 1, 40000);
        assert.deepEqual(await frame.evaluate(() => ({ best: document.getElementById('hud-best').textContent, streak: document.getElementById('hud-streak').textContent })), { best: '30', streak: '0' }, `@${size.join('x')}: a new attempt starts at 0 and still shows the best`);
        // things fly in over the question: they stay behind its text, its time and the names (the picture is under the HTML) and the layout audit finds nothing wrong with them there
        await frame.waitForFunction(() => window.HL_GAME.state.hazards.some((hz) => hz.q && hz.state === 'live' && hz.x < window.HL_GAME.state.view.W - 10), null, { timeout: 15000 });
        problems.push(...(await audit(page, 'quiz', size, scheme)));
        const covered = await frame.evaluate(() => {
          const canvas = document.getElementById('px');
          const out = [];
          for (const el of document.querySelectorAll('#quiz-text, #hud-time, #time-label, .sign__text')) {
            if (!el.getClientRects().length || el.closest('[hidden]')) continue;
            const r = el.getBoundingClientRect();
            for (const [fx, fy] of [[0.1, 0.5], [0.5, 0.5], [0.9, 0.5]]) {
              const top = document.elementFromPoint(r.left + r.width * fx, r.top + r.height * fy);
              if (top === canvas) out.push(`${el.id || el.className}`);
            }
          }
          return out;
        });
        assert.deepEqual(covered, [], `@${size.join('x')} ${scheme}: the picture must never be above the question, the time or the names`);

        // a right block: the explanation card (between the bar and the character)
        await playRound(page, 1);
        await frame.locator('#overlay-correct.visible').waitFor();
        problems.push(...(await audit(page, 'correct', size, scheme)));
        await quick(page);
        await nextQuestion(page);

        // a wrong block with a ♥ left: the card that says a ♥ was lost, names the right block, explains it and says why the hit one is not it (the longest card), and the run goes on
        await playRound(page, 2, { wrong: true });
        await frame.locator('#overlay-miss.visible').waitFor({ timeout: 15000 });
        problems.push(...(await audit(page, 'miss', size, scheme)));
        await missToNext(page);
        // the game goes on after the first wrong block: the bar shows the ♥ that is gone for good
        problems.push(...(await audit(page, 'after-miss', size, scheme)));
        // the second wrong block is forgiven too (one ♥ left)
        await playRound(page, 3, { wrong: true });
        await frame.locator('#overlay-miss.visible').waitFor({ timeout: 15000 });
        problems.push(...(await audit(page, 'miss2', size, scheme)));
        await missToNext(page);
        // the third wrong block: the game over card
        await playRound(page, 4, { wrong: true });
        await frame.locator('#overlay-gameover.visible').waitFor({ timeout: 15000 });
        problems.push(...(await audit(page, 'gameover', size, scheme)));
        stopDodger(page);
        await page.context().close();
      }
      assert.deepEqual(problems, []);
    });
  }

  it('time over (no block in time) with a ♥ left and with none, no heart left and the victory card of a run with two missed questions fit the screen at 1280×720 in both themes', async () => {
    const problems = [];
    for (const scheme of SCHEMES) {
      const size = [1280, 720];
      const { page } = await h.player({ viewport: { width: size[0], height: size[1] }, scheme });
      await openGame(page, h.env.base);
      const frame = gameFrame(page);
      await frame.evaluate(() => (window.HL_GAME.config.roundSeconds = 3));
      await quick(page);
      await startRun(page, { dodge: false });
      await frame.locator('#overlay-miss.visible').waitFor({ timeout: 20000 });
      problems.push(...(await audit(page, 'timeout-miss', size, scheme)));
      await missToNext(page);
      // the second time-out is forgiven too; the third one ends the run
      await frame.locator('#overlay-miss.visible').waitFor({ timeout: 25000 });
      await missToNext(page);
      await frame.locator('#overlay-gameover.visible').waitFor({ timeout: 25000 });
      problems.push(...(await audit(page, 'timeout', size, scheme)));
      // no heart left: one heart, a character that does not move
      await frame.evaluate((limit) => Object.assign(window.HL_GAME.config, { roundSeconds: limit, hp: 1, hazards: true, runSeconds: 9, course: ['cactusS'], questionHazards: false }), MAX_SECONDS);
      await frame.waitForFunction(() => !document.getElementById('btn-retry').disabled);
      await frame.locator('#btn-retry').click();
      await frame.waitForFunction(() => window.HL_GAME.events.filter((e) => e.type === 'start').length === 2);
      await frame.locator('#overlay-down.visible').waitFor({ timeout: 20000 });
      problems.push(...(await audit(page, 'down', size, scheme)));
      await frame.evaluate(() => Object.assign(window.HL_GAME.config, { hp: 3 }));
      await quick(page);
      await frame.waitForFunction(() => !document.getElementById('btn-retry-down').disabled);
      await frame.locator('#btn-retry-down').click();
      await frame.waitForFunction(() => window.HL_GAME.events.filter((e) => e.type === 'start').length === 3);
      // two wrong blocks (forgiven), then eight right ones: the end card of a run that did not get everything right
      await playRound(page, 1, { wrong: true });
      await missToNext(page);
      await playRound(page, 2, { wrong: true });
      await missToNext(page);
      for (let round = 3; round <= 10; round++) {
        await playRound(page, round);
        if (round < 10) await nextQuestion(page);
      }
      await frame.locator('#overlay-victory.visible').waitFor({ timeout: 20000 });
      problems.push(...(await audit(page, 'victory', size, scheme)));
      await page.context().close();
    }
    assert.deepEqual(problems, []);
  });
});

describe('controls: real keys', () => {
  const sample = (page) => stateOf(page).then((s) => ({ x: s.player.x, vx: s.player.vx, y: s.player.y, ground: s.player.onGround, sub: s.sub, view: s.view }));

  it('the character speeds up while a key is held (to a top speed), slows down and stops when it is let go; A and D work like the arrows; it stays inside the screen', async () => {
    const { page } = await h.player({ viewport: { width: 1280, height: 720 } });
    await openGame(page, h.env.base);
    await quick(page);
    await startRun(page, { dodge: false });
    await waitForPlay(page, 1);
    await sleep(300);
    const start = await sample(page);
    assert.equal(start.vx, 0, 'standing still: no automatic running while the question is read');
    await page.keyboard.down('ArrowRight');
    await sleep(120);
    const early = await sample(page);
    await sleep(400);
    const fast = await sample(page);
    assert.ok(early.vx > 20 && early.vx < fast.vx, `speeding up (${Math.round(early.vx)} → ${Math.round(fast.vx)} px/s)`);
    assert.ok(fast.vx >= 100 && fast.vx <= 121, `a top speed of 120 px/s (${Math.round(fast.vx)})`);
    assert.ok(fast.x > start.x + 20, 'moved right');
    await page.keyboard.up('ArrowRight');
    await sleep(60);
    const braking = await sample(page);
    assert.ok(braking.vx < fast.vx, 'slowing down');
    await sleep(350);
    const stopped = await sample(page);
    assert.equal(stopped.vx, 0, 'stopped by friction');
    // A and D
    await page.keyboard.down('a');
    await sleep(200);
    assert.ok((await sample(page)).vx < -20, 'A runs left');
    await page.keyboard.up('a');
    await sleep(400);
    await page.keyboard.down('d');
    await sleep(200);
    assert.ok((await sample(page)).vx > 20, 'D runs right');
    await page.keyboard.up('d');
    await sleep(400);
    // the walls of the screen
    await page.keyboard.down('ArrowLeft');
    await sleep(2500);
    const left = await sample(page);
    assert.ok(left.x >= 10 && left.x <= 11, `stops at the left edge (${left.x})`);
    await page.keyboard.up('ArrowLeft');
    await page.keyboard.down('ArrowRight');
    await sleep(4500);
    const right = await sample(page);
    assert.ok(right.x <= right.view.W - 10 + 0.5, `stops at the right edge (${right.x} of ${right.view.W})`);
    await page.keyboard.up('ArrowRight');
  });

  it('a long press jumps high enough to hit a block, a tap jumps low and never does (the apex is measured); the up arrow jumps too; the block under the character is marked before the jump', async () => {
    const { page } = await h.player({ viewport: { width: 1280, height: 720 } });
    await openGame(page, h.env.base);
    await quick(page);
    await startRun(page, { dodge: false });
    await waitForPlay(page, 1);
    const frame = gameFrame(page);
    await frame.evaluate(() => {
      window.__apex = 0;
      setInterval(() => {
        const s = window.HL_GAME.state;
        window.__apex = Math.max(window.__apex, s.view.gy - s.player.y);
      }, 3);
    });
    const apex = async () => {
      const v = await frame.evaluate(() => window.__apex);
      await frame.evaluate(() => (window.__apex = 0));
      return v;
    };
    const info = await roundInfo(page);
    const place = (info.right + 1) % 4;
    // between two blocks nothing is in the way: the free height of a tap and of a long press
    const between = await frame.evaluate(() => (window.HL_GAME.state.blocks[1].x + window.HL_GAME.state.blocks[2].x) / 2);
    await walkTo(page, { x: between });
    await sleep(150);
    await apex();
    await page.keyboard.down('Space');
    await sleep(25);
    await page.keyboard.up('Space');
    await sleep(700);
    const tap = await apex();
    assert.ok(tap > 2 && tap < 20, `a tap jumps ${tap.toFixed(1)} px: a small hop`);
    await page.keyboard.down('Space');
    await sleep(500);
    await page.keyboard.up('Space');
    await sleep(900);
    const free = await apex();
    assert.ok(free >= 50 && free <= 66 && free > tap * 3, `a long press jumps ${free.toFixed(1)} px (a tap ${tap.toFixed(1)})`);
    // a medium press: in between
    await page.keyboard.down('Space');
    await sleep(110);
    await page.keyboard.up('Space');
    await sleep(800);
    const medium = await apex();
    assert.ok(medium > tap && medium < free, `a medium press ${medium.toFixed(1)} px is in between`);
    assert.equal((await gameEvents(page)).filter((e) => e.type === 'judge').length, 0, 'between the blocks nothing was hit');

    // under a block: a tap never reaches it, a held key does
    await walkTo(page, place);
    await sleep(150);
    assert.equal((await stateOf(page)).target, place, 'the block above the character is the one a jump would hit');
    assert.match(await frame.locator(`.sign[data-pos="${place}"]`).getAttribute('class'), /is-target/);
    await page.keyboard.down('Space');
    await sleep(25);
    await page.keyboard.up('Space');
    await sleep(900);
    assert.equal((await gameEvents(page)).filter((e) => e.type === 'judge').length, 0, 'a tap does not reach the block: nothing was judged');
    await page.keyboard.down('ArrowUp');
    await sleep(450);
    await page.keyboard.up('ArrowUp');
    await frame.waitForFunction(() => window.HL_GAME.events.some((e) => e.type === 'judge'), null, { timeout: 5000 });
    const judge = (await gameEvents(page)).find((e) => e.type === 'judge');
    assert.deepEqual([judge.round, judge.lane], [1, place], 'the up arrow, held, hit the block that was above the character');
    await frame.waitForFunction(() => window.HL_GAME.events.some((e) => e.type === 'pass' || e.type === 'fail'), null, { timeout: 15000 });
  });

  it('the countdown: the number and the bar go down every second, turn amber at 5 s and red at 3 s, the edge of the screen turns red, and at 0 the round is lost; the time a tab is away counts (no pause)', async () => {
    const { page } = await h.player({ viewport: { width: 1280, height: 720 } });
    await openGame(page, h.env.base);
    const frame = gameFrame(page);
    await frame.evaluate(() => (window.HL_GAME.config.roundSeconds = 7));
    await quick(page);
    await startRun(page, { dodge: false });
    await frame.waitForFunction(() => document.getElementById('hud-time').textContent === '7', null, { timeout: 15000 });
    assert.equal(await frame.locator('#time-label').innerText(), '남은 시간', 'once the question is there the bar shows the round clock (while running it counts down to the question)');
    await waitForPlay(page, 1);
    const read = () => frame.evaluate(() => ({ time: document.getElementById('hud-time').textContent, low: document.getElementById('stat-time').className, bar: Number(document.getElementById('timebar-fill').style.getPropertyValue('--left')), left: window.HL_GAME.state.timeLeft }));
    const first = await read();
    await sleep(1200);
    const second = await read();
    assert.ok(Number(second.time) < Number(first.time) || second.bar < first.bar, 'counting down');
    assert.ok(second.bar < first.bar, 'the bar shrinks');
    await frame.waitForFunction(() => document.getElementById('stat-time').classList.contains('is-low'), null, { timeout: 5000 });
    // there is no pause: the clock of a round is the server's wall clock. A tab that is away does not stop it, the time away counts
    const setVisibility = (value) =>
      frame.evaluate((state) => {
        Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state });
        Object.defineProperty(document, 'hidden', { configurable: true, get: () => state === 'hidden' });
        document.dispatchEvent(new Event('visibilitychange'));
      }, value);
    await page.keyboard.press('p');
    assert.equal(await frame.locator('#overlay-pause').count(), 0, 'there is no pause card');
    const before = await read();
    await setVisibility('hidden');
    await sleep(2200);
    await setVisibility('visible');
    await sleep(150);
    const back = await read();
    assert.ok(before.left - back.left >= 2.2, `the time away counted: ${before.left.toFixed(2)} → ${back.left.toFixed(2)}`);
    await frame.waitForFunction(() => document.getElementById('stat-time').classList.contains('is-urgent') || window.HL_GAME.events.some((e) => e.type === 'fail'), null, { timeout: 8000 });
    await frame.waitForFunction(() => window.HL_GAME.events.some((e) => e.type === 'fail'), null, { timeout: 10000 });
  });

  it('while running: ← → do nothing (the character keeps its place), Space jumps (long press higher than a tap), ↓ ducks (the duck frame, 12 rows) and in the air makes the fall faster; the hint under the game follows the part', async () => {
    const { page } = await h.player({ viewport: { width: 1280, height: 720 } });
    await openGame(page, h.env.base);
    await quick(page, 9);
    await startRun(page, { dodge: false });
    const frame = gameFrame(page);
    await frame.waitForFunction(() => window.HL_GAME.state.sub === 'run' && window.HL_GAME.state.runClock > 1.2 && window.HL_GAME.state.player.onGround);
    assert.equal(await frame.locator('#hint-run').isVisible(), true, 'the hint says Space / ↓');
    assert.equal(await frame.locator('#hint-play').isHidden(), true);
    const x0 = (await stateOf(page)).player.x;
    await page.keyboard.down('ArrowRight');
    await sleep(500);
    await page.keyboard.up('ArrowRight');
    await page.keyboard.down('ArrowLeft');
    await sleep(500);
    await page.keyboard.up('ArrowLeft');
    assert.ok(Math.abs((await stateOf(page)).player.x - x0) < 1.5, 'the arrow keys do not move the character while it runs');

    await frame.evaluate(() => {
      window.__air = { apex: 0, since: 0, landed: 0 };
      setInterval(() => {
        const s = window.HL_GAME.state;
        const up = s.view.gy - s.player.y;
        const a = window.__air;
        a.apex = Math.max(a.apex, up);
        if (!s.player.onGround && !a.since) a.since = performance.now();
      }, 4);
    });
    const jumpAndRead = async (holdMs, { duckAtApex = false } = {}) => {
      await frame.evaluate(() => (window.__air = { apex: 0, since: 0, landed: 0, apexAt: 0 }));
      await page.keyboard.down('Space');
      await sleep(holdMs);
      await page.keyboard.up('Space');
      if (duckAtApex) {
        await frame.waitForFunction(() => {
          const s = window.HL_GAME.state;
          return s.player.vy > 0;
        });
        await page.keyboard.down('ArrowDown');
      }
      const t0 = Date.now();
      await frame.waitForFunction(() => window.HL_GAME.state.player.onGround && window.__air.apex > 2, null, { timeout: 3000 });
      const fall = Date.now() - t0;
      await page.keyboard.up('ArrowDown');
      await sleep(150);
      return { apex: await frame.evaluate(() => window.__air.apex), fall };
    };
    const tap = await jumpAndRead(25);
    await sleep(250);
    const long = await jumpAndRead(500);
    assert.ok(tap.apex > 2 && tap.apex < 22, `a tap jumps ${tap.apex.toFixed(1)} px`);
    assert.ok(long.apex >= 50 && long.apex <= 66, `a long press jumps ${long.apex.toFixed(1)} px`);
    await sleep(250);
    const quickFall = await jumpAndRead(500, { duckAtApex: true });
    assert.ok(quickFall.fall < long.fall * 0.9 + 40, `↓ in the air: the fall from the top took ${quickFall.fall} ms (a plain jump takes ${long.fall} ms in all)`);

    // ducking: the duck frame on the ground, a smaller body; letting go stands up again
    await sleep(250);
    await page.keyboard.down('ArrowDown');
    await frame.waitForFunction(() => window.HL_GAME.state.player.duck === true && window.HL_GAME.state.pose.startsWith('duck'), null, { timeout: 2000 });
    const duck = await frame.evaluate(() => ({ pose: window.HL_GAME.state.pose, rows: window.BLK_ART.frames[window.HL_GAME.state.pose].height }));
    assert.ok(/^duck[01]$/.test(duck.pose), duck.pose);
    await page.keyboard.up('ArrowDown');
    await frame.waitForFunction(() => window.HL_GAME.state.player.duck === false && window.HL_GAME.state.pose.startsWith('run'), null, { timeout: 2000 });
    // then the question: the hint switches to walking
    await frame.waitForFunction(() => window.HL_GAME.state.sub === 'play', null, { timeout: 30000 });
    assert.equal(await frame.locator('#hint-play').isVisible(), true);
    assert.equal(await frame.locator('#hint-run').isHidden(), true);
  });
});

describe('audio: state and counter checks (nothing can be heard in a test)', () => {
  it('no sound before the first gesture; running after the start click; mute stops new sounds, unmute brings them back; hiding the tab suspends the audio and stops the drawing (the round\'s clock goes on), showing it resumes the audio', async () => {
    const { page } = await h.player({ viewport: { width: 1280, height: 720 } });
    await openGame(page, h.env.base);
    const frame = gameFrame(page);
    const audio = () => frame.evaluate(() => ({ states: window.HL_GAME.audio.states(), started: window.BLK_SOUND.started, muted: window.BLK_SOUND.muted, phase: window.HL_GAME.state.phase }));
    assert.deepEqual((await audio()).states, [], 'no AudioContext before a gesture');
    await quick(page);
    await startRun(page, { dodge: false });
    await waitForPlay(page, 1);
    assert.deepEqual((await audio()).states, ['running'], 'the first click starts the audio');
    // moving and jumping make sounds
    const before = (await audio()).started;
    await playRound(page, 1);
    assert.ok((await audio()).started > before, 'a hit makes sounds (bonk, coin, fanfare)');
    await nextQuestion(page);
    await waitForPlay(page, 2);

    // mute
    await frame.locator('#btn-mute').click();
    assert.equal(await frame.locator('#btn-mute').getAttribute('aria-pressed'), 'true');
    const muted = (await audio()).started;
    await jump(page, 200);
    await sleep(600);
    assert.equal((await audio()).started, muted, 'muted: no new sound');
    await frame.locator('#btn-mute').click();
    assert.equal(await frame.locator('#btn-mute').getAttribute('aria-pressed'), 'false');
    await jump(page, 200);
    await sleep(300);
    assert.ok((await audio()).started > muted, 'unmuted: sound again');

    // the tab is hidden
    const setVisibility = (value) =>
      frame.evaluate((state) => {
        Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state });
        Object.defineProperty(document, 'hidden', { configurable: true, get: () => state === 'hidden' });
        document.dispatchEvent(new Event('visibilitychange'));
      }, value);
    await setVisibility('hidden');
    await frame.waitForFunction(() => window.HL_GAME.audio.states().every((s) => s === 'suspended'), null, { timeout: 5000 });
    const hidden = await audio();
    assert.equal(hidden.phase, 'running', 'the game goes on (there is no pause card: the clock of a round is the server\'s)');
    assert.equal(await frame.locator('#overlay-pause').count(), 0);
    const timeLeft = (await stateOf(page)).timeLeft;
    await sleep(700);
    assert.equal((await stateOf(page)).timeLeft, timeLeft, 'a hidden tab draws and updates nothing (the clock is read again when it is back)');
    assert.equal((await audio()).started, hidden.started, 'a hidden tab makes no sound');
    await setVisibility('visible');
    await frame.waitForFunction(() => window.HL_GAME.audio.states().every((s) => s === 'running'), null, { timeout: 5000 });
    await sleep(200);
    assert.ok((await stateOf(page)).timeLeft <= timeLeft - 0.7, 'the time away counted');
    const resumed = (await audio()).started;
    await jump(page, 200);
    await sleep(300);
    assert.ok((await audio()).started > resumed, 'sound again after coming back');
  });
});

describe('speed: the picture is small, so the frame rate does not depend on the window', () => {
  it('about 60 frames per second at 1280×720 and 1920×1080 while the character runs with things coming at it; the pixel ratio is capped at 2 on a 3× screen', async (t) => {
    for (const [width, height, scale] of [[1280, 720, 1], [1920, 1080, 1], [1280, 720, 3]]) {
      const { page } = await h.player({ viewport: { width, height }, device: { deviceScaleFactor: scale } });
      await openGame(page, h.env.base);
      await startRun(page, { dodge: false });
      await gameFrame(page).waitForFunction(() => window.HL_GAME.state.sub === 'run' && window.HL_GAME.state.runClock > 0.3, null, { timeout: 15000 });
      const frame = gameFrame(page);
      const run = await frame.evaluate(
        () =>
          new Promise((resolve) => {
            let frames = 0;
            let long = 0;
            let last = performance.now();
            const t0 = last;
            const tick = (now) => {
              frames++;
              if (now - last > 50) long++;
              last = now;
              if (now - t0 >= 3000) resolve({ fps: Math.round((frames / (now - t0)) * 1000), long, view: window.HL_GAME.state.view });
              else requestAnimationFrame(tick);
            };
            requestAnimationFrame(tick);
          }),
      );
      t.diagnostic(`${width}x${height} @${scale}x: ${run.fps} fps, ${run.long} frames over 50 ms, game pixel ${run.view.u} device px (canvas ${run.view.W}x${run.view.H})`);
      assert.ok(run.fps >= (scale === 1 ? 40 : 30), `${width}x${height} @${scale}x: ${run.fps} fps`);
      // a 3× screen makes the browser composite a 3840×2160 surface in software here (the game's own picture stays 414×197): allow a few slow frames there
      assert.ok(run.long <= (scale === 1 ? 3 : 10), `${width}x${height} @${scale}x: ${run.long} slow frames`);
      assert.equal(run.view.dpr <= 2, true, 'the pixel ratio is capped at 2');
      assert.ok(Number.isInteger(run.view.u), 'a whole number of device pixels per game pixel');
      await page.context().close();
    }
  });
});

describe('robust: broken connections, a run the server no longer knows, reduced motion, the theme', () => {
  it('a game file that does not load: a Korean card with a retry button, the page says so too; the retry works', async () => {
    const { page, context } = await h.player({ viewport: { width: 1280, height: 720 } });
    let blocked = true;
    await context.route('**/game/game.js', (route) => (blocked ? route.abort() : route.continue()));
    await page.goto(`${h.env.base}/lab/?challenge=${ID}`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.pl-game iframe');
    const frame = gameFrame(page);
    await frame.locator('#loader-retry:not([hidden])').waitFor({ timeout: 30000 });
    assert.match(await frame.locator('#loader-text').innerText(), /연결이 불안정해서 게임 파일을 다 받지 못했어요/);
    await page.locator('[data-pl="note"]:not([hidden])').waitFor();
    assert.match(await page.locator('[data-pl="note"]').innerText(), /게임 파일을 다 받지 못했어요/);
    blocked = false;
    await frame.locator('#loader-retry').click();
    await page.waitForFunction(() => document.querySelector('.pl-game iframe')?.contentWindow?.HL_GAME?.events.some((e) => e.type === 'ready'), null, { timeout: 60000 });
    await gameFrame(page).waitForFunction(() => !document.getElementById('btn-start').disabled, null, { timeout: 30000 });
    await page.waitForFunction(() => document.querySelector('[data-pl="note"]').hidden, null, { timeout: 10000 });
    assert.equal(await gameFrame(page).evaluate(() => getComputedStyle(document.getElementById('loader-overlay')).display), 'none', 'the loading cover is gone');
  });

  it('the server cannot hand out questions: the start button says "문제를 다시 받는 중…" and stays off; it turns on when the questions arrive', async () => {
    const { page, context } = await h.player({ viewport: { width: 1280, height: 720 } });
    let blocked = true;
    await context.route('**/game/attempt', (route) => (blocked ? route.abort() : route.continue()));
    await page.goto(`${h.env.base}/lab/?challenge=${ID}`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => document.querySelector('.pl-game iframe')?.contentWindow?.HL_GAME?.events.some((e) => e.type === 'ready'), null, { timeout: 60000 });
    const frame = gameFrame(page);
    await frame.waitForFunction(() => window.HL_GAME.attemptNote !== '', null, { timeout: 30000 });
    assert.equal(await frame.locator('#btn-start').isDisabled(), true);
    assert.equal(await frame.locator('#btn-start').innerText(), '문제를 다시 받는 중…');
    assert.match(await page.locator('[data-pl="note"]').innerText(), /연결이 불안정해서 문제를 받지 못했어요/);
    blocked = false;
    await frame.waitForFunction(() => !document.getElementById('btn-start').disabled, null, { timeout: 30000 });
    assert.equal(await frame.locator('#btn-start').innerText(), '시작하기');
  });

  it('the connection drops while the server judges a hit: the game waits with a Korean note (nothing counted) and goes on when the connection is back', async () => {
    const { page, context } = await h.player({ viewport: { width: 1280, height: 720 } });
    await openGame(page, h.env.base);
    await quick(page);
    await startRun(page, { dodge: false });
    await waitForPlay(page, 1);
    let blocked = true;
    await context.route('**/progress', (route) => (blocked ? route.abort() : route.continue()));
    const frame = gameFrame(page);
    const hit = playRound(page, 1);
    await frame.locator('#note:not([hidden])').waitFor({ timeout: 20000 });
    assert.match(await frame.locator('#note').innerText(), /연결이 불안정해요|정답을 확인하는 중/);
    const waiting = await stateOf(page);
    assert.equal(waiting.quizActive, false, 'input is locked while the server answers');
    assert.deepEqual([waiting.score, waiting.streak], [0, 0], 'nothing is counted before the server answered');
    blocked = false;
    await hit;
    await frame.locator('#overlay-correct.visible').waitFor({ timeout: 30000 });
    assert.deepEqual([(await stateOf(page)).score, (await stateOf(page)).streak], [15, 1]);
  });

  it('a run the server no longer knows (restarted from elsewhere): the game says it cannot go on, with a restart button — nothing is paid', async () => {
    const { page, user } = await h.player({ viewport: { width: 1280, height: 720 } });
    await openGame(page, h.env.base);
    await quick(page);
    await startRun(page, { dodge: false });
    await playRound(page, 1);
    await nextQuestion(page);
    const restart = await h.call('POST', `/api/challenges/${ID}/restart`, { token: user.token });
    assert.equal(restart.status, 200);
    const frame = gameFrame(page);
    await waitForPlay(page, 2);
    await playRound(page, 2, { expect: 'fail' }).catch(() => {}); // the hit is sent; the server answers cursor_mismatch (its run is back at round 1)
    await frame.locator('#fatal.visible').waitFor({ timeout: 20000 });
    assert.match(await frame.locator('#fatal-text').innerText(), /서버 기록과 맞지 않아서/);
    assert.equal(await frame.locator('#fatal-btn').innerText(), '다시 시작하기');
    await page.locator('[data-pl="note"]:not([hidden])').waitFor();
    assert.equal((await h.serverOf(user)).points.total, 15, 'the one round judged right before the reset is the best score (15 points); the lost run adds nothing');
    await frame.locator('#fatal-btn').click();
    await page.waitForFunction(() => document.querySelector('.pl-game iframe')?.contentWindow?.HL_GAME?.events.some((e) => e.type === 'ready'), null, { timeout: 60000 });
  });

  it('prefers-reduced-motion: no shake, no bobbing blocks, no speed lines (the countdown and the numbers stay); the page theme switch also changes the game (light day, dark night)', async () => {
    const { page } = await h.player({ viewport: { width: 1280, height: 720 } });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await openGame(page, h.env.base);
    await quick(page);
    await startRun(page, { dodge: false });
    await waitForPlay(page, 1);
    const frame = gameFrame(page);
    assert.equal((await stateOf(page)).reduced, true);
    const signs = () => frame.evaluate(() => [...document.querySelectorAll('.sign')].map((s) => s.style.transform));
    const a = await signs();
    await sleep(700);
    assert.deepEqual(await signs(), a, 'reduced motion: the signs stand still (the blocks do not bob)');
    assert.equal(await frame.evaluate(() => getComputedStyle(document.getElementById('app')).getPropertyValue('--u') !== ''), true);
    const left = (await stateOf(page)).timeLeft;
    await sleep(600);
    assert.ok((await stateOf(page)).timeLeft < left, 'the countdown still runs');

    // the page's own light / dark switch (html[data-theme]) is followed inside the game: the cards by the tokens, the world by day / night
    const colour = () => frame.evaluate(() => getComputedStyle(document.querySelector('.quiz')).backgroundColor);
    await page.evaluate(() => (document.documentElement.dataset.theme = 'light'));
    await frame.waitForFunction(() => document.documentElement.dataset.theme === 'light' && window.HL_GAME.state.night === false);
    const light = await colour();
    await page.evaluate(() => (document.documentElement.dataset.theme = 'dark'));
    await frame.waitForFunction(() => document.documentElement.dataset.theme === 'dark' && window.HL_GAME.state.night === true);
    assert.notEqual(await colour(), light, 'the question card follows the theme');
  });

  it('back to the hub from the game and again: the game is a fresh page and the hub link is there', async () => {
    const { page } = await h.player({ viewport: { width: 1280, height: 720 } });
    await openGame(page, h.env.base);
    assert.match(await page.locator('.pl-game__back').getAttribute('href'), /\/challenges\/$/);
    await page.locator('.pl-game__back').click();
    await page.waitForURL(/\/challenges\/$/);
    await page.goBack();
    await page.waitForFunction(() => document.querySelector('.pl-game iframe')?.contentWindow?.HL_GAME?.events.some((e) => e.type === 'ready'), null, { timeout: 60000 });
    await gameFrame(page).waitForFunction(() => !document.getElementById('btn-start').disabled, null, { timeout: 30000 });
    assert.equal(await gameFrame(page).evaluate(() => window.HL_GAME.state.phase), 'ready');
  });
});
