/*
 * Game challenge in the hub and the instructor view (docs/game-challenge.md), against the in-browser mock API with the real labs/index.json entry
 * of ch-copilot-quiz-surfer: the hub card says "게임" and speaks of rounds, the card follows the user's state, the admin challenge cards carry the
 * same badge, and nothing overflows on phones in either theme. The player and the server flow are covered by tests/player/game.test.mjs and api/test.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { buildAccountsDb, challengeManifest, openChallengeAdmin } from './admin-challenges.helpers.mjs';
import { auditPageLayout } from '../player/game-audit.mjs';
import { fastMockConfig, fixtureManifest, seedUser, signIn, skipNicknamePrompt, startE2E } from './helpers.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const ID = 'ch-copilot-quiz-surfer';
const GAME = JSON.parse(readFileSync(join(ROOT, 'labs', 'index.json'), 'utf8')).labs.find((lab) => lab.id === ID);
const EMAIL = 'minji@example.com';

let env;
before(async () => {
  env = await startE2E();
});
after(async () => env?.close());

const noErrors = (errors) => assert.deepEqual(errors, [], `콘솔/페이지 오류: ${errors.join(' | ')}`);
const stubPlayer = (context) => context.route('**/lab/**', (route) => route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>lab</title><p>player stub</p>' }));
const card = (page, id = ID) => page.locator(`.hl-ch-card[data-challenge="${id}"]`);

async function openHub({ signedIn = null, viewport, scheme = 'light' } = {}) {
  const ctx = await env.newPage({ viewport, colorScheme: scheme, fixture: false });
  const manifest = fixtureManifest({ challenges: 2 });
  manifest.labs.push(GAME);
  await ctx.context.route('**/labs/index.json', (route) => route.fulfill({ contentType: 'application/json', body: JSON.stringify(manifest) }));
  await fastMockConfig(ctx.context);
  await stubPlayer(ctx.context);
  await skipNicknamePrompt(ctx.context);
  await ctx.page.goto(`${env.base}/login/`);
  if (signedIn) {
    await signIn(ctx.page, EMAIL);
    if (signedIn !== true) await seedUser(ctx.page, { email: EMAIL, ...signedIn });
  }
  await ctx.page.goto(`${env.base}/challenges/`);
  await card(ctx.page).waitFor();
  return ctx;
}

describe('hub: the game card', () => {
  it('a visitor sees the 게임 badge, 150점, about 5 minutes, the cover picture and a login link that returns to the player', async () => {
    const { page, errors } = await openHub();
    const c = card(page);
    assert.equal(await c.locator('[data-badge="game"]').innerText(), '게임');
    assert.match(await c.innerText(), /150점[\s\S]*Copilot 퀴즈 러너[\s\S]*약 5분/);
    assert.equal(await card(page, 'ch-first-prompt').locator('[data-badge="game"]').count(), 0, 'only the game is marked');
    assert.match(await c.locator('img').getAttribute('src'), /\/labs\/ch-copilot-quiz-surfer\/shots\/cover\.png$/);
    assert.match(await c.getByRole('link', { name: '로그인하고 시작하기' }).getAttribute('href'), /\/login\/\?next=lab%2F%3Fchallenge%3Dch-copilot-quiz-surfer$/);
    noErrors(errors);
  });

  it('follows the user: start → a run in progress → best score 90 (partial) → a full score (150) that can still be played again', async () => {
    let ctx = await openHub({ signedIn: true });
    assert.equal(await card(ctx.page).getAttribute('data-state'), 'not_started');
    assert.match(await card(ctx.page).locator('.hl-ch-card__badge').innerText(), /최대 150점/);
    const start = card(ctx.page).getByRole('link', { name: '게임 시작하기' });
    assert.match(await start.getAttribute('href'), /\/lab\/\?challenge=ch-copilot-quiz-surfer$/);
    noErrors(ctx.errors);

    // a run that is going on and no score yet
    ctx = await openHub({ signedIn: { progress: { [ID]: 4 } } });
    assert.equal(await card(ctx.page).getAttribute('data-state'), 'in_progress');
    let text = await card(ctx.page).innerText();
    assert.match(text, /도전하는 중이에요/);
    assert.match(text, /문제를 맞히면 점수가 쌓여요/);
    assert.equal(await card(ctx.page).getByRole('link', { name: '다시 도전하기' }).count(), 1);
    noErrors(ctx.errors);

    // a partial best score: not completed, "최고 점수 N점" and what it takes to go higher
    ctx = await openHub({ signedIn: { best: { [ID]: 9 } } });
    assert.equal(await card(ctx.page).getAttribute('data-state'), 'in_progress');
    text = await card(ctx.page).innerText();
    assert.match(text, /최고 점수 90점/);
    assert.match(text, /15문제 중 9문제까지 맞혔어요 · 더 높이면 올라가요/);
    assert.doesNotMatch(text, /완료했어요|다시 해도 포인트|포인트 없음|도전하다 멈췄어요|처음부터 달려요/);
    assert.equal(await card(ctx.page).getByRole('link', { name: '다시 도전하기' }).count(), 1);
    assert.match(await ctx.page.locator('#points').innerText(), /90/);
    assert.match(await ctx.page.locator('#points').innerText(), /0개 완료|1개 중 0개/, 'a partial score is not a completed challenge');
    // the hub also lists two other open challenges (130 points together): what is left counts only the 60 points still open on the game
    assert.match(await ctx.page.locator('#points').innerText(), /190점을 더 받을 수 있어요/);
    noErrors(ctx.errors);

    // a full score: completed, shown as the best score, still playable again without a "no points" warning
    ctx = await openHub({ signedIn: { completed: [ID] } });
    assert.equal(await card(ctx.page).getAttribute('data-state'), 'completed');
    text = await card(ctx.page).innerText();
    assert.match(text, /최고 점수 150점 달성/);
    assert.match(text, /다시 도전해도 점수는 줄지 않아요/);
    assert.doesNotMatch(text, /다시 해도 포인트|포인트 없음|완료했어요 · \+150점/);
    assert.equal(await card(ctx.page).getByRole('link', { name: '다시 도전하기' }).count(), 1);
    assert.equal(await card(ctx.page).getByRole('button').count(), 0, 'the game page resets a finished run itself: no reset button on the card');
    assert.match(await ctx.page.locator('#points').innerText(), /150/);
    noErrors(ctx.errors);
  });

  for (const scheme of ['light', 'dark']) {
    it(`no horizontal overflow and no cut-off text at 1280/768/412/390/360/320 px (${scheme}) in any state`, async () => {
      for (const viewport of [{ width: 1280, height: 900 }, { width: 768, height: 1024 }, { width: 412, height: 915 }, { width: 390, height: 844 }, { width: 360, height: 740 }, { width: 320, height: 640 }]) {
        for (const signedIn of [null, { progress: { [ID]: 4 } }, { best: { [ID]: 9 } }, { completed: [ID] }]) {
          const { page, errors } = await openHub({ signedIn, viewport, scheme });
          const m = await page.evaluate(() => ({ over: document.documentElement.scrollWidth - document.documentElement.clientWidth, cardOver: [...document.querySelectorAll('.hl-ch-card')].some((c) => c.scrollWidth > c.clientWidth + 1) }));
          const where = `${viewport.width}px ${scheme} ${JSON.stringify(signedIn)}`;
          assert.ok(m.over <= 0 && !m.cardOver, `${where}: overflow ${JSON.stringify(m)}`);
          // the game card and the points summary: nothing cut off (an ellipsis or a clip), outside the screen or overlapping
          assert.deepEqual(await page.evaluate(auditPageLayout, { roots: [`.hl-ch-card[data-challenge="${ID}"]`, '#points'], header: false }), [], `${where}: the game card and the points summary`);
          noErrors(errors);
        }
      }
    });
  }
});

describe('instructor view: challenge statistics', () => {
  const manifest = () => ({ ...challengeManifest({ count: 2 }), labs: [...challengeManifest({ count: 2 }).labs, GAME] });
  const users = () => [
    { email: 'minji@example.com', nickname: '민지', seen: 1, done: { 'ch-1': 'all', [ID]: 'all' }, sec: 70 },
    { email: 'junho@example.com', nickname: '준호', seen: 5, done: { [ID]: 6 } },
    { email: 'seoyeon@example.com', nickname: '서연', seen: 9, done: { 'ch-1': 'all' } },
  ];

  it('the game gets a 게임 badge on its card and its funnel numbers like any other challenge', async () => {
    const m = manifest();
    const { page, errors } = await openChallengeAdmin(env, { manifest: m, db: buildAccountsDb({ users: users(), manifest: m }) });
    const game = page.locator('.adm-ch-card', { hasText: 'Copilot 퀴즈 러너' });
    await game.waitFor();
    assert.equal(await game.locator('[data-f="game"]').isVisible(), true);
    assert.match(await game.locator('[data-f="points"]').innerText(), /최대 150점/);
    assert.equal(await game.locator('[data-f="started"]').innerText(), '2명');
    assert.equal(await game.locator('[data-f="completedLabel"]').innerText(), '만점', 'a game keeps a best score: a completion is a full score');
    assert.equal(await game.locator('[data-f="completed"]').innerText(), '1명');
    assert.equal(await game.locator('[data-f="rate"]').innerText(), '50%');
    assert.equal(await game.locator('[data-f="scored"]').innerText(), '1명');
    assert.equal(await game.locator('[data-f="avgBest"]').innerText(), '150점');
    const other = page.locator('.adm-ch-card').filter({ hasNotText: 'Copilot 퀴즈 러너' }).first();
    assert.equal(await other.locator('[data-f="game"]').isVisible(), false, 'the badge is only for the game');
    assert.equal(await other.locator('[data-f="completedLabel"]').innerText(), '완주');
    assert.equal(await other.locator('[data-f="scoredWrap"]').isVisible(), false, 'the score lines are only for the game');
    assert.match(await other.locator('[data-f="points"]').innerText(), /^\+\d+점$/);
    noErrors(errors);
  });

  it('a phone-width instructor view with the game card does not overflow and cuts nothing off (light and dark, 1280 down to 320)', async () => {
    const m = manifest();
    for (const colorScheme of ['light', 'dark']) {
      for (const width of [1280, 768, 390, 360, 320]) {
        const { page, errors } = await openChallengeAdmin(env, { manifest: m, db: buildAccountsDb({ users: users(), manifest: m }), viewport: { width, height: width > 700 ? 900 : 844 }, colorScheme });
        await page.locator('.adm-ch-card', { hasText: 'Copilot 퀴즈 러너' }).waitFor();
        const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        assert.ok(over <= 0, `${colorScheme} ${width}px: ${over}px too wide`);
        const issues = await page.evaluate(auditPageLayout, { roots: ['.adm-ch-card'], header: false });
        assert.deepEqual(issues, [], `${colorScheme} ${width}px: the challenge cards`);
        noErrors(errors);
      }
    }
  });
});
