import { createHash, timingSafeEqual } from 'node:crypto';
import type { Config } from './config';
import { forbidden, unauthorized, type ApiRequest } from './http';
import { adminKeyFingerprint, verifyToken, type TokenPayload } from './tokens';

export function bearerToken(req: ApiRequest): string {
  const header = req.headers.authorization;
  const match = header ? /^Bearer\s+(\S+)$/i.exec(header.trim()) : null;
  if (!match?.[1]) throw unauthorized();
  return match[1];
}

export function requireRole(req: ApiRequest, config: Config, role: 'admin' | 'student', nowMs: number): TokenPayload {
  const payload = verifyToken(bearerToken(req), config.tokenSecret, nowMs);
  if (payload.role !== role) throw forbidden();
  if (role === 'admin' && payload.kf !== adminKeyFingerprint(config.tokenSecret, config.adminKey)) throw unauthorized();
  return payload;
}

const digest = (value: string) => createHash('sha256').update(value, 'utf8').digest();

/** Compares through fixed-length digests so neither content nor length leaks through timing. */
export function keysEqual(given: string, expected: string): boolean {
  return timingSafeEqual(digest(given), digest(expected));
}
