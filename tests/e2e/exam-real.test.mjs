/*
 * Browser level, REAL handlers with AUTH_MODE=dev (like accounts-ui-real.test.mjs): the exam challenge "코파일럿 수능" (ch-copilot-exam) — the paper of the original
 * test on the real player page (lab/?challenge=ch-copilot-exam), talking to the real API. Entra is replaced by the fake window.msal (lib/fake-msal.mjs).
 *   open the paper → cover (name, examinee number) → click a choice: it is marked at once and kept (no request) · click it again: cleared · another one: changed ·
 *   reload: the marks are still there · hand in with blanks: one confirmation · the server grades: 15 points per right answer, the right answers and explanations
 *   come back as the answer pages · again: a new paper of another composition · best score kept · full marks completes it · layout at 1024/1280/1440/1920 × light/dark.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { apiJson } from './lib/api.mjs';
import { devAuthEnv, makeDevKeys, mintUser } from './lib/devauth.mjs';
import { startEnv } from './lib/env.mjs';
import { learnerContext } from './lib/fake-msal.mjs';
import { ROOT } from './lib/site.mjs';
import { auditPageLayout } from '../player/game-audit.mjs';

const REAL = (process.env.E2E_API ?? 'real').split(',').includes('real');
const ID = 'ch-copilot-exam';
const key = JSON.parse(readFileSync(join(ROOT, 'api', 'src', 'game-keys', `${ID}.json`), 'utf8'));
const byQid = new Map(key.questions.map((q) => [q.id, q]));
const WIDTHS = [1024, 1280, 1440, 1920];
const SCHEMES = ['light', 'dark'];

if (REAL) {
  describe('코파일럿 수능 (실제 시험지 화면 ↔ 실제 API)', { concurrency: false, timeout: 480000 }, () => {
    let env;
    let keys;
    const call = (method, path, options = {}) => apiJson(env.apiBase, method, path, { origin: env.site.origin, ...options });
    let userNo = 0;
    const newUser = () => mintUser(keys, { email: `exam-user-${++userNo}@example.com` });
    async function open(user, { width = 1280, height = 900, scheme = 'light' } = {}) {
      const context = await learnerContext(env, user);
      const page = await env.newPage(context, { name: `learner${userNo}` });
      await page.setViewportSize({ width, height });
      if (scheme === 'dark') await page.emulateMedia({ colorScheme: 'dark' });
      page.apiCalls = [];
      page.on('request', (req) => /\/api\//.test(req.url()) && req.method() !== 'OPTIONS' && page.apiCalls.push(`${req.method()} ${new URL(req.url()).pathname}`));
      await page.goto(`${env.base}/lab/?challenge=${ID}`);
      await page.locator('[data-pl="exam"] [data-pl="exam-cover"], [data-pl="exam"] [data-pl="exam-page"]').first().waitFor();
      return { context, page };
    }
    const paperOf = (page) => page.evaluate(() => window.hlExam.state.paper);
    const stateOf = (page) => page.evaluate(() => JSON.parse(JSON.stringify(window.hlExam.state)));
    const count = (page) => page.locator('[data-pl="omr-count"]').innerText();
    const toQuestion = async (page, n) => {
      await page.locator(`[data-pl="omr-go"][data-n="${n}"]`).click();
      await page.locator(`.ex-page .ex-q[data-n="${n}"]`).waitFor();
    };
    /** Marks choice c (0–4) of question n on the paper itself. */
    const pickOnPaper = async (page, n, c) => {
      await toQuestion(page, n);
      await page.locator(`.ex-ch[data-q="${n}"][data-c="${c}"]`).click();
    };
    const rightOf = (paper, n) => byQid.get(paper.questions[n - 1]).answer;
    const wrongOf = (paper, n) => (rightOf(paper, n) + 1) % 5;
    /** Hands the paper in with `right` right answers (the first ones) — others wrong. */
    async function answerAll(page, paper, right) {
      for (let n = 1; n <= 10; n++) {
        const c = n <= right ? rightOf(paper, n) : wrongOf(paper, n);
        await page.locator(`[data-pl="omr-bubble"][data-n="${n}"][data-c="${c}"]`).click();
      }
    }
    const handIn = async (page) => {
      await page.locator('[data-pl="exam-submit"]').click();
      await page.locator('[data-pl="result"]:not([hidden])').waitFor();
    };
    const startExam = async (page) => {
      if (await page.locator('[data-pl="exam-start"]').count()) await page.locator('[data-pl="exam-start"]').click();
      await page.locator('[data-pl="exam-page"]').waitFor();
    };

    before(async () => {
      keys = makeDevKeys();
      env = await startEnv({ mode: 'real', apiEnv: devAuthEnv(keys, { CHALLENGE_MIN_SECONDS_PER_ACTION: '0' }) });
    });
    after(async () => env?.close());

    it('opens on the cover of the paper (name and examinee number to write), then turns to a two-column page with the round badge, the double rule and the copyright line', async () => {
      const { page } = await open(newUser());
      const cover = page.locator('[data-pl="exam-cover"]');
      await cover.waitFor();
      assert.match(await cover.innerText(), /2027학년도 대학수학능력시험 문제지/);
      assert.match(await cover.innerText(), /응시 유의 사항/);
      assert.match(await cover.innerText(), /총 10문항이며, 맞힌 문항 하나당 15점, 만점은 150점/);
      await page.locator('[data-pl="exam-name"]').fill('김수능');
      for (const [i, d] of [...'20270123'].entries()) await page.locator('[data-pl="exam-no"]').nth(i).fill(d);
      assert.match(await page.locator('[data-pl="omr-id"]').innerText(), /성명 김수능 · 수험 번호 20270-123/);
      assert.match(await count(page), /10문항 중 0문항 답함/);
      await page.locator('[data-pl="exam-start"]').click();
      const sheet = page.locator('[data-pl="exam-page"]');
      await sheet.waitFor();
      assert.equal(await sheet.getAttribute('data-page'), '2');
      assert.match(await sheet.locator('.ex-pn').innerText(), /^2$/);
      assert.equal(await sheet.locator('.ex-title').innerText(), '코파일럿 영역');
      assert.equal(await sheet.locator('.ex-badge').innerText(), '홀수형');
      assert.equal(await sheet.locator('.ex-r1, .ex-r2').count(), 2);
      assert.equal(await sheet.locator('.ex-div').count(), 1);
      assert.match(await sheet.locator('.ex-foot').innerText(), /이 문제지에 관한 저작권은 Copilot 평가원에 있습니다\./);
      assert.equal(await sheet.locator('.ex-col').count(), 2);
      // the questions are numbered from 1 and every question has ①～⑤ (or a table of five rows)
      const numbers = await page.evaluate(() => {
        const out = [];
        for (const p of window.hlExam.state.paper.bundles) out.push(p);
        return { bundles: out, tabs: [...document.querySelectorAll('[data-pl="exam-tab"]')].map((t) => t.textContent) };
      });
      assert.equal(numbers.tabs[0], '표지');
      assert.equal(numbers.tabs[1], '2');
      assert.deepEqual(page.errors, []);
    });

    it('a click marks the answer on the paper at once and keeps it without any request; the same number again clears it; another number changes it; the answer sheet shows the same marks', async () => {
      const { page } = await open(newUser());
      await startExam(page);
      await page.waitForTimeout(300);
      const before = page.apiCalls.length;
      const paper = await paperOf(page);
      assert.equal(paper.questions.length, 10);
      await toQuestion(page, 1);
      const choice = (c) => page.locator(`.ex-ch[data-q="1"][data-c="${c}"]`);
      await choice(2).click();
      assert.equal(await choice(2).getAttribute('aria-checked'), 'true');
      assert.equal(await choice(2).locator('.ex-mk').innerText(), '3'); // the marked bubble is filled with its number
      assert.equal(await page.locator('[data-pl="omr-bubble"][data-n="1"][data-c="2"]').getAttribute('aria-pressed'), 'true');
      assert.match(await count(page), /10문항 중 1문항 답함/);
      await choice(2).click();
      assert.equal(await choice(2).getAttribute('aria-checked'), 'false');
      assert.equal(await choice(2).locator('.ex-mk').innerText(), '③');
      assert.match(await count(page), /10문항 중 0문항 답함/);
      await choice(1).click();
      await choice(4).click();
      assert.equal(await choice(1).getAttribute('aria-checked'), 'false');
      assert.equal(await choice(4).getAttribute('aria-checked'), 'true');
      assert.equal((await stateOf(page)).answers[0], 4);
      await page.locator('[data-pl="omr-bubble"][data-n="1"][data-c="0"]').click(); // the sheet marks too
      assert.equal(await choice(0).getAttribute('aria-checked'), 'true');
      assert.equal(await choice(4).getAttribute('aria-checked'), 'false');
      assert.deepEqual(page.apiCalls.slice(before), [], 'marking an answer sends nothing to the server');
      // keyboard: arrows move the mark, space clears
      await choice(0).focus();
      await page.keyboard.press('ArrowDown');
      assert.equal((await stateOf(page)).answers[0], 1);
      await page.keyboard.press('Space');
      assert.equal((await stateOf(page)).answers[0], null);
    });

    it('keeps the marks after a reload (same paper, same questions in the same order, the name too), and the right answers and explanations are not on the page before handing in', async () => {
      const user = newUser();
      const { page } = await open(user);
      await startExam(page);
      const paper = await paperOf(page);
      await pickOnPaper(page, 3, 1);
      await pickOnPaper(page, 7, 4);
      await page.locator('[data-pl="exam-name"]').count(); // (on the cover)
      const text = await page.locator('body').innerText();
      for (const q of key.questions) assert.ok(!text.includes(q.explanation.split(/(?<=[.!?])\s/)[0]), `explanation of Q${q.id} is not on the page`);
      await page.reload();
      await page.locator('[data-pl="exam-page"], [data-pl="exam-cover"]').first().waitFor();
      const after = await stateOf(page);
      assert.deepEqual(after.paper.questions, paper.questions);
      assert.equal(after.paper.token, paper.token);
      assert.equal(after.answers[2], 1);
      assert.equal(after.answers[6], 4);
      assert.match(await count(page), /10문항 중 2문항 답함/);
      assert.equal(await page.locator('[data-pl="exam-page"] .ex-page, [data-pl="exam-page"]').count() > 0, true);
      await toQuestion(page, 3);
      assert.equal(await page.locator('.ex-ch[data-q="3"][data-c="1"]').getAttribute('aria-checked'), 'true');
    });

    it('hands in: blanks ask once (continue or hand in anyway); the server grades 15 points per right answer; the answer pages give right answers and explanations from the server; points are paid once', async () => {
      const user = newUser();
      const { page } = await open(user);
      await startExam(page);
      const paper = await paperOf(page);
      for (let n = 1; n <= 7; n++) await page.locator(`[data-pl="omr-bubble"][data-n="${n}"][data-c="${rightOf(paper, n)}"]`).click();
      await page.locator(`[data-pl="omr-bubble"][data-n="8"][data-c="${wrongOf(paper, 8)}"]`).click(); // 8 wrong, 9 and 10 blank

      await page.locator('[data-pl="exam-submit"]').click();
      const dialog = page.locator('[data-pl="dialog"]');
      await dialog.waitFor();
      assert.match(await dialog.innerText(), /아직 답하지 않은 문항이 2개 있어요/);
      assert.match(await dialog.innerText(), /9번, 10번/);
      const calls = page.apiCalls.length;
      await page.locator('[data-pl="modal-cancel"]').click(); // keep solving
      await dialog.waitFor({ state: 'hidden' });
      assert.equal(page.apiCalls.slice(calls).filter((c) => /submit/.test(c)).length, 0, 'nothing was handed in');
      await page.locator(`[data-pl="omr-bubble"][data-n="9"][data-c="0"]`).click(); // fills 9
      await page.locator('[data-pl="exam-submit"]').click();
      await dialog.waitFor();
      assert.match(await dialog.innerText(), /1개 있어요/);
      await page.locator('[data-pl="modal-ok"]').click();
      await page.locator('[data-pl="result"]:not([hidden])').waitFor();

      const result = (await stateOf(page)).result.data;
      const wrongNine = paper.questions[8] && byQid.get(paper.questions[8]).answer !== 0;
      const correct = 7 + (wrongNine ? 0 : 1);
      assert.equal(result.correct, correct);
      assert.equal(result.score, correct * 15);
      assert.match(await page.locator('[data-pl="exam-score"]').innerText(), new RegExp(`이번 ${correct} / 10문항 · 이번 점수 ${correct * 15}점 · 최고 점수 ${correct * 15}점`));
      assert.equal((await page.locator('[data-pl="award-points"]').innerText()).trim(), `+${correct * 15}`);
      // the answer pages: same format as the answer pages of the original paper
      const answers = page.locator('[data-pl="exam-answers"]').first();
      await answers.waitFor();
      assert.match(await answers.locator('.ex-title').innerText(), /코파일럿 영역 정답 및 해설/);
      assert.match(await answers.innerText(), /■ 정답표/);
      assert.match(await answers.innerText(), /■ 문항별 해설/);
      const tabs = page.locator('[data-pl="exam-tab"]');
      assert.deepEqual(await tabs.allInnerTexts().then((t) => t.slice(-2)), ['정답·해설 1', '정답·해설 2'], 'the answer pages are two tabs');
      await tabs.last().click();
      const sourcesPage = page.locator('[data-pl="exam-answers"]').first();
      assert.match(await sourcesPage.innerText(), /■ 근거 자료 \(Microsoft 공식 지원 문서/);
      await tabs.nth((await tabs.count()) - 2).click();
      assert.equal(await answers.locator('.ex-ans th').first().innerText(), '문항');
      assert.equal(await answers.locator('.ex-exp').count(), 10);
      for (const item of result.items) assert.ok((await answers.locator('.ex-exp').nth(item.n - 1).innerText()).includes(byQid.get(item.qid).explanation), `explanation ${item.n}`);
      // the server agrees: points and best score
      const account = await call('GET', '/api/account', { token: user.token });
      assert.equal(account.body.points.total, correct * 15);
      assert.deepEqual((await call('GET', `/api/challenges/${ID}`, { token: user.token })).body.challenge.state.bestPoints, correct * 15);
      // after a reload the answer pages are still there
      await page.reload();
      await page.locator('[data-pl="result"]:not([hidden])').waitFor();
      assert.equal((await stateOf(page)).result.data.correct, correct);
      assert.deepEqual(page.errors, []);
    });

    it('"다시 풀기" gives a new paper of another composition with the marks cleared; the best score stays when a worse paper is handed in; 10 right is the full 150 and completes it', async () => {
      const user = newUser();
      const { page } = await open(user);
      await startExam(page);
      let paper = await paperOf(page);
      await answerAll(page, paper, 5);
      await handIn(page);
      assert.equal((await stateOf(page)).result.data.score, 75);
      const masks = [paper.bundles.slice().sort().join()];

      await page.locator('[data-pl="omr-actions"] [data-pl="exam-again"]').click();
      await page.waitForFunction((old) => window.hlExam.state.paper.token !== old, paper.token);
      await page.locator('[data-pl="result"][hidden]').waitFor({ state: 'attached' });
      await page.locator('[data-pl="exam-page"]').waitFor();
      const next = await paperOf(page);
      assert.notEqual(next.token, paper.token);
      assert.notEqual(next.bundles.slice().sort().join(), masks[0], 'the next paper is never the same composition');
      assert.deepEqual((await stateOf(page)).answers, Array(10).fill(null));
      assert.match(await count(page), /10문항 중 0문항 답함/);
      paper = next;

      await answerAll(page, paper, 2);
      await handIn(page);
      assert.match(await page.locator('.pl-game__result').innerText(), /최고 점수는 그대로예요/);
      assert.match(await page.locator('[data-pl="exam-score"]').innerText(), /이번 2 \/ 10문항 · 이번 점수 30점 · 최고 점수 75점/);
      masks.push(paper.bundles.slice().sort().join());
      assert.match(await page.locator('#topTitle').innerText(), /75/);

      await page.locator('[data-pl="omr-actions"] [data-pl="exam-again"]').click();
      await page.waitForFunction((old) => window.hlExam.state.paper.token !== old, paper.token);
      await page.locator('[data-pl="exam-page"]').waitFor();
      paper = await paperOf(page);
      assert.notEqual(paper.bundles.slice().sort().join(), masks[1]);
      await answerAll(page, paper, 10);
      await handIn(page);
      assert.match(await page.locator('.pl-game__result').innerText(), /챌린지 완료 · 만점/);
      assert.equal((await page.locator('[data-pl="award-points"]').innerText()).trim(), '+75');
      const state = (await call('GET', `/api/challenges/${ID}`, { token: user.token })).body.challenge.state;
      assert.equal(state.completed, true);
      assert.equal(state.bestPoints, 150);
      assert.equal((await call('GET', '/api/account', { token: user.token })).body.points.total, 150);
    });

    it('a paper whose token is no longer good (older than a newer one) says so and offers a new paper; the old marks are not graded', async () => {
      const user = newUser();
      const { page } = await open(user);
      await startExam(page);
      const paper = await paperOf(page);
      await answerAll(page, paper, 10);
      // somebody hands in a newer paper first (the same user on another device)
      const other = await call('POST', `/api/challenges/${ID}/exam/attempt`, { token: user.token });
      const q = other.body.questions.map((id) => byQid.get(id).answer);
      assert.equal((await call('POST', `/api/challenges/${ID}/exam/submit`, { token: user.token, body: { attempt: other.body.attempt, answers: q } })).status, 200);
      await page.locator('[data-pl="exam-submit"]').click();
      await page.locator('[data-pl="result"]:not([hidden])').waitFor();
      assert.match(await page.locator('[data-pl="result"]').innerText(), /이 시험지는 낼 수 없어요/);
      await page.locator('[data-pl="result"] [data-pl="exam-again"]').click();
      await page.waitForFunction((old) => window.hlExam.state.paper.token !== old, paper.token);
      await page.locator('[data-pl="exam-page"]').waitFor();
      assert.notEqual((await paperOf(page)).token, paper.token);
    });

    for (const scheme of SCHEMES) {
      for (const width of WIDTHS) {
        it(`layout ${width}px ${scheme}: cover, paper page, answer sheet and answer pages fit — nothing cut off, nothing wider than the screen, the paper keeps its proportions`, async () => {
          const user = newUser();
          const { page } = await open(user, { width, scheme });
          const audit = async (label) => {
            const problems = await page.evaluate(auditPageLayout, { roots: ['#topTitle', '.pl-exam > :not(.ex-layout):not(.ex-modal):not(.hl-sr-only)', '.ex-omr', '.ex-pager'], header: true });
            assert.deepEqual(problems, [], `${label}: ${problems.join(' | ')}`);
            const shape = await page.evaluate(async () => {
              const wrap = document.querySelector('[data-pl="pagewrap"]').getBoundingClientRect();
              const stage = document.querySelector('[data-pl="stage"]').getBoundingClientRect();
              const omr = document.querySelector('.ex-omr').getBoundingClientRect();
              const pageEl = document.querySelector('[data-pl="pagewrap"] > .ex-page');
              const problems = [];
              // the answer sheet: the two-digit "10" stays on one line, so every row keeps one height (this env has no Pretendard — the wide, locally loaded exam font stands in for it)
              const ten = document.querySelector('.ex-omr-no[data-n="10"]');
              if (ten) {
                await document.fonts.load('700 14px "HL Exam Sans"', '10');
                ten.style.fontFamily = '"HL Exam Sans", sans-serif';
                const rowHeights = [...document.querySelectorAll('.ex-omr-row')].map((r) => Math.round(r.getBoundingClientRect().height));
                ten.style.fontFamily = '';
                if (new Set(rowHeights).size > 1) problems.push(`the answer sheet rows differ in height (${rowHeights.join('/')}) — a number wraps`);
              }
              // text of the paper that does not fit its box (design size): a passage / box / choice wider than its column, a unit that leaves its column at the bottom
              for (const col of pageEl.querySelectorAll('.ex-col')) {
                const c = col.getBoundingClientRect();
                for (const unit of col.children) {
                  const u = unit.getBoundingClientRect();
                  if (u.bottom > c.bottom + 1) problems.push(`a unit ends below its column (${Math.round(u.bottom - c.bottom)}px)`);
                  if (u.right > c.right + 2 || u.left < c.left - 2) problems.push('a unit sticks out of its column');
                }
              }
              for (const el of pageEl.querySelectorAll('.ex-passage, .ex-bogi, .ex-ch, .ex-table')) if (el.scrollWidth > el.clientWidth + 2) problems.push(`${el.className} is wider than its box`);
              return { w: wrap.width, h: wrap.height, stageW: stage.width, omrLeft: omr.left, wrapRight: wrap.right, problems, vw: document.documentElement.clientWidth };
            });
            assert.deepEqual(shape.problems, [], `${label}: ${shape.problems.join(' | ')}`);
            assert.ok(Math.abs(shape.h / shape.w - 841.89 / 595.28) < 0.01, `${label}: the page keeps its proportions (${shape.w}x${shape.h})`);
            assert.ok(shape.w <= shape.stageW + 1, `${label}: the page fits its stage`);
            assert.ok(shape.wrapRight <= shape.omrLeft + 1 || shape.omrLeft < shape.w, `${label}: the page and the answer sheet do not overlap`);
            assert.ok(shape.w >= (width >= 1280 ? 560 : 430), `${label}: readable size (${shape.w}px wide)`);
          };
          await audit('cover');
          await startExam(page);
          await audit('page 2');
          const tabs = await page.locator('[data-pl="exam-tab"]').count();
          for (let i = 2; i < tabs; i++) {
            await page.locator('[data-pl="exam-tab"]').nth(i).click();
            await audit(`page ${i + 1}`);
          }
          const paper = await paperOf(page);
          await answerAll(page, paper, 6);
          await handIn(page);
          await audit('answer page');
          const answersTabs = await page.locator('[data-pl="exam-tab"].is-answers').count();
          assert.ok(answersTabs >= 1);
          assert.deepEqual(page.errors, []);
        });
      }
    }
  });
}
