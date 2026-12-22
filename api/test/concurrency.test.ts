import { describe, expect, it } from 'vitest';
import { FLOW, harness, storeKinds } from './helpers';

describe.each(storeKinds)('concurrency (%s store)', (kind) => {
  async function setup(jitterMs = 3) {
    const h = harness({ kind, jitterMs });
    const admin = await h.adminToken();
    const cls = await h.createClass(admin, { open: true, gates: { '1-1': true, '1-2': true } });
    const { token, participantId } = await h.join(cls.id, '민지');
    return { h, admin, cls, token, participantId };
  }

  it('the same action sent many times at once advances exactly one step', async () => {
    const { h, token } = await setup();
    const results = await Promise.all(Array.from({ length: 10 }, () => h.progress(token, FLOW[0]!)));
    expect(results.filter((r) => r.status === 200)).toHaveLength(1);
    const losers = results.filter((r) => r.status === 409);
    expect(losers).toHaveLength(9);
    for (const loser of losers) {
      expect(loser.body.code).toBe('cursor_mismatch');
      expect(loser.body.expected).toEqual({ sectionId: '1-1', stepId: '1-1-02', actionIndex: 0 });
    }
    expect((await h.call('GET', '/api/me', { token })).body.participant.progress.doneActions).toBe(1);
  });

  it('a burst for different future steps can never skip ahead', async () => {
    const { h, token } = await setup();
    const results = await Promise.all(FLOW.map((step) => h.progress(token, step)));
    const accepted = results.filter((r) => r.status === 200).length;
    const snap = (await h.call('GET', '/api/me', { token })).body;
    expect(snap.participant.progress.doneActions).toBe(accepted);
    expect(accepted).toBeGreaterThanOrEqual(1);
    expect(results.every((r) => r.status === 200 || r.status === 409)).toBe(true);
  });

  it('parallel misses are all counted without losing updates', async () => {
    const { h, token } = await setup();
    await h.progress(token, FLOW[0]!);
    const results = await Promise.all(Array.from({ length: 5 }, () => h.progress(token, FLOW[1]!, 'miss')));
    expect(results.map((r) => r.status)).toEqual([200, 200, 200, 200, 200]);
    expect((await h.call('GET', '/api/me', { token })).body.participant.metrics.misses).toBe(5);
  });

  it('polling (lastSeenAt writes) never overwrites progress', async () => {
    const { h, token } = await setup();
    const polls = Array.from({ length: 12 }, () => h.call('GET', '/api/me', { token }));
    const action = h.progress(token, FLOW[0]!);
    const [done] = await Promise.all([action, ...polls]);
    expect(done.status).toBe(200);
    expect((await h.call('GET', '/api/me', { token })).body.participant.progress.doneActions).toBe(1);
  });

  it('restart racing with an action ends in a consistent state', async () => {
    const { h, token } = await setup();
    await h.progress(token, FLOW[0]!);
    await Promise.all([h.progress(token, FLOW[1]!), h.call('POST', '/api/me/restart', { token })]);
    const p = (await h.call('GET', '/api/me', { token })).body.participant;
    expect(p.progress.doneActions).toBe(0);
    expect(p.cursor).toEqual({ sectionId: '1-1', stepId: '1-1-01', actionIndex: 0 });
  });

  it('many students progress independently in parallel', async () => {
    const h = harness({ kind, jitterMs: 2 });
    const admin = await h.adminToken();
    const cls = await h.createClass(admin, { open: true, gates: { '1-1': true, '1-2': true } });
    const students = await Promise.all(Array.from({ length: 12 }, (_, i) => h.join(cls.id, `학생${i}`)));
    await Promise.all(
      students.map(async (s) => {
        for (const step of FLOW) expect((await h.progress(s.token, step)).status).toBe(200);
      }),
    );
    const detail = await h.call('GET', `/api/admin/classes/${cls.id}`, { token: admin });
    expect(detail.body.class.statusCounts.finished).toBe(12);
    expect(detail.body.class.participantCount).toBe(12);
  });
});
