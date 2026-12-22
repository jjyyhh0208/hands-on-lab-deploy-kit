/*
 * Back navigation (review) and section intro screens, in class mode against the mock API and the real handlers:
 * a learner can walk back over finished steps and section intros (read-only, nothing is reported to the server), can never get past the
 * current point (strict mode), and a reload returns to the current point. Lab: tests/fixtures/labs/e2e-intro
 * (pages: [0] intro 1-1 · [1] step 1-1-01 · [2] step 1-1-02 · [3] intro 2-1 · [4] step 2-1-01 · [5] step 3-1-01).
 */
import { after, before, describe, it } from 'node:test';
import { modesFromEnv, startEnv } from './lib/env.mjs';
import { api, assert, counters, createClassUi, dataset, dismissPopup, flatActions, instructorLogin, joinUi, loadLabFile, missClick, openLab, playAction, setEnrollmentUi, setGateUi, sleep, snapshot, until, waitPhase } from './lib/ui.mjs';

const LAB_ID = 'e2e-intro';
const LAB = loadLabFile(LAB_ID);
const FLAT = flatActions(LAB);

for (const mode of modesFromEnv(['mock', 'real'])) {
  describe(`뒤로가기 · 섹션 소개 · ${mode === 'real' ? '실제 Functions 핸들러' : '브라우저 mock API'}`, { concurrency: false }, () => {
    const real = mode === 'real';
    let env;
    let instructor;
    let a;
    let classId;
    const base = () => env.base;
    const phase = async () => (await dataset(a)).phase;
    const review = async () => (await dataset(a)).review === 'true';
    const server = async () => {
      const s = await snapshot(a, base());
      return [s.participant.progress.doneActions, s.participant.metrics.misses, s.participant.metrics.hints];
    };
    const prevTool = () => a.locator('.pl-tool--prev');
    const blur = () => a.evaluate(() => document.activeElement?.blur?.());
    const press = async (key) => {
      await blur();
      await a.keyboard.press(key);
    };
    const waitReview = async (expectedPhase) => {
      await waitPhase(a, expectedPhase);
      await a.waitForFunction(() => document.querySelector('.pl')?.dataset.review === 'true');
    };
    const waitLive = async (expectedPhase) => {
      await waitPhase(a, expectedPhase);
      await a.waitForFunction(() => document.querySelector('.pl')?.dataset.review === 'false');
    };

    before(async () => {
      env = await startEnv({ mode });
      const shared = await env.newContext();
      instructor = await env.newPage(shared, { name: 'instructor' });
      a = await env.newPage(real ? await env.newContext() : shared, { name: 'student' });
    });
    after(async () => env?.close());

    it('준비: 클래스를 만들고 첫 섹션만 열고 수강생이 들어와요', async () => {
      await instructorLogin(instructor, base(), env.adminKey);
      classId = await createClassUi(instructor, { title: '소개·뒤로가기 교육', labTitle: '소개 화면 샘플 랩' });
      await setEnrollmentUi(instructor, true);
      await setGateUi(instructor, '1-1', true);
      await joinUi(a, base(), classId, '민지');
      await a.waitForURL(/\/lab\/\?class=/);
      await openLab(a, base(), classId);
    });

    it('첫 섹션 소개가 먼저 나오고(되돌아갈 곳 없음), "시작하기"는 서버 진행도에 안 들어가요', async () => {
      await waitLive('intro');
      assert.match(await a.locator('.pl-intro__title').innerText(), /앱은 어디서 돌아갈까요/);
      assert.equal(await a.locator('.pl-intro .pl-flow').count(), 1, '흐름 도식');
      assert.equal(await a.locator('.pl-intro .pl-cards__item').count(), 3, '카드 3장');
      assert.equal(await a.locator('[data-act="go-prev"]').count(), 0, '첫 화면은 이전 단계가 없어요');
      assert.equal(await a.locator('[data-act="start-section"]').innerText().then((t) => t.trim()), '실습 시작하기', 'startLabel');
      assert.deepEqual(await server(), [0, 0, 0]);
      await a.locator('[data-act="start-section"]').click();
      await waitLive('play');
      assert.deepEqual(await server(), [0, 0, 0], '시작하기는 서버 액션이 아니에요');
    });

    it('첫 스텝에서 "이전 단계"는 섹션 소개(읽기 전용)로 가고, "지금 단계로 돌아가기"로 돌아와요 (버튼 · 키보드)', async () => {
      assert.equal(await prevTool().isDisabled(), false);
      await prevTool().click();
      await waitReview('intro');
      assert.match(await a.locator('.pl-intro__head').innerText(), /복습 중이에요 · 읽기 전용/);
      assert.equal(await a.locator('[data-act="review-prev"]').isDisabled(), true, '더 앞은 없어요');
      assert.equal(await a.locator('[data-act="start-section"]').count(), 0, '복습 중에는 시작하기가 없어요');
      await a.locator('[data-act="resume-live"]').click();
      await waitLive('play');

      await press('[');
      await waitReview('intro');
      await press('Escape');
      await waitLive('play');
    });

    it('복습 중 핫스팟을 눌러도 오답/힌트/진행이 생기지 않고, 지금 지점 너머로는 못 가요', async () => {
      await playAction(a, LAB, 0);
      await waitPhase(a, 'play');
      assert.deepEqual(await server(), [1, 0, 0]);

      await press('[');
      await waitReview('review');
      assert.equal(await a.locator('.pl-stage [data-pl="done"], [data-pl="viewport"] [data-pl="done"]').count(), 1, '끝낸 곳이 표시만 돼요');
      assert.match(await a.locator('.pl-reviewbar').innerText(), /복습 중이에요 · 읽기 전용/);
      assert.match(await a.locator('.pl-reviewbar').innerText(), /지금 단계로 돌아가기/);
      assert.match(await a.locator('.pl-revbar__pos').innerText(), /1 \/ 4 단계/);
      const before = await counters(a);

      const box = LAB.sections[0].steps[0].actions[0].box;
      await missClick(a, LAB); // 어디를 눌러도(핫스팟 안/밖) 읽기 전용
      const vp = await a.locator('[data-pl="viewport"]').boundingBox();
      await a.mouse.click(vp.x + ((box[0] + box[2] / 2) / LAB.viewport.w) * vp.width, vp.y + ((box[1] + box[3] / 2) / LAB.viewport.h) * vp.height);
      await sleep(900);
      assert.deepEqual(await counters(a), before, '화면의 오답 수가 그대로예요');
      assert.deepEqual(await server(), [1, 0, 0], '서버의 진행/오답/힌트가 그대로예요');
      assert.equal(await phase(), 'review');

      assert.equal(await a.locator('[data-rev="next"]').isDisabled(), true, '이 다음이 바로 지금 단계라 "다음 단계"는 잠겨요');
      await press(']');
      await waitLive('play');
      await press(']');
      await sleep(300);
      assert.equal(await phase(), 'play', '지금 지점에서 "]" 는 아무 일도 안 해요');
      assert.equal(await review(), false);
    });

    it('끝까지 거슬러 갔다가 앞으로 돌아와도 지금 지점을 넘지 못해요', async () => {
      await prevTool().click();
      await waitReview('review');
      await prevTool().click();
      await waitReview('intro');
      assert.equal(await a.locator('[data-act="review-prev"]').isDisabled(), true, '맨 앞에서는 이전 단계가 잠겨요');
      await press('[');
      await sleep(300);
      assert.equal(await phase(), 'intro', '맨 앞에서 "[" 는 아무 일도 안 해요');

      await a.locator('[data-act="review-next"]').click();
      await waitReview('review');
      assert.match(await a.locator('.pl-revbar__pos').innerText(), /1 \/ 4 단계/);
      await a.locator('[data-rev="live"]').click();
      await waitLive('play');
      assert.deepEqual(await server(), [1, 0, 0]);
    });

    it('새로고침하면 복습이 아니라 지금 지점으로 돌아와요', async () => {
      await prevTool().click();
      await waitReview('review');
      await a.reload({ waitUntil: 'domcontentloaded' });
      await waitLive('play');
      assert.equal((await dataset(a)).done, '1');
      assert.deepEqual(await server(), [1, 0, 0]);
    });

    it('섹션을 끝내면 대기 화면이고, 거기서도 되돌아봤다가 같은 대기 화면으로 돌아와요', async () => {
      await playAction(a, LAB, 1);
      await playAction(a, LAB, 2);
      await waitPhase(a, 'sectionDone');
      await press('[');
      await waitReview('review');
      assert.match(await a.locator('.pl-revbar__pos').innerText(), /2 \/ 4 단계/, '방금 끝낸 마지막 스텝');
      await a.locator('[data-rev="live"]').click();
      await waitLive('sectionDone');
      assert.equal(await a.locator('.pl-screen [data-act="continue"]').isDisabled(), true, '아직 강사가 다음 섹션을 안 열었어요');
      assert.deepEqual(await server(), [3, 0, 0]);
    });

    it('다음 섹션이 열리면 비교 소개가 나오고, 섹션 경계를 넘어 이전 단계로 갔다 올 수 있어요', async () => {
      await setGateUi(instructor, '2-1', true);
      await until(async () => !(await a.locator('.pl-screen [data-act="continue"]').isDisabled()), { timeout: 15000, message: '다음 섹션 열림이 학습자 화면에 반영' });
      await a.locator('.pl-screen [data-act="continue"]').click();
      await waitLive('intro');
      assert.match(await a.locator('.pl-intro__title').innerText(), /채팅과 Cowork, 뭐가 다를까요/);
      assert.equal(await a.locator('.pl-intro .pl-compare__col').count(), 2);
      const picked = a.locator('.pl-intro .pl-compare__col.is-picked');
      assert.equal(await picked.count(), 1);
      assert.match(await picked.innerText(), /이 실습에서 사용/, '색에만 의존하지 않고 글자 배지가 있어요');
      assert.match(await picked.locator('.pl-compare__label').innerText(), /채팅/);

      await a.locator('[data-act="go-prev"]').click();
      await waitReview('review');
      assert.match(await a.locator('.pl-revbar__pos').innerText(), /2 \/ 4 단계/, '이전 섹션의 마지막 스텝');
      await press(']');
      await waitLive('intro');
      await a.locator('[data-act="start-section"]').click();
      await waitLive('play');
      assert.deepEqual(await server(), [3, 0, 0]);
    });

    it('스텝 본문에도 비교/카드 블록이 나오고, 목차의 "섹션 소개 다시 보기"로 소개를 다시 볼 수 있어요', async () => {
      assert.equal(await a.locator('.pl-guide .pl-compare__col').count(), 3, '스텝 본문의 비교 3열(좁은 가이드에서는 세로로 쌓여요)');
      assert.equal(await a.locator('.pl-guide .pl-compare__col.is-picked .pl-compare__badge').count(), 1);
      assert.equal(await a.locator('.pl-guide .pl-cards__item').count(), 1);

      await a.locator('[data-act="outline"]').click();
      const links = a.locator('[data-act="review-intro"]');
      assert.equal(await links.count(), 2, '소개가 있는 두 섹션');
      await links.first().click();
      await waitReview('intro');
      assert.match(await a.locator('.pl-intro__title').innerText(), /앱은 어디서/);
      await a.locator('[data-act="resume-live"]').click();
      await waitLive('play');
      assert.deepEqual(await server(), [3, 0, 0]);
    });

    it('끝까지 하고 나서도 되돌아볼 수 있어요 (읽기 전용)', async () => {
      await playAction(a, LAB, 3);
      await playAction(a, LAB, 4);
      await waitPhase(a, 'sectionDone');
      await setGateUi(instructor, '3-1', true);
      await until(async () => !(await a.locator('.pl-screen [data-act="continue"]').isDisabled()), { timeout: 15000, message: '3번째 섹션 열림' });
      await a.locator('.pl-screen [data-act="continue"]').click();
      await playAction(a, LAB, 5);
      await waitPhase(a, 'labDone');
      assert.deepEqual(await server(), [FLAT.length, 0, 0]);
      assert.equal(await dismissPopup(a, { expect: true }), true, '마지막 액션의 팝업이 완료 화면 위에 떠요 — 닫아야 키보드/복습이 동작해요');
      await press('[');
      await waitReview('review');
      assert.match(await a.locator('.pl-revbar__pos').innerText(), /4 \/ 4 단계/);
      assert.equal(await a.locator('[data-rev="live"]').innerText().then((t) => t.trim()), '완료 화면으로');
      await a.locator('[data-rev="live"]').click();
      await waitLive('labDone');
      assert.deepEqual(await server(), [FLAT.length, 0, 0]);
      assert.deepEqual(a.errors, []);
    });
  });
}
