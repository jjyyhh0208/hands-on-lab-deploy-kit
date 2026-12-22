import { describe, expect, it } from 'vitest';
import { maskEmail } from '../src/accounts';
import { ConfigError, loadConfig } from '../src/config';
import { accountsEnv, baseEnv, CH, CH_FLOW, harness, storeKinds } from './helpers';
import { guid } from './support/fake-verifier';

const ENDPOINTS: [method: string, path: string, body?: unknown][] = [
  ['GET', '/api/account'],
  ['PATCH', '/api/account', { nickname: '민지' }],
  ['DELETE', '/api/account'],
  ['GET', '/api/challenges'],
  ['GET', `/api/challenges/${CH}`],
  ['POST', `/api/challenges/${CH}/progress`, { stepId: '1-1-01', actionIndex: 0, event: 'action' }],
  ['POST', `/api/challenges/${CH}/restart`],
];

const ADMIN_ENDPOINTS: [method: string, path: string, body?: unknown][] = [
  ['GET', '/api/admin/challenges/stats'],
  ['GET', '/api/admin/report'],
  ['PATCH', `/api/admin/challenges/${CH}`, { published: true }],
  ['GET', '/api/admin/users'],
  ['GET', `/api/admin/users/${guid(1)}`],
  ['DELETE', `/api/admin/users/${guid(1)}`],
  ['POST', `/api/admin/users/${guid(1)}/challenges/${CH}/reset`],
];

describe('accounts disabled (AUTH_MODE unset)', () => {
  it('answers 404 accounts_disabled everywhere, even for valid admin tokens, and the class mode keeps working', async () => {
    const h = harness();
    const admin = await h.adminToken();
    for (const [method, path, body] of [...ENDPOINTS, ...ADMIN_ENDPOINTS]) {
      for (const token of [null, admin, 'a.b.c']) {
        const res = await h.call(method, path, { token, body });
        expect(res.status, `${method} ${path}`).toBe(404);
        expect(res.body.code).toBe('accounts_disabled');
        expect(res.body.error).toMatch(/계정 기능/);
      }
    }
    const created = await h.createClass(admin);
    expect(created.id).toMatch(/^c_/);
    expect((await h.call('GET', '/api/health')).body).toMatchObject({ status: 'ok', accounts: 'off' });
  });

  it('keeps unknown paths and wrong verbs on their existing 404/405', async () => {
    const h = harness();
    expect((await h.call('GET', '/api/account/extra')).status).toBe(404);
    const res = await h.call('PUT', '/api/account');
    expect(res.status).toBe(405);
    expect(res.headers.Allow).toContain('PATCH');
  });
});

describe.each(storeKinds)('accounts (%s)', (kind) => {
  const setup = (options: Parameters<typeof harness>[0] = {}) => harness({ kind, accounts: true, ...options });

  it('reports accounts: dev in /api/health', async () => {
    expect((await setup().call('GET', '/api/health')).body).toMatchObject({ status: 'ok', accounts: 'dev' });
  });

  describe('authorization matrix', () => {
    it('user endpoints: no token 401, other roles 403, expired 401 token_expired, verifier outage 503', async () => {
      const h = setup();
      const admin = await h.adminToken();
      const classId = (await h.createClass(admin, { open: true })).id;
      const student = (await h.join(classId, '수강생')).token;
      const expired = h.verifier.mint(1, { expSec: Math.floor(h.clock.now / 1000) - 1 });

      for (const [method, path, body] of ENDPOINTS) {
        const label = `${method} ${path}`;
        const none = await h.call(method, path, { body });
        expect(none.status, label).toBe(401);
        expect(none.body.code).toBe('unauthorized');
        for (const token of ['garbage', 'x.y.z', 'fake.%%%.ok']) {
          const bad = await h.call(method, path, { token, body });
          expect(bad.status, `${label} ${token}`).toBe(401);
          expect(bad.body.code).toBe('unauthorized');
        }
        for (const token of [admin, student]) {
          const wrongRole = await h.call(method, path, { token, body });
          expect(wrongRole.status, label).toBe(403);
          expect(wrongRole.body.code).toBe('forbidden');
        }
        const old = await h.call(method, path, { token: expired, body });
        expect(old.status, label).toBe(401);
        expect(old.body.code).toBe('token_expired');
      }

      h.verifier.unavailable = true;
      const down = await h.call('GET', '/api/account', { token: h.userToken(1) });
      expect(down.status).toBe(503);
      expect(down.body.code).toBe('auth_unavailable');
      expect(down.headers['Retry-After']).toBe('5');
    });

    it('admin and student endpoints: a valid user token is 403, an invalid or expired one 401, admin tokens never reach the verifier', async () => {
      const h = setup();
      const admin = await h.adminToken();
      const classId = (await h.createClass(admin, { open: true })).id;
      const user = h.userToken(1);
      const expired = h.verifier.mint(1, { expSec: Math.floor(h.clock.now / 1000) - 1 });
      const student = (await h.join(classId, '수강생')).token;

      const adminCalls: [string, string, unknown?][] = [['GET', '/api/admin/classes'], ...ADMIN_ENDPOINTS];
      for (const [method, path, body] of adminCalls) {
        const label = `${method} ${path}`;
        expect((await h.call(method, path, { body })).status, label).toBe(401);
        expect((await h.call(method, path, { token: user, body })).status, label).toBe(403);
        expect((await h.call(method, path, { token: student, body })).status, label).toBe(403);
        expect((await h.call(method, path, { token: expired, body })).status, label).toBe(401);
        expect((await h.call(method, path, { token: 'fake.AAAA.bad', body })).status, label).toBe(401);
      }
      for (const [method, path] of [['GET', '/api/me'], ['POST', '/api/me/restart'], ['POST', '/api/me/help'], ['POST', '/api/me/progress']] as const) {
        expect((await h.call(method, path, { token: user, body: {} })).status, `${method} ${path}`).toBe(403);
        expect((await h.call(method, path, { token: expired, body: {} })).status, `${method} ${path}`).toBe(401);
      }

      const before = h.verifier.calls;
      expect((await h.call('GET', '/api/admin/users', { token: admin })).status).toBe(200);
      expect((await h.call('GET', '/api/me', { token: student })).status).toBe(200);
      expect(h.verifier.calls).toBe(before);
    });

    it('a student token of a class never works for account APIs, and class mode itself is untouched', async () => {
      const h = setup();
      const admin = await h.adminToken();
      const classId = (await h.createClass(admin, { open: true })).id;
      const { token } = await h.join(classId, '민지');
      expect((await h.call('GET', '/api/account', { token })).status).toBe(403);
      expect((await h.call('GET', '/api/me', { token })).status).toBe(200);
    });
  });

  describe('just-in-time account', () => {
    it('creates the user on the first call with the email from the token and no nickname', async () => {
      const h = setup();
      const res = await h.call('GET', '/api/account', { token: h.userToken(1, 'Minji@Example.com') });
      expect(res.status).toBe(200);
      expect(res.body).toEqual({
        user: { id: guid(1), email: 'minji@example.com', nickname: null, createdAt: '2026-11-23T05:00:00.000Z', lastLoginAt: '2026-11-23T05:00:00.000Z' },
        points: { total: 0, challengesCompleted: 0 },
        serverTime: '2026-11-23T05:00:00.000Z',
      });
      expect((await h.store.getUser(guid(1)))?.value).toMatchObject({ email: 'minji@example.com', emailKey: 'minji@example.com', nickname: '' });
    });

    it('works without an email claim and ignores anything the client sends about the email', async () => {
      const h = setup();
      const token = h.userToken(2, null);
      const res = await h.call('GET', '/api/account', { token, headers: { 'x-user-email': 'evil@example.com' } });
      expect(res.body.user.email).toBeNull();
      const patched = await h.call('PATCH', '/api/account', { token, body: { nickname: '민지', email: 'evil@example.com' } });
      expect(patched.status).toBe(400);
      expect((await h.call('GET', '/api/account', { token })).body.user.email).toBeNull();
    });

    it('is idempotent under concurrent first calls: one row, same createdAt for everyone', async () => {
      const h = setup({ jitterMs: 4 });
      const token = h.userToken(3);
      const results = await Promise.all(Array.from({ length: 8 }, () => h.call('GET', '/api/account', { token })));
      expect(results.map((r) => r.status)).toEqual(Array(8).fill(200));
      expect(new Set(results.map((r) => r.body.user.createdAt)).size).toBe(1);
      expect(await h.store.listUsers()).toHaveLength(1);

      const parallel = await Promise.all([
        h.call('GET', '/api/account', { token: h.userToken(4) }),
        h.chProgress(h.userToken(4), CH, CH_FLOW[0]!),
        h.call('GET', '/api/challenges', { token: h.userToken(4) }),
      ]);
      expect(parallel.map((r) => r.status)).toEqual([200, 200, 200]);
      expect((await h.store.listUsers()).filter((u) => u.id === guid(4))).toHaveLength(1);
    });

    it('refreshes lastSeenAt at most once a minute, lastLoginAt once per 10 minutes and a changed email', async () => {
      const h = setup();
      const admin = await h.adminToken();
      const token = h.userToken(5, 'a@example.com');
      await h.call('GET', '/api/account', { token });
      const row = async () => (await h.store.getUser(guid(5)))!.value;

      h.clock.advance(30_000);
      await h.call('GET', '/api/account', { token });
      expect(await row()).toMatchObject({ lastSeenAt: '2026-11-23T05:00:00.000Z', lastLoginAt: '2026-11-23T05:00:00.000Z' });

      h.clock.advance(31_000);
      await h.call('GET', '/api/challenges', { token });
      expect(await row()).toMatchObject({ lastSeenAt: '2026-11-23T05:01:01.000Z', lastLoginAt: '2026-11-23T05:00:00.000Z' });

      h.clock.advance(9 * 60_000);
      const again = await h.call('GET', '/api/account', { token });
      expect(again.body.user.lastLoginAt).toBe('2026-11-23T05:10:01.000Z');

      const changed = await h.call('GET', '/api/account', { token: h.userToken(5, 'Changed@Example.com') });
      expect(changed.body.user.email).toBe('changed@example.com');
      const detail = await h.call('GET', `/api/admin/users/${guid(5)}`, { token: admin });
      expect(detail.body.user.email).toBe('changed@example.com');
      // A token without an email claim does not erase the stored address.
      await h.call('GET', '/api/account', { token: h.userToken(5, null) });
      expect((await row()).email).toBe('changed@example.com');
    });

    it('rejects verifier results that are not a GUID (they would be table keys)', async () => {
      const h = setup();
      for (const oid of ['not-a-guid', '../etc', `${guid(1)}/x`, '']) {
        const res = await h.call('GET', '/api/account', { token: h.verifier.mint(oid) });
        expect(res.status, oid).toBe(401);
      }
      expect(await h.store.listUsers()).toHaveLength(0);
    });
  });

  describe('PATCH /api/account', () => {
    it('sets a normalized nickname, is idempotent and refuses a name another user has', async () => {
      const h = setup();
      const a = h.userToken(1);
      const b = h.userToken(2);
      const first = await h.call('PATCH', '/api/account', { token: a, body: { nickname: '  민지   🙂 ' } });
      expect(first.status).toBe(200);
      expect(first.body.user.nickname).toBe('민지 🙂');
      expect(first.body.points).toEqual({ total: 0, challengesCompleted: 0 });
      expect((await h.call('PATCH', '/api/account', { token: a, body: { nickname: '민지 🙂' } })).status).toBe(200);
      const dup = await h.call('PATCH', '/api/account', { token: b, body: { nickname: ' 민지   🙂' } });
      expect(dup.status).toBe(409);
      expect(dup.body.code).toBe('nickname_taken');
      expect(dup.body.error).toContain('다른 닉네임');
      expect((await h.call('GET', '/api/account', { token: b })).body.user.nickname).toBeNull();
      expect((await h.call('GET', '/api/account', { token: a })).body.user.nickname).toBe('민지 🙂');
      expect((await h.store.getUser(guid(1)))?.value.nicknameKey).toBe('민지 🙂');
      expect((await h.call('PATCH', '/api/account', { token: b, body: { nickname: '다른 이름' } })).status).toBe(200);
    });

    it('keeps names unique across a case-only change, a rename, an admin account delete and nicknames saved before the index existed', async () => {
      const h = setup({ env: { USER_ACCOUNT_WRITE_RATE_PER_HOUR: '1000' } });
      const [a, b, c] = [h.userToken(1), h.userToken(2), h.userToken(3)];
      const save = (token: string, nickname: string) => h.call('PATCH', '/api/account', { token, body: { nickname } });
      expect((await save(a, 'minji')).status).toBe(200);
      expect((await save(a, 'Minji')).body.user.nickname).toBe('Minji');
      expect((await save(b, 'MINJI')).body.code).toBe('nickname_taken');
      expect((await save(a, 'Doyun')).status).toBe(200);
      expect((await save(b, 'minji')).status).toBe(200);
      expect((await save(a, 'minji')).status).toBe(409);

      expect((await h.call('DELETE', `/api/admin/users/${guid(2)}`, { token: await h.adminToken() })).status).toBe(204);
      expect((await save(a, 'minji')).status).toBe(200);

      await h.store.insertUser({ id: guid(9), email: '', emailKey: '', nickname: 'Old Timer', nicknameKey: 'old timer', createdAt: 'x', lastLoginAt: 'x', lastSeenAt: 'x' });
      expect((await save(c, 'old   timer')).status).toBe(409);
      expect((await h.call('GET', '/api/account', { token: c })).body.user.nickname).toBeNull();
    });

    it('lets exactly one of two users who save the same name at the same time through', async () => {
      const h = setup({ jitterMs: 4 });
      const results = await Promise.all([1, 2, 3, 4].map((n) => h.call('PATCH', '/api/account', { token: h.userToken(n), body: { nickname: n % 2 ? 'Same' : 'same' } })));
      expect(results.filter((r) => r.status === 200)).toHaveLength(1);
      expect(results.filter((r) => r.status === 409 && r.body.code === 'nickname_taken')).toHaveLength(3);
    });

    it('validates the nickname like class nicknames', async () => {
      const h = setup({ env: { USER_ACCOUNT_WRITE_RATE_PER_HOUR: '1000' } });
      const token = h.userToken(1);
      const bad = ['', '   ', 'x'.repeat(21), '<b>', 'a>b', 'bell\u0007name', 'zero\u200bwidth', 'bidi\u202e', 42, null, ['a'], undefined];
      for (const nickname of bad) {
        const res = await h.call('PATCH', '/api/account', { token, body: { nickname } });
        expect(res.status, JSON.stringify(nickname)).toBe(400);
        expect(res.body.code).toBe('bad_request');
      }
      expect((await h.call('PATCH', '/api/account', { token, body: { nickname: 'x'.repeat(20) } })).status).toBe(200);
      expect((await h.call('PATCH', '/api/account', { token, body: { nickname: '👨‍👩‍👧' } })).status).toBe(200);
      for (const body of [{}, { nickname: '민지', email: 'a@b.co' }, { nickname: '민지', id: guid(9) }]) {
        expect((await h.call('PATCH', '/api/account', { token, body })).status).toBe(400);
      }
      for (const body of ['[]', '"민지"', 'nope', '']) {
        expect((await h.call('PATCH', '/api/account', { token, body })).status).toBe(400);
      }
    });

    it('enforces the shared body rules (413 too large, 415 wrong content type)', async () => {
      const h = setup();
      const token = h.userToken(1);
      const large = await h.call('PATCH', '/api/account', { token, body: { nickname: 'a'.repeat(20_000) } });
      expect(large.status).toBe(413);
      const wrongType = await h.call('PATCH', '/api/account', { token, body: '{"nickname":"a"}', headers: { 'content-type': 'text/plain' } });
      expect(wrongType.status).toBe(415);
    });
  });

  describe('DELETE /api/account', () => {
    it('is refused for users (403 account_delete_disabled): authenticates only and leaves every row as it is', async () => {
      const h = setup();
      const token = h.userToken(1);
      const other = h.userToken(2);
      await h.completeRun(token, CH, CH_FLOW);
      await h.chProgress(token, 'ch-two', ['1-1-01', 0]);
      await h.completeRun(other, CH, CH_FLOW);

      const res = await h.call('DELETE', '/api/account', { token });
      expect(res.status).toBe(403);
      expect(res.body).toEqual({ error: '계정 삭제는 운영자가 도와드려요.', code: 'account_delete_disabled' });
      expect((await h.call('DELETE', '/api/account', { token })).status).toBe(403);
      expect(await h.store.getUser(guid(1))).not.toBeNull();
      expect(await h.store.listProgress(guid(1))).toHaveLength(2);
      expect(await h.store.listLedger(guid(1))).toHaveLength(1);
      expect(await h.store.getUser(guid(2))).not.toBeNull();
      expect((await h.call('GET', '/api/account', { token })).body.points).toEqual({ total: 50, challengesCompleted: 1 });
    });

    it('creates no rows for an unknown user and still answers 401/403 forbidden for missing or other-role tokens', async () => {
      const h = setup();
      expect((await h.call('DELETE', '/api/account', { token: h.userToken(9) })).status).toBe(403);
      expect(await h.store.listUsers()).toHaveLength(0);
      expect((await h.call('DELETE', '/api/account')).status).toBe(401);
      const wrongRole = await h.call('DELETE', '/api/account', { token: await h.adminToken() });
      expect(wrongRole.status).toBe(403);
      expect(wrongRole.body.code).toBe('forbidden');
    });
  });

  describe('per-user rate limits', () => {
    it('limits challenge events per minute per user, rejects without processing and recovers next window', async () => {
      const h = setup({ env: { USER_EVENT_RATE_PER_MIN: '3' } });
      const token = h.userToken(1);
      for (const step of CH_FLOW.slice(0, 3)) expect((await h.chProgress(token, CH, step)).status).toBe(200);

      const limited = await h.chProgress(token, CH, CH_FLOW[3]!);
      expect(limited.status).toBe(429);
      expect(limited.body).toMatchObject({ code: 'rate_limited', retryAfterSec: 60 });
      expect(limited.headers['Retry-After']).toBe('60');
      const state = await h.call('GET', `/api/challenges/${CH}`, { token });
      expect(state.body.challenge.state.doneActions).toBe(3);

      expect((await h.chProgress(h.userToken(2), CH, CH_FLOW[0]!)).status).toBe(200);
      h.clock.advance(60_000);
      expect((await h.chProgress(token, CH, CH_FLOW[3]!)).status).toBe(200);
      const restart = await Promise.all([1, 2, 3].map(() => h.call('POST', `/api/challenges/${CH}/restart`, { token })));
      expect(restart.map((r) => r.status).sort()).toEqual([200, 200, 429]);
    });

    it('limits reads per minute and account writes per hour independently', async () => {
      const h = setup({ env: { USER_READ_RATE_PER_MIN: '2', USER_ACCOUNT_WRITE_RATE_PER_HOUR: '2' } });
      const token = h.userToken(1);
      expect((await h.call('GET', '/api/account', { token })).status).toBe(200);
      expect((await h.call('GET', '/api/challenges', { token })).status).toBe(200);
      const read = await h.call('GET', `/api/challenges/${CH}`, { token });
      expect(read.status).toBe(429);
      expect(read.body.code).toBe('rate_limited');

      expect((await h.call('PATCH', '/api/account', { token, body: { nickname: 'a' } })).status).toBe(200);
      expect((await h.call('PATCH', '/api/account', { token, body: { nickname: 'b' } })).status).toBe(200);
      const write = await h.call('PATCH', '/api/account', { token, body: { nickname: 'c' } });
      expect(write.status).toBe(429);
      expect(write.body.retryAfterSec).toBe(3600);
      expect((await h.call('DELETE', '/api/account', { token })).status).toBe(403); // refused for everyone, so it is not counted as a write

      h.clock.advance(60_000);
      expect((await h.call('GET', '/api/account', { token })).status).toBe(200);
      expect((await h.call('PATCH', '/api/account', { token, body: { nickname: 'd' } })).status).toBe(429);
      h.clock.advance(3_600_000);
      expect((await h.call('PATCH', '/api/account', { token, body: { nickname: 'e' } })).status).toBe(200);
    });

    it('keys the limit on the verified user, not on the request', async () => {
      const h = setup({ env: { USER_READ_RATE_PER_MIN: '1' } });
      const token = h.userToken(1);
      expect((await h.call('GET', '/api/account', { token, ip: '198.51.100.1' })).status).toBe(200);
      expect((await h.call('GET', '/api/account', { token, ip: '198.51.100.2', headers: { 'x-forwarded-for': '203.0.113.99' } })).status).toBe(429);
      expect((await h.call('GET', '/api/account', { token: h.userToken(2), ip: '198.51.100.1' })).status).toBe(200);
    });

    it('does not rate-limit or create anything for unauthenticated calls', async () => {
      const h = setup({ env: { USER_READ_RATE_PER_MIN: '1' } });
      for (let i = 0; i < 5; i++) expect((await h.call('GET', '/api/account')).status).toBe(401);
      expect(await h.store.listUsers()).toHaveLength(0);
    });
  });

  describe('privacy', () => {
    it('never logs tokens or full email addresses', async () => {
      const h = setup();
      const token = h.userToken(1, 'minji@example.com');
      await h.call('GET', '/api/account', { token });
      await h.call('PATCH', '/api/account', { token, body: { nickname: '민지' } });
      await h.call('DELETE', '/api/account', { token });
      await h.call('GET', '/api/account', { token: 'x.y.z' });
      const log = h.logs.join('\n');
      expect(log).toContain('mi***@example.com');
      expect(log).not.toContain('minji@example.com');
      expect(log).not.toContain(token);
      expect(log).not.toMatch(/Bearer/i);
    });

    it('shows the email only to the admin, never in user responses of other users', async () => {
      const h = setup();
      const admin = await h.adminToken();
      await h.call('GET', '/api/account', { token: h.userToken(1, 'one@example.com') });
      const two = await h.call('GET', '/api/account', { token: h.userToken(2, 'two@example.com') });
      expect(JSON.stringify(two.body)).not.toContain('one@example.com');
      const list = await h.call('GET', '/api/admin/users', { token: admin });
      expect(list.body.users.map((u: { email: string }) => u.email).sort()).toEqual(['one@example.com', 'two@example.com']);
      expect(maskEmail('minji@example.com')).toBe('mi***@example.com');
    });

    it('keeps CORS unchanged for the new endpoints', async () => {
      const h = setup();
      const ok = await h.call('OPTIONS', '/api/account', { origin: 'http://localhost:8080' });
      expect(ok.status).toBe(204);
      expect(ok.headers['Access-Control-Allow-Headers']).toBe('Authorization, Content-Type');
      expect(ok.headers['Access-Control-Allow-Methods']).toContain('DELETE');
      expect((await h.call('OPTIONS', '/api/account', { origin: 'https://evil.example' })).status).toBe(403);
      const res = await h.call('GET', '/api/account', { token: h.userToken(1), origin: 'http://localhost:8080' });
      expect(res.headers['Access-Control-Allow-Origin']).toBe('http://localhost:8080');
      expect(res.headers['Cache-Control']).toBe('no-store');
    });
  });
});

describe('AUTH_MODE and account settings', () => {
  const env = () => baseEnv();
  const entra = (): Record<string, string> => ({
    ...env(),
    AUTH_MODE: 'entra',
    ENTRA_ISSUER: 'https://tenant.ciamlogin.com/11111111-1111-4111-8111-111111111111/v2.0',
    ENTRA_AUDIENCE: '22222222-2222-4222-8222-222222222222',
    ENTRA_TENANT_ID: '11111111-1111-4111-8111-111111111111',
  });
  const dev = (): Record<string, string> => ({ ...env(), ...accountsEnv() });

  it('is off by default and defaults the new limits', () => {
    expect(loadConfig(env())).toMatchObject({
      authMode: 'off',
      challengeMinSecondsPerAction: 0.8,
      userEventRatePerMin: 120,
      userReadRatePerMin: 120,
      userAccountWriteRatePerHour: 20,
    });
  });

  it('accepts entra with its required settings and dev for local origins', () => {
    expect(loadConfig(entra()).authMode).toBe('entra');
    expect(loadConfig({ ...entra(), ENTRA_JWKS_URI: 'https://keys.example.com/jwks', USER_TOKEN_SKEW_SEC: '300' }).authMode).toBe('entra');
    expect(loadConfig(dev()).authMode).toBe('dev');
    expect(loadConfig({ ...dev(), ALLOWED_ORIGIN: 'http://localhost:8080, http://127.0.0.1:5500' }).authMode).toBe('dev');
  });

  it('rejects unknown modes and incomplete or inconsistent entra settings', () => {
    expect(() => loadConfig({ ...env(), AUTH_MODE: 'basic' })).toThrow(/AUTH_MODE/);
    for (const missing of ['ENTRA_ISSUER', 'ENTRA_AUDIENCE', 'ENTRA_TENANT_ID']) {
      expect(() => loadConfig({ ...entra(), [missing]: '' }), missing).toThrow(new RegExp(missing));
    }
    expect(() => loadConfig({ ...entra(), ENTRA_ISSUER: 'http://insecure.example.com/v2.0' })).toThrow(/ENTRA_ISSUER/);
    expect(() => loadConfig({ ...entra(), ENTRA_TENANT_ID: 'tenant' })).toThrow(/ENTRA_TENANT_ID/);
    expect(() => loadConfig({ ...entra(), ENTRA_AUDIENCE: '<client-id>' })).toThrow(/ENTRA_AUDIENCE/);
    expect(() => loadConfig({ ...entra(), ENTRA_JWKS_URI: 'http://keys.example.com' })).toThrow(/ENTRA_JWKS_URI/);
    expect(() => loadConfig({ ...entra(), USER_TOKEN_SKEW_SEC: '301' })).toThrow(/USER_TOKEN_SKEW_SEC/);
    expect(() => loadConfig({ ...entra(), DEV_AUTH_PUBLIC_KEY: 'pem' })).toThrow(/DEV_AUTH_PUBLIC_KEY/);
  });

  it('refuses dev mode in anything that looks like production', () => {
    for (const extra of [
      { NODE_ENV: 'production' },
      { WEBSITE_SITE_NAME: 'my-func' },
      { WEBSITE_INSTANCE_ID: 'abc' },
      { ALLOWED_ORIGIN: 'https://pages.example.github.io' },
      { ALLOWED_ORIGIN: 'http://localhost:8080,https://pages.example.github.io' },
      { DEV_AUTH_PUBLIC_KEY: '' },
    ]) {
      expect(() => loadConfig({ ...dev(), ...extra }), JSON.stringify(extra)).toThrow(ConfigError);
    }
  });

  it('validates the speed floor and rate limit settings', () => {
    expect(loadConfig({ ...env(), CHALLENGE_MIN_SECONDS_PER_ACTION: '0' }).challengeMinSecondsPerAction).toBe(0);
    expect(loadConfig({ ...env(), CHALLENGE_MIN_SECONDS_PER_ACTION: '1.5', USER_EVENT_RATE_PER_MIN: '10' })).toMatchObject({ challengeMinSecondsPerAction: 1.5, userEventRatePerMin: 10 });
    expect(() => loadConfig({ ...env(), CHALLENGE_MIN_SECONDS_PER_ACTION: '11' })).toThrow(/CHALLENGE_MIN_SECONDS_PER_ACTION/);
    expect(() => loadConfig({ ...env(), CHALLENGE_MIN_SECONDS_PER_ACTION: 'fast' })).toThrow(/CHALLENGE_MIN_SECONDS_PER_ACTION/);
    for (const name of ['USER_EVENT_RATE_PER_MIN', 'USER_READ_RATE_PER_MIN', 'USER_ACCOUNT_WRITE_RATE_PER_HOUR']) {
      expect(() => loadConfig({ ...env(), [name]: '0' }), name).toThrow(new RegExp(name));
    }
  });

  it('createApp refuses an enabled mode without a verifier', () => {
    expect(() => harness({ env: accountsEnv() })).toThrow(/검증기/);
  });
});
