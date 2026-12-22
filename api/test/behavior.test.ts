import { describe, expect, it } from 'vitest';
import { FLOW, harness, LAB, storeKinds } from './helpers';

describe('join validation', () => {
  async function open() {
    const h = harness();
    const admin = await h.adminToken();
    const cls = await h.createClass(admin, { open: true });
    return { h, admin, cls };
  }

  it('trims, collapses whitespace and returns the cleaned nickname', async () => {
    const { h, cls } = await open();
    const res = await h.call('POST', `/api/classes/${cls.id}/join`, { body: { nickname: '  김   민지 \t' } });
    expect(res.status).toBe(201);
    expect(res.body.participant.nickname).toBe('김 민지');
  });

  it('accepts 1–20 code points (emoji and Korean count as one each)', async () => {
    const { h, cls } = await open();
    expect((await h.join(cls.id, 'a')).result.status).toBe(201);
    expect((await h.join(cls.id, '가'.repeat(20))).result.status).toBe(201);
    expect((await h.join(cls.id, '🙂'.repeat(20))).result.status).toBe(201);
    expect((await h.join(cls.id, '가'.repeat(21))).result.status).toBe(400);
    expect((await h.join(cls.id, '🙂'.repeat(21))).result.status).toBe(400);
  });

  it.each([
    ['empty', ''],
    ['blank', '   '],
    ['html tag', '<script>alert(1)</script>'],
    ['angle bracket', 'a<b'],
    ['control char', 'bad\u0007name'],
    ['null byte', 'a\u0000b'],
    ['zero-width space', 'a\u200Bb'],
    ['bidi override', 'a\u202Eb'],
    ['number', 123],
    ['null', null],
    ['object', { a: 1 }],
  ])('rejects %s with 400 bad_request', async (_label, nickname) => {
    const { h, cls } = await open();
    const res = await h.call('POST', `/api/classes/${cls.id}/join`, { body: { nickname } });
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('bad_request');
  });

  it('treats NFKC/case variants as the same nickname', async () => {
    const { h, cls } = await open();
    expect((await h.join(cls.id, 'Alice')).result.status).toBe(201);
    for (const variant of ['alice', 'ALICE', 'ａｌｉｃｅ', ' Alice ']) {
      const res = await h.call('POST', `/api/classes/${cls.id}/join`, { body: { nickname: variant } });
      expect(res.status, variant).toBe(409);
      expect(res.body.code).toBe('nickname_taken');
    }
    expect((await h.join(cls.id, 'Alice 2')).result.status).toBe(201);
  });

  it('allows the same nickname in different classes, and again after the participant is removed', async () => {
    const { h, admin, cls } = await open();
    const other = await h.createClass(admin, { title: '다른 반', open: true });
    const first = await h.join(cls.id, '민지');
    expect((await h.join(other.id, '민지')).result.status).toBe(201);
    expect((await h.join(cls.id, '민지')).result.status).toBe(409);
    await h.call('DELETE', `/api/admin/classes/${cls.id}/participants/${first.participantId}`, { token: admin });
    expect((await h.join(cls.id, '민지')).result.status).toBe(201);
  });

  it('enforces the per-class capacity', async () => {
    const h = harness({ env: { MAX_PARTICIPANTS_PER_CLASS: '2' } });
    const cls = await h.createClass(await h.adminToken(), { open: true });
    expect((await h.join(cls.id, 'a')).result.status).toBe(201);
    expect((await h.join(cls.id, 'b')).result.status).toBe(201);
    const full = await h.join(cls.id, 'c');
    expect(full.result.status).toBe(403);
    expect(full.result.body.code).toBe('enrollment_closed');
  });

  it('refuses unknown classes (404) and archived or closed classes (403)', async () => {
    const { h, admin, cls } = await open();
    expect((await h.call('POST', '/api/classes/c_nonexist00/join', { body: { nickname: 'a' } })).status).toBe(404);
    await h.call('PATCH', `/api/admin/classes/${cls.id}`, { token: admin, body: { enrollmentOpen: false } });
    expect((await h.join(cls.id, 'a')).result.body.code).toBe('enrollment_closed');
  });

  it.each(storeKinds)('concurrent joins with the same nickname admit exactly one (%s store)', async (kind) => {
    const h = harness({ kind, jitterMs: 3 });
    const cls = await h.createClass(await h.adminToken(), { open: true });
    const results = await Promise.all(Array.from({ length: 8 }, () => h.join(cls.id, '민지')));
    expect(results.filter((r) => r.result.status === 201)).toHaveLength(1);
    expect(results.filter((r) => r.result.status === 409)).toHaveLength(7);
    const roster = await h.call('GET', `/api/admin/classes/${cls.id}`, { token: await h.adminToken() });
    expect(roster.body.roster).toHaveLength(1);
  });
});

describe('class administration', () => {
  it('lists newest first and filters archived', async () => {
    const h = harness();
    const admin = await h.adminToken();
    const a = await h.createClass(admin, { title: 'A' });
    h.clock.advance(1000);
    const b = await h.createClass(admin, { title: 'B' });
    h.clock.advance(1000);
    const c = await h.createClass(admin, { title: 'C' });
    await h.call('PATCH', `/api/admin/classes/${a.id}`, { token: admin, body: { archived: true } });
    const active = await h.call('GET', '/api/admin/classes', { token: admin });
    expect(active.body.classes.map((x: { title: string }) => x.title)).toEqual(['C', 'B']);
    expect(active.body.classes.map((x: { id: string }) => x.id)).toEqual([c.id, b.id]);
    expect((await h.call('GET', '/api/admin/classes', { token: admin, query: { archived: 'true' } })).body.classes).toHaveLength(1);
    expect((await h.call('GET', '/api/admin/classes', { token: admin, query: { archived: 'maybe' } })).status).toBe(400);
  });

  it('validates title on create and rename (1–60 chars, no angle brackets)', async () => {
    const h = harness();
    const admin = await h.adminToken();
    for (const title of ['', '   ', 'x'.repeat(61), '<b>x</b>', 5, undefined]) {
      const res = await h.call('POST', '/api/admin/classes', { token: admin, body: { title, labId: LAB } });
      expect(res.status, String(title)).toBe(400);
    }
    expect((await h.call('POST', '/api/admin/classes', { token: admin, body: { title: 'x'.repeat(60), labId: LAB } })).status).toBe(201);
    const cls = await h.createClass(admin);
    const renamed = await h.call('PATCH', `/api/admin/classes/${cls.id}`, { token: admin, body: { title: '  새   이름 ' } });
    expect(renamed.body.class.title).toBe('새 이름');
    expect((await h.call('PATCH', `/api/admin/classes/${cls.id}`, { token: admin, body: { title: '' } })).status).toBe(400);
  });

  it('PATCH merges gates, validates types, rejects unknown fields, keeps archived ⇒ enrollment closed', async () => {
    const h = harness();
    const admin = await h.adminToken();
    const cls = await h.createClass(admin, { open: true, gates: { '1-1': true } });
    const patch = (body: unknown) => h.call('PATCH', `/api/admin/classes/${cls.id}`, { token: admin, body });

    expect((await patch({ gates: { '1-2': true } })).body.class.gates).toEqual({ '1-1': true, '1-2': true });
    expect((await patch({ gates: { '1-1': false } })).body.class.gates).toEqual({ '1-1': false, '1-2': true });
    expect((await patch({ enrollmentOpen: 'yes' })).status).toBe(400);
    expect((await patch({ gates: { '1-1': 'open' } })).status).toBe(400);
    expect((await patch({ gates: [true] })).status).toBe(400);
    expect((await patch({ labId: 'solo' })).status).toBe(400);
    expect((await patch('[]')).status).toBe(400);

    const archived = await patch({ archived: true, enrollmentOpen: true });
    expect(archived.body.class).toMatchObject({ archived: true, enrollmentOpen: false });
    expect((await patch({ enrollmentOpen: true })).body.class.enrollmentOpen).toBe(false);
    const restored = await patch({ archived: false, enrollmentOpen: true });
    expect(restored.body.class).toMatchObject({ archived: false, enrollmentOpen: true });
    expect((await h.call('PATCH', '/api/admin/classes/c_unknown00', { token: admin, body: {} })).status).toBe(404);
  });

  it('concurrent PATCHes of different gates are all applied', async () => {
    const h = harness({ jitterMs: 3 });
    const admin = await h.adminToken();
    const cls = await h.createClass(admin, { labId: LAB });
    await Promise.all(
      ['1-1', '1-2'].map((id) => h.call('PATCH', `/api/admin/classes/${cls.id}`, { token: admin, body: { gates: { [id]: true } } })),
    );
    const detail = await h.call('GET', `/api/admin/classes/${cls.id}`, { token: admin });
    expect(detail.body.class.gates).toEqual({ '1-1': true, '1-2': true });
  });

  it('class keeps its own lab structure snapshot and supports several labs', async () => {
    const h = harness();
    const admin = await h.adminToken();
    const solo = await h.createClass(admin, { labId: 'solo', open: true, gates: { '1-1': true } });
    expect(solo).toMatchObject({ labId: 'solo', labTitle: '한 섹션짜리 랩', labVersion: '0.1.0', gates: { '1-1': true } });
    const { token } = await h.join(solo.id, '민지');
    const me = await h.call('GET', '/api/me', { token });
    expect(me.body.participant.progress.totalActions).toBe(2);
  });

  it('participant roster is ordered by join time and statuses are aggregated', async () => {
    const h = harness();
    const admin = await h.adminToken();
    const cls = await h.createClass(admin, { open: true, gates: { '1-1': true } });
    const first = await h.join(cls.id, '첫째');
    h.clock.advance(1000);
    const second = await h.join(cls.id, '둘째');
    h.clock.advance(1000);
    await h.join(cls.id, '셋째');
    await h.progress(first.token, FLOW[0]!);
    await h.progress(second.token, FLOW[0]!);
    await h.progress(second.token, FLOW[1]!);
    await h.progress(second.token, FLOW[2]!);
    await h.progress(second.token, FLOW[3]!);

    const detail = await h.call('GET', `/api/admin/classes/${cls.id}`, { token: admin });
    expect(detail.body.roster.map((p: { nickname: string }) => p.nickname)).toEqual(['첫째', '둘째', '셋째']);
    expect(detail.body.roster.map((p: { status: string }) => p.status)).toEqual(['working', 'waiting_gate', 'not_started']);
    expect(detail.body.class).toMatchObject({ participantCount: 3, statusCounts: { working: 1, waiting_gate: 1, not_started: 1, ready: 0, finished: 0 } });
  });

  it('admin can remove and reset participants', async () => {
    const h = harness();
    const admin = await h.adminToken();
    const cls = await h.createClass(admin, { open: true, gates: { '1-1': true } });
    const { token, participantId } = await h.join(cls.id, '민지');
    await h.progress(token, FLOW[0]!);
    await h.progress(token, FLOW[1]!, 'miss');
    await h.progress(token, FLOW[1]!, 'hint');

    const reset = await h.call('POST', `/api/admin/classes/${cls.id}/participants/${participantId}/reset`, { token: admin });
    expect(reset.status).toBe(200);
    expect(reset.body.participant).toMatchObject({ nickname: '민지', status: 'not_started', progress: { doneActions: 0 }, metrics: { misses: 0, hints: 0 } });
    expect((await h.call('GET', '/api/me', { token })).body.participant.progress.doneActions).toBe(0);

    expect((await h.call('POST', `/api/admin/classes/${cls.id}/participants/p_missing00/reset`, { token: admin })).status).toBe(404);
    expect((await h.call('DELETE', `/api/admin/classes/${cls.id}/participants/p_missing00`, { token: admin })).status).toBe(404);
    expect((await h.call('DELETE', `/api/admin/classes/c_missing00/participants/${participantId}`, { token: admin })).status).toBe(404);
    expect((await h.call('DELETE', `/api/admin/classes/${cls.id}/participants/${participantId}`, { token: admin })).status).toBe(204);
    expect((await h.call('GET', '/api/me', { token })).status).toBe(401);
    expect((await h.call('POST', '/api/me/restart', { token })).status).toBe(401);
  });
});

describe('progress input validation', () => {
  async function started() {
    const h = harness();
    const admin = await h.adminToken();
    const cls = await h.createClass(admin, { open: true, gates: { '1-1': true, '1-2': true } });
    const { token } = await h.join(cls.id, '민지');
    const post = (body: unknown) => h.call('POST', '/api/me/progress', { token, body });
    return { h, token, post };
  }

  it.each([
    ['missing event', { sectionId: '1-1', stepId: '1-1-01', actionIndex: 0 }],
    ['unknown event', { sectionId: '1-1', stepId: '1-1-01', actionIndex: 0, event: 'skip' }],
    ['missing sectionId', { stepId: '1-1-01', actionIndex: 0, event: 'action' }],
    ['unknown sectionId', { sectionId: '9-9', stepId: '1-1-01', actionIndex: 0, event: 'action' }],
    ['missing stepId', { sectionId: '1-1', actionIndex: 0, event: 'action' }],
    ['fractional actionIndex', { sectionId: '1-1', stepId: '1-1-01', actionIndex: 0.5, event: 'action' }],
    ['negative actionIndex', { sectionId: '1-1', stepId: '1-1-01', actionIndex: -1, event: 'action' }],
    ['string actionIndex', { sectionId: '1-1', stepId: '1-1-01', actionIndex: '0', event: 'action' }],
    ['oversized sectionId', { sectionId: 'x'.repeat(200), stepId: '1-1-01', actionIndex: 0, event: 'action' }],
  ])('%s → 400', async (_label, body) => {
    const { post } = await started();
    const res = await post(body);
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('bad_request');
  });

  it('a mismatching section/step/index each trigger cursor_mismatch and change nothing', async () => {
    const { h, token, post } = await started();
    for (const body of [
      { sectionId: '1-2', stepId: '1-1-01', actionIndex: 0 },
      { sectionId: '1-1', stepId: '1-1-02', actionIndex: 0 },
      { sectionId: '1-1', stepId: '1-1-01', actionIndex: 1 },
    ]) {
      for (const event of ['action', 'miss', 'hint']) {
        const res = await post({ ...body, event });
        expect(res.status, JSON.stringify(body)).toBe(409);
        expect(res.body.code).toBe('cursor_mismatch');
      }
    }
    const snap = (await h.call('GET', '/api/me', { token })).body;
    expect(snap.participant).toMatchObject({ progress: { doneActions: 0 }, metrics: { misses: 0, hints: 0 } });
  });

  it('replaying the same action is a cursor_mismatch (already processed)', async () => {
    const { post } = await started();
    expect((await post({ sectionId: '1-1', stepId: '1-1-01', actionIndex: 0, event: 'action' })).status).toBe(200);
    const replay = await post({ sectionId: '1-1', stepId: '1-1-01', actionIndex: 0, event: 'action' });
    expect(replay.status).toBe(409);
    expect(replay.body.expected).toEqual({ sectionId: '1-1', stepId: '1-1-02', actionIndex: 0 });
  });

  it('sectionComplete: unknown section is 400 and a later section is incomplete', async () => {
    const { h, post } = await started();
    expect((await post({ sectionId: '9-9', event: 'sectionComplete' })).status).toBe(400);
    expect((await post({ sectionId: '1-2', event: 'sectionComplete' })).body.code).toBe('section_incomplete');
    expect(h.logs).toEqual([]);
  });

  it('restart is blocked once the class is archived', async () => {
    const h = harness();
    const admin = await h.adminToken();
    const cls = await h.createClass(admin, { open: true });
    const { token } = await h.join(cls.id, '민지');
    await h.call('PATCH', `/api/admin/classes/${cls.id}`, { token: admin, body: { archived: true } });
    const res = await h.call('POST', '/api/me/restart', { token });
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('class_archived');
  });
});

describe('derived status rules', () => {
  it('walks every status in the documented order', async () => {
    const h = harness();
    const admin = await h.adminToken();
    const cls = await h.createClass(admin, { open: true });
    const patch = (gates: Record<string, boolean>) => h.call('PATCH', `/api/admin/classes/${cls.id}`, { token: admin, body: { gates } });
    const { token } = await h.join(cls.id, '민지');
    const status = async () => (await h.call('GET', '/api/me', { token })).body.participant.status;

    expect(await status()).toBe('waiting_gate');
    await patch({ '1-1': true });
    expect(await status()).toBe('not_started');
    for (const f of FLOW.slice(0, 3)) await h.progress(token, f);
    expect(await status()).toBe('working');
    await h.progress(token, FLOW[3]!);
    expect(await status()).toBe('waiting_gate');
    await patch({ '1-2': true });
    expect(await status()).toBe('ready');
    await h.progress(token, FLOW[4]!);
    expect(await status()).toBe('working');
    for (const f of FLOW.slice(5)) await h.progress(token, f);
    expect(await status()).toBe('finished');
    await patch({ '1-1': false, '1-2': false });
    expect(await status()).toBe('finished');
  });

  it('lastSeenAt follows authenticated /api/me* calls', async () => {
    const h = harness();
    const admin = await h.adminToken();
    const cls = await h.createClass(admin, { open: true });
    const { token } = await h.join(cls.id, '민지');
    h.clock.advance(30_000);
    const snap = await h.call('GET', '/api/me', { token });
    expect(snap.body.participant.metrics.lastSeenAt).toBe(new Date(h.clock.now).toISOString());
    expect(snap.body.serverTime).toBe(new Date(h.clock.now).toISOString());
    const roster = await h.call('GET', `/api/admin/classes/${cls.id}`, { token: admin });
    expect(roster.body.roster[0].metrics.lastSeenAt).toBe(new Date(h.clock.now).toISOString());
  });

  it('persists lastSeenAt at most once per LAST_SEEN_MIN_INTERVAL_MS', async () => {
    const h = harness({ env: { LAST_SEEN_MIN_INTERVAL_MS: '5000' } });
    const admin = await h.adminToken();
    const cls = await h.createClass(admin, { open: true });
    const { token, participantId } = await h.join(cls.id, '민지');
    const stored = async () => (await h.store.getParticipant(cls.id, participantId))!.value.lastSeenAt;
    const joinedAt = await stored();
    h.clock.advance(2000);
    await h.call('GET', '/api/me', { token });
    expect(await stored()).toBe(joinedAt);
    h.clock.advance(4000);
    await h.call('GET', '/api/me', { token });
    expect(await stored()).toBe(new Date(h.clock.now).toISOString());
  });
});
