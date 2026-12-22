export const DB_KEY = 'hl.mock.db.v1';

/**
 * Mock mode shares ONE localStorage DB, and the student token slot (hl.student.token) is one per browser context,
 * so only one student can be driven through the UI. The other cast members are inserted straight into the mock DB
 * ("seeded") and kept online by a keep-alive installed on the instructor page only.
 * All direct DB writes here take the same Web Lock as the mock API (assets/js/shared/mock-api.js, DB_LOCK) so they cannot undo,
 * or be undone by, a request of another tab.
 */
const LOCK = 'hl.mock.db.lock';
export const installKeepAlive = (page) =>
  page.addInitScript(([key, lock]) => {
    setInterval(() => {
      navigator.locks.request(lock, () => {
        try {
          const raw = localStorage.getItem(key);
          if (!raw) return;
          const db = JSON.parse(raw);
          let changed = false;
          for (const p of Object.values(db.participants || {})) {
            if (p.keep) {
              p.lastSeenAt = Date.now() - 1500;
              changed = true;
            }
          }
          if (changed) localStorage.setItem(key, JSON.stringify(db));
        } catch {}
      });
    }, 1000);
  }, [DB_KEY, LOCK]);

export const seedParticipant = (page, { classId, nickname, done = 0, misses = 0, hints = 0 }) =>
  page.evaluate(
    ([key, lock, spec]) =>
      navigator.locks.request(lock, () => {
        const db = JSON.parse(localStorage.getItem(key));
        const id = `p_seed${Math.random().toString(36).slice(2, 8)}`;
        db.participants[id] = { id, classId: spec.classId, nickname: spec.nickname, joinedAt: Date.now(), lastSeenAt: Date.now(), misses: spec.misses, hints: spec.hints, done: spec.done, keep: true };
        localStorage.setItem(key, JSON.stringify(db));
        return id;
      }),
    [DB_KEY, LOCK, { classId, nickname, done, misses, hints }],
  );

export const patchParticipant = (page, nickname, patch) =>
  page.evaluate(
    ([key, lock, nick, patch]) =>
      navigator.locks.request(lock, () => {
        const db = JSON.parse(localStorage.getItem(key));
        const p = Object.values(db.participants).find((x) => x.nickname === nick);
        if (!p) throw new Error(`no participant ${nick}`);
        Object.assign(p, patch);
        localStorage.setItem(key, JSON.stringify(db));
      }),
    [DB_KEY, LOCK, nickname, patch],
  );