/* Pure helpers for the challenge hub (no DOM, no network) — unit tested in tests/pages/challenges.model.test.mjs. */

import { groupByCategory } from '../assets/js/shared/challenge-categories.js';

const ORDER_LAST = 9999;

/** Hub order: `order` (missing → last), then id. */
export const compareChallenges = (a, b) => (a.order ?? ORDER_LAST) - (b.order ?? ORDER_LAST) || String(a.id).localeCompare(String(b.id));

/** Manifest entry → the static part of a ChallengeItem (what the hub can show without logging in). */
export const itemFromManifest = (lab) => ({
  id: lab.id,
  title: lab.title,
  subtitle: lab.subtitle ?? '',
  summary: lab.summary ?? '',
  order: lab.order ?? ORDER_LAST,
  ...(lab.category ? { category: lab.category } : {}),
  points: lab.points ?? 0,
  estMinutes: lab.estMinutes ?? lab.totals?.estMinutes ?? 0,
  tags: [...(lab.tags ?? [])],
  totalActions: lab.totals?.actions ?? 0,
  thumbnail: lab.thumbnail ?? null,
  ...(lab.game ? { game: true, ...(lab.game.kind === 'exam' ? { exam: true } : {}) } : {}),
  state: null,
});

/** Challenges visible in the hub for a signed-out visitor: published `kind: "challenge"` entries of labs/index.json. */
export const staticChallenges = (labs) =>
  (labs ?? [])
    .filter((lab) => lab.kind === 'challenge' && lab.status === 'published')
    .map(itemFromManifest)
    .sort(compareChallenges);

/**
 * Signed-in list: the API decides what is published and what the state is; thumbnails and any missing static fields come from the manifest.
 * `items` = response of GET /api/challenges.
 */
export function mergeChallenges(items, labs) {
  const byId = new Map((labs ?? []).map((lab) => [lab.id, lab]));
  return [...(items ?? [])]
    .map((item) => ({ ...itemFromManifest(byId.get(item.id) ?? item), ...item, thumbnail: byId.get(item.id)?.thumbnail ?? null }))
    .sort(compareChallenges);
}

/**
 * What a card shows and does.
 *  kind: 'locked' (signed out) | 'not_started' | 'in_progress' | 'retry' (run finished but the points were not accepted — too fast) | 'completed'
 *  action: 'start' | 'resume' | 'restart-start' (the finished run has to be reset before playing again)
 */
export function stateView(item) {
  const s = item.state;
  if (!s) return { kind: 'locked', action: 'start', percent: 0, done: 0, total: item.totalActions ?? 0, points: 0 };
  const total = item.totalActions ?? 0;
  const done = s.doneActions ?? 0;
  const base = { percent: s.percent ?? 0, done, total, points: s.pointsAwarded ?? 0 };
  if (item.game) {
    // A game challenge can be played again and again and keeps the BEST score (docs/game-challenge.md): only a full score is "completed",
    // a partial one is "in progress, best N points". The game page resets a finished run itself, so the card never has to.
    const bestRounds = s.bestRounds ?? 0;
    const bestPoints = s.bestPoints ?? s.pointsAwarded ?? 0;
    const game = { ...base, bestRounds, bestPoints, action: 'start' };
    if (s.completed) return { ...game, kind: 'completed' };
    if (bestRounds > 0 || done > 0 || s.status === 'in_progress') return { ...game, kind: 'in_progress' };
    return { ...game, kind: 'not_started' };
  }
  if (s.completed) {
    const finished = Boolean(s.runFinished);
    return { ...base, kind: 'completed', action: finished ? 'restart-start' : done > 0 ? 'resume' : 'start', replaying: !finished && done > 0 };
  }
  if (s.runFinished) return { ...base, kind: 'retry', action: 'restart-start' };
  if (s.status === 'in_progress' || done > 0) return { ...base, kind: 'in_progress', action: 'resume' };
  return { ...base, kind: 'not_started', action: 'start' };
}

/**
 * The hub list by category ("구간"): fixed category order, cards by `order` inside a section, empty sections left out, no/unknown category → last "기타".
 * Each section carries `total` and `completed` (a game counts as completed at a full score, like pointsSummary) for the "완료 n / 전체 m" line.
 */
export function sectionsOf(items) {
  return groupByCategory([...(items ?? [])].sort(compareChallenges)).map((group) => ({ ...group, total: group.items.length, completed: group.items.filter((i) => i.state?.completed).length }));
}

/** Totals for the "my points" card. `total` comes from the API (hidden challenges' points still count), the rest from the visible list. */
export function pointsSummary(items, total = 0) {
  const completed = items.filter((i) => i.state?.completed);
  const open = items.filter((i) => !i.state?.completed);
  return {
    total,
    completed: completed.length,
    count: items.length,
    remainingPoints: open.reduce((sum, i) => sum + Math.max(0, (i.points ?? 0) - (i.game ? (i.state?.bestPoints ?? 0) : 0)), 0),
    percent: items.length ? Math.round((completed.length / items.length) * 100) : 0,
  };
}

/** `minji.longaddress@example.com` → `minji.lon…@example.com` (keeps the domain readable; at most `max` characters when possible). */
export function shortEmail(email, max = 24) {
  const value = String(email ?? '').trim();
  if (value.length <= max) return value;
  const at = value.lastIndexOf('@');
  if (at < 1) return `${value.slice(0, max - 1)}…`;
  const domain = value.slice(at);
  const room = max - domain.length - 1;
  if (room >= 3) return `${value.slice(0, Math.min(room, at))}…${domain}`;
  return `${value.slice(0, max - 1)}…`;
}

/** Name shown for the user: nickname, else the part of the email before @, else a neutral label. */
export const displayName = (user) => user?.nickname || String(user?.email ?? '').split('@')[0] || '내 계정';

export const formatPoints = (n) => `${Number(n ?? 0).toLocaleString('ko-KR')}점`;
