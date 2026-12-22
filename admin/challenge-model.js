/* Challenge admin: pure helpers (formatting, view models, list merging). No DOM, so tests/pages/admin-challenges.model.test.mjs runs them in Node. */

import { groupByCategory } from '../assets/js/shared/challenge-categories.js';

export const PAGE_SIZE = 50;
export const STATS_POLL_MS = 5000;
export const USERS_POLL_MS = 10000;
export const SEARCH_DEBOUNCE_MS = 300;
export const QUERY_MAX = 100;

/** Values of GET /api/admin/users?sort= (docs/api-contract.md 5절). */
export const SORTS = [
  { value: 'lastSeenAt', label: '최근 활동순' },
  { value: 'createdAt', label: '가입 최신순' },
  { value: 'points', label: '포인트 많은 순' },
  { value: 'email', label: '이메일 순' },
];
export const isSort = (value) => SORTS.some((s) => s.value === value);

const clamp = (n, min, max) => Math.min(max, Math.max(min, n));
export const percentOf = (part, total) => (total > 0 ? clamp(Math.round((part / total) * 100), 0, 100) : 0);
export const formatNumber = (n) => (Number.isFinite(n) ? n.toLocaleString('ko-KR') : '-');

/** 45 → '45초', 742 → '약 12분', 5400 → '약 1시간 30분'. null for a missing value. */
export function formatSeconds(sec) {
  if (!Number.isFinite(sec) || sec < 0) return null;
  const s = Math.round(sec);
  if (s < 60) return `${s}초`;
  const totalMin = Math.round(s / 60);
  if (totalMin < 60) return `약 ${totalMin}분`;
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  return m ? `약 ${h}시간 ${m}분` : `약 ${h}시간`;
}

/** Completion rate as a whole percent. The server sends 0~1; derive it from the counts when it is missing. */
export const rateOf = (c) => (Number.isFinite(c?.completionRate) ? clamp(Math.round(c.completionRate * 100), 0, 100) : percentOf(c?.completed ?? 0, c?.started ?? 0));

/** Tiles on top of the page. Only numbers the API provides (completions = sum of the per-challenge `completed`). */
export function summarize(stats) {
  const challenges = stats?.challenges ?? [];
  return {
    users: stats?.users?.total ?? 0,
    active: stats?.users?.activeLast7d ?? 0,
    completions: challenges.reduce((sum, c) => sum + (c.completed || 0), 0),
    points: stats?.pointsDistribution?.totalPointsAwarded ?? 0,
  };
}

/** Challenge cards in the order of the lab manifest (order, then title); unknown ones keep the server order at the end. */
export function orderChallenges(challenges, labMap) {
  const rank = (c) => labMap?.get(c.id)?.order ?? 9999;
  return [...(challenges ?? [])].map((c, i) => ({ c, i })).sort((a, b) => rank(a.c) - rank(b.c) || a.i - b.i).map(({ c }) => c);
}

/** The challenge cards by category ("구간"): fixed category order, `orderChallenges` order inside, empty categories left out, unknown/missing category → last "기타". The category comes from the lab manifest (like `order`), else from the stats row. */
export const sectionsOf = (challenges, labMap) => groupByCategory(orderChallenges(challenges, labMap), (c) => labMap?.get(c.id)?.category ?? c.category);

export const bucketLabel = (b) => {
  if (!Number.isFinite(b?.min)) return String(b?.label ?? '');
  if (b.max === null || b.max === undefined) return `${b.min}점 이상`;
  return b.min === b.max ? `${b.min}점` : `${b.min}–${b.max}점`;
};

/** Rows of the points distribution: bar width relative to the biggest bucket, share relative to all users. */
export function distributionRows(distribution, totalUsers) {
  const buckets = distribution?.buckets ?? [];
  const total = Number.isFinite(totalUsers) ? totalUsers : buckets.reduce((sum, b) => sum + (b.users || 0), 0);
  const max = Math.max(1, ...buckets.map((b) => b.users || 0));
  return buckets.map((b) => ({
    key: String(b.label ?? b.min),
    label: bucketLabel(b),
    users: b.users || 0,
    share: percentOf(b.users || 0, total),
    width: b.users ? Math.max(3, Math.round((b.users / max) * 100)) : 0,
  }));
}

export const nameOf = (u) => String(u?.nickname ?? '').trim() || null;
export const emailOf = (u) => String(u?.email ?? '').trim() || null;
/** '민지' / 'minji@example.com' / '사용자' — for toasts and dialog titles. */
export const labelOf = (u) => nameOf(u) ?? emailOf(u) ?? '사용자';
export const initialOfUser = (u) => [...(nameOf(u) ?? emailOf(u) ?? '?')][0].toUpperCase();
/** What the instructor types to confirm a deletion: the e-mail, else the nickname, else the word 삭제. */
export const deletePhrase = (u) => emailOf(u) ?? nameOf(u) ?? '삭제';
export const phraseMatches = (typed, phrase) => String(typed ?? '').normalize('NFC').trim().toLowerCase() === String(phrase).normalize('NFC').trim().toLowerCase();

/** One chip per challenge state of a user (list + detail). */
export function stateView(state) {
  const s = state ?? {};
  if (s.completed || s.status === 'completed') return { key: 'completed', tone: 'green', label: '완료' };
  // a game challenge keeps the best score: a partial score is "best N points", not "unrecognized" or a plain progress percent
  if (s.status === 'in_progress' && Number.isFinite(s.bestPoints) && s.bestPoints > 0) return { key: 'best', tone: 'blue', label: `최고 ${s.bestPoints}점` };
  if (s.status === 'in_progress' && s.runFinished) return { key: 'unrecognized', tone: 'amber', label: '완주 미인정' };
  if (s.status === 'in_progress') return { key: 'progress', tone: 'blue', label: `진행 중 · ${s.percent ?? 0}%` };
  return { key: 'idle', tone: 'outline', label: '시작 전' };
}

/** Whether "reset" has something to do for this challenge row of the user detail. */
export const canReset = (row) => Boolean(row?.state?.completed || row?.state?.doneActions > 0 || row?.misses > 0 || row?.hints > 0 || row?.state?.status === 'in_progress');

/** accounts_disabled / auth_unavailable and the usual transport errors, as copy for the screen. `classMode` false = no "class mode is still usable" hint. */
export function errorView(error, { classMode = true } = {}) {
  const code = error?.code;
  if (code === 'accounts_disabled') {
    return { kind: 'off', title: '계정 기능이 아직 꺼져 있어요', text: `서버에서 계정 기능을 켜면 챌린지 현황을 볼 수 있어요.${classMode ? ' 클래스 모드는 그대로 쓸 수 있어요.' : ''}` };
  }
  if (code === 'auth_unavailable') {
    return { kind: 'auth', title: '로그인 서버에 연결하지 못했어요', text: '사용자 계정을 확인하는 서버가 잠시 응답하지 않아요. 자동으로 다시 시도하고 있어요.' };
  }
  if (code === 'network' || code === 'timeout') {
    return { kind: 'network', title: '서버에 연결하지 못했어요', text: '네트워크 연결을 확인해 주세요. 자동으로 다시 시도하고 있어요.' };
  }
  return { kind: 'error', title: '정보를 불러오지 못했어요', text: error?.message || '잠시 후 다시 시도해 주세요.' };
}

/**
 * A poll refreshes the first page only. The fresh page wins; rows that were added by "더 보기" stay below it in
 * their order (minus duplicates), so the list neither collapses nor jumps while the instructor reads it.
 */
export function mergeFirstPage(previous, firstPage, pageSize = PAGE_SIZE) {
  if (previous.length <= pageSize) return firstPage;
  const fresh = new Set(firstPage.map((u) => u.id));
  return firstPage.concat(previous.slice(pageSize).filter((u) => !fresh.has(u.id)));
}

/** Appends a loaded page without duplicates (the server may shift items between pages while users change). */
export function appendPage(previous, page) {
  const seen = new Set(previous.map((u) => u.id));
  return previous.concat(page.filter((u) => !seen.has(u.id)));
}

export function debounce(fn, ms) {
  let timer = null;
  const run = (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => ((timer = null), fn(...args)), ms);
  };
  run.cancel = () => {
    clearTimeout(timer);
    timer = null;
  };
  run.flush = (...args) => {
    run.cancel();
    fn(...args);
  };
  return run;
}

/** Signature used to skip repainting an unchanged keyed row. `extra` carries what is not part of the API row (the unsaved prize change). */
export const rowSignature = (u, extra = '') => [u.id, u.email, u.nickname, u.totalPoints, (u.completedChallenges ?? []).join(','), u.lastSeenAt, extra].join('|');
