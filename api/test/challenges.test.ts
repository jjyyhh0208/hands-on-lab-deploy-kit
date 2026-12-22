import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { challengeInfo, challengeItem } from '../src/challenges';
import { buildOutline } from '../src/domain';
import { defaultManifestPath, LayeredLabCatalog, loadManifestFile, parseManifest, StaticLabCatalog, type LabEntry } from '../src/labs';
import type { ProgressRecord, Store } from '../src/store/types';
import { accountsCatalog, CH, CH2, CH2_FLOW, CH_DRAFT, CH_FLOW, CH_SOLO, challengeEntries, harness, LAB, storeKinds, type Harness } from './helpers';
import { guid } from './support/fake-verifier';

const FIRST = { sectionId: '1-1', stepId: '1-1-01', actionIndex: 0 };
const NOT_STARTED = { status: 'not_started', doneActions: 0, percent: 0, completed: false, pointsAwarded: 0, runFinished: false };

const run = (userId: string, patch: Partial<ProgressRecord> = {}): ProgressRecord => ({
  userId,
  challengeId: CH,
  done: 5,
  misses: 1,
  hints: 0,
  version: '1.0.0',
  runStartedAt: '2026-11-23T04:59:00.000Z',
  firstStartedAt: '2026-11-23T04:59:00.000Z',
  lastEventAt: '2026-11-23T04:59:10.000Z',
  runResult: 'pending',
  ...patch,
});

describe('challenge manifest fields', () => {
  const fixture = resolve(__dirname, '../../tests/fixtures/labs-ext/index.json');

  it('reads kind, points, estMinutes, order, tags and summary from the labs-ext fixture manifest', async () => {
    const entries = await loadManifestFile(fixture);
    const ch = entries.find((e) => e.id === 'ch-ok')!;
    expect(ch).toMatchObject({
      kind: 'challenge',
      status: 'published',
      version: '1.0.0',
      challenge: { order: 1, category: 'copilot-cowork', points: 50, estMinutes: 10, tags: ['copilot', '입문'], summary: '버튼을 누르고, 문장을 입력하고, 긴 화면을 끝까지 내려 봐요.' },
    });
    expect(ch.challenge?.subtitle).toMatch(/합성 챌린지/);
    expect(buildOutline(ch.outline).flat).toHaveLength(5);

    const scroll = entries.find((e) => e.id === 'e2e-scroll')!;
    expect(scroll).toMatchObject({ kind: 'lab', status: 'example' });
    expect(scroll.challenge).toBeUndefined();
  });

  it('defaults kind to lab, fills challenge defaults and rejects broken challenge entries', () => {
    const base = { id: 'x', title: 'X', version: '1.0.0', sections: [{ id: '1-1', title: 'S', estMinutes: 12, steps: [{ id: '1-1-01', actions: 2 }] }] };
    expect(parseManifest({ labs: [base] })[0]).toMatchObject({ kind: 'lab', status: 'published' });
    expect(parseManifest({ labs: [base] })[0]?.challenge).toBeUndefined();

    const entry = parseManifest({ labs: [{ ...base, kind: 'challenge', points: 20 }] })[0]!;
    expect(entry.challenge).toEqual({ subtitle: '', summary: '', order: 9999, points: 20, estMinutes: 12, tags: [] });

    for (const bad of [
      { kind: 'challenge' },
      { kind: 'challenge', points: 0 },
      { kind: 'challenge', points: 1001 },
      { kind: 'challenge', points: 1.5 },
      { kind: 'challenge', points: 10, tags: 'a' },
      { kind: 'challenge', points: 10, order: -1 },
      { kind: 'quiz' },
      { kind: 'challenge', points: 10, sections: [...base.sections, { id: '1-2', title: 'T', steps: [{ id: '1-2-01', actions: 1 }] }] },
    ]) {
      expect(() => parseManifest({ labs: [{ ...base, ...bad }] }), JSON.stringify(bad)).toThrow();
    }
  });

  it('keeps a challenge category (shape-checked only, so a newer manifest still loads) and puts it on the hub list item', () => {
    const base = { id: 'x', title: 'X', version: '1.0.0', kind: 'challenge', points: 20, sections: [{ id: '1-1', title: 'S', estMinutes: 12, steps: [{ id: '1-1-01', actions: 2 }] }] };
    const withCategory = parseManifest({ labs: [{ ...base, category: 'quiz' }] })[0]!;
    expect(withCategory.challenge?.category).toBe('quiz');
    expect(challengeItem(challengeInfo(withCategory)!, null, null)).toMatchObject({ id: 'x', category: 'quiz', order: 9999 });

    // an id this server version does not know is passed through; the screens file it under "기타"
    expect(parseManifest({ labs: [{ ...base, category: 'a-new-category' }] })[0]!.challenge?.category).toBe('a-new-category');

    const without = parseManifest({ labs: [base] })[0]!;
    expect(without.challenge).not.toHaveProperty('category');
    expect(challengeItem(challengeInfo(without)!, null, null)).not.toHaveProperty('category');

    for (const bad of [3, '', 'Quiz', 'a b', '-x', 'x'.repeat(33), null, ['quiz']]) {
      expect(() => parseManifest({ labs: [{ ...base, category: bad }] }), JSON.stringify(bad)).toThrow(/category/);
    }
  });

  it('keeps the bundled manifest valid and lists entries through the catalog', async () => {
    const bundled = await loadManifestFile(defaultManifestPath());
    expect(bundled.length).toBeGreaterThan(0);
    for (const entry of bundled) expect(['lab', 'challenge']).toContain(entry.kind);
    // every challenge of the real labs/ has a category (npm run validate enforces the known ids)
    for (const entry of bundled.filter((e) => e.kind === 'challenge')) expect(entry.challenge?.category, entry.id).toMatch(/^[a-z0-9-]+$/);
    const catalog = new LayeredLabCatalog(defaultManifestPath(), null);
    expect((await catalog.list()).map((e) => e.id).sort()).toEqual(bundled.map((e) => e.id).sort());
    expect((await new StaticLabCatalog(parseManifest(JSON.parse(readFileSync(fixture, 'utf8')))).list()).length).toBe(2);
  });
});

describe('class creation', () => {
  it('rejects challenges with 400 (accounts on or off) and still accepts normal labs', async () => {
    for (const accounts of [false, true]) {
      const h = harness({ accounts, catalog: accountsCatalog });
      const admin = await h.adminToken();
      const res = await h.call('POST', '/api/admin/classes', { token: admin, body: { title: '챌린지 클래스', labId: CH } });
      expect(res.status).toBe(400);
      expect(res.body).toMatchObject({ code: 'bad_request', error: '챌린지는 클래스로 만들 수 없어요.' });
      expect((await h.call('GET', '/api/admin/classes', { token: admin })).body.classes).toEqual([]);
      expect((await h.call('POST', '/api/admin/classes', { token: admin, body: { title: '일반', labId: LAB } })).status).toBe(201);
    }
  });
});

describe.each(storeKinds)('challenges (%s)', (kind) => {
  const setup = (options: Parameters<typeof harness>[0] = {}) => harness({ kind, accounts: true, ...options });

  describe('catalog', () => {
    it('lists published challenges in hub order with the contract fields and a not-started state', async () => {
      const h = setup();
      const res = await h.call('GET', '/api/challenges', { token: h.userToken(1) });
      expect(res.status).toBe(200);
      expect(res.body.challenges.map((c: { id: string }) => c.id)).toEqual([CH, CH2, CH_SOLO]);
      expect(res.body.challenges[0]).toEqual({
        id: CH,
        title: '합성 챌린지',
        subtitle: '합성 챌린지 부제',
        summary: '합성 챌린지 요약',
        order: 1,
        points: 50,
        estMinutes: 10,
        tags: ['copilot', '입문'],
        totalActions: 5,
        state: NOT_STARTED,
      });
      expect(res.body.points).toEqual({ total: 0 });
      expect(res.body.serverTime).toBe('2026-11-23T05:00:00.000Z');
    });

    it('returns a snapshot with the next cursor for one challenge', async () => {
      const h = setup();
      const res = await h.call('GET', `/api/challenges/${CH}`, { token: h.userToken(1) });
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ challenge: { id: CH, totalActions: 5, state: NOT_STARTED }, cursor: FIRST, points: { total: 0 } });
      expect(await h.store.getProgress(guid(1), CH)).toBeNull();
    });

    it('answers 404 for unknown, hidden and non-challenge ids without telling them apart', async () => {
      const h = setup();
      const token = h.userToken(1);
      const answers = [];
      for (const id of ['nope', CH_DRAFT, LAB, 'solo', '..%2Fx', 'a%20b', 'x'.repeat(65)]) {
        for (const [method, suffix] of [['GET', ''], ['POST', '/progress'], ['POST', '/restart']] as const) {
          const res = await h.call(method, `/api/challenges/${id}${suffix}`, { token, body: method === 'POST' && suffix ? { stepId: '1-1-01', actionIndex: 0, event: 'action' } : undefined });
          expect(res.status, `${method} ${id}${suffix}`).toBe(404);
          answers.push(res.text);
        }
      }
      expect(new Set(answers).size).toBe(1);
    });

    it('lets an admin publish a draft or hide a challenge without touching earned points', async () => {
      const h = setup();
      const admin = await h.adminToken();
      const token = h.userToken(1);
      await h.completeRun(token, CH, CH_FLOW);

      expect((await h.call('PATCH', `/api/admin/challenges/${CH_DRAFT}`, { token: admin, body: { published: true } })).body).toEqual({
        challenge: { id: CH_DRAFT, title: '비공개 초안', points: 10, published: true },
      });
      const shown = await h.call('GET', '/api/challenges', { token });
      expect(shown.body.challenges.map((c: { id: string }) => c.id)).toEqual([CH, CH2, CH_DRAFT, CH_SOLO]);
      expect((await h.chProgress(token, CH_DRAFT, ['1-1-01', 0])).status).toBe(200);

      await h.call('PATCH', `/api/admin/challenges/${CH}`, { token: admin, body: { published: false } });
      const hidden = await h.call('GET', '/api/challenges', { token });
      expect(hidden.body.challenges.map((c: { id: string }) => c.id)).toEqual([CH2, CH_DRAFT, CH_SOLO]);
      expect(hidden.body.points.total).toBe(50);
      expect((await h.call('GET', `/api/challenges/${CH}`, { token })).status).toBe(404);
      expect((await h.call('GET', '/api/account', { token })).body.points).toEqual({ total: 50, challengesCompleted: 1 });

      await h.call('PATCH', `/api/admin/challenges/${CH_DRAFT}`, { token: admin, body: { published: false } });
      expect((await h.call('GET', `/api/challenges/${CH_DRAFT}`, { token })).status).toBe(404);
    });
  });

  describe('strict progress', () => {
    it('accepts only the next expected action; anything else is 409 cursor_mismatch with expected and a snapshot', async () => {
      const h = setup();
      const token = h.userToken(1);

      const skip = await h.chProgress(token, CH, ['1-1-02', 0]);
      expect(skip.status).toBe(409);
      expect(skip.body).toMatchObject({ code: 'cursor_mismatch', error: '진행 상태가 서버와 달라요.', expected: FIRST });
      expect(skip.body.snapshot).toMatchObject({ challenge: { id: CH, state: NOT_STARTED }, cursor: FIRST, points: { total: 0 } });
      for (const event of ['miss', 'hint']) expect((await h.chProgress(token, CH, ['1-1-02', 0], event)).status).toBe(409);

      const first = await h.chProgress(token, CH, ['1-1-01', 0]);
      expect(first.status).toBe(200);
      expect(first.body).toMatchObject({ cursor: { sectionId: '1-1', stepId: '1-1-02', actionIndex: 0 }, challenge: { state: { status: 'in_progress', doneActions: 1, percent: 20 } } });
      expect(first.body.completion).toBeUndefined();

      const again = await h.chProgress(token, CH, ['1-1-01', 0]);
      expect(again.status).toBe(409);
      expect(again.body.expected).toEqual({ sectionId: '1-1', stepId: '1-1-02', actionIndex: 0 });
      expect((await h.chProgress(token, CH, ['1-1-02', 1])).status).toBe(409);
      expect((await h.chProgress(token, CH, ['1-1-04', 0])).status).toBe(409);
      expect((await h.call('GET', `/api/challenges/${CH}`, { token })).body.challenge.state.doneActions).toBe(1);
    });

    it('counts misses and hints without advancing, and keeps users independent', async () => {
      const h = setup();
      const admin = await h.adminToken();
      const token = h.userToken(1);
      const miss = await h.chProgress(token, CH, ['1-1-01', 0], 'miss');
      expect(miss.status).toBe(200);
      expect(miss.body.cursor).toEqual(FIRST);
      await h.chProgress(token, CH, ['1-1-01', 0], 'miss');
      await h.chProgress(token, CH, ['1-1-01', 0], 'hint');
      await h.chProgress(token, CH, ['1-1-01', 0]);
      const detail = await h.call('GET', `/api/admin/users/${guid(1)}`, { token: admin });
      expect(detail.body.challenges.find((c: { id: string }) => c.id === CH)).toMatchObject({ misses: 2, hints: 1, state: { doneActions: 1 } });
      expect((await h.call('GET', `/api/challenges/${CH}`, { token: h.userToken(2) })).body.challenge.state).toEqual(NOT_STARTED);
    });

    it('validates the request body (sectionComplete does not exist for challenges)', async () => {
      const h = setup();
      const token = h.userToken(1);
      const base = { stepId: '1-1-01', actionIndex: 0, event: 'action' };
      const bad: unknown[] = [
        { ...base, event: 'sectionComplete' },
        { ...base, event: 'nope' },
        { stepId: '1-1-01', actionIndex: 0 },
        { event: 'action', actionIndex: 0 },
        { event: 'action', stepId: '1-1-01' },
        { ...base, actionIndex: -1 },
        { ...base, actionIndex: 0.5 },
        { ...base, actionIndex: '0' },
        { ...base, stepId: '../x' },
        { ...base, stepId: 7 },
        { ...base, sectionId: '9-9' },
        { ...base, sectionId: 11 },
        {},
      ];
      for (const body of bad) {
        const res = await h.call('POST', `/api/challenges/${CH}/progress`, { token, body });
        expect(res.status, JSON.stringify(body)).toBe(400);
        expect(res.body.code).toBe('bad_request');
      }
      expect((await h.call('POST', `/api/challenges/${CH}/progress`, { token, body: '[1]' })).status).toBe(400);
      const ok = await h.call('POST', `/api/challenges/${CH}/progress`, { token, body: { ...base, sectionId: '1-1' } });
      expect(ok.status).toBe(200);
    });
  });

  describe('completion and points', () => {
    it('awards the challenge points once on the last action and reports completion', async () => {
      const h = setup();
      const token = h.userToken(1);
      const results = await h.completeRun(token, CH, CH_FLOW);

      expect(results.map((r) => r.status)).toEqual([200, 200, 200, 200, 200]);
      expect(results.slice(0, 4).map((r) => r.body.challenge.state.percent)).toEqual([20, 40, 60, 80]);
      for (const r of results.slice(0, 4)) expect(r.body.completion).toBeUndefined();

      const last = results[4]!.body;
      expect(last.completion).toEqual({ completed: true, firstTime: true, awarded: true, pointsAwarded: 50, totalPoints: 50 });
      expect(last.cursor).toBeNull();
      expect(last.points).toEqual({ total: 50 });
      expect(last.challenge.state).toEqual({
        status: 'completed',
        doneActions: 5,
        percent: 100,
        completed: true,
        completedAt: '2026-11-23T05:00:04.000Z',
        pointsAwarded: 50,
        runFinished: true,
      });
      expect(await h.store.listLedger(guid(1))).toEqual([
        { userId: guid(1), challengeId: CH, points: 50, awardedAt: '2026-11-23T05:00:04.000Z', durationSec: 4, labVersion: '1.0.0' },
      ]);
      expect((await h.call('GET', '/api/account', { token })).body.points).toEqual({ total: 50, challengesCompleted: 1 });
      expect((await h.store.getProgress(guid(1), CH))?.value).toMatchObject({ done: 5, runResult: 'awarded', firstStartedAt: '2026-11-23T05:00:00.000Z' });

      const hub = await h.call('GET', '/api/challenges', { token });
      expect(hub.body.challenges[0].state).toMatchObject({ status: 'completed', completed: true, pointsAwarded: 50, doneActions: 5, runFinished: true });
    });

    it('sums points over challenges and keeps the points granted at completion time', async () => {
      const h = setup();
      const token = h.userToken(1);
      await h.completeRun(token, CH, CH_FLOW);
      const second = await h.completeRun(token, CH2, CH2_FLOW);
      expect(second[1]?.body.completion).toEqual({ completed: true, firstTime: true, awarded: true, pointsAwarded: 30, totalPoints: 80 });
      expect((await h.call('GET', '/api/account', { token })).body.points).toEqual({ total: 80, challengesCompleted: 2 });

      const raised = new StaticLabCatalog(challengeEntries.map((e) => (e.id === CH ? { ...e, challenge: { ...e.challenge!, points: 70 } } : e)));
      const h2 = harness({ store: h.store, accounts: true, catalog: raised });
      const item = (await h2.call('GET', `/api/challenges/${CH}`, { token })).body;
      expect(item.challenge.points).toBe(70);
      expect(item.challenge.state.pointsAwarded).toBe(50);
      expect(item.points.total).toBe(80);
    });

    it('answers a resent last action with 409 and expected null, and the snapshot already shows the completion', async () => {
      const h = setup();
      const token = h.userToken(1);
      await h.completeRun(token, CH, CH_FLOW);
      const resent = await h.chProgress(token, CH, CH_FLOW[4]!);
      expect(resent.status).toBe(409);
      expect(resent.body.expected).toBeNull();
      expect(resent.body.snapshot).toMatchObject({ cursor: null, challenge: { state: { completed: true, pointsAwarded: 50, runFinished: true } } });
      expect((await h.chProgress(token, CH, CH_FLOW[0]!, 'miss')).status).toBe(409);
      expect(await h.store.listLedger(guid(1))).toHaveLength(1);
    });

    it('lets users redo a completed challenge after restart: completed and points stay, no second grant', async () => {
      const h = setup();
      const token = h.userToken(1);
      await h.completeRun(token, CH, CH_FLOW);
      const [ledger] = await h.store.listLedger(guid(1));

      const restart = await h.call('POST', `/api/challenges/${CH}/restart`, { token });
      expect(restart.status).toBe(200);
      expect(restart.body.cursor).toEqual(FIRST);
      expect(restart.body.points).toEqual({ total: 50 });
      expect(restart.body.challenge.state).toEqual({
        status: 'completed',
        doneActions: 0,
        percent: 0,
        completed: true,
        completedAt: ledger!.awardedAt,
        pointsAwarded: 50,
        runFinished: false,
      });
      expect((await h.call('POST', `/api/challenges/${CH}/restart`, { token })).body).toMatchObject({ challenge: { state: { doneActions: 0, completed: true } } });

      // Redoing is never "too fast": the speed floor only guards the first grant.
      const redo = await h.completeRun(token, CH, CH_FLOW, 0);
      expect(redo[4]?.body.completion).toEqual({ completed: true, firstTime: false, awarded: false, pointsAwarded: 0, totalPoints: 50, reason: 'already_completed' });
      expect(redo[4]?.body.challenge.state).toMatchObject({ status: 'completed', doneActions: 5, runFinished: true, pointsAwarded: 50 });
      expect(await h.store.listLedger(guid(1))).toEqual([ledger]);
    });

    it('restart resets the run of a started challenge and creates nothing for an untouched one', async () => {
      const h = setup();
      const admin = await h.adminToken();
      const token = h.userToken(1);
      const untouched = await h.call('POST', `/api/challenges/${CH}/restart`, { token });
      expect(untouched.status).toBe(200);
      expect(untouched.body.challenge.state).toEqual(NOT_STARTED);
      expect(await h.store.getProgress(guid(1), CH)).toBeNull();

      await h.chProgress(token, CH, CH_FLOW[0]!);
      await h.chProgress(token, CH, CH_FLOW[1]!);
      await h.chProgress(token, CH, CH_FLOW[2]!, 'miss');
      const restart = await h.call('POST', `/api/challenges/${CH}/restart`, { token });
      expect(restart.body.challenge.state).toEqual(NOT_STARTED);
      expect(restart.body.cursor).toEqual(FIRST);
      const detail = await h.call('GET', `/api/admin/users/${guid(1)}`, { token: admin });
      expect(detail.body.challenges[0]).toMatchObject({ id: CH, misses: 0, hints: 0, startedAt: '2026-11-23T05:00:00.000Z' });
      expect((await h.store.getProgress(guid(1), CH))?.value).toMatchObject({ done: 0, runStartedAt: '', runResult: '' });
    });
  });

  describe('speed floor (too_fast)', () => {
    it('refuses points when the run is faster than 0.8 s × (actions − 1), records nothing and allows a redo', async () => {
      const h = setup();
      const token = h.userToken(1);
      const fast = await h.completeRun(token, CH, CH_FLOW, 500);
      expect(fast[4]?.body.completion).toEqual({ completed: true, firstTime: false, awarded: false, pointsAwarded: 0, totalPoints: 0, reason: 'too_fast' });
      expect(fast[4]?.body.challenge.state).toEqual({ status: 'in_progress', doneActions: 5, percent: 100, completed: false, pointsAwarded: 0, runFinished: true });
      expect(await h.store.listLedger(guid(1))).toEqual([]);
      expect((await h.call('GET', `/api/challenges/${CH}`, { token })).body).toMatchObject({ cursor: null, challenge: { state: { status: 'in_progress', runFinished: true, completed: false } } });
      expect((await h.chProgress(token, CH, CH_FLOW[4]!)).status).toBe(409);

      expect((await h.call('POST', `/api/challenges/${CH}/restart`, { token })).body.challenge.state).toEqual(NOT_STARTED);
      const slow = await h.completeRun(token, CH, CH_FLOW, 1000);
      expect(slow[4]?.body.completion).toEqual({ completed: true, firstTime: true, awarded: true, pointsAwarded: 50, totalPoints: 50 });
      expect(await h.store.listLedger(guid(1))).toHaveLength(1);
    });

    it('uses an inclusive boundary at exactly 0.8 s per gap and measures from the first accepted action', async () => {
      const h = setup();
      const at = (gap: number, n: number) => h.completeRun(h.userToken(n), CH, CH_FLOW, gap).then((r) => r[4]!.body.completion);
      expect(await at(799, 1)).toMatchObject({ awarded: false, reason: 'too_fast' });
      expect(await at(800, 2)).toMatchObject({ awarded: true, pointsAwarded: 50 });

      const waiter = h.userToken(3);
      await h.chProgress(waiter, CH, CH_FLOW[0]!, 'miss');
      h.clock.advance(3_600_000);
      const quick = await h.completeRun(waiter, CH, CH_FLOW, 500);
      expect(quick[4]?.body.completion).toMatchObject({ awarded: false, reason: 'too_fast' });
    });

    it('has no floor for a single-action challenge or when CHALLENGE_MIN_SECONDS_PER_ACTION is 0', async () => {
      const h = setup();
      const solo = await h.completeRun(h.userToken(1), CH_SOLO, [['1-1-01', 0]], 0);
      expect(solo[0]?.body.completion).toEqual({ completed: true, firstTime: true, awarded: true, pointsAwarded: 5, totalPoints: 5 });

      const off = setup({ env: { CHALLENGE_MIN_SECONDS_PER_ACTION: '0' } });
      const instant = await off.completeRun(off.userToken(1), CH, CH_FLOW, 0);
      expect(instant[4]?.body.completion).toMatchObject({ awarded: true });

      const strict = setup({ env: { CHALLENGE_MIN_SECONDS_PER_ACTION: '2' } });
      const slowish = await strict.completeRun(strict.userToken(1), CH, CH_FLOW, 1500);
      expect(slowish[4]?.body.completion).toMatchObject({ awarded: false, reason: 'too_fast' });
    });
  });

  describe('lab version changes', () => {
    const v2 = (): LabEntry[] =>
      challengeEntries.map((e) =>
        e.id === CH
          ? { ...e, version: '2.0.0', outline: { sections: [{ id: '1-1', title: '챌린지', steps: [{ id: '1-1-01', actions: 2 }, { id: '1-1-02', actions: 1 }] }] } }
          : e,
      );

    const upgraded = (h: Harness) => {
      const next = harness({ store: h.store, accounts: true, catalog: new StaticLabCatalog(v2()) });
      next.clock.now = h.clock.now;
      return next;
    };

    it('drops only the run in progress and starts the new structure from zero on the next write', async () => {
      const h = setup();
      const token = h.userToken(1);
      await h.chProgress(token, CH, CH_FLOW[0]!);
      await h.chProgress(token, CH, CH_FLOW[1]!);
      await h.chProgress(token, CH, CH_FLOW[2]!, 'miss');

      const h2 = upgraded(h);
      const view = await h2.call('GET', `/api/challenges/${CH}`, { token });
      expect(view.body).toMatchObject({ cursor: FIRST, challenge: { totalActions: 3, state: NOT_STARTED } });
      expect((await h.store.getProgress(guid(1), CH))?.value).toMatchObject({ version: '1.0.0', done: 2, misses: 1 });

      const miss = await h2.chProgress(token, CH, ['1-1-01', 0], 'miss');
      expect(miss.status).toBe(200);
      expect((await h2.chProgress(token, CH, ['1-1-02', 0])).status).toBe(409);
      const first = await h2.chProgress(token, CH, ['1-1-01', 0]);
      expect(first.body.challenge.state).toMatchObject({ doneActions: 1, percent: 33 });
      expect((await h.store.getProgress(guid(1), CH))?.value).toMatchObject({ version: '2.0.0', done: 1, misses: 1, hints: 0 });
    });

    it('keeps completion and points of a finished run across a version change', async () => {
      const h = setup();
      const token = h.userToken(1);
      await h.completeRun(token, CH, CH_FLOW);
      await h.call('POST', `/api/challenges/${CH}/restart`, { token });
      await h.chProgress(token, CH, CH_FLOW[0]!);

      const h2 = upgraded(h);
      const view = (await h2.call('GET', `/api/challenges/${CH}`, { token })).body;
      expect(view.challenge.state).toMatchObject({ status: 'completed', completed: true, pointsAwarded: 50, doneActions: 0 });
      expect(view.points.total).toBe(50);

      const redo = await h2.completeRun(token, CH, [['1-1-01', 0], ['1-1-01', 1], ['1-1-02', 0]], 0);
      expect(redo[2]?.body.completion).toMatchObject({ awarded: false, reason: 'already_completed', totalPoints: 50 });
      expect((await h.store.listLedger(guid(1)))[0]).toMatchObject({ points: 50, labVersion: '1.0.0' });
    });
  });

  describe('exactly-once grants', () => {
    it('grants one ledger row when the last action arrives many times at once', async () => {
      const h = setup({ jitterMs: 3 });
      for (let n = 1; n <= 5; n++) {
        const token = h.userToken(n);
        await h.completeRun(token, CH, CH_FLOW.slice(0, 4));
        const results = await Promise.all(Array.from({ length: 4 }, () => h.chProgress(token, CH, CH_FLOW[4]!)));

        const ok = results.filter((r) => r.status === 200);
        expect(ok, `user ${n}`).toHaveLength(1);
        expect(ok[0]?.body.completion).toEqual({ completed: true, firstTime: true, awarded: true, pointsAwarded: 50, totalPoints: 50 });
        for (const lost of results.filter((r) => r.status !== 200)) {
          expect(lost.status).toBe(409);
          expect(lost.body).toMatchObject({ code: 'cursor_mismatch', expected: null, snapshot: { challenge: { state: { completed: true, pointsAwarded: 50 } } } });
        }
        expect(await h.store.listLedger(guid(n))).toHaveLength(1);
        expect((await h.call('GET', '/api/account', { token })).body.points).toEqual({ total: 50, challengesCompleted: 1 });
      }
    });

    it('grants nothing twice when a redo finishes in parallel with a stale request', async () => {
      const h = setup({ jitterMs: 3 });
      const token = h.userToken(1);
      await h.completeRun(token, CH, CH_FLOW);
      await h.call('POST', `/api/challenges/${CH}/restart`, { token });
      await h.completeRun(token, CH, CH_FLOW.slice(0, 4), 0);
      const results = await Promise.all(Array.from({ length: 3 }, () => h.chProgress(token, CH, CH_FLOW[4]!)));
      expect(results.filter((r) => r.status === 200).map((r) => r.body.completion)).toEqual([
        { completed: true, firstTime: false, awarded: false, pointsAwarded: 0, totalPoints: 50, reason: 'already_completed' },
      ]);
      expect(await h.store.listLedger(guid(1))).toHaveLength(1);
    });

    it('pays every user who finishes the same challenge at the same moment', async () => {
      const h = setup({ jitterMs: 3 });
      const users = [1, 2, 3, 4];
      const all = await Promise.all(users.map((n) => h.completeRun(h.userToken(n), CH, CH_FLOW)));
      for (const results of all) expect(results[4]?.body.completion).toMatchObject({ awarded: true, totalPoints: 50 });
      expect(await h.store.listAllLedger()).toHaveLength(4);
    });
  });

  describe('crash recovery (runResult pending)', () => {
    const seed = async (h: Harness, n: number, patch: Partial<ProgressRecord> = {}) => {
      await h.call('GET', '/api/account', { token: h.userToken(n) });
      expect(await h.store.insertProgress(run(guid(n), patch))).toBe(true);
    };
    const expectGranted = async (h: Harness, n: number) => {
      expect(await h.store.listLedger(guid(n))).toEqual([
        { userId: guid(n), challengeId: CH, points: 50, awardedAt: '2026-11-23T04:59:10.000Z', durationSec: 10, labVersion: '1.0.0' },
      ]);
    };

    it('GET finishes a grant that was interrupted after the run was written, exactly once', async () => {
      const h = setup();
      await seed(h, 1);
      const token = h.userToken(1);
      const res = await h.call('GET', `/api/challenges/${CH}`, { token });
      expect(res.body).toMatchObject({ cursor: null, points: { total: 50 }, challenge: { state: { status: 'completed', completed: true, completedAt: '2026-11-23T04:59:10.000Z', pointsAwarded: 50, doneActions: 5, runFinished: true } } });
      await expectGranted(h, 1);
      expect((await h.store.getProgress(guid(1), CH))?.value.runResult).toBe('awarded');
      await h.call('GET', `/api/challenges/${CH}`, { token });
      await h.call('GET', '/api/challenges', { token });
      await expectGranted(h, 1);
    });

    it('the list, progress and restart calls settle it too', async () => {
      const h = setup();
      await seed(h, 1);
      await seed(h, 2);
      await seed(h, 3);

      const list = await h.call('GET', '/api/challenges', { token: h.userToken(1) });
      expect(list.body.challenges[0].state).toMatchObject({ completed: true, pointsAwarded: 50 });
      expect(list.body.points.total).toBe(50);

      const resent = await h.chProgress(h.userToken(2), CH, CH_FLOW[4]!);
      expect(resent.status).toBe(409);
      expect(resent.body).toMatchObject({ expected: null, snapshot: { challenge: { state: { completed: true, pointsAwarded: 50 } } } });

      const restart = await h.call('POST', `/api/challenges/${CH}/restart`, { token: h.userToken(3) });
      expect(restart.body.challenge.state).toMatchObject({ status: 'completed', doneActions: 0, pointsAwarded: 50, runFinished: false });
      expect((await h.store.getProgress(guid(3), CH))?.value).toMatchObject({ done: 0, runResult: '' });
      for (const n of [1, 2, 3]) await expectGranted(h, n);
    });

    it('recovers a crash between the ledger insert and the result update without a second grant', async () => {
      const h = setup();
      await seed(h, 1);
      await h.store.insertLedger({ userId: guid(1), challengeId: CH, points: 50, awardedAt: '2026-11-23T04:59:10.000Z', durationSec: 10, labVersion: '1.0.0' });
      await h.call('GET', `/api/challenges/${CH}`, { token: h.userToken(1) });
      await expectGranted(h, 1);
      expect((await h.store.getProgress(guid(1), CH))?.value.runResult).toBe('awarded');
    });

    it('survives a server error right after the last action was recorded', async () => {
      const base = setup();
      let failOnce = true;
      const flaky = new Proxy(base.store, {
        get(target, prop) {
          if (prop === 'insertLedger') {
            return async (...args: Parameters<Store['insertLedger']>) => {
              if (failOnce) {
                failOnce = false;
                throw new Error('simulated crash');
              }
              return target.insertLedger(...args);
            };
          }
          const value = Reflect.get(target, prop, target);
          return typeof value === 'function' ? value.bind(target) : value;
        },
      }) as Store;
      const h = harness({ store: flaky, accounts: true });
      const token = h.userToken(1);
      await h.completeRun(token, CH, CH_FLOW.slice(0, 4));
      const crashed = await h.chProgress(token, CH, CH_FLOW[4]!);
      expect(crashed.status).toBe(500);
      expect(await base.store.listLedger(guid(1))).toEqual([]);
      expect((await base.store.getProgress(guid(1), CH))?.value).toMatchObject({ done: 5, runResult: 'pending' });

      const recovered = await h.call('GET', `/api/challenges/${CH}`, { token });
      expect(recovered.body.challenge.state).toMatchObject({ status: 'completed', pointsAwarded: 50 });
      expect(await base.store.listLedger(guid(1))).toHaveLength(1);
      expect((await h.call('GET', '/api/account', { token })).body.points).toEqual({ total: 50, challengesCompleted: 1 });
    });

    it('does not pay out a run that belongs to another lab version, and never blocks the user', async () => {
      const h = setup();
      for (const n of [1, 2, 3]) await seed(h, n, { version: '0.9.0' });
      const view = await h.call('GET', `/api/challenges/${CH}`, { token: h.userToken(1) });
      expect(view.body.challenge.state).toEqual(NOT_STARTED);
      expect(await h.store.listLedger(guid(1))).toEqual([]);

      const first = await h.chProgress(h.userToken(2), CH, CH_FLOW[0]!);
      expect(first.status).toBe(200);
      expect(first.body.challenge.state).toMatchObject({ doneActions: 1 });
      expect((await h.store.getProgress(guid(2), CH))?.value).toMatchObject({ version: '1.0.0', done: 1, runResult: '' });

      const restart = await h.call('POST', `/api/challenges/${CH}/restart`, { token: h.userToken(3) });
      expect(restart.status).toBe(200);
      expect(restart.body.challenge.state).toEqual(NOT_STARTED);
      expect((await h.store.getProgress(guid(3), CH))?.value).toMatchObject({ version: '1.0.0', done: 0, runResult: '' });
      for (const n of [1, 2, 3]) expect(await h.store.listLedger(guid(n))).toEqual([]);
    });
  });
});
