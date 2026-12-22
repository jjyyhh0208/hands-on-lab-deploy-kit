// AUTH_MODE=dev helpers for the real-handler e2e: a throw-away RSA key pair per run (never written to disk) and hand-signed RS256 user tokens.
// The server is started with the PUBLIC key only (DEV_AUTH_PUBLIC_KEY); nothing here is a real credential.
import { createSign, generateKeyPairSync, randomUUID } from 'node:crypto';

export const DEV = {
  issuer: 'https://login.dev.local/00000000-0000-0000-0000-000000000000/v2.0',
  audience: 'hands-on-lab-dev',
  tenantId: '00000000-0000-0000-0000-000000000000',
};

export function makeDevKeys() {
  const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  return { privateKey, publicPem: publicKey.export({ type: 'spki', format: 'pem' }).toString() };
}

const part = (value) => Buffer.from(typeof value === 'string' ? value : JSON.stringify(value)).toString('base64url');

/**
 * RS256 user token like Entra's v2 access token. `claims` patches the payload (an `undefined` value removes the claim); `header` patches the JOSE header.
 * Without `oid` a fresh user is minted; the oid is returned on the result's `oid` property of mintUser().
 */
export function signUserToken(keys, { oid = randomUUID(), email, ttlSec = 3600, claims = {}, header = {} } = {}) {
  const now = Math.floor(Date.now() / 1000);
  const payload = {
    iss: DEV.issuer,
    aud: DEV.audience,
    tid: DEV.tenantId,
    ver: '2.0',
    oid,
    ...(email === undefined ? {} : { email }),
    iat: now,
    nbf: now,
    exp: now + ttlSec,
    ...claims,
  };
  for (const [name, value] of Object.entries(payload)) if (value === undefined) delete payload[name];
  const head = { alg: 'RS256', typ: 'JWT', kid: 'dev', ...header };
  const signingInput = `${part(head)}.${part(payload)}`;
  const signature = createSign('RSA-SHA256').update(signingInput).sign(keys.privateKey).toString('base64url');
  return `${signingInput}.${signature}`;
}

/** A new learner: { oid, email, token } — the account itself is created by the server on the first call (JIT). */
export function mintUser(keys, { email, ...options } = {}) {
  const oid = options.oid ?? randomUUID();
  const address = email ?? `learner-${oid.slice(0, 8)}@example.com`;
  return { oid, email: address, token: signUserToken(keys, { ...options, oid, email: address }) };
}

/** Server environment for AUTH_MODE=dev. */
export const devAuthEnv = (keys, extra = {}) => ({ AUTH_MODE: 'dev', DEV_AUTH_PUBLIC_KEY: keys.publicPem.replace(/\n/g, '\\n'), ...extra });
