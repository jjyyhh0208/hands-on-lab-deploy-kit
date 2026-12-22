import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import type { Config } from './config';
import type { OutlineSnapshot } from './store/types';

export interface ChallengeMeta {
  subtitle: string;
  summary: string;
  order: number;
  /** Challenges only: id of the hub/instructor category (manifest `category`). Unknown to this server version is fine — the screens show it under "기타". */
  category?: string;
  points: number;
  estMinutes: number;
  tags: string[];
  /** Game challenges only (manifest `game`): every round is judged by the server (api/src/game.ts) with the answer key in api/src/game-keys. */
  game?: boolean;
  /** Game challenges only (manifest `game.minSecondsPerRound`): raises the speed floor above the server-wide CHALLENGE_MIN_SECONDS_PER_ACTION. */
  minSecondsPerAction?: number;
  /** Game challenges only (manifest `game.maxSecondsPerRound`, 3–120): the time limit of one round, enforced by the server (api/src/game.ts). Absent = no time limit. */
  maxSecondsPerRound?: number;
  /** Game challenges only (manifest `game.lives`, 1–5): wrong answers a run survives plus one — the run ends at that many wrong answers (api/src/handlers/challenges.ts). Absent or 1 = the first wrong answer ends it. */
  lives?: number;
}

export interface LabEntry {
  id: string;
  title: string;
  version: string;
  outline: OutlineSnapshot;
  /** Manifest `kind`, defaulting to 'lab' (readers use `entry.kind ?? 'lab'`). */
  kind?: 'lab' | 'challenge';
  /** Manifest `status` (published | example | …); challenges are public when 'published' unless an admin override says otherwise. */
  status?: string;
  /** Set for kind 'challenge' only. */
  challenge?: ChallengeMeta;
}

export const isChallenge = (entry: LabEntry): entry is LabEntry & { challenge: ChallengeMeta } => entry.kind === 'challenge' && entry.challenge !== undefined;

export interface LabCatalog {
  find(labId: string): Promise<LabEntry | null>;
  count(): Promise<number>;
  list(): Promise<LabEntry[]>;
}

export const SAFE_ID = /^(?!__proto__$)[A-Za-z0-9_.-]{1,64}$/;

const isInt = (value: unknown, min: number, max: number): value is number => Number.isInteger(value) && (value as number) >= min && (value as number) <= max;
const CATEGORY_ID = /^[a-z0-9][a-z0-9-]{0,31}$/;

function parseChallengeMeta(lab: Record<string, unknown>, id: string, sectionCount: number, sectionMinutes: unknown, totalActions: number): ChallengeMeta {
  if (sectionCount !== 1) throw new Error(`manifest: 챌린지 ${id} 는 섹션이 1개여야 해요`);
  if (!isInt(lab.points, 1, 1000)) throw new Error(`manifest: 챌린지 ${id} 의 points 는 1~1000 정수여야 해요`);
  const estMinutes = lab.estMinutes ?? sectionMinutes;
  if (!isInt(estMinutes, 1, 600)) throw new Error(`manifest: 챌린지 ${id} 의 estMinutes 가 올바르지 않아요`);
  const order = lab.order === undefined ? 9999 : lab.order;
  if (!isInt(order, 0, 9999)) throw new Error(`manifest: 챌린지 ${id} 의 order 가 올바르지 않아요`);
  const tags = lab.tags === undefined ? [] : lab.tags;
  if (!Array.isArray(tags) || tags.length > 5 || tags.some((t) => typeof t !== 'string')) throw new Error(`manifest: 챌린지 ${id} 의 tags 가 올바르지 않아요`);
  // Only the shape is checked: the list of known categories lives in the front end (assets/js/shared/challenge-categories.js) and a newer manifest may already use one this server does not know.
  const category = lab.category;
  if (category !== undefined && !(typeof category === 'string' && CATEGORY_ID.test(category))) throw new Error(`manifest: 챌린지 ${id} 의 category 가 올바르지 않아요`);
  const game = lab.game as { rounds?: unknown; minSecondsPerRound?: unknown; maxSecondsPerRound?: unknown; lives?: unknown } | undefined;
  if (game !== undefined && (game === null || typeof game !== 'object' || game.rounds !== totalActions)) throw new Error(`manifest: 챌린지 ${id} 의 game.rounds 는 액션 수(${totalActions})와 같아야 해요`);
  const floor = game?.minSecondsPerRound;
  if (floor !== undefined && !(typeof floor === 'number' && Number.isFinite(floor) && floor >= 0 && floor <= 60)) throw new Error(`manifest: 챌린지 ${id} 의 game.minSecondsPerRound 가 올바르지 않아요`);
  const ceiling = game?.maxSecondsPerRound;
  if (ceiling !== undefined && !isInt(ceiling, 3, 120)) throw new Error(`manifest: 챌린지 ${id} 의 game.maxSecondsPerRound 는 3~120 정수여야 해요`);
  const lives = game?.lives;
  if (lives !== undefined && !isInt(lives, 1, 5)) throw new Error(`manifest: 챌린지 ${id} 의 game.lives 는 1~5 정수여야 해요`);
  return {
    subtitle: typeof lab.subtitle === 'string' ? lab.subtitle : '',
    summary: typeof lab.summary === 'string' ? lab.summary : '',
    order,
    ...(category !== undefined ? { category } : {}),
    points: lab.points,
    estMinutes,
    tags: tags as string[],
    ...(game ? { game: true } : {}),
    ...(typeof floor === 'number' ? { minSecondsPerAction: floor } : {}),
    ...(typeof ceiling === 'number' ? { maxSecondsPerRound: ceiling } : {}),
    ...(typeof lives === 'number' ? { lives } : {}),
  };
}

/** Validates the shape of labs/index.json (see docs/lab-contract.md) and reduces it to what the server needs. */
export function parseManifest(raw: unknown): LabEntry[] {
  const labs = (raw as { labs?: unknown } | null)?.labs;
  if (!Array.isArray(labs)) throw new Error('manifest: labs 배열이 없어요');
  const out: LabEntry[] = [];
  const seen = new Set<string>();

  for (const lab of labs as Record<string, unknown>[]) {
    const { id, title, version, sections } = lab;
    if (typeof id !== 'string' || !SAFE_ID.test(id) || seen.has(id)) throw new Error(`manifest: 잘못되었거나 중복된 lab id (${String(id)})`);
    if (typeof title !== 'string' || typeof version !== 'string' || !Array.isArray(sections) || sections.length === 0) {
      throw new Error(`manifest: ${id} 의 title/version/sections 가 올바르지 않아요`);
    }
    if (lab.kind !== undefined && lab.kind !== 'lab' && lab.kind !== 'challenge') throw new Error(`manifest: ${id} 의 kind 가 올바르지 않아요`);
    seen.add(id);

    const sectionIds = new Set<string>();
    const stepIds = new Set<string>();
    const outline: OutlineSnapshot = { sections: [] };
    for (const s of sections as Record<string, unknown>[]) {
      if (typeof s.id !== 'string' || !SAFE_ID.test(s.id) || sectionIds.has(s.id) || typeof s.title !== 'string' || !Array.isArray(s.steps)) {
        throw new Error(`manifest: ${id} 의 섹션 형식이 올바르지 않아요`);
      }
      sectionIds.add(s.id);
      const steps = (s.steps as Record<string, unknown>[]).map((step) => {
        const stepId = step.id;
        const actions = step.actions;
        if (typeof stepId !== 'string' || !SAFE_ID.test(stepId) || stepIds.has(stepId) || !Number.isInteger(actions) || (actions as number) < 1) {
          throw new Error(`manifest: ${id} 의 스텝 형식이 올바르지 않아요`);
        }
        stepIds.add(stepId);
        return { id: stepId, actions: actions as number };
      });
      if (steps.length === 0) throw new Error(`manifest: ${id}/${s.id} 에 스텝이 없어요`);
      outline.sections.push({ id: s.id, title: s.title, steps });
    }
    const kind = lab.kind === 'challenge' ? 'challenge' : 'lab';
    const entry: LabEntry = { id, title, version, outline, kind, status: typeof lab.status === 'string' ? lab.status : 'published' };
    if (kind === 'challenge') {
      const totalActions = outline.sections.reduce((n, s) => n + s.steps.reduce((m, step) => m + step.actions, 0), 0);
      entry.challenge = parseChallengeMeta(lab, id, sections.length, (sections[0] as Record<string, unknown>).estMinutes, totalActions);
    }
    out.push(entry);
  }
  return out;
}

export class StaticLabCatalog implements LabCatalog {
  private readonly byId: Map<string, LabEntry>;

  constructor(entries: LabEntry[]) {
    this.byId = new Map(entries.map((e) => [e.id, e]));
  }

  async find(labId: string) {
    return this.byId.get(labId) ?? null;
  }

  async count() {
    return this.byId.size;
  }

  async list() {
    return [...this.byId.values()];
  }
}

export const defaultManifestPath = () => resolve(__dirname, '../data/labs-index.json');

export async function loadManifestFile(path: string): Promise<LabEntry[]> {
  return parseManifest(JSON.parse(await readFile(path, 'utf8')));
}

export interface RemoteOptions {
  url: string;
  ttlMs?: number;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
  now?: () => number;
}

const MAX_MANIFEST_CHARS = 1_000_000;

/**
 * Bundled labs-index.json is the baseline (copied at build time). When LABS_MANIFEST_URL is set, the
 * Pages copy is fetched with a 5 minute cache and layered on top, so new labs can be used without redeploying.
 */
export class LayeredLabCatalog implements LabCatalog {
  private bundled: Promise<LabEntry[]> | null = null;
  private remote: { entries: LabEntry[]; fetchedAt: number } | null = null;
  private lastAttempt = Number.NEGATIVE_INFINITY;
  private readonly ttlMs: number;
  private readonly timeoutMs: number;
  private readonly fetchImpl: typeof fetch;
  private readonly now: () => number;

  constructor(
    private readonly bundledPath: string,
    private readonly remoteUrl: string | null,
    options: Partial<RemoteOptions> = {},
  ) {
    this.ttlMs = options.ttlMs ?? 5 * 60_000;
    this.timeoutMs = options.timeoutMs ?? 3000;
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.now = options.now ?? Date.now;
  }

  private async all(): Promise<Map<string, LabEntry>> {
    this.bundled ??= loadManifestFile(this.bundledPath).catch((error) => {
      this.bundled = null;
      throw error;
    });
    const merged = new Map<string, LabEntry>();
    let bundled: LabEntry[] = [];
    try {
      bundled = await this.bundled;
    } catch (error) {
      if (!this.remoteUrl) throw error;
    }
    for (const entry of bundled) merged.set(entry.id, entry);
    for (const entry of await this.remoteEntries()) merged.set(entry.id, entry);
    return merged;
  }

  private async remoteEntries(): Promise<LabEntry[]> {
    if (!this.remoteUrl) return [];
    const now = this.now();
    if (this.remote && now - this.remote.fetchedAt < this.ttlMs) return this.remote.entries;
    if (now - this.lastAttempt < 30_000) return this.remote?.entries ?? [];
    this.lastAttempt = now;
    try {
      const response = await this.fetchImpl(this.remoteUrl, { signal: AbortSignal.timeout(this.timeoutMs), headers: { Accept: 'application/json' } });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const text = await response.text();
      if (text.length > MAX_MANIFEST_CHARS) throw new Error('manifest too large');
      this.remote = { entries: parseManifest(JSON.parse(text)), fetchedAt: now };
    } catch {
      // Keep serving the last good copy (or the bundled one) when Pages is unreachable.
    }
    return this.remote?.entries ?? [];
  }

  async find(labId: string) {
    return (await this.all()).get(labId) ?? null;
  }

  async count() {
    return (await this.all()).size;
  }

  async list() {
    return [...(await this.all()).values()];
  }
}

export function createCatalog(config: Config): LabCatalog {
  return new LayeredLabCatalog(config.labsManifestPath ?? defaultManifestPath(), config.labsManifestUrl);
}
