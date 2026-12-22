import { randomBytes } from 'node:crypto';
import { inject } from 'vitest';
import { createApp, type App } from '../src/app';
import { loadConfig, type Config } from '../src/config';
import { StaticLabCatalog, type LabCatalog, type LabEntry } from '../src/labs';
import { MemoryStore } from '../src/store/memory';
import { createTables, TableStore } from '../src/store/tables';
import type { Store } from '../src/store/types';
import { FakeVerifier } from './support/fake-verifier';

export const ADMIN_KEY = 'unit-test-admin-key-0001';
export const TOKEN_SECRET = 'unit-test-token-secret-0123456789abcdef-xyz';
export const PAGES_ORIGIN = 'https://pages.example.github.io';
export const LAB = '_example';

const labEntries: LabEntry[] = [
  {
    id: LAB,
    title: '예시 핸즈온 (샘플)',
    version: '1.0.0',
    outline: {
      sections: [
        {
          id: '1-1',
          title: '클릭과 입력 해보기',
          steps: [
            { id: '1-1-01', actions: 1 },
            { id: '1-1-02', actions: 2 },
            { id: '1-1-03', actions: 1 },
          ],
        },
        {
          id: '1-2',
          title: '파일과 폴더 올리기',
          steps: [
            { id: '1-2-01', actions: 2 },
            { id: '1-2-02', actions: 2 },
          ],
        },
      ],
    },
  },
  {
    id: 'solo',
    title: '한 섹션짜리 랩',
    version: '0.1.0',
    outline: { sections: [{ id: '1-1', title: '혼자', steps: [{ id: '1-1-01', actions: 2 }] }] },
  },
];

/** Same structure as labs/_example (what the real smoke test drives). */
export const catalog = new StaticLabCatalog(labEntries);

export const CH = 'ch-ok';
export const CH2 = 'ch-two';
export const CH_DRAFT = 'ch-draft';
export const CH_SOLO = 'ch-solo';

const challengeEntry = (id: string, title: string, order: number, points: number, steps: [string, number][], patch: Partial<LabEntry> = {}): LabEntry => ({
  id,
  title,
  version: '1.0.0',
  kind: 'challenge',
  status: 'published',
  outline: { sections: [{ id: '1-1', title: '챌린지', steps: steps.map(([stepId, actions]) => ({ id: stepId, actions })) }] },
  challenge: { subtitle: `${title} 부제`, summary: `${title} 요약`, order, points, estMinutes: 10, tags: ['copilot', '입문'] },
  ...patch,
});

/** Challenge fixtures: ch-ok mirrors tests/fixtures/labs-ext/ch-ok (5 actions, 50 points). */
export const challengeEntries: LabEntry[] = [
  challengeEntry(CH, '합성 챌린지', 1, 50, [['1-1-01', 1], ['1-1-02', 2], ['1-1-03', 1], ['1-1-04', 1]]),
  challengeEntry(CH2, '두 번째 챌린지', 2, 30, [['1-1-01', 2]]),
  challengeEntry(CH_DRAFT, '비공개 초안', 3, 10, [['1-1-01', 2]], { status: 'draft' }),
  challengeEntry(CH_SOLO, '한 번에 끝', 4, 5, [['1-1-01', 1]]),
];

/** Classes may only use kind 'lab'; this catalog adds the challenge fixtures next to the normal labs. */
export const accountsCatalog = new StaticLabCatalog([...labEntries, ...challengeEntries]);

export const CH_FLOW: [stepId: string, actionIndex: number][] = [
  ['1-1-01', 0],
  ['1-1-02', 0],
  ['1-1-02', 1],
  ['1-1-03', 0],
  ['1-1-04', 0],
];
export const CH2_FLOW: [string, number][] = [
  ['1-1-01', 0],
  ['1-1-01', 1],
];

export const FLOW: [sectionId: string, stepId: string, actionIndex: number][] = [
  ['1-1', '1-1-01', 0],
  ['1-1', '1-1-02', 0],
  ['1-1', '1-1-02', 1],
  ['1-1', '1-1-03', 0],
  ['1-2', '1-2-01', 0],
  ['1-2', '1-2-01', 1],
  ['1-2', '1-2-02', 0],
  ['1-2', '1-2-02', 1],
];

export type StoreKind = 'memory' | 'tables';
const azurite = inject('azuriteConnection');
export const storeKinds: StoreKind[] = azurite ? ['memory', 'tables'] : ['memory'];

export function makeStore(kind: StoreKind, jitterMs = 0): Store {
  if (kind === 'memory') return new MemoryStore({ jitterMs });
  if (!azurite) throw new Error('azurite is not running');
  const prefix = `t${randomBytes(6).toString('hex')}`;
  return new TableStore(createTables({ kind: 'connection', connectionString: azurite }, prefix));
}

export const baseEnv = (): Record<string, string> => ({
  LAB_ADMIN_KEY: ADMIN_KEY,
  TOKEN_SECRET,
  ALLOWED_ORIGIN: PAGES_ORIGIN,
  HL_STORE: 'memory',
  LAST_SEEN_MIN_INTERVAL_MS: '0',
});

export interface CallOptions {
  body?: unknown;
  token?: string | null;
  headers?: Record<string, string>;
  query?: Record<string, string>;
  ip?: string;
  origin?: string;
}

export interface Result {
  status: number;
  body: any;
  headers: Record<string, string>;
  text: string;
}

export interface HarnessOptions {
  kind?: StoreKind;
  store?: Store;
  env?: Record<string, string>;
  catalog?: LabCatalog;
  jitterMs?: number;
  /** Turns the accounts feature on (AUTH_MODE=dev + the in-test fake verifier, localhost origin) and swaps in accountsCatalog. */
  accounts?: boolean;
}

export const ACCOUNTS_ORIGIN = 'http://localhost:8080';
export const accountsEnv = (): Record<string, string> => ({ AUTH_MODE: 'dev', DEV_AUTH_PUBLIC_KEY: 'test-only-key', ALLOWED_ORIGIN: ACCOUNTS_ORIGIN });

export interface Harness {
  app: App;
  config: Config;
  store: Store;
  logs: string[];
  clock: { now: number; advance(ms: number): void };
  verifier: FakeVerifier;
  call(method: string, path: string, options?: CallOptions): Promise<Result>;
  adminToken(): Promise<string>;
  createClass(token: string, patch?: { title?: string; labId?: string; open?: boolean; gates?: Record<string, boolean> }): Promise<{ id: string; [k: string]: unknown }>;
  join(classId: string, nickname: string): Promise<{ token: string; participantId: string; result: Result }>;
  progress(token: string, step: [string, string, number], event?: string): Promise<Result>;
  /** User token for test user number n (see support/fake-verifier). */
  userToken(n: number, email?: string | null): string;
  /** One challenge event (default: an accepted action). */
  chProgress(token: string, challengeId: string, step: [stepId: string, actionIndex: number], event?: string): Promise<Result>;
  /** Sends every action of `flow` one at a time, advancing the fake clock by gapMs after each; resolves with all responses. */
  completeRun(token: string, challengeId: string, flow: [string, number][], gapMs?: number): Promise<Result[]>;
}

export function harness(options: HarnessOptions = {}): Harness {
  const config = loadConfig({ ...baseEnv(), ...(options.accounts ? accountsEnv() : {}), ...options.env });
  const store = options.store ?? makeStore(options.kind ?? 'memory', options.jitterMs ?? 0);
  const clock = {
    now: Date.parse('2026-11-23T05:00:00.000Z'),
    advance(ms: number) {
      this.now += ms;
    },
  };
  const logs: string[] = [];
  const verifier = new FakeVerifier();
  const app = createApp({
    config,
    store,
    catalog: options.catalog ?? (options.accounts ? accountsCatalog : catalog),
    userVerifier: options.accounts ? verifier : null,
    now: () => clock.now,
    log: (message, detail) => logs.push(detail === undefined ? message : `${message} ${String(detail)}`),
  });

  const call: Harness['call'] = async (method, path, o = {}) => {
    const headers: Record<string, string> = { ...o.headers };
    let body: string | null = null;
    if (o.body !== undefined) {
      body = typeof o.body === 'string' ? o.body : JSON.stringify(o.body);
      headers['content-type'] ??= 'application/json';
    }
    if (o.token) headers.authorization = `Bearer ${o.token}`;
    if (o.origin) headers.origin = o.origin;
    const response = await app.handle({ method, path, query: o.query ?? {}, headers, body, ip: o.ip ?? '203.0.113.7' });
    return { status: response.status, body: response.body ? JSON.parse(response.body) : null, headers: response.headers, text: response.body ?? '' };
  };

  const self: Harness = {
    app,
    config,
    store,
    logs,
    clock,
    verifier,
    call,
    userToken: (n, email) => verifier.mint(n, email === undefined ? {} : { email }),
    chProgress: (token, challengeId, [stepId, actionIndex], event = 'action') =>
      call('POST', `/api/challenges/${challengeId}/progress`, { token, body: { stepId, actionIndex, event } }),
    async completeRun(token, challengeId, flow, gapMs = 1000) {
      const results: Result[] = [];
      for (const step of flow) {
        results.push(await self.chProgress(token, challengeId, step));
        clock.advance(gapMs);
      }
      return results;
    },
    async adminToken() {
      const res = await call('POST', '/api/admin/login', { body: { key: ADMIN_KEY } });
      if (res.status !== 200) throw new Error(`admin login failed: ${res.status} ${res.text}`);
      return res.body.token as string;
    },
    async createClass(token, patch = {}) {
      const created = await call('POST', '/api/admin/classes', { token, body: { title: patch.title ?? '테스트 클래스', labId: patch.labId ?? LAB } });
      if (created.status !== 201) throw new Error(`create failed: ${created.status} ${created.text}`);
      const id = created.body.class.id as string;
      if (patch.open || patch.gates) {
        const updated = await call('PATCH', `/api/admin/classes/${id}`, { token, body: { ...(patch.open ? { enrollmentOpen: true } : {}), ...(patch.gates ? { gates: patch.gates } : {}) } });
        if (updated.status !== 200) throw new Error(`patch failed: ${updated.status} ${updated.text}`);
        return updated.body.class;
      }
      return created.body.class;
    },
    async join(classId, nickname) {
      const result = await call('POST', `/api/classes/${classId}/join`, { body: { nickname } });
      return { token: result.body?.token as string, participantId: result.body?.participant?.id as string, result };
    },
    progress(token, [sectionId, stepId, actionIndex], event = 'action') {
      return call('POST', '/api/me/progress', { token, body: { sectionId, stepId, actionIndex, event } });
    },
  };
  return self;
}
