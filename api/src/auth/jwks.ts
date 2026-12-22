// JWKS key cache for AUTH_MODE=entra (docs/api-contract.md "1. 인증 — 검증 규칙", 서명 행).
//  - keys are fetched over https only (3 s timeout, ≤ 64 KB, no redirects) and cached for 24 h
//  - an unknown `kid` triggers at most one refresh per minute, and a kid that is still missing is negative-cached for 5 min
//  - a failed refresh is not retried for 5 s; stale keys stay usable (up to 7 days) while the endpoint is down
//  - nothing usable and the endpoint unreachable → 503 auth_unavailable
// Time always comes from the `nowMs` passed to verify(), so tests (and the app's injectable clock) control it.
import { createPublicKey, type KeyObject } from 'node:crypto';
import { authUnavailable, unauthorized } from '../http';

export const JWKS_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
export const JWKS_STALE_MAX_MS = 7 * 24 * 60 * 60 * 1000;
export const JWKS_REFRESH_MIN_INTERVAL_MS = 60 * 1000;
export const JWKS_NEGATIVE_TTL_MS = 5 * 60 * 1000;
export const JWKS_FAILURE_BACKOFF_MS = 5 * 1000;
export const JWKS_TIMEOUT_MS = 3000;
export const JWKS_MAX_BYTES = 64 * 1024;

const MAX_KEYS = 50;
const MAX_NEGATIVE_ENTRIES = 256;
const MIN_RSA_BITS = 2048;

type FetchLike = (url: string, init: { signal: AbortSignal; redirect: 'error'; headers: Record<string, string> }) => Promise<Response>;

export interface JwksStoreOptions {
  /** Explicit key set URL (ENTRA_JWKS_URI or derived from the authority host). Null → read `jwks_uri` from the issuer's OIDC metadata. */
  jwksUri: string | null;
  issuer: string;
  fetch?: FetchLike;
  timeoutMs?: number;
  maxBytes?: number;
  log?: (message: string) => void;
}

class JwksFetchError extends Error {}

function httpsUrl(value: unknown, what: string): string {
  if (typeof value !== 'string') throw new JwksFetchError(`${what}: URL 이 없어요`);
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new JwksFetchError(`${what}: URL 형식이 아니에요`);
  }
  if (url.protocol !== 'https:' || url.username || url.password) throw new JwksFetchError(`${what}: https URL 이어야 해요`);
  return url.href;
}

async function readLimited(response: Response, maxBytes: number): Promise<string> {
  const declared = Number(response.headers.get('content-length') ?? 0);
  if (declared > maxBytes) throw new JwksFetchError('응답이 너무 커요');
  if (!response.body) {
    const text = await response.text();
    if (Buffer.byteLength(text, 'utf8') > maxBytes) throw new JwksFetchError('응답이 너무 커요');
    return text;
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > maxBytes) {
      await reader.cancel().catch(() => undefined);
      throw new JwksFetchError('응답이 너무 커요');
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString('utf8');
}

function parseKeys(body: unknown): Map<string, KeyObject> {
  const list = typeof body === 'object' && body !== null ? (body as { keys?: unknown }).keys : undefined;
  if (!Array.isArray(list)) throw new JwksFetchError('keys 배열이 없어요');
  const keys = new Map<string, KeyObject>();
  for (const jwk of list.slice(0, MAX_KEYS)) {
    if (typeof jwk !== 'object' || jwk === null) continue;
    const { kty, kid, use, alg, n, e } = jwk as Record<string, unknown>;
    if (kty !== 'RSA' || typeof kid !== 'string' || !kid || typeof n !== 'string' || typeof e !== 'string') continue;
    if (use !== undefined && use !== 'sig') continue;
    if (alg !== undefined && alg !== 'RS256') continue;
    try {
      const key = createPublicKey({ key: { kty: 'RSA', n, e }, format: 'jwk' });
      if (key.asymmetricKeyType === 'rsa' && (key.asymmetricKeyDetails?.modulusLength ?? 0) >= MIN_RSA_BITS) keys.set(kid, key);
    } catch {
      // A malformed key must not take the others down.
    }
  }
  if (keys.size === 0) throw new JwksFetchError('쓸 수 있는 RSA 서명 키가 없어요');
  return keys;
}

export class JwksKeyStore {
  private keys = new Map<string, KeyObject>();
  private fetchedAt: number | null = null;
  private lastFailureAt = Number.NEGATIVE_INFINITY;
  private readonly negative = new Map<string, number>();
  private inflight: Promise<boolean> | null = null;
  private readonly doFetch: FetchLike;
  private readonly timeoutMs: number;
  private readonly maxBytes: number;

  constructor(private readonly options: JwksStoreOptions) {
    this.doFetch = options.fetch ?? ((url, init) => globalThis.fetch(url, init));
    this.timeoutMs = options.timeoutMs ?? JWKS_TIMEOUT_MS;
    this.maxBytes = options.maxBytes ?? JWKS_MAX_BYTES;
  }

  async getKey(kid: string, nowMs: number): Promise<KeyObject> {
    const known = this.keys.get(kid);
    const age = this.fetchedAt === null ? Number.POSITIVE_INFINITY : nowMs - this.fetchedAt;
    const fresh = age < JWKS_CACHE_TTL_MS;
    if (fresh && known) return known;

    if (fresh) {
      // Unknown kid against a current key set: answer 401 without touching the network unless a refresh is due.
      if ((this.negative.get(kid) ?? 0) > nowMs) throw unauthorized();
      if (age < JWKS_REFRESH_MIN_INTERVAL_MS) throw unauthorized();
    }
    if (nowMs - this.lastFailureAt < JWKS_FAILURE_BACKOFF_MS) return this.stale(known, age);

    if (!(await this.refresh(nowMs))) return this.stale(known, age);
    const refreshed = this.keys.get(kid);
    if (refreshed) return refreshed;
    this.rememberMissing(kid, nowMs);
    throw unauthorized();
  }

  private stale(known: KeyObject | undefined, age: number): KeyObject {
    if (known && age < JWKS_STALE_MAX_MS) return known;
    throw authUnavailable();
  }

  private rememberMissing(kid: string, nowMs: number): void {
    for (const [name, until] of this.negative) if (until <= nowMs) this.negative.delete(name);
    while (this.negative.size >= MAX_NEGATIVE_ENTRIES) {
      const oldest = this.negative.keys().next().value;
      if (oldest === undefined) break;
      this.negative.delete(oldest);
    }
    this.negative.set(kid, nowMs + JWKS_NEGATIVE_TTL_MS);
  }

  /** One refresh at a time; concurrent callers share the result. */
  private refresh(nowMs: number): Promise<boolean> {
    this.inflight ??= this.load()
      .then((keys) => {
        this.keys = keys;
        this.fetchedAt = nowMs;
        return true;
      })
      .catch((error: unknown) => {
        this.lastFailureAt = nowMs;
        this.options.log?.(`auth: JWKS 를 가져오지 못했어요 (${error instanceof JwksFetchError ? error.message : error instanceof Error ? error.name : 'unknown'})`);
        return false;
      })
      .finally(() => {
        this.inflight = null;
      });
    return this.inflight;
  }

  private async load(): Promise<Map<string, KeyObject>> {
    const uri = this.options.jwksUri ?? (await this.discover());
    return parseKeys(await this.getJson(httpsUrl(uri, 'JWKS URI')));
  }

  /** `jwks_uri` from `<issuer>/.well-known/openid-configuration`; the metadata must name the configured issuer. */
  private async discover(): Promise<string> {
    const url = httpsUrl(`${this.options.issuer.replace(/\/+$/, '')}/.well-known/openid-configuration`, '메타데이터 URL');
    const metadata = (await this.getJson(url)) as { issuer?: unknown; jwks_uri?: unknown } | null;
    if (!metadata || typeof metadata !== 'object') throw new JwksFetchError('메타데이터 형식이 아니에요');
    if (metadata.issuer !== this.options.issuer) throw new JwksFetchError('메타데이터의 issuer 가 ENTRA_ISSUER 와 달라요');
    return httpsUrl(metadata.jwks_uri, 'jwks_uri');
  }

  private async getJson(url: string): Promise<unknown> {
    let response: Response;
    try {
      response = await this.doFetch(url, { signal: AbortSignal.timeout(this.timeoutMs), redirect: 'error', headers: { accept: 'application/json' } });
    } catch (error) {
      throw new JwksFetchError(`요청 실패(${error instanceof Error ? error.name : 'unknown'})`);
    }
    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined);
      throw new JwksFetchError(`HTTP ${response.status}`);
    }
    try {
      return JSON.parse(await readLimited(response, this.maxBytes));
    } catch (error) {
      throw error instanceof JwksFetchError ? error : new JwksFetchError(`본문을 읽지 못했어요(${error instanceof Error ? error.name : 'unknown'})`);
    }
  }
}
