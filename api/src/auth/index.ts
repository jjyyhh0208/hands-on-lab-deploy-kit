// backend-core only relies on UserClaims, UserTokenVerifier and createUserTokenVerifier(env), imported from './auth/index'
// (plain './auth' resolves to src/auth.ts, the HMAC role helpers).
// Contract: docs/challenges.md "서버 ↔ 인증 어댑터 인터페이스", docs/api-contract.md "계정 · 챌린지 · 포인트" 1절. Operations guide: docs/auth-entra.md.
import { ConfigError } from '../config';
import { readDevSettings, readEntraSettings } from './settings';
import type { UserTokenVerifier } from './types';
import { createDevVerifier, createEntraVerifier } from './verifiers';

export type { UserClaims, UserTokenVerifier } from './types';

/**
 * Returns null when AUTH_MODE is unset (accounts disabled → 404 accounts_disabled).
 * Throws ConfigError for an unknown mode, missing/invalid settings, and for AUTH_MODE=dev in anything that looks like a production setup.
 */
export function createUserTokenVerifier(env: Record<string, string | undefined>): UserTokenVerifier | null {
  const mode = env.AUTH_MODE?.trim().toLowerCase();
  if (!mode) return null;
  if (mode === 'entra') return createEntraVerifier(readEntraSettings(env));
  if (mode === 'dev') return createDevVerifier(readDevSettings(env));
  throw new ConfigError(['AUTH_MODE: entra 또는 dev 만 쓸 수 있어요 (비우면 계정 기능이 꺼져요)']);
}
