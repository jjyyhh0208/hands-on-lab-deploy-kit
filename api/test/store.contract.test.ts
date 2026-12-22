import { describe, expect, it } from 'vitest';
import { activityRows } from '../src/activity';
import { NO_HELP } from '../src/help';
import { ConflictError, kstDay, MissingError, NicknameTakenError, type ClassRecord, type LedgerRecord, type ParticipantRecord, type ProgressRecord, type UserRecord } from '../src/store/types';
import { makeStore, storeKinds } from './helpers';
import { guid } from './support/fake-verifier';

const GUID_A = guid(1);
const GUID_B = guid(2);
const GUID_C = guid(3);

const user = (id: string, patch: Partial<UserRecord> = {}): UserRecord => ({
  id,
  email: 'a@example.com',
  emailKey: 'a@example.com',
  nickname: '',
  nicknameKey: '',
  createdAt: '2026-11-25T02:00:00.000Z',
  lastLoginAt: '2026-11-25T02:00:00.000Z',
  lastSeenAt: '2026-11-25T02:00:00.000Z',
  ...patch,
});

const progress = (userId: string, challengeId: string, patch: Partial<ProgressRecord> = {}): ProgressRecord => ({
  userId,
  challengeId,
  done: 0,
  misses: 0,
  hints: 0,
  version: '1.0.0',
  runStartedAt: '',
  firstStartedAt: '',
  lastEventAt: '',
  runResult: '',
  ...patch,
});

const ledger = (userId: string, challengeId: string, patch: Partial<LedgerRecord> = {}): LedgerRecord => ({
  userId,
  challengeId,
  points: 50,
  awardedAt: '2026-11-25T02:20:00.000Z',
  durationSec: 600,
  labVersion: '1.0.0',
  ...patch,
});

const klass = (id: string, patch: Partial<ClassRecord> = {}): ClassRecord => ({
  id,
  title: 't',
  labId: 'l',
  labTitle: 'L',
  labVersion: '1.0.0',
  enrollmentOpen: false,
  archived: false,
  gates: { '1-1': false },
  outline: { sections: [{ id: '1-1', title: '섹션', steps: [{ id: '1-1-01', actions: 2 }] }] },
  createdAt: '2026-11-23T05:00:00.000Z',
  updatedAt: '2026-11-23T05:00:00.000Z',
  ...patch,
});

const person = (classId: string, id: string, nicknameKey: string): ParticipantRecord => ({
  classId,
  id,
  nickname: nicknameKey,
  nicknameKey,
  joinedAt: '2026-11-23T05:00:00.000Z',
  lastSeenAt: '2026-11-23T05:00:00.000Z',
  done: 0,
  misses: 0,
  hints: 0,
  ...NO_HELP,
});

describe.each(storeKinds)('Store contract (%s)', (kind) => {
  it('classes: insert, get, list, optimistic replace', async () => {
    const store = makeStore(kind);
    await store.init();
    await store.ping();
    expect(await store.getClass('c_missing00')).toBeNull();
    await store.insertClass(klass('c_aaaaaaaa'));
    await store.insertClass(klass('c_bbbbbbbb', { title: '한글 제목', enrollmentOpen: true }));
    await expect(store.insertClass(klass('c_aaaaaaaa'))).rejects.toBeInstanceOf(ConflictError);

    const a = await store.getClass('c_aaaaaaaa');
    expect(a?.value).toEqual(klass('c_aaaaaaaa'));
    expect((await store.listClasses()).map((c) => c.id).sort()).toEqual(['c_aaaaaaaa', 'c_bbbbbbbb']);

    await store.replaceClass({ ...a!.value, gates: { '1-1': true }, title: '바뀜' }, a!.etag);
    await expect(store.replaceClass({ ...a!.value, title: 'stale' }, a!.etag)).rejects.toBeInstanceOf(ConflictError);
    const after = await store.getClass('c_aaaaaaaa');
    expect(after?.value).toMatchObject({ title: '바뀜', gates: { '1-1': true } });
    expect(after?.etag).not.toBe(a!.etag);
    await expect(store.replaceClass(klass('c_ghost000'), '*')).rejects.toBeInstanceOf(MissingError);
  });

  it('participants: etag-guarded merge, unconditional merge, partition isolation', async () => {
    const store = makeStore(kind);
    await store.init();
    await store.insertParticipant(person('c_aaaaaaaa', 'p_one00000', 'one'));
    await store.insertParticipant(person('c_bbbbbbbb', 'p_two00000', 'one'));
    expect(await store.listParticipants('c_aaaaaaaa')).toHaveLength(1);
    expect(await store.getParticipant('c_aaaaaaaa', 'p_two00000')).toBeNull();

    const first = (await store.getParticipant('c_aaaaaaaa', 'p_one00000'))!;
    await store.updateParticipant('c_aaaaaaaa', 'p_one00000', { done: 3, misses: 1 }, first.etag);
    await expect(store.updateParticipant('c_aaaaaaaa', 'p_one00000', { done: 4 }, first.etag)).rejects.toBeInstanceOf(ConflictError);
    await store.updateParticipant('c_aaaaaaaa', 'p_one00000', { lastSeenAt: '2026-11-23T06:00:00.000Z' }, '*');
    expect((await store.getParticipant('c_aaaaaaaa', 'p_one00000'))?.value).toMatchObject({ done: 3, misses: 1, hints: 0, lastSeenAt: '2026-11-23T06:00:00.000Z' });
    await expect(store.updateParticipant('c_aaaaaaaa', 'p_ghost000', { done: 1 }, '*')).rejects.toBeInstanceOf(MissingError);
  });

  it('nicknames: unique per class, released on delete, exactly one winner under a race', async () => {
    const store = makeStore(kind, 3);
    await store.init();
    await store.insertParticipant(person('c_aaaaaaaa', 'p_one00000', 'alice'));
    await expect(store.insertParticipant(person('c_aaaaaaaa', 'p_two00000', 'alice'))).rejects.toBeInstanceOf(NicknameTakenError);
    expect(await store.getParticipant('c_aaaaaaaa', 'p_two00000')).toBeNull();

    expect(await store.deleteParticipant('c_aaaaaaaa', 'p_one00000')).toBe(true);
    expect(await store.deleteParticipant('c_aaaaaaaa', 'p_one00000')).toBe(false);
    await store.insertParticipant(person('c_aaaaaaaa', 'p_three000', 'alice'));

    const race = await Promise.allSettled(Array.from({ length: 6 }, (_, i) => store.insertParticipant(person('c_bbbbbbbb', `p_race000${i}`, 'same/key#?'))));
    expect(race.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(race.filter((r) => r.status === 'rejected' && r.reason instanceof NicknameTakenError)).toHaveLength(5);
    expect(await store.listParticipants('c_bbbbbbbb')).toHaveLength(1);
  });

  it('rate records: atomic counter and delete', async () => {
    const store = makeStore(kind, 2);
    await store.init();
    expect(await store.getRate('k1')).toBeNull();
    const bump = (c: { count: number; windowStart: number } | null) => ({ count: (c?.count ?? 0) + 1, windowStart: c?.windowStart ?? 1_700_000_000_000 });
    await Promise.all(Array.from({ length: 15 }, () => store.mutateRate('k1', bump)));
    expect(await store.getRate('k1')).toEqual({ count: 15, windowStart: 1_700_000_000_000 });
    expect(await store.mutateRate('k1', () => null)).toBeNull();
    expect(await store.getRate('k1')).toBeNull();
    expect(await store.mutateRate('k1', () => null)).toBeNull();
  });

  it('users: insert once, etag-guarded merge, unconditional merge, list', async () => {
    const store = makeStore(kind, 2);
    await store.init();
    expect(await store.getUser(GUID_A)).toBeNull();
    const race = await Promise.all(Array.from({ length: 6 }, () => store.insertUser(user(GUID_A))));
    expect(race.filter(Boolean)).toHaveLength(1);
    expect(await store.insertUser(user(GUID_A, { nickname: 'late' }))).toBe(false);
    await store.insertUser(user(GUID_B, { email: '' }));

    const found = (await store.getUser(GUID_A))!;
    expect(found.value).toEqual(user(GUID_A));
    await store.updateUser(GUID_A, { nickname: '민지', nicknameKey: '민지' }, found.etag);
    await expect(store.updateUser(GUID_A, { nickname: 'stale' }, found.etag)).rejects.toBeInstanceOf(ConflictError);
    await store.updateUser(GUID_A, { lastSeenAt: '2026-11-25T03:00:00.000Z' }, '*');
    await store.updateUser(GUID_A, { nickname: '', nicknameKey: '' }, '*');
    expect((await store.getUser(GUID_A))?.value).toMatchObject({ nickname: '', nicknameKey: '', lastSeenAt: '2026-11-25T03:00:00.000Z', email: 'a@example.com' });
    await expect(store.updateUser(GUID_C, { nickname: 'x' }, '*')).rejects.toBeInstanceOf(MissingError);
    expect((await store.listUsers()).map((u) => u.id).sort()).toEqual([GUID_A, GUID_B]);
  });

  it('challenge progress: create once, etag-guarded merge that can clear strings, per-user partitions', async () => {
    const store = makeStore(kind, 2);
    await store.init();
    expect(await store.getProgress(GUID_A, 'ch-1')).toBeNull();
    const race = await Promise.all(Array.from({ length: 6 }, () => store.insertProgress(progress(GUID_A, 'ch-1'))));
    expect(race.filter(Boolean)).toHaveLength(1);
    await store.insertProgress(progress(GUID_A, 'ch-2', { done: 3 }));
    await store.insertProgress(progress(GUID_B, 'ch-1', { done: 4 }));

    const first = (await store.getProgress(GUID_A, 'ch-1'))!;
    expect(first.value).toEqual(progress(GUID_A, 'ch-1'));
    await store.updateProgress(GUID_A, 'ch-1', { done: 1, runStartedAt: '2026-11-25T02:00:00.000Z', runResult: 'pending' }, first.etag);
    await expect(store.updateProgress(GUID_A, 'ch-1', { done: 2 }, first.etag)).rejects.toBeInstanceOf(ConflictError);
    await store.updateProgress(GUID_A, 'ch-1', { runStartedAt: '', runResult: '' }, '*');
    expect((await store.getProgress(GUID_A, 'ch-1'))?.value).toMatchObject({ done: 1, runStartedAt: '', runResult: '', version: '1.0.0', firstStartedAt: '' });
    await expect(store.updateProgress(GUID_A, 'ch-9', { done: 1 }, '*')).rejects.toBeInstanceOf(MissingError);

    expect((await store.listProgress(GUID_A)).map((p) => p.value.challengeId).sort()).toEqual(['ch-1', 'ch-2']);
    expect((await store.listProgress(GUID_A)).every((p) => p.etag.length > 0)).toBe(true);
    expect(await store.listAllProgress()).toHaveLength(3);

    const winners = await Promise.all(Array.from({ length: 8 }, (_, i) => store.getProgress(GUID_A, 'ch-1').then((p) => store.updateProgress(GUID_A, 'ch-1', { done: 10 + i }, p!.etag).then(() => true, () => false))));
    expect(winners.filter(Boolean)).toHaveLength(1);
  });

  it('point ledger: conditional insert grants once under a race, delete and listing', async () => {
    const store = makeStore(kind, 3);
    await store.init();
    expect(await store.getLedger(GUID_A, 'ch-1')).toBeNull();
    const race = await Promise.all(Array.from({ length: 8 }, (_, i) => store.insertLedger(ledger(GUID_A, 'ch-1', { points: 10 + i }))));
    expect(race.filter(Boolean)).toHaveLength(1);
    expect(await store.listLedger(GUID_A)).toHaveLength(1);

    const stored = (await store.getLedger(GUID_A, 'ch-1'))!;
    expect(await store.insertLedger(ledger(GUID_A, 'ch-1', { points: 999 }))).toBe(false);
    expect(await store.getLedger(GUID_A, 'ch-1')).toEqual(stored);
    await store.insertLedger(ledger(GUID_A, 'ch-2'));
    await store.insertLedger(ledger(GUID_B, 'ch-1'));
    expect((await store.listLedger(GUID_A)).map((l) => l.challengeId).sort()).toEqual(['ch-1', 'ch-2']);
    expect(await store.listAllLedger()).toHaveLength(3);

    expect(await store.deleteLedger(GUID_A, 'ch-1')).toBe(true);
    expect(await store.deleteLedger(GUID_A, 'ch-1')).toBe(false);
    expect(await store.insertLedger(ledger(GUID_A, 'ch-1', { points: 77 }))).toBe(true);
    expect((await store.getLedger(GUID_A, 'ch-1'))?.points).toBe(77);
  });

  it('ledger rows can be raised with their etag (game best score): one winner per etag, bestRounds is optional, rows list with etags', async () => {
    const store = makeStore(kind, 3);
    await store.init();
    expect(await store.getLedgerRow(GUID_A, 'ch-1')).toBeNull();
    await expect(store.updateLedger(GUID_A, 'ch-1', { points: 5 }, '*')).rejects.toBeInstanceOf(MissingError);

    // a row written before best scores existed has no bestRounds
    await store.insertLedger(ledger(GUID_A, 'ch-1', { points: 150 }));
    const legacy = (await store.getLedgerRow(GUID_A, 'ch-1'))!;
    expect(legacy.value.bestRounds).toBeUndefined();
    expect('bestRounds' in legacy.value).toBe(false);

    await store.insertLedger(ledger(GUID_A, 'ch-2', { points: 30, bestRounds: 2 }));
    const first = (await store.getLedgerRow(GUID_A, 'ch-2'))!;
    expect(first.value).toMatchObject({ points: 30, bestRounds: 2 });
    // 8 requests raise the same row with the same etag: exactly one wins, the others see a conflict and the row holds the winner's value
    const race = await Promise.allSettled(Array.from({ length: 8 }, (_, i) => store.updateLedger(GUID_A, 'ch-2', { points: 40 + i, bestRounds: 3 + i }, first.etag)));
    expect(race.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(race.filter((r) => r.status === 'rejected').every((r) => (r as PromiseRejectedResult).reason instanceof ConflictError)).toBe(true);
    const raised = (await store.getLedgerRow(GUID_A, 'ch-2'))!;
    expect(raised.etag).not.toBe(first.etag);
    expect(raised.value.points).toBeGreaterThanOrEqual(40);
    expect(raised.value.bestRounds).toBe(raised.value.points - 40 + 3);
    await expect(store.updateLedger(GUID_A, 'ch-2', { points: 99 }, first.etag)).rejects.toBeInstanceOf(ConflictError);

    const rows = await store.listLedgerRows(GUID_A);
    expect(rows.map((r) => r.value.challengeId).sort()).toEqual(['ch-1', 'ch-2']);
    expect(rows.find((r) => r.value.challengeId === 'ch-2')?.etag).toBe(raised.etag);
    expect(await store.listLedgerRows(GUID_B)).toEqual([]);
  });

  it('deleteUserData removes only that user across the three tables and is idempotent', async () => {
    const store = makeStore(kind);
    await store.init();
    for (const id of [GUID_A, GUID_B]) {
      await store.insertUser(user(id));
      await store.insertProgress(progress(id, 'ch-1'));
      await store.insertProgress(progress(id, 'ch-2'));
      await store.insertLedger(ledger(id, 'ch-1'));
    }
    expect(await store.deleteUserData(GUID_A)).toBe(true);
    expect(await store.getUser(GUID_A)).toBeNull();
    expect(await store.listProgress(GUID_A)).toEqual([]);
    expect(await store.listLedger(GUID_A)).toEqual([]);
    expect(await store.deleteUserData(GUID_A)).toBe(false);
    expect(await store.getUser(GUID_B)).not.toBeNull();
    expect(await store.listProgress(GUID_B)).toHaveLength(2);
    expect(await store.listLedger(GUID_B)).toHaveLength(1);

    await store.insertProgress(progress(GUID_C, 'ch-1'));
    expect(await store.deleteUserData(GUID_C)).toBe(false);
    expect(await store.listProgress(GUID_C)).toEqual([]);
  });

  it('prizes: merge keeps untouched fields, list scans them all, and deleteUserData removes only that user', async () => {
    const store = makeStore(kind);
    await store.init();
    expect(await store.getPrize(GUID_A)).toBeNull();
    await store.mergePrize(GUID_A, { received: true, receivedAt: '2026-11-25T02:00:00.000Z', updatedAt: '2026-11-25T02:00:00.000Z' });
    await store.mergePrize(GUID_A, { note: '메모', updatedAt: '2026-11-25T02:05:00.000Z' });
    expect(await store.getPrize(GUID_A)).toEqual({ userId: GUID_A, received: true, receivedAt: '2026-11-25T02:00:00.000Z', note: '메모', updatedAt: '2026-11-25T02:05:00.000Z' });
    await store.mergePrize(GUID_A, { note: '' });
    expect((await store.getPrize(GUID_A))?.note).toBe('');
    await store.mergePrize(GUID_B, { note: 'b' });
    expect(await store.getPrize(GUID_B)).toEqual({ userId: GUID_B, received: false, receivedAt: '', note: 'b', updatedAt: '' });
    expect((await store.listPrizes()).map((p) => p.userId).sort()).toEqual([GUID_A, GUID_B].sort());

    await store.insertUser(user(GUID_A));
    await store.insertUser(user(GUID_B));
    expect(await store.deleteUserData(GUID_A)).toBe(true);
    expect(await store.getPrize(GUID_A)).toBeNull();
    expect((await store.getPrize(GUID_B))?.note).toBe('b');
    expect(await store.deleteUserData(GUID_A)).toBe(false);
  });

  it('activity: lines of one request are appended together, read back by day range in time order, and removed with the user (also past one transaction of 100)', async () => {
    const store = makeStore(kind);
    await store.init();
    const at = (iso: string) => Date.parse(iso);
    // 2026-11-25T16:00Z is already the 26th in Korea (UTC+9): the partition is the Korean date
    await store.insertActivity(activityRows(GUID_A, at('2026-11-25T02:00:00.000Z'), [{ type: 'login' }]));
    await store.insertActivity(
      activityRows(GUID_A, at('2026-11-25T02:00:05.000Z'), [
        { type: 'run_start', challengeId: 'ch-1' },
        { type: 'answer', challengeId: 'ch-1', qid: 7, correct: false, seconds: 3.4 },
        { type: 'game_end', challengeId: 'ch-1', value: 0, result: 'over' },
      ]),
    );
    await store.insertActivity(activityRows(GUID_B, at('2026-11-25T02:00:01.000Z'), [{ type: 'complete', challengeId: 'ch-1', value: 50, seconds: 600 }]));
    await store.insertActivity(activityRows(GUID_A, at('2026-11-25T16:00:00.000Z'), [{ type: 'login' }]));

    const day25 = await store.listActivity('2026-11-25', '2026-11-25');
    expect(day25.map((row) => [row.type, row.userId === GUID_A ? 'A' : 'B'])).toEqual([
      ['login', 'A'],
      ['complete', 'B'],
      ['run_start', 'A'],
      ['answer', 'A'],
      ['game_end', 'A'],
    ]);
    expect(day25.every((row) => row.day === '2026-11-25')).toBe(true);
    expect(day25[3]).toMatchObject({ userId: GUID_A, type: 'answer', challengeId: 'ch-1', qid: 7, correct: false, value: null, seconds: 3.4, result: '', at: '2026-11-25T02:00:05.000Z' });
    expect(day25[0]).toMatchObject({ challengeId: '', qid: null, correct: null, value: null, seconds: null, result: '' });
    expect(day25[1]).toMatchObject({ value: 50, seconds: 600 });
    expect(day25[4]).toMatchObject({ value: 0, result: 'over' });
    expect((await store.listActivity('2026-11-25', '2026-11-26')).map((row) => row.day)).toEqual([...day25.map((row) => row.day), '2026-11-26']);
    expect(await store.listActivity('2026-11-27', '2026-11-30')).toEqual([]);

    // more lines than one transaction takes (100) for the same user and day
    await store.insertActivity(activityRows(GUID_A, at('2026-11-25T03:00:00.000Z'), Array.from({ length: 120 }, () => ({ type: 'answer' as const, challengeId: 'ch-2', qid: 1, correct: true }))));
    expect(await store.listActivity('2026-11-25', '2026-11-25')).toHaveLength(day25.length + 120);

    // the user row is gone (or never existed): the lines are still removed, only that user's, on every day
    expect(await store.deleteUserData(GUID_A)).toBe(false);
    const left = await store.listActivity('2026-11-01', '2026-12-31');
    expect(left.map((row) => row.userId)).toEqual([GUID_B]);
    expect(await store.deleteUserData(GUID_A)).toBe(false);
    // lines of the last minutes (what the delete sweeps a second time): only the deleted user's go
    const nowMs = Date.now();
    await store.insertActivity(activityRows(GUID_A, nowMs, [{ type: 'login' }, { type: 'run_start', challengeId: 'ch-1' }]));
    await store.insertActivity(activityRows(GUID_B, nowMs, [{ type: 'login' }]));
    expect(await store.deleteUserData(GUID_A)).toBe(false);
    expect((await store.listActivity(kstDay(nowMs - 86_400_000), kstDay(nowMs + 86_400_000))).map((row) => row.userId)).toEqual([GUID_B]);
    await store.insertUser(user(GUID_B));
    expect(await store.deleteUserData(GUID_B)).toBe(true);
    expect(await store.listActivity('2026-11-01', '2026-12-31')).toEqual([]);
  });

  it('challenge config: upsert and list', async () => {
    const store = makeStore(kind);
    await store.init();
    expect(await store.getChallengeConfig('ch-1')).toBeNull();
    await store.putChallengeConfig({ challengeId: 'ch-1', published: false, updatedAt: '2026-11-25T02:00:00.000Z' });
    await store.putChallengeConfig({ challengeId: 'ch-2', published: true, updatedAt: '2026-11-25T02:00:00.000Z' });
    await store.putChallengeConfig({ challengeId: 'ch-1', published: true, updatedAt: '2026-11-25T03:00:00.000Z' });
    expect(await store.getChallengeConfig('ch-1')).toEqual({ challengeId: 'ch-1', published: true, updatedAt: '2026-11-25T03:00:00.000Z' });
    expect((await store.listChallengeConfigs()).map((c) => c.challengeId).sort()).toEqual(['ch-1', 'ch-2']);
  });
});
