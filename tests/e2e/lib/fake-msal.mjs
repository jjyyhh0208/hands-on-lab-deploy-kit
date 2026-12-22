// A minimal stand-in for MSAL Browser (auth.js uses an existing `window.msal`): signed in as a given account and handing out a given access token
// from acquireTokenSilent — a dev-signed token when the API runs with AUTH_MODE=dev. Nothing here talks to Microsoft.
export const AUTH_CFG = { mode: 'entra', authority: 'https://dev-tenant.ciamlogin.com/', clientId: '00000000-0000-4000-8000-000000000001', scopes: ['api://hands-on-lab-dev/access_as_user'] };

/**
 * Runs IN THE PAGE before any script (context.addInitScript(fakeMsal, { token, account, signedIn })).
 * State lives in localStorage: fake.token (swap it to simulate expiry / a wrong role), fake.acct (signed in), fake.out (signed out on purpose).
 * window.__msalLog records constructor / token / login / logout calls.
 */
export function fakeMsal({ token, account, signedIn }) {
  const store = window.localStorage;
  store.setItem('fake.token', store.getItem('fake.token') ?? token);
  if (signedIn && !store.getItem('fake.out')) store.setItem('fake.acct', JSON.stringify(account));
  window.__msalLog = [];
  class PublicClientApplication {
    constructor(cfg) {
      window.__msalLog.push(['new', cfg.auth.clientId, cfg.auth.authority]);
      this.active = null;
      this.post = cfg.auth.postLogoutRedirectUri;
    }
    async initialize() {}
    async handleRedirectPromise() {
      return null;
    }
    getAllAccounts() {
      const raw = store.getItem('fake.acct');
      return raw ? [JSON.parse(raw)] : [];
    }
    getActiveAccount() {
      return this.active;
    }
    setActiveAccount(value) {
      this.active = value;
    }
    async acquireTokenSilent(request) {
      window.__msalLog.push(['token', (request.scopes || []).join(' ')]);
      if (!store.getItem('fake.acct')) throw Object.assign(new Error('login_required'), { errorCode: 'login_required' });
      return { accessToken: store.getItem('fake.token') };
    }
    async loginRedirect() {
      window.__msalLog.push(['login']);
    }
    async logoutRedirect() {
      window.__msalLog.push(['logout']);
      store.removeItem('fake.acct');
      store.setItem('fake.out', '1');
      location.assign(this.post);
    }
    async clearCache() {
      store.removeItem('fake.acct');
    }
  }
  window.msal = { PublicClientApplication };
}

/** The account object MSAL would hold for a minted user (see devauth.mintUser). */
export const msalAccount = (user) => ({ localAccountId: user.oid, homeAccountId: `${user.oid}.tenant`, username: user.email, name: 'Dev Learner', idTokenClaims: { email: user.email } });

/** A browser context of `env` whose config.js carries the Entra auth block and whose MSAL is the fake above. */
export async function learnerContext(env, user, { token = user.token, signedIn = true } = {}) {
  const context = await env.newContext();
  await context.route('**/assets/js/shared/config.js', (route) =>
    route.fulfill({ contentType: 'text/javascript', body: `window.HL_CONFIG = ${JSON.stringify({ apiBase: env.apiBase, timeoutMs: 10000, pollMs: 600, auth: AUTH_CFG })};` }),
  );
  await context.addInitScript(fakeMsal, { token, account: msalAccount(user), signedIn });
  return context;
}
