import { after, before, describe, it } from 'node:test';
import { apiCall, assert, dataset, hit, newContext, newPage, open, readyHotspot, reqLog, startEnv, typeInto, waitDone, waitPhase } from './helpers.mjs';

let env;
before(async () => {
  env = await startEnv();
});
after(async () => {
  await env.stop();
});

/**
 * Creates a class + joined student and returns its id. The student token lives in sessionStorage (per tab: closing the tab signs out),
 * so the teacher tab that joined hands it to the student tab once — the way a real student would have joined in that tab.
 */
const studentOf = new WeakMap();
async function setupClass(page, { labId = '_example', gates = {}, nickname = '민지' } = {}) {
  await open(page, env, '/lab/');
  await page.locator('.pl-error, .hl-list').first().waitFor();
  const id = await apiCall(
    page,
    async (api, a) => {
      await api.admin.login('demo');
      const { class: cls } = await api.admin.createClass({ title: '테스트 클래스', labId: a.labId });
      await api.admin.updateClass(cls.id, { enrollmentOpen: true, gates: a.gates });
      await api.classes.join(cls.id, a.nickname);
      return cls.id;
    },
    { labId, gates, nickname },
  );
  const student = studentOf.get(page);
  if (student) {
    const token = await page.evaluate(() => sessionStorage.getItem('hl.student.token'));
    // seeded once per tab: after the app clears a rejected token it must stay cleared
    await student.addInitScript((value) => {
      if (sessionStorage.getItem('hl.test.seeded')) return;
      sessionStorage.setItem('hl.test.seeded', '1');
      sessionStorage.setItem('hl.student.token', value);
    }, token);
  }
  return id;
}

const admin = (page, fn, arg) =>
  apiCall(
    page,
    async (api, a) => {
      await api.admin.login('demo');
      return new Function('api', 'a', `return (${a.src})(api, a.arg)`)(api, a);
    },
    { src: fn.toString(), arg },
  );
const serverDone = (page) => apiCall(page, async (api) => (await api.me.get()).participant.progress.doneActions);

async function withClass(options, fn) {
  const context = await newContext(env, { pollMs: 500, ...options });
  const student = await newPage(context);
  const teacher = await newPage(context);
  studentOf.set(teacher, student);
  try {
    await fn({ student, teacher, context });
    assert.deepEqual(student.errors, [], `console errors: ${student.errors.join(' | ')}`);
  } finally {
    await context.close();
  }
}

describe('class mode against the mock API', () => {
  it('ready screen → gate opens → section → waiting for instructor → next gate opens; events are strictly serial', async () => {
    await withClass({}, async ({ student, teacher }) => {
      const id = await setupClass(teacher);
      await open(student, env, `/lab/?class=${id}`);
      await waitPhase(student, 'ready');
      assert.match(await student.locator('.pl-screen__title').innerText(), /강사가 첫 섹션을 열면/);
      assert.equal(await student.locator('.pl [data-pl="hotspot"]').count(), 0, 'closed sections render no content');
      assert.equal(await student.locator('.pl-screen [data-act="continue"]').count(), 0);

      await admin(teacher, (api, a) => api.admin.updateClass(a.id, { gates: { '1-1': true } }), { id });
      await student.locator('.pl-screen [data-act="continue"]').waitFor({ timeout: 8000 });
      assert.match(await student.locator('.pl-screen__title').innerText(), /이제 시작할 수 있어요/);
      await student.locator('.pl-screen [data-act="continue"]').click();
      await waitDone(student, 0);

      await student.locator('.pl [data-act="outline"]').click();
      assert.equal(await student.locator('.pl-outline__sec', { hasText: '파일과 폴더 올리기' }).count(), 1);
      assert.equal(await student.locator('.pl-outline__group', { hasText: '파일과 폴더 올리기' }).locator('button').count(), 0, 'closed section has no step buttons');
      assert.equal(await student.locator('.pl-outline__group', { hasText: '파일과 폴더 올리기' }).locator('.hl-chip', { hasText: '대기 중' }).count(), 1);

      await hit(student);
      await waitDone(student, 1);
      await typeInto(student, 'Hello Copilot');
      await waitDone(student, 2);
      await hit(student); // send (wait frame)
      await waitDone(student, 3);
      await readyHotspot(student);
      await hit(student); // share → section complete
      await waitPhase(student, 'sectionDone');
      assert.match(await student.locator('.pl-waitbox').innerText(), /기다려 주세요/);
      assert.equal(await student.locator('.pl-screen [data-act="continue"]').isDisabled(), true);
      assert.equal(await serverDone(teacher), 4); // asked from the other tab: a call from the student page could overlap its own poll and trip the max === 1 check below

      await admin(teacher, (api, a) => api.admin.updateClass(a.id, { gates: { '1-2': true } }), { id });
      await student.locator('.pl-screen [data-act="continue"]:not([disabled])').waitFor({ timeout: 8000 });
      assert.match(await student.locator('.pl-waitbox').innerText(), /다음 섹션이 열려 있어요/);
      await student.locator('.pl-screen [data-act="continue"]').click();
      await waitDone(student, 4);
      assert.equal((await dataset(student)).stepId, '1-2-01');

      const log = await reqLog(student);
      assert.equal(log.max, 1, 'requests are never concurrent');
      const sent = log.list.filter((r) => r.path === '/api/me/progress').map((r) => r.event);
      assert.deepEqual(sent, ['action', 'action', 'action', 'action', 'sectionComplete']);
      assert.ok(log.list.some((r) => r.path === '/api/me' && r.status === 200), 'heartbeat/polling GET /api/me');

      await student.reload({ waitUntil: 'domcontentloaded' });
      await waitDone(student, 4);
      assert.equal((await dataset(student)).stepId, '1-2-01', 'resume from the server snapshot (no prompt in class mode)');
    });
  });

  it('409 cursor_mismatch resyncs from the snapshot (no local advancement past the server)', async () => {
    await withClass({ pollMs: 600000 }, async ({ student, teacher }) => {
      const id = await setupClass(teacher, { gates: { '1-1': true, '1-2': true } });
      await open(student, env, `/lab/?class=${id}`);
      await waitDone(student, 0);
      await readyHotspot(student);

      await teacher.evaluate(async () => {
        const { api } = await import('/assets/js/shared/api-client.js');
        await api.me.progress({ sectionId: '1-1', stepId: '1-1-01', actionIndex: 0, event: 'action' });
        await api.me.progress({ sectionId: '1-1', stepId: '1-1-02', actionIndex: 0, event: 'action' });
      });
      await hit(student); // stale action → 409 with snapshot
      await waitDone(student, 2);
      const state = await dataset(student);
      assert.equal(state.stepId, '1-1-02');
      assert.equal(state.actionIndex, '1');
      assert.equal(await serverDone(student), 2, 'server count unchanged by the stale event');
      const conflicts = (await reqLog(student)).list.filter((r) => r.code === 'cursor_mismatch');
      assert.equal(conflicts.length, 1);
    });
  });

  it('instructor reset is picked up by polling', async () => {
    await withClass({}, async ({ student, teacher }) => {
      const id = await setupClass(teacher, { gates: { '1-1': true } });
      await open(student, env, `/lab/?class=${id}`);
      await hit(student);
      await waitDone(student, 1);
      await admin(
        teacher,
        async (api, a) => {
          const { roster } = await api.admin.getClass(a.id);
          await api.admin.resetParticipant(a.id, roster[0].id);
        },
        { id },
      );
      await waitDone(student, 0);
    });
  });

  it('403 gate_closed mid-section → friendly paused screen; server state untouched', async () => {
    await withClass({ pollMs: 600000 }, async ({ student, teacher }) => {
      const id = await setupClass(teacher, { gates: { '1-1': true } });
      await open(student, env, `/lab/?class=${id}`);
      await hit(student);
      await waitDone(student, 1);
      await admin(teacher, (api, a) => api.admin.updateClass(a.id, { gates: { '1-1': false } }), { id });
      await typeInto(student, 'Hello Copilot');
      await waitPhase(student, 'paused');
      assert.match(await student.locator('.pl-screen__title').innerText(), /잠시 닫았어요/);
      assert.equal(await serverDone(student), 1);
      assert.ok((await reqLog(student)).list.some((r) => r.code === 'gate_closed'));

      await admin(teacher, (api, a) => api.admin.updateClass(a.id, { gates: { '1-1': true } }), { id });
      await student.evaluate(() => window.hlPlayer.sync({ openSections: ['1-1'] }));
      await student.locator('.pl-screen [data-act="continue"]').click();
      await waitDone(student, 1);
    });
  });

  it('network error: non-blocking banner, no advancement until confirmed, then recovers without duplicates', async () => {
    await withClass({ pollMs: 600000 }, async ({ student, teacher }) => {
      const id = await setupClass(teacher, { gates: { '1-1': true } });
      await open(student, env, `/lab/?class=${id}`);
      await readyHotspot(student);
      await student.evaluate(() => (window.__hlFault = true));
      await hit(student);
      await student.locator('.pl-banner--warn').waitFor();
      await student.waitForTimeout(500);
      assert.equal((await dataset(student)).done, '0', 'unconfirmed action does not advance the screen');
      assert.match(await student.locator('.pl-banner').innerText(), /다시 연결/);
      assert.equal((await dataset(student)).stepId, '1-1-01');

      await student.evaluate(() => (window.__hlFault = false));
      await waitDone(student, 1);
      await student.locator('.pl-banner').waitFor({ state: 'hidden' });
      assert.equal(await serverDone(student), 1, 'exactly one action recorded');
    });
  });

  it('401: redirects to join/ keeping the lab context (initial and mid-session)', async () => {
    await withClass({}, async ({ student, teacher, context }) => {
      const id = await setupClass(teacher, { gates: { '1-1': true } });
      await open(student, env, `/lab/?class=${id}`);
      await readyHotspot(student);
      await admin(
        teacher,
        async (api, a) => {
          const { roster } = await api.admin.getClass(a.id);
          await api.admin.removeParticipant(a.id, roster[0].id);
        },
        { id },
      );
      await student.waitForURL(/\/join\//, { timeout: 8000 });
      const url = new URL(student.url());
      assert.equal(url.searchParams.get('lab'), '_example');
      assert.equal(url.searchParams.get('class'), id);

      const fresh = await newPage(context);
      await open(fresh, env, `/lab/?class=${id}&lab=_example`);
      await fresh.waitForURL(/\/join\//, { timeout: 8000 });
      assert.equal(new URL(fresh.url()).searchParams.get('lab'), '_example');
      student.errors.length = 0;
    });
  });

  it('restart (confirmed) resets the server progress too', async () => {
    await withClass({}, async ({ student, teacher }) => {
      const id = await setupClass(teacher, { gates: { '1-1': true } });
      await open(student, env, `/lab/?class=${id}`);
      await hit(student);
      await waitDone(student, 1);
      await student.locator('.pl-guide [data-act="restart"]').click();
      await student.locator('.hl-modal [data-i="1"]').click();
      await waitDone(student, 0);
      assert.equal(await serverDone(student), 0);
    });
  });

  it('archived class and a student of another class get friendly screens', async () => {
    await withClass({}, async ({ student, teacher }) => {
      const id = await setupClass(teacher, { gates: { '1-1': true } });
      await open(student, env, `/lab/?class=${id}`);
      await readyHotspot(student);
      await admin(teacher, (api, a) => api.admin.updateClass(a.id, { archived: true }), { id });
      await waitPhase(student, 'archived');
      assert.match(await student.locator('.pl-screen__title').innerText(), /종료된 클래스/);

      await open(student, env, '/lab/?class=c_other');
      await student.locator('.pl-error h2').waitFor();
      assert.match(await student.locator('.pl-error h2').innerText(), /다른 클래스/);
    });
  });
});
