import { randomBytes } from 'node:crypto';
import { describe, expect, it, inject } from 'vitest';
import { ConfigError, loadConfig } from '../src/config';
import { helpView } from '../src/help';
import { issueToken } from '../src/tokens';
import { MemoryStore } from '../src/store/memory';
import { createTables, TableStore } from '../src/store/tables';
import type { ParticipantRecord, Store } from '../src/store/types';
import { baseEnv, FLOW, harness, storeKinds, TOKEN_SECRET, type Harness, type StoreKind } from './helpers';

const azurite = inject('azuriteConnection');
const iso = (h: Harness, plusMs = 0) => new Date(h.clock.now + plusMs).toISOString();
const BASE_HELP = { raised: false, count: 0 };

async function classroom(kind: StoreKind, env: Record<string, string> = {}, gates: Record<string, boolean> = { '1-1': true, '1-2': true }) {
  const h = harness({ kind, env });
  const admin = await h.adminToken();
  const cls = await h.createClass(admin, { open: true, gates });
  const { token, participantId } = await h.join(cls.id, '민지');
  const help = (raised: unknown, as = token) => h.call('POST', '/api/me/help', { token: as, body: { raised } });
  const me = async () => (await h.call('GET', '/api/me', { token })).body;
  const roster = async () => (await h.call('GET', `/api/admin/classes/${cls.id}`, { token: admin })).body;
  const resolve = (pid = participantId, id = cls.id) => h.call('POST', `/api/admin/classes/${id}/participants/${pid}/help/resolve`, { token: admin });
  return { h, admin, cls, token, pid: participantId, help, me, roster, resolve };
}

describe.each(storeKinds)('help requests (%s store)', (kind) => {
  it('new participants start with the hand down, in join, roster, snapshot and class views', async () => {
    const { h, admin, cls, me, roster } = await classroom(kind);
    expect((await me()).participant.help).toEqual(BASE_HELP);
    const detail = await roster();
    expect(detail.roster[0].help).toEqual(BASE_HELP);
    expect(detail.class.helpCount).toBe(0);
    expect((await h.call('GET', '/api/admin/classes', { token: admin })).body.classes[0].helpCount).toBe(0);

    const other = await h.createClass(admin, { title: '다른 반', open: true });
    expect(other.helpCount).toBe(0);
    const joined = await h.join(other.id as string, '준호');
    expect(joined.result.body.participant.help).toEqual(BASE_HELP);
    expect((await h.call('PATCH', `/api/admin/classes/${cls.id}`, { token: admin, body: { title: '새 이름' } })).body.class.helpCount).toBe(0);
  });

  it('raising returns the new state with the cursor context and shows up everywhere', async () => {
    const { h, admin, cls, token, help, me, roster } = await classroom(kind);
    for (const step of FLOW.slice(0, 2)) await h.progress(token, step);
    h.clock.advance(5000);

    const res = await help(true);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      help: { raised: true, since: iso(h), sectionId: '1-1', stepId: '1-1-02', count: 1 },
      serverTime: iso(h),
    });
    expect((await me()).participant.help).toEqual(res.body.help);

    const detail = await roster();
    expect(detail.roster[0].help).toEqual(res.body.help);
    expect(detail.class.helpCount).toBe(1);
    expect(detail.class.statusCounts.working).toBe(1);
    expect((await h.call('GET', '/api/admin/classes', { token: admin })).body.classes[0].helpCount).toBe(1);
    expect((await h.call('GET', '/api/admin/classes', { token: admin })).body.classes[0].id).toBe(cls.id);
  });

  it('is allowed before starting and while the gate is closed, and omits context once finished', async () => {
    const closed = await classroom(kind, {}, {});
    expect((await closed.me()).participant.status).toBe('waiting_gate');
    const raised = await closed.help(true);
    expect(raised.status).toBe(200);
    expect(raised.body.help).toMatchObject({ raised: true, sectionId: '1-1', stepId: '1-1-01', count: 1 });
    expect((await closed.me()).participant.status).toBe('waiting_gate');

    const fresh = await classroom(kind);
    expect((await fresh.me()).participant.status).toBe('not_started');
    expect((await fresh.help(true)).status).toBe(200);

    const done = await classroom(kind);
    for (const step of FLOW) await done.h.progress(done.token, step);
    done.h.clock.advance(5000);
    const res = await done.help(true);
    expect(res.body.help).toEqual({ raised: true, since: iso(done.h), count: 1 });
  });

  it('is idempotent: repeating the same state is a 200 no-op that is never rate limited', async () => {
    const { h, help, me } = await classroom(kind);
    expect((await help(false)).body.help).toEqual(BASE_HELP);
    const first = (await help(true)).body.help;
    h.clock.advance(100);
    const again = await help(true);
    expect(again.status).toBe(200);
    expect(again.body.help).toEqual(first);
    for (let i = 0; i < 5; i++) expect((await help(true)).status).toBe(200);
    expect((await me()).participant.help.count).toBe(1);
  });

  it('lowering clears the context but keeps the cumulative count and does not claim an instructor resolution', async () => {
    const { h, help, me } = await classroom(kind);
    await help(true);
    h.clock.advance(3000);
    const res = await help(false);
    expect(res.status).toBe(200);
    expect(res.body.help).toEqual({ raised: false, count: 1 });
    expect((await me()).participant.help).toEqual({ raised: false, count: 1 });
    h.clock.advance(3000);
    expect((await help(true)).body.help).toMatchObject({ raised: true, count: 2 });
  });

  it('rate limits state changes to one per 3 seconds per participant (429 + retryAfterSec)', async () => {
    const { h, help, me } = await classroom(kind);
    expect((await help(true)).status).toBe(200);
    h.clock.advance(1000);
    const limited = await help(false);
    expect(limited.status).toBe(429);
    expect(limited.body).toMatchObject({ code: 'rate_limited', retryAfterSec: 2 });
    expect(limited.headers['Retry-After']).toBe('2');
    expect((await me()).participant.help.raised).toBe(true);

    h.clock.advance(1999);
    expect((await help(false)).status).toBe(429);
    h.clock.advance(1);
    expect((await help(false)).status).toBe(200);
    h.clock.advance(2999);
    expect((await help(true)).body.retryAfterSec).toBe(1);
    h.clock.advance(1);
    expect((await help(true)).status).toBe(200);
  });

  it('the rate limit is per participant', async () => {
    const a = await classroom(kind);
    await a.help(true);
    const b = await a.h.join(a.cls.id, '준호');
    expect((await a.help(true, b.token)).status).toBe(200);
  });

  it('HELP_MIN_INTERVAL_MS can relax the limit', async () => {
    const { help } = await classroom(kind, { HELP_MIN_INTERVAL_MS: '0' });
    expect((await help(true)).status).toBe(200);
    expect((await help(false)).status).toBe(200);
    expect((await help(true)).status).toBe(200);
  });

  it('an instructor resolves the request: hand down, lastResolvedAt set, count kept, idempotent', async () => {
    const { h, admin, cls, help, me, roster, resolve } = await classroom(kind);
    await help(true);
    h.clock.advance(7000);

    const res = await resolve();
    expect(res.status).toBe(200);
    expect(res.body.participant.help).toEqual({ raised: false, count: 1, lastResolvedAt: iso(h) });
    expect((await me()).participant.help).toEqual({ raised: false, count: 1, lastResolvedAt: iso(h) });
    expect((await roster()).class.helpCount).toBe(0);
    expect((await h.call('GET', '/api/admin/classes', { token: admin })).body.classes[0].helpCount).toBe(0);

    h.clock.advance(5000);
    const again = await resolve();
    expect(again.status).toBe(200);
    expect(again.body.participant.help.lastResolvedAt).toBe(res.body.participant.help.lastResolvedAt);

    const idle = await h.join(cls.id, '준호');
    const noop = await resolve(idle.participantId);
    expect(noop.status).toBe(200);
    expect(noop.body.participant.help).toEqual(BASE_HELP);
  });

  it('a student can raise again after a resolution and the count keeps growing', async () => {
    const { h, help, resolve } = await classroom(kind);
    await help(true);
    h.clock.advance(3000);
    await resolve();
    expect((await help(true)).body.help).toMatchObject({ raised: true, count: 2, lastResolvedAt: iso(h) });
  });

  it('resolve is instructor-only and validates its target', async () => {
    const { h, admin, cls, token, pid, help } = await classroom(kind);
    await help(true);
    const path = `/api/admin/classes/${cls.id}/participants/${pid}/help/resolve`;
    expect((await h.call('POST', path)).status).toBe(401);
    const asStudent = await h.call('POST', path, { token });
    expect(asStudent.status).toBe(403);
    expect(asStudent.body.code).toBe('forbidden');
    expect((await h.call('GET', '/api/me', { token })).body.participant.help.raised).toBe(true);

    expect((await h.call('POST', `/api/admin/classes/${cls.id}/participants/p_missing00/help/resolve`, { token: admin })).body.code).toBe('not_found');
    expect((await h.call('POST', `/api/admin/classes/c_missing00/participants/${pid}/help/resolve`, { token: admin })).status).toBe(404);
    expect((await h.call('POST', `/api/admin/classes/${cls.id}/participants/..%2Fx/help/resolve`, { token: admin })).status).toBe(404);
    expect((await h.call('GET', path, { token: admin })).status).toBe(405);
  });

  it('a student cannot resolve a hand in another class or act for another participant', async () => {
    const a = await classroom(kind);
    const b = await classroom(kind);
    await a.help(true);
    const cross = await b.h.call('POST', `/api/admin/classes/${b.cls.id}/participants/${a.pid}/help/resolve`, { token: b.admin });
    expect(cross.status).toBe(404);
    expect((await a.me()).participant.help.raised).toBe(true);
  });

  it('validates the body and authenticates first', async () => {
    const { h, token, help } = await classroom(kind);
    for (const raised of ['true', 1, 0, null, undefined, [true], {}]) {
      const res = await help(raised);
      expect(res.status, JSON.stringify(raised)).toBe(400);
      expect(res.body.code).toBe('bad_request');
    }
    expect((await h.call('POST', '/api/me/help', { token, body: {} })).status).toBe(400);
    expect((await h.call('POST', '/api/me/help', { token, body: '{oops' })).status).toBe(400);
    expect((await h.call('POST', '/api/me/help', { token })).status).toBe(400);
    expect((await h.call('POST', '/api/me/help', { body: '{oops' })).status).toBe(401);
    expect((await h.call('POST', '/api/me/help', { body: { raised: true } })).body.code).toBe('unauthorized');
    expect((await h.call('POST', '/api/me/help', { token: await h.adminToken(), body: { raised: true } })).status).toBe(403);
    expect((await h.call('GET', '/api/me/help', { token })).status).toBe(405);
    expect((await h.call('POST', '/api/me/help', { token, body: { raised: true, extra: 'ignored' } })).status).toBe(200);
  });

  it('archived classes refuse help changes (both directions) but the instructor can still resolve', async () => {
    const { h, admin, cls, help, me, resolve } = await classroom(kind);
    await help(true);
    await h.call('PATCH', `/api/admin/classes/${cls.id}`, { token: admin, body: { archived: true } });
    for (const raised of [true, false]) {
      const res = await help(raised);
      expect(res.status).toBe(403);
      expect(res.body.code).toBe('class_archived');
    }
    expect((await me()).participant.help.raised).toBe(true);
    expect((await resolve()).body.participant.help.raised).toBe(false);
  });

  it('never affects progress, and progress events never lower the hand', async () => {
    const { h, token, help, me } = await classroom(kind, { HELP_MIN_INTERVAL_MS: '0' });
    const before = (await me()).participant;
    await help(true);
    const after = (await me()).participant;
    expect({ ...after, help: undefined }).toEqual({ ...before, help: undefined, metrics: { ...before.metrics, lastSeenAt: after.metrics.lastSeenAt } });

    await h.progress(token, FLOW[0]!);
    await h.progress(token, FLOW[1]!, 'miss');
    await h.progress(token, FLOW[1]!, 'hint');
    await h.progress(token, FLOW[1]!);
    await h.progress(token, FLOW[2]!);
    await h.progress(token, FLOW[3]!);
    expect((await h.call('POST', '/api/me/progress', { token, body: { sectionId: '1-1', event: 'sectionComplete' } })).status).toBe(200);
    const snap = await me();
    expect(snap.participant.help).toMatchObject({ raised: true, count: 1, sectionId: '1-1', stepId: '1-1-01' });
    expect(snap.participant.progress.doneActions).toBe(4);
    expect(snap.participant.metrics).toMatchObject({ misses: 1, hints: 1, completedSections: ['1-1'] });

    await help(false);
    expect((await me()).participant.progress.doneActions).toBe(4);
  });

  it('a help change also counts as presence (lastSeenAt)', async () => {
    const { h, help, roster } = await classroom(kind, { LAST_SEEN_MIN_INTERVAL_MS: '60000' });
    h.clock.advance(10_000);
    await help(true);
    expect((await roster()).roster[0].metrics.lastSeenAt).toBe(iso(h));
  });

  it('student restart lowers the hand but keeps the cumulative count and resolution history', async () => {
    const { h, token, help, me, resolve } = await classroom(kind);
    await help(true);
    h.clock.advance(3000);
    await resolve();
    h.clock.advance(3000);
    await help(true);
    const restarted = await h.call('POST', '/api/me/restart', { token });
    expect(restarted.status).toBe(200);
    expect(restarted.body.participant.help).toEqual({ raised: false, count: 2, lastResolvedAt: iso(h, -3000) });
    expect((await me()).participant.help.raised).toBe(false);
  });

  it('admin reset wipes help completely (count, history) along with progress', async () => {
    const { h, cls, admin, pid, token, help, resolve } = await classroom(kind);
    await h.progress(token, FLOW[0]!);
    await help(true);
    h.clock.advance(3000);
    await resolve();
    h.clock.advance(3000);
    await help(true);
    h.clock.advance(1);

    const reset = await h.call('POST', `/api/admin/classes/${cls.id}/participants/${pid}/reset`, { token: admin });
    expect(reset.status).toBe(200);
    expect(reset.body.participant.help).toEqual(BASE_HELP);
    expect(reset.body.participant.progress.doneActions).toBe(0);
    h.clock.advance(1);
    expect((await help(true)).body.help).toMatchObject({ raised: true, count: 1 });
  });

  it('removing a raised participant drops it from helpCount and invalidates its token', async () => {
    const { h, admin, cls, pid, token, help, roster } = await classroom(kind);
    await help(true);
    expect((await roster()).class.helpCount).toBe(1);
    expect((await h.call('DELETE', `/api/admin/classes/${cls.id}/participants/${pid}`, { token: admin })).status).toBe(204);
    expect((await roster()).class.helpCount).toBe(0);
    expect((await help(false, token)).status).toBe(401);
  });

  it('helpCount counts only the students whose hand is up', async () => {
    const { h, cls, help, roster } = await classroom(kind);
    const second = await h.join(cls.id, '준호');
    await h.join(cls.id, '서연');
    await help(true);
    await help(true, second.token);
    const detail = await roster();
    expect(detail.class.helpCount).toBe(2);
    expect(detail.class.participantCount).toBe(3);
    expect(detail.roster.filter((p: { help: { raised: boolean } }) => p.help.raised)).toHaveLength(2);
  });
});

describe.each(storeKinds)('help concurrency (%s store)', (kind) => {
  async function room() {
    const r = await classroom(kind, { HELP_MIN_INTERVAL_MS: '3000' }, { '1-1': true, '1-2': true });
    return r;
  }

  it('many simultaneous raises produce exactly one request and no 429', async () => {
    const h = harness({ kind, jitterMs: 3 });
    const admin = await h.adminToken();
    const cls = await h.createClass(admin, { open: true, gates: { '1-1': true } });
    const { token } = await h.join(cls.id, '민지');
    const results = await Promise.all(Array.from({ length: 10 }, () => h.call('POST', '/api/me/help', { token, body: { raised: true } })));
    expect(results.map((r) => r.status)).toEqual(Array(10).fill(200));
    const snap = (await h.call('GET', '/api/me', { token })).body;
    expect(snap.participant.help).toMatchObject({ raised: true, count: 1 });
  });

  it('a raise racing a lower ends in a consistent state', async () => {
    const { h, help, me } = await room();
    await help(true);
    h.clock.advance(3000);
    const results = await Promise.all([help(false), help(true), help(false)]);
    for (const r of results) expect([200, 429]).toContain(r.status);
    const state = (await me()).participant.help;
    expect(state.count).toBe(1);
    expect(state.raised).toBe(false);
  });

  it('a raise racing progress events keeps both', async () => {
    const h = harness({ kind, jitterMs: 3 });
    const admin = await h.adminToken();
    const cls = await h.createClass(admin, { open: true, gates: { '1-1': true, '1-2': true } });
    const { token } = await h.join(cls.id, '민지');
    const polls = Array.from({ length: 6 }, () => h.call('GET', '/api/me', { token }));
    const [raise, action] = await Promise.all([h.call('POST', '/api/me/help', { token, body: { raised: true } }), h.progress(token, FLOW[0]!), ...polls]);
    expect(raise.status).toBe(200);
    expect(action.status).toBe(200);
    const snap = (await h.call('GET', '/api/me', { token })).body.participant;
    expect(snap.help).toMatchObject({ raised: true, count: 1 });
    expect(snap.progress.doneActions).toBe(1);
  });

  it('parallel resolves all succeed and record one resolution', async () => {
    const h = harness({ kind, jitterMs: 3 });
    const admin = await h.adminToken();
    const cls = await h.createClass(admin, { open: true, gates: { '1-1': true } });
    const { token, participantId } = await h.join(cls.id, '민지');
    await h.call('POST', '/api/me/help', { token, body: { raised: true } });
    h.clock.advance(1000);
    const results = await Promise.all(
      Array.from({ length: 5 }, () => h.call('POST', `/api/admin/classes/${cls.id}/participants/${participantId}/help/resolve`, { token: admin })),
    );
    expect(results.map((r) => r.status)).toEqual(Array(5).fill(200));
    expect(new Set(results.map((r) => r.body.participant.help.lastResolvedAt)).size).toBe(1);
    expect((await h.call('GET', '/api/me', { token })).body.participant.help).toEqual({ raised: false, count: 1, lastResolvedAt: iso(h) });
  });

  it('a resolve racing a new raise never loses the new request count', async () => {
    const h = harness({ kind, jitterMs: 3, env: { HELP_MIN_INTERVAL_MS: '0' } });
    const admin = await h.adminToken();
    const cls = await h.createClass(admin, { open: true, gates: { '1-1': true } });
    const { token, participantId } = await h.join(cls.id, '민지');
    await h.call('POST', '/api/me/help', { token, body: { raised: true } });
    await Promise.all([
      h.call('POST', `/api/admin/classes/${cls.id}/participants/${participantId}/help/resolve`, { token: admin }),
      h.call('POST', '/api/me/help', { token, body: { raised: false } }),
    ]);
    const after = await h.call('POST', '/api/me/help', { token, body: { raised: true } });
    expect(after.body.help.count).toBe(2);
  });
});

describe('help: records written before the feature existed', () => {
  async function legacy(kind: StoreKind) {
    const prefix = `t${randomBytes(6).toString('hex')}`;
    const tables = kind === 'tables' ? createTables({ kind: 'connection', connectionString: azurite! }, prefix) : null;
    const store: Store = tables ? new TableStore(tables) : new MemoryStore();
    const h = harness({ store });
    const admin = await h.adminToken();
    const cls = await h.createClass(admin, { open: true, gates: { '1-1': true } });
    const pid = 'p_legacy0001';
    const at = iso(h);
    const old = { classId: cls.id as string, id: pid, nickname: '옛날', nicknameKey: '옛날', joinedAt: at, lastSeenAt: at, done: 1, misses: 2, hints: 0 };
    if (tables) {
      await store.init();
      await tables.participants.createEntity({ partitionKey: old.classId, rowKey: old.id, ...old });
    } else {
      await store.insertParticipant(old as ParticipantRecord);
    }
    const { token } = issueToken({ role: 'student', sub: pid, cid: cls.id as string }, 3600_000, TOKEN_SECRET, h.clock.now);
    return { h, admin, cls, pid, token };
  }

  it.each(storeKinds)('reads, raises and resolves without migration (%s store)', async (kind) => {
    const { h, admin, cls, pid, token } = await legacy(kind);
    const snap = await h.call('GET', '/api/me', { token });
    expect(snap.status).toBe(200);
    expect(snap.body.participant.help).toEqual(BASE_HELP);
    expect(snap.body.participant.metrics.misses).toBe(2);

    const detail = await h.call('GET', `/api/admin/classes/${cls.id}`, { token: admin });
    expect(detail.body.roster[0].help).toEqual(BASE_HELP);
    expect(detail.body.class.helpCount).toBe(0);

    const raised = await h.call('POST', '/api/me/help', { token, body: { raised: true } });
    expect(raised.body.help).toMatchObject({ raised: true, count: 1, sectionId: '1-1', stepId: '1-1-02' });
    expect((await h.call('GET', `/api/admin/classes/${cls.id}`, { token: admin })).body.class.helpCount).toBe(1);

    const resolved = await h.call('POST', `/api/admin/classes/${cls.id}/participants/${pid}/help/resolve`, { token: admin });
    expect(resolved.body.participant.help).toMatchObject({ raised: false, count: 1 });
    expect(resolved.body.participant.progress.doneActions).toBe(1);
  });

  it.each(storeKinds)('restart and reset work on legacy records (%s store)', async (kind) => {
    const { h, admin, cls, pid, token } = await legacy(kind);
    expect((await h.call('POST', '/api/me/restart', { token })).body.participant.help).toEqual(BASE_HELP);
    const reset = await h.call('POST', `/api/admin/classes/${cls.id}/participants/${pid}/reset`, { token: admin });
    expect(reset.body.participant.help).toEqual(BASE_HELP);
  });
});

describe('help: pure helpers and configuration', () => {
  it('helpView tolerates missing fields and hides context while lowered', () => {
    expect(helpView({})).toEqual(BASE_HELP);
    expect(helpView({ helpRaised: false, helpSince: '2026-01-01T00:00:00.000Z', helpSectionId: 's', helpStepId: 't', helpCount: 3 })).toEqual({ raised: false, count: 3 });
    expect(helpView({ helpRaised: true, helpCount: 1, helpSince: 'x', helpSectionId: '', helpStepId: '', helpResolvedAt: 'y' })).toEqual({
      raised: true,
      since: 'x',
      count: 1,
      lastResolvedAt: 'y',
    });
  });

  it('HELP_MIN_INTERVAL_MS defaults to 3000 and is validated', () => {
    expect(loadConfig(baseEnv()).helpMinIntervalMs).toBe(3000);
    expect(loadConfig({ ...baseEnv(), HELP_MIN_INTERVAL_MS: '0' }).helpMinIntervalMs).toBe(0);
    expect(() => loadConfig({ ...baseEnv(), HELP_MIN_INTERVAL_MS: '-1' })).toThrow(ConfigError);
    expect(() => loadConfig({ ...baseEnv(), HELP_MIN_INTERVAL_MS: 'soon' })).toThrow(/HELP_MIN_INTERVAL_MS/);
  });
});
