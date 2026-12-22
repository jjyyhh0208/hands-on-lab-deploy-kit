import { requireRole } from './auth';
import type { UserTokenVerifier } from './auth/index';
import type { Config } from './config';
import { ConfigError } from './config';
import type { Ctx } from './context';
import * as account from './handlers/account';
import * as adminUsers from './handlers/admin-users';
import * as admin from './handlers/admin';
import * as challenges from './handlers/challenges';
import { describe, health } from './handlers/health';
import * as me from './handlers/me';
import * as pub from './handlers/public';
import { report } from './handlers/report';
import { accountsDisabled, forbidden, HttpError, type ApiRequest, type ApiResponse, type Reply } from './http';
import type { LabCatalog } from './labs';
import type { Store } from './store/types';

type Handler = (ctx: Ctx, req: ApiRequest, params: string[]) => Promise<Reply>;

interface Route {
  method: string;
  pattern: RegExp;
  handler: Handler;
  /** Role checked by the router before the handler runs. User routes authenticate inside the handler (requireUser). */
  auth?: 'admin' | 'student';
  /** Account/challenge endpoints: 404 accounts_disabled while AUTH_MODE is unset. */
  accounts?: boolean;
}

const SEG = '([^/]+)';

const ROUTES: Route[] = [
  { method: 'GET', pattern: /^\/api\/health$/, handler: (ctx) => health(ctx) },
  { method: 'POST', pattern: /^\/api\/admin\/login$/, handler: admin.login },
  { method: 'GET', pattern: /^\/api\/admin\/classes$/, handler: admin.listClasses, auth: 'admin' },
  { method: 'POST', pattern: /^\/api\/admin\/classes$/, handler: admin.createClass, auth: 'admin' },
  { method: 'GET', pattern: new RegExp(`^/api/admin/classes/${SEG}$`), handler: admin.getClass, auth: 'admin' },
  { method: 'PATCH', pattern: new RegExp(`^/api/admin/classes/${SEG}$`), handler: admin.patchClass, auth: 'admin' },
  { method: 'DELETE', pattern: new RegExp(`^/api/admin/classes/${SEG}/participants/${SEG}$`), handler: admin.deleteParticipant, auth: 'admin' },
  { method: 'POST', pattern: new RegExp(`^/api/admin/classes/${SEG}/participants/${SEG}/reset$`), handler: admin.resetParticipant, auth: 'admin' },
  { method: 'POST', pattern: new RegExp(`^/api/admin/classes/${SEG}/participants/${SEG}/help/resolve$`), handler: admin.resolveHelp, auth: 'admin' },
  { method: 'GET', pattern: /^\/api\/classes\/open$/, handler: (ctx) => pub.listOpen(ctx) },
  { method: 'POST', pattern: new RegExp(`^/api/classes/${SEG}/join$`), handler: pub.join },
  { method: 'GET', pattern: /^\/api\/me$/, handler: me.me, auth: 'student' },
  { method: 'POST', pattern: /^\/api\/me\/progress$/, handler: me.progress, auth: 'student' },
  { method: 'POST', pattern: /^\/api\/me\/restart$/, handler: me.restart, auth: 'student' },
  { method: 'POST', pattern: /^\/api\/me\/help$/, handler: me.help, auth: 'student' },

  // accounts · challenges · points (docs/api-contract.md "계정 · 챌린지 · 포인트")
  { method: 'GET', pattern: /^\/api\/account$/, handler: account.get, accounts: true },
  { method: 'PATCH', pattern: /^\/api\/account$/, handler: account.patch, accounts: true },
  { method: 'DELETE', pattern: /^\/api\/account$/, handler: account.remove, accounts: true },
  { method: 'GET', pattern: /^\/api\/challenges$/, handler: challenges.list, accounts: true },
  { method: 'GET', pattern: new RegExp(`^/api/challenges/${SEG}$`), handler: challenges.get, accounts: true },
  { method: 'POST', pattern: new RegExp(`^/api/challenges/${SEG}/progress$`), handler: challenges.progress, accounts: true },
  { method: 'POST', pattern: new RegExp(`^/api/challenges/${SEG}/restart$`), handler: challenges.restart, accounts: true },
  { method: 'POST', pattern: new RegExp(`^/api/challenges/${SEG}/game/attempt$`), handler: challenges.gameAttempt, accounts: true },
  { method: 'POST', pattern: new RegExp(`^/api/challenges/${SEG}/game/round$`), handler: challenges.gameRound, accounts: true },
  { method: 'POST', pattern: new RegExp(`^/api/challenges/${SEG}/exam/attempt$`), handler: challenges.examAttempt, accounts: true },
  { method: 'POST', pattern: new RegExp(`^/api/challenges/${SEG}/exam/submit$`), handler: challenges.examSubmit, accounts: true },
  { method: 'GET', pattern: /^\/api\/admin\/challenges\/stats$/, handler: (ctx) => adminUsers.stats(ctx), auth: 'admin', accounts: true },
  { method: 'GET', pattern: /^\/api\/admin\/report$/, handler: report, auth: 'admin', accounts: true },
  { method: 'PATCH', pattern: new RegExp(`^/api/admin/challenges/${SEG}$`), handler: adminUsers.patchChallenge, auth: 'admin', accounts: true },
  { method: 'GET', pattern: /^\/api\/admin\/users$/, handler: adminUsers.listUsers, auth: 'admin', accounts: true },
  { method: 'GET', pattern: new RegExp(`^/api/admin/users/${SEG}$`), handler: adminUsers.getUser, auth: 'admin', accounts: true },
  { method: 'DELETE', pattern: new RegExp(`^/api/admin/users/${SEG}$`), handler: adminUsers.deleteUser, auth: 'admin', accounts: true },
  { method: 'GET', pattern: new RegExp(`^/api/admin/users/${SEG}/prize$`), handler: adminUsers.getPrize, auth: 'admin', accounts: true },
  { method: 'PATCH', pattern: new RegExp(`^/api/admin/users/${SEG}/prize$`), handler: adminUsers.patchPrize, auth: 'admin', accounts: true },
  { method: 'POST', pattern: new RegExp(`^/api/admin/users/${SEG}/challenges/${SEG}/reset$`), handler: adminUsers.resetChallenge, auth: 'admin', accounts: true },
];

const ALLOWED_METHODS = 'GET, POST, PATCH, DELETE, OPTIONS';

export interface AppDeps {
  config: Config;
  store: Store;
  catalog: LabCatalog;
  /** From createUserTokenVerifier(env) in ./auth (auth-entra). Ignored while AUTH_MODE is unset. */
  userVerifier?: UserTokenVerifier | null;
  now?: () => number;
  log?: (message: string, detail?: unknown) => void;
}

export interface App {
  readonly maxBodyBytes: number;
  handle(req: ApiRequest): Promise<ApiResponse>;
}

function decodeParam(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return '';
  }
}

export function createApp(deps: AppDeps): App {
  const authMode = deps.config.authMode;
  const userVerifier = authMode === 'off' ? null : (deps.userVerifier ?? null);
  if (authMode !== 'off' && !userVerifier) {
    throw new ConfigError([`AUTH_MODE=${authMode}: 사용자 토큰 검증기를 만들 수 없어요 (createUserTokenVerifier 가 null 을 돌려줬어요)`]);
  }
  const ctx: Ctx = {
    config: deps.config,
    store: deps.store,
    catalog: deps.catalog,
    userVerifier,
    now: deps.now ?? Date.now,
    log: deps.log ?? (() => undefined),
  };
  if (authMode === 'dev') ctx.log('경고: AUTH_MODE=dev — 개발/테스트용 사용자 토큰을 받아요. 운영에서는 절대 켜지 마세요.');

  const corsHeaders = (origin: string | undefined): Record<string, string> =>
    origin && ctx.config.allowedOrigins.includes(origin) ? { 'Access-Control-Allow-Origin': origin, Vary: 'Origin' } : { Vary: 'Origin' };

  const json = (status: number, body: unknown, extra: Record<string, string>): ApiResponse => ({
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      ...extra,
    },
    body: JSON.stringify(body),
  });

  const fail = (error: HttpError, cors: Record<string, string>) =>
    json(error.status, { error: error.message, code: error.code, ...error.extra }, { ...cors, ...error.headers });

  /** Admin/student routes: a *valid* user JWT is a role mismatch (403); everything else keeps the existing 401 behaviour. */
  async function authorize(role: 'admin' | 'student', req: ApiRequest): Promise<void> {
    try {
      requireRole(req, ctx.config, role, ctx.now());
    } catch (error) {
      if (error instanceof HttpError && error.status === 401 && ctx.userVerifier) {
        const token = /^Bearer\s+(\S+)$/i.exec((req.headers.authorization ?? '').trim())?.[1];
        if (token && token.length <= 8192 && token.split('.').length === 3) {
          const valid = await ctx.userVerifier.verify(token, ctx.now()).then(
            () => true,
            () => false,
          );
          if (valid) throw forbidden();
        }
      }
      throw error;
    }
  }

  async function dispatch(req: ApiRequest, cors: Record<string, string>): Promise<ApiResponse> {
    const method = req.method.toUpperCase();
    const path = req.path.length > 1 ? req.path.replace(/\/+$/, '') : req.path;

    let allowed: string[] = [];
    for (const route of ROUTES) {
      const match = route.pattern.exec(path);
      if (!match) continue;
      if (route.method !== method) {
        allowed.push(route.method);
        continue;
      }

      const length = Number(req.headers['content-length'] ?? 0);
      if (req.bodyTooLarge || length > ctx.config.maxBodyBytes || (req.body !== null && Buffer.byteLength(req.body, 'utf8') > ctx.config.maxBodyBytes)) {
        throw new HttpError(413, 'bad_request', '요청 본문이 너무 커요.');
      }
      if (req.body !== null && req.body.trim() !== '' && !/\bjson\b/i.test(req.headers['content-type'] ?? '')) {
        throw new HttpError(415, 'bad_request', 'Content-Type 은 application/json 이어야 해요.');
      }

      if (route.accounts && ctx.config.authMode === 'off') throw accountsDisabled();
      if (route.auth) await authorize(route.auth, req);
      const params = match.slice(1).map(decodeParam);
      const result = await route.handler(ctx, req, params);
      if (result.body === undefined) return { status: result.status, headers: { 'Cache-Control': 'no-store', ...cors } };
      return json(result.status, result.body, cors);
    }

    allowed = [...new Set(allowed)];
    if (allowed.length > 0) {
      throw new HttpError(405, 'bad_request', '허용되지 않는 메서드예요.', {}, { Allow: `${allowed.join(', ')}, OPTIONS` });
    }
    throw new HttpError(404, 'not_found', '존재하지 않는 API 예요.');
  }

  return {
    maxBodyBytes: ctx.config.maxBodyBytes,
    async handle(req) {
      const origin = req.headers.origin;
      const cors = corsHeaders(origin);

      if (req.method.toUpperCase() === 'OPTIONS') {
        if (origin && !ctx.config.allowedOrigins.includes(origin)) {
          return json(403, { error: '허용되지 않은 출처예요.', code: 'forbidden' }, { Vary: 'Origin' });
        }
        return {
          status: 204,
          headers: {
            ...cors,
            'Access-Control-Allow-Methods': ALLOWED_METHODS,
            'Access-Control-Allow-Headers': 'Authorization, Content-Type',
            'Access-Control-Max-Age': '600',
            'Cache-Control': 'no-store',
          },
        };
      }

      try {
        return await dispatch(req, cors);
      } catch (error) {
        if (error instanceof HttpError) return fail(error, cors);
        ctx.log(`unhandled error on ${req.method} ${req.path}`, describe(error));
        return fail(new HttpError(500, 'server_error', '서버에 문제가 생겼어요. 잠시 후 다시 시도해 주세요.'), cors);
      }
    },
  };
}
