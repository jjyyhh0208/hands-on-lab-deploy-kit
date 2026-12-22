import { createHash } from 'node:crypto';
import { releaseNicknameOf } from '../nickname-index';
import {
  ConflictError,
  MissingError,
  NicknameTakenError,
  type ChallengeConfigRecord,
  type ClassRecord,
  type LedgerPatch,
  type LedgerRecord,
  type NicknameClaim,
  type ParticipantPatch,
  type ParticipantRecord,
  type ActivityRecord,
  type PrizePatch,
  type PrizeRecord,
  type ProgressPatch,
  type ProgressRecord,
  type RateRecord,
  type Store,
  type UserPatch,
  type UserRecord,
  type Versioned,
} from './types';

interface Row<T> {
  value: T;
  version: number;
}

const clone = <T>(value: T): T => structuredClone(value);
export const nicknameIndexKey = (nicknameKey: string) => createHash('sha256').update(nicknameKey, 'utf8').digest('hex');

export interface MemoryStoreOptions {
  /** Random 0..N ms delay before every operation, to shuffle concurrent request interleaving in tests. */
  jitterMs?: number;
}

/** In-process implementation with the same ETag semantics as Table Storage. Not for production (single instance only). */
export class MemoryStore implements Store {
  private classes = new Map<string, Row<ClassRecord>>();
  private participants = new Map<string, Row<ParticipantRecord>>();
  private nicknames = new Set<string>();
  private accountNicknames = new Map<string, NicknameClaim>();
  private rates = new Map<string, Row<RateRecord>>();
  private users = new Map<string, Row<UserRecord>>();
  private progress = new Map<string, Row<ProgressRecord>>();
  private ledger = new Map<string, Row<LedgerRecord>>();
  private configs = new Map<string, ChallengeConfigRecord>();
  private prizes = new Map<string, PrizeRecord>();
  private activity = new Map<string, ActivityRecord>();
  private counter = 0;

  constructor(private readonly options: MemoryStoreOptions = {}) {}

  private async tick() {
    const jitter = this.options.jitterMs ?? 0;
    if (jitter > 0) await new Promise((r) => setTimeout(r, Math.random() * jitter));
    else await Promise.resolve();
  }

  private version = () => ++this.counter;
  private etag = (row: Row<unknown>) => String(row.version);
  private pkey = (classId: string, id: string) => `${classId}/${id}`;

  async init() {}

  async ping() {
    await this.tick();
  }

  async getClass(id: string): Promise<Versioned<ClassRecord> | null> {
    await this.tick();
    const row = this.classes.get(id);
    return row ? { value: clone(row.value), etag: this.etag(row) } : null;
  }

  async listClasses() {
    await this.tick();
    return [...this.classes.values()].map((r) => clone(r.value));
  }

  async insertClass(record: ClassRecord) {
    await this.tick();
    if (this.classes.has(record.id)) throw new ConflictError('class exists');
    this.classes.set(record.id, { value: clone(record), version: this.version() });
  }

  async replaceClass(record: ClassRecord, etag: string) {
    await this.tick();
    const row = this.classes.get(record.id);
    if (!row) throw new MissingError();
    if (etag !== '*' && this.etag(row) !== etag) throw new ConflictError();
    this.classes.set(record.id, { value: clone(record), version: this.version() });
  }

  async getParticipant(classId: string, id: string): Promise<Versioned<ParticipantRecord> | null> {
    await this.tick();
    const row = this.participants.get(this.pkey(classId, id));
    return row ? { value: clone(row.value), etag: this.etag(row) } : null;
  }

  async listParticipants(classId: string) {
    await this.tick();
    return [...this.participants.values()].filter((r) => r.value.classId === classId).map((r) => clone(r.value));
  }

  async insertParticipant(record: ParticipantRecord) {
    await this.tick();
    const nick = this.pkey(record.classId, nicknameIndexKey(record.nicknameKey));
    if (this.nicknames.has(nick)) throw new NicknameTakenError();
    this.nicknames.add(nick);
    this.participants.set(this.pkey(record.classId, record.id), { value: clone(record), version: this.version() });
  }

  async updateParticipant(classId: string, id: string, patch: ParticipantPatch, etag: string) {
    await this.tick();
    const key = this.pkey(classId, id);
    const row = this.participants.get(key);
    if (!row) throw new MissingError();
    if (etag !== '*' && this.etag(row) !== etag) throw new ConflictError();
    this.participants.set(key, { value: { ...row.value, ...clone(patch) }, version: this.version() });
  }

  async deleteParticipant(classId: string, id: string) {
    await this.tick();
    const key = this.pkey(classId, id);
    const row = this.participants.get(key);
    if (!row) return false;
    this.participants.delete(key);
    this.nicknames.delete(this.pkey(classId, nicknameIndexKey(row.value.nicknameKey)));
    return true;
  }

  async claimNickname(key: string, userId: string, claimedAt: string): Promise<NicknameClaim | null> {
    await this.tick();
    const holder = this.accountNicknames.get(key);
    if (!holder) {
      this.accountNicknames.set(key, { userId, claimedAt });
      return null;
    }
    return holder.userId === userId ? null : { ...holder };
  }

  async releaseNickname(key: string, userId: string) {
    await this.tick();
    if (this.accountNicknames.get(key)?.userId === userId) this.accountNicknames.delete(key);
  }

  async getRate(key: string) {
    await this.tick();
    const row = this.rates.get(key);
    return row ? clone(row.value) : null;
  }

  async mutateRate(key: string, fn: (current: RateRecord | null) => RateRecord | null) {
    await this.tick();
    const next = fn(this.rates.get(key)?.value ?? null);
    if (next === null) {
      this.rates.delete(key);
      return null;
    }
    this.rates.set(key, { value: clone(next), version: this.version() });
    return clone(next);
  }

  async getUser(id: string): Promise<Versioned<UserRecord> | null> {
    await this.tick();
    const row = this.users.get(id);
    return row ? { value: clone(row.value), etag: this.etag(row) } : null;
  }

  async insertUser(record: UserRecord) {
    await this.tick();
    if (this.users.has(record.id)) return false;
    this.users.set(record.id, { value: clone(record), version: this.version() });
    return true;
  }

  async updateUser(id: string, patch: UserPatch, etag: string) {
    await this.tick();
    const row = this.users.get(id);
    if (!row) throw new MissingError();
    if (etag !== '*' && this.etag(row) !== etag) throw new ConflictError();
    this.users.set(id, { value: { ...row.value, ...clone(patch) }, version: this.version() });
  }

  async listUsers() {
    await this.tick();
    return [...this.users.values()].map((r) => clone(r.value));
  }

  async deleteUserData(userId: string) {
    await this.tick();
    await releaseNicknameOf(this, userId);
    for (const key of [...this.progress.keys()]) if (this.progress.get(key)?.value.userId === userId) this.progress.delete(key);
    for (const key of [...this.ledger.keys()]) if (this.ledger.get(key)?.value.userId === userId) this.ledger.delete(key);
    this.prizes.delete(userId);
    for (const [key, row] of [...this.activity]) if (row.userId === userId) this.activity.delete(key);
    return this.users.delete(userId);
  }

  async insertActivity(rows: ActivityRecord[]) {
    await this.tick();
    for (const row of rows) this.activity.set(`${row.day}/${row.id}`, clone(row));
  }

  async deleteActivity(keys: { day: string; id: string }[]) {
    await this.tick();
    for (const { day, id } of keys) this.activity.delete(`${day}/${id}`);
  }

  async listActivity(fromDay: string, toDay: string) {
    await this.tick();
    return [...this.activity.values()]
      .filter((row) => row.day >= fromDay && row.day <= toDay)
      .sort((a, b) => (a.day === b.day ? (a.id < b.id ? -1 : a.id > b.id ? 1 : 0) : a.day < b.day ? -1 : 1))
      .map(clone);
  }

  async getProgress(userId: string, challengeId: string): Promise<Versioned<ProgressRecord> | null> {
    await this.tick();
    const row = this.progress.get(this.pkey(userId, challengeId));
    return row ? { value: clone(row.value), etag: this.etag(row) } : null;
  }

  async listProgress(userId: string) {
    await this.tick();
    return [...this.progress.values()].filter((r) => r.value.userId === userId).map((r) => ({ value: clone(r.value), etag: this.etag(r) }));
  }

  async listAllProgress() {
    await this.tick();
    return [...this.progress.values()].map((r) => clone(r.value));
  }

  async insertProgress(record: ProgressRecord) {
    await this.tick();
    const key = this.pkey(record.userId, record.challengeId);
    if (this.progress.has(key)) return false;
    this.progress.set(key, { value: clone(record), version: this.version() });
    return true;
  }

  async updateProgress(userId: string, challengeId: string, patch: ProgressPatch, etag: string) {
    await this.tick();
    const key = this.pkey(userId, challengeId);
    const row = this.progress.get(key);
    if (!row) throw new MissingError();
    if (etag !== '*' && this.etag(row) !== etag) throw new ConflictError();
    this.progress.set(key, { value: { ...row.value, ...clone(patch) }, version: this.version() });
  }

  async getLedger(userId: string, challengeId: string) {
    await this.tick();
    const row = this.ledger.get(this.pkey(userId, challengeId));
    return row ? clone(row.value) : null;
  }

  async getLedgerRow(userId: string, challengeId: string): Promise<Versioned<LedgerRecord> | null> {
    await this.tick();
    const row = this.ledger.get(this.pkey(userId, challengeId));
    return row ? { value: clone(row.value), etag: this.etag(row) } : null;
  }

  async listLedgerRows(userId: string): Promise<Versioned<LedgerRecord>[]> {
    await this.tick();
    return [...this.ledger.values()].filter((r) => r.value.userId === userId).map((r) => ({ value: clone(r.value), etag: this.etag(r) }));
  }

  async listLedger(userId: string) {
    await this.tick();
    return [...this.ledger.values()].filter((r) => r.value.userId === userId).map((r) => clone(r.value));
  }

  async listAllLedger() {
    await this.tick();
    return [...this.ledger.values()].map((r) => clone(r.value));
  }

  async insertLedger(record: LedgerRecord) {
    await this.tick();
    const key = this.pkey(record.userId, record.challengeId);
    if (this.ledger.has(key)) return false;
    this.ledger.set(key, { value: clone(record), version: this.version() });
    return true;
  }

  async updateLedger(userId: string, challengeId: string, patch: LedgerPatch, etag: string) {
    await this.tick();
    const key = this.pkey(userId, challengeId);
    const row = this.ledger.get(key);
    if (!row) throw new MissingError();
    if (etag !== '*' && this.etag(row) !== etag) throw new ConflictError();
    this.ledger.set(key, { value: { ...row.value, ...clone(patch) }, version: this.version() });
  }

  async deleteLedger(userId: string, challengeId: string) {
    await this.tick();
    return this.ledger.delete(this.pkey(userId, challengeId));
  }

  async getChallengeConfig(challengeId: string) {
    await this.tick();
    const row = this.configs.get(challengeId);
    return row ? clone(row) : null;
  }

  async listChallengeConfigs() {
    await this.tick();
    return [...this.configs.values()].map(clone);
  }

  async putChallengeConfig(record: ChallengeConfigRecord) {
    await this.tick();
    this.configs.set(record.challengeId, clone(record));
  }

  async getPrize(userId: string) {
    await this.tick();
    const row = this.prizes.get(userId);
    return row ? clone(row) : null;
  }

  async listPrizes() {
    await this.tick();
    return [...this.prizes.values()].map(clone);
  }

  async mergePrize(userId: string, patch: PrizePatch) {
    await this.tick();
    const current = this.prizes.get(userId) ?? { userId, received: false, receivedAt: '', note: '', updatedAt: '' };
    this.prizes.set(userId, { ...current, ...clone(patch) });
  }
}
