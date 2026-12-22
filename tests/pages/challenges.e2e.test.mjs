import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { fastMockConfig, fixtureManifest, readDb, seedUser, signIn, skipNicknamePrompt, startE2E } from './helpers.mjs';

let env;
before(async () => {
  env = await startE2E();
});
after(async () => env?.close());

const noErrors = (errors) => assert.deepEqual(errors, [], `콘솔/페이지 오류: ${errors.join(' | ')}`);
const stubPlayer = (context) => context.route('**/lab/**', (route) => route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>lab</title><p>player stub</p>' }));
const card = (page, id) => page.locator(`.hl-ch-card[data-challenge="${id}"]`);
const EMAIL = 'minji@example.com';
/* the user's wording for the notice under the points card — keep it character for character */
const POINTS_NOTE = ['Copilot Challenge Lab에서는 동일한 이메일 주소로 재참여하시면 점수가 계속 누적됩니다.', '기념품은 마지막 체험을 마치신 후, 최종 누적 점수를 기준으로 1인 1회만 수령해 주세요.'];
/* ch-first-prompt has 6 actions: steps 1-1-01 (2), 1-1-02 (2), 1-1-03 (1), 1-1-04 (1) */
const FIRST_PROMPT = [['1-1-01', 0], ['1-1-01', 1], ['1-1-02', 0], ['1-1-02', 1], ['1-1-03', 0], ['1-1-04', 0]];

/** Opens the hub in a fresh context. signedIn: seed spec for a mock user (or true for a bare user); null = visitor. `manifest` replaces the fixture manifest (also for the mock API's own reads). */
async function openHub({ signedIn = null, viewport, scheme = 'light', challenges, config = {}, nickPrompt = false, path = 'challenges/', manifest = null } = {}) {
  const ctx = await env.newPage({ viewport, colorScheme: scheme, challenges });
  if (manifest) await ctx.context.route('**/labs/index.json', (route) => route.fulfill({ contentType: 'application/json', body: JSON.stringify(manifest) }));
  await fastMockConfig(ctx.context, config);
  await stubPlayer(ctx.context);
  if (!nickPrompt) await skipNicknamePrompt(ctx.context);
  await ctx.page.goto(`${env.base}/login/`);
  if (signedIn) {
    await signIn(ctx.page, signedIn.email ?? EMAIL);
    if (signedIn !== true) await seedUser(ctx.page, { email: EMAIL, ...signedIn });
  }
  await ctx.page.goto(`${env.base}/${path}`);
  return ctx;
}

const runChallenge = (page, id, steps) =>
  page.evaluate(
    async ([cid, list]) => {
      const { api } = await import('/assets/js/shared/api-client.js');
      let last;
      for (const [stepId, actionIndex] of list) last = await api.challenges.progress(cid, { stepId, actionIndex, event: 'action' });
      return last;
    },
    [id, steps],
  );

describe('challenge hub: visitor', () => {
  it('lists the published challenges in order without a login and sends "start" through the login page', async () => {
    const { page, errors } = await openHub();
    await card(page, 'ch-first-prompt').waitFor();
    assert.equal(await page.locator('h1').count(), 1);
    assert.deepEqual(await page.locator('.hl-ch-card').evaluateAll((els) => els.map((e) => e.dataset.challenge)), ['ch-first-prompt', 'ch-excel-pivot', 'ch-long-title']);
    assert.equal(await page.locator('.hl-ch-card[data-state="locked"]').count(), 3);
    assert.match(await card(page, 'ch-first-prompt').innerText(), /50점[\s\S]*첫 프롬프트 보내기[\s\S]*약 10분/);
    assert.equal(await page.locator('.hl-ch-user').count(), 0, 'no user chip for a visitor');
    assert.match(await page.locator('#points').innerText(), /로그인하고 포인트를 모아 보세요/);
    assert.deepEqual(await page.locator('#points .hl-ch-points-note p').allInnerTexts(), POINTS_NOTE, 'the notice sits under the points card');
    const start = card(page, 'ch-excel-pivot').getByRole('link', { name: '로그인하고 시작하기' });
    assert.match(await start.getAttribute('href'), /\/login\/\?next=lab%2F%3Fchallenge%3Dch-excel-pivot$/);
    assert.match(await page.locator('#points').getByRole('link', { name: '로그인' }).getAttribute('href'), /\/login\/$/);
    noErrors(errors);
  });

  it('shows the cards as soon as the manifest is there and an error state with retry when it is not', async () => {
    const { page, context } = await openHub({ path: 'login/' });
    const failing = (route) => route.fulfill({ status: 500, body: 'nope' });
    await context.route('**/labs/index.json', failing);
    await page.goto(`${env.base}/challenges/`);
    await page.locator('.hl-empty').waitFor();
    assert.match(await page.locator('#list').innerText(), /챌린지를 불러오지 못했어요/);
    assert.equal(await page.locator('#points').innerText(), '', 'no notice without the points card');
    await context.unroute('**/labs/index.json', failing);
    await page.getByRole('button', { name: '다시 시도' }).click();
    await card(page, 'ch-first-prompt').waitFor();
  });

  it('has an empty state when there is no challenge', async () => {
    const { page } = await openHub({ challenges: 0 });
    await page.locator('.hl-empty').waitFor();
    assert.match(await page.locator('#list').innerText(), /아직 열린 챌린지가 없어요/);
    assert.equal(await page.locator('#listCount').isHidden(), true);
  });
});

describe('challenge hub: signed in', () => {
  it('shows my points, the user chip and one card per challenge with its state (not started / in progress / completed = green)', async () => {
    const { page, errors } = await openHub({ signedIn: { nickname: '민지', completed: ['ch-first-prompt'], progress: { 'ch-excel-pivot': 3 } } });
    await page.locator('.hl-ch-card[data-state="completed"]').waitFor();

    const done = card(page, 'ch-first-prompt');
    const doing = card(page, 'ch-excel-pivot');
    const fresh = card(page, 'ch-long-title');
    assert.deepEqual(await page.locator('.hl-ch-card').evaluateAll((els) => els.map((e) => e.dataset.state)), ['completed', 'in_progress', 'not_started']);

    assert.match(await done.innerText(), /완료했어요 · \+50점/);
    assert.match(await done.innerText(), /다시 해도 포인트는 더 받지 않아요/);
    assert.equal(await done.getByRole('img', { name: '완료' }).count(), 1, 'check mark');
    assert.equal(await done.getByRole('link', { name: '다시 하기 (포인트 없음)' }).count() + (await done.getByRole('button', { name: '다시 하기 (포인트 없음)' }).count()), 1);
    const colors = await page.evaluate(() => {
      const border = (sel) => getComputedStyle(document.querySelector(sel)).borderTopColor;
      return { done: border('[data-state="completed"]'), doing: border('[data-state="in_progress"]'), fresh: border('[data-state="not_started"]') };
    });
    assert.notEqual(colors.done, colors.doing, 'the completed card is visibly different (green)');
    assert.equal(colors.doing, colors.fresh);

    assert.match(await doing.locator('.hl-ring__label').innerText(), /33%/);
    assert.equal(await doing.locator('.hl-ring').getAttribute('style'), '--value: 33');
    assert.match(await doing.innerText(), /9 단계 중 3 단계를 끝냈어요/);
    assert.match(await doing.getByRole('link', { name: '이어서 하기' }).getAttribute('href'), /\/lab\/\?challenge=ch-excel-pivot$/);
    assert.match(await fresh.getByRole('link', { name: '시작하기' }).getAttribute('href'), /\/lab\/\?challenge=ch-long-title$/);

    assert.equal((await page.locator('#myPoints').innerText()).replace(/\s+/g, ''), '50점');
    assert.match(await page.locator('#points').innerText(), /3개 중 1개 완료/);
    assert.match(await page.locator('#points').innerText(), /남은 챌린지를 끝내면 200점을 더 받을 수 있어요/); // 80 + 120
    assert.deepEqual(await page.locator('#points .hl-ch-points-note p').allInnerTexts(), POINTS_NOTE);
    assert.equal(await page.locator('#points .hl-ch-points-note strong').count(), 2, 'both lines are bold');
    const chip = await page.locator('.hl-ch-user__btn').innerText();
    assert.match(chip, /민지/);
    assert.match(chip, /minji@example\.com/);
    assert.match(chip, /50점/);
    noErrors(errors);
  });

  it('start goes to lab/?challenge=<id>', async () => {
    const { page } = await openHub({ signedIn: true });
    await card(page, 'ch-excel-pivot').getByRole('link', { name: '시작하기' }).click();
    await page.waitForURL('**/lab/?challenge=ch-excel-pivot');
  });

  it('finishing a challenge turns its card green and adds the points once; doing it again pays nothing', async () => {
    const { page } = await openHub({ signedIn: true });
    await card(page, 'ch-first-prompt').waitFor();
    const last = await runChallenge(page, 'ch-first-prompt', FIRST_PROMPT);
    assert.equal(last.completion.awarded, true);
    assert.equal(last.completion.pointsAwarded, 50);

    await page.goto(`${env.base}/challenges/`);
    await page.locator('.hl-ch-card[data-state="completed"]').waitFor();
    assert.equal((await page.locator('#myPoints').innerText()).replace(/\s+/g, ''), '50점');
    assert.match(await card(page, 'ch-first-prompt').innerText(), /완료했어요/);

    // the finished run must be reset before playing again; the completion and the points stay
    await card(page, 'ch-first-prompt').getByRole('button', { name: '다시 하기 (포인트 없음)' }).click();
    await page.waitForURL('**/lab/?challenge=ch-first-prompt');
    const db = await readDb(page);
    const userId = Object.keys(db.users)[0];
    assert.equal(db.challengeProgress[userId]['ch-first-prompt'].done, 0);
    assert.equal(db.pointLedger[userId]['ch-first-prompt'].points, 50);

    const again = await runChallenge(page, 'ch-first-prompt', FIRST_PROMPT);
    assert.equal(again.completion.reason, 'already_completed');
    assert.equal(again.points.total, 50);
  });

  it('a run that was too fast gets no points and the card offers another try', async () => {
    const { page } = await openHub({ signedIn: true, config: { mockChallengeMinSecondsPerAction: 0.8 } });
    await card(page, 'ch-first-prompt').waitFor();
    const last = await runChallenge(page, 'ch-first-prompt', FIRST_PROMPT);
    assert.equal(last.completion.reason, 'too_fast');
    await page.goto(`${env.base}/challenges/`);
    const retry = card(page, 'ch-first-prompt');
    await retry.waitFor();
    assert.equal(await retry.getAttribute('data-state'), 'retry');
    assert.match(await retry.innerText(), /너무 빨라서 포인트가 인정되지 않았어요/);
    assert.equal((await page.locator('#myPoints').innerText()).replace(/\s+/g, ''), '0점');
    await retry.getByRole('button', { name: '다시 해 보기' }).click();
    await page.waitForURL('**/lab/?challenge=ch-first-prompt');
    const db = await readDb(page);
    assert.equal(db.challengeProgress[Object.keys(db.users)[0]]['ch-first-prompt'].done, 0);
  });

  it('a challenge an instructor hid disappears, but earned points still count', async () => {
    const { page } = await openHub({ signedIn: { completed: ['ch-long-title'] } });
    await card(page, 'ch-long-title').waitFor();
    await page.evaluate(async () => {
      const { api } = await import('/assets/js/shared/api-client.js');
      await api.admin.login('demo');
      await api.admin.setChallengePublished('ch-long-title', false);
    });
    await page.reload();
    await card(page, 'ch-first-prompt').waitFor();
    assert.equal(await card(page, 'ch-long-title').count(), 0);
    assert.equal((await page.locator('#myPoints').innerText()).replace(/\s+/g, ''), '120점');
  });

  it('says so (and disables start) when the server has accounts switched off', async () => {
    const { page, errors } = await openHub({ signedIn: true, config: { mockAccounts: 'off' } });
    await card(page, 'ch-first-prompt').waitFor();
    assert.match(await page.locator('#notice').innerText(), /아직 계정 기능이 준비되지 않았어요/);
    assert.equal(await page.locator('.hl-ch-user').count(), 0);
    assert.equal(await page.locator('#points .hl-ch-points-note').count(), 0, 'no points card, so no notice either');
    assert.equal(await card(page, 'ch-first-prompt').locator('[aria-disabled="true"]').count(), 1);
    noErrors(errors);
  });

  it('401 from the API (hl:unauthorized, role user) sends the user to the login page and back to the hub afterwards', async () => {
    const { page } = await openHub({ signedIn: true });
    await card(page, 'ch-first-prompt').waitFor();
    const detail = await page.evaluate(async () => {
      const { api } = await import('/assets/js/shared/api-client.js');
      const seen = new Promise((resolve) => window.addEventListener('hl:unauthorized', (e) => resolve(e.detail), { once: true }));
      api.auth.setTokenProvider(async () => 'garbage-token');
      api.account.get().catch(() => {});
      return seen;
    });
    assert.deepEqual(detail, { role: 'user' });
    await page.waitForURL('**/login/?reason=expired');
    await page.locator('#email').waitFor();
    assert.match(await page.locator('#notice').innerText(), /로그인이 만료됐어요/);
    await page.locator('#email').fill(EMAIL);
    await page.locator('#signInBtn').click();
    await page.waitForURL('**/challenges/');
  });
});

describe('challenge hub: account menu', () => {
  it('asks for a nickname on the first visit (skippable), validates it and shows it in the chip', async () => {
    const { page, errors } = await openHub({ signedIn: true, nickPrompt: true });
    const modal = page.locator('.hl-modal');
    await modal.waitFor();
    assert.match(await modal.innerText(), /닉네임을 정해 볼까요/);
    assert.match(await modal.locator('.hl-ch-pickup').innerText(), /기념품을 받을 때 말씀해 주실 닉네임으로 정해 주세요/);
    await modal.getByRole('button', { name: '저장' }).click();
    assert.match(await modal.locator('.kit-modal__error').innerText(), /닉네임을 입력해 주세요/);
    await modal.locator('input[name="nickname"]').fill('가'.repeat(21));
    await modal.getByRole('button', { name: '저장' }).click();
    assert.match(await modal.locator('.kit-modal__error').innerText(), /20자 이하/);
    await modal.locator('input[name="nickname"]').fill('  민지  ');
    await modal.getByRole('button', { name: '저장' }).click();
    await modal.waitFor({ state: 'detached' });
    assert.match(await page.locator('.hl-ch-user__btn').innerText(), /민지/);
    const db = await readDb(page);
    assert.equal(Object.values(db.users)[0].nickname, '민지');
    await page.reload();
    await page.locator('.hl-ch-user__btn').waitFor();
    assert.equal(await page.locator('.hl-modal').count(), 0, 'asked once');
    noErrors(errors);
  });

  it('keeps the dialog open with an easy message and the typed name when another user already has that nickname (first time and later change)', async () => {
    const { page, errors } = await openHub({ signedIn: true, nickPrompt: true });
    await seedUser(page, { email: 'bob@example.com', nickname: 'Minji', anchor: 'ch-first-prompt' });
    const modal = page.locator('.hl-modal');
    await modal.waitFor();
    const input = modal.locator('input[name="nickname"]');
    const taken = async (typed) => {
      await input.fill(typed);
      await modal.getByRole('button', { name: '저장' }).click();
      await modal.locator('.kit-modal__error.is-on').waitFor();
      assert.match(await modal.locator('.kit-modal__error').innerText(), /이미 다른 분이 쓰고 있는 닉네임이에요\. 다른 닉네임을 입력해 주세요\./);
      assert.equal(await modal.isVisible(), true, 'the dialog stays open');
      assert.equal(await input.inputValue(), typed, 'the typed name stays');
      assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('name')), 'nickname', 'focus goes back to the input');
    };
    await taken('minji');
    await taken('ＭＩＮＪＩ');
    await input.fill('다른 이름');
    await modal.getByRole('button', { name: '저장' }).click();
    await modal.waitFor({ state: 'detached' });
    assert.match(await page.locator('.hl-ch-user__btn').innerText(), /다른 이름/);

    await page.locator('#userBtn').click();
    await page.getByRole('menuitem', { name: '닉네임 바꾸기' }).click();
    await taken('MINJI');
    await input.fill('다른 이름');
    await modal.getByRole('button', { name: '저장' }).click();
    await modal.waitFor({ state: 'detached' });
    const nicknames = Object.values((await readDb(page)).users).map((u) => u.nickname).sort();
    assert.deepEqual(nicknames, ['Minji', '다른 이름']);
    noErrors(errors);
  });

  it('can be skipped ("나중에") and changed later from the menu', async () => {
    const { page } = await openHub({ signedIn: true, nickPrompt: true });
    await page.locator('.hl-modal').getByRole('button', { name: '나중에' }).click();
    await page.locator('.hl-modal').waitFor({ state: 'detached' });
    await page.locator('#userBtn').click();
    assert.equal(await page.locator('#userBtn').getAttribute('aria-expanded'), 'true');
    await page.getByRole('menuitem', { name: '닉네임 바꾸기' }).click();
    assert.match(await page.locator('.hl-modal .hl-ch-pickup').innerText(), /기념품을 받을 때 말씀해 주실 닉네임으로 정해 주세요/);
    await page.locator('input[name="nickname"]').fill('새 이름');
    await page.locator('.hl-modal').getByRole('button', { name: '저장' }).click();
    await page.locator('.hl-modal').waitFor({ state: 'detached' });
    assert.match(await page.locator('.hl-ch-user__btn').innerText(), /새 이름/);
  });

  it('opens with a click, closes with Escape or a click outside', async () => {
    const { page } = await openHub({ signedIn: { nickname: '민지', completed: [] , anchor: 'ch-first-prompt' } });
    await page.locator('#userBtn').click();
    assert.equal(await page.locator('#userMenu').isVisible(), true);
    assert.deepEqual(await page.getByRole('menuitem').allInnerTexts(), ['닉네임 바꾸기', '로그아웃']);
    assert.doesNotMatch(await page.locator('#userMenu').innerText(), /삭제/);
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('#userMenu').isHidden(), true);
    await page.locator('#userBtn').click();
    await page.locator('h1').click();
    assert.equal(await page.locator('#userMenu').isHidden(), true);
  });

  it('logout returns to the visitor view and drops the session', async () => {
    const { page } = await openHub({ signedIn: { nickname: '민지', completed: ['ch-first-prompt'] } });
    await page.locator('#userBtn').click();
    await page.getByRole('menuitem', { name: '로그아웃' }).click();
    await page.locator('.hl-ch-points--guest').waitFor();
    assert.equal(await page.evaluate(() => sessionStorage.getItem('hl.auth.mock')), null);
    assert.equal(await page.locator('.hl-ch-card[data-state="locked"]').count(), 3);
    assert.equal(Object.keys((await readDb(page)).users).length, 1, 'logging out does not delete the account');
  });
});

describe('challenge hub: no self-service account deletion', () => {
  it('the user menu has no delete entry and no screen text offers deleting the account', async () => {
    const { page, errors } = await openHub({ signedIn: { nickname: '민지', completed: ['ch-first-prompt', 'ch-excel-pivot'], progress: { 'ch-long-title': 2 } } });
    await page.locator('.hl-ch-card[data-state="completed"]').first().waitFor();
    await page.locator('#userBtn').click();
    assert.deepEqual(await page.getByRole('menuitem').allInnerTexts(), ['닉네임 바꾸기', '로그아웃']);
    assert.equal(await page.locator('[data-act="delete"]').count(), 0);
    assert.doesNotMatch(await page.locator('body').innerText(), /계정 삭제|계정을 삭제|내 기록을 삭제/);
    assert.equal(await page.locator('.hl-modal').count(), 0);
    noErrors(errors);
  });

  it('a self delete call is refused with an easy message and keeps every record, while the instructor delete still works', async () => {
    const { page } = await openHub({ signedIn: { nickname: '민지', completed: ['ch-first-prompt', 'ch-excel-pivot'], progress: { 'ch-long-title': 2 } } });
    await page.locator('.hl-ch-card[data-state="completed"]').first().waitFor();
    const before = await readDb(page);
    const userId = Object.keys(before.users)[0];
    const refused = await page.evaluate(async () => {
      const { handle } = await import('/assets/js/shared/mock-api.js');
      const { auth } = await import('/assets/js/shared/auth.js');
      const { api } = await import('/assets/js/shared/api-client.js');
      return { res: await handle({ method: 'DELETE', path: '/api/account', token: await auth.getAccessToken() }), hasRemove: 'remove' in api.account || 'delete' in api.account };
    });
    assert.deepEqual(refused.res, { status: 403, body: { error: '계정 삭제는 운영자가 도와드려요.', code: 'account_delete_disabled' } });
    assert.equal(refused.hasRemove, false, 'the client no longer has a delete call');
    assert.deepEqual(await readDb(page), before, 'nothing was written or removed');

    await page.evaluate(async (id) => {
      const { api } = await import('/assets/js/shared/api-client.js');
      await api.admin.login('demo');
      await api.admin.removeUser(id);
    }, userId);
    const db = await readDb(page);
    assert.deepEqual([Object.keys(db.users), Object.keys(db.challengeProgress), Object.keys(db.pointLedger)], [[], [], []], 'the instructor can still delete a user and every record');
  });
});

/* ───────── layout audit: nothing may leave its card (the portal card overflow bug must not return) ───────── */

const AUDIT_WIDTHS = [1920, 1440, 1024, 820, 390, 360];
const sticksOut = () => {
  const vw = document.documentElement.clientWidth;
  const problems = [];
  const name = (n) => `${n.tagName.toLowerCase()}.${String(n.className).split(' ').filter(Boolean).slice(0, 2).join('.')}`;
  if (document.documentElement.scrollWidth > vw) problems.push(`page scrolls horizontally (${document.documentElement.scrollWidth} > ${vw})`);
  const boxes = document.querySelectorAll('.hl-ch-card, .hl-ch-points, .hl-ch-points-note, .hl-ch-user__btn, .hl-ch-menu, .hl-ch-head, .hl-empty, .kit-banner, .hl-ch-state');
  for (const box of boxes) {
    const r = box.getBoundingClientRect();
    if (r.right > vw + 0.5 || r.left < -0.5) problems.push(`${name(box)} leaves the viewport (${Math.round(r.left)}..${Math.round(r.right)} of ${vw})`);
    for (const child of box.querySelectorAll('*')) {
      const c = child.getBoundingClientRect();
      if ((!c.width && !c.height) || child.closest('svg') || child.matches('svg')) continue;
      if (c.right > r.right + 0.5 || c.left < r.left - 0.5) problems.push(`${name(box)} > ${name(child)} sticks out by ${Math.round(Math.max(c.right - r.right, r.left - c.left))}px`);
    }
  }
  return problems;
};

describe('challenge hub: layout', () => {
  const IDS = ['ch-first-prompt', 'ch-excel-pivot', 'ch-long-title', 'ch-word-summary', 'ch-teams-recap', 'ch-agent-build', 'ch-automation', 'ch-security'];
  const mix = (count) => ({ nickname: '닉네임이정말정말정말길어요스무자', completed: IDS.slice(0, count).filter((_, i) => i % 3 === 0 || i === 2), progress: Object.fromEntries(IDS.slice(0, count).filter((_, i) => i % 3 === 1 || i === 5).map((id) => [id, 2])) });
  const LONG_EMAIL = 'minji.a.very.long.address.for.layout.checks@subdomain.example-company.com';

  for (const scheme of ['light', 'dark']) {
    for (const count of [0, 3, 8]) {
      it(`${scheme}, ${count} challenges (long nickname, long titles, completed + in-progress mix): fits at ${AUDIT_WIDTHS.join('/')}px`, async () => {
        const { page, errors } = await openHub({ signedIn: count ? { email: LONG_EMAIL, ...mix(count) } : { email: LONG_EMAIL }, scheme, challenges: count, viewport: { width: 1440, height: 900 } });
        await page.locator('.hl-ch-user__btn').waitFor();
        await page.locator('#list[aria-busy="false"]').waitFor();
        if (count) await page.locator('.hl-ch-card').first().waitFor();
        for (const width of AUDIT_WIDTHS) {
          await page.setViewportSize({ width, height: 900 });
          await page.waitForTimeout(60);
          assert.deepEqual(await page.evaluate(sticksOut), [], `${scheme} ${count} cards @${width}`);
          await page.locator('#userBtn').click();
          await page.waitForTimeout(30);
          assert.deepEqual(await page.evaluate(sticksOut), [], `${scheme} ${count} cards @${width} with the menu open`);
          await page.keyboard.press('Escape');
        }
        noErrors(errors);
      });
    }
  }

  it('the visitor view fits too (390px and 360px, both themes)', async () => {
    for (const scheme of ['light', 'dark']) {
      const { page } = await openHub({ scheme, challenges: 8, viewport: { width: 390, height: 844 } });
      await page.locator('.hl-ch-card').first().waitFor();
      for (const width of [390, 360]) {
        await page.setViewportSize({ width, height: 844 });
        assert.deepEqual(await page.evaluate(sticksOut), [], `visitor ${scheme} @${width}`);
      }
    }
  });
});

/* ───────── category sections (구간) ───────── */

// ch-first-prompt … ch-security are the fixture challenges (order 1…8). No challenge uses studio-agent365 (its section must stay hidden);
// ch-teams-recap has no category and ch-agent-build an unknown one (both belong in the last "기타" section).
const CATEGORY_OF = {
  'ch-first-prompt': 'quiz',
  'ch-excel-pivot': 'copilot-cowork',
  'ch-long-title': 'copilot-cowork',
  'ch-word-summary': 'code-runtime',
  'ch-agent-build': 'not-a-known-category',
  'ch-automation': 'copilot-cowork',
  'ch-security': 'quiz',
};
const sectionsManifest = (categories = CATEGORY_OF) => {
  const manifest = fixtureManifest({ challenges: 8 });
  for (const lab of manifest.labs) {
    if (lab.kind !== 'challenge') continue;
    if (categories[lab.id]) lab.category = categories[lab.id];
    else delete lab.category;
  }
  return manifest;
};
const sectionIds = (page) => page.locator('.hl-ch-sec').evaluateAll((els) => els.map((e) => e.dataset.category));
const cardsOf = (page, category) => page.locator(`.hl-ch-sec[data-category="${category}"] .hl-ch-card`).evaluateAll((els) => els.map((e) => e.dataset.challenge));
const headOf = (page, category) => page.locator(`.hl-ch-sec[data-category="${category}"] .hl-ch-sec__toggle`);

describe('challenge hub: category sections', () => {
  it('groups the cards by category in the fixed order, cards by order inside, hides empty categories and puts uncategorized ones last under 기타', async () => {
    const { page, errors } = await openHub({ manifest: sectionsManifest() });
    await card(page, 'ch-first-prompt').waitFor();
    assert.deepEqual(await sectionIds(page), ['copilot-cowork', 'code-runtime', 'quiz', 'other']);
    assert.deepEqual(await page.locator('.hl-ch-sec__title').allInnerTexts(), ['코파일럿 · 코워크', '코드 · Managed Runtime', '퀴즈', '기타']);
    assert.deepEqual(await cardsOf(page, 'copilot-cowork'), ['ch-excel-pivot', 'ch-long-title', 'ch-automation']);
    assert.deepEqual(await cardsOf(page, 'code-runtime'), ['ch-word-summary']);
    assert.deepEqual(await cardsOf(page, 'quiz'), ['ch-first-prompt', 'ch-security']);
    assert.deepEqual(await cardsOf(page, 'other'), ['ch-teams-recap', 'ch-agent-build']);
    assert.equal(await page.locator('.hl-ch-card').count(), 8, 'every challenge is shown exactly once');
    assert.equal(await page.getByText('Copilot Studio · Agent 365').count(), 0, 'a category without challenges has no title and no chip');
    // a visitor sees how many challenges each section has, not progress
    assert.deepEqual(await page.locator('.hl-ch-sec__count').allInnerTexts(), ['3개', '1개', '2개', '2개']);
    assert.equal(await page.locator('.hl-ch-sec__meter').count(), 0);
    assert.deepEqual(await page.locator('.hl-ch-jump__chip').evaluateAll((els) => els.map((e) => e.innerText.replace(/\s+/g, ' ').trim())), ['코파일럿 · 코워크 3', '코드 · Managed Runtime 1', '퀴즈 2', '기타 2']);
    // the links of the cards are unchanged
    assert.match(await card(page, 'ch-security').getByRole('link', { name: '로그인하고 시작하기' }).getAttribute('href'), /\/login\/\?next=lab%2F%3Fchallenge%3Dch-security$/);
    assert.equal(await page.locator('#listCount').innerText(), '8개');
    noErrors(errors);
  });

  it('shows "완료 n / 전체 m" per section for a signed-in user, the points card keeps its own totals, and start still goes to lab/?challenge=<id>', async () => {
    const { page, errors } = await openHub({ manifest: sectionsManifest(), signedIn: { nickname: '민지', completed: ['ch-excel-pivot', 'ch-first-prompt', 'ch-security'], progress: { 'ch-long-title': 2 } } });
    await page.locator('.hl-ch-card[data-state="completed"]').first().waitFor();
    assert.deepEqual(await page.locator('.hl-ch-sec__count').allInnerTexts(), ['완료 1 / 3', '완료 0 / 1', '완료 2 / 2', '완료 0 / 2']);
    assert.deepEqual(await page.locator('.hl-ch-jump__count').allInnerTexts(), ['1/3', '0/1', '2/2', '0/2']);
    assert.equal(await page.locator('.hl-ch-sec__meter').count(), 4);
    assert.equal(await headOf(page, 'quiz').locator('.hl-chip--green').count(), 1, 'a finished section is marked green');
    assert.equal(await page.locator('.hl-chip--green.hl-ch-sec__count').count(), 1);
    assert.match(await page.locator('#points').innerText(), /8개 중 3개 완료/);
    assert.equal(await card(page, 'ch-long-title').locator('.hl-ring').getAttribute('style'), '--value: 13'); // 2 of 16 actions
    await card(page, 'ch-agent-build').getByRole('link', { name: '시작하기' }).click();
    await page.waitForURL('**/lab/?challenge=ch-agent-build');
    noErrors(errors);
  });

  it('a section folds and unfolds with its title row, and a folded section stays folded after a reload', async () => {
    const { page, errors } = await openHub({ manifest: sectionsManifest() });
    await card(page, 'ch-first-prompt').waitFor();
    const head = headOf(page, 'quiz');
    assert.equal(await head.getAttribute('aria-expanded'), 'true');
    await head.click();
    assert.equal(await head.getAttribute('aria-expanded'), 'false');
    assert.equal(await card(page, 'ch-first-prompt').isVisible(), false);
    assert.equal(await card(page, 'ch-security').isVisible(), false);
    assert.equal(await card(page, 'ch-excel-pivot').isVisible(), true, 'the other sections are untouched');
    assert.equal(await page.locator('.hl-ch-jump__all').innerText(), '모두 접기');

    await page.reload();
    await page.locator('.hl-ch-sec').first().waitFor();
    assert.equal(await headOf(page, 'quiz').getAttribute('aria-expanded'), 'false', 'remembered in this browser');
    assert.equal(await card(page, 'ch-first-prompt').isVisible(), false);

    await headOf(page, 'quiz').click();
    assert.equal(await card(page, 'ch-first-prompt').isVisible(), true);

    // fold everything, then unfold everything
    await page.locator('.hl-ch-jump__all').click();
    assert.equal(await page.locator('.hl-ch-card:visible').count(), 0);
    assert.equal(await page.locator('.hl-ch-sec__toggle[aria-expanded="true"]').count(), 0);
    assert.equal(await page.locator('.hl-ch-jump__all').innerText(), '모두 펼치기');
    assert.equal(await page.locator('.hl-ch-sec__title:visible').count(), 4, 'the titles stay so the list is still readable');
    await page.locator('.hl-ch-jump__all').click();
    assert.equal(await page.locator('.hl-ch-card:visible').count(), 8);
    noErrors(errors);
  });

  it('a shortcut chip unfolds its section and brings it into view', async () => {
    const { page, errors } = await openHub({ manifest: sectionsManifest(), viewport: { width: 1440, height: 700 } });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await card(page, 'ch-first-prompt').waitFor();
    await headOf(page, 'other').click();
    assert.equal(await card(page, 'ch-teams-recap').isVisible(), false);
    await page.locator('.hl-ch-jump__chip', { hasText: '기타' }).click();
    assert.equal(await headOf(page, 'other').getAttribute('aria-expanded'), 'true');
    await card(page, 'ch-teams-recap').waitFor({ state: 'visible' });
    const top = await page.locator('.hl-ch-sec[data-category="other"]').evaluate((el) => el.getBoundingClientRect().top);
    assert.ok(top >= 0 && top < 700, `the 기타 section is on screen (top ${Math.round(top)})`);
    assert.equal(new URL(page.url()).hash, '', 'the shortcut does not leave a #hash behind');
    noErrors(errors);
  });

  it('shows no shortcut bar for a single section and no 기타 when every challenge has a category', async () => {
    const all = Object.fromEntries(Object.keys(CATEGORY_OF).concat('ch-teams-recap').map((id) => [id, 'code-runtime']));
    const one = await openHub({ manifest: sectionsManifest(all) });
    await card(one.page, 'ch-first-prompt').waitFor();
    assert.deepEqual(await sectionIds(one.page), ['code-runtime']);
    assert.equal(await one.page.locator('.hl-ch-jump').count(), 0);

    const mixed = await openHub({ manifest: sectionsManifest({ ...all, 'ch-teams-recap': 'quiz', 'ch-agent-build': 'quiz' }) });
    await card(mixed.page, 'ch-first-prompt').waitFor();
    assert.deepEqual(await sectionIds(mixed.page), ['code-runtime', 'quiz']);
    assert.equal(await mixed.page.locator('.hl-ch-sec[data-category="other"]').count(), 0);
  });

  it('a list without any category (older manifest) is one 기타 section and nothing breaks', async () => {
    const { page, errors } = await openHub({ manifest: sectionsManifest({}) });
    await card(page, 'ch-first-prompt').waitFor();
    assert.deepEqual(await sectionIds(page), ['other']);
    assert.equal(await page.locator('.hl-ch-card').count(), 8);
    noErrors(errors);
  });

  const AUDIT = [1920, 1440, 1280, 1024, 820, 390];
  for (const scheme of ['light', 'dark']) {
    it(`${scheme}: sections, title rows and shortcut bar fit at ${AUDIT.join('/')}px, signed in and signed out`, async () => {
      for (const signedIn of [null, { nickname: '민지', completed: ['ch-excel-pivot', 'ch-first-prompt', 'ch-security'], progress: { 'ch-long-title': 2 } }]) {
        const { page, errors } = await openHub({ manifest: sectionsManifest(), signedIn, scheme, viewport: { width: 1440, height: 900 } });
        await page.locator('.hl-ch-sec').first().waitFor();
        for (const width of AUDIT) {
          await page.setViewportSize({ width, height: 900 });
          await page.waitForTimeout(60);
          const problems = await page.evaluate(() => {
            const vw = document.documentElement.clientWidth;
            const out = [];
            if (document.documentElement.scrollWidth > vw) out.push(`page scrolls horizontally (${document.documentElement.scrollWidth} > ${vw})`);
            for (const box of document.querySelectorAll('.hl-ch-sec__toggle, .hl-ch-jump')) {
              const r = box.getBoundingClientRect();
              if (r.right > vw + 0.5 || r.left < -0.5) out.push(`${box.className} leaves the viewport`);
              for (const child of box.querySelectorAll('*')) {
                const c = child.getBoundingClientRect();
                if ((!c.width && !c.height) || child.closest('svg')) continue;
                if (c.right > r.right + 0.5 || c.left < r.left - 0.5) out.push(`${box.className} > ${child.className} sticks out`);
              }
            }
            return out;
          });
          assert.deepEqual(problems, [], `${scheme} ${signedIn ? 'signed in' : 'visitor'} @${width}`);
        }
        noErrors(errors);
      }
    });
  }
});
