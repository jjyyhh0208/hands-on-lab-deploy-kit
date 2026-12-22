import { describe, expect, it } from 'vitest';
import { ACTIVITY_TIMEOUT_MS } from '../src/activity';
import { buildOutline } from '../src/domain';
import { EXAM_KEYS, GAME_KEYS } from '../src/game-keys';
import { defaultManifestPath, loadManifestFile, StaticLabCatalog, type LabEntry } from '../src/labs';
import type { ActivityRecord, Store } from '../src/store/types';
import { CH, CH_FLOW, harness, storeKinds, type Harness } from './helpers';
import { guid } from './support/fake-verifier';

/*
 * The time-ordered activity log (docs/challenges.md "활동 기록"): which lines are written where, that a failing or slow log never changes an answer,
 * that no learner response carries it, and that it goes away with the user.
 */
const GAME = 'ch-copilot-quiz-surfer';
const EXAM = 'ch-copilot-exam';
const gameKey = GAME_KEYS.get(GAME)!;
const examKey = EXAM_KEYS.get(EXAM)!;
const entryOf = async (id: string): Promise<LabEntry> => {
  const found = (await loadManifestFile(defaultManifestPath())).find((e) => e.id === id);
  if (!found) throw new Error(`${id} is not in the bundled manifest`);
  return found;
};

const all = (h: Harness): Promise<ActivityRecord[]> => h.store.listActivity('2000-01-01', '2100-01-01');
const types = (rows: ActivityRecord[]) => rows.map((row) => row.type);

/** The same store with a log that fails (`reject`) or never answers (`hang`): everything else is the real thing. */
function brokenLog(inner: Store, mode: 'reject' | 'hang'): Store {
  return new Proxy(inner, {
    get(target, prop) {
      if (prop === 'insertActivity') return mode === 'reject' ? async () => Promise.reject(new Error('storage is down')) : () => new Promise<void>(() => {});
      const value = Reflect.get(target, prop) as unknown;
      return typeof value === 'function' ? (value as (...a: unknown[]) => unknown).bind(target) : value;
    },
  });
}

describe.each(storeKinds)('activity log (%s)', (kind) => {
  it('a click-through run writes login, one run_start and one complete — not a line per action — and a restart starts a new run_start', async () => {
    const h = harness({ kind, accounts: true });
    const token = h.userToken(1);
    const results = await h.completeRun(token, CH, CH_FLOW, 30_000);
    expect(results.at(-1)!.body.completion).toMatchObject({ awarded: true, pointsAwarded: 50 });
    const rows = await all(h);
    // the user is created (login) while the first action is accepted (run_start): the same millisecond, in either order
    expect(types(rows).sort()).toEqual(['complete', 'login', 'run_start']);
    expect(types(rows).at(-1)).toBe('complete');
    const [start] = rows.filter((row) => row.type === 'run_start');
    const [done] = rows.filter((row) => row.type === 'complete');
    expect(rows.every((row) => row.userId === guid(1))).toBe(true);
    expect(start).toMatchObject({ challengeId: CH, qid: null, correct: null, value: null, result: '' });
    expect(done).toMatchObject({ challengeId: CH, value: 50, seconds: 120 });
    expect(rows.every((row) => row.at === new Date(Date.parse(row.at)).toISOString() && row.id.startsWith(row.at) && row.day === '2026-11-23')).toBe(true);

    await h.call('POST', `/api/challenges/${CH}/restart`, { token });
    expect((await h.chProgress(token, CH, CH_FLOW[0]!)).status).toBe(200);
    expect(types(await all(h)).sort()).toEqual(['complete', 'login', 'run_start', 'run_start']);
    // a retried first action (the cursor already moved) is refused and writes nothing
    expect((await h.chProgress(token, CH, CH_FLOW[0]!)).status).toBe(409);
    expect(types(await all(h))).toHaveLength(4);
  });

  it('a game writes run_start, every judged answer (qid and right/wrong only), the raises of the best score and game_end for a won and a lost run', async () => {
    const entry = await entryOf(GAME);
    const h = harness({ kind, accounts: true, catalog: new StaticLabCatalog([entry]) });
    const token = h.userToken(1);
    const flow = buildOutline(entry.outline).flat.map((a) => [a.stepId, a.actionIndex] as const);
    const answerOf = (qid: number) => gameKey.questions.find((q) => q.id === qid)!.answer;
    const attemptCall = async () => (await h.call('POST', `/api/challenges/${GAME}/game/attempt`, { token })).body as { attempt: string; order: number[] };
    const round = (attempt: { attempt: string; order: number[] }, i: number, lane: number) =>
      h.call('POST', `/api/challenges/${GAME}/progress`, { token, body: { stepId: flow[i]![0], actionIndex: flow[i]![1], event: 'action', attempt: attempt.attempt, question: attempt.order[i], lane } });

    const won = await attemptCall();
    for (let i = 0; i < flow.length; i++) {
      h.clock.advance(5000);
      const res = await round(won, i, answerOf(won.order[i]!));
      expect(res.body.judge.correct).toBe(true);
    }
    const rows = await all(h);
    expect(types(rows)[0]).toBe('login');
    expect(types(rows)[1]).toBe('run_start');
    const answers = rows.filter((row) => row.type === 'answer');
    expect(answers.map((row) => [row.qid, row.correct])).toEqual(won.order.map((qid) => [qid, true]));
    expect(answers.every((row) => row.challengeId === GAME)).toBe(true);
    expect(answers[0]!.seconds).toBeNull(); // the first round of a run has no earlier event to measure from
    expect(answers.slice(1).map((row) => row.seconds)).toEqual(answers.slice(1).map(() => 5));
    const paid = (await h.store.listLedger(guid(1)))[0]!.points;
    expect(rows.filter((row) => row.type === 'complete').reduce((sum, row) => sum + (row.value ?? 0), 0)).toBe(paid);
    expect(rows.at(-1)).toMatchObject({ type: 'game_end', challengeId: GAME, value: flow.length, result: 'perfect' });
    // nothing that is in the key leaves with a line
    for (const row of rows) expect(Object.keys(row).sort()).toEqual(['at', 'challengeId', 'correct', 'day', 'id', 'qid', 'result', 'seconds', 'type', 'userId', 'value']);

    const before = rows.length;
    h.clock.advance(5000);
    const lost = await attemptCall();
    await h.call('POST', `/api/challenges/${GAME}/restart`, { token });
    h.clock.advance(5000);
    const wrongLane = (answerOf(lost.order[0]!) + 1) % gameKey.choices;
    expect((await round(lost, 0, wrongLane)).body.judge.correct).toBe(false);
    const after = (await all(h)).slice(before);
    expect(types(after)).toEqual(['run_start', 'answer', 'game_end']);
    expect(after[1]).toMatchObject({ qid: lost.order[0], correct: false, result: '' });
    expect(after[2]).toMatchObject({ value: 0, result: 'over' });
  });

  it('the same round sent many times at once is logged once: a request that loses the race takes its lines back', async () => {
    const entry = await entryOf(GAME);
    const h = harness({ kind, accounts: true, jitterMs: 4, catalog: new StaticLabCatalog([entry]) });
    const flow = buildOutline(entry.outline).flat;
    const players = [1, 2, 3, 4, 5, 6, 7, 8];
    const race = async (n: number) => {
      const token = h.userToken(n);
      const attempt = (await h.call('POST', `/api/challenges/${GAME}/game/attempt`, { token })).body as { attempt: string; order: number[] };
      const lane = gameKey.questions.find((q) => q.id === attempt.order[0])!.answer;
      return Promise.all(
        Array.from({ length: 6 }, () => h.call('POST', `/api/challenges/${GAME}/progress`, { token, body: { stepId: flow[0]!.stepId, actionIndex: flow[0]!.actionIndex, event: 'action', attempt: attempt.attempt, question: attempt.order[0], lane } })),
      );
    };
    // advancing the clock first keeps every send past the speed floor
    const sends = await Promise.all(players.map((n) => (h.clock.advance(5000), race(n))));
    for (const results of sends) {
      expect(results.filter((res) => res.status === 200)).toHaveLength(1);
      expect(results.filter((res) => res.status === 409)).toHaveLength(5);
    }
    const rows = await all(h);
    for (const n of players) {
      const mine = rows.filter((row) => row.userId === guid(n));
      expect(mine.filter((row) => row.type === 'run_start')).toHaveLength(1);
      expect(mine.filter((row) => row.type === 'answer')).toHaveLength(1);
      // the ledger was raised once, by whichever request won that conditional write — its line stays even if that request lost the run write
      expect(mine.filter((row) => row.type === 'complete')).toHaveLength(1);
    }
  });

  it('an exam paper writes run_start when it is handed out, one answer per question (a blank one says so), complete and exam_done — and a repeated hand-in writes nothing', async () => {
    const entry = await entryOf(EXAM);
    const h = harness({ kind, accounts: true, catalog: new StaticLabCatalog([entry]) });
    const token = h.userToken(1);
    const paper = (await h.call('POST', `/api/challenges/${EXAM}/exam/attempt`, { token })).body as { attempt: string; questions: number[] };
    const answerOf = (qid: number) => examKey.questions.find((q) => q.id === qid)!.answer;
    const answers = paper.questions.map((qid, i) => (i < 7 ? answerOf(qid) : i === 9 ? null : (answerOf(qid) + 1) % examKey.choices));
    h.clock.advance(60_000);
    const res = await h.call('POST', `/api/challenges/${EXAM}/exam/submit`, { token, body: { attempt: paper.attempt, answers } });
    expect(res.status).toBe(200);
    const rows = await all(h);
    expect(types(rows)).toEqual(['login', 'run_start', ...Array(10).fill('answer'), 'complete', 'game_end']);
    const answered = rows.filter((row) => row.type === 'answer');
    expect(answered.map((row) => row.qid)).toEqual(paper.questions);
    expect(answered.map((row) => row.correct)).toEqual(paper.questions.map((_, i) => i < 7));
    expect(answered[9]).toMatchObject({ result: 'blank' });
    expect(answered[8]).toMatchObject({ result: '' });
    expect(rows.at(-2)).toMatchObject({ type: 'complete', value: 105, seconds: 60 });
    expect(rows.at(-1)).toMatchObject({ type: 'game_end', value: 7, seconds: 60, result: 'exam_done' });
    const again = await h.call('POST', `/api/challenges/${EXAM}/exam/submit`, { token, body: { attempt: paper.attempt, answers } });
    expect(again.body.result.replayed).toBe(true);
    expect(await all(h)).toHaveLength(rows.length);
  });

  it('a login line only when lastLoginAt moves: the first call, then at most once per 10 minutes', async () => {
    const h = harness({ kind, accounts: true });
    const token = h.userToken(1);
    const logins = async () => (await all(h)).filter((row) => row.type === 'login').length;
    await h.call('GET', '/api/account', { token });
    expect(await logins()).toBe(1);
    h.clock.advance(60_000);
    await h.call('GET', '/api/account', { token });
    expect(await logins()).toBe(1);
    h.clock.advance(10 * 60_000);
    await h.call('GET', '/api/account', { token });
    expect(await logins()).toBe(2);
  });

  it('is removed when the admin deletes the user — only that user’s lines — and a learner cannot delete themselves', async () => {
    const h = harness({ kind, accounts: true });
    const [t1, t2, t3] = [h.userToken(1), h.userToken(2), h.userToken(3)];
    for (const token of [t1, t2, t3]) await h.completeRun(token, CH, CH_FLOW, 30_000);
    expect(new Set((await all(h)).map((row) => row.userId))).toEqual(new Set([guid(1), guid(2), guid(3)]));
    const before = (await all(h)).length;
    expect((await h.call('DELETE', '/api/account', { token: t1 })).status).toBe(403); // self delete is blocked: nothing is removed
    expect(await all(h)).toHaveLength(before);
    const admin = await h.adminToken();
    expect((await h.call('DELETE', `/api/admin/users/${guid(1)}`, { token: admin })).status).toBe(204);
    expect(new Set((await all(h)).map((row) => row.userId))).toEqual(new Set([guid(2), guid(3)]));
    expect((await h.call('DELETE', `/api/admin/users/${guid(2)}`, { token: admin })).status).toBe(204);
    expect(new Set((await all(h)).map((row) => row.userId))).toEqual(new Set([guid(3)]));
  });

  it('never shows up in what a learner is sent', async () => {
    const h = harness({ kind, accounts: true });
    const token = h.userToken(1);
    const texts = (await h.completeRun(token, CH, CH_FLOW, 30_000)).map((res) => res.text);
    for (const [method, path] of [['GET', '/api/account'], ['GET', '/api/challenges'], ['GET', `/api/challenges/${CH}`]] as const) texts.push((await h.call(method, path, { token })).text);
    expect((await all(h)).length).toBeGreaterThan(0);
    for (const text of texts) expect(text).not.toMatch(/useractivity|activity|run_start|game_end|"at"/i);
  });

  it('a log that fails changes nothing for the learner: same answers, the failure only reaches the server log', async () => {
    const reference = harness({ kind, accounts: true });
    const flaky = harness({ kind, accounts: true });
    const broken = harness({ store: brokenLog(flaky.store, 'reject'), accounts: true });
    const a = await reference.completeRun(reference.userToken(1), CH, CH_FLOW, 30_000);
    const b = await broken.completeRun(broken.userToken(1), CH, CH_FLOW, 30_000);
    expect(b.map((res) => [res.status, res.body])).toEqual(a.map((res) => [res.status, res.body]));
    expect(b.at(-1)!.body.completion).toMatchObject({ awarded: true });
    expect(await flaky.store.listLedger(guid(1))).toHaveLength(1);
    expect(broken.logs.some((line) => line.startsWith('activity: not logged'))).toBe(true);
    expect(await all(flaky)).toEqual([]);
  });

  it('a log that never answers is given up after the time limit: the request still succeeds, with the same answer', async () => {
    const reference = harness({ kind, accounts: true });
    const slowBase = harness({ kind, accounts: true });
    const slow = harness({ store: brokenLog(slowBase.store, 'hang'), accounts: true });
    const a = await reference.completeRun(reference.userToken(1), CH, CH_FLOW.slice(0, 2), 30_000);
    const started = Date.now();
    const b = await slow.completeRun(slow.userToken(1), CH, CH_FLOW.slice(0, 2), 30_000);
    // the first request creates the user (login line) and starts the run (run_start line): two waits at most per request
    expect(Date.now() - started).toBeLessThan(2 * 2 * ACTIVITY_TIMEOUT_MS + 3000);
    expect(b.map((res) => [res.status, res.body])).toEqual(a.map((res) => [res.status, res.body]));
  }, 20_000);
});
