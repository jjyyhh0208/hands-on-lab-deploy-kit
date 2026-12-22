export interface OutlineStep {
  id: string;
  actions: number;
}

export interface OutlineSection {
  id: string;
  title: string;
  steps: OutlineStep[];
}

/** Lab structure frozen into the class when it is created (so later lab edits cannot corrupt running classes). */
export interface OutlineSnapshot {
  sections: OutlineSection[];
}

export interface ClassRecord {
  id: string;
  title: string;
  labId: string;
  labTitle: string;
  labVersion: string;
  enrollmentOpen: boolean;
  archived: boolean;
  gates: Record<string, boolean>;
  outline: OutlineSnapshot;
  createdAt: string;
  updatedAt: string;
}

export interface ParticipantRecord {
  classId: string;
  id: string;
  nickname: string;
  nicknameKey: string;
  joinedAt: string;
  lastSeenAt: string;
  done: number;
  misses: number;
  hints: number;
  /** Raised-hand state. Empty strings mean "none" so Table Storage merges can clear them. Absent on pre-existing entities. */
  helpRaised: boolean;
  helpCount: number;
  helpSince: string;
  helpSectionId: string;
  helpStepId: string;
  helpResolvedAt: string;
  /** Last time the student changed the raised state (drives the per-participant rate limit). */
  helpChangedAt: string;
}

export type ParticipantPatch = Partial<
  Pick<
    ParticipantRecord,
    | 'done'
    | 'misses'
    | 'hints'
    | 'lastSeenAt'
    | 'helpRaised'
    | 'helpCount'
    | 'helpSince'
    | 'helpSectionId'
    | 'helpStepId'
    | 'helpResolvedAt'
    | 'helpChangedAt'
  >
>;

export interface Versioned<T> {
  value: T;
  etag: string;
}

/** Account row (table `users`). Empty strings mean "none" so Table Storage merges can clear them. */
export interface UserRecord {
  id: string;
  email: string;
  /** NFKC + lower-case copies used by the admin search. */
  emailKey: string;
  nickname: string;
  nicknameKey: string;
  createdAt: string;
  lastLoginAt: string;
  lastSeenAt: string;
}

export type UserPatch = Partial<Pick<UserRecord, 'email' | 'emailKey' | 'nickname' | 'nicknameKey' | 'lastLoginAt' | 'lastSeenAt'>>;

export const RUN_RESULTS = ['', 'pending', 'awarded', 'already_completed', 'too_fast'] as const;
export type RunResult = (typeof RUN_RESULTS)[number];

/** Current run of one challenge for one user (table `challengeprogress`). `done` is the number of completed actions, like participants.done. */
export interface ProgressRecord {
  userId: string;
  challengeId: string;
  done: number;
  misses: number;
  hints: number;
  /** Lab version the current run started on. */
  version: string;
  runStartedAt: string;
  firstStartedAt: string;
  lastEventAt: string;
  runResult: RunResult;
  /**
   * Game challenges with `game.lives` ≥ 2 only: the wrong answers of the run in progress that were forgiven (the run goes on after them; at `lives` of them it ends).
   * Absent = 0. It only means something while `done` > 0 — every place that starts a clean run sets `done` to 0, so a stale value is never read.
   */
  wrongInRun?: number;
  /**
   * EXAM challenges only (api/src/exam.ts): `<issued-at ms>.<composition code>.<digest>` of the last paper that was handed in — the paper's signed
   * token can be used once (an older or different token is refused, the same one with the same answers is answered again) and the next paper never
   * repeats its composition. Absent for every other challenge; it survives a restart or an admin reset of the run on purpose.
   */
  examMark?: string;
}

export type ProgressPatch = Partial<Omit<ProgressRecord, 'userId' | 'challengeId'>>;

/**
 * One awarded challenge (table `pointledger`); the conditional insert is the only point-granting gate.
 * A normal challenge has one row, written once when the run is finished. A GAME challenge keeps the BEST SCORE here: `points` is raised (never lowered)
 * each time a run reaches a higher round, `bestRounds` is that round count. A row without `bestRounds` was written before best scores existed
 * and is a full score (a finished run).
 */
export interface LedgerRecord {
  userId: string;
  challengeId: string;
  points: number;
  awardedAt: string;
  durationSec: number;
  labVersion: string;
  bestRounds?: number;
}

export type LedgerPatch = Partial<Omit<LedgerRecord, 'userId' | 'challengeId'>>;

export interface ChallengeConfigRecord {
  challengeId: string;
  published: boolean;
  updatedAt: string;
}

/**
 * On-site prize hand-out of one user (table `userprizes`), written only by the admin API. A user without a row is "not received, no note".
 * `receivedAt` is '' while `received` is false. `note` is free text from the instructor and may hold personal data: it is never logged
 * and never read by a student-facing endpoint. The row is removed together with the user (deleteUserData).
 */
export interface PrizeRecord {
  userId: string;
  received: boolean;
  receivedAt: string;
  note: string;
  updatedAt: string;
}

export type PrizePatch = Partial<Omit<PrizeRecord, 'userId'>>;

export const ACTIVITY_TYPES = ['login', 'run_start', 'complete', 'answer', 'game_end'] as const;
export type ActivityType = (typeof ACTIVITY_TYPES)[number];

/**
 * One line of the time-ordered activity log (table `useractivity`, docs/challenges.md "활동 기록"). Write-only for the learner API: it is read by
 * `listActivity` only (reports), carries the user id and NEVER an e-mail or a right answer, and is removed together with the user (deleteUserData).
 * `day` is the Table PartitionKey (Korean calendar date 'YYYY-MM-DD'), `id` the RowKey (`<ISO time with ms>-<seq><random>`, so rows sort by time).
 * Absent values are '' (strings) or null (numbers / booleans).
 */
export interface ActivityRecord {
  day: string;
  id: string;
  userId: string;
  type: ActivityType;
  at: string;
  challengeId: string;
  qid: number | null;
  correct: boolean | null;
  value: number | null;
  seconds: number | null;
  result: string;
}

export interface RateRecord {
  count: number;
  windowStart: number;
}

/** The Korean calendar date ('YYYY-MM-DD', UTC+9, no daylight saving) of an instant — the partition of an activity line. */
export const kstDay = (ms: number): string => new Date(ms + 9 * 3_600_000).toISOString().slice(0, 10);

export class ConflictError extends Error {
  constructor(message = 'etag mismatch') {
    super(message);
    this.name = 'ConflictError';
  }
}

export class MissingError extends Error {
  constructor(message = 'entity not found') {
    super(message);
    this.name = 'MissingError';
  }
}

export class NicknameTakenError extends Error {
  constructor() {
    super('nickname taken');
    this.name = 'NicknameTakenError';
  }
}

/** Holder of an account nickname claim (api/src/nickname-index.ts). `claimedAt` is an ISO time. */
export interface NicknameClaim {
  userId: string;
  claimedAt: string;
}

export interface Store {
  /** Creates tables if needed. Safe to call repeatedly. */
  init(): Promise<void>;
  ping(): Promise<void>;

  getClass(id: string): Promise<Versioned<ClassRecord> | null>;
  listClasses(): Promise<ClassRecord[]>;
  insertClass(record: ClassRecord): Promise<void>;
  /** Replaces the whole class; throws ConflictError when etag is stale. */
  replaceClass(record: ClassRecord, etag: string): Promise<void>;

  getParticipant(classId: string, id: string): Promise<Versioned<ParticipantRecord> | null>;
  listParticipants(classId: string): Promise<ParticipantRecord[]>;
  /** Reserves the nickname (case/NFKC-insensitive) then inserts; throws NicknameTakenError. */
  insertParticipant(record: ParticipantRecord): Promise<void>;
  /** Merges the patch. `etag` may be '*' to skip the precondition. Throws ConflictError / MissingError. */
  updateParticipant(classId: string, id: string, patch: ParticipantPatch, etag: string): Promise<void>;
  /** Removes the participant and releases its nickname. Returns false if it did not exist. */
  deleteParticipant(classId: string, id: string): Promise<boolean>;

  /** Account nickname claims, apart from class nicknames. Conditional insert of `key`: resolves null when `userId` now holds it, else the current holder. */
  claimNickname(key: string, userId: string, claimedAt: string): Promise<NicknameClaim | null>;
  /** Deletes the claim only while `userId` still holds it. Idempotent. */
  releaseNickname(key: string, userId: string): Promise<void>;

  getRate(key: string): Promise<RateRecord | null>;
  /** Atomic read-modify-write; returning null deletes the record. Resolves with the stored record. */
  mutateRate(key: string, fn: (current: RateRecord | null) => RateRecord | null): Promise<RateRecord | null>;

  // ---- accounts · challenges · points ----

  getUser(id: string): Promise<Versioned<UserRecord> | null>;
  /** Creates the user only when absent. Returns false when the row already exists (JIT race). */
  insertUser(record: UserRecord): Promise<boolean>;
  /** Merges the patch. `etag` may be '*'. Throws ConflictError / MissingError. */
  updateUser(id: string, patch: UserPatch, etag: string): Promise<void>;
  /** Whole partition scan (admin list/stats). */
  listUsers(): Promise<UserRecord[]>;
  /** Idempotently removes the user's users/challengeprogress/pointledger/userprizes/useractivity rows. Resolves true when the users row existed. */
  deleteUserData(userId: string): Promise<boolean>;

  /** Appends activity lines (all of one request: same day, at most 100). Not part of any decision: callers treat a failure as "not logged" (api/src/activity.ts). */
  insertActivity(rows: ActivityRecord[]): Promise<void>;
  /** Every line of the days `fromDay`..`toDay` (inclusive, 'YYYY-MM-DD' Korean dates), oldest first. Reports only — never behind a learner endpoint. */
  listActivity(fromDay: string, toDay: string): Promise<ActivityRecord[]>;
  /** Takes back lines that were written together with a write that then did not happen. Lines that are already gone are fine. */
  deleteActivity(keys: { day: string; id: string }[]): Promise<void>;

  getProgress(userId: string, challengeId: string): Promise<Versioned<ProgressRecord> | null>;
  listProgress(userId: string): Promise<Versioned<ProgressRecord>[]>;
  /** Full table scan (admin stats). */
  listAllProgress(): Promise<ProgressRecord[]>;
  /** Creates the row only when absent; false when it already exists. */
  insertProgress(record: ProgressRecord): Promise<boolean>;
  /** Merges the patch. `etag` may be '*'. Throws ConflictError / MissingError. */
  updateProgress(userId: string, challengeId: string, patch: ProgressPatch, etag: string): Promise<void>;

  getLedger(userId: string, challengeId: string): Promise<LedgerRecord | null>;
  /** The row with its etag (game challenges raise it with updateLedger). */
  getLedgerRow(userId: string, challengeId: string): Promise<Versioned<LedgerRecord> | null>;
  /** Every row of this user with its etag (progress() raises a game challenge's best score with it, without a second read). */
  listLedgerRows(userId: string): Promise<Versioned<LedgerRecord>[]>;
  listLedger(userId: string): Promise<LedgerRecord[]>;
  /** Full table scan (admin stats). */
  listAllLedger(): Promise<LedgerRecord[]>;
  /** Conditional insert (only when absent) — resolves true for the single winner, false when the row already exists. */
  insertLedger(record: LedgerRecord): Promise<boolean>;
  /** Merges the patch when the etag still matches (game challenges: raise the best score). Throws ConflictError / MissingError. */
  updateLedger(userId: string, challengeId: string, patch: LedgerPatch, etag: string): Promise<void>;
  /** Resolves true when a row was removed. */
  deleteLedger(userId: string, challengeId: string): Promise<boolean>;

  getChallengeConfig(challengeId: string): Promise<ChallengeConfigRecord | null>;
  listChallengeConfigs(): Promise<ChallengeConfigRecord[]>;
  putChallengeConfig(record: ChallengeConfigRecord): Promise<void>;

  getPrize(userId: string): Promise<PrizeRecord | null>;
  /** Full table scan (admin list). */
  listPrizes(): Promise<PrizeRecord[]>;
  /** Upsert + merge: only the fields in the patch change, so a checkbox save and a note save never overwrite each other. Last write wins. */
  mergePrize(userId: string, patch: PrizePatch): Promise<void>;
}
