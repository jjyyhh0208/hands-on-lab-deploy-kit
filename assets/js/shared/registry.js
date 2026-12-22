const ROOT = new URL('../../../', import.meta.url);
const ID_RE = /^_?[a-z0-9][a-z0-9-]*$/;

export const siteUrl = (path = '') => new URL(path, ROOT).href;

let indexPromise = null;
const labCache = new Map();

async function getJson(url) {
  const res = await fetch(url, { cache: 'no-cache' });
  if (!res.ok) throw new Error(`${res.status} ${res.statusText}: ${url}`);
  return res.json();
}

/** labs/index.json → { labs: [{ id, title, subtitle, version, status, thumbnail, sections[], totals }] } */
export function loadIndex({ force = false } = {}) {
  if (force || !indexPromise) indexPromise = getJson(siteUrl('labs/index.json')).catch((e) => ((indexPromise = null), Promise.reject(e)));
  return indexPromise;
}

export async function loadLab(id, { force = false } = {}) {
  if (!ID_RE.test(id)) throw new Error(`Invalid lab id: ${id}`);
  if (force || !labCache.has(id)) labCache.set(id, getJson(siteUrl(`labs/${id}/lab.json`)).catch((e) => (labCache.delete(id), Promise.reject(e))));
  return labCache.get(id);
}

export const labAssetUrl = (labId, relativePath) => siteUrl(`labs/${labId}/${relativePath}`);

export async function findLabMeta(id) {
  const index = await loadIndex();
  return index.labs.find((lab) => lab.id === id) ?? null;
}

/*
 * labs/index.json mixes plain labs and challenges (`kind: "challenge"`, docs/lab-contract.md). Challenges are never class material:
 * every class-facing list (portal topics, join, admin class creation) must go through classLabs()/loadClassLabs().
 */
export const isChallenge = (entry) => (entry?.kind ?? 'lab') === 'challenge';
export const classLabs = (labs) => (labs ?? []).filter((lab) => !isChallenge(lab));
export const challengeLabs = (labs) => (labs ?? []).filter(isChallenge);
export const loadClassLabs = async (options) => classLabs((await loadIndex(options)).labs);

/** Canonical entry URLs (kept here so every page links the same way). */
export const labLinks = (labId) => ({
  join: siteUrl(`join/?lab=${encodeURIComponent(labId)}`),
  admin: siteUrl(`admin/?lab=${encodeURIComponent(labId)}`),
  solo: siteUrl(`lab/?lab=${encodeURIComponent(labId)}`),
  /** Challenge player (login required). */
  challenge: siteUrl(`lab/?challenge=${encodeURIComponent(labId)}`),
});

/** Hub and login are directories: always linked with a trailing slash (SWA treats /login and /login/ alike, redirect URIs match exactly). */
export const pageLinks = {
  hub: () => siteUrl('challenges/'),
  login: () => siteUrl('login/'),
};
