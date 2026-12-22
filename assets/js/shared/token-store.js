/*
 * Instructor / student bearer tokens. Session policy (docs/auth-entra.md "세션 정책"): they live in sessionStorage only — closing the tab or
 * the browser signs out, a reload of the same tab keeps the session, a new tab starts signed out. Never localStorage: a shared or rented
 * laptop must not hand the next person a logged-in session.
 */
const KEYS = { admin: 'hl.admin.token', student: 'hl.student.token' };
const memory = {};

export const isMock = () => !String(window.HL_CONFIG?.apiBase || '').trim();

/** Earlier versions kept these in localStorage (surviving a browser restart): remove any leftovers once. */
function purgeLegacy() {
  try {
    for (const key of Object.values(KEYS)) localStorage.removeItem(key);
  } catch {}
}
purgeLegacy();

function read(role) {
  try {
    const raw = sessionStorage.getItem(KEYS[role]);
    if (raw) return JSON.parse(raw);
  } catch {}
  return memory[role] ?? null;
}

export function setToken(role, token, expiresAt = null) {
  const value = { token, expiresAt };
  memory[role] = value;
  try {
    sessionStorage.setItem(KEYS[role], JSON.stringify(value));
  } catch {}
}

export function clearToken(role) {
  delete memory[role];
  try {
    sessionStorage.removeItem(KEYS[role]);
  } catch {}
}

/** ISO expiry of the stored token (null when none) — the instructor topbar clock reads it. */
export const tokenExpiry = (role) => read(role)?.expiresAt ?? null;

/** Returns the bearer token for 'admin' | 'student', or null when missing/expired. */
export function getToken(role) {
  const stored = read(role);
  if (!stored?.token) return null;
  if (stored.expiresAt && Date.parse(stored.expiresAt) <= Date.now()) {
    clearToken(role);
    return null;
  }
  return stored.token;
}

export const hasToken = (role) => getToken(role) !== null;
