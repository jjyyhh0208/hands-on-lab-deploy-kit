/*
 * Public runtime configuration. Never put secrets here — this file is shipped to the browser.
 *
 * apiBase: origin of the Azure Functions app, e.g. "https://hands-on-lab-api.azurewebsites.net".
 *          Leave empty ("") to run against the in-browser mock API (assets/js/shared/mock-api.js).
 *
 * auth (accounts + challenges; assets/js/shared/auth.js) — all values are public identifiers, never secrets:
 *   mode:        'entra' (Microsoft Entra External ID through MSAL) | 'mock' (email-only fake login; implied while apiBase is empty).
 *                Omit `auth` and set apiBase and the login page shows "로그인이 아직 설정되지 않았어요".
 *   authority:   Entra External ID authority, e.g. "https://<tenant>.ciamlogin.com/<tenant>.onmicrosoft.com".
 *   clientId:    application (client) ID of the SPA app registration.
 *   scopes:      array with the API scope the access token is requested for, e.g. ["api://<api-app-client-id>/access_as_user"].
 *   redirectUri: optional, default <site>/login/ — register exactly this URL (with the trailing slash) as a SPA redirect URI.
 *   postLogoutRedirectUri: optional, default = redirectUri.
 *   knownAuthorities: optional; derived from authority for *.ciamlogin.com.
 *   uiLocales:   optional, language of the Microsoft screens (ui_locales), default 'ko-KR'.
 *   (cacheLocation is not configurable any more: the login state always lives in sessionStorage — closing the tab/browser signs out.
 *    See docs/auth-entra.md "세션 정책(공용/대여 기기)".)
 *
 * features (UI switches; public, never secrets):
 *   classMode:   false (default) hides the class ("핸즈온") screens: the portal shows the challenge hub only, the instructor screen shows
 *                only the challenge status, /join/ and class/solo lab addresses lead to the challenge hub. The code and the live class data stay;
 *                set true to bring the class screens back. The build writes it with `build-site.mjs --class-mode on|off` (or CLASS_MODE=on|off).
 *
 * Mock-only test knobs (read by mock-api.js): mockAdminKey, mockLatencyMs, mockHelpMinIntervalMs,
 *   mockChallengeMinSecondsPerAction (too_fast floor, default 0.8, 0 = off), mockAccounts ('off' → 404 accounts_disabled).
 */
window.HL_CONFIG = {
  apiBase: '',
  timeoutMs: 10000,
  pollMs: 2000,
  mockAdminKey: 'demo',
  mockLatencyMs: 120,
  features: { classMode: false },
  // auth: { mode: 'entra', authority: '', clientId: '', scopes: [], redirectUri: '' },
};
