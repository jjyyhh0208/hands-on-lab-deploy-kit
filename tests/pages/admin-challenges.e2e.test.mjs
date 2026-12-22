import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { readDb, startE2E, until } from './helpers.mjs';
import {
  CHALLENGE_TITLES,
  LONG_TITLE,
  buildAccountsDb,
  challengeManifest,
  contractStats,
  contractUser,
  json,
  manyUsers,
  openChallengeAdmin,
  openLiveChallengeAdmin,
  pendingTimers,
  sampleUsers,
} from './admin-challenges.helpers.mjs';

let env;
before(async () => {
  env = await startE2E();
});
after(async () => env?.close());

const MANIFEST = challengeManifest({ count: 3 });
const seeded = (users = sampleUsers(), manifest = MANIFEST) => buildAccountsDb({ users, manifest });
const open = (options = {}) => openChallengeAdmin(env, { manifest: MANIFEST, db: seeded(), spy: true, ...options });

const rows = (page) => page.locator('.adm-ch-item');
const rowOf = (page, text) => page.locator('.adm-ch-item', { hasText: text });
const cardOf = (page, title) => page.locator('.adm-ch-card', { hasText: title });
const tile = (page, id) => page.locator(`[data-tile="${id}"] b`);
const drawer = (page) => page.locator('.adm-ch-drawer__panel');
const modal = (page) => page.locator('.kit-modal');
const waitRows = (page, n) => page.waitForFunction((count) => document.querySelectorAll('.adm-ch-item').length === count, n);
const noErrors = (errors) => assert.deepEqual(errors, [], `콘솔/페이지 오류: ${errors.join(' | ')}`);
const idOf = (db, email) => Object.values(db.users).find((u) => u.email === email)?.id;
const toasts = (page) => page.locator('.hl-toast');

/** What the signed-in user would see in the hub (api.challenges.list with a mock user token). */
const hubOf = (page, email) =>
  page.evaluate(async (who) => {
    const { api } = await import('/assets/js/shared/api-client.js');
    api.auth.setTokenProvider(async () => window.HL_MOCK.userTokenFor(who).token);
    try {
      return (await api.challenges.list()).challenges.map((c) => ({ id: c.id, status: c.state.status, completed: c.state.completed, done: c.state.doneActions, points: c.state.pointsAwarded }));
    } finally {
      api.auth.setTokenProvider(null);
    }
  }, email);

describe('admin mode toggle [클래스 | 챌린지]', () => {
  it('appears after login only, defaults to class mode, and switching is remembered, replaces the URL and adds no history entry', async () => {
    const { page, errors } = await env.newPage();
    await page.goto(`${env.base}/admin/`);
    assert.equal(await page.locator('#modeBar').isHidden(), true, 'not on the login card');
    await page.locator('#adminKey').fill('demo');
    await page.locator('#loginSubmit').click();
    await page.locator('#newClass').waitFor();

    const tablist = page.getByRole('tablist', { name: '관리 모드' });
    assert.equal(await tablist.isVisible(), true);
    assert.equal(await tablist.getByRole('tab').count(), 2);
    assert.equal(await page.getByRole('tab', { name: '클래스' }).getAttribute('aria-selected'), 'true');
    assert.equal(await page.getByRole('tab', { name: '챌린지' }).getAttribute('aria-selected'), 'false');
    assert.equal(await page.locator('#app').getAttribute('role'), 'tabpanel');

    const historyBefore = await page.evaluate(() => history.length);
    await page.getByRole('tab', { name: '챌린지' }).click();
    await page.locator('.adm-ch').waitFor();
    assert.equal(await page.getByRole('tab', { name: '챌린지' }).getAttribute('aria-selected'), 'true');
    assert.match(page.url(), /\?mode=challenge$/);
    assert.equal(await page.evaluate(() => history.length), historyBefore, 'replaceState: no new history entry');
    assert.equal(await page.evaluate(() => localStorage.getItem('hl.admin.mode')), 'challenge');
    assert.match(await page.title(), /챌린지/);
    assert.equal(await page.locator('#newClass').count(), 0, 'class home is gone');

    await page.goto(`${env.base}/admin/`);
    await page.locator('.adm-ch').waitFor();
    assert.match(page.url(), /\?mode=challenge$/, 'the remembered mode is reflected in the address');

    await page.getByRole('tab', { name: '클래스' }).click();
    await page.locator('#newClass').waitFor();
    assert.match(page.url(), /\?mode=class$/);
    assert.equal(await page.evaluate(() => localStorage.getItem('hl.admin.mode')), 'class');
    await page.goto(`${env.base}/admin/`);
    await page.locator('#newClass').waitFor();
    noErrors(errors);
  });

  it('?mode=challenge and ?mode=class both work; ?class= and ?lab= deep links force class mode', async () => {
    const { page } = await open({ mode: null });
    await page.goto(`${env.base}/admin/?mode=class`);
    await page.locator('#newClass').waitFor();
    await page.goto(`${env.base}/admin/?mode=challenge`);
    await page.locator('.adm-ch').waitFor();

    await page.goto(`${env.base}/admin/?lab=copilot-superapp&mode=challenge`);
    await page.locator('.adm-topic.is-focus').waitFor();
    assert.equal(await page.getByRole('tab', { name: '클래스' }).getAttribute('aria-selected'), 'true');
    assert.equal(await page.locator('.adm-ch').count(), 0);

    await page.goto(`${env.base}/admin/?mode=challenge`);
    await page.locator('.adm-ch').waitFor();
    const classId = await page.evaluate(async () => {
      const { api } = await import('/assets/js/shared/api-client.js');
      return (await api.admin.createClass({ title: '딥링크 클래스', labId: 'copilot-superapp' })).class.id;
    });
    await page.goto(`${env.base}/admin/?class=${classId}`);
    await page.locator('.adm-head__title').waitFor();
    assert.equal(await page.getByRole('tab', { name: '클래스' }).getAttribute('aria-selected'), 'true');
    assert.equal(await page.evaluate(() => localStorage.getItem('hl.admin.mode')), 'class', 'the forced mode is what is remembered');
  });

  it('is a keyboard-operable tablist: arrows/Home/End move and activate, roving tabindex, visible focus', async () => {
    const { page } = await open({ mode: null });
    await page.locator('#newClass').waitFor();
    assert.deepEqual(await page.locator('#modeTabs [role="tab"]').evaluateAll((tabs) => tabs.map((t) => t.tabIndex)), [0, -1]);

    await page.locator('#mode-class').focus();
    await page.keyboard.press('ArrowRight');
    await page.locator('.adm-ch').waitFor();
    assert.equal(await page.evaluate(() => document.activeElement.id), 'mode-challenge');
    assert.equal(await page.getByRole('tab', { name: '챌린지' }).getAttribute('aria-selected'), 'true');
    assert.deepEqual(await page.locator('#modeTabs [role="tab"]').evaluateAll((tabs) => tabs.map((t) => t.tabIndex)), [-1, 0]);
    const outline = await page.locator('#mode-challenge').evaluate((n) => ({ style: getComputedStyle(n).outlineStyle, width: parseFloat(getComputedStyle(n).outlineWidth) }));
    assert.notEqual(outline.style, 'none', 'keyboard focus is visible');
    assert.ok(outline.width >= 2);

    await page.keyboard.press('ArrowRight'); // wraps
    await page.locator('#newClass').waitFor();
    assert.equal(await page.evaluate(() => document.activeElement.id), 'mode-class');
    await page.keyboard.press('End');
    await page.locator('.adm-ch').waitFor();
    await page.keyboard.press('Home');
    await page.locator('#newClass').waitFor();
    await page.keyboard.press('ArrowLeft');
    await page.locator('.adm-ch').waitFor();
    assert.equal(await page.evaluate(() => document.activeElement.id), 'mode-challenge');
  });

  it('switching back to class mode returns to the class that was open', async () => {
    const { page } = await open({ db: seeded(), mode: null });
    const classId = await page.evaluate(async () => {
      const { api } = await import('/assets/js/shared/api-client.js');
      return (await api.admin.createClass({ title: '돌아올 클래스', labId: 'copilot-superapp' })).class.id;
    });
    await page.goto(`${env.base}/admin/?class=${classId}`);
    await page.locator('.adm-head__title').waitFor();
    await page.getByRole('tab', { name: '챌린지' }).click();
    await page.locator('.adm-ch').waitFor();
    assert.equal(await page.locator('.adm-head__title').count(), 0);
    await page.getByRole('tab', { name: '클래스' }).click();
    await page.locator('.adm-head__title', { hasText: '돌아올 클래스' }).waitFor();
    assert.match(page.url(), new RegExp(`class=${classId}`));
  });

  it('leaves no timers behind: leaving challenge mode stops its polling and its clock, entering it starts exactly one set', async () => {
    const { page } = await open({ mode: null });
    await page.locator('#newClass').waitFor();
    assert.equal((await pendingTimers(page)).challenge, 0, 'class mode has no challenge timers');

    await page.getByRole('tab', { name: '챌린지' }).click();
    await rows(page).first().waitFor();
    await until(async () => (await pendingTimers(page)).poll === 2, { message: 'stats + users pollers are scheduled' });
    assert.equal((await pendingTimers(page)).challenge, 1, 'the 1 s label clock');

    for (let round = 0; round < 3; round++) {
      await page.getByRole('tab', { name: '클래스' }).click();
      await page.locator('#newClass').waitFor();
      for (let i = 0; i < 8; i++) {
        const t = await pendingTimers(page);
        assert.equal(t.challenge, 0, `round ${round}: challenge timers after leaving`);
        assert.ok(t.poll <= 1, `round ${round}: only the class list poller may run, saw ${t.poll}`);
        await page.waitForTimeout(150);
      }
      await page.getByRole('tab', { name: '챌린지' }).click();
      await rows(page).first().waitFor();
      await until(async () => (await pendingTimers(page)).poll === 2, { message: `round ${round}: pollers re-created once` });
      assert.ok((await pendingTimers(page)).poll <= 2);
    }

    // an open drawer polls too, and it stops with the drawer
    await rows(page).first().locator('[data-open]').click();
    await drawer(page).waitFor();
    await until(async () => (await pendingTimers(page)).poll === 3);
    await page.keyboard.press('Escape');
    await drawer(page).waitFor({ state: 'detached' });
    await until(async () => (await pendingTimers(page)).poll === 2);
    await page.getByRole('tab', { name: '클래스' }).click();
    await page.locator('#newClass').waitFor();
    assert.equal((await pendingTimers(page)).challenge, 0);
  });
});

describe('challenge mode: category sections', () => {
  // ch-1 … ch-6 → quiz / copilot-cowork / (none) / code-runtime / unknown id / copilot-cowork; order = 1…6
  const sectioned = () => {
    const manifest = challengeManifest({ count: 6 });
    const categories = { 'ch-1': 'quiz', 'ch-2': 'copilot-cowork', 'ch-3': null, 'ch-4': 'code-runtime', 'ch-5': 'not-a-known-category', 'ch-6': 'copilot-cowork' };
    for (const lab of manifest.labs) {
      if (!(lab.id in categories)) continue;
      if (categories[lab.id]) lab.category = categories[lab.id];
      else delete lab.category;
    }
    return manifest;
  };
  const sectionIds = (page) => page.locator('.adm-ch-sec').evaluateAll((els) => els.map((e) => e.dataset.category));
  const cardsIn = (page, id) => page.locator(`.adm-ch-sec[data-category="${id}"] .adm-ch-card .adm-ch-card__title`).allInnerTexts();

  it('splits the cards like the hub: fixed category order, manifest order inside, 기타 last, empty categories hidden, titles + counts', async () => {
    const manifest = sectioned();
    const { page, errors } = await openChallengeAdmin(env, { manifest, db: seeded(sampleUsers(), manifest), spy: true });
    await page.locator('.adm-ch-card').first().waitFor();
    assert.deepEqual(await sectionIds(page), ['copilot-cowork', 'code-runtime', 'quiz', 'other']);
    assert.deepEqual(await page.locator('.adm-ch-sec__title').allInnerTexts(), ['코파일럿 · 코워크', '코드 · Managed Runtime', '퀴즈', '기타']);
    const title = (n) => CHALLENGE_TITLES[n - 1];
    assert.deepEqual(await cardsIn(page, 'copilot-cowork'), [title(2), title(6)]);
    assert.deepEqual(await cardsIn(page, 'code-runtime'), [title(4)]);
    assert.deepEqual(await cardsIn(page, 'quiz'), [title(1)]);
    assert.deepEqual(await cardsIn(page, 'other'), [title(3), title(5)]);
    assert.equal(await page.locator('.adm-ch-card').count(), 6);
    assert.deepEqual(await page.locator('[data-f="secCount"]').allInnerTexts(), ['2개', '1개', '1개', '2개']);
    assert.match(await page.locator('[data-f="secDone"]').first().innerText(), /^완주 \d+회$/);
    assert.equal(await page.getByText('Copilot Studio · Agent 365').count(), 0, 'no title for a category without challenges');
    noErrors(errors);
  });

  it('a section folds with its title row, stays folded across the 5 s refresh and after a reload, and unfolds again', async () => {
    const manifest = sectioned();
    const { page, errors } = await openChallengeAdmin(env, { manifest, db: seeded(sampleUsers(), manifest) });
    await page.locator('.adm-ch-card').first().waitFor();
    const head = page.locator('.adm-ch-sec[data-category="copilot-cowork"] .adm-ch-sec__toggle');
    assert.equal(await head.getAttribute('aria-expanded'), 'true');
    await head.click();
    assert.equal(await head.getAttribute('aria-expanded'), 'false');
    assert.equal(await page.locator('.adm-ch-sec[data-category="copilot-cowork"] .adm-ch-card:visible').count(), 0);
    assert.equal(await page.locator('.adm-ch-sec[data-category="quiz"] .adm-ch-card:visible').count(), 1, 'other sections are untouched');

    // the page polls: a refresh must not open it again
    await page.waitForTimeout(5600);
    assert.equal(await head.getAttribute('aria-expanded'), 'false');

    await page.reload();
    await page.locator('.adm-ch-sec').first().waitFor();
    assert.equal(await page.locator('.adm-ch-sec[data-category="copilot-cowork"] .adm-ch-sec__toggle').getAttribute('aria-expanded'), 'false', 'remembered in this browser');
    await page.locator('.adm-ch-sec[data-category="copilot-cowork"] .adm-ch-sec__toggle').click();
    assert.equal(await page.locator('.adm-ch-sec[data-category="copilot-cowork"] .adm-ch-card:visible').count(), 2);
    noErrors(errors);
  });

  it('keeps the publish switch working inside a section', async () => {
    const manifest = sectioned();
    const { page, errors } = await openChallengeAdmin(env, { manifest, db: seeded(sampleUsers(), manifest) });
    const card = page.locator('.adm-ch-sec[data-category="quiz"] .adm-ch-card').first();
    await card.waitFor();
    const toggle = card.getByRole('switch', { name: /허브에 공개/ });
    assert.equal(await toggle.isChecked(), true);
    await toggle.click();
    await toasts(page).filter({ hasText: '허브에서 숨겼어요' }).first().waitFor();
    await card.getByText('허브에서 숨김').waitFor();
    assert.equal(await page.locator('.adm-ch-sec[data-category="quiz"] .adm-ch-card').count(), 1, 'a hidden challenge stays in its section');
    noErrors(errors);
  });
});

describe('challenge mode: statistics and users', () => {
  it('shows the summary tiles, per-challenge cards, points distribution and users from the seeded mock', async () => {
    const { page, errors } = await open();
    await waitRows(page, 6);
    await page.locator('.adm-ch-card').first().waitFor();

    assert.equal(await tile(page, 'users').innerText(), '6');
    assert.equal(await tile(page, 'active').innerText(), '5');
    assert.equal(await tile(page, 'completions').innerText(), '7');
    assert.equal(await tile(page, 'points').innerText(), '625');
    assert.match(await page.locator('[data-tile="users"]').innerText(), /가입한 사용자\s*6\s*명/);

    const cards = page.locator('.adm-ch-card');
    assert.equal(await cards.count(), 3);
    assert.deepEqual(await page.locator('.adm-ch-card__title').allInnerTexts(), CHALLENGE_TITLES.slice(0, 3));
    const first = cardOf(page, CHALLENGE_TITLES[0]);
    assert.equal(await first.locator('[data-f="rate"]').innerText(), '80%');
    assert.equal(await first.locator('[data-f="started"]').innerText(), '5명');
    assert.equal(await first.locator('[data-f="completed"]').innerText(), '4명');
    assert.equal(await first.locator('[data-f="avg"]').innerText(), '약 10분');
    assert.equal(await first.locator('[data-f="p50"]').innerText(), '약 10분');
    assert.equal(await first.locator('[data-f="points"]').innerText(), '+75점');
    const bar = first.getByRole('progressbar');
    assert.equal(await bar.getAttribute('aria-valuenow'), '80');
    assert.match(await bar.getAttribute('aria-label'), /완주율 80%/);

    // distribution: readable as text, bars are decoration
    const dist = page.getByRole('list', { name: '포인트 구간별 사용자 수' });
    const text = await dist.innerText();
    assert.match(text, /0점\s*2명\s*33%/);
    assert.match(text, /50–99점\s*2명/);
    assert.match(text, /500점 이상\s*0명/);
    assert.equal(await dist.locator('.adm-ch-dist__track').first().getAttribute('aria-hidden'), 'true');
    assert.match(await page.locator('[data-f="distSub"]').innerText(), /625점이 지급됐어요/);

    // users: nickname or the empty wording, the full e-mail, points, completed chips, relative time
    const minji = rowOf(page, '민지');
    assert.match(await minji.innerText(), /minji@example\.com/);
    assert.match(await minji.innerText(), /175\s*점/);
    assert.equal(await minji.locator('.adm-ch-chip:not(.adm-ch-chip--more)').count(), 2);
    assert.match(await minji.locator('.adm-ch-chip').first().innerText(), /첫 프롬프트 보내기/);
    assert.equal(await minji.locator('[data-f="seen"]').innerText(), '1분 전');
    assert.match(await rowOf(page, 'doyun.kim@fabrikam.com').locator('.adm-ch-nick').innerText(), /닉네임 없음/);
    assert.match(await rowOf(page, 'Ethan').locator('.adm-ch-mail').innerText(), /이메일 없음/);
    assert.equal(await rowOf(page, 'Ethan').locator('.adm-ch-chip:not(.adm-ch-chip--more)').count(), 3);
    assert.match(await rowOf(page, '서연').innerText(), /아직 없어요/);
    assert.match(await page.locator('.adm-ch-privacy').innerText(), /이메일은 강사에게만 보여요/);
    assert.equal(await page.locator('[data-f="matched"]').innerText(), '6명');
    assert.equal(await page.locator('.adm-ch-body > :first-child').getAttribute('aria-labelledby'), 'chUsersTitle', 'the user card comes first in the DOM (Tab order = screen order), above the summary tiles');
    assert.ok((await page.locator('.adm-ch-users').boundingBox()).y < (await page.locator('.adm-ch-tiles').boundingBox()).y);

    // hub link + sign-up hint
    assert.match(await page.locator('[data-f="hubLink"]').innerText(), /\/challenges\/$/);
    assert.match(await page.locator('.adm-ch-hint').innerText(), /일회용 코드/);
    assert.equal(await page.locator('.adm-ch-live, [data-f="live"]').first().getAttribute('data-state'), 'live');
    noErrors(errors);
  });

  it('works with the shared mock helper seedChallengeDemo() too', async () => {
    const { page } = await openChallengeAdmin(env, { manifest: MANIFEST, mode: null });
    await page.evaluate(async () => (await (await import('/assets/js/shared/api-client.js')).api.devtools()).seedChallengeDemo());
    await page.goto(`${env.base}/admin/?mode=challenge`);
    await waitRows(page, 12);
    await until(async () => (await tile(page, 'users').innerText()) === '12', { message: 'the users tile waits for the stats poll' });
    assert.equal(await tile(page, 'users').innerText(), '12');
    assert.equal(await page.locator('.adm-ch-card').count(), 3);
    assert.match(await page.locator('.adm-ch-chip').first().innerText(), /\S/);
  });

  it('copies the hub link', async () => {
    const { page, context } = await open();
    await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: env.base }).catch(() => {});
    await page.locator('[data-act="copy-hub"]').first().click();
    await toasts(page).filter({ hasText: '복사' }).first().waitFor();
    const copied = await page.evaluate(() => navigator.clipboard.readText()).catch(() => null);
    if (copied !== null) assert.match(copied, /\/challenges\/$/);
  });

  it('debounced search finds by e-mail or nickname, says so when nothing matches, and clears with the button or Escape', async () => {
    const { page } = await open();
    await waitRows(page, 6);
    const search = page.locator('#chSearch');
    const tilesTop = () => page.locator('.adm-ch-tiles').evaluate((el) => Math.round(el.getBoundingClientRect().top));
    const tilesAt = await tilesTop();

    await search.pressSequentially('민지', { delay: 40 });
    await waitRows(page, 1);
    assert.equal(await page.locator('[data-f="matched"]').innerText(), '검색 결과 1명');
    assert.equal(await tilesTop(), tilesAt, 'the sections below the user card stay put while the list shrinks');

    await search.fill('');
    await waitRows(page, 6);
    await search.fill('CONTOSO');
    await waitRows(page, 1);
    assert.match(await rows(page).first().innerText(), /junho\.park@contoso\.com/);

    await search.fill('없는사람');
    await page.locator('[data-f="usersState"]').getByText('찾는 사용자가 없어요').waitFor();
    assert.equal(await rows(page).count(), 0);
    assert.match(await page.locator('[data-f="usersState"]').innerText(), /'없는사람'/);
    assert.equal(await tilesTop(), tilesAt, 'and while it shows "no match"');
    await page.locator('[data-f="usersState"]').getByRole('button', { name: '검색어 지우기' }).click();
    await waitRows(page, 6);
    assert.equal(await search.inputValue(), '');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'chSearch');

    await search.fill('Ethan');
    await search.press('Enter');
    await waitRows(page, 1);
    await search.press('Escape');
    await waitRows(page, 6);
    assert.equal(await search.inputValue(), '');
    await search.fill('<b>x</b>');
    await page.locator('[data-f="usersState"]').getByText('찾는 사용자가 없어요').waitFor();
    assert.equal(await page.locator('[data-f="usersState"] b').count(), 0, 'the query is escaped');
  });

  it('sorts by last activity, signup, points and e-mail (empty e-mail last)', async () => {
    const { page } = await open();
    await waitRows(page, 6);
    const nicks = () => page.locator('.adm-ch-item .adm-ch-who__text').evaluateAll((els) => els.map((e) => e.querySelector('.adm-ch-mail').textContent));
    const sort = page.locator('#chSort');
    assert.equal(await sort.inputValue(), 'lastSeenAt');
    assert.equal((await nicks())[0], 'minji@example.com');

    await sort.selectOption('points');
    await until(async () => (await nicks())[0] === '이메일 없음', { message: 'Ethan (300) first by points' });
    assert.deepEqual((await nicks()).slice(0, 2), ['이메일 없음', 'minji@example.com']);

    await sort.selectOption('email');
    await until(async () => (await nicks())[0] === 'doyun.kim@fabrikam.com');
    assert.equal((await nicks()).at(-1), '이메일 없음');

    await sort.selectOption('createdAt');
    await until(async () => (await nicks())[0] === 'minji@example.com');
    assert.equal((await nicks()).at(-1), '이메일 없음', 'the oldest account is last');
  });

  it('loads more with the continuation cursor, keeps the search/sort, and never shows duplicates', async () => {
    const manifest = challengeManifest({ count: 2 });
    const db = buildAccountsDb({ users: manyUsers(120), manifest });
    const { page } = await openChallengeAdmin(env, { manifest, db, spy: true });
    await waitRows(page, 50);
    assert.equal(await page.locator('[data-f="matched"]').innerText(), '120명');
    const more = page.locator('[data-act="more"]');
    assert.match(await more.innerText(), /더 보기 · 남은 70명/);

    await page.locator('#chSort').selectOption('email');
    await until(async () => (await rows(page).first().locator('.adm-ch-mail').innerText()) === 'member001@example.com');
    await waitRows(page, 50);
    await more.click();
    await waitRows(page, 100);
    assert.match(await more.innerText(), /남은 20명/);
    await more.click();
    await waitRows(page, 120);
    await more.waitFor({ state: 'hidden' });
    const mails = await page.locator('.adm-ch-mail').allInnerTexts();
    assert.equal(new Set(mails).size, 120);
    assert.deepEqual(mails, [...mails].sort(), 'e-mail order continues across pages');

    await page.locator('#chSearch').fill('member01');
    await waitRows(page, 10);
    assert.equal(await page.locator('[data-f="matched"]').innerText(), '검색 결과 10명');
    await more.waitFor({ state: 'hidden' });
  });

  it('polls: stats every ~5 s and the user list every ~10 s update in place (rows keep their DOM nodes), with the live indicator', async () => {
    const { page } = await open();
    await waitRows(page, 6);
    await page.evaluate(() => {
      for (const li of document.querySelectorAll('.adm-ch-item')) li.dataset.mark = li.dataset.key;
    });
    assert.match(await page.locator('[data-f="liveText"]').innerText(), /실시간/);

    await page.evaluate(() => window.HL_MOCK.completeChallenge({ email: 'new.member@example.com', challengeId: 'ch-2', nickname: '새친구' }));
    await until(async () => (await tile(page, 'users').innerText()) === '7', { timeout: 14000, message: 'stats poll picks up the new user' });
    assert.equal(await tile(page, 'completions').innerText(), '8');
    await waitRows(page, 7);
    assert.equal(await rowOf(page, '새친구').count(), 1);
    const kept = await page.evaluate(() => [...document.querySelectorAll('.adm-ch-item')].filter((li) => li.dataset.mark === li.dataset.key).length);
    assert.equal(kept, 6, 'the six existing rows were updated in place, not re-created');
    assert.equal(await cardOf(page, CHALLENGE_TITLES[1]).locator('[data-f="completed"]').innerText(), '3명');
  });

  it('a published switch hides a challenge from the hub (points and records stay) and can be switched back', async () => {
    const { page } = await open();
    const card = cardOf(page, CHALLENGE_TITLES[0]);
    await card.waitFor();
    const sw = card.getByRole('switch', { name: /첫 프롬프트 보내기 허브에 공개/ });
    assert.equal(await sw.isChecked(), true);
    assert.match(await page.locator('[data-f="cardsHint"]').innerText(), /이미 받은 포인트와 기록은 그대로/);

    await sw.click();
    await toasts(page).filter({ hasText: '허브에서 숨겼어요' }).first().waitFor();
    await until(async () => (await readDb(page)).challengeConfig?.['ch-1']?.published === false);
    assert.equal(await sw.isChecked(), false);
    await card.getByText('허브에서 숨김').waitFor();
    const hub = await hubOf(page, 'minji@example.com');
    assert.equal(hub.find((c) => c.id === 'ch-1'), undefined, 'hidden from the hub');
    assert.equal((await readDb(page)).pointLedger[idOf(await readDb(page), 'minji@example.com')]['ch-1'].points, 75, 'points are kept');

    await sw.click();
    await toasts(page).filter({ hasText: '허브에 공개했어요' }).first().waitFor();
    await until(async () => (await readDb(page)).challengeConfig?.['ch-1']?.published === true);
    assert.equal(await card.getByText('허브에서 숨김').isHidden(), true);
  });

  it('shows e-mails and nicknames as plain text (no HTML injection) in the list, the drawer and the dialogs', async () => {
    const evil = '<img src=x onerror="window.__xss=1">';
    const manifest = challengeManifest({ count: 1, titles: ['<b>굵게</b> 챌린지'] });
    const db = buildAccountsDb({ users: [{ email: 'x"y@example.com', nickname: evil, done: { 'ch-1': 'all' } }], manifest });
    const { page } = await openChallengeAdmin(env, { manifest, db });
    await waitRows(page, 1);
    assert.equal(await rows(page).first().locator('.adm-ch-nick').innerText(), evil);
    assert.equal(await page.locator('.adm-ch-item img, .adm-ch-card img, .adm-ch-card__title b, .adm-ch-chip b').count(), 0);
    assert.equal(await page.locator('.adm-ch-card__title').innerText(), '<b>굵게</b> 챌린지');
    assert.match(await rows(page).first().locator('.adm-ch-chip').first().innerText(), /<b>굵게<\/b> 챌린지/);
    await rows(page).first().locator('[data-open]').click();
    await drawer(page).locator('.adm-ch-prog').first().waitFor();
    assert.equal(await drawer(page).locator('.adm-ch-nick').innerText(), evil);
    await drawer(page).getByRole('button', { name: '사용자 삭제' }).click();
    await modal(page).waitFor();
    assert.match(await modal(page).locator('.hl-modal__title').innerText(), /<img src=x/);
    assert.equal(await page.locator('img[src="x"]').count(), 0);
    assert.equal(await page.evaluate(() => window.__xss), undefined);
  });

  it('shows empty states: no users yet, and no challenges in the manifest', async () => {
    const { page } = await openChallengeAdmin(env, { manifest: MANIFEST, db: seeded([]) });
    await page.locator('[data-f="usersState"]').getByText('아직 가입한 사용자가 없어요').waitFor();
    await page.locator('.adm-ch-card').first().waitFor();
    assert.equal(await tile(page, 'users').innerText(), '0');
    assert.equal(await page.locator('[data-f="matched"]').innerText(), '0명');
    await page.locator('[data-f="usersState"]').getByRole('button', { name: '허브 링크 복사' }).waitFor();
    assert.equal(await page.locator('.adm-ch-card .adm-ch-rate__head b').first().innerText(), '0%');
    assert.equal(await page.locator('.adm-ch-card [data-f="avg"]').first().innerText(), '아직 없어요');

    const none = challengeManifest({ count: 0 });
    const { page: page2 } = await openChallengeAdmin(env, { manifest: none, db: buildAccountsDb({ users: [{ email: 'a@example.com', nickname: '가' }], manifest: none }) });
    await page2.getByText('아직 챌린지가 없어요').waitFor();
    await waitRows(page2, 1);
  });
});

describe('challenge mode: user detail', () => {
  it('opens a drawer with per-challenge progress, traps focus, closes with Esc / scrim / ✕ and returns focus to the row', async () => {
    const { page, errors } = await open();
    await waitRows(page, 6);
    const opener = rowOf(page, '민지').locator('[data-open]');
    await opener.click();
    const dlg = page.getByRole('dialog', { name: '민지' });
    await dlg.waitFor();
    await dlg.locator('.adm-ch-prog').first().waitFor();
    assert.equal(await dlg.locator('.adm-ch-mail').innerText(), 'minji@example.com');
    assert.match(await dlg.innerText(), /175점/);
    assert.match(await dlg.innerText(), /완료 2개/);
    assert.equal(await dlg.locator('.adm-ch-prog').count(), 3);

    const done = dlg.locator('.adm-ch-prog', { hasText: CHALLENGE_TITLES[0] });
    assert.match(await done.innerText(), /완료/);
    assert.match(await done.innerText(), /\d{4}\.\d{2}\.\d{2} 완료/);
    assert.match(await done.innerText(), /약 9분 걸렸어요/);
    assert.match(await done.innerText(), /\+75점 받음/);
    assert.equal(await done.getByRole('progressbar').getAttribute('aria-valuenow'), '100');
    const running = dlg.locator('.adm-ch-prog', { hasText: CHALLENGE_TITLES[2] });
    assert.match(await running.innerText(), /진행 중 · 40%/);
    assert.match(await running.innerText(), /5개 중 2개 마쳤어요/);
    assert.match(await running.innerText(), /완주하면 125점/);

    assert.equal(await page.evaluate(() => document.querySelector('main').inert && document.querySelector('.hl-topbar').inert), true, 'the page behind is inert');
    assert.equal(await page.evaluate(() => document.activeElement.closest('[role="dialog"]') !== null), true, 'focus is inside the drawer');
    for (let i = 0; i < 12; i++) {
      await page.keyboard.press('Tab');
      assert.equal(await page.evaluate(() => document.activeElement.closest('[role="dialog"]') !== null), true, `Tab ${i} stays inside`);
    }
    await page.keyboard.press('Escape');
    await dlg.waitFor({ state: 'detached' });
    assert.equal(await page.evaluate(() => document.activeElement.dataset.open !== undefined && document.activeElement.dataset.user !== undefined), true, 'focus back on the row');
    assert.equal(await page.evaluate(() => document.querySelector('main').inert), false);
    assert.equal(await page.evaluate(() => document.documentElement.classList.contains('adm-ch-lock')), false);

    await opener.click();
    await dlg.waitFor();
    await page.mouse.click(30, 300);
    await dlg.waitFor({ state: 'detached' });
    await opener.click();
    await dlg.getByRole('button', { name: '닫기' }).click();
    await dlg.waitFor({ state: 'detached' });
    noErrors(errors);
  });

  it('resets one challenge: points and the done mark stay by default, the hub shows no progress', async () => {
    const { page } = await open();
    await waitRows(page, 6);
    const minji = idOf(await readDb(page), 'minji@example.com');
    assert.equal((await hubOf(page, 'minji@example.com')).find((c) => c.id === 'ch-3').done, 2);

    await rowOf(page, '민지').locator('[data-open]').click();
    const dlg = drawer(page);
    await dlg.locator('.adm-ch-prog').first().waitFor();
    await dlg.locator('.adm-ch-prog', { hasText: CHALLENGE_TITLES[2] }).getByRole('button', { name: '진행 초기화' }).click();

    const dialog = modal(page);
    await dialog.waitFor();
    assert.match(await dialog.innerText(), new RegExp(`'${CHALLENGE_TITLES[2]}' 진행을 초기화할까요`));
    assert.match(await dialog.innerText(), /이미 받은 포인트와 완료 표시는 그대로 남아요/);
    assert.equal(await dialog.locator('[name="revokePoints"]').count(), 0, 'nothing to revoke for a challenge without points');
    assert.equal(await page.evaluate(() => document.activeElement.closest('.kit-modal') !== null), true);
    await dialog.getByRole('button', { name: '초기화', exact: true }).dblclick();
    await toasts(page).filter({ hasText: '진행을 초기화했어요' }).first().waitFor();
    await dialog.waitFor({ state: 'detached' });
    assert.equal(await toasts(page).filter({ hasText: '진행을 초기화했어요' }).count(), 1, 'a double click submits once');

    const db = await readDb(page);
    assert.equal(db.challengeProgress[minji]['ch-3'].done, 0);
    const item = dlg.locator('.adm-ch-prog', { hasText: CHALLENGE_TITLES[2] });
    await until(async () => /아직 시작하지 않았어요/.test(await item.innerText()));
    assert.equal(await item.getByRole('button', { name: '진행 초기화' }).isDisabled(), true, 'nothing left to reset');
    assert.equal(await page.evaluate(() => document.activeElement.closest('[role="dialog"]') !== null), true, 'focus returns into the drawer');

    // completed challenge reset without revoking: points and the done mark stay
    await dlg.locator('.adm-ch-prog', { hasText: CHALLENGE_TITLES[0] }).getByRole('button', { name: '진행 초기화' }).click();
    const checkbox = modal(page).getByRole('checkbox', { name: /받은 포인트도 회수해요/ });
    assert.equal(await checkbox.isChecked(), false, 'default off');
    assert.match(await modal(page).innerText(), /75점이 사라지고 완료 표시도 풀려요/);
    await modal(page).getByRole('button', { name: '초기화', exact: true }).click();
    await modal(page).waitFor({ state: 'detached' });
    const after = await readDb(page);
    assert.equal(after.pointLedger[minji]['ch-1'].points, 75);
    assert.equal(after.pointLedger[minji]['ch-2'].points, 100);
    const hub = await hubOf(page, 'minji@example.com');
    assert.deepEqual(hub.filter((c) => c.completed).map((c) => c.id), ['ch-1', 'ch-2']);
    assert.equal(hub.find((c) => c.id === 'ch-3').status, 'not_started');
    await toasts(page).filter({ hasText: '받은 포인트는 그대로예요' }).first().waitFor();
    assert.match(await rowOf(page, '민지').innerText(), /175\s*점/);
  });

  it('resets with "also revoke points": the points, the done mark and the list row/tiles follow', async () => {
    const { page } = await open();
    await waitRows(page, 6);
    const minji = idOf(await readDb(page), 'minji@example.com');
    await rowOf(page, '민지').locator('[data-open]').click();
    const dlg = drawer(page);
    await dlg.locator('.adm-ch-prog').first().waitFor();
    await dlg.locator('.adm-ch-prog', { hasText: CHALLENGE_TITLES[1] }).getByRole('button', { name: '진행 초기화' }).click();
    await modal(page).getByRole('checkbox', { name: /받은 포인트도 회수해요/ }).check();
    await modal(page).getByRole('button', { name: '초기화', exact: true }).click();
    await toasts(page).filter({ hasText: '100점을 회수했어요' }).first().waitFor();
    await modal(page).waitFor({ state: 'detached' });

    const db = await readDb(page);
    assert.equal(db.pointLedger[minji]['ch-2'], undefined, 'ledger row removed');
    assert.equal(db.pointLedger[minji]['ch-1'].points, 75);
    assert.match(await dlg.innerText(), /75점/);
    assert.match(await dlg.innerText(), /완료 1개/);
    const hub = await hubOf(page, 'minji@example.com');
    assert.equal(hub.find((c) => c.id === 'ch-2').completed, false);
    assert.equal(hub.find((c) => c.id === 'ch-2').points, 0);

    assert.match(await rowOf(page, '민지').innerText(), /75\s*점/);
    assert.equal(await rowOf(page, '민지').locator('.adm-ch-chip:not(.adm-ch-chip--more)').count(), 1);
    await until(async () => (await tile(page, 'points').innerText()) === '525', { timeout: 12000, message: 'the stats follow after the reset' });
    assert.equal(await tile(page, 'completions').innerText(), '6');
  });

  it('deletes a user only after typing the e-mail; Esc/cancel keeps everything; the list, count and focus follow', async () => {
    const { page } = await open();
    await waitRows(page, 6);
    const seoyeon = idOf(await readDb(page), 'seoyeon@example.com');
    await rowOf(page, '서연').locator('[data-open]').click();
    await drawer(page).locator('.adm-ch-prog').first().waitFor();
    await drawer(page).getByRole('button', { name: '사용자 삭제' }).click();

    const dialog = modal(page);
    await dialog.waitFor();
    assert.match(await dialog.innerText(), /서연님을 삭제할까요/);
    assert.match(await dialog.innerText(), /되돌릴 수 없어요/);
    assert.match(await dialog.innerText(), /다시 로그인하면 빈 새 계정/);
    const submit = dialog.getByRole('button', { name: '삭제', exact: true });
    const typed = dialog.getByLabel(/똑같이 입력해 주세요/);
    assert.equal(await page.evaluate(() => document.activeElement.name), 'confirm', 'the confirmation field is focused');
    assert.equal(await submit.isDisabled(), true);
    await typed.fill('seoyeon@example.co');
    assert.equal(await submit.isDisabled(), true);

    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'detached' });
    assert.equal(await drawer(page).isVisible(), true, 'Esc closes the dialog only, not the drawer');
    assert.ok((await readDb(page)).users[seoyeon]);

    await drawer(page).getByRole('button', { name: '사용자 삭제' }).click();
    await typed.fill('SeoYeon@Example.com ');
    assert.equal(await submit.isDisabled(), false);
    await submit.click();
    await toasts(page).filter({ hasText: '서연님의 계정을 삭제했어요' }).first().waitFor();
    await drawer(page).waitFor({ state: 'detached' });
    await waitRows(page, 5);
    assert.equal(await rowOf(page, '서연').count(), 0);
    assert.equal(await page.locator('[data-f="matched"]').innerText(), '5명');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'chSearch');
    const db = await readDb(page);
    assert.equal(db.users[seoyeon], undefined);
    assert.equal(db.challengeProgress[seoyeon], undefined);
    await until(async () => (await tile(page, 'users').innerText()) === '5', { timeout: 12000 });
  });

  it('asks for the nickname when a user has no e-mail', async () => {
    const { page } = await open();
    await waitRows(page, 6);
    await rowOf(page, 'Ethan').locator('[data-open]').click();
    await drawer(page).locator('.adm-ch-prog').first().waitFor();
    assert.equal(await drawer(page).locator('.adm-ch-mail').innerText(), '이메일 없음');
    await drawer(page).getByRole('button', { name: '사용자 삭제' }).click();
    await modal(page).getByLabel(/똑같이 입력해 주세요/).fill('Ethan');
    await modal(page).getByRole('button', { name: '삭제', exact: true }).click();
    await waitRows(page, 5);
    assert.equal(await rowOf(page, 'Ethan').count(), 0);
  });

  it('keeps reset buttons off for a user who has not started anything', async () => {
    const { page } = await open();
    await waitRows(page, 6);
    await rowOf(page, '하은').locator('[data-open]').click();
    await drawer(page).locator('.adm-ch-prog').first().waitFor();
    const buttons = drawer(page).getByRole('button', { name: '진행 초기화' });
    assert.equal(await buttons.count(), 3);
    for (let i = 0; i < 3; i++) assert.equal(await buttons.nth(i).isDisabled(), true);
    assert.match(await drawer(page).locator('.adm-ch-prog').first().innerText(), /시작 전/);
  });
});

describe('challenge mode: accounts off, sign-in and server problems', () => {
  it('explains "accounts off" (accounts_disabled), stops polling, and the class mode keeps working', async () => {
    const { page } = await open({ accounts: 'off' });
    await page.getByText('계정 기능이 아직 꺼져 있어요').waitFor();
    assert.match(await page.locator('[data-f="off"]').innerText(), /클래스 모드는 그대로 쓸 수 있어요/);
    assert.equal(await page.locator('[data-f="body"]').isHidden(), true);
    assert.equal(await page.locator('.adm-ch-tile').first().isHidden(), true);
    assert.equal(await page.locator('[data-f="live"]').isHidden(), true);
    await until(async () => (await pendingTimers(page)).poll === 0, { message: 'both pollers are stopped' });

    await page.getByRole('button', { name: '클래스 모드로 가기' }).click();
    await page.locator('#newClass').waitFor();
    assert.equal(await page.getByRole('tab', { name: '클래스' }).getAttribute('aria-selected'), 'true');
    await page.getByRole('tab', { name: '챌린지' }).click();
    await page.getByText('계정 기능이 아직 꺼져 있어요').waitFor();
    await page.getByRole('button', { name: '다시 확인' }).click();
    await page.getByText('계정 기능이 아직 꺼져 있어요').waitFor();
  });

  it('401 (instructor token expired) returns to the login card from challenge mode and back to it afterwards; open drawers and dialogs go away', async () => {
    const { page } = await open();
    await waitRows(page, 6);
    await rowOf(page, '민지').locator('[data-open]').click();
    await drawer(page).locator('.adm-ch-prog').first().waitFor();
    await drawer(page).locator('.adm-ch-prog', { hasText: CHALLENGE_TITLES[0] }).getByRole('button', { name: '진행 초기화' }).click();
    await modal(page).waitFor();
    await page.evaluate(() => {
      const key = 'hl.mock.db.v1';
      const db = JSON.parse(localStorage.getItem(key));
      db.sessions = {};
      localStorage.setItem(key, JSON.stringify(db));
    });
    await modal(page).getByRole('button', { name: '초기화', exact: true }).click();

    await page.locator('#loginForm').waitFor({ timeout: 8000 });
    assert.match(await page.locator('#loginMsg').innerText(), /로그인이 만료됐어요/);
    assert.equal(await page.locator('#modeBar').isHidden(), true);
    await until(async () => (await modal(page).count()) === 0 && (await page.locator('.adm-ch-drawer').count()) === 0, { timeout: 3000, message: 'dialog and drawer are dismissed' });
    assert.equal(await page.evaluate(() => document.documentElement.classList.contains('adm-ch-lock') || document.querySelector('main').inert), false);
    assert.equal(await page.evaluate(() => sessionStorage.getItem('hl.admin.token')), null);
    assert.match(page.url(), /mode=challenge/);
    await until(async () => (await pendingTimers(page)).challenge === 0 && (await pendingTimers(page)).poll === 0, { message: 'no timers survive the logout' });

    await page.locator('#adminKey').fill('demo');
    await page.locator('#loginSubmit').click();
    await waitRows(page, 6);
    assert.equal(await page.getByRole('tab', { name: '챌린지' }).getAttribute('aria-selected'), 'true');
  });

  it('401 while only watching (a poll answers unauthorized) also lands on the login card', async () => {
    const { page } = await open();
    await waitRows(page, 6);
    await page.evaluate(() => {
      const key = 'hl.mock.db.v1';
      const db = JSON.parse(localStorage.getItem(key));
      db.sessions = {};
      localStorage.setItem(key, JSON.stringify(db));
    });
    await page.locator('#loginForm').waitFor({ timeout: 14000 });
    assert.match(await page.locator('#loginMsg').innerText(), /로그인이 만료됐어요/);
  });

  it('auth_unavailable (503) gets its own message and retry, keeps the last data when it happens later, and recovers by itself', async () => {
    let healthy = false;
    const users = [contractUser(1), contractUser(2, { nickname: null }), contractUser(3, { email: null })];
    const { page, errors } = await openLiveChallengeAdmin(env, {
      routes: {
        '**/api/admin/challenges/stats': (route) => (healthy ? json(route, 200, contractStats()) : json(route, 503, { error: '로그인 서버에 연결하지 못했어요.', code: 'auth_unavailable' })),
        '**/api/admin/users**': (route) => (healthy ? json(route, 200, { users, matched: 3, nextCursor: null, serverTime: new Date().toISOString() }) : json(route, 503, { error: '로그인 서버에 연결하지 못했어요.', code: 'auth_unavailable' })),
      },
    });
    await page.locator('[data-f="cardsState"]').getByText('로그인 서버에 연결하지 못했어요').waitFor();
    await page.locator('[data-f="usersState"]').getByText('로그인 서버에 연결하지 못했어요').waitFor();
    assert.equal(await page.locator('[data-f="usersState"]').getByRole('button', { name: '다시 시도' }).isVisible(), true);
    assert.equal(await tile(page, 'users').innerText(), '–');

    healthy = true;
    await page.locator('[data-f="cardsState"]').getByRole('button', { name: '다시 시도' }).click();
    await waitRows(page, 3);
    assert.equal(await tile(page, 'users').innerText(), '128');
    assert.equal(await tile(page, 'active').innerText(), '41');
    assert.equal(await page.locator('.adm-ch-card').count(), 2);

    // the contract's optional fields: avgSeconds null, p50 missing, nickname/e-mail null
    const second = page.locator('.adm-ch-card', { hasText: '파일 올려 요약 받기' });
    assert.equal(await second.locator('[data-f="avg"]').innerText(), '아직 없어요');
    assert.equal(await second.locator('[data-f="p50Wrap"]').isHidden(), true);
    assert.equal(await page.locator('.adm-ch-card', { hasText: '첫 프롬프트 보내기' }).locator('[data-f="avg"]').innerText(), '약 12분');
    assert.equal(await page.locator('.adm-ch-card', { hasText: '첫 프롬프트 보내기' }).locator('[data-f="p50"]').innerText(), '약 12분');
    assert.match(await rowOf(page, 'person2@example.com').innerText(), /닉네임 없음/);
    assert.match(await rowOf(page, '사람3').innerText(), /이메일 없음/);

    // an outage later on: the last data stays and a banner appears
    healthy = false;
    await page.locator('.kit-banner--error').waitFor({ timeout: 25000 });
    assert.match(await page.locator('.kit-banner--error').innerText(), /로그인 서버에 연결하지 못했어요/);
    assert.match(await page.locator('.kit-banner--error').innerText(), /마지막으로 받은 정보/);
    assert.equal(await rows(page).count(), 3);
    assert.equal(await tile(page, 'users').innerText(), '128');
    healthy = true;
    await page.locator('.kit-banner--error').getByRole('button', { name: '지금 다시 시도' }).click();
    await page.locator('.kit-banner--error').waitFor({ state: 'detached', timeout: 10000 });
    noErrors(errors.filter((e) => !/503/.test(e)));
  });

  it('hides the published switch when the server has no PATCH endpoint (404), and tells the instructor once', async () => {
    const { page } = await openLiveChallengeAdmin(env, {
      routes: {
        '**/api/admin/challenges/stats': (route) => json(route, 200, contractStats()),
        '**/api/admin/users**': (route) => json(route, 200, { users: [contractUser(1)], matched: 1, nextCursor: null, serverTime: new Date().toISOString() }),
        '**/api/admin/challenges/ch-1': (route) => json(route, 404, { error: '찾을 수 없어요.', code: 'not_found' }),
      },
    });
    const sw = page.getByRole('switch', { name: /첫 프롬프트 보내기 허브에 공개/ });
    await sw.waitFor();
    await sw.click();
    await toasts(page).filter({ hasText: '이 서버에서는 공개 여부를 바꿀 수 없어요' }).first().waitFor();
    await until(async () => (await page.getByRole('switch').count()) === 0 || (await page.getByRole('switch').first().isHidden()));
    assert.equal(await page.locator('.adm-ch-pub:visible').count(), 0, 'every switch is hidden');
    assert.doesNotMatch(await page.locator('[data-f="cardsHint"]').innerText(), /공개를 끄면/);
  });

  it('a stub with an unreachable network shows the connection state and recovers when it comes back', async () => {
    let up = true;
    const { page } = await openLiveChallengeAdmin(env, {
      routes: {
        '**/api/admin/challenges/stats': (route) => (up ? json(route, 200, contractStats()) : route.abort('failed')),
        '**/api/admin/users**': (route) => (up ? json(route, 200, { users: [contractUser(1)], matched: 1, nextCursor: null, serverTime: new Date().toISOString() }) : route.abort('failed')),
      },
    });
    await waitRows(page, 1);
    up = false;
    await page.locator('[data-f="live"][data-state="retry"], [data-f="live"][data-state="offline"]').waitFor({ timeout: 20000 });
    await page.locator('.kit-banner--error').waitFor({ timeout: 25000 });
    assert.match(await page.locator('.kit-banner--error').innerText(), /서버에 연결하지 못했어요|서버와 연결이 불안정해요/);
    assert.equal(await rows(page).count(), 1, 'last data stays');
    up = true;
    await page.locator('.kit-banner--error').getByRole('button', { name: '지금 다시 시도' }).click();
    await page.locator('[data-f="live"][data-state="live"]').waitFor({ timeout: 10000 });
  });
});

describe('class mode stays as it was', () => {
  it('shows no challenge in the class topics, and the class list is untouched by challenge mode', async () => {
    const { page } = await open({ mode: 'class' });
    await page.locator('.adm-topic').first().waitFor();
    assert.equal(await page.locator('.adm-topic').count(), 3, 'only the three class labs');
    assert.equal(await page.locator('.adm-topic', { hasText: CHALLENGE_TITLES[0] }).count(), 0);
    await page.getByRole('tab', { name: '챌린지' }).click();
    await page.locator('.adm-ch-card').first().waitFor();
    assert.equal(await page.locator('.adm-ch-card').count(), 3);
    assert.equal(await page.locator('.adm-topic').count(), 0);
  });
});
