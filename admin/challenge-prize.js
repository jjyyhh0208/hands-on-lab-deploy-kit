/*
 * Prize hand-out of one user ("상품 수령 완료" + memo) for the challenge admin: the save queue that the user list and the user drawer share.
 * No DOM here, so tests/pages/admin-challenges.model.test.mjs runs it in Node.
 *
 * The server is the only place the values live (PATCH /api/admin/users/{id}/prize, docs/api-contract.md 5절); nothing is kept in the browser.
 * A change is shown at once and sent in the background, one request per user at a time. If a save fails the change stays on screen with an error
 * and a retry — it never silently snaps back. A poll that was already on its way when a save settled must not overwrite the newer value.
 */

import { formatDate, formatTime } from '../assets/js/shared/format.js';

export const NOTE_MAX = 500;
export const NOTE_PAUSE_MS = 1200;
export const SAVED_MS = 2500;

/** The prize of an API row, detail or save response ({ prize }) or of a bare prize object; a server that does not know the field reads as "not received, no memo". */
export function prizeOf(source) {
  const raw = source && typeof source === 'object' && 'prize' in source ? source.prize : source;
  const pick = raw && typeof raw === 'object' ? raw : {};
  return { received: pick.received === true, receivedAt: pick.receivedAt ?? null, note: typeof pick.note === 'string' ? pick.note : '', updatedAt: pick.updatedAt ?? null };
}

/** Same normalisation as the server (NFC, CRLF → LF, trim) so "unsaved" compares like with like. */
export const normalizeNote = (text) => String(text ?? '').normalize('NFC').replace(/\r\n?/g, '\n').trim();

/** Plain-language reason for a failed save, always starting with what happened. Never includes the memo (the server does not echo it either). */
export function prizeErrorText(error) {
  const code = error?.code;
  if (error?.status === 401) return '저장하지 못했어요. 로그인이 만료됐어요. 다시 로그인해 주세요.';
  if (code === 'accounts_disabled') return '저장하지 못했어요. 계정 기능이 꺼져 있어요.';
  if (code === 'network' || code === 'timeout') return '저장하지 못했어요. 서버에 연결할 수 없어요. 네트워크를 확인해 주세요.';
  if (error?.status === 404) return '저장하지 못했어요. 사용자를 찾을 수 없어요. 이미 삭제됐을 수 있어요.';
  if (error?.status === 400 && error?.message) return `저장하지 못했어요. ${error.message}`;
  return '저장하지 못했어요. 잠시 후 다시 시도해 주세요.';
}

/**
 * save(userId, patch) → { prize }; onChange(userId) after every visible transition; onSaved(userId, prize) when the server confirmed a save
 * (the owner copies it into its row so the list shows the confirmed value once the entry is gone).
 */
export function createPrizeStore({ save, onChange = () => {}, onSaved = () => {}, savedMs = SAVED_MS, now = Date.now }) {
  const entries = new Map();
  const touched = new Map();
  let destroyed = false;

  const emit = (id) => {
    if (!destroyed) onChange(id);
  };
  const touch = (id) => touched.set(id, now());

  function entryFor(id, server) {
    let entry = entries.get(id);
    if (!entry) {
      entry = { id, base: prizeOf(server), want: {}, flight: false, status: 'idle', error: '', timer: null };
      entries.set(id, entry);
    }
    return entry;
  }

  /** What to show for a user: the confirmed value, overlaid with a change that is not confirmed yet. `server` = the value on the list row. */
  function view(id, server) {
    const entry = entries.get(id);
    if (!entry) return { ...prizeOf(server), status: 'idle', error: '', dirty: false, busy: false };
    return {
      ...entry.base,
      ...entry.want,
      status: entry.status,
      error: entry.error,
      dirty: Object.keys(entry.want).length > 0,
      busy: entry.status === 'saving',
    };
  }

  async function run(entry) {
    if (entry.flight || destroyed) return;
    for (;;) {
      for (const key of Object.keys(entry.want)) if (entry.want[key] === entry.base[key]) delete entry.want[key];
      const patch = { ...entry.want };
      if (!Object.keys(patch).length) break;
      entry.flight = true;
      let res;
      try {
        res = await save(entry.id, patch);
      } catch (error) {
        entry.flight = false;
        entry.status = 'error';
        entry.error = prizeErrorText(error);
        touch(entry.id);
        emit(entry.id);
        return;
      }
      entry.flight = false;
      entry.base = prizeOf(res);
      for (const key of Object.keys(patch)) if (entry.want[key] === patch[key]) delete entry.want[key];
      touch(entry.id);
      if (!destroyed) onSaved(entry.id, entry.base);
    }
    if (destroyed) return;
    entry.status = 'saved';
    entry.error = '';
    emit(entry.id);
    entry.timer = setTimeout(() => {
      if (entries.get(entry.id) !== entry || entry.status !== 'saved') return;
      entries.delete(entry.id);
      emit(entry.id);
    }, savedMs);
  }

  /** Records a change (`field` = 'received' | 'note') and saves it. A value that equals what is shown is ignored. */
  function set(id, field, value, server) {
    const next = field === 'note' ? normalizeNote(value) : value === true;
    if (view(id, server)[field] === next) return;
    const entry = entryFor(id, server);
    clearTimeout(entry.timer);
    entry.want[field] = next;
    entry.status = 'saving';
    entry.error = '';
    touch(id);
    emit(id);
    run(entry);
  }

  function retry(id) {
    const entry = entries.get(id);
    if (!entry || entry.status !== 'error') return;
    entry.status = 'saving';
    entry.error = '';
    emit(id);
    run(entry);
  }

  return {
    view,
    set,
    retry,
    /** Whether the user still has a change that is saving or failed. */
    pending: (id) => {
      const entry = entries.get(id);
      return Boolean(entry && (entry.status === 'saving' || entry.status === 'error'));
    },
    /** When this user's prize was last changed or confirmed here (0 = never); used to ignore a list response that started earlier. */
    touchedAt: (id) => touched.get(id) ?? 0,
    destroy() {
      destroyed = true;
      for (const entry of entries.values()) clearTimeout(entry.timer);
    },
  };
}

/**
 * A list response that was requested before a local save was confirmed describes the older state: keep the prize of the rows the instructor
 * just changed. `touchedAt(id)` = last local change (ms), `startedAt` = when the request was sent.
 */
export function keepNewerPrizes(fresh, previous, touchedAt, startedAt) {
  const before = new Map(previous.map((u) => [u.id, u]));
  return fresh.map((u) => {
    const old = before.get(u.id);
    return old && touchedAt(u.id) >= startedAt ? { ...u, prize: old.prize } : u;
  });
}

/**
 * With a prize filter on, a row whose state the instructor just changed would leave the list at the next refresh and shift the rows under the
 * cursor. Rows in `pinned` that the server no longer returns stay at their old position until the filter, search or sort changes.
 * Returns { users, ghosts } — `ghosts` are the ids that are only kept for this reason.
 */
export function keepPinned(fresh, previous, pinned) {
  if (!pinned.size) return { users: fresh, ghosts: new Set() };
  const present = new Set(fresh.map((u) => u.id));
  const users = [...fresh];
  const ghosts = new Set();
  previous.forEach((u, i) => {
    if (!pinned.has(u.id) || present.has(u.id)) return;
    users.splice(Math.min(i, users.length), 0, u);
    ghosts.add(u.id);
  });
  return { users, ghosts };
}

export const PRIZE_FILTERS = [
  { value: '', label: '전체' },
  { value: 'received', label: '수령 완료' },
  { value: 'pending', label: '미수령' },
];
export const prizeFilterLabel = (value) => PRIZE_FILTERS.find((f) => f.value === value)?.label ?? '';

/** Signature of what a row shows of the prize, so an unchanged row is not repainted. */
export const prizeSignature = (view) => [view.received, view.receivedAt ?? '', view.note, view.status, view.error].join('~');

/** '14:03' for today, '12.14 14:03' for another day. */
export function receivedClock(value, now = new Date()) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const time = formatTime(date);
  return date.toDateString() === now.toDateString() ? time : `${formatDate(date).slice(5)} ${time}`;
}
