import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../src/app';
import { createUserTokenVerifier } from '../../src/auth/index';
import { ConfigError, loadConfig } from '../../src/config';
import { MemoryStore } from '../../src/store/memory';
import { accountsCatalog, baseEnv } from '../helpers';
import { AUDIENCE, claims, FakeJwksServer, ISSUER, JWKS_URL, makeKey, NOW, NOW_SEC, OID, rejection, signToken, TENANT } from './support';

const devKey = makeKey('dev-key');
const otherKey = makeKey('other-key');
const weakKey = makeKey('weak', 1024);

const DEV_ISSUER = 'https://login.dev.local/00000000-0000-0000-0000-000000000000/v2.0';
const DEV_TENANT = '00000000-0000-0000-0000-000000000000';
const DEV_AUDIENCE = 'hands-on-lab-dev';

const devEnv = (patch: Record<string, string | undefined> = {}) => ({ AUTH_MODE: 'dev', DEV_AUTH_PUBLIC_KEY: devKey.pem, ALLOWED_ORIGIN: 'http://localhost:8080', ...patch });
const entraEnv = (patch: Record<string, string | undefined> = {}) => ({
  AUTH_MODE: 'entra',
  ENTRA_ISSUER: ISSUER,
  ENTRA_AUDIENCE: AUDIENCE,
  ENTRA_TENANT_ID: TENANT,
  ENTRA_JWKS_URI: JWKS_URL,
  ALLOWED_ORIGIN: 'https://pages.example.github.io',
  ...patch,
});
const devClaims = (patch: Record<string, unknown> = {}) => claims({ iss: DEV_ISSUER, aud: DEV_AUDIENCE, tid: DEV_TENANT, ...patch });

function problemsOf(build: () => unknown): string[] {
  try {
    build();
  } catch (error) {
    if (error instanceof ConfigError) return error.problems;
    throw error;
  }
  return [];
}

describe('createUserTokenVerifier — mode selection', () => {
  it('returns null while AUTH_MODE is unset or blank (accounts stay disabled)', () => {
    expect(createUserTokenVerifier({})).toBeNull();
    expect(createUserTokenVerifier({ AUTH_MODE: '' })).toBeNull();
    expect(createUserTokenVerifier({ AUTH_MODE: '   ' })).toBeNull();
  });

  it('refuses any other mode value', () => {
    for (const mode of ['off', 'prod', 'mock', 'none']) expect(problemsOf(() => createUserTokenVerifier({ AUTH_MODE: mode }))).toEqual([expect.stringContaining('AUTH_MODE')]);
  });

  it('is case-insensitive about the mode name', () => {
    expect(createUserTokenVerifier(entraEnv({ AUTH_MODE: ' Entra ' }))).not.toBeNull();
    expect(createUserTokenVerifier(devEnv({ AUTH_MODE: 'DEV' }))).not.toBeNull();
  });
});

describe('AUTH_MODE=entra settings', () => {
  it('builds a verifier from the documented settings', () => {
    expect(createUserTokenVerifier(entraEnv())).not.toBeNull();
    expect(createUserTokenVerifier(entraEnv({ ENTRA_JWKS_URI: undefined, ENTRA_TENANT_SUBDOMAIN: 'example-tenant', ENTRA_REQUIRED_SCOPE: 'access_as_user', USER_TOKEN_SKEW_SEC: '300' }))).not.toBeNull();
  });

  it('lists every missing or malformed setting', () => {
    const problems = problemsOf(() => createUserTokenVerifier({ AUTH_MODE: 'entra' })).join('\n');
    for (const name of ['ENTRA_ISSUER', 'ENTRA_AUDIENCE', 'ENTRA_TENANT_ID']) expect(problems).toContain(name);
  });

  it.each([
    ['ENTRA_ISSUER', 'http://login.test/x/v2.0'],
    ['ENTRA_ISSUER', '<issuer>'],
    ['ENTRA_AUDIENCE', '<api-client-id>'],
    ['ENTRA_TENANT_ID', 'not-a-guid'],
    ['ENTRA_JWKS_URI', 'http://login.test/keys'],
    ['ENTRA_REQUIRED_SCOPE', 'two words'],
    ['ENTRA_AUTHORITY_HOST', 'bad host!'],
    ['USER_TOKEN_SKEW_SEC', '301'],
    ['USER_TOKEN_SKEW_SEC', '-1'],
    ['USER_TOKEN_SKEW_SEC', 'abc'],
  ])('rejects %s=%s', (name, value) => {
    const env = entraEnv({ [name]: value, ...(name === 'ENTRA_AUTHORITY_HOST' ? { ENTRA_JWKS_URI: undefined } : {}) });
    expect(problemsOf(() => createUserTokenVerifier(env)).join('\n')).toContain(name);
  });

  it('refuses to start with a dev test key configured (no stale test key can ever be trusted)', () => {
    expect(problemsOf(() => createUserTokenVerifier(entraEnv({ DEV_AUTH_PUBLIC_KEY: devKey.pem }))).join('\n')).toContain('DEV_AUTH_PUBLIC_KEY');
  });

  it('does not accept a dev-signed token', async () => {
    const jwks = await FakeJwksServer.start([otherKey]);
    vi.stubGlobal('fetch', (url: string, init: never) => jwks.fetch(url, init));
    try {
      const verifier = createUserTokenVerifier(entraEnv())!;
      const token = signToken(claims({}, NOW_SEC), devKey);
      await expect(rejection(verifier.verify(token, NOW))).resolves.toMatchObject({ status: 401, code: 'unauthorized' });
      await expect(verifier.verify(signToken(claims({}, NOW_SEC), otherKey), NOW)).resolves.toMatchObject({ userId: OID });
    } finally {
      vi.unstubAllGlobals();
      await jwks.close();
    }
  });
});

describe('AUTH_MODE=dev', () => {
  const verify = (token: string, env = devEnv(), nowMs = NOW) => createUserTokenVerifier(env)!.verify(token, nowMs);

  it('accepts a token signed with the configured key, using the dev defaults for iss/aud/tid', async () => {
    await expect(verify(signToken(devClaims(), devKey))).resolves.toEqual({ userId: OID, email: 'learner@example.com' });
  });

  it('ignores kid (a local test key has no key set)', async () => {
    await expect(verify(signToken(devClaims(), devKey, { kid: 'whatever' }))).resolves.toMatchObject({ userId: OID });
    await expect(verify(signToken(devClaims(), devKey, { kid: undefined }))).resolves.toMatchObject({ userId: OID });
  });

  it('applies the same claim rules as entra', async () => {
    const unauthorized = { status: 401, code: 'unauthorized' };
    await expect(rejection(verify(signToken(devClaims(), otherKey)))).resolves.toMatchObject(unauthorized);
    await expect(rejection(verify(signToken(devClaims({ aud: AUDIENCE }), devKey)))).resolves.toMatchObject(unauthorized);
    await expect(rejection(verify(signToken(devClaims({ iss: ISSUER }), devKey)))).resolves.toMatchObject(unauthorized);
    await expect(rejection(verify(signToken(devClaims({ tid: TENANT }), devKey)))).resolves.toMatchObject(unauthorized);
    await expect(rejection(verify(signToken(devClaims({ oid: undefined }), devKey)))).resolves.toMatchObject(unauthorized);
    await expect(rejection(verify(signToken(devClaims({ exp: NOW_SEC - 3600 }), devKey)))).resolves.toMatchObject({ status: 401, code: 'token_expired' });
    await expect(rejection(verify(signToken(devClaims(), devKey, { alg: 'HS256' })))).resolves.toMatchObject(unauthorized);
  });

  it('uses ENTRA_ISSUER / ENTRA_AUDIENCE / ENTRA_TENANT_ID when they are set', async () => {
    const env = devEnv({ ENTRA_ISSUER: ISSUER, ENTRA_AUDIENCE: AUDIENCE, ENTRA_TENANT_ID: TENANT });
    await expect(verify(signToken(claims(), devKey), env)).resolves.toMatchObject({ userId: OID });
    await expect(rejection(verify(signToken(devClaims(), devKey), env))).resolves.toMatchObject({ status: 401 });
  });

  it('accepts a PEM written on one line with \\n escapes', async () => {
    const env = devEnv({ DEV_AUTH_PUBLIC_KEY: devKey.pem.trim().replace(/\n/g, '\\n') });
    await expect(verify(signToken(devClaims(), devKey), env)).resolves.toMatchObject({ userId: OID });
  });

  describe('refuses to start in anything that looks like production', () => {
    it.each([
      ['NODE_ENV=production', { NODE_ENV: 'production' }],
      ['NODE_ENV=Production', { NODE_ENV: ' Production ' }],
      ['Azure Functions site name', { WEBSITE_SITE_NAME: 'hands-on-lab-api' }],
      ['Azure instance id', { WEBSITE_INSTANCE_ID: 'abc' }],
      ['an https GitHub Pages origin', { ALLOWED_ORIGIN: 'https://user.github.io' }],
      ['a mix of localhost and a real origin', { ALLOWED_ORIGIN: 'http://localhost:8080,https://user.github.io' }],
      ['an origin that does not parse', { ALLOWED_ORIGIN: 'not a url' }],
    ])('%s', (_name, patch) => {
      expect(problemsOf(() => createUserTokenVerifier(devEnv(patch))).join('\n')).toContain('AUTH_MODE=dev');
    });

    it('allows local origins and development settings', () => {
      expect(createUserTokenVerifier(devEnv({ ALLOWED_ORIGIN: 'http://localhost:8080,http://127.0.0.1:5500', NODE_ENV: 'development' }))).not.toBeNull();
      expect(createUserTokenVerifier(devEnv({ ALLOWED_ORIGIN: undefined }))).not.toBeNull();
    });
  });

  it.each([
    ['no key', { DEV_AUTH_PUBLIC_KEY: undefined }],
    ['text that is not a key', { DEV_AUTH_PUBLIC_KEY: 'test-only-key' }],
    ['a key that is not valid PEM', { DEV_AUTH_PUBLIC_KEY: '-----BEGIN PUBLIC KEY-----\nAAAA\n-----END PUBLIC KEY-----' }],
    ['a 1024-bit key', { DEV_AUTH_PUBLIC_KEY: weakKey.pem }],
  ])('refuses %s', (_name, patch) => {
    expect(problemsOf(() => createUserTokenVerifier(devEnv(patch))).join('\n')).toContain('DEV_AUTH_PUBLIC_KEY');
  });

  it('refuses a private key, so one can never be parked in an environment variable by accident', () => {
    const privatePem = devKey.privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
    expect(problemsOf(() => createUserTokenVerifier(devEnv({ DEV_AUTH_PUBLIC_KEY: privatePem }))).join('\n')).toContain('DEV_AUTH_PUBLIC_KEY');
  });
});

describe('agreement with src/config.ts (loadConfig)', () => {
  const configEnv = (patch: Record<string, string | undefined>) => ({ ...baseEnv(), ...patch });
  const both = (patch: Record<string, string | undefined>) => ({
    config: problemsOf(() => loadConfig(configEnv(patch))).length > 0,
    verifier: problemsOf(() => createUserTokenVerifier(configEnv(patch))).length > 0,
  });

  it.each([
    ['dev with NODE_ENV=production', devEnv({ NODE_ENV: 'production' })],
    ['dev on Azure', devEnv({ WEBSITE_SITE_NAME: 'x' })],
    ['dev with a public origin', devEnv({ ALLOWED_ORIGIN: 'https://pages.example.github.io' })],
    ['dev without a key', devEnv({ DEV_AUTH_PUBLIC_KEY: undefined })],
    ['entra with a dev key', entraEnv({ DEV_AUTH_PUBLIC_KEY: devKey.pem })],
    ['entra without an issuer', entraEnv({ ENTRA_ISSUER: undefined })],
    ['entra without an audience', entraEnv({ ENTRA_AUDIENCE: undefined })],
    ['entra with a bad tenant id', entraEnv({ ENTRA_TENANT_ID: 'x' })],
    ['entra with an http JWKS URI', entraEnv({ ENTRA_JWKS_URI: 'http://login.test/keys' })],
    ['a skew above the limit', entraEnv({ USER_TOKEN_SKEW_SEC: '301' })],
    ['an unknown mode', { AUTH_MODE: 'bogus' }],
  ])('both refuse: %s', (_name, patch) => {
    expect(both(patch)).toEqual({ config: true, verifier: true });
  });

  it.each([
    ['entra', entraEnv()],
    ['dev', devEnv()],
    ['off', {}],
  ])('both accept: %s', (_name, patch) => {
    expect(both(patch)).toEqual({ config: false, verifier: false });
  });
});

describe('through the HTTP app (AUTH_MODE=dev)', () => {
  let app: ReturnType<typeof createApp>;
  let clockMs = NOW;

  beforeAll(() => {
    const env = { ...baseEnv(), ...devEnv() };
    app = createApp({ config: loadConfig(env), store: new MemoryStore({ jitterMs: 0 }), catalog: accountsCatalog, userVerifier: createUserTokenVerifier(env), now: () => clockMs });
  });
  afterAll(() => {
    clockMs = NOW;
  });

  const get = async (token: string | null) => {
    const res = await app.handle({ method: 'GET', path: '/api/account', query: {}, headers: token ? { authorization: `Bearer ${token}` } : {}, body: null, ip: '203.0.113.9' });
    return { status: res.status, body: res.body ? JSON.parse(res.body) : null };
  };

  it('creates the account for a valid dev token and rejects the rest', async () => {
    const ok = await get(signToken(devClaims(), devKey));
    expect(ok.status).toBe(200);
    expect(ok.body).toMatchObject({ user: { id: OID, email: 'learner@example.com' } });

    expect((await get(signToken(devClaims({ exp: NOW_SEC - 3600 }), devKey))).body).toMatchObject({ code: 'token_expired' });
    expect(await get(signToken(devClaims(), otherKey))).toMatchObject({ status: 401, body: { code: 'unauthorized' } });
    expect(await get('a.b.c')).toMatchObject({ status: 401 });
    expect(await get(null)).toMatchObject({ status: 401 });
  });

  it('treats a valid user token on an admin route as a role mismatch (403)', async () => {
    const res = await app.handle({ method: 'GET', path: '/api/admin/classes', query: {}, headers: { authorization: `Bearer ${signToken(devClaims(), devKey)}` }, body: null, ip: '203.0.113.9' });
    expect(res.status).toBe(403);
  });
});

describe('through the HTTP app (AUTH_MODE=entra, key endpoint down)', () => {
  it('answers 503 auth_unavailable with Retry-After', async () => {
    const jwks = await FakeJwksServer.start([otherKey]);
    jwks.down = true;
    vi.stubGlobal('fetch', (url: string, init: never) => jwks.fetch(url, init));
    try {
      const env = { ...baseEnv(), ...entraEnv() };
      const app = createApp({ config: loadConfig(env), store: new MemoryStore({ jitterMs: 0 }), catalog: accountsCatalog, userVerifier: createUserTokenVerifier(env), now: () => NOW });
      const res = await app.handle({ method: 'GET', path: '/api/account', query: {}, headers: { authorization: `Bearer ${signToken(claims({}, NOW_SEC), otherKey)}` }, body: null, ip: '203.0.113.9' });
      expect(res.status).toBe(503);
      expect(JSON.parse(res.body ?? '{}')).toMatchObject({ code: 'auth_unavailable' });
      expect(res.headers['Retry-After']).toBe('5');
    } finally {
      vi.unstubAllGlobals();
      await jwks.close();
    }
  });
});
