/*
 * Browser level, REAL handlers with AUTH_MODE=dev: the real challenge hub (challenges/) and the real instructor challenge mode (admin/?mode=challenge)
 * talk to the real API. Entra itself is replaced by a tiny fake `window.msal` (tests/e2e/lib/fake-msal.mjs; auth.js uses an existing window.msal) that hands
 * out a dev-signed access token, so the whole frontend path — auth.js (entra implementation) → api-client (Bearer, CORS preflights incl. PATCH/DELETE) → handlers —
 * runs unchanged. NOT covered here (needs a real tenant): the Microsoft sign-in redirect itself, see docs/integration.md "Phase 2 통합".
 */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { after, before, describe, it } from 'node:test';
import { formatDecimal, formatDuration, formatNumber } from '../../admin/report-model.js';
import { apiJson } from './lib/api.mjs';
import { devAuthEnv, makeDevKeys, mintUser, signUserToken } from './lib/devauth.mjs';
import { startEnv } from './lib/env.mjs';
import { AUTH_CFG, learnerContext } from './lib/fake-msal.mjs';
import { callApi, instructorLogin, sleep, until } from './lib/ui.mjs';

const REAL = (process.env.E2E_API ?? 'real').split(',').includes('real');
const CH = 'ch-ok';
const SEQ = [['1-1-01', 0], ['1-1-02', 0], ['1-1-02', 1], ['1-1-03', 0], ['1-1-04', 0]];
const MIN_RUN_MS = 3400;

if (REAL) {
  describe('실제 허브/관리자 화면 ↔ 실제 핸들러 (AUTH_MODE=dev, 가짜 MSAL)', { concurrency: false, timeout: 280000 }, () => {
    let env;
    let keys;
    let adminToken;
    const call = (method, path, options = {}) => apiJson(env.apiBase, method, path, { origin: env.site.origin, ...options });
    const asAdmin = (method, path, body) => call(method, path, { token: adminToken, body });
    const send = (user, i, event = 'action') => call('POST', `/api/challenges/${CH}/progress`, { token: user.token, body: { stepId: SEQ[i][0], actionIndex: SEQ[i][1], event } });
    const points = async (user) => (await call('GET', '/api/account', { token: user.token })).body.points;
    const nickname = async (user, value) => call('PATCH', '/api/account', { token: user.token, body: { nickname: value } });
    /** A page in a browser context whose config.js has the Entra auth block and whose MSAL is the fake (lib/fake-msal.mjs). */
    async function learnerPage(user, options = {}) {
      const context = await learnerContext(options.e ?? env, user, options);
      const page = await (options.e ?? env).newPage(context, { name: 'learner' });
      return { context, page };
    }
    const openHub = async (page, e = env) => {
      await page.goto(`${e.base}/challenges/`);
      await page.locator('#list[aria-busy="false"]').waitFor();
    };
    const card = (page) => page.locator(`[data-challenge="${CH}"]`);

    before(async () => {
      keys = makeDevKeys();
      env = await startEnv({ mode: 'real', ext: true, apiEnv: devAuthEnv(keys) });
      const login = await call('POST', '/api/admin/login', { body: { key: env.adminKey } });
      adminToken = login.body.token;
    });
    after(async () => env?.close());

    describe('챌린지 허브 (사용자 토큰으로 실제 API 호출)', () => {
      const user = () => mine;
      let mine;
      let page;
      let startedAt = 0;

      before(async () => {
        mine = mintUser(keys, { email: 'hub-user@example.com' });
        ({ page } = await learnerPage(mine));
      });

      it('처음 들어오면 닉네임을 묻고, 저장하면 서버에 반영돼요 (PATCH 사전 요청 포함) — 상태 카드는 "시작 전", 포인트 0', async () => {
        await openHub(page);
        const dialog = page.locator('.kit-modal');
        await dialog.getByText('닉네임을 정해 볼까요?').waitFor();
        await dialog.getByText('기념품을 받을 때 말씀해 주실 닉네임으로 정해 주세요.').waitFor();
        await dialog.locator('[name="nickname"]').fill('민지');
        await dialog.locator('[type="submit"]').click();
        await dialog.waitFor({ state: 'detached' });
        await until(async () => (await call('GET', '/api/account', { token: mine.token })).body.user.nickname === '민지', { message: '서버 닉네임' });
        assert.match(await page.locator('#userBtn').innerText(), /민지/);
        assert.equal(await card(page).getAttribute('data-state'), 'not_started');
        assert.match(await card(page).innerText(), /합성 챌린지/);
        const log = await page.evaluate(() => window.__msalLog);
        assert.ok(log.some(([kind, clientId, authority]) => kind === 'new' && clientId === AUTH_CFG.clientId && authority === AUTH_CFG.authority), 'auth.js 가 설정대로 MSAL 을 만들어요');
        assert.ok(log.some(([kind, scopes]) => kind === 'token' && scopes === AUTH_CFG.scopes.join(' ')), '호출마다 API 범위로 토큰을 받아요');
      });

      it('다른 사람이 쓰는 닉네임이면 대화상자가 닫히지 않고 쉬운 안내가 뜨고, 입력한 이름이 남고 입력칸에 포커스가 가요', async () => {
        const other = mintUser(keys, { email: 'hub-user-2@example.com' });
        const { page: otherPage } = await learnerPage(other);
        await openHub(otherPage);
        const dialog = otherPage.locator('.kit-modal');
        await dialog.getByText('닉네임을 정해 볼까요?').waitFor();
        const input = dialog.locator('[name="nickname"]');
        await input.fill('민지');
        await dialog.locator('[type="submit"]').click();
        await dialog.locator('.kit-modal__error.is-on').waitFor();
        assert.match(await dialog.locator('.kit-modal__error').innerText(), /이미 다른 분이 쓰고 있는 닉네임이에요\. 다른 닉네임을 입력해 주세요\./);
        assert.equal(await input.inputValue(), '민지');
        assert.equal(await otherPage.evaluate(() => document.activeElement?.getAttribute('name')), 'nickname');
        assert.equal((await call('GET', '/api/account', { token: other.token })).body.user.nickname, null);
        await input.fill('도윤');
        await dialog.locator('[type="submit"]').click();
        await dialog.waitFor({ state: 'detached' });
        assert.equal((await call('GET', '/api/account', { token: other.token })).body.user.nickname, '도윤');
        assert.deepEqual(otherPage.errors, []);
      });

      it('진행 중이면 허브 카드가 "n 단계 중 m 단계"로 바뀌어요 (서버 진도가 그대로 보여요)', async () => {
        assert.equal((await send(user(), 0)).status, 200);
        startedAt = Date.now();
        assert.equal((await send(user(), 1)).status, 200);
        await page.reload();
        await page.locator('#list[aria-busy="false"]').waitFor();
        assert.equal(await card(page).getAttribute('data-state'), 'in_progress');
        assert.match(await card(page).innerText(), /5 단계 중 2 단계/);
      });

      it('완주하면 카드가 "완료했어요 · +50"이고 내 포인트 칩이 50이에요 (포인트는 서버 장부 그대로)', async () => {
        await sleep(Math.max(0, MIN_RUN_MS - (Date.now() - startedAt)));
        for (const i of [2, 3]) assert.equal((await send(user(), i)).status, 200);
        const last = await send(user(), 4);
        assert.equal(last.body.completion.awarded, true);
        await page.reload();
        await page.locator('#list[aria-busy="false"]').waitFor();
        assert.equal(await card(page).getAttribute('data-state'), 'completed');
        assert.match(await card(page).innerText(), /완료했어요\s*·\s*\+50/);
        assert.match(await page.locator('#userBtn').innerText(), /50/);
        assert.deepEqual(await points(user()), { total: 50, challengesCompleted: 1 });
      });

      it('"로그아웃"은 MSAL 로그아웃으로 이어지고, 로그인 화면으로 돌아와요', async () => {
        await page.locator('#userBtn').click();
        await page.locator('#userMenu [data-act="logout"]').click();
        await page.waitForURL('**/login/**');
        assert.ok(page.url().startsWith(`${env.base}/login/`));
      });

      it('콘솔/페이지 오류가 없었어요', () => assert.deepEqual(page.errors, []));
    });

    describe('본인 계정 삭제 금지와 토큰 오류 복구', () => {
      it('허브 내 메뉴에 계정 삭제가 없고, (옛 화면처럼) 브라우저에서 DELETE 해도 403 이며 서버 기록은 그대로예요', async () => {
        const user = mintUser(keys, { email: 'keep-me@example.com' });
        await nickname(user, '남을사람');
        const { page } = await learnerPage(user);
        await openHub(page);
        await page.locator('#userBtn').click();
        const menu = await page.locator('#userMenu').innerText();
        assert.match(menu, /닉네임 바꾸기[\s\S]*로그아웃/);
        assert.doesNotMatch(menu, /삭제/);
        assert.equal(await page.locator('#userMenu [data-act="delete"]').count(), 0);

        const old = await page.evaluate(async ({ apiBase, token }) => {
          const res = await fetch(`${apiBase}/api/account`, { method: 'DELETE', headers: { Accept: 'application/json', Authorization: `Bearer ${token}` } });
          return { status: res.status, body: await res.json() };
        }, { apiBase: env.apiBase, token: user.token });
        assert.deepEqual([old.status, old.body.code, old.body.error], [403, 'account_delete_disabled', '계정 삭제는 운영자가 도와드려요.'], 'CORS 를 지나 브라우저에서도 쉬운 한국어 문구가 읽혀요');
        assert.equal((await asAdmin('GET', `/api/admin/users/${user.oid}`)).status, 200, '서버 기록이 그대로예요');
        assert.equal((await call('GET', '/api/account', { token: user.token })).body.user.nickname, '남을사람');

        await openHub(page);
        assert.match(await page.locator('#userBtn').innerText(), /남을사람/, '로그인 상태도 그대로예요');
        assert.equal((await asAdmin('DELETE', `/api/admin/users/${user.oid}`)).status, 204, '관리자 삭제는 계속 돼요');
        assert.equal((await asAdmin('GET', `/api/admin/users/${user.oid}`)).status, 404);
      });

      it('만료된 토큰 → 401 → 로그인 화면(?reason=expired) 으로 보내요', async () => {
        const user = mintUser(keys);
        const { page } = await learnerPage(user, { token: signUserToken(keys, { oid: user.oid, ttlSec: -600 }) });
        await page.goto(`${env.base}/challenges/`);
        await page.waitForURL('**/login/**reason=expired**');
      });

      it('역할이 다른 토큰(관리자 토큰) → 403 forbidden 도 같은 복구 경로(401 처럼)예요', async () => {
        const user = mintUser(keys);
        const { page } = await learnerPage(user, { token: adminToken });
        await page.goto(`${env.base}/challenges/`);
        await page.waitForURL('**/login/**reason=expired**');
      });

      it('브라우저의 실제 api-client 로: 에러 모양(409 expected/snapshot · 403→401 + hl:unauthorized) 이 계약과 같아요', async () => {
        const user = mintUser(keys);
        const { page } = await learnerPage(user);
        await page.goto(`${env.base}/challenges/`);
        await page.locator('#list[aria-busy="false"]').waitFor();
        const stale = await callApi(page, env.base, (api) => api.challenges.progress('ch-ok', { stepId: '1-1-03', actionIndex: 0, event: 'action' }));
        assert.deepEqual([stale.ok, stale.status, stale.code], [false, 409, 'cursor_mismatch']);
        assert.deepEqual(stale.data.expected, { sectionId: '1-1', stepId: '1-1-01', actionIndex: 0 });
        assert.equal(stale.data.snapshot.challenge.id, CH);

        const wrongRole = await page.evaluate(async ({ base, adminToken: t }) => {
          const { api } = await import(`${base}/assets/js/shared/api-client.js`);
          let event = null;
          window.addEventListener('hl:unauthorized', (e) => (event = e.detail), { once: true });
          api.auth.setTokenProvider(async () => t);
          try {
            await api.account.get();
            return { ok: true };
          } catch (error) {
            return { ok: false, status: error.status, code: error.code, event };
          } finally {
            api.auth.setTokenProvider(null);
          }
        }, { base: env.base, adminToken });
        assert.deepEqual(wrongRole, { ok: false, status: 401, code: 'unauthorized', event: { role: 'user' } });
      });
    });

    describe('강사 챌린지 모드 (/admin/?mode=challenge)', () => {
      let admin;
      let done;
      let mid;
      let fresh;
      const rows = () => admin.locator('.adm-ch-item');

      before(async () => {
        done = mintUser(keys, { email: 'ui-done@example.com' });
        mid = mintUser(keys, { email: 'ui-mid@example.com' });
        fresh = mintUser(keys, { email: 'ui-new@example.com' });
        await nickname(done, '완주자');
        await nickname(mid, '중간');
        await call('GET', '/api/account', { token: fresh.token });
        await send(done, 0);
        const startedAt = Date.now();
        for (const i of [1]) await send(done, i);
        await send(mid, 0);
        await send(mid, 1);
        await send(mid, 0, 'miss').catch(() => null);
        await sleep(Math.max(0, MIN_RUN_MS - (Date.now() - startedAt)));
        for (const i of [2, 3, 4]) assert.equal((await send(done, i)).status, 200);
        const context = await env.newContext({ viewport: { width: 1280, height: 900 } });
        admin = await env.newPage(context, { name: 'admin' });
        await instructorLogin(admin, env.base, env.adminKey);
        await admin.goto(`${env.base}/admin/?mode=challenge`);
        await admin.locator('#chSearch').waitFor();
        await admin.locator('[data-f="rows"] .adm-ch-item').first().waitFor();
      });

      it('요약 타일과 챌린지 카드가 서버 통계와 같은 숫자를 보여 줘요', async () => {
        const stats = (await asAdmin('GET', '/api/admin/challenges/stats')).body;
        const ch = stats.challenges.find((c) => c.id === CH);
        const tile = (id) => admin.locator(`[data-tile="${id}"]`).innerText();
        assert.match(await tile('users'), new RegExp(`\\b${stats.users.total}\\b`));
        assert.match(await tile('completions'), new RegExp(`\\b${ch.completed}\\b`));
        assert.match(await tile('points'), new RegExp(`\\b${stats.pointsDistribution.totalPointsAwarded}\\b`));
        assert.match(await admin.locator('[data-f="cards"]').innerText(), /합성 챌린지/);
      });

      it('사용자 목록: 전체 수 = 서버 matched, 검색하면 이메일/닉네임으로 좁혀져요', async () => {
        const matched = (await asAdmin('GET', '/api/admin/users?limit=1')).body.matched;
        await until(async () => (await rows().count()) === matched, { message: `행 ${matched}개` });
        await admin.locator('#chSearch').fill('ui-done');
        await until(async () => (await rows().count()) === 1 && /ui-done@example\.com/.test(await rows().first().innerText()), { message: '검색 결과: ui-done 1명' });
        const text = await rows().first().innerText();
        assert.match(text, /완주자/);
        assert.match(text, /ui-done@example\.com/);
        assert.match(text, /50/);
      });

      it('상세 서랍: 챌린지별 진행/완료, "진행 초기화 + 포인트 회수"가 서버에 반영돼요', async () => {
        await rows().first().locator('[data-open]').click();
        const drawer = admin.locator('.adm-ch-drawer__panel');
        await drawer.waitFor();
        await drawer.locator(`li[data-cid="${CH}"]`).waitFor();
        assert.match(await drawer.innerText(), /50점/);
        assert.match(await drawer.innerText(), /완료 1개/);
        await drawer.locator(`[data-cid="${CH}"] [data-act="reset"]`).click();
        const dialog = admin.locator('.kit-modal');
        await dialog.locator('[name="revokePoints"]').check();
        await dialog.locator('[type="submit"]').click();
        await dialog.waitFor({ state: 'detached' });
        assert.deepEqual(await points(done), { total: 0, challengesCompleted: 0 });
        await until(async () => /0점/.test(await drawer.innerText()) && /완료 0개/.test(await drawer.innerText()), { message: '서랍이 회수 결과를 보여요' });
        await admin.keyboard.press('Escape');
        await drawer.waitFor({ state: 'detached' });
      });

      it('상품 수령 체크 + 메모: 실제 API 에 저장돼서 새로고침 후에도 그대로이고, 사용자(수강생) 응답에는 없어요', async () => {
        const MEMO = '현장 수령 · 팀원 대리 010-1234-5678';
        const search = async (text, email) => {
          await admin.locator('#chSearch').fill(text);
          await until(async () => (await rows().count()) === 1 && new RegExp(email.replace('.', '\\.')).test(await rows().first().innerText()), { message: `검색 결과: ${text} 1명` });
        };
        await search('ui-new', 'ui-new@example.com');
        await rows().first().locator('[data-act="prize-toggle"]').check();
        await until(async () => (await asAdmin('GET', `/api/admin/users/${fresh.oid}/prize`)).body.prize.received === true, { message: '목록 체크가 서버에 저장돼요' });
        assert.ok(Date.parse((await asAdmin('GET', `/api/admin/users/${fresh.oid}/prize`)).body.prize.receivedAt) > 0);

        await rows().first().locator('[data-open]').click();
        const drawer = admin.locator('.adm-ch-drawer__panel');
        await drawer.waitFor();
        assert.equal(await drawer.locator('[data-f="pBox"]').isChecked(), true, '서랍은 목록과 같은 값을 보여요');
        await drawer.locator('textarea').fill(MEMO);
        await drawer.locator('[data-f="pSave"]').focus(); // leaving the field saves the memo
        await until(async () => (await asAdmin('GET', `/api/admin/users/${fresh.oid}/prize`)).body.prize.note === MEMO, { message: '메모가 서버에 저장돼요' });
        await admin.keyboard.press('Escape');
        await drawer.waitFor({ state: 'detached' });

        await admin.reload();
        await admin.locator('#chSearch').waitFor();
        await search('ui-new', 'ui-new@example.com');
        assert.equal(await rows().first().locator('[data-act="prize-toggle"]').isChecked(), true, '새로고침 후에도 체크가 남아요');
        await rows().first().locator('[data-open]').click();
        await drawer.waitFor();
        assert.equal(await drawer.locator('textarea').inputValue(), MEMO, '새로고침 후에도 메모가 남아요');
        await admin.keyboard.press('Escape');
        await drawer.waitFor({ state: 'detached' });

        const learner = JSON.stringify([(await call('GET', '/api/account', { token: fresh.token })).body, (await call('GET', '/api/challenges', { token: fresh.token })).body]);
        assert.doesNotMatch(learner, /prize|receivedAt|010-1234|현장 수령/, '사용자 API 응답에는 수령 정보가 없어요');
        assert.equal((await call('GET', `/api/admin/users/${fresh.oid}/prize`, { token: fresh.token })).status, 403, '사용자 토큰으로는 읽을 수 없어요');
        assert.equal((await call('GET', `/api/admin/users/${fresh.oid}/prize`)).status, 401, '강사 키 없이는 401');
        await admin.locator('#chSearch').fill('');
      });

      it('리포트 칸(?view=report): 실제 API 의 익명 집계와 같은 숫자를 보여 주고, 내려받은 익명 파일에는 이메일·닉네임·사용자 ID 가 없어요 (사용자별 표 CSV 에만 있어요)', async () => {
        const report = (await asAdmin('GET', '/api/admin/report')).body;
        const leaks = (text) => /[\w.+-]+@[\w-]+(\.[\w-]+)+|완주자|중간|ui-done|ui-mid|ui-new/.exec(text)?.[0] ?? null;
        assert.ok(report.totals.users >= 3 && report.totals.prizesReceived >= 1);
        assert.equal((await call('GET', '/api/admin/report')).status, 401, '강사 키 없이는 401');
        assert.equal((await call('GET', '/api/admin/report', { token: fresh.token })).status, 403, '사용자 토큰은 403');
        assert.equal(leaks(JSON.stringify(report)), null, '집계 응답에는 이메일·닉네임이 없어요');
        for (const user of [done, mid, fresh]) assert.ok(!JSON.stringify(report).includes(user.oid), '집계 응답에 사용자 ID 가 없어요');

        await admin.goto(`${env.base}/admin/?view=report`);
        await admin.locator('.rp-tile').first().waitFor();
        const tileOf = (index) => admin.locator('.rp-tile__value b').nth(index).innerText();
        // 핵심 성과 요약: the five headline numbers of the real server's `summary` (participants, play time, average / best points, challenges per participant)
        const s = report.summary;
        assert.ok(s && s.participants === report.totals.participants && s.signups === report.totals.users && s.maxPossiblePoints > 0 && s.challengeCount > 0, 'the real server sends the summary');
        assert.deepEqual(s.tiers.map((t) => t.min), [800, 1600, 2000]);
        assert.ok(s.tiers.every((t, i) => t.users >= 0 && (i === 0 || t.users <= s.tiers[i - 1].users)), 'the score steps are cumulative');
        assert.equal(s.maxPoints, Math.max(...(await asAdmin('GET', '/api/admin/users?limit=100&sort=createdAt')).body.users.map((u) => u.totalPoints)), 'the best score is the best total of the user list');
        assert.equal(await admin.locator('.rp-sum').count(), 1);
        assert.equal(await tileOf(0), formatNumber(s.participants));
        assert.equal(await tileOf(1), formatDuration(s.avgPlaySeconds));
        assert.equal(await tileOf(2), formatDecimal(s.avgPoints));
        assert.equal(await tileOf(3), formatNumber(s.maxPoints));
        assert.equal(await tileOf(4), formatDecimal(s.avgCompletedPerUser));
        assert.equal(await tileOf(6), formatNumber(report.totals.prizesReceived));
        assert.deepEqual(await admin.locator('.rp-tier__value b').allTextContents(), s.tiers.map((t) => formatNumber(t.users)));
        assert.equal(await admin.locator('.rp-rank__row').count(), report.challenges.length, 'every challenge is in the completion list');
        assert.equal(JSON.stringify(s).match(/@|ui-/), null, 'no person in the summary');
        // categories / hourly / quiz of the real server: the sums match the headline numbers and the screen draws every challenge inside its category
        assert.ok(Array.isArray(report.categories) && report.categories.length >= 4 && Array.isArray(report.hourly?.days) && report.quiz);
        assert.equal(report.categories.reduce((n, c) => n + c.completions, 0), report.totals.completions);
        assert.equal(report.categories.reduce((n, c) => n + c.pointsAwarded, 0), report.totals.pointsAwarded);
        assert.ok(report.hourly.days.every((d) => ['signups', 'starts', 'completes', 'access'].every((key) => d[key].length === 24)));
        assert.equal(await admin.locator('.rp-cat-table > .rp-cat').count(), report.categories.length);
        assert.equal(await admin.locator('.rp-cat__detail .rp-table tbody tr').count(), report.challenges.length);
        assert.equal(await admin.locator('.rp-svg title').count(), 24, 'the time flow is hourly');
        await admin.locator('#rpQuizTitle').waitFor();
        await admin.getByText('기록 시작 전이라 데이터가 없어요').first().waitFor(); // this server has no activity events yet

        const take = async (act) => {
          const [file] = await Promise.all([admin.waitForEvent('download'), admin.locator(`[data-act="${act}"]`).click()]);
          return readFile(await file.path(), 'utf8');
        };
        const summary = await take('dl-summary');
        const share = await take('dl-share');
        for (const text of [summary, share]) {
          assert.equal(leaks(text), null, '익명 파일에 이메일·닉네임이 없어요');
          for (const user of [done, mid, fresh]) assert.ok(!text.includes(user.oid), '익명 파일에 사용자 ID 가 없어요');
        }
        assert.ok(share.includes('챌린지 랩 사용 현황 리포트'));
        assert.ok(summary.includes('[핵심 성과 요약') && summary.includes(`총 참여자 수(명),${s.participants},`) && share.includes('<h2>핵심 성과 요약</h2>'), '핵심 성과 요약이 익명 파일 맨 위에 들어 있어요');
        assert.ok(summary.includes('[카테고리별 완주') && summary.includes('[시간대별 24칸') && share.includes('<svg class="rp-donut"'), '카테고리 · 시간대별이 익명 파일에도 들어 있어요');
        const users = await take('dl-users');
        assert.ok(users.includes('ui-done@example.com') && users.includes('ui-new@example.com'), '사용자별 표에는 이메일이 있어요');
        assert.ok(users.split('\r\n')[0].endsWith('완주 개수 - 퀴즈,완주 개수 - 기타'), '사용자별 표에는 카테고리별 완주 개수 열이 있어요');
        assert.match(await admin.locator('.rp-warn').innerText(), /개인정보가 들어 있어요/);

        await admin.goto(`${env.base}/admin/?mode=challenge`);
        await admin.locator('#chSearch').waitFor();
        await admin.locator('[data-f="rows"] .adm-ch-item').first().waitFor();
      });

      it('사용자 삭제: 확인 문구를 그대로 입력해야 삭제되고, 서버에서도 사라져요', async () => {
        await admin.locator('#chSearch').fill('ui-mid');
        await until(async () => (await rows().count()) === 1 && /ui-mid@example\.com/.test(await rows().first().innerText()), { message: '검색 결과: ui-mid 1명 (이전 검색 결과가 남아 있지 않아요)' });
        await rows().first().locator('[data-open]').click();
        const drawer = admin.locator('.adm-ch-drawer__panel');
        await drawer.waitFor();
        await drawer.locator('[data-act="delete"]').click();
        const dialog = admin.locator('.kit-modal').last();
        const phrase = (await dialog.locator('.adm-ch-phrase').innerText()).trim();
        const submit = dialog.locator('[type="submit"]');
        await until(async () => await submit.isDisabled(), { message: '문구 입력 전에는 삭제 버튼이 잠겨요' });
        await dialog.locator('[name="confirm"]').fill(phrase);
        await until(async () => !(await submit.isDisabled()), { message: '문구를 입력하면 열려요' });
        await submit.click();
        await drawer.waitFor({ state: 'detached' });
        assert.equal((await asAdmin('GET', `/api/admin/users/${mid.oid}`)).status, 404);
        await until(async () => (await rows().count()) === 0, { message: '목록에서도 사라져요' });
      });

      it('공개 스위치: 끄면 사용자 허브에서 사라지고(PATCH), 다시 켜면 돌아와요', async () => {
        await admin.locator('#chSearch').fill('');
        const toggle = admin.locator(`[data-f="pub"][data-id="${CH}"]`);
        await toggle.waitFor({ state: 'attached' });
        await until(async () => !(await toggle.isDisabled()), { message: '스위치가 사용 가능해질 때까지 (목록을 새로 읽는 중에는 잠겨 있어요)' });
        const baseline = (await call('GET', '/api/challenges', { token: fresh.token })).body.challenges.length;
        assert.ok(baseline >= 1);
        await toggle.setChecked(false, { force: true });
        await until(async () => (await call('GET', '/api/challenges', { token: fresh.token })).body.challenges.length === baseline - 1, { message: '사용자 목록에서 숨김' });
        await until(async () => !(await toggle.isDisabled()), { message: '저장이 끝나면 다시 사용 가능' });
        await toggle.setChecked(true, { force: true });
        await until(async () => (await call('GET', '/api/challenges', { token: fresh.token })).body.challenges.length === baseline, { message: '다시 공개' });
      });

      it('콘솔/페이지 오류가 없었어요', () => assert.deepEqual(admin.errors, []));
    });
  });

  describe('계정 기능이 꺼진 서버(AUTH_MODE 없음)에서도 화면이 안전해요', { concurrency: false, timeout: 120000 }, () => {
    let env;
    before(async () => {
      env = await startEnv({ mode: 'real', ext: true });
    });
    after(async () => env?.close());

    it('허브: "계정 기능이 준비되지 않았어요" 안내 + 정적 목록(시작 버튼은 준비 중), 오류 없음', async () => {
      const user = mintUser(makeDevKeys());
      const context = await learnerContext(env, user);
      const page = await env.newPage(context, { name: 'off-hub' });
      await page.goto(`${env.base}/challenges/`);
      await page.locator('#list[aria-busy="false"]').waitFor();
      await page.getByText('아직 계정 기능이 준비되지 않았어요').first().waitFor();
      assert.match(await page.locator(`[data-challenge="${CH}"]`).innerText(), /준비 중이에요/);
      assert.deepEqual(page.errors, []);
    });

    it('강사 챌린지 모드: "계정 기능이 꺼져 있어요" 화면과 클래스 모드로 돌아가는 버튼', async () => {
      const context = await env.newContext();
      const page = await env.newPage(context, { name: 'off-admin' });
      await instructorLogin(page, env.base, env.adminKey);
      await page.goto(`${env.base}/admin/?mode=challenge`);
      await page.locator('[data-act="to-class"]').waitFor();
      await page.locator('[data-act="recheck"]').waitFor();
      assert.deepEqual(page.errors, []);
    });
  });
}
