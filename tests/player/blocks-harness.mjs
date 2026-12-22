/*
 * Shared setup of the real-game browser tests of challenge 15, the block runner (tests/player/blocks-*.e2e.mjs): the REAL API handlers (AUTH_MODE=dev, answer key from
 * api/src/game-keys) + the static site + Chrome + learners signed in through the fake MSAL — the same environment as the surfer's game-harness.mjs, which this builds on.
 * The tests read the answers from the server key file; the browser never has them. The game is 2D (a canvas), so no GPU is needed.
 * The learner is played by a small bot that only presses real keys (ArrowLeft / ArrowRight / ArrowDown / Space) and reads HL_GAME.state to know where the character, the blocks and the hazards are
 * (blocks-bot.js decides in the page, `startBot` presses the keys); `quick()` switches the hazards off for the tests that are only about the questions.
 */
import { readFileSync } from 'node:fs';
import { startGameEnv } from './game-harness.mjs';

export const ID = 'ch-copilot-quiz-blocks';
export const KEY = JSON.parse(readFileSync(new URL('../../api/src/game-keys/ch-copilot-quiz-blocks.json', import.meta.url), 'utf8'));
export const LAB = JSON.parse(readFileSync(new URL('../../labs/ch-copilot-quiz-blocks/lab.json', import.meta.url), 'utf8'));
export const MAX_SECONDS = LAB.game.maxSecondsPerRound; // game.maxSecondsPerRound of the lab (the game's own default is the same number: tests/build/game-blocks.test.mjs checks it)
export const RUN_SECONDS = 6; // how long the character runs between two questions (HL_GAME.config.runSeconds)
const MODEL_SRC = readFileSync(new URL('./blocks-model.js', import.meta.url), 'utf8');
const BOT_SRC = readFileSync(new URL('./blocks-bot.js', import.meta.url), 'utf8');
export const answerOf = (qid) => KEY.questions.find((q) => q.id === qid).answer;
export const explanationOf = (qid) => KEY.questions.find((q) => q.id === qid).explanation;
export const notWhyOf = (qid, choice) => KEY.questions.find((q) => q.id === qid).notWhy[choice];
export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export async function startBlocksEnv(options) {
  const h = await startGameEnv(options);
  /** What the server holds for this learner: { row, points } for the block runner. */
  h.serverOf = async (user) => {
    const detail = (await h.call('GET', `/api/admin/users/${user.oid}`, { token: h.adminToken })).body;
    return { row: detail.challenges?.find((c) => c.id === ID), points: detail.points };
  };
  return h;
}

export const gameFrame = (page) => page.frames().find((frame) => frame.url().includes('/game/index.html'));
export const gameEvents = (page) => gameFrame(page).evaluate(() => window.HL_GAME.events.map((event) => ({ ...event })));
export const stateOf = (page) => gameFrame(page).evaluate(() => JSON.parse(JSON.stringify(window.HL_GAME.state)));

/**
 * Gives a learner a partial best score on the real server without playing the game: `right` right rounds, then three wrong answers — the first two are forgiven (`game.lives` 3), the third
 * sends the run back to round 1. The server then holds bestRounds = `right` and a clean run (3 misses). Needs the per-round floor off (CHALLENGE_MIN_SECONDS_PER_ACTION=0).
 */
export async function seedBest(h, user, right = 2) {
  const call = (path, body) => h.call('POST', `/api/challenges/${ID}${path}`, { token: user.token, ...(body ? { body } : {}) });
  const attempt = (await call('/game/attempt')).body;
  const round = async (i, lane) => {
    const ticket = (await call('/game/round', { attempt: attempt.attempt, round: i + 1, question: attempt.order[i] })).body.ticket;
    const res = await call('/progress', { stepId: `1-1-${String(i + 1).padStart(2, '0')}`, actionIndex: 0, event: 'action', attempt: attempt.attempt, question: attempt.order[i], lane, ticket });
    if (res.status !== 200) throw new Error(`seed round ${i + 1}: ${res.status} ${JSON.stringify(res.body)}`);
  };
  const laneOf = (i, wrong = false) => {
    const row = attempt.layout[i];
    const right = row.indexOf(answerOf(attempt.order[i]));
    return wrong ? (right + 1) % 4 : right;
  };
  for (let i = 0; i < right; i++) await round(i, laneOf(i));
  await round(right, laneOf(right, true));
  await round(right + 1, laneOf(right + 1, true));
  await round(right + 2, laneOf(right + 2, true));
}

/** Opens the game page and waits until the game is ready and the server handed over the first question order (the start button is live). */
export async function openGame(page, base) {
  await page.goto(`${base}/lab/?challenge=${ID}`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.pl-game iframe');
  await page.waitForFunction(() => document.querySelector('.pl-game iframe')?.contentWindow?.HL_GAME?.events.some((event) => event.type === 'ready'), null, { timeout: 60000 });
  await gameFrame(page).waitForFunction(() => !document.getElementById('btn-start').disabled, null, { timeout: 30000 });
}

/**
 * Starts the first run with the start button (a real mouse click). While the character runs a bot dodges what comes — and what flies in during the questions (see `startBot`);
 * `dodge: false` leaves it alone (a test that wants to be hit, or one that has switched the hazards off with `quick`). `stomp: true` uses the simple dodger that can stomp a slime.
 */
export async function startRun(page, { dodge = true, stomp = false, ...options } = {}) {
  const frame = gameFrame(page);
  // the stomping learner is on before the start: its first slime comes about a second after it, and a stomp has to be timed to ±40 ms
  if (dodge && stomp) await startDodger(page, { stomp, ...options });
  await frame.locator('#btn-start').click();
  await frame.waitForFunction(() => window.HL_GAME.state.phase === 'running');
  if (dodge && !stomp) await startDodger(page, { stomp, ...options });
}

/**
 * For the tests of the quiz part: nothing comes at the character and the stretch of running is short (`runSeconds`, default 1). Call before the run starts
 * (config is read at the start of every stretch, so it may also be changed in the middle).
 */
export const quick = (page, runSeconds = 1) =>
  gameFrame(page).evaluate((seconds) => {
    window.HL_GAME.config.hazards = false;
    window.HL_GAME.config.runSeconds = seconds;
  }, runSeconds);

/** A scripted course (pattern ids of course.js, in order) for the next stretches — what a test wants to meet, nothing else. */
export const course = (page, ids, extra = {}) =>
  gameFrame(page).evaluate(([list, more]) => Object.assign(window.HL_GAME.config, { course: list }, more), [ids, extra]);

/**
 * For the tests of what flies in while a question is up: nothing comes while running (a short stretch of `runSeconds`), and the next questions get exactly `list`
 * ([{ id, t, vx?, y?, vy? }] with the ids of course.js QUESTION_TYPES: roller · slime · batLow · batMid · beetle · waspGlide; `t` = seconds after the countdown starts).
 */
export const questionOnly = (page, list, { runSeconds = 1, ...extra } = {}) =>
  gameFrame(page).evaluate(([items, seconds, more]) => Object.assign(window.HL_GAME.config, { hazards: true, runHazards: false, runSeconds: seconds, questionHazards: true, questionCourse: items }, more), [list, runSeconds, extra]);

/**
 * A simple learner while the character runs: Space (jump, held while a hazard is above the feet) and ArrowDown (duck under a high bat). It reads HL_GAME.state.hazards the way a
 * person reads the screen, knows the old hazards only (cactus · pipe · log · pit · slime · bat) and can STOMP a slime. Use `startBot` for everything else.
 * A stomp only counts while the feet are 2–8 px above a slime (about ±40 ms at the running speed), so this learner decides on every animation frame INSIDE the page and sends the
 * keys as KeyboardEvents with the real `code` (what the game listens to): a decision loop over the browser protocol (tens of ms of jitter) cannot hit that.
 * Stops by itself when the page closes; `stopDodger(page)` stops it.
 */
export function startSimpleDodger(page, { stomp = false } = {}) {
  stopDodger(page);
  const frame = gameFrame(page);
  const box = { stopped: false, frame };
  page.__dodger = box;
  box.done = frame
    .evaluate((withStomp) => {
      window.__simpleStop = false;
      const down = new Set();
      const press = (code, on) => {
        if (on === down.has(code)) return;
        if (on) down.add(code);
        else down.delete(code);
        window.dispatchEvent(new KeyboardEvent(on ? 'keydown' : 'keyup', { code, key: code === 'Space' ? ' ' : code, bubbles: true, cancelable: true }));
      };
      const look = () => {
        if (window.__simpleStop) {
          press('Space', false);
          press('ArrowDown', false);
          return;
        }
        const s = window.HL_GAME.state;
        let jump = false;
        let duck = false;
        if (s.sub === 'run') {
          const list = s.hazards.filter((h) => h.state === 'live');
          const ahead = list.filter((h) => h.x + h.w / 2 > s.player.x - 7).sort((a, b) => a.x - b.x)[0];
          if (ahead) {
            const front = ahead.x - ahead.w / 2 - (s.player.x + 5); // px between the character's front and the hazard's front edge
            const closing = Math.max(60, s.speed - (ahead.vw ?? 0));
            const t = front / closing;
            if (ahead.fly === 'high') duck = t < 0.36;
            else if (withStomp && ahead.sprite === 'slime') jump = (ahead.x - s.player.x) / closing <= 0.805; // a full jump comes down on it: measured, a stomp lands when Space went down 131–142 px before the slime (≈ 0.805 s at the speed of the first slime); 1–2 game ticks of 3 px each of jitter fit inside
            else jump = t < (ahead.kind === 'pit' ? 0.12 : 0.2);
          }
        }
        press('ArrowDown', duck);
        press('Space', jump && !duck);
        requestAnimationFrame(look);
      };
      requestAnimationFrame(look);
    }, stomp)
    .catch(() => {});
  return box;
}
export function stopDodger(page) {
  const box = page.__dodger;
  if (box) {
    box.stopped = true;
    box.frame?.evaluate(() => {
      window.__simpleStop = true;
    }).catch(() => {});
  }
  const done = box?.done;
  page.__dodger = null;
  page.__bot = null;
  return done;
}

/**
 * The learner of blocks-bot.js with a perfect eye (it dodges everything that comes, running AND while a question is up) pressing REAL keys through the browser: the bot decides inside the
 * game page, this loop presses and lets go of the keys it wants (page.keyboard). Until `botTarget(page, pos)` names a block it only dodges and stands; `playRound` names the block.
 * `options` are the bot's (blocks-bot.js): `{ delta: 3 }` asks for more room, `{ profile: 'human' }`-like values may be spread in. Stops with `stopDodger(page)`.
 */
export async function startBot(page, options = {}) {
  stopDodger(page);
  const frame = gameFrame(page);
  await frame.addScriptTag({ content: MODEL_SRC });
  await frame.addScriptTag({ content: BOT_SRC });
  await frame.evaluate((opts) => {
    window.__want = {};
    window.__bot = window.BLK_BOT.create({ dMin: 0, dMax: 0, sigma: 0, pressJit: 0, holdJit: 0, delta: 3, read: [0, 0], readDelay: 0, target: null, autoNext: false, ...opts, emit: (code, on) => (window.__want[code] = on) });
  }, options);
  const box = { stopped: false, down: new Set() };
  page.__dodger = box;
  page.__bot = box;
  const press = async (key, on) => {
    if (on === box.down.has(key)) return;
    if (on) box.down.add(key);
    else box.down.delete(key);
    await (on ? page.keyboard.down(key) : page.keyboard.up(key)).catch(() => {});
  };
  box.done = (async () => {
    while (!box.stopped) {
      let want;
      try {
        want = await frame.evaluate(() => {
          window.__bot.tick();
          return { ...window.__want };
        });
      } catch {
        break;
      }
      for (const [code, on] of Object.entries(want)) await press(code, on);
      await sleep(6);
    }
    for (const key of [...box.down]) await press(key, false);
  })();
  return box;
}

/** Names the block (0–3) the bot walks to and hits when it is safe (null = only dodge). */
export const botTarget = (page, pos) => gameFrame(page).evaluate((p) => window.__bot?.setTarget(p), pos);

/** The learner of the tests: the bot with a perfect eye (unless `dodge: false`, or a scripted `stomp` for the simple dodger). */
export function startDodger(page, { stomp = false, ...options } = {}) {
  return stomp ? startSimpleDodger(page, { stomp }) : startBot(page, options);
}

/** Waits until round `round` is on (the character may act: the blocks hang there and the countdown runs). */
export async function waitForPlay(page, round, timeout = 30000) {
  await gameFrame(page).waitForFunction((n) => window.HL_GAME.state.round === n && window.HL_GAME.state.sub === 'play' && window.HL_GAME.state.quizActive, round, { timeout });
}

/** { qid, row (choice index of each place on screen), right (the place of the right choice), question } of the round that is on. */
export async function roundInfo(page) {
  const { qid, row, question } = await gameFrame(page).evaluate(() => {
    const s = window.HL_GAME.state;
    return { qid: s.quizList[s.quizIndex].qid, row: [...s.layout[s.quizIndex]], question: s.quizList[s.quizIndex].question };
  });
  return { qid, row, question, right: row.indexOf(answerOf(qid)) };
}

/**
 * Walks the character under block `pos` with real key presses (ArrowRight / ArrowLeft, stopping with the friction) and waits until it stands still there.
 * Returns false when the round is not in play any more.
 */
export async function walkTo(page, target) {
  const aim = typeof target === 'number' ? { pos: target } : target;
  const frame = gameFrame(page);
  for (let i = 0; i < 700; i++) {
    const s = await frame.evaluate((a) => {
      const st = window.HL_GAME.state;
      const goal = a.pos !== undefined ? st.blocks[a.pos].x : a.x;
      return { sub: st.sub, dx: goal - st.player.x, vx: st.player.vx, ground: st.player.onGround };
    }, aim);
    if (s.sub !== 'play') return false;
    if (Math.abs(s.dx) < 6 && Math.abs(s.vx) < 25 && s.ground) break;
    const remaining = s.dx - (s.vx * Math.abs(s.vx)) / (2 * 950);
    if (Math.abs(remaining) < 3) {
      await page.keyboard.up('ArrowRight');
      await page.keyboard.up('ArrowLeft');
    } else if (remaining > 0) {
      await page.keyboard.up('ArrowLeft');
      await page.keyboard.down('ArrowRight');
    } else {
      await page.keyboard.up('ArrowRight');
      await page.keyboard.down('ArrowLeft');
    }
    await sleep(14);
  }
  await page.keyboard.up('ArrowRight');
  await page.keyboard.up('ArrowLeft');
  return true;
}

/** Presses Space for `holdMs` (a long press = a high jump). */
export async function jump(page, holdMs = 340) {
  await page.keyboard.down('Space');
  await sleep(holdMs);
  await page.keyboard.up('Space');
}

/**
 * Plays round `round` like a person: walks under a block and hits it with a jump. `wrong` hits the place after the right one, `place` any place.
 * Resolves with what was hit once the game has reported the verdict.
 */
export async function playRound(page, round, { wrong = false, place, expect } = {}) {
  await waitForPlay(page, round);
  const info = await roundInfo(page);
  const target = place ?? (wrong ? (info.right + 1) % 4 : info.right);
  const type = expect ?? (target === info.right ? 'pass' : 'fail');
  const before = (await gameEvents(page)).filter((event) => event.type === type).length;
  if (page.__bot) {
    // things fly in while a question is up: the bot walks under the block, dodges on the way and jumps when it is safe (real key presses)
    await botTarget(page, target);
  } else {
    if (!(await walkTo(page, target))) throw new Error(`round ${round}: the round was not in play any more`);
    await sleep(60);
    await jump(page);
  }
  await gameFrame(page).waitForFunction(([t, n]) => window.HL_GAME.events.filter((event) => event.type === t).length > n, [type, before], { timeout: 40000 });
  if (page.__bot) await botTarget(page, null);
  return { ...info, target, type, choice: info.row[target] };
}

/** After a right answer (not the last): reads the explanation card and goes on to the next question. */
export async function nextQuestion(page) {
  const frame = gameFrame(page);
  await frame.locator('#overlay-correct.visible').waitFor({ timeout: 15000 });
  await frame.locator('#btn-next').click();
  await frame.locator('#overlay-correct.visible').waitFor({ state: 'hidden', timeout: 15000 });
}

/** After a FORGIVEN wrong answer (a ♥ left, not the last question): the card says a ♥ was lost, shows the right block — and the run goes on with the next question. */
export async function missToNext(page) {
  const frame = gameFrame(page);
  await frame.locator('#overlay-miss.visible').waitFor({ timeout: 15000 });
  await frame.locator('#btn-next-miss').click();
  await frame.locator('#overlay-miss.visible').waitFor({ state: 'hidden', timeout: 15000 });
}

/**
 * Ends the run with three wrong blocks (`game.lives` 3: the first two are forgiven and the run goes on, the third ends it): `round` wrong, on from the miss card, `round + 1` wrong, on again,
 * `round + 2` wrong, the game over card. The hazards must be off (`quick`), or one of them may end the run first. Resolves with the three rounds (the game over card explains `third`).
 */
export async function loseRun(page, round) {
  const first = await playRound(page, round, { wrong: true });
  await missToNext(page);
  const second = await playRound(page, round + 1, { wrong: true });
  await missToNext(page);
  const third = await playRound(page, round + 2, { wrong: true });
  await gameFrame(page).locator('#overlay-gameover.visible').waitFor({ timeout: 15000 });
  return { first, second, third };
}

/** Ten right answers in a row from the first question of a started run; resolves with the rounds played. */
export async function playAll(page) {
  const shots = [];
  for (let round = 1; round <= 10; round++) {
    shots.push(await playRound(page, round));
    if (round < 10) await nextQuestion(page);
  }
  return shots;
}
