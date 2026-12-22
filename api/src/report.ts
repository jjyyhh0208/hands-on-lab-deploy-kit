import { bestRoundsOf } from './game';
import type { ChallengeInfo } from './challenges';
import { runDone } from './challenges';
import { EXAM_KEYS } from './game-keys';
import type { LedgerRecord, PrizeRecord, ProgressRecord, UserRecord } from './store/types';

/**
 * Anonymous usage report of the instructor page (GET /api/admin/report). Everything here is a COUNT: no e-mail, no nickname and no user id ever
 * leaves this module (tests/report.test.ts and tests/pages/report-share.test.mjs check that). The same algorithm lives in
 * assets/js/shared/mock-report.js for the local mock API; api/test/report.test.ts runs both on one fixture and compares them — change both together.
 *
 * Where the numbers come from: sign-ups, first starts, completions, durations, progress and prizes are read from the tables that always existed
 * (users.createdAt, challengeprogress.firstStartedAt/done, pointledger.awardedAt/durationSec, userprizes), so past records count too. Only what no
 * table keeps — answer by answer, retries, daily logins, one game round — comes from the `useractivity` events (`events` below).
 *
 * Period (KST dates, both optional): the report is a window on EVENT TIMES. Users = those who joined before the end of the window; starts, completions
 * and points count only what happened inside it; "stuck at" is the state of the run now, for runs that started inside the window.
 *
 * Added later (additive, the older fields are unchanged): `hourly` (always 24 KST hours per day), `categories` (completions etc. per hub category — the sum is
 * totals.completions; unknown / missing categories and challenges that left the manifest are filed under 'other') and `quiz` (points of one person over all
 * quiz challenges). They come from the same tables and count only; `categoriesOf` / `quizOf` / `hourlyOf` below are mirrored in mock-report.js.
 *
 * `summary` (also additive) is the "핵심 성과 요약" card at the top of the screen: participants, play time (sum of the durations of the challenges one person
 * finished, from pointledger.durationSec — no event table), points per participant (average, best, how many reached SUMMARY_TIER_MINS) and challenges per
 * participant. One number per metric, never one row per person. `summaryOf` below is mirrored in mock-report.js.
 */

export const KST_OFFSET_MS = 9 * 3_600_000;
const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;
/** Up to this long a window is drawn per hour, longer ones per day. */
const HOURLY_MAX_MS = 72 * HOUR_MS;
const MAX_BUCKETS = 1000;
/** A sign-up row and its first log line are written within the same request; this much older does not yet mean "before the log began". */
const LOG_SLACK_MS = 60_000;

export const POINT_BUCKETS: { label: string; min: number; max: number | null }[] = [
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
const MAX_COMPLETED_BARS = 20;
/** The points steps of summary.tiers ("N점 이상", cumulative). The one place for these values on the server; assets/js/shared/mock-report.js keeps a copy (api/test/report.test.ts compares), the screen / CSV / share page read them from the response. */
export const SUMMARY_TIER_MINS: readonly number[] = [800, 1600, 2000];

export type ChallengeKind = 'click' | 'game' | 'exam';

/**
 * The hub sections ("구간") the report adds up by, in screen order. This is a copy of assets/js/shared/challenge-categories.js (the front end owns the list;
 * api/test/report.test.ts compares the two). A challenge whose category is missing or not in this list is filed under OTHER_CATEGORY.
 */
export const REPORT_CATEGORIES: readonly { id: string; label: string }[] = [
  { id: 'copilot-cowork', label: '코파일럿 · 코워크' },
  { id: 'code-runtime', label: '코드 · Managed Runtime' },
  { id: 'studio-agent365', label: 'Copilot Studio · Agent 365' },
  { id: 'quiz', label: '퀴즈' },
];
export const OTHER_CATEGORY = { id: 'other', label: '기타' };

/** What the report needs to know about a challenge (built from the manifest by challengeSpecs; the mock builds the same shape). */
export interface ChallengeSpec {
  id: string;
  title: string;
  points: number;
  /** Actions (clickthrough) or rounds / questions (game, exam) of one run. */
  total: number;
  published: boolean;
  kind: ChallengeKind;
  version: string;
  /** Manifest category id; may be missing or unknown to this server version. */
  category?: string;
}

export function challengeSpecs(infos: ChallengeInfo[]): ChallengeSpec[] {
  return infos.map((info) => ({
    id: info.entry.id,
    title: info.entry.title,
    points: info.entry.challenge.points,
    total: info.total,
    published: info.published,
    kind: EXAM_KEYS.has(info.entry.id) ? 'exam' : info.entry.challenge.game ? 'game' : 'click',
    version: info.entry.version,
    ...(info.entry.challenge.category !== undefined ? { category: info.entry.challenge.category } : {}),
  }));
}

/** One row of the `useractivity` table (see docs/api-contract.md "활동 기록"). `userId` is only used to count distinct people and is never copied to the report. */
export interface ReportEvent {
  userId: string;
  type: string;
  at: string;
  challengeId: string;
  qid: number | null;
  correct: boolean | null;
  value: number | null;
  seconds: number | null;
  result: string;
}

export interface ReportPeriod {
  /** 'YYYY-MM-DD' (KST, inclusive) or null = from the start / until now. */
  from: string | null;
  to: string | null;
  /** Window as instants: [fromMs, toMs). */
  fromMs: number | null;
  toMs: number | null;
}

export interface ReportInput {
  users: Pick<UserRecord, 'id' | 'createdAt'>[];
  progress: ProgressRecord[];
  ledger: LedgerRecord[];
  prizes: PrizeRecord[];
  challenges: ChallengeSpec[];
  events: ReportEvent[];
  period: ReportPeriod;
  nowMs: number;
}

export const REPORT_VERSION = 1;

export const kstIso = (ms: number): string => new Date(ms + KST_OFFSET_MS).toISOString();
export const kstDate = (ms: number): string => kstIso(ms).slice(0, 10);
const kstHour = (ms: number): string => kstIso(ms).slice(0, 13);
const kstMinute = (ms: number): string => `${kstIso(ms).slice(0, 10)} ${kstIso(ms).slice(11, 16)}`;

export function periodOf(from: string | null, to: string | null): ReportPeriod {
  const start = from === null ? null : Date.parse(`${from}T00:00:00+09:00`);
  const end = to === null ? null : Date.parse(`${to}T00:00:00+09:00`) + DAY_MS;
  return { from, to, fromMs: start, toMs: end };
}

const round1 = (n: number) => Math.round(n * 10) / 10;
const ratio = (part: number, total: number) => (total > 0 ? Math.min(1, Math.round((part / total) * 1000) / 1000) : 0);
const msOf = (iso: string | null | undefined) => (iso ? Date.parse(iso) : Number.NaN);

const median = (sorted: number[]) => {
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? (sorted[mid] ?? 0) : Math.round(((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2);
};

function groupBy<T>(rows: T[], key: (row: T) => string): Map<string, T[]> {
  const out = new Map<string, T[]>();
  for (const row of rows) {
    const k = key(row);
    const list = out.get(k);
    if (list) list.push(row);
    else out.set(k, [row]);
  }
  return out;
}

export interface TimelineBucket {
  /** KST wall clock: 'YYYY-MM-DD' (day) or 'YYYY-MM-DDTHH' (hour). */
  t: string;
  signups: number;
  starts: number;
  completes: number;
}

export interface ChallengeReport {
  id: string;
  title: string;
  kind: ChallengeKind;
  points: number;
  published: boolean;
  /** Actions of a run (clickthrough) or rounds / questions (game, exam). */
  total: number;
  started: number;
  /** Clickthrough: finished runs. Game and exam: full scores. */
  completed: number;
  completionRate: number;
  avgSeconds: number | null;
  p50Seconds: number | null;
  /** 1 = most started; null while nobody started it. */
  popularityRank: number | null;
  /** Clickthrough only: where the runs that did not finish stand now (share of the run done). */
  dropoff: { label: string; min: number; max: number; users: number }[] | null;
  /** Game and exam only: best score per person (0 = started but never scored). */
  score: { total: number; avg: number | null; distribution: { score: number; users: number }[]; perfect: number; perfectRate: number } | null;
}

export interface QuestionReport {
  challengeId: string;
  challengeTitle: string;
  qid: number;
  label: string;
  attempts: number;
  wrong: number;
  wrongRate: number;
  /** 1 = highest wrong rate. */
  rank: number;
}

/** One step of summary.tiers: how many participants have at least `min` points in total. Cumulative — a person with 2,000 points is in every step. */
export interface SummaryTier {
  min: number;
  users: number;
  /** users / summary.participants (0 without participants). */
  share: number;
}

/**
 * The headline numbers of the screen's top card. "Participants" = people who started or scored at least one challenge in the window (= totals.participants);
 * points and play time are per participant. Everything is a single number: no list of people, and the best score has no owner.
 */
export interface SummaryReport {
  /** People who started or scored at least one challenge in the window (= totals.participants). */
  participants: number;
  /** People who joined by the end of the window (= totals.users); participants ≤ signups. */
  signups: number;
  /** People with at least one finished challenge (a click-through run, a full score) that has a duration: the base of the two play-time averages. */
  playUsers: number;
  /** Average over `playUsers` of "the sum of the durations of the challenges that person finished" (seconds). null without such a person. */
  avgPlaySeconds: number | null;
  /** Average duration of one finished challenge (seconds), over the same rows. null without any. */
  avgChallengeSeconds: number | null;
  /** Average of the total points of one participant (ledger sum, 1 decimal). null without participants. */
  avgPoints: number | null;
  /** The highest total points of one participant. null without participants. */
  maxPoints: number | null;
  /** Points of every published challenge added up: the best total one person can reach. */
  maxPossiblePoints: number;
  /** Finished challenges (totals.completions) per participant (1 decimal). null without participants. */
  avgCompletedPerUser: number | null;
  /** Published challenges (the "N개 중"). */
  challengeCount: number;
  /** One entry per SUMMARY_TIER_MINS, ascending. */
  tiers: SummaryTier[];
}

/** One hub section: everything counted over its challenges. Counts only. */
export interface CategoryReport {
  /** A known category id (REPORT_CATEGORIES) or 'other'. 'other' is left out while it has no challenge and no record. */
  id: string;
  label: string;
  /** Ids of the entries of `challenges` that belong here (hub order). */
  challengeIds: string[];
  /** Challenges counted here: those of `challengeIds` plus ids that have records but are no longer in the manifest ('other' only). */
  challengeCount: number;
  /** Finished runs (clickthrough) or full scores (game, exam) of the window; the sum over all categories is totals.completions. */
  completions: number;
  /** completions / totals.completions (0 without completions). */
  completionShare: number;
  /** People with at least one completion here. */
  completedUsers: number;
  /** People who started or scored at least one challenge here. */
  startedUsers: number;
  /** People with a ledger row here: a finished run or any score, full marks or not. */
  scoredUsers: number;
  /** completedUsers / startedUsers */
  completionRate: number;
  pointsAwarded: number;
  /** completions / challengeCount (1 decimal): how many people finished one challenge on average. null without challenges. */
  avgPerChallenge: number | null;
  /** completions / (challengeCount × startedUsers): the share of the category's challenges a starter finished on average. */
  avgCompletionRate: number;
}

/** Quiz category only: what the per-challenge scores (challenges[].score) cannot tell — the points of one person added over all quizzes. */
export interface QuizReport {
  /** Sum of the points of the quiz challenges listed (the best possible total of one person). */
  maxPoints: number;
  /** People who started or scored at least one quiz. */
  participants: number;
  /** Average summed points of the participants (1 decimal); null without participants. */
  avgPoints: number | null;
  /** People by summed points: '0', then up to five equal steps of the maximum. Empty without quiz challenges. */
  distribution: { label: string; min: number; max: number; users: number }[];
}

/** One KST day, hour by hour (index = KST hour 0..23). */
export interface HourlyDay {
  date: string;
  signups: number[];
  starts: number[];
  completes: number[];
  /** Distinct people with a login line of the activity log in that hour. */
  access: number[];
}

export interface Report {
  version: number;
  generatedAt: string;
  generatedAtKst: string;
  timezone: 'Asia/Seoul';
  period: { from: string | null; to: string | null; firstActivity: string | null; lastActivity: string | null };
  totals: {
    users: number;
    joined: number;
    participants: number;
    participationRate: number;
    completions: number;
    avgCompleted: number;
    avgPoints: number;
    pointsAwarded: number;
    prizesReceived: number;
    prizesPending: number;
  };
  /** The top card of the screen (added later; an older server does not send it). */
  summary: SummaryReport;
  timeline: { unit: 'hour' | 'day'; buckets: TimelineBucket[] };
  /** Always 24 hourly slots per day (KST), for every day of the window that has a sign-up, start, completion or login. Oldest day first. */
  hourly: { days: HourlyDay[] };
  challenges: ChallengeReport[];
  /** The four hub categories in screen order (also with nothing in them) and, when it has anything, 'other'. */
  categories: CategoryReport[];
  quiz: QuizReport;
  questions: QuestionReport[];
  distributions: {
    completed: { count: number; users: number }[];
    points: { label: string; min: number; max: number | null; users: number }[];
  };
  events: {
    available: boolean;
    count: number;
    /** KST 'YYYY-MM-DD HH:mm' of the first event in the window (null without events). */
    since: string | null;
    /** True when sign-ups, starts or completions of the window are older than the first event: the log only starts at `since`, earlier answers / logins / retries were not recorded. */
    incomplete: boolean;
    dailyAccess: { date: string; users: number; logins: number }[];
    returning: { loginUsers: number; returningUsers: number };
    retries: { challengeId: string; challengeTitle: string; runStarts: number; users: number; retryUsers: number }[];
    plays: { challengeId: string; challengeTitle: string; kind: ChallengeKind; plays: number; avgScore: number | null; perfect: number; over: number; examDone: number }[];
  };
}

function timelineOf(times: { signups: number[]; starts: number[]; completes: number[] }, period: ReportPeriod, nowMs: number): Report['timeline'] {
  const all = [...times.signups, ...times.starts, ...times.completes].filter((t) => Number.isFinite(t));
  if (all.length === 0 && period.fromMs === null && period.toMs === null) return { unit: 'day', buckets: [] };
  const lo = period.fromMs ?? (all.length ? Math.min(...all) : nowMs);
  const hiRaw = period.toMs !== null ? period.toMs - 1 : all.length ? Math.max(...all) : lo;
  const hi = Math.max(lo, hiRaw);
  let unit: 'hour' | 'day' = hi - lo <= HOURLY_MAX_MS ? 'hour' : 'day';
  const step = () => (unit === 'hour' ? HOUR_MS : DAY_MS);
  const keyOf = (ms: number) => (unit === 'hour' ? kstHour(ms) : kstDate(ms));
  if (Math.ceil((hi - lo) / step()) + 1 > MAX_BUCKETS) unit = 'day';

  const buckets = new Map<string, TimelineBucket>();
  // first bucket start on the KST grid (a KST hour/day starts at a whole hour/day plus the 9 h offset)
  const floor = (ms: number) => Math.floor((ms + KST_OFFSET_MS) / step()) * step() - KST_OFFSET_MS;
  for (let at = floor(lo); at <= hi; at += step()) buckets.set(keyOf(at), { t: keyOf(at), signups: 0, starts: 0, completes: 0 });
  const add = (list: number[], field: 'signups' | 'starts' | 'completes') => {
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

/** Every KST day with a sign-up, start, completion or login, hour by hour. `logins` are the login lines of the activity log; they count people (distinct per hour), not lines. */
function hourlyOf(times: { signups: number[]; starts: number[]; completes: number[] }, logins: { userId: string; ms: number }[]): HourlyDay[] {
  const days = new Map<string, HourlyDay>();
  const hourOf = (ms: number) => Number(kstIso(ms).slice(11, 13));
  const dayOf = (ms: number) => {
    const date = kstDate(ms);
    let day = days.get(date);
    if (!day) {
      day = { date, signups: zeros(), starts: zeros(), completes: zeros(), access: zeros() };
      days.set(date, day);
    }
    return day;
  };
  for (const field of ['signups', 'starts', 'completes'] as const) {
    for (const ms of times[field]) if (Number.isFinite(ms)) dayOf(ms)[field][hourOf(ms)]! += 1;
  }
  const people = new Map<string, Set<string>>();
  for (const { userId, ms } of logins) {
    if (!Number.isFinite(ms)) continue;
    const key = `${dayOf(ms).date}|${hourOf(ms)}`;
    const set = people.get(key);
    if (set) set.add(userId);
    else people.set(key, new Set([userId]));
  }
  for (const [key, set] of people) {
    const [date = '', hour = '0'] = key.split('|');
    days.get(date)!.access[Number(hour)] = set.size;
  }
  return [...days.values()].sort((a, b) => a.date.localeCompare(b.date));
}

/** Adds the runs and ledger rows of the window up by the category of their challenge (a challenge that is not in the manifest any more counts under 'other'). */
function categoriesOf(
  challenges: ChallengeReport[],
  specs: Map<string, ChallengeSpec>,
  runs: ProgressRecord[],
  ledger: LedgerRecord[],
  isPerfect: (row: LedgerRecord) => boolean,
  totalCompletions: number,
): CategoryReport[] {
  const known = new Set(REPORT_CATEGORIES.map((c) => c.id));
  const categoryOf = (challengeId: string) => {
    const id = specs.get(challengeId)?.category;
    return id !== undefined && known.has(id) ? id : OTHER_CATEGORY.id;
  };
  const all = [...REPORT_CATEGORIES, OTHER_CATEGORY];
  const buckets = new Map(
    all.map((c) => [c.id, { ids: [] as string[], orphans: new Set<string>(), started: new Set<string>(), completed: new Set<string>(), scored: new Set<string>(), completions: 0, points: 0 }]),
  );
  for (const c of challenges) buckets.get(categoryOf(c.id))!.ids.push(c.id);
  for (const p of runs) {
    const bucket = buckets.get(categoryOf(p.challengeId))!;
    bucket.started.add(p.userId);
    if (!specs.has(p.challengeId)) bucket.orphans.add(p.challengeId);
  }
  for (const l of ledger) {
    const bucket = buckets.get(categoryOf(l.challengeId))!;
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
    const b = buckets.get(c.id)!;
    const challengeCount = b.ids.length + b.orphans.size;
    if (c.id === OTHER_CATEGORY.id && challengeCount === 0 && b.started.size === 0) return [];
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

const QUIZ_CATEGORY_ID = 'quiz';
const QUIZ_STEPS = 5;

/**
 * The top card. `participants` = ids with a run or a ledger row in the window; points are the ledger sums per person; play time is the sum of
 * pointledger.durationSec over the person's finished challenges (`completedRows`: click-through rows, full scores) — the same rows as challenges[].avgSeconds.
 * Not counted: runs that never finished and any waiting time; a game row holds the duration of the run that set its best score.
 */
function summaryOf(
  specs: ChallengeSpec[],
  participants: Set<string>,
  signups: number,
  ledger: LedgerRecord[],
  completedRows: LedgerRecord[],
): SummaryReport {
  const pointsPer = new Map<string, number>();
  for (const l of ledger) pointsPer.set(l.userId, (pointsPer.get(l.userId) ?? 0) + l.points);
  const totals = [...participants].map((id) => pointsPer.get(id) ?? 0);
  const playPer = new Map<string, number>();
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

/** Points of one person over all quiz challenges (the quiz category), for everyone who started or scored a quiz. */
function quizOf(challenges: ChallengeReport[], categories: CategoryReport[], runs: ProgressRecord[], ledger: LedgerRecord[]): QuizReport {
  const listed = new Set(categories.find((c) => c.id === QUIZ_CATEGORY_ID)?.challengeIds ?? []);
  const maxPoints = challenges.filter((c) => listed.has(c.id)).reduce((sum, c) => sum + c.points, 0);
  const perUser = new Map<string, number>();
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

export function buildReport(input: ReportInput): Report {
  const { period, nowMs } = input;
  const bounded = period.fromMs !== null || period.toMs !== null;
  const inWindow = (ms: number) => (Number.isNaN(ms) ? !bounded : (period.fromMs === null || ms >= period.fromMs) && (period.toMs === null || ms < period.toMs));
  const specs = new Map(input.challenges.map((c) => [c.id, c]));

  const scope = input.users.filter((u) => {
    const t = msOf(u.createdAt);
    return period.toMs === null || Number.isNaN(t) || t < period.toMs;
  });
  const scopeIds = new Set(scope.map((u) => u.id));
  const joinedAt = scope.map((u) => msOf(u.createdAt)).filter((t) => inWindow(t));

  const runs = input.progress.filter((p) => p.firstStartedAt !== '' && scopeIds.has(p.userId) && inWindow(msOf(p.firstStartedAt)));
  const ledger = input.ledger.filter((l) => scopeIds.has(l.userId) && inWindow(msOf(l.awardedAt)));
  const isPerfect = (row: LedgerRecord) => {
    const spec = specs.get(row.challengeId);
    return !spec || spec.kind === 'click' || bestRoundsOf({ total: spec.total, entry: { challenge: { points: spec.points } } }, row) >= spec.total;
  };
  const completedRows = ledger.filter(isPerfect);

  /* headline numbers */
  const participants = new Set([...runs.map((p) => p.userId), ...ledger.map((l) => l.userId)]);
  const pointsAwarded = ledger.reduce((sum, l) => sum + l.points, 0);
  const received = input.prizes.filter((p) => {
    if (!p.received || !scopeIds.has(p.userId)) return false;
    const t = msOf(p.receivedAt);
    return period.toMs === null || Number.isNaN(t) || t < period.toMs;
  }).length;

  /* per challenge */
  const runsBy = groupBy(runs, (p) => p.challengeId);
  const ledgerBy = groupBy(ledger, (l) => l.challengeId);
  const challenges: ChallengeReport[] = [];
  for (const spec of input.challenges) {
    const myRuns = runsBy.get(spec.id) ?? [];
    const myRows = ledgerBy.get(spec.id) ?? [];
    const startedUsers = new Set([...myRuns.map((p) => p.userId), ...myRows.map((l) => l.userId)]);
    const finished = spec.kind === 'click' ? myRows : myRows.filter(isPerfect);
    if (!spec.published && startedUsers.size === 0) continue;
    const seconds = finished.map((l) => l.durationSec).filter((n) => Number.isFinite(n)).sort((a, b) => a - b);
    const scored = new Map(myRows.map((l) => [l.userId, l]));

    let dropoff: ChallengeReport['dropoff'] = null;
    if (spec.kind === 'click') {
      dropoff = DROPOFF_BUCKETS.map((b) => ({ ...b, users: 0 }));
      for (const run of myRuns) {
        if (scored.has(run.userId)) continue;
        const done = runDone(run, { entry: { version: spec.version }, total: spec.total } as ChallengeInfo);
        const percent = spec.total > 0 ? (done / spec.total) * 100 : 0;
        const bucket = dropoff[percent < 25 ? 0 : percent < 50 ? 1 : percent < 75 ? 2 : 3];
        if (bucket) bucket.users += 1;
      }
    }

    let score: ChallengeReport['score'] = null;
    if (spec.kind !== 'click') {
      const distribution = Array.from({ length: spec.total + 1 }, (_, n) => ({ score: n, users: 0 }));
      let sum = 0;
      for (const userId of startedUsers) {
        const row = scored.get(userId);
        const best = row ? bestRoundsOf({ total: spec.total, entry: { challenge: { points: spec.points } } }, row) : 0;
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

  /* per user distributions (everyone who joined by the end of the window, also those with nothing yet) */
  const completedPer = new Map<string, number>();
  for (const row of completedRows) completedPer.set(row.userId, (completedPer.get(row.userId) ?? 0) + 1);
  const pointsPer = new Map<string, number>();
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

  /* timeline */
  const times = {
    signups: joinedAt,
    starts: runs.map((p) => msOf(p.firstStartedAt)),
    completes: completedRows.map((l) => msOf(l.awardedAt)),
  };
  const timeline = timelineOf(times, period, nowMs);
  const allTimes = [...times.signups, ...times.starts, ...times.completes].filter((t) => Number.isFinite(t));

  /* events (useractivity) */
  const events = input.events.filter((e) => inWindow(msOf(e.at)));
  const eventTimes = events.map((e) => msOf(e.at)).filter((t) => Number.isFinite(t));
  const firstEventMs = eventTimes.length ? Math.min(...eventTimes) : null;
  const titleOf = (id: string) => specs.get(id)?.title ?? id;
  const answers = groupBy(
    events.filter((e) => e.type === 'answer' && e.challengeId !== '' && Number.isInteger(e.qid)),
    (e) => `${e.challengeId}\u0000${e.qid}`,
  );
  const questions: QuestionReport[] = [...answers.values()]
    .map((list) => {
      const first = list[0]!;
      const wrong = list.filter((e) => e.correct === false).length;
      return { challengeId: first.challengeId, challengeTitle: titleOf(first.challengeId), qid: first.qid as number, label: `문제 ${first.qid}`, attempts: list.length, wrong, wrongRate: ratio(wrong, list.length), rank: 0 };
    })
    .sort((a, b) => b.wrongRate - a.wrongRate || b.wrong - a.wrong || b.attempts - a.attempts || a.challengeId.localeCompare(b.challengeId) || a.qid - b.qid)
    .map((q, i) => ({ ...q, rank: i + 1 }));

  const loginDays = groupBy(
    events.filter((e) => e.type === 'login'),
    (e) => kstDate(msOf(e.at)),
  );
  const dailyAccess = [...loginDays.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, list]) => ({ date, users: new Set(list.map((e) => e.userId)).size, logins: list.length }));
  const daysPerUser = new Map<string, Set<string>>();
  for (const e of events.filter((x) => x.type === 'login')) {
    const days = daysPerUser.get(e.userId) ?? new Set<string>();
    days.add(kstDate(msOf(e.at)));
    daysPerUser.set(e.userId, days);
  }

  const starts = groupBy(
    events.filter((e) => e.type === 'run_start' && e.challengeId !== ''),
    (e) => e.challengeId,
  );
  const retries = [...starts.entries()]
    .map(([challengeId, list]) => {
      const perUser = new Map<string, number>();
      for (const e of list) perUser.set(e.userId, (perUser.get(e.userId) ?? 0) + 1);
      return { challengeId, challengeTitle: titleOf(challengeId), runStarts: list.length, users: perUser.size, retryUsers: [...perUser.values()].filter((n) => n >= 2).length };
    })
    .sort((a, b) => b.runStarts - a.runStarts || a.challengeId.localeCompare(b.challengeId));

  const ends = groupBy(
    events.filter((e) => e.type === 'game_end' && e.challengeId !== ''),
    (e) => e.challengeId,
  );
  const plays = [...ends.entries()]
    .map(([challengeId, list]) => {
      const values = list.map((e) => e.value).filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
      return {
        challengeId,
        challengeTitle: titleOf(challengeId),
        kind: specs.get(challengeId)?.kind ?? ('game' as ChallengeKind),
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
    hourly: { days: hourlyOf(times, events.filter((e) => e.type === 'login').map((e) => ({ userId: e.userId, ms: msOf(e.at) }))) },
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
