/*
 * In-browser implementation of docs/api-contract.md (same paths, JSON and error codes).
 * Used automatically when window.HL_CONFIG.apiBase is empty. State lives in localStorage
 * (key hl.mock.db.v1) so an admin tab and a student tab on the same origin see each other.
 * Admin key in mock mode: window.HL_CONFIG.mockAdminKey (default "demo").
 * Debug handle: window.HL_MOCK = { reset, seedDemo, simulate, dump, seedChallengeDemo, seedReportDemo, setActivity, completeChallenge, setChallengeProgress, userTokenFor, userIdFor }.
 * Accounts (docs/api-contract.md "계정 · 챌린지 · 포인트"): user tokens are `mkj.<payload>.mock` (see userTokenFor; auth.js mints them on mock
 * sign-in), HL_CONFIG.mockChallengeMinSecondsPerAction (default 0.8; 0 = off) is the `too_fast` floor and HL_CONFIG.mockAccounts === 'off'
 * answers 404 accounts_disabled. Not mocked: per-user rate limits.
 */

import { buildReport, kstDate, periodOf } from './mock-report.js';

const ROOT = new URL('../../../', import.meta.url);
const DB_KEY = 'hl.mock.db.v1';
const ADMIN_TTL_MS = 8 * 60 * 60 * 1000;
const STUDENT_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const STATUSES = ['not_started', 'working', 'waiting_gate', 'ready', 'finished'];
const EVENTS = ['action', 'miss', 'hint', 'sectionComplete'];

let memoryDb = null;
let manifestPromise = null;

/*
 * Every handler is read-modify-write on the whole DB with an `await` in the middle, and several tabs of one browser share
 * that DB (instructor tab + student tab). Without a lock a tab could save a snapshot it read a moment before another tab's
 * write and silently undo it (a gate flip, a login session, a progress step). A Web Lock (same origin, across tabs)
 * serialises the handlers. Falls back to no lock where Web Locks are unavailable (e.g. file://, which cannot run the app anyway).
 */
export const DB_LOCK = 'hl.mock.db.lock';
const withDbLock = (fn) => (typeof navigator !== 'undefined' && navigator.locks?.request ? navigator.locks.request(DB_LOCK, fn) : fn());

class HttpError extends Error {
  constructor(status, code, message, extra = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.extra = extra;
  }
}

const rid = (prefix) => prefix + Math.random().toString(36).slice(2, 10);
const nowIso = (t = Date.now()) => new Date(t).toISOString();
const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));

/* users/challengeProgress/pointLedger/challengeConfig/userPrizes back the accounts extension (docs/api-contract.md "계정 · 챌린지 · 포인트"). userActivity is the time-ordered log (api/src/activity.ts) that the report reads. */
const fresh = () => ({ classes: {}, participants: {}, sessions: {}, users: {}, challengeProgress: {}, pointLedger: {}, challengeConfig: {}, userPrizes: {}, userActivity: [] });
const withAccountTables = (db) => Object.assign(fresh(), db);
function loadDb() {
  try {
    const raw = localStorage.getItem(DB_KEY);
    if (raw) return withAccountTables(JSON.parse(raw));
  } catch {}
  return withAccountTables(memoryDb ?? fresh());
}
function saveDb(db) {
  memoryDb = db;
  try {
    localStorage.setItem(DB_KEY, JSON.stringify(db));
  } catch {}
}

async function loadManifest() {
  manifestPromise ??= fetch(new URL('labs/index.json', ROOT), { cache: 'no-cache' }).then((r) => {
    if (!r.ok) throw new HttpError(500, 'server_error', 'labs/index.json 을 읽을 수 없어요.');
    return r.json();
  });
  return manifestPromise;
}

async function outlineOf(labId) {
  const manifest = await loadManifest();
  const lab = manifest.labs.find((l) => l.id === labId);
  if (!lab) return null;
  const flat = [];
  const sections = lab.sections.map((s) => {
    const start = flat.length;
    for (const step of s.steps) {
      for (let i = 0; i < step.actions; i++) flat.push({ sectionId: s.id, stepId: step.id, actionIndex: i });
    }
    return { id: s.id, title: s.title, start, total: flat.length - start };
  });
  return { lab, flat, sections };
}

/* ───────── views ───────── */

function cursorOf(done, outline) {
  const hit = outline.flat[done];
  return hit ? { ...hit } : null;
}

const HELP_MIN_INTERVAL_MS = () => Number(window.HL_CONFIG?.mockHelpMinIntervalMs ?? 3000);
const isRaised = (p) => p.helpRaised === true;

/** Hand-raise state as the API shows it (docs/api-contract.md "help"); records written before the feature have no fields. */
function helpView(p) {
  const raised = isRaised(p);
  return {
    raised,
    ...(raised && p.helpSince ? { since: nowIso(p.helpSince) } : {}),
    ...(raised && p.helpSectionId ? { sectionId: p.helpSectionId } : {}),
    ...(raised && p.helpStepId ? { stepId: p.helpStepId } : {}),
    count: p.helpCount ?? 0,
    ...(p.helpResolvedAt ? { lastResolvedAt: nowIso(p.helpResolvedAt) } : {}),
  };
}

/** Lowers the hand; the cumulative count, the instructor's last resolve and the rate-limit anchor stay. */
const lowerHand = (p) => Object.assign(p, { helpRaised: false, helpSince: 0, helpSectionId: '', helpStepId: '' });
const clearHelp = (p) => Object.assign(p, { helpRaised: false, helpCount: 0, helpSince: 0, helpSectionId: '', helpStepId: '', helpResolvedAt: 0, helpChangedAt: 0 });
function raiseHand(p, cursor, at = Date.now()) {
  Object.assign(p, { helpRaised: true, helpCount: (p.helpCount ?? 0) + 1, helpSince: at, helpSectionId: cursor?.sectionId ?? '', helpStepId: cursor?.stepId ?? '', helpChangedAt: at });
}

function participantView(p, cls, outline, now = Date.now()) {
  const total = outline.flat.length;
  const done = clamp(p.done, 0, total);
  const cursor = cursorOf(done, outline);
  const sections = {};
  const completed = [];
  for (const s of outline.sections) {
    const d = clamp(done - s.start, 0, s.total);
    sections[s.id] = { doneActions: d, totalActions: s.total, completed: d === s.total };
    if (d === s.total) completed.push(s.id);
  }
  let status;
  if (!cursor) status = 'finished';
  else if (!cls.gates[cursor.sectionId]) status = 'waiting_gate';
  else if (done === 0) status = 'not_started';
  else if (sections[cursor.sectionId].doneActions === 0) status = 'ready';
  else status = 'working';

  return {
    id: p.id,
    nickname: p.nickname,
    status,
    joinedAt: nowIso(p.joinedAt),
    cursor,
    progress: { doneActions: done, totalActions: total, percent: total ? Math.round((done / total) * 100) : 0, sections },
    metrics: {
      misses: p.misses,
      hints: p.hints,
      lastSeenAt: nowIso(p.lastSeenAt ?? p.joinedAt),
      currentSectionId: cursor?.sectionId ?? null,
      currentStepId: cursor?.stepId ?? null,
      completedSections: completed,
    },
    help: helpView(p),
  };
}

const classPublic = (cls, outline) => ({
  id: cls.id,
  title: cls.title,
  labId: cls.labId,
  labTitle: cls.labTitle,
  labVersion: cls.labVersion,
  enrollmentOpen: cls.enrollmentOpen,
  archived: cls.archived,
  gates: { ...cls.gates },
  sections: outline.sections.map((s) => ({ id: s.id, title: s.title })),
});

function classAdmin(db, cls, outline, now) {
  const members = Object.values(db.participants).filter((p) => p.classId === cls.id);
  const statusCounts = Object.fromEntries(STATUSES.map((s) => [s, 0]));
  for (const p of members) statusCounts[participantView(p, cls, outline, now).status]++;
  return {
    ...classPublic(cls, outline),
    createdAt: nowIso(cls.createdAt),
    updatedAt: nowIso(cls.updatedAt),
    participantCount: members.length,
    helpCount: members.filter(isRaised).length,
    statusCounts,
  };
}

/* ───────── auth ───────── */

function authenticate(db, token, role) {
  if (!token) throw new HttpError(401, 'unauthorized', '로그인이 필요해요.');
  const claims = decodeUserToken(token);
  if (claims) {
    // a valid user token on an admin/student route is a role mismatch (403), like the real API
    if (claims.exp * 1000 <= Date.now()) throw new HttpError(401, 'token_expired', '로그인이 만료됐어요. 다시 로그인해 주세요.');
    throw new HttpError(403, 'forbidden', '이 작업을 할 수 있는 권한이 없어요.');
  }
  const session = db.sessions[token];
  if (!session || session.role !== role) throw new HttpError(401, 'unauthorized', '로그인이 필요해요.');
  if (session.exp <= Date.now()) {
    delete db.sessions[token];
    saveDb(db);
    throw new HttpError(401, 'token_expired', '로그인이 만료됐어요. 다시 로그인해 주세요.');
  }
  return session;
}

async function studentContext(db, token) {
  const session = authenticate(db, token, 'student');
  const p = db.participants[session.sub];
  const cls = p && db.classes[p.classId];
  if (!p || !cls) throw new HttpError(401, 'unauthorized', '참여 정보가 없어요. 다시 참여해 주세요.');
  const outline = await outlineOf(cls.labId);
  if (!outline) throw new HttpError(500, 'server_error', '랩 정보를 찾을 수 없어요.');
  p.lastSeenAt = Date.now();
  return { p, cls, outline };
}

const snapshot = (db, ctx) => ({
  serverTime: nowIso(),
  class: classPublic(ctx.cls, ctx.outline),
  participant: participantView(ctx.p, ctx.cls, ctx.outline),
});

/* ───────── handlers ───────── */

const bool = (v, name) => {
  if (typeof v !== 'boolean') throw new HttpError(400, 'bad_request', `${name} 는 true/false 여야 해요.`);
  return v;
};

/* ───────── accounts · points · challenges (docs/api-contract.md "계정 · 챌린지 · 포인트") ───────── */

const USER_TOKEN_TTL_MS = 60 * 60 * 1000;
const LOGIN_TOUCH_MS = 10 * 60 * 1000;
const SEEN_TOUCH_MS = 60 * 1000;
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
const NICKNAME_MAX = 20;
const FORBIDDEN_CHARS = /[\p{Cc}\p{Cf}\u2028\u2029<>]/u;
const ALLOWED_FORMAT = /[\u200C\u200D]/g;
const POINT_BUCKETS = [
  { label: '0', min: 0, max: 0 },
  { label: '1-49', min: 1, max: 49 },
  { label: '50-99', min: 50, max: 99 },
  { label: '100-199', min: 100, max: 199 },
  { label: '200-499', min: 200, max: 499 },
  { label: '500+', min: 500, max: null },
];

const accountsOff = () => window.HL_CONFIG?.mockAccounts === 'off';
const minSecondsPerAction = () => clamp(Number(window.HL_CONFIG?.mockChallengeMinSecondsPerAction ?? 0.8), 0, 10);
const normalizeEmail = (email) => String(email ?? '').trim().toLowerCase();
const isEmail = (email) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 254;

const b64urlEncode = (text) => {
  let bin = '';
  for (const byte of new TextEncoder().encode(text)) bin += String.fromCharCode(byte);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
const b64urlDecode = (text) => {
  const bin = atob(text.replace(/-/g, '+').replace(/_/g, '/'));
  return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
};

/** Deterministic GUID-shaped user id for an email (the mock's stand-in for the Entra `oid`). */
export function userIdFor(email) {
  const s = normalizeEmail(email);
  let h1 = 1779033703;
  let h2 = 3144134277;
  let h3 = 1013904242;
  let h4 = 2773480762;
  for (let i = 0; i < s.length; i++) {
    const k = s.charCodeAt(i);
    h1 = h2 ^ Math.imul(h1 ^ k, 597399067);
    h2 = h3 ^ Math.imul(h2 ^ k, 2869860233);
    h3 = h4 ^ Math.imul(h3 ^ k, 951274213);
    h4 = h1 ^ Math.imul(h4 ^ k, 2716044179);
  }
  h1 = Math.imul(h3 ^ (h1 >>> 18), 597399067);
  h2 = Math.imul(h4 ^ (h2 >>> 19), 2869860233);
  h3 = Math.imul(h1 ^ (h3 >>> 17), 951274213);
  h4 = Math.imul(h2 ^ (h4 >>> 13), 2716044179);
  h1 ^= h2 ^ h3 ^ h4;
  h2 ^= h1;
  h3 ^= h1;
  h4 ^= h1;
  const hex = [h1, h2, h3, h4].map((n) => (n >>> 0).toString(16).padStart(8, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

/**
 * Mock user token: a JWT-shaped string (`mkj.<payload>.mock`, three dot-separated parts like the real Entra token) whose payload
 * carries { sub, email, exp }. There is no signature — the mock server simply trusts it. auth.js (mock mode) mints these on sign-in.
 */
export function userTokenFor(email, { ttlMs = USER_TOKEN_TTL_MS, now = Date.now() } = {}) {
  const address = normalizeEmail(email);
  const exp = Math.floor((now + ttlMs) / 1000);
  const claims = { sub: userIdFor(address), email: address, exp };
  return { token: `mkj.${b64urlEncode(JSON.stringify(claims))}.mock`, expiresAt: nowIso(exp * 1000), userId: claims.sub, email: address };
}

function decodeUserToken(token) {
  if (typeof token !== 'string' || !token.startsWith('mkj.')) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  try {
    const claims = JSON.parse(b64urlDecode(parts[1]));
    if (typeof claims.sub !== 'string' || !claims.sub || !Number.isFinite(claims.exp)) return null;
    return { userId: claims.sub.toLowerCase(), email: claims.email ? normalizeEmail(claims.email) : null, exp: claims.exp };
  } catch {
    return null;
  }
}

const unauthorized = () => new HttpError(401, 'unauthorized', '로그인이 필요해요.');
const forbidden = () => new HttpError(403, 'forbidden', '이 작업을 할 수 있는 권한이 없어요.');

function authenticateUser(db, token) {
  if (!token) throw unauthorized();
  const other = db.sessions[token];
  if (other) {
    if (other.exp <= Date.now()) throw new HttpError(401, 'token_expired', '로그인이 만료됐어요. 다시 로그인해 주세요.');
    throw forbidden();
  }
  const claims = decodeUserToken(token);
  if (!claims) throw unauthorized();
  if (claims.exp * 1000 <= Date.now()) throw new HttpError(401, 'token_expired', '로그인이 만료됐어요. 다시 로그인해 주세요.');
  return claims;
}

/** Same rules as the server's parseNickname: NFC, trimmed, single spaces, 1~20 code points, no < > / control / format characters. */
function parseNickname(raw) {
  const nickname = typeof raw === 'string' ? raw.normalize('NFC').trim().replace(/\s+/g, ' ') : '';
  if (!nickname || [...nickname].length > NICKNAME_MAX) throw new HttpError(400, 'bad_request', `닉네임은 1~${NICKNAME_MAX}자로 입력해 주세요.`);
  if (FORBIDDEN_CHARS.test(nickname.replace(ALLOWED_FORMAT, ''))) throw new HttpError(400, 'bad_request', '닉네임에 사용할 수 없는 문자(< > 또는 제어 문자)가 있어요.');
  return nickname;
}

/**
 * Time-ordered activity log, the same lines api/src/activity.ts writes (login · run_start · answer · complete · game_end; docs/challenges.md "활동 기록").
 * It is never part of a response and it goes away with the user (removeUserRows). Row shape = ActivityRecord: day is the Korean calendar date.
 */
const kstDay = (t) => new Date(t + 9 * 3_600_000).toISOString().slice(0, 10);
function logActivity(db, userId, events) {
  const at = Date.now();
  const rows = (db.userActivity ??= []);
  events.forEach((e, i) => {
    rows.push({
      day: kstDay(at),
      id: `${nowIso(at)}-${i.toString(36).padStart(2, '0')}${Math.random().toString(16).slice(2, 8)}`,
      userId,
      type: e.type,
      at: nowIso(at),
      challengeId: e.challengeId ?? '',
      qid: e.qid ?? null,
      correct: e.correct ?? null,
      value: e.value ?? null,
      seconds: e.seconds ?? null,
      result: e.result ?? '',
    });
  });
}
const tenths = (ms) => Math.max(0, Math.round(ms / 100) / 10);

/** The lines of the days `fromDay`..`toDay` (inclusive), oldest first — for the report screens and the tests; no endpoint serves them. */
export function activityLog(fromDay = '0000-00-00', toDay = '9999-99-99') {
  return (loadDb().userActivity ?? [])
    .filter((row) => row.day >= fromDay && row.day <= toDay)
    .sort((a, b) => (a.day === b.day ? (a.id < b.id ? -1 : 1) : a.day < b.day ? -1 : 1))
    .map((row) => ({ ...row }));
}

/** Same folding as the server's nickname-index: NFKC + lower-case, single spaces, no zero-width joiners. */
const nicknameKeyOf = (nickname) => {
  const folded = String(nickname ?? '').normalize('NFKC').toLowerCase();
  return folded.replace(/[\u200C\u200D]/g, '').replace(/\s+/g, ' ').trim() || folded.trim();
};

/** The first call creates the user (JIT); later calls refresh the email claim and lastLoginAt (≤ every 10 min) / lastSeenAt (≤ every 60 s). */
function touchUser(db, claims, { login = false } = {}) {
  const now = Date.now();
  let user = db.users[claims.userId];
  if (!user) {
    user = { id: claims.userId, email: claims.email ?? null, nickname: null, createdAt: now, lastLoginAt: now, lastSeenAt: now };
    db.users[user.id] = user;
    logActivity(db, user.id, [{ type: 'login' }]);
    return user;
  }
  if (claims.email && claims.email !== user.email) user.email = claims.email;
  if (login && now - user.lastLoginAt >= LOGIN_TOUCH_MS) {
    user.lastLoginAt = now;
    logActivity(db, user.id, [{ type: 'login' }]);
  }
  if (now - user.lastSeenAt >= SEEN_TOUCH_MS) user.lastSeenAt = now;
  return user;
}

const ledgerOf = (db, userId) => db.pointLedger[userId] ?? {};
// A game challenge keeps its best score in the ledger row; `partial` (mock only) marks a score below the full points — not a completion (api/src/game.ts bestRoundsOf)
const pointsOf = (db, userId) => {
  const rows = Object.values(ledgerOf(db, userId));
  return { total: rows.reduce((sum, row) => sum + row.points, 0), challengesCompleted: rows.filter((row) => !row.partial).length };
};
const userView = (u) => ({ id: u.id, email: u.email ?? null, nickname: u.nickname || null, createdAt: nowIso(u.createdAt), lastLoginAt: nowIso(u.lastLoginAt) });
const accountView = (db, u) => ({ user: userView(u), points: pointsOf(db, u.id), serverTime: nowIso() });

function removeUserRows(db, userId) {
  delete db.users[userId];
  delete db.challengeProgress[userId];
  delete db.pointLedger[userId];
  delete db.userPrizes?.[userId];
  if (db.userActivity) db.userActivity = db.userActivity.filter((row) => row.userId !== userId);
}

const challengeLabs = async () => (await loadManifest()).labs.filter((lab) => lab.kind === 'challenge');
const isPublished = (db, lab) => db.challengeConfig[lab.id]?.published ?? lab.status === 'published';

async function findChallenge(db, id, { onlyPublished = true } = {}) {
  const lab = (await challengeLabs()).find((l) => l.id === id);
  if (!lab || (onlyPublished && !isPublished(db, lab))) throw new HttpError(404, 'not_found', '챌린지를 찾을 수 없어요.');
  return { lab, outline: await outlineOf(lab.id) };
}

/** The run in progress, or null when there is none or it was started on another lab version (the structure changed → it counts as 0). */
const currentRun = (db, userId, lab) => {
  const row = db.challengeProgress[userId]?.[lab.id];
  return row && row.version === lab.version ? row : null;
};

function stateOf(db, userId, lab, outline) {
  const total = outline.flat.length;
  const done = clamp(currentRun(db, userId, lab)?.done ?? 0, 0, total);
  const entry = ledgerOf(db, userId)[lab.id];
  if (lab.game) {
    const best = entry ? (entry.partial ? Math.min(total, entry.bestRounds ?? 0) : total) : 0;
    const completed = best >= total;
    return {
      status: completed ? 'completed' : done === 0 && best === 0 ? 'not_started' : 'in_progress',
      doneActions: done,
      percent: total ? Math.round((best / total) * 100) : 0,
      completed,
      ...(completed && entry ? { completedAt: nowIso(entry.awardedAt) } : {}),
      pointsAwarded: entry?.points ?? 0,
      runFinished: total > 0 && done === total,
      bestRounds: best,
      bestPoints: entry?.points ?? 0,
    };
  }
  return {
    status: entry ? 'completed' : done === 0 ? 'not_started' : 'in_progress',
    doneActions: done,
    percent: total ? Math.round((done / total) * 100) : 0,
    completed: Boolean(entry),
    ...(entry ? { completedAt: nowIso(entry.awardedAt) } : {}),
    pointsAwarded: entry?.points ?? 0,
    runFinished: total > 0 && done === total,
  };
}

const challengeItem = (db, userId, lab, outline) => ({
  id: lab.id,
  title: lab.title,
  subtitle: lab.subtitle ?? '',
  summary: lab.summary ?? '',
  order: lab.order ?? 9999,
  ...(lab.category !== undefined ? { category: lab.category } : {}),
  points: lab.points,
  estMinutes: lab.estMinutes ?? lab.totals?.estMinutes ?? 0,
  tags: [...(lab.tags ?? [])],
  totalActions: outline.flat.length,
  state: stateOf(db, userId, lab, outline),
});

const challengeSnapshot = (db, userId, lab, outline) => ({
  challenge: challengeItem(db, userId, lab, outline),
  cursor: cursorOf(clamp(currentRun(db, userId, lab)?.done ?? 0, 0, outline.flat.length), outline),
  points: { total: pointsOf(db, userId).total },
  serverTime: nowIso(),
});

const startRun = (row, lab) => ({ done: 0, misses: 0, hints: 0, version: lab.version, runStartedAt: 0, firstStartedAt: row?.firstStartedAt ?? 0, lastEventAt: 0, runResult: '' });

/*
 * Game challenges in the browser mock: the answer key must NOT be part of the site, so the mock has none of its own — it can only judge when a
 * test or a developer provides one: window.HL_CONFIG.mockGameKeys = { '<challenge id>': { choices, questions: [{ id, answer, explanation }] } }.
 * Without it a game challenge answers 503 game_unavailable (use `npm run dev:real`, whose API reads api/src/game-keys).
 */
function gameKeyOf(lab) {
  const key = window.HL_CONFIG?.mockGameKeys?.[lab.id];
  if (!key) throw new HttpError(503, 'game_unavailable', '이 게임 챌린지는 서버가 정답을 판정해요. 브라우저 mock 모드에는 정답 키가 없어서 열 수 없어요 (npm run dev:real 로 실제 API 를 켜 주세요).');
  return key;
}
const roundsOfKey = (key) => key.rounds ?? key.questions.length;
function shuffle(list) {
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}
/** Same draw as api/src/game.ts newAttempt: `rounds` questions of the bank in random order, a random choice layout per round when the key shuffles. */
function drawAttempt(key) {
  const answerOf = new Map(key.questions.map((q) => [q.id, q.answer]));
  const rounds = roundsOfKey(key);
  if (key.shuffleChoices && key.choices > 1) {
    const order = shuffle(key.questions.map((q) => q.id)).slice(0, rounds);
    let previous = -1;
    const layout = order.map((qid) => {
      const right = answerOf.get(qid);
      let position = Math.floor(Math.random() * key.choices);
      if (position === previous) position = (position + 1 + Math.floor(Math.random() * (key.choices - 1))) % key.choices;
      previous = position;
      const others = shuffle(Array.from({ length: key.choices }, (_, i) => i).filter((i) => i !== right));
      return Array.from({ length: key.choices }, (_, place) => (place === position ? right : others.pop()));
    });
    return { order, layout };
  }
  let drawn = { order: key.questions.map((q) => q.id).slice(0, rounds) };
  for (let attempt = 0; attempt < 60; attempt++) {
    const order = shuffle(key.questions.map((q) => q.id)).slice(0, rounds);
    drawn = { order };
    if (!order.some((qid, i) => i > 0 && answerOf.get(qid) === answerOf.get(order[i - 1]))) break;
  }
  return drawn;
}
function readMockAttempt(token, userId, lab, key) {
  const bad = () => new HttpError(400, 'attempt_invalid', '이번 도전의 문제 정보가 올바르지 않아요. 새로 시작해 주세요.');
  if (typeof token !== 'string' || !token.startsWith('mock.') || token.length > 2048) throw bad();
  let payload;
  try {
    payload = JSON.parse(b64urlDecode(token.slice(5)));
  } catch {
    throw bad();
  }
  const ids = new Set(key.questions.map((q) => q.id));
  if (payload.u !== userId || payload.c !== lab.id || !Array.isArray(payload.o) || payload.o.length !== roundsOfKey(key) || !payload.o.every((qid) => ids.has(qid)) || new Set(payload.o).size !== payload.o.length) throw bad();
  if (Date.now() - payload.t > 24 * 3600 * 1000) throw new HttpError(400, 'attempt_expired', '문제를 받은 지 너무 오래됐어요. 새로 시작해 주세요.');
  const isPermutation = (row) => Array.isArray(row) && row.length === key.choices && new Set(row).size === key.choices && row.every((n) => Number.isInteger(n) && n >= 0 && n < key.choices);
  if (key.shuffleChoices) {
    if (!Array.isArray(payload.p) || payload.p.length !== payload.o.length || !payload.p.every(isPermutation)) throw bad();
  } else if (payload.p !== undefined) throw bad();
  return { order: payload.o, layout: payload.p ?? null };
}
/** The browser's share of a judged round (api/src/game.ts disclose): a `reveal: after` key keeps the answer back from a wrong answer; otherwise a wrong answer ends with why the picked choice is not it. */
function discloseJudge(key, judge) {
  const late = judge.timeout ? { timeout: true } : {};
  if (key.reveal === 'after' && !judge.correct) return { correct: false, ...late, ...(judge.study ? { study: judge.study } : {}) };
  return {
    correct: judge.correct,
    ...late,
    answer: judge.answer,
    explanation: judge.notWhy ? `${judge.explanation}\n${judge.notWhy}` : judge.explanation,
    ...(!judge.correct && judge.study && key.reveal !== 'after' ? { study: judge.study } : {}),
  };
}
/*
 * Time limit per round (manifest `game.maxSecondsPerRound`): the same rules as api/src/game.ts — a round ticket stamped with the clock when the countdown starts,
 * a judged request later than max + 4 s is a wrong answer with `timeout`, a ticket must be newer than the run's last event.
 */
const ROUND_GRACE_MS = 4000;
const roundInvalid = () => new HttpError(400, 'round_invalid', '이번 라운드의 시간 정보가 올바르지 않아요. 새로 시작해 주세요.');
const attemptMark = (attempt) => String(attempt).slice(-24);
const issueMockRound = (userId, lab, attempt, index, question) => `mock-round.${b64urlEncode(JSON.stringify({ u: userId, c: lab.id, a: attemptMark(attempt), i: index, q: question, t: Date.now() }))}`;
function readMockRound(token, userId, lab, attempt, index, question) {
  if (typeof token !== 'string' || !token.startsWith('mock-round.') || token.length > 2048) throw roundInvalid();
  let payload;
  try {
    payload = JSON.parse(b64urlDecode(token.slice(11)));
  } catch {
    throw roundInvalid();
  }
  if (payload.u !== userId || payload.c !== lab.id || payload.a !== attemptMark(attempt) || payload.i !== index || payload.q !== question || !Number.isFinite(payload.t)) throw roundInvalid();
  return payload.t;
}
/** A wrong answer that ends the attempt: one miss, back to round 1 (the real server does the same; with `game.lives` that is the last wrong answer a run may have). */
function applyWrongAnswer(db, userId, lab, now = Date.now()) {
  const store = (db.challengeProgress[userId] ??= {});
  let row = store[lab.id];
  if (!row || row.version !== lab.version) row = store[lab.id] = startRun(row, lab);
  row.misses += 1;
  row.done = 0;
  row.wrongInRun = 0;
  row.runStartedAt = 0;
  row.runResult = '';
  row.lastEventAt = now;
  if (!row.firstStartedAt) row.firstStartedAt = now;
}

function applyProgress(db, userId, lab, outline, event, now = Date.now()) {
  const store = (db.challengeProgress[userId] ??= {});
  let row = store[lab.id];
  if (!row || row.version !== lab.version) row = store[lab.id] = startRun(row, lab);
  row.lastEventAt = now;
  if (event === 'miss') {
    row.misses += 1;
    return null;
  }
  if (event === 'hint') {
    row.hints += 1;
    return null;
  }
  if (row.done === 0) row.runStartedAt = now;
  if (!row.firstStartedAt) row.firstStartedAt = now;
  row.done += 1;
  const total = outline.flat.length;
  if (row.done < total) return null;

  const ledger = (db.pointLedger[userId] ??= {});
  const elapsedMs = now - row.runStartedAt;
  const reason = (why) => {
    row.runResult = why;
    return { completed: true, firstTime: false, awarded: false, pointsAwarded: 0, totalPoints: pointsOf(db, userId).total, reason: why };
  };
  if (ledger[lab.id]) return reason('already_completed');
  // a game challenge may raise the floor (manifest game.minSecondsPerRound); the global setting stays the master switch (0 = off)
  const floor = minSecondsPerAction() > 0 ? Math.max(minSecondsPerAction(), lab.game?.minSecondsPerRound ?? 0) : 0;
  if (total > 1 && elapsedMs < floor * 1000 * (total - 1)) return reason('too_fast');
  ledger[lab.id] = { points: lab.points, awardedAt: now, durationSec: Math.round(elapsedMs / 1000), labVersion: lab.version };
  row.runResult = 'awarded';
  const totalPoints = pointsOf(db, userId).total;
  return { completed: true, firstTime: true, awarded: true, pointsAwarded: lab.points, totalPoints };
}

/**
 * One round of a game challenge that does not end the run: a right answer, or — with `game.lives` ≥ 2 — a forgiven wrong one (`wrong`). Either moves the run on
 * one round; the ledger row (the BEST score) is raised for a right answer when this run is better — same rules as api/src/handlers/challenges.ts raiseBest:
 * floor(points × right answers of the run ÷ rounds), only up, not credited when faster than the floor. `wrongCount` = the wrong answers of the run so far.
 */
function applyGameRound(db, userId, lab, total, now = Date.now(), { wrong = false, wrongCount = 0 } = {}) {
  const store = (db.challengeProgress[userId] ??= {});
  let row = store[lab.id];
  if (!row || row.version !== lab.version) row = store[lab.id] = startRun(row, lab);
  row.lastEventAt = now;
  if (row.done === 0) row.runStartedAt = now;
  if (!row.firstStartedAt) row.firstStartedAt = now;
  row.done += 1;
  if ((lab.game?.lives ?? 1) > 1) row.wrongInRun = wrongCount;
  if (wrong) {
    row.misses += 1;
    if (row.done >= total) row.runResult = '';
    return null;
  }
  const reached = row.done - wrongCount;
  const ledger = (db.pointLedger[userId] ??= {});
  const before = ledger[lab.id]?.points ?? 0;
  const score = Math.floor((lab.points * reached) / total);
  const floor = minSecondsPerAction() > 0 ? Math.max(minSecondsPerAction(), lab.game?.minSecondsPerRound ?? 0) : 0;
  let skipped = null;
  if (score <= before) skipped = 'already_completed';
  else if (reached > 1 && now - row.runStartedAt < floor * 1000 * (reached - 1)) skipped = 'too_fast';
  else ledger[lab.id] = { points: score, awardedAt: now, durationSec: Math.round((now - row.runStartedAt) / 1000), labVersion: lab.version, bestRounds: reached, ...(score >= lab.points ? {} : { partial: true }) };
  if (row.done < total) return null;
  row.runResult = skipped ? skipped : 'awarded';
  if (wrongCount > 0) return null; // a run with a wrong answer in it is not a full run: no `completion`
  const delta = skipped ? 0 : score - before;
  return { completed: true, firstTime: !skipped, awarded: !skipped, pointsAwarded: delta, totalPoints: pointsOf(db, userId).total, ...(skipped ? { reason: skipped } : {}) };
}

async function userRoute(db, method, path, body, token) {
  const claims = authenticateUser(db, token);
  let m;

  if (path === '/api/account') {
    if (method === 'DELETE') throw new HttpError(403, 'account_delete_disabled', '계정 삭제는 운영자가 도와드려요.'); // learners cannot delete themselves; writes nothing
    if (method === 'GET' || method === 'PATCH') {
      if (method === 'PATCH') {
        if (body === null || typeof body !== 'object' || Array.isArray(body)) throw new HttpError(400, 'bad_request', '변경할 내용이 없어요.');
        if (Object.keys(body).some((key) => key !== 'nickname')) throw new HttpError(400, 'bad_request', '닉네임만 바꿀 수 있어요.');
        const nickname = parseNickname(body.nickname);
        const user = touchUser(db, claims);
        const key = nicknameKeyOf(nickname);
        // Unique like the server (api/src/nickname-index.ts); saving your own name again is always fine.
        if (key !== nicknameKeyOf(user.nickname) && Object.values(db.users).some((u) => u.id !== user.id && u.nickname && nicknameKeyOf(u.nickname) === key)) {
          throw new HttpError(409, 'nickname_taken', '이미 다른 분이 쓰고 있는 닉네임이에요. 다른 닉네임을 입력해 주세요.');
        }
        user.nickname = nickname;
        saveDb(db);
        return { status: 200, body: accountView(db, user) };
      }
      const user = touchUser(db, claims, { login: true });
      saveDb(db);
      return { status: 200, body: accountView(db, user) };
    }
    return null;
  }

  if (method === 'GET' && path === '/api/challenges') {
    touchUser(db, claims);
    saveDb(db);
    const rows = [];
    for (const lab of await challengeLabs()) {
      if (isPublished(db, lab)) rows.push(challengeItem(db, claims.userId, lab, await outlineOf(lab.id)));
    }
    rows.sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
    return { status: 200, body: { challenges: rows, points: { total: pointsOf(db, claims.userId).total }, serverTime: nowIso() } };
  }

  if ((m = path.match(/^\/api\/challenges\/([^/]+)(\/progress|\/restart|\/game\/attempt|\/game\/round|\/exam\/attempt|\/exam\/submit)?$/))) {
    const id = decodeURIComponent(m[1]);
    const { lab, outline } = await findChallenge(db, id);
    touchUser(db, claims);

    if (method === 'GET' && !m[2]) {
      saveDb(db);
      return { status: 200, body: challengeSnapshot(db, claims.userId, lab, outline) };
    }

    if (method === 'POST' && m[2] === '/restart') {
      const row = db.challengeProgress[claims.userId]?.[lab.id];
      if (row) db.challengeProgress[claims.userId][lab.id] = startRun(row, lab);
      saveDb(db);
      return { status: 200, body: challengeSnapshot(db, claims.userId, lab, outline) };
    }

    if (method === 'POST' && (m[2] === '/exam/attempt' || m[2] === '/exam/submit')) {
      // like the games: the answer key is not part of the site, so the browser mock cannot grade a paper (npm run dev:real runs the real API)
      throw new HttpError(503, 'game_unavailable', '이 시험은 서버가 채점해요. 브라우저 mock 모드에는 정답 키가 없어서 열 수 없어요 (npm run dev:real 로 실제 API 를 켜 주세요).');
    }

    if (method === 'POST' && m[2] === '/game/attempt') {
      if (!lab.game) throw new HttpError(404, 'not_found', '게임 챌린지가 아니에요.');
      const key = gameKeyOf(lab);
      const { order, layout } = drawAttempt(key);
      return {
        status: 200,
        body: { attempt: `mock.${b64urlEncode(JSON.stringify({ u: claims.userId, c: lab.id, o: order, ...(layout ? { p: layout } : {}), t: Date.now() }))}`, order, ...(layout ? { layout } : {}), rounds: outline.flat.length, serverTime: nowIso() },
      };
    }

    if (method === 'POST' && m[2] === '/game/round') {
      const maxSeconds = lab.game?.maxSecondsPerRound;
      if (!lab.game || maxSeconds === undefined) throw new HttpError(404, 'not_found', '시간 제한이 있는 게임 챌린지가 아니에요.');
      const key = gameKeyOf(lab);
      const total = outline.flat.length;
      if (body === null || typeof body !== 'object' || !Number.isInteger(body.round) || body.round < 1 || body.round > total || !Number.isInteger(body.question)) {
        throw new HttpError(400, 'bad_request', `round(1~${total} 의 라운드 번호)와 question(지금 화면의 문제 id)이 필요해요.`);
      }
      const { order } = readMockAttempt(body.attempt, claims.userId, lab, key);
      if (order[body.round - 1] !== body.question) throw new HttpError(400, 'question_mismatch', '지금 문제가 서버 순서와 달라요. 새로 시작해 주세요.');
      return { status: 200, body: { ticket: issueMockRound(claims.userId, lab, body.attempt, body.round - 1, body.question), maxSeconds, serverTime: nowIso() } };
    }

    if (method === 'POST' && m[2] === '/progress') {
      const section = outline.sections[0];
      if (body === null || typeof body !== 'object') throw new HttpError(400, 'bad_request', '요청 내용을 다시 확인해 주세요.');
      if (body.event === 'sectionComplete') throw new HttpError(400, 'bad_request', '챌린지에는 sectionComplete 가 없어요.');
      if (!['action', 'miss', 'hint'].includes(body.event)) throw new HttpError(400, 'bad_request', 'event 값이 올바르지 않아요.');
      if (body.sectionId !== undefined && body.sectionId !== section.id) throw new HttpError(400, 'bad_request', '알 수 없는 sectionId 예요.');
      if (typeof body.stepId !== 'string' || !Number.isInteger(body.actionIndex) || body.actionIndex < 0) {
        throw new HttpError(400, 'bad_request', 'stepId, actionIndex 가 필요해요.');
      }
      /* game challenge: the (mock) server judges the round — same rules as api/src/handlers/challenges.ts */
      const key = lab.game ? gameKeyOf(lab) : null;
      const maxSeconds = lab.game?.maxSecondsPerRound;
      let order = [];
      let layout = null;
      let chose = true;
      if (key) {
        if (body.event !== 'action' || (body.attempt === undefined && body.lane === undefined && body.question === undefined)) {
          throw new HttpError(400, 'judge_required', '게임 챌린지는 라운드를 서버가 판정해요. action 에 attempt, question, lane 을 함께 보내 주세요.');
        }
        // a game with a time limit takes "no choice in time" (`timeout: true` or no lane) as a wrong answer
        chose = maxSeconds === undefined || (body.timeout !== true && body.lane !== undefined && body.lane !== null);
        if (chose && (!Number.isInteger(body.lane) || body.lane < 0 || body.lane >= key.choices)) throw new HttpError(400, 'bad_request', `lane 은 0~${key.choices - 1} 정수여야 해요.`);
        if (!Number.isInteger(body.question)) throw new HttpError(400, 'bad_request', 'question(지금 화면의 문제 id)이 필요해요.');
        ({ order, layout } = readMockAttempt(body.attempt, claims.userId, lab, key));
      }
      const done = clamp(currentRun(db, claims.userId, lab)?.done ?? 0, 0, outline.flat.length);
      const expected = cursorOf(done, outline);
      if (!expected || expected.stepId !== body.stepId || expected.actionIndex !== body.actionIndex) {
        saveDb(db);
        throw new HttpError(409, 'cursor_mismatch', '진행 상태가 서버와 달라요.', { expected, snapshot: challengeSnapshot(db, claims.userId, lab, outline) });
      }
      let judge = null;
      let judgeState;
      const events = body.event === 'action' && done === 0 ? [{ type: 'run_start', challengeId: lab.id }] : [];
      if (key) {
        if (order[done] !== body.question) throw new HttpError(400, 'question_mismatch', '지금 문제가 서버 순서와 달라요. 새로 시작해 주세요.');
        let timedOut = false;
        let answerMs = null;
        if (maxSeconds !== undefined) {
          if (!chose) {
            timedOut = true;
            answerMs = maxSeconds * 1000;
          } else {
            const issuedAt = readMockRound(body.ticket, claims.userId, lab, body.attempt, done, order[done]);
            if (issuedAt < (currentRun(db, claims.userId, lab)?.lastEventAt ?? 0)) throw roundInvalid();
            timedOut = Date.now() - issuedAt > maxSeconds * 1000 + ROUND_GRACE_MS;
            answerMs = Date.now() - issuedAt;
          }
        } else if (done > 0 && currentRun(db, claims.userId, lab)?.lastEventAt) answerMs = Date.now() - currentRun(db, claims.userId, lab).lastEventAt;
        const question = key.questions.find((q) => q.id === order[done]);
        const row = layout ? layout[done] : null;
        const chosen = chose ? (row ? row[body.lane] : body.lane) : undefined;
        const right = !timedOut && chosen === question.answer;
        const why = right || timedOut || chosen === undefined ? '' : (question.notWhy?.[chosen] ?? '');
        const full = {
          correct: right,
          ...(timedOut ? { timeout: true } : {}),
          answer: row ? row.indexOf(question.answer) : question.answer,
          explanation: question.explanation,
          ...(why ? { notWhy: why } : {}),
          ...(question.study ? { study: question.study } : {}),
        };
        judge = discloseJudge(key, full);
        // `game.lives` ≥ 2: a wrong answer is forgiven until the run has had `lives` of them (only a run that has started, done > 0, can hold one); the answer is told either way
        const lives = lab.game?.lives ?? 1;
        const forgiven = lives > 1 && done > 0 ? (currentRun(db, claims.userId, lab)?.wrongInRun ?? 0) : 0;
        const wrongCount = forgiven + (full.correct ? 0 : 1);
        const ended = !full.correct && wrongCount >= lives;
        if (lives > 1) judge = { ...judge, wrong: wrongCount, ended };
        events.push({ type: 'answer', challengeId: lab.id, qid: order[done], correct: full.correct, seconds: answerMs === null ? null : tenths(answerMs), result: timedOut ? 'timeout' : '' });
        if (ended) {
          const startedAt = done > 0 ? currentRun(db, claims.userId, lab)?.runStartedAt : Date.now();
          events.push({ type: 'game_end', challengeId: lab.id, value: Math.max(0, done - forgiven), seconds: startedAt ? tenths(Date.now() - startedAt) : null, result: 'over' });
          applyWrongAnswer(db, claims.userId, lab);
          logActivity(db, claims.userId, events);
          saveDb(db);
          return { status: 200, body: { ...challengeSnapshot(db, claims.userId, lab, outline), judge } };
        }
        judgeState = { wrong: !full.correct, wrongCount };
      }
      const ledgerBefore = db.pointLedger[claims.userId]?.[lab.id]?.points ?? 0;
      const completion = key ? applyGameRound(db, claims.userId, lab, outline.flat.length, Date.now(), judgeState) : applyProgress(db, claims.userId, lab, outline, body.event);
      const ledgerRow = db.pointLedger[claims.userId]?.[lab.id];
      if (ledgerRow && ledgerRow.points > ledgerBefore) events.push({ type: 'complete', challengeId: lab.id, value: ledgerRow.points - ledgerBefore, seconds: ledgerRow.durationSec });
      const runNow = db.challengeProgress[claims.userId]?.[lab.id];
      if (key && runNow && runNow.done >= outline.flat.length) {
        events.push({ type: 'game_end', challengeId: lab.id, value: runNow.done - judgeState.wrongCount, seconds: runNow.runStartedAt ? tenths(Date.now() - runNow.runStartedAt) : null, result: 'perfect' });
      }
      logActivity(db, claims.userId, events);
      saveDb(db);
      return { status: 200, body: { ...challengeSnapshot(db, claims.userId, lab, outline), ...(completion ? { completion } : {}), ...(judge ? { judge } : {}) } };
    }
  }
  return null;
}

/* admin: challenge mode */

const round3 = (n) => Math.round(n * 1000) / 1000;
const median = (values) => {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return Math.round(sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2);
};
const searchKey = (text) => String(text ?? '').normalize('NFKC').toLowerCase();

async function adminChallengeStats(db) {
  const users = Object.values(db.users);
  const now = Date.now();
  const challenges = [];
  for (const lab of await challengeLabs()) {
    const started = Object.keys(db.users).filter((id) => db.challengeProgress[id]?.[lab.id]?.firstStartedAt).length;
    const rows = Object.keys(db.users)
      .map((id) => db.pointLedger[id]?.[lab.id])
      .filter(Boolean);
    // a game challenge keeps a best score per user: only a full score is a completion (the others are "scored")
    const finished = rows.filter((row) => !row.partial);
    const durations = finished.map((row) => row.durationSec).filter((v) => Number.isFinite(v));
    challenges.push({
      id: lab.id,
      title: lab.title,
      points: lab.points,
      published: isPublished(db, lab),
      started,
      completed: finished.length,
      completionRate: started ? Math.min(1, round3(finished.length / started)) : 0,
      avgSeconds: durations.length ? Math.round(durations.reduce((a, b) => a + b, 0) / durations.length) : null,
      p50Seconds: median(durations),
      ...(lab.game ? { game: true, scored: rows.length, avgBestPoints: rows.length ? Math.round(rows.reduce((a, row) => a + row.points, 0) / rows.length) : null } : {}),
    });
  }
  const totals = users.map((u) => pointsOf(db, u.id).total);
  return {
    users: { total: users.length, activeLast7d: users.filter((u) => now - u.lastSeenAt <= WEEK_MS).length },
    challenges,
    pointsDistribution: {
      totalPointsAwarded: totals.reduce((a, b) => a + b, 0),
      buckets: POINT_BUCKETS.map((bucket) => ({ ...bucket, users: totals.filter((t) => t >= bucket.min && (bucket.max === null || t <= bucket.max)).length })),
    },
    serverTime: nowIso(now),
  };
}

/** GET /api/admin/report — the same anonymous aggregate as api/src/handlers/report.ts, built from the mock tables (assets/js/shared/mock-report.js). */
const REPORT_MAX_DAYS = 400;
function reportDate(raw, name) {
  if (raw === undefined || raw === null || raw === '') return null;
  const text = String(raw);
  const ms = /^\d{4}-\d{2}-\d{2}$/.test(text) ? Date.parse(`${text}T00:00:00+09:00`) : Number.NaN;
  if (Number.isNaN(ms) || kstDate(ms) !== text) throw new HttpError(400, 'bad_request', `${name} 는 YYYY-MM-DD 형식의 날짜여야 해요.`);
  return text;
}

async function adminReport(db, query) {
  const from = reportDate(query.from, 'from');
  const to = reportDate(query.to, 'to');
  if (from && to) {
    const days = (Date.parse(`${to}T00:00:00+09:00`) - Date.parse(`${from}T00:00:00+09:00`)) / 86_400_000;
    if (days < 0) throw new HttpError(400, 'bad_request', 'from 은 to 보다 늦을 수 없어요.');
    if (days > REPORT_MAX_DAYS) throw new HttpError(400, 'bad_request', `기간은 ${REPORT_MAX_DAYS}일 이하여야 해요.`);
  }
  const labs = [...(await challengeLabs())].sort((a, b) => (a.order ?? 9999) - (b.order ?? 9999) || a.id.localeCompare(b.id));
  const challenges = [];
  for (const lab of labs) {
    challenges.push({
      id: lab.id,
      title: lab.title,
      points: lab.points,
      total: (await outlineOf(lab.id)).flat.length,
      published: isPublished(db, lab),
      kind: lab.game?.kind === 'exam' ? 'exam' : lab.game ? 'game' : 'click',
      version: lab.version,
      ...(lab.category !== undefined ? { category: lab.category } : {}),
    });
  }
  const iso = (ms) => (ms ? nowIso(ms) : '');
  const progress = Object.entries(db.challengeProgress).flatMap(([userId, rows]) =>
    Object.entries(rows).map(([challengeId, row]) => ({ userId, challengeId, done: row.done ?? 0, version: row.version, firstStartedAt: iso(row.firstStartedAt) })),
  );
  const ledger = Object.entries(db.pointLedger).flatMap(([userId, rows]) =>
    Object.entries(rows).map(([challengeId, row]) => ({
      userId,
      challengeId,
      points: row.points,
      awardedAt: iso(row.awardedAt),
      durationSec: row.durationSec,
      ...(row.bestRounds === undefined ? {} : { bestRounds: row.bestRounds }),
    })),
  );
  const prizes = Object.entries(db.userPrizes ?? {}).map(([userId, row]) => ({ userId, received: row.received === true, receivedAt: row.received ? iso(row.receivedAt) : '' }));
  const users = Object.values(db.users).map((u) => ({ id: u.id, createdAt: iso(u.createdAt) }));
  return buildReport({ users, progress, ledger, prizes, challenges, events: db.userActivity ?? [], period: periodOf(from, to), nowMs: Date.now() });
}

const PRIZE_NOTE_MAX = 500;
const NOTE_FORBIDDEN = /[\p{Cc}\p{Cf}\u2028\u2029]/u;

/** Prize hand-out of a user (api/src/handlers/admin-users.ts prizeView). Never part of a student-facing response. */
function prizeView(db, userId) {
  const row = db.userPrizes?.[userId];
  return {
    received: row?.received === true,
    receivedAt: row?.received && row.receivedAt ? nowIso(row.receivedAt) : null,
    note: row?.note ?? '',
    updatedAt: row?.updatedAt ? nowIso(row.updatedAt) : null,
  };
}

function parsePrizeNote(raw) {
  if (typeof raw !== 'string') throw new HttpError(400, 'bad_request', 'note 는 문자열이어야 해요.');
  const note = raw.normalize('NFC').replace(/\r\n?/g, '\n').trim();
  if ([...note].length > PRIZE_NOTE_MAX) throw new HttpError(400, 'bad_request', `메모는 ${PRIZE_NOTE_MAX}자 이하로 입력해 주세요.`);
  if (NOTE_FORBIDDEN.test(note.replace(/[\n\t\u200C\u200D]/g, ''))) throw new HttpError(400, 'bad_request', '메모에 사용할 수 없는 문자(제어 문자)가 있어요.');
  return note;
}

/** Partial update like the real PATCH: only `received` / `note` that were sent change; receivedAt is stamped on false → true and cleared on true → false. */
function patchPrize(db, userId, body) {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) throw new HttpError(400, 'bad_request', 'JSON 객체를 보내 주세요.');
  const unknown = Object.keys(body).find((key) => key !== 'received' && key !== 'note');
  if (unknown) throw new HttpError(400, 'bad_request', `알 수 없는 필드예요: ${unknown.slice(0, 40)}`);
  if (!('received' in body) && !('note' in body)) throw new HttpError(400, 'bad_request', 'received 또는 note 중 하나는 보내 주세요.');
  const now = Date.now();
  const row = db.userPrizes[userId] ?? { received: false, receivedAt: 0, note: '', updatedAt: 0 };
  const next = { ...row, updatedAt: now };
  if ('received' in body) {
    next.received = bool(body.received, 'received');
    if (!next.received) next.receivedAt = 0;
    else if (!row.received) next.receivedAt = now;
  }
  if ('note' in body) next.note = parsePrizeNote(body.note);
  db.userPrizes[userId] = next;
}

function adminUserRow(db, u) {
  const ledger = ledgerOf(db, u.id);
  return {
    id: u.id,
    email: u.email ?? null,
    nickname: u.nickname || null,
    totalPoints: pointsOf(db, u.id).total,
    completedChallenges: Object.keys(ledger)
      .filter((id) => !ledger[id].partial)
      .sort(),
    lastSeenAt: nowIso(u.lastSeenAt),
    createdAt: nowIso(u.createdAt),
    prize: prizeView(db, u.id),
  };
}

const SORTS = {
  lastSeenAt: (a, b) => b.lastSeenAt - a.lastSeenAt,
  createdAt: (a, b) => b.createdAt - a.createdAt,
  points: (a, b) => b.points - a.points,
  email: (a, b) => (a.email == null) - (b.email == null) || String(a.email ?? '').localeCompare(String(b.email ?? '')),
};

function adminUserList(db, query) {
  const sort = query.sort ?? 'lastSeenAt';
  if (!(sort in SORTS)) throw new HttpError(400, 'bad_request', 'sort 값이 올바르지 않아요.');
  const limit = query.limit === undefined ? 50 : Number(query.limit);
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw new HttpError(400, 'bad_request', 'limit 는 1~100 이어야 해요.');
  const text = query.query === undefined ? '' : String(query.query).trim();
  if (query.query !== undefined && (text.length < 1 || text.length > 100)) throw new HttpError(400, 'bad_request', 'query 는 1~100자여야 해요.');
  let offset = 0;
  if (query.cursor !== undefined && query.cursor !== '') {
    try {
      offset = JSON.parse(b64urlDecode(String(query.cursor))).o;
    } catch {
      offset = NaN;
    }
    if (!Number.isInteger(offset) || offset < 0) throw new HttpError(400, 'bad_request', 'cursor 가 올바르지 않아요.');
  }
  const needle = searchKey(text);
  const prizeFilter = query.prize === undefined || query.prize === '' ? null : String(query.prize);
  if (prizeFilter !== null && prizeFilter !== 'received' && prizeFilter !== 'pending') throw new HttpError(400, 'bad_request', 'prize 는 received | pending 중 하나여야 해요.');
  const searched = Object.values(db.users).filter((u) => !needle || searchKey(u.email).includes(needle) || searchKey(u.nickname).includes(needle));
  const receivedCount = searched.filter((u) => db.userPrizes?.[u.id]?.received === true).length;
  const rows = searched
    .filter((u) => prizeFilter === null || (db.userPrizes?.[u.id]?.received === true) === (prizeFilter === 'received'))
    .map((u) => ({ ...u, points: pointsOf(db, u.id).total }))
    .sort((a, b) => SORTS[sort](a, b) || a.id.localeCompare(b.id));
  const page = rows.slice(offset, offset + limit);
  const next = offset + limit < rows.length ? b64urlEncode(JSON.stringify({ o: offset + limit })) : null;
  return { users: page.map((u) => adminUserRow(db, u)), matched: rows.length, prizeCounts: { received: receivedCount, pending: searched.length - receivedCount }, nextCursor: next, serverTime: nowIso() };
}

async function adminUserDetail(db, user) {
  const labs = await challengeLabs();
  const rows = [];
  for (const lab of labs) {
    const run = db.challengeProgress[user.id]?.[lab.id];
    const entry = ledgerOf(db, user.id)[lab.id];
    if (!isPublished(db, lab) && !run && !entry) continue;
    const outline = await outlineOf(lab.id);
    const current = currentRun(db, user.id, lab);
    rows.push({
      id: lab.id,
      title: lab.title,
      points: lab.points,
      published: isPublished(db, lab),
      state: stateOf(db, user.id, lab, outline),
      misses: current?.misses ?? 0,
      hints: current?.hints ?? 0,
      ...(run?.firstStartedAt ? { startedAt: nowIso(run.firstStartedAt) } : {}),
      ...(current?.lastEventAt ? { lastEventAt: nowIso(current.lastEventAt) } : {}),
      ...(entry ? { durationSec: entry.durationSec } : {}),
    });
  }
  return {
    user: { ...userView(user), lastSeenAt: nowIso(user.lastSeenAt) },
    points: pointsOf(db, user.id),
    challenges: rows,
    prize: prizeView(db, user.id),
    serverTime: nowIso(),
  };
}

async function adminAccountsRoute(db, method, path, query, body) {
  let m;
  if (method === 'GET' && path === '/api/admin/challenges/stats') return { status: 200, body: await adminChallengeStats(db) };
  if (method === 'GET' && path === '/api/admin/report') return { status: 200, body: await adminReport(db, query) };

  if (method === 'PATCH' && (m = path.match(/^\/api\/admin\/challenges\/([^/]+)$/))) {
    const { lab } = await findChallenge(db, decodeURIComponent(m[1]), { onlyPublished: false });
    if (body === null || typeof body !== 'object') throw new HttpError(400, 'bad_request', '변경할 내용이 없어요.');
    db.challengeConfig[lab.id] = { published: bool(body.published, 'published'), updatedAt: Date.now() };
    saveDb(db);
    return { status: 200, body: { challenge: { id: lab.id, title: lab.title, points: lab.points, published: db.challengeConfig[lab.id].published } } };
  }

  if (method === 'GET' && path === '/api/admin/users') return { status: 200, body: adminUserList(db, query) };

  if ((m = path.match(/^\/api\/admin\/users\/([^/]+)\/prize$/))) {
    const userId = decodeURIComponent(m[1]).toLowerCase();
    if (!db.users[userId]) throw new HttpError(404, 'not_found', '사용자를 찾을 수 없어요.');
    if (method === 'GET') return { status: 200, body: { prize: prizeView(db, userId), serverTime: nowIso() } };
    if (method === 'PATCH') {
      patchPrize(db, userId, body);
      saveDb(db);
      return { status: 200, body: { prize: prizeView(db, userId), serverTime: nowIso() } };
    }
    return null;
  }

  if ((m = path.match(/^\/api\/admin\/users\/([^/]+)(?:\/challenges\/([^/]+)\/reset)?$/))) {
    const userId = decodeURIComponent(m[1]).toLowerCase();
    const user = db.users[userId];
    if (!user) throw new HttpError(404, 'not_found', '사용자를 찾을 수 없어요.');

    if (!m[2]) {
      if (method === 'GET') return { status: 200, body: await adminUserDetail(db, user) };
      if (method === 'DELETE') {
        removeUserRows(db, userId);
        saveDb(db);
        return { status: 204, body: null };
      }
      return null;
    }

    if (method === 'POST') {
      const cid = decodeURIComponent(m[2]);
      const revoke = body?.revokePoints === undefined ? false : bool(body.revokePoints, 'revokePoints');
      const known = (await challengeLabs()).some((l) => l.id === cid);
      const run = db.challengeProgress[userId]?.[cid];
      const entry = db.pointLedger[userId]?.[cid];
      if (!known && !run && !entry) throw new HttpError(404, 'not_found', '챌린지를 찾을 수 없어요.');
      if (run) Object.assign(run, { done: 0, misses: 0, hints: 0, runStartedAt: 0, runResult: '' });
      if (revoke && entry) delete db.pointLedger[userId][cid];
      saveDb(db);
      return { status: 200, body: await adminUserDetail(db, user) };
    }
  }
  return null;
}

const isAccountsPath = (path) => path === '/api/account' || path.startsWith('/api/challenges') || path.startsWith('/api/admin/challenges/') || path.startsWith('/api/admin/users') || path === '/api/admin/report';

async function route(method, path, query, body, token) {
  const db = loadDb();
  let m;

  if (isAccountsPath(path) && accountsOff()) throw new HttpError(404, 'accounts_disabled', '아직 계정 기능이 준비되지 않았어요.');

  if (path === '/api/account' || path.startsWith('/api/challenges')) {
    const res = await userRoute(db, method, path, body, token);
    if (res) return res;
  }

  if (method === 'POST' && path === '/api/admin/login') {
    const expected = window.HL_CONFIG?.mockAdminKey || 'demo';
    if (typeof body?.key !== 'string' || body.key !== expected) throw new HttpError(401, 'invalid_key', '강사 키가 올바르지 않아요.');
    const t = rid('mka_') + rid('');
    const exp = Date.now() + ADMIN_TTL_MS;
    db.sessions[t] = { role: 'admin', exp };
    saveDb(db);
    return { status: 200, body: { token: t, expiresAt: nowIso(exp) } };
  }

  if (method === 'GET' && path === '/api/classes/open') {
    const out = Object.values(db.classes)
      .filter((c) => c.enrollmentOpen && !c.archived)
      .sort((a, b) => b.createdAt - a.createdAt)
      .map((c) => ({ id: c.id, title: c.title, labId: c.labId, labTitle: c.labTitle }));
    return { status: 200, body: { classes: out } };
  }

  if (method === 'POST' && (m = path.match(/^\/api\/classes\/([^/]+)\/join$/))) {
    const cls = db.classes[m[1]];
    if (!cls) throw new HttpError(404, 'not_found', '클래스를 찾을 수 없어요.');
    if (cls.archived || !cls.enrollmentOpen) throw new HttpError(403, 'enrollment_closed', '지금은 참여를 받지 않는 클래스예요.');
    const nickname = typeof body?.nickname === 'string' ? body.nickname.trim().replace(/\s+/g, ' ') : '';
    if (!nickname || [...nickname].length > 20 || /[\u0000-\u001f]/.test(nickname)) {
      throw new HttpError(400, 'bad_request', '닉네임은 1~20자로 입력해 주세요.');
    }
    const norm = nickname.normalize('NFKC').toLowerCase();
    const taken = Object.values(db.participants).some((p) => p.classId === cls.id && p.nickname.normalize('NFKC').toLowerCase() === norm);
    if (taken) throw new HttpError(409, 'nickname_taken', '이미 사용 중인 닉네임이에요.');
    const outline = await outlineOf(cls.labId);
    const p = { id: rid('p_'), classId: cls.id, nickname, joinedAt: Date.now(), lastSeenAt: Date.now(), misses: 0, hints: 0, done: 0 };
    db.participants[p.id] = p;
    const t = rid('mks_') + rid('');
    const exp = Date.now() + STUDENT_TTL_MS;
    db.sessions[t] = { role: 'student', sub: p.id, cid: cls.id, exp };
    saveDb(db);
    return { status: 201, body: { token: t, expiresAt: nowIso(exp), participant: participantView(p, cls, outline) } };
  }

  if (method === 'GET' && path === '/api/me') {
    const ctx = await studentContext(db, token);
    saveDb(db);
    return { status: 200, body: snapshot(db, ctx) };
  }

  if (method === 'POST' && path === '/api/me/progress') {
    const ctx = await studentContext(db, token);
    const { p, cls, outline } = ctx;
    if (!EVENTS.includes(body?.event)) throw new HttpError(400, 'bad_request', 'event 값이 올바르지 않아요.');
    if (typeof body.sectionId !== 'string') throw new HttpError(400, 'bad_request', 'sectionId 가 필요해요.');
    if (cls.archived) throw new HttpError(403, 'class_archived', '종료된 클래스예요.');
    const section = outline.sections.find((s) => s.id === body.sectionId);
    if (!section) throw new HttpError(400, 'bad_request', '알 수 없는 sectionId 예요.');

    if (body.event === 'sectionComplete') {
      if (p.done < section.start + section.total) {
        throw new HttpError(409, 'section_incomplete', '아직 끝나지 않은 단계가 있어요.', {
          expected: cursorOf(p.done, outline),
          snapshot: snapshot(db, ctx),
        });
      }
      saveDb(db);
      return { status: 200, body: snapshot(db, ctx) };
    }

    if (typeof body.stepId !== 'string' || !Number.isInteger(body.actionIndex) || body.actionIndex < 0) {
      throw new HttpError(400, 'bad_request', 'stepId, actionIndex 가 필요해요.');
    }
    const expected = cursorOf(p.done, outline);
    if (!expected || expected.sectionId !== body.sectionId || expected.stepId !== body.stepId || expected.actionIndex !== body.actionIndex) {
      saveDb(db);
      throw new HttpError(409, 'cursor_mismatch', '진행 상태가 서버와 달라요.', { expected, snapshot: snapshot(db, ctx) });
    }
    if (!cls.gates[expected.sectionId]) {
      throw new HttpError(403, 'gate_closed', '강사가 아직 이 섹션을 열지 않았어요.', { sectionId: expected.sectionId });
    }
    if (body.event === 'action') p.done += 1;
    else if (body.event === 'miss') p.misses += 1;
    else p.hints += 1;
    saveDb(db);
    return { status: 200, body: snapshot(db, ctx) };
  }

  if (method === 'POST' && path === '/api/me/restart') {
    const ctx = await studentContext(db, token);
    if (ctx.cls.archived) throw new HttpError(403, 'class_archived', '종료된 클래스예요.');
    Object.assign(ctx.p, { done: 0, misses: 0, hints: 0 });
    lowerHand(ctx.p);
    saveDb(db);
    return { status: 200, body: snapshot(db, ctx) };
  }

  if (method === 'POST' && path === '/api/me/help') {
    const ctx = await studentContext(db, token);
    const { p, cls, outline } = ctx;
    if (typeof body?.raised !== 'boolean') throw new HttpError(400, 'bad_request', 'raised 는 true/false 여야 해요.');
    if (cls.archived) throw new HttpError(403, 'class_archived', '종료된 클래스예요.');
    if (isRaised(p) !== body.raised) {
      const now = Date.now();
      const wait = (p.helpChangedAt || 0) + HELP_MIN_INTERVAL_MS() - now;
      if (p.helpChangedAt && wait > 0) {
        const retryAfterSec = Math.max(1, Math.ceil(wait / 1000));
        throw new HttpError(429, 'rate_limited', '도움 요청을 너무 자주 바꾸고 있어요. 잠시 후 다시 시도해 주세요.', { retryAfterSec });
      }
      if (body.raised) raiseHand(p, cursorOf(clamp(p.done, 0, outline.flat.length), outline), now);
      else Object.assign(lowerHand(p), { helpChangedAt: now });
    }
    saveDb(db);
    return { status: 200, body: { help: helpView(p), serverTime: nowIso() } };
  }

  /* admin */
  if (path.startsWith('/api/admin/')) {
    authenticate(db, token, 'admin');

    const accountsRes = await adminAccountsRoute(db, method, path, query, body);
    if (accountsRes) return accountsRes;

    if (method === 'GET' && path === '/api/admin/classes') {
      const wantArchived = query.archived === 'true' || query.archived === true;
      const rows = [];
      for (const cls of Object.values(db.classes).filter((c) => c.archived === wantArchived).sort((a, b) => b.createdAt - a.createdAt)) {
        const outline = await outlineOf(cls.labId);
        if (outline) rows.push(classAdmin(db, cls, outline, Date.now()));
      }
      return { status: 200, body: { classes: rows } };
    }

    if (method === 'POST' && path === '/api/admin/classes') {
      const title = typeof body?.title === 'string' ? body.title.trim() : '';
      if (!title || title.length > 60) throw new HttpError(400, 'bad_request', '클래스 이름은 1~60자로 입력해 주세요.');
      const outline = typeof body?.labId === 'string' ? await outlineOf(body.labId) : null;
      if (!outline) throw new HttpError(400, 'bad_request', '존재하지 않는 랩이에요.');
      if (outline.lab.kind === 'challenge') throw new HttpError(400, 'bad_request', '챌린지는 클래스로 만들 수 없어요.');
      const t = Date.now();
      const cls = {
        id: rid('c_'),
        title,
        labId: outline.lab.id,
        labTitle: outline.lab.title,
        labVersion: outline.lab.version,
        enrollmentOpen: false,
        archived: false,
        gates: Object.fromEntries(outline.sections.map((s) => [s.id, false])),
        createdAt: t,
        updatedAt: t,
      };
      db.classes[cls.id] = cls;
      saveDb(db);
      return { status: 201, body: { class: classAdmin(db, cls, outline, t) } };
    }

    if ((m = path.match(/^\/api\/admin\/classes\/([^/]+)(?:\/participants\/([^/]+)(\/reset|\/help\/resolve)?)?$/))) {
      const cls = db.classes[m[1]];
      if (!cls) throw new HttpError(404, 'not_found', '클래스를 찾을 수 없어요.');
      const outline = await outlineOf(cls.labId);
      if (!outline) throw new HttpError(500, 'server_error', '랩 정보를 찾을 수 없어요.');

      if (!m[2]) {
        if (method === 'GET') {
          const now = Date.now();
          const roster = Object.values(db.participants)
            .filter((p) => p.classId === cls.id)
            .sort((a, b) => a.joinedAt - b.joinedAt)
            .map((p) => participantView(p, cls, outline, now));
          return { status: 200, body: { class: classAdmin(db, cls, outline, now), roster, serverTime: nowIso(now) } };
        }
        if (method === 'PATCH') {
          if (body === null || typeof body !== 'object') throw new HttpError(400, 'bad_request', '변경할 내용이 없어요.');
          if ('title' in body) {
            const title = typeof body.title === 'string' ? body.title.trim() : '';
            if (!title || title.length > 60) throw new HttpError(400, 'bad_request', '클래스 이름은 1~60자로 입력해 주세요.');
            cls.title = title;
          }
          if ('enrollmentOpen' in body) cls.enrollmentOpen = bool(body.enrollmentOpen, 'enrollmentOpen');
          if ('archived' in body) {
            cls.archived = bool(body.archived, 'archived');
            if (cls.archived) cls.enrollmentOpen = false;
          }
          if ('gates' in body) {
            if (body.gates === null || typeof body.gates !== 'object') throw new HttpError(400, 'bad_request', 'gates 형식이 올바르지 않아요.');
            for (const [sectionId, open] of Object.entries(body.gates)) {
              if (!outline.sections.some((s) => s.id === sectionId)) throw new HttpError(400, 'bad_request', `알 수 없는 섹션: ${sectionId}`);
              cls.gates[sectionId] = bool(open, `gates.${sectionId}`);
            }
          }
          cls.updatedAt = Date.now();
          saveDb(db);
          return { status: 200, body: { class: classAdmin(db, cls, outline, cls.updatedAt) } };
        }
      } else {
        const p = db.participants[m[2]];
        if (!p || p.classId !== cls.id) throw new HttpError(404, 'not_found', '참여자를 찾을 수 없어요.');
        if (method === 'POST' && m[3] === '/reset') {
          Object.assign(p, { done: 0, misses: 0, hints: 0 });
          clearHelp(p);
          saveDb(db);
          return { status: 200, body: { participant: participantView(p, cls, outline) } };
        }
        if (method === 'POST' && m[3] === '/help/resolve') {
          if (isRaised(p)) {
            lowerHand(p);
            p.helpResolvedAt = Date.now();
            saveDb(db);
          }
          return { status: 200, body: { participant: participantView(p, cls, outline) } };
        }
        if (method === 'DELETE' && !m[3]) {
          delete db.participants[p.id];
          for (const [t, s] of Object.entries(db.sessions)) if (s.sub === p.id) delete db.sessions[t];
          saveDb(db);
          return { status: 204, body: null };
        }
      }
    }
  }

  throw new HttpError(404, 'not_found', '존재하지 않는 API 예요.');
}

/** Contract-shaped fake server: resolves { status, body } and never throws for HTTP errors. */
export async function handle({ method, path, query = {}, body = null, token = null }) {
  const latency = window.HL_CONFIG?.mockLatencyMs ?? 0;
  if (latency) await new Promise((r) => setTimeout(r, latency));
  try {
    return await withDbLock(() => route(method.toUpperCase(), path, query, body, token));
  } catch (error) {
    if (error instanceof HttpError) return { status: error.status, body: { error: error.message, code: error.code, ...error.extra } };
    console.error('[mock-api]', error);
    return { status: 500, body: { error: '서버에 문제가 생겼어요.', code: 'server_error' } };
  }
}

/* ───────── debug helpers ───────── */

export function reset() {
  saveDb(fresh());
}

/** Creates a class with fake participants in every status (for reviewing the admin UI). */
export async function seedDemo({ labId, title = '데모 클래스' } = {}) {
  const manifest = await loadManifest();
  const lab = (labId && manifest.labs.find((l) => l.id === labId)) || manifest.labs.find((l) => !l.id.startsWith('_') && l.kind !== 'challenge') || manifest.labs.find((l) => l.kind !== 'challenge') || manifest.labs[0];
  if (!lab) throw new Error('No labs in labs/index.json');
  const outline = await outlineOf(lab.id);
  return withDbLock(async () => {
    const db = loadDb();
    const t = Date.now();
    const cls = {
      id: rid('c_'),
      title,
      labId: lab.id,
      labTitle: lab.title,
      labVersion: lab.version,
      enrollmentOpen: true,
      archived: false,
      gates: Object.fromEntries(outline.sections.map((s, i) => [s.id, i === 0])),
      createdAt: t,
      updatedAt: t,
    };
    db.classes[cls.id] = cls;
    const total = outline.flat.length;
    const first = outline.sections[0];
    const rows = [
      ['민지', 0, 0, 0, 2],
      ['준호', Math.ceil(first.total * 0.3), 1, 0, 3],
      ['서연', Math.ceil(first.total * 0.6), 0, 1, 5],
      ['도윤', Math.ceil(first.total * 0.8), 3, 2, 8],
      ['하은', first.total, 0, 0, 4],
      ['지후', first.total, 1, 1, 90],
      ['유나', Math.min(total, first.total + 1), 2, 0, 6],
    ];
    rows.forEach(([nickname, done, misses, hints, secAgo], i) => {
      const id = rid('p_');
      db.participants[id] = { id, classId: cls.id, nickname, joinedAt: t - (rows.length - i) * 30000, lastSeenAt: t - secAgo * 1000, misses, hints, done, bot: true };
      if (nickname === '도윤') raiseHand(db.participants[id], cursorOf(done, outline), t - 95000);
    });
    saveDb(db);
    return cls.id;
  });
}

/** Advances fake participants every few seconds so the roster visibly changes. Returns stop(). */
export function simulate({ classId, everyMs = 2500 } = {}) {
  const timer = setInterval(
    () =>
      withDbLock(async () => {
        const db = loadDb();
        const cls = db.classes[classId] ?? Object.values(db.classes).find((c) => !c.archived);
        if (!cls) return;
        const outline = await outlineOf(cls.labId);
        const bots = Object.values(db.participants).filter((p) => p.classId === cls.id && p.bot);
        for (const p of bots) {
          p.lastSeenAt = Date.now();
          const cursor = cursorOf(p.done, outline);
          if (!cursor || !cls.gates[cursor.sectionId]) continue;
          const roll = Math.random();
          if (roll < 0.55) p.done += 1;
          else if (roll < 0.7) p.misses += 1;
          else if (roll < 0.78) p.hints += 1;
          // now and then a fake student raises a hand; if nobody answers it they give up after a while
          if (isRaised(p)) {
            if (Date.now() - p.helpSince > 60000 && Math.random() < 0.1) Object.assign(lowerHand(p), { helpChangedAt: Date.now() });
          } else if (Math.random() < 0.02) raiseHand(p, cursor);
        }
        saveDb(db);
      }),
    everyMs,
  );
  return () => clearInterval(timer);
}

export const dump = () => loadDb();

/* ───────── accounts debug helpers (mock only) ───────── */

function ensureUser(db, email, { nickname, createdAt = Date.now(), lastSeenAt = createdAt } = {}) {
  const address = normalizeEmail(email);
  if (!isEmail(address)) throw new Error(`올바른 이메일이 아니에요: ${email}`);
  const id = userIdFor(address);
  const user = (db.users[id] ??= { id, email: address, nickname: null, createdAt, lastLoginAt: createdAt, lastSeenAt });
  if (nickname !== undefined) user.nickname = nickname;
  return user;
}

/** Marks a challenge as completed for `email` exactly like a first full run would (ledger row with the lab's current points). */
export async function completeChallenge({ email, challengeId, nickname, durationSec = 420, at = Date.now() }) {
  return withDbLock(async () => {
    const db = loadDb();
    const { lab, outline } = await findChallenge(db, challengeId, { onlyPublished: false });
    const user = ensureUser(db, email, { nickname });
    (db.pointLedger[user.id] ??= {})[lab.id] = { points: lab.points, awardedAt: at, durationSec, labVersion: lab.version };
    const store = (db.challengeProgress[user.id] ??= {});
    store[lab.id] = { done: outline.flat.length, misses: 0, hints: 0, version: lab.version, runStartedAt: at - durationSec * 1000, firstStartedAt: at - durationSec * 1000, lastEventAt: at, runResult: 'awarded' };
    saveDb(db);
    return { userId: user.id, points: lab.points };
  });
}

/** A game challenge with a PARTIAL best score of `rounds` right rounds (ledger row floor(points × rounds ÷ total), the run itself back at the start). */
export async function setChallengeBest({ email, challengeId, rounds, nickname, at = Date.now() }) {
  return withDbLock(async () => {
    const db = loadDb();
    const { lab, outline } = await findChallenge(db, challengeId, { onlyPublished: false });
    const total = outline.flat.length;
    const user = ensureUser(db, email, { nickname });
    const points = Math.floor((lab.points * clamp(rounds, 0, total)) / total);
    (db.pointLedger[user.id] ??= {})[lab.id] = { points, awardedAt: at, durationSec: rounds * 6, labVersion: lab.version, bestRounds: rounds, ...(points >= lab.points ? {} : { partial: true }) };
    (db.challengeProgress[user.id] ??= {})[lab.id] = { done: 0, misses: 1, hints: 0, version: lab.version, runStartedAt: 0, firstStartedAt: at - rounds * 6000, lastEventAt: at, runResult: '' };
    saveDb(db);
    return { userId: user.id, points };
  });
}

/** Puts the user's current run at `done` actions (no points). Creates the user when missing. */
export async function setChallengeProgress({ email, challengeId, done, misses = 0, hints = 0, nickname }) {
  return withDbLock(async () => {
    const db = loadDb();
    const { lab, outline } = await findChallenge(db, challengeId, { onlyPublished: false });
    const user = ensureUser(db, email, { nickname });
    const now = Date.now();
    (db.challengeProgress[user.id] ??= {})[lab.id] = {
      done: clamp(done, 0, outline.flat.length),
      misses,
      hints,
      version: lab.version,
      runStartedAt: done > 0 ? now - 60000 : 0,
      firstStartedAt: done > 0 ? now - 60000 : 0,
      lastEventAt: now,
      runResult: '',
    };
    saveDb(db);
    return { userId: user.id };
  });
}

const DEMO_PEOPLE = [
  ['minji@example.com', '민지'],
  ['junho.park@example.com', '준호'],
  ['seoyeon@contoso.com', '서연'],
  ['doyun.kim@example.com', '도윤'],
  ['haeun@example.com', '하은'],
  ['jihu.lee@fabrikam.com', null],
  ['yuna@example.com', '유나'],
  ['siwoo@example.com', '시우'],
  ['arin.choi@example.com', '아린'],
  ['hyunwoo@contoso.com', '현우'],
  ['soyul@example.com', '소율'],
  ['ethan.cho@example.com', 'Ethan'],
];

/** Fills the mock DB with users in every challenge state (not started / in progress / completed) so the admin challenge mode has something to show. */
export async function seedChallengeDemo({ users = DEMO_PEOPLE.length } = {}) {
  const labs = await challengeLabs();
  if (!labs.length) throw new Error('labs/index.json 에 kind: "challenge" 랩이 없어요.');
  return withDbLock(async () => {
    const db = loadDb();
    const t = Date.now();
    for (const [i, [email, nickname]] of DEMO_PEOPLE.slice(0, users).entries()) {
      const createdAt = t - (i + 1) * 31 * 3600 * 1000;
      const user = ensureUser(db, email, { nickname: nickname ?? undefined, createdAt, lastSeenAt: i % 5 === 4 ? t - 12 * 86400000 : t - (i * 97 + 5) * 60000 });
      for (const [j, lab] of labs.entries()) {
        const outline = await outlineOf(lab.id);
        const total = outline.flat.length;
        const pattern = (i + j) % 4;
        if (pattern === 2) continue;
        const startedAt = user.lastSeenAt - (200 + ((i * 53 + j * 31) % 400)) * 1000;
        if (pattern === 1) {
          (db.challengeProgress[user.id] ??= {})[lab.id] = { done: Math.max(1, Math.ceil(total * (0.2 + 0.2 * ((i + j) % 3)))), misses: i % 3, hints: (i + j) % 2, version: lab.version, runStartedAt: startedAt, firstStartedAt: startedAt, lastEventAt: user.lastSeenAt, runResult: '' };
        } else {
          const durationSec = 240 + ((i * 71 + j * 113) % 540);
          (db.pointLedger[user.id] ??= {})[lab.id] = { points: lab.points, awardedAt: startedAt + durationSec * 1000, durationSec, labVersion: lab.version };
          (db.challengeProgress[user.id] ??= {})[lab.id] = { done: total, misses: pattern === 3 ? 2 : 0, hints: pattern === 3 ? 1 : 0, version: lab.version, runStartedAt: startedAt, firstStartedAt: startedAt, lastEventAt: startedAt + durationSec * 1000, runResult: 'awarded' };
        }
      }
    }
    saveDb(db);
    return { users: Math.min(users, DEMO_PEOPLE.length), challenges: labs.map((l) => l.id) };
  });
}

/** Replaces the mock's activity log (`userActivity`, rows like api/src/activity.ts writes: day, id, userId, type, at, …). Tests use it to control what the report shows. */
export async function setActivity(events) {
  return withDbLock(async () => {
    const db = loadDb();
    db.userActivity = Array.isArray(events) ? events : [];
    saveDb(db);
    return db.userActivity.length;
  });
}

/**
 * Replaces the accounts tables with a made-up two-day event for the report page: ~64 people with runs, scores, prizes and (unless `withEvents` is false)
 * the activity events. Invented names and addresses only (assets/js/shared/mock-report-seed.js).
 */
export async function seedReportDemo({ users = 64, base = Date.now(), withEvents = true } = {}) {
  const [{ demoReportData }, { loadQuestionTexts }] = await Promise.all([import('./mock-report-seed.js'), import('./question-labels.js')]);
  const labs = [];
  const questions = {};
  for (const lab of await challengeLabs()) {
    if (lab.status !== 'published') continue;
    const kind = lab.game?.kind === 'exam' ? 'exam' : lab.game ? 'game' : 'click';
    labs.push({ id: lab.id, kind, points: lab.points, total: (await outlineOf(lab.id)).flat.length, version: lab.version });
    if (kind !== 'click') {
      const ids = [...(await loadQuestionTexts(lab.id, kind)).keys()];
      if (ids.length) questions[lab.id] = ids;
    }
  }
  if (!labs.length) throw new Error('labs/index.json 에 공개된 챌린지가 없어요.');
  return withDbLock(async () => {
    const db = loadDb();
    const data = demoReportData({ labs, questions, idFor: userIdFor, base, users });
    Object.assign(db, { users: data.users, challengeProgress: data.challengeProgress, pointLedger: data.pointLedger, userPrizes: data.userPrizes, userActivity: withEvents ? data.activity : [] });
    saveDb(db);
    return { users: Object.keys(data.users).length, events: db.userActivity.length, challenges: labs.map((l) => l.id) };
  });
}

if (typeof window !== 'undefined') window.HL_MOCK = { reset, seedDemo, simulate, dump, seedChallengeDemo, seedReportDemo, setActivity, completeChallenge, setChallengeProgress, userTokenFor, userIdFor };
