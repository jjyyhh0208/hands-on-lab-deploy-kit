import { bearerToken } from './auth';
import { logActivity } from './activity';
import type { UserClaims } from './auth/index';
import type { Ctx } from './context';
import { accountsDisabled, authUnavailable, forbidden, HttpError, notFound, nowIso, unauthorized, type ApiRequest } from './http';
import { SAFE_ID } from './labs';
import { backoff, busy } from './handlers/shared';
import { adminKeyFingerprint, verifyToken } from './tokens';
import { MissingError, type LedgerRecord, type UserPatch, type UserRecord, type Versioned } from './store/types';

export const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const MAX_USER_TOKEN_CHARS = 8192;
const LAST_SEEN_INTERVAL_MS = 60_000;
const LAST_LOGIN_INTERVAL_MS = 10 * 60_000;
const EMAIL_SHAPE = /^[^\s@]+@[^\s@]+$/;

export const searchKey = (value: string) => value.normalize('NFKC').toLowerCase();

/** `minji@example.com` → `mi***@example.com`; used wherever an address could reach a log line. */
export function maskEmail(email: string | null | undefined): string {
  if (!email) return '(없음)';
  const at = email.lastIndexOf('@');
  if (at < 1) return '***';
  return `${email.slice(0, Math.min(2, at))}***${email.slice(at)}`;
}

function cleanEmail(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const value = raw.trim().toLowerCase();
  return value.length > 0 && value.length <= 254 && EMAIL_SHAPE.test(value) ? value : null;
}

/**
 * Authenticates a user token (JWT, three dot-separated parts) through the injected UserTokenVerifier.
 * Valid admin/student HMAC tokens are a role mismatch (403); anything else is 401.
 */
export async function requireUser(ctx: Ctx, req: ApiRequest): Promise<UserClaims> {
  const verifier = ctx.userVerifier;
  if (ctx.config.authMode === 'off' || !verifier) throw accountsDisabled();
  const token = bearerToken(req);
  if (token.length > MAX_USER_TOKEN_CHARS) throw unauthorized();

  if (token.split('.').length !== 3) {
    const payload = verifyToken(token, ctx.config.tokenSecret, ctx.now());
    if (payload.role === 'admin' && payload.kf !== adminKeyFingerprint(ctx.config.tokenSecret, ctx.config.adminKey)) throw unauthorized();
    throw forbidden();
  }

  let claims: UserClaims;
  try {
    claims = await verifier.verify(token, ctx.now());
  } catch (error) {
    if (error instanceof HttpError) {
      if (error.status === 503 && !('Retry-After' in error.headers)) throw new HttpError(503, 'auth_unavailable', error.message, error.extra, { ...error.headers, 'Retry-After': '5' });
      throw error;
    }
    ctx.log(`auth: user token verifier failed (${error instanceof Error ? error.name : 'unknown'})`);
    throw authUnavailable();
  }

  const userId = typeof claims?.userId === 'string' ? claims.userId.toLowerCase() : '';
  if (!GUID.test(userId)) throw unauthorized();
  return { userId, email: cleanEmail(claims.email) };
}

export type RateBucket = 'event' | 'read' | 'account';

/** Fixed-window counter per user and bucket (docs/api-contract.md 7절). Rejected requests are not processed. */
export async function limitUser(ctx: Ctx, userId: string, bucket: RateBucket): Promise<void> {
  const { config } = ctx;
  const limit = bucket === 'event' ? config.userEventRatePerMin : bucket === 'read' ? config.userReadRatePerMin : config.userAccountWriteRatePerHour;
  const windowMs = bucket === 'account' ? 3_600_000 : 60_000;
  const now = ctx.now();
  const record = await ctx.store.mutateRate(`user:${userId}:${bucket}`, (current) =>
    current && now - current.windowStart < windowMs ? { count: current.count + 1, windowStart: current.windowStart } : { count: 1, windowStart: now },
  );
  if (record && record.count > limit) {
    const retryAfterSec = Math.max(1, Math.ceil((record.windowStart + windowMs - now) / 1000));
    throw new HttpError(429, 'rate_limited', '요청이 너무 많아요. 잠시 후 다시 시도해 주세요.', { retryAfterSec }, { 'Retry-After': String(retryAfterSec) });
  }
}

const stale = (at: string, now: number, intervalMs: number) => !(now - Date.parse(at) < intervalMs);

function touchPatch(user: UserRecord, claims: UserClaims, now: number, login: boolean): UserPatch | null {
  const at = nowIso(now);
  const patch: UserPatch = {};
  if (claims.email && claims.email !== user.email) Object.assign(patch, { email: claims.email, emailKey: searchKey(claims.email) });
  if (login && stale(user.lastLoginAt, now, LAST_LOGIN_INTERVAL_MS)) patch.lastLoginAt = at;
  if ((login && patch.lastLoginAt) || stale(user.lastSeenAt, now, LAST_SEEN_INTERVAL_MS)) patch.lastSeenAt = at;
  return Object.keys(patch).length > 0 ? patch : null;
}

/**
 * Just-in-time account: the first authenticated call creates the row (conditional insert, so concurrent first calls
 * produce one row). Later calls refresh lastSeenAt (≤ once a minute), lastLoginAt (login=true, ≤ once per 10 minutes)
 * and an email that changed in the token.
 */
export async function ensureUser(ctx: Ctx, claims: UserClaims, options: { login?: boolean; prefetched?: { row: Versioned<UserRecord> | null } } = {}): Promise<UserRecord> {
  for (let attempt = 0; attempt < 4; attempt++) {
    const now = ctx.now();
    // `prefetched`: the caller already read the row together with its other reads (one round trip instead of two in a row); a retry reads again
    const found = attempt === 0 && options.prefetched ? options.prefetched.row : await ctx.store.getUser(claims.userId);
    if (!found) {
      const at = nowIso(now);
      const record: UserRecord = {
        id: claims.userId,
        email: claims.email ?? '',
        emailKey: claims.email ? searchKey(claims.email) : '',
        nickname: '',
        nicknameKey: '',
        createdAt: at,
        lastLoginAt: at,
        lastSeenAt: at,
      };
      if (await ctx.store.insertUser(record)) {
        ctx.log(`account: created ${claims.userId} (${maskEmail(claims.email)})`);
        await logActivity(ctx, claims.userId, { type: 'login' });
        return record;
      }
      continue;
    }
    const patch = touchPatch(found.value, claims, now, options.login === true);
    if (!patch) return found.value;
    try {
      await ctx.store.updateUser(claims.userId, patch, '*');
    } catch (error) {
      if (error instanceof MissingError) continue;
      throw error;
    }
    if (patch.lastLoginAt) await logActivity(ctx, claims.userId, { type: 'login' });
    return { ...found.value, ...patch };
  }
  await backoff(3);
  throw busy();
}

export const userView = (user: UserRecord) => ({
  id: user.id,
  email: user.email || null,
  nickname: user.nickname || null,
  createdAt: user.createdAt,
  lastLoginAt: user.lastLoginAt,
});

export const pointsTotal = (ledger: LedgerRecord[]) => ledger.reduce((sum, row) => sum + row.points, 0);

export const pointsView = (ledger: LedgerRecord[], completedRows: LedgerRecord[] = ledger) => ({ total: pointsTotal(ledger), challengesCompleted: completedRows.length });

/** Challenge ids come from the URL; anything that is not a plausible id cannot exist, so it is a plain 404. */
export function challengeIdParam(value: string | undefined): string {
  if (typeof value !== 'string' || !SAFE_ID.test(value)) throw notFound('챌린지를 찾을 수 없어요.');
  return value;
}

export function userIdParam(value: string | undefined): string {
  const id = value?.toLowerCase() ?? '';
  if (!GUID.test(id)) throw notFound('사용자를 찾을 수 없어요.');
  return id;
}
