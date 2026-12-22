import { app, type HttpRequest, type HttpResponseInit } from '@azure/functions';
import { createApp, type App } from '../app';
import { createUserTokenVerifier } from '../auth/index';
import { ConfigError, loadConfig } from '../config';
import { describe } from '../handlers/health';
import { clientIp, readLimitedBody, type ApiRequest, type ByteStream } from '../http';
import { createCatalog } from '../labs';
import { createStore } from '../store';

const log = (message: string, detail?: unknown) => console.error(detail === undefined ? message : `${message} — ${typeof detail === 'string' ? detail : describe(detail)}`);

let booting: Promise<App> | null = null;
let reportedConfigError = false;

function boot(): Promise<App> {
  booting ??= (async () => {
    const config = loadConfig(process.env);
    const store = createStore(config);
    await store.init();
    return createApp({ config, store, catalog: createCatalog(config), userVerifier: createUserTokenVerifier(process.env), log });
  })().catch((error) => {
    booting = null;
    throw error;
  });
  return booting;
}

async function toApiRequest(request: HttpRequest, instance: App, hops: number): Promise<ApiRequest> {
  const url = new URL(request.url);
  const headers: Record<string, string> = {};
  request.headers.forEach((value, key) => {
    headers[key.toLowerCase()] = value;
  });
  const method = request.method.toUpperCase();
  const hasBody = method !== 'GET' && method !== 'HEAD' && method !== 'OPTIONS';
  const { text, tooLarge } = hasBody
    ? await readLimitedBody(request.body as ByteStream | null, Number(headers['content-length'] ?? 0), instance.maxBodyBytes)
    : { text: null, tooLarge: false };
  return {
    method,
    path: url.pathname,
    query: Object.fromEntries(url.searchParams),
    headers,
    body: text,
    bodyTooLarge: tooLarge,
    ip: clientIp(headers, undefined, hops),
  };
}

const serverError = (): HttpResponseInit => ({
  status: 500,
  headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  body: JSON.stringify({ error: '서버에 문제가 생겼어요. 잠시 후 다시 시도해 주세요.', code: 'server_error' }),
});

async function handler(request: HttpRequest): Promise<HttpResponseInit> {
  try {
    const instance = await boot();
    const hops = Number(process.env.TRUSTED_PROXY_HOPS ?? 1);
    const response = await instance.handle(await toApiRequest(request, instance, Number.isInteger(hops) ? hops : 1));
    return { status: response.status, headers: response.headers, body: response.body };
  } catch (error) {
    if (error instanceof ConfigError) {
      if (!reportedConfigError) {
        reportedConfigError = true;
        log('서버 설정 오류 — 앱 설정을 확인하세요', error.problems.join('; '));
      }
    } else {
      log('boot/handler failure', error);
    }
    return serverError();
  }
}

const ROUTES: [name: string, route: string][] = [
  ['health', 'api/health'],
  ['adminLogin', 'api/admin/login'],
  ['adminClasses', 'api/admin/classes'],
  ['adminClass', 'api/admin/classes/{id}'],
  ['adminParticipant', 'api/admin/classes/{id}/participants/{pid}'],
  ['adminParticipantReset', 'api/admin/classes/{id}/participants/{pid}/reset'],
  ['adminParticipantHelpResolve', 'api/admin/classes/{id}/participants/{pid}/help/resolve'],
  ['classesOpen', 'api/classes/open'],
  ['classJoin', 'api/classes/{id}/join'],
  ['me', 'api/me'],
  ['meProgress', 'api/me/progress'],
  ['meRestart', 'api/me/restart'],
  ['meHelp', 'api/me/help'],
  ['account', 'api/account'],
  ['challenges', 'api/challenges'],
  ['challenge', 'api/challenges/{id}'],
  ['challengeProgress', 'api/challenges/{id}/progress'],
  ['challengeRestart', 'api/challenges/{id}/restart'],
  ['challengeGameAttempt', 'api/challenges/{id}/game/attempt'],
  ['challengeGameRound', 'api/challenges/{id}/game/round'],
  ['challengeExamAttempt', 'api/challenges/{id}/exam/attempt'],
  ['challengeExamSubmit', 'api/challenges/{id}/exam/submit'],
  ['adminChallengeStats', 'api/admin/challenges/stats'],
  ['adminChallenge', 'api/admin/challenges/{id}'],
  ['adminReport', 'api/admin/report'],
  ['adminUsers', 'api/admin/users'],
  ['adminUser', 'api/admin/users/{id}'],
  ['adminUserPrize', 'api/admin/users/{id}/prize'],
  ['adminUserChallengeReset', 'api/admin/users/{id}/challenges/{cid}/reset'],
];

// host.json sets routePrefix "" because the Functions host reserves any route starting with "admin"; the "api/" prefix lives here instead.
// Every route accepts all methods so the shared router answers CORS preflights and 405s with the JSON error shape.
for (const [name, route] of ROUTES) {
  app.http(name, { route, methods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'], authLevel: 'anonymous', handler });
}

// Unknown /api/* paths and unsupported verbs still get the JSON error shape (404/405) instead of an empty platform 404.
app.http('fallback', { route: 'api/{*rest}', methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'], authLevel: 'anonymous', handler });
