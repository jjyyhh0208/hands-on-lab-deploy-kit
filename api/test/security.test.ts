import { describe, expect, it } from 'vitest';
import { adminKeyFingerprint, issueToken, signToken } from '../src/tokens';
import { ADMIN_KEY, harness, PAGES_ORIGIN, TOKEN_SECRET } from './helpers';

describe('authentication', () => {
  it('rejects missing, malformed and tampered tokens with 401 unauthorized', async () => {
    const h = harness();
    const admin = await h.adminToken();
    const [body, sig] = admin.split('.') as [string, string];
    const forgedBody = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(body, 'base64url').toString()), role: 'admin', exp: 9_999_999_999 })).toString('base64url');

    for (const token of [null, 'garbage', `${body}.`, `${body}.${sig.slice(0, -2)}AA`, `${forgedBody}.${sig}`, `${body}.${sig}.extra`]) {
      const res = await h.call('GET', '/api/admin/classes', { token });
      expect(res.status, String(token)).toBe(401);
      expect(res.body.code).toBe('unauthorized');
    }
    const wrongScheme = await h.call('GET', '/api/admin/classes', { headers: { authorization: `Basic ${admin}` } });
    expect(wrongScheme.status).toBe(401);
  });

  it('rejects tokens signed with another secret', async () => {
    const h = harness();
    const forged = issueToken({ role: 'admin', sub: 'admin', kf: adminKeyFingerprint(TOKEN_SECRET, ADMIN_KEY) }, 3600_000, 'another-secret-that-is-long-enough-123456', h.clock.now);
    expect((await h.call('GET', '/api/admin/classes', { token: forged.token })).status).toBe(401);
  });

  it('admin sessions last 8h, then token_expired', async () => {
    const h = harness();
    const login = await h.call('POST', '/api/admin/login', { body: { key: ADMIN_KEY } });
    expect(Date.parse(login.body.expiresAt) - h.clock.now).toBe(8 * 3600 * 1000);
    h.clock.advance(8 * 3600 * 1000 - 1000);
    expect((await h.call('GET', '/api/admin/classes', { token: login.body.token })).status).toBe(200);
    h.clock.advance(2000);
    const expired = await h.call('GET', '/api/admin/classes', { token: login.body.token });
    expect(expired.status).toBe(401);
    expect(expired.body.code).toBe('token_expired');
  });

  it('student tokens last 7 days, then token_expired', async () => {
    const h = harness();
    const admin = await h.adminToken();
    const cls = await h.createClass(admin, { open: true });
    const { token } = await h.join(cls.id, '민지');
    h.clock.advance(6 * 24 * 3600 * 1000);
    expect((await h.call('GET', '/api/me', { token })).status).toBe(200);
    h.clock.advance(2 * 24 * 3600 * 1000);
    expect((await h.call('GET', '/api/me', { token })).body.code).toBe('token_expired');
  });

  it('role mismatch → 403 forbidden in both directions', async () => {
    const h = harness();
    const admin = await h.adminToken();
    const cls = await h.createClass(admin, { open: true });
    const { token: student } = await h.join(cls.id, '민지');
    expect((await h.call('GET', '/api/me', { token: admin })).body).toMatchObject({ code: 'forbidden' });
    expect((await h.call('POST', '/api/me/progress', { token: admin, body: {} })).status).toBe(403);
    const asAdmin = await h.call('GET', '/api/admin/classes', { token: student });
    expect(asAdmin.status).toBe(403);
    expect(asAdmin.body.code).toBe('forbidden');
  });

  it('authenticates before validating the body', async () => {
    const h = harness();
    expect((await h.call('POST', '/api/me/progress', { body: 'not json' })).status).toBe(401);
    expect((await h.call('POST', '/api/admin/classes', { body: '{' })).status).toBe(401);
  });

  it('rotating LAB_ADMIN_KEY revokes existing admin sessions but not student tokens', async () => {
    const h = harness();
    const oldAdmin = await h.adminToken();
    const cls = await h.createClass(oldAdmin, { open: true });
    const { token: student } = await h.join(cls.id, '민지');

    const rotated = harness({ store: h.store, env: { LAB_ADMIN_KEY: 'a-brand-new-admin-key-777' } });
    rotated.clock.now = h.clock.now;
    expect((await rotated.call('GET', '/api/admin/classes', { token: oldAdmin })).body.code).toBe('unauthorized');
    expect((await rotated.call('GET', '/api/me', { token: student })).status).toBe(200);
    const login = await rotated.call('POST', '/api/admin/login', { body: { key: 'a-brand-new-admin-key-777' } });
    expect(login.status).toBe(200);
  });

  it('a validly signed student token for a vanished class or participant is 401', async () => {
    const h = harness();
    const ghost = issueToken({ role: 'student', sub: 'p_ghost0000', cid: 'c_ghost0000' }, 3600_000, TOKEN_SECRET, h.clock.now);
    const res = await h.call('GET', '/api/me', { token: ghost.token });
    expect(res.status).toBe(401);
    const malformed = signToken({ role: 'student', sub: 'p_x', iat: 1, exp: 9_999_999_999 }, TOKEN_SECRET);
    expect((await h.call('GET', '/api/me', { token: malformed })).status).toBe(401);
  });
});

describe('admin login rate limiting', () => {
  const wrong = (h: ReturnType<typeof harness>, ip = '198.51.100.1') => h.call('POST', '/api/admin/login', { body: { key: 'wrong-key' }, ip });

  it('allows 5 failures per minute per IP, then 429 with retryAfterSec', async () => {
    const h = harness();
    for (let i = 0; i < 5; i++) expect((await wrong(h)).status).toBe(401);
    const limited = await wrong(h);
    expect(limited.status).toBe(429);
    expect(limited.body.code).toBe('rate_limited');
    expect(limited.body.retryAfterSec).toBeGreaterThan(0);
    expect(limited.body.retryAfterSec).toBeLessThanOrEqual(60);
    expect(limited.headers['Retry-After']).toBe(String(limited.body.retryAfterSec));

    const correctWhileLocked = await h.call('POST', '/api/admin/login', { body: { key: ADMIN_KEY }, ip: '198.51.100.1' });
    expect(correctWhileLocked.status).toBe(429);
  });

  it('other IPs are unaffected and the lock lifts after the window', async () => {
    const h = harness();
    for (let i = 0; i < 6; i++) await wrong(h);
    expect((await wrong(h, '198.51.100.2')).status).toBe(401);
    h.clock.advance(61_000);
    expect((await h.call('POST', '/api/admin/login', { body: { key: ADMIN_KEY }, ip: '198.51.100.1' })).status).toBe(200);
  });

  it('a successful login clears the failure counter', async () => {
    const h = harness();
    for (let i = 0; i < 4; i++) await wrong(h);
    expect((await h.call('POST', '/api/admin/login', { body: { key: ADMIN_KEY }, ip: '198.51.100.1' })).status).toBe(200);
    for (let i = 0; i < 5; i++) expect((await wrong(h)).status).toBe(401);
  });

  it('parallel guesses cannot slip past the limit', async () => {
    const h = harness({ jitterMs: 3 });
    const results = await Promise.all(Array.from({ length: 12 }, () => wrong(h)));
    expect(results.filter((r) => r.status === 401)).toHaveLength(5);
    expect(results.filter((r) => r.status === 429)).toHaveLength(7);
  });

  it('validates the key field', async () => {
    const h = harness();
    expect((await h.call('POST', '/api/admin/login', { body: {} })).status).toBe(400);
    expect((await h.call('POST', '/api/admin/login', { body: { key: 123 } })).status).toBe(400);
    expect((await h.call('POST', '/api/admin/login', { body: { key: 'x'.repeat(300) } })).status).toBe(400);
  });
});

describe('admin login with a short (8 character) key', () => {
  const SHORT_KEY = 'shortk8y';
  const shortHarness = () => harness({ env: { LAB_ADMIN_KEY: SHORT_KEY, LAB_ADMIN_KEY_MIN_LENGTH: '8' } });
  const guess = (h: ReturnType<typeof harness>, key: string, ip = '198.51.100.1') => h.call('POST', '/api/admin/login', { body: { key }, ip });

  it('the short key logs in and admin endpoints accept the resulting session', async () => {
    const h = shortHarness();
    const login = await guess(h, SHORT_KEY);
    expect(login.status).toBe(200);
    expect((await h.call('GET', '/api/admin/classes', { token: login.body.token })).status).toBe(200);
    expect((await guess(h, 'shortk8')).body.code).toBe('invalid_key');
    expect((await guess(h, 'SHORTK8Y')).body.code).toBe('invalid_key');
    expect((await guess(h, 'shortk8y ')).body.code).toBe('invalid_key');
  });

  it('keeps the per-IP lock: 5 failures per minute, then 429 even for the correct key', async () => {
    const h = shortHarness();
    for (let i = 0; i < 5; i++) expect((await guess(h, `guess-${i}`)).status).toBe(401);
    const limited = await guess(h, 'guess-6');
    expect(limited.status).toBe(429);
    expect(limited.body.code).toBe('rate_limited');
    expect(limited.body.retryAfterSec).toBeGreaterThan(0);
    expect((await guess(h, SHORT_KEY)).status).toBe(429);

    expect((await guess(h, SHORT_KEY, '198.51.100.2')).status).toBe(200);
    h.clock.advance(61_000);
    expect((await guess(h, SHORT_KEY)).status).toBe(200);
  });

  it('a burst of parallel guesses is capped at 5 attempts', async () => {
    const h = harness({ jitterMs: 3, env: { LAB_ADMIN_KEY: SHORT_KEY, LAB_ADMIN_KEY_MIN_LENGTH: '8' } });
    const guesses = ['shortk8', 'shortk8z', 'shortk88', 'shortkey', 'abcdefgh', 'password', 'hunter22', 'qwerty12', '12345678', 'letmein1'];
    const results = await Promise.all(guesses.map((key) => guess(h, key)));
    expect(results.filter((r) => r.status === 401)).toHaveLength(5);
    expect(results.filter((r) => r.status === 429)).toHaveLength(5);
  });

  it('startup refuses the same key when the minimum is not lowered', () => {
    expect(() => harness({ env: { LAB_ADMIN_KEY: SHORT_KEY } })).toThrow(/LAB_ADMIN_KEY: 12자/);
  });
});

describe('secrets stay secret', () => {
  it('never appear in responses, errors, health, or logs', async () => {
    const h = harness();
    const admin = await h.adminToken();
    const cls = await h.createClass(admin, { open: true });
    const { token } = await h.join(cls.id, '민지');
    const responses = [
      await h.call('GET', '/api/health'),
      await h.call('POST', '/api/admin/login', { body: { key: 'wrong' } }),
      await h.call('GET', '/api/me', { token }),
      await h.call('GET', '/api/admin/classes', { token: admin }),
      await h.call('GET', '/api/nope'),
      await h.call('POST', '/api/me/progress', { token, body: '{bad' }),
    ];
    const dump = JSON.stringify(responses) + h.logs.join('\n');
    expect(dump).not.toContain(ADMIN_KEY);
    expect(dump).not.toContain(TOKEN_SECRET);
  });

  it('unexpected failures return a generic 500 and log without leaking details', async () => {
    const h = harness();
    const admin = await h.adminToken();
    h.store.listClasses = async () => {
      throw new Error(`boom with AccountKey=${TOKEN_SECRET}`);
    };
    const res = await h.call('GET', '/api/admin/classes', { token: admin });
    expect(res.status).toBe(500);
    expect(res.body).toEqual({ error: expect.any(String), code: 'server_error' });
    expect(res.text).not.toContain('boom');
  });
});

describe('CORS', () => {
  it('echoes only configured origins', async () => {
    const h = harness({ env: { ALLOWED_ORIGIN: `${PAGES_ORIGIN}, https://second.example.com/` } });
    const ok = await h.call('GET', '/api/classes/open', { origin: PAGES_ORIGIN });
    expect(ok.headers['Access-Control-Allow-Origin']).toBe(PAGES_ORIGIN);
    expect(ok.headers.Vary).toBe('Origin');
    const second = await h.call('GET', '/api/classes/open', { origin: 'https://second.example.com' });
    expect(second.headers['Access-Control-Allow-Origin']).toBe('https://second.example.com');
    const evil = await h.call('GET', '/api/classes/open', { origin: 'https://evil.example.com' });
    expect(evil.headers['Access-Control-Allow-Origin']).toBeUndefined();
    const lookalike = await h.call('GET', '/api/classes/open', { origin: `${PAGES_ORIGIN}.evil.com` });
    expect(lookalike.headers['Access-Control-Allow-Origin']).toBeUndefined();
    const none = await h.call('GET', '/api/classes/open');
    expect(none.status).toBe(200);
    expect(none.headers['Access-Control-Allow-Origin']).toBeUndefined();
  });

  it('answers preflight for allowed origins only', async () => {
    const h = harness();
    const pre = await h.call('OPTIONS', '/api/admin/classes', {
      origin: PAGES_ORIGIN,
      headers: { 'access-control-request-method': 'PATCH', 'access-control-request-headers': 'authorization,content-type' },
    });
    expect(pre.status).toBe(204);
    expect(pre.headers).toMatchObject({
      'Access-Control-Allow-Origin': PAGES_ORIGIN,
      'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE, OPTIONS',
      'Access-Control-Allow-Headers': 'Authorization, Content-Type',
    });
    expect(pre.headers['Access-Control-Allow-Credentials']).toBeUndefined();
    const denied = await h.call('OPTIONS', '/api/admin/classes', { origin: 'https://evil.example.com' });
    expect(denied.status).toBe(403);
    expect(denied.headers['Access-Control-Allow-Origin']).toBeUndefined();
  });

  it('error responses also carry CORS headers so the browser can read them', async () => {
    const h = harness();
    const res = await h.call('GET', '/api/admin/classes', { origin: PAGES_ORIGIN });
    expect(res.status).toBe(401);
    expect(res.headers['Access-Control-Allow-Origin']).toBe(PAGES_ORIGIN);
  });

  it('http://localhost:8080 is allowed only with ALLOW_LOCALHOST=true', async () => {
    const without = harness();
    expect((await without.call('GET', '/api/classes/open', { origin: 'http://localhost:8080' })).headers['Access-Control-Allow-Origin']).toBeUndefined();
    const withLocal = harness({ env: { ALLOW_LOCALHOST: 'true' } });
    expect((await withLocal.call('GET', '/api/classes/open', { origin: 'http://localhost:8080' })).headers['Access-Control-Allow-Origin']).toBe('http://localhost:8080');
    expect((await withLocal.call('GET', '/api/classes/open', { origin: 'http://localhost:9999' })).headers['Access-Control-Allow-Origin']).toBeUndefined();
  });
});

describe('request hygiene', () => {
  it('rejects oversized bodies (413), bad JSON, non-object JSON and wrong content types', async () => {
    const h = harness({ env: { MAX_BODY_BYTES: '512' } });
    const big = await h.call('POST', '/api/admin/login', { body: { key: 'x'.repeat(600) } });
    expect(big.status).toBe(413);
    expect(big.body.code).toBe('bad_request');
    const declared = await h.call('POST', '/api/admin/login', { body: { key: 'a' }, headers: { 'content-length': '99999' } });
    expect(declared.status).toBe(413);
    expect((await h.call('POST', '/api/admin/login', { body: '{oops' })).status).toBe(400);
    expect((await h.call('POST', '/api/admin/login', { body: '[1,2]' })).status).toBe(400);
    expect((await h.call('POST', '/api/admin/login', { body: 'null' })).status).toBe(400);
    expect((await h.call('POST', '/api/admin/login')).status).toBe(400);
    const text = await h.call('POST', '/api/admin/login', { body: '{"key":"x"}', headers: { 'content-type': 'text/plain' } });
    expect(text.status).toBe(415);
    const truncated = await h.app.handle({ method: 'POST', path: '/api/admin/login', query: {}, headers: { 'content-type': 'application/json' }, body: null, bodyTooLarge: true, ip: '203.0.113.7' });
    expect(truncated.status).toBe(413);
  });

  it('unknown paths are 404 and wrong methods are 405, always in the error shape', async () => {
    const h = harness();
    const missing = await h.call('GET', '/api/does-not-exist');
    expect(missing.status).toBe(404);
    expect(missing.body).toMatchObject({ code: 'not_found', error: expect.any(String) });
    const method = await h.call('PUT', '/api/classes/open');
    expect(method.status).toBe(405);
    expect(method.headers.Allow).toContain('GET');
    expect((await h.call('GET', '/api/me/')).status).toBe(401);
  });

  it('malformed ids are 404 (after authentication)', async () => {
    const h = harness();
    const admin = await h.adminToken();
    expect((await h.call('GET', '/api/admin/classes/..%2F..%2Fsecret', { token: admin })).status).toBe(404);
    expect((await h.call('GET', '/api/admin/classes/%E0%A4%A', { token: admin })).status).toBe(404);
    expect((await h.call('POST', '/api/classes/not-an-id/join', { body: { nickname: 'a' } })).status).toBe(404);
    expect((await h.call('GET', '/api/admin/classes/c_unknown00', { token: admin })).status).toBe(404);
  });

  it('health is public, cheap and secret-free', async () => {
    const h = harness();
    const res = await h.call('GET', '/api/health');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: 'ok', checks: { storage: 'ok', labs: 'ok' } });
    h.store.ping = async () => {
      throw new Error('storage down');
    };
    const down = await h.call('GET', '/api/health');
    expect(down.status).toBe(503);
    expect(down.body).toMatchObject({ code: 'server_error', status: 'degraded', checks: { storage: 'error' } });
    expect(down.text).not.toContain('storage down');
  });
});
