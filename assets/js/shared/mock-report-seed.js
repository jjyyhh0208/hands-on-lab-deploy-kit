/*
 * Demo data for the instructor report in the local (mock) API: a two-day event with made-up people, runs, scores and activity events, so the report page
 * (admin/report.js) and the share page can be looked at and tested without a server. Mock only — the names and e-mail addresses below are invented
 * and the same seed always gives the same data. Rows use the mock DB shapes of mock-api.js (times in ms).
 */

const HOUR = 3_600_000;
const MIN = 60_000;

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * @param {{ labs: {id:string, kind:'click'|'game'|'exam', points:number, total:number, version:string}[],
 *           questions?: Record<string, number[]>, idFor: (email:string) => string, base?: number, users?: number, seed?: number, power?: number }} options
 *   `power`: how many of the LAST users are heavy players who try many challenges and finish most of them (default 0 = none; the other users' data does not change with it).
 * @returns {{ users: object, challengeProgress: object, pointLedger: object, userPrizes: object, activity: object[] }}
 */
export function demoReportData({ labs, questions = {}, idFor, base = Date.now(), users = 64, seed = 20261215, power = 0 }) {
  const rand = rng(seed);
  const pick = (list) => list[Math.floor(rand() * list.length)];
  const out = { users: {}, challengeProgress: {}, pointLedger: {}, userPrizes: {}, activity: [] };
  const iso = (ms) => new Date(ms).toISOString();
  let seq = 0;
  // the rows of api/src/activity.ts: day = Korean date (partition), id = <ISO time>-<seq><random> (row key)
  const event = (userId, type, at, extra = {}) =>
    out.activity.push({
      day: new Date(at + 9 * HOUR).toISOString().slice(0, 10),
      id: `${iso(at)}-${(seq++).toString(36).padStart(3, '0')}${Math.floor(rand() * 0xffffff).toString(16).padStart(6, '0')}`,
      userId,
      type,
      at: iso(at),
      challengeId: '',
      qid: null,
      correct: null,
      value: null,
      seconds: null,
      result: '',
      ...extra,
    });
  const dayStart = base - 30 * HOUR;
  const completions = new Map();

  for (let i = 0; i < users; i++) {
    const email = `sample${String(i + 1).padStart(2, '0')}@example.com`;
    const id = idFor(email);
    const wave = rand() < 0.7 ? rand() * 7 * HOUR : 22 * HOUR + rand() * 6 * HOUR;
    const joined = Math.min(base - 20 * MIN, dayStart + wave);
    const user = { id, email, nickname: `샘플 참가자 ${i + 1}`, createdAt: joined, lastLoginAt: joined, lastSeenAt: Math.min(base, joined + rand() * 6 * HOUR) };
    out.users[id] = user;
    event(id, 'login', joined);
    if (rand() < 0.45) event(id, 'login', Math.min(base - MIN, joined + 20 * HOUR + rand() * 3 * HOUR));
    completions.set(id, 0);

    const heavy = i >= users - power;
    const picks = [];
    const count = heavy ? Math.min(labs.length, 7 + Math.floor(rand() * 14)) : 1 + Math.floor(Math.pow(rand(), 1.4) * Math.min(5, labs.length));
    const pool = labs.map((lab, j) => ({ lab, weight: 1 / (1 + j * 0.3) }));
    while (picks.length < count && pool.length) {
      const sum = pool.reduce((s, p) => s + p.weight, 0);
      let roll = rand() * sum;
      const at = pool.findIndex((p) => (roll -= p.weight) <= 0);
      picks.push(pool.splice(at < 0 ? 0 : at, 1)[0].lab);
    }

    picks.forEach((lab, order) => {
      const startedAt = Math.min(base - 5 * MIN, joined + (3 + rand() * 40) * MIN + order * 14 * MIN);
      const runs = rand() < 0.22 ? 2 : 1;
      for (let r = 0; r < runs; r++) event(id, 'run_start', startedAt + r * 9 * MIN, { challengeId: lab.id });
      const progress = (out.challengeProgress[id] ??= {});
      const ledger = (out.pointLedger[id] ??= {});
      const base0 = { misses: 0, hints: 0, version: lab.version, runStartedAt: startedAt, firstStartedAt: startedAt, lastEventAt: startedAt };

      if (lab.kind === 'click') {
        if (rand() < (heavy ? 0.92 : 0.58)) {
          const durationSec = Math.round(240 + rand() * 540);
          const awardedAt = Math.min(base - MIN, startedAt + durationSec * 1000);
          ledger[lab.id] = { points: lab.points, awardedAt, durationSec, labVersion: lab.version };
          progress[lab.id] = { ...base0, done: lab.total, lastEventAt: awardedAt, runResult: 'awarded' };
          completions.set(id, completions.get(id) + 1);
          event(id, 'complete', awardedAt, { challengeId: lab.id, value: lab.points, seconds: durationSec });
        } else {
          const share = rand() < 0.3 ? 0.1 : rand() < 0.55 ? 0.35 : rand() < 0.85 ? 0.6 : 0.88;
          progress[lab.id] = { ...base0, done: Math.max(1, Math.floor(lab.total * share)), runResult: '' };
        }
        return;
      }

      const bank = questions[lab.id] ?? Array.from({ length: lab.total + 6 }, (_, n) => n + 1);
      let best = 0;
      const plays = rand() < 0.5 ? 2 : 1;
      for (let p = 0; p < plays; p++) {
        const playAt = startedAt + p * 11 * MIN;
        const reached = lab.kind === 'exam' ? Math.round(3 + rand() * (lab.total - 3)) : rand() < (heavy ? 0.5 : 0.14) ? lab.total : Math.floor(rand() * lab.total * 0.85);
        const asked = lab.kind === 'exam' ? lab.total : Math.min(lab.total, reached + 1);
        const deck = [...bank].sort(() => rand() - 0.5).slice(0, asked);
        deck.forEach((qid, n) => {
          const hard = ((qid * 7) % 5) / 8 + 0.08;
          const right = lab.kind === 'exam' ? n < reached || rand() > hard * 2 : n < reached;
          event(id, 'answer', playAt + n * 20_000, { challengeId: lab.id, qid, correct: right, seconds: Math.round(4 + rand() * 18) });
        });
        event(id, 'game_end', playAt + asked * 20_000 + 5000, { challengeId: lab.id, value: reached, result: reached >= lab.total ? 'perfect' : lab.kind === 'exam' ? 'exam_done' : 'over' });
        best = Math.max(best, reached);
      }
      progress[lab.id] = { ...base0, done: 0, misses: 1, runStartedAt: 0, runResult: '' };
      if (best > 0) {
        const points = Math.floor((lab.points * best) / lab.total);
        ledger[lab.id] = { points, awardedAt: Math.min(base - MIN, startedAt + plays * 11 * MIN), durationSec: best * 6, labVersion: lab.version, bestRounds: best, ...(points >= lab.points ? {} : { partial: true }) };
        if (points >= lab.points) completions.set(id, completions.get(id) + 1);
      }
    });
  }

  const ranked = Object.keys(out.users).sort((a, b) => completions.get(b) - completions.get(a));
  for (const id of ranked.slice(0, Math.round(users * 0.28))) {
    const receivedAt = base - rand() * 3 * HOUR;
    out.userPrizes[id] = { received: true, receivedAt, note: '', updatedAt: receivedAt };
  }
  out.activity.sort((a, b) => a.day.localeCompare(b.day) || a.id.localeCompare(b.id));
  return out;
}
