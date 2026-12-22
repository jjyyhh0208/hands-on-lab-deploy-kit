// Test-only stand-in for the user-token verifier (the real ones live in src/auth/ and are owned by auth-entra).
// Tokens have three dot-separated parts like a JWT so the router treats them as user tokens.
import { authUnavailable, HttpError, unauthorized } from '../../src/http';
import type { UserClaims, UserTokenVerifier } from '../../src/auth/index';

/** Deterministic lower-case GUID for test user number `n`. */
export const guid = (n: number) => `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;

export class FakeVerifier implements UserTokenVerifier {
  /** When true every verification fails like an unreachable JWKS endpoint. */
  unavailable = false;
  /** Number of verify() calls, to prove admin/student requests never reach the verifier unnecessarily. */
  calls = 0;

  mint(user: number | string, options: { email?: string | null; expSec?: number } = {}): string {
    const oid = typeof user === 'number' ? guid(user) : user;
    const payload = { oid, email: options.email === undefined ? `user${typeof user === 'number' ? user : 'x'}@example.com` : options.email, exp: options.expSec ?? 4_102_444_800 };
    return `fake.${Buffer.from(JSON.stringify(payload)).toString('base64url')}.ok`;
  }

  async verify(token: string, nowMs: number): Promise<UserClaims> {
    this.calls += 1;
    if (this.unavailable) throw authUnavailable();
    const [prefix, body, signature] = token.split('.');
    if (prefix !== 'fake' || signature !== 'ok' || !body) throw unauthorized();
    let payload: { oid?: unknown; email?: unknown; exp?: unknown };
    try {
      payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    } catch {
      throw unauthorized();
    }
    if (typeof payload.oid !== 'string' || typeof payload.exp !== 'number') throw unauthorized();
    if (payload.exp * 1000 <= nowMs) throw new HttpError(401, 'token_expired', '로그인이 만료됐어요. 다시 로그인해 주세요.');
    return { userId: payload.oid, email: typeof payload.email === 'string' ? payload.email : null };
  }
}
