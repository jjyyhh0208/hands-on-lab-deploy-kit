import { ensureUser, limitUser, pointsTotal, requireUser } from '../accounts';
import { logActivity, logExam, startRound, type ActivityWrite } from '../activity';
import { challengeItem, challengeSnapshot, isSettleable, isTooFast, listChallengeInfos, requirePublished, runDone, settlePending, type ChallengeInfo, type SkipReason } from '../challenges';
import type { Ctx } from '../context';
import { cursorOf } from '../domain';
import { disclose, isLate, issueAttempt, issueRoundTicket, judgeRound, newAttempt, readAttempt, readRoundTicket, roundInvalid, roundsOf, scoreFor, type Judgement } from '../game';
import { examOrder, examUse, formatExamMark, gradeExam, issueExamAttempt, newExamAttempt, parseExamAnswers, parseExamMark, readExamAttempt, type ExamAnswers, type ExamAttempt, type ExamGrade } from '../exam';
import { EXAM_KEYS, GAME_KEYS, type ExamKey, type GameKey } from '../game-keys';
import { badRequest, HttpError, nowIso, reply, type ApiRequest, type Reply } from '../http';
import { SAFE_ID } from '../labs';
import { isSectionIdLike, isStepIdLike, parseBody } from '../validation';
import { ConflictError, MissingError, type LedgerPatch, type LedgerRecord, type ProgressPatch, type ProgressRecord, type Versioned } from '../store/types';
import { backoff, busy, MAX_RETRIES } from './shared';

const EVENTS = ['action', 'miss', 'hint'] as const;
type ChallengeEvent = (typeof EVENTS)[number];

const patchOf = (run: ProgressRecord): ProgressPatch => ({
  done: run.done,
  misses: run.misses,
  hints: run.hints,
  version: run.version,
  runStartedAt: run.runStartedAt,
  firstStartedAt: run.firstStartedAt,
  lastEventAt: run.lastEventAt,
  runResult: run.runResult,
  ...(run.wrongInRun === undefined ? {} : { wrongInRun: run.wrongInRun }),
});

/** Reads the runs first and the ledger second: a run that shows its points as granted guarantees the ledger row is already visible. */
async function readRuns(ctx: Ctx, userId: string) {
  const progress = await ctx.store.listProgress(userId);
  return { progress, ledger: await ctx.store.listLedger(userId) };
}

/** Settles every run of this user that was left `pending` (see settlePending) and returns the up-to-date rows. */
async function loadAll(ctx: Ctx, userId: string, infos: ChallengeInfo[]) {
  let { progress, ledger } = await readRuns(ctx, userId);
  const pending = progress.filter((row) => {
    const info = infos.find((i) => i.entry.id === row.value.challengeId);
    return info !== undefined && isSettleable(row.value, info);
  });
  if (pending.length > 0) {
    for (const row of pending) {
      const info = infos.find((i) => i.entry.id === row.value.challengeId);
      if (info) await settlePending(ctx, info, userId);
    }
    ({ progress, ledger } = await readRuns(ctx, userId));
  }
  return { progress: new Map(progress.map((row) => [row.value.challengeId, row.value])), ledger };
}

export async function list(ctx: Ctx, req: ApiRequest): Promise<Reply> {
  const claims = await requireUser(ctx, req);
  await limitUser(ctx, claims.userId, 'read');
  await ensureUser(ctx, claims);

  const infos = (await listChallengeInfos(ctx)).filter((info) => info.published);
  const { progress, ledger } = await loadAll(ctx, claims.userId, infos);
  const byChallenge = new Map(ledger.map((row) => [row.challengeId, row]));
  return reply(200, {
    challenges: infos.map((info) => challengeItem(info, progress.get(info.entry.id), byChallenge.get(info.entry.id))),
    points: { total: pointsTotal(ledger) },
    serverTime: nowIso(ctx.now()),
  });
}

export async function get(ctx: Ctx, req: ApiRequest, params: string[]): Promise<Reply> {
  const claims = await requireUser(ctx, req);
  await limitUser(ctx, claims.userId, 'read');
  const info = await requirePublished(ctx, params[0]);
  await ensureUser(ctx, claims);

  await settlePending(ctx, info, claims.userId);
  const run = await ctx.store.getProgress(claims.userId, info.entry.id);
  const ledger = await ctx.store.listLedger(claims.userId);
  return reply(200, challengeSnapshot(ctx, info, run?.value, ledger.find((row) => row.challengeId === info.entry.id), pointsTotal(ledger)));
}

interface Completion {
  completed: true;
  firstTime: boolean;
  awarded: boolean;
  pointsAwarded: number;
  totalPoints: number;
  reason?: SkipReason;
}

/** The answer key of a game challenge (null for a normal challenge). A game challenge without a usable key is closed instead of falling back to unjudged play. */
function gameKeyFor(info: ChallengeInfo): GameKey | null {
  // an exam challenge is never judged round by round — and never falls back to plain click-through play, even if its manifest lost `game` (handlers below: examAttempt / examSubmit)
  if (EXAM_KEYS.has(info.entry.id)) throw new HttpError(400, 'exam_submit_required', '이 챌린지는 시험이에요. 시험지를 받아서 답을 한 번에 제출해 주세요.');
  if (!info.entry.challenge.game) return null;
  const key = GAME_KEYS.get(info.entry.id);
  // the key must have a question for every round (a bigger bank than the rounds is allowed: each attempt draws from it)
  if (!key || roundsOf(key) !== info.total || key.questions.length < info.total) throw new HttpError(503, 'game_unavailable', '이 게임 챌린지는 아직 서버 설정이 끝나지 않아 열 수 없어요. 잠시 후 다시 시도해 주세요.');
  return key;
}

/** Starts a promise whose failure is only reported when it is awaited (an early exit never leaves an unhandled rejection behind). */
const early = <T>(promise: Promise<T>): Promise<T> => {
  promise.catch(() => {});
  return promise;
};

/** A new play-through of a game challenge: the question order (drawn here, signed together with user and challenge) — send it back with every round. */
export async function gameAttempt(ctx: Ctx, req: ApiRequest, params: string[]): Promise<Reply> {
  const claims = await requireUser(ctx, req);
  // What does not depend on anything else is requested together (a storage call is a network round trip); nothing is written before the rate limit passed.
  const limited = early(limitUser(ctx, claims.userId, 'event'));
  const published = early(requirePublished(ctx, params[0]));
  const userRow = early(ctx.store.getUser(claims.userId));
  await limited;
  const info = await published;
  const key = gameKeyFor(info);
  if (!key) throw new HttpError(404, 'not_found', '게임 챌린지가 아니에요.');
  await ensureUser(ctx, claims, { prefetched: { row: await userRow } });
  const { order, layout } = newAttempt(key);
  const now = ctx.now();
  return reply(200, {
    attempt: issueAttempt(ctx.config.tokenSecret, info.entry.id, claims.userId, order, now, layout),
    order,
    ...(layout ? { layout } : {}),
    rounds: info.total,
    serverTime: nowIso(now),
  });
}

/**
 * The clock of one round of a game with a time limit (`game.maxSecondsPerRound`): the game calls this when the countdown of round `round` (1-based) starts
 * and gets a ROUND TICKET stamped with the server's time (api/src/game.ts, "Time limit per round"). Stateless — nothing is written but the rate counter.
 */
export async function gameRound(ctx: Ctx, req: ApiRequest, params: string[]): Promise<Reply> {
  const claims = await requireUser(ctx, req);
  const limited = early(limitUser(ctx, claims.userId, 'event'));
  const published = early(requirePublished(ctx, params[0]));
  await limited;
  const info = await published;
  const key = gameKeyFor(info);
  const maxSeconds = info.entry.challenge.maxSecondsPerRound;
  if (!key || maxSeconds === undefined) throw new HttpError(404, 'not_found', '시간 제한이 있는 게임 챌린지가 아니에요.');
  const body = parseBody(req.body);
  if (!Number.isInteger(body.round) || (body.round as number) < 1 || (body.round as number) > info.total || !Number.isInteger(body.question)) {
    throw badRequest(`round(1~${info.total} 의 라운드 번호)와 question(지금 화면의 문제 id)이 필요해요.`);
  }
  const round = body.round as number;
  const { order } = readAttempt(body.attempt, ctx.config.tokenSecret, { challengeId: info.entry.id, userId: claims.userId, key, nowMs: ctx.now() });
  if (order[round - 1] !== body.question) throw new HttpError(400, 'question_mismatch', '지금 문제가 서버 순서와 달라요. 새로 시작해 주세요.');
  const now = ctx.now();
  return reply(200, {
    ticket: issueRoundTicket(ctx.config.tokenSecret, info.entry.id, claims.userId, body.attempt as string, round - 1, body.question as number, now),
    maxSeconds,
    serverTime: nowIso(now),
  });
}

interface Raised {
  /** Points added to the ledger by this request. */
  delta: number;
  /** The ledger row after the raise (the unchanged row when nothing was raised). */
  row: LedgerRecord | null;
  /** Why nothing was raised: the score is not higher than the best so far, or the run was faster than a person can play. */
  skipped?: SkipReason;
}

/**
 * Best score of a game challenge (docs/game-challenge.md): raises the ledger row to the score of `reached` rounds in one run — only UP, in a single
 * conditional write (insert when absent, else update with the etag), so a repeated or concurrent request can never grant it twice or lower it.
 * A run faster than minSecondsPerRound allows (the same floor as before, for the rounds reached) is not credited.
 */
async function raiseBest(ctx: Ctx, info: ChallengeInfo, userId: string, ledger: Versioned<LedgerRecord> | null, run: { reached: number; runStartedAt: string; now: number; at: string }): Promise<Raised> {
  const score = scoreFor(info.entry.challenge.points, run.reached, info.total);
  if (score <= (ledger?.value.points ?? 0)) return { delta: 0, row: ledger?.value ?? null, skipped: 'already_completed' };
  if (isTooFast(ctx, info, run.runStartedAt, run.now, run.reached)) return { delta: 0, row: ledger?.value ?? null, skipped: 'too_fast' };
  const challengeId = info.entry.id;
  const patch: LedgerPatch = {
    points: score,
    bestRounds: run.reached,
    awardedAt: run.at,
    durationSec: Math.max(0, Math.round((run.now - Date.parse(run.runStartedAt)) / 1000)),
    labVersion: info.entry.version,
  };
  // `current` is the row as it was read together with the run (its etag is the precondition of the update); a lost race reads it again
  let current = ledger;
  for (let attempt = 0; attempt < MAX_RETRIES; attempt++) {
    if (!current) {
      const record: LedgerRecord = { userId, challengeId, points: score, awardedAt: run.at, durationSec: patch.durationSec ?? 0, labVersion: info.entry.version, bestRounds: run.reached };
      if (await ctx.store.insertLedger(record)) return { delta: score, row: record };
      current = await ctx.store.getLedgerRow(userId, challengeId);
      if (!current) continue;
    }
    if (current.value.points >= score) return { delta: 0, row: current.value, skipped: 'already_completed' };
    try {
      await ctx.store.updateLedger(userId, challengeId, patch, current.etag);
      return { delta: score - current.value.points, row: { ...current.value, ...patch } };
    } catch (error) {
      if (!(error instanceof ConflictError || error instanceof MissingError)) throw error;
      await backoff(attempt);
      current = error instanceof MissingError ? null : await ctx.store.getLedgerRow(userId, challengeId);
    }
  }
  throw busy();
}

interface RoundInput {
  event: ChallengeEvent;
  stepId: string;
  actionIndex: number;
  /** The answer key of a game challenge (null for a normal one) and what the page sent for the judging. */
  key: GameKey | null;
  order: number[];
  /** The choice layout of the attempt (keys that shuffle the choices): layout[round][position on screen] = the choice's own index. */
  layout: number[][] | null;
  lane: number;
  question: number;
  /** Games with `game.maxSecondsPerRound` only: the round's clock (api/src/game.ts "Time limit per round"). `chose` false = the page says no choice was made in time. */
  clock: { maxSeconds: number; chose: boolean; ticket: unknown; attempt: unknown } | null;
}

export async function progress(ctx: Ctx, req: ApiRequest, params: string[]): Promise<Reply> {
  const claims = await requireUser(ctx, req);
  // A storage call is a network round trip and a judged round is waited for by a player, so what can be read without waiting for something else
  // goes out together: the rate counter, the challenge override, the user row, this challenge's run and this user's points. Nothing is written
  // before the rate limit has let the request through, and the errors keep their order (429, then 404, then 400).
  const limited = early(limitUser(ctx, claims.userId, 'event'));
  const published = early(requirePublished(ctx, params[0]));
  const userRow = early(ctx.store.getUser(claims.userId));
  const run = early(SAFE_ID.test(params[0] ?? '') ? ctx.store.getProgress(claims.userId, params[0]!) : Promise.resolve(null));
  const points = early(ctx.store.listLedgerRows(claims.userId));
  await limited;
  const info = await published;

  const body = parseBody(req.body);
  if (!EVENTS.includes(body.event as ChallengeEvent)) throw badRequest('event 값이 올바르지 않아요. (action | miss | hint)');
  const event = body.event as ChallengeEvent;
  const section = info.outline.sections[0];
  if (body.sectionId !== undefined && (!isSectionIdLike(body.sectionId) || body.sectionId !== section?.id)) throw badRequest('알 수 없는 sectionId 예요.');
  if (!isStepIdLike(body.stepId) || typeof body.actionIndex !== 'number' || !Number.isInteger(body.actionIndex) || body.actionIndex < 0) {
    throw badRequest('stepId, actionIndex 가 필요해요.');
  }
  const { stepId, actionIndex } = body;

  /* Game challenges: the server judges the round. Only `action` with the signed attempt, the question shown and the lane is accepted. */
  const key = gameKeyFor(info);
  let order: number[] = [];
  let layout: number[][] | null = null;
  let lane = -1;
  let question = -1;
  let clock: RoundInput['clock'] = null;
  if (key) {
    if (event !== 'action' || (body.attempt === undefined && body.lane === undefined && body.question === undefined)) {
      throw new HttpError(400, 'judge_required', '게임 챌린지는 라운드를 서버가 판정해요. action 에 attempt, question, lane 을 함께 보내 주세요.');
    }
    // A game with a time limit takes "no choice in time" (`timeout: true` or no lane) as a wrong answer; any other game still wants a lane.
    const maxSeconds = info.entry.challenge.maxSecondsPerRound;
    const chose = maxSeconds === undefined || (body.timeout !== true && body.lane !== undefined && body.lane !== null);
    if (chose && (!Number.isInteger(body.lane) || (body.lane as number) < 0 || (body.lane as number) >= key.choices)) throw badRequest(`lane 은 0~${key.choices - 1} 정수여야 해요.`);
    if (!Number.isInteger(body.question)) throw badRequest('question(지금 화면의 문제 id)이 필요해요.');
    lane = chose ? (body.lane as number) : -1;
    question = body.question as number;
    ({ order, layout } = readAttempt(body.attempt, ctx.config.tokenSecret, { challengeId: info.entry.id, userId: claims.userId, key, nowMs: ctx.now() }));
    if (maxSeconds !== undefined) clock = { maxSeconds, chose, ticket: body.ticket, attempt: body.attempt };
  }

  // The user row is refreshed while the run is written (two writes together instead of one after the other).
  const touched = early(ensureUser(ctx, claims, { prefetched: { row: await userRow } }));
  const worked = early(applyProgress(ctx, claims.userId, info, { event, stepId, actionIndex, key, order, layout, lane, question, clock }, { run, points }));
  const [outcome, touch] = await Promise.allSettled([worked, touched]);
  if (outcome.status === 'rejected') throw outcome.reason;
  if (touch.status === 'rejected') throw touch.reason;
  return outcome.value;
}

/** One event of a run: checks the strict order, judges (game), writes the run and — for the last action / a better game score — the ledger. */
async function applyProgress(
  ctx: Ctx,
  userId: string,
  info: ChallengeInfo,
  input: RoundInput,
  reads: { run: Promise<Versioned<ProgressRecord> | null>; points: Promise<Versioned<LedgerRecord>[]> },
): Promise<Reply> {
  const { event, stepId, actionIndex, key, order, layout, lane, question, clock } = input;
  const { entry } = info;
  const challengeId = entry.id;
  let credit: Raised | null = null; // the best score is raised once per request, even when the run write below has to be retried
  let logged: ActivityWrite | null = null; // the activity lines that went out with the run write of the last pass

  for (let attempt = 0; attempt < MAX_RETRIES; attempt++) {
    if (logged) await logged.undo(); // that pass lost its run write and starts over: its lines must not stay as a second record
    logged = null;
    const first = attempt === 0;
    const found = first ? await reads.run : await ctx.store.getProgress(userId, challengeId);
    let ledgerVersioned = first ? await reads.points : await ctx.store.listLedgerRows(userId);
    // The first reads went out together: a run whose points are already granted must show its ledger row — read the ledger again if it was too early.
    if (first && found?.value.runResult === 'awarded' && !ledgerVersioned.some((row) => row.value.challengeId === challengeId)) ledgerVersioned = await ctx.store.listLedgerRows(userId);
    if (found && isSettleable(found.value, info)) {
      await settlePending(ctx, info, userId);
      continue;
    }
    const ledgerRows = ledgerVersioned.map((row) => row.value);
    const ledgerEntry = ledgerVersioned.find((row) => row.value.challengeId === challengeId) ?? null;
    const ledger = ledgerEntry?.value ?? null;
    const done = runDone(found?.value, info);
    const expected = cursorOf(done, info.outline);
    if (!expected || expected.stepId !== stepId || expected.actionIndex !== actionIndex) {
      throw new HttpError(409, 'cursor_mismatch', '진행 상태가 서버와 달라요.', {
        expected,
        snapshot: challengeSnapshot(ctx, info, found?.value, ledger, pointsTotal(ledgerRows)),
      });
    }

    let judge: Judgement | null = null;
    if (key) {
      const shown = order[done];
      if (shown === undefined || shown !== question) throw new HttpError(400, 'question_mismatch', '지금 문제가 서버 순서와 달라요. 새로 시작해 주세요.');
      // Time limit: no choice in time, or the judged request came later than max + grace after the round's ticket (the ticket must be newer than the run's last event: it is used once)
      let timedOut = false;
      if (clock) {
        if (!clock.chose) timedOut = true;
        else {
          const issuedAt = readRoundTicket(clock.ticket, ctx.config.tokenSecret, { challengeId, userId, attemptToken: clock.attempt as string, index: done, question: shown });
          const last = found?.value.version === entry.version ? Date.parse(found.value.lastEventAt) : NaN;
          if (issuedAt < last) throw roundInvalid();
          timedOut = isLate(clock.maxSeconds, issuedAt, ctx.now());
        }
      }
      judge = judgeRound(key, shown, lane, layout ? (layout[done] ?? null) : null, timedOut);
    }
    const wrong = judge !== null && !judge.correct;
    // `game.lives` ≥ 2 (the block runner): a wrong answer is forgiven until the run has had `lives` of them, then the run ends. Only a run that has started (done > 0) can hold a forgiven one.
    const lives = entry.challenge.lives ?? 1;
    const forgiving = key !== null && lives > 1;

    const now = ctx.now();
    const at = nowIso(now);
    const prior = found?.value;
    // A run that started on another lab version is dropped on the first write (points stay in the ledger).
    const base: ProgressRecord =
      prior && prior.version === entry.version
        ? prior
        : { userId, challengeId, done: 0, misses: 0, hints: 0, version: entry.version, runStartedAt: '', firstStartedAt: prior?.firstStartedAt ?? '', lastEventAt: '', runResult: '' };
    const forgiven = forgiving && done > 0 ? (base.wrongInRun ?? 0) : 0;
    const wrongCount = forgiven + (wrong ? 1 : 0);
    // A wrong answer that is not forgiven ends the attempt: one miss, back to round 1 — so the answer cannot be found by trying the lanes of one round one after another.
    const ended = wrong && wrongCount >= lives;
    const next: ProgressRecord = ended
      ? { ...base, done: 0, misses: base.misses + 1, runStartedAt: '', runResult: '', firstStartedAt: base.firstStartedAt || at, lastEventAt: at, ...(forgiving ? { wrongInRun: 0 } : {}) }
      : { ...base, done, lastEventAt: at };
    if (!ended) {
      if (event === 'action') {
        // A forgiven wrong answer moves on like a right one: the question was told, so it is not asked again in this run
        next.done = done + 1;
        if (done === 0) next.runStartedAt = at;
        if (!next.firstStartedAt) next.firstStartedAt = at;
        if (wrong) next.misses += 1;
        if (forgiving) next.wrongInRun = wrongCount;
      } else if (event === 'miss') next.misses += 1;
      else next.hints += 1;
    }

    // The run is at its last round: right (`finishing`, only with no wrong answer before — a full score) or a forgiven wrong one.
    const finished = !ended && event === 'action' && next.done === info.total;
    const finishing = finished && !wrong && wrongCount === 0;
    let rows = ledgerRows;
    let rowNow = ledger;
    if (key && !wrong) {
      // Best score: the ledger is raised FIRST (only up, one conditional write), then the run is written. A retry or a crash in between can
      // never lose or double the points: the second time the row is already at that score and nothing is raised again.
      // The score is the number of right answers of the run (with `lives` 1 that is every round before the first wrong one, as it always was).
      credit ??= await raiseBest(ctx, info, userId, ledgerEntry, { reached: next.done - wrongCount, runStartedAt: next.runStartedAt, now, at });
      if (credit.row) {
        rowNow = credit.row;
        rows = [...ledgerRows.filter((row) => row.challengeId !== challengeId), credit.row];
      }
      if (finished) next.runResult = credit.delta > 0 ? 'awarded' : (credit.skipped ?? 'already_completed');
    } else if (finishing) next.runResult = ledger ? 'already_completed' : isTooFast(ctx, info, next.runStartedAt, now) ? 'too_fast' : 'pending';

    logged = startRound(ctx, userId, { info, event, judge, question, clock, prior, done, next, ended, finished, forgiven, wrongCount, credit, now }); // goes out together with the run write
    try {
      if (!found) {
        if (!(await ctx.store.insertProgress(next))) {
          await backoff(attempt);
          continue;
        }
      } else {
        await ctx.store.updateProgress(userId, challengeId, patchOf(next), found.etag);
      }
    } catch (error) {
      if (error instanceof ConflictError || error instanceof MissingError) {
        await backoff(attempt);
        continue;
      }
      throw error;
    }

    await logged.done;
    // what the browser learns from the round is the key's policy (api/src/game.ts disclose); a game with `lives` also tells how many wrong answers this run has had and whether this one ended it
    const verdict = judge && key ? { judge: { ...disclose(key, judge), ...(forgiving ? { wrong: wrongCount, ended } : {}) } } : {};
    if (key) {
      const totalPoints = pointsTotal(rows);
      const snapshot = challengeSnapshot(ctx, info, next, rowNow, totalPoints);
      if (!finishing || !credit) return reply(200, { ...snapshot, ...verdict });
      const awarded = credit.delta > 0;
      const completion: Completion = {
        completed: true,
        firstTime: awarded,
        awarded,
        pointsAwarded: credit.delta,
        totalPoints,
        ...(awarded ? {} : { reason: credit.skipped ?? 'already_completed' }),
      };
      return reply(200, { ...snapshot, completion, ...verdict });
    }
    if (!finishing) return reply(200, { ...challengeSnapshot(ctx, info, next, ledger, pointsTotal(ledgerRows)), ...verdict });
    return reply(200, { ...(await completed(ctx, info, next, ledger, at)), ...verdict });
  }
  throw busy();
}

/** Response of the request that accepted the last action: the snapshot plus `completion`. */
async function completed(ctx: Ctx, info: ChallengeInfo, run: ProgressRecord, before: LedgerRecord | null, at: string) {
  const userId = run.userId;
  let ledger = before;
  let reason: SkipReason | undefined;
  let awarded = false;

  if (run.runResult === 'pending') {
    await settlePending(ctx, info, userId);
    ledger = await ctx.store.getLedger(userId, info.entry.id);
    if (!ledger) throw busy();
    // The row carries this run's timestamp when this request (or a concurrent retry of it) created it.
    awarded = ledger.awardedAt === at;
    if (!awarded) reason = 'already_completed';
  } else {
    reason = run.runResult === 'too_fast' ? 'too_fast' : 'already_completed';
  }

  const rows = await ctx.store.listLedger(userId);
  const totalPoints = pointsTotal(rows);
  const completion: Completion = {
    completed: true,
    firstTime: awarded,
    awarded,
    pointsAwarded: awarded ? (ledger?.points ?? 0) : 0,
    totalPoints,
    ...(reason ? { reason } : {}),
  };
  return { ...challengeSnapshot(ctx, info, run, rows.find((row) => row.challengeId === info.entry.id) ?? null, totalPoints), completion };
}

/** The answer key of an exam challenge. 404 for any other challenge; an exam whose key does not fit the manifest (rounds) is closed instead of graded wrongly. */
function examKeyFor(info: ChallengeInfo): ExamKey {
  const key = EXAM_KEYS.get(info.entry.id);
  if (!key || !info.entry.challenge.game) throw new HttpError(404, 'not_found', '시험 챌린지가 아니에요.');
  if (key.rounds !== info.total) throw new HttpError(503, 'game_unavailable', '이 시험은 아직 서버 설정이 끝나지 않아 열 수 없어요. 잠시 후 다시 시도해 주세요.');
  return key;
}

/** A new exam paper (docs/exam-challenge.md): which bundles, in which order — signed together with the user and the challenge. `previous` (optional, an earlier paper's token) keeps its composition from coming up again. */
export async function examAttempt(ctx: Ctx, req: ApiRequest, params: string[]): Promise<Reply> {
  const claims = await requireUser(ctx, req);
  const limited = early(limitUser(ctx, claims.userId, 'event'));
  const published = early(requirePublished(ctx, params[0]));
  const userRow = early(ctx.store.getUser(claims.userId));
  const run = early(SAFE_ID.test(params[0] ?? '') ? ctx.store.getProgress(claims.userId, params[0]!) : Promise.resolve(null));
  await limited;
  const info = await published;
  const key = examKeyFor(info);
  const body = req.body === null || req.body.trim() === '' ? {} : parseBody(req.body);

  const avoid = new Set<number>();
  const last = parseExamMark((await run)?.value.examMark);
  if (last) avoid.add(last.mask);
  if (body.previous !== undefined) {
    try {
      avoid.add(readExamAttempt(body.previous, ctx.config.tokenSecret, { challengeId: info.entry.id, userId: claims.userId, key, nowMs: ctx.now() }).mask);
    } catch {
      // a token that is not valid (any more) just does not exclude anything
    }
  }
  await ensureUser(ctx, claims, { prefetched: { row: await userRow } });
  await logActivity(ctx, claims.userId, { type: 'run_start', challengeId: info.entry.id });
  const { bundles } = newExamAttempt(key, avoid);
  const now = ctx.now();
  return reply(200, {
    attempt: issueExamAttempt(ctx.config.tokenSecret, info.entry.id, claims.userId, bundles, now),
    bundles,
    questions: examOrder(key, bundles),
    rounds: info.total,
    serverTime: nowIso(now),
  });
}

/**
 * Hands in an exam paper: `{ attempt, answers }` (answers: one choice index 0–4 or null per question of the paper). Grades everything at once and answers with the
 * snapshot plus `result` — the right answers and explanations of THIS paper (they are sent only now), the score of the paper and what it did to the best score.
 */
export async function examSubmit(ctx: Ctx, req: ApiRequest, params: string[]): Promise<Reply> {
  const claims = await requireUser(ctx, req);
  const limited = early(limitUser(ctx, claims.userId, 'event'));
  const published = early(requirePublished(ctx, params[0]));
  const userRow = early(ctx.store.getUser(claims.userId));
  const run = early(SAFE_ID.test(params[0] ?? '') ? ctx.store.getProgress(claims.userId, params[0]!) : Promise.resolve(null));
  const points = early(ctx.store.listLedgerRows(claims.userId));
  await limited;
  const info = await published;
  const key = examKeyFor(info);

  const body = parseBody(req.body);
  const answers = parseExamAnswers(body.answers, key);
  if (!answers) throw badRequest(`answers 는 문항 수(${key.rounds})만큼의 배열이고, 값은 0~${key.choices - 1} 의 정수나 null(안 푼 문항)이어야 해요.`);
  const attempt = readExamAttempt(body.attempt, ctx.config.tokenSecret, { challengeId: info.entry.id, userId: claims.userId, key, nowMs: ctx.now() });

  const touched = early(ensureUser(ctx, claims, { prefetched: { row: await userRow } }));
  const worked = early(applyExam(ctx, claims.userId, info, key, attempt, answers, { run, points }));
  const [outcome, touch] = await Promise.allSettled([worked, touched]);
  if (outcome.status === 'rejected') throw outcome.reason;
  if (touch.status === 'rejected') throw touch.reason;
  return outcome.value;
}

async function applyExam(
  ctx: Ctx,
  userId: string,
  info: ChallengeInfo,
  key: ExamKey,
  attempt: ExamAttempt,
  answers: ExamAnswers,
  reads: { run: Promise<Versioned<ProgressRecord> | null>; points: Promise<Versioned<LedgerRecord>[]> },
): Promise<Reply> {
  const { entry } = info;
  const challengeId = entry.id;
  const secret = ctx.config.tokenSecret;
  const grade = gradeExam(key, attempt, answers, entry.challenge.points);
  const issuedAt = new Date(attempt.issuedAt).toISOString();
  let credit: Raised | null = null; // the best score is raised once per request, even when the marker write below has to be retried

  for (let attemptNo = 0; attemptNo < MAX_RETRIES; attemptNo++) {
    const first = attemptNo === 0;
    const found = first ? await reads.run : await ctx.store.getProgress(userId, challengeId);
    const ledgerVersioned = first ? await reads.points : await ctx.store.listLedgerRows(userId);
    const ledgerEntry = ledgerVersioned.find((row) => row.value.challengeId === challengeId) ?? null;
    const ledgerRows = ledgerVersioned.map((row) => row.value);

    const use = examUse(secret, found?.value.examMark, attempt, answers);
    if (use === 'used') throw new HttpError(409, 'attempt_used', '이미 제출했거나 더 새로운 시험지가 있어요. 새 시험지로 다시 풀어 주세요.');
    if (use === 'same') {
      // the same paper with the same answers again (a response got lost): answered again, nothing is written — a paper whose score is not in the ledger was not credited
      const best = ledgerEntry?.value.points ?? 0;
      const credited = grade.correct === 0 || best >= grade.score;
      return examReply(ctx, info, found?.value, ledgerEntry?.value ?? null, pointsTotal(ledgerRows), grade, { delta: 0, row: ledgerEntry?.value ?? null, skipped: credited ? 'already_completed' : 'too_fast' }, true);
    }

    const now = ctx.now();
    const at = nowIso(now);
    // too fast: the whole paper must take at least as long as a run of `rounds` rounds does (game.minSecondsPerRound) — a paper that was filled in faster is graded but earns nothing
    credit ??=
      grade.correct > 0 && isTooFast(ctx, info, issuedAt, now, info.total)
        ? { delta: 0, row: ledgerEntry?.value ?? null, skipped: 'too_fast' }
        : await raiseBest(ctx, info, userId, ledgerEntry, { reached: grade.correct, runStartedAt: issuedAt, now, at });
    let rows = ledgerRows;
    if (credit.row) rows = [...ledgerRows.filter((row) => row.challengeId !== challengeId), credit.row];

    const prior = found?.value && found.value.version === entry.version ? found.value : undefined;
    const next: ProgressRecord = {
      userId,
      challengeId,
      done: 0,
      misses: (prior?.misses ?? 0) + (grade.total - grade.correct),
      hints: prior?.hints ?? 0,
      version: entry.version,
      runStartedAt: issuedAt,
      firstStartedAt: found?.value.firstStartedAt || issuedAt,
      lastEventAt: at,
      runResult: '',
      examMark: formatExamMark(secret, attempt, answers),
    };
    try {
      if (!found) {
        if (!(await ctx.store.insertProgress(next))) {
          await backoff(attemptNo);
          continue;
        }
      } else {
        await ctx.store.updateProgress(userId, challengeId, { ...patchOf(next), examMark: next.examMark }, found.etag);
      }
    } catch (error) {
      if (error instanceof ConflictError || error instanceof MissingError) {
        await backoff(attemptNo);
        continue;
      }
      throw error;
    }
    await logExam(ctx, userId, { info, grade, credit, issuedAt: attempt.issuedAt, now });
    return examReply(ctx, info, next, credit.row ?? ledgerEntry?.value ?? null, pointsTotal(rows), grade, credit, false);
  }
  throw busy();
}

function examReply(ctx: Ctx, info: ChallengeInfo, run: ProgressRecord | undefined, ledger: LedgerRecord | null, totalPoints: number, grade: ExamGrade, credit: Raised, replayed: boolean): Reply {
  return reply(200, {
    ...challengeSnapshot(ctx, info, run, ledger, totalPoints),
    result: {
      ...grade,
      credit: { awarded: credit.delta > 0, pointsAwarded: credit.delta, totalPoints, ...(credit.skipped ? { reason: credit.skipped } : {}) },
      ...(replayed ? { replayed: true } : {}),
    },
  });
}

const isClean = (run: ProgressRecord, version: string) =>
  run.version === version && run.done === 0 && run.misses === 0 && run.hints === 0 && run.runStartedAt === '' && run.runResult === '';

/** Back to the start of the current run. The ledger (completion + points) is untouched. */
export async function restart(ctx: Ctx, req: ApiRequest, params: string[]): Promise<Reply> {
  const claims = await requireUser(ctx, req);
  await limitUser(ctx, claims.userId, 'event');
  const info = await requirePublished(ctx, params[0]);
  await ensureUser(ctx, claims);
  const { entry } = info;

  for (let attempt = 0; attempt < MAX_RETRIES; attempt++) {
    const found = await ctx.store.getProgress(claims.userId, entry.id);
    const ledgerRows = await ctx.store.listLedger(claims.userId);
    if (found && isSettleable(found.value, info)) {
      // Never discard a finished run whose points have not been written yet.
      await settlePending(ctx, info, claims.userId);
      continue;
    }
    const ledger = ledgerRows.find((row) => row.challengeId === entry.id) ?? null;
    const total = pointsTotal(ledgerRows);
    if (!found || isClean(found.value, entry.version)) return reply(200, challengeSnapshot(ctx, info, found?.value, ledger, total));

    const next: ProgressRecord = { ...found.value, done: 0, misses: 0, hints: 0, version: entry.version, runStartedAt: '', runResult: '', lastEventAt: nowIso(ctx.now()) };
    try {
      await ctx.store.updateProgress(claims.userId, entry.id, patchOf(next), found.etag);
    } catch (error) {
      if (error instanceof ConflictError) {
        await backoff(attempt);
        continue;
      }
      if (error instanceof MissingError) return reply(200, challengeSnapshot(ctx, info, null, ledger, total));
      throw error;
    }
    return reply(200, challengeSnapshot(ctx, info, next, ledger, total));
  }
  throw busy();
}
