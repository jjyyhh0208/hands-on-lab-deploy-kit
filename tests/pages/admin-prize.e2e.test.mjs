import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { readDb, startE2E, until } from './helpers.mjs';
import { buildAccountsDb, challengeManifest, openChallengeAdmin, openLiveChallengeAdmin, pendingTimers, sampleUsers } from './admin-challenges.helpers.mjs';
import { liveUsers, prizeServer } from './admin-prize.helpers.mjs';

/* 상품 수령 체크 + 메모 (admin challenge mode): the list checkbox, the drawer, the filter chips, saving states and polling. */

let env;
before(async () => {
  env = await startE2E();
});
after(async () => env?.close());

const MANIFEST = challengeManifest({ count: 3 });
const seeded = () => buildAccountsDb({ users: sampleUsers(), manifest: MANIFEST });
const open = (options = {}) => openChallengeAdmin(env, { manifest: MANIFEST, db: seeded(), spy: true, ...options });

const rowOf = (page, text) => page.locator('.adm-ch-item', { hasText: text });
const boxOf = (page, text) => rowOf(page, text).locator('[data-act="prize-toggle"]');
const drawer = (page) => page.locator('.adm-ch-drawer__panel');
const waitRows = (page, n) => page.waitForFunction((count) => document.querySelectorAll('.adm-ch-item').length === count, n);
const idOf = (db, email) => Object.values(db.users).find((u) => u.email === email)?.id;
const noErrors = (errors) => assert.deepEqual(errors, [], `콘솔/페이지 오류: ${errors.join(' | ')}`);
const counts = (page) => page.locator('.adm-prize-chip b').allTextContents();
const prizeOfDb = async (page, id) => (await readDb(page)).userPrizes?.[id];
/** Runs every poller now (poll.js ticks again when the tab becomes visible), instead of waiting 10 s. */
const pollNow = (page) => page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
const MEMO = '팀원 대리 수령 010-1234-5678';

describe('prize hand-out in the user list', () => {
  it('a check in the list is saved, survives a reload, shows the time, and moves the chip counts', async () => {
    const db = seeded();
    const minji = idOf(db, 'minji@example.com');
    const { page, errors } = await open({ db });
    await waitRows(page, 6);
    assert.deepEqual(await counts(page), ['6', '0', '6'], '전체 · 수령 완료 · 미수령');
    assert.equal(await boxOf(page, '민지').isChecked(), false);

    await boxOf(page, '민지').check();
    await until(async () => (await prizeOfDb(page, minji))?.received === true);
    assert.equal(await rowOf(page, '민지').evaluate((el) => el.classList.contains('is-received')), true);
    assert.deepEqual(await counts(page), ['6', '1', '5']);
    assert.ok((await prizeOfDb(page, minji)).receivedAt > 0, 'the time of the check is recorded');
    await page.waitForFunction(() => /수령$/.test(document.querySelector('.adm-ch-item.is-received .adm-prize-state')?.textContent ?? ''), null, { timeout: 8000 });

    await page.reload();
    await waitRows(page, 6);
    assert.equal(await boxOf(page, '민지').isChecked(), true, 'the value comes from the server side, not from the page');
    assert.equal(await boxOf(page, '준호').isChecked(), false);
    assert.deepEqual(await counts(page), ['6', '1', '5']);

    await boxOf(page, '민지').uncheck();
    await until(async () => (await prizeOfDb(page, minji))?.received === false);
    assert.equal((await prizeOfDb(page, minji)).receivedAt, 0, 'unchecking clears the time');
    assert.deepEqual(await counts(page), ['6', '0', '6']);
    noErrors(errors);
  });

  it('works from the keyboard: Tab reaches the checkbox after the row, Space toggles it, and the focus ring shows', async () => {
    const db = seeded();
    const seoyeon = idOf(db, 'seoyeon@example.com');
    const { page, errors } = await open({ db });
    await waitRows(page, 6);
    await rowOf(page, '서연').locator('[data-open]').focus();
    await page.keyboard.press('Tab');
    const focus = await page.evaluate(() => {
      const el = document.activeElement;
      const style = getComputedStyle(el);
      return { isBox: el.matches('[data-act="prize-toggle"]'), row: el.closest('.adm-ch-item')?.textContent ?? '', visible: el.matches(':focus-visible'), outline: `${style.outlineStyle} ${style.outlineWidth}` };
    });
    assert.equal(focus.isBox, true);
    assert.match(focus.row, /서연/);
    assert.equal(focus.visible, true);
    assert.equal(focus.outline, 'solid 3px');
    await page.keyboard.press('Space');
    await until(async () => (await prizeOfDb(page, seoyeon))?.received === true);
    assert.equal(await page.evaluate(() => document.activeElement?.matches('[data-act="prize-toggle"]')), true, 'the focus stays on the checkbox while it saves');
    await page.keyboard.press('Space');
    await until(async () => (await prizeOfDb(page, seoyeon))?.received === false);
    noErrors(errors);
  });

  it('the chips filter by prize state with the search, keep a just-checked row in place until the filter changes, and say so when nothing is left', async () => {
    const db = seeded();
    const { page, errors } = await open({ db });
    await waitRows(page, 6);
    await boxOf(page, '민지').check();
    await boxOf(page, '준호').check();
    await page.waitForFunction(() => document.querySelector('[data-v="received"] b')?.textContent === '2');

    await page.getByRole('button', { name: /^수령 완료/ }).click();
    await waitRows(page, 2);
    assert.equal(await page.getByRole('button', { name: /^수령 완료/ }).getAttribute('aria-pressed'), 'true');
    assert.equal(await page.getByRole('button', { name: /^전체/ }).getAttribute('aria-pressed'), 'false');
    assert.equal((await page.locator('[data-f="matched"]').innerText()).trim(), '수령 완료 2명');

    await page.getByRole('button', { name: /^미수령/ }).click();
    await waitRows(page, 4);
    assert.equal((await page.locator('[data-f="matched"]').innerText()).trim(), '미수령 4명');
    assert.equal(await rowOf(page, '민지').count(), 0);

    // checking a row inside "미수령": it stays where it is (rows below do not jump), even after a refresh, and the counts follow
    const before = await page.locator('.adm-ch-item .adm-ch-nick').allTextContents();
    await boxOf(page, before[1]).check();
    await page.waitForFunction(() => document.querySelector('[data-v="pending"] b')?.textContent === '3');
    await pollNow(page);
    await page.waitForTimeout(600);
    assert.deepEqual(await page.locator('.adm-ch-item .adm-ch-nick').allTextContents(), before, 'the list neither jumps nor drops the row under the cursor');
    assert.deepEqual(await counts(page), ['6', '3', '3']);
    await page.getByRole('button', { name: /^전체/ }).click();
    await waitRows(page, 6);

    await page.locator('#chSearch').fill('민지');
    await page.getByRole('button', { name: /^미수령/ }).click();
    await page.locator('[data-f="usersState"]').getByText('찾는 사용자가 없어요').waitFor();
    await page.locator('[data-f="usersState"]').getByRole('button', { name: '전체 보기' }).click();
    await waitRows(page, 1);
    assert.equal(await page.evaluate(() => document.activeElement?.dataset?.v), '', 'focus lands on the 전체 chip, not on the removed button');
    assert.match(await page.locator('[data-f="matched"]').innerText(), /^검색 결과 1명$/);
    noErrors(errors);
  });
});

describe('prize hand-out in the drawer', () => {
  it('saves the check and the memo (leaving the field, a pause in typing, or 저장), and the list and a reload show the same', async () => {
    const db = seeded();
    const haeun = idOf(db, 'haeun@example.com');
    const { page, errors } = await open({ db });
    await waitRows(page, 6);
    await rowOf(page, '하은').locator('[data-open]').click();
    const panel = drawer(page);
    const note = panel.locator('textarea');
    await note.waitFor();
    assert.equal(await panel.locator('[data-f="pAt"]').innerText(), '아직 받지 않았어요');

    await note.fill(MEMO);
    await note.blur();
    await until(async () => (await prizeOfDb(page, haeun))?.note === MEMO);
    await page.waitForFunction(() => document.querySelector('.adm-ch-drawer [data-f="pState"]')?.textContent === '저장됨' || document.querySelector('.adm-ch-drawer [data-f="pState"]')?.textContent === '');

    // a pause in typing saves on its own and leaves the caret where it was
    await note.focus();
    await note.press('End');
    await page.keyboard.type(' 확인');
    await until(async () => (await prizeOfDb(page, haeun))?.note === `${MEMO} 확인`, { message: 'no autosave after a pause' });
    const caret = await note.evaluate((el) => ({ focused: document.activeElement === el, at: el.selectionStart, length: el.value.length }));
    assert.deepEqual(caret, { focused: true, at: caret.length, length: `${MEMO} 확인`.length });

    await panel.locator('[data-f="pBox"]').check();
    await until(async () => (await prizeOfDb(page, haeun))?.received === true);
    assert.match(await panel.locator('[data-f="pAt"]').innerText(), /에 받았어요$/);

    await note.fill('세 번째 메모');
    assert.equal(await panel.locator('[data-f="pSave"]').getAttribute('aria-disabled'), 'false');
    await panel.locator('[data-act="prize-save"]').click();
    await until(async () => (await prizeOfDb(page, haeun))?.note === '세 번째 메모');

    await panel.locator('[data-close]').click();
    const row = rowOf(page, '하은');
    assert.equal(await row.evaluate((el) => el.classList.contains('is-received')), true, 'the list shows what the drawer saved');
    assert.equal(await row.locator('[data-f="prizeNote"]').isVisible(), true);
    assert.equal(await row.locator('[data-f="prizeNote"]').getAttribute('title'), '세 번째 메모');

    await page.reload();
    await waitRows(page, 6);
    await rowOf(page, '하은').locator('[data-open]').click();
    assert.equal(await drawer(page).locator('textarea').inputValue(), '세 번째 메모');
    assert.equal(await drawer(page).locator('[data-f="pBox"]').isChecked(), true);

    // the memo and the check never reach a student
    const seen = await page.evaluate(async (who) => {
      const { api } = await import('/assets/js/shared/api-client.js');
      api.auth.setTokenProvider(async () => window.HL_MOCK.userTokenFor(who).token);
      try {
        return JSON.stringify([await api.account.get(), await api.challenges.list()]);
      } finally {
        api.auth.setTokenProvider(null);
      }
    }, 'haeun@example.com');
    assert.doesNotMatch(seen, /prize|receivedAt|세 번째 메모/);
    noErrors(errors);
  });

  it('closing with Esc sends an unsaved memo, and the drawer and the list never disagree', async () => {
    const db = seeded();
    const junho = idOf(db, 'junho.park@contoso.com');
    const { page, errors } = await open({ db });
    await waitRows(page, 6);
    await rowOf(page, '준호').locator('[data-open]').click();
    await drawer(page).locator('textarea').fill('Esc 로 닫기 전 메모');
    await page.keyboard.press('Escape');
    await drawer(page).waitFor({ state: 'detached' });
    await until(async () => (await prizeOfDb(page, junho))?.note === 'Esc 로 닫기 전 메모');
    assert.equal(await rowOf(page, '준호').locator('[data-f="prizeNote"]').isVisible(), true);

    // a check in the list is what the drawer shows when it opens next
    await boxOf(page, '준호').check();
    await until(async () => (await prizeOfDb(page, junho))?.received === true);
    await rowOf(page, '준호').locator('[data-open]').click();
    assert.equal(await drawer(page).locator('[data-f="pBox"]').isChecked(), true);
    assert.equal(await drawer(page).locator('textarea').inputValue(), 'Esc 로 닫기 전 메모');
    await page.keyboard.press('Escape');
    await drawer(page).waitFor({ state: 'detached' });
    const timers = await pendingTimers(page);
    assert.equal(timers.challenge <= 2, true, `no drawer timers left (${JSON.stringify(timers)})`);
    noErrors(errors);
  });
});

/* ───────── live API stub (admin-prize.helpers.mjs): failures and polls that arrive at the wrong moment ───────── */

describe('prize hand-out against a live API stub', () => {
  it('a failed save keeps the check on screen with the reason and a retry, a poll does not undo it, and retrying finishes it', async () => {
    const users = liveUsers();
    const server = prizeServer({ users });
    server.state.failNext = 1;
    const { page, errors } = await openLiveChallengeAdmin(env, { manifest: MANIFEST, routes: server.routes });
    await waitRows(page, 3);
    const row = rowOf(page, '민지');
    await row.locator('[data-act="prize-toggle"]').check();

    await row.locator('[data-f="prizeRetry"]').waitFor({ state: 'visible' });
    assert.equal(await row.locator('[data-act="prize-toggle"]').isChecked(), true, 'the check does not silently snap back');
    assert.equal(await row.locator('[data-f="prizeState"]').innerText(), '저장 안 됨');
    assert.equal(await row.evaluate((el) => el.classList.contains('has-error')), true);
    await page.locator('.hl-toast', { hasText: '저장하지 못했어요' }).waitFor();
    assert.match(await page.locator('[data-f="prizeLive"]').innerText(), /저장하지 못했어요/);

    const calls = server.state.listCalls;
    await pollNow(page); // the server still says "not received": the unsaved change stays
    await until(() => server.state.listCalls > calls);
    await page.waitForTimeout(500);
    assert.equal(await row.locator('[data-act="prize-toggle"]').isChecked(), true);
    assert.equal(await row.locator('[data-f="prizeRetry"]').isVisible(), true);

    await row.locator('[data-f="prizeRetry"]').click();
    await row.locator('[data-f="prizeRetry"]').waitFor({ state: 'hidden' });
    await page.waitForFunction(() => document.querySelector('.adm-ch-item.is-received'));
    assert.deepEqual(server.state.patches, [{ received: true }, { received: true }], 'the same change is sent again');
    assert.equal(await row.evaluate((el) => el.classList.contains('has-error')), false);
    assert.deepEqual(await counts(page), ['3', '1', '2']);
    noErrors(errors.filter((e) => !/500/.test(e)));
  });

  it('a failed memo save shows the error in the drawer and keeps the typed text; 저장 sends it again', async () => {
    const users = liveUsers();
    const server = prizeServer({ users });
    server.state.failNext = 1;
    const { page, errors } = await openLiveChallengeAdmin(env, { manifest: MANIFEST, routes: server.routes });
    await waitRows(page, 3);
    await rowOf(page, '준호').locator('[data-open]').click();
    const panel = drawer(page);
    await panel.locator('textarea').fill('다시 시도할 메모');
    await panel.locator('textarea').blur();
    await panel.locator('[data-f="pError"]').waitFor({ state: 'visible' });
    assert.match(await panel.locator('[data-f="pErrorText"]').innerText(), /저장하지 못했어요.*그대로 남아 있어요/);
    assert.equal(await panel.locator('textarea').inputValue(), '다시 시도할 메모');
    assert.equal(await panel.locator('[data-f="pState"]').innerText(), '저장 안 됨');
    assert.equal(await panel.locator('[data-f="pError"]').getAttribute('role'), 'alert');

    await panel.locator('[data-act="prize-save"]').click();
    await panel.locator('[data-f="pError"]').waitFor({ state: 'hidden' });
    assert.deepEqual(server.state.patches, [{ note: '다시 시도할 메모' }, { note: '다시 시도할 메모' }]);
    assert.equal(server.state.prizes.get(users[1].id).note, '다시 시도할 메모');
    noErrors(errors.filter((e) => !/500/.test(e)));
  });

  it('polls never overwrite what is being typed, nor move the caret', async () => {
    const users = liveUsers();
    const server = prizeServer({ users });
    const { page, errors } = await openLiveChallengeAdmin(env, { manifest: MANIFEST, routes: server.routes });
    await waitRows(page, 3);
    await rowOf(page, '서연').locator('[data-open]').click();
    const note = drawer(page).locator('textarea');
    await note.focus();
    await page.keyboard.type('입력 중인 메모입니다');
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowLeft');
    const before = await note.evaluate((el) => el.selectionStart);
    // somebody else wrote a memo for the same user on the server, and the polls (list + detail) bring it in
    server.state.prizes.set(users[2].id, { received: false, receivedAt: null, note: '다른 사람이 쓴 메모', updatedAt: new Date().toISOString() });
    const calls = server.state.listCalls;
    await pollNow(page);
    await until(() => server.state.listCalls > calls);
    await page.waitForTimeout(600);
    assert.equal(await note.inputValue(), '입력 중인 메모입니다');
    assert.equal(await note.evaluate((el) => el.selectionStart), before, 'the caret did not jump');
    assert.equal(await page.evaluate(() => document.activeElement?.tagName), 'TEXTAREA');
    noErrors(errors);
  });

  it('a list answer that was requested before a save finished does not undo the check, nor the counts', async () => {
    const users = liveUsers();
    const server = prizeServer({ users });
    const { page, errors } = await openLiveChallengeAdmin(env, { manifest: MANIFEST, routes: server.routes });
    await waitRows(page, 3);
    let release;
    server.state.gate = new Promise((resolve) => (release = resolve));
    const calls = server.state.listCalls;
    await pollNow(page); // the answer is held back: it was taken before the check below
    await until(() => server.state.listCalls > calls);

    await boxOf(page, '민지').check();
    await until(() => server.state.patches.length === 1);
    await page.waitForFunction(() => document.querySelector('.adm-ch-item.is-received'));
    await page.waitForFunction(() => document.querySelector('[data-v="received"] b')?.textContent === '1');
    await page.waitForTimeout(3000); // the "저장됨" mark is gone: the row now shows its own confirmed value
    release();
    server.state.gate = null;
    await page.waitForTimeout(800);
    assert.equal(await boxOf(page, '민지').isChecked(), true, 'the old answer was ignored');
    assert.deepEqual(await counts(page), ['3', '1', '2']);

    await pollNow(page); // a fresh answer agrees
    await page.waitForTimeout(600);
    assert.equal(await boxOf(page, '민지').isChecked(), true);
    assert.deepEqual(await counts(page), ['3', '1', '2']);
    noErrors(errors);
  });
});
