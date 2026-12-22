import { getToken } from '../js/shared/api-client.js';

const soloKey = (labId) => `hl.player.solo.v1.${labId}`;
const classKey = (participantId) => `hl.player.class.v1.${participantId}`;

function read(key) {
  try {
    return JSON.parse(localStorage.getItem(key));
  } catch {
    return null;
  }
}
function write(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {}
}

const sane = (saved, model) => saved && Number.isInteger(saved.done) && saved.done >= 0 && saved.done <= model.total && typeof saved.stats === 'object';

/** Solo progress: { v, version, done, stats, updatedAt }. A saved state from a different lab version is dropped when its size no longer fits. */
export function loadSolo(model) {
  const saved = read(soloKey(model.lab.id));
  if (!sane(saved, model) || saved.total !== model.total) return null;
  return { done: saved.done, stats: saved.stats };
}

export function saveSolo(model, { done, stats }) {
  write(soloKey(model.lab.id), { v: 1, version: model.lab.version, total: model.total, done, stats, updatedAt: Date.now() });
}

export function clearSolo(labId) {
  try {
    localStorage.removeItem(soloKey(labId));
  } catch {}
}

/** Class mode keeps only timing/miss stats locally; the server owns progress. */
export function loadClassStats(participantId) {
  return read(classKey(participantId))?.stats ?? undefined;
}

export function saveClassStats(participantId, stats) {
  write(classKey(participantId), { v: 1, stats, updatedAt: Date.now() });
}

export const hasStudentToken = () => Boolean(getToken('student'));

/* Challenge mode keeps only this run's timing/miss stats, per tab (sessionStorage): the server owns progress and points, and a shared browser must not leak a run to the next account. */
const challengeKey = (challengeId) => `hl.player.challenge.v1.${challengeId}`;
export function loadChallengeStats(challengeId) {
  try {
    return JSON.parse(sessionStorage.getItem(challengeKey(challengeId)))?.stats ?? undefined;
  } catch {
    return undefined;
  }
}
export function saveChallengeStats(challengeId, stats) {
  try {
    sessionStorage.setItem(challengeKey(challengeId), JSON.stringify({ v: 1, stats, updatedAt: Date.now() }));
  } catch {}
}
export function clearChallengeStats(challengeId) {
  try {
    sessionStorage.removeItem(challengeKey(challengeId));
  } catch {}
}
