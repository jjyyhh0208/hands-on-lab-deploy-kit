import { clearToken, getToken, isMock, setToken } from './token-store.js';

export { clearToken, getToken, isMock, setToken };
export { hasToken } from './token-store.js';

export const ERROR_MESSAGES = {
  bad_request: '요청 내용을 다시 확인해 주세요.',
  invalid_key: '강사 키가 올바르지 않아요.',
  unauthorized: '로그인이 필요해요.',
  token_expired: '로그인이 만료됐어요. 다시 로그인해 주세요.',
  forbidden: '이 작업을 할 수 있는 권한이 없어요.',
  enrollment_closed: '지금은 참여를 받지 않는 클래스예요.',
  gate_closed: '강사가 아직 이 섹션을 열지 않았어요.',
  class_archived: '종료된 클래스예요.',
  not_found: '찾을 수 없어요.',
  nickname_taken: '이미 사용 중인 닉네임이에요.',
  cursor_mismatch: '진행 상태가 서버와 달라 화면을 다시 맞출게요.',
  attempt_invalid: '이번 도전의 문제 정보가 올바르지 않아요. 새로 시작해 주세요.',
  attempt_expired: '문제를 받은 지 너무 오래됐어요. 새로 시작해 주세요.',
  question_mismatch: '지금 문제가 서버 순서와 달라요. 새로 시작해 주세요.',
  round_invalid: '이번 라운드의 시간 정보가 올바르지 않아요. 새로 시작해 주세요.',
  judge_required: '게임 챌린지는 서버가 라운드를 판정해요.',
  exam_submit_required: '이 챌린지는 시험이에요. 시험지의 답을 한 번에 제출해 주세요.',
  attempt_used: '이미 제출했거나 더 새로운 시험지가 있어요. 새 시험지로 다시 풀어 주세요.',
  game_unavailable: '이 게임 챌린지는 아직 서버 설정이 끝나지 않아 열 수 없어요.',
  section_incomplete: '아직 끝나지 않은 단계가 있어요.',
  rate_limited: '요청이 너무 많아요. 잠시 후 다시 시도해 주세요.',
  server_error: '서버에 문제가 생겼어요. 잠시 후 다시 시도해 주세요.',
  network: '네트워크 연결을 확인해 주세요.',
  timeout: '서버 응답이 늦어요. 잠시 후 다시 시도해 주세요.',
  accounts_disabled: '아직 계정 기능이 준비되지 않았어요.',
  account_delete_disabled: '계정 삭제는 운영자가 도와드려요.',
  auth_unavailable: '로그인 서버에 연결하지 못했어요. 잠시 후 다시 시도해 주세요.',
};

export class ApiError extends Error {
  /** @param {{status:number, code:string, message?:string, data?:object}} init */
  constructor({ status, code, message, data = {} }) {
    super(message || ERROR_MESSAGES[code] || ERROR_MESSAGES.server_error);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.data = data;
  }
  get expected() {
    return this.data.expected;
  }
  get snapshot() {
    return this.data.snapshot;
  }
  /** 429 rate_limited: seconds to wait before sending the same request again. */
  get retryAfterSec() {
    return this.data.retryAfterSec;
  }
}

/*
 * Role `user` bearer tokens are Entra access tokens owned by the browser auth module (assets/js/shared/auth.js, MSAL).
 * They are never written to our storage. A provider is `async ({ forceRefresh }) => string | null`; when none is registered
 * the client falls back to auth.js (loaded lazily) so a page only has to import api-client.
 */
let userTokenProvider = null;
let defaultProviderPromise = null;

async function userToken({ forceRefresh = false } = {}) {
  if (userTokenProvider) return (await userTokenProvider({ forceRefresh })) || null;
  defaultProviderPromise ??= import('./auth.js');
  try {
    return (await (await defaultProviderPromise).auth.getAccessToken({ forceRefresh })) || null;
  } catch {
    return null;
  }
}

const cfg = () => window.HL_CONFIG || {};
const enc = encodeURIComponent;

function buildUrl(base, path, query) {
  const url = new URL(path, base.endsWith('/') ? base : `${base}/`);
  for (const [key, value] of Object.entries(query || {})) {
    if (value !== undefined && value !== null) url.searchParams.set(key, String(value));
  }
  return url;
}

function fail(status, payload) {
  const code = payload?.code || (status >= 500 ? 'server_error' : status === 401 ? 'unauthorized' : 'bad_request');
  const { error, code: _code, ...data } = payload || {};
  return new ApiError({ status, code, message: error, data });
}

async function send(method, path, { token, body, query, timeoutMs }) {
  let result;

  if (isMock()) {
    const { handle } = await import('./mock-api.js');
    result = await handle({ method, path, query: Object.fromEntries(Object.entries(query || {}).filter(([, v]) => v != null)), body: body ?? null, token });
  } else {
    const controller = new AbortController();
    const limit = timeoutMs ?? cfg().timeoutMs ?? 10000;
    const timer = setTimeout(() => controller.abort(), limit);
    try {
      const res = await fetch(buildUrl(cfg().apiBase, path, query), {
        method,
        headers: {
          Accept: 'application/json',
          ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: body !== undefined ? JSON.stringify(body) : undefined,
        credentials: 'omit',
        signal: controller.signal,
      });
      const text = res.status === 204 ? '' : await res.text();
      let parsed = null;
      if (text) {
        try {
          parsed = JSON.parse(text);
        } catch {
          parsed = null;
        }
      }
      result = { status: res.status, body: parsed };
    } catch (cause) {
      throw new ApiError({
        status: 0,
        code: cause?.name === 'AbortError' ? 'timeout' : 'network',
        data: { cause: String(cause) },
      });
    } finally {
      clearTimeout(timer);
    }
  }
  return result;
}

async function call(method, path, options = {}) {
  const { role = null } = options;
  const isUser = role === 'user';
  const token = isUser ? await userToken() : role ? getToken(role) : null;
  /* A user call without any token never leaves the browser: same outcome as a 401 from the server. */
  let result = isUser && !token ? { status: 401, body: { code: 'unauthorized' } } : await send(method, path, { ...options, token });

  /* The Entra access token may have expired between acquireTokenSilent and the server: refresh once and resend (a 401 means nothing was processed). */
  if (isUser && token && result.status === 401) {
    const fresh = await userToken({ forceRefresh: true });
    if (fresh && fresh !== token) result = await send(method, path, { ...options, token: fresh });
  }

  if (result.status >= 200 && result.status < 300) return result.body;

  /* The Functions API answers 403 `forbidden` for a valid token of the wrong role (e.g. a student token on /api/admin/*).
     For this client that is the same as "not signed in as <role>": drop the token and treat it as 401. */
  const wrongRole = role && result.status === 403 && result.body?.code === 'forbidden';
  if ((result.status === 401 || wrongRole) && role) {
    if (!isUser) clearToken(role); // user tokens belong to the auth module (MSAL), not to our storage
    window.dispatchEvent(new CustomEvent('hl:unauthorized', { detail: { role } }));
  }
  throw wrongRole ? fail(401, { code: 'unauthorized' }) : fail(result.status, result.body);
}

/**
 * Same surface for live and mock mode (switch: window.HL_CONFIG.apiBase empty => mock).
 * Every method resolves with the parsed JSON body or throws ApiError { status, code, message, data }.
 */
export const api = {
  mode: () => (isMock() ? 'mock' : 'live'),
  /** Mock-only dev helpers: const m = await api.devtools(); await m.seedDemo(); m.simulate(). */
  devtools: () => import('./mock-api.js'),

  admin: {
    async login(key) {
      const res = await call('POST', '/api/admin/login', { body: { key } });
      setToken('admin', res.token, res.expiresAt);
      return res;
    },
    logout: () => clearToken('admin'),
    listClasses: ({ archived = false } = {}) => call('GET', '/api/admin/classes', { role: 'admin', query: { archived } }),
    createClass: ({ title, labId }) => call('POST', '/api/admin/classes', { role: 'admin', body: { title, labId } }),
    updateClass: (id, patch) => call('PATCH', `/api/admin/classes/${enc(id)}`, { role: 'admin', body: patch }),
    getClass: (id) => call('GET', `/api/admin/classes/${enc(id)}`, { role: 'admin' }),
    removeParticipant: (classId, participantId) =>
      call('DELETE', `/api/admin/classes/${enc(classId)}/participants/${enc(participantId)}`, { role: 'admin' }),
    resetParticipant: (classId, participantId) =>
      call('POST', `/api/admin/classes/${enc(classId)}/participants/${enc(participantId)}/reset`, { role: 'admin' }),
    /** The instructor answers a raised hand. Resolves { participant }; idempotent. */
    resolveHelp: (classId, participantId) =>
      call('POST', `/api/admin/classes/${enc(classId)}/participants/${enc(participantId)}/help/resolve`, { role: 'admin' }),

    /* ── challenge mode (docs/api-contract.md "계정 · 챌린지 · 포인트" 5절; same instructor-key token) ── */
    /** { users:{total,activeLast7d}, challenges:[…], pointsDistribution, serverTime }. Poll no faster than every 5 s. */
    challengeStats: () => call('GET', '/api/admin/challenges/stats', { role: 'admin' }),
    /**
     * The anonymous usage report (api/src/report.ts; counts only — no e-mail, nickname or user id). { from, to } are KST dates 'YYYY-MM-DD' (inclusive, both optional).
     * Resolves { version, generatedAt, generatedAtKst, period, totals, timeline, challenges, questions, distributions, events }.
     */
    report: ({ from, to } = {}) => call('GET', '/api/admin/report', { role: 'admin', query: { from: from || undefined, to: to || undefined } }),
    /** { query, sort: 'lastSeenAt'|'createdAt'|'points'|'email', limit (1~100), cursor, prize: 'received'|'pending' } → { users, matched, prizeCounts, nextCursor, serverTime } */
    listUsers: ({ query, sort, limit, cursor, prize } = {}) =>
      call('GET', '/api/admin/users', { role: 'admin', query: { query: query?.trim() || undefined, sort, limit, cursor, prize: prize || undefined } }),
    getUser: (id) => call('GET', `/api/admin/users/${enc(id)}`, { role: 'admin' }),
    /** The on-site prize hand-out of a user (admin only, never in a student response): { prize: { received, receivedAt, note, updatedAt }, serverTime }. */
    getUserPrize: (id) => call('GET', `/api/admin/users/${enc(id)}/prize`, { role: 'admin' }),
    /** Partial save: `received` (checkbox) and/or `note` (memo, ≤ 500 chars). Only the fields sent change; resolves like getUserPrize. */
    saveUserPrize: (id, patch) => call('PATCH', `/api/admin/users/${enc(id)}/prize`, { role: 'admin', body: patch }),
    /** Resets the current run; revokePoints: true also deletes the ledger row (points revoked, completed → false). Resolves like getUser. */
    resetUserChallenge: (id, challengeId, { revokePoints = false } = {}) =>
      call('POST', `/api/admin/users/${enc(id)}/challenges/${enc(challengeId)}/reset`, { role: 'admin', body: { revokePoints: revokePoints === true } }),
    /** 204; the user's users/challengeprogress/pointledger rows are removed. */
    removeUser: (id) => call('DELETE', `/api/admin/users/${enc(id)}`, { role: 'admin' }),
    /** Optional endpoint: a server without it answers 404 not_found. Resolves { challenge: { id, title, points, published } }. */
    setChallengePublished: (id, published) => call('PATCH', `/api/admin/challenges/${enc(id)}`, { role: 'admin', body: { published } }),
  },

  /** Accounts: Bearer = Entra access token (role 'user'), supplied by auth.js or api.auth.setTokenProvider(). */
  account: {
    /** { user:{id,email,nickname,createdAt,lastLoginAt}, points:{total,challengesCompleted}, serverTime }. The first call creates the user (JIT). */
    get: () => call('GET', '/api/account', { role: 'user' }),
    /** { nickname } (1~20 chars). Resolves like get(). */
    update: ({ nickname }) => call('PATCH', '/api/account', { role: 'user', body: { nickname } }),
  },

  challenges: {
    /** { challenges: ChallengeItem[] (order asc), points:{total}, serverTime } */
    list: () => call('GET', '/api/challenges', { role: 'user' }),
    /** ChallengeSnapshot { challenge, cursor, points:{total}, serverTime } */
    get: (id) => call('GET', `/api/challenges/${enc(id)}`, { role: 'user' }),
    /**
     * event: 'action' | 'miss' | 'hint' (no sectionComplete). Send sequentially (await each call). Resolves ChallengeSnapshot,
     * plus `completion` on the request that finished the run. 409 cursor_mismatch carries e.expected and e.snapshot (ChallengeSnapshot).
     * Game challenges (docs/game-challenge.md): `action` with { attempt, question, lane } — the server judges the round and adds
     * `judge: { correct, answer?, explanation?, study? }` (a wrong answer: the right choice, the explanation ending with why the picked choice is not it, and
     * `study` = where to read more; a game with `reveal: after` sends answer/explanation only with a right answer); a wrong
     * answer resets the run to round 1. `lane` is the position on screen (choice index unless the game shuffles the choices).
     */
    progress: (id, { stepId, actionIndex, event, sectionId, attempt, question, lane, ticket, timeout }) =>
      call('POST', `/api/challenges/${enc(id)}/progress`, {
        role: 'user',
        body: {
          ...(sectionId ? { sectionId } : {}),
          stepId,
          actionIndex,
          event,
          ...(attempt !== undefined ? { attempt, question, lane, ...(ticket !== undefined ? { ticket } : {}), ...(timeout ? { timeout: true } : {}) } : {}),
        },
      }),
    /** Game challenges: a new play-through → { attempt (signed, send it back with every round), order: [question id …], layout? (shuffled choices per round), rounds, serverTime }. */
    gameAttempt: (id) => call('POST', `/api/challenges/${enc(id)}/game/attempt`, { role: 'user' }),
    /**
     * Games with a time limit (`game.maxSecondsPerRound`): the countdown of round `round` (1-based) starts → { ticket, maxSeconds, serverTime }. Send the ticket with the
     * judged round (progress `ticket`); the server measures the limit from the moment it issued it (docs/game-challenge.md "라운드 시간 제한").
     */
    gameRound: (id, { attempt, round, question }) => call('POST', `/api/challenges/${enc(id)}/game/round`, { role: 'user', body: { attempt, round, question } }),
    /**
     * Exam challenges (docs/exam-challenge.md): a new paper → { attempt (signed, send it back when handing in), bundles: [bundle id …] (passage groups in paper order),
     * questions: [question id …] (the paper's questions in order), rounds, serverTime }. `previous` (the token of the paper before) keeps its composition from coming up again.
     */
    examAttempt: (id, { previous } = {}) => call('POST', `/api/challenges/${enc(id)}/exam/attempt`, { role: 'user', ...(previous ? { body: { previous } } : {}) }),
    /**
     * Exam challenges: hands the paper in — answers: one choice index (0–4) or null per question of the paper. Resolves the ChallengeSnapshot plus
     * `result: { correct, total, score, items: [{ n, qid, chosen, answer, correct, explanation }], sources: [{ title, questions }], credit: { awarded, pointsAwarded, totalPoints, reason? }, replayed? }`.
     * 409 attempt_used: this paper (or a newer one) was already handed in.
     */
    examSubmit: (id, { attempt, answers }) => call('POST', `/api/challenges/${enc(id)}/exam/submit`, { role: 'user', body: { attempt, answers } }),
    /**
     * Game challenges: warms the way to the judge endpoint — DNS, TLS and the CORS preflight the browser caches per URL — with a request the server
     * refuses at once (no sign-in, nothing is counted). Resolves how many ms it took (never rejects): the first guess of the round-trip time.
     */
    warm: async (id) => {
      if (isMock()) return 0; // no network in the in-browser mock
      const started = performance.now();
      try {
        await send('POST', `/api/challenges/${enc(id)}/progress`, { token: 'warm-up', body: {}, timeoutMs: 8000 });
      } catch {}
      return Math.round(performance.now() - started);
    },
    /** Resets the current run only; the completion record and points stay. */
    restart: (id) => call('POST', `/api/challenges/${enc(id)}/restart`, { role: 'user' }),
  },

  auth: {
    /** Registers `async ({ forceRefresh }) => accessToken | null` as the source of role-'user' bearer tokens (null/undefined restores the auth.js default). */
    setTokenProvider(fn) {
      userTokenProvider = typeof fn === 'function' ? fn : null;
    },
  },

  classes: {
    listOpen: () => call('GET', '/api/classes/open'),
    async join(classId, nickname) {
      const res = await call('POST', `/api/classes/${enc(classId)}/join`, { body: { nickname } });
      setToken('student', res.token, res.expiresAt);
      return res;
    },
  },

  me: {
    get: () => call('GET', '/api/me', { role: 'student' }),
    /** event: 'action' | 'miss' | 'hint' | 'sectionComplete'. Send sequentially (await each call). */
    progress: ({ sectionId, stepId, actionIndex, event }) =>
      call('POST', '/api/me/progress', { role: 'student', body: { sectionId, stepId, actionIndex, event } }),
    restart: () => call('POST', '/api/me/restart', { role: 'student' }),
    /** Raise (true) or lower (false) the hand. Resolves { help, serverTime }; idempotent; 429 rate_limited carries data.retryAfterSec. Never affects progress. */
    help: (raised) => call('POST', '/api/me/help', { role: 'student', body: { raised } }),
    leave: () => clearToken('student'),
  },
};

/* Grouped aliases (the same functions) so callers can write api.admin.users.list() / api.admin.challenges.stats() / api.account.patch(). */
api.account.patch = api.account.update;
api.admin.challenges = { stats: api.admin.challengeStats, setPublished: api.admin.setChallengePublished };
api.admin.users = { list: api.admin.listUsers, get: api.admin.getUser, delete: api.admin.removeUser, resetChallenge: api.admin.resetUserChallenge, getPrize: api.admin.getUserPrize, savePrize: api.admin.saveUserPrize };
