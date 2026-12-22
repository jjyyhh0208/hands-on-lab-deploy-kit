/*
 * The anonymous usage report of the instructor page, in plain JS: the same algorithm as api/src/report.ts (that file is the reference; the mock API
 * and the share page build on this one). api/test/report.test.ts runs both on one fixture and compares the results — change them together.
 * Input rows use ISO strings like the API tables (the mock converts its own rows with mock-api.js). No e-mail, nickname or user id is ever copied to the report.
 */

import { CHALLENGE_CATEGORIES, OTHER_CATEGORY } from './challenge-categories.js';

export const KST_OFFSET_MS = 9 * 3_600_000;
const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;
const HOURLY_MAX_MS = 72 * HOUR_MS;
const MAX_BUCKETS = 1000;
const MAX_COMPLETED_BARS = 20;
const LOG_SLACK_MS = 60_000;
export const REPORT_VERSION = 1;

/** The hub sections the report adds up by (the list of the front end itself: assets/js/shared/challenge-categories.js; api/src/report.ts keeps a copy). */
export const REPORT_CATEGORIES = CHALLENGE_CATEGORIES.map(({ id, label }) => ({ id, label }));
const OTHER = { id: OTHER_CATEGORY.id, label: OTHER_CATEGORY.label };
const QUIZ_CATEGORY_ID = 'quiz';
const QUIZ_STEPS = 5;

/** The points steps of summary.tiers ("N점 이상", cumulative); api/src/report.ts SUMMARY_TIER_MINS is the reference and api/test/report.test.ts compares the two. */
export const SUMMARY_TIER_MINS = [800, 1600, 2000];

export const POINT_BUCKETS = [
  { label: '0', min: 0, max: 0 },
  { label: '1-49', min: 1, max: 49 },
  { label: '50-99', min: 50, max: 99 },
  { label: '100-199', min: 100, max: 199 },
  { label: '200-499', min: 200, max: 499 },
  { label: '500+', min: 500, max: null },
];
export const DROPOFF_BUCKETS = [
  { label: '0~25%', min: 0, max: 25 },
  { label: '25~50%', min: 25, max: 50 },
  { label: '50~75%', min: 50, max: 75 },
  { label: '75~100%', min: 75, max: 100 },
];

export const kstIso = (ms) => new Date(ms + KST_OFFSET_MS).toISOString();
export const kstDate = (ms) => kstIso(ms).slice(0, 10);
const kstHour = (ms) => kstIso(ms).slice(0, 13);
const kstMinute = (ms) => `${kstIso(ms).slice(0, 10)} ${kstIso(ms).slice(11, 16)}`;

export function periodOf(from, to) {
  return {
    from,
    to,
    fromMs: from === null ? null : Date.parse(`${from}T00:00:00+09:00`),
    toMs: to === null ? null : Date.parse(`${to}T00:00:00+09:00`) + DAY_MS,
  };
}

const round1 = (n) => Math.round(n * 10) / 10;
const ratio = (part, total) => (total > 0 ? Math.min(1, Math.round((part / total) * 1000) / 1000) : 0);
const msOf = (iso) => (iso ? Date.parse(iso) : Number.NaN);
const median = (sorted) => {
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? (sorted[mid] ?? 0) : Math.round(((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2);
};
function groupBy(rows, key) {
  const out = new Map();
  for (const row of rows) {
    const k = key(row);
    const list = out.get(k);
    if (list) list.push(row);
    else out.set(k, [row]);
  }
  return out;
}

const scoreFor = (points, reached, rounds) => (rounds > 0 ? Math.floor((points * Math.min(Math.max(reached, 0), rounds)) / rounds) : 0);

/** How many rounds the best run of a ledger row stands for (api/src/game.ts bestRoundsOf). */
export function bestRoundsOf(spec, row) {
  if (!row) return 0;
  if (row.bestRounds === undefined || row.points >= spec.points) return spec.total;
  const stored = Math.min(spec.total, Math.max(0, row.bestRounds));
  if (scoreFor(spec.points, stored, spec.total) === row.points) return stored;
  for (let reached = 0; reached <= spec.total; reached++) if (scoreFor(spec.points, reached, spec.total) >= row.points) return reached;
  return spec.total;
}

const runDone = (run, spec) => (run.version !== spec.version ? 0 : Math.min(spec.total, Math.max(0, run.done)));

function timelineOf(times, period, nowMs) {
  const all = [...times.signups, ...times.starts, ...times.completes].filter((t) => Number.isFinite(t));
  if (all.length === 0 && period.fromMs === null && period.toMs === null) return { unit: 'day', buckets: [] };
  const lo = period.fromMs ?? (all.length ? Math.min(...all) : nowMs);
  const hiRaw = period.toMs !== null ? period.toMs - 1 : all.length ? Math.max(...all) : lo;
  const hi = Math.max(lo, hiRaw);
  let unit = hi - lo <= HOURLY_MAX_MS ? 'hour' : 'day';
  const step = () => (unit === 'hour' ? HOUR_MS : DAY_MS);
  const keyOf = (ms) => (unit === 'hour' ? kstHour(ms) : kstDate(ms));
  if (Math.ceil((hi - lo) / step()) + 1 > MAX_BUCKETS) unit = 'day';

  const buckets = new Map();
  const floor = (ms) => Math.floor((ms + KST_OFFSET_MS) / step()) * step() - KST_OFFSET_MS;
  for (let at = floor(lo); at <= hi; at += step()) buckets.set(keyOf(at), { t: keyOf(at), signups: 0, starts: 0, completes: 0 });
  const add = (list, field) => {
    for (const ms of list) {
      const bucket = buckets.get(keyOf(ms));
      if (bucket) bucket[field] += 1;
    }
  };
  add(times.signups, 'signups');
  add(times.starts, 'starts');
  add(times.completes, 'completes');
  return { unit, buckets: [...buckets.values()] };
}

const zeros = () => Array.from({ length: 24 }, () => 0);

function hourlyOf(times, logins) {
  const days = new Map();
  const hourOf = (ms) => Number(kstIso(ms).slice(11, 13));
  const dayOf = (ms) => {
    const date = kstDate(ms);
    let day = days.get(date);
    if (!day) {
      day = { date, signups: zeros(), starts: zeros(), completes: zeros(), access: zeros() };
      days.set(date, day);
    }
    return day;
  };
  for (const field of ['signups', 'starts', 'completes']) {
    for (const ms of times[field]) if (Number.isFinite(ms)) dayOf(ms)[field][hourOf(ms)] += 1;
  }
  const people = new Map();
  for (const { userId, ms } of logins) {
    if (!Number.isFinite(ms)) continue;
    const key = `${dayOf(ms).date}|${hourOf(ms)}`;
    const set = people.get(key);
    if (set) set.add(userId);
    else people.set(key, new Set([userId]));
  }
  for (const [key, set] of people) {
    const [date, hour] = key.split('|');
    days.get(date).access[Number(hour)] = set.size;
  }
  return [...days.values()].sort((a, b) => a.date.localeCompare(b.date));
}

function categoriesOf(challenges, specs, runs, ledger, isPerfect, totalCompletions) {
  const known = new Set(REPORT_CATEGORIES.map((c) => c.id));
  const categoryOf = (challengeId) => {
    const id = specs.get(challengeId)?.category;
    return id !== undefined && known.has(id) ? id : OTHER.id;
  };
  const all = [...REPORT_CATEGORIES, OTHER];
  const buckets = new Map(all.map((c) => [c.id, { ids: [], orphans: new Set(), started: new Set(), completed: new Set(), scored: new Set(), completions: 0, points: 0 }]));
  for (const c of challenges) buckets.get(categoryOf(c.id)).ids.push(c.id);
  for (const p of runs) {
    const bucket = buckets.get(categoryOf(p.challengeId));
    bucket.started.add(p.userId);
    if (!specs.has(p.challengeId)) bucket.orphans.add(p.challengeId);
  }
  for (const l of ledger) {
    const bucket = buckets.get(categoryOf(l.challengeId));
    bucket.started.add(l.userId);
    bucket.scored.add(l.userId);
    bucket.points += l.points;
    if (!specs.has(l.challengeId)) bucket.orphans.add(l.challengeId);
    if (isPerfect(l)) {
      bucket.completed.add(l.userId);
      bucket.completions += 1;
    }
  }
  return all.flatMap((c) => {
    const b = buckets.get(c.id);
    const challengeCount = b.ids.length + b.orphans.size;
    if (c.id === OTHER.id && challengeCount === 0 && b.started.size === 0) return [];
    return [
      {
        id: c.id,
        label: c.label,
        challengeIds: b.ids,
        challengeCount,
        completions: b.completions,
        completionShare: ratio(b.completions, totalCompletions),
        completedUsers: b.completed.size,
        startedUsers: b.started.size,
        scoredUsers: b.scored.size,
        completionRate: ratio(b.completed.size, b.started.size),
        pointsAwarded: b.points,
        avgPerChallenge: challengeCount > 0 ? round1(b.completions / challengeCount) : null,
        avgCompletionRate: ratio(b.completions, challengeCount * b.started.size),
      },
    ];
  });
}

function quizOf(challenges, categories, runs, ledger) {
  const listed = new Set(categories.find((c) => c.id === QUIZ_CATEGORY_ID)?.challengeIds ?? []);
  const maxPoints = challenges.filter((c) => listed.has(c.id)).reduce((sum, c) => sum + c.points, 0);
  const perUser = new Map();
  for (const p of runs) if (listed.has(p.challengeId)) perUser.set(p.userId, perUser.get(p.userId) ?? 0);
  for (const l of ledger) if (listed.has(l.challengeId)) perUser.set(l.userId, (perUser.get(l.userId) ?? 0) + l.points);

  const step = Math.ceil(maxPoints / QUIZ_STEPS);
  const distribution =
    maxPoints > 0
      ? [
          { label: '0', min: 0, max: 0, users: 0 },
          ...Array.from({ length: QUIZ_STEPS }, (_, i) => ({ min: i * step + 1, max: Math.min(maxPoints, (i + 1) * step), users: 0 }))
            .filter((b) => b.min <= b.max)
            .map((b) => ({ label: `${b.min}~${b.max}`, ...b })),
        ]
      : [];
  for (const total of perUser.values()) {
    const bucket = distribution.find((b) => total <= b.max) ?? distribution[distribution.length - 1];
    if (bucket) bucket.users += 1;
  }
  const sum = [...perUser.values()].reduce((a, b) => a + b, 0);
  return { maxPoints, participants: perUser.size, avgPoints: perUser.size ? round1(sum / perUser.size) : null, distribution };
}

/** The top card (api/src/report.ts summaryOf). */
function summaryOf(specs, participants, signups, ledger, completedRows) {
  const pointsPer = new Map();
  for (const l of ledger) pointsPer.set(l.userId, (pointsPer.get(l.userId) ?? 0) + l.points);
  const totals = [...participants].map((id) => pointsPer.get(id) ?? 0);
  const playPer = new Map();
  let rows = 0;
  let rowSeconds = 0;
  for (const l of completedRows) {
    if (!Number.isFinite(l.durationSec)) continue;
    playPer.set(l.userId, (playPer.get(l.userId) ?? 0) + l.durationSec);
    rows += 1;
    rowSeconds += l.durationSec;
  }
  const published = specs.filter((c) => c.published);
  const count = participants.size;
  return {
    participants: count,
    signups,
    playUsers: playPer.size,
    avgPlaySeconds: playPer.size ? Math.round([...playPer.values()].reduce((a, b) => a + b, 0) / playPer.size) : null,
    avgChallengeSeconds: rows ? Math.round(rowSeconds / rows) : null,
    avgPoints: count ? round1(totals.reduce((a, b) => a + b, 0) / count) : null,
    maxPoints: count ? Math.max(...totals) : null,
    maxPossiblePoints: published.reduce((sum, c) => sum + c.points, 0),
    avgCompletedPerUser: count ? round1(completedRows.length / count) : null,
    challengeCount: published.length,
    tiers: SUMMARY_TIER_MINS.map((min) => {
      const users = totals.filter((t) => t >= min).length;
      return { min, users, share: ratio(users, count) };
    }),
  };
}

/**
 * @param {{users:{id:string,createdAt:string}[], progress:object[], ledger:object[], prizes:object[], challenges:object[], events:object[], period:object, nowMs:number}} input
 */
export function buildReport(input) {
  const { period, nowMs } = input;
  const bounded = period.fromMs !== null || period.toMs !== null;
  const inWindow = (ms) => (Number.isNaN(ms) ? !bounded : (period.fromMs === null || ms >= period.fromMs) && (period.toMs === null || ms < period.toMs));
  const specs = new Map(input.challenges.map((c) => [c.id, c]));

  const scope = input.users.filter((u) => {
    const t = msOf(u.createdAt);
    return period.toMs === null || Number.isNaN(t) || t < period.toMs;
  });
  const scopeIds = new Set(scope.map((u) => u.id));
  const joinedAt = scope.map((u) => msOf(u.createdAt)).filter((t) => inWindow(t));

  const runs = input.progress.filter((p) => p.firstStartedAt !== '' && scopeIds.has(p.userId) && inWindow(msOf(p.firstStartedAt)));
  const ledger = input.ledger.filter((l) => scopeIds.has(l.userId) && inWindow(msOf(l.awardedAt)));
  const isPerfect = (row) => {
    const spec = specs.get(row.challengeId);
    return !spec || spec.kind === 'click' || bestRoundsOf(spec, row) >= spec.total;
  };
  const completedRows = ledger.filter(isPerfect);

  const participants = new Set([...runs.map((p) => p.userId), ...ledger.map((l) => l.userId)]);
  const pointsAwarded = ledger.reduce((sum, l) => sum + l.points, 0);
  const received = input.prizes.filter((p) => {
    if (!p.received || !scopeIds.has(p.userId)) return false;
    const t = msOf(p.receivedAt);
    return period.toMs === null || Number.isNaN(t) || t < period.toMs;
  }).length;

  const runsBy = groupBy(runs, (p) => p.challengeId);
  const ledgerBy = groupBy(ledger, (l) => l.challengeId);
  const challenges = [];
  for (const spec of input.challenges) {
    const myRuns = runsBy.get(spec.id) ?? [];
    const myRows = ledgerBy.get(spec.id) ?? [];
    const startedUsers = new Set([...myRuns.map((p) => p.userId), ...myRows.map((l) => l.userId)]);
    const finished = spec.kind === 'click' ? myRows : myRows.filter(isPerfect);
    if (!spec.published && startedUsers.size === 0) continue;
    const seconds = finished.map((l) => l.durationSec).filter((n) => Number.isFinite(n)).sort((a, b) => a - b);
    const scored = new Map(myRows.map((l) => [l.userId, l]));

    let dropoff = null;
    if (spec.kind === 'click') {
      dropoff = DROPOFF_BUCKETS.map((b) => ({ ...b, users: 0 }));
      for (const run of myRuns) {
        if (scored.has(run.userId)) continue;
        const done = runDone(run, spec);
        const percent = spec.total > 0 ? (done / spec.total) * 100 : 0;
        const bucket = dropoff[percent < 25 ? 0 : percent < 50 ? 1 : percent < 75 ? 2 : 3];
        if (bucket) bucket.users += 1;
      }
    }

    let score = null;
    if (spec.kind !== 'click') {
      const distribution = Array.from({ length: spec.total + 1 }, (_, n) => ({ score: n, users: 0 }));
      let sum = 0;
      for (const userId of startedUsers) {
        const row = scored.get(userId);
        const best = row ? bestRoundsOf(spec, row) : 0;
        sum += best;
        const slot = distribution[best];
        if (slot) slot.users += 1;
      }
      const perfect = finished.length;
      score = { total: spec.total, avg: startedUsers.size ? round1(sum / startedUsers.size) : null, distribution, perfect, perfectRate: ratio(perfect, startedUsers.size) };
    }

    challenges.push({
      id: spec.id,
      title: spec.title,
      kind: spec.kind,
      points: spec.points,
      published: spec.published,
      total: spec.total,
      started: startedUsers.size,
      completed: finished.length,
      completionRate: ratio(finished.length, startedUsers.size),
      avgSeconds: seconds.length ? Math.round(seconds.reduce((sum, s) => sum + s, 0) / seconds.length) : null,
      p50Seconds: seconds.length ? median(seconds) : null,
      popularityRank: null,
      dropoff,
      score,
    });
  }
  [...challenges]
    .filter((c) => c.started > 0)
    .sort((a, b) => b.started - a.started || b.completed - a.completed || a.id.localeCompare(b.id))
    .forEach((c, i) => {
      c.popularityRank = i + 1;
    });
  const categories = categoriesOf(challenges, specs, runs, ledger, isPerfect, completedRows.length);
  const quiz = quizOf(challenges, categories, runs, ledger);

  const completedPer = new Map();
  for (const row of completedRows) completedPer.set(row.userId, (completedPer.get(row.userId) ?? 0) + 1);
  const pointsPer = new Map();
  for (const row of ledger) pointsPer.set(row.userId, (pointsPer.get(row.userId) ?? 0) + row.points);
  const maxBar = Math.min(MAX_COMPLETED_BARS, Math.max(0, ...scope.map((u) => completedPer.get(u.id) ?? 0)));
  const completedDist = Array.from({ length: maxBar + 1 }, (_, count) => ({ count, users: 0 }));
  const pointDist = POINT_BUCKETS.map((b) => ({ ...b, users: 0 }));
  for (const user of scope) {
    const slot = completedDist[Math.min(maxBar, completedPer.get(user.id) ?? 0)];
    if (slot) slot.users += 1;
    const total = pointsPer.get(user.id) ?? 0;
    const bucket = pointDist.find((b) => total >= b.min && (b.max === null || total <= b.max));
    if (bucket) bucket.users += 1;
  }

  const times = { signups: joinedAt, starts: runs.map((p) => msOf(p.firstStartedAt)), completes: completedRows.map((l) => msOf(l.awardedAt)) };
  const timeline = timelineOf(times, period, nowMs);
  const allTimes = [...times.signups, ...times.starts, ...times.completes].filter((t) => Number.isFinite(t));

  const events = input.events.filter((e) => inWindow(msOf(e.at)));
  const eventTimes = events.map((e) => msOf(e.at)).filter((t) => Number.isFinite(t));
  const firstEventMs = eventTimes.length ? Math.min(...eventTimes) : null;
  const titleOf = (id) => specs.get(id)?.title ?? id;
  const answers = groupBy(
    events.filter((e) => e.type === 'answer' && e.challengeId !== '' && Number.isInteger(e.qid)),
    (e) => `${e.challengeId}\u0000${e.qid}`,
  );
  const questions = [...answers.values()]
    .map((list) => {
      const first = list[0];
      const wrong = list.filter((e) => e.correct === false).length;
      return { challengeId: first.challengeId, challengeTitle: titleOf(first.challengeId), qid: first.qid, label: `문제 ${first.qid}`, attempts: list.length, wrong, wrongRate: ratio(wrong, list.length), rank: 0 };
    })
    .sort((a, b) => b.wrongRate - a.wrongRate || b.wrong - a.wrong || b.attempts - a.attempts || a.challengeId.localeCompare(b.challengeId) || a.qid - b.qid)
    .map((q, i) => ({ ...q, rank: i + 1 }));

  const logins = events.filter((e) => e.type === 'login');
  const dailyAccess = [...groupBy(logins, (e) => kstDate(msOf(e.at))).entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, list]) => ({ date, users: new Set(list.map((e) => e.userId)).size, logins: list.length }));
  const daysPerUser = new Map();
  for (const e of logins) {
    const days = daysPerUser.get(e.userId) ?? new Set();
    days.add(kstDate(msOf(e.at)));
    daysPerUser.set(e.userId, days);
  }

  const retries = [
    ...groupBy(
      events.filter((e) => e.type === 'run_start' && e.challengeId !== ''),
      (e) => e.challengeId,
    ).entries(),
  ]
    .map(([challengeId, list]) => {
      const perUser = new Map();
      for (const e of list) perUser.set(e.userId, (perUser.get(e.userId) ?? 0) + 1);
      return { challengeId, challengeTitle: titleOf(challengeId), runStarts: list.length, users: perUser.size, retryUsers: [...perUser.values()].filter((n) => n >= 2).length };
    })
    .sort((a, b) => b.runStarts - a.runStarts || a.challengeId.localeCompare(b.challengeId));

  const plays = [
    ...groupBy(
      events.filter((e) => e.type === 'game_end' && e.challengeId !== ''),
      (e) => e.challengeId,
    ).entries(),
  ]
    .map(([challengeId, list]) => {
      const values = list.map((e) => e.value).filter((v) => typeof v === 'number' && Number.isFinite(v));
      return {
        challengeId,
        challengeTitle: titleOf(challengeId),
        kind: specs.get(challengeId)?.kind ?? 'game',
        plays: list.length,
        avgScore: values.length ? round1(values.reduce((sum, v) => sum + v, 0) / values.length) : null,
        perfect: list.filter((e) => e.result === 'perfect').length,
        over: list.filter((e) => e.result === 'over').length,
        examDone: list.filter((e) => e.result === 'exam_done').length,
      };
    })
    .sort((a, b) => b.plays - a.plays || a.challengeId.localeCompare(b.challengeId));

  return {
    version: REPORT_VERSION,
    generatedAt: new Date(nowMs).toISOString(),
    generatedAtKst: kstMinute(nowMs),
    timezone: 'Asia/Seoul',
    period: {
      from: period.from,
      to: period.to,
      firstActivity: allTimes.length ? kstDate(Math.min(...allTimes)) : null,
      lastActivity: allTimes.length ? kstDate(Math.max(...allTimes)) : null,
    },
    totals: {
      users: scope.length,
      joined: joinedAt.length,
      participants: participants.size,
      participationRate: ratio(participants.size, scope.length),
      completions: completedRows.length,
      avgCompleted: scope.length ? round1(completedRows.length / scope.length) : 0,
      avgPoints: scope.length ? round1(pointsAwarded / scope.length) : 0,
      pointsAwarded,
      prizesReceived: received,
      prizesPending: Math.max(0, scope.length - received),
    },
    summary: summaryOf(input.challenges, participants, scope.length, ledger, completedRows),
    timeline,
    hourly: { days: hourlyOf(times, logins.map((e) => ({ userId: e.userId, ms: msOf(e.at) }))) },
    challenges,
    categories,
    quiz,
    questions,
    distributions: { completed: completedDist, points: pointDist },
    events: {
      available: events.length > 0,
      count: events.length,
      since: firstEventMs === null ? null : kstMinute(firstEventMs),
      incomplete: firstEventMs !== null && allTimes.length > 0 && Math.min(...allTimes) < firstEventMs - LOG_SLACK_MS,
      dailyAccess,
      returning: { loginUsers: daysPerUser.size, returningUsers: [...daysPerUser.values()].filter((days) => days.size >= 2).length },
      retries,
      plays,
    },
  };
}
