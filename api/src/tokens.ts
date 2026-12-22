import { createHmac, timingSafeEqual } from 'node:crypto';
import { HttpError, unauthorized } from './http';

export type Role = 'admin' | 'student';

export interface TokenPayload {
  role: Role;
  sub: string;
  cid?: string;
  /** Admin tokens only: fingerprint of the current LAB_ADMIN_KEY, so rotating the key revokes old sessions. */
  kf?: string;
  /** Seconds since epoch. */
  iat: number;
  exp: number;
}

const b64url = (input: Buffer | string) => Buffer.from(input).toString('base64url');
const hmac = (secret: string, data: string) => createHmac('sha256', secret).update(data).digest();
const PART = /^[A-Za-z0-9_-]+$/;

export function signToken(payload: TokenPayload, secret: string): string {
  const body = b64url(JSON.stringify(payload));
  return `${body}.${b64url(hmac(secret, body))}`;
}

export function adminKeyFingerprint(secret: string, adminKey: string): string {
  return hmac(secret, `admin-key:${adminKey}`).toString('base64url').slice(0, 16);
}

export function issueToken(
  claims: { role: Role; sub: string; cid?: string; kf?: string },
  ttlMs: number,
  secret: string,
  nowMs: number,
): { token: string; expiresAt: string } {
  const iat = Math.floor(nowMs / 1000);
  const exp = iat + Math.floor(ttlMs / 1000);
  const payload: TokenPayload = { ...claims, iat, exp };
  return { token: signToken(payload, secret), expiresAt: new Date(exp * 1000).toISOString() };
}

export function verifyToken(token: string, secret: string, nowMs: number): TokenPayload {
  if (token.length > 2048) throw unauthorized();
  const parts = token.split('.');
  if (parts.length !== 2 || !parts.every((p) => p.length > 0 && PART.test(p))) throw unauthorized();
  const [body, signature] = parts as [string, string];

  const expected = hmac(secret, body);
  const given = Buffer.from(signature, 'base64url');
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) throw unauthorized();

  let payload: unknown;
  try {
    payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
  } catch {
    throw unauthorized();
  }
  if (!isPayload(payload)) throw unauthorized();
  if (Math.floor(nowMs / 1000) >= payload.exp) {
    throw new HttpError(401, 'token_expired', '로그인이 만료됐어요. 다시 로그인해 주세요.');
  }
  return payload;
}

function isPayload(value: unknown): value is TokenPayload {
  if (!value || typeof value !== 'object') return false;
  const p = value as Record<string, unknown>;
  if (p.role !== 'admin' && p.role !== 'student') return false;
  if (typeof p.sub !== 'string' || !Number.isInteger(p.iat) || !Number.isInteger(p.exp)) return false;
  if (p.role === 'student' && typeof p.cid !== 'string') return false;
  if (p.cid !== undefined && typeof p.cid !== 'string') return false;
  if (p.kf !== undefined && typeof p.kf !== 'string') return false;
  return true;
}
