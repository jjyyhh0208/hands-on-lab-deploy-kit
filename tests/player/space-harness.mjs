/*
 * Shared setup of the browser tests of challenge 14, the arcade fighter quiz (tests/player/space-*.e2e.mjs): the REAL API handlers (AUTH_MODE=dev, answer key from
 * api/src/game-keys) + the static site + Chrome + learners signed in through the fake MSAL — the same environment as the surfer's game-harness.mjs, which this builds on.
 * The tests read the answers from the server key file; the browser never has them. The game is a 2D canvas (no GPU needed). It is played with the mouse (the fighter
 * follows the pointer) and the keyboard, like a person would: `flyTo` moves the mouse, `flyIntoPack` flies the fighter into a heal pack.
 * `HL_GAME.test` (hooks of the game page, nothing that grants an answer): `invincible` keeps the enemies from hurting the fighter on long runs, `config.battleSeconds`
 * shortens the 5 s battle before each question where a test is not about that time.
 */
import { readFileSync } from 'node:fs';
import { startGameEnv } from './game-harness.mjs';

export const ID = 'ch-copilot-quiz-space';
export const KEY = JSON.parse(readFileSync(new URL('../../api/src/game-keys/ch-copilot-quiz-space.json', import.meta.url), 'utf8'));
export const NAMES = ['Copilot', 'Code', 'Cowork', 'Autopilot', 'Copilot Studio'];
export const answerOf = (qid) => KEY.questions.find((q) => q.id === qid).answer;
export const explanationOf = (qid) => KEY.questions.find((q) => q.id === qid).explanation;
export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
export const GAME_W = 240;
export const GAME_H = 320;

export async function startSpaceEnv(options) {
  const h = await startGameEnv(options);
  /** What the server holds for this learner: { row, points } for the arcade quiz. */
  h.serverOf = async (user) => {
    const detail = (await h.call('GET', `/api/admin/users/${user.oid}`, { token: h.adminToken })).body;
    return { row: detail.challenges?.find((c) => c.id === ID), points: detail.points };
  };
  return h;
}

export const gameFrame = (page) => page.frames().find((frame) => frame.url().includes('/game/index.html'));
export const gameEvents = (page) => gameFrame(page).evaluate(() => window.HL_GAME.events.map((event) => ({ ...event })));
/** The live state of the game (a copy, no answers in it). */
export const gameState = (page) => gameFrame(page).evaluate(() => JSON.parse(JSON.stringify(window.HL_GAME.state)));

/**
 * Gives a learner a partial best score on the real server without playing the game: `right` right rounds, then a wrong answer, which sends the run back to
 * round 1. The server then holds bestRounds = `right` and a clean run. Needs the per-round floor off (CHALLENGE_MIN_SECONDS_PER_ACTION=0), like the device tests.
 */
export async function seedBest(h, user, right = 2) {
  const call = (path, body) => h.call('POST', `/api/challenges/${ID}${path}`, { token: user.token, ...(body ? { body } : {}) });
  const attempt = (await call('/game/attempt')).body;
  const round = async (i, lane) => {
    // the game has a time limit: every judged round carries the ticket of its clock (what the page does when the game says `round`)
    const ticket = await call('/game/round', { attempt: attempt.attempt, round: i + 1, question: attempt.order[i] });
    if (ticket.status !== 200) throw new Error(`seed ticket ${i + 1}: ${ticket.status} ${JSON.stringify(ticket.body)}`);
    const res = await call('/progress', { stepId: `1-1-${String(i + 1).padStart(2, '0')}`, actionIndex: 0, event: 'action', attempt: attempt.attempt, question: attempt.order[i], lane, ticket: ticket.body.ticket });
    if (res.status !== 200) throw new Error(`seed round ${i + 1}: ${res.status} ${JSON.stringify(res.body)}`);
  };
  for (let i = 0; i < right; i++) await round(i, answerOf(attempt.order[i]));
  await round(right, (answerOf(attempt.order[right]) + 1) % 5);
}

/** Opens the game page and waits until the game is ready and the server handed over the first question order (the start button is live). */
export async function openGame(page, base) {
  await page.goto(`${base}/lab/?challenge=${ID}`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.pl-game iframe');
  await page.waitForFunction(() => document.querySelector('.pl-game iframe')?.contentWindow?.HL_GAME?.events.some((event) => event.type === 'ready'), null, { timeout: 60000 });
  await gameFrame(page).waitForFunction(() => !document.getElementById('btn-start').disabled, null, { timeout: 30000 });
}

/**
 * Starts the first run with the start button. Options: `fast` (the battle before each question is 0.4 s instead of 5 s), `battle` (that time in seconds, e.g. 3.2 to keep
 * the server's 3 s-per-round floor), `invincible` (enemies cannot hurt the fighter: for runs that are about the questions; a test of the battle itself leaves it off).
 */
export async function startRun(page, options = {}) {
  const frame = gameFrame(page);
  await frame.locator('#btn-start').click();
  await frame.waitForFunction(() => window.HL_GAME.state.phase === 'battle');
  await tune(page, options);
}
/** The same options for a run that is already going (`battle` lasts for the rest of the page, `invincible` for this run). `seconds` = the time to answer a question (the game's countdown). */
export async function tune(page, { fast = false, battle, invincible = false, seconds } = {}) {
  await gameFrame(page).evaluate(
    ([battleSeconds, god, limit]) => {
      if (battleSeconds) {
        window.HL_GAME.config.battleSeconds = battleSeconds;
        if (window.HL_GAME.state.phase === 'battle') window.HL_GAME.state.battleLeft = battleSeconds;
      }
      if (limit) window.HL_GAME.config.maxSeconds = limit;
      if (god) window.HL_GAME.test.invincible(true);
    },
    [battle ?? (fast ? 0.4 : 0), invincible, seconds ?? 0],
  );
}

/** The screen of the game in page coordinates: { x, y, width, height }. */
export const screenBox = (page) => gameFrame(page).locator('#screen').boundingBox();
/** Game pixels → page pixels. */
export async function toPage(page, gx, gy) {
  const box = await screenBox(page);
  return { x: box.x + (gx / GAME_W) * box.width, y: box.y + (gy / GAME_H) * box.height };
}
/**
 * Moves the mouse so the fighter flies to the game position (gx, gy) and waits until it is there (within `near` game pixels).
 * The mouse goes in a few steps, like a hand, and the fighter follows with its own speed.
 */
export async function flyTo(page, gx, gy, { near = 3, timeout = 8000 } = {}) {
  const frame = gameFrame(page);
  const target = await toPage(page, gx, gy);
  // the browser sends no pointer event when the mouse is already exactly there: come from a pixel away, so the fighter is told in any case
  await page.mouse.move(target.x + 3, target.y + 3);
  await page.mouse.move(target.x, target.y, { steps: 5 });
  await frame.waitForFunction(([x, y, n]) => Math.hypot(window.HL_GAME.state.plane.x - x, window.HL_GAME.state.plane.y - y) <= n, [gx, gy, near], { timeout });
}

/** Waits for the quiz of question `round`: its question is up and the heal packs are falling. */
export async function waitForQuiz(page, round, { timeout = 30000 } = {}) {
  await gameFrame(page).waitForFunction((n) => window.HL_GAME.state.phase === 'quiz' && window.HL_GAME.state.quizActive && (!n || window.HL_GAME.state.round === n), round, { timeout });
}

/**
 * Flies the fighter into the heal pack of `choice` (the choice number in the server key's order): down to the bottom edge, along it to the column of the pack
 * (there is nothing to touch down there), then up the column. Resolves when the fighter has touched it (the game sends the judge request at that moment).
 */
export async function flyIntoPack(page, choice) {
  const frame = gameFrame(page);
  const bottom = 300;
  const plane = (await gameState(page)).plane;
  await flyTo(page, plane.x, bottom);
  for (let tries = 0; tries < 40; tries++) {
    const s = await gameState(page);
    const pack = s.packs.find((p) => p.choice === choice);
    if (!pack || s.phase !== 'quiz') return;
    if (Math.abs(s.plane.x - pack.x) > 3) {
      await flyTo(page, pack.x, s.plane.y, { near: 4 });
      continue;
    }
    // up the column: the pack comes down, so aim a little ahead of it
    const target = await toPage(page, pack.x, Math.max(60, pack.y + 4));
    await page.mouse.move(target.x, target.y, { steps: 3 });
    const touched = await frame
      .waitForFunction((c) => window.HL_GAME.state.phase !== 'quiz' || window.HL_GAME.state.packs.find((p) => p.choice === c)?.taken, choice, { timeout: 600 })
      .then(() => true)
      .catch(() => false);
    if (touched) return;
  }
  throw new Error(`the fighter did not reach the heal pack ${choice}`);
}

/**
 * Waits for question `round`, then eats a heal pack: the right one (from the key), the next one after it with `wrong`, or `choice`.
 * Resolves with what was eaten once the game has reported the verdict (a `pass` or `fail` event).
 */
export async function playRound(page, round, { wrong = false, choice, teleport = true } = {}) {
  const frame = gameFrame(page);
  await waitForQuiz(page, round);
  const { qid, layout } = await frame.evaluate(() => ({ qid: window.HL_GAME.state.quizList[window.HL_GAME.state.quizIndex].qid, layout: [...window.HL_GAME.state.layout] }));
  const right = answerOf(qid);
  const target = choice ?? (wrong ? (right + 1) % 5 : right);
  const type = target === right ? 'pass' : 'fail';
  const before = (await gameEvents(page)).filter((event) => event.type === type).length;
  // `teleport` (the default; `teleport: false` flies the whole way): the fighter starts at the bottom edge under the pack's column, where no pack is yet, so the way up
  // crosses no other pack (a slow machine could otherwise still be crossing them after they are armed, and that would be a different answer). The flight into the pack is real.
  if (teleport) await frame.evaluate((c) => {
    const pack = window.HL_GAME.state.packs.find((p) => p.choice === c);
    if (pack) window.HL_GAME.test.place(pack.x, 300);
  }, target);
  await flyIntoPack(page, target);
  // the verdict of the server: a `pass` or a `fail`. It must be the expected one (flying past another pack on the way would be a different answer: say so at once)
  const other = type === 'pass' ? 'fail' : 'pass';
  const beforeOther = (await gameEvents(page)).filter((event) => event.type === other).length;
  try {
    await frame.waitForFunction(([t, n, o, m]) => window.HL_GAME.events.filter((event) => event.type === t).length > n || window.HL_GAME.events.filter((event) => event.type === o).length > m, [type, before, other, beforeOther], { timeout: 30000 });
  } catch (error) {
    const s = await gameState(page);
    throw new Error(`no verdict after flying into pack ${target} (right ${right}): ${JSON.stringify({ phase: s.phase, over: s.over, plane: s.plane, packs: s.packs, hp: s.hp, timeLeft: s.timeLeft })}`, { cause: error });
  }
  if ((await gameEvents(page)).filter((event) => event.type === other).length > beforeOther) throw new Error(`the fighter ate another pack on the way to pack ${target} (right ${right}): the game said ${other}`);
  return { qid, right, target, type, layout };
}

/** Ten right answers in a row from the first battle of a started run; resolves with what was eaten. */
export async function playAll(page) {
  const shots = [];
  for (let round = 1; round <= 10; round++) shots.push(await playRound(page, round));
  return shots;
}
