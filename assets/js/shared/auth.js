/*
 * Browser sign-in for the accounts feature (role `user`). One interface, two implementations:
 *
 *   mock   — HL_CONFIG.apiBase is empty (in-browser mock API) or HL_CONFIG.auth.mode === 'mock'. Email only, no passcode: the
 *            session lives in sessionStorage ("hl.auth.mock") and the access token is a mock-api.js user token.
 *   entra  — HL_CONFIG.auth.mode === 'entra': Microsoft Entra External ID through MSAL (redirect flow + PKCE). The library is
 *            vendored at assets/vendor/msal/msal-browser.min.js (or already on window.msal). MSAL keeps its own token cache;
 *            this module never writes tokens to our storage and getAccessToken() calls acquireTokenSilent every time.
 *
 * Session policy (docs/auth-entra.md "세션 정책(공용/대여 기기)"): every login state lives in sessionStorage only — MSAL's cache included
 * (cacheLocation is fixed, not configurable). Closing the tab/browser signs out, a reload keeps the session, a new tab starts signed out.
 * A new sign-in always asks for the email + code again: signIn sends `prompt: 'login'` (sign-up: 'create'), so a leftover Microsoft SSO
 * cookie is ignored, and the app never signs in silently on start (no ssoSilent).
 *
 * If the config or the vendored file is missing the page gets status().state === 'unconfigured' (never an exception) so it can show
 * a friendly "login is not configured" message.
 *
 *   await auth.init()                       // idempotent; completes a redirect sign-in; resolves { mode, state, account, returnTo, error }
 *   await auth.signIn({ email, returnTo })  // mock: signs in immediately; entra: redirects to Microsoft (prompt: 'login'; does not resolve)
 *   await auth.signIn({ signUp: true, … })  // same, but entra opens the sign-up flow (MSAL prompt: 'create'); mock: no difference
 *                                           // entra requests always carry extraQueryParameters ui_locales (HL_CONFIG.auth.uiLocales, default 'ko-KR')
 *   await auth.signOut({ returnTo })        // clears the session (entra: Microsoft sign-out redirect unless { local: true })
 *   auth.getAccount()                       // { id, email, name } | null (after init)
 *   await auth.getAccessToken({ forceRefresh }) // bearer token for api.account.* / api.challenges.*, or null
 */
import { siteUrl } from './registry.js';
import { isMock } from './token-store.js';

const MOCK_KEY = 'hl.auth.mock';
const RETURN_KEY = 'hl.auth.returnTo';
const MOCK_SESSION_MS = 7 * 24 * 60 * 60 * 1000;
const MSAL_URL = new URL('../../vendor/msal/msal-browser.min.js', import.meta.url).href;
export const DEFAULT_RETURN = 'challenges/';
export const WORK_ACCOUNT_MESSAGE = '회사 계정으로 가입하는 중 문제가 생겼어요. 휴대폰이나 다른 브라우저, 또는 다른 이메일로 다시 시도해 주세요.';

const cfg = () => window.HL_CONFIG?.auth ?? {};
const listeners = new Set();
const emit = () => listeners.forEach((fn) => fn(auth.getAccount()));

/** Earlier versions kept the login state in localStorage (it survived a browser restart): remove any leftovers (our mock session, MSAL's cache). */
function purgeLegacyLogin() {
  try {
    localStorage.removeItem(MOCK_KEY);
    for (const key of Object.keys(localStorage)) if (/^msal[.-]/i.test(key)) localStorage.removeItem(key);
  } catch {}
}

/**
 * Allow-list for `next` / `returnTo`: only paths inside this site (same origin, under the site root, never `login/` itself).
 * Returns the site-root-relative target (`challenges/`, `lab/?challenge=x`) or null.
 */
export function safeReturnTo(value, { root = siteUrl() } = {}) {
  if (typeof value !== 'string') return null;
  const raw = value.trim();
  if (!raw || raw.length > 600 || /[\\\u0000-\u001f\u007f]/.test(raw) || raw.startsWith('//')) return null;
  let url;
  let base;
  try {
    base = new URL(root);
    url = new URL(raw, base);
  } catch {
    return null;
  }
  if (url.origin !== base.origin || !url.pathname.startsWith(base.pathname)) return null;
  const rel = url.pathname.slice(base.pathname.length) + url.search + url.hash;
  return /^login(\/|$)/.test(rel) ? null : rel || './';
}

const stash = {
  set(value) {
    try {
      sessionStorage.setItem(RETURN_KEY, value);
    } catch {}
  },
  take() {
    try {
      const value = sessionStorage.getItem(RETURN_KEY);
      sessionStorage.removeItem(RETURN_KEY);
      return value;
    } catch {
      return null;
    }
  },
};

/* ───────── mock ───────── */

function readMock() {
  try {
    const session = JSON.parse(sessionStorage.getItem(MOCK_KEY));
    if (session?.email && session.sessionExpiresAt > Date.now()) return session;
  } catch {}
  return null;
}

async function mintMock(email) {
  const { userTokenFor } = await import('./mock-api.js');
  const minted = userTokenFor(email);
  return { email: minted.email, userId: minted.userId, token: minted.token, expiresAt: Date.parse(minted.expiresAt) };
}

const mockImpl = {
  mode: 'mock',
  async init() {
    purgeLegacyLogin();
    return { account: this.account(), returnTo: null };
  },
  account() {
    const session = readMock();
    return session ? { id: session.userId, email: session.email, name: null } : null;
  },
  async signIn({ email, returnTo, signUp: _signUp } = {}) {
    const address = String(email ?? '').trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address) || address.length > 254) throw Object.assign(new Error('이메일 주소를 확인해 주세요.'), { code: 'invalid_email' });
    const session = { ...(await mintMock(address)), sessionExpiresAt: Date.now() + MOCK_SESSION_MS };
    try {
      sessionStorage.setItem(MOCK_KEY, JSON.stringify(session));
    } catch {}
    emit();
    return { account: this.account(), returnTo: safeReturnTo(returnTo) };
  },
  async signOut() {
    try {
      sessionStorage.removeItem(MOCK_KEY);
    } catch {}
    emit();
  },
  async token({ forceRefresh = false } = {}) {
    const session = readMock();
    if (!session) return null;
    // like MSAL's silent renewal: the session outlives the one-hour token
    if (forceRefresh || session.expiresAt - Date.now() < 60000) {
      const renewed = { ...session, ...(await mintMock(session.email)) };
      try {
        sessionStorage.setItem(MOCK_KEY, JSON.stringify(renewed));
      } catch {}
      return renewed.token;
    }
    return session.token;
  },
};

/* ───────── entra (MSAL) ───────── */

let msalApp = null;
let msalReason = null;

const entraConfig = () => {
  const { authority, clientId, scopes } = cfg();
  return authority && clientId && Array.isArray(scopes) && scopes.length ? { authority, clientId, scopes } : null;
};

/** The sign-in page doubles as the redirect URI; always with a trailing slash (SWA serves /login and /login/ alike, Entra matches exactly). */
const redirectUri = () => {
  const configured = String(cfg().redirectUri || '').trim();
  const url = new URL(configured || siteUrl('login/'), location.href);
  if (!url.pathname.endsWith('/') && !/\.[a-z0-9]+$/i.test(url.pathname)) url.pathname += '/';
  return url.href;
};

function loadMsalScript() {
  if (window.msal?.PublicClientApplication) return Promise.resolve(window.msal);
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = MSAL_URL;
    script.async = true;
    script.onload = () => (window.msal?.PublicClientApplication ? resolve(window.msal) : reject(new Error('msal global missing')));
    script.onerror = () => reject(new Error('msal-browser.min.js 를 불러오지 못했어요.'));
    document.head.append(script);
  });
}

const safeDecode = (text) => {
  try {
    return decodeURIComponent(text.replace(/\+/g, ' '));
  } catch {
    return text;
  }
};

const friendlyError = (error) => {
  const text = [error?.errorCode, error?.subError, error?.errorMessage, error?.message].filter(Boolean).join(' ');
  // AADSTS50020: the sign-in was matched to an account of another Entra tenant (a company/school address). Company addresses do sign up in practice
  // (confirmed 2026-11-26), so the cause is not known: the message neither states one nor rules the address out, it only suggests another try.
  if (/AADSTS50020/i.test(text)) return { code: 'work_account', message: WORK_ACCOUNT_MESSAGE };
  const code = String(error?.errorCode || error?.code || '');
  if (/user_cancelled|access_denied|cancel/i.test(code)) return { code: 'cancelled', message: '로그인을 취소했어요. 다시 시도해 주세요.' };
  if (/interaction_in_progress/i.test(code)) return { code: 'busy', message: '로그인이 이미 진행 중이에요. 잠시 후 다시 시도해 주세요.' };
  if (/network|timeout|endpoints_resolution|no_network/i.test(code + String(error?.message))) return { code: 'network', message: '로그인 서버에 연결하지 못했어요. 잠시 후 다시 시도해 주세요.' };
  return { code: 'failed', message: '로그인을 마치지 못했어요. 다시 시도해 주세요.' };
};

const entraImpl = {
  mode: 'entra',
  lastError: null,
  async init() {
    if (!entraConfig()) {
      msalReason = 'no_config';
      return { account: null, returnTo: null };
    }
    let returnTo = null;
    try {
      const msal = await loadMsalScript();
      const { authority, clientId } = entraConfig();
      const knownAuthorities = cfg().knownAuthorities ?? (/\.ciamlogin\.com$/i.test(new URL(authority).host) ? [new URL(authority).host] : undefined);
      purgeLegacyLogin();
      msalApp = new msal.PublicClientApplication({
        auth: { clientId, authority, ...(knownAuthorities ? { knownAuthorities } : {}), redirectUri: redirectUri(), postLogoutRedirectUri: cfg().postLogoutRedirectUri || redirectUri(), navigateToLoginRequestUrl: false },
        // sessionStorage, always: the tokens and the account go away with the tab/browser (session policy above)
        cache: { cacheLocation: 'sessionStorage' },
      });
      await msalApp.initialize?.();
      // the error may come back in the redirect URL itself; keep the friendly explanation either way
      if (/AADSTS50020/i.test(safeDecode(location.hash + location.search))) this.lastError = friendlyError({ errorMessage: 'AADSTS50020' });
      try {
        const result = await msalApp.handleRedirectPromise();
        if (result?.account) {
          msalApp.setActiveAccount(result.account);
          const stashed = stash.take(); // always consumed: no return address is left behind in sessionStorage
          returnTo = safeReturnTo(result.state) ?? safeReturnTo(stashed);
        }
      } catch (error) {
        this.lastError = friendlyError(error);
      }
      if (!msalApp.getActiveAccount()) {
        const [first] = msalApp.getAllAccounts();
        if (first) msalApp.setActiveAccount(first);
      }
    } catch (error) {
      console.error('[auth] MSAL 를 시작하지 못했어요', error);
      msalApp = null;
      msalReason = 'vendor_missing';
    }
    return { account: this.account(), returnTo, error: this.lastError };
  },
  account() {
    const account = msalApp?.getActiveAccount();
    if (!account) return null;
    const claims = account.idTokenClaims ?? {};
    const candidate = claims.email || claims.preferred_username || account.username || '';
    return { id: String(account.localAccountId || account.homeAccountId || '').toLowerCase(), email: candidate.includes('@') ? candidate.toLowerCase() : null, name: account.name || null };
  },
  async signIn({ returnTo, email, signUp = false } = {}) {
    if (!msalApp) throw Object.assign(new Error('로그인이 아직 설정되지 않았어요.'), { code: 'unconfigured' });
    const target = safeReturnTo(returnTo);
    if (target) stash.set(target);
    try {
      await msalApp.loginRedirect({
        scopes: entraConfig().scopes,
        state: target ?? undefined,
        // Korean Microsoft screens
        extraQueryParameters: { ui_locales: String(cfg().uiLocales || 'ko-KR') },
        // 'create' opens the sign-up flow (a first-time email would otherwise get "account not found"); every other sign-in is 'login':
        // Microsoft shows the email + code screen even when a Microsoft SSO cookie of the previous person is still in this browser
        prompt: signUp ? 'create' : 'login',
        ...(email ? { loginHint: String(email).trim() } : {}),
      });
    } catch (error) {
      throw Object.assign(new Error(friendlyError(error).message), { code: friendlyError(error).code });
    }
    return new Promise(() => {}); // the browser is navigating away
  },
  async signOut({ local = false } = {}) {
    const account = msalApp?.getActiveAccount() ?? undefined;
    if (!msalApp) return;
    if (local) {
      if (msalApp.clearCache) await msalApp.clearCache({ account });
      else await msalApp.logoutRedirect({ account, onRedirectNavigate: () => false });
      msalApp.setActiveAccount(null);
      emit();
      return;
    }
    await msalApp.logoutRedirect({ account });
  },
  async token({ forceRefresh = false } = {}) {
    const account = msalApp?.getActiveAccount();
    if (!account) return null;
    try {
      const result = await msalApp.acquireTokenSilent({ scopes: entraConfig().scopes, account, forceRefresh });
      return result?.accessToken || null;
    } catch (error) {
      // interaction_required / login_required: the caller sends the user to the login page (no surprise redirect in the middle of an API call)
      console.warn('[auth] acquireTokenSilent', error?.errorCode || error);
      return null;
    }
  },
};

/* ───────── public interface ───────── */

const implementation = () => (isMock() || cfg().mode === 'mock' ? mockImpl : entraImpl);
let initPromise = null;

export const auth = {
  /** 'mock' | 'entra' */
  mode: () => implementation().mode,

  /** { mode, state: 'ready' | 'unconfigured', reason?: 'no_config' | 'vendor_missing' } — meaningful after init(). */
  status() {
    const impl = implementation();
    const ready = impl.mode === 'mock' || Boolean(msalApp);
    return { mode: impl.mode, state: ready ? 'ready' : 'unconfigured', ...(ready ? {} : { reason: msalReason ?? (entraConfig() ? 'vendor_missing' : 'no_config') }) };
  },

  init({ force = false } = {}) {
    if (force) initPromise = null;
    initPromise ??= implementation()
      .init()
      .then((result) => {
        return { ...auth.status(), account: auth.getAccount(), returnTo: result.returnTo ?? null, error: result.error ?? null };
      });
    return initPromise;
  },

  getAccount: () => implementation().account(),

  /** mock: { email, returnTo }; entra: { returnTo, email? (login hint) } — redirects away and never resolves. */
  async signIn(options = {}) {
    await auth.init();
    return implementation().signIn(options);
  },

  /** Resolves once the local session is gone. entra without { local: true } navigates to the Microsoft sign-out page. */
  async signOut(options = {}) {
    await auth.init();
    return implementation().signOut(options);
  },

  /** Bearer token for role `user`, or null (not signed in / interaction required). Called by api-client for every user call. */
  async getAccessToken(options = {}) {
    await auth.init();
    return implementation().token(options);
  },

  /** Subscribe to sign-in/out in this tab; returns the unsubscribe function. */
  onChange(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },
};

export const authLinks = {
  /** login/?next=<site-relative path>  (always with a trailing slash). */
  login: (next, extra = {}) => {
    const params = new URLSearchParams();
    const target = safeReturnTo(next);
    if (target && target !== DEFAULT_RETURN) params.set('next', target);
    for (const [key, value] of Object.entries(extra)) if (value) params.set(key, value);
    const query = params.toString();
    return siteUrl(`login/${query ? `?${query}` : ''}`);
  },
};
