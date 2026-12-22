import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { ROSTER_12, buildDb, mutateDb, openAdmin, readDb, startE2E, until } from './helpers.mjs';

let env;
before(async () => {
  env = await startE2E();
});
after(async () => env?.close());

const seeded = (over = {}, students = ROSTER_12) =>
  buildDb({ classes: [{ id: 'c_seed1', title: '11월 Copilot 교육', labId: 'copilot-superapp', open: 2, students, ...over }] });
const classRows = (page) => page.locator('.adm-row');
const rowOf = (page, nick) => page.locator('.adm-row', { hasText: nick });
const dialog = (page) => page.locator('.hl-modal');
const noErrors = (errors) => assert.deepEqual(errors, [], `콘솔/페이지 오류: ${errors.join(' | ')}`);

describe('admin login', () => {
  it('rejects a wrong key, hides/shows the key, and logs in with the right one without leaking it into the URL', async () => {
    const { page, errors } = await env.newPage();
    await page.goto(`${env.base}/admin/`);
    assert.equal(await page.locator('#loginForm').isVisible(), true);
    assert.equal(await page.locator('#session').isHidden(), true);

    await page.locator('#adminKey').fill('wrong-key');
    await page.locator('#toggleKey').click();
    assert.equal(await page.locator('#adminKey').getAttribute('type'), 'text');
    await page.locator('#toggleKey').click();
    assert.equal(await page.locator('#adminKey').getAttribute('type'), 'password');

    await page.locator('#loginSubmit').click();
    await page.locator('#loginMsg.is-error').waitFor();
    assert.match(await page.locator('#loginMsg').innerText(), /강사 키가 올바르지 않아요/);
    assert.equal(await page.locator('#newClass').count(), 0);

    await page.locator('#adminKey').fill('demo');
    await page.locator('#loginSubmit').click();
    await page.locator('#newClass').waitFor();
    assert.match(await page.locator('#session').innerText(), /로그인 7시간 \d+분 남음/);
    assert.ok(!page.url().includes('demo') && !page.url().includes('wrong'), 'key must never appear in the URL');
    assert.ok(await page.evaluate(() => sessionStorage.getItem('hl.admin.token')));
    assert.equal(await page.evaluate(() => localStorage.getItem('hl.admin.token')), null, 'the instructor key session lives in sessionStorage only');
    noErrors(errors);
  });

  it('locks the form after five wrong keys and explains it', async () => {
    const { page } = await env.newPage();
    await page.goto(`${env.base}/admin/`);
    for (let i = 0; i < 5; i++) {
      await page.locator('#adminKey').fill(`bad-${i}`);
      await page.locator('#loginSubmit').click();
      await page.locator('#loginMsg.is-error').waitFor();
      if (i < 4) await page.waitForFunction(() => !document.querySelector('#loginSubmit').classList.contains('is-loading'));
    }
    await page.waitForFunction(() => /너무 많이 틀렸어요/.test(document.querySelector('#loginMsg').textContent));
    assert.equal(await page.locator('#loginSubmit').isDisabled(), true);
  });

  it('logs out, and a session that expires returns to the login card with an explanation', async () => {
    const { page } = await openAdmin(env);
    await page.getByRole('button', { name: '로그아웃' }).click();
    await page.locator('#loginForm').waitFor();
    assert.equal(await page.evaluate(() => sessionStorage.getItem('hl.admin.token')), null);

    await page.locator('#adminKey').fill('demo');
    await page.locator('#loginSubmit').click();
    await page.locator('#session').waitFor();
    await page.evaluate(() => {
      const stored = JSON.parse(sessionStorage.getItem('hl.admin.token'));
      stored.expiresAt = new Date(Date.now() + 4 * 60000).toISOString();
      sessionStorage.setItem('hl.admin.token', JSON.stringify(stored));
    });
    await page.reload();
    await page.locator('#session[data-tone="danger"]').waitFor();
    assert.match(await page.locator('#session').innerText(), /4분 남음|3분 남음/);

    await page.evaluate(() => {
      const stored = JSON.parse(sessionStorage.getItem('hl.admin.token'));
      stored.expiresAt = new Date(Date.now() + 2500).toISOString();
      sessionStorage.setItem('hl.admin.token', JSON.stringify(stored));
    });
    await page.reload();
    await page.locator('#loginMsg.is-error').waitFor({ timeout: 8000 });
    assert.match(await page.locator('#loginMsg').innerText(), /로그인 시간이 끝났어요/);
  });

  it('401 from the API (hl:unauthorized) sends the instructor back to login and returns to the same class afterwards', async () => {
    const { page } = await openAdmin(env, { db: seeded(), path: '?class=c_seed1' });
    await classRows(page).first().waitFor();
    await mutateDb(page, (db) => {
      db.sessions = {};
    });
    await page.locator('#loginForm').waitFor({ timeout: 8000 });
    assert.match(await page.locator('#loginMsg').innerText(), /로그인이 만료됐어요/);
    assert.equal(await page.evaluate(() => sessionStorage.getItem('hl.admin.token')), null);
    assert.match(page.url(), /class=c_seed1/);

    await page.locator('#adminKey').fill('demo');
    await page.locator('#loginSubmit').click();
    await classRows(page).first().waitFor();
    assert.equal(await classRows(page).count(), 12);
  });
});

describe('admin home', () => {
  it('lists topics and groups classes by topic with tabs, state chips, counts and a completion ring', async () => {
    const db = buildDb({
      classes: [
        { id: 'c_a', title: '오전반', labId: 'copilot-superapp', students: ROSTER_12.slice(0, 4), open: 1 },
        { id: 'c_b', title: 'Foundry 입문', labId: 'azure-foundry', enrollmentOpen: false, students: [], open: 0 },
        { id: 'c_c', title: '지난 교육', labId: 'copilot-superapp', archived: true, enrollmentOpen: false, students: [{ nick: '다', done: 17, seen: 9999 }] },
      ],
    });
    const { page, errors } = await openAdmin(env, { db, path: '?lab=azure-foundry' });
    await page.locator('.adm-cc').first().waitFor();
    assert.equal(await page.locator('.adm-topic').count(), 3);
    assert.equal(await page.locator('.adm-topic.is-focus').getAttribute('data-lab'), 'azure-foundry');
    assert.equal(await page.locator('.adm-group').count(), 2);
    assert.equal(await page.locator('.adm-cc').count(), 2);
    const card = page.locator('.adm-cc', { hasText: '오전반' });
    assert.match(await card.innerText(), /참여 받는 중/);
    assert.match(await card.innerText(), /4명 참여/);
    assert.equal(await card.locator('.hl-ring').getAttribute('role'), 'img');
    assert.match(await page.locator('.adm-cc', { hasText: 'Foundry' }).innerText(), /참여 닫힘/);

    await page.locator('[data-tab="archived"]').click();
    assert.equal(await page.locator('.adm-cc').count(), 1);
    assert.match(await page.locator('.adm-cc').innerText(), /종료됨/);
    noErrors(errors);
  });

  it('creates a class for the chosen lab and lands on its class view with enrollment closed', async () => {
    const { page, errors } = await openAdmin(env);
    await page.locator('#newClass').click();
    const modal = page.locator('.kit-modal');
    await modal.waitFor();
    await modal.locator('#newTitle').fill('E2E 교육');
    await modal.locator('label.kit-choice', { hasText: 'Azure AI Foundry' }).click();
    await modal.getByRole('button', { name: '만들기' }).click();
    await page.waitForURL(/\?class=c_/);
    await page.locator('.adm-head__title').waitFor();
    assert.equal(await page.locator('.adm-head__title').innerText(), 'E2E 교육');
    assert.match(await page.locator('.adm-head [data-f="chips"]').innerText(), /Azure AI Foundry/);
    assert.equal(await page.locator('#enrollToggle').isChecked(), false);
    assert.equal(await page.locator('.adm-gate').count(), 2);

    const db = await readDb(page);
    const cls = Object.values(db.classes)[0];
    assert.equal(cls.labId, 'azure-foundry');
    assert.equal(cls.enrollmentOpen, false);
    noErrors(errors);
  });

  it('validates the class name inside the dialog', async () => {
    const { page } = await openAdmin(env);
    await page.locator('#newClass').click();
    const modal = page.locator('.kit-modal');
    await modal.locator('#newTitle').fill('   ');
    await modal.getByRole('button', { name: '만들기' }).click();
    await modal.locator('.kit-modal__error.is-on').waitFor();
    assert.match(await modal.locator('.kit-modal__error').innerText(), /이름을 입력/);
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('.kit-modal').count(), 0);
  });
});

describe('admin class view', () => {
  it('shows the live roster, filters, search and sorting', async () => {
    const { page, errors } = await openAdmin(env, { db: seeded(), path: '?class=c_seed1' });
    await page.waitForFunction(() => document.querySelectorAll('.adm-row').length === 12);

    const tiles = await page.locator('.adm-tile__value').allInnerTexts();
    assert.deepEqual(tiles.map((t) => t.replace(/\D/g, '')), ['12', '8', '3', '1', '0', '2'], '참여 · 진행 · 기다림 · 완료 · 손 든 학생 · 도움 필요');

    const countAfter = async (filter) => {
      await page.locator(`.adm-filter[data-filter="${filter}"]`).click();
      return classRows(page).count();
    };
    assert.equal(await countAfter('stuck'), 2);
    assert.equal(await countAfter('waiting'), 3);
    assert.equal(await countAfter('offline'), 2);
    assert.equal(await countAfter('finished'), 1);
    assert.equal(await countAfter('working'), 8);
    assert.equal(await countAfter('all'), 12);

    await page.locator('input[data-f="query"]').fill('eth');
    assert.equal(await classRows(page).count(), 1);
    assert.match(await classRows(page).first().innerText(), /Ethan/);
    await page.locator('input[data-f="query"]').fill('없는사람');
    await page.locator('.adm-empty-inline').waitFor();
    await page.getByRole('button', { name: '필터 초기화' }).click();
    assert.equal(await classRows(page).count(), 12);

    await page.locator('select[data-f="sort"]').selectOption('progress:desc');
    assert.match(await classRows(page).first().innerText(), /소율/);
    await page.locator('select[data-f="sort"]').selectOption('name:asc');
    const nicks = await page.locator('.adm-nick').allInnerTexts();
    assert.deepEqual(nicks, [...nicks].sort((a, b) => a.localeCompare(b, 'ko')));

    assert.equal(await rowOf(page, '도윤').locator('[data-f="stuck"]').isVisible(), true);
    assert.match(await rowOf(page, '도윤').locator('[data-f="stuck"]').getAttribute('data-tip'), /오답 3번 · 힌트 2번/);
    assert.match(await rowOf(page, '지후').locator('[data-f="seen"]').innerText(), /접속/);
    assert.equal(await rowOf(page, '민지').locator('.kit-presence.is-online').count(), 1);
    assert.equal(await rowOf(page, '지후').locator('.kit-presence.is-online').count(), 0);
    noErrors(errors);
  });

  it('a student who joins from another tab shows up within a few seconds and progress updates flash in place', async () => {
    const { page, context, errors } = await openAdmin(env);
    await page.locator('#newClass').click();
    await page.locator('.kit-modal #newTitle').fill('실시간 테스트');
    await page.locator('.kit-modal').getByRole('button', { name: '만들기' }).click();
    await page.waitForURL(/\?class=c_/);
    await page.locator('#enrollToggle').check();
    await page.locator('.adm-head .hl-chip--green', { hasText: '참여 받는 중' }).waitFor();
    assert.equal((await readDb(page)).classes[new URL(page.url()).searchParams.get('class')].enrollmentOpen, true);

    const student = await context.newPage();
    await student.goto(`${env.base}/join/?lab=copilot-superapp`);
    await student.locator('#nick').fill('민지');
    await student.locator('#submit').click();
    await student.waitForURL(/lab\/\?class=c_/, { timeout: 10000 });

    await rowOf(page, '민지').waitFor({ timeout: 8000 });
    assert.match(await rowOf(page, '민지').innerText(), /0\/17/);
    assert.match(await rowOf(page, '민지').innerText(), /대기 중/);

    await page.locator('[data-gate="1-1"]').check();
    await mutateDb(page, (db) => {
      const p = Object.values(db.participants).find((x) => x.nickname === '민지');
      p.done = 2;
      p.lastSeenAt = Date.now();
    });
    await rowOf(page, '민지').getByText('2/17').waitFor({ timeout: 8000 });
    assert.match(await rowOf(page, '민지').innerText(), /진행 중/);
    assert.equal(await rowOf(page, '민지').getAttribute('data-sig'), 'working|2|0|0|1-1-02');
    noErrors(errors);
  });

  it('bots from api.devtools().seedDemo() + simulate() move the roster', async () => {
    const { page } = await openAdmin(env);
    const classId = await page.evaluate(async () => {
      const { api } = await import('/assets/js/shared/api-client.js');
      return (await api.devtools()).seedDemo({ labId: 'copilot-superapp', title: '시뮬레이션' });
    });
    await page.goto(`${env.base}/admin/?class=${classId}`);
    await page.waitForFunction(() => document.querySelectorAll('.adm-row').length === 7);
    const snapshot = () => page.locator('.adm-prog__pct').allInnerTexts();
    const before = await snapshot();
    await page.locator('#simToggle').check();
    await page.waitForFunction((was) => JSON.stringify([...document.querySelectorAll('.adm-prog__pct')].map((n) => n.textContent)) !== was, JSON.stringify(before), { timeout: 15000 });
  });

  it('gate switches reflect server state, are never opened automatically, and the nudge opens the next one on request', async () => {
    const students = [
      { nick: '하나', done: 4, seen: 2 },
      { nick: '둘', done: 4, seen: 3 },
    ];
    const { page, errors } = await openAdmin(env, { db: seeded({ open: 1 }, students), path: '?class=c_seed1' });
    await page.waitForFunction(() => document.querySelectorAll('.adm-row').length === 2);
    const gate2 = page.locator('[data-gate="2-1"]');
    assert.equal(await page.locator('[data-gate="1-1"]').isChecked(), true);
    assert.equal(await gate2.isChecked(), false);

    const nudge = page.locator('.adm-gate[data-sec="2-1"] .adm-gate__nudge');
    await nudge.waitFor({ state: 'visible' });
    assert.match(await nudge.innerText(), /앞 섹션을 모두 마쳤고 2명이 기다려요/);
    assert.match(await page.locator('.adm-gate[data-sec="2-1"]').innerText(), /대기 2명/);
    assert.match(await rowOf(page, '하나').innerText(), /대기 중/);

    await page.waitForTimeout(4500);
    assert.equal((await readDb(page)).classes.c_seed1.gates['2-1'], false, 'a gate must never open automatically');

    await nudge.getByRole('button', { name: '지금 열기' }).click();
    await page.waitForFunction(() => document.querySelector('[data-gate="2-1"]').checked);
    assert.equal((await readDb(page)).classes.c_seed1.gates['2-1'], true);
    await rowOf(page, '하나').getByText('이어서 가능').waitFor({ timeout: 6000 });
    assert.equal(await nudge.isHidden(), true);

    await gate2.uncheck();
    await dialog(page).getByRole('button', { name: '닫기' }).click();
    await until(async () => (await readDb(page)).classes.c_seed1.gates['2-1'] === false, { message: 'gate 2 should close' });
    await rowOf(page, '하나').getByText('대기 중').waitFor({ timeout: 6000 });
    noErrors(errors);
  });

  it('closing a section that students are working in asks first', async () => {
    const { page } = await openAdmin(env, { db: seeded({ open: 1 }, [{ nick: '진행중', done: 1, seen: 2 }]), path: '?class=c_seed1' });
    await rowOf(page, '진행중').waitFor();
    await page.locator('[data-gate="1-1"]').uncheck();
    await dialog(page).getByRole('button', { name: '취소' }).click();
    await page.waitForFunction(() => document.querySelector('[data-gate="1-1"]').checked);
    assert.equal((await readDb(page)).classes.c_seed1.gates['1-1'], true);
    await page.locator('[data-gate="1-1"]').uncheck();
    await dialog(page).getByRole('button', { name: '닫기' }).click();
    await until(async () => (await readDb(page)).classes.c_seed1.gates['1-1'] === false, { message: 'gate 1 should close after confirming' });
    assert.equal(await page.locator('[data-gate="1-1"]').isChecked(), false);
  });

  it('enrollment toggle, rename, share link and archive/unarchive', async () => {
    const { page, errors } = await openAdmin(env, { db: seeded({ enrollmentOpen: false }, []), path: '?class=c_seed1' });
    await page.locator('#enrollToggle').waitFor();
    assert.match(await page.locator('[data-f="enrollState"]').innerText(), /참여 닫힘/);
    assert.match(await page.locator('.adm-roster').innerText(), /아직 아무도 들어오지 않았어요/);

    await page.getByRole('button', { name: '참여 열기' }).click();
    await page.waitForFunction(() => document.querySelector('#enrollToggle').checked);
    assert.match(await page.locator('[data-f="enrollState"]').innerText(), /참여 받는 중/);
    assert.equal((await readDb(page)).classes.c_seed1.enrollmentOpen, true);

    const link = await page.locator('[data-f="link"]').innerText();
    assert.ok(link.endsWith('/join/?lab=copilot-superapp&class=c_seed1'), link);
    assert.equal(await page.locator('[data-f="open"]').getAttribute('href'), link);

    await page.getByRole('button', { name: '이름 바꾸기' }).click();
    await dialog(page).locator('#renameTitle').fill('새 이름 클래스');
    await dialog(page).getByRole('button', { name: '저장' }).click();
    await page.waitForFunction(() => document.querySelector('.adm-head__title').textContent === '새 이름 클래스');
    assert.equal((await readDb(page)).classes.c_seed1.title, '새 이름 클래스');

    await page.locator('.adm-head').getByRole('button', { name: '종료하기' }).click();
    await dialog(page).getByRole('button', { name: '종료하기' }).click();
    await page.locator('.kit-banner', { hasText: '종료된 클래스예요' }).waitFor();
    let cls = (await readDb(page)).classes.c_seed1;
    assert.equal(cls.archived, true);
    assert.equal(cls.enrollmentOpen, false);
    assert.equal(await page.locator('#enrollToggle').isDisabled(), true);

    await page.getByRole('link', { name: /클래스 목록으로/ }).first().click();
    await page.locator('[data-tab="archived"]').click();
    await page.locator('.adm-cc', { hasText: '새 이름 클래스' }).click();
    await page.locator('.adm-head__title').waitFor();
    await page.locator('.adm-head').getByRole('button', { name: '다시 열기' }).click();
    await page.waitForFunction(() => !document.querySelector('.kit-banner--warn'));
    cls = (await readDb(page)).classes.c_seed1;
    assert.equal(cls.archived, false);
    noErrors(errors);
  });

  it('is operable from the keyboard: Space flips a switch, dialogs trap focus and Escape returns focus', async () => {
    const { page } = await openAdmin(env, { db: seeded({ enrollmentOpen: false }, []), path: '?class=c_seed1' });
    await page.locator('#enrollToggle').waitFor(); // focus() on a still-hidden element silently does nothing
    await page.locator('#enrollToggle').focus();
    await page.keyboard.press('Space');
    await until(async () => (await readDb(page)).classes.c_seed1.enrollmentOpen === true, { message: 'Space should open enrollment' });

    const rename = page.getByRole('button', { name: '이름 바꾸기' });
    await rename.focus();
    await page.keyboard.press('Enter');
    await page.locator('#renameTitle').waitFor();
    assert.equal(await page.evaluate(() => document.activeElement.id), 'renameTitle');
    for (let i = 0; i < 6; i++) {
      await page.keyboard.press('Tab');
      assert.equal(await page.evaluate(() => Boolean(document.activeElement.closest('.hl-modal'))), true, 'focus must stay inside the dialog');
    }
    await page.keyboard.press('Escape');
    await page.locator('.hl-modal').waitFor({ state: 'detached' });
    assert.equal(await page.evaluate(() => document.activeElement.textContent.trim()), '이름 바꾸기');
  });

  it('resets progress and removes a participant after confirmation', async () => {
    const { page } = await openAdmin(env, { db: seeded(), path: '?class=c_seed1' });
    await page.waitForFunction(() => document.querySelectorAll('.adm-row').length === 12);

    await rowOf(page, '도윤').getByRole('button', { name: /초기화/ }).click();
    await dialog(page).getByRole('button', { name: '취소' }).click();
    assert.match(await rowOf(page, '도윤').innerText(), /6\/17/);

    await rowOf(page, '도윤').getByRole('button', { name: /초기화/ }).click();
    assert.match(await dialog(page).innerText(), /도윤님의 진도를 초기화할까요/);
    await dialog(page).getByRole('button', { name: '초기화', exact: true }).click();
    await rowOf(page, '도윤').getByText('0/17').waitFor({ timeout: 6000 });
    assert.equal(await rowOf(page, '도윤').locator('[data-f="stuck"]').isHidden(), true);

    await rowOf(page, 'Ethan').getByRole('button', { name: /내보내기/ }).click();
    await dialog(page).getByRole('button', { name: '내보내기', exact: true }).click();
    await page.waitForFunction(() => document.querySelectorAll('.adm-row').length === 11, null, { timeout: 6000 });
    const db = await readDb(page);
    assert.equal(Object.values(db.participants).some((p) => p.nickname === 'Ethan'), false);
  });

  it('escapes nicknames and class titles (no HTML injection)', async () => {
    const evil = '<img src=x onerror="window.__xss=1">';
    const db = seeded({ title: '<b>굵게</b>' }, [{ nick: evil, done: 1, seen: 2 }]);
    const { page, errors } = await openAdmin(env, { db, path: '?class=c_seed1' });
    await rowOf(page, 'onerror').waitFor();
    assert.equal(await page.locator('.adm-row img').count(), 0);
    assert.equal(await page.evaluate(() => window.__xss), undefined);
    assert.equal(await page.locator('.adm-nick').innerText(), evil);
    assert.equal(await page.locator('.adm-head__title').innerText(), '<b>굵게</b>');
    await rowOf(page, 'onerror').getByRole('button', { name: /내보내기/ }).click();
    assert.match(await dialog(page).innerText(), /<img src=x onerror="window.__xss=1">님을 내보낼까요/);
    await dialog(page).getByRole('button', { name: '취소' }).click();
    noErrors(errors);
  });

  it('shows a clear state for an unknown class', async () => {
    const { page } = await openAdmin(env, { path: '?class=c_nope' });
    await page.locator('#cvMissing .hl-empty__title').waitFor();
    assert.match(await page.locator('#cvMissing').innerText(), /클래스를 찾을 수 없어요/);
  });
});

describe('admin against a live (stubbed) API', () => {
  const FUTURE = () => new Date(Date.now() + 8 * 3600e3).toISOString();
  const json = (route, status, body) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

  async function liveContext() {
    const ctx = await env.newPage();
    await ctx.context.route('**/assets/js/shared/config.js', (route) =>
      route.fulfill({ contentType: 'text/javascript', body: `window.HL_CONFIG={apiBase:'${env.base}',timeoutMs:4000,pollMs:2000,mockAdminKey:'demo',mockLatencyMs:0,features:{classMode:true}};` }),
    );
    return ctx;
  }
  const liveClass = {
    id: 'c_live',
    title: '라이브 클래스',
    labId: 'copilot-superapp',
    labTitle: 'Copilot 슈퍼앱 시작하기',
    labVersion: '1.0.0',
    enrollmentOpen: true,
    archived: false,
    gates: { '1-1': true, '2-1': false, '3-1': false, '4-1': false },
    sections: [{ id: '1-1', title: 'A' }, { id: '2-1', title: 'B' }, { id: '3-1', title: 'C' }, { id: '4-1', title: 'D' }],
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    participantCount: 0,
    statusCounts: { not_started: 0, working: 0, waiting_gate: 0, ready: 0, finished: 0 },
  };

  it('server-side lockout (429 + retryAfterSec) disables the form with a countdown, then recovers', async () => {
    const { page, context } = await liveContext();
    await context.route('**/api/admin/login', (route) => json(route, 429, { error: '너무 많이 시도했어요.', code: 'rate_limited', retryAfterSec: 3 }));
    await page.goto(`${env.base}/admin/`);
    assert.equal(await page.locator('.adm-login__foot .hl-chip--amber').count(), 0, 'no demo-mode hint against a live API');
    await page.locator('#adminKey').fill('whatever');
    await page.locator('#loginSubmit').click();
    await page.waitForFunction(() => /\d초 뒤에 다시 시도할 수 있어요/.test(document.querySelector('#loginMsg').textContent));
    assert.equal(await page.locator('#loginSubmit').isDisabled(), true);
    await page.waitForFunction(() => !document.querySelector('#loginSubmit').disabled, null, { timeout: 8000 });
    assert.match(await page.locator('#loginMsg').innerText(), /다시 시도해 볼까요/);
  });

  it('home shows an error state with retry when the class list cannot be loaded', async () => {
    const { page, context, errors } = await liveContext();
    await context.route('**/api/admin/login', (route) => json(route, 200, { token: 'tok', expiresAt: FUTURE() }));
    await context.route('**/api/admin/classes**', (route) => route.abort('failed'));
    await page.goto(`${env.base}/admin/`);
    await page.locator('#adminKey').fill('k');
    await page.locator('#loginSubmit').click();
    await page.locator('#homeBanner .kit-banner--error').waitFor();
    assert.match(await page.locator('#homeBanner').innerText(), /클래스 목록을 불러오지 못했어요/);
    assert.match(await page.locator('#homeBanner').innerText(), /네트워크 연결을 확인해 주세요/);

    await context.unroute('**/api/admin/classes**');
    await context.route('**/api/admin/classes**', (route) => json(route, 200, { classes: [{ ...liveClass }] }));
    await page.getByRole('button', { name: '다시 시도' }).click();
    await page.locator('.adm-cc', { hasText: '라이브 클래스' }).waitFor();
    assert.equal(await page.locator('#homeBanner .kit-banner').count(), 0);
    assert.deepEqual(errors.filter((e) => !/ERR_FAILED|Failed to fetch/.test(e)), []);
  });

  it('class view keeps the last data, shows a connection banner and indicator while the API is down, and recovers', async () => {
    const { page, context } = await liveContext();
    let healthy = true;
    await context.route('**/api/admin/login', (route) => json(route, 200, { token: 'tok', expiresAt: FUTURE() }));
    await context.route('**/api/admin/classes/c_live', (route) =>
      healthy ? json(route, 200, { class: liveClass, roster: [], serverTime: new Date().toISOString() }) : json(route, 500, { error: '서버에 문제가 생겼어요.', code: 'server_error' }),
    );
    await page.goto(`${env.base}/admin/?class=c_live`);
    await page.locator('#adminKey').fill('k');
    await page.locator('#loginSubmit').click();
    await page.locator('.adm-head__title').waitFor();
    assert.equal(await page.locator('.kit-live').getAttribute('data-state'), 'live');

    healthy = false;
    await page.locator('.kit-banner--error', { hasText: '연결이 불안정해요' }).waitFor({ timeout: 15000 });
    assert.notEqual(await page.locator('.kit-live').getAttribute('data-state'), 'live');
    assert.equal(await page.locator('.adm-head__title').innerText(), '라이브 클래스', 'last known data stays on screen');

    healthy = true;
    await page.getByRole('button', { name: '지금 다시 시도' }).click();
    await page.waitForFunction(() => !document.querySelector('.kit-banner--error') && document.querySelector('.kit-live').dataset.state === 'live');
  });
});

describe('admin responsive layout', () => {
  for (const scheme of ['light', 'dark']) {
    it(`390px ${scheme}: no horizontal overflow; roster rows become cards; controls stay reachable`, async () => {
      const ctx = await env.newPage({ viewport: { width: 390, height: 844 }, colorScheme: scheme });
      const { page, errors } = ctx;
      await page.goto(`${env.base}/admin/`);
      const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      assert.equal(await overflow(), 0, 'login');
      await page.evaluate(([k, v]) => localStorage.setItem(k, v), ['hl.mock.db.v1', JSON.stringify(seeded())]);
      await page.reload();
      await page.getByLabel('강사 키').fill('demo');
      await page.getByRole('button', { name: '로그인', exact: true }).click();
      await page.locator('.adm-cc').waitFor();
      assert.equal(await overflow(), 0, 'home');
      await page.locator('.adm-cc').first().click();
      await page.waitForFunction(() => document.querySelectorAll('.adm-row').length === 12);
      assert.equal(await overflow(), 0, 'class view');
      assert.equal(await page.locator('.adm-head-row').isVisible(), false);
      const box = await rowOf(page, '도윤').boundingBox();
      assert.ok(box.width <= 390 && box.width > 300);
      await page.locator('.adm-filter[data-filter="stuck"]').click();
      assert.equal(await classRows(page).count(), 2);
      assert.equal(await overflow(), 0, 'filtered');
      noErrors(errors);
    });
  }
});
