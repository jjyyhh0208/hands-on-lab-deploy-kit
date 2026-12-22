// Test helpers for the auth verifiers: throw-away RSA keys, hand-signed JWTs and a fake JWKS endpoint.
// Nothing here is a real credential; every key pair is generated when the test file loads and never written to disk.
import { generateKeyPairSync, sign, type KeyObject } from 'node:crypto';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { EntraSettings } from '../../src/auth/settings';

export const TENANT = '11111111-2222-4333-8444-555555555555';
export const AUTHORITY_HOST = 'example-tenant.ciamlogin.com';
export const ISSUER = `https://login.test/${TENANT}/v2.0`;
export const AUDIENCE = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
export const OID = 'f0e1d2c3-b4a5-4687-9899-aabbccddeeff';
export const JWKS_URL = 'https://login.test/keys';
export const NOW = Date.parse('2026-11-25T05:00:00.000Z');
export const NOW_SEC = Math.floor(NOW / 1000);

export const SECOND = 1000;
export const MINUTE = 60 * SECOND;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;

export interface TestKey {
  kid: string;
  privateKey: KeyObject;
  publicKey: KeyObject;
  /** Public JWK as the JWKS endpoint would publish it. */
  jwk: Record<string, unknown>;
  /** SPKI PEM, as AUTH_MODE=dev expects in DEV_AUTH_PUBLIC_KEY. */
  pem: string;
}

export function makeKey(kid: string, modulusLength = 2048): TestKey {
  const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength });
  const jwk = publicKey.export({ format: 'jwk' }) as Record<string, unknown>;
  return { kid, privateKey, publicKey, jwk: { ...jwk, kid, use: 'sig' }, pem: publicKey.export({ type: 'spki', format: 'pem' }).toString() };
}

export const b64u = (value: unknown): string => Buffer.from(typeof value === 'string' ? value : JSON.stringify(value)).toString('base64url');

type Patch = Record<string, unknown>;

/** Applies a patch where an `undefined` value removes the key. */
function patched(base: Patch, patch: Patch): Patch {
  const out: Patch = { ...base, ...patch };
  for (const [name, value] of Object.entries(out)) if (value === undefined) delete out[name];
  return out;
}

export function claims(patch: Patch = {}, nowSec = NOW_SEC): Patch {
  return patched(
    {
      iss: ISSUER,
      aud: AUDIENCE,
      tid: TENANT,
      ver: '2.0',
      oid: OID,
      sub: 'pairwise-subject-for-the-api-app',
      scp: 'access_as_user',
      name: 'Test Learner',
      email: 'learner@example.com',
      preferred_username: 'learner@example.com',
      iat: nowSec,
      nbf: nowSec,
      exp: nowSec + 3600,
    },
    patch,
  );
}

/** RS256 token signed with `key`; `header` patches the JOSE header (undefined removes a field). */
export function signToken(payload: Patch, key: TestKey, header: Patch = {}): string {
  const encodedHeader = b64u(patched({ alg: 'RS256', typ: 'JWT', kid: key.kid }, header));
  const encodedPayload = b64u(payload);
  const signature = sign('RSA-SHA256', Buffer.from(`${encodedHeader}.${encodedPayload}`), key.privateKey).toString('base64url');
  return `${encodedHeader}.${encodedPayload}.${signature}`;
}

/** Token with an arbitrary header/signature (for algorithm confusion and tampering cases). */
export const rawToken = (header: Patch, payload: Patch, signature: string): string => `${b64u(header)}.${b64u(payload)}.${signature}`;

export function entraSettings(patch: Partial<EntraSettings> = {}): EntraSettings {
  return { issuer: ISSUER, audiences: [AUDIENCE], tenantId: TENANT, skewSec: 60, requiredScope: null, jwksUri: JWKS_URL, ...patch };
}

interface Requested {
  url: string;
  redirect: unknown;
}

/** Captured at load so tests can stub globalThis.fetch (to route the verifier here) without this server calling itself. */
const realFetch = globalThis.fetch;

/**
 * A real HTTP server on 127.0.0.1 that plays the tenant's metadata + JWKS endpoints.
 * `fetch` is handed to the verifier: it accepts only https://login.test/... URLs and forwards them to this server,
 * so the verifier's real fetch code (timeouts, size limit, redirect policy) runs against actual HTTP responses.
 */
export class FakeJwksServer {
  keys: TestKey[];
  status = 200;
  delayMs = 0;
  /** Replaces the JWKS response body when set. */
  body: string | null = null;
  redirect = false;
  /** Simulates an unreachable host (connection refused). */
  down = false;
  metadata: Record<string, unknown> = { issuer: ISSUER, jwks_uri: JWKS_URL };
  hits = { keys: 0, metadata: 0 };
  readonly requested: Requested[] = [];

  private constructor(
    private readonly server: Server,
    private readonly port: number,
    keys: TestKey[],
  ) {
    this.keys = keys;
  }

  static async start(keys: TestKey[]): Promise<FakeJwksServer> {
    let self: FakeJwksServer | undefined;
    const server = createServer((req, res) => void self?.handle(req, res));
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    self = new FakeJwksServer(server, (server.address() as AddressInfo).port, keys);
    return self;
  }

  readonly fetch = (url: string, init: { signal: AbortSignal; redirect: 'error'; headers: Record<string, string> }): Promise<Response> => {
    this.requested.push({ url, redirect: init.redirect });
    const target = new URL(url);
    if (this.down || target.protocol !== 'https:' || target.hostname !== 'login.test') return Promise.reject(new TypeError('fetch failed'));
    return realFetch(`http://127.0.0.1:${this.port}${target.pathname}${target.search}`, init);
  };

  private async handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const path = (req.url ?? '').split('?')[0] ?? '';
    const isMetadata = path.endsWith('/.well-known/openid-configuration');
    if (isMetadata) this.hits.metadata += 1;
    else this.hits.keys += 1;
    if (this.delayMs > 0) await new Promise((resolve) => setTimeout(resolve, this.delayMs));
    if (this.redirect) {
      res.writeHead(302, { Location: 'http://example.invalid/keys' }).end();
      return;
    }
    if (this.status !== 200) {
      res.writeHead(this.status).end('error');
      return;
    }
    const text = this.body ?? JSON.stringify(isMetadata ? this.metadata : { keys: this.keys.map((key) => key.jwk) });
    res.writeHead(200, { 'Content-Type': 'application/json' }).end(text);
  }

  async close(): Promise<void> {
    this.server.closeAllConnections();
    await new Promise<void>((resolve) => this.server.close(() => resolve()));
  }
}

/** Resolves with the error a promise rejects with (fails the test when it resolves). */
export async function rejection(promise: Promise<unknown>): Promise<{ status: number; code: string; headers: Record<string, string> }> {
  try {
    await promise;
  } catch (error) {
    const { status, code, headers } = error as { status?: number; code?: string; headers?: Record<string, string> };
    if (typeof status !== 'number' || typeof code !== 'string') throw error;
    return { status, code, headers: headers ?? {} };
  }
  throw new Error('expected the promise to reject');
}
