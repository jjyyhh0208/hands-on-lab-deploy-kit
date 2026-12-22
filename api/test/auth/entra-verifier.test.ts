import { createHmac, constants as cryptoConstants, sign } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createEntraVerifier } from '../../src/auth/verifiers';
import type { UserTokenVerifier } from '../../src/auth/index';
import { AUDIENCE, b64u, claims, entraSettings, FakeJwksServer, ISSUER, makeKey, NOW, NOW_SEC, OID, rawToken, rejection, signToken, TENANT } from './support';

const keyA = makeKey('kid-a');
const impostor = makeKey('kid-a');

let jwks: FakeJwksServer;
let verifier: UserTokenVerifier;

beforeAll(async () => {
  jwks = await FakeJwksServer.start([keyA]);
  verifier = createEntraVerifier(entraSettings(), { fetch: jwks.fetch, log: () => undefined });
});
afterAll(() => jwks.close());

const verify = (token: string, nowMs = NOW) => verifier.verify(token, nowMs);
const unauthorized = { status: 401, code: 'unauthorized' };
const expired = { status: 401, code: 'token_expired' };
const forSettings = (patch: Parameters<typeof entraSettings>[0]) => createEntraVerifier(entraSettings(patch), { fetch: jwks.fetch, log: () => undefined });

describe('accepted tokens', () => {
  it('returns the lower-case oid and the email claim', async () => {
    await expect(verify(signToken(claims(), keyA))).resolves.toEqual({ userId: OID, email: 'learner@example.com' });
  });

  it('lower-cases an upper-case oid and never falls back to sub', async () => {
    await expect(verify(signToken(claims({ oid: OID.toUpperCase() }), keyA))).resolves.toMatchObject({ userId: OID });
  });

  it('prefers email over preferred_username and normalises it', async () => {
    const token = signToken(claims({ email: '  Mixed.Case@Example.COM ', preferred_username: 'other@example.com' }), keyA);
    await expect(verify(token)).resolves.toMatchObject({ email: 'mixed.case@example.com' });
  });

  it.each([
    ['email claim missing', { email: undefined }, 'learner@example.com'],
    ['email claim malformed', { email: 'not-an-email' }, 'learner@example.com'],
    ['email claim not a string', { email: 42 }, 'learner@example.com'],
    ['neither claim usable', { email: undefined, preferred_username: 'no-at-sign' }, null],
    ['no email claims at all', { email: undefined, preferred_username: undefined }, null],
    ['two @ signs', { email: 'a@b@c.com', preferred_username: undefined }, null],
    ['control character', { email: 'a\u0001b@example.com', preferred_username: undefined }, null],
    ['longer than 254 characters', { email: `${'a'.repeat(250)}@example.com`, preferred_username: undefined }, null],
  ])('email from verified claims only: %s', async (_name, patch, expected) => {
    await expect(verify(signToken(claims(patch), keyA))).resolves.toMatchObject({ email: expected });
  });

  it('accepts an audience list that contains the API audience, and GUID case differences', async () => {
    await expect(verify(signToken(claims({ aud: ['someone-else', AUDIENCE] }), keyA))).resolves.toMatchObject({ userId: OID });
    await expect(verify(signToken(claims({ aud: AUDIENCE.toUpperCase(), tid: TENANT.toUpperCase() }), keyA))).resolves.toMatchObject({ userId: OID });
    const upperConfig = forSettings({ audiences: [AUDIENCE.toUpperCase()], tenantId: TENANT.toUpperCase() });
    await expect(upperConfig.verify(signToken(claims(), keyA), NOW)).resolves.toMatchObject({ userId: OID });
  });

  it('accepts any of several configured audiences', async () => {
    const multi = forSettings({ audiences: ['first-audience', AUDIENCE] });
    await expect(multi.verify(signToken(claims(), keyA), NOW)).resolves.toMatchObject({ userId: OID });
  });

  it('does not enforce iat, and accepts a token without nbf/ver/scp', async () => {
    const token = signToken(claims({ iat: NOW_SEC + 86400, nbf: undefined, ver: undefined, scp: undefined }), keyA);
    await expect(verify(token)).resolves.toMatchObject({ userId: OID });
  });
});

describe('algorithm whitelist (RS256 only)', () => {
  const header = { typ: 'JWT', kid: 'kid-a' };
  const payload = claims();
  const signingInput = (alg: string) => `${b64u({ alg, ...header })}.${b64u(payload)}`;

  it('rejects alg=none with an empty or bogus signature', async () => {
    await expect(rejection(verify(`${signingInput('none')}.`))).resolves.toMatchObject(unauthorized);
    await expect(rejection(verify(`${signingInput('none')}.AAAA`))).resolves.toMatchObject(unauthorized);
    await expect(rejection(verify(rawToken({ alg: 'None', kid: 'kid-a' }, payload, 'AAAA')))).resolves.toMatchObject(unauthorized);
  });

  it('rejects HS256 signed with the public key as the HMAC secret (algorithm confusion)', async () => {
    for (const secret of [keyA.pem, String(keyA.jwk.n)]) {
      const input = signingInput('HS256');
      const signature = createHmac('sha256', secret).update(input).digest('base64url');
      await expect(rejection(verify(`${input}.${signature}`))).resolves.toMatchObject(unauthorized);
    }
  });

  it('rejects other asymmetric algorithms even with a valid signature from the right key', async () => {
    const rs384 = signingInput('RS384');
    await expect(rejection(verify(`${rs384}.${sign('RSA-SHA384', Buffer.from(rs384), keyA.privateKey).toString('base64url')}`))).resolves.toMatchObject(unauthorized);
    const ps256 = signingInput('PS256');
    const pss = sign('sha256', Buffer.from(ps256), { key: keyA.privateKey, padding: cryptoConstants.RSA_PKCS1_PSS_PADDING }).toString('base64url');
    await expect(rejection(verify(`${ps256}.${pss}`))).resolves.toMatchObject(unauthorized);
  });

  it.each([
    ['lower-case rs256', { alg: 'rs256' }],
    ['missing alg', { alg: undefined }],
    ['alg as an array', { alg: ['RS256'] }],
  ])('rejects %s', async (_name, patch) => {
    await expect(rejection(verify(signToken(claims(), keyA, patch)))).resolves.toMatchObject(unauthorized);
  });

  it.each([['jku', 'https://evil.example/keys'], ['x5u', 'https://evil.example/cert'], ['jwk', { kty: 'RSA' }], ['crit', ['exp']]])(
    'rejects a header that carries %s',
    async (name, value) => {
      await expect(rejection(verify(signToken(claims(), keyA, { [name]: value })))).resolves.toMatchObject(unauthorized);
    },
  );
});

describe('signature and key id', () => {
  it('rejects a tampered payload, a foreign signature and a truncated signature', async () => {
    const token = signToken(claims(), keyA);
    const [h, , s] = token.split('.') as [string, string, string];
    await expect(rejection(verify(`${h}.${b64u(claims({ oid: '00000000-0000-4000-8000-000000000001' }))}.${s}`))).resolves.toMatchObject(unauthorized);
    await expect(rejection(verify(signToken(claims(), impostor)))).resolves.toMatchObject(unauthorized);
    await expect(rejection(verify(`${token.slice(0, -8)}`))).resolves.toMatchObject(unauthorized);
  });

  it.each([
    ['missing kid', { kid: undefined }],
    ['kid not a string', { kid: 7 }],
    ['empty kid', { kid: '' }],
    ['kid that is too long', { kid: 'k'.repeat(257) }],
    ['kid that is not in the key set', { kid: 'kid-unknown' }],
  ])('rejects %s', async (_name, patch) => {
    await expect(rejection(verify(signToken(claims(), keyA, patch)))).resolves.toMatchObject(unauthorized);
  });

  it('checks the signature before the claims (a forged expired token is not "expired")', async () => {
    await expect(rejection(verify(signToken(claims({ exp: NOW_SEC - 7200 }), impostor)))).resolves.toMatchObject(unauthorized);
  });
});

describe('claims', () => {
  it.each([
    ['wrong issuer', { iss: 'https://login.test/other-tenant/v2.0' }],
    ['issuer with a trailing slash', { iss: `${ISSUER}/` }],
    ['issuer in a different case', { iss: ISSUER.toUpperCase() }],
    ['missing issuer', { iss: undefined }],
    ['wrong audience', { aud: 'api://not-us' }],
    ['missing audience', { aud: undefined }],
    ['empty audience list', { aud: [] }],
    ['audience list without ours', { aud: ['a', 'b'] }],
    ['non-string audience', { aud: 5 }],
    ['wrong tenant', { tid: '99999999-2222-4333-8444-555555555555' }],
    ['missing tenant', { tid: undefined }],
    ['non-string tenant', { tid: 1 }],
    ['v1 token', { ver: '1.0' }],
    ['app-only token', { idtyp: 'app' }],
    ['missing oid', { oid: undefined }],
    ['oid that is not a GUID', { oid: 'not-a-guid' }],
    ['oid with trailing characters', { oid: `${OID}x` }],
    ['oid as a number', { oid: 12345 }],
    ['only a sub claim', { oid: undefined, sub: OID }],
    ['non-numeric nbf', { nbf: 'soon' }],
    ['non-numeric exp', { exp: String(NOW_SEC + 60) }],
  ])('rejects %s', async (_name, patch) => {
    await expect(rejection(verify(signToken(claims(patch), keyA)))).resolves.toMatchObject(unauthorized);
  });

  it('enforces ENTRA_REQUIRED_SCOPE against the space-separated scp claim', async () => {
    const strict = forSettings({ requiredScope: 'access_as_user' });
    await expect(strict.verify(signToken(claims({ scp: 'openid access_as_user' }), keyA), NOW)).resolves.toMatchObject({ userId: OID });
    for (const scp of [undefined, 'other_scope', 'access_as_user_extra', 42]) {
      await expect(rejection(strict.verify(signToken(claims({ scp }), keyA), NOW))).resolves.toMatchObject(unauthorized);
    }
  });
});

describe('time (exp / nbf with a 60 s skew)', () => {
  const at = (patch: Record<string, unknown>, nowMs = NOW) => verify(signToken(claims(patch), keyA), nowMs);

  it('answers token_expired once exp + skew has passed, and not before', async () => {
    await expect(at({ exp: NOW_SEC - 59 })).resolves.toMatchObject({ userId: OID });
    await expect(at({ exp: NOW_SEC - 60 + 1 })).resolves.toMatchObject({ userId: OID });
    await expect(rejection(at({ exp: NOW_SEC - 60 }))).resolves.toMatchObject(expired);
    await expect(rejection(at({ exp: NOW_SEC - 3600 }))).resolves.toMatchObject(expired);
  });

  it('uses the nowMs it is given, including fractional seconds', async () => {
    const token = signToken(claims({ exp: NOW_SEC + 10 }), keyA);
    await expect(verify(token, (NOW_SEC + 69) * 1000 + 999)).resolves.toMatchObject({ userId: OID });
    await expect(rejection(verify(token, (NOW_SEC + 70) * 1000))).resolves.toMatchObject(expired);
  });

  it('treats a missing exp as expired', async () => {
    await expect(rejection(at({ exp: undefined }))).resolves.toMatchObject(expired);
  });

  it('rejects a token that is not valid yet beyond the skew', async () => {
    await expect(at({ nbf: NOW_SEC + 60 })).resolves.toMatchObject({ userId: OID });
    await expect(rejection(at({ nbf: NOW_SEC + 61 }))).resolves.toMatchObject(unauthorized);
    await expect(rejection(at({ nbf: NOW_SEC + 3600 }))).resolves.toMatchObject(unauthorized);
  });

  it('honours USER_TOKEN_SKEW_SEC=0', async () => {
    const strict = forSettings({ skewSec: 0 });
    await expect(strict.verify(signToken(claims({ exp: NOW_SEC + 1 }), keyA), NOW)).resolves.toMatchObject({ userId: OID });
    await expect(rejection(strict.verify(signToken(claims({ exp: NOW_SEC }), keyA), NOW))).resolves.toMatchObject(expired);
    await expect(rejection(strict.verify(signToken(claims({ nbf: NOW_SEC + 1 }), keyA), NOW))).resolves.toMatchObject(unauthorized);
  });
});

describe('token shape', () => {
  const good = () => signToken(claims(), keyA);

  it.each([
    ['empty string', () => ''],
    ['one part', () => 'abc'],
    ['two parts (HMAC role token shape)', () => good().split('.').slice(0, 2).join('.')],
    ['four parts', () => `${good()}.extra`],
    ['empty signature', () => `${good().split('.').slice(0, 2).join('.')}.`],
    ['non base64url header', () => `@@@.${good().split('.').slice(1).join('.')}`],
    ['padded base64 signature', () => `${good()}==`],
    ['standard base64 characters', () => `${good().slice(0, -2)}+/`],
    ['surrounding whitespace', () => ` ${good()} `],
    ['header that is not JSON', () => `${b64u('not json')}.${b64u(claims())}.AAAA`],
    ['header that is a JSON array', () => `${b64u([1])}.${b64u(claims())}.AAAA`],
    ['payload that is a JSON array', () => `${b64u({ alg: 'RS256', kid: 'kid-a' })}.${b64u([1])}.AAAA`],
    ['payload that is not JSON', () => `${b64u({ alg: 'RS256', kid: 'kid-a' })}.${b64u('x')}.AAAA`],
    ['over 8192 characters', () => signToken(claims({ padding: 'x'.repeat(9000) }), keyA)],
  ])('rejects %s', async (_name, make) => {
    await expect(rejection(verify(make()))).resolves.toMatchObject(unauthorized);
  });

  it('does not ask the key endpoint about tokens that are malformed before the signature check', async () => {
    const fresh = await FakeJwksServer.start([keyA]);
    try {
      const probe = createEntraVerifier(entraSettings(), { fetch: fresh.fetch, log: () => undefined });
      const tokens = [
        '',
        'a.b',
        `${b64u({ alg: 'none', kid: 'kid-a' })}.${b64u(claims())}.`,
        signToken(claims(), keyA, { alg: 'HS256' }),
        signToken(claims(), keyA, { jku: 'https://evil.example/keys' }),
        `${b64u({ alg: 'RS256', kid: 'kid-a' })}.${b64u([1])}.AAAA`,
      ];
      for (const token of tokens) await rejection(probe.verify(token, NOW));
      expect(fresh.hits.keys).toBe(0);
      await probe.verify(signToken(claims(), keyA), NOW);
      expect(fresh.hits.keys).toBe(1);
    } finally {
      await fresh.close();
    }
  });
});
