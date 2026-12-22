/*
 * Session policy for shared / rented laptops (docs/auth-entra.md "세션 정책(공용/대여 기기)"):
 *   - every login state lives in sessionStorage (MSAL's cache, the instructor key token, the mock session) — closing the browser signs out,
 *     a reload of the same tab keeps the session, a new tab starts signed out;
 *   - every new sign-in asks for the email + code again (MSAL prompt 'login'; sign-up 'create'), so a leftover Microsoft SSO cookie is ignored.
 * Entra itself is replaced by a fake `window.msal` that behaves like the real one where it matters here: its cache lives in the configured
 * cacheLocation, the redirect round trip returns through handleRedirectPromise, and "Microsoft" signs in silently from its SSO cookie unless
 * the request says prompt login/create. "Browser closed and reopened" = a new context restored from storageState (cookies + localStorage only).
 */
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { adminLogin, fastMockConfig, signIn, startE2E } from './helpers.mjs';

let env;
before(async () => {
  env = await startE2E({ classMode: false });
});
after(async () => env?.close());

const AUTH = { mode: 'entra', authority: 'https://contoso.ciamlogin.com/contoso.onmicrosoft.com', clientId: '00000000-0000-4000-8000-000000000001', scopes: ['api://00000000-0000-4000-8000-000000000002/access_as_user'] };
const noErrors = (errors) => assert.deepEqual(errors.filter((e) => !/127\.0\.0\.1:9|ERR_CONNECTION|Failed to fetch|network/i.test(e)), [], `콘솔/페이지 오류: ${errors.join(' | ')}`);

const liveConfig = (context, extra = {}) =>
  context.route('**/assets/js/shared/config.js', (route) =>
    route.fulfill({ contentType: 'text/javascript', body: `window.HL_CONFIG = ${JSON.stringify({ apiBase: 'http://127.0.0.1:9', timeoutMs: 1500, pollMs: 2000, auth: AUTH, ...extra })};` }),
  );

/** MSAL stand-in; see the header. Runs in the page before any script. */
function installFakeMsal(context) {
  return context.addInitScript(() => {
    const SSO_COOKIE = 'fake_idp_sso';
    const ACCOUNT = { localAccountId: '3f2c9a52-6d1e-4c1b-9d57-0a6c1f6f2a11', homeAccountId: 'home.tenant', username: 'Minji@Example.com', name: 'Minji', idTokenClaims: { email: 'Minji@Example.com' } };
    window.__msal = { configs: [], requests: [], logouts: 0 };
    class PublicClientApplication {
      constructor(config) {
        this.config = config;
        this.cache = window[config.cache.cacheLocation];
        window.__msal.configs.push(config);
      }
      async initialize() {}
      async handleRedirectPromise() {
        const pending = sessionStorage.getItem('fake.msal.interaction'); // MSAL's request state: always sessionStorage, survives the redirect in the same tab
        if (!pending || !location.hash.includes('code=fake_code')) return null;
        sessionStorage.removeItem('fake.msal.interaction');
        this.cache.setItem('fake.msal.account', JSON.stringify(ACCOUNT));
        return { account: ACCOUNT, state: JSON.parse(pending).state };
      }
      getAllAccounts() {
        const raw = this.cache.getItem('fake.msal.account');
        return raw ? [JSON.parse(raw)] : [];
      }
      getActiveAccount() {
        const raw = this.cache.getItem('fake.msal.active');
        return raw ? JSON.parse(raw) : null;
      }
      setActiveAccount(account) {
        if (account) this.cache.setItem('fake.msal.active', JSON.stringify(account));
        else this.cache.removeItem('fake.msal.active');
      }
      async acquireTokenSilent() {
        if (!this.cache.getItem('fake.msal.account')) throw Object.assign(new Error('login_required'), { errorCode: 'login_required' });
        return { accessToken: 'fake-access-token' };
      }
      async loginRedirect(request) {
        // Microsoft's side: its own SSO cookie signs the previous person in silently unless the request forces the email + code screen
        const sso = document.cookie.includes(`${SSO_COOKIE}=1`);
        const interactive = request.prompt === 'login' || request.prompt === 'create' || !sso;
        window.__msal.requests.push(request);
        sessionStorage.setItem('fake.msal.interaction', JSON.stringify({ state: request.state }));
        sessionStorage.setItem('fake.msal.lastSignIn', JSON.stringify({ prompt: request.prompt ?? null, interactive }));
        document.cookie = `${SSO_COOKIE}=1; path=/; max-age=86400`;
        location.assign(`${this.config.auth.redirectUri}?fake_idp=1#code=fake_code`); // a different query makes this a real navigation, like coming back from Microsoft
      }
      async logoutRedirect() {
        window.__msal.logouts += 1;
        this.cache.removeItem('fake.msal.account');
        this.cache.removeItem('fake.msal.active');
        document.cookie = `${SSO_COOKIE}=; path=/; max-age=0`; // Microsoft's sign-out page clears its session
        location.assign(this.config.auth.postLogoutRedirectUri);
      }
      async clearCache() {
        this.cache.removeItem('fake.msal.account');
        this.cache.removeItem('fake.msal.active');
      }
    }
    window.msal = { PublicClientApplication };
  });
}

async function entraPage(options = {}) {
  const ctx = await env.newPage(options);
  await liveConfig(ctx.context, options.config);
  await installFakeMsal(ctx.context);
  return ctx;
}

/** Signs in through the real login page; resolves on the page the sign-in returned to. */
async function signInEntra(page, { signUp = false } = {}) {
  await page.goto(`${env.base}/login/`);
  await page.locator(signUp ? '#msSignUp' : '#msSignIn').click();
  await page.waitForURL('**/challenges/');
}

const accountOf = (page) =>
  page.evaluate(async () => {
    const { auth } = await import('/assets/js/shared/auth.js');
    await auth.init();
    return auth.getAccount();
  });

/** localStorage keys a login could hide in (the mock database itself is the demo server, not a session). */
const loginKeysIn = (page, area) =>
  page.evaluate((name) => Object.keys(window[name]).filter((key) => /msal|token|auth|account|session|returnTo/i.test(key) && key !== 'hl.mock.db.v1'), area);

describe('session policy: Entra sign-in (MSAL)', () => {
  it('MSAL gets cacheLocation sessionStorage — a configured localStorage is ignored', async () => {
    const { page, errors } = await entraPage({ config: { auth: { ...AUTH, cacheLocation: 'localStorage' } } });
    await page.goto(`${env.base}/login/`);
    await page.locator('#msSignIn').waitFor();
    const { configs } = await page.evaluate(() => window.__msal);
    assert.equal(configs[0].cache.cacheLocation, 'sessionStorage');
    noErrors(errors);
  });

  it('a normal sign-in carries prompt "login", a sign-up carries "create"', async () => {
    for (const [signUp, prompt] of [[false, 'login'], [true, 'create']]) {
      const { page } = await entraPage();
      await signInEntra(page, { signUp });
      assert.equal(JSON.parse(await page.evaluate(() => sessionStorage.getItem('fake.msal.lastSignIn'))).prompt, prompt);
    }
  });

  it('after signing in nothing that looks like a login is in localStorage — token, account and return address are in sessionStorage only', async () => {
    const { page, errors } = await entraPage();
    await signInEntra(page);
    assert.equal((await accountOf(page)).email, 'minji@example.com');
    assert.deepEqual(await loginKeysIn(page, 'localStorage'), [], 'localStorage holds no login state');
    const session = await loginKeysIn(page, 'sessionStorage');
    assert.ok(session.includes('fake.msal.account'), `MSAL's cache is in sessionStorage: ${session}`);
    noErrors(errors);
  });

  it('a reload of the same tab keeps the login; a new tab and a restarted browser start signed out', async () => {
    const { page, context } = await entraPage();
    await signInEntra(page);
    await page.reload();
    assert.equal((await accountOf(page)).email, 'minji@example.com', 'reload keeps the session');

    const tab = await context.newPage();
    await tab.goto(`${env.base}/login/`);
    await tab.locator('#msSignIn').waitFor();
    assert.equal(await accountOf(tab), null, 'a new tab is signed out');
    await tab.close();

    // "browser closed and reopened": what survives is cookies (incl. the Microsoft SSO cookie) and localStorage — never sessionStorage
    const survived = await context.storageState();
    assert.ok(survived.cookies.some((c) => c.name === 'fake_idp_sso'), 'the SSO cookie outlives the browser');
    const reopened = await entraPage({ storageState: survived });
    await reopened.page.goto(`${env.base}/challenges/`);
    assert.equal(await accountOf(reopened.page), null, 'a reopened browser is signed out');
    await reopened.page.goto(`${env.base}/login/`);
    await reopened.page.locator('#msSignIn').waitFor();
  });

  it('the next person on the same browser must type email + code again: prompt "login" beats the leftover Microsoft SSO cookie', async () => {
    const first = await entraPage();
    await signInEntra(first.page);
    const survived = await first.context.storageState();

    const next = await entraPage({ storageState: survived });
    await signInEntra(next.page);
    const last = JSON.parse(await next.page.evaluate(() => sessionStorage.getItem('fake.msal.lastSignIn')));
    assert.deepEqual(last, { prompt: 'login', interactive: true }, 'the sign-in screen is shown even though the SSO cookie is still there');
  });

  it('after a local sign-out the next sign-in asks again, even with the Microsoft SSO cookie still in the browser', async () => {
    const { page } = await entraPage();
    await signInEntra(page);
    await page.evaluate(async () => (await import('/assets/js/shared/auth.js')).auth.signOut({ local: true }));
    assert.equal(await accountOf(page), null);
    assert.ok((await page.evaluate(() => document.cookie)).includes('fake_idp_sso=1'), 'the SSO cookie is still there');
    await page.goto(`${env.base}/login/`);
    await page.locator('#msSignIn').click();
    await page.waitForURL('**/challenges/');
    assert.deepEqual(JSON.parse(await page.evaluate(() => sessionStorage.getItem('fake.msal.lastSignIn'))), { prompt: 'login', interactive: true });
  });

  it('logging out still goes through the Microsoft sign-out and comes back to login/, signed out', async () => {
    const { page } = await entraPage();
    await signInEntra(page);
    await page.evaluate(async () => (await import('/assets/js/shared/auth.js')).auth.signOut());
    await page.waitForURL('**/login/');
    await page.locator('#msSignIn').waitFor();
    assert.equal(await accountOf(page), null);
    const left = await loginKeysIn(page, 'sessionStorage');
    assert.ok(!left.includes('fake.msal.account') && !left.includes('hl.auth.returnTo'), `nothing of the login is left after the sign-out: ${left}`);
  });

  it('login state a previous version left in localStorage is removed (mock session, MSAL cache, instructor/student tokens)', async () => {
    const { page, errors } = await entraPage();
    await page.addInitScript(() => {
      localStorage.setItem('msal.account.keys', '["x"]');
      localStorage.setItem('msal.token.keys.00000000-0000-4000-8000-000000000001', '{}');
      localStorage.setItem('hl.auth.mock', '{"email":"old@example.com"}');
      localStorage.setItem('hl.admin.token', '{"token":"old"}');
      localStorage.setItem('hl.student.token', '{"token":"old"}');
      localStorage.setItem('hl.theme', 'dark');
    });
    await page.goto(`${env.base}/login/`);
    await page.locator('#msSignIn').waitFor();
    const left = await page.evaluate(() => Object.keys(localStorage).filter((k) => k !== 'hl.theme' && k !== 'hl.mock.db.v1'));
    assert.deepEqual(left, []);
    assert.equal(await page.evaluate(() => localStorage.getItem('hl.theme')), 'dark', 'only login state is removed');
    noErrors(errors);
  });
});

describe('session policy: mock login and the instructor key', () => {
  it('the mock sign-in lives in sessionStorage: reload keeps it, a new tab / restarted browser does not', async () => {
    const { page, context } = await env.newPage();
    await fastMockConfig(context);
    await page.goto(`${env.base}/login/`);
    await signIn(page, 'minji@example.com');
    assert.deepEqual(await loginKeysIn(page, 'localStorage'), []);
    assert.ok((await loginKeysIn(page, 'sessionStorage')).includes('hl.auth.mock'));
    await page.reload();
    assert.equal((await accountOf(page)).email, 'minji@example.com');

    const tab = await context.newPage();
    await tab.goto(`${env.base}/login/`);
    await tab.locator('#email').waitFor();
    assert.equal(await accountOf(tab), null);

    const reopened = await env.newPage({ storageState: await context.storageState() });
    await fastMockConfig(reopened.context);
    await reopened.page.goto(`${env.base}/login/`);
    await reopened.page.locator('#email').waitFor();
    assert.equal(await accountOf(reopened.page), null);
  });

  it('the instructor key token is in sessionStorage only and asks for the key again in a new tab / after a restart', async () => {
    const { page, context } = await env.newPage();
    await page.goto(`${env.base}/admin/`);
    await adminLogin(page);
    await page.locator('#session').waitFor();
    assert.deepEqual(await loginKeysIn(page, 'localStorage'), [], 'no instructor token in localStorage');
    assert.ok((await loginKeysIn(page, 'sessionStorage')).includes('hl.admin.token'));
    await page.reload();
    await page.locator('#session').waitFor();

    const tab = await context.newPage();
    await tab.goto(`${env.base}/admin/`);
    await tab.locator('#adminKey').waitFor();

    const reopened = await env.newPage({ storageState: await context.storageState() });
    await reopened.page.goto(`${env.base}/admin/`);
    await reopened.page.locator('#adminKey').waitFor();
  });
});
