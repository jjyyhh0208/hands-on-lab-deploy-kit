/*
 * Shared setup of the real-game browser tests (tests/player/game-real.e2e.mjs, game-device.e2e.mjs): the REAL API handlers (AUTH_MODE=dev, answer key
 * from api/src/game-keys) + the static site + a Chrome with the GPU (or the software renderer with HL_GAME_STUB=1) + learners signed in through the
 * fake MSAL. The tests read the answers from the server key file — the browser never has them.
 */
import { readFileSync } from 'node:fs';
import { chromium } from 'playwright';
import { apiJson } from '../e2e/lib/api.mjs';
import { devAuthEnv, makeDevKeys, mintUser } from '../e2e/lib/devauth.mjs';
import { startEnv } from '../e2e/lib/env.mjs';
import { AUTH_CFG, fakeMsal, msalAccount } from '../e2e/lib/fake-msal.mjs';

export const ID = 'ch-copilot-quiz-surfer';
export const KEY = JSON.parse(readFileSync(new URL('../../api/src/game-keys/ch-copilot-quiz-surfer.json', import.meta.url), 'utf8'));
export const ROUNDS = KEY.questions.length; // 15
export const PER = 150 / ROUNDS; // points of one round
export const answerOf = (qid) => KEY.questions.find((q) => q.id === qid).answer;
export const explanationOf = (qid) => KEY.questions.find((q) => q.id === qid).explanation;
export const TRACK_NAMES = ['코파일럿', '코워크', '코드', '오토파일럿'];

/** HL_GAME_STUB=1: no GPU needed — WebGL from the software renderer and the draw calls skipped (game logic, events and server flow stay real; ~6 min). */
export const STUB = process.env.HL_GAME_STUB === '1';
const ARGS = ['--no-first-run', '--disable-background-networking', '--ignore-gpu-blocklist', ...(STUB ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--enable-webgl'] : ['--enable-gpu-rasterization'])];

const skipDraw = () => {
  if (!location.pathname.includes('/game/')) return;
  for (const proto of [WebGL2RenderingContext.prototype, WebGLRenderingContext.prototype]) {
    for (const fn of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced', 'drawRangeElements']) if (proto[fn]) proto[fn] = () => {};
  }
};

export async function startGameEnv({ browserType = chromium, extraEnv = {} } = {}) {
  const keys = makeDevKeys();
  const env = await startEnv({ mode: 'real', ext: true, apiEnv: devAuthEnv(keys, extraEnv) });
  let browser;
  if (browserType === chromium) {
    for (const options of [process.env.PW_CHANNEL ? { channel: process.env.PW_CHANNEL } : null, { channel: 'chrome' }, { channel: 'msedge' }, {}].filter(Boolean)) {
      try {
        browser = await chromium.launch({ ...options, args: ARGS });
        break;
      } catch {}
    }
  } else {
    browser = await browserType.launch({});
  }
  if (!browser) throw new Error('브라우저를 실행할 수 없어요');
  const contexts = [];
  const call = (method, path, options = {}) => apiJson(env.apiBase, method, path, { origin: env.site.origin, ...options });
  const adminToken = (await call('POST', '/api/admin/login', { body: { key: env.adminKey } })).body.token;

  /** A signed-in learner in a fresh context; returns { page, user, context }. `device` = a Playwright device descriptor (e.g. an iPhone). */
  async function player({ viewport = { width: 1100, height: 760 }, scheme = 'light', touch = false, user = mintUser(keys), signedIn = true, routes, device } = {}) {
    const context = await browser.newContext({ viewport, colorScheme: scheme, deviceScaleFactor: 1, ...(touch ? { hasTouch: true, isMobile: true } : {}), ...(device ?? {}) });
    context.setDefaultTimeout(30000);
    contexts.push(context);
    await context.route('https://cdn.jsdelivr.net/**', (route) => route.fulfill({ status: 200, contentType: 'text/css', body: '' }).catch(() => {}));
    await context.route('**/assets/js/shared/config.js', (route) =>
      route.fulfill({ contentType: 'text/javascript', body: `window.HL_CONFIG = ${JSON.stringify({ apiBase: env.apiBase, timeoutMs: 10000, pollMs: 600, auth: AUTH_CFG })};` }).catch(() => {}),
    );
    await context.addInitScript(fakeMsal, { token: user.token, account: msalAccount(user), signedIn });
    if (STUB && browserType === chromium) await context.addInitScript(skipDraw);
    if (routes) await routes(context);
    const page = await context.newPage();
    page.errors = [];
    page.on('pageerror', (error) => page.errors.push(`pageerror: ${error.message}`));
    page.on('console', (message) => {
      if (message.type() === 'error' && !/Failed to load resource/.test(message.text())) page.errors.push(`console: ${message.text()}`);
    });
    return { page, user, context };
  }

  return {
    env,
    keys,
    browser,
    call,
    adminToken,
    player,
    mint: (options) => mintUser(keys, options),
    /** What the server holds for this learner: { run, ledger } for the game challenge. */
    async serverOf(user) {
      const detail = (await call('GET', `/api/admin/users/${user.oid}`, { token: adminToken })).body;
      return { row: detail.challenges?.find((c) => c.id === ID), points: detail.points };
    },
    async close() {
      await Promise.all(contexts.map((context) => context.close().catch(() => {})));
      await Promise.race([browser.close().catch(() => {}), new Promise((resolve) => setTimeout(resolve, 5000))]);
      await env.close();
    },
  };
}

export const gameFrame = (page) => page.frames().find((frame) => frame.url().includes('/game/index.html'));
export const gameEvents = (page) => gameFrame(page).evaluate(() => window.HL_GAME.events.map((event) => ({ ...event })));

/**
 * Gives a learner a partial best score on the real server without playing the game: `right` right rounds (at the pace the server's per-round floor wants —
 * about 4 s between rounds), then a wrong answer, which sends the run back to round 1. The server then holds bestRounds = `right` and a clean run.
 */
export async function seedBest(h, user, right = 2) {
  const call = (path, body) => h.call('POST', `/api/challenges/${ID}${path}`, { token: user.token, ...(body ? { body } : {}) });
  const attempt = (await call('/game/attempt')).body;
  const round = async (i, lane) => {
    const res = await call('/progress', { stepId: `1-1-${String(i + 1).padStart(2, '0')}`, actionIndex: 0, event: 'action', attempt: attempt.attempt, question: attempt.order[i], lane });
    if (res.status !== 200) throw new Error(`seed round ${i + 1}: ${res.status} ${JSON.stringify(res.body)}`);
  };
  for (let i = 0; i < right; i++) {
    if (i > 0) await new Promise((resolve) => setTimeout(resolve, 4100));
    await round(i, answerOf(attempt.order[i]));
  }
  await round(right, (answerOf(attempt.order[right]) + 1) % 4);
}

/** Opens the game page and waits until the game is ready and the server handed over the first question order (the start button is live). */
export async function openGame(page, base) {
  await page.goto(`${base}/lab/?challenge=${ID}`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.pl-game iframe');
  await page.waitForFunction(() => document.querySelector('.pl-game iframe')?.contentWindow?.HL_GAME?.events.some((event) => event.type === 'ready'), null, { timeout: 120000 });
  await gameFrame(page).waitForFunction(() => !document.getElementById('btn-start').disabled, null, { timeout: 30000 });
}

/** Waits for round `round`'s gate and answers it (the lane of the key, or the next lane when `wrong`) with the keyboard; resolves with the game's verdict event. */
export async function playRound(page, round, { wrong = false, lane } = {}) {
  const frame = gameFrame(page);
  await frame.waitForFunction((n) => window.HL_GAME.state.quizIndex === n - 1 && window.HL_GAME.state.quizActive, round, { timeout: 60000 });
  const qid = await frame.evaluate(() => window.HL_GAME.state.quizList[window.HL_GAME.state.quizIndex].qid);
  const right = answerOf(qid);
  const target = lane ?? (wrong ? (right + 1) % 4 : right);
  const type = target === right ? 'pass' : 'fail';
  const before = (await gameEvents(page)).filter((event) => event.type === type).length;
  await page.keyboard.press(String(target + 1));
  await frame.waitForFunction(([t, n]) => window.HL_GAME.events.filter((event) => event.type === t).length > n, [type, before], { timeout: 60000 });
  return { qid, right, target, type };
}
