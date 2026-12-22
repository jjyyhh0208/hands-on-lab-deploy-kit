/*
 * The REAL Lab 1 (labs/copilot-superapp: 3 sections — click, input, filepick, wait frames; counts are read from lab.json) through the
 * whole instructor ↔ student flow, on the mock API and on the real handlers, plus the built site under a project sub-path.
 * Skipped automatically when the lab is not part of the site (e.g. before the capture branch is merged).
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { modesFromEnv, startEnv } from './lib/env.mjs';
import { ROOT } from './lib/site.mjs';
import {
  api, assert, callApi, continueFromScreen, createClassUi, dataset, dismissPopup, finishLab, flatActions, instructorLogin, joinUi, loadLabFile, missClick, passIntro, playAction, playUntil, readRow, setEnrollmentUi, setGateUi, snapshot, until, waitPhase, waitRow,
} from './lib/ui.mjs';

const LAB_ID = 'copilot-superapp';
const present = existsSync(join(ROOT, 'labs', LAB_ID, 'lab.json'));
const lab = present ? loadLabFile(LAB_ID) : null;
const flat = present ? flatActions(lab) : [];
const bounds = (sectionId) => {
  const list = flat.filter((f) => f.sectionId === sectionId);
  return { start: list[0].g, end: list.at(-1).g + 1 };
};
const NICK = '지수';

/** The learner enters a section: its intro screen first (when the lab has one), then "시작하기" — client only, nothing is sent to the server. */
async function enterSection(page, sectionId) {
  const section = lab.sections.find((s) => s.id === sectionId);
  if (section.intro) {
    await waitPhase(page, 'intro');
    assert.equal((await page.locator('.pl-intro__title').innerText()).trim(), section.intro.title, `섹션 ${sectionId} 소개 화면`);
    const before = (await snapshot(page, ENV_BASE.value)).participant.progress.doneActions;
    assert.equal(await passIntro(page), true);
    assert.equal((await snapshot(page, ENV_BASE.value)).participant.progress.doneActions, before, '시작하기는 서버 진행도에 들어가지 않아요');
  }
  await waitPhase(page, 'play');
}
const ENV_BASE = { value: '' };

for (const mode of present ? modesFromEnv(['mock', 'real']) : []) {
  describe(`실제 Lab 1 (${LAB_ID}) · ${mode === 'real' ? '실제 Functions 핸들러' : '브라우저 mock API'}`, { concurrency: false }, () => {
    const real = mode === 'real';
    let env;
    let instructor;
    let student;
    let classId;
    const base = () => env.base;
    const serverClass = () => api(instructor, base(), (client, id) => client.admin.getClass(id), classId);
    const classView = async () => {
      await instructor.goto(`${base()}/admin/?class=${classId}`);
      await instructor.locator('#enrollToggle').waitFor();
    };

    before(async () => {
      env = await startEnv({ mode });
      ENV_BASE.value = env.base;
      const shared = await env.newContext();
      instructor = await env.newPage(shared, { name: 'instructor' });
      student = await env.newPage(real ? await env.newContext() : shared, { name: 'student' });
    });
    after(async () => env?.close());

    it('포털과 강사 홈에 실제 주제가 게시 상태로 나와요', async () => {
      await instructor.goto(`${base()}/`);
      const card = instructor.locator(`#labs .ptl-topic[data-lab="${LAB_ID}"]`);
      await card.waitFor();
      assert.equal(await card.locator('.kit-sec').count(), 3);
      assert.match(await card.innerText(), /Copilot 슈퍼앱/);
      await instructorLogin(instructor, base(), env.adminKey);
      assert.equal(await instructor.locator(`.adm-topic[data-lab="${LAB_ID}"]`).count(), 1);
    });

    it('클래스를 만들면 서버가 3섹션 구조(액션 수는 lab.json 기준)를 고정해요', async () => {
      classId = await createClassUi(instructor, { title: 'Lab 1 실제 수업', labTitle: 'Copilot 슈퍼앱' });
      const { class: cls } = await serverClass();
      assert.deepEqual(cls.sections.map((s) => s.id), ['1-1', '1-2', '1-3']);
      assert.ok(flat.length > 0);
      assert.ok(bounds('1-1').end < bounds('1-2').end && bounds('1-2').end < flat.length);
      await setEnrollmentUi(instructor, true);
      await until(async () => (await serverClass()).class.enrollmentOpen);
    });

    it('수강생이 참여하면 첫 게이트가 닫힌 동안 대기 화면이에요', async () => {
      await joinUi(student, base(), classId, NICK);
      await student.waitForURL(/\/lab\/\?class=/, { timeout: 20000 });
      await waitPhase(student, 'ready');
      assert.equal(await student.locator('.pl [data-pl="hotspot"]').count(), 0);
      const part = (await serverClass()).roster[0];
      assert.equal(part.progress.totalActions, flat.length);
      assert.equal(part.status, 'waiting_gate');
    });

    it('섹션 1 (작업 영역): 오답은 오답일 뿐 · 건너뛰기는 409 · 끝까지 해야 대기 화면', async () => {
      await classView();
      await setGateUi(instructor, '1-1', true);
      await continueFromScreen(student);
      await enterSection(student, '1-1');
      await missClick(student, lab);
      await student.waitForFunction(() => document.querySelector('[data-pl="misses"] b')?.textContent === '1');
      const ahead = flat[3];
      const skip = await callApi(student, base(), (client, a) => client.me.progress({ sectionId: a.sectionId, stepId: a.stepId, actionIndex: a.ai, event: 'action' }), ahead);
      assert.deepEqual([skip.ok, skip.status, skip.code], [false, 409, 'cursor_mismatch']);
      assert.equal((await snapshot(student, base())).participant.progress.doneActions, 0);

      await playUntil(student, lab, bounds('1-1').end);
      await waitPhase(student, 'sectionDone');
      const snap = await snapshot(student, base());
      assert.equal(snap.participant.progress.doneActions, bounds('1-1').end);
      assert.equal(snap.participant.metrics.misses, 1);
      assert.match(await student.locator('.pl-waitbox').innerText(), /강사가 다음 섹션을 열 때까지/);
      await waitRow(instructor, NICK, (r) => r.status === '대기 중' && r.pct.startsWith(`${bounds('1-1').end}/${flat.length}`) && r.doneSections === 1, { message: '명단: 섹션 1 완료 · 대기 중' });
    });

    it('섹션 2 (코드): 파일 대화상자 3번 · 입력 · 생성 대기 프레임', async () => {
      await setGateUi(instructor, '1-2', true);
      await continueFromScreen(student);
      await enterSection(student, '1-2');
      await playUntil(student, lab, bounds('1-2').end);
      await waitPhase(student, 'sectionDone');
      assert.equal((await snapshot(student, base())).participant.progress.doneActions, bounds('1-2').end);
    });

    it('섹션 3 (프로젝트) → 전체 완료, 강사 명단 100%', async () => {
      await setGateUi(instructor, '1-3', true);
      await continueFromScreen(student);
      await enterSection(student, '1-3');
      for (const f of flat.filter((x) => x.sectionId === '1-3' && x.action.popup)) {
        // an action popup (1-3-05 "채팅 선택": Chat vs Cowork) opens right after the server accepted the click, and changes nothing on the server
        await playUntil(student, lab, f.g);
        const before = (await snapshot(student, base())).participant;
        await playAction(student, lab, f.g);
        const popup = student.locator('[data-pl="popup"]');
        await popup.waitFor({ state: 'visible' });
        assert.equal((await popup.locator('.pl-popup__title').innerText()).trim(), f.action.popup.title);
        assert.equal(await popup.locator('.pl-compare__col').count(), 2, 'Chat | Cowork 비교가 팝업에 나란히');
        const after = (await snapshot(student, base())).participant;
        assert.equal(after.progress.doneActions, f.g + 1);
        assert.deepEqual([after.metrics.misses, after.metrics.hints], [before.metrics.misses, before.metrics.hints], '팝업은 오답/힌트를 만들지 않아요');
        assert.equal(await dismissPopup(student), true);
      }
      await playUntil(student, lab, flat.length);
      await waitPhase(student, 'labDone');
      const snap = await snapshot(student, base());
      assert.equal(snap.participant.status, 'finished');
      assert.deepEqual(snap.participant.metrics.completedSections, ['1-1', '1-2', '1-3']);
      const row = await waitRow(instructor, NICK, (r) => r.status === '완료' && r.pct.startsWith(`${flat.length}/${flat.length}`) && r.doneSections === 3, { message: `명단: 완료 ${flat.length}/${flat.length}` });
      assert.match(row.pct, /100%/);
    });

    it('콘솔/페이지 오류와 404 정적 요청이 없었어요', () => {
      const bad = [instructor, student].flatMap((page) => page.errors).filter((e) => !/401|403|409/.test(e));
      assert.deepEqual(bad, [], bad.join('\n'));
      assert.deepEqual(env.site.misses.filter((u) => !/favicon/.test(u)), []);
    });
  });
}

describe('실제 Lab 1 · 하위 경로(/hands-on-lab/) 빌드 산출물', { concurrency: false, skip: !present }, () => {
  let env;
  before(async () => {
    env = await startEnv({ mode: 'mock', built: { prefix: 'hands-on-lab', designSystem: false }, site: { fixtures: false } });
  });
  after(async () => env?.close());

  it('lab.json 이 참조하는 모든 캡처 이미지가 하위 경로 아래에서 200 이에요', async () => {
    const source = JSON.parse(readFileSync(join(env.dist, 'labs', LAB_ID, 'lab.json'), 'utf8'));
    const images = new Set();
    for (const section of source.sections) {
      for (const step of section.steps) {
        for (const action of step.actions) {
          images.add(action.img);
          if (action.wait) images.add(action.wait.img);
          if (action.choices?.selectedImg) images.add(action.choices.selectedImg);
        }
      }
    }
    if (source.thumbnail) images.add(source.thumbnail);
    assert.ok(images.size >= 50, `이미지 ${images.size}장`);
    const bad = [];
    for (const img of images) {
      const res = await fetch(`${env.base}/labs/${LAB_ID}/${img}`);
      if (res.status !== 200 || !/image\/png/.test(res.headers.get('content-type'))) bad.push(`${img} → ${res.status}`);
    }
    assert.deepEqual(bad, []);
  });

  it('혼자 해보기로 모든 액션을 끝까지 재생해요 (서버 없이, 하위 경로)', async () => {
    const page = await env.newPage(await env.newContext(), { name: 'solo' });
    await page.goto(`${env.base}/lab/?lab=${LAB_ID}`, { waitUntil: 'domcontentloaded' });
    if (lab.sections[0].intro) {
      await waitPhase(page, 'intro');
      await passIntro(page);
    }
    await page.locator('.pl [data-pl="hotspot"]').waitFor();
    assert.match(await page.locator('.pl [data-pl="viewport"] img').getAttribute('src'), /\/hands-on-lab\/labs\/copilot-superapp\/shots\//);
    await finishLab(page, lab, { timeout: 240000 });
    await waitPhase(page, 'labDone');
    assert.deepEqual(page.errors, []);
    assert.deepEqual(env.site.misses.filter((u) => !/favicon/.test(u)), [], '하위 경로 밖으로 새어 나간 요청 없음');
  });
});
