import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { startServer } from '../../tools/build/serve.mjs';
import { SYNTH_ID, brokenLab, manifestEntry, shotSvg, syntheticLab } from './fixtures.mjs';

export { assert };

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const EXT_DIR = `${ROOT}tests/fixtures/labs-ext/`;
const EXT_IDS = ['ch-ok', 'e2e-scroll'];
const EXT_TYPES = { '.json': 'application/json', '.png': 'image/png' };
const FAULT_TAIL = `
export async function handle(req) {
  const log = (window.__reqLog ||= { active: 0, max: 0, list: [] });
  log.active++;
  log.max = Math.max(log.max, log.active);
  try {
    if (window.__hlFault) throw new TypeError('Failed to fetch');
    // test knob: answer the next n challenge progress calls with 429 + Retry-After (the request is NOT processed)
    if (window.__hlRate && window.__hlRate.n > 0 && /\\/progress$/.test(req.path)) {
      window.__hlRate.n--;
      const limited = { status: 429, body: { error: '요청이 너무 많아요.', code: 'rate_limited', retryAfterSec: window.__hlRate.retryAfterSec || 1 } };
      log.list.push({ path: req.path, event: req.body && req.body.event, status: 429, code: 'rate_limited' });
      return limited;
    }
    const res = await __realHandle(req);
    log.list.push({ path: req.path, event: req.body && req.body.event, status: res.status, code: res.body && res.body.code });
    return res;
  } finally {
    log.active--;
  }
}`;

const LAUNCH_ARGS = ['--disable-gpu', '--no-first-run', '--disable-background-networking'];

/** Route handlers may run while a context is closing; never let that surface as an unhandled rejection. */
const safe = (fn) => async (route) => {
  try {
    await fn(route);
  } catch {}
};

async function launch() {
  const wanted = process.env.PW_CHANNEL;
  for (const options of [wanted ? { channel: wanted } : null, { channel: 'chrome' }, { channel: 'msedge' }, {}].filter(Boolean)) {
    try {
      return await chromium.launch({ ...options, args: LAUNCH_ARGS });
    } catch {}
  }
  throw new Error('브라우저를 실행할 수 없어요. `npx playwright install chromium` 을 실행해 보세요.');
}

export async function startEnv() {
  const server = await startServer(0, { classMode: true });
  const browser = await launch();
  const base = `http://localhost:${server.address().port}`;
  return {
    base,
    browser,
    async stop() {
      await Promise.race([browser.close().catch(() => {}), new Promise((r) => setTimeout(r, 5000))]);
      server.closeAllConnections?.();
      server.close();
    },
  };
}

/** New isolated context (own localStorage = own mock DB) with fixture/fault routes. */
export async function newContext(env, { scheme = 'light', viewport = { width: 1280, height: 860 }, pollMs = 2000, reducedMotion = 'no-preference', touch = false, config = {}, titles = {} } = {}) {
  const context = await env.browser.newContext({ viewport, colorScheme: scheme, reducedMotion, deviceScaleFactor: 1, ...(touch ? { hasTouch: true, isMobile: true } : {}) });
  context.setDefaultTimeout(15000);
  const on = (pattern, handler) => context.route(pattern, safe(handler));
  await on('https://cdn.jsdelivr.net/**', (route) => route.fulfill({ status: 200, contentType: 'text/css', body: '' }));
  await on('**/assets/js/shared/config.js', (route) =>
    route.fulfill({
      contentType: 'text/javascript',
      body: `window.HL_CONFIG = Object.assign({ apiBase: '', timeoutMs: 10000, pollMs: ${pollMs}, mockAdminKey: 'demo', mockLatencyMs: 15, features: { classMode: true } }, ${JSON.stringify(config)});`,
    }),
  );
  await on('**/assets/js/shared/mock-api.js', async (route) => {
    const response = await route.fetch();
    const body = (await response.text()).replace('export async function handle(', 'async function __realHandle(') + FAULT_TAIL;
    await route.fulfill({ response, body, headers: { ...response.headers(), 'content-type': 'text/javascript; charset=utf-8' } });
  });
  await on('**/labs/index.json', async (route) => {
    const real = JSON.parse(readFileSync(`${ROOT}labs/index.json`, 'utf8'));
    const ext = JSON.parse(readFileSync(`${EXT_DIR}index.json`, 'utf8')).labs.map((l) => (titles[l.id] ? { ...l, title: titles[l.id] } : l));
    real.labs = [...real.labs.filter((l) => l.id !== SYNTH_ID && !EXT_IDS.includes(l.id)), manifestEntry(syntheticLab), ...ext];
    await route.fulfill({ contentType: 'application/json', body: JSON.stringify(real) });
  });
  // contract fixtures (scrollable captures, a challenge) live in tests/fixtures/labs-ext, never under /labs; `titles` renames them (long-title layout tests)
  for (const id of EXT_IDS) {
    await on(`**/labs/${id}/**`, async (route) => {
      const rel = decodeURIComponent(new URL(route.request().url()).pathname).split(`/labs/`).pop();
      const file = `${EXT_DIR}${rel}`;
      if (!file.startsWith(EXT_DIR) || rel.includes('..') || !existsSync(file)) return route.fulfill({ status: 404, body: 'not found' });
      let body = readFileSync(file);
      if (titles[id] && rel.endsWith('/lab.json')) body = Buffer.from(JSON.stringify({ ...JSON.parse(body.toString('utf8')), title: titles[id] }));
      await route.fulfill({ status: 200, contentType: EXT_TYPES[extname(file)] ?? 'application/octet-stream', body });
    });
  }
  await on(`**/labs/${SYNTH_ID}/**`, async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/lab.json')) return route.fulfill({ contentType: 'application/json', body: JSON.stringify(syntheticLab) });
    return route.fulfill({ contentType: 'image/svg+xml', body: shotSvg(path.split('/').pop()) });
  });
  await on('**/labs/_broken/lab.json', (route) => route.fulfill({ contentType: 'application/json', body: JSON.stringify(brokenLab) }));
  return context;
}

export async function newPage(context) {
  const page = await context.newPage();
  page.errors = [];
  page.on('console', (m) => m.type() === 'error' && page.errors.push(m.text()));
  page.on('pageerror', (e) => page.errors.push(e.message));
  return page;
}

export async function open(page, env, path) {
  await page.goto(env.base + path, { waitUntil: 'domcontentloaded' });
}

/* ───────── player driving helpers ───────── */

export const root = (page) => page.locator('.pl');
export const hotspot = (page) => page.locator('.pl [data-pl="hotspot"]');
export const viewport = (page) => page.locator('.pl [data-pl="viewport"]');
export const dataset = (page) => page.evaluate(() => ({ ...document.querySelector('.pl')?.dataset }));

export async function waitPhase(page, phase, timeout = 15000) {
  await page.waitForFunction((p) => document.querySelector('.pl')?.dataset.phase === p, phase, { timeout });
}

export async function waitDone(page, done, timeout = 15000) {
  await page.waitForFunction((n) => document.querySelector('.pl')?.dataset.done === String(n) && document.querySelector('.pl')?.dataset.phase === 'play', done, { timeout });
}

export async function waitImg(page, part) {
  await page.waitForFunction((p) => document.querySelector('.pl [data-pl="viewport"] img')?.getAttribute('src')?.includes(p), part);
}

export async function readyHotspot(page) {
  await page.waitForFunction(() => {
    const node = document.querySelector('.pl [data-pl="hotspot"]');
    const view = document.querySelector('.pl [data-pl="viewport"]');
    return node && node.dataset.state !== 'done' && view && !view.classList.contains('is-locked') && !view.classList.contains('is-busy');
  });
}

/** Click the current target (button hotspot). */
export async function hit(page) {
  await readyHotspot(page);
  await hotspot(page).first().click();
}

/** Click at captured-pixel coordinates inside the stage viewport. */
export async function clickAt(page, x, y, vp = { w: 1280, h: 720 }) {
  const box = await viewport(page).boundingBox();
  await page.mouse.click(box.x + (x / vp.w) * box.width, box.y + (y / vp.h) * box.height);
}

export async function counters(page) {
  return page.evaluate(() => ({
    misses: Number(document.querySelector('[data-pl="misses"] b')?.textContent ?? NaN),
    hints: Number(document.querySelector('[data-pl="hints"] b')?.textContent ?? NaN),
  }));
}

export async function typeInto(page, text, { enter = false } = {}) {
  const field = page.locator('.pl [data-pl="input"]');
  await field.waitFor({ state: 'visible' });
  await field.fill(text);
  if (enter) await field.press('Enter');
}

export const events = (page) => page.evaluate(() => window.__events ?? []);
export const reqLog = (page) => page.evaluate(() => window.__reqLog ?? { list: [], max: 0 });

/* ───────── scroll regions (action.scroll) ───────── */

export const scrollWin = (page) => page.locator('.pl [data-pl="scroll-win"]');
export const scroller = (page) => page.locator('.pl [data-pl="scroller"]');

/**
 * The scroller as the learner sees it: scrollTop and sizes in css px, `top`/`viewH` in content px (what the lab's coordinates mean), the scale between them.
 * `box` is action.scroll.box (its width is the content width in px).
 */
export async function scrollInfo(page, box) {
  return page.evaluate((boxW) => {
    const win = document.querySelector('.pl [data-pl="scroll-win"]');
    const view = win?.querySelector('[data-pl="scroller"]');
    if (!win || !view) return null;
    const scale = view.clientWidth / boxW;
    const r = win.getBoundingClientRect();
    return {
      scrollTop: view.scrollTop,
      clientWidth: view.clientWidth,
      clientHeight: view.clientHeight,
      scrollHeight: view.scrollHeight,
      max: view.scrollHeight - view.clientHeight,
      scale,
      top: view.scrollTop / scale,
      viewH: view.clientHeight / scale,
      rect: { x: r.x, y: r.y, w: r.width, h: r.height },
      cue: win.querySelector('[data-pl="scroll-cue"]')?.classList.contains('is-gone') === false,
      arrow: (() => {
        const a = win.querySelector('[data-pl="scroll-arrow"]');
        return a && !a.hidden ? a.dataset.dir : null;
      })(),
      more: win.dataset.more ?? '',
    };
  }, box[2]);
}

/** Mouse-wheel over the scroll window by `dy` css px (the way a learner scrolls with a mouse). */
export async function wheelScroll(page, dy) {
  const r = await scrollWin(page).boundingBox();
  await page.mouse.move(r.x + r.width / 2, r.y + r.height / 2);
  await page.mouse.wheel(0, dy);
}

/** Scrolls with the wheel until content-px `top` is at the window's top edge (±tol px); returns the final info. Fails when it cannot get there. */
export async function wheelTo(page, box, top, { tol = 3, steps = 60 } = {}) {
  for (let i = 0; i < steps; i++) {
    const info = await scrollInfo(page, box);
    const delta = (top - info.top) * info.scale;
    if (Math.abs(info.top - top) <= tol || (top >= info.max / info.scale - tol && info.scrollTop >= info.max - 1) || (top <= tol && info.scrollTop <= 1)) return info;
    await wheelScroll(page, Math.max(-400, Math.min(400, delta)));
    await page.waitForTimeout(40);
  }
  return scrollInfo(page, box);
}

/** Wheel-scrolls so that the content-px rectangle [x,y,w,h] sits comfortably inside the window (centred when it fits). Never presses anything. */
export async function scrollInto(page, box, rect) {
  const info = await scrollInfo(page, box);
  const want = Math.max(0, rect[1] + rect[3] / 2 - info.viewH / 2);
  return wheelTo(page, box, Math.min(want, info.max / info.scale));
}

/** Mock-API access from any page on the origin (shares localStorage with the player). */
export function apiCall(page, fn, arg) {
  return page.evaluate(
    async ({ src, arg }) => {
      const { api } = await import('/assets/js/shared/api-client.js');
      // eslint-disable-next-line no-new-func
      return new Function('api', 'arg', `return (${src})(api, arg)`)(api, arg);
    },
    { src: fn.toString(), arg },
  );
}
