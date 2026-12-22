import { challengeIdParam } from './accounts';
import { logActivity } from './activity';
import type { Ctx } from './context';
import { buildOutline, cursorOf, type Outline } from './domain';
import { bestRoundsOf } from './game';
import { notFound, nowIso } from './http';
import { isChallenge, type ChallengeMeta, type LabEntry } from './labs';
import { ConflictError, MissingError, type ChallengeConfigRecord, type LedgerRecord, type ProgressRecord } from './store/types';

export type ChallengeStatus = 'not_started' | 'in_progress' | 'completed';
export type SkipReason = 'already_completed' | 'too_fast';

/** A challenge from the manifest with its flattened structure. `published` follows the admin override, else the manifest status. */
export interface ChallengeInfo {
  entry: LabEntry & { challenge: ChallengeMeta };
  outline: Outline;
  total: number;
  published: boolean;
}

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

export const isPublished = (entry: LabEntry, override: ChallengeConfigRecord | undefined | null) => (override ? override.published : entry.status === 'published');

export function challengeInfo(entry: LabEntry, override?: ChallengeConfigRecord | null): ChallengeInfo | null {
  if (!isChallenge(entry)) return null;
  const outline = buildOutline(entry.outline);
  return { entry, outline, total: outline.flat.length, published: isPublished(entry, override) };
}

/** Every manifest challenge, in hub order (order → id). */
export async function listChallengeInfos(ctx: Ctx): Promise<ChallengeInfo[]> {
  const [entries, configs] = await Promise.all([ctx.catalog.list(), ctx.store.listChallengeConfigs()]);
  const overrides = new Map(configs.map((c) => [c.challengeId, c]));
  return entries
    .map((entry) => challengeInfo(entry, overrides.get(entry.id)))
    .filter((info): info is ChallengeInfo => info !== null)
    .sort((a, b) => a.entry.challenge.order - b.entry.challenge.order || a.entry.id.localeCompare(b.entry.id));
}

/** Users only reach published challenges; unknown, non-challenge and hidden ids are indistinguishable (404). */
export async function requirePublished(ctx: Ctx, rawId: string | undefined): Promise<ChallengeInfo> {
  const id = challengeIdParam(rawId);
  const entry = await ctx.catalog.find(id);
  const info = entry ? challengeInfo(entry, await ctx.store.getChallengeConfig(id)) : null;
  if (!info?.published) throw notFound('챌린지를 찾을 수 없어요.');
  return info;
}

/**
 * Which ledger rows are COMPLETED challenges: every row of a normal challenge, but only a FULL score of a game challenge — a partial best score
 * is "in progress, best N points" (docs/game-challenge.md). Rows of challenges that left the manifest count as before.
 */
export async function completedRows(ctx: Ctx, ledger: LedgerRecord[]): Promise<LedgerRecord[]> {
  if (ledger.length === 0) return [];
  const infos = new Map<string, ChallengeInfo>();
  for (const entry of await ctx.catalog.list()) {
    const info = challengeInfo(entry);
    if (info) infos.set(entry.id, info);
  }
  return ledger.filter((row) => {
    const info = infos.get(row.challengeId);
    return !info?.entry.challenge.game || bestRoundsOf(info, row) >= info.total;
  });
}

/** Actions done in the current run; a run that started on another lab version no longer counts. */
export function runDone(progress: ProgressRecord | null | undefined, info: ChallengeInfo): number {
  if (!progress || progress.version !== info.entry.version) return 0;
  return clamp(progress.done, 0, info.total);
}

/**
 * A game challenge keeps the BEST score in its ledger row (docs/game-challenge.md): it counts as completed only at a full score, a partial score
 * is "in progress, best N". `percent` is the best run (the persistent measure); `doneActions` stays the rounds of the run in progress.
 */
function gameStateOf(info: ChallengeInfo, done: number, ledger: LedgerRecord | null | undefined) {
  const best = bestRoundsOf(info, ledger);
  const completed = best >= info.total;
  const status: ChallengeStatus = completed ? 'completed' : done === 0 && best === 0 ? 'not_started' : 'in_progress';
  return {
    status,
    doneActions: done,
    percent: info.total ? Math.round((best / info.total) * 100) : 0,
    completed,
    ...(completed && ledger ? { completedAt: ledger.awardedAt } : {}),
    pointsAwarded: ledger?.points ?? 0,
    runFinished: info.total > 0 && done === info.total,
    bestRounds: best,
    bestPoints: ledger?.points ?? 0,
  };
}

export function stateOf(info: ChallengeInfo, progress: ProgressRecord | null | undefined, ledger: LedgerRecord | null | undefined) {
  const done = runDone(progress, info);
  if (info.entry.challenge.game) return gameStateOf(info, done, ledger);
  const status: ChallengeStatus = ledger ? 'completed' : done === 0 ? 'not_started' : 'in_progress';
  return {
    status,
    doneActions: done,
    percent: info.total ? Math.round((done / info.total) * 100) : 0,
    completed: Boolean(ledger),
    ...(ledger ? { completedAt: ledger.awardedAt } : {}),
    pointsAwarded: ledger?.points ?? 0,
    runFinished: info.total > 0 && done === info.total,
  };
}

export function challengeItem(info: ChallengeInfo, progress: ProgressRecord | null | undefined, ledger: LedgerRecord | null | undefined) {
  const { entry } = info;
  return {
    id: entry.id,
    title: entry.title,
    subtitle: entry.challenge.subtitle,
    summary: entry.challenge.summary,
    order: entry.challenge.order,
    ...(entry.challenge.category !== undefined ? { category: entry.challenge.category } : {}),
    points: entry.challenge.points,
    estMinutes: entry.challenge.estMinutes,
    tags: [...entry.challenge.tags],
    totalActions: info.total,
    state: stateOf(info, progress, ledger),
  };
}

export function challengeSnapshot(ctx: Ctx, info: ChallengeInfo, progress: ProgressRecord | null | undefined, ledger: LedgerRecord | null | undefined, totalPoints: number) {
  return {
    challenge: challengeItem(info, progress, ledger),
    cursor: cursorOf(runDone(progress, info), info.outline),
    points: { total: totalPoints },
    serverTime: nowIso(ctx.now()),
  };
}

export const durationSec = (progress: Pick<ProgressRecord, 'runStartedAt' | 'lastEventAt'>): number => {
  const ms = Date.parse(progress.lastEventAt) - Date.parse(progress.runStartedAt);
  return Number.isFinite(ms) ? Math.max(0, Math.round(ms / 1000)) : 0;
};

/**
 * The speed floor: the whole run must take at least minSecondsPerAction × (totalActions − 1). Disabled with 0 or a single action.
 * A game challenge may raise the floor with its own `minSecondsPerAction`; the server-wide setting stays the master switch (0 = off for every challenge).
 */
export function isTooFast(ctx: Ctx, info: Pick<ChallengeInfo, 'total' | 'entry'>, runStartedAt: string, nowMs: number, actions: number = info.total): boolean {
  const global = ctx.config.challengeMinSecondsPerAction;
  const min = global > 0 ? Math.max(global, info.entry.challenge.minSecondsPerAction ?? 0) : 0;
  if (min <= 0 || actions <= 1) return false;
  return nowMs - Date.parse(runStartedAt) < min * 1000 * (actions - 1);
}

/** A finished run (last action accepted) of the current lab version whose grant has not been written yet. */
export const isSettleable = (run: ProgressRecord, info: ChallengeInfo) => run.runResult === 'pending' && run.version === info.entry.version && run.done >= info.total;

/**
 * Finishes the point grant of a run whose last action was accepted (runResult `pending`): conditional ledger insert, then
 * records the outcome on the run. Idempotent and safe to run concurrently — only one insert can win. Called by every
 * GET/progress/restart so a crash between the two writes never loses or doubles points. Resolves null when nothing was pending.
 * A pending run of another lab version is not paid: like any other in-progress run it is dropped by the next write.
 */
export async function settlePending(ctx: Ctx, info: ChallengeInfo, userId: string): Promise<{ ledger: LedgerRecord | null; awarded: boolean } | null> {
  const cid = info.entry.id;
  const found = await ctx.store.getProgress(userId, cid);
  const run = found?.value;
  if (!found || !run || !isSettleable(run, info)) return null;

  const awardedAt = run.lastEventAt || nowIso(ctx.now());
  const record: LedgerRecord = { userId, challengeId: cid, points: info.entry.challenge.points, awardedAt, durationSec: durationSec(run), labVersion: run.version };
  const inserted = await ctx.store.insertLedger(record);
  // the log line goes out together with the run write below (a settled grant is written once: only the insert that won logs it)
  const logged = inserted ? logActivity(ctx, userId, { type: 'complete', challengeId: cid, value: record.points, seconds: record.durationSec }) : null;
  const ledger = inserted ? record : await ctx.store.getLedger(userId, cid);
  // A peer request that settled this very run wrote the same awardedAt.
  const awarded = inserted || ledger?.awardedAt === awardedAt;
  try {
    await ctx.store.updateProgress(userId, cid, { runResult: awarded ? 'awarded' : 'already_completed' }, found.etag);
  } catch (error) {
    if (!(error instanceof ConflictError || error instanceof MissingError)) throw error;
  }
  await logged;
  return { ledger, awarded };
}
