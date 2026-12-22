import { describe, expect, it } from 'vitest';
import type { Ctx } from '../src/context';
import { HttpError } from '../src/http';
import { nicknameKeyOf, saveNickname } from '../src/nickname-index';
import type { UserRecord } from '../src/store/types';
import { makeStore, storeKinds } from './helpers';
import { guid } from './support/fake-verifier';

const T0 = Date.parse('2026-12-15T02:00:00.000Z');

const row = (id: string, nickname = ''): UserRecord => ({
  id,
  email: `${id}@example.com`,
  emailKey: `${id}@example.com`,
  nickname,
  nicknameKey: nickname.normalize('NFKC').toLowerCase(),
  createdAt: '2026-12-15T01:00:00.000Z',
  lastLoginAt: '2026-12-15T01:00:00.000Z',
  lastSeenAt: '2026-12-15T01:00:00.000Z',
});

describe.each(storeKinds)('Account nickname uniqueness (%s)', (kind) => {
  const setup = async (jitterMs = 0) => {
    const store = makeStore(kind, jitterMs);
    await store.init();
    const clock = { now: T0 };
    const ctx = { store, now: () => clock.now, log: () => undefined } as unknown as Ctx;
    /** What PATCH /api/account does: read the user, then save through the claim. */
    const rename = async (id: string, nickname: string, fail?: Error) => {
      const user = (await store.getUser(id))!.value;
      const changes = { nickname, nicknameKey: nickname.normalize('NFKC').toLowerCase() };
      await saveNickname(ctx, user, nickname, async () => {
        if (fail) throw fail;
        await store.updateUser(id, changes, '*');
      });
    };
    const taken = (promise: Promise<unknown>) =>
      expect(promise).rejects.toSatisfy((error) => error instanceof HttpError && error.status === 409 && error.code === 'nickname_taken');
    const nicknameOf = async (id: string) => (await store.getUser(id))?.value.nickname;
    return { store, ctx, clock, rename, taken, nicknameOf };
  };
  const A = guid(1);
  const B = guid(2);
  const C = guid(3);

  it('refuses a name another user has, including case, full-width and spacing variants', async () => {
    const { store, rename, taken, nicknameOf } = await setup();
    for (const id of [A, B]) await store.insertUser(row(id));
    await rename(A, 'Minji Kim');
    await taken(rename(B, 'Minji Kim'));
    await taken(rename(B, 'minji kim'));
    await taken(rename(B, 'ＭＩＮＪＩ　ＫＩＭ'));
    await taken(rename(B, ' MINJI   kim '));
    await taken(rename(B, 'Min\u200Dji Kim'));
    expect(await nicknameOf(B)).toBe('');
    await rename(B, 'Minji Park');
  });

  it('lets a user save their own name again (even with only the case changed) and release the old name on change', async () => {
    const { store, rename, taken, nicknameOf } = await setup();
    for (const id of [A, B]) await store.insertUser(row(id));
    await rename(A, 'minji');
    await rename(A, 'minji');
    await rename(A, 'Minji');
    expect(await nicknameOf(A)).toBe('Minji');
    await taken(rename(B, 'MINJI'));

    await rename(A, 'Doyun');
    await rename(B, 'minji');
    expect(await nicknameOf(B)).toBe('minji');
    await taken(rename(A, 'minji'));
  });

  it('exactly one of several simultaneous saves of the same name wins', async () => {
    const { store, rename } = await setup(4);
    const ids = [1, 2, 3, 4, 5, 6].map((n) => guid(n));
    for (const id of ids) await store.insertUser(row(id));
    const results = await Promise.allSettled(ids.map((id, i) => rename(id, i % 2 ? 'Race Name' : 'race name')));
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter((r) => r.status === 'rejected' && r.reason instanceof HttpError && r.reason.code === 'nickname_taken')).toHaveLength(5);
    expect((await store.listUsers()).filter((u) => nicknameKeyOf(u.nickname) === 'race name')).toHaveLength(1);
  });

  it('gives the name back when the user is deleted', async () => {
    const { store, rename, taken } = await setup();
    for (const id of [A, B]) await store.insertUser(row(id));
    await rename(A, 'Souvenir');
    await taken(rename(B, 'souvenir'));
    expect(await store.deleteUserData(A)).toBe(true);
    await rename(B, 'souvenir');
    expect((await store.getUser(B))?.value.nickname).toBe('souvenir');
    expect(await store.deleteUserData(A)).toBe(false);
  });

  it('protects a nickname that was saved before the index existed (no claim row) and leaves such users alone', async () => {
    const { store, rename, taken, nicknameOf } = await setup();
    await store.insertUser(row(A, 'Legacy'));
    await store.insertUser(row(B, 'legacy'));
    await store.insertUser(row(C));
    await taken(rename(C, 'LEGACY'));
    await rename(A, 'LEGACY');
    expect(await nicknameOf(A)).toBe('LEGACY');
    expect(await nicknameOf(B)).toBe('legacy');
    await taken(rename(C, 'legacy'));

    await rename(A, 'Moved');
    await taken(rename(C, 'legacy'));
    await rename(B, 'Moved Too');
    await rename(C, 'legacy');
    expect(await nicknameOf(C)).toBe('legacy');
  });

  it('gives the new name back when the save fails and keeps the old one', async () => {
    const { store, rename, taken, nicknameOf } = await setup();
    for (const id of [A, B]) await store.insertUser(row(id));
    await rename(A, 'First');
    await expect(rename(A, 'Second', new Error('storage down'))).rejects.toThrow('storage down');
    expect(await nicknameOf(A)).toBe('First');
    await rename(B, 'Second');
    await taken(rename(A, 'second'));
    await taken(rename(B, 'first'));
  });

  it('takes over a claim that nobody holds once it is old, but not while it may still be saving', async () => {
    const { store, clock, rename, taken, nicknameOf } = await setup();
    await store.insertUser(row(B));
    expect(await store.claimNickname('ghost', A, new Date(clock.now).toISOString())).toBeNull();
    await taken(rename(B, 'Ghost'));
    clock.now += 30_000;
    await taken(rename(B, 'Ghost'));
    clock.now += 31_000;
    await rename(B, 'Ghost');
    expect(await nicknameOf(B)).toBe('Ghost');
  });

  it('claim and release: only the holder can release, a repeated claim by the holder succeeds', async () => {
    const { store } = await setup();
    const at = new Date(T0).toISOString();
    expect(await store.claimNickname('k', A, at)).toBeNull();
    expect(await store.claimNickname('k', A, at)).toBeNull();
    expect(await store.claimNickname('k', B, at)).toEqual({ userId: A, claimedAt: at });
    await store.releaseNickname('k', B);
    expect(await store.claimNickname('k', C, at)).toEqual({ userId: A, claimedAt: at });
    await store.releaseNickname('k', A);
    await store.releaseNickname('k', A);
    expect(await store.claimNickname('k', C, at)).toBeNull();
  });
});

describe('nicknameKeyOf', () => {
  it('folds like the admin search, plus spaces and zero-width joiners', () => {
    expect(nicknameKeyOf('Ｍinji　Kim')).toBe('minji kim');
    expect(nicknameKeyOf('  a   b ')).toBe('a b');
    expect(nicknameKeyOf('a\u200Db')).toBe('ab');
    expect(nicknameKeyOf('\u200D')).toBe('\u200d');
  });
});
