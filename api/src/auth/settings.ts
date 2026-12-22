// Reads and validates the auth-related settings (names: docs/api-contract.md "계정 · 챌린지 · 포인트" 1절, docs/auth-entra.md).
// src/config.ts checks the same AUTH_MODE shape at startup; this repeats the safety rules so that a verifier can never be built
// from an unsafe environment even if it is created without going through loadConfig.
import { createPublicKey, type KeyObject } from 'node:crypto';
import { ConfigError } from '../config';

type Env = Record<string, string | undefined>;

const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const HOST = /^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$/i;
const isPlaceholder = (value: string) => /^<.*>$/.test(value);
const isLocalHost = (host: string) => host === 'localhost' || host === '127.0.0.1' || host === '[::1]';

export const DEV_DEFAULTS = {
  issuer: 'https://login.dev.local/00000000-0000-0000-0000-000000000000/v2.0',
  audience: 'hands-on-lab-dev',
  tenantId: '00000000-0000-0000-0000-000000000000',
} as const;

export const DEFAULT_SKEW_SEC = 60;
const MAX_SKEW_SEC = 300;

export interface VerifierSettings {
  issuer: string;
  audiences: string[];
  tenantId: string;
  skewSec: number;
  requiredScope: string | null;
}

export interface EntraSettings extends VerifierSettings {
  /** Null → the key set is found through the issuer's OIDC metadata. */
  jwksUri: string | null;
}

export interface DevSettings extends VerifierSettings {
  publicKey: KeyObject;
}

const value = (env: Env, name: string) => env[name]?.trim() || undefined;

function httpsUrl(raw: string): boolean {
  try {
    const url = new URL(raw);
    return url.protocol === 'https:' && !url.username && !url.password;
  } catch {
    return false;
  }
}

function skewSetting(env: Env, problems: string[]): number {
  const raw = value(env, 'USER_TOKEN_SKEW_SEC');
  if (raw === undefined) return DEFAULT_SKEW_SEC;
  const skew = Number(raw);
  if (!/^\d+$/.test(raw) || !Number.isSafeInteger(skew) || skew > MAX_SKEW_SEC) {
    problems.push(`USER_TOKEN_SKEW_SEC: 0~${MAX_SKEW_SEC} 사이의 정수여야 해요`);
    return DEFAULT_SKEW_SEC;
  }
  return skew;
}

function requiredScopeSetting(env: Env, problems: string[]): string | null {
  const scope = value(env, 'ENTRA_REQUIRED_SCOPE');
  if (scope === undefined) return null;
  if (isPlaceholder(scope) || !/^[\x21-\x7e]+$/.test(scope)) {
    problems.push('ENTRA_REQUIRED_SCOPE: 공백 없는 범위 이름 하나여야 해요 (예: access_as_user)');
    return null;
  }
  return scope;
}

function audiencesSetting(env: Env, problems: string[], fallback?: string): string[] {
  const raw = value(env, 'ENTRA_AUDIENCE');
  if (raw === undefined) {
    if (fallback === undefined) problems.push('ENTRA_AUDIENCE: 필요해요 (API 앱 클라이언트 ID)');
    return fallback === undefined ? [] : [fallback];
  }
  const audiences = raw.split(',').map((part) => part.trim()).filter(Boolean);
  if (audiences.length === 0 || audiences.some(isPlaceholder)) {
    problems.push('ENTRA_AUDIENCE: 예시 값(<...>) 대신 API 앱 클라이언트 ID 를 적어 주세요');
    return [];
  }
  return audiences;
}

function tenantSetting(env: Env, problems: string[], fallback?: string): string {
  const tenant = value(env, 'ENTRA_TENANT_ID');
  if (tenant === undefined && fallback !== undefined) return fallback;
  if (!tenant || !GUID.test(tenant)) {
    problems.push('ENTRA_TENANT_ID: GUID 형식이어야 해요');
    return fallback ?? '';
  }
  return tenant;
}

function issuerSetting(env: Env, problems: string[], fallback?: string): string {
  const issuer = value(env, 'ENTRA_ISSUER');
  if (issuer === undefined && fallback !== undefined) return fallback;
  if (!issuer || isPlaceholder(issuer) || !httpsUrl(issuer)) {
    problems.push('ENTRA_ISSUER: https URL 이 필요해요');
    return fallback ?? '';
  }
  return issuer;
}

/** ENTRA_JWKS_URI, else https://<ENTRA_AUTHORITY_HOST | ENTRA_TENANT_SUBDOMAIN.ciamlogin.com>/<tenantId>/discovery/v2.0/keys, else null (metadata discovery). */
function jwksUriSetting(env: Env, tenantId: string, problems: string[]): string | null {
  const explicit = value(env, 'ENTRA_JWKS_URI');
  if (explicit !== undefined) {
    if (!httpsUrl(explicit)) problems.push('ENTRA_JWKS_URI: https URL 이어야 해요');
    return explicit;
  }
  const authorityHost = value(env, 'ENTRA_AUTHORITY_HOST')?.replace(/^https:\/\//i, '').replace(/\/+$/, '');
  const subdomain = value(env, 'ENTRA_TENANT_SUBDOMAIN');
  const host = authorityHost ?? (subdomain ? `${subdomain}.ciamlogin.com` : undefined);
  if (host === undefined) return null;
  if (!HOST.test(host)) {
    problems.push('ENTRA_AUTHORITY_HOST / ENTRA_TENANT_SUBDOMAIN: 호스트 이름 형식이 아니에요');
    return null;
  }
  return `https://${host}/${tenantId}/discovery/v2.0/keys`;
}

export function readEntraSettings(env: Env): EntraSettings {
  const problems: string[] = [];
  if (value(env, 'DEV_AUTH_PUBLIC_KEY')) problems.push('DEV_AUTH_PUBLIC_KEY: AUTH_MODE=entra 에서는 설정하면 안 돼요 (테스트 키 신뢰 방지)');
  const issuer = issuerSetting(env, problems);
  const audiences = audiencesSetting(env, problems);
  const tenantId = tenantSetting(env, problems);
  const settings: EntraSettings = {
    issuer,
    audiences,
    tenantId,
    skewSec: skewSetting(env, problems),
    requiredScope: requiredScopeSetting(env, problems),
    jwksUri: jwksUriSetting(env, tenantId, problems),
  };
  if (problems.length) throw new ConfigError(problems);
  return settings;
}

function parseDevKey(raw: string, problems: string[]): KeyObject | null {
  const pem = raw.replace(/\\n/g, '\n').trim();
  if (/PRIVATE KEY/.test(pem) || !/^-----BEGIN PUBLIC KEY-----/.test(pem)) {
    problems.push('DEV_AUTH_PUBLIC_KEY: PEM 공개 키(SPKI, -----BEGIN PUBLIC KEY-----)여야 해요');
    return null;
  }
  try {
    const key = createPublicKey(pem);
    if (key.asymmetricKeyType !== 'rsa' || (key.asymmetricKeyDetails?.modulusLength ?? 0) < 2048) {
      problems.push('DEV_AUTH_PUBLIC_KEY: 2048비트 이상 RSA 키여야 해요');
      return null;
    }
    return key;
  } catch {
    problems.push('DEV_AUTH_PUBLIC_KEY: 공개 키를 읽지 못했어요');
    return null;
  }
}

/** Dev tokens are for local runs and tests only — refuse everything that looks like a real deployment. */
function devRefusals(env: Env): string[] {
  const problems: string[] = [];
  if (value(env, 'NODE_ENV')?.toLowerCase() === 'production') problems.push('AUTH_MODE=dev: NODE_ENV=production 에서는 쓸 수 없어요');
  if (value(env, 'WEBSITE_SITE_NAME') || value(env, 'WEBSITE_INSTANCE_ID')) problems.push('AUTH_MODE=dev: Azure 에서는 쓸 수 없어요 (WEBSITE_SITE_NAME/WEBSITE_INSTANCE_ID)');
  for (const origin of (env.ALLOWED_ORIGIN ?? '').split(',').map((part) => part.trim()).filter(Boolean)) {
    let local = false;
    try {
      local = isLocalHost(new URL(origin).hostname);
    } catch {
      local = false;
    }
    if (!local) {
      problems.push('AUTH_MODE=dev: ALLOWED_ORIGIN 에 localhost 가 아닌 오리진이 있으면 쓸 수 없어요');
      break;
    }
  }
  return problems;
}

export function readDevSettings(env: Env): DevSettings {
  const problems = devRefusals(env);
  const rawKey = value(env, 'DEV_AUTH_PUBLIC_KEY');
  const publicKey = rawKey === undefined ? null : parseDevKey(rawKey, problems);
  if (rawKey === undefined) problems.push('DEV_AUTH_PUBLIC_KEY: AUTH_MODE=dev 에서 필요해요 (테스트 토큰 서명 공개 키)');
  const settings = {
    issuer: issuerSetting(env, problems, DEV_DEFAULTS.issuer),
    audiences: audiencesSetting(env, problems, DEV_DEFAULTS.audience),
    tenantId: tenantSetting(env, problems, DEV_DEFAULTS.tenantId),
    skewSec: skewSetting(env, problems),
    requiredScope: requiredScopeSetting(env, problems),
  };
  if (problems.length || !publicKey) throw new ConfigError(problems);
  return { ...settings, publicKey };
}
