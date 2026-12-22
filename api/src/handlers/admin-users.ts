import { challengeIdParam, pointsView, searchKey, userIdParam, userView } from '../accounts';
import { challengeInfo, completedRows, listChallengeInfos, settlePending, stateOf, type ChallengeInfo } from '../challenges';
import type { Ctx } from '../context';
import { bestRoundsOf } from '../game';
import { badRequest, notFound, nowIso, reply, type ApiRequest, type Reply } from '../http';
import { MissingError, type LedgerRecord, type PrizePatch, type PrizeRecord, type ProgressRecord, type UserRecord } from '../store/types';
import { parseBody, parseBool, parsePrizeNote } from '../validation';

const DAY_MS = 86_400_000;
const BUCKETS: { label: string; min: number; max: number | null }[] = [
  { label: '0', min: 0, max: 0 },
  { label: '1-49', min: 1, max: 49 },
  { label: '50-99', min: 50, max: 99 },
  { label: '100-199', min: 100, max: 199 },
  { label: '200-499', min: 200, max: 499 },
  { label: '500+', min: 500, max: null },
];

function groupBy<T>(rows: T[], key: (row: T) => string): Map<string, T[]> {
  const out = new Map<string, T[]>();
  for (const row of rows) {
    const k = key(row);
    const bucket = out.get(k);
    if (bucket) bucket.push(row);
    else out.set(k, [row]);
  }
  return out;
}

const median = (sorted: number[]) => {
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? (sorted[mid] ?? 0) : Math.round(((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2);
};

export async function stats(ctx: Ctx): Promise<Reply> {
  const [users, allProgress, allLedger, infos] = await Promise.all([
    ctx.store.listUsers(),
    ctx.store.listAllProgress(),
    ctx.store.listAllLedger(),
    listChallengeInfos(ctx),
  ]);
  const now = ctx.now();
  const progressBy = groupBy(allProgress, (p) => p.challengeId);
  const ledgerBy = groupBy(allLedger, (l) => l.challengeId);

  const challenges = infos.map((info) => {
    const id = info.entry.id;
    const started = (progressBy.get(id) ?? []).filter((p) => p.firstStartedAt !== '').length;
    const rows = ledgerBy.get(id) ?? [];
    // A game challenge keeps a best score per user: only a FULL score is a completion; the others are "scored" (see docs/game-challenge.md).
    const game = Boolean(info.entry.challenge.game);
    const finished = game ? rows.filter((l) => bestRoundsOf(info, l) >= info.total) : rows;
    const seconds = finished.map((l) => l.durationSec).sort((a, b) => a - b);
    const completed = seconds.length;
    return {
      id,
      title: info.entry.title,
      points: info.entry.challenge.points,
      published: info.published,
      started,
      completed,
      completionRate: started === 0 ? 0 : Math.min(1, Math.round((completed / started) * 1000) / 1000),
      avgSeconds: completed ? Math.round(seconds.reduce((sum, s) => sum + s, 0) / completed) : null,
      p50Seconds: completed ? median(seconds) : null,
      ...(game ? { game: true, scored: rows.length, avgBestPoints: rows.length ? Math.round(rows.reduce((sum, l) => sum + l.points, 0) / rows.length) : null } : {}),
    };
  });

  const totals = new Map<string, number>();
  for (const row of allLedger) totals.set(row.userId, (totals.get(row.userId) ?? 0) + row.points);
  const buckets = BUCKETS.map((b) => ({ ...b, users: 0 }));
  let totalPointsAwarded = 0;
  for (const user of users) {
    const total = totals.get(user.id) ?? 0;
    totalPointsAwarded += total;
    const bucket = buckets.find((b) => total >= b.min && (b.max === null || total <= b.max));
    if (bucket) bucket.users += 1;
  }

  return reply(200, {
    users: { total: users.length, activeLast7d: users.filter((u) => now - Date.parse(u.lastSeenAt) <= 7 * DAY_MS).length },
    challenges,
    pointsDistribution: { totalPointsAwarded, buckets },
    serverTime: nowIso(now),
  });
}

const SORTS = ['lastSeenAt', 'createdAt', 'points', 'email'] as const;
type Sort = (typeof SORTS)[number];
const MAX_QUERY = 100;
const MAX_OFFSET = 10_000_000;

const encodeCursor = (offset: number) => Buffer.from(JSON.stringify({ o: offset }), 'utf8').toString('base64url');

function decodeCursor(raw: string): number {
  if (raw.length > 64 || !/^[A-Za-z0-9_-]+$/.test(raw)) throw badRequest('cursor 가 올바르지 않아요.');
  try {
    const parsed = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8')) as { o?: unknown } | null;
    if (parsed && Number.isInteger(parsed.o) && (parsed.o as number) >= 0 && (parsed.o as number) <= MAX_OFFSET) return parsed.o as number;
  } catch {
    // falls through to the 400 below
  }
  throw badRequest('cursor 가 올바르지 않아요.');
}

const byId = (a: UserRecord, b: UserRecord) => a.id.localeCompare(b.id);

const PRIZE_FILTERS = ['received', 'pending'] as const;

/** Prize hand-out state as the admin screens see it. A user without a row is the default: not received, no note. */
function prizeView(row: PrizeRecord | null | undefined) {
  return {
    received: row?.received === true,
    receivedAt: row?.received && row.receivedAt ? row.receivedAt : null,
    note: row?.note ?? '',
    updatedAt: row?.updatedAt || null,
  };
}

export async function listUsers(ctx: Ctx, req: ApiRequest): Promise<Reply> {
  const { query: q } = req;
  const text = (q.query ?? '').trim();
  if ([...text].length > MAX_QUERY) throw badRequest(`query 는 ${MAX_QUERY}자 이하여야 해요.`);
  const sort = (q.sort ?? 'lastSeenAt') as Sort;
  if (!SORTS.includes(sort)) throw badRequest(`sort 는 ${SORTS.join(' | ')} 중 하나여야 해요.`);
  const prizeFilter = q.prize === undefined || q.prize === '' ? null : (q.prize as (typeof PRIZE_FILTERS)[number]);
  if (prizeFilter !== null && !PRIZE_FILTERS.includes(prizeFilter)) throw badRequest(`prize 는 ${PRIZE_FILTERS.join(' | ')} 중 하나여야 해요.`);
  let limit = 50;
  if (q.limit !== undefined && q.limit !== '') {
    if (!/^\d{1,4}$/.test(q.limit) || Number(q.limit) < 1 || Number(q.limit) > 100) throw badRequest('limit 는 1~100 사이의 정수여야 해요.');
    limit = Number(q.limit);
  }
  const offset = q.cursor ? decodeCursor(q.cursor) : 0;

  const [users, ledger, prizeRows] = await Promise.all([ctx.store.listUsers(), ctx.store.listAllLedger(), ctx.store.listPrizes()]);
  const ledgerBy = groupBy(ledger, (l) => l.userId);
  const prizes = new Map(prizeRows.map((p) => [p.userId, p]));
  const completedIds = new Set((await completedRows(ctx, ledger)).map((l) => `${l.userId}/${l.challengeId}`));
  const total = (user: UserRecord) => (ledgerBy.get(user.id) ?? []).reduce((sum, l) => sum + l.points, 0);
  const received = (user: UserRecord) => prizes.get(user.id)?.received === true;

  const needle = text ? searchKey(text) : '';
  const searched = needle ? users.filter((u) => u.emailKey.includes(needle) || u.nicknameKey.includes(needle)) : users;
  // the two counts follow the search text but not the prize filter, so the filter chips can show both numbers at once
  const receivedCount = searched.filter(received).length;
  const matched = prizeFilter === null ? searched : searched.filter((u) => received(u) === (prizeFilter === 'received'));
  const points = new Map(matched.map((u) => [u.id, total(u)]));
  matched.sort((a, b) => {
    if (sort === 'points') return (points.get(b.id) ?? 0) - (points.get(a.id) ?? 0) || byId(a, b);
    if (sort === 'email') {
      if (!a.email !== !b.email) return a.email ? -1 : 1;
      return a.email.localeCompare(b.email) || byId(a, b);
    }
    return b[sort].localeCompare(a[sort]) || byId(a, b);
  });

  const page = matched.slice(offset, offset + limit);
  const nextOffset = offset + limit;
  return reply(200, {
    users: page.map((user) => ({
      id: user.id,
      email: user.email || null,
      nickname: user.nickname || null,
      totalPoints: points.get(user.id) ?? 0,
      completedChallenges: (ledgerBy.get(user.id) ?? [])
        .filter((l) => completedIds.has(`${l.userId}/${l.challengeId}`))
        .sort((a, b) => a.awardedAt.localeCompare(b.awardedAt) || a.challengeId.localeCompare(b.challengeId))
        .map((l) => l.challengeId),
      lastSeenAt: user.lastSeenAt,
      createdAt: user.createdAt,
      prize: prizeView(prizes.get(user.id)),
    })),
    matched: matched.length,
    prizeCounts: { received: receivedCount, pending: searched.length - receivedCount },
    nextCursor: nextOffset < matched.length ? encodeCursor(nextOffset) : null,
    serverTime: nowIso(ctx.now()),
  });
}

function challengeRow(info: ChallengeInfo, run: ProgressRecord | undefined, ledger: LedgerRecord | undefined) {
  // A run that started on another lab version no longer counts (docs/api-contract.md "랩 버전이 바뀌면").
  const live = run && run.version === info.entry.version ? run : undefined;
  return {
    id: info.entry.id,
    title: info.entry.title,
    points: info.entry.challenge.points,
    published: info.published,
    state: stateOf(info, run, ledger),
    misses: live?.misses ?? 0,
    hints: live?.hints ?? 0,
    ...(run?.firstStartedAt ? { startedAt: run.firstStartedAt } : {}),
    ...(run?.lastEventAt ? { lastEventAt: run.lastEventAt } : {}),
    ...(ledger ? { durationSec: ledger.durationSec } : {}),
  };
}

/** A challenge that left the manifest but still has records: shown by id so it can be reset or its points revoked. */
function orphanRow(id: string, run: ProgressRecord | undefined, ledger: LedgerRecord | undefined) {
  const done = run?.done ?? 0;
  return {
    id,
    title: id,
    points: ledger?.points ?? 0,
    published: false,
    state: {
      status: ledger ? 'completed' : done > 0 ? 'in_progress' : 'not_started',
      doneActions: done,
      percent: 0,
      completed: Boolean(ledger),
      ...(ledger ? { completedAt: ledger.awardedAt } : {}),
      pointsAwarded: ledger?.points ?? 0,
      runFinished: false,
    },
    misses: run?.misses ?? 0,
    hints: run?.hints ?? 0,
    ...(run?.firstStartedAt ? { startedAt: run.firstStartedAt } : {}),
    ...(run?.lastEventAt ? { lastEventAt: run.lastEventAt } : {}),
    ...(ledger ? { durationSec: ledger.durationSec } : {}),
  };
}

async function userDetail(ctx: Ctx, user: UserRecord) {
  const [progress, ledger, infos, prize] = await Promise.all([ctx.store.listProgress(user.id), ctx.store.listLedger(user.id), listChallengeInfos(ctx), ctx.store.getPrize(user.id)]);
  const runs = new Map(progress.map((row) => [row.value.challengeId, row.value]));
  const rows = new Map(ledger.map((row) => [row.challengeId, row]));

  const known = new Set(infos.map((info) => info.entry.id));
  const challenges: object[] = infos
    .filter((info) => info.published || runs.has(info.entry.id) || rows.has(info.entry.id))
    .map((info) => challengeRow(info, runs.get(info.entry.id), rows.get(info.entry.id)));
  const orphans = [...new Set([...runs.keys(), ...rows.keys()])].filter((id) => !known.has(id)).sort();
  for (const id of orphans) challenges.push(orphanRow(id, runs.get(id), rows.get(id)));

  return {
    user: { ...userView(user), lastSeenAt: user.lastSeenAt },
    points: pointsView(ledger, await completedRows(ctx, ledger)),
    challenges,
    prize: prizeView(prize),
    serverTime: nowIso(ctx.now()),
  };
}

async function requireUserRow(ctx: Ctx, rawId: string | undefined): Promise<UserRecord> {
  const found = await ctx.store.getUser(userIdParam(rawId));
  if (!found) throw notFound('사용자를 찾을 수 없어요.');
  return found.value;
}

export async function getUser(ctx: Ctx, _req: ApiRequest, params: string[]): Promise<Reply> {
  return reply(200, await userDetail(ctx, await requireUserRow(ctx, params[0])));
}

export async function deleteUser(ctx: Ctx, _req: ApiRequest, params: string[]): Promise<Reply> {
  const id = userIdParam(params[0]);
  if (!(await ctx.store.deleteUserData(id))) throw notFound('사용자를 찾을 수 없어요.');
  ctx.log(`admin: deleted user ${id}`);
  return reply(204);
}

export async function getPrize(ctx: Ctx, _req: ApiRequest, params: string[]): Promise<Reply> {
  const user = await requireUserRow(ctx, params[0]);
  return reply(200, { prize: prizeView(await ctx.store.getPrize(user.id)), serverTime: nowIso(ctx.now()) });
}

/**
 * Partial update of the prize hand-out: `received` (checkbox) and/or `note` (memo, ≤ 500 chars). Only the fields sent are written, so the checkbox and the
 * memo can be saved independently; for the same field the last write wins. `receivedAt` is stamped when `received` turns true and cleared when it turns false.
 * The memo is personal data: it is not written to any log line.
 */
export async function patchPrize(ctx: Ctx, req: ApiRequest, params: string[]): Promise<Reply> {
  const user = await requireUserRow(ctx, params[0]);
  const body = parseBody(req.body);
  const unknown = Object.keys(body).find((key) => key !== 'received' && key !== 'note');
  if (unknown) throw badRequest(`알 수 없는 필드예요: ${unknown.slice(0, 40)}`);
  const hasReceived = 'received' in body;
  const hasNote = 'note' in body;
  if (!hasReceived && !hasNote) throw badRequest('received 또는 note 중 하나는 보내 주세요.');

  const at = nowIso(ctx.now());
  const patch: PrizePatch = { updatedAt: at };
  if (hasReceived) {
    const received = parseBool(body.received, 'received');
    patch.received = received;
    if (!received) patch.receivedAt = '';
    else if (!(await ctx.store.getPrize(user.id))?.received) patch.receivedAt = at;
  }
  if (hasNote) patch.note = parsePrizeNote(body.note);

  await ctx.store.mergePrize(user.id, patch);
  // a delete that finished while this request was writing would leave a row without a user behind: remove it again
  if (!(await ctx.store.getUser(user.id))) {
    await ctx.store.deleteUserData(user.id);
    throw notFound('사용자를 찾을 수 없어요.');
  }
  ctx.log(`admin: prize ${user.id} (${[hasReceived ? `received=${patch.received}` : '', hasNote ? 'note' : ''].filter(Boolean).join(', ')})`);
  return reply(200, { prize: prizeView(await ctx.store.getPrize(user.id)), serverTime: nowIso(ctx.now()) });
}

function optionalBody(text: string | null): Record<string, unknown> {
  return text === null || text.trim() === '' ? {} : parseBody(text);
}

/** Resets the current run; the points stay unless `revokePoints: true` is sent. Idempotent. */
export async function resetChallenge(ctx: Ctx, req: ApiRequest, params: string[]): Promise<Reply> {
  const userId = userIdParam(params[0]);
  const challengeId = challengeIdParam(params[1]);
  const body = optionalBody(req.body);
  const unknown = Object.keys(body).find((key) => key !== 'revokePoints');
  if (unknown) throw badRequest(`알 수 없는 필드예요: ${unknown.slice(0, 40)}`);
  const revoke = 'revokePoints' in body ? parseBool(body.revokePoints, 'revokePoints') : false;

  const user = await requireUserRow(ctx, userId);
  const entry = await ctx.catalog.find(challengeId);
  const info = entry ? challengeInfo(entry, await ctx.store.getChallengeConfig(challengeId)) : null;
  const [run, ledger] = await Promise.all([ctx.store.getProgress(userId, challengeId), ctx.store.getLedger(userId, challengeId)]);
  if (!info && !run && !ledger) throw notFound('챌린지를 찾을 수 없어요.');

  // A finished run whose points were never written is paid out first, unless the points are being revoked anyway.
  if (info && !revoke) await settlePending(ctx, info, userId);
  if (run) {
    try {
      await ctx.store.updateProgress(
        userId,
        challengeId,
        { done: 0, misses: 0, hints: 0, runStartedAt: '', runResult: '', ...(info ? { version: info.entry.version } : {}) },
        '*',
      );
    } catch (error) {
      if (!(error instanceof MissingError)) throw error;
    }
  }
  if (revoke && ledger) await ctx.store.deleteLedger(userId, challengeId);
  ctx.log(`admin: reset ${challengeId} for ${userId} (revokePoints=${revoke})`);
  return reply(200, await userDetail(ctx, user));
}

/** Optional visibility override stored in challengeconfig; earned points and records are untouched. */
export async function patchChallenge(ctx: Ctx, req: ApiRequest, params: string[]): Promise<Reply> {
  const id = challengeIdParam(params[0]);
  const entry = await ctx.catalog.find(id);
  const info = entry ? challengeInfo(entry) : null;
  if (!info) throw notFound('챌린지를 찾을 수 없어요.');

  const body = parseBody(req.body);
  const unknown = Object.keys(body).find((key) => key !== 'published');
  if (unknown) throw badRequest(`알 수 없는 필드예요: ${unknown.slice(0, 40)}`);
  const published = parseBool(body.published, 'published');

  await ctx.store.putChallengeConfig({ challengeId: id, published, updatedAt: nowIso(ctx.now()) });
  ctx.log(`admin: challenge ${id} published=${published}`);
  return reply(200, { challenge: { id, title: info.entry.title, points: info.entry.challenge.points, published } });
}
