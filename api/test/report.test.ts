import { describe, expect, it } from 'vitest';
import { activityRows } from '../src/activity';
import { challengeInfo } from '../src/challenges';
import { buildReport, challengeSpecs, OTHER_CATEGORY, periodOf, REPORT_CATEGORIES, SUMMARY_TIER_MINS, type ChallengeSpec, type ReportEvent, type ReportInput } from '../src/report';
import type { LedgerRecord, PrizeRecord, ProgressRecord } from '../src/store/types';
import { accountsCatalog, CH, CH2, CH2_FLOW, CH_DRAFT, CH_FLOW, harness, makeStore, storeKinds } from './helpers';
import { guid } from './support/fake-verifier';
// the plain-JS twin used by the local mock API (assets/js/shared/mock-report.js): it must give the same report
// @ts-ignore no type declarations for the browser module
import * as mockReport from '../../assets/js/shared/mock-report.js';
// the front end's list of hub categories, which the server keeps a copy of
// @ts-ignore no type declarations for the browser module
import { CHALLENGE_CATEGORIES, OTHER_CATEGORY as SHARED_OTHER } from '../../assets/js/shared/challenge-categories.js';

/** KST wall clock 'YYYY-MM-DD HH:mm' → instant (ms). */
const kst = (text: string) => Date.parse(`${text.replace(' ', 'T')}:00+09:00`);
const iso = (text: string) => new Date(kst(text)).toISOString();
const NOW = kst('2026-12-16 18:00');

const SPECS: ChallengeSpec[] = [
  { id: 'a', title: '따라 하기 A', points: 50, total: 4, published: true, kind: 'click', version: '1', category: 'copilot-cowork' },
  { id: 'b', title: '게임 B', points: 100, total: 5, published: true, kind: 'game', version: '1', category: 'quiz' },
  { id: 'c', title: '시험 C', points: 100, total: 10, published: true, kind: 'exam', version: '1', category: 'quiz' },
  { id: 'd', title: '비공개 D', points: 10, total: 2, published: false, kind: 'click', version: '1', category: 'code-runtime' },
];

const run = (userId: string, challengeId: string, done: number, startedAt: string, version = '1'): ProgressRecord => ({
  userId,
  challengeId,
  done,
  misses: 0,
  hints: 0,
  version,
  runStartedAt: iso(startedAt),
  firstStartedAt: iso(startedAt),
  lastEventAt: iso(startedAt),
  runResult: '',
});
const row = (userId: string, challengeId: string, points: number, awardedAt: string, durationSec: number, bestRounds?: number): LedgerRecord => ({
  userId,
  challengeId,
  points,
  awardedAt: iso(awardedAt),
  durationSec,
  labVersion: '1',
  ...(bestRounds === undefined ? {} : { bestRounds }),
});
const prize = (userId: string, receivedAt: string): PrizeRecord => ({ userId, received: true, receivedAt: iso(receivedAt), note: '개인 메모', updatedAt: iso(receivedAt) });

/** Six people over two days (KST): u6 never did anything. Hand-counted expectations below. */
const FIXTURE: Omit<ReportInput, 'period' | 'events'> = {
  nowMs: NOW,
  challenges: SPECS,
  users: [
    { id: 'u1', createdAt: iso('2026-12-15 10:00') },
    { id: 'u2', createdAt: iso('2026-12-15 10:30') },
    { id: 'u3', createdAt: iso('2026-12-15 11:10') },
    { id: 'u4', createdAt: iso('2026-12-16 09:00') },
    { id: 'u5', createdAt: iso('2026-12-16 09:30') },
    { id: 'u6', createdAt: iso('2026-12-16 15:00') },
  ],
  progress: [
    run('u1', 'a', 4, '2026-12-15 10:05'),
    run('u2', 'a', 2, '2026-12-15 10:35'),
    run('u3', 'a', 1, '2026-12-15 11:15'),
    run('u4', 'a', 4, '2026-12-16 09:10'),
    run('u5', 'a', 3, '2026-12-16 09:40', '0'), // a run of an older lab version counts as nothing done
    run('u1', 'b', 0, '2026-12-15 10:20'),
    run('u2', 'b', 0, '2026-12-15 10:45'),
    run('u3', 'b', 0, '2026-12-15 11:20'),
    run('u1', 'c', 0, '2026-12-15 10:25'),
    run('u4', 'c', 0, '2026-12-16 09:35'),
  ],
  ledger: [
    row('u1', 'a', 50, '2026-12-15 10:15', 600),
    row('u4', 'a', 50, '2026-12-16 09:20', 300),
    row('u1', 'b', 100, '2026-12-15 10:30', 40, 5),
    row('u2', 'b', 60, '2026-12-15 10:50', 20, 3),
    row('u1', 'c', 70, '2026-12-15 10:40', 800, 7),
    row('u4', 'c', 100, '2026-12-16 09:50', 900, 10),
  ],
  prizes: [prize('u1', '2026-12-15 12:00'), prize('u4', '2026-12-16 12:00')],
};

const ev = (userId: string, type: string, at: string, extra: Partial<ReportEvent> = {}): ReportEvent => ({ userId, type, at: iso(at), challengeId: '', qid: null, correct: null, value: null, seconds: null, result: '', ...extra });
const answer = (userId: string, at: string, challengeId: string, qid: number, correct: boolean) => ev(userId, 'answer', at, { challengeId, qid, correct, seconds: 5 });
const EVENTS: ReportEvent[] = [
  answer('u1', '2026-12-15 10:21', 'b', 61, false),
  answer('u1', '2026-12-15 10:22', 'b', 61, false),
  answer('u2', '2026-12-15 10:46', 'b', 61, true),
  answer('u4', '2026-12-16 09:36', 'b', 61, false),
  answer('u1', '2026-12-15 10:23', 'b', 62, true),
  answer('u2', '2026-12-15 10:47', 'b', 62, true),
  answer('u3', '2026-12-15 11:21', 'b', 62, false),
  answer('u4', '2026-12-16 09:37', 'b', 62, true),
  answer('u1', '2026-12-15 10:26', 'c', 5, false),
  answer('u4', '2026-12-16 09:38', 'c', 5, false),
  ev('u1', 'login', '2026-12-15 10:00'),
  ev('u1', 'login', '2026-12-16 09:00'),
  ev('u2', 'login', '2026-12-15 10:30'),
  ev('u3', 'login', '2026-12-15 23:00'),
  ev('u3', 'login', '2026-12-16 00:30'),
  ev('u1', 'run_start', '2026-12-15 10:05', { challengeId: 'a' }),
  ev('u1', 'run_start', '2026-12-15 10:50', { challengeId: 'a' }),
  ev('u2', 'run_start', '2026-12-15 10:35', { challengeId: 'a' }),
  ev('u1', 'run_start', '2026-12-15 10:20', { challengeId: 'b' }),
  ev('u1', 'game_end', '2026-12-15 10:30', { challengeId: 'b', value: 5, result: 'perfect' }),
  ev('u2', 'game_end', '2026-12-15 10:50', { challengeId: 'b', value: 2, result: 'over' }),
  ev('u3', 'game_end', '2026-12-15 11:25', { challengeId: 'b', value: 3, result: 'over' }),
  ev('u1', 'game_end', '2026-12-15 10:40', { challengeId: 'c', value: 7, result: 'exam_done' }),
  ev('u1', 'complete', '2026-12-15 10:15', { challengeId: 'a', value: 50, seconds: 600 }), // completions come from the ledger, not from this event
];

const build = (period = periodOf(null, null), events: ReportEvent[] = [], extra: Partial<ReportInput> = {}) => buildReport({ ...FIXTURE, events, period, ...extra });
const byId = (report: ReturnType<typeof build>, id: string) => report.challenges.find((c) => c.id === id)!;

describe('buildReport (api/src/report.ts)', () => {
  it('an empty database gives a complete, all-zero report', () => {
    const report = build(periodOf(null, null), [], { users: [], progress: [], ledger: [], prizes: [] });
    expect(report.totals).toEqual({ users: 0, joined: 0, participants: 0, participationRate: 0, completions: 0, avgCompleted: 0, avgPoints: 0, pointsAwarded: 0, prizesReceived: 0, prizesPending: 0 });
    // nobody took part: the averages have nothing to divide by (null, not 0), the steps are there with 0 people, the challenge total still stands
    expect(report.summary).toEqual({
      participants: 0,
      signups: 0,
      playUsers: 0,
      avgPlaySeconds: null,
      avgChallengeSeconds: null,
      avgPoints: null,
      maxPoints: null,
      maxPossiblePoints: 250, // the published challenges a + b + c (the unpublished d does not count)
      avgCompletedPerUser: null,
      challengeCount: 3,
      tiers: [{ min: 800, users: 0, share: 0 }, { min: 1600, users: 0, share: 0 }, { min: 2000, users: 0, share: 0 }],
    });
    expect(report.timeline).toEqual({ unit: 'day', buckets: [] });
    expect(report.challenges.map((c) => [c.id, c.started, c.completed, c.completionRate, c.avgSeconds, c.popularityRank])).toEqual([
      ['a', 0, 0, 0, null, null],
      ['b', 0, 0, 0, null, null],
      ['c', 0, 0, 0, null, null],
    ]);
    expect(report.distributions.completed).toEqual([{ count: 0, users: 0 }]);
    expect(report.distributions.points.every((b) => b.users === 0)).toBe(true);
    expect(report.hourly).toEqual({ days: [] });
    expect(report.categories.map((c) => [c.id, c.challengeCount, c.completions, c.startedUsers, c.avgPerChallenge, c.avgCompletionRate])).toEqual([
      ['copilot-cowork', 1, 0, 0, 0, 0],
      ['code-runtime', 0, 0, 0, null, 0],
      ['studio-agent365', 0, 0, 0, null, 0],
      ['quiz', 2, 0, 0, 0, 0],
    ]);
    expect(report.quiz).toMatchObject({ maxPoints: 200, participants: 0, avgPoints: null });
    expect(report.quiz.distribution.map((d) => d.users)).toEqual([0, 0, 0, 0, 0, 0]);
    expect(report.questions).toEqual([]);
    expect(report.events).toMatchObject({ available: false, count: 0, dailyAccess: [], retries: [], plays: [] });
    expect(report.period).toEqual({ from: null, to: null, firstActivity: null, lastActivity: null });
    expect(report.generatedAtKst).toBe('2026-12-16 18:00');
  });

  it('counts several users over the whole period', () => {
    const report = build();
    expect(report.totals).toEqual({
      users: 6,
      joined: 6,
      participants: 5,
      participationRate: 0.833,
      completions: 4, // a: u1 u4 · b: u1 (full score) · c: u4 (full score); the partial scores of u2 (b) and u1 (c) are not completions
      avgCompleted: 0.7,
      avgPoints: 71.7,
      pointsAwarded: 430,
      prizesReceived: 2,
      prizesPending: 4,
    });
    expect(report.period).toMatchObject({ firstActivity: '2026-12-15', lastActivity: '2026-12-16' });

    const a = byId(report, 'a');
    expect(a).toMatchObject({ kind: 'click', started: 5, completed: 2, completionRate: 0.4, avgSeconds: 450, p50Seconds: 450, score: null });
    // where the runs that did not finish stand now: u5 (older version → 0%) · u3 (25%) · u2 (50%)
    expect(a.dropoff!.map((d) => d.users)).toEqual([1, 1, 1, 0]);
    expect(a.dropoff!.map((d) => d.label)).toEqual(['0~25%', '25~50%', '50~75%', '75~100%']);

    const b = byId(report, 'b');
    expect(b).toMatchObject({ kind: 'game', started: 3, completed: 1, completionRate: 0.333, avgSeconds: 40, p50Seconds: 40, dropoff: null });
    expect(b.score).toEqual({ total: 5, avg: 2.7, distribution: [0, 1, 2, 3, 4, 5].map((score) => ({ score, users: [1, 0, 0, 1, 0, 1][score] })), perfect: 1, perfectRate: 0.333 });

    const c = byId(report, 'c');
    expect(c).toMatchObject({ kind: 'exam', started: 2, completed: 1, completionRate: 0.5, avgSeconds: 900 });
    expect(c.score).toMatchObject({ total: 10, avg: 8.5, perfect: 1, perfectRate: 0.5 });
    expect(c.score!.distribution.filter((d) => d.users > 0)).toEqual([{ score: 7, users: 1 }, { score: 10, users: 1 }]);

    expect(report.challenges.map((c) => c.id)).toEqual(['a', 'b', 'c']); // the unpublished one without records is left out
    expect(report.challenges.map((c) => [c.id, c.popularityRank])).toEqual([['a', 1], ['b', 2], ['c', 3]]);

    expect(report.distributions.completed).toEqual([{ count: 0, users: 4 }, { count: 1, users: 0 }, { count: 2, users: 2 }]);
    expect(report.distributions.points.map((d) => [d.label, d.users])).toEqual([['0', 3], ['1-49', 0], ['50-99', 1], ['100-199', 1], ['200-499', 1], ['500+', 0]]);
  });

  it('draws the timeline hour by hour in KST, with empty hours in between', () => {
    const { timeline } = build();
    expect(timeline.unit).toBe('hour'); // 29 hours
    expect(timeline.buckets).toHaveLength(30);
    expect(timeline.buckets[0]).toEqual({ t: '2026-12-15T10', signups: 2, starts: 5, completes: 2 });
    expect(timeline.buckets[1]).toEqual({ t: '2026-12-15T11', signups: 1, starts: 2, completes: 0 });
    expect(timeline.buckets[2]).toEqual({ t: '2026-12-15T12', signups: 0, starts: 0, completes: 0 });
    expect(timeline.buckets.at(-1)).toEqual({ t: '2026-12-16T15', signups: 1, starts: 0, completes: 0 });
    const sum = (key: 'signups' | 'starts' | 'completes') => timeline.buckets.reduce((n, b) => n + b[key], 0);
    expect([sum('signups'), sum('starts'), sum('completes')]).toEqual([6, 10, 4]);
  });

  it('switches to days when the window is longer than three days and never leaves a gap', () => {
    const wide = build(periodOf('2026-12-10', '2026-12-20'));
    expect(wide.timeline.unit).toBe('day');
    expect(wide.timeline.buckets.map((b) => b.t)).toEqual(['10', '11', '12', '13', '14', '15', '16', '17', '18', '19', '20'].map((d) => `2026-12-${d}`));
    expect(wide.timeline.buckets.find((b) => b.t === '2026-12-15')).toEqual({ t: '2026-12-15', signups: 3, starts: 7, completes: 2 });
  });

  it('a period is a window on event times (KST dates, both ends included)', () => {
    const day2 = build(periodOf('2026-12-16', '2026-12-16'));
    expect(day2.totals).toEqual({
      users: 6, // everyone who joined by the end of that day
      joined: 3,
      participants: 2,
      participationRate: 0.333,
      completions: 2,
      avgCompleted: 0.3,
      avgPoints: 25,
      pointsAwarded: 150,
      prizesReceived: 2,
      prizesPending: 4,
    });
    expect(byId(day2, 'a')).toMatchObject({ started: 2, completed: 1, completionRate: 0.5 });
    expect(byId(day2, 'a').dropoff!.map((d) => d.users)).toEqual([1, 0, 0, 0]);
    expect(byId(day2, 'b')).toMatchObject({ started: 0, completed: 0, completionRate: 0, avgSeconds: null, popularityRank: null });
    expect(byId(day2, 'c')).toMatchObject({ started: 1, completed: 1 });
    expect(day2.timeline.unit).toBe('hour');
    expect(day2.timeline.buckets).toHaveLength(24);
    expect(day2.timeline.buckets[0]!.t).toBe('2026-12-16T00');

    const day1 = build(periodOf('2026-12-15', '2026-12-15'));
    expect(day1.totals).toMatchObject({ users: 3, joined: 3, participants: 3, participationRate: 1, completions: 2, pointsAwarded: 280, prizesReceived: 1, prizesPending: 2 });

    const open = build(periodOf('2026-12-16', null));
    expect(open.totals).toMatchObject({ users: 6, joined: 3, participants: 2 });
    const before = build(periodOf(null, '2026-12-15'));
    expect(before.totals).toMatchObject({ users: 3, participants: 3 });

    const nobody = build(periodOf('2026-12-01', '2026-12-02'));
    expect(nobody.totals).toMatchObject({ users: 0, participants: 0, completions: 0, pointsAwarded: 0, prizesReceived: 0 });
    expect(nobody.timeline.buckets).toHaveLength(48);
  });

  it('adds the runs and scores up by hub category: completions, share, people, points and the per-challenge figures', () => {
    const { categories, totals } = build();
    expect(categories.map((c) => c.id)).toEqual(['copilot-cowork', 'code-runtime', 'studio-agent365', 'quiz']); // screen order; no 'other' while nothing falls under it
    const by = (id: string) => categories.find((c) => c.id === id)!;
    expect(by('copilot-cowork')).toEqual({
      id: 'copilot-cowork',
      label: '코파일럿 · 코워크',
      challengeIds: ['a'],
      challengeCount: 1,
      completions: 2,
      completionShare: 0.5,
      completedUsers: 2,
      startedUsers: 5,
      scoredUsers: 2,
      completionRate: 0.4,
      pointsAwarded: 100,
      avgPerChallenge: 2,
      avgCompletionRate: 0.4,
    });
    // quiz = b (game) + c (exam): full scores are u1 (b) and u4 (c); u2 (b) and u1 (c) only have a partial score, u3 only started
    expect(by('quiz')).toEqual({
      id: 'quiz',
      label: '퀴즈',
      challengeIds: ['b', 'c'],
      challengeCount: 2,
      completions: 2,
      completionShare: 0.5,
      completedUsers: 2,
      startedUsers: 4,
      scoredUsers: 3,
      completionRate: 0.5,
      pointsAwarded: 330,
      avgPerChallenge: 1,
      avgCompletionRate: 0.25, // 2 / (2 challenges × 4 people who started)
    });
    // a category without a challenge or a record stays in the list with zeros (nothing to divide by → no average)
    expect(by('code-runtime')).toEqual({ id: 'code-runtime', label: '코드 · Managed Runtime', challengeIds: [], challengeCount: 0, completions: 0, completionShare: 0, completedUsers: 0, startedUsers: 0, scoredUsers: 0, completionRate: 0, pointsAwarded: 0, avgPerChallenge: null, avgCompletionRate: 0 });
    expect(by('studio-agent365')).toMatchObject({ label: 'Copilot Studio · Agent 365', challengeCount: 0, completions: 0, avgPerChallenge: null });

    // the categories add up to the headline numbers and to the challenge table
    expect(categories.reduce((n, c) => n + c.completions, 0)).toBe(totals.completions);
    expect(categories.reduce((n, c) => n + c.pointsAwarded, 0)).toBe(totals.pointsAwarded);
    const report = build();
    for (const c of categories) expect(c.challengeIds.reduce((n, id) => n + byId(report, id).completed, 0)).toBe(c.completions);
  });

  it('files a challenge without a (known) category — and records of a challenge that left the manifest — under "기타" so the sums still match', () => {
    const [a, b, c, d] = SPECS as [ChallengeSpec, ChallengeSpec, ChallengeSpec, ChallengeSpec];
    const { category: _removed, ...noCategory } = c;
    const report = build(periodOf(null, null), [], {
      challenges: [a, { ...b, category: 'brand-new' }, noCategory, d],
      progress: [...FIXTURE.progress, run('u3', 'gone', 1, '2026-12-15 11:30')],
      ledger: [...FIXTURE.ledger, row('u2', 'gone', 20, '2026-12-15 11:00', 30)],
    });
    expect(report.categories.map((x) => x.id)).toEqual(['copilot-cowork', 'code-runtime', 'studio-agent365', 'quiz', 'other']);
    expect(report.categories.find((x) => x.id === 'quiz')).toMatchObject({ challengeIds: [], challengeCount: 0, completions: 0 });
    expect(report.categories.find((x) => x.id === 'other')).toEqual({
      id: 'other',
      label: '기타',
      challengeIds: ['b', 'c'],
      challengeCount: 3, // b, c and the id 'gone' that is no longer in the manifest
      completions: 3,
      completionShare: 0.6,
      completedUsers: 3,
      startedUsers: 4,
      scoredUsers: 3,
      completionRate: 0.75,
      pointsAwarded: 350,
      avgPerChallenge: 1,
      avgCompletionRate: 0.25,
    });
    expect(report.categories.reduce((n, x) => n + x.completions, 0)).toBe(report.totals.completions);
    expect(report.quiz).toEqual({ maxPoints: 0, participants: 0, avgPoints: null, distribution: [] });
  });

  it('categories follow the period window like everything else', () => {
    const day2 = build(periodOf('2026-12-16', '2026-12-16'));
    const by = (id: string) => day2.categories.find((c) => c.id === id)!;
    expect(by('copilot-cowork')).toMatchObject({ completions: 1, completionShare: 0.5, completedUsers: 1, startedUsers: 2, scoredUsers: 1, completionRate: 0.5, pointsAwarded: 50, avgPerChallenge: 1, avgCompletionRate: 0.5 });
    // b was not played that day but is still one of the two quiz challenges
    expect(by('quiz')).toMatchObject({ challengeIds: ['b', 'c'], completions: 1, completionShare: 0.5, startedUsers: 1, scoredUsers: 1, pointsAwarded: 100, avgPerChallenge: 0.5, avgCompletionRate: 0.5 });
    expect(build(periodOf('2026-12-01', '2026-12-02')).categories.map((c) => [c.id, c.completions, c.startedUsers, c.completionShare])).toEqual([
      ['copilot-cowork', 0, 0, 0],
      ['code-runtime', 0, 0, 0],
      ['studio-agent365', 0, 0, 0],
      ['quiz', 0, 0, 0],
    ]);
  });

  it('summary: participants, points per participant, play time per person, challenges per participant — over the whole period', () => {
    const report = build();
    const { summary, totals } = report;
    // u1 220 points (a 50 + b 100 + c 70) · u2 60 · u3 started only · u4 150 · u5 started only → 430 over the 5 participants; u6 never did anything
    // finished: a (u1 600 s, u4 300 s), b (u1 40 s, full score), c (u4 900 s, full score) = 4; u2's 60 points on b and u1's 70 on c are partial scores
    expect(summary).toEqual({
      participants: 5,
      signups: 6,
      playUsers: 2,
      avgPlaySeconds: 920, // u1 600 + 40 = 640 · u4 300 + 900 = 1200 → (640 + 1200) / 2
      avgChallengeSeconds: 460, // (600 + 300 + 40 + 900) / 4
      avgPoints: 86, // 430 / 5 participants (totals.avgPoints divides by all 6 users: 71.7)
      maxPoints: 220,
      maxPossiblePoints: 250,
      avgCompletedPerUser: 0.8, // 4 / 5 (totals.avgCompleted divides by all 6 users: 0.7)
      challengeCount: 3,
      tiers: [{ min: 800, users: 0, share: 0 }, { min: 1600, users: 0, share: 0 }, { min: 2000, users: 0, share: 0 }],
    });
    expect(summary.participants).toBe(totals.participants);
    expect(summary.signups).toBe(totals.users);
    expect(summary.avgChallengeSeconds).toBe(Math.round((byId(report, 'a').avgSeconds! * 2 + byId(report, 'b').avgSeconds! + byId(report, 'c').avgSeconds!) / 4)); // same rows as challenges[].avgSeconds
    expect(Object.keys(summary).sort()).toEqual(['avgChallengeSeconds', 'avgCompletedPerUser', 'avgPlaySeconds', 'avgPoints', 'challengeCount', 'maxPoints', 'maxPossiblePoints', 'participants', 'playUsers', 'signups', 'tiers']);
  });

  it('summary follows the period window like everything else', () => {
    // 16 Dec: u4 finishes a (300 s) and c (900 s, full score) = 150 points; u5 only starts a; everyone who joined by then (6) is signed up
    expect(build(periodOf('2026-12-16', '2026-12-16')).summary).toMatchObject({ participants: 2, signups: 6, playUsers: 1, avgPlaySeconds: 1200, avgChallengeSeconds: 600, avgPoints: 75, maxPoints: 150, avgCompletedPerUser: 1 });
    // 15 Dec: u1 640 s, u2's partial b gives no finished challenge, u3 only starts
    expect(build(periodOf('2026-12-15', '2026-12-15')).summary).toMatchObject({ participants: 3, signups: 3, playUsers: 1, avgPlaySeconds: 640, avgChallengeSeconds: 320, avgPoints: 93.3, maxPoints: 220, avgCompletedPerUser: 0.7 });
    // a window with nobody: nothing to average, no "0 seconds"
    expect(build(periodOf('2026-12-01', '2026-12-02')).summary).toMatchObject({ participants: 0, signups: 0, playUsers: 0, avgPlaySeconds: null, avgChallengeSeconds: null, avgPoints: null, maxPoints: null, avgCompletedPerUser: null, maxPossiblePoints: 250, challengeCount: 3 });
  });

  it('summary tiers are cumulative and exactly at the bound: 799 is not in 800, 800 / 1,600 / 2,000 are', () => {
    expect(SUMMARY_TIER_MINS).toEqual([800, 1600, 2000]);
    const big: ChallengeSpec[] = ['p1', 'p2'].map((id) => ({ id, title: id, points: 2000, total: 3, published: true, kind: 'click', version: '1' }));
    // totals per person: 799 · 800 · 1,599 · 1,600 · 1,999 · 2,000 · 2,001 (the last one over two challenges: the points of one person are added up)
    const totals = [799, 800, 1599, 1600, 1999, 2000];
    const users = [...totals.map((_, i) => `s${i + 1}`), 's7'].map((id) => ({ id, createdAt: iso('2026-12-15 10:00') }));
    const ledger = [...totals.map((points, i) => row(`s${i + 1}`, 'p1', points, '2026-12-15 11:00', 100)), row('s7', 'p1', 1000, '2026-12-15 11:00', 100), row('s7', 'p2', 1001, '2026-12-15 11:10', 200)];
    const { summary } = build(periodOf(null, null), [], { challenges: big, users, progress: [], ledger, prizes: [] });
    expect(summary.tiers).toEqual([
      { min: 800, users: 6, share: 0.857 }, // 800 1,599 1,600 1,999 2,000 2,001
      { min: 1600, users: 4, share: 0.571 }, // 1,600 1,999 2,000 2,001
      { min: 2000, users: 2, share: 0.286 }, // 2,000 2,001
    ]);
    expect(summary).toMatchObject({ participants: 7, maxPoints: 2001, maxPossiblePoints: 4000, challengeCount: 2, playUsers: 7, avgPlaySeconds: 129 }); // s7: 100 + 200 = 300 → (6 × 100 + 300) / 7 = 128.6
    // a person with 2,000 points is in every step, so the steps can only shrink
    expect(summary.tiers.map((t) => t.users)).toEqual([...summary.tiers.map((t) => t.users)].sort((a, b) => b - a));
  });

  it('summary: a person who only started counts as a participant with 0 points; a row without a usable duration is finished but adds no play time', () => {
    const noDuration = row('u2', 'a', 50, '2026-12-15 11:00', Number.NaN);
    const { summary, totals } = build(periodOf(null, null), [], { ledger: [...FIXTURE.ledger, noDuration] });
    expect(summary).toMatchObject({ participants: 5, playUsers: 2, avgPlaySeconds: 920, avgChallengeSeconds: 460, maxPoints: 220, avgPoints: 96 }); // 480 / 5
    expect(totals.completions).toBe(5); // the row still counts as a finished challenge
    expect(summary.avgCompletedPerUser).toBe(1);
  });

  it('quiz: the points of one person added over all quiz challenges, in five equal steps of the maximum', () => {
    // u1 100 + 70 = 170 · u2 60 · u3 started only → 0 · u4 100
    expect(build().quiz).toEqual({
      maxPoints: 200,
      participants: 4,
      avgPoints: 82.5,
      distribution: [
        { label: '0', min: 0, max: 0, users: 1 },
        { label: '1~40', min: 1, max: 40, users: 0 },
        { label: '41~80', min: 41, max: 80, users: 1 },
        { label: '81~120', min: 81, max: 120, users: 1 },
        { label: '121~160', min: 121, max: 160, users: 0 },
        { label: '161~200', min: 161, max: 200, users: 1 },
      ],
    });
    // nobody yet: every step is there with 0 people
    const none = build(periodOf('2026-12-01', '2026-12-02')).quiz;
    expect(none).toMatchObject({ maxPoints: 200, participants: 0, avgPoints: null });
    expect(none.distribution.map((d) => d.users)).toEqual([0, 0, 0, 0, 0, 0]);
    // 750 = five quizzes of 150: steps of 150
    const five = ['q1', 'q2', 'q3', 'q4', 'q5'].map((id): ChallengeSpec => ({ id, title: id, points: 150, total: 5, published: true, kind: 'game', version: '1', category: 'quiz' }));
    const big = build(periodOf(null, null), [], { challenges: five, progress: [], ledger: [row('u1', 'q1', 150, '2026-12-15 10:00', 30, 5), row('u1', 'q2', 90, '2026-12-15 10:10', 30, 3), row('u2', 'q1', 30, '2026-12-15 10:20', 30, 1)] }).quiz;
    expect(big).toMatchObject({ maxPoints: 750, participants: 2, avgPoints: 135 });
    expect(big.distribution.map((d) => d.label)).toEqual(['0', '1~150', '151~300', '301~450', '451~600', '601~750']);
    expect(big.distribution.map((d) => d.users)).toEqual([0, 1, 1, 0, 0, 0]); // u2 30 · u1 240
  });

  it('hourly: 24 slots per KST day; a login after midnight KST belongs to the next day; people are counted once per hour', () => {
    const slots = (list: number[]) => list.map((n, hour) => [hour, n]).filter(([, n]) => n! > 0);
    const { hourly, timeline } = build(periodOf(null, null), EVENTS);
    expect(hourly.days.map((d) => d.date)).toEqual(['2026-12-15', '2026-12-16']);
    for (const day of hourly.days) for (const key of ['signups', 'starts', 'completes', 'access'] as const) expect(day[key]).toHaveLength(24);
    const [d15, d16] = hourly.days as [(typeof hourly.days)[number], (typeof hourly.days)[number]];
    expect(slots(d15.signups)).toEqual([[10, 2], [11, 1]]);
    expect(slots(d15.starts)).toEqual([[10, 5], [11, 2]]);
    expect(slots(d15.completes)).toEqual([[10, 2]]);
    // u3 logs in at 23:00 on the 15th and at 00:30 on the 16th (KST); in UTC both are on the 15th
    expect(slots(d15.access)).toEqual([[10, 2], [23, 1]]);
    expect(slots(d16.signups)).toEqual([[9, 2], [15, 1]]);
    expect(slots(d16.starts)).toEqual([[9, 3]]);
    expect(slots(d16.completes)).toEqual([[9, 2]]);
    expect(slots(d16.access)).toEqual([[0, 1], [9, 1]]);
    // the same people and runs as the timeline
    const total = (key: 'signups' | 'starts' | 'completes') => hourly.days.reduce((n, d) => n + d[key].reduce((a, b) => a + b, 0), 0);
    expect([total('signups'), total('starts'), total('completes')]).toEqual([6, 10, 4]);
    expect(timeline.buckets.reduce((n, b) => n + b.completes, 0)).toBe(4);

    // the window cuts the days; a day with only a login is a day too; the same person twice in an hour is one
    expect(build(periodOf('2026-12-16', '2026-12-16'), EVENTS).hourly.days).toEqual([d16]);
    const logins = [ev('u1', 'login', '2026-12-15 10:05'), ev('u1', 'login', '2026-12-15 10:40'), ev('u2', 'login', '2026-12-15 10:59'), ev('u2', 'login', '2026-12-17 03:00')];
    const only = build(periodOf(null, null), logins).hourly.days;
    expect(only.map((d) => d.date)).toEqual(['2026-12-15', '2026-12-16', '2026-12-17']);
    expect(only[0]!.access[10]).toBe(2);
    expect(slots(only[2]!.access)).toEqual([[3, 1]]);
    expect(only[2]!.signups.every((n) => n === 0)).toBe(true);
    expect(build(periodOf(null, null)).hourly.days.every((d) => d.access.every((n) => n === 0))).toBe(true); // no log, no access
  });

  it('events: wrong answers per question ranked by rate, KST login days, retries and game results', () => {
    const report = build(periodOf(null, null), EVENTS);
    expect(report.events.available).toBe(true);
    expect(report.events.count).toBe(EVENTS.length);
    expect(report.questions).toEqual([
      { challengeId: 'c', challengeTitle: '시험 C', qid: 5, label: '문제 5', attempts: 2, wrong: 2, wrongRate: 1, rank: 1 },
      { challengeId: 'b', challengeTitle: '게임 B', qid: 61, label: '문제 61', attempts: 4, wrong: 3, wrongRate: 0.75, rank: 2 },
      { challengeId: 'b', challengeTitle: '게임 B', qid: 62, label: '문제 62', attempts: 4, wrong: 1, wrongRate: 0.25, rank: 3 },
    ]);
    // u3's second login is 00:30 KST on the 16th although it is still the 15th in UTC
    expect(report.events.dailyAccess).toEqual([
      { date: '2026-12-15', users: 3, logins: 3 },
      { date: '2026-12-16', users: 2, logins: 2 },
    ]);
    expect(report.events.returning).toEqual({ loginUsers: 3, returningUsers: 2 }); // u1 (15th + 16th) and u3 (15th + 16th)
    expect(report.events.retries).toEqual([
      { challengeId: 'a', challengeTitle: '따라 하기 A', runStarts: 3, users: 2, retryUsers: 1 },
      { challengeId: 'b', challengeTitle: '게임 B', runStarts: 1, users: 1, retryUsers: 0 },
    ]);
    expect(report.events.plays).toEqual([
      { challengeId: 'b', challengeTitle: '게임 B', kind: 'game', plays: 3, avgScore: 3.3, perfect: 1, over: 2, examDone: 0 },
      { challengeId: 'c', challengeTitle: '시험 C', kind: 'exam', plays: 1, avgScore: 7, perfect: 0, over: 0, examDone: 1 },
    ]);

    const day2 = build(periodOf('2026-12-16', '2026-12-16'), EVENTS);
    expect(day2.events.count).toBe(5); // u4's three answers + the two logins of the 16th (u1 09:00, u3 00:30)
    // on the 16th u4 got b61 and c5 wrong (both 100%: the lower challenge id first) and b62 right
    expect(day2.questions.map((q) => [q.qid, q.attempts, q.wrongRate])).toEqual([[61, 1, 1], [5, 1, 1], [62, 1, 0]]);
    expect(build(periodOf('2026-12-01', '2026-12-02'), EVENTS).events).toMatchObject({ available: false, count: 0 });
  });

  it('says when the log began later than the records of the period (what only the log knows is missing before that)', () => {
    const all = build(periodOf(null, null), EVENTS);
    expect(all.events).toMatchObject({ since: '2026-12-15 10:00', incomplete: false });
    const lateLog = build(periodOf(null, null), EVENTS.filter((e) => Date.parse(e.at) >= kst('2026-12-15 12:00') || (e.type === 'login' && e.userId === 'u2')));
    expect(lateLog.events.since).toBe('2026-12-15 10:30');
    expect(lateLog.events.incomplete).toBe(true); // u1 signed up at 10:00, half an hour before the first line
    const onlyLate = build(periodOf(null, null), [ev('u1', 'login', '2026-12-16 09:00')]);
    expect(onlyLate.events).toMatchObject({ available: true, since: '2026-12-16 09:00', incomplete: true });
    expect(build(periodOf('2026-12-16', '2026-12-16'), EVENTS).events.incomplete).toBe(false); // the window starts after the first line
    expect(build(periodOf(null, null), []).events).toMatchObject({ available: false, since: null, incomplete: false });
    // a sign-up row and its own first line are written in the same request: a few seconds apart is not "before the log"
    expect(build(periodOf(null, null), [ev('u1', 'login', '2026-12-15 10:00')]).events.incomplete).toBe(false);
  });

  it('never contains an e-mail, a nickname or a user id — also when the input rows carry them', () => {
    const report = build(periodOf(null, null), EVENTS);
    const text = JSON.stringify(report);
    for (const id of ['u1', 'u2', 'u3', 'u4', 'u5', 'u6']) expect(text).not.toMatch(new RegExp(`"${id}"`));
    expect(text).not.toMatch(/@/);
    expect(text).not.toMatch(/개인 메모/); // the prize note stays on the server
    expect(Object.keys(report).sort()).toEqual(['categories', 'challenges', 'distributions', 'events', 'generatedAt', 'generatedAtKst', 'hourly', 'period', 'questions', 'quiz', 'summary', 'timeline', 'timezone', 'totals', 'version']);
    // the summary holds single numbers only: no list of people, so also nobody's best score can be tied to a person
    expect(Object.keys(report.summary).sort()).toEqual(['avgChallengeSeconds', 'avgCompletedPerUser', 'avgPlaySeconds', 'avgPoints', 'challengeCount', 'maxPoints', 'maxPossiblePoints', 'participants', 'playUsers', 'signups', 'tiers']);
    expect(report.summary.tiers.map((t) => Object.keys(t).sort())).toEqual([['min', 'share', 'users'], ['min', 'share', 'users'], ['min', 'share', 'users']]);
    // the new sections hold counts, hub-category ids and challenge ids only
    expect(Object.keys(report.categories[0]!).sort()).toEqual(['avgCompletionRate', 'avgPerChallenge', 'challengeCount', 'challengeIds', 'completedUsers', 'completionRate', 'completionShare', 'completions', 'id', 'label', 'pointsAwarded', 'scoredUsers', 'startedUsers']);
    expect(Object.keys(report.hourly.days[0]!).sort()).toEqual(['access', 'completes', 'date', 'signups', 'starts']);
  });

  it('lists the same hub categories (ids, labels, order) as the front end — the server keeps a copy', () => {
    expect(REPORT_CATEGORIES).toEqual(CHALLENGE_CATEGORIES.map(({ id, label }: { id: string; label: string }) => ({ id, label })));
    expect(OTHER_CATEGORY).toEqual({ id: SHARED_OTHER.id, label: SHARED_OTHER.label });
  });

  it('uses the same score steps as the plain-JS twin (the screen, CSV and share page read them from the response)', () => {
    expect(mockReport.SUMMARY_TIER_MINS).toEqual([...SUMMARY_TIER_MINS]);
  });

  it('gives exactly the same report as the plain-JS twin of the local mock API, for every period', () => {
    for (const period of [periodOf(null, null), periodOf('2026-12-15', '2026-12-15'), periodOf('2026-12-16', '2026-12-16'), periodOf('2026-12-10', '2026-12-20'), periodOf('2026-12-16', null), periodOf(null, '2026-12-15'), periodOf('2026-12-01', '2026-12-02')]) {
      const input = { ...FIXTURE, events: EVENTS, period };
      expect(mockReport.buildReport(structuredClone(input))).toEqual(buildReport(input));
    }
    expect(mockReport.buildReport({ ...FIXTURE, users: [], progress: [], ledger: [], prizes: [], events: [], period: periodOf(null, null) })).toEqual(build(periodOf(null, null), [], { users: [], progress: [], ledger: [], prizes: [] }));
    // unknown / missing categories and a challenge that left the manifest ("기타"), also over a window
    const [a, b, c, d] = SPECS as [ChallengeSpec, ChallengeSpec, ChallengeSpec, ChallengeSpec];
    const { category: _removed, ...noCategory } = c;
    const odd = {
      ...FIXTURE,
      challenges: [a, { ...b, category: 'brand-new' }, noCategory, d],
      progress: [...FIXTURE.progress, run('u3', 'gone', 1, '2026-12-15 11:30')],
      ledger: [...FIXTURE.ledger, row('u2', 'gone', 20, '2026-12-15 11:00', 30)],
      events: EVENTS,
    };
    for (const period of [periodOf(null, null), periodOf('2026-12-15', '2026-12-15'), periodOf('2026-12-16', '2026-12-16')]) {
      expect(mockReport.buildReport(structuredClone({ ...odd, period }))).toEqual(buildReport({ ...odd, period }));
    }
  });
});

describe('challengeSpecs', () => {
  it('tells click-through, game and exam challenges apart from the manifest entry', async () => {
    const entry = (await accountsCatalog.find(CH))!;
    const click = challengeInfo({ ...entry, challenge: { ...entry.challenge!, category: 'quiz' } })!;
    const game = challengeInfo({ ...entry, id: 'ch-game', challenge: { ...entry.challenge!, game: true } })!;
    const exam = challengeInfo({ ...entry, id: 'ch-copilot-exam', challenge: { ...entry.challenge!, game: true } })!;
    expect(challengeSpecs([click, game, exam]).map((s) => [s.id, s.kind, s.total, s.points])).toEqual([
      [CH, 'click', 5, 50],
      ['ch-game', 'game', 5, 50],
      ['ch-copilot-exam', 'exam', 5, 50],
    ]);
    // the manifest category is carried over; without one the spec has no category (the report files it under "기타")
    expect(challengeSpecs([click, game]).map((s) => s.category)).toEqual(['quiz', undefined]);
  });
});

const T0 = Date.parse('2026-11-23T05:00:00.000Z');
const PERSON = [
  { n: 1, email: 'canary.one@example.com', nickname: '카나리아원' },
  { n: 2, email: 'canary.two@example.com', nickname: '카나리아투' },
  { n: 3, email: 'canary.three@example.com', nickname: '카나리아쓰리' },
];

describe.each(storeKinds)('GET /api/admin/report (%s)', (kind) => {
  const setup = (options: Parameters<typeof harness>[0] = {}) => harness({ kind, accounts: true, ...options });

  /** Three people with e-mail and nickname (the canaries): p1 finishes CH and CH2, p2 finishes CH, p3 only starts CH; p1 has a prize. */
  async function seed(h: ReturnType<typeof setup>) {
    const claim = (n: number, email: string) => h.call('GET', '/api/account', { token: h.userToken(n, email) });
    const nick = (n: number, nickname: string) => h.call('PATCH', '/api/account', { token: h.userToken(n), body: { nickname } });
    await claim(1, PERSON[0]!.email);
    await nick(1, PERSON[0]!.nickname);
    await h.completeRun(h.userToken(1), CH, CH_FLOW);
    await h.completeRun(h.userToken(1), CH2, CH2_FLOW);
    h.clock.now = T0 + 120_000;
    await claim(2, PERSON[1]!.email);
    await nick(2, PERSON[1]!.nickname);
    await h.completeRun(h.userToken(2), CH, CH_FLOW, 2000);
    h.clock.now = T0 + 240_000;
    await claim(3, PERSON[2]!.email);
    await nick(3, PERSON[2]!.nickname);
    await h.chProgress(h.userToken(3), CH, CH_FLOW[0]!);
    h.clock.advance(1000);
    const admin = await h.adminToken();
    await h.call('PATCH', `/api/admin/users/${guid(1)}/prize`, { token: admin, body: { received: true, note: '현장 수령 메모' } });
    return admin;
  }

  it('answers the anonymous aggregate for the instructor token and nothing personal', async () => {
    const h = setup();
    const admin = await seed(h);
    const res = await h.call('GET', '/api/admin/report', { token: admin });
    expect(res.status).toBe(200);
    expect(res.headers['Cache-Control']).toBe('no-store');
    expect(res.body.totals).toMatchObject({ users: 3, participants: 3, participationRate: 1, completions: 3, pointsAwarded: 130, prizesReceived: 1, prizesPending: 2 });
    // p1 80 points (CH 50 + CH2 30), p2 50, p3 only started: 130 over 3 participants; the best score is a bare number
    expect(res.body.summary).toMatchObject({ participants: 3, signups: 3, avgPoints: 43.3, maxPoints: 80, avgCompletedPerUser: 1, challengeCount: 3 });
    expect(res.body.summary.tiers).toEqual([{ min: 800, users: 0, share: 0 }, { min: 1600, users: 0, share: 0 }, { min: 2000, users: 0, share: 0 }]);
    expect(res.body.summary.playUsers).toBe(2);
    expect(res.body.challenges.map((c: { id: string; started: number; completed: number }) => [c.id, c.started, c.completed])).toEqual([
      [CH, 3, 2],
      [CH2, 1, 1],
      ['ch-solo', 0, 0],
    ]);
    // the test manifest has no hub categories: everything is filed under "기타", the four real ones stay in the list with zeros
    expect(res.body.categories.map((c: { id: string; completions: number }) => [c.id, c.completions])).toEqual([
      ['copilot-cowork', 0],
      ['code-runtime', 0],
      ['studio-agent365', 0],
      ['quiz', 0],
      ['other', 3],
    ]);
    expect(res.body.categories.at(-1)).toMatchObject({ label: '기타', challengeIds: [CH, CH2, 'ch-solo'], challengeCount: 3, startedUsers: 3, completedUsers: 2, scoredUsers: 2, pointsAwarded: 130 });
    expect(res.body.quiz).toEqual({ maxPoints: 0, participants: 0, avgPoints: null, distribution: [] });
    // all three people signed up, started and p1 / p2 finished in the same KST hour (14:xx); the log counts the three logins
    expect(res.body.hourly.days).toHaveLength(1);
    const [day] = res.body.hourly.days as { date: string; signups: number[]; starts: number[]; completes: number[]; access: number[] }[];
    expect(day).toMatchObject({ date: '2026-11-23' });
    expect([day!.signups[14], day!.starts[14], day!.completes[14], day!.access[14]]).toEqual([3, 4, 3, 3]);
    // p3 did 1 of the 5 actions and stopped: the first slot (0~25%)
    expect(res.body.challenges.find((c: { id: string }) => c.id === CH).dropoff.map((d: { users: number }) => d.users)).toEqual([1, 0, 0, 0]);
    expect(res.body.challenges.some((c: { id: string }) => c.id === CH_DRAFT)).toBe(false);
    // the handlers log login / run_start / complete (p1: 5 lines, p2: 3, p3: 2); no answers are logged for click-through challenges
    expect(res.body.events).toMatchObject({ available: true, count: 10, since: '2026-11-23 14:00', incomplete: false });
    expect(res.body.questions).toEqual([]);
    expect(res.body.events.dailyAccess).toEqual([{ date: '2026-11-23', users: 3, logins: 3 }]);
    expect(res.body.events.retries).toEqual([
      { challengeId: CH, challengeTitle: '합성 챌린지', runStarts: 3, users: 3, retryUsers: 0 },
      { challengeId: CH2, challengeTitle: '두 번째 챌린지', runStarts: 1, users: 1, retryUsers: 0 },
    ]);

    for (const text of [res.text, JSON.stringify(res.body)]) {
      for (const { n, email, nickname } of PERSON) {
        expect(text).not.toContain(email);
        expect(text).not.toContain(nickname);
        expect(text).not.toContain(guid(n));
      }
      expect(text).not.toContain('현장 수령 메모');
      expect(text).not.toMatch(/@/);
    }
    // nothing personal in the log either
    expect(h.logs.join('\n')).toContain('admin: report');
    for (const { email, nickname } of PERSON) {
      expect(h.logs.join('\n')).not.toContain(email);
      expect(h.logs.join('\n')).not.toContain(nickname);
    }
  });

  it('requires the instructor token: 401 without it, 403 for a user token, and the learner endpoints never carry it', async () => {
    const h = setup();
    await seed(h);
    expect((await h.call('GET', '/api/admin/report')).status).toBe(401);
    expect((await h.call('GET', '/api/admin/report', { token: 'garbage' })).status).toBe(401);
    const forbidden = await h.call('GET', '/api/admin/report', { token: h.userToken(1) });
    expect(forbidden.status).toBe(403);
    expect(forbidden.body.code).toBe('forbidden');
    expect(JSON.stringify(forbidden.body)).not.toMatch(/totals|challenges/);
    for (const path of ['/api/account', '/api/challenges', `/api/challenges/${CH}`]) {
      const res = await h.call('GET', path, { token: h.userToken(1) });
      expect(res.text, path).not.toMatch(/participationRate|wrongRate|prizesReceived/);
    }
    expect((await h.call('POST', '/api/admin/report', { token: await h.adminToken(), body: {} })).status).toBe(405);
  });

  it('is closed with the accounts feature (404 accounts_disabled)', async () => {
    const h = harness({ kind });
    const res = await h.call('GET', '/api/admin/report', { token: await h.adminToken() });
    expect(res.status).toBe(404);
    expect(res.body.code).toBe('accounts_disabled');
  });

  it('takes a KST period and refuses a bad one', async () => {
    const h = setup();
    const admin = await seed(h);
    const day = new Date(T0 + 9 * 3_600_000).toISOString().slice(0, 10); // the KST date of the seeded clock
    const inside = await h.call('GET', '/api/admin/report', { token: admin, query: { from: day, to: day } });
    expect(inside.status).toBe(200);
    expect(inside.body.period).toMatchObject({ from: day, to: day });
    expect(inside.body.totals).toMatchObject({ users: 3, participants: 3 });
    const before = await h.call('GET', '/api/admin/report', { token: admin, query: { from: '2020-01-01', to: '2020-01-02' } });
    expect(before.body.totals).toMatchObject({ users: 0, participants: 0, completions: 0 });
    expect(before.body.timeline.buckets).toHaveLength(48);

    const badQueries: Record<string, string>[] = [{ from: '2026-13-01' }, { from: '2026-02-30' }, { to: '15/12/2026' }, { from: 'x' }, { from: '2026-12-16', to: '2026-12-15' }, { from: '2024-01-01', to: '2026-01-01' }];
    for (const query of badQueries) {
      const bad = await h.call('GET', '/api/admin/report', { token: admin, query });
      expect(bad.status, JSON.stringify(query)).toBe(400);
      expect(bad.body.code).toBe('bad_request');
    }
  });

  it('reads the activity log of the store (the days of the period) and still answers when reading it fails', async () => {
    const store = makeStore(kind);
    const asked: [string, string][] = [];
    const original = store.listActivity.bind(store);
    store.listActivity = async (fromDay, toDay) => (asked.push([fromDay, toDay]), original(fromDay, toDay));
    // lines no handler writes for a click-through challenge: wrong / right answers of question 3 of ch-ok
    await store.insertActivity(activityRows(guid(1), T0, [{ type: 'answer', challengeId: CH, qid: 3, correct: false, seconds: 4 }, { type: 'answer', challengeId: CH, qid: 4, correct: true }]));
    await store.insertActivity(activityRows(guid(2), T0 + 1000, [{ type: 'answer', challengeId: CH, qid: 3, correct: true, seconds: 6, result: 'timeout' }]));
    const h = setup({ store });
    const admin = await seed(h); // the handlers add login / run_start / complete lines of their own
    const res = await h.call('GET', '/api/admin/report', { token: admin });
    expect(res.status).toBe(200);
    expect(res.body.events.available).toBe(true);
    expect(res.body.events.count).toBeGreaterThan(3);
    expect(res.body.events.since).toBe('2026-11-23 14:00');
    expect(res.body.events.incomplete).toBe(false);
    expect(res.body.questions).toEqual([
      { challengeId: CH, challengeTitle: '합성 챌린지', qid: 3, label: '문제 3', attempts: 2, wrong: 1, wrongRate: 0.5, rank: 1 },
      { challengeId: CH, challengeTitle: '합성 챌린지', qid: 4, label: '문제 4', attempts: 1, wrong: 0, wrongRate: 0, rank: 2 },
    ]);
    expect(res.body.events.dailyAccess).toEqual([{ date: '2026-11-23', users: 3, logins: 3 }]);
    expect(res.body.events.retries[0]).toMatchObject({ challengeId: CH, users: 3 });
    expect(asked.at(-1)).toEqual(['2020-01-01', '2026-11-24']);
    expect(res.text).not.toContain(guid(1));

    const day = await h.call('GET', '/api/admin/report', { token: admin, query: { from: '2026-11-23', to: '2026-11-23' } });
    expect(asked.at(-1)).toEqual(['2026-11-23', '2026-11-23']);
    expect(day.body.questions).toHaveLength(2);
    const later = await h.call('GET', '/api/admin/report', { token: admin, query: { from: '2026-12-01', to: '2026-12-02' } });
    expect(later.body.events).toMatchObject({ available: false, count: 0, since: null, incomplete: false });
    expect(later.body.questions).toEqual([]);

    const broken = makeStore(kind);
    broken.listActivity = async () => {
      throw new Error(`boom ${PERSON[0]!.email}`);
    };
    const h2 = setup({ store: broken });
    const admin2 = await seed(h2);
    const res2 = await h2.call('GET', '/api/admin/report', { token: admin2 });
    expect(res2.status).toBe(200);
    expect(res2.body.events.available).toBe(false);
    expect(res2.body.totals.users).toBe(3);
    expect(h2.logs.join('\n')).not.toContain(PERSON[0]!.email);
    expect(h2.logs.join('\n')).not.toContain('boom');
  });
});
