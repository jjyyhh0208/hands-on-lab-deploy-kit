/*
 * Raise hand ("도움 요청" / 손들기): the student presses it, the instructor sees it within seconds with section · step and how long,
 * resolves it, the student is told. Against the in-browser mock API and the REAL Azure Functions handlers (dev:local).
 * Lab: tests/fixtures/labs/e2e-multi (3 sections; section 1 = 3 actions). The 3 s rate limit (HELP_MIN_INTERVAL_MS) is the real
 * default in both modes, so the tests wait for the button instead of assuming a time.
 */
import { after, before, describe, it } from 'node:test';
import { modesFromEnv, startEnv } from './lib/env.mjs';
import { measureOverflow } from './lib/overflow.mjs';
import { api, assert, callApi, continueFromScreen, createClassUi, dataset, dialog, flatActions, instructorLogin, joinUi, loadLabFile, openLab, playAction, rowOf, setEnrollmentUi, setGateUi, sleep, snapshot, until, waitPhase } from './lib/ui.mjs';

const LAB = loadLabFile('e2e-multi');
const FLAT = flatActions(LAB);
const SECTION_1 = FLAT.filter((f) => f.sectionId === '1-1').length;
const NICK = '민지';

for (const mode of modesFromEnv(['mock', 'real'])) {
  describe(`손들기 · ${mode === 'real' ? '실제 Functions 핸들러 (dev:local)' : '브라우저 mock API'}`, { concurrency: false }, () => {
    const real = mode === 'real';
    let env;
    let instructor;
    let a;
    let classId;
    const base = () => env.base;
    const adminApi = (fn, arg) => api(instructor, base(), fn, arg);
    const serverPart = async () => (await adminApi((client, id) => client.admin.getClass(id), classId)).roster.find((p) => p.nickname === NICK);
    const serverHelp = async () => (await snapshot(a, base())).participant.help;
    const helpState = async () => (await dataset(a)).help;
    const row = () => rowOf(instructor, NICK).first();
    const handline = () => row().locator('.adm-handline');
    const visibleHelp = () => a.locator('.pl [data-act="help"]:visible, .pl .pl-tool--help:visible').first();
    const waitHelp = (state, timeout = 6000) => a.waitForFunction((s) => document.querySelector('.pl')?.dataset.help === s, state, { timeout });
    const noOverflow = async (page, label) => {
      const { violations } = await page.evaluate(measureOverflow);
      assert.deepEqual(violations.map((v) => `[${v.kind}] ${v.what} — ${v.detail}`), [], `삐져나옴/겹침: ${label}`);
    };
    const classView = async () => {
      await instructor.goto(`${base()}/admin/?class=${classId}`);
      await instructor.locator('#enrollToggle').waitFor();
    };

    /** Clicks the given raise-hand control until the player shows `want` ('raised' | 'idle'); waits out the rate limit instead of racing it. */
    async function setHand(locator, want) {
      for (let attempt = 0; attempt < 4; attempt++) {
        await until(async () => !(await locator.isDisabled()), { timeout: 9000, message: '도움 요청 버튼이 다시 켜지지 않았어요' });
        if ((await helpState()) === want) return;
        await locator.click();
        try {
          await waitHelp(want, 2500);
          return;
        } catch {}
      }
      throw new Error(`손들기 상태가 ${want} 로 바뀌지 않았어요 (지금 ${await helpState()})`);
    }

    before(async () => {
      env = await startEnv({ mode });
      const shared = await env.newContext();
      instructor = await env.newPage(shared, { name: 'instructor' });
      a = await env.newPage(real ? await env.newContext() : shared, { name: 'student' });
    });
    after(async () => env?.close());

    it('준비: 클래스를 만들고 참여를 열고 수강생이 들어와요 (첫 섹션은 아직 닫힘)', async () => {
      await instructorLogin(instructor, base(), env.adminKey);
      classId = await createClassUi(instructor, { title: '손들기 교육', labTitle: 'E2E 합성 랩' });
      await setEnrollmentUi(instructor, true);
      await joinUi(a, base(), classId, NICK);
      await a.waitForURL(/\/lab\/\?class=/);
      await openLab(a, base(), classId);
      await waitPhase(a, 'ready');
      assert.deepEqual(await serverHelp(), { raised: false, count: 0 });
    });

    it('게이트가 닫힌 대기 화면에서도 손을 들 수 있고, 서버가 확정한 뒤에야 "알렸어요"가 보여요 (진행에는 영향 없음)', async () => {
      const button = a.locator('.pl-screen [data-act="help"]');
      assert.equal((await button.innerText()).trim(), '도움 요청');
      await button.click();
      await waitHelp('raised');
      assert.match(await a.locator('.pl-screen .pl-helpstatus').innerText(), /강사에게 알렸어요/);
      assert.equal((await a.locator('.pl-screen [data-act="help"]').innerText()).trim(), '요청 취소');
      const help = await serverHelp();
      assert.equal(help.raised, true);
      assert.equal(help.count, 1);
      assert.equal(help.sectionId, '1-1');
      assert.equal(help.stepId, '1-1-01');
      assert.ok(help.since);
      const snap = await snapshot(a, base());
      assert.deepEqual([snap.participant.progress.doneActions, snap.participant.metrics.misses, snap.participant.metrics.hints, snap.participant.status], [0, 0, 0, 'waiting_gate'], '진행·상태는 그대로');
      await noOverflow(a, '대기 화면 · 손 든 상태');
    });

    it('강사 화면에 몇 초 안에 "손 들었어요 · 섹션 · 스텝 · 경과 시간 · 해결"이 뜨고 타일/필터/탭 제목/클래스 카드에도 반영돼요', async () => {
      await handline().waitFor({ state: 'visible', timeout: 10000 });
      const text = await handline().innerText();
      assert.match(text, /손 들었어요/);
      assert.match(text, /시작과 입력/, '요청한 섹션');
      assert.match(text, /방금|초째|분째/, '경과 시간');
      assert.equal(await handline().locator('[data-act="resolve"]').innerText().then((t) => t.trim()), '해결');
      assert.equal(await row().evaluate((el) => el.classList.contains('is-hand')), true);
      assert.equal(await instructor.locator('[data-f="tile-hand"]').innerText().then((t) => t.replace(/\s+/g, '')), '1명');
      assert.equal(await instructor.locator('[data-filter="hand"] b').innerText(), '1');
      assert.match(await instructor.title(), /^\(손 1\) /);
      const cls = await adminApi((client, id) => client.admin.getClass(id), classId);
      assert.equal(cls.class.helpCount, 1);
      assert.equal(cls.roster.find((p) => p.nickname === NICK).help.raised, true);

      await instructor.goto(`${base()}/admin/`);
      await instructor.locator(`[data-class="${classId}"] [data-f="help-count"]`).waitFor({ timeout: 10000 });
      assert.match(await instructor.locator(`[data-class="${classId}"] [data-f="help-count"]`).innerText(), /손 든 학생 1명/);
      await classView();
      await handline().waitFor({ state: 'visible' });
    });

    it('게이트를 열고 진행해도 손은 내려가지 않고, 가이드에는 상태와 "요청 취소"가 보여요', async () => {
      await setGateUi(instructor, '1-1', true);
      await continueFromScreen(a);
      await waitPhase(a, 'play');
      await playAction(a, LAB, 0);
      assert.equal(await helpState(), 'raised');
      assert.match(await a.locator('[data-pl="guide"] .pl-helpstatus').innerText(), /강사에게 알렸어요/);
      assert.equal(await a.locator('[data-pl="guide"] [data-act="help"]').innerText().then((t) => t.trim()), '요청 취소');
      const snap = await snapshot(a, base());
      assert.equal(snap.participant.progress.doneActions, 1);
      assert.equal(snap.participant.help.raised, true, '진행 이벤트가 와도 손은 자동으로 내려가지 않아요');
      await noOverflow(a, '가이드 · 손 든 상태');
    });

    it('스스로 취소하면 "강사가 확인했어요"는 없고, 바로 다시 누르면 3초 제한 안내와 카운트다운 뒤에 다시 돼요', async () => {
      const button = a.locator('[data-pl="guide"] [data-act="help"]');
      await sleep(3300); // 마지막 변경에서 3초가 지나야 취소할 수 있어요
      await button.click();
      await waitHelp('idle');
      assert.equal(await a.locator('[data-pl="guide"] .pl-helpstatus--ok').count(), 0, '자기 취소는 해결이 아니에요');
      const help = await serverHelp();
      assert.deepEqual([help.raised, help.count, help.lastResolvedAt ?? null], [false, 1, null]);
      await until(async () => !(await handline().isVisible()), { timeout: 8000, message: '취소하면 강사 화면에서 손이 내려가요' });

      await button.click(); // 3초 안에 다시 → 429
      await a.locator('[data-pl="guide"] .pl-helpstatus--warn').waitFor({ timeout: 5000 });
      assert.match(await a.locator('[data-pl="guide"] .pl-helpstatus--warn').innerText(), /초 뒤에 다시 눌러 주세요/);
      await noOverflow(a, '가이드 · 3초 제한 안내');
      assert.equal(await button.isDisabled(), true, '카운트다운 동안 버튼은 잠겨요');
      assert.equal(await helpState(), 'idle', '실패하면 상태는 그대로');
      assert.equal((await serverHelp()).raised, false);
      await until(async () => !(await button.isDisabled()), { timeout: 8000, message: '카운트다운이 끝나면 다시 눌러져요' });
      await button.click();
      await waitHelp('raised');
      assert.equal((await serverHelp()).count, 2);
    });

    it('강사가 "해결"하면 목록에서 사라지고(중복 클릭은 한 번만), 수강생은 "강사가 확인했어요"를 봐요', async () => {
      await handline().waitFor({ state: 'visible', timeout: 10000 });
      await handline().locator('[data-act="resolve"]').dblclick();
      await until(async () => !(await handline().isVisible()), { timeout: 8000, message: '해결하면 손 든 줄이 사라져요' });
      assert.equal(await instructor.getByText('도움 요청을 해결로 표시했어요').count(), 1, '두 번 눌러도 한 번만 처리');
      assert.equal(await instructor.locator('[data-f="tile-hand"]').innerText().then((t) => t.replace(/\s+/g, '')), '0명');
      assert.doesNotMatch(await instructor.title(), /^\(손/);

      await a.locator('[data-pl="guide"] .pl-helpstatus--ok').waitFor({ timeout: 8000 });
      assert.match(await a.locator('[data-pl="guide"] .pl-helpstatus--ok').innerText(), /강사가 확인했어요/);
      await noOverflow(a, '가이드 · 강사가 확인했어요');
      assert.equal(await helpState(), 'idle');
      assert.equal(await a.locator('[data-pl="guide"] [data-act="help"]').innerText().then((t) => t.trim()), '도움 요청');
      const help = await serverHelp();
      assert.deepEqual([help.raised, help.count], [false, 2]);
      assert.ok(help.lastResolvedAt, '해결 시각이 남아요');
    });

    it('키보드: Enter 로 손을 들고, 서버 응답으로 화면이 바뀌어도 포커스가 그 버튼에 남아요', async () => {
      const button = a.locator('[data-pl="guide"] [data-act="help"]');
      for (let attempt = 0; attempt < 3 && (await helpState()) !== 'raised'; attempt++) {
        await until(async () => !(await button.isDisabled()), { timeout: 9000 }); // 3초 제한 카운트다운이 끝날 때까지
        await button.focus();
        await a.keyboard.press('Enter');
        await waitHelp('raised', 2500).catch(() => {});
      }
      assert.equal(await helpState(), 'raised');
      assert.equal(await a.evaluate(() => document.activeElement?.matches?.('[data-pl="guide"] [data-act="help"]')), true, '포커스 유지');
      assert.equal(await a.locator('[data-pl="guide"] [data-act="help"]').getAttribute('aria-pressed'), 'true');
    });

    it('강사가 진도를 초기화하면 손과 횟수도 지워져요 (해결 안내 없이)', async () => {
      await handline().waitFor({ state: 'visible', timeout: 10000 });
      await row().getByRole('button', { name: /초기화/ }).click();
      await dialog(instructor).getByRole('button', { name: '초기화', exact: true }).click();
      await until(async () => !(await handline().isVisible()), { timeout: 8000 });
      await waitHelp('idle', 8000);
      assert.equal(await a.locator('.pl .pl-helpstatus--ok').count(), 0);
      const part = await serverPart();
      assert.deepEqual([part.help.raised, part.help.count, part.help.lastResolvedAt ?? null], [false, 0, null]);
    });

    it('섹션을 마친 뒤 대기 화면에서도 손을 들 수 있어요', async () => {
      for (let g = 0; g < SECTION_1; g++) {
        const state = await dataset(a);
        if (state.phase !== 'play') await continueFromScreen(a);
        await playAction(a, LAB, Number((await dataset(a)).done));
      }
      await waitPhase(a, 'sectionDone');
      const button = a.locator('.pl-screen [data-act="help"]');
      await setHand(button, 'raised');
      assert.match(await a.locator('.pl-screen .pl-helpstatus').innerText(), /강사에게 알렸어요/);
      await noOverflow(a, '섹션 완료 화면 · 손 든 상태');
      const help = await serverHelp();
      assert.equal(help.raised, true);
      assert.equal(help.sectionId, '2-1', '다음에 할 곳(요청 시점의 cursor)');
      await handline().waitFor({ state: 'visible', timeout: 10000 });
      assert.match(await handline().innerText(), /파일 올리기/);
    });

    it('안내를 접으면 프레임 도구 막대의 버튼으로 손을 올리고 내릴 수 있어요', async () => {
      await setGateUi(instructor, '2-1', true);
      await continueFromScreen(a);
      await waitPhase(a, 'play');
      await a.locator('.pl-tool--guide').click();
      await a.waitForFunction(() => document.querySelector('.pl')?.dataset.guide === 'min');
      const tool = a.locator('.pl-tool--help');
      assert.equal(await tool.isVisible(), true);
      assert.equal(await tool.getAttribute('aria-pressed'), 'true', '아까 든 손이 그대로 보여요');
      await setHand(tool, 'idle');
      await setHand(tool, 'raised');
      await a.locator('.pl-tool--guide').click(); // 다시 펼치기
      await a.waitForFunction(() => document.querySelector('.pl')?.dataset.guide === 'open');
      assert.equal(await a.locator('.pl-tool--help').isVisible(), false, '안내가 펼쳐지면 가이드에 있어요');
    });

    it('폰(390px)에서도 막대의 아이콘 버튼과 펼친 안내의 줄에서 쓸 수 있어요', async () => {
      await a.setViewportSize({ width: 390, height: 844 });
      await a.waitForTimeout(300);
      const tool = a.locator('.pl-tool--help');
      assert.equal(await tool.isVisible(), true);
      const box = await tool.boundingBox();
      assert.ok(box.width >= 24 && box.height >= 24, `눌릴 크기여야 해요 ${JSON.stringify(box)}`);
      await setHand(tool, 'idle');
      await a.locator('.pl-grab').click();
      await a.locator('.pl-helprow').waitFor({ state: 'visible' });
      await setHand(a.locator('.pl-helprow [data-act="help"]'), 'raised');
      assert.equal(await a.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, '가로 스크롤이 없어요');
      await noOverflow(a, '폰 390px · 안내 시트 · 손 든 상태');
      await a.setViewportSize({ width: 1280, height: 860 });
    });

    it('클래스를 종료하면 수강생 화면에서 손들기가 사라지고 API 는 403 이지만, 강사의 해결은 계속 돼요', async () => {
      await instructor.locator('[data-act="archive"]').click();
      await dialog(instructor).getByRole('button', { name: '종료하기', exact: true }).click();
      await a.waitForFunction(() => document.querySelector('.pl')?.dataset.phase === 'archived', undefined, { timeout: 10000 });
      assert.equal(await helpState(), 'off');
      assert.equal(await a.locator('.pl [data-act="help"]').count(), 0);
      const result = await callApi(a, base(), (client) => client.me.help(false));
      assert.deepEqual([result.ok, result.status, result.code], [false, 403, 'class_archived']);
      const resolved = await adminApi((client, [cid, pid]) => client.admin.resolveHelp(cid, pid), [classId, (await serverPart()).id]);
      assert.equal(resolved.participant.help.raised, false);
    });

    it('콘솔/페이지 오류가 없었어요', () => {
      const noise = /401|403|409|429|Failed to load resource/;
      const errors = [instructor, a].flatMap((page) => page.errors).filter((e) => !noise.test(e));
      assert.deepEqual(errors, [], errors.join('\n'));
    });
  });
}
