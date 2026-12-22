import { randomBytes } from 'node:crypto';
import type { ChallengeInfo } from './challenges';
import type { Ctx } from './context';
import type { ExamGrade } from './exam';
import { readRoundTicket, type Judgement } from './game';
import { kstDay, type ActivityRecord, type ActivityType, type LedgerRecord, type ProgressRecord } from './store/types';

/*
 * Time-ordered activity log (table `useractivity`, docs/challenges.md "활동 기록").
 *
 * The log is only a record for reports. It never takes part in a decision: a write is awaited before the response (a write that is left for "after the
 * response" can be lost when a Functions instance is recycled) but it is ONE storage call per request (all lines of a request are one transaction), it is
 * cut off after ACTIVITY_TIMEOUT_MS, and a failure is swallowed. Handlers start it with a single line and wait for it together with a storage call they
 * make anyway, so it does not add a round trip to a judged round (api/test/game-latency.test.ts).
 */

/** A request that finds the storage slow waits at most this long for its log line, then answers without it. */
export const ACTIVITY_TIMEOUT_MS = 1500;

export interface ActivityEvent {
  type: ActivityType;
  challengeId?: string;
  qid?: number | null;
  correct?: boolean | null;
  value?: number | null;
  seconds?: number | null;
  result?: string;
}

const seconds = (ms: number): number => Math.max(0, Math.round(ms / 100) / 10);

/** Counts the lines of this process: lines with the same millisecond keep the order they were written in (the random part only keeps instances apart). */
let sequence = 0;

/** RowKey: the ISO time (ms) of the request, a per-process sequence number and a short random part — so rows sort by time and never collide. */
export function activityRows(userId: string, atMs: number, events: ActivityEvent[]): ActivityRecord[] {
  const at = new Date(atMs).toISOString();
  const day = kstDay(atMs);
  return events.map((event) => ({
    day,
    id: `${at}-${(sequence++ % 46_656).toString(36).padStart(3, '0')}${randomBytes(3).toString('hex')}`,
    userId,
    type: event.type,
    at,
    challengeId: event.challengeId ?? '',
    qid: event.qid ?? null,
    correct: event.correct ?? null,
    value: event.value ?? null,
    seconds: event.seconds ?? null,
    result: event.result ?? '',
  }));
}

/** Lines on their way to the store: `done` settles when they are written or given up (it never rejects); `undo` takes them out again. */
export interface ActivityWrite {
  done: Promise<void>;
  /** For lines that went out together with a write that then did not happen (a lost race that is retried): they must not stay behind as a second record. A `complete` line stays: the ledger raise it records did happen. */
  undo(): Promise<void>;
}

const NOTHING: ActivityWrite = { done: Promise.resolve(), undo: async () => {} };

/** Waits for a storage call of the log, at most ACTIVITY_TIMEOUT_MS; a failure only reaches the server log. */
async function settle(ctx: Ctx, call: () => Promise<void>, failed: string): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const pending = call();
    pending.catch(() => {}); // a call that fails after the time-out has nobody to tell
    await Promise.race([
      pending,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('timeout')), ACTIVITY_TIMEOUT_MS);
      }),
    ]);
  } catch (error) {
    ctx.log(`activity: ${failed} (${error instanceof Error ? error.message.slice(0, 60) : 'error'})`);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/** Starts writing the lines of one request (one transaction). Never throws; await `done` where the request waits for a storage call anyway. */
export function startActivity(ctx: Ctx, userId: string, events: ActivityEvent | ActivityEvent[]): ActivityWrite {
  const list = Array.isArray(events) ? events : [events];
  if (list.length === 0) return NOTHING;
  const rows = activityRows(userId, ctx.now(), list);
  const done = settle(ctx, () => ctx.store.insertActivity(rows), 'not logged');
  return {
    done,
    undo: async () => {
      await done;
      // a `complete` line is not tied to the run write: the ledger was raised by a conditional write that happened, so that line stays
      const tied = rows.filter((row) => row.type !== 'complete').map(({ day, id }) => ({ day, id }));
      if (tied.length > 0) await settle(ctx, () => ctx.store.deleteActivity(tied), 'not taken back');
    },
  };
}

/** Writes the lines of one request and waits for them. */
export const logActivity = (ctx: Ctx, userId: string, events: ActivityEvent | ActivityEvent[]): Promise<void> => startActivity(ctx, userId, events).done;

/** What applyProgress knows once a click-through / game event has been written (api/src/handlers/challenges.ts). */
export interface RoundActivity {
  info: ChallengeInfo;
  event: string;
  /** Game challenges only: what the server judged. */
  judge: Judgement | null;
  question: number;
  clock: { maxSeconds: number; chose: boolean; ticket: unknown; attempt: unknown } | null;
  /** The run as it was read before this request and the number of actions it had accepted. */
  prior: ProgressRecord | undefined;
  done: number;
  next: ProgressRecord;
  ended: boolean;
  finished: boolean;
  /** Wrong answers forgiven before this request / including this one (`game.lives`). */
  forgiven: number;
  wrongCount: number;
  /** The ledger raise of this request (game challenges). */
  credit: { delta: number; row: LedgerRecord | null } | null;
  now: number;
}

function answerSeconds(ctx: Ctx, userId: string, r: RoundActivity): number | null {
  const { clock } = r;
  if (clock?.chose) {
    try {
      const issuedAt = readRoundTicket(clock.ticket, ctx.config.tokenSecret, { challengeId: r.info.entry.id, userId, attemptToken: clock.attempt as string, index: r.done, question: r.question });
      return seconds(r.now - issuedAt);
    } catch {
      // no usable ticket: fall back to the time since the run's last event
    }
  }
  if (clock && !clock.chose) return clock.maxSeconds;
  const last = r.done > 0 ? Date.parse(r.prior?.lastEventAt ?? '') : NaN;
  return Number.isFinite(last) ? seconds(r.now - last) : null;
}

/** Ledger raises whose `complete` line has gone out: a request that retries its run write must not write it twice, and a retry that is turned away keeps it (the ledger really was raised). */
const completeWritten = new WeakSet<object>();

/** run_start (the first action of a run), answer (a judged round), complete (the ledger was raised), game_end (the run was won or lost) — one transaction, started together with the run write. */
export function startRound(ctx: Ctx, userId: string, r: RoundActivity): ActivityWrite {
  const challengeId = r.info.entry.id;
  const events: ActivityEvent[] = [];
  if (r.event === 'action' && r.done === 0) events.push({ type: 'run_start', challengeId });
  if (r.judge) events.push({ type: 'answer', challengeId, qid: r.question, correct: r.judge.correct, seconds: answerSeconds(ctx, userId, r), result: r.judge.timeout ? 'timeout' : '' });
  if (r.credit && r.credit.delta > 0 && !completeWritten.has(r.credit)) {
    completeWritten.add(r.credit);
    events.push({ type: 'complete', challengeId, value: r.credit.delta, seconds: r.credit.row?.durationSec ?? null });
  }
  if (r.judge && (r.ended || r.finished)) {
    const started = r.ended ? (r.done > 0 ? Date.parse(r.prior?.runStartedAt ?? '') : r.now) : Date.parse(r.next.runStartedAt);
    events.push({
      type: 'game_end',
      challengeId,
      value: r.ended ? Math.max(0, r.done - r.forgiven) : r.next.done - r.wrongCount,
      seconds: Number.isFinite(started) ? seconds(r.now - started) : null,
      result: r.ended ? 'over' : 'perfect',
    });
  }
  return startActivity(ctx, userId, events);
}

/** A graded exam paper: one answer line per question, complete when the best score went up, then game_end `exam_done`. */
export function logExam(ctx: Ctx, userId: string, r: { info: ChallengeInfo; grade: ExamGrade; credit: { delta: number }; issuedAt: number; now: number }): Promise<void> {
  const challengeId = r.info.entry.id;
  const took = Math.max(0, Math.round((r.now - r.issuedAt) / 1000));
  const events: ActivityEvent[] = r.grade.items.map((item) => ({ type: 'answer', challengeId, qid: item.qid, correct: item.correct, result: item.chosen === null ? 'blank' : '' }));
  if (r.credit.delta > 0) events.push({ type: 'complete', challengeId, value: r.credit.delta, seconds: took });
  events.push({ type: 'game_end', challengeId, value: r.grade.correct, seconds: took, result: 'exam_done' });
  return logActivity(ctx, userId, events);
}
