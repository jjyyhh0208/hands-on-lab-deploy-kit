/*
 * The REAL game on phones, tablets and desktops, in the real challenge player against the real API handlers (the same setup as game-real.e2e.mjs):
 *   1. layout  — title / running quiz / pause / train crash / victory screens at 320…1440 px wide, portrait and landscape, light and dark:
 *                nothing cut off, outside the screen, overlapping or covered (tests/player/game-audit.mjs)
 *   2. touch   — swipes with real touch events (CDP): lane left/right and jump work, the page does not scroll or bounce, in the iframe and around it
 *   3. audio   — AudioContext state after the first gesture, mute, hide/show of the tab (state and event checks: nothing can be heard in a test)
 *   4. robust  — reload in the middle, loading progress, a failed download, no WebGL, back to the hub
 * Needs a GPU like game-real.e2e.mjs (`npm run test:game`). HL_SIZES="360x740,844x390" limits the sizes, HL_SHOTS=<dir> saves screenshots.
 */
import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { assert } from './helpers.mjs';
import { auditGameLayout, auditPageLayout } from './game-audit.mjs';
import { ID, KEY, ROUNDS, answerOf, gameFrame, openGame, playRound, seedBest, startGameEnv } from './game-harness.mjs';

const questionTexts = [...readFileSync(new URL('../../labs/ch-copilot-quiz-surfer/game/questions.js', import.meta.url), 'utf8').matchAll(/"question": "([^"]+)"/g)].map((m) => m[1]);
const LONGEST_QUESTION = questionTexts.reduce((a, b) => (b.length > a.length ? b : a));
const LONGEST_EXPLANATION = KEY.questions.reduce((a, b) => (b.explanation.length > a.length ? b.explanation : a), '');

const SHOTS = process.env.HL_SHOTS;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const ALL_SIZES = [
  [320, 640],
  [360, 740],
  [390, 844],
  [412, 915],
  [768, 1024],
  [1440, 900],
  [844, 390], // phone held sideways
  [667, 375],
  [568, 320], // the smallest phone held sideways
];
const SIZES = process.env.HL_SIZES ? process.env.HL_SIZES.split(',').map((s) => s.split('x').map(Number)) : ALL_SIZES;
const SCHEMES = process.env.HL_SCHEMES ? process.env.HL_SCHEMES.split(',') : ['light', 'dark'];

let h;
before(async () => {
  h = await startGameEnv();
});
after(async () => h?.close());

const touchOf = (width) => width < 800;
const tapOrClick = (page, locator, touch) => (touch ? locator.tap() : locator.click());

async function audit(page, state, size, scheme) {
  const frame = gameFrame(page);
  await page.waitForTimeout(450); // the card / panel animations
  const issues = await frame.evaluate(auditGameLayout);
  // around the game: the top bar chips, the bar above the game, the note and the strip are not cut off or overlapping (the same audit as the stub tests)
  issues.push(...(await page.evaluate(auditPageLayout)).map((issue) => `page: ${issue}`));
  const outer = await page.evaluate(() => {
    const box = document.querySelector('[data-pl="stage"]').getBoundingClientRect();
    return { top: Math.round(box.top), bottom: Math.round(box.bottom), bar: Math.round(document.querySelector('.hl-topbar')?.getBoundingClientRect().bottom ?? 0), vh: innerHeight, wide: document.documentElement.scrollWidth - document.documentElement.clientWidth };
  });
  // after a run the points strip sits above the game (the page scrolls to it): only before and during a run the game area must be fully on screen
  if (state !== 'victory' && (outer.top < outer.bar - 1 || outer.bottom > outer.vh + 1)) issues.push(`the game area is not fully on screen (${outer.top}..${outer.bottom}; the top bar ends at ${outer.bar}; the screen is ${outer.vh} high)`);
  if (outer.wide > 0) issues.push(`the page is ${outer.wide}px wider than the screen`);
  if (SHOTS) await page.screenshot({ path: join(SHOTS, `${size.join('x')}-${scheme}-${state}.png`) });
  return issues.map((issue) => `[${state} @${size.join('x')} ${scheme}] ${issue}`);
}

describe('layout of every screen of the game', () => {
  for (const scheme of SCHEMES) {
    it(`${SIZES.map((s) => s.join('x')).join(' ')} in the ${scheme} theme: nothing is cut off, outside the screen, overlapping or covered (a learner with a partial best score: "내 최고 2 / 15문제" on the start screen, "최고 20점" in the header)`, async () => {
      const problems = [];
      const user = h.mint();
      await seedBest(h, user, 2);
      for (const size of SIZES) {
        const [width, height] = size;
        const touch = touchOf(width);
        const { page } = await h.player({ viewport: { width, height }, scheme, touch, user });
        await openGame(page, h.env.base);
        const frame = gameFrame(page);

        // the start screen tells the number of questions of THIS game (the HTML of the original says 10) and the best attempt the server knows
        assert.match(await frame.locator('#overlay-start .subtitle').innerText(), new RegExp(`${ROUNDS}문제 돌파`), `@${size.join('x')}`);
        assert.equal(await frame.evaluate(() => document.getElementById('hud-stage').textContent.trim()), `0 / ${ROUNDS}`, `@${size.join('x')}`);
        assert.equal(await frame.locator('#overlay-start .hl-mybest').innerText(), `내 최고 2 / ${ROUNDS}문제`, `@${size.join('x')}`);
        assert.equal(await frame.evaluate(() => window.HL_GAME.bestRounds), 2);
        problems.push(...(await audit(page, 'title', size, scheme)));

        await tapOrClick(page, frame.locator('#btn-start'), touch);
        await frame.waitForFunction(() => window.HL_GAME.state.phase === 'running' && window.HL_GAME.state.quizActive, null, { timeout: 60000 });
        // the longest question of the game, as the last of 15 ("QUIZ 15 / 15", 15 progress dots): the card must hold it at every width
        await frame.evaluate((text) => {
          const list = window.HL_GAME.state.quizList;
          document.getElementById('quiz-question').textContent = text;
          document.getElementById('quiz-tag').textContent = `QUIZ ${list.length} / ${list.length}`;
        }, LONGEST_QUESTION);
        problems.push(...(await audit(page, 'quiz', size, scheme)));

        await page.keyboard.press('p');
        await frame.locator('#overlay-pause.visible').waitFor();
        problems.push(...(await audit(page, 'pause', size, scheme)));
        await tapOrClick(page, frame.locator('#btn-resume'), touch);
        await frame.waitForFunction(() => window.HL_GAME.state.phase === 'running');

        // the wrong track: the server judges, the train hits, the card shows the answer and the explanation
        const lane = await frame.evaluate(() => {
          const s = window.HL_GAME.state;
          return { qid: s.quizList[s.quizIndex].qid, lane: s.lane };
        });
        await page.keyboard.press(String(((answerOf(lane.qid) + 1) % 4) + 1));
        await frame.locator('#overlay-gameover.visible').waitFor({ timeout: 30000 });
        // the crash card with the longest question and the longest explanation of the key, as the last round
        await frame.evaluate(([question, explanation, total]) => {
          document.getElementById('crash-q').textContent = `Q${total}. ${question}`;
          document.getElementById('crash-explain').textContent = explanation;
          document.getElementById('go-cleared').textContent = `${total - 1} / ${total}`;
        }, [LONGEST_QUESTION, LONGEST_EXPLANATION, ROUNDS]);
        problems.push(...(await audit(page, 'gameover', size, scheme)));

        // the victory screen: the game's own end-of-run path, with the answers of a finished run in place
        await tapOrClick(page, frame.locator('#btn-retry'), touch);
        await frame.waitForFunction(() => window.HL_GAME.state.phase === 'running');
        await frame.evaluate(() => {
          const s = window.HL_GAME.state;
          const total = s.quizList.length;
          s.quizList.forEach((q, i) => {
            q.answer = i % 4;
          });
          Object.assign(s, { clearedCount: total, correctCount: total, bestStreak: total, score: 12345, quizIndex: total, quizActive: false, intermissionTimer: 0.01, finishArch: null });
        });
        await frame.locator('#overlay-victory.visible').waitFor({ timeout: 15000 });
        problems.push(...(await audit(page, 'victory', size, scheme)));

        await page.context().close();
      }
      assert.deepEqual(problems, []);
    });
  }
});

/* ───────── touch ───────── */
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** A finger: touchStart → a few touchMove → touchEnd, as real touch events through the browser's input pipeline (CDP). */
async function swipe(cdp, from, to, { steps = 8, ms = 160 } = {}) {
  const at = (t) => [{ x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t }];
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at(0) });
  for (let i = 1; i <= steps; i++) {
    await sleep(ms / steps);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: at(i / steps) });
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
}

describe('touch: swipes steer the runner and never scroll or bounce the page', () => {
  it('swipe right/left/up with real touch events: lane ±1 and jump; no page scroll, no touchcancel; a swipe around the game still scrolls the page', async () => {
    const { page, context } = await h.player({ viewport: { width: 390, height: 844 }, touch: true });
    await openGame(page, h.env.base);
    // a page that is much taller than the screen: a swipe that leaked out of the game would have something to scroll
    await page.evaluate(() => document.querySelector('.pl-game').insertAdjacentHTML('afterend', '<div id="hl-spacer" style="height:1800px"></div>'));
    const frame = gameFrame(page);
    await frame.evaluate(() => {
      window.__touch = { start: 0, move: 0, end: 0, cancel: 0 };
      for (const type of ['start', 'move', 'end', 'cancel']) window.addEventListener(`touch${type}`, () => window.__touch[type]++, { capture: true, passive: true });
    });
    await page.evaluate(() => {
      window.__touch = { cancel: 0 };
      window.addEventListener('touchcancel', () => window.__touch.cancel++, { capture: true, passive: true });
    });
    await frame.locator('#btn-start').tap();
    await frame.waitForFunction(() => window.HL_GAME.state.phase === 'running');
    const cdp = await context.newCDPSession(page);
    const box = await page.locator('[data-pl="stage"]').boundingBox();
    const mid = { x: box.x + box.width / 2, y: box.y + box.height * 0.5 };
    const state = () => frame.evaluate(() => ({ lane: window.HL_GAME.state.lane, jumping: window.HL_GAME.state.isJumping, phase: window.HL_GAME.state.phase }));
    const scrollY = () => page.evaluate(() => window.scrollY);

    // the page and both documents refuse to be panned / pulled by a finger on the game
    const styles = await frame.evaluate(() => ({
      htmlTouch: getComputedStyle(document.documentElement).touchAction,
      bodyTouch: getComputedStyle(document.body).touchAction,
      canvasTouch: getComputedStyle(document.getElementById('game-canvas')).touchAction,
      htmlOverscroll: getComputedStyle(document.documentElement).overscrollBehaviorY,
      bodyOverscroll: getComputedStyle(document.body).overscrollBehaviorY,
    }));
    assert.deepEqual(styles, { htmlTouch: 'none', bodyTouch: 'none', canvasTouch: 'none', htmlOverscroll: 'none', bodyOverscroll: 'none' });
    const outer = await page.evaluate(() => ({
      stageTouch: getComputedStyle(document.querySelector('[data-pl="stage"]')).touchAction,
      frameTouch: getComputedStyle(document.querySelector('.pl-game__frame')).touchAction,
      htmlOverscroll: getComputedStyle(document.documentElement).overscrollBehaviorY,
    }));
    assert.deepEqual(outer, { stageTouch: 'none', frameTouch: 'none', htmlOverscroll: 'contain' });

    // lane: right, right, left
    const lane0 = (await state()).lane;
    assert.equal(lane0, 0);
    const lanes = [];
    for (const dx of [140, 140, -140]) {
      await swipe(cdp, mid, { x: mid.x + dx, y: mid.y + 6 });
      await sleep(120);
      lanes.push((await state()).lane);
    }
    assert.deepEqual(lanes, [1, 2, 1]);
    // jump: up (after the small hop of the lane change has landed)
    await frame.waitForFunction(() => !window.HL_GAME.state.isJumping);
    assert.equal((await state()).jumping, false);
    await swipe(cdp, { x: mid.x, y: mid.y + 80 }, { x: mid.x + 4, y: mid.y - 80 });
    await sleep(60);
    assert.equal((await state()).jumping, true, 'a swipe up makes the runner jump');
    // a swipe starting on the track buttons works too, and a tap on a track button picks that track
    await frame.waitForFunction(() => !window.HL_GAME.state.isJumping);
    const dock = await frame.locator('#lane-dock').boundingBox(); // Playwright reports it relative to the main page already
    const dockY = dock.y + dock.height / 2;
    await swipe(cdp, { x: mid.x, y: dockY }, { x: mid.x - 150, y: dockY });
    await sleep(120);
    assert.equal((await state()).lane, 0);
    await frame.locator('.lane-card').nth(3).tap();
    await sleep(120);
    assert.equal((await state()).lane, 3);

    // the page did not move and the browser did not take a gesture over (that would end it with touchcancel)
    assert.equal(await scrollY(), 0, 'the page did not scroll');
    const touches = await frame.evaluate(() => window.__touch);
    assert.ok(touches.start >= 5 && touches.end >= 5 && touches.move >= 20, `the touch events reached the game ${JSON.stringify(touches)}`);
    assert.equal(touches.cancel, 0, 'no gesture was taken over by the browser');
    assert.equal((await page.evaluate(() => window.__touch)).cancel, 0);
    assert.equal((await state()).phase, 'running', 'the run is still going');

    // a swipe down at the very top of the page (the pull-to-refresh gesture) on the game: nothing moves
    await swipe(cdp, { x: mid.x, y: mid.y - 60 }, { x: mid.x, y: mid.y + 160 });
    await sleep(200);
    assert.equal(await scrollY(), 0);
    assert.equal((await frame.evaluate(() => window.__touch)).cancel, 0);

    // control: the same kind of swipe on the page around the game (the bar above it) does scroll the page — so the checks above can see a leak
    const bar = await page.locator('.pl-game__bar').boundingBox();
    await swipe(cdp, { x: bar.x + bar.width / 2, y: bar.y + bar.height - 4 }, { x: bar.x + bar.width / 2, y: Math.max(4, bar.y - 140) }, { steps: 12, ms: 240 });
    await page.waitForFunction(() => window.scrollY > 20, null, { timeout: 5000 });
    assert.deepEqual(page.errors.filter((e) => !/WebGL|GPU/i.test(e)), []);
  });

  it('the control that proves the check: with touch-action back to auto, the same swipe up on the game DOES scroll the page', async () => {
    const { page, context } = await h.player({ viewport: { width: 390, height: 844 }, touch: true });
    await openGame(page, h.env.base);
    await page.evaluate(() => document.querySelector('.pl-game').insertAdjacentHTML('afterend', '<div id="hl-spacer" style="height:1800px"></div>'));
    const frame = gameFrame(page);
    await frame.locator('#btn-start').tap();
    await frame.waitForFunction(() => window.HL_GAME.state.phase === 'running');
    await page.addStyleTag({ content: '.pl-game__stage, .pl-game__frame { touch-action: auto !important; overscroll-behavior: auto !important; } html { overscroll-behavior: auto !important; }' });
    await frame.evaluate(() => {
      const style = document.createElement('style');
      style.textContent = 'html, body, #game-canvas { touch-action: auto !important; overscroll-behavior: auto !important; }';
      document.head.append(style);
    });
    const cdp = await context.newCDPSession(page);
    const box = await page.locator('[data-pl="stage"]').boundingBox();
    const mid = { x: box.x + box.width / 2, y: box.y + box.height * 0.5 };
    await swipe(cdp, { x: mid.x, y: mid.y + 100 }, { x: mid.x, y: mid.y - 140 }, { steps: 12, ms: 240 });
    await page.waitForFunction(() => window.scrollY > 20, null, { timeout: 5000 });
  });
});

/* ───────── audio ───────── */
describe('audio: state and event checks (nothing can be heard in a test)', () => {
  it('no sound before the first gesture; running after the start click (inside the iframe, autoplay allowed); mute stops new sounds, unmute brings them back; hiding the tab pauses the run and suspends the audio, showing it resumes the audio', async () => {
    const { page } = await h.player({ viewport: { width: 1100, height: 760 } });
    await openGame(page, h.env.base);
    const frame = gameFrame(page);
    assert.match(await page.locator('.pl-game__frame').getAttribute('allow'), /autoplay/);
    const audio = () => frame.evaluate(() => ({ states: window.HL_GAME.audio.states(), oscillators: window.HL_GAME.audio.oscillators, phase: window.HL_GAME.state?.phase }));

    const before = await audio();
    assert.ok(!before.states.includes('running'), `nothing plays before a gesture (${before.states})`);
    assert.equal(before.oscillators, 0);

    await frame.locator('#btn-start').click();
    await frame.waitForFunction(() => window.HL_GAME.audio.states().includes('running'), null, { timeout: 15000 });
    await frame.waitForFunction(() => window.HL_GAME.state.phase === 'running');
    const first = await audio();
    await sleep(1500);
    const playing = await audio();
    assert.ok(playing.oscillators > first.oscillators, `the music keeps starting notes (${first.oscillators} → ${playing.oscillators})`);
    assert.deepEqual(playing.states, ['running']);

    // mute: the button shows it, and no new note starts
    await frame.locator('#btn-mute').click();
    assert.equal(await frame.locator('#btn-mute').innerText(), '🔇');
    await sleep(300);
    const muted = await audio();
    await sleep(1200);
    assert.equal((await audio()).oscillators, muted.oscillators, 'a muted game starts no new sound');
    await frame.locator('#btn-mute').click();
    assert.equal(await frame.locator('#btn-mute').innerText(), '🔊');
    await sleep(1200);
    assert.ok((await audio()).oscillators > muted.oscillators, 'unmuted: the music is back');

    // tab hidden (the visibility event the browser sends when the tab goes to the background): the run pauses, the audio context suspends
    const setVisibility = (state) =>
      frame.evaluate((value) => {
        Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => value });
        Object.defineProperty(document, 'hidden', { configurable: true, get: () => value === 'hidden' });
        document.dispatchEvent(new Event('visibilitychange'));
      }, state);
    await setVisibility('hidden');
    await frame.waitForFunction(() => window.HL_GAME.audio.states().every((s) => s === 'suspended'), null, { timeout: 5000 });
    assert.equal((await audio()).phase, 'paused', 'the run was paused');
    const hidden = await audio();
    await sleep(800);
    assert.equal((await audio()).oscillators, hidden.oscillators, 'a hidden tab makes no sound');
    await setVisibility('visible');
    await frame.waitForFunction(() => window.HL_GAME.audio.states().every((s) => s === 'running'), null, { timeout: 5000 });
    // the player comes back to the pause card and continues with its button: the music starts again
    await frame.locator('#overlay-pause.visible').waitFor();
    const resumed = await audio();
    await frame.locator('#btn-resume').click();
    await frame.waitForFunction(() => window.HL_GAME.state.phase === 'running');
    await sleep(1200);
    assert.ok((await audio()).oscillators > resumed.oscillators, 'continuing plays the music');

    // the page losing the focus (a click outside the game, another window) also pauses the run
    await frame.evaluate(() => window.dispatchEvent(new Event('blur')));
    await frame.waitForFunction(() => window.HL_GAME.state.phase === 'paused');
    assert.deepEqual(page.errors.filter((e) => !/WebGL|GPU/i.test(e)), []);
  });
});

/* ───────── robustness ───────── */
describe('robust: reload, loading, download failure, no WebGL, back to the hub', () => {
  it('a reload in the middle of a run: the page says the last run was cut off, the next start resets the server run and the new run is counted from round 1', async () => {
    const { page, user } = await h.player();
    await openGame(page, h.env.base);
    const frame = gameFrame(page);
    await frame.locator('#btn-start').click();
    await frame.waitForFunction(() => window.HL_GAME.state.phase === 'running');
    await playRound(page, 1);
    await playRound(page, 2);
    await page.waitForFunction(() => document.querySelector('[data-pl="saved"]')?.textContent === '저장된 진행 2 / 15 문제');
    assert.equal((await h.serverOf(user)).row.state.doneActions, 2);

    await page.reload();
    await page.waitForSelector('.pl-game iframe');
    await page.getByText('지난번 도전이 중간에 끊겼어요').waitFor({ timeout: 20000 }); // a toast: it is only up for a few seconds, so look for it first
    await page.waitForFunction(() => document.querySelector('.pl-game iframe')?.contentWindow?.HL_GAME?.events.some((e) => e.type === 'ready'), null, { timeout: 120000 });
    await gameFrame(page).waitForFunction(() => !document.getElementById('btn-start').disabled, null, { timeout: 30000 });
    assert.equal(await page.locator('[data-pl="saved"]').innerText(), '저장된 진행 2 / 15 문제');
    assert.equal(await page.locator('[data-pl="attempt"]').isHidden(), true);
    // right after the reload the game knows the server's best (2 rounds) and shows it on its start screen
    assert.equal(await gameFrame(page).evaluate(() => window.HL_GAME.bestRounds), 2);
    assert.equal(await gameFrame(page).locator('#overlay-start .hl-mybest').innerText(), '내 최고 2 / 15문제');

    await gameFrame(page).locator('#btn-start').click();
    await gameFrame(page).waitForFunction(() => window.HL_GAME.state.phase === 'running');
    await page.waitForFunction(() => document.querySelector('[data-pl="saved"]')?.textContent === '저장된 진행 0 / 15 문제'); // the reset
    await playRound(page, 1);
    await page.waitForFunction(() => document.querySelector('[data-pl="saved"]')?.textContent === '저장된 진행 1 / 15 문제');
    assert.deepEqual(await h.serverOf(user).then((s) => [s.row.state.doneActions, s.row.state.completed]), [1, false]);
  });

  it('while loading: a progress bar and "N% (x / y MB)" that only grow; then the game is ready', async () => {
    const { page } = await h.player({
      routes: (context) =>
        context.route(`**/labs/${ID}/game/assets/*`, async (route) => {
          await sleep(260);
          await route.continue().catch(() => {});
        }),
    });
    await page.goto(`${h.env.base}/lab/?challenge=${ID}`, { waitUntil: 'domcontentloaded' });
    const seen = [];
    let bar = [];
    const deadline = Date.now() + 90000;
    while (Date.now() < deadline) {
      const frame = gameFrame(page);
      const info = frame && (await frame.evaluate(() => ({ text: document.getElementById('loader-text')?.textContent ?? '', bar: document.querySelector('.hl-loadbar > i')?.style.width ?? '', ready: window.HL_GAME?.events?.some((e) => e.type === 'ready') })).catch(() => null));
      if (info) {
        const match = /(\d+)% \(([\d.]+) \/ ([\d.]+) MB\)/.exec(info.text);
        if (match) seen.push([Number(match[1]), Number(match[2]), Number(match[3])]);
        if (info.bar) bar.push(info.bar);
        if (info.ready) break;
      }
      await sleep(120);
    }
    assert.ok(seen.length >= 4, `the percentage was shown ${seen.length} times`);
    assert.deepEqual(seen.map((s) => s[0]), [...seen.map((s) => s[0])].sort((a, b) => a - b), 'it only grows');
    assert.ok(seen.at(-1)[0] >= 90 && seen[0][0] < 60, `from ${seen[0][0]}% to ${seen.at(-1)[0]}%`);
    const manifest = JSON.parse(readFileSync(new URL(`../../labs/${ID}/game/assets/manifest.json`, import.meta.url), 'utf8'));
    const totalMb = Object.values(manifest.assets).reduce((sum, asset) => sum + asset.size, 0) / 1048576;
    assert.ok(Math.abs(seen[0][2] - totalMb) < 0.06, `the total is what the game weighs (${seen[0][2]} MB, files ${totalMb.toFixed(2)} MB)`);
    assert.ok(bar.length >= 4 && bar.at(-1) !== '0%');
    await gameFrame(page).waitForFunction(() => !document.getElementById('btn-start').disabled, null, { timeout: 60000 });
    assert.equal(
      await gameFrame(page).evaluate(() => {
        const cover = document.getElementById('loader-overlay');
        return !cover || getComputedStyle(cover).display === 'none' || getComputedStyle(cover).opacity === '0' || getComputedStyle(cover).visibility === 'hidden';
      }),
      true,
      'the loading cover is gone',
    );
  });

  it('a download that fails: plain Korean words, a retry button, and the page says it too; after the network is back the retry loads the game', async () => {
    let broken = true;
    const { page } = await h.player({
      routes: (context) =>
        context.route(`**/labs/${ID}/game/assets/*.bin`, (route) => (broken ? route.abort('connectionfailed') : route.continue())),
    });
    await page.goto(`${h.env.base}/lab/?challenge=${ID}`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.pl-game iframe');
    const frameHas = async (selector) => (await gameFrame(page)?.locator(selector).count().catch(() => 0)) > 0;
    await page.waitForFunction(() => document.querySelector('.pl-game iframe')?.contentDocument?.querySelector('.hl-fatal__btn'), null, { timeout: 60000 });
    const frame = gameFrame(page);
    assert.match(await frame.locator('#loader-text').innerText(), /연결이 불안정해서 게임 자료를 다 받지 못했어요/);
    assert.equal(await frame.locator('.hl-fatal__btn').innerText(), '다시 시도');
    await page.locator('[data-pl="note"]:not([hidden])').waitFor();
    assert.match(await page.locator('[data-pl="note"]').innerText(), /연결이 불안정해서 게임 자료를 다 받지 못했어요/);
    assert.equal(await frameHas('#btn-start'), true);
    assert.equal(
      await frame.evaluate(() => {
        const box = document.getElementById('btn-start').getBoundingClientRect();
        return Boolean(document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2)?.closest('#loader-overlay'));
      }),
      true,
      'the loading cover (with the message) is on top of the start button: the game cannot be started without its files',
    );

    broken = false;
    await frame.locator('.hl-fatal__btn').click();
    await page.waitForFunction(() => document.querySelector('.pl-game iframe')?.contentWindow?.HL_GAME?.events.some((e) => e.type === 'ready'), null, { timeout: 120000 });
    await gameFrame(page).waitForFunction(() => !document.getElementById('btn-start').disabled, null, { timeout: 30000 });
    await page.waitForFunction(() => document.querySelector('[data-pl="note"]').hidden, null, { timeout: 10000 });
  });

  it('a browser without WebGL: a clear Korean card (no restart button), the page note, the hub link still works, nothing is sent to the server', async () => {
    const { page, user } = await h.player({
      routes: (context) =>
        context.addInitScript(() => {
          if (!location.pathname.includes('/game/')) return;
          const original = HTMLCanvasElement.prototype.getContext;
          HTMLCanvasElement.prototype.getContext = function (type, ...rest) {
            return /webgl/.test(String(type)) ? null : original.call(this, type, ...rest);
          };
        }),
    });
    await page.goto(`${h.env.base}/lab/?challenge=${ID}`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.pl-game iframe');
    await page.waitForFunction(() => document.querySelector('.pl-game iframe')?.contentDocument?.querySelector('.hl-fatal.visible'), null, { timeout: 30000 });
    const frame = gameFrame(page);
    assert.equal(await frame.locator('.hl-fatal h2').innerText(), '이 기기에서는 3D 게임을 켤 수 없어요');
    assert.match(await frame.locator('.hl-fatal p').innerText(), /하드웨어 가속을 켜거나 Chrome · Edge · Safari 최신 버전/);
    assert.equal(await frame.locator('.hl-fatal button').count(), 0, 'reloading cannot help: no restart button');
    assert.match(await frame.locator('#loader-text').innerText(), /WebGL/);
    await page.locator('[data-pl="note"]:not([hidden])').waitFor();
    assert.match(await page.locator('[data-pl="note"]').innerText(), /하드웨어 가속/);
    assert.match(await page.locator('.pl-game__back').getAttribute('href'), /\/challenges\/$/);
    const row = (await h.serverOf(user)).row;
    assert.equal(row?.state?.doneActions ?? 0, 0);
    assert.deepEqual(page.errors.filter((e) => !/WebGL|GPU/i.test(e)), []);
  });

  it('back to the hub and back again: the game page opens fresh and can start; the hub shows the card', async () => {
    const { page } = await h.player();
    await openGame(page, h.env.base);
    await page.locator('.pl-game__back').click();
    await page.waitForURL(/\/challenges\/$/);
    await page.locator(`[data-challenge="${ID}"]`).waitFor();
    await page.goBack();
    await page.waitForSelector('.pl-game iframe');
    await page.waitForFunction(() => document.querySelector('.pl-game iframe')?.contentWindow?.HL_GAME?.events.some((e) => e.type === 'ready'), null, { timeout: 120000 });
    await gameFrame(page).waitForFunction(() => !document.getElementById('btn-start').disabled, null, { timeout: 30000 });
    await gameFrame(page).locator('#btn-start').click();
    await gameFrame(page).waitForFunction(() => window.HL_GAME.state.phase === 'running');
  });
});
