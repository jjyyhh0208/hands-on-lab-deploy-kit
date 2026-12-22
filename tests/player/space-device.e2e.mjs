/*
 * The REAL arcade fighter quiz at desktop window sizes, in the real challenge player against the real API handlers (the setup of space-real.e2e.mjs). It is a PC game:
 * keyboard and mouse, no touch.
 *   1. layout — title / battle / paused (in the fight) / question / question with the "cannot pause" note / explanation / wrong answer / victory at 1024x600 … 1920x1080, light and dark: the 3:4 screen is as big as the window allows,
 *               in the middle, a whole-number enlargement of 240x320, and nothing is cut off, outside the screen, overlapping, covered or too small (tests/player/space-audit.mjs)
 *   2. audio  — AudioContext state after the first gesture, mute, hide/show of the tab (state and event checks: nothing can be heard in a test)
 *   3. speed  — frame rate and cost at 1440x900 and 1920x1080 (numbers in the test output), the quality stepping down by itself on a very slow machine
 *   4. robust — no 2D canvas, game files that fail to load, no questions from the server, a lost connection while the server judges, a run the server no longer knows,
 *               prefers-reduced-motion, the theme switch of the page, back to the hub
 * Run on its own: `node --test tests/player/space-device.e2e.mjs`. HL_SIZES="1280x720,1920x1080" limits the sizes, HL_SHOTS=<dir> saves screenshots.
 * The server's 3 s-per-round floor is switched off here (CHALLENGE_MIN_SECONDS_PER_ACTION=0): these tests are about the screen, space-real.e2e.mjs checks the floor.
 */
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { assert } from './helpers.mjs';
import { auditPageLayout } from './game-audit.mjs';
import { auditArcadeLayout } from './space-audit.mjs';
import { ID, KEY, NAMES, gameFrame, gameState, openGame, playRound, seedBest, sleep, startRun, startSpaceEnv, tune, waitForQuiz } from './space-harness.mjs';

const SHOTS = process.env.HL_SHOTS;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const ALL_SIZES = [
  [1024, 600],
  [1100, 760],
  [1280, 720],
  [1366, 768],
  [1440, 900],
  [1920, 1080],
];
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
  // around the game: the top bar chips ("최대 150점 · 최고 N점", "내 포인트"), the bar above the game, the note and the strip are not cut off or overlapping (the shared audit of challenge 12)
  issues.push(...(await page.evaluate(auditPageLayout)).map((issue) => `page: ${issue}`));
  const outer = await page.evaluate(() => {
    const box = document.querySelector('[data-pl="stage"]').getBoundingClientRect();
    return { top: Math.round(box.top), bottom: Math.round(box.bottom), bar: Math.round(document.querySelector('.hl-topbar')?.getBoundingClientRect().bottom ?? 0), vh: innerHeight, wide: document.documentElement.scrollWidth - document.documentElement.clientWidth };
  });
  // after a run the points strip sits above the game (the page scrolls to it): only before and during a run the game area must be fully on screen
  if (state !== 'victory' && (outer.top < outer.bar - 1 || outer.bottom > outer.vh + 1)) issues.push(`the game area is not fully on screen (${outer.top}..${outer.bottom}; the top bar ends at ${outer.bar}; the window is ${outer.vh} high)`);
  if (outer.wide > 0) issues.push(`the page is ${outer.wide}px wider than the window`);
  if (SHOTS) await page.screenshot({ path: join(SHOTS, `${size.join('x')}-${scheme}-${state}.png`) });
  return issues.map((issue) => `[${state} @${size.join('x')} ${scheme}] ${issue}`);
}

describe('layout of every screen of the game', () => {
  for (const scheme of SCHEMES) {
    it(`${SIZES.map((s) => s.join('x')).join(' ')} in the ${scheme} theme: the screen is big, in the middle and crisp; nothing is cut off, outside the window, overlapping, covered or too small (a learner with a partial best score: "최고 점수 30점" in the header, "내 최고 2문제" in the game)`, async () => {
      const problems = [];
      for (const size of SIZES) {
        const [width, height] = size;
        // a new learner per size: the run of the previous size would otherwise raise the best score
        const user = h.mint();
        await seedBest(h, user, 2);
        const { page } = await h.player({ viewport: { width, height }, scheme, user });
        await openGame(page, h.env.base);
        const frame = gameFrame(page);

        // the numbers in the texts are this game's own (10 questions of the bank, 12 seconds), and the page told the game the best attempt the server knows
        assert.deepEqual(await frame.evaluate(() => [...document.querySelectorAll('[data-rounds]')].map((el) => el.textContent)), ['10', '10', '10'], `@${size.join('x')}`);
        assert.deepEqual(await frame.evaluate(() => [...document.querySelectorAll('[data-bank]')].map((el) => el.textContent)), [String(KEY.questions.length)], `@${size.join('x')}`);
        assert.deepEqual(await frame.evaluate(() => [...document.querySelectorAll('[data-seconds]')].map((el) => el.textContent)), ['12'], `@${size.join('x')}`);
        assert.equal(await frame.evaluate(() => window.HL_GAME.hostBest), 2, `@${size.join('x')}: the server's best from the first attempt message`);
        assert.match(await page.locator('[data-pl="best"]').innerText(), /최고 점수 30점/);

        problems.push(...(await audit(page, 'title', size, scheme)));

        await startRun(page, { battle: 600, invincible: true });
        await frame.evaluate(() => (window.HL_GAME.config.packArmSeconds = 1000)); // nothing is eaten while the screens are looked at
        problems.push(...(await audit(page, 'battle', size, scheme)));

        // the pause card (the fight between two questions can be stopped)
        await page.keyboard.press('p');
        await frame.locator('#overlay-pause.visible').waitFor();
        problems.push(...(await audit(page, 'pause', size, scheme)));
        await frame.locator('#btn-resume').click();
        await frame.waitForFunction(() => window.HL_GAME.state.phase === 'battle' && !window.HL_GAME.state.paused);

        // the question: packs just under it, and again when they have come further down
        await tune(page, { battle: 0.3 });
        await waitForQuiz(page, 1);
        assert.equal(await frame.evaluate(() => document.getElementById('quiz-streak').textContent), '지금 0문제 연속 정답 · 내 최고 2문제', `@${size.join('x')}`);
        await sleep(1500);
        problems.push(...(await audit(page, 'quiz', size, scheme)));
        await sleep(3500);
        problems.push(...(await audit(page, 'quiz-lower', size, scheme)));

        // a question cannot be stopped: the keys and the buttons do nothing but say so (the note is checked for the layout too)
        assert.deepEqual(await frame.evaluate(() => [document.getElementById('btn-pause').disabled, document.getElementById('btn-help').disabled]), [true, true], `@${size.join('x')}: no pause and no meanings card while a question is up`);
        await page.keyboard.press('p');
        await frame.locator('#note:not([hidden])').waitFor();
        assert.match(await frame.locator('#note').innerText(), /문제가 나온 동안에는 멈출 수 없어요/);
        problems.push(...(await audit(page, 'quiz-note', size, scheme)));
        assert.equal(await frame.locator('#overlay-pause.visible').count(), 0, `@${size.join('x')}: no pause card in a question`);
        // the time runs out: the card for "시간이 지났어요" with the answer and the explanation of the server
        await frame.evaluate(() => (window.HL_GAME.state.timeLeft = 0.05));
        await frame.locator('#overlay-gameover.visible').waitFor({ timeout: 15000 });
        await frame.waitForFunction(() => !document.getElementById('gameover-answer-box').hidden && document.getElementById('gameover-explain').textContent.length > 20);
        assert.equal(await frame.locator('#gameover-title').innerText(), '시간이 지났어요');
        problems.push(...(await audit(page, 'timeout', size, scheme)));

        // a right pack (a fresh attempt): the explanation in the panel over the next battle
        const retry = async (starts) => {
          await frame.waitForFunction(() => !document.getElementById('btn-retry').disabled);
          await frame.locator('#btn-retry').click();
          await frame.waitForFunction((n) => window.HL_GAME.state.phase === 'battle' && window.HL_GAME.events.filter((e) => e.type === 'start').length === n, starts);
          await tune(page, { fast: true, invincible: true });
          await frame.evaluate(() => (window.HL_GAME.config.packArmSeconds = 1));
        };
        await retry(2);
        await playRound(page, 1, { teleport: true });
        await frame.waitForFunction(() => window.HL_GAME.state.phase === 'battle' && document.getElementById('quiz-card').dataset.mode === 'explain');
        await frame.evaluate(() => (window.HL_GAME.state.battleLeft = 600));
        problems.push(...(await audit(page, 'explain', size, scheme)));
        await tune(page, { battle: 0.3 });

        // a wrong pack: the card that names the right choice, explains it and says why the eaten one is not right (the longest card)
        await playRound(page, 2, { wrong: true, teleport: true });
        await frame.locator('#overlay-gameover.visible').waitFor({ timeout: 15000 });
        await frame.waitForFunction(() => !document.getElementById('gameover-answer-box').hidden && document.getElementById('gameover-explain').textContent.length > 20);
        assert.equal(await frame.locator('#gameover-title').innerText(), '아쉬워요, 오답이에요');
        problems.push(...(await audit(page, 'gameover', size, scheme)));

        // a whole run: the victory card with the review of ten questions (two sizes per theme: it takes a while)
        if (size === SIZES[0] || size === SIZES.at(-1)) {
          await retry(3);
          for (let round = 1; round <= 10; round++) await playRound(page, round, { teleport: true });
          await frame.locator('#overlay-victory.visible').waitFor({ timeout: 15000 });
          problems.push(...(await audit(page, 'victory', size, scheme)));
        }
        assert.deepEqual(page.errors, [], `@${size.join('x')}`);
        await page.context().close();
      }
      assert.deepEqual(problems, []);
    });
  }

  it('a window that is resized: the screen follows (still 3:4, in the middle, whole-number canvas) and the game goes on', async () => {
    const { page } = await h.player({ viewport: { width: 1440, height: 900 } });
    await openGame(page, h.env.base);
    await startRun(page, { battle: 600, invincible: true });
    const frame = gameFrame(page);
    const heights = [];
    for (const [width, height] of [[1440, 900], [1100, 680], [1920, 1080], [1280, 720]]) {
      await page.setViewportSize({ width, height });
      await sleep(400);
      assert.deepEqual(await frame.evaluate(auditArcadeLayout), [], `${width}x${height}`);
      heights.push((await frame.locator('#arcade').boundingBox()).height);
    }
    assert.ok(heights[2] > heights[1], `a bigger window gives a bigger screen (${heights.map(Math.round).join(', ')})`);
    assert.equal((await gameState(page)).phase, 'battle');
  });
});

/* ───────── audio ───────── */
describe('audio: state and event checks (nothing can be heard in a test)', () => {
  it('no sound before the first gesture; running after the start click; mute stops new sounds, unmute brings them back; hiding the tab pauses the fight and suspends the audio, a question goes on, showing the tab resumes the audio', async () => {
    const { page } = await h.player({ viewport: { width: 1280, height: 720 } });
    await openGame(page, h.env.base);
    const frame = gameFrame(page);
    const audio = () => frame.evaluate(() => ({ states: window.HL_GAME.audio.states(), oscillators: window.HL_GAME.audio.oscillators, phase: window.HL_GAME.state.phase, paused: window.HL_GAME.state.paused }));
    assert.deepEqual(await audio(), { states: [], oscillators: 0, phase: 'title', paused: false }, 'nothing before the first click or key');

    await startRun(page, { fast: true, invincible: true });
    const started = await audio();
    assert.deepEqual(started.states, ['running'], 'the audio context runs after the start click');
    await playRound(page, 1);
    const eaten = await audio();
    assert.ok(eaten.oscillators >= started.oscillators + 4, `eating a pack and the heal make sounds (${started.oscillators} → ${eaten.oscillators})`);

    // mute: the button shows it, and no new sound starts — not even the missiles' ticks
    await frame.locator('#btn-mute').click();
    assert.equal(await frame.locator('#btn-mute').getAttribute('aria-pressed'), 'true');
    assert.equal(await frame.locator('#btn-mute').getAttribute('aria-label'), '소리 켜기');
    const muted = await audio();
    await frame.evaluate(() => (window.HL_GAME.config.battleSeconds = 600)); // the fight after the next question lasts: the tab test below needs a fight (a question cannot be paused)
    await playRound(page, 2);
    await sleep(800);
    assert.equal((await audio()).oscillators, muted.oscillators, 'a muted game starts no new sound');
    await frame.locator('#btn-mute').click();
    assert.equal(await frame.locator('#btn-mute').getAttribute('aria-pressed'), 'false');
    const unmuted = await audio();
    await frame.evaluate(() => (window.HL_GAME.config.packArmSeconds = 1000)); // nothing is eaten by accident from here on
    await sleep(800); // the missiles tick again
    assert.ok((await audio()).oscillators > unmuted.oscillators, 'unmuted: the sounds are back');

    // tab hidden (the visibility event the browser sends when the tab goes to the background): the game pauses, the audio context suspends
    const setVisibility = (state) =>
      frame.evaluate((value) => {
        Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => value });
        Object.defineProperty(document, 'hidden', { configurable: true, get: () => value === 'hidden' });
        document.dispatchEvent(new Event('visibilitychange'));
      }, state);
    await setVisibility('hidden');
    await frame.waitForFunction(() => window.HL_GAME.audio.states().every((s) => s === 'suspended'), null, { timeout: 5000 });
    const hidden = await audio();
    assert.equal(hidden.paused, true, 'the game was paused');
    await frame.locator('#overlay-pause.visible').waitFor();
    await sleep(500);
    assert.equal((await audio()).oscillators, hidden.oscillators, 'a hidden tab makes no sound');
    await setVisibility('visible');
    await frame.waitForFunction(() => window.HL_GAME.audio.states().every((s) => s === 'running'), null, { timeout: 5000 });
    // the player comes back to the pause card and continues with its button
    await frame.locator('#btn-resume').click();
    await frame.waitForFunction(() => !window.HL_GAME.state.paused);
    await sleep(600);
    assert.ok((await audio()).oscillators > hidden.oscillators, 'sound again after coming back');

    // in a question the tab going away pauses nothing (the time is the server's): the audio still suspends and comes back
    await frame.evaluate(() => window.HL_GAME.test.skipBattle());
    await frame.waitForFunction(() => window.HL_GAME.state.phase === 'quiz' && window.HL_GAME.state.quizActive);
    const timeBefore = await frame.evaluate(() => window.HL_GAME.state.timeLeft);
    await setVisibility('hidden');
    await frame.waitForFunction(() => window.HL_GAME.audio.states().every((s) => s === 'suspended'), null, { timeout: 5000 });
    const inQuiz = await audio();
    assert.deepEqual([inQuiz.phase, inQuiz.paused], ['quiz', false], 'a question goes on in a hidden tab');
    assert.equal(await frame.locator('#overlay-pause.visible').count(), 0, 'and no pause card appears');
    await sleep(700);
    await setVisibility('visible');
    await frame.waitForFunction(() => window.HL_GAME.audio.states().every((s) => s === 'running'), null, { timeout: 5000 });
    assert.ok((await frame.evaluate(() => window.HL_GAME.state.timeLeft)) < timeBefore - 0.6, 'the time of the question kept running while the tab was hidden');
  });
});

/* ───────── speed ───────── */
describe('speed: a 2D canvas needs no GPU', () => {
  it('frame rate and cost at 1440x900 and 1920x1080 (numbers are in the test output); the screen is drawn on a canvas that is a whole-number enlargement; quality steps down by itself only when frames are slow', async (t) => {
    for (const [width, height] of [[1440, 900], [1920, 1080]]) {
      const { page } = await h.player({ viewport: { width, height } });
      await openGame(page, h.env.base);
      await startRun(page, { battle: 600, invincible: true });
      const frame = gameFrame(page);
      await sleep(1500);
      const fps = await frame.evaluate(
        () =>
          new Promise((resolve) => {
            let frames = 0;
            const t0 = performance.now();
            const tick = () => {
              frames++;
              const elapsed = performance.now() - t0;
              if (elapsed >= 3000) resolve(Math.round((frames / elapsed) * 1000));
              else requestAnimationFrame(tick);
            };
            requestAnimationFrame(tick);
          }),
      );
      const perf = await frame.evaluate(() => window.HL_GAME.perf());
      t.diagnostic(`${width}x${height}: ${fps} fps (the game's own average ${perf.fps}), quality ${perf.quality}, the screen ${perf.cssWidth} px wide, ${perf.scale} device pixels per game pixel, ${perf.bullets} missiles, ${perf.particles} sparks`);
      assert.ok(fps >= 30, `${width}x${height}: ${fps} fps`);
      assert.equal(perf.quality, 0, 'a normal machine keeps the full quality');
      await page.context().close();
    }
  });

  it('a very slow machine (CPU slowed 20x, a 2x screen): the canvas is capped, the quality steps down by itself, the game keeps working', async (t) => {
    const { page, context } = await h.player({ viewport: { width: 1440, height: 900 }, device: { deviceScaleFactor: 2 } });
    await openGame(page, h.env.base);
    await startRun(page, { fast: true, invincible: true });
    const frame = gameFrame(page);
    const first = await frame.evaluate(() => window.HL_GAME.perf());
    assert.ok(first.scale <= 4, `${first.scale} device pixels per game pixel`);
    const cdp = await context.newCDPSession(page);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 20 });
    await frame.waitForFunction(() => window.HL_GAME.perf().quality >= 1, null, { timeout: 90000, polling: 1000 });
    const after = await frame.evaluate(() => window.HL_GAME.perf());
    t.diagnostic(`slow machine: quality ${first.quality} → ${after.quality}, ${first.scale} → ${after.scale} device pixels per game pixel, ${after.fps} fps`);
    assert.ok(after.scale <= 2 && after.scale <= first.scale, 'a cheaper step has a smaller canvas');
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
    await playRound(page, 1);
    assert.equal((await gameState(page)).cleared, 1);
  });
});

/* ───────── robust ───────── */
describe('robust: no canvas, broken connections, a run the server no longer knows, reduced motion, the theme', () => {
  it('a browser without a 2D canvas: a clear Korean card (no restart button), the page note, the hub link still works, no question is asked and nothing is judged (only the page\'s sign-in-less warm-up reaches the server)', async () => {
    const requests = [];
    const { page, user } = await h.player({
      viewport: { width: 1280, height: 720 },
      routes: async (context) => {
        await context.addInitScript(() => {
          const original = HTMLCanvasElement.prototype.getContext;
          HTMLCanvasElement.prototype.getContext = function (type, ...rest) {
            return /2d/i.test(String(type)) && location.pathname.includes('/game/') ? null : original.call(this, type, ...rest);
          };
        });
      },
    });
    page.on('request', (request) => /\/game\/attempt|\/progress/.test(request.url()) && requests.push({ url: request.url(), auth: request.headers().authorization ?? '', body: request.postData() ?? '' }));
    await page.goto(`${h.env.base}/lab/?challenge=${ID}`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.pl-game iframe');
    const frame = gameFrame(page);
    await frame.locator('#fatal.visible').waitFor({ timeout: 30000 });
    assert.match(await frame.locator('#fatal-title').innerText(), /이 브라우저에서는 게임을 켤 수 없어요/);
    assert.match(await frame.locator('#fatal-text').innerText(), /Chrome · Edge · Firefox · Safari 최신 버전/);
    assert.equal(await frame.locator('#fatal-btn').isVisible(), false, 'reloading cannot help: no restart button');
    assert.match(await frame.locator('#loader-text').innerText(), /캔버스/);
    assert.match(await page.locator('.pl-game__back').getAttribute('href'), /\/challenges\/$/);
    assert.equal(await frame.evaluate(() => window.HL_GAME.events.some((e) => e.type === 'ready')), false, 'the game never says ready: the page asks for no questions');
    assert.equal(requests.filter((request) => request.url.includes('/game/attempt')).length, 0, 'no question order is asked for');
    // the page warms the judge endpoint while the game loads (a sign-in-less request the server refuses at once and counts as nothing): that is all that may go out
    for (const request of requests) assert.ok(request.url.endsWith('/progress') && !request.auth.includes(user.token), `only the warm-up: ${request.url}`);
    assert.equal((await h.serverOf(user)).row?.state?.doneActions ?? 0, 0);
  });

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

  it('the server cannot hand out questions: the start button says "문제를 불러오는 중…" and stays off; it turns on when the questions arrive', async () => {
    const { page, context } = await h.player({ viewport: { width: 1280, height: 720 } });
    let blocked = true;
    await context.route('**/game/attempt', (route) => (blocked ? route.abort() : route.continue()));
    await page.goto(`${h.env.base}/lab/?challenge=${ID}`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => document.querySelector('.pl-game iframe')?.contentWindow?.HL_GAME?.events.some((e) => e.type === 'ready'), null, { timeout: 60000 });
    const frame = gameFrame(page);
    await frame.waitForFunction(() => window.HL_GAME.attemptNote !== '', null, { timeout: 30000 });
    assert.equal(await frame.locator('#btn-start').isDisabled(), true);
    assert.equal(await frame.locator('#btn-start').innerText(), '문제를 불러오는 중…');
    assert.match(await page.locator('[data-pl="note"]').innerText(), /연결이 불안정해서 문제를 받지 못했어요/);
    blocked = false;
    await frame.waitForFunction(() => !document.getElementById('btn-start').disabled, null, { timeout: 30000 });
    assert.equal(await frame.locator('#btn-start').innerText(), '시작하기');
  });

  it('the connection drops while the server judges a heal pack: the game waits with a Korean note and goes on when the connection is back', async () => {
    const { page, context } = await h.player({ viewport: { width: 1280, height: 720 } });
    await openGame(page, h.env.base);
    await startRun(page, { fast: true, invincible: true });
    let blocked = true;
    await context.route('**/progress', (route) => (blocked ? route.abort() : route.continue()));
    const frame = gameFrame(page);
    const eat = playRound(page, 1);
    await frame.locator('#note:not([hidden])').waitFor({ timeout: 15000 });
    assert.match(await frame.locator('#note').innerText(), /연결이 불안정해요|정답을 확인하는 중/);
    assert.equal(await frame.evaluate(() => window.HL_GAME.locked), true, 'input is locked while the server answers');
    blocked = false;
    await eat;
    assert.equal(await frame.evaluate(() => window.HL_GAME.locked), false);
    assert.equal((await gameState(page)).cleared, 1);
  });

  it('a run the server no longer knows (restarted from elsewhere): the game says it cannot go on, with a restart button — nothing is paid', async () => {
    const { page, user } = await h.player({ viewport: { width: 1280, height: 720 } });
    await openGame(page, h.env.base);
    await startRun(page, { fast: true, invincible: true });
    await playRound(page, 1);
    const restart = await h.call('POST', `/api/challenges/${ID}/restart`, { token: user.token });
    assert.equal(restart.status, 200);
    const frame = gameFrame(page);
    await playRound(page, 2).catch(() => {}); // the touch is sent; the server answers cursor_mismatch (its run is back at round 1)
    await frame.locator('#fatal.visible').waitFor({ timeout: 20000 });
    assert.match(await frame.locator('#fatal-text').innerText(), /서버 기록과 맞지 않아서/);
    assert.equal(await frame.locator('#fatal-btn').innerText(), '다시 시작하기');
    await page.locator('[data-pl="note"]:not([hidden])').waitFor();
    assert.equal((await h.serverOf(user)).points.total, 15, 'the one round judged right before the reset is the best score (15 points); the lost run adds nothing');
    await frame.locator('#fatal-btn').click();
    await page.waitForFunction(() => document.querySelector('.pl-game iframe')?.contentWindow?.HL_GAME?.events.some((e) => e.type === 'ready'), null, { timeout: 60000 });
  });

  it('prefers-reduced-motion: the sea scrolls slowly and the screen does not shake or flash; without it the sea scrolls fast. The page theme switch also changes the cards (light and dark)', async () => {
    const { page } = await h.player({ viewport: { width: 1280, height: 720 } });
    const scrollPerSecond = async () => {
      const frame = gameFrame(page);
      const a = await frame.evaluate(() => window.HL_GAME.test.world().scroll);
      await sleep(1000);
      const b = await frame.evaluate(() => window.HL_GAME.test.world().scroll);
      return (((b - a) % 640) + 640) % 640;
    };
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await openGame(page, h.env.base);
    await startRun(page, { battle: 600, invincible: true });
    const calm = await scrollPerSecond();
    // an explosion near the fighter: no shake
    await gameFrame(page).evaluate(() => {
      const p = window.HL_GAME.state.plane;
      window.HL_GAME.test.spawn('meteor', p.x, p.y);
    });
    await sleep(120);
    assert.equal(await gameFrame(page).evaluate(() => window.HL_GAME.test.world().shake), 0, 'reduced motion: no screen shake');
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await gameFrame(page).waitForFunction(() => !window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    await sleep(300);
    const lively = await scrollPerSecond();
    assert.ok(calm > 6 && calm < 30, `reduced motion: the sea still scrolls, slowly (${calm.toFixed(0)} px/s)`);
    assert.ok(lively > 25 && lively > calm * 1.6, `normal motion: the sea scrolls clearly faster (${lively.toFixed(0)} px/s against ${calm.toFixed(0)} px/s)`);

    // the page's own light / dark switch (html[data-theme]) is followed inside the game: the cards change
    const frame = gameFrame(page);
    await page.keyboard.press('p');
    await frame.locator('#overlay-pause.visible').waitFor();
    const colour = () => frame.evaluate(() => getComputedStyle(document.querySelector('#overlay-pause .modal')).backgroundColor);
    await page.evaluate(() => (document.documentElement.dataset.theme = 'light'));
    await frame.waitForFunction(() => document.documentElement.dataset.theme === 'light');
    const light = await colour();
    await page.evaluate(() => (document.documentElement.dataset.theme = 'dark'));
    await frame.waitForFunction(() => document.documentElement.dataset.theme === 'dark');
    assert.notEqual(await colour(), light, 'the cards follow the theme');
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
    assert.equal(await gameFrame(page).evaluate(() => window.HL_GAME.state.phase), 'title');
    assert.deepEqual(NAMES.length, 5);
  });
});
