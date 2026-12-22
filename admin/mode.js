/* Admin mode switch [클래스 | 챌린지]: which mode a URL / the stored choice means. Pure helpers (no DOM) so they can be unit-tested. */

export const MODE_KEY = 'hl.admin.mode';
export const MODES = ['class', 'challenge'];
export const MODE_LABELS = { class: '클래스', challenge: '챌린지' };

export const isMode = (value) => MODES.includes(value);

/**
 * Deep links to a class or a topic (?class= / ?lab=) always mean class mode, then ?mode=, then the remembered mode, then class.
 * `source` tells the caller whether the choice came from the address bar (and so should be remembered) or from storage.
 */
export function resolveMode(search = '', stored = null) {
  const params = new URLSearchParams(search);
  if (params.get('class') || params.get('lab')) return { mode: 'class', source: 'deeplink' };
  const wanted = params.get('mode');
  if (isMode(wanted)) return { mode: wanted, source: 'url' };
  return { mode: isMode(stored) ? stored : 'class', source: 'stored' };
}

/** The part of a class-mode address worth coming back to (?class=… / ?lab=…), else ''. */
export function classSearchOf(search = '') {
  const params = new URLSearchParams(search);
  const keep = new URLSearchParams();
  if (params.get('class')) keep.set('class', params.get('class'));
  else if (params.get('lab')) keep.set('lab', params.get('lab'));
  const text = keep.toString();
  return text ? `?${text}` : '';
}

/** Address for switching to `mode`: challenge → ?mode=challenge, class → the class view that was open before, else ?mode=class. */
export const searchForMode = (mode, lastClassSearch = '') => (mode === 'class' && lastClassSearch ? lastClassSearch : `?mode=${mode}`);

export function readStoredMode(storage = globalThis.localStorage) {
  try {
    const value = storage?.getItem(MODE_KEY);
    return isMode(value) ? value : null;
  } catch {
    return null;
  }
}

export function writeStoredMode(mode, storage = globalThis.localStorage) {
  try {
    storage?.setItem(MODE_KEY, mode);
  } catch {}
}

/** Roving-tabindex keyboard model of the segmented control: the mode an arrow / Home / End key moves to (null = not ours). */
export function modeForKey(key, current) {
  const i = Math.max(0, MODES.indexOf(current));
  if (key === 'ArrowRight' || key === 'ArrowDown') return MODES[(i + 1) % MODES.length];
  if (key === 'ArrowLeft' || key === 'ArrowUp') return MODES[(i - 1 + MODES.length) % MODES.length];
  if (key === 'Home') return MODES[0];
  if (key === 'End') return MODES[MODES.length - 1];
  return null;
}
