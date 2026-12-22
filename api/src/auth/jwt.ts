// Shared JWT validation for AUTH_MODE=entra and AUTH_MODE=dev (docs/api-contract.md "1. 인증 — 검증 규칙").
// Only Node's built-in crypto is used: RS256 is the single accepted algorithm, so there is no algorithm negotiation to attack.
import { verify as cryptoVerify, type KeyObject } from 'node:crypto';
import { HttpError, unauthorized } from '../http';
import type { UserClaims } from './types';

export const MAX_TOKEN_CHARS = 8192;

const B64URL = /^[A-Za-z0-9_-]+$/;
const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL_SHAPE = /^[^\s@]+@[^\s@]+$/;
const CONTROL_CHARS = /[\u0000-\u001f\u007f]/;
/** Headers that let a token point at its own verification key. */
const FORBIDDEN_HEADERS = ['jku', 'x5u', 'jwk', 'crit'];

export interface JwtPolicy {
  /** Exact match against `iss`. */
  issuer: string;
  /** `aud` must equal one of these. */
  audiences: string[];
  tenantId: string;
  skewSec: number;
  /** When set, the space-separated `scp` claim must contain it. */
  requiredScope: string | null;
}

export type JwtHeader = Record<string, unknown>;
/** Returns the public key for the token header, or throws HttpError (401 unknown key, 503 key source unavailable). */
export type KeyResolver = (header: JwtHeader, nowMs: number) => Promise<KeyObject>;

const tokenExpired = () => new HttpError(401, 'token_expired', '로그인이 만료됐어요. 다시 로그인해 주세요.');

/** GUIDs are compared case-insensitively (Entra emits lower case, operators may paste upper case); anything else exactly. */
const comparable = (value: string) => (GUID.test(value) ? value.toLowerCase() : value);

export function cleanEmail(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const value = raw.trim().toLowerCase();
  return value.length > 0 && value.length <= 254 && EMAIL_SHAPE.test(value) && !CONTROL_CHARS.test(value) ? value : null;
}

function decodeJsonSegment(segment: string): Record<string, unknown> {
  if (!B64URL.test(segment)) throw unauthorized();
  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(segment, 'base64url').toString('utf8'));
  } catch {
    throw unauthorized();
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) throw unauthorized();
  return parsed as Record<string, unknown>;
}

function audienceMatches(aud: unknown, allowed: string[]): boolean {
  const values = typeof aud === 'string' ? [aud] : Array.isArray(aud) && aud.every((v) => typeof v === 'string') ? (aud as string[]) : [];
  const normalized = allowed.map(comparable);
  return values.some((value) => normalized.includes(comparable(value)));
}

function checkClaims(payload: Record<string, unknown>, nowMs: number, policy: JwtPolicy): UserClaims {
  const skewMs = policy.skewSec * 1000;

  if (payload.exp === undefined) throw tokenExpired();
  if (typeof payload.exp !== 'number' || !Number.isFinite(payload.exp)) throw unauthorized();
  if (nowMs >= payload.exp * 1000 + skewMs) throw tokenExpired();

  if (payload.nbf !== undefined) {
    if (typeof payload.nbf !== 'number' || !Number.isFinite(payload.nbf)) throw unauthorized();
    if (nowMs < payload.nbf * 1000 - skewMs) throw unauthorized();
  }

  if (payload.iss !== policy.issuer) throw unauthorized();
  if (!audienceMatches(payload.aud, policy.audiences)) throw unauthorized();
  if (typeof payload.tid !== 'string' || comparable(payload.tid) !== comparable(policy.tenantId)) throw unauthorized();
  if (payload.ver !== undefined && payload.ver !== '2.0') throw unauthorized();
  // A client-credentials (app-only) token is not a signed-in user.
  if (payload.idtyp === 'app') throw unauthorized();
  if (policy.requiredScope && !(typeof payload.scp === 'string' && payload.scp.split(' ').includes(policy.requiredScope))) throw unauthorized();

  // `sub` is pairwise per application, so it is never a fallback for `oid`.
  if (typeof payload.oid !== 'string' || !GUID.test(payload.oid)) throw unauthorized();

  return { userId: payload.oid.toLowerCase(), email: cleanEmail(payload.email) ?? cleanEmail(payload.preferred_username) };
}

export async function verifyJwt(token: string, nowMs: number, policy: JwtPolicy, resolveKey: KeyResolver): Promise<UserClaims> {
  if (typeof token !== 'string' || token.length === 0 || token.length > MAX_TOKEN_CHARS || !Number.isFinite(nowMs)) throw unauthorized();
  const parts = token.split('.');
  if (parts.length !== 3) throw unauthorized();
  const [encodedHeader, encodedPayload, encodedSignature] = parts as [string, string, string];
  if (!B64URL.test(encodedSignature)) throw unauthorized();

  const header = decodeJsonSegment(encodedHeader);
  if (header.alg !== 'RS256') throw unauthorized();
  if (FORBIDDEN_HEADERS.some((name) => Object.hasOwn(header, name))) throw unauthorized();
  // Decode the payload before looking up keys so malformed tokens never cause a key fetch.
  const payload = decodeJsonSegment(encodedPayload);

  const key = await resolveKey(header, nowMs);
  let valid = false;
  try {
    valid = cryptoVerify('RSA-SHA256', Buffer.from(`${encodedHeader}.${encodedPayload}`, 'ascii'), key, Buffer.from(encodedSignature, 'base64url'));
  } catch {
    valid = false;
  }
  if (!valid) throw unauthorized();

  return checkClaims(payload, nowMs, policy);
}
