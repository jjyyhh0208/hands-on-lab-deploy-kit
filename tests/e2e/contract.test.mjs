/*
 * Cross-workstream facts that the frontend relies on, checked against the REAL handlers (npm run dev:local) at HTTP level:
 * routes/CORS, role errors, nickname limits, hint events, presence, and — for EVERY lab incl. _example and the fixtures —
 * that the structure frozen by the server (from labs/index.json) equals the player's own step/action counting.
 */
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { buildModel } from '../../assets/player/model.js';
import { apiJson, startRealApi } from './lib/api.mjs';
import { mergedManifest, startSite } from './lib/site.mjs';
import { flatActions, loadLabFile, sleep } from './lib/ui.mjs';

if ((process.env.E2E_API ?? 'real').split(',').includes('real')) {
  describe('실제 핸들러 계약 (HTTP)', { concurrency: false }, () => {
    let site;
    let api;
    let adminToken;
    const call = (method, path, options) => apiJson(api.base, method, path, options);
    const admin = (method, path, body) => call(method, path, { token: adminToken, body, origin: site.origin });

    before(async () => {
      site = await startSite();
      api = await startRealApi({ origins: [site.origin] });
      const login = await call('POST', '/api/admin/login', { body: { key: api.adminKey } });
      assert.equal(login.status, 200);
      adminToken = login.body.token;
    });
    after(async () => {
      await api?.stop();
      site?.close();
    });

    async function newClass(labId, { open = true, gates = true } = {}) {
      const created = await admin('POST', '/api/admin/classes', { title: `계약 ${labId}`, labId });
      assert.equal(created.status, 201, JSON.stringify(created.body));
      const cls = created.body.class;
      const patch = { enrollmentOpen: open };
      if (gates) patch.gates = Object.fromEntries(cls.sections.map((s) => [s.id, true]));
      const updated = await admin('PATCH', `/api/admin/classes/${cls.id}`, patch);
      assert.equal(updated.status, 200);
      return updated.body.class;
    }
    async function joinAs(classId, nickname) {
      const joined = await call('POST', `/api/classes/${classId}/join`, { body: { nickname }, origin: site.origin });
      assert.equal(joined.status, 201, JSON.stringify(joined.body));
      return { token: joined.body.token, id: joined.body.participant.id };
    }

    it('(d) 모든 경로는 /api/... 아래에 있고 apiBase 는 오리진만이에요', async () => {
      assert.equal((await call('GET', '/api/health')).status, 200);
      const bare = await call('GET', '/classes/open');
      assert.deepEqual([bare.status, bare.body.code], [404, 'not_found'], 'routePrefix 가 "" 이므로 /api 없이는 존재하지 않아요');
      const open = await call('GET', '/api/classes/open/'); // 끝 슬래시는 허용
      assert.equal(open.status, 200);
    });

    it('CORS: 허용한 Pages 오리진만, 나머지는 거절', async () => {
      const good = await fetch(`${api.base}/api/classes/open`, { method: 'OPTIONS', headers: { Origin: site.origin, 'Access-Control-Request-Method': 'GET', 'Access-Control-Request-Headers': 'authorization' } });
      assert.equal(good.status, 204);
      assert.equal(good.headers.get('access-control-allow-origin'), site.origin);
      assert.match(good.headers.get('access-control-allow-headers'), /Authorization/i);
      const bad = await fetch(`${api.base}/api/classes/open`, { method: 'OPTIONS', headers: { Origin: 'https://evil.example', 'Access-Control-Request-Method': 'GET' } });
      assert.equal(bad.status, 403);
      assert.equal(bad.headers.get('access-control-allow-origin'), null);
      const simple = await fetch(`${api.base}/api/classes/open`, { headers: { Origin: 'https://evil.example' } });
      assert.equal(simple.headers.get('access-control-allow-origin'), null);
    });

    it('(b) 역할이 다른 토큰은 403 forbidden, 토큰이 없거나 깨졌으면 401', async () => {
      const cls = await newClass('e2e-multi');
      const student = await joinAs(cls.id, '역할테스트');
      const studentOnAdmin = await call('GET', '/api/admin/classes', { token: student.token });
      assert.deepEqual([studentOnAdmin.status, studentOnAdmin.body.code], [403, 'forbidden']);
      const adminOnMe = await call('GET', '/api/me', { token: adminToken });
      assert.deepEqual([adminOnMe.status, adminOnMe.body.code], [403, 'forbidden']);
      assert.equal((await call('GET', '/api/admin/classes')).status, 401);
      const garbage = await call('GET', '/api/me', { token: 'garbage.token' });
      assert.deepEqual([garbage.status, garbage.body.code], [401, 'unauthorized']);
      const wrongKey = await call('POST', '/api/admin/login', { body: { key: 'nope-nope-nope' } });
      assert.deepEqual([wrongKey.status, wrongKey.body.code], [401, 'invalid_key']);
    });

    it('(c) 닉네임: 20자까지, 21자는 400, 공백 정리, 대소문자 무시 중복은 409', async () => {
      const cls = await newClass('e2e-multi');
      const twenty = '가'.repeat(20);
      const ok = await call('POST', `/api/classes/${cls.id}/join`, { body: { nickname: `  ${twenty}  ` } });
      assert.equal(ok.status, 201);
      assert.equal(ok.body.participant.nickname, twenty, '앞뒤 공백은 제거돼요');
      const long = await call('POST', `/api/classes/${cls.id}/join`, { body: { nickname: '가'.repeat(21) } });
      assert.deepEqual([long.status, long.body.code], [400, 'bad_request']);
      const emoji = await call('POST', `/api/classes/${cls.id}/join`, { body: { nickname: '😀'.repeat(20) } });
      assert.equal(emoji.status, 201, '이모지도 코드포인트 20개까지');
      assert.equal((await call('POST', `/api/classes/${cls.id}/join`, { body: { nickname: 'Ａｂｃ' } })).status, 201);
      const dup = await call('POST', `/api/classes/${cls.id}/join`, { body: { nickname: 'abc' } });
      assert.deepEqual([dup.status, dup.body.code], [409, 'nickname_taken'], 'NFKC + 소문자로 같으면 중복');
      assert.equal((await call('POST', `/api/classes/${cls.id}/join`, { body: { nickname: '   ' } })).status, 400);
    });

    it('(f) hint 이벤트는 올바른 cursor 에서만, 액션마다 서버가 그대로 받아 줘요', async () => {
      const cls = await newClass('e2e-multi');
      const { token } = await joinAs(cls.id, '힌트');
      const send = (body) => call('POST', '/api/me/progress', { token, body });
      const first = { sectionId: '1-1', stepId: '1-1-01', actionIndex: 0 };
      const hint = await send({ ...first, event: 'hint' });
      assert.equal(hint.status, 200);
      assert.equal(hint.body.participant.metrics.hints, 1);
      assert.equal((await send({ ...first, event: 'miss' })).body.participant.metrics.misses, 1);
      const stale = await send({ sectionId: '1-1', stepId: '1-1-02', actionIndex: 0, event: 'hint' });
      assert.deepEqual([stale.status, stale.body.code], [409, 'cursor_mismatch']);
      assert.deepEqual(stale.body.expected, first);
      assert.equal((await send({ ...first, event: 'action' })).body.participant.progress.doneActions, 1);
      const resent = await send({ ...first, event: 'action' });
      assert.deepEqual([resent.status, resent.body.code], [409, 'cursor_mismatch'], '같은 action 을 다시 보내도 두 번 세지 않아요');
      assert.equal(resent.body.snapshot.participant.progress.doneActions, 1);
      const second = { sectionId: '1-1', stepId: '1-1-02', actionIndex: 0 };
      assert.equal((await send({ ...second, event: 'hint' })).body.participant.metrics.hints, 2, '다음 액션의 힌트도 받아줘요');
    });

    it('(a) GET /api/me 가 lastSeenAt 을 갱신해요 (관리자 online 점은 10초 안의 접속 기록)', async () => {
      const cls = await newClass('e2e-multi');
      const { token, id } = await joinAs(cls.id, '하트비트');
      const seen = async () => (await admin('GET', `/api/admin/classes/${cls.id}`)).body.roster.find((p) => p.id === id).metrics.lastSeenAt;
      const before = Date.parse(await seen());
      await sleep(2300);
      const me = await call('GET', '/api/me', { token });
      assert.equal(me.status, 200);
      const after = Date.parse(await seen());
      assert.ok(after - before >= 2000, `lastSeenAt 이 갱신돼야 해요 (+${after - before}ms)`);
      const detail = (await admin('GET', `/api/admin/classes/${cls.id}`)).body;
      assert.ok(Date.parse(detail.serverTime) - after < 3000);
    });

    it('(e) 모든 랩: 서버가 고정한 구조 = 매니페스트 = 플레이어 계산, 그리고 cursor 순서대로 끝까지 진행돼요', async () => {
      const labs = mergedManifest().labs.filter((lab) => lab.kind !== 'challenge'); // challenges are not classes (400); their structure is checked in accounts-real.test.mjs
      assert.ok(labs.some((lab) => lab.id === '_example') && labs.some((lab) => lab.id === 'e2e-multi'));
      for (const entry of labs) {
        const lab = loadLabFile(entry.id);
        const model = buildModel(lab);
        const cls = await newClass(entry.id);
        assert.deepEqual(cls.sections.map((s) => s.id), model.sections.map((s) => s.id), `${entry.id}: 섹션 id`);
        const { token } = await joinAs(cls.id, '구조');
        const snap = (await call('GET', '/api/me', { token })).body;
        const server = snap.participant.progress;
        assert.equal(server.totalActions, model.total, `${entry.id}: 총 액션 수`);
        for (const section of model.sections) assert.equal(server.sections[section.id].totalActions, section.total, `${entry.id}/${section.id}: 섹션 액션 수`);
        assert.deepEqual(flatActions(lab).map((f) => [f.sectionId, f.stepId, f.ai]), model.flat.map((f) => [f.sectionId, f.stepId, f.ai]), `${entry.id}: 평탄화 순서`);

        let last;
        for (const f of model.flat) {
          const sent = await call('POST', '/api/me/progress', { token, body: { sectionId: f.sectionId, stepId: f.stepId, actionIndex: f.ai, event: 'action' } });
          assert.equal(sent.status, 200, `${entry.id}: ${f.stepId}#${f.ai} → ${JSON.stringify(sent.body)}`);
          last = sent.body;
        }
        assert.equal(last.participant.status, 'finished', `${entry.id}: 끝까지 가면 finished`);
        assert.equal(last.participant.progress.percent, 100);
        const extra = await call('POST', '/api/me/progress', { token, body: { sectionId: model.flat[0].sectionId, stepId: model.flat[0].stepId, actionIndex: 0, event: 'action' } });
        assert.deepEqual([extra.status, extra.body.code, extra.body.expected], [409, 'cursor_mismatch', null]);
      }
    });

    it('게이트·종료·초기화·제거 계약', async () => {
      const cls = await newClass('e2e-multi', { gates: false });
      const { token, id } = await joinAs(cls.id, '게이트');
      const send = (body) => call('POST', '/api/me/progress', { token, body });
      const first = { sectionId: '1-1', stepId: '1-1-01', actionIndex: 0, event: 'action' };
      const closed = await send(first);
      assert.deepEqual([closed.status, closed.body.code, closed.body.sectionId], [403, 'gate_closed', '1-1']);
      assert.equal((await admin('PATCH', `/api/admin/classes/${cls.id}`, { gates: { '9-9': true } })).status, 400, '모르는 섹션은 400');
      await admin('PATCH', `/api/admin/classes/${cls.id}`, { gates: { '1-1': true } });
      assert.equal((await send(first)).status, 200);
      assert.equal((await send({ sectionId: '1-1', event: 'sectionComplete' })).status, 409, '끝나지 않은 섹션 sectionComplete');
      const reset = await admin('POST', `/api/admin/classes/${cls.id}/participants/${id}/reset`);
      assert.equal(reset.body.participant.progress.doneActions, 0);
      await admin('PATCH', `/api/admin/classes/${cls.id}`, { archived: true });
      const archived = await send(first);
      assert.deepEqual([archived.status, archived.body.code], [403, 'class_archived']);
      assert.equal((await call('GET', '/api/me', { token })).body.class.archived, true);
      assert.equal((await call('POST', `/api/classes/${cls.id}/join`, { body: { nickname: '늦음' } })).body.code, 'enrollment_closed');
      assert.equal((await admin('DELETE', `/api/admin/classes/${cls.id}/participants/${id}`)).status, 204);
      assert.equal((await call('GET', '/api/me', { token })).status, 401, '제거된 수강생의 토큰은 이후 401');
    });
  });

  describe('실제 핸들러: 로그인 시도 제한', { concurrency: false }, () => {
    let api;
    before(async () => {
      api = await startRealApi({ origins: ['http://localhost:9'] });
    });
    after(async () => api?.stop());

    it('연속 실패는 429 rate_limited + retryAfterSec', async () => {
      const codes = [];
      for (let i = 0; i < 7; i++) codes.push((await apiJson(api.base, 'POST', '/api/admin/login', { body: { key: `bad-key-${i}-xxxxxx` } })).status);
      assert.deepEqual(codes.slice(0, 5), [401, 401, 401, 401, 401]);
      assert.equal(codes[6], 429);
      const limited = await apiJson(api.base, 'POST', '/api/admin/login', { body: { key: api.adminKey } });
      assert.equal(limited.status, 429, '잠긴 동안에는 맞는 키도 잠시 거절돼요');
      assert.ok(limited.body.retryAfterSec > 0);
      assert.ok(limited.headers.get('retry-after'));
    });
  });
}
