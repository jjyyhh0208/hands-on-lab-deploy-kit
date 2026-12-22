/*
 * The player's challenge mode (lab/?challenge=<id>) against the REAL handlers with AUTH_MODE=dev: the real player + real api-client + fake MSAL
 * (tests/e2e/lib/fake-msal.mjs) + a dev-signed token. Fixture challenge tests/fixtures/labs-ext/ch-ok (click, input, click, SCROLL, click; 50 points).
 * What matters here is the contract between the player and the server: serial events, strict cursor, miss/hint counts, points exactly once with the
 * server's speed floor (0.8 s × 4 actions), recovery from an expired token (401 token_expired) and from accounts being switched off (404).
 */
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { apiJson } from './lib/api.mjs';
import { devAuthEnv, makeDevKeys, mintUser, signUserToken } from './lib/devauth.mjs';
import { startEnv } from './lib/env.mjs';
import { learnerContext } from './lib/fake-msal.mjs';
import { counters, dataset, flatActions, loadLabFile, missClick, playAction, sleep, waitDone, waitPhase } from './lib/ui.mjs';

const REAL = (process.env.E2E_API ?? 'real').split(',').includes('real');
const CH = 'ch-ok';
const LAB = loadLabFile(CH);
const FLAT = flatActions(LAB);
const MIN_RUN_MS = 3500;

if (REAL) {
  describe('플레이어 챌린지 모드 ↔ 실제 핸들러 (AUTH_MODE=dev, 가짜 MSAL)', { concurrency: false, timeout: 240000 }, () => {
    let env;
    let keys;
    let adminToken;
    const call = (method, path, options = {}) => apiJson(env.apiBase, method, path, { origin: env.site.origin, ...options });
    const asAdmin = (method, path, body) => call(method, path, { token: adminToken, body });
    const open = async (user, options) => {
      const context = await learnerContext(env, user, options);
      const page = await env.newPage(context, { name: 'player' });
      await page.goto(`${env.base}/lab/?challenge=${CH}`, { waitUntil: 'domcontentloaded' });
      return page;
    };

    before(async () => {
      keys = makeDevKeys();
      env = await startEnv({ mode: 'real', ext: true, apiEnv: devAuthEnv(keys) });
      adminToken = (await call('POST', '/api/admin/login', { body: { key: env.adminKey } })).body.token;
    });
    after(async () => env?.close());

    it('끝까지 하면: 오답/힌트가 서버에 그대로 가고, 느리게 끝내면 50점이 한 번 들어오고, 카드가 서버 장부(합계)를 보여 줘요', async () => {
      const user = mintUser(keys, { email: 'player-one@example.com' });
      const page = await open(user);
      await page.waitForSelector('.pl[data-mode="challenge"]');
      await waitDone(page, 0);
      assert.match(await page.locator('#topTitle').innerText(), /50점 획득 가능/);

      await missClick(page, LAB);
      await missClick(page, LAB); // 2 misses → the hint opens by itself
      assert.equal((await counters(page)).misses, 2);

      await playAction(page, LAB, 0);
      const startedAt = Date.now();
      for (let g = 1; g < FLAT.length; g++) {
        if (g === FLAT.length - 1) await sleep(Math.max(0, MIN_RUN_MS - (Date.now() - startedAt)));
        await playAction(page, LAB, g);
      }

      await waitPhase(page, 'labDone');
      const card = page.locator('.pl-screen__card[data-kind="labDone"]');
      await card.waitFor();
      assert.equal(await page.locator('[data-pl="award"]').getAttribute('data-kind'), 'first');
      await page.waitForFunction(() => document.querySelector('[data-pl="award-points"]')?.textContent === '50' && document.querySelector('[data-pl="total-points"]')?.textContent === '50');
      assert.match(await card.locator('[data-act="challenge-hub"]').getAttribute('href'), /\/challenges\/$/);

      const detail = (await asAdmin('GET', `/api/admin/users/${user.oid}`)).body;
      const row = detail.challenges.find((c) => c.id === CH);
      assert.deepEqual([row.state.completed, row.state.pointsAwarded, row.misses, row.hints], [true, 50, 2, 1], '서버가 오답 2 · 힌트 1 · 완주 50점을 기록했어요');
      assert.deepEqual(detail.points, { total: 50, challengesCompleted: 1 });
      assert.deepEqual(page.errors, []);

      // reopening a completed challenge says so up front; nothing new is paid
      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.waitForSelector('.pl[data-mode="challenge"]');
      await page.locator('.pl-notice:not([hidden]), .pl-screen__card[data-kind="labDone"]').first().waitFor();
      assert.equal((await asAdmin('GET', `/api/admin/users/${user.oid}`)).body.points.total, 50);
    });

    it('서버 진도가 새로고침 뒤에도 이어져요 (이어하기 질문 없이, 서버가 기억하는 스텝에서)', async () => {
      const user = mintUser(keys);
      const page = await open(user);
      await waitDone(page, 0);
      await playAction(page, LAB, 0);
      await playAction(page, LAB, 1);
      await page.reload({ waitUntil: 'domcontentloaded' });
      await waitDone(page, 2);
      assert.equal((await dataset(page)).stepId, '1-1-02');
      assert.equal((await dataset(page)).actionIndex, '1');
      assert.equal((await asAdmin('GET', `/api/admin/users/${user.oid}`)).body.challenges.find((c) => c.id === CH).state.doneActions, 2);
    });

    it('로그인하지 않았으면 login/?next=lab/?challenge=… 로 보내요 (플레이어는 그리지 않아요)', async () => {
      const user = mintUser(keys);
      const page = await open(user, { signedIn: false });
      await page.waitForURL(/\/login\/\?/);
      const url = new URL(page.url());
      assert.equal(url.searchParams.get('next'), `lab/?challenge=${CH}`);
      assert.equal(url.searchParams.get('reason'), null);
    });

    it('진행 도중 토큰이 만료되면(실제 서버가 401 token_expired) 클릭을 조용히 잃지 않고 reason=expired 로그인으로 보내요', async () => {
      const user = mintUser(keys);
      const page = await open(user);
      await waitDone(page, 0);
      await playAction(page, LAB, 0);
      await page.evaluate((token) => localStorage.setItem('fake.token', token), signUserToken(keys, { oid: user.oid, ttlSec: -600 }));
      await playAction(page, LAB, 1).catch(() => {});
      await page.waitForURL(/\/login\/\?/);
      const url = new URL(page.url());
      assert.equal(url.searchParams.get('next'), `lab/?challenge=${CH}`);
      assert.equal(url.searchParams.get('reason'), 'expired');
      const done = (await asAdmin('GET', `/api/admin/users/${user.oid}`)).body.challenges.find((c) => c.id === CH).state.doneActions;
      assert.equal(done, 1, '거절된 클릭은 서버에 반영되지 않았어요');
    });

    it('없는 챌린지 · 챌린지가 아닌 랩 id 는 안내 화면이고 서버에는 아무 것도 만들지 않아요', async () => {
      const user = mintUser(keys);
      for (const id of ['nope', 'e2e-scroll', '_example']) {
        const context = await learnerContext(env, user);
        const page = await env.newPage(context, { name: 'player' });
        await page.goto(`${env.base}/lab/?challenge=${id}`, { waitUntil: 'domcontentloaded' });
        await page.locator('.pl-error, .pl-screen').first().waitFor();
        assert.equal(await page.locator('.pl[data-mode="challenge"] [data-pl="hotspot"]').count(), 0, id);
        await context.close();
      }
      assert.equal((await asAdmin('GET', `/api/admin/users/${user.oid}`)).status, 404, '사용자 계정도 이 페이지들이 만들지 않았어요');
    });
  });

  /* A browser-driven run is never faster than the server's default floor (3.2 s), so the "too fast" card is tested with the floor at its maximum (10 s per action). */
  describe('플레이어 챌린지 모드 — 너무 빨리 끝낸 실행 (서버 속도 하한 10초/액션)', { concurrency: false, timeout: 120000 }, () => {
    let env;
    let keys;
    let adminToken;
    before(async () => {
      keys = makeDevKeys();
      env = await startEnv({ mode: 'real', ext: true, apiEnv: devAuthEnv(keys, { CHALLENGE_MIN_SECONDS_PER_ACTION: '10' }) });
      adminToken = (await apiJson(env.apiBase, 'POST', '/api/admin/login', { origin: env.site.origin, body: { key: env.adminKey } })).body.token;
    });
    after(async () => env?.close());

    it('포인트 없이 "너무 빨라서 인정되지 않았어요" 카드 · 기록은 안 만들어지고 · 새로고침해도 같은 카드 · "다시 하기"는 0부터', async () => {
      const user = mintUser(keys);
      const context = await learnerContext(env, user);
      const page = await env.newPage(context, { name: 'player' });
      await page.goto(`${env.base}/lab/?challenge=${CH}`, { waitUntil: 'domcontentloaded' });
      await waitDone(page, 0);
      for (let g = 0; g < FLAT.length; g++) await playAction(page, LAB, g);
      await waitPhase(page, 'labDone');
      const card = page.locator('.pl-screen__card[data-kind="labDone"]');
      assert.equal(await page.locator('[data-pl="award"]').count(), 0, '인정되지 않았으니 +포인트 카드가 아니에요');
      assert.match(await card.locator('.pl-screen__title').innerText(), /너무 빨라서 인정되지 않았어요/);
      assert.match(await page.locator('#topTitle').innerText(), /내 포인트 0점/);
      const detail = async () => (await apiJson(env.apiBase, 'GET', `/api/admin/users/${user.oid}`, { origin: env.site.origin, token: adminToken })).body;
      const first = await detail();
      assert.deepEqual(first.points, { total: 0, challengesCompleted: 0 });
      assert.equal(first.challenges.find((c) => c.id === CH).state.runFinished, true);

      await page.reload({ waitUntil: 'domcontentloaded' });
      await waitPhase(page, 'labDone');
      assert.match(await card.locator('.pl-screen__title').innerText(), /너무 빨라서/, '끝난 실행은 새로고침 뒤에도 같은 카드예요');

      await card.locator('[data-act="challenge-again"]').click();
      await waitDone(page, 0);
      assert.equal((await detail()).challenges.find((c) => c.id === CH).state.doneActions, 0);
      assert.deepEqual(page.errors, []);
    });
  });

  describe('플레이어 챌린지 모드 — 서버에 계정 기능이 없을 때', { concurrency: false, timeout: 120000 }, () => {
    let env;
    before(async () => {
      env = await startEnv({ mode: 'real', ext: true });
    });
    after(async () => env?.close());

    it('404 accounts_disabled → 안내 화면(스택 트레이스 없음), 플레이어는 시작하지 않아요', async () => {
      const user = mintUser(makeDevKeys());
      const context = await learnerContext(env, user);
      const page = await env.newPage(context, { name: 'player' });
      await page.goto(`${env.base}/lab/?challenge=${CH}`, { waitUntil: 'domcontentloaded' });
      await page.locator('.pl-error, .pl-screen').first().waitFor();
      assert.equal(await page.locator('[data-pl="hotspot"]').count(), 0);
      assert.deepEqual(page.errors, []);
    });
  });
}
