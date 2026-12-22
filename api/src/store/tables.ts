import { DefaultAzureCredential } from '@azure/identity';
import { odata, TableClient, type TableEntityResult } from '@azure/data-tables';
import type { StorageConfig } from '../config';
import { parseStoredOutline, serializeOutline } from '../domain';
import { nicknameIndexKey } from './memory';
import { releaseNicknameOf } from '../nickname-index';
import {
  ACTIVITY_TYPES,
  ConflictError,
  kstDay,
  MissingError,
  NicknameTakenError,
  type ActivityRecord,
  type ActivityType,
  type ChallengeConfigRecord,
  type ClassRecord,
  type LedgerPatch,
  type LedgerRecord,
  type NicknameClaim,
  type ParticipantPatch,
  type ParticipantRecord,
  type PrizePatch,
  type PrizeRecord,
  type ProgressPatch,
  type ProgressRecord,
  type RateRecord,
  type RunResult,
  type Store,
  type UserPatch,
  type UserRecord,
  type Versioned,
} from './types';

const CLASS_PARTITION = 'class';
const RATE_PARTITION = 'login';
const USER_PARTITION = 'user';
const CONFIG_PARTITION = 'challenge';
const PRIZE_PARTITION = 'prize';
const ACCOUNT_NICKNAME_PARTITION = 'account';
const MAX_RETRIES = 20;
const STALE_RESERVATION_MS = 60_000;

const statusOf = (error: unknown): number | undefined => (error as { statusCode?: number } | null)?.statusCode;
const isStatus = (error: unknown, ...codes: number[]) => codes.includes(statusOf(error) ?? -1);

type Entity = TableEntityResult<Record<string, unknown>>;
const str = (entity: Entity, key: string) => String(entity[key] ?? '');
const num = (entity: Entity, key: string) => Number(entity[key] ?? 0);

function toClass(entity: Entity): ClassRecord {
  return {
    id: entity.rowKey as string,
    title: str(entity, 'title'),
    labId: str(entity, 'labId'),
    labTitle: str(entity, 'labTitle'),
    labVersion: str(entity, 'labVersion'),
    enrollmentOpen: entity.enrollmentOpen === true,
    archived: entity.archived === true,
    gates: JSON.parse(str(entity, 'gatesJson') || '{}') as Record<string, boolean>,
    outline: parseStoredOutline(str(entity, 'outlineJson') || '[]'),
    createdAt: str(entity, 'createdAt'),
    updatedAt: str(entity, 'updatedAt'),
  };
}

const fromClass = (c: ClassRecord) => ({
  partitionKey: CLASS_PARTITION,
  rowKey: c.id,
  title: c.title,
  labId: c.labId,
  labTitle: c.labTitle,
  labVersion: c.labVersion,
  enrollmentOpen: c.enrollmentOpen,
  archived: c.archived,
  gatesJson: JSON.stringify(c.gates),
  outlineJson: serializeOutline(c.outline),
  createdAt: c.createdAt,
  updatedAt: c.updatedAt,
});

const toParticipant = (entity: Entity): ParticipantRecord => ({
  classId: entity.partitionKey as string,
  id: entity.rowKey as string,
  nickname: str(entity, 'nickname'),
  nicknameKey: str(entity, 'nicknameKey'),
  joinedAt: str(entity, 'joinedAt'),
  lastSeenAt: str(entity, 'lastSeenAt'),
  done: num(entity, 'done'),
  misses: num(entity, 'misses'),
  hints: num(entity, 'hints'),
  helpRaised: entity.helpRaised === true,
  helpCount: num(entity, 'helpCount'),
  helpSince: str(entity, 'helpSince'),
  helpSectionId: str(entity, 'helpSectionId'),
  helpStepId: str(entity, 'helpStepId'),
  helpResolvedAt: str(entity, 'helpResolvedAt'),
  helpChangedAt: str(entity, 'helpChangedAt'),
});

const fromParticipant = (p: ParticipantRecord) => ({
  partitionKey: p.classId,
  rowKey: p.id,
  nickname: p.nickname,
  nicknameKey: p.nicknameKey,
  joinedAt: p.joinedAt,
  lastSeenAt: p.lastSeenAt,
  done: p.done,
  misses: p.misses,
  hints: p.hints,
  helpRaised: p.helpRaised,
  helpCount: p.helpCount,
  helpSince: p.helpSince,
  helpSectionId: p.helpSectionId,
  helpStepId: p.helpStepId,
  helpResolvedAt: p.helpResolvedAt,
  helpChangedAt: p.helpChangedAt,
});

const toUser = (entity: Entity): UserRecord => ({
  id: entity.rowKey as string,
  email: str(entity, 'email'),
  emailKey: str(entity, 'emailKey'),
  nickname: str(entity, 'nickname'),
  nicknameKey: str(entity, 'nicknameKey'),
  createdAt: str(entity, 'createdAt'),
  lastLoginAt: str(entity, 'lastLoginAt'),
  lastSeenAt: str(entity, 'lastSeenAt'),
});

const fromUser = (u: UserRecord) => ({
  partitionKey: USER_PARTITION,
  rowKey: u.id,
  email: u.email,
  emailKey: u.emailKey,
  nickname: u.nickname,
  nicknameKey: u.nicknameKey,
  createdAt: u.createdAt,
  lastLoginAt: u.lastLoginAt,
  lastSeenAt: u.lastSeenAt,
});

const RESULTS: readonly string[] = ['', 'pending', 'awarded', 'already_completed', 'too_fast'];

const toProgress = (entity: Entity): ProgressRecord => ({
  userId: entity.partitionKey as string,
  challengeId: entity.rowKey as string,
  done: num(entity, 'done'),
  misses: num(entity, 'misses'),
  hints: num(entity, 'hints'),
  version: str(entity, 'version'),
  runStartedAt: str(entity, 'runStartedAt'),
  firstStartedAt: str(entity, 'firstStartedAt'),
  lastEventAt: str(entity, 'lastEventAt'),
  runResult: (RESULTS.includes(str(entity, 'runResult')) ? str(entity, 'runResult') : '') as RunResult,
  ...(entity.wrongInRun === undefined || entity.wrongInRun === null ? {} : { wrongInRun: num(entity, 'wrongInRun') }),
  ...(str(entity, 'examMark') ? { examMark: str(entity, 'examMark') } : {}),
});

const fromProgress = (p: ProgressRecord) => ({
  partitionKey: p.userId,
  rowKey: p.challengeId,
  done: p.done,
  misses: p.misses,
  hints: p.hints,
  version: p.version,
  runStartedAt: p.runStartedAt,
  firstStartedAt: p.firstStartedAt,
  lastEventAt: p.lastEventAt,
  runResult: p.runResult,
  ...(p.wrongInRun === undefined ? {} : { wrongInRun: p.wrongInRun }),
  ...(p.examMark ? { examMark: p.examMark } : {}),
});

const toLedger = (entity: Entity): LedgerRecord => ({
  userId: entity.partitionKey as string,
  challengeId: entity.rowKey as string,
  points: num(entity, 'points'),
  awardedAt: str(entity, 'awardedAt'),
  durationSec: num(entity, 'durationSec'),
  labVersion: str(entity, 'labVersion'),
  ...(entity.bestRounds === undefined || entity.bestRounds === null ? {} : { bestRounds: num(entity, 'bestRounds') }),
});

const fromLedger = (l: LedgerRecord) => ({
  partitionKey: l.userId,
  rowKey: l.challengeId,
  points: l.points,
  awardedAt: l.awardedAt,
  durationSec: l.durationSec,
  labVersion: l.labVersion,
  ...(l.bestRounds === undefined ? {} : { bestRounds: l.bestRounds }),
});

const toChallengeConfig = (entity: Entity): ChallengeConfigRecord => ({
  challengeId: entity.rowKey as string,
  published: entity.published === true,
  updatedAt: str(entity, 'updatedAt'),
});

const toPrize = (entity: Entity): PrizeRecord => ({
  userId: entity.rowKey as string,
  received: entity.received === true,
  receivedAt: str(entity, 'receivedAt'),
  note: str(entity, 'note'),
  updatedAt: str(entity, 'updatedAt'),
});

const optNum = (entity: Entity, key: string): number | null => (typeof entity[key] === 'number' ? (entity[key] as number) : null);

const toActivity = (entity: Entity): ActivityRecord => ({
  day: entity.partitionKey as string,
  id: entity.rowKey as string,
  userId: str(entity, 'userId'),
  type: (ACTIVITY_TYPES as readonly string[]).includes(str(entity, 'type')) ? (str(entity, 'type') as ActivityType) : 'login',
  at: str(entity, 'at'),
  challengeId: str(entity, 'challengeId'),
  qid: optNum(entity, 'qid'),
  correct: typeof entity.correct === 'boolean' ? entity.correct : null,
  value: optNum(entity, 'value'),
  seconds: optNum(entity, 'seconds'),
  result: str(entity, 'result'),
});

/** Table Storage keeps no null: a value that is absent is simply left out (and read back as null). */
const fromActivity = (a: ActivityRecord) => ({
  partitionKey: a.day,
  rowKey: a.id,
  userId: a.userId,
  type: a.type,
  at: a.at,
  challengeId: a.challengeId,
  result: a.result,
  ...(a.qid === null ? {} : { qid: a.qid }),
  ...(a.correct === null ? {} : { correct: a.correct }),
  ...(a.value === null ? {} : { value: a.value }),
  ...(a.seconds === null ? {} : { seconds: a.seconds }),
});

/** A request's activity lines go in at most this many per transaction (the Table limit is 100 per partition). */
const ACTIVITY_BATCH = 100;
/** A delete sweeps again over this recent window at the very end, to catch a line a request was still writing while the user was being removed. */
const ACTIVITY_LATE_SWEEP_MS = 10 * 60_000;

interface Tables {
  classes: TableClient;
  participants: TableClient;
  nicknames: TableClient;
  ratelimits: TableClient;
  users: TableClient;
  challengeprogress: TableClient;
  pointledger: TableClient;
  challengeconfig: TableClient;
  userprizes: TableClient;
  useractivity: TableClient;
}

const TABLE_NAMES = ['classes', 'participants', 'nicknames', 'ratelimits', 'users', 'challengeprogress', 'pointledger', 'challengeconfig', 'userprizes', 'useractivity'] as const;

export function createTables(storage: Exclude<StorageConfig, { kind: 'memory' }>, prefix = ''): Tables {
  const name = (table: string) => `${prefix}${table}`;
  let make: (table: string) => TableClient;
  if (storage.kind === 'connection') {
    // Azurite (http://127.0.0.1:...) needs insecure transport; real accounts always use https.
    const allowInsecureConnection = /TableEndpoint=http:\/\//i.test(storage.connectionString) || /UseDevelopmentStorage=true/i.test(storage.connectionString);
    make = (table) => TableClient.fromConnectionString(storage.connectionString, name(table), { allowInsecureConnection });
  } else {
    const credential = new DefaultAzureCredential();
    make = (table) => new TableClient(storage.endpoint, name(table), credential);
  }
  return Object.fromEntries(TABLE_NAMES.map((table) => [table, make(table)])) as unknown as Tables;
}

export class TableStore implements Store {
  private ready: Promise<void> | null = null;

  constructor(private readonly t: Tables) {}

  init(): Promise<void> {
    this.ready ??= Promise.all(Object.values(this.t).map((client) => client.createTable())).then(
      () => undefined,
      (error) => {
        this.ready = null;
        throw error;
      },
    );
    return this.ready;
  }

  async ping() {
    await this.init();
    try {
      await this.t.classes.getEntity('health', 'ping');
    } catch (error) {
      if (!isStatus(error, 404)) throw error;
    }
  }

  async getClass(id: string): Promise<Versioned<ClassRecord> | null> {
    await this.init();
    try {
      const entity = await this.t.classes.getEntity<Record<string, unknown>>(CLASS_PARTITION, id);
      return { value: toClass(entity), etag: entity.etag as string };
    } catch (error) {
      if (isStatus(error, 404)) return null;
      throw error;
    }
  }

  async listClasses() {
    await this.init();
    const out: ClassRecord[] = [];
    for await (const entity of this.t.classes.listEntities<Record<string, unknown>>({ queryOptions: { filter: odata`PartitionKey eq ${CLASS_PARTITION}` } })) {
      out.push(toClass(entity));
    }
    return out;
  }

  async insertClass(record: ClassRecord) {
    await this.init();
    try {
      await this.t.classes.createEntity(fromClass(record));
    } catch (error) {
      if (isStatus(error, 409)) throw new ConflictError('class exists');
      throw error;
    }
  }

  async replaceClass(record: ClassRecord, etag: string) {
    await this.init();
    try {
      await this.t.classes.updateEntity(fromClass(record), 'Replace', { etag });
    } catch (error) {
      if (isStatus(error, 412)) throw new ConflictError();
      if (isStatus(error, 404)) throw new MissingError();
      throw error;
    }
  }

  async getParticipant(classId: string, id: string): Promise<Versioned<ParticipantRecord> | null> {
    await this.init();
    try {
      const entity = await this.t.participants.getEntity<Record<string, unknown>>(classId, id);
      return { value: toParticipant(entity), etag: entity.etag as string };
    } catch (error) {
      if (isStatus(error, 404)) return null;
      throw error;
    }
  }

  async listParticipants(classId: string) {
    await this.init();
    const out: ParticipantRecord[] = [];
    for await (const entity of this.t.participants.listEntities<Record<string, unknown>>({ queryOptions: { filter: odata`PartitionKey eq ${classId}` } })) {
      out.push(toParticipant(entity));
    }
    return out;
  }

  private async reserveNickname(record: ParticipantRecord) {
    const index = { partitionKey: record.classId, rowKey: nicknameIndexKey(record.nicknameKey), participantId: record.id };
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        await this.t.nicknames.createEntity(index);
        return;
      } catch (error) {
        if (!isStatus(error, 409)) throw error;
        const holder = await this.t.nicknames.getEntity<Record<string, unknown>>(index.partitionKey, index.rowKey).catch(() => null);
        if (!holder) continue;
        const holderId = str(holder, 'participantId');
        if (holderId && (await this.getParticipant(record.classId, holderId))) throw new NicknameTakenError();
        // A join that crashed between the two inserts leaves an orphan reservation; only reclaim it once it is clearly old.
        const age = Date.now() - Date.parse(String(holder.timestamp ?? ''));
        if (!(age > STALE_RESERVATION_MS)) throw new NicknameTakenError();
        await this.t.nicknames.deleteEntity(index.partitionKey, index.rowKey, { etag: holder.etag as string }).catch(() => undefined);
      }
    }
    throw new NicknameTakenError();
  }

  async insertParticipant(record: ParticipantRecord) {
    await this.init();
    await this.reserveNickname(record);
    try {
      await this.t.participants.createEntity(fromParticipant(record));
    } catch (error) {
      await this.t.nicknames.deleteEntity(record.classId, nicknameIndexKey(record.nicknameKey)).catch(() => undefined);
      throw error;
    }
  }

  async updateParticipant(classId: string, id: string, patch: ParticipantPatch, etag: string) {
    await this.init();
    try {
      await this.t.participants.updateEntity({ partitionKey: classId, rowKey: id, ...patch }, 'Merge', { etag });
    } catch (error) {
      if (isStatus(error, 412)) throw new ConflictError();
      if (isStatus(error, 404)) throw new MissingError();
      throw error;
    }
  }

  async deleteParticipant(classId: string, id: string) {
    const existing = await this.getParticipant(classId, id);
    if (!existing) return false;
    await this.t.participants.deleteEntity(classId, id).catch((error) => {
      if (!isStatus(error, 404)) throw error;
    });
    await this.t.nicknames.deleteEntity(classId, nicknameIndexKey(existing.value.nicknameKey)).catch(() => undefined);
    return true;
  }

  async claimNickname(key: string, userId: string, claimedAt: string): Promise<NicknameClaim | null> {
    await this.init();
    const rowKey = nicknameIndexKey(key);
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        await this.t.nicknames.createEntity({ partitionKey: ACCOUNT_NICKNAME_PARTITION, rowKey, userId, claimedAt });
        return null;
      } catch (error) {
        if (!isStatus(error, 409)) throw error;
      }
      const holder = await this.fetch(this.t.nicknames, ACCOUNT_NICKNAME_PARTITION, rowKey, (entity) => ({ userId: str(entity, 'userId'), claimedAt: str(entity, 'claimedAt') }));
      if (!holder) continue;
      return holder.value.userId === userId ? null : holder.value;
    }
    throw new ConflictError('nickname claim is too contended');
  }

  async releaseNickname(key: string, userId: string) {
    const rowKey = nicknameIndexKey(key);
    const holder = await this.fetch(this.t.nicknames, ACCOUNT_NICKNAME_PARTITION, rowKey, (entity) => str(entity, 'userId'));
    if (!holder || holder.value !== userId) return;
    try {
      await this.t.nicknames.deleteEntity(ACCOUNT_NICKNAME_PARTITION, rowKey, { etag: holder.etag });
    } catch (error) {
      if (!isStatus(error, 404, 412)) throw error;
    }
  }

  private async rateEntity(key: string) {
    try {
      return await this.t.ratelimits.getEntity<Record<string, unknown>>(RATE_PARTITION, key);
    } catch (error) {
      if (isStatus(error, 404)) return null;
      throw error;
    }
  }

  async getRate(key: string): Promise<RateRecord | null> {
    await this.init();
    const entity = await this.rateEntity(key);
    return entity ? { count: num(entity, 'count'), windowStart: num(entity, 'windowStart') } : null;
  }

  async mutateRate(key: string, fn: (current: RateRecord | null) => RateRecord | null) {
    await this.init();
    for (let attempt = 0; attempt < MAX_RETRIES; attempt++) {
      const entity = await this.rateEntity(key);
      const current = entity ? { count: num(entity, 'count'), windowStart: num(entity, 'windowStart') } : null;
      const next = fn(current);
      try {
        if (next === null) {
          if (entity) await this.t.ratelimits.deleteEntity(RATE_PARTITION, key, { etag: entity.etag as string });
          return null;
        }
        const row = { partitionKey: RATE_PARTITION, rowKey: key, count: next.count, windowStart: String(next.windowStart) };
        if (entity) await this.t.ratelimits.updateEntity(row, 'Replace', { etag: entity.etag as string });
        else await this.t.ratelimits.createEntity(row);
        return next;
      } catch (error) {
        if (isStatus(error, 404, 409, 412)) {
          await new Promise((resolve) => setTimeout(resolve, Math.random() * 6 * (attempt + 1)));
          continue;
        }
        throw error;
      }
    }
    throw new ConflictError('rate limit record is too contended');
  }

  private async scan<T>(client: TableClient, map: (entity: Entity) => T, partition?: string, filter?: string): Promise<T[]> {
    const out: T[] = [];
    const queryOptions = filter !== undefined ? { filter } : partition === undefined ? undefined : { filter: odata`PartitionKey eq ${partition}` };
    for await (const entity of client.listEntities<Record<string, unknown>>({ queryOptions })) out.push(map(entity));
    return out;
  }

  private async fetch<T>(client: TableClient, partitionKey: string, rowKey: string, map: (entity: Entity) => T): Promise<Versioned<T> | null> {
    await this.init();
    try {
      const entity = await client.getEntity<Record<string, unknown>>(partitionKey, rowKey);
      return { value: map(entity), etag: entity.etag as string };
    } catch (error) {
      if (isStatus(error, 404)) return null;
      throw error;
    }
  }

  /** Inserts only when the row is absent; false on 409. */
  private async createOnce(client: TableClient, entity: { partitionKey: string; rowKey: string }): Promise<boolean> {
    await this.init();
    try {
      await client.createEntity(entity);
      return true;
    } catch (error) {
      if (isStatus(error, 409)) return false;
      throw error;
    }
  }

  private async merge(client: TableClient, partitionKey: string, rowKey: string, patch: object, etag: string) {
    await this.init();
    try {
      await client.updateEntity({ partitionKey, rowKey, ...patch }, 'Merge', { etag });
    } catch (error) {
      if (isStatus(error, 412)) throw new ConflictError();
      if (isStatus(error, 404)) throw new MissingError();
      throw error;
    }
  }

  private async removeRow(client: TableClient, partitionKey: string, rowKey: string): Promise<boolean> {
    await this.init();
    try {
      await client.deleteEntity(partitionKey, rowKey);
      return true;
    } catch (error) {
      if (isStatus(error, 404)) return false;
      throw error;
    }
  }

  async getUser(id: string) {
    return this.fetch(this.t.users, USER_PARTITION, id, toUser);
  }

  insertUser(record: UserRecord) {
    return this.createOnce(this.t.users, fromUser(record));
  }

  updateUser(id: string, patch: UserPatch, etag: string) {
    return this.merge(this.t.users, USER_PARTITION, id, patch, etag);
  }

  async listUsers() {
    await this.init();
    return this.scan(this.t.users, toUser, USER_PARTITION);
  }

  async deleteUserData(userId: string) {
    await this.init();
    await releaseNicknameOf(this, userId);
    // The activity log goes first (the one big scan); a crash leaves the users row behind and the deletion can simply be repeated.
    await this.deleteActivityOf(userId);
    // Child rows first so a crash leaves the users row behind and the deletion can simply be repeated.
    for (const row of await this.scan(this.t.challengeprogress, toProgress, userId)) await this.removeRow(this.t.challengeprogress, userId, row.challengeId);
    for (const row of await this.scan(this.t.pointledger, toLedger, userId)) await this.removeRow(this.t.pointledger, userId, row.challengeId);
    await this.removeRow(this.t.userprizes, PRIZE_PARTITION, userId);
    const existed = await this.removeRow(this.t.users, USER_PARTITION, userId);
    // a request that was still writing a line while the user was removed: sweep the last minutes again (cheap: a RowKey range of one day)
    await this.deleteActivityOf(userId, Date.now() - ACTIVITY_LATE_SWEEP_MS);
    return existed;
  }

  /**
   * Removes this user's activity lines. Without `sinceMs` the whole table is filtered by userId (the table is keyed by day, not by user: the sizes here —
   * tens to hundreds of users, a few thousand lines each at most — make one filtered scan of a few seconds the simplest way, and it keeps every write a single call).
   * With `sinceMs` only the lines written since then are looked at, per day partition (RowKey starts with the ISO time, so that is a range read).
   */
  private async deleteActivityOf(userId: string, sinceMs?: number) {
    const found: { day: string; id: string }[] = [];
    const select = ['PartitionKey', 'RowKey'];
    const collect = async (filter: string) => {
      for await (const entity of this.t.useractivity.listEntities<Record<string, unknown>>({ queryOptions: { filter, select } })) {
        found.push({ day: entity.partitionKey as string, id: entity.rowKey as string });
      }
    };
    if (sinceMs === undefined) await collect(odata`userId eq ${userId}`);
    else {
      const since = new Date(sinceMs).toISOString();
      for (const day of new Set([kstDay(sinceMs), kstDay(Date.now())])) await collect(odata`PartitionKey eq ${day} and RowKey ge ${since} and userId eq ${userId}`);
    }
    await this.removeActivityKeys(found);
  }

  async deleteActivity(keys: { day: string; id: string }[]) {
    await this.init();
    await this.removeActivityKeys(keys);
  }

  /** Deletes lines by key, a transaction per day and 100 lines; if a transaction fails (a line is already gone) the lines go one by one. */
  private async removeActivityKeys(keys: { day: string; id: string }[]) {
    const byDay = new Map<string, string[]>();
    for (const { day, id } of keys) byDay.set(day, [...(byDay.get(day) ?? []), id]);
    for (const [day, ids] of byDay) {
      for (let i = 0; i < ids.length; i += ACTIVITY_BATCH) {
        const chunk = ids.slice(i, i + ACTIVITY_BATCH);
        try {
          await this.t.useractivity.submitTransaction(chunk.map((rowKey) => ['delete', { partitionKey: day, rowKey }] as ['delete', { partitionKey: string; rowKey: string }]));
        } catch {
          // a line that a parallel delete already removed fails the whole batch: remove them one by one (an already missing line is fine)
          for (const rowKey of chunk) await this.removeRow(this.t.useractivity, day, rowKey);
        }
      }
    }
  }

  async insertActivity(rows: ActivityRecord[]) {
    await this.init();
    const byDay = new Map<string, ActivityRecord[]>();
    for (const row of rows) byDay.set(row.day, [...(byDay.get(row.day) ?? []), row]);
    for (const [, group] of byDay) {
      for (let i = 0; i < group.length; i += ACTIVITY_BATCH) {
        const chunk = group.slice(i, i + ACTIVITY_BATCH);
        if (chunk.length === 1) await this.t.useractivity.createEntity(fromActivity(chunk[0]!));
        else await this.t.useractivity.submitTransaction(chunk.map((row) => ['create', fromActivity(row)] as ['create', ReturnType<typeof fromActivity>]));
      }
    }
  }

  async listActivity(fromDay: string, toDay: string) {
    await this.init();
    const out = await this.scan(this.t.useractivity, toActivity, undefined, odata`PartitionKey ge ${fromDay} and PartitionKey le ${toDay}`);
    return out.sort((a, b) => (a.day === b.day ? (a.id < b.id ? -1 : a.id > b.id ? 1 : 0) : a.day < b.day ? -1 : 1));
  }

  getProgress(userId: string, challengeId: string) {
    return this.fetch(this.t.challengeprogress, userId, challengeId, toProgress);
  }

  async listProgress(userId: string) {
    await this.init();
    const out: Versioned<ProgressRecord>[] = [];
    for await (const entity of this.t.challengeprogress.listEntities<Record<string, unknown>>({ queryOptions: { filter: odata`PartitionKey eq ${userId}` } })) {
      out.push({ value: toProgress(entity), etag: entity.etag as string });
    }
    return out;
  }

  async listAllProgress() {
    await this.init();
    return this.scan(this.t.challengeprogress, toProgress);
  }

  insertProgress(record: ProgressRecord) {
    return this.createOnce(this.t.challengeprogress, fromProgress(record));
  }

  updateProgress(userId: string, challengeId: string, patch: ProgressPatch, etag: string) {
    return this.merge(this.t.challengeprogress, userId, challengeId, patch, etag);
  }

  async getLedger(userId: string, challengeId: string) {
    return (await this.fetch(this.t.pointledger, userId, challengeId, toLedger))?.value ?? null;
  }

  getLedgerRow(userId: string, challengeId: string) {
    return this.fetch(this.t.pointledger, userId, challengeId, toLedger);
  }

  updateLedger(userId: string, challengeId: string, patch: LedgerPatch, etag: string) {
    return this.merge(this.t.pointledger, userId, challengeId, patch, etag);
  }

  async listLedgerRows(userId: string) {
    await this.init();
    const out: Versioned<LedgerRecord>[] = [];
    for await (const entity of this.t.pointledger.listEntities<Record<string, unknown>>({ queryOptions: { filter: odata`PartitionKey eq ${userId}` } })) {
      out.push({ value: toLedger(entity), etag: entity.etag as string });
    }
    return out;
  }

  async listLedger(userId: string) {
    await this.init();
    return this.scan(this.t.pointledger, toLedger, userId);
  }

  async listAllLedger() {
    await this.init();
    return this.scan(this.t.pointledger, toLedger);
  }

  insertLedger(record: LedgerRecord) {
    return this.createOnce(this.t.pointledger, fromLedger(record));
  }

  deleteLedger(userId: string, challengeId: string) {
    return this.removeRow(this.t.pointledger, userId, challengeId);
  }

  async getChallengeConfig(challengeId: string) {
    return (await this.fetch(this.t.challengeconfig, CONFIG_PARTITION, challengeId, toChallengeConfig))?.value ?? null;
  }

  async listChallengeConfigs() {
    await this.init();
    return this.scan(this.t.challengeconfig, toChallengeConfig, CONFIG_PARTITION);
  }

  async putChallengeConfig(record: ChallengeConfigRecord) {
    await this.init();
    await this.t.challengeconfig.upsertEntity(
      { partitionKey: CONFIG_PARTITION, rowKey: record.challengeId, published: record.published, updatedAt: record.updatedAt },
      'Replace',
    );
  }

  async getPrize(userId: string) {
    return (await this.fetch(this.t.userprizes, PRIZE_PARTITION, userId, toPrize))?.value ?? null;
  }

  async listPrizes() {
    await this.init();
    return this.scan(this.t.userprizes, toPrize, PRIZE_PARTITION);
  }

  async mergePrize(userId: string, patch: PrizePatch) {
    await this.init();
    await this.t.userprizes.upsertEntity({ partitionKey: PRIZE_PARTITION, rowKey: userId, ...patch }, 'Merge');
  }
}
