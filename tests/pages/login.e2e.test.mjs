import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { fastMockConfig, readDb, signIn, startE2E } from './helpers.mjs';

let env;
before(async () => {
  env = await startE2E();
});
after(async () => env?.close());

const noErrors = (errors) => assert.deepEqual(errors, [], `콘솔/페이지 오류: ${errors.join(' | ')}`);
const stubPlayer = (context) => context.route('**/lab/**', (route) => route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>lab</title><p>player stub</p>' }));
const liveConfig = (context, extra) =>
  context.route('**/assets/js/shared/config.js', (route) =>
    route.fulfill({ contentType: 'text/javascript', body: `window.HL_CONFIG = ${JSON.stringify({ apiBase: 'http://127.0.0.1:9', timeoutMs: 3000, pollMs: 2000, ...extra })};` }),
  );

describe('login (mock)', () => {
  it('shows one message, the email form and the privacy notice (what is stored, who sees it) without any self-delete guide', async () => {
    const { page, context, errors } = await env.newPage();
    await fastMockConfig(context);
    await page.goto(`${env.base}/login/`);
    await page.locator('#email').waitFor();
    assert.equal(await page.locator('h1').count(), 1);
    assert.match(await page.locator('h1').innerText(), /가입하고\s*챌린지에 도전해요/);
    const privacy = await page.locator('#privacy').innerText();
    assert.match(privacy, /저장하는 것/);
    assert.match(privacy, /이메일 주소, 닉네임, 챌린지 진행 기록과 포인트를 저장해요\./);
    assert.match(privacy, /챌린지를 언제 시작하고 끝냈는지, 문제마다 맞혔는지 틀렸는지도 시각과 함께 내 계정에 연결해 기록하고, 행사가 끝나 운영자가 삭제하면 함께 지워져요\./);
    assert.match(privacy, /비밀번호·이름·전화번호는 받지 않아요/);
    assert.match(privacy, /강사\(관리자\)는 이메일을 포함해/);
    assert.doesNotMatch(privacy, /계정 삭제|지우는 방법|내 메뉴/, 'users cannot delete their own account, so the page does not describe how');
    assert.doesNotMatch(await page.locator('main').innerText(), /계정 삭제|계정을 삭제|지우는 방법/);
    assert.equal(await page.locator('#demoNote').isVisible(), true, 'the mock environment says so');
    // the email-retention notice is on the first screen, bold, and says "삭제" (never "자동"); the old "personal email only" warning is gone
    const retention = page.locator('#emailNotice');
    assert.equal(await retention.isVisible(), true);
    assert.equal((await page.locator('#emailNoticeTitle').innerText()).trim(), '행사가 끝나면 이메일은 삭제돼요');
    assert.match(await retention.innerText(), /가입한 이메일은 로그인에만 쓰이고, 행사 종료 후 운영자가 삭제해요\./);
    assert.doesNotMatch(await retention.innerText(), /자동/);
    assert.ok(Number(await page.locator('#emailNoticeTitle').evaluate((n) => getComputedStyle(n).fontWeight)) >= 700, 'bold title');
    const box = await retention.boundingBox();
    assert.ok(box.y + box.height <= 900, 'visible without scrolling');
    assert.equal(await page.locator('#personalNotice').count(), 0);
    assert.doesNotMatch(await page.locator('main').innerText(), /개인 이메일|회사·학교|지원되지 않아요/);
    // above the email field: bold, filled icon, personal AND company mail both OK, no Microsoft account needed
    const anyEmail = page.locator('#anyEmailNotice');
    assert.equal((await page.locator('#anyEmailNoticeTitle').innerText()).trim(), '개인 메일, 회사 메일 모두 사용할 수 있어요');
    assert.match(await anyEmail.innerText(), /Microsoft 계정이 아니어도 괜찮아요/);
    assert.ok(Number(await page.locator('#anyEmailNoticeTitle').evaluate((n) => getComputedStyle(n).fontWeight)) >= 700, 'bold title');
    assert.ok((await anyEmail.boundingBox()).y < (await page.locator('#email').boundingBox()).y, 'seen before the email is typed');
    assert.equal(await page.locator('#email').getAttribute('autocomplete'), 'email');
    // sign-up comes first and is the big primary button; log-in sits below the "already have an account" line as the small secondary one
    assert.equal((await page.locator('#signUpBtn').innerText()).trim(), '이메일로 가입하기');
    assert.equal((await page.locator('#signInBtn').innerText()).trim(), '이메일로 로그인');
    assert.match(await page.locator('.hl-login__or').innerText(), /이미 가입된 계정이 있으시면 로그인으로 진행해 주세요/);
    assert.match(await page.locator('#signUpBtn').getAttribute('class'), /hl-btn--primary/);
    assert.doesNotMatch(await page.locator('#signInBtn').getAttribute('class'), /hl-btn--primary/);
    const up = await page.locator('#signUpBtn').boundingBox();
    const or = await page.locator('.hl-login__or').boundingBox();
    const inn = await page.locator('#signInBtn').boundingBox();
    assert.ok(up.y + up.height <= or.y && or.y + or.height <= inn.y, 'sign up, then the "already have an account" line, then log in');
    assert.ok(up.height > inn.height, 'the sign-up button is the bigger one');
    assert.ok(up.y + up.height <= 900, 'the sign-up button is on the first screen');
    assert.ok(box.y + box.height <= up.y && (await anyEmail.boundingBox()).y < box.y, 'both notices sit right above the sign-up button (email field in between)');
    assert.match(await page.locator('main').innerText(), /처음 오셨다면 먼저 가입해 주세요/);
    assert.doesNotMatch(await page.locator('main').innerText(), /처음이세요/);
    noErrors(errors);
  });

  it('"이메일로 가입하기" works with the same email form (mock: no behaviour difference) and validates the address', async () => {
    const { page, context, errors } = await env.newPage();
    await fastMockConfig(context);
    await page.goto(`${env.base}/login/`);
    await page.locator('#email').fill('nope');
    await page.locator('#signUpBtn').click();
    await page.locator('#formError:not([hidden])').waitFor();
    assert.match(await page.locator('#formError').innerText(), /이메일 주소를 확인해 주세요/);
    await page.locator('#email').fill('new.user@gmail.com');
    await page.locator('#signUpBtn').click();
    await page.waitForURL('**/challenges/');
    assert.equal(JSON.parse(await page.evaluate(() => sessionStorage.getItem('hl.auth.mock'))).email, 'new.user@gmail.com');
    noErrors(errors);
  });

  it('rejects a wrong email with a message, then signs in and lands on the hub', async () => {
    const { page, context, errors } = await env.newPage();
    await fastMockConfig(context);
    await page.goto(`${env.base}/login/`);
    await page.locator('#email').fill('not-an-email');
    await page.locator('#signInBtn').click();
    await page.locator('#formError:not([hidden])').waitFor();
    assert.match(await page.locator('#formError').innerText(), /이메일 주소를 확인해 주세요/);
    assert.equal(await page.locator('#email').getAttribute('aria-invalid'), 'true');

    await page.locator('#email').fill(' Minji@Example.com ');
    await page.locator('#signInBtn').click();
    await page.waitForURL('**/challenges/');
    const session = JSON.parse(await page.evaluate(() => sessionStorage.getItem('hl.auth.mock')));
    assert.equal(session.email, 'minji@example.com');
    assert.equal(await page.evaluate(() => localStorage.getItem('hl.admin.token') ?? localStorage.getItem('hl.student.token')), null, 'no admin/student token is involved');
    noErrors(errors);
  });

  it('returns to ?next= (site paths only) and ignores off-site targets', async () => {
    const { page, context } = await env.newPage();
    await fastMockConfig(context);
    await stubPlayer(context);
    await page.goto(`${env.base}/login/?next=${encodeURIComponent('lab/?challenge=ch-first-prompt')}`);
    await page.locator('#email').fill('a@example.com');
    await page.locator('#signInBtn').click();
    await page.waitForURL('**/lab/?challenge=ch-first-prompt');

    for (const bad of ['https://evil.example/phish', '//evil.example', 'javascript:alert(1)']) {
      const other = await env.newPage();
      await fastMockConfig(other.context);
      await other.page.goto(`${env.base}/login/?next=${encodeURIComponent(bad)}`);
      await other.page.locator('#email').fill('a@example.com');
      await other.page.locator('#signInBtn').click();
      await other.page.waitForURL('**/challenges/');
      assert.equal(new URL(other.page.url()).origin, new URL(env.base).origin);
    }
  });

  it('a visitor who is already signed in is sent on to where they were going', async () => {
    const { page, context } = await env.newPage();
    await fastMockConfig(context);
    await page.goto(`${env.base}/login/`);
    await signIn(page, 'minji@example.com');
    await page.goto(`${env.base}/login/?next=${encodeURIComponent('challenges/')}`);
    await page.waitForURL('**/challenges/');
  });

  it('an expired login (?reason=expired) explains itself, drops the old session and asks again', async () => {
    const { page, context } = await env.newPage();
    await fastMockConfig(context);
    await page.goto(`${env.base}/login/`);
    await signIn(page, 'minji@example.com');
    await page.goto(`${env.base}/login/?reason=expired`);
    await page.locator('#email').waitFor();
    assert.match(await page.locator('#notice').innerText(), /로그인이 만료됐어요/);
    assert.equal(await page.evaluate(() => sessionStorage.getItem('hl.auth.mock')), null);
  });

  it('an old ?reason=deleted link no longer shows a deletion notice (the page is a plain login)', async () => {
    const { page, context } = await env.newPage();
    await fastMockConfig(context);
    await page.goto(`${env.base}/login/?reason=deleted`);
    await page.locator('#email').waitFor();
    assert.equal(await page.locator('#notice').innerText(), '');
    assert.doesNotMatch(await page.locator('main').innerText(), /계정을 삭제했어요|지워졌어요/);
  });

  it('works without the trailing slash redirect and keeps links trailing-slashed', async () => {
    const { page, context } = await env.newPage();
    await fastMockConfig(context);
    await page.goto(`${env.base}/login/index.html`);
    await page.locator('#email').waitFor();
    assert.match(await page.locator('a.hl-brand').getAttribute('href'), /\/$/);
  });
});

describe('login (live API without / with a broken login setup)', () => {
  it('says login is not configured when HL_CONFIG.auth is missing (friendly, no errors)', async () => {
    const { page, context, errors } = await env.newPage();
    await liveConfig(context);
    await page.goto(`${env.base}/login/`);
    await page.locator('.hl-empty').waitFor();
    assert.match(await page.locator('.hl-empty').innerText(), /로그인이 아직 준비되지 않았어요/);
    assert.equal(await page.locator('#email').count(), 0);
    assert.equal(await page.locator('#emailNotice').isHidden(), true, 'nothing to sign in with, so no email notice');
    assert.equal(await page.locator('#anyEmailNotice').isHidden(), true);
    assert.match(await page.getByRole('link', { name: '챌린지 둘러보기' }).getAttribute('href'), /\/challenges\/$/);
    noErrors(errors);
  });

  const AUTH = { mode: 'entra', authority: 'https://contoso.ciamlogin.com/contoso.onmicrosoft.com', clientId: '00000000-0000-4000-8000-000000000001', scopes: ['api://00000000-0000-4000-8000-000000000002/access_as_user'] };

  it('also says so when the vendored MSAL file is missing', async () => {
    const { page, context } = await env.newPage();
    await liveConfig(context, { auth: AUTH });
    await context.route('**/assets/vendor/msal/**', (route) => route.fulfill({ status: 404, body: 'nope' }));
    await page.goto(`${env.base}/login/`);
    await page.locator('.hl-empty').waitFor();
    assert.match(await page.locator('.hl-empty').innerText(), /로그인이 아직 준비되지 않았어요/);
  });

  const recordingMsal = (context) =>
    context.addInitScript(() => {
      window.__msal = { configs: [], requests: [] };
      window.msal = {
        PublicClientApplication: class {
          constructor(config) {
            window.__msal.configs.push(config);
          }
          async initialize() {}
          async handleRedirectPromise() {
            return null;
          }
          getActiveAccount() {
            return null;
          }
          getAllAccounts() {
            return [];
          }
          setActiveAccount() {}
          async loginRedirect(request) {
            window.__msal.requests.push(request);
          }
        },
      };
    });

  it('with MSAL available the login button starts a redirect sign-in (scopes, Korean screens, trailing-slash redirect URI) — no sign-up prompt', async () => {
    const { page, context, errors } = await env.newPage();
    await liveConfig(context, { auth: AUTH });
    await recordingMsal(context);
    await page.goto(`${env.base}/login/?next=${encodeURIComponent('lab/?challenge=ch-ok')}`);
    await page.locator('#msSignIn').waitFor();
    assert.equal(await page.locator('#email').count(), 0, 'no email field: Microsoft asks for it');
    assert.match(await page.locator('main').innerText(), /일회용 코드/);
    assert.equal(await page.locator('#anyEmailNotice').isVisible(), true, 'the same "any email" line as the mock form, before the buttons');
    assert.match(await page.locator('#anyEmailNotice').innerText(), /개인 메일, 회사 메일 모두 사용할 수 있어요/);
    assert.ok((await page.locator('#anyEmailNotice').boundingBox()).y < (await page.locator('#msSignUp').boundingBox()).y);
    assert.equal((await page.locator('#msSignIn').innerText()).trim(), '이메일로 로그인');
    await page.locator('#msSignIn').click();
    await page.waitForFunction(() => window.__msal.requests.length === 1);
    const { configs, requests } = await page.evaluate(() => window.__msal);
    assert.equal(configs[0].auth.clientId, AUTH.clientId);
    assert.equal(configs[0].auth.authority, AUTH.authority);
    assert.deepEqual(configs[0].auth.knownAuthorities, ['contoso.ciamlogin.com']);
    assert.equal(configs[0].auth.redirectUri, `${env.base}/login/`);
    assert.equal(configs[0].auth.navigateToLoginRequestUrl, false);
    assert.deepEqual(requests[0].scopes, AUTH.scopes);
    assert.deepEqual(requests[0].extraQueryParameters, { ui_locales: 'ko-KR' });
    assert.equal(requests[0].prompt, 'login', 'sign-in always asks for the email + code again (a leftover Microsoft SSO cookie is ignored)');
    assert.equal(configs[0].cache.cacheLocation, 'sessionStorage', 'MSAL keeps its cache per tab/browser session');
    assert.equal(requests[0].state, 'lab/?challenge=ch-ok');
    assert.equal(await page.evaluate(() => sessionStorage.getItem('hl.auth.returnTo')), 'lab/?challenge=ch-ok');
    noErrors(errors);
  });

  it('first-timers get their own entry: "이메일로 가입하기" opens the Microsoft sign-up flow (prompt: create) with the same return target', async () => {
    const { page, context, errors } = await env.newPage();
    await liveConfig(context, { auth: AUTH });
    await recordingMsal(context);
    await page.goto(`${env.base}/login/?next=${encodeURIComponent('lab/?challenge=ch-ok')}`);
    await page.locator('#msSignUp').waitFor();
    assert.match(await page.locator('.hl-login__or').innerText(), /이미 가입된 계정이 있으시면 로그인으로 진행해 주세요/);
    assert.equal((await page.locator('#msSignUp').innerText()).trim(), '이메일로 가입하기');
    // sign-up first and big, log-in below it and small; the retention notice is in the same card above the sign-up button
    const up = await page.locator('#msSignUp').boundingBox();
    const inn = await page.locator('#msSignIn').boundingBox();
    const notice = await page.locator('#emailNotice').boundingBox();
    assert.ok(notice.y + notice.height <= up.y && up.y + up.height <= inn.y && up.height > inn.height && up.y + up.height <= 900, 'notice, sign up (big, on the first screen), then log in');
    assert.equal(await page.locator('.hl-login__card #emailNotice').count(), 1, 'the retention notice is inside the sign-up card');
    assert.match(await page.locator('main').innerText(), /계정을 찾을 수 없다고 안내해요/);
    await page.locator('#msSignUp').click();
    await page.waitForFunction(() => window.__msal.requests.length === 1);
    const [request] = (await page.evaluate(() => window.__msal)).requests;
    assert.equal(request.prompt, 'create');
    assert.deepEqual(request.extraQueryParameters, { ui_locales: 'ko-KR' });
    assert.deepEqual(request.scopes, AUTH.scopes);
    assert.equal(request.state, 'lab/?challenge=ch-ok');
    assert.equal(await page.locator('#msSignIn').isDisabled(), true, 'one redirect at a time');
    noErrors(errors);
  });

  it('HL_CONFIG.auth.uiLocales overrides the language of the Microsoft screens', async () => {
    const { page, context } = await env.newPage();
    await liveConfig(context, { auth: { ...AUTH, uiLocales: 'en-US' } });
    await recordingMsal(context);
    await page.goto(`${env.base}/login/`);
    await page.locator('#msSignIn').click();
    await page.waitForFunction(() => window.__msal.requests.length === 1);
    assert.deepEqual((await page.evaluate(() => window.__msal)).requests[0].extraQueryParameters, { ui_locales: 'en-US' });
  });

  it('explains AADSTS50020 neutrally (no cause is stated) and offers another try', async () => {
    const { page, context } = await env.newPage();
    await liveConfig(context, { auth: AUTH });
    await context.addInitScript(() => {
      window.msal = {
        PublicClientApplication: class {
          async initialize() {}
          async handleRedirectPromise() {
            throw Object.assign(new Error('server_error'), { errorCode: 'server_error', errorMessage: "AADSTS50020: User account 'minji@contoso.com' from identity provider does not exist in tenant." });
          }
          getActiveAccount() {
            return null;
          }
          getAllAccounts() {
            return [];
          }
          setActiveAccount() {}
        },
      };
    });
    await page.goto(`${env.base}/login/`);
    await page.locator('#msSignIn').waitFor();
    const notice = await page.locator('#notice').innerText();
    assert.match(notice, /가입을 마치지 못했어요/);
    assert.match(notice, /회사 계정으로 가입하는 중 문제가 생겼어요\. 휴대폰이나 다른 브라우저, 또는 다른 이메일로 다시 시도해 주세요\./);
    assert.doesNotMatch(notice, /지원되지 않아요|가입할 수 없어요|개인 이메일|이 브라우저에 회사 계정/, 'the cause is not stated as fact');
    assert.equal(await page.locator('#emailNotice').isVisible(), true);
  });

  it('also recognises AADSTS50020 when it only arrives in the redirect URL', async () => {
    const { page, context } = await env.newPage();
    await liveConfig(context, { auth: AUTH });
    await context.addInitScript(() => {
      window.msal = {
        PublicClientApplication: class {
          async initialize() {}
          async handleRedirectPromise() {
            return null;
          }
          getActiveAccount() {
            return null;
          }
          getAllAccounts() {
            return [];
          }
          setActiveAccount() {}
        },
      };
    });
    await page.goto(`${env.base}/login/#error=access_denied&error_description=AADSTS50020%3A+User+account+does+not+exist+in+tenant`);
    await page.locator('#msSignIn').waitFor();
    assert.match(await page.locator('#notice').innerText(), /가입을 마치지 못했어요/);
    assert.match(await page.locator('#notice').innerText(), /다른 브라우저, 또는 다른 이메일로 다시 시도해 주세요/);
  });

  it('the Microsoft form (two entries, long hint) fits at 390/360px in both themes', async () => {
    for (const scheme of ['light', 'dark']) {
      for (const width of [390, 360]) {
        const { page, context, errors } = await env.newPage({ viewport: { width, height: 800 }, colorScheme: scheme });
        await liveConfig(context, { auth: AUTH });
        await recordingMsal(context);
        await page.goto(`${env.base}/login/`);
        await page.locator('#msSignUp').waitFor();
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 0, `${scheme} @${width}`);
        const outside = await page.evaluate(() => [...document.querySelectorAll('main .hl-card *')].filter((n) => !n.closest('svg') && n.getBoundingClientRect().right > n.closest('.hl-card').getBoundingClientRect().right + 0.5).map((n) => n.className || n.tagName));
        assert.deepEqual(outside, [], `${scheme} @${width}`);
        noErrors(errors);
      }
    }
  });

  it('after Microsoft sends the user back it continues to the remembered page', async () => {
    const { page, context } = await env.newPage();
    await liveConfig(context, { auth: AUTH });
    await stubPlayer(context);
    await context.addInitScript(() => {
      const account = { localAccountId: '3f2c9a52-6d1e-4c1b-9d57-0a6c1f6f2a11', username: 'Minji@Example.com', idTokenClaims: { email: 'Minji@Example.com' } };
      let active = null;
      window.msal = {
        PublicClientApplication: class {
          async initialize() {}
          async handleRedirectPromise() {
            active = account;
            return { account, state: 'lab/?challenge=ch-ok' };
          }
          getActiveAccount() {
            return active;
          }
          getAllAccounts() {
            return active ? [active] : [];
          }
          setActiveAccount(a) {
            active = a;
          }
        },
      };
    });
    await page.goto(`${env.base}/login/#code=abc&state=xyz`);
    await page.waitForURL('**/lab/?challenge=ch-ok');
  });
});

describe('login: layout', () => {
  for (const scheme of ['light', 'dark']) {
    for (const width of [1920, 1024, 390, 360]) {
      it(`${width}px ${scheme}: nothing leaves the page (form, error, privacy)`, async () => {
        const { page, context, errors } = await env.newPage({ viewport: { width, height: 900 }, colorScheme: scheme });
        await fastMockConfig(context);
        await page.goto(`${env.base}/login/?reason=expired`);
        await page.locator('#email').waitFor();
        await page.locator('#email').fill('not-an-email-because-it-has-no-at-sign-but-it-is-quite-long-so-it-must-stay-inside-the-field');
        await page.locator('#signInBtn').click();
        await page.locator('#formError:not([hidden])').waitFor();
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 0);
        const outside = await page.evaluate(() => [...document.querySelectorAll('main *')].filter((n) => n.getBoundingClientRect().right > document.documentElement.clientWidth + 0.5).map((n) => n.className || n.tagName));
        assert.deepEqual(outside, []);
        noErrors(errors);
      });
    }
  }

  it('leaves the stored accounts untouched while only looking at the page', async () => {
    const { page, context } = await env.newPage();
    await fastMockConfig(context);
    await page.goto(`${env.base}/login/`);
    await page.locator('#email').waitFor();
    assert.deepEqual(Object.keys((await readDb(page)).users ?? {}), []);
  });
});
