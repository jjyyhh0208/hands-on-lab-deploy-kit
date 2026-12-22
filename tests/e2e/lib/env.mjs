import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { buildSite } from '../../../tools/build/build-site.mjs';
import { startRealApi } from './api.mjs';
import { ROOT, startSite } from './site.mjs';

const LAUNCH_ARGS = ['--disable-gpu', '--no-first-run', '--disable-background-networking', '--no-proxy-server'];
/* The dev machine/CI runner may be busy (parallel Chrome sessions): first navigations can take 20s+. */
const DEFAULT_TIMEOUT = Number(process.env.E2E_TIMEOUT_MS) || 30000;

export async function launchBrowser() {
  const wanted = process.env.PW_CHANNEL;
  for (const options of [wanted ? { channel: wanted } : null, { channel: 'chrome' }, { channel: 'msedge' }, {}].filter(Boolean)) {
    try {
      return await chromium.launch({ ...options, args: LAUNCH_ARGS });
    } catch {}
  }
  throw new Error('브라우저를 실행할 수 없어요. `npx playwright install chromium` 을 실행해 보세요.');
}

/** Route handlers may still run while a context closes; never let that surface as an unhandled rejection. */
const safe = (fn) => async (route) => {
  try {
    await fn(route);
  } catch {}
};

export const configScript = ({ apiBase, pollMs, classMode = true }) =>
  `window.HL_CONFIG = { apiBase: ${JSON.stringify(apiBase)}, timeoutMs: 10000, pollMs: ${pollMs}, mockAdminKey: 'demo', mockLatencyMs: 10, features: { classMode: ${classMode} } };`;

/**
 * One test environment = static site (optionally under a sub-path) + API (browser mock OR the real handlers) + browser.
 *  mode 'mock'  → HL_CONFIG.apiBase is empty; every page must share ONE browser context (the mock DB is localStorage).
 *  mode 'real'  → HL_CONFIG.apiBase = `npm run dev:local` origin; every actor gets its own context.
 * `site: { root, prefix, fixtures }` picks what is served (e.g. the built dist under /hands-on-lab/).
 * `injectConfig: false` keeps the served config.js untouched (used to verify a built site's own config).
 * `ext: true` also serves/lists tests/fixtures/labs-ext (the synthetic challenge ch-ok); `apiEnv` extends the real API's environment (e.g. AUTH_MODE=dev).
 */
export async function startEnv({ mode = 'mock', site: siteOptions = {}, built = null, injectConfig = true, pollMs = 600, extraOrigins = [], ext = false, apiEnv = {} } = {}) {
  let dist = null;
  if (built) {
    // Serve the *built* site (same output as the Pages workflow / preview bundle) under a project-site sub-path.
    dist = join(ROOT, '.tmp', 'e2e', `site-${process.pid}-${Date.now()}`);
    siteOptions = { ...siteOptions, root: dist, prefix: built.prefix ?? '' };
    injectConfig = false;
  }
  const site = await startSite({ ext, ...siteOptions });
  const browser = await launchBrowser();
  const contexts = [];
  let api = null;
  if (mode === 'real') api = await startRealApi({ origins: [site.origin, ...extraOrigins], ext, env: apiEnv });
  if (built) buildSite({ out: dist, apiBase: api?.base ?? '', designSystem: built.designSystem ?? true, classMode: built.classMode ?? true });

  const apiBase = api?.base ?? '';
  const adminKey = api?.adminKey ?? 'demo';

  const env = {
    mode,
    site,
    dist,
    base: site.base,
    api,
    adminKey,
    apiBase,
    browser,
    async newContext({ scheme = 'light', viewport = { width: 1280, height: 860 }, reducedMotion = 'no-preference', pollMs: poll = pollMs } = {}) {
      const context = await browser.newContext({ viewport, colorScheme: scheme, reducedMotion, deviceScaleFactor: 1 });
      context.setDefaultTimeout(DEFAULT_TIMEOUT);
      await context.route('https://cdn.jsdelivr.net/**', safe((route) => route.fulfill({ status: 200, contentType: 'text/css', body: '' })));
      if (injectConfig) {
        await context.route('**/assets/js/shared/config.js', safe((route) => route.fulfill({ contentType: 'text/javascript', body: configScript({ apiBase, pollMs: poll }) })));
      }
      contexts.push(context);
      return context;
    },
    /** New page with console/pageerror capture. Known-noise (failed resource loads reported by the browser for 4xx) is kept separate. */
    async newPage(context, { name = 'page' } = {}) {
      const page = await context.newPage();
      page.setDefaultTimeout(DEFAULT_TIMEOUT);
      page.errors = [];
      page.http = [];
      page.on('pageerror', (error) => page.errors.push(`[${name}] pageerror: ${error.message}`));
      page.on('console', (msg) => {
        if (msg.type() === 'error' && !/Failed to load resource/.test(msg.text())) page.errors.push(`[${name}] console: ${msg.text()}`);
      });
      page.on('response', (res) => {
        if (res.status() >= 400) page.http.push(`${res.status()} ${res.request().method()} ${res.url()}`);
      });
      return page;
    },
    async close() {
      await Promise.all(contexts.map((context) => context.close().catch(() => {})));
      await Promise.race([browser.close().catch(() => {}), new Promise((resolve) => setTimeout(resolve, 5000))]);
      await api?.stop();
      site.close();
      if (dist) rmSync(dist, { recursive: true, force: true });
    },
  };
  return env;
}

export const modesFromEnv = (fallback = ['mock', 'real']) => {
  const wanted = (process.env.E2E_API ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  return wanted.length ? fallback.filter((mode) => wanted.includes(mode)) : fallback;
};
