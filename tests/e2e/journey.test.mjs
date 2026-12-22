/*
 * Full instructor ↔ students journey, run twice: against the in-browser mock API and against the REAL Azure Functions
 * handlers (`npm run dev:local`, in-memory store). The steps are shared; only the cast differs:
 *   real → instructor + 3 students, each in its own browser context
 *   mock → instructor + 1 live student share one context (the mock DB is localStorage, and there is one student token
 *          slot per context); the other two students are inserted into the mock DB and kept online by a keep-alive.
 * Lab: tests/fixtures/labs/e2e-multi (3 sections / 6 actions / click + input + filepick).
 */
import { after, before, describe, it } from 'node:test';
import { modesFromEnv, startEnv } from './lib/env.mjs';
import { installKeepAlive, patchParticipant, seedParticipant } from './lib/mockdb.mjs';
import {
  api, assert, callApi, continueFromScreen, counters, createClassUi, dataset, dialog, finishLab, flatActions, instructorLogin, joinUi, loadLabFile, missClick, openLab, playAction, playUntil,
  readRow, rowOf, setEnrollmentUi, setGateUi, sleep, snapshot, until, waitDone, waitPhase, waitRow,
} from './lib/ui.mjs';

const LAB_ID = 'e2e-multi';
const LAB = loadLabFile(LAB_ID);
const FLAT = flatActions(LAB);
const TOTAL = FLAT.length;
const LONG_NICK = '가나다라마바사아자차카타파하거너더러머버'; // exactly 20 characters: the allowed maximum
assert.equal([...LONG_NICK].length, 20);

const pct = (done) => `${done}/${TOTAL} · ${Math.round((done / TOTAL) * 100)}%`;

for (const mode of modesFromEnv(['mock', 'real'])) {
  describe(`통합 여정 · ${mode === 'real' ? '실제 Functions 핸들러 (dev:local)' : '브라우저 mock API'}`, { concurrency: false }, () => {
    const real = mode === 'real';
    let env;
    let instructor;
    let classId;
    const cast = {}; // nickname -> { nick, page|null, live }
    const A = '민지';
    const B = 'Ethan';
    const C = LONG_NICK;
    const base = () => env.base;
    const adminApi = (fn, arg) => api(instructor, base(), fn, arg);
    const serverClass = () => adminApi((client, id) => client.admin.getClass(id), classId);
    const serverPart = async (nick) => (await serverClass()).roster.find((p) => p.nickname === nick);
    const classView = async () => {
      await instructor.goto(`${base()}/admin/?class=${classId}`);
      await instructor.locator('#enrollToggle').waitFor();
    };
    const allPages = () => [instructor, ...Object.values(cast).filter((c) => c.page).map((c) => c.page)];

    before(async () => {
      env = await startEnv({ mode });
      const shared = await env.newContext();
      instructor = await env.newPage(shared, { name: 'instructor' });
      if (!real) await installKeepAlive(instructor);
      for (const nick of [A, B, C]) {
        const live = real || nick === A;
        const context = real ? await env.newContext() : shared;
        cast[nick] = { nick, live, page: live ? await env.newPage(context, { name: nick }) : null, context };
      }
    });
    after(async () => env?.close());

    it('강사: 잘못된 키는 거절되고, 맞는 키로 로그인돼요', async () => {
      await instructor.goto(`${base()}/admin/`);
      await instructor.locator('#adminKey').fill('wrong-key-123');
      await instructor.locator('#loginSubmit').click();
      await instructor.locator('#loginMsg.is-error').waitFor();
      assert.match(await instructor.locator('#loginMsg').innerText(), /강사 키가 올바르지 않아요/);
      await instructor.locator('#adminKey').fill(env.adminKey);
      await instructor.locator('#loginSubmit').click();
      await instructor.locator('#newClass').waitFor();
      assert.equal(await instructor.locator('.adm-topic[data-lab="e2e-multi"]').count(), 1, '주제 목록에 합성 랩이 보여요');
    });

    it('강사: 주제로 클래스를 만들면 섹션 3개 구조가 서버에 고정돼요 (참여는 아직 닫힘)', async () => {
      classId = await createClassUi(instructor, { title: '11월 통합 교육', labTitle: 'E2E 합성 랩' });
      assert.equal(await instructor.locator('#enrollToggle').isChecked(), false);
      assert.equal(await instructor.locator('.adm-gate').count(), 3);
      const { class: cls } = await serverClass();
      assert.deepEqual(cls.sections.map((s) => s.id), ['1-1', '2-1', '3-1']);
      assert.deepEqual(cls.gates, { '1-1': false, '2-1': false, '3-1': false });
      assert.equal(cls.labVersion, '1.0.0');
    });

    it('수강생: 참여가 닫혀 있으면 들어올 수 없어요 (화면 안내 + API 403)', async () => {
      const { page } = cast[A];
      await page.goto(`${base()}/join/?class=${classId}`);
      await page.locator('.jn-empty, #liveNotice .kit-banner').first().waitFor();
      assert.equal(await page.locator('#submit').isVisible(), false);
      const closed = await callApi(page, base(), (client, a) => client.classes.join(a.id, '일찍온학생'), { id: classId });
      assert.deepEqual([closed.ok, closed.status, closed.code], [false, 403, 'enrollment_closed']);
    });

    it('강사가 참여를 열면 수강생 화면에 클래스가 저절로 나타나요', async () => {
      await setEnrollmentUi(instructor, true);
      await until(async () => (await serverClass()).class.enrollmentOpen, { message: '서버에 참여 열림이 반영돼야 해요' });
      const { page } = cast[A];
      await page.locator('.jn-class, #nickStep').first().waitFor({ timeout: 15000 });
      await page.locator('input[name="class"]:checked, #nick').first().waitFor({ state: 'attached' });
      assert.equal(await page.locator('#submit').isVisible(), true);
    });

    it('수강생 3명이 각자 닉네임으로 참여해요 (20자 한도, 중복 거절)', async () => {
      const a = cast[A].page;
      // 21자는 화면에서 막고, 서버(API)도 400
      await a.locator('#nick').fill('가'.repeat(21));
      assert.match(await a.locator('#nickHint').innerText(), /20자 이하/);
      const tooLong = await callApi(a, base(), (client, args) => client.classes.join(args.id, '가'.repeat(21)), { id: classId });
      assert.deepEqual([tooLong.ok, tooLong.status, tooLong.code], [false, 400, 'bad_request']);

      await joinUi(a, base(), classId, A);
      await a.waitForURL(/\/lab\/\?class=/, { timeout: 15000 });

      if (real) {
        // 같은 닉네임(대소문자·공백 무시)은 거절 → 안내 → 다른 이름으로 참여
        const b = cast[B].page;
        await b.goto(`${base()}/join/?class=${classId}`);
        await b.locator('#nick').fill(` ${A} `);
        await b.locator('#submit').click();
        await b.locator('#nickHint.hl-hint--error', { hasText: '이미 쓰고 있는 닉네임' }).waitFor();
        await joinUi(b, base(), classId, B);
        await b.waitForURL(/\/lab\/\?class=/, { timeout: 15000 });
        await joinUi(cast[C].page, base(), classId, C);
        await cast[C].page.waitForURL(/\/lab\/\?class=/, { timeout: 15000 });
      } else {
        await seedParticipant(instructor, { classId, nickname: B });
        await seedParticipant(instructor, { classId, nickname: C });
      }
      const taken = await callApi(a, base(), (client, args) => client.classes.join(args.id, args.nick), { id: classId, nick: B.toUpperCase() });
      assert.deepEqual([taken.ok, taken.status, taken.code], [false, 409, 'nickname_taken']);

      await classView();
      for (const nick of [A, B, C]) await waitRow(instructor, nick, (row) => row, { message: `${nick} 가 명단에 보여야 해요` });
      assert.equal((await serverClass()).roster.length, 3);
    });

    it('첫 섹션이 닫혀 있으면 "열리길 기다려요" 화면, 열면 바로 시작할 수 있어요', async () => {
      for (const nick of [A, B, C].filter((n) => cast[n].live)) {
        const { page } = cast[nick];
        await openLab(page, base(), classId);
        await waitPhase(page, 'ready');
        assert.match(await page.locator('.pl-screen__title').innerText(), /강사가 첫 섹션을 열면/);
        assert.equal(await page.locator('.pl [data-pl="hotspot"]').count(), 0, '닫힌 섹션은 화면을 그리지 않아요');
      }
      await waitRow(instructor, A, (row) => row.status === '대기 중' && row.online, { message: '첫 게이트가 닫힌 학생은 대기 중' });
      assert.equal((await serverPart(A)).status, 'waiting_gate');

      await setGateUi(instructor, '1-1', true);
      for (const nick of [A, B, C].filter((n) => cast[n].live)) {
        await continueFromScreen(cast[nick].page);
        await waitDone(cast[nick].page, 0);
      }
      await waitRow(instructor, A, (row) => row.status === '시작 전', { message: '게이트가 열리면 시작 전' });
    });

    it('엄격한 클릭스루: 빗나간 클릭은 오답, 힌트는 한 번만, 건너뛰기는 서버가 거절해요', async () => {
      const { page } = cast[A];
      await missClick(page, LAB);
      await page.waitForFunction(() => document.querySelector('[data-pl="misses"] b')?.textContent === '1');
      assert.equal(Number((await dataset(page)).done), 0, '오답은 진행되지 않아요');
      await until(async () => (await snapshot(page, base())).participant.metrics.misses === 1, { message: '오답 1이 서버에 기록' });

      await missClick(page, LAB); // 두 번째 오답 → 자동 힌트
      await page.locator('.pl-hint__box').waitFor();
      assert.deepEqual(await counters(page), { misses: 2, hints: 1 });
      await missClick(page, LAB);
      await until(async () => {
        const m = (await snapshot(page, base())).participant.metrics;
        return m.misses === 3 && m.hints === 1;
      }, { message: '서버: 오답 3 · 힌트 1 (힌트 이벤트가 올바른 cursor 에서 받아들여짐)' });

      // 건너뛰기 시도 (다음 스텝의 액션을 먼저 보냄) → 409 cursor_mismatch + 기대 cursor
      const skip = await callApi(page, base(), (client) => client.me.progress({ sectionId: '1-1', stepId: '1-1-02', actionIndex: 1, event: 'action' }));
      assert.deepEqual([skip.ok, skip.status, skip.code], [false, 409, 'cursor_mismatch']);
      assert.deepEqual(skip.data.expected, { sectionId: '1-1', stepId: '1-1-01', actionIndex: 0 });
      const other = await callApi(page, base(), (client) => client.me.progress({ sectionId: '2-1', stepId: '2-1-01', actionIndex: 0, event: 'action' }));
      assert.equal(other.status, 409, '닫힌/다른 섹션을 건너뛰어도 409');
      assert.equal((await snapshot(page, base())).participant.progress.doneActions, 0);

      await page.locator('.pl [data-act="outline"]').click();
      assert.equal(await page.locator('.pl button.pl-outline__step').count(), 1, '목차에서도 지금 스텝만 눌러요');
      await page.keyboard.press('Escape');

      await playAction(page, LAB, 0); // 올바른 첫 클릭
      await until(async () => (await snapshot(page, base())).participant.progress.doneActions === 1, { message: '서버 done=1' });
    });

    it('강사 명단에 진행·상태·오답이 실시간으로 보여요 (A 섹션 1 완료 / B 진행 중 / C 오답 많음)', async () => {
      const a = cast[A].page;
      await playUntil(a, LAB, 3); // 섹션 1 끝: 대기 화면
      await waitPhase(a, 'sectionDone');
      if (real) {
        await playUntil(cast[B].page, LAB, 2);
        const c = cast[C].page;
        for (let i = 0; i < 6; i++) await missClick(c, LAB);
        await until(async () => (await serverPart(C)).metrics.misses === 6, { message: 'C 오답 6' });
      } else {
        await patchParticipant(instructor, B, { done: 2 });
        await patchParticipant(instructor, C, { misses: 6, hints: 1 });
      }
      await waitRow(instructor, A, (r) => r.status === '대기 중' && r.pct === pct(3) && r.doneSections === 1 && r.online, { message: 'A: 3/6 · 대기 중' });
      await waitRow(instructor, B, (r) => r.status === '진행 중' && r.pct === pct(2) && r.online && !r.stuck, { message: 'B: 2/6 · 진행 중' });
      const c = await waitRow(instructor, C, (r) => r.status === '시작 전' && r.pct === pct(0) && r.stuck && r.online && /오답 6번/.test(r.stuckTip), { message: 'C: 시작 전 · 도움 필요(오답 6번)' });
      assert.match(c.stuckTip, /오답 6번 · 힌트 \d번/);

      await instructor.locator('.adm-filter[data-filter="stuck"]').click();
      await until(async () => (await instructor.locator('.adm-row').count()) === 1, { message: '도움 필요 필터는 C 한 명' });
      assert.equal(await rowOf(instructor, C).count(), 1);
      await instructor.locator('.adm-filter[data-filter="all"]').click();
      await until(async () => (await instructor.locator('.adm-row').count()) === 3);
    });

    it('섹션 게이트: 대기 화면 → 강사가 열면 이어하고, 섹션 도중에 닫으면 멈췄다가 다시 열면 이어가요', async () => {
      const a = cast[A].page;
      assert.match(await a.locator('.pl-waitbox').innerText(), /강사가 다음 섹션을 열 때까지/);
      assert.equal(await a.locator('.pl-screen [data-act="continue"]').isDisabled(), true);
      assert.equal((await serverPart(A)).status, 'waiting_gate');
      const blocked = await callApi(a, base(), (client) => client.me.progress({ sectionId: '2-1', stepId: '2-1-01', actionIndex: 0, event: 'action' }));
      assert.deepEqual([blocked.status, blocked.code, blocked.data.sectionId], [403, 'gate_closed', '2-1'], '닫힌 게이트에서는 올바른 cursor 도 403');

      await classView();
      await setGateUi(instructor, '2-1', true);
      await continueFromScreen(a);
      await waitDone(a, 3);
      await playAction(a, LAB, 3); // 업로드 버튼 (섹션 2 첫 액션)
      await waitDone(a, 4);

      // 섹션 도중에 강사가 다시 닫음
      await setGateUi(instructor, '2-1', false);
      await waitPhase(a, 'paused');
      assert.match(await a.locator('.pl-screen__title').innerText(), /잠시 닫았어요/);
      const paused = await callApi(a, base(), (client) => client.me.progress({ sectionId: '2-1', stepId: '2-1-01', actionIndex: 1, event: 'action' }));
      assert.deepEqual([paused.status, paused.code], [403, 'gate_closed']);
      assert.equal((await snapshot(a, base())).participant.progress.doneActions, 4, '멈춘 동안 진도는 그대로');
      await waitRow(instructor, A, (r) => r.status === '대기 중' && r.pct === pct(4), { message: 'A: 섹션 도중 닫힘 → 대기 중' });

      await setGateUi(instructor, '2-1', true);
      await continueFromScreen(a);
      await waitDone(a, 4);
      await playAction(a, LAB, 4); // 파일 선택(대화상자 캡처에서 대상 행 클릭 + 열기)
      await waitPhase(a, 'sectionDone');
      assert.equal((await snapshot(a, base())).participant.progress.doneActions, 5);
      assert.deepEqual((await snapshot(a, base())).participant.metrics.completedSections, ['1-1', '2-1']);
    });

    it('마지막 게이트를 열면 모두 끝까지 해요 → 명단·클래스 카드가 완료로 바뀌어요', async () => {
      const a = cast[A].page;
      await setGateUi(instructor, '3-1', true);
      await continueFromScreen(a);
      await waitDone(a, 5);
      await playAction(a, LAB, 5);
      await waitPhase(a, 'labDone');
      assert.match(await a.locator('.pl-screen__title').innerText(), /모든 실습을 마쳤어요/);
      assert.equal((await snapshot(a, base())).participant.status, 'finished');

      if (real) {
        for (const nick of [B, C]) await finishLab(cast[nick].page, LAB);
      } else {
        await patchParticipant(instructor, B, { done: TOTAL });
        await patchParticipant(instructor, C, { done: TOTAL });
      }
      for (const nick of [A, B, C]) await waitRow(instructor, nick, (r) => r.status === '완료' && r.pct === pct(TOTAL) && r.doneSections === 3, { message: `${nick} 완료` });
      assert.deepEqual((await serverClass()).class.statusCounts, { not_started: 0, working: 0, waiting_gate: 0, ready: 0, finished: 3 });

      await instructor.goto(`${base()}/admin/`);
      const card = instructor.locator('.adm-cc', { hasText: '11월 통합 교육' });
      await card.waitFor();
      await card.locator('.hl-ring[aria-label="완료율 100%"]').waitFor();
      assert.match(await card.innerText(), /3명 참여/);
    });

    it('참여를 닫으면 새 수강생은 못 들어오고, 이미 들어온 수강생은 영향 없어요', async () => {
      await classView();
      await setEnrollmentUi(instructor, false);
      await until(async () => !(await serverClass()).class.enrollmentOpen);
      const a = cast[A].page;
      const late = await callApi(a, base(), (client, args) => client.classes.join(args.id, '늦은학생'), { id: classId });
      assert.deepEqual([late.status, late.code], [403, 'enrollment_closed']);
      const open = await api(a, base(), (client) => client.classes.listOpen());
      assert.deepEqual(open.classes, [], '닫힌 클래스는 공개 목록에서 빠져요');
      assert.equal((await snapshot(a, base())).participant.status, 'finished');
    });

    it('강사가 진도를 초기화하면 수강생 화면이 처음으로 돌아가요', async () => {
      const a = cast[A].page;
      await rowOf(instructor, A).getByRole('button', { name: /초기화/ }).click();
      assert.match(await dialog(instructor).innerText(), /진도를 초기화할까요/);
      await dialog(instructor).getByRole('button', { name: '초기화', exact: true }).click();
      await waitRow(instructor, A, (r) => r.pct === pct(0) && r.status === '시작 전', { message: 'A 초기화됨' });
      const part = await serverPart(A);
      assert.deepEqual([part.progress.doneActions, part.metrics.misses, part.metrics.hints], [0, 0, 0]);
      await a.waitForFunction(() => document.querySelector('.pl')?.dataset.done === '0' && document.querySelector('.pl')?.dataset.phase === 'play', undefined, { timeout: 15000 });
    });

    it('강사가 수강생을 내보내면 그 수강생은 참여 화면으로 돌아가요 (401)', async () => {
      await rowOf(instructor, C).getByRole('button', { name: /내보내기/ }).click();
      await dialog(instructor).getByRole('button', { name: '내보내기', exact: true }).click();
      await until(async () => (await instructor.locator('.adm-row').count()) === 2, { message: 'C 행이 사라져야 해요' });
      assert.equal((await serverClass()).roster.length, 2);
      if (cast[C].live) {
        const c = cast[C].page;
        await c.waitForURL(/\/join\/\?.*class=/, { timeout: 20000 });
        assert.equal(await c.evaluate(() => sessionStorage.getItem('hl.student.token')), null, '만료된 토큰은 지워져요');
      }
    });

    it('클래스를 종료하면 수강생은 "종료된 클래스" 화면, 다시 열면 이어서 할 수 있어요', async () => {
      const a = cast[A].page;
      await instructor.locator('.adm-head').getByRole('button', { name: '종료하기' }).click();
      await dialog(instructor).getByRole('button', { name: '종료하기' }).click();
      await instructor.locator('.kit-banner', { hasText: '종료된 클래스예요' }).waitFor();
      await waitPhase(a, 'archived');
      const rejected = await callApi(a, base(), (client) => client.me.progress({ sectionId: '1-1', stepId: '1-1-01', actionIndex: 0, event: 'action' }));
      assert.deepEqual([rejected.status, rejected.code], [403, 'class_archived']);
      assert.equal((await snapshot(a, base())).class.archived, true, '종료돼도 GET /api/me 는 200');
      assert.equal((await serverClass()).class.enrollmentOpen, false);

      await instructor.goto(`${base()}/admin/`);
      await instructor.locator('[data-tab="archived"]').click();
      await instructor.locator('.adm-cc', { hasText: '11월 통합 교육' }).waitFor();

      await classView();
      await instructor.locator('.kit-banner').getByRole('button', { name: '다시 열기' }).click();
      await a.waitForFunction(() => document.querySelector('.pl')?.dataset.phase === 'play', undefined, { timeout: 15000 });
      assert.equal((await snapshot(a, base())).class.archived, false);
    });

    it('401/403 복구: 무효·다른 역할의 토큰이면 로그인/참여 화면으로 돌아가고 다시 들어올 수 있어요', async () => {
      const a = cast[A].page;
      const base_ = base();
      const adminToken = await instructor.evaluate(() => sessionStorage.getItem('hl.admin.token'));
      const studentToken = await a.evaluate(() => sessionStorage.getItem('hl.student.token'));
      assert.ok(adminToken && studentToken);

      // (1) 서명이 틀린 관리자 토큰 → 401 → 로그인 화면
      await classView();
      await instructor.evaluate(() => sessionStorage.setItem('hl.admin.token', JSON.stringify({ token: 'garbage.token', expiresAt: new Date(Date.now() + 3600e3).toISOString() })));
      await instructor.locator('#loginForm').waitFor({ timeout: 20000 });
      assert.match(await instructor.locator('#loginMsg').innerText(), /로그인이 만료됐어요/);

      // (2) 수강생 토큰을 관리자 자리에 넣으면 (real: 403 forbidden / mock: 401) → 같은 복구
      await instructor.evaluate((value) => sessionStorage.setItem('hl.admin.token', value), JSON.stringify({ token: JSON.parse(studentToken).token, expiresAt: new Date(Date.now() + 3600e3).toISOString() }));
      await instructor.goto(`${base_}/admin/`);
      await instructor.locator('#loginForm').waitFor({ timeout: 20000 });
      assert.equal(await instructor.evaluate(() => sessionStorage.getItem('hl.admin.token')), null, '쓸 수 없는 토큰은 지워져요');
      await instructor.locator('#adminKey').fill(env.adminKey);
      await instructor.locator('#loginSubmit').click();
      await instructor.locator('#newClass').waitFor();
      await instructor.locator('.adm-cc', { hasText: '11월 통합 교육' }).waitFor({ state: 'attached' }).catch(() => {});
      assert.equal((await serverClass()).roster.length, 2, '복구 후에도 데이터는 그대로');

      // (3) 관리자 토큰을 수강생 자리에 넣으면 → 참여 화면으로
      await a.evaluate((value) => sessionStorage.setItem('hl.student.token', value), JSON.stringify({ token: JSON.parse(adminToken).token, expiresAt: new Date(Date.now() + 3600e3).toISOString() }));
      await a.reload();
      await a.waitForURL(/\/join\//, { timeout: 20000 });
      assert.equal(await a.evaluate(() => sessionStorage.getItem('hl.student.token')), null);

      // (4) 올바른 수강생 토큰으로 돌려놓으면 다시 이어서 할 수 있어요
      await a.evaluate((value) => sessionStorage.setItem('hl.student.token', value), studentToken);
      await openLab(a, base_, classId);
      await waitPhase(a, 'play');
      assert.equal((await snapshot(a, base_)).participant.nickname, A);
    });

    it('콘솔/페이지 오류가 없었어요', () => {
      const noise = /401|403|409|Failed to load resource/;
      const errors = allPages().flatMap((page) => page.errors).filter((e) => !noise.test(e));
      assert.deepEqual(errors, [], errors.join('\n'));
      assert.deepEqual(env.site.misses.filter((u) => !/favicon/.test(u)), [], '404 난 정적 요청이 없어야 해요');
    });
  });
}
