import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT } from '../../tools/build/lib.mjs';
import { userIdFor } from '../../assets/js/shared/mock-api.js';
import { adminLogin, buildDb, fixtureManifest, seedDb } from './helpers.mjs';

/* Shared fixtures for the admin challenge-mode tests: a manifest with challenges, a mock DB with accounts, and a timer spy. */

const ext = JSON.parse(readFileSync(join(ROOT, 'tests', 'fixtures', 'labs-ext', 'index.json'), 'utf8'));
const chOk = ext.labs.find((lab) => lab.id === 'ch-ok');
export const CH_ACTIONS = chOk.totals.actions;

export const CHALLENGE_TITLES = [
  '첫 프롬프트 보내기',
  '파일 올려 요약 받기',
  '엑셀 피벗 테이블 만들기',
  '회의록 자동 정리하기',
  'Copilot 으로 메일 초안 쓰기',
  '폴더 정리 자동화',
  '발표 자료 한 장 만들기',
  '데이터 시각화 도전',
  '프롬프트 다듬기 고급',
  '업무 보고서 한 번에 끝내기',
];

export const LONG_TITLE = '2026년 하반기 신규 입사자 온보딩을 위한 Copilot 업무 자동화 종합 실습 챌린지 (아주 긴 이름)';

/** Index entry of one synthetic challenge (the 5-action ch-ok shape with its own id, title, points and order). */
export function challengeLab(i, { title = CHALLENGE_TITLES[(i - 1) % CHALLENGE_TITLES.length], points = 50 + (i % 4) * 25, status = 'published' } = {}) {
  return { ...chOk, id: `ch-${i}`, title, order: i, points, status, tags: [] };
}

/** The class fixture manifest plus `count` challenges (kind: "challenge"). `titles` overrides the first titles. */
export function challengeManifest({ count = 3, titles = [], points = {}, status = {} } = {}) {
  const base = fixtureManifest({ challenges: 0 }); // the shared helper now adds its own default challenges (ch-first-prompt …): these tests bring theirs (ch-1 …)
  const labs = Array.from({ length: count }, (_, k) => challengeLab(k + 1, { ...(titles[k] ? { title: titles[k] } : {}), ...(points[k + 1] ? { points: points[k + 1] } : {}), ...(status[k + 1] ? { status: status[k + 1] } : {}) }));
  return { ...base, labs: [...base.labs, ...labs] };
}

const guid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const MIN = 60000;

/**
 * Mock DB with accounts. users[]: { email, nickname, seen (minutes since last active), age (minutes since signup), done: { 'ch-1': 'all' | n },
 * sec (duration of a completion), misses, hints }. A challenge marked 'all' gets a ledger row (points); a number is a run in progress.
 */
export function buildAccountsDb({ users, manifest = challengeManifest(), now = Date.now(), config = {} }) {
  const db = { ...buildDb({ classes: [], manifest }), users: {}, challengeProgress: {}, pointLedger: {}, challengeConfig: config };
  const labs = new Map(manifest.labs.filter((l) => l.kind === 'challenge').map((l) => [l.id, l]));
  users.forEach((spec, i) => {
    const email = spec.email === undefined ? `user${i + 1}@example.com` : spec.email;
    const id = spec.id ?? (email ? userIdFor(email) : guid(i + 1));
    const createdAt = now - (spec.age ?? 60 * 24 * (i + 1)) * MIN;
    const lastSeenAt = now - (spec.seen ?? i * 7 + 2) * MIN;
    db.users[id] = { id, email, nickname: spec.nickname ?? null, createdAt, lastLoginAt: lastSeenAt, lastSeenAt };
    for (const [cid, how] of Object.entries(spec.done ?? {})) {
      const lab = labs.get(cid);
      const total = lab.totals.actions;
      const startedAt = lastSeenAt - (spec.sec ?? 420) * 1000;
      const run = { done: how === 'all' ? total : how, misses: spec.misses ?? 0, hints: spec.hints ?? 0, version: lab.version, runStartedAt: startedAt, firstStartedAt: startedAt, lastEventAt: lastSeenAt, runResult: how === 'all' ? 'awarded' : '' };
      (db.challengeProgress[id] ??= {})[cid] = run;
      if (how === 'all') (db.pointLedger[id] ??= {})[cid] = { points: lab.points, awardedAt: lastSeenAt, durationSec: spec.sec ?? 420, labVersion: lab.version };
    }
  });
  return db;
}

/** A readable roster that exercises every state: completed, in progress, not started, no nickname, no e-mail, long values. */
export function sampleUsers() {
  return [
    { email: 'minji@example.com', nickname: '민지', seen: 1, done: { 'ch-1': 'all', 'ch-2': 'all', 'ch-3': 2 }, sec: 540 },
    { email: 'junho.park@contoso.com', nickname: '준호', seen: 5, done: { 'ch-1': 'all', 'ch-2': 3 }, sec: 300 },
    { email: 'seoyeon@example.com', nickname: '서연', seen: 22, done: { 'ch-1': 4 }, misses: 2, hints: 1 },
    { email: 'doyun.kim@fabrikam.com', nickname: null, seen: 190, done: { 'ch-1': 'all' }, sec: 660 },
    { email: 'haeun@example.com', nickname: '하은', seen: 60 * 30, done: {} },
    { email: null, nickname: 'Ethan', seen: 60 * 24 * 12, done: { 'ch-2': 'all', 'ch-3': 'all', 'ch-1': 'all' }, sec: 780 },
  ];
}

/** Users for paging tests: `n` people with distinct, sortable e-mails and points. */
export function manyUsers(n) {
  return Array.from({ length: n }, (_, i) => ({
    email: `member${String(i + 1).padStart(3, '0')}@example.com`,
    nickname: `멤버${i + 1}`,
    seen: 300 - i,
    done: i % 3 === 0 ? { 'ch-1': 'all' } : i % 3 === 1 ? { 'ch-1': 2 } : {},
  }));
}

/* ───────── browser side ───────── */

/** Counts the timers that poll.js and the challenge admin modules still have pending, to prove a destroyed view leaves none behind. */
export const installTimerSpy = (context) =>
  context.addInitScript(() => {
    const pending = new Map();
    const tag = () => {
      // only the synchronous frames: timers that an awaited API call (mock latency) starts on behalf of a poller are not the poller's
      const stack = (new Error().stack || '').split('\n').filter((line) => !/^\s*at async /.test(line)).join('\n');
      if (/\/poll\.js/.test(stack)) return 'poll';
      if (/\/admin\/challenge/.test(stack)) return 'challenge';
      return null;
    };
    const { setTimeout: st, clearTimeout: ct, setInterval: si, clearInterval: ci } = window;
    window.setTimeout = function (fn, ms, ...rest) {
      const t = tag();
      if (!t) return st.call(window, fn, ms, ...rest);
      const id = st.call(window, (...args) => (pending.delete(id), fn(...args)), ms, ...rest);
      pending.set(id, t);
      return id;
    };
    window.setInterval = function (fn, ms, ...rest) {
      const t = tag();
      const id = si.call(window, fn, ms, ...rest);
      if (t) pending.set(id, t);
      return id;
    };
    window.clearTimeout = (id) => (pending.delete(id), ct.call(window, id));
    window.clearInterval = (id) => (pending.delete(id), ci.call(window, id));
    window.__timers = (name) => [...pending.values()].filter((t) => t === name).length;
  });

export const pendingTimers = (page) => page.evaluate(() => ({ poll: window.__timers('poll'), challenge: window.__timers('challenge') }));

/**
 * Opens /admin/ in a fresh context with the challenge manifest, seeds the mock DB, signs in and lands in challenge mode.
 * Options: manifest, db, mode ('challenge' | 'class' | null = stay where the login lands), viewport, colorScheme, spy (timer spy), accounts ('off').
 */
export async function openChallengeAdmin(env, { manifest = challengeManifest(), db = null, mode = 'challenge', viewport, colorScheme, spy = false, accounts = null } = {}) {
  const ctx = await env.newPage({ viewport, colorScheme });
  const { context, page } = ctx;
  await context.route('**/labs/index.json', (route) => route.fulfill({ contentType: 'application/json', body: JSON.stringify(manifest) }));
  if (spy) await installTimerSpy(context);
  if (accounts === 'off') await configure(context, { mockAccounts: 'off' });
  await page.goto(`${env.base}/admin/`);
  if (db) {
    await seedDb(page, db);
    await page.reload();
  }
  await adminLogin(page);
  await page.locator('#session').waitFor();
  if (mode) await page.goto(`${env.base}/admin/?mode=${mode}`);
  return ctx;
}

/** Merges `values` into window.HL_CONFIG the moment config.js assigns it (so mock knobs are in place before the first request). */
export const configure = (context, values) =>
  context.addInitScript((extra) => {
    let current;
    Object.defineProperty(window, 'HL_CONFIG', {
      configurable: true,
      get: () => current,
      set: (value) => {
        current = { ...value, ...extra };
      },
    });
  }, values);

/* ───────── stubbed live API (the contract shapes of docs/api-contract.md 5절) ───────── */

export const json = (route, status, body) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
const FUTURE = () => new Date(Date.now() + 8 * 3600e3).toISOString();

export const contractStats = (over = {}) => ({
  users: { total: 128, activeLast7d: 41 },
  challenges: [
    { id: 'ch-1', title: '첫 프롬프트 보내기', points: 50, published: true, started: 40, completed: 31, completionRate: 0.775, avgSeconds: 742, p50Seconds: 690 },
    { id: 'ch-2', title: '파일 올려 요약 받기', points: 80, published: true, started: 0, completed: 0, completionRate: 0, avgSeconds: null },
  ],
  pointsDistribution: {
    totalPointsAwarded: 5400,
    buckets: [
      { label: '0', min: 0, max: 0, users: 20 },
      { label: '1-49', min: 1, max: 49, users: 18 },
      { label: '50-99', min: 50, max: 99, users: 40 },
      { label: '100-199', min: 100, max: 199, users: 30 },
      { label: '200-499', min: 200, max: 499, users: 15 },
      { label: '500+', min: 500, max: null, users: 5 },
    ],
  },
  serverTime: new Date().toISOString(),
  ...over,
});

export const contractUser = (n, over = {}) => ({
  id: guid(n),
  email: `person${n}@example.com`,
  nickname: `사람${n}`,
  totalPoints: n * 10,
  completedChallenges: n % 2 ? ['ch-1'] : [],
  lastSeenAt: new Date(Date.now() - n * 60000).toISOString(),
  createdAt: new Date(Date.now() - n * 86400000).toISOString(),
  ...over,
});

/**
 * Challenge mode against a stubbed live API: config.js points apiBase at the test server and the key login answers 200.
 * routes: { '**\/api/admin/challenges/stats': handler, … } are registered before the page loads. Lands on ?mode=challenge.
 */
export async function openLiveChallengeAdmin(env, { manifest = challengeManifest(), routes = {}, mode = 'challenge', viewport, colorScheme, classMode = true } = {}) {
  const ctx = await env.newPage({ viewport, colorScheme });
  const { context, page } = ctx;
  await context.route('**/labs/index.json', (route) => route.fulfill({ contentType: 'application/json', body: JSON.stringify(manifest) }));
  await context.route('**/assets/js/shared/config.js', (route) =>
    route.fulfill({ contentType: 'text/javascript', body: `window.HL_CONFIG={apiBase:'${env.base}',timeoutMs:4000,pollMs:2000,mockAdminKey:'demo',mockLatencyMs:0,features:{classMode:${classMode}}};` }),
  );
  await context.route('**/api/admin/login', (route) => json(route, 200, { token: 'tok', expiresAt: FUTURE() }));
  for (const [glob, handler] of Object.entries(routes)) await context.route(glob, handler);
  await page.goto(`${env.base}/admin/`);
  await adminLogin(page, 'k');
  await page.locator('#session').waitFor();
  if (mode) await page.goto(`${env.base}/admin/?mode=${mode}`);
  return ctx;
}
