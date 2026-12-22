export type StorageConfig =
  | { kind: 'memory' }
  | { kind: 'connection'; connectionString: string }
  | { kind: 'identity'; endpoint: string };

export type AuthMode = 'off' | 'entra' | 'dev';

export interface Config {
  adminKey: string;
  tokenSecret: string;
  allowedOrigins: string[];
  adminTtlMs: number;
  studentTtlMs: number;
  loginMaxAttempts: number;
  loginWindowMs: number;
  maxBodyBytes: number;
  maxParticipantsPerClass: number;
  lastSeenMinIntervalMs: number;
  helpMinIntervalMs: number;
  trustedProxyHops: number;
  labsManifestUrl: string | null;
  labsManifestPath: string | null;
  tablePrefix: string;
  storage: StorageConfig;
  /** 'off' = accounts/challenges disabled (404 accounts_disabled). Token verification itself lives in ./auth (auth-entra). */
  authMode: AuthMode;
  challengeMinSecondsPerAction: number;
  userEventRatePerMin: number;
  userReadRatePerMin: number;
  userAccountWriteRatePerHour: number;
}

export class ConfigError extends Error {
  constructor(readonly problems: string[]) {
    super(`잘못된 서버 설정: ${problems.join('; ')}`);
    this.name = 'ConfigError';
  }
}

type Env = Record<string, string | undefined>;

export const MIN_ADMIN_KEY_LENGTH = 12;
export const ADMIN_KEY_MIN_LENGTH_FLOOR = 8;
export const ADMIN_KEY_MIN_LENGTH_CEILING = 64;
export const MIN_TOKEN_SECRET_LENGTH = 32;
export const LOCALHOST_ORIGIN = 'http://localhost:8080';

const isPlaceholder = (value: string) => /^<.*>$/.test(value);
const isLocalHost = (host: string) => host === 'localhost' || host === '127.0.0.1' || host === '[::1]';

function intSetting(env: Env, name: string, fallback: number, min: number, max: number, problems: string[]): number {
  const raw = env[name]?.trim();
  if (!raw) return fallback;
  const value = Number(raw);
  if (!/^-?\d+$/.test(raw) || !Number.isSafeInteger(value) || value < min || value > max) {
    problems.push(`${name}: ${min}~${max} 사이의 정수여야 해요`);
    return NaN;
  }
  return value;
}

function decimalSetting(env: Env, name: string, fallback: number, min: number, max: number, problems: string[]): number {
  const raw = env[name]?.trim();
  if (!raw) return fallback;
  const value = Number(raw);
  if (!/^\d+(\.\d+)?$/.test(raw) || !Number.isFinite(value) || value < min || value > max) {
    problems.push(`${name}: ${min}~${max} 사이의 숫자여야 해요`);
    return NaN;
  }
  return value;
}

const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Validates AUTH_MODE and the settings the user-token verifier needs (docs/api-contract.md "계정 · 챌린지 · 포인트" 1절).
 * Only shape checks happen here; the verifier itself (JWKS, claims) is owned by auth-entra in src/auth/.
 */
function resolveAuthMode(env: Env, allowedOrigins: string[], problems: string[]): AuthMode {
  const raw = env.AUTH_MODE?.trim().toLowerCase();
  if (!raw) return 'off';
  if (raw !== 'entra' && raw !== 'dev') {
    problems.push('AUTH_MODE: entra 또는 dev 만 쓸 수 있어요 (비우면 계정 기능이 꺼져요)');
    return 'off';
  }

  const devKey = env.DEV_AUTH_PUBLIC_KEY?.trim();
  const skew = env.USER_TOKEN_SKEW_SEC?.trim();
  if (skew) intSetting(env, 'USER_TOKEN_SKEW_SEC', 60, 0, 300, problems);

  if (raw === 'entra') {
    const issuer = env.ENTRA_ISSUER?.trim();
    const audience = env.ENTRA_AUDIENCE?.trim();
    const tenant = env.ENTRA_TENANT_ID?.trim();
    const jwks = env.ENTRA_JWKS_URI?.trim();
    if (!issuer || isPlaceholder(issuer) || !/^https:\/\//i.test(issuer)) problems.push('ENTRA_ISSUER: https URL 이 필요해요');
    if (!audience || isPlaceholder(audience)) problems.push('ENTRA_AUDIENCE: 필요해요 (API 앱 클라이언트 ID)');
    if (!tenant || !GUID.test(tenant)) problems.push('ENTRA_TENANT_ID: GUID 형식이어야 해요');
    if (jwks && !/^https:\/\//i.test(jwks)) problems.push('ENTRA_JWKS_URI: https URL 이어야 해요');
    if (devKey) problems.push('DEV_AUTH_PUBLIC_KEY: AUTH_MODE=entra 에서는 설정하면 안 돼요 (테스트 키 신뢰 방지)');
    return 'entra';
  }

  const nonLocal = allowedOrigins.filter((origin) => !isLocalHost(new URL(origin).hostname));
  if (env.NODE_ENV?.trim().toLowerCase() === 'production') problems.push('AUTH_MODE=dev: NODE_ENV=production 에서는 쓸 수 없어요');
  if (env.WEBSITE_SITE_NAME?.trim() || env.WEBSITE_INSTANCE_ID?.trim()) problems.push('AUTH_MODE=dev: Azure 에서는 쓸 수 없어요 (WEBSITE_SITE_NAME/WEBSITE_INSTANCE_ID)');
  if (nonLocal.length > 0) problems.push('AUTH_MODE=dev: ALLOWED_ORIGIN 에 localhost 가 아닌 오리진이 있으면 쓸 수 없어요');
  if (!devKey) problems.push('DEV_AUTH_PUBLIC_KEY: AUTH_MODE=dev 에서 필요해요 (테스트 토큰 서명 공개 키)');
  return 'dev';
}

export function parseOrigins(raw: string | undefined, problems: string[]): string[] {
  const out: string[] = [];
  for (const part of (raw ?? '').split(',')) {
    const value = part.trim();
    if (!value) continue;
    if (value === '*' || value.includes('*')) {
      problems.push('ALLOWED_ORIGIN: 와일드카드(*)는 사용할 수 없어요');
      continue;
    }
    let url: URL;
    try {
      url = new URL(value);
    } catch {
      problems.push('ALLOWED_ORIGIN: URL 형식이 아닌 항목이 있어요 (예: https://user.github.io)');
      continue;
    }
    const pathOnly = url.pathname === '/' && !url.search && !url.hash;
    if (!pathOnly || url.username || url.password) {
      problems.push('ALLOWED_ORIGIN: 경로 없이 오리진(스킴+호스트[:포트])만 적어 주세요');
      continue;
    }
    if (url.protocol !== 'https:' && !(url.protocol === 'http:' && isLocalHost(url.hostname))) {
      problems.push('ALLOWED_ORIGIN: https 오리진만 허용돼요 (localhost 제외)');
      continue;
    }
    if (!out.includes(url.origin)) out.push(url.origin);
  }
  return out;
}

function resolveStorage(env: Env, problems: string[]): StorageConfig {
  if (env.HL_STORE?.trim().toLowerCase() === 'memory') return { kind: 'memory' };
  const explicit = env.TABLES_CONNECTION?.trim();
  if (explicit) return { kind: 'connection', connectionString: explicit };
  const endpoint = env.TABLES_ENDPOINT?.trim();
  if (endpoint) return { kind: 'identity', endpoint };
  const webJobs = env.AzureWebJobsStorage?.trim();
  if (webJobs && webJobs.includes('=')) return { kind: 'connection', connectionString: webJobs };
  const account = env.AzureWebJobsStorage__accountName?.trim();
  if (account) return { kind: 'identity', endpoint: `https://${account}.table.core.windows.net` };
  problems.push('저장소: TABLES_CONNECTION, TABLES_ENDPOINT, AzureWebJobsStorage 중 하나가 필요해요');
  return { kind: 'memory' };
}

export function loadConfig(env: Env = process.env): Config {
  const problems: string[] = [];

  const adminKeyMinLength = intSetting(env, 'LAB_ADMIN_KEY_MIN_LENGTH', MIN_ADMIN_KEY_LENGTH, ADMIN_KEY_MIN_LENGTH_FLOOR, ADMIN_KEY_MIN_LENGTH_CEILING, problems);
  const adminKey = (env.LAB_ADMIN_KEY ?? env.ADMIN_KEY ?? '').trim();
  if (!adminKey) problems.push('LAB_ADMIN_KEY: 필요해요');
  else if (!Number.isNaN(adminKeyMinLength) && adminKey.length < adminKeyMinLength) problems.push(`LAB_ADMIN_KEY: ${adminKeyMinLength}자 이상이어야 해요`);
  else if (isPlaceholder(adminKey)) problems.push('LAB_ADMIN_KEY: 예시 값(<...>)을 실제 키로 바꿔 주세요');

  const tokenSecret = (env.TOKEN_SECRET ?? '').trim();
  if (!tokenSecret) problems.push('TOKEN_SECRET: 필요해요');
  else if (tokenSecret.length < MIN_TOKEN_SECRET_LENGTH) problems.push(`TOKEN_SECRET: ${MIN_TOKEN_SECRET_LENGTH}자 이상이어야 해요`);
  else if (isPlaceholder(tokenSecret)) problems.push('TOKEN_SECRET: 예시 값(<...>)을 실제 값으로 바꿔 주세요');
  else if (tokenSecret === adminKey) problems.push('TOKEN_SECRET: LAB_ADMIN_KEY 와 달라야 해요');

  const allowedOrigins = parseOrigins(env.ALLOWED_ORIGIN, problems);
  if (env.ALLOW_LOCALHOST?.trim().toLowerCase() === 'true' && !allowedOrigins.includes(LOCALHOST_ORIGIN)) {
    allowedOrigins.push(LOCALHOST_ORIGIN);
  }
  if (allowedOrigins.length === 0 && !problems.some((p) => p.startsWith('ALLOWED_ORIGIN'))) {
    problems.push('ALLOWED_ORIGIN: GitHub Pages 오리진이 필요해요');
  }

  const tablePrefix = (env.TABLE_PREFIX ?? '').trim();
  if (tablePrefix && !/^[A-Za-z][A-Za-z0-9]{0,15}$/.test(tablePrefix)) problems.push('TABLE_PREFIX: 영문자로 시작하는 영숫자 16자 이하여야 해요');

  const config: Config = {
    adminKey,
    tokenSecret,
    allowedOrigins,
    adminTtlMs: 8 * 60 * 60 * 1000,
    studentTtlMs: 7 * 24 * 60 * 60 * 1000,
    loginMaxAttempts: intSetting(env, 'LOGIN_MAX_ATTEMPTS', 5, 1, 100, problems),
    loginWindowMs: intSetting(env, 'LOGIN_WINDOW_SEC', 60, 1, 3600, problems) * 1000,
    maxBodyBytes: intSetting(env, 'MAX_BODY_BYTES', 16 * 1024, 256, 1024 * 1024, problems),
    maxParticipantsPerClass: intSetting(env, 'MAX_PARTICIPANTS_PER_CLASS', 500, 1, 5000, problems),
    lastSeenMinIntervalMs: intSetting(env, 'LAST_SEEN_MIN_INTERVAL_MS', 2000, 0, 60_000, problems),
    helpMinIntervalMs: intSetting(env, 'HELP_MIN_INTERVAL_MS', 3000, 0, 60_000, problems),
    trustedProxyHops: intSetting(env, 'TRUSTED_PROXY_HOPS', 1, 0, 10, problems),
    labsManifestUrl: env.LABS_MANIFEST_URL?.trim() || null,
    labsManifestPath: env.LABS_MANIFEST_PATH?.trim() || null,
    tablePrefix,
    storage: resolveStorage(env, problems),
    authMode: resolveAuthMode(env, allowedOrigins, problems),
    challengeMinSecondsPerAction: decimalSetting(env, 'CHALLENGE_MIN_SECONDS_PER_ACTION', 0.8, 0, 10, problems),
    userEventRatePerMin: intSetting(env, 'USER_EVENT_RATE_PER_MIN', 120, 1, 100_000, problems),
    userReadRatePerMin: intSetting(env, 'USER_READ_RATE_PER_MIN', 120, 1, 100_000, problems),
    userAccountWriteRatePerHour: intSetting(env, 'USER_ACCOUNT_WRITE_RATE_PER_HOUR', 20, 1, 100_000, problems),
  };

  if (config.labsManifestUrl && !/^https:\/\//i.test(config.labsManifestUrl)) problems.push('LABS_MANIFEST_URL: https URL 이어야 해요');
  if (problems.length) throw new ConfigError(problems);
  return config;
}
