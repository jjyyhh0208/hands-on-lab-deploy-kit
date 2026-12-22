import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { JWKS_CACHE_TTL_MS, JWKS_FAILURE_BACKOFF_MS, JWKS_MAX_BYTES, JWKS_NEGATIVE_TTL_MS, JWKS_REFRESH_MIN_INTERVAL_MS, JWKS_STALE_MAX_MS } from '../../src/auth/jwks';
import { createEntraVerifier } from '../../src/auth/verifiers';
import type { UserTokenVerifier } from '../../src/auth/index';
import { AUDIENCE, AUTHORITY_HOST, claims, entraSettings, FakeJwksServer, HOUR, ISSUER, makeKey, MINUTE, NOW, OID, rejection, SECOND, signToken, TENANT, type TestKey } from './support';
import { readEntraSettings } from '../../src/auth/settings';

const keyA = makeKey('kid-a');
const keyB = makeKey('kid-b');
const keyC = makeKey('kid-c');

let server: FakeJwksServer;
let logs: string[];

beforeEach(async () => {
  server = await FakeJwksServer.start([keyA]);
  logs = [];
});
afterEach(() => server.close());

const make = (settings: Parameters<typeof entraSettings>[0] = {}, deps: { timeoutMs?: number; maxBytes?: number } = {}): UserTokenVerifier =>
  createEntraVerifier(entraSettings(settings), { fetch: server.fetch, log: (message) => logs.push(message), ...deps });

/** A token for `key` that is valid at `nowMs` (the clock the test passes to verify). */
const tokenFor = (key: TestKey, nowMs: number) => signToken(claims({}, Math.floor(nowMs / 1000)), key);
const ok = (verifier: UserTokenVerifier, key: TestKey, nowMs: number) => verifier.verify(tokenFor(key, nowMs), nowMs);
const status = async (verifier: UserTokenVerifier, key: TestKey, nowMs: number) => (await rejection(verifier.verify(tokenFor(key, nowMs), nowMs))).status;

describe('key cache', () => {
  it('fetches the key set once and reuses it', async () => {
    const verifier = make();
    for (let i = 0; i < 5; i += 1) await expect(ok(verifier, keyA, NOW + i * SECOND)).resolves.toMatchObject({ userId: OID });
    expect(server.hits.keys).toBe(1);
  });

  it('shares one fetch between concurrent requests on a cold cache', async () => {
    server.delayMs = 60;
    const verifier = make();
    const results = await Promise.all(Array.from({ length: 12 }, () => ok(verifier, keyA, NOW)));
    expect(results.every((r) => r.userId === OID)).toBe(true);
    expect(server.hits.keys).toBe(1);
  });

  it('only makes https requests and never follows redirects', async () => {
    await ok(make(), keyA, NOW);
    expect(server.requested).toHaveLength(1);
    expect(server.requested[0]).toMatchObject({ url: 'https://login.test/keys', redirect: 'error' });
  });

  it('refreshes after the 24 h cache lifetime and drops keys that are no longer published', async () => {
    const verifier = make();
    await ok(verifier, keyA, NOW);
    server.keys = [keyB];
    await expect(ok(verifier, keyA, NOW + JWKS_CACHE_TTL_MS - SECOND)).resolves.toMatchObject({ userId: OID });
    expect(server.hits.keys).toBe(1);
    expect(await status(verifier, keyA, NOW + JWKS_CACHE_TTL_MS)).toBe(401);
    expect(server.hits.keys).toBe(2);
    await expect(ok(verifier, keyB, NOW + JWKS_CACHE_TTL_MS + SECOND)).resolves.toMatchObject({ userId: OID });
  });

  it('ignores weak, non-RSA, non-signing and malformed keys but keeps the good ones', async () => {
    const weak = makeKey('kid-weak', 1024);
    server.body = JSON.stringify({
      keys: [
        { ...weak.jwk },
        { ...keyB.jwk, use: 'enc' },
        { ...keyC.jwk, alg: 'RS512' },
        { kty: 'EC', kid: 'kid-ec', crv: 'P-256', x: 'AA', y: 'AA' },
        { kty: 'RSA', kid: 'kid-broken', n: '!!', e: 'AQAB' },
        null,
        'text',
        keyA.jwk,
      ],
    });
    const verifier = make();
    await expect(ok(verifier, keyA, NOW)).resolves.toMatchObject({ userId: OID });
    for (const key of [weak, keyB, keyC]) expect(await status(verifier, key, NOW + 2 * MINUTE)).toBe(401);
  });
});

describe('unknown kid: refresh limit and negative cache', () => {
  it('picks up a rotated-in key, but at most one refresh per minute', async () => {
    const verifier = make();
    await ok(verifier, keyA, NOW);
    server.keys = [keyA, keyB];

    // The key set was fetched a few seconds ago, so an unknown kid is rejected without another request.
    expect(await status(verifier, keyB, NOW + 10 * SECOND)).toBe(401);
    expect(server.hits.keys).toBe(1);

    await expect(ok(verifier, keyB, NOW + JWKS_REFRESH_MIN_INTERVAL_MS)).resolves.toMatchObject({ userId: OID });
    expect(server.hits.keys).toBe(2);
    await expect(ok(verifier, keyA, NOW + JWKS_REFRESH_MIN_INTERVAL_MS + SECOND)).resolves.toMatchObject({ userId: OID });
    expect(server.hits.keys).toBe(2);
  });

  it('negative-caches a kid that is still missing after a refresh for 5 minutes', async () => {
    const verifier = make();
    await ok(verifier, keyA, NOW);

    const t1 = NOW + 2 * MINUTE;
    expect(await status(verifier, keyC, t1)).toBe(401);
    expect(server.hits.keys).toBe(2);

    // Same kid again — and a refresh would even be due — but the negative cache answers.
    expect(await status(verifier, keyC, t1 + 90 * SECOND)).toBe(401);
    expect(await status(verifier, keyC, t1 + JWKS_NEGATIVE_TTL_MS - SECOND)).toBe(401);
    expect(server.hits.keys).toBe(2);

    server.keys = [keyA, keyC];
    await expect(ok(verifier, keyC, t1 + JWKS_NEGATIVE_TTL_MS)).resolves.toMatchObject({ userId: OID });
    expect(server.hits.keys).toBe(3);
  });

  it('does not let a stream of random kids turn into a stream of requests', async () => {
    const verifier = make();
    await ok(verifier, keyA, NOW);
    for (let i = 0; i < 40; i += 1) {
      const rogue = { ...keyA, kid: `rogue-${i}` };
      expect(await status(verifier, rogue, NOW + 5 * SECOND + i * SECOND)).toBe(401);
    }
    expect(server.hits.keys).toBe(1);
    expect(await status(verifier, { ...keyA, kid: 'rogue-later' }, NOW + 2 * MINUTE)).toBe(401);
    expect(server.hits.keys).toBe(2);
  });
});

describe('endpoint failures → 503 auth_unavailable', () => {
  const failures: [string, (s: FakeJwksServer) => void][] = [
    ['HTTP 500', (s) => void (s.status = 500)],
    ['HTTP 404', (s) => void (s.status = 404)],
    ['connection refused', (s) => void (s.down = true)],
    ['a redirect', (s) => void (s.redirect = true)],
    ['a body that is not JSON', (s) => void (s.body = '<html>nope</html>')],
    ['a JSON body without keys', (s) => void (s.body = '{}')],
    ['an empty key list', (s) => void (s.body = '{"keys":[]}')],
    ['a key list with nothing usable', (s) => void (s.body = JSON.stringify({ keys: [{ kty: 'EC', kid: 'x' }] }))],
    ['an oversized body', (s) => void (s.body = JSON.stringify({ keys: [], padding: 'x'.repeat(JWKS_MAX_BYTES) }))],
  ];

  it.each(failures)('answers 503 with Retry-After when the endpoint returns %s and nothing is cached', async (_name, breakIt) => {
    breakIt(server);
    const verifier = make();
    const failure = await rejection(verifier.verify(tokenFor(keyA, NOW), NOW));
    expect(failure).toMatchObject({ status: 503, code: 'auth_unavailable' });
    expect(failure.headers['Retry-After']).toBe('5');
    expect(logs.length).toBeGreaterThan(0);
    expect(logs.join('\n')).not.toMatch(/eyJ/);
  });

  it('gives up on a slow endpoint after the timeout', async () => {
    server.delayMs = 400;
    const verifier = make({}, { timeoutMs: 80 });
    const started = Date.now();
    await expect(rejection(verifier.verify(tokenFor(keyA, NOW), NOW))).resolves.toMatchObject({ status: 503 });
    expect(Date.now() - started).toBeLessThan(350);
  });

  it('does not hammer a failing endpoint, and recovers when it comes back', async () => {
    server.status = 500;
    const verifier = make();
    expect(await status(verifier, keyA, NOW)).toBe(503);
    expect(server.hits.keys).toBe(1);

    expect(await status(verifier, keyA, NOW + JWKS_FAILURE_BACKOFF_MS - SECOND)).toBe(503);
    expect(server.hits.keys).toBe(1);

    server.status = 200;
    await expect(ok(verifier, keyA, NOW + JWKS_FAILURE_BACKOFF_MS)).resolves.toMatchObject({ userId: OID });
    expect(server.hits.keys).toBe(2);
  });

  it('keeps accepting known keys from a stale cache while the endpoint is down (up to 7 days), but not unknown ones', async () => {
    const verifier = make();
    await ok(verifier, keyA, NOW);
    server.down = true;

    const afterTtl = NOW + JWKS_CACHE_TTL_MS + HOUR;
    await expect(ok(verifier, keyA, afterTtl)).resolves.toMatchObject({ userId: OID });
    expect(await status(verifier, keyB, afterTtl + MINUTE)).toBe(503);

    expect(await status(verifier, keyA, NOW + JWKS_STALE_MAX_MS + SECOND)).toBe(503);
  });

  it('answers 503 (not 401) for an unknown kid when the refresh it triggers fails, and keeps serving known keys', async () => {
    const verifier = make();
    await ok(verifier, keyA, NOW);
    server.status = 500;
    expect(await status(verifier, keyB, NOW + 2 * MINUTE)).toBe(503);
    await expect(ok(verifier, keyA, NOW + 2 * MINUTE + SECOND)).resolves.toMatchObject({ userId: OID });
  });
});

describe('metadata discovery (no explicit JWKS URI)', () => {
  it('reads jwks_uri from <issuer>/.well-known/openid-configuration', async () => {
    const verifier = make({ jwksUri: null });
    await expect(ok(verifier, keyA, NOW)).resolves.toMatchObject({ userId: OID });
    expect(server.requested.map((r) => r.url)).toEqual([`${ISSUER}/.well-known/openid-configuration`, 'https://login.test/keys']);
  });

  it.each([
    ['an issuer that differs from ENTRA_ISSUER', { issuer: 'https://login.test/other/v2.0', jwks_uri: 'https://login.test/keys' }],
    ['a jwks_uri that is not https', { issuer: ISSUER, jwks_uri: 'http://login.test/keys' }],
    ['no jwks_uri', { issuer: ISSUER }],
  ])('is unavailable when the metadata has %s', async (_name, metadata) => {
    server.metadata = metadata;
    expect(await status(make({ jwksUri: null }), keyA, NOW)).toBe(503);
    expect(server.hits.keys).toBe(0);
  });

  it('refuses a non-https explicit JWKS URI', async () => {
    expect(await status(make({ jwksUri: 'http://login.test/keys' }), keyA, NOW)).toBe(503);
    expect(server.requested).toHaveLength(0);
  });
});

describe('CIAM-shaped tenant values', () => {
  it('derives the CIAM key URL from the authority host and requests nothing else', async () => {
    const requested: string[] = [];
    const tenant = TENANT;
    const settings = readEntraSettings({
      AUTH_MODE: 'entra',
      ENTRA_ISSUER: `https://${tenant}.ciamlogin.com/${tenant}/v2.0`,
      ENTRA_AUDIENCE: AUDIENCE,
      ENTRA_TENANT_ID: tenant,
      ENTRA_AUTHORITY_HOST: AUTHORITY_HOST,
    });
    const verifier = createEntraVerifier(settings, {
      fetch: async (url) => {
        requested.push(url);
        return new Response(JSON.stringify({ keys: [keyA.jwk] }), { status: 200 });
      },
      log: () => undefined,
    });
    const token = signToken(
      claims({ iss: settings.issuer, aud: AUDIENCE, tid: tenant, oid: OID }, Math.floor(NOW / 1000)),
      keyA,
    );
    await expect(verifier.verify(token, NOW)).resolves.toMatchObject({ userId: OID });
    expect(requested).toEqual([`https://${AUTHORITY_HOST}/${tenant}/discovery/v2.0/keys`]);
  });
});
