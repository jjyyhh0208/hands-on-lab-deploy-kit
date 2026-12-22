import { describe, expect, it } from 'vitest';
import { CH, CH2, CH2_FLOW, CH_DRAFT, CH_FLOW, CH_SOLO, harness, LAB, storeKinds, type Harness } from './helpers';
import { guid } from './support/fake-verifier';

const T0 = Date.parse('2026-11-23T05:00:00.000Z');
const iso = (ms: number) => new Date(ms).toISOString();

/**
 * u1 minji@example.com "민지": finished ch-ok (4 s) and ch-two (1 s) → 80 points
 * u2 bob@example.com "Bob": finished ch-ok (8 s) → 50 points
 * u3 no email, "ＡＢＣ" (full-width): one accepted action on ch-ok
 * u4 carol@example.com, no nickname: only logged in
 * Each user is created two minutes after the previous one, so createdAt and lastSeenAt sort u4, u3, u2, u1.
 */
async function seed(h: Harness) {
  const patch = (n: number, nickname: string) => h.call('PATCH', '/api/account', { token: h.userToken(n), body: { nickname } });
  await h.call('GET', '/api/account', { token: h.userToken(1, 'minji@example.com') });
  await patch(1, '민지');
  await h.completeRun(h.userToken(1), CH, CH_FLOW);
  await h.completeRun(h.userToken(1), CH2, CH2_FLOW);

  h.clock.now = T0 + 120_000;
  await h.call('GET', '/api/account', { token: h.userToken(2, 'bob@example.com') });
  await patch(2, 'Bob');
  await h.completeRun(h.userToken(2), CH, CH_FLOW, 2000);

  h.clock.now = T0 + 240_000;
  await h.call('GET', '/api/account', { token: h.userToken(3, null) });
  await patch(3, 'ＡＢＣ');
  await h.chProgress(h.userToken(3), CH, CH_FLOW[0]!);

  h.clock.now = T0 + 360_000;
  await h.call('GET', '/api/account', { token: h.userToken(4, 'carol@example.com') });
  h.clock.advance(1000);
}

const ids = (res: { body: { users: { id: string }[] } }) => res.body.users.map((u) => u.id);
const NOT_STARTED = { status: 'not_started', doneActions: 0, percent: 0, completed: false, pointsAwarded: 0, runFinished: false };
/** Emails of the seeded users, so later calls carry the same claim and never change the stored address. */
const EMAILS: Record<number, string | null> = { 1: 'minji@example.com', 2: 'bob@example.com', 3: null, 4: 'carol@example.com' };

describe.each(storeKinds)('admin challenge mode (%s)', (kind) => {
  const setup = (options: Parameters<typeof harness>[0] = {}) => {
    const h = harness({ kind, accounts: true, ...options });
    const mint = h.userToken;
    h.userToken = (n, email) => mint(n, email === undefined ? EMAILS[n] : email);
    return h;
  };
  const seeded = async () => {
    const h = setup();
    await seed(h);
    return { h, admin: await h.adminToken() };
  };

  describe('GET /api/admin/challenges/stats', () => {
    it('reports users, per-challenge funnel and the fixed points distribution', async () => {
      const { h, admin } = await seeded();
      await h.store.insertUser({
        id: guid(9),
        email: '',
        emailKey: '',
        nickname: '',
        nicknameKey: '',
        createdAt: iso(T0 - 20 * 86_400_000),
        lastLoginAt: iso(T0 - 10 * 86_400_000),
        lastSeenAt: iso(T0 - 10 * 86_400_000),
      });

      const res = await h.call('GET', '/api/admin/challenges/stats', { token: admin });
      expect(res.status).toBe(200);
      expect(res.body.users).toEqual({ total: 5, activeLast7d: 4 });
      expect(res.body.challenges).toEqual([
        { id: CH, title: '합성 챌린지', points: 50, published: true, started: 3, completed: 2, completionRate: 0.667, avgSeconds: 6, p50Seconds: 6 },
        { id: CH2, title: '두 번째 챌린지', points: 30, published: true, started: 1, completed: 1, completionRate: 1, avgSeconds: 1, p50Seconds: 1 },
        { id: CH_DRAFT, title: '비공개 초안', points: 10, published: false, started: 0, completed: 0, completionRate: 0, avgSeconds: null, p50Seconds: null },
        { id: CH_SOLO, title: '한 번에 끝', points: 5, published: true, started: 0, completed: 0, completionRate: 0, avgSeconds: null, p50Seconds: null },
      ]);
      expect(res.body.pointsDistribution).toEqual({
        totalPointsAwarded: 130,
        buckets: [
          { label: '0', min: 0, max: 0, users: 3 },
          { label: '1-49', min: 1, max: 49, users: 0 },
          { label: '50-99', min: 50, max: 99, users: 2 },
          { label: '100-199', min: 100, max: 199, users: 0 },
          { label: '200-499', min: 200, max: 499, users: 0 },
          { label: '500+', min: 500, max: null, users: 0 },
        ],
      });
      expect(res.body.pointsDistribution.buckets.reduce((sum: number, b: { users: number }) => sum + b.users, 0)).toBe(res.body.users.total);
      expect(res.body.serverTime).toBe(iso(h.clock.now));
      expect(res.headers['Cache-Control']).toBe('no-store');
    });

    it('is empty-safe and reflects changes immediately (no stale cache)', async () => {
      const h = setup();
      const admin = await h.adminToken();
      const empty = await h.call('GET', '/api/admin/challenges/stats', { token: admin });
      expect(empty.body.users).toEqual({ total: 0, activeLast7d: 0 });
      expect(empty.body.pointsDistribution.totalPointsAwarded).toBe(0);
      expect(empty.body.challenges.every((c: { avgSeconds: number | null }) => c.avgSeconds === null)).toBe(true);

      await h.completeRun(h.userToken(1), CH, CH_FLOW);
      const after = await h.call('GET', '/api/admin/challenges/stats', { token: admin });
      expect(after.body.users.total).toBe(1);
      expect(after.body.challenges[0]).toMatchObject({ id: CH, started: 1, completed: 1, completionRate: 1 });
    });
  });

  describe('GET /api/admin/users', () => {
    it('lists users with the admin-only fields, newest activity first', async () => {
      const { h, admin } = await seeded();
      const res = await h.call('GET', '/api/admin/users', { token: admin });
      expect(res.status).toBe(200);
      expect(ids(res)).toEqual([guid(4), guid(3), guid(2), guid(1)]);
      expect(res.body.matched).toBe(4);
      expect(res.body.nextCursor).toBeNull();
      expect(res.body.users[3]).toEqual({
        id: guid(1),
        email: 'minji@example.com',
        nickname: '민지',
        totalPoints: 80,
        completedChallenges: [CH, CH2],
        lastSeenAt: iso(T0),
        createdAt: iso(T0),
        prize: { received: false, receivedAt: null, note: '', updatedAt: null },
      });
      expect(res.body.users[1]).toMatchObject({ email: null, nickname: 'ＡＢＣ', totalPoints: 0, completedChallenges: [] });
      expect(res.body.users[0]).toMatchObject({ email: 'carol@example.com', nickname: null });
    });

    it('sorts by lastSeenAt, createdAt, points and email with id as the tie-breaker', async () => {
      const { h, admin } = await seeded();
      const sorted = async (sort: string) => ids(await h.call('GET', '/api/admin/users', { token: admin, query: { sort } }));
      expect(await sorted('lastSeenAt')).toEqual([guid(4), guid(3), guid(2), guid(1)]);
      expect(await sorted('createdAt')).toEqual([guid(4), guid(3), guid(2), guid(1)]);
      expect(await sorted('points')).toEqual([guid(1), guid(2), guid(3), guid(4)]);
      expect(await sorted('email')).toEqual([guid(2), guid(4), guid(1), guid(3)]);
    });

    it('searches email and nickname case-insensitively with NFKC and substring matching', async () => {
      const { h, admin } = await seeded();
      const find = async (query: string) => h.call('GET', '/api/admin/users', { token: admin, query: { query, sort: 'createdAt' } });
      expect(ids(await find('EXAMPLE.com'))).toEqual([guid(4), guid(2), guid(1)]);
      expect(ids(await find('abc'))).toEqual([guid(3)]);
      expect(ids(await find('ＢＯ'))).toEqual([guid(2)]);
      expect(ids(await find('민지'))).toEqual([guid(1)]);
      expect(ids(await find('MINJI'))).toEqual([guid(1)]);
      const none = await find('does-not-exist');
      expect(none.body).toMatchObject({ users: [], matched: 0, nextCursor: null });
      for (const blank of ['', '   ']) expect((await find(blank)).body.matched).toBe(4);
      expect((await find('example.com')).body.matched).toBe(3);
    });

    it('pages with an opaque continuation cursor without repeating or skipping users', async () => {
      const { h, admin } = await seeded();
      const first = await h.call('GET', '/api/admin/users', { token: admin, query: { limit: '3' } });
      expect(ids(first)).toEqual([guid(4), guid(3), guid(2)]);
      expect(first.body).toMatchObject({ matched: 4, nextCursor: Buffer.from('{"o":3}').toString('base64url') });
      const second = await h.call('GET', '/api/admin/users', { token: admin, query: { limit: '3', cursor: first.body.nextCursor } });
      expect(ids(second)).toEqual([guid(1)]);
      expect(second.body.nextCursor).toBeNull();

      const pages: string[] = [];
      let cursor: string | null = null;
      for (let i = 0; i < 10; i++) {
        const page: { body: { users: { id: string }[]; nextCursor: string | null } } = await h.call('GET', '/api/admin/users', { token: admin, query: { limit: '1', ...(cursor ? { cursor } : {}) } });
        pages.push(...ids(page));
        cursor = page.body.nextCursor;
        if (!cursor) break;
      }
      expect(pages).toEqual([guid(4), guid(3), guid(2), guid(1)]);
    });

    it('caps pages at 100 users and walks a larger directory completely', async () => {
      const h = setup();
      const admin = await h.adminToken();
      for (let n = 1; n <= 120; n++) {
        const at = iso(T0 + n * 1000);
        await h.store.insertUser({ id: guid(n), email: `u${n}@example.com`, emailKey: `u${n}@example.com`, nickname: '', nicknameKey: '', createdAt: at, lastLoginAt: at, lastSeenAt: at });
      }
      const page = await h.call('GET', '/api/admin/users', { token: admin, query: { limit: '100' } });
      expect(page.body.users).toHaveLength(100);
      expect(page.body.matched).toBe(120);
      const rest = await h.call('GET', '/api/admin/users', { token: admin, query: { limit: '100', cursor: page.body.nextCursor } });
      expect(rest.body.users).toHaveLength(20);
      expect(rest.body.nextCursor).toBeNull();
      expect(new Set([...ids(page), ...ids(rest)]).size).toBe(120);
      expect((await h.call('GET', '/api/admin/users', { token: admin })).body.users).toHaveLength(50);
    });

    it('rejects malformed parameters with 400', async () => {
      const { h, admin } = await seeded();
      const bad: Record<string, string>[] = [
        { limit: '0' },
        { limit: '101' },
        { limit: '-1' },
        { limit: '1.5' },
        { limit: 'ten' },
        { sort: 'nickname' },
        { cursor: 'x' },
        { cursor: '!!!' },
        { cursor: Buffer.from('{"o":-1}').toString('base64url') },
        { cursor: Buffer.from('{"o":"1"}').toString('base64url') },
        { cursor: 'A'.repeat(100) },
        { query: 'q'.repeat(101) },
      ];
      for (const query of bad) {
        const res = await h.call('GET', '/api/admin/users', { token: admin, query });
        expect(res.status, JSON.stringify(query)).toBe(400);
        expect(res.body.code).toBe('bad_request');
      }
      expect((await h.call('GET', '/api/admin/users', { token: admin, query: { limit: '100', query: 'q'.repeat(100) } })).status).toBe(200);
    });
  });

  describe('GET /api/admin/users/{id}', () => {
    it('shows points, the published challenges and per-challenge run details', async () => {
      const { h, admin } = await seeded();
      const res = await h.call('GET', `/api/admin/users/${guid(1)}`, { token: admin });
      expect(res.status).toBe(200);
      expect(res.body.user).toEqual({ id: guid(1), email: 'minji@example.com', nickname: '민지', createdAt: iso(T0), lastLoginAt: iso(T0), lastSeenAt: iso(T0) });
      expect(res.body.points).toEqual({ total: 80, challengesCompleted: 2 });
      expect(res.body.challenges.map((c: { id: string }) => c.id)).toEqual([CH, CH2, CH_SOLO]);
      expect(res.body.challenges[0]).toEqual({
        id: CH,
        title: '합성 챌린지',
        points: 50,
        published: true,
        state: { status: 'completed', doneActions: 5, percent: 100, completed: true, completedAt: iso(T0 + 4000), pointsAwarded: 50, runFinished: true },
        misses: 0,
        hints: 0,
        startedAt: iso(T0),
        lastEventAt: iso(T0 + 4000),
        durationSec: 4,
      });
      expect(res.body.challenges[2]).toEqual({ id: CH_SOLO, title: '한 번에 끝', points: 5, published: true, state: NOT_STARTED, misses: 0, hints: 0 });
      expect(res.body.serverTime).toBe(iso(h.clock.now));
    });

    it('keeps challenges with records even after they are hidden or removed from the manifest', async () => {
      const { h, admin } = await seeded();
      await h.call('PATCH', `/api/admin/challenges/${CH}`, { token: admin, body: { published: false } });
      await h.store.insertLedger({ userId: guid(1), challengeId: 'old-ch', points: 20, awardedAt: iso(T0), durationSec: 9, labVersion: '0.1.0' });
      const res = await h.call('GET', `/api/admin/users/${guid(1)}`, { token: admin });
      expect(res.body.points).toEqual({ total: 100, challengesCompleted: 3 });
      expect(res.body.challenges.map((c: { id: string; published: boolean }) => [c.id, c.published])).toEqual([[CH, false], [CH2, true], [CH_SOLO, true], ['old-ch', false]]);
      expect(res.body.challenges[3]).toMatchObject({ title: 'old-ch', points: 20, state: { status: 'completed', completed: true, pointsAwarded: 20 }, durationSec: 9 });
      const bob = await h.call('GET', `/api/admin/users/${guid(2)}`, { token: admin });
      expect(bob.body.challenges.map((c: { id: string }) => c.id)).toEqual([CH, CH2, CH_SOLO]);
    });

    it('answers 404 for unknown or malformed ids and accepts upper-case GUIDs', async () => {
      const { h, admin } = await seeded();
      for (const id of [guid(99), 'nope', '..%2F..', 'x'.repeat(40), `${guid(1)}0`]) {
        const res = await h.call('GET', `/api/admin/users/${id}`, { token: admin });
        expect(res.status, id).toBe(404);
        expect(res.body.code).toBe('not_found');
      }
      const at = iso(T0);
      await h.store.insertUser({ id: guid(11), email: '', emailKey: '', nickname: '', nicknameKey: '', createdAt: at, lastLoginAt: at, lastSeenAt: at });
      expect(guid(11)).not.toBe(guid(11).toUpperCase());
      expect((await h.call('GET', `/api/admin/users/${guid(11).toUpperCase()}`, { token: admin })).status).toBe(200);
    });
  });

  describe('POST /api/admin/users/{id}/challenges/{cid}/reset', () => {
    const reset = (h: Harness, admin: string, n: number, cid: string, body?: unknown) => h.call('POST', `/api/admin/users/${guid(n)}/challenges/${cid}/reset`, { token: admin, body });
    const row = (res: { body: { challenges: { id: string }[] } }, cid: string) => res.body.challenges.find((c) => c.id === cid);

    it('resets the current run only: progress, misses and hints go, completion and points stay', async () => {
      const { h, admin } = await seeded();
      await h.chProgress(h.userToken(3), CH, CH_FLOW[1]!, 'miss');
      await h.chProgress(h.userToken(3), CH, CH_FLOW[1]!);
      const before = await h.call('GET', `/api/admin/users/${guid(3)}`, { token: admin });
      expect(row(before, CH)).toMatchObject({ misses: 1, state: { status: 'in_progress', doneActions: 2 } });

      const res = await reset(h, admin, 3, CH);
      expect(res.status).toBe(200);
      expect(row(res, CH)).toMatchObject({ misses: 0, hints: 0, state: NOT_STARTED });
      expect((await reset(h, admin, 3, CH, {})).body).toEqual(res.body);
      expect((await h.call('GET', `/api/challenges/${CH}`, { token: h.userToken(3) })).body.cursor).toEqual({ sectionId: '1-1', stepId: '1-1-01', actionIndex: 0 });

      // A redo in progress is reset, the earned points are not.
      await h.call('POST', `/api/challenges/${CH}/restart`, { token: h.userToken(1) });
      await h.chProgress(h.userToken(1), CH, CH_FLOW[0]!);
      const kept = await reset(h, admin, 1, CH, { revokePoints: false });
      expect(kept.body.points).toEqual({ total: 80, challengesCompleted: 2 });
      expect(row(kept, CH)).toMatchObject({ state: { status: 'completed', completed: true, doneActions: 0, pointsAwarded: 50 } });
    });

    it('revokes the points only with revokePoints: true, after which the challenge can be earned again', async () => {
      const { h, admin } = await seeded();
      const res = await reset(h, admin, 2, CH, { revokePoints: true });
      expect(res.status).toBe(200);
      expect(res.body.points).toEqual({ total: 0, challengesCompleted: 0 });
      expect(row(res, CH)).toMatchObject({ state: NOT_STARTED });
      expect(row(res, CH)).not.toHaveProperty('durationSec');
      expect(await h.store.listLedger(guid(2))).toEqual([]);
      expect((await reset(h, admin, 2, CH, { revokePoints: true })).status).toBe(200);

      const again = await h.completeRun(h.userToken(2), CH, CH_FLOW);
      expect(again[4]?.body.completion).toEqual({ completed: true, firstTime: true, awarded: true, pointsAwarded: 50, totalPoints: 50 });
      expect((await h.call('GET', '/api/admin/challenges/stats', { token: admin })).body.pointsDistribution.totalPointsAwarded).toBe(130);
    });

    it('can remove records of a challenge that is no longer in the manifest', async () => {
      const { h, admin } = await seeded();
      await h.store.insertLedger({ userId: guid(1), challengeId: 'old-ch', points: 20, awardedAt: iso(T0), durationSec: 9, labVersion: '0.1.0' });
      const res = await reset(h, admin, 1, 'old-ch', { revokePoints: true });
      expect(res.status).toBe(200);
      expect(res.body.points).toEqual({ total: 80, challengesCompleted: 2 });
      expect(row(res, 'old-ch')).toBeUndefined();
      expect((await reset(h, admin, 1, 'old-ch')).status).toBe(404);
    });

    it('finishes an interrupted grant before resetting, unless the points are being revoked', async () => {
      const { h, admin } = await seeded();
      const finished = (userId: string) => ({ done: 5, runResult: 'pending' as const, version: '1.0.0', lastEventAt: iso(T0 + 10_000), runStartedAt: iso(T0), firstStartedAt: iso(T0), misses: 0, hints: 0, userId });
      await h.store.insertProgress({ ...finished(guid(4)), challengeId: CH });
      const stuck = await h.store.getProgress(guid(3), CH);
      await h.store.updateProgress(guid(3), CH, finished(guid(3)), stuck!.etag);

      const paid = await reset(h, admin, 4, CH);
      expect(paid.body.points).toEqual({ total: 50, challengesCompleted: 1 });
      expect(row(paid, CH)).toMatchObject({ state: { status: 'completed', doneActions: 0, pointsAwarded: 50 } });

      const revoked = await reset(h, admin, 3, CH, { revokePoints: true });
      expect(revoked.body.points).toEqual({ total: 0, challengesCompleted: 0 });
      expect(row(revoked, CH)).toMatchObject({ state: NOT_STARTED });
      expect(await h.store.listLedger(guid(3))).toEqual([]);
    });

    it('returns 404 for unknown users and for challenges that neither exist nor have records', async () => {
      const { h, admin } = await seeded();
      expect((await reset(h, admin, 99, CH)).status).toBe(404);
      expect((await h.call('POST', '/api/admin/users/nope/challenges/ch-ok/reset', { token: admin })).status).toBe(404);
      expect((await reset(h, admin, 1, 'nope')).status).toBe(404);
      expect((await reset(h, admin, 1, '..%2Fx')).status).toBe(404);
      expect((await reset(h, admin, 1, LAB)).status).toBe(404);
      expect((await reset(h, admin, 1, CH_DRAFT)).status).toBe(200);
    });

    it('validates the optional body', async () => {
      const { h, admin } = await seeded();
      for (const body of [{ revokePoints: 'yes' }, { revokePoints: 1 }, { revokePoints: true, extra: 1 }, { other: true }, '[]', 'nope']) {
        const res = await reset(h, admin, 1, CH, body);
        expect(res.status, JSON.stringify(body)).toBe(400);
      }
      expect((await reset(h, admin, 1, CH, '')).status).toBe(200);
      expect((await h.store.listLedger(guid(1))).length).toBe(2);
    });
  });

  describe('DELETE /api/admin/users/{id}', () => {
    it('removes the user and all their rows, then answers 404; the same login starts over blank', async () => {
      const { h, admin } = await seeded();
      const res = await h.call('DELETE', `/api/admin/users/${guid(2)}`, { token: admin });
      expect(res.status).toBe(204);
      expect(await h.store.getUser(guid(2))).toBeNull();
      expect(await h.store.listProgress(guid(2))).toEqual([]);
      expect(await h.store.listLedger(guid(2))).toEqual([]);
      expect((await h.call('GET', `/api/admin/users/${guid(2)}`, { token: admin })).status).toBe(404);
      expect((await h.call('DELETE', `/api/admin/users/${guid(2)}`, { token: admin })).status).toBe(404);
      expect((await h.call('DELETE', '/api/admin/users/nope', { token: admin })).status).toBe(404);

      expect((await h.call('GET', '/api/admin/challenges/stats', { token: admin })).body.users.total).toBe(3);
      expect(ids(await h.call('GET', '/api/admin/users', { token: admin }))).not.toContain(guid(2));
      const again = await h.call('GET', '/api/account', { token: h.userToken(2, 'bob@example.com') });
      expect(again.body).toMatchObject({ user: { nickname: null, createdAt: iso(h.clock.now) }, points: { total: 0, challengesCompleted: 0 } });
      expect(ids(await h.call('GET', '/api/admin/users', { token: admin }))).toContain(guid(2));
      expect(await h.store.getUser(guid(1))).not.toBeNull();
      expect(await h.store.listLedger(guid(1))).toHaveLength(2);
    });
  });

  describe('prize hand-out (GET/PATCH /api/admin/users/{id}/prize)', () => {
    const NOTE = '현장 수령 — 010-1234-5678 확인함';
    const prize = (h: Harness, admin: string | null, n: number, body?: unknown, method = 'PATCH') =>
      h.call(method, `/api/admin/users/${guid(n)}/prize`, { token: admin, body });
    const DEFAULT = { received: false, receivedAt: null, note: '', updatedAt: null };

    it('starts as "not received, no note" for every user without any migration, in the list, the detail and the prize endpoint', async () => {
      const { h, admin } = await seeded();
      expect((await prize(h, admin, 1, undefined, 'GET')).body.prize).toEqual(DEFAULT);
      expect((await h.call('GET', `/api/admin/users/${guid(1)}`, { token: admin })).body.prize).toEqual(DEFAULT);
      const list = await h.call('GET', '/api/admin/users', { token: admin });
      expect(list.body.users.every((u: { prize: unknown }) => JSON.stringify(u.prize) === JSON.stringify(DEFAULT))).toBe(true);
      expect(list.body.prizeCounts).toEqual({ received: 0, pending: 4 });
    });

    it('saves the check and the memo, stamps receivedAt, and returns them again from every read', async () => {
      const { h, admin } = await seeded();
      h.clock.advance(5000);
      const checked = await prize(h, admin, 2, { received: true });
      expect(checked.status).toBe(200);
      expect(checked.body.prize).toEqual({ received: true, receivedAt: iso(h.clock.now), note: '', updatedAt: iso(h.clock.now) });

      h.clock.advance(5000);
      const noted = await prize(h, admin, 2, { note: NOTE });
      expect(noted.body.prize).toEqual({ received: true, receivedAt: iso(h.clock.now - 5000), note: NOTE, updatedAt: iso(h.clock.now) });
      expect(noted.headers['Cache-Control']).toBe('no-store');

      const detail = await h.call('GET', `/api/admin/users/${guid(2)}`, { token: admin });
      expect(detail.body.prize).toEqual(noted.body.prize);
      const row = (await h.call('GET', '/api/admin/users', { token: admin })).body.users.find((u: { id: string }) => u.id === guid(2));
      expect(row.prize).toEqual(noted.body.prize);
      expect((await prize(h, admin, 2, undefined, 'GET')).body.prize).toEqual(noted.body.prize);
      expect(await h.store.getPrize(guid(2))).toMatchObject({ userId: guid(2), received: true, note: NOTE });

      // checking an already received user again keeps the first time; un-checking clears it and keeps the memo
      h.clock.advance(5000);
      expect((await prize(h, admin, 2, { received: true })).body.prize.receivedAt).toBe(iso(h.clock.now - 10_000));
      const undone = await prize(h, admin, 2, { received: false });
      expect(undone.body.prize).toMatchObject({ received: false, receivedAt: null, note: NOTE });
    });

    it('never touches points, progress or the user record', async () => {
      const { h, admin } = await seeded();
      const before = await h.call('GET', `/api/admin/users/${guid(1)}`, { token: admin });
      await prize(h, admin, 1, { received: true, note: NOTE });
      const after = await h.call('GET', `/api/admin/users/${guid(1)}`, { token: admin });
      expect({ ...after.body, prize: null, serverTime: null }).toEqual({ ...before.body, prize: null, serverTime: null });
      expect(await h.store.listLedger(guid(1))).toHaveLength(2);
    });

    it('lets the checkbox and the memo be saved independently (a merge, not a replace) and the last save of a field wins', async () => {
      const { h, admin } = await seeded();
      await Promise.all([prize(h, admin, 3, { received: true }), prize(h, admin, 3, { note: 'a' })]);
      expect(await h.store.getPrize(guid(3))).toMatchObject({ received: true, note: 'a' });
      await prize(h, admin, 3, { note: 'first' });
      await prize(h, admin, 3, { note: 'second' });
      expect((await prize(h, admin, 3, undefined, 'GET')).body.prize.note).toBe('second');
      await prize(h, admin, 3, { note: '' });
      expect((await prize(h, admin, 3, undefined, 'GET')).body.prize).toMatchObject({ received: true, note: '' });
    });

    it('filters the list by prize state and counts both groups for the current search', async () => {
      const { h, admin } = await seeded();
      await prize(h, admin, 1, { received: true });
      await prize(h, admin, 4, { received: true });
      await prize(h, admin, 3, { note: 'only a memo' });
      const got = await h.call('GET', '/api/admin/users', { token: admin, query: { prize: 'received' } });
      expect(ids(got).sort()).toEqual([guid(1), guid(4)].sort());
      expect(got.body.matched).toBe(2);
      expect(got.body.prizeCounts).toEqual({ received: 2, pending: 2 });
      const pending = await h.call('GET', '/api/admin/users', { token: admin, query: { prize: 'pending', sort: 'points' } });
      expect(ids(pending)).toEqual([guid(2), guid(3)]);
      expect(pending.body.matched).toBe(2);
      const searched = await h.call('GET', '/api/admin/users', { token: admin, query: { prize: 'received', query: 'minji' } });
      expect(ids(searched)).toEqual([guid(1)]);
      expect(searched.body.prizeCounts).toEqual({ received: 1, pending: 0 });
      const paged = await h.call('GET', '/api/admin/users', { token: admin, query: { prize: 'pending', limit: '1' } });
      expect(paged.body.users).toHaveLength(1);
      expect(paged.body.nextCursor).not.toBeNull();
      expect((await h.call('GET', '/api/admin/users', { token: admin, query: { prize: 'both' } })).status).toBe(400);
    });

    it('requires the instructor token: 401 without it, 403 for a student or user token, nothing is written', async () => {
      const { h } = await seeded();
      for (const method of ['GET', 'PATCH']) {
        const body = method === 'PATCH' ? { received: true, note: NOTE } : undefined;
        expect((await prize(h, null, 1, body, method)).status, method).toBe(401);
        expect((await prize(h, 'garbage', 1, body, method)).status, method).toBe(401);
        expect((await prize(h, h.userToken(1), 1, body, method)).status, method).toBe(403);
      }
      expect(await h.store.getPrize(guid(1))).toBeNull();
      expect((await h.call('GET', '/api/admin/users', { query: { prize: 'received' } })).status).toBe(401);
    });

    it('validates the body and never echoes the memo back in an error or a log line', async () => {
      const { h, admin } = await seeded();
      const tooLong = `비밀${'x'.repeat(500)}`;
      const bad: unknown[] = [{}, { received: 'yes' }, { received: 1 }, { received: null }, { note: 5 }, { note: null }, { note: ['a'] }, { note: tooLong }, { note: 'a\u0000b' }, { note: 'a\u202Eb' }, { received: true, extra: 1 }, { memo: 'x' }];
      for (const body of bad) {
        const res = await prize(h, admin, 1, body);
        expect(res.status, JSON.stringify(body).slice(0, 40)).toBe(400);
        expect(res.body.code).toBe('bad_request');
        expect(res.text).not.toContain('비밀');
      }
      for (const raw of ['', '   ', '[]', 'null', '"x"', '{']) expect((await prize(h, admin, 1, raw)).status, raw).toBe(400);
      expect(await h.store.getPrize(guid(1))).toBeNull();

      // exactly 500 characters (also counting an emoji as one) is fine; line breaks and tabs stay
      expect((await prize(h, admin, 1, { note: '가'.repeat(499) + '😀' })).status).toBe(200);
      expect((await prize(h, admin, 1, { note: `줄1\r\n줄2\t끝  ` })).body.prize.note).toBe('줄1\n줄2\t끝');
      expect((await prize(h, admin, 1, { note: '가'.repeat(501) })).status).toBe(400);

      await prize(h, admin, 1, { note: NOTE, received: true });
      expect(h.logs.join('\n')).not.toContain('010-1234-5678');
      expect(h.logs.join('\n')).not.toContain('현장 수령');
      expect(h.logs.some((line) => line.includes(`admin: prize ${guid(1)}`))).toBe(true);
    });

    it('answers 404 for unknown or malformed ids, writes nothing for them, and 404 accounts_disabled while accounts are off', async () => {
      const { h, admin } = await seeded();
      for (const id of [guid(99), 'nope', '..%2F', 'x'.repeat(40)]) {
        for (const method of ['GET', 'PATCH']) {
          const res = await h.call(method, `/api/admin/users/${id}/prize`, { token: admin, body: method === 'PATCH' ? { received: true } : undefined });
          expect(res.status, `${method} ${id}`).toBe(404);
          expect(res.body.code).toBe('not_found');
        }
      }
      expect(await h.store.listPrizes()).toEqual([]);
      const off = harness({ kind });
      const res = await off.call('PATCH', `/api/admin/users/${guid(1)}/prize`, { token: await off.adminToken(), body: { received: true } });
      expect(res.status).toBe(404);
      expect(res.body.code).toBe('accounts_disabled');
    });

    it('is removed with the admin delete (users cannot delete themselves) and a new account starts blank; other users keep theirs', async () => {
      const { h, admin } = await seeded();
      for (const n of [1, 2, 3]) await prize(h, admin, n, { received: true, note: `memo-${n}` });
      expect((await h.call('DELETE', `/api/admin/users/${guid(2)}`, { token: admin })).status).toBe(204);
      expect(await h.store.getPrize(guid(2))).toBeNull();
      expect((await h.call('DELETE', '/api/account', { token: h.userToken(3) })).status).toBe(403);
      expect(await h.store.getUser(guid(3))).not.toBeNull();
      expect(await h.store.getPrize(guid(3))).not.toBeNull();
      expect((await h.call('DELETE', `/api/admin/users/${guid(3)}`, { token: admin })).status).toBe(204);
      expect(await h.store.getUser(guid(3))).toBeNull();
      expect(await h.store.getPrize(guid(3))).toBeNull();
      expect((await h.store.listPrizes()).map((p) => p.userId)).toEqual([guid(1)]);

      await h.call('GET', '/api/account', { token: h.userToken(2, 'bob@example.com') });
      expect((await prize(h, admin, 2, undefined, 'GET')).body.prize).toEqual(DEFAULT);
      expect((await h.call('GET', '/api/admin/users', { token: admin })).body.prizeCounts).toEqual({ received: 1, pending: 2 });
    });

    it('stays out of every student-facing response, including a student who has been marked as received', async () => {
      const { h, admin } = await seeded();
      await prize(h, admin, 1, { received: true, note: NOTE });
      const token = h.userToken(1);
      const responses = [
        await h.call('GET', '/api/account', { token }),
        await h.call('PATCH', '/api/account', { token, body: { nickname: '민지' } }),
        await h.call('GET', '/api/challenges', { token }),
        await h.call('GET', `/api/challenges/${CH}`, { token }),
        await h.call('POST', `/api/challenges/${CH}/restart`, { token }),
      ];
      for (const res of responses) {
        expect(res.status).toBe(200);
        expect(res.text).not.toMatch(/prize|receivedAt|010-1234|현장 수령/);
      }
      // a student token cannot reach the admin endpoint for itself either
      expect((await h.call('GET', `/api/admin/users/${guid(1)}/prize`, { token })).status).toBe(403);
    });
  });

  describe('PATCH /api/admin/challenges/{id}', () => {
    it('validates the body and the challenge id', async () => {
      const { h, admin } = await seeded();
      for (const body of [{}, { published: 'no' }, { published: 1 }, { published: true, points: 1 }, { title: 'x' }]) {
        expect((await h.call('PATCH', `/api/admin/challenges/${CH}`, { token: admin, body })).status, JSON.stringify(body)).toBe(400);
      }
      for (const id of ['nope', LAB, '..%2Fx', 'x'.repeat(65)]) {
        expect((await h.call('PATCH', `/api/admin/challenges/${id}`, { token: admin, body: { published: true } })).status, id).toBe(404);
      }
      const stats = await h.call('GET', '/api/admin/challenges/stats', { token: admin });
      await h.call('PATCH', `/api/admin/challenges/${CH}`, { token: admin, body: { published: false } });
      const hidden = await h.call('GET', '/api/admin/challenges/stats', { token: admin });
      expect(hidden.body.challenges[0]).toMatchObject({ id: CH, published: false, completed: stats.body.challenges[0].completed });
      expect((await h.store.getChallengeConfig(CH))?.published).toBe(false);
    });
  });
});
