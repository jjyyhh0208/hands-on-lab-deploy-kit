import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { ROSTER_12, buildDb, mutateDb, readDb, seedDb, startE2E, until } from './helpers.mjs';

let env;
before(async () => {
  env = await startE2E();
});
after(async () => env?.close());

const openDb = (extra = []) =>
  buildDb({
    classes: [
      { id: 'c_seed1', title: '11월 Copilot 교육', labId: 'copilot-superapp', open: 1, students: [{ nick: '민지', done: 0, seen: 2 }], ageMin: 20 },
      { id: 'c_seed2', title: 'AI Foundry 입문', labId: 'azure-foundry', open: 1, students: [], ageMin: 10 },
      ...extra,
    ],
  });

async function joinPage(path = '', { db = openDb(), viewport, colorScheme } = {}) {
  const ctx = await env.newPage({ viewport, colorScheme });
  await ctx.page.goto(`${env.base}/join/`);
  if (db) await seedDb(ctx.page, db);
  await ctx.page.goto(`${env.base}/join/${path}`);
  return ctx;
}
const noErrors = (errors) => assert.deepEqual(errors, [], `콘솔/페이지 오류: ${errors.join(' | ')}`);
const hintText = (page) => page.locator('#nickHint').innerText();

describe('join: choosing a class', () => {
  it('groups open classes by topic and requires a pick when several are open', async () => {
    const { page, errors } = await joinPage();
    await page.locator('.jn-class').first().waitFor();
    assert.equal(await page.locator('.jn-group').count(), 2);
    assert.equal(await page.locator('.jn-class').count(), 2);
    assert.equal(await page.locator('input[name="class"]:checked').count(), 0);

    await page.locator('#nick').fill('새싹');
    await page.locator('#submit').click();
    await page.locator('#formError .kit-banner').waitFor();
    assert.match(await page.locator('#formError').innerText(), /클래스를 먼저 골라/);

    await page.locator('.jn-class', { hasText: 'AI Foundry' }).click();
    assert.equal(await page.locator('input[name="class"][value="c_seed2"]').isChecked(), true);
    noErrors(errors);
  });

  it('?class= pre-selects the invited class and focuses the nickname; ?lab= filters the topic', async () => {
    const a = await joinPage('?lab=copilot-superapp&class=c_seed1');
    await a.page.locator('input[name="class"][value="c_seed1"]:checked').waitFor({ state: 'attached' });
    assert.equal(await a.page.evaluate(() => document.activeElement?.id), 'nick');

    const b = await joinPage('?lab=azure-foundry');
    await b.page.locator('.jn-class').first().waitFor();
    assert.equal(await b.page.locator('.jn-class').count(), 1);
    assert.equal(await b.page.locator('input[name="class"]:checked').count(), 1, 'a single class is pre-selected');
    await b.page.getByRole('button', { name: '다른 주제도 보기' }).click();
    await b.page.waitForFunction(() => document.querySelectorAll('.jn-class').length === 2);
    assert.ok(!b.page.url().includes('lab='));
  });

  it('explains when the invited class is not open any more and still lists the others', async () => {
    const db = openDb([{ id: 'c_closed', title: '닫힌 반', labId: 'copilot-superapp', enrollmentOpen: false, students: [] }]);
    const { page } = await joinPage('?class=c_closed', { db });
    await page.locator('#liveNotice .kit-banner').waitFor();
    assert.match(await page.locator('#liveNotice').innerText(), /초대받은 클래스가 지금은 참여를 받지 않아요/);
    assert.equal(await page.locator('.jn-class').count(), 2);
  });

  it('shows a friendly empty state and picks up a newly opened class by itself', async () => {
    const closed = buildDb({ classes: [{ id: 'c_seed1', title: '곧 열릴 반', labId: 'copilot-superapp', enrollmentOpen: false, students: [] }] });
    const { page, errors } = await joinPage('', { db: closed });
    await page.locator('.jn-empty').waitFor();
    assert.match(await page.locator('.jn-empty').innerText(), /지금 참여할 수 있는 클래스가 없어요/);
    assert.equal(await page.locator('#nickStep').isHidden(), true);
    assert.equal(await page.locator('#submit').isHidden(), true);

    await mutateDb(page, (db) => {
      db.classes.c_seed1.enrollmentOpen = true;
    });
    await page.locator('.jn-class', { hasText: '곧 열릴 반' }).waitFor({ timeout: 9000 });
    assert.equal(await page.locator('#nickStep').isVisible(), true);
    noErrors(errors);
  });

  it('tells the student when the selected class closes while they are typing', async () => {
    const { page } = await joinPage('?class=c_seed2');
    await page.locator('input[name="class"][value="c_seed2"]:checked').waitFor({ state: 'attached' });
    await mutateDb(page, (db) => {
      db.classes.c_seed2.enrollmentOpen = false;
    });
    await page.locator('.hl-toast', { hasText: '선택한 클래스의 참여가 닫혔어요' }).waitFor({ timeout: 9000 });
    assert.equal(await page.locator('input[name="class"]:checked').count(), 0);
  });

  it('class cards are real radios: arrow keys move the selection', async () => {
    const { page } = await joinPage();
    await page.locator('.jn-class').first().waitFor();
    await page.locator('input[name="class"]').first().focus();
    await page.keyboard.press('ArrowDown');
    assert.equal(await page.locator('input[name="class"]:checked').count(), 1);
    await page.keyboard.press('ArrowDown');
    assert.equal(await page.locator('input[name="class"]:checked').count(), 1);
  });

  it('escapes class titles', async () => {
    const db = buildDb({ classes: [{ id: 'c_x', title: '<img src=x onerror="window.__xss=1">', labId: 'copilot-superapp', students: [] }] });
    const { page } = await joinPage('', { db });
    await page.locator('.jn-class').waitFor();
    assert.equal(await page.locator('.jn-class img').count(), 0);
    assert.equal(await page.evaluate(() => window.__xss), undefined);
    assert.match(await page.locator('.kit-choice__title').innerText(), /<img src=x/);
  });
});

describe('join: nickname and joining', () => {
  it('validates length and emptiness live, and maps "taken" to suggestions that work', async () => {
    const { page, errors } = await joinPage('?class=c_seed1');
    await page.locator('#nick').waitFor();

    await page.locator('#submit').click();
    assert.match(await hintText(page), /닉네임을 입력해 주세요/);
    assert.equal(await page.locator('#nick').getAttribute('aria-invalid'), 'true');

    await page.locator('#nick').fill('가'.repeat(21));
    assert.match(await hintText(page), /20자 이하로 줄여 주세요. \(지금 21자\)/);
    assert.equal(await page.locator('#nickCount').innerText(), '21/20');
    assert.equal(await page.locator('#nickCount.is-over').count(), 1);
    await page.locator('#submit').click();
    assert.equal(await page.locator('.kit-pop').count(), 0, 'too-long nickname must not submit');

    await page.locator('#nick').fill('  민지  ');
    await page.locator('#submit').click();
    await page.locator('#nickHint.hl-hint--error', { hasText: '이미 쓰고 있는 닉네임' }).waitFor();
    const suggestions = await page.locator('#suggest button').allInnerTexts();
    assert.deepEqual(suggestions, ['민지2', '민지3']);

    await page.locator('#suggest button', { hasText: '민지2' }).click();
    assert.equal(await page.locator('#nick').inputValue(), '민지2');
    await page.locator('#submit').click();
    await page.locator('.jn-card').waitFor();
    assert.match(await page.locator('.jn-card h2').innerText(), /민지2님, 환영해요/);
    noErrors(errors);
  });

  it('joins, stores the token, shows a welcome and redirects to lab/?class=<id>', async () => {
    const { page, context } = await joinPage('?class=c_seed1');
    const nick = '<b>코파일럿</b>';
    await page.locator('#nick').fill(nick);
    await page.locator('#submit').click();
    await page.locator('.jn-card').waitFor();
    assert.equal(await page.locator('.jn-card h2').innerText(), `${nick}님, 환영해요!`);
    assert.equal(await page.locator('.jn-card h2 b').count(), 0);
    assert.match(await page.locator('.jn-card .hl-chip--blue').innerText(), /11월 Copilot 교육/);
    const stored = JSON.parse(await page.evaluate(() => sessionStorage.getItem('hl.student.token')));
    assert.ok(stored.token && stored.expiresAt);
    assert.equal(await page.evaluate(() => localStorage.getItem('hl.student.token')), null, 'the student token is per tab (sessionStorage), never localStorage');
    assert.ok(!page.url().includes(stored.token), 'token must never appear in the URL');

    const db = await readDb(page);
    const joined = Object.values(db.participants).find((p) => p.nickname === nick);
    assert.equal(joined.classId, 'c_seed1');
    await page.waitForURL(/\/lab\/\?class=c_seed1$/, { timeout: 8000 });
    assert.ok(context);
  });

  it('shows a friendly message when the class closes right before submitting', async () => {
    const { page } = await joinPage('?class=c_seed2');
    await page.locator('#nick').fill('늦은학생');
    await mutateDb(page, (db) => {
      db.classes.c_seed2.enrollmentOpen = false;
    });
    await page.locator('#submit').click();
    await page.locator('#formError .kit-banner').waitFor();
    assert.match(await page.locator('#formError').innerText(), /참여가 닫혔어요/);
    assert.equal(await page.locator('.jn-card').count(), 0);
  });
});

describe('join: resume or restart', () => {
  async function joined(nick = '이어하기') {
    const ctx = await joinPage('?class=c_seed1');
    await ctx.page.locator('#nick').fill(nick);
    await ctx.page.locator('#submit').click();
    await ctx.page.locator('.jn-card').waitFor();
    await ctx.page.goto(`${env.base}/join/`);
    return ctx;
  }

  it('offers continue / restart / switch when a token already exists', async () => {
    const { page, errors } = await joined();
    await page.locator('.jn-card[aria-label="이어하기"]').waitFor();
    assert.match(await page.locator('.jn-card h2').innerText(), /이어하기님/);
    assert.match(await page.locator('.jn-card').innerText(), /진도 0%/);
    assert.match(await page.locator('[data-act="continue"]').first().getAttribute('href'), /\/lab\/\?class=c_seed1$/);
    assert.equal(await page.locator('#joinForm').count(), 0);

    await mutateDb(page, (db) => {
      Object.values(db.participants).find((p) => p.nickname === '이어하기').done = 5;
    });
    await page.reload();
    await page.getByText('진도 29%').waitFor();
    await page.getByRole('button', { name: '처음부터 다시 하기' }).click();
    await page.locator('.hl-modal').getByRole('button', { name: '취소' }).click();
    assert.equal(Object.values((await readDb(page)).participants).find((p) => p.nickname === '이어하기').done, 5);
    await page.getByRole('button', { name: '처음부터 다시 하기' }).click();
    await page.locator('.hl-modal').getByRole('button', { name: '처음부터', exact: true }).click();
    await page.waitForURL(/\/lab\/\?class=c_seed1$/);
    assert.equal(Object.values((await readDb(page)).participants).find((p) => p.nickname === '이어하기').done, 0);
    noErrors(errors);
  });

  it('switching identity asks first, clears this device and shows the join form again', async () => {
    const { page } = await joined();
    await page.getByRole('button', { name: '다른 닉네임으로 참여하기' }).click();
    await page.locator('.hl-modal').getByRole('button', { name: '다른 닉네임으로 참여' }).click();
    await page.locator('#joinForm').waitFor();
    assert.equal(await page.evaluate(() => sessionStorage.getItem('hl.student.token')), null);
    await page.locator('.jn-class').first().waitFor();
  });

  it('an invite to a different class makes "join the new class" the main action', async () => {
    const { page } = await joined();
    await page.goto(`${env.base}/join/?class=c_seed2`);
    await page.locator('.jn-card[aria-label="이어하기"]').waitFor();
    assert.equal(await page.locator('.jn-card__actions .hl-btn--primary').innerText(), '새 클래스에 참여하기');
    await page.locator('[data-act="switch"]').click();
    await page.locator('.hl-modal').getByRole('button', { name: '다른 닉네임으로 참여' }).click();
    await page.locator('input[name="class"][value="c_seed2"]:checked').waitFor({ state: 'attached' });
  });

  it('a finished/archived class cannot be resumed and a revoked token falls back to the form silently', async () => {
    const { page, errors } = await joined();
    await mutateDb(page, (db) => {
      db.classes.c_seed1.archived = true;
      db.classes.c_seed1.enrollmentOpen = false;
    });
    await page.reload();
    await page.locator('.jn-card .kit-banner', { hasText: '종료된 클래스예요' }).waitFor();
    assert.equal(await page.locator('[data-act="continue"]').count(), 0);

    await mutateDb(page, (db) => {
      db.sessions = {};
    });
    await page.reload();
    await page.locator('#joinForm').waitFor();
    assert.equal(await page.locator('#notice .kit-banner').count(), 0);
    assert.equal(errors.filter((e) => !/401/.test(e)).length, 0, errors.join(' | '));
  });
});

describe('join: responsive', () => {
  for (const scheme of ['light', 'dark']) {
    it(`390px ${scheme}: no horizontal overflow (form, welcome, empty)`, async () => {
      const { page } = await joinPage('?class=c_seed1', { viewport: { width: 390, height: 844 }, colorScheme: scheme });
      const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      await page.locator('#nick').waitFor();
      assert.equal(await overflow(), 0, 'form');
      await page.locator('#nick').fill('가'.repeat(20));
      await page.locator('#submit').click();
      await page.locator('.jn-card').waitFor();
      assert.equal(await overflow(), 0, 'welcome');
      const empty = await joinPage('', { db: buildDb({ classes: [] }), viewport: { width: 390, height: 844 }, colorScheme: scheme });
      await empty.page.locator('.jn-empty').waitFor();
      assert.equal(await empty.page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0, 'empty');
    });
  }
});
