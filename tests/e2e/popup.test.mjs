/*
 * Popup right after an action (action.popup): shown the moment the action is accepted (class mode: after the SERVER took it), closes with the
 * button / Enter / Esc / a click on the backdrop, blocks the captured screen while open, never changes progress / misses / hints, is not shown again
 * after a reload or while reviewing, and can be re-opened from the guide ("설명 다시 보기"). Mock API and real handlers.
 * Lab: tests/fixtures/labs/e2e-intro — g0..g2 = section 1-1, g3 (채팅 선택, HAS a popup) + g4 = section 2-1, g5 (공유, popup over the lab-done screen) = 3-1.
 */
import { after, before, describe, it } from 'node:test';
import { modesFromEnv, startEnv } from './lib/env.mjs';
import { measureOverflow } from './lib/overflow.mjs';
import {
  assert, continueFromScreen, counters, createClassUi, dataset, dismissPopup, flatActions, instructorLogin, joinUi, loadLabFile, openLab, passIntro, playAction, playUntil,
  readyHotspot, setEnrollmentUi, setGateUi, sleep, snapshot, until, waitPhase,
} from './lib/ui.mjs';
import { clickAt, hit } from '../player/helpers.mjs';

const LAB = loadLabFile('e2e-intro');
const FLAT = flatActions(LAB);
const CHAT = 3;

for (const mode of modesFromEnv(['mock', 'real'])) {
  describe(`액션 직후 팝업 · ${mode === 'real' ? '실제 Functions 핸들러' : '브라우저 mock API'}`, { concurrency: false }, () => {
    const real = mode === 'real';
    let env;
    let instructor;
    let a;
    let classId;
    const base = () => env.base;
    const popup = () => a.locator('[data-pl="popup"]');
    const server = async () => {
      const s = await snapshot(a, base());
      return [s.participant.progress.doneActions, s.participant.metrics.misses, s.participant.metrics.hints];
    };
    const replayButton = () => a.locator('[data-pl="guide"] [data-act="popup"]');
    const focusInside = () => a.evaluate(() => Boolean(document.querySelector('[data-pl="popup"]')?.contains(document.activeElement)));
    const waitPopup = () => popup().waitFor({ state: 'visible', timeout: 8000 });
    const noOverflow = async (label) => {
      const { violations } = await a.evaluate(measureOverflow);
      assert.deepEqual(violations.map((v) => `[${v.kind}] ${v.what} — ${v.detail}`), [], `삐져나옴/겹침: ${label}`);
    };

    before(async () => {
      env = await startEnv({ mode });
      const shared = await env.newContext();
      instructor = await env.newPage(shared, { name: 'instructor' });
      a = await env.newPage(real ? await env.newContext() : shared, { name: 'student' });
    });
    after(async () => env?.close());

    it('준비: 클래스를 만들고 게이트를 모두 열고 수강생이 2섹션 첫 단계까지 가요 (아직 팝업 없음)', async () => {
      await instructorLogin(instructor, base(), env.adminKey);
      classId = await createClassUi(instructor, { title: '팝업 교육', labTitle: '소개 화면 샘플 랩' });
      await setEnrollmentUi(instructor, true);
      for (const id of ['1-1', '2-1', '3-1']) await setGateUi(instructor, id, true);
      await joinUi(a, base(), classId, '민지');
      await a.waitForURL(/\/lab\/\?class=/);
      await openLab(a, base(), classId);
      await waitPhase(a, 'intro');
      await playUntil(a, LAB, CHAT); // stops on the section-done screen
      await continueFromScreen(a);
      await waitPhase(a, 'intro');
      assert.equal(await passIntro(a), true);
      await waitPhase(a, 'play');
      assert.equal(await popup().count(), 0);
      assert.equal(await replayButton().count(), 0, '아직 끝내지 않은 액션의 설명 버튼은 없어요');
      assert.match(await a.locator('[data-pl="guide"]').innerText(), /채팅|입력창에서/, '가이드에는 짧은 안내만 있어요');
    });

    it('"채팅 선택"을 누르는 즉시(서버가 받은 뒤) 팝업이 떠요 — 제목 · lead · 비교(나란히) · 큰 확인 버튼, 진행도는 그대로', async () => {
      await readyHotspot(a);
      await hit(a);
      await waitPopup();
      assert.deepEqual(await server(), [CHAT + 1, 0, 0], '팝업이 떴을 때는 이미 서버가 그 액션을 받아들인 뒤예요');
      assert.equal(await popup().locator('[role="dialog"]').getAttribute('aria-modal'), 'true');
      const labelled = await popup().locator('[role="dialog"]').getAttribute('aria-labelledby');
      assert.match(await a.locator(`#${labelled}`).innerText(), /방금 고른 채팅/);
      assert.match(await popup().locator('.pl-popup__lead').innerText(), /일하는 방식/);
      assert.equal((await popup().locator('[data-popup="ok"]').innerText()).trim(), '이해했어요', 'confirmLabel');
      assert.equal(await popup().locator('.pl-compare__col').count(), 3);
      const xs = await popup().locator('.pl-compare__col').evaluateAll((cols) => cols.map((c) => Math.round(c.getBoundingClientRect().left)));
      assert.equal(new Set(xs).size, 3, '열 3개가 가로로 나란히');
      assert.equal(await a.evaluate(() => document.querySelector('.pl').inert), true, '뒤 화면은 눌리지 않아요(inert)');
      assert.equal(await focusInside(), true, '포커스가 팝업 안에 있어요');
      await noOverflow('팝업 1280');
      const [done, misses, hints] = await server();
      assert.deepEqual([misses, hints], [0, 0]);
      assert.equal(done, CHAT + 1);
    });

    it('떠 있는 동안 캡처 화면은 눌리지 않아요 — 진행/오답이 생기지 않고, 배경을 누르면 닫히기만 해요', async () => {
      const before = await counters(a);
      // a programmatic click gets through `inert` (a real pointer cannot), so this checks the player's own guard too
      await a.evaluate(() => {
        document.querySelector('.pl [data-pl="hotspot"]')?.click();
        document.querySelector('.pl [data-pl="viewport"]')?.click();
      });
      await sleep(700);
      assert.equal(await popup().count(), 1, '팝업은 그대로 떠 있어요');
      assert.deepEqual(await counters(a), before, '오답/힌트 표시가 그대로예요');
      assert.deepEqual(await server(), [CHAT + 1, 0, 0], '서버 진행/오답/힌트가 그대로예요');
      await a.mouse.click(6, 450); // the backdrop, outside the card
      await popup().waitFor({ state: 'detached' });
      assert.deepEqual(await counters(a), before);
      assert.deepEqual(await server(), [CHAT + 1, 0, 0]);
      assert.equal(await a.evaluate(() => document.querySelector('.pl').inert), false);
      assert.equal(await a.evaluate(() => document.documentElement.classList.contains('pl-popup-open')), false);
    });

    it('끝낸 액션의 "설명 다시 보기" 버튼이 가이드에 생기고, 눌러 다시 열고, 닫으면 그 버튼으로 포커스가 돌아와요', async () => {
      await replayButton().waitFor();
      assert.match((await replayButton().innerText()).trim(), /설명 다시 보기/);
      await replayButton().focus();
      await a.keyboard.press('Enter');
      await waitPopup();
      assert.deepEqual(await server(), [CHAT + 1, 0, 0], '다시 보기는 서버 이벤트가 아니에요');
      await a.keyboard.press('Escape');
      await popup().waitFor({ state: 'detached' });
      assert.equal(await a.evaluate(() => document.activeElement?.matches?.('[data-pl="guide"] [data-act="popup"]')), true, '포커스 복귀');
    });

    it('키보드: Tab 이 팝업 안에서만 돌고, Enter · Esc · 확인 버튼으로 닫혀요', async () => {
      await replayButton().click();
      await waitPopup();
      for (let i = 0; i < 4; i++) {
        await a.keyboard.press('Tab');
        assert.equal(await focusInside(), true, `Tab ${i + 1}번째`);
      }
      await a.keyboard.press('Shift+Tab');
      assert.equal(await focusInside(), true, 'Shift+Tab');
      await a.keyboard.press('Enter');
      await popup().waitFor({ state: 'detached' });

      await replayButton().click();
      await waitPopup();
      await popup().locator('[data-popup="ok"]').click();
      await popup().waitFor({ state: 'detached' });

      await replayButton().click();
      await waitPopup();
      await a.keyboard.press('Escape');
      await popup().waitFor({ state: 'detached' });
      assert.deepEqual(await server(), [CHAT + 1, 0, 0]);
    });

    it('새로고침하면 자동으로 다시 뜨지 않고(버튼으로만), 다음 액션도 정상 진행해요', async () => {
      await a.reload({ waitUntil: 'domcontentloaded' });
      await waitPhase(a, 'play');
      await readyHotspot(a);
      await sleep(900);
      assert.equal(await popup().count(), 0, '새로고침 뒤에는 자동으로 뜨지 않아요');
      await replayButton().waitFor();
      await playAction(a, LAB, CHAT + 1);
      await waitPhase(a, 'sectionDone');
      assert.equal((await server())[0], CHAT + 2);
    });

    it('복습(읽기 전용) 중에는 자동으로 뜨지 않고, 가이드/프레임 막대의 "설명 다시 보기"로만 열려요', async () => {
      await continueFromScreen(a);
      await waitPhase(a, 'play'); // 3-1 (no intro)
      // go back to the step with the popup: 3-1-01 ← 2-1-01
      await a.locator('.pl-tool--prev').click();
      await a.waitForFunction(() => document.querySelector('.pl')?.dataset.phase === 'review');
      assert.match(await a.locator('.pl-reviewbar').innerText(), /복습 중이에요/);
      await sleep(500);
      assert.equal(await popup().count(), 0, '복습 중에는 자동으로 뜨지 않아요');
      assert.equal(await replayButton().count(), 1, '이 스텝에는 다시 보기 버튼이 있어요');
      await replayButton().click();
      await waitPopup();
      assert.deepEqual(await server(), [CHAT + 2, 0, 0], '복습 중 다시 보기도 서버 이벤트가 없어요');
      await popup().locator('[data-popup="ok"]').click();
      await popup().waitFor({ state: 'detached' });

      // folded guide: the frame bar carries the same button
      await a.locator('.pl-tool--guide').click();
      await a.waitForFunction(() => document.querySelector('.pl')?.dataset.guide === 'min');
      const tool = a.locator('.pl-tool--popup');
      assert.equal(await tool.isVisible(), true);
      await tool.click();
      await waitPopup();
      await a.keyboard.press('Escape');
      await popup().waitFor({ state: 'detached' });
      await a.locator('.pl-tool--guide').click();
      await a.waitForFunction(() => document.querySelector('.pl')?.dataset.guide === 'open');
      assert.equal(await a.locator('.pl-tool--popup').isVisible(), false, '안내가 펼쳐지면 가이드에 있어요');
      await a.locator('[data-pl="guide"] [data-act="resume"]').click();
      await waitPhase(a, 'play');
    });

    it('마지막 액션의 팝업은 완료 화면 위에 떠요 — 닫으면 완료 화면이에요', async () => {
      await readyHotspot(a);
      await hit(a);
      await waitPopup();
      await waitPhase(a, 'labDone');
      assert.match(await popup().innerText(), /마지막 액션의 팝업/);
      await dismissPopup(a);
      assert.equal(await a.locator('.pl-screen').isVisible(), true);
      assert.deepEqual(await server(), [FLAT.length, 0, 0], '끝까지 해도 오답/힌트는 0 — 팝업은 집계에 영향이 없어요');
    });

    it('폰(390px)에서는 바닥 시트로 뜨고, 비교는 세로로 쌓이고 확인 버튼이 보여요', async () => {
      await a.setViewportSize({ width: 390, height: 844 });
      await a.waitForTimeout(300);
      // the 채팅 popup again, from the read-only review of its step (on a phone the frame bar carries the button; the sheet is collapsed)
      await a.locator('.pl-screen [data-act="review-lab"]').click();
      await a.waitForFunction(() => document.querySelector('.pl')?.dataset.review === 'true');
      await a.evaluate(() => window.hlPlayer.reviewStep('2-1-01'));
      await a.waitForFunction(() => document.querySelector('.pl')?.dataset.phase === 'review');
      await a.locator('.pl-tool--popup').click();
      await waitPopup();
      await a.waitForTimeout(700); // the sheet slides up
      const panel = await popup().locator('.pl-popup__panel').boundingBox();
      const viewport = a.viewportSize();
      assert.ok(Math.abs(panel.y + panel.height - viewport.height) <= 2, `바닥에 붙어요 (${JSON.stringify(panel)})`);
      assert.ok(panel.width >= viewport.width - 2, '가로를 꽉 채워요');
      const xs = await popup().locator('.pl-compare__col').evaluateAll((cols) => cols.map((c) => Math.round(c.getBoundingClientRect().left)));
      assert.equal(new Set(xs).size, 1, '세로로 쌓여요');
      const ok = await popup().locator('[data-popup="ok"]').boundingBox();
      assert.ok(ok.y + ok.height <= viewport.height + 1 && ok.height >= 44, '확인 버튼이 보이고 누를 만큼 커요');
      await noOverflow('팝업 390 바닥 시트');
      await popup().locator('[data-popup="ok"]').click();
      await popup().waitFor({ state: 'detached' });
    });

    it('콘솔/페이지 오류가 없었어요', () => {
      const noise = /401|403|409|Failed to load resource/;
      const errors = [instructor, a].flatMap((page) => page.errors).filter((e) => !noise.test(e));
      assert.deepEqual(errors, [], errors.join('\n'));
    });
  });
}
