/*
 * The shipped default: HL_CONFIG.features.classMode is false, so the class ("핸즈온") screens are hidden and the site is challenge-only.
 * Nothing is deleted — the class suites (portal/join/admin/player/e2e) run the same screens with the flag on.
 */
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { adminLogin, startE2E } from './helpers.mjs';

let env;
before(async () => {
  env = await startE2E({ classMode: false });
});
after(async () => env?.close());

const noErrors = (errors) => assert.deepEqual(errors, [], `콘솔/페이지 오류: ${errors.join(' | ')}`);
const CLASS_WORDS = /클래스 참여|혼자 해보기|주제 고르기|강사가 클래스|닉네임만 정하면|예시 주제/;
const overflow = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const leaving = (page, selector) =>
  page.evaluate((sel) => {
    const width = document.documentElement.clientWidth;
    return [...document.querySelectorAll(sel)].filter((n) => !n.closest('svg') && n.getBoundingClientRect().width > 0 && (n.getBoundingClientRect().right > width + 0.5 || n.getBoundingClientRect().left < -0.5)).map((n) => n.className || n.tagName);
  }, selector);

describe('class mode off (default): portal', () => {
  it('shows the challenge hub first, an open-challenge preview and the instructor entry — no class entries, topics or class steps', async () => {
    const { page, errors } = await env.newPage();
    await page.goto(`${env.base}/`);
    await page.locator('#challengeList .ptl-ch').first().waitFor();
    assert.equal(await page.locator('#challengeList .ptl-ch').count(), 3, 'the three open challenges');
    assert.match(await page.locator('#challengeList').innerText(), /첫 프롬프트 보내기/);
    assert.match(await page.locator('.ptl-ch').first().getAttribute('href'), /\/challenges\/$/);
    assert.equal(await page.locator('#startChallenges').isVisible(), true);
    assert.equal(await page.locator('[data-entry="challenges"]').isVisible(), true);
    assert.equal(await page.locator('[data-entry="admin"]').isVisible(), true);
    assert.equal(await page.locator('[data-entry="join"]').isHidden(), true);
    assert.equal(await page.locator('#topics').isHidden(), true);
    assert.equal(await page.locator('.ptl-topic').count(), 0, 'no class/solo topic cards');
    assert.equal(await page.locator('#howClass').isHidden(), true);
    assert.equal(await page.locator('#howChallenge').isVisible(), true);
    assert.equal(await page.locator('#instructorLink').isVisible(), true, 'the instructor stays reachable (challenge status)');
    const text = await page.locator('body').innerText();
    assert.doesNotMatch(text, CLASS_WORDS);
    assert.doesNotMatch(text, /Gmail|개인 이메일/, 'no "personal email only" claim');
    const classLinks = await page.evaluate(() => [...document.querySelectorAll('a[href$="join/"], a[href*="join/?"], a[href*="lab/?lab="]')].filter((a) => a.getClientRects().length > 0).length);
    assert.equal(classLinks, 0, 'no visible link into the class screens');
    noErrors(errors);
  });

  it('does not ask the server for open classes', async () => {
    const { page, context } = await env.newPage();
    const calls = [];
    await context.route('**/api/classes/open', (route) => (calls.push(route.request().url()), route.abort()));
    await page.goto(`${env.base}/`);
    await page.locator('#challengeList .ptl-ch').first().waitFor();
    assert.deepEqual(calls, []);
  });

  it('has an empty state when no challenge is published and an error state with retry', async () => {
    const empty = await env.newPage({ challenges: 0 });
    await empty.page.goto(`${env.base}/`);
    await empty.page.locator('#challengeList .hl-empty').waitFor();
    assert.match(await empty.page.locator('#challengeList').innerText(), /아직 열린 챌린지가 없어요/);
    assert.equal(await empty.page.locator('#challengeCount').isHidden(), true);

    const broken = await env.newPage({ fixture: false });
    await broken.context.route('**/labs/index.json', (route) => route.fulfill({ status: 500, body: 'no' }));
    await broken.page.goto(`${env.base}/`);
    await broken.page.locator('#challengeList [data-retry]').waitFor();
    assert.match(await broken.page.locator('#challengeList').innerText(), /챌린지 목록을 불러오지 못했어요/);
  });

  for (const scheme of ['light', 'dark']) {
    it(`${scheme}: nothing overflows or leaves its box at 1920/1440/1024/820/390/360px`, async () => {
      for (const width of [1920, 1440, 1024, 820, 390, 360]) {
        const { page, errors } = await env.newPage({ viewport: { width, height: 900 }, colorScheme: scheme });
        await page.goto(`${env.base}/`);
        await page.locator('#challengeList .ptl-ch').first().waitFor();
        assert.equal(await overflow(page), 0, `${scheme} @${width}`);
        assert.deepEqual(await leaving(page, 'main *'), [], `${scheme} @${width}`);
        noErrors(errors);
      }
    });
  }
});

describe('class mode off (default): direct addresses lead to the challenge hub', () => {
  const closed = async (page) => {
    await page.locator('main').getByText('지금은 챌린지만').first().waitFor();
    const link = page.locator('main a[href$="/challenges/"]').first();
    assert.equal(await link.isVisible(), true, 'a way to the hub');
    assert.equal(await page.locator('#joinForm, .pl, #nick').count(), 0, 'no class form or player');
  };

  it('/join/ and an old invite link say challenges only and point to the hub', async () => {
    for (const path of ['/join/', '/join/?class=c_abc', '/join/?lab=copilot-superapp']) {
      const { page, errors } = await env.newPage();
      await page.goto(`${env.base}${path}`);
      await closed(page);
      assert.match(await page.locator('#toChallenges').getAttribute('href'), /\/challenges\/$/);
      assert.doesNotMatch(await page.locator('main').innerText(), /닉네임만 정하고|클래스를 고르고/);
      noErrors(errors);
    }
  });

  it('/lab/ for a class or a solo lab (and the lab picker) says challenges only and points to the hub', async () => {
    for (const path of ['/lab/?lab=copilot-superapp', '/lab/?class=c_abc', '/lab/?lab=_example', '/lab/']) {
      const { page, errors } = await env.newPage();
      await page.goto(`${env.base}${path}`);
      await page.locator('.pl-error').waitFor();
      assert.match(await page.locator('.pl-error h2').innerText(), /지금은 챌린지만 열려 있어요/);
      assert.match(await page.locator('.pl-error a.hl-btn--primary').getAttribute('href'), /\/challenges\/$/);
      assert.equal(await page.locator('.pl [data-pl="viewport"]').count(), 0, 'the player does not start');
      noErrors(errors);
    }
  });

  it('the challenge player (/lab/?challenge=<id>) still opens normally', async () => {
    const { page } = await env.newPage();
    await page.goto(`${env.base}/lab/?challenge=ch-first-prompt`);
    // signed out: the challenge asks for a login (never the class pointer)
    await page.waitForFunction(() => /login|로그인/.test(location.href + document.body.innerText), undefined, { timeout: 10000 });
    assert.doesNotMatch(await page.locator('body').innerText(), /지금은 챌린지만 열려 있어요/);
  });

  it('the challenge hub has no link to the class screens', async () => {
    const { page } = await env.newPage();
    await page.goto(`${env.base}/challenges/`);
    await page.locator('#list[aria-busy="false"]').waitFor();
    assert.equal(await page.locator('footer a[href$="join/"]').isVisible().catch(() => false), false);
    assert.doesNotMatch(await page.locator('footer').innerText(), /클래스 참여/);
  });
});

describe('class mode off (default): instructor sees the challenge status only', () => {
  async function loggedIn(path = '', options = {}) {
    const ctx = await env.newPage(options);
    await ctx.page.goto(`${env.base}/admin/${path}`);
    await adminLogin(ctx.page);
    await ctx.page.locator('#session').waitFor();
    return ctx;
  }

  it('the login card is about the challenge status and links to the hub, not to joining a class', async () => {
    const { page } = await env.newPage();
    await page.goto(`${env.base}/admin/`);
    await page.locator('#loginForm').waitFor();
    const text = await page.locator('main').innerText();
    assert.match(text, /챌린지 참가자 현황/);
    assert.doesNotMatch(text, /클래스를 만들고|클래스 참여/);
    assert.match(await page.locator('.adm-login__foot a').getAttribute('href'), /\/challenges\/$/);
  });

  it('shows the challenge status right after login: no [클래스 | 챌린지] switch, no class screens', async () => {
    const { page, errors } = await loggedIn();
    await page.locator('h1', { hasText: '챌린지 현황' }).waitFor();
    assert.equal(await page.locator('#modeBar').isHidden(), true);
    assert.equal(await page.locator('#modeTabs').isVisible(), false);
    assert.equal(await page.locator('#newClass').count(), 0);
    assert.doesNotMatch(await page.locator('main').innerText(), /새 클래스 만들기|내 클래스|이 주제로 클래스/);
    assert.equal(await page.evaluate(() => localStorage.getItem('hl.admin.mode')), null, 'no class/challenge mode is remembered');
    noErrors(errors);
  });

  it('?mode=class, ?class= and ?lab= deep links all open the challenge status (and the address is cleaned)', async () => {
    for (const search of ['?mode=class', '?mode=challenge', '?class=c_seed1', '?lab=copilot-superapp', '?class=c_x&lab=copilot-superapp']) {
      const { page } = await loggedIn();
      await page.goto(`${env.base}/admin/${search}`);
      await page.locator('h1', { hasText: '챌린지 현황' }).waitFor();
      assert.equal(new URL(page.url()).search, '', `${search} → clean address`);
      assert.equal(await page.locator('#modeBar').isHidden(), true);
      assert.equal(await page.locator('.adm-cc, #cvMissing, #newClass').count(), 0, search);
    }
  });

  it('a stored class mode from earlier does not bring the class screens back', async () => {
    const { page } = await env.newPage();
    await page.addInitScript(() => localStorage.setItem('hl.admin.mode', 'class'));
    await page.goto(`${env.base}/admin/`);
    await adminLogin(page);
    await page.locator('h1', { hasText: '챌린지 현황' }).waitFor();
  });

  it('accounts off: the notice does not offer the (hidden) class mode', async () => {
    const { page, context } = await env.newPage();
    await context.addInitScript(() => {
      let current;
      Object.defineProperty(window, 'HL_CONFIG', { configurable: true, get: () => current, set: (v) => (current = { ...v, mockAccounts: 'off' }) });
    });
    await page.goto(`${env.base}/admin/`);
    await adminLogin(page);
    await page.locator('.adm-ch-off').waitFor();
    assert.equal(await page.locator('[data-act="to-class"]').count(), 0);
    assert.doesNotMatch(await page.locator('.adm-ch-off').innerText(), /클래스/);
    assert.equal(await page.locator('[data-act="recheck"]').isVisible(), true);
  });

  for (const scheme of ['light', 'dark']) {
    it(`${scheme}: the instructor login and the challenge status fit at 1920/1440/1024/820/390/360px`, async () => {
      for (const width of [1920, 1440, 1024, 820, 390, 360]) {
        const login = await env.newPage({ viewport: { width, height: 900 }, colorScheme: scheme });
        await login.page.goto(`${env.base}/admin/`);
        await login.page.locator('#loginForm').waitFor();
        assert.equal(await overflow(login.page), 0, `login ${scheme} @${width}`);
        assert.deepEqual(await leaving(login.page, 'main *'), [], `login ${scheme} @${width}`);

        await adminLogin(login.page);
        await login.page.locator('h1', { hasText: '챌린지 현황' }).waitFor();
        await login.page.locator('.adm-ch-tile').first().waitFor();
        assert.equal(await overflow(login.page), 0, `status ${scheme} @${width}`);
        noErrors(login.errors);
      }
    });
  }
});
