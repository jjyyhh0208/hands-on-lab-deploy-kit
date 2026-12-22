import { beforeAll, describe, expect, it } from 'vitest';
import { harness, storeKinds, type Harness, LAB } from './helpers';

/** Port of tools/build/smoke.mjs (which drives the browser mock) against the real handlers. */
describe.each(storeKinds)('contract smoke scenario (%s store)', (kind) => {
  let h: Harness;
  let admin: string;
  let classId: string;
  let student: string;
  let pid: string;
  const step = (sectionId: string, stepId: string, actionIndex: number, event = 'action') => ({ sectionId, stepId, actionIndex, event });
  const progress = (body: object, token = student) => h.call('POST', '/api/me/progress', { token, body });
  const me = () => h.call('GET', '/api/me', { token: student });
  const patch = (body: object) => h.call('PATCH', `/api/admin/classes/${classId}`, { token: admin, body });

  beforeAll(() => {
    h = harness({ kind });
  });

  it('wrong key / admin route needs token', async () => {
    const wrong = await h.call('POST', '/api/admin/login', { body: { key: 'nope' } });
    expect(wrong.status).toBe(401);
    expect(wrong.body).toMatchObject({ code: 'invalid_key' });
    expect((await h.call('GET', '/api/admin/classes')).status).toBe(401);
    admin = await h.adminToken();
  });

  it('class defaults: enrollment closed, all gates closed; unknown lab rejected', async () => {
    const created = await h.call('POST', '/api/admin/classes', { token: admin, body: { title: '스모크 클래스', labId: LAB } });
    expect(created.status).toBe(201);
    classId = created.body.class.id;
    expect(created.body.class).toMatchObject({
      enrollmentOpen: false,
      archived: false,
      labId: LAB,
      gates: { '1-1': false, '1-2': false },
      participantCount: 0,
      statusCounts: { not_started: 0, working: 0, waiting_gate: 0, ready: 0, finished: 0 },
    });
    expect(created.body.class.sections.map((s: { id: string }) => s.id)).toEqual(['1-1', '1-2']);

    const unknown = await h.call('POST', '/api/admin/classes', { token: admin, body: { title: 'x', labId: 'nope' } });
    expect(unknown.status).toBe(400);
    expect(unknown.body.code).toBe('bad_request');
  });

  it('open list is empty and join is refused while enrollment is closed', async () => {
    expect((await h.call('GET', '/api/classes/open')).body.classes).toEqual([]);
    const join = await h.call('POST', `/api/classes/${classId}/join`, { body: { nickname: '민지' } });
    expect(join.status).toBe(403);
    expect(join.body.code).toBe('enrollment_closed');
  });

  it('open enrollment: listed with minimal public fields; join starts at waiting_gate; duplicate nickname refused', async () => {
    expect((await patch({ enrollmentOpen: true })).status).toBe(200);
    const open = await h.call('GET', '/api/classes/open');
    expect(open.body.classes).toHaveLength(1);
    expect(open.body.classes[0]).toEqual({ id: classId, title: '스모크 클래스', labId: LAB, labTitle: '예시 핸즈온 (샘플)' });

    const joined = await h.join(classId, '민지');
    expect(joined.result.status).toBe(201);
    expect(joined.result.body.participant.status).toBe('waiting_gate');
    expect(Date.parse(joined.result.body.expiresAt)).toBeGreaterThan(h.clock.now + 6 * 24 * 3600 * 1000);
    student = joined.token;
    pid = joined.participantId;

    const dup = await h.call('POST', `/api/classes/${classId}/join`, { body: { nickname: ' 민지 ' } });
    expect(dup.status).toBe(409);
    expect(dup.body.code).toBe('nickname_taken');
  });

  it('gate open → not_started with the first action as cursor', async () => {
    await patch({ gates: { '1-1': true } });
    const snap = (await me()).body;
    expect(snap.participant.status).toBe('not_started');
    expect(snap.participant.cursor).toEqual({ sectionId: '1-1', stepId: '1-1-01', actionIndex: 0 });
    expect(snap.class.gates).toEqual({ '1-1': true, '1-2': false });
  });

  it('anti-skip: skipping ahead is a cursor_mismatch carrying expected + snapshot', async () => {
    const skip = await progress(step('1-1', '1-1-02', 0));
    expect(skip.status).toBe(409);
    expect(skip.body).toMatchObject({ code: 'cursor_mismatch', expected: { sectionId: '1-1', stepId: '1-1-01', actionIndex: 0 } });
    expect(skip.body.snapshot.participant.progress.doneActions).toBe(0);
  });

  it('action → working; miss/hint are counted; miss on a wrong cursor is refused', async () => {
    let snap = (await progress(step('1-1', '1-1-01', 0))).body;
    expect(snap.participant.status).toBe('working');
    expect(snap.participant.progress.doneActions).toBe(1);
    await progress(step('1-1', '1-1-02', 0, 'miss'));
    snap = (await progress(step('1-1', '1-1-02', 0, 'hint'))).body;
    expect(snap.participant.metrics).toMatchObject({ misses: 1, hints: 1, currentSectionId: '1-1', currentStepId: '1-1-02' });
    const wrong = await progress(step('1-1', '1-1-03', 0, 'miss'));
    expect(wrong.status).toBe(409);
    expect(wrong.body.code).toBe('cursor_mismatch');
  });

  it('closed gate → 403 gate_closed and waiting_gate; reopening resumes', async () => {
    await patch({ gates: { '1-1': false } });
    const closed = await progress(step('1-1', '1-1-02', 0));
    expect(closed.status).toBe(403);
    expect(closed.body).toMatchObject({ code: 'gate_closed', sectionId: '1-1' });
    expect((await me()).body.participant.status).toBe('waiting_gate');
    await patch({ gates: { '1-1': true } });
  });

  it('section completion: early sectionComplete → 409, last action auto-completes, ack is idempotent', async () => {
    await progress(step('1-1', '1-1-02', 0));
    await progress(step('1-1', '1-1-02', 1));
    const early = await progress({ sectionId: '1-1', event: 'sectionComplete' });
    expect(early.status).toBe(409);
    expect(early.body).toMatchObject({ code: 'section_incomplete', expected: { stepId: '1-1-03', actionIndex: 0 } });

    let snap = (await progress(step('1-1', '1-1-03', 0))).body;
    expect(snap.participant.metrics.completedSections).toEqual(['1-1']);
    expect(snap.participant.status).toBe('waiting_gate');
    snap = (await progress({ sectionId: '1-1', event: 'sectionComplete' })).body;
    expect(snap.participant.metrics.completedSections).toEqual(['1-1']);
    const again = await progress({ sectionId: '1-1', event: 'sectionComplete' });
    expect(again.status).toBe(200);
  });

  it('next gate open → ready; unknown gate rejected; roster shape', async () => {
    await patch({ gates: { '1-2': true } });
    expect((await me()).body.participant.status).toBe('ready');
    const unknown = await patch({ gates: { nope: true } });
    expect(unknown.status).toBe(400);
    expect(unknown.body.code).toBe('bad_request');

    const detail = await h.call('GET', `/api/admin/classes/${classId}`, { token: admin });
    expect(detail.status).toBe(200);
    expect(detail.body.roster).toHaveLength(1);
    expect(detail.body.roster[0].metrics.lastSeenAt).toBeTruthy();
    expect(detail.body.class.statusCounts.ready).toBe(1);
    expect(detail.body.serverTime).toBeTruthy();
  });

  it('finishing everything → finished with null cursor; further events → cursor_mismatch(expected null)', async () => {
    let snap;
    for (const [s, st, i] of [['1-2', '1-2-01', 0], ['1-2', '1-2-01', 1], ['1-2', '1-2-02', 0], ['1-2', '1-2-02', 1]] as const) {
      snap = (await progress(step(s, st, i))).body;
    }
    expect(snap.participant).toMatchObject({ status: 'finished', cursor: null, progress: { percent: 100, doneActions: 8, totalActions: 8 } });
    const extra = await progress(step('1-2', '1-2-02', 1));
    expect(extra.status).toBe(409);
    expect(extra.body).toMatchObject({ code: 'cursor_mismatch', expected: null });
  });

  it('restart resets progress, misses and hints', async () => {
    const snap = (await h.call('POST', '/api/me/restart', { token: student })).body;
    expect(snap.participant.progress.doneActions).toBe(0);
    expect(snap.participant.metrics).toMatchObject({ misses: 0, hints: 0 });
    expect(snap.participant.nickname).toBe('민지');
  });

  it('archiving closes enrollment, blocks progress, moves the class to the archived list', async () => {
    await patch({ archived: true });
    expect((await h.call('GET', '/api/classes/open')).body.classes).toEqual([]);
    const blocked = await progress(step('1-1', '1-1-01', 0));
    expect(blocked.status).toBe(403);
    expect(blocked.body.code).toBe('class_archived');
    expect((await me()).status).toBe(200);
    expect((await me()).body.class.archived).toBe(true);

    const archived = await h.call('GET', '/api/admin/classes', { token: admin, query: { archived: 'true' } });
    expect(archived.body.classes).toHaveLength(1);
    expect(archived.body.classes[0].enrollmentOpen).toBe(false);
    expect((await h.call('GET', '/api/admin/classes', { token: admin })).body.classes).toEqual([]);
  });

  it('removing a participant makes its token invalid', async () => {
    const del = await h.call('DELETE', `/api/admin/classes/${classId}/participants/${pid}`, { token: admin });
    expect(del.status).toBe(204);
    expect(del.text).toBe('');
    expect((await me()).status).toBe(401);
  });
});
