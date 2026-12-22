/*
 * Presence with the PRODUCTION polling cadence (HL_CONFIG.pollMs = 2000): a student who only watches the screen
 * (no clicks) must keep the instructor's online dot lit — the roster treats > 10s without GET /api/me as offline.
 */
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { startEnv } from './lib/env.mjs';
import { api, instructorLogin, joinUi, loadLabFile, openLab, playUntil, readRow, sleep, until, waitDone, waitPhase } from './lib/ui.mjs';

if ((process.env.E2E_API ?? 'real').split(',').includes('real')) {
  describe('온라인 점 (실제 핸들러, pollMs 2000)', { concurrency: false }, () => {
    const lab = loadLabFile('e2e-multi');
    let env;
    before(async () => {
      env = await startEnv({ mode: 'real', pollMs: 2000 });
    });
    after(async () => env?.close());

    it('아무것도 누르지 않고 화면만 보고 있어도 13초 동안 계속 접속 중으로 보여요', async () => {
      const instructor = await env.newPage(await env.newContext(), { name: 'instructor' });
      const student = await env.newPage(await env.newContext(), { name: 'student' });
      await instructorLogin(instructor, env.base, env.adminKey);
      const cls = (await api(instructor, env.base, (client) => client.admin.createClass({ title: '하트비트 교육', labId: 'e2e-multi' }))).class;
      await api(instructor, env.base, (client, id) => client.admin.updateClass(id, { enrollmentOpen: true, gates: { '1-1': true } }), cls.id);

      await joinUi(student, env.base, cls.id, '구경꾼');
      await student.waitForURL(/\/lab\/\?class=/);
      await waitPhase(student, 'play');
      await playUntil(student, lab, 1);
      await waitDone(student, 1);

      await instructor.goto(`${env.base}/admin/?class=${cls.id}`);
      await until(async () => (await readRow(instructor, '구경꾼'))?.online, { message: '처음에는 접속 중' });
      const samples = [];
      const end = Date.now() + 13000;
      while (Date.now() < end) {
        samples.push((await readRow(instructor, '구경꾼')).online);
        await sleep(1000);
      }
      assert.ok(samples.length >= 12);
      assert.deepEqual(samples.filter((online) => !online), [], `접속 점이 꺼진 적이 있어요: ${samples.join(',')}`);

      // 반대로 탭을 닫으면 10초 안팎에 오프라인으로 바뀌어요
      await student.close();
      await until(async () => !(await readRow(instructor, '구경꾼')).online, { timeout: 20000, message: '탭을 닫으면 오프라인' });
      const row = await readRow(instructor, '구경꾼');
      assert.match(row.pct, /^1\/6/);
    });
  });
}
