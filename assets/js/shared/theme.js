import { icon } from './icons.js';

const KEY = 'hl.theme';
const PREFS = ['light', 'system', 'dark'];

export function getThemePref() {
  try {
    const stored = localStorage.getItem(KEY);
    return PREFS.includes(stored) ? stored : 'system';
  } catch {
    return 'system';
  }
}

export function applyTheme(pref = getThemePref()) {
  const root = document.documentElement;
  if (pref === 'light' || pref === 'dark') root.setAttribute('data-theme', pref);
  else root.removeAttribute('data-theme');
}

export function setThemePref(pref) {
  if (!PREFS.includes(pref)) pref = 'system';
  try {
    if (pref === 'system') localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, pref);
  } catch {}
  applyTheme(pref);
  window.dispatchEvent(new CustomEvent('hl:theme', { detail: { pref } }));
}

export function isDark() {
  const attr = document.documentElement.getAttribute('data-theme');
  if (attr) return attr === 'dark';
  return window.matchMedia('(prefers-color-scheme: dark)').matches;
}

const LABELS = { light: '라이트', system: '시스템', dark: '다크' };
const ICONS = { light: 'sun', system: 'monitor', dark: 'moon' };

/** Renders a light / system / dark segmented control into `container`. */
export function mountThemeToggle(container) {
  const host = typeof container === 'string' ? document.querySelector(container) : container;
  if (!host) return null;
  host.classList.add('hl-tabs');
  host.setAttribute('role', 'group');
  host.setAttribute('aria-label', '화면 테마');
  host.innerHTML = PREFS.map(
    (pref) =>
      `<button type="button" class="hl-tab hl-tab--icon" data-theme-pref="${pref}" title="${LABELS[pref]}" aria-label="${LABELS[pref]}" aria-pressed="false">${icon(ICONS[pref])}</button>`,
  ).join('');
  const sync = () => {
    const current = getThemePref();
    host.querySelectorAll('[data-theme-pref]').forEach((btn) => {
      const active = btn.dataset.themePref === current;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', String(active));
    });
  };
  host.addEventListener('click', (event) => {
    const btn = event.target.closest('[data-theme-pref]');
    if (btn) setThemePref(btn.dataset.themePref);
  });
  window.addEventListener('hl:theme', sync);
  sync();
  return host;
}

applyTheme();
