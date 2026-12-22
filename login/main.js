import { auth, DEFAULT_RETURN, safeReturnTo, WORK_ACCOUNT_MESSAGE } from '../assets/js/shared/auth.js';
import { $, $$, html, param, raw, render } from '../assets/js/shared/dom.js';
import { icon } from '../assets/js/shared/icons.js';
import { siteUrl } from '../assets/js/shared/registry.js';
import { banner, emptyState, mountChrome } from '../portal/kit.js';
import { extraIcon } from '../challenges/icons.js';

mountChrome();

const stage = $('#stage');
const next = safeReturnTo(param('next') ?? param('returnTo')) ?? DEFAULT_RETURN;
const reason = param('reason');
const go = (target) => location.replace(siteUrl(target || next));

$$('.hl-login__ico').forEach((el, i) => (el.innerHTML = [extraIcon('mail'), icon('shield')][i] ?? ''));

const NOTICES = {
  expired: { tone: 'warn', icon: 'clock', title: '로그인이 만료됐어요', text: '다시 로그인하면 하던 곳으로 돌아가요.' },
};
const showNotice = (info) => render('#notice', info ? banner(info) : '');
// the "any email works" and email-retention notices sit inside the sign-up card, right above the sign-up button
const notices = () => html`<div class="hl-login__notes">
  <div class="kit-banner hl-login__retention" id="anyEmailNotice" role="note" aria-labelledby="anyEmailNoticeTitle">
    <span class="hl-login__retention-ico" aria-hidden="true">${raw(extraIcon('mail'))}</span>
    <div class="kit-banner__body">
      <div class="kit-banner__title" id="anyEmailNoticeTitle">개인 메일, 회사 메일 모두 사용할 수 있어요</div>
      <div class="kit-banner__text">Microsoft 계정이 아니어도 괜찮아요. 평소 쓰는 이메일 주소를 그대로 입력해 주세요.</div>
    </div>
  </div>
  <div class="kit-banner hl-login__retention" id="emailNotice" role="note" aria-labelledby="emailNoticeTitle">
    <span class="hl-login__retention-ico" aria-hidden="true">${raw(icon('shield'))}</span>
    <div class="kit-banner__body">
      <div class="kit-banner__title" id="emailNoticeTitle">행사가 끝나면 이메일은 삭제돼요</div>
      <div class="kit-banner__text">가입한 이메일은 로그인에만 쓰이고, 행사 종료 후 운영자가 삭제해요.</div>
    </div>
  </div>
</div>`;

const loading = (text = '로그인 상태를 확인하고 있어요…') =>
  render(stage, html`<div class="hl-card hl-login__state" role="status"><span class="hl-spinner" aria-hidden="true"></span><p>${text}</p></div>`);

function showNotConfigured() {
  render(
    stage,
    emptyState({
      iconName: 'lock',
      title: '로그인이 아직 준비되지 않았어요',
      text: '로그인 설정이 끝나면 여기서 이메일로 로그인할 수 있어요. 그동안 챌린지 목록은 둘러볼 수 있어요.',
      action: html`<a class="hl-btn hl-btn--secondary" href="${siteUrl('challenges/')}">챌린지 둘러보기</a>`,
    }),
  );
}

function showSignedIn(account) {
  render(
    stage,
    html`<section class="hl-card hl-login__card" aria-labelledby="signed-title">
      <h2 class="hl-card__title" id="signed-title">이미 로그인했어요</h2>
      <div class="hl-login__who">${raw(extraIcon('user'))}<strong>${account.email ?? '내 계정'}</strong></div>
      <div class="hl-login__actions">
        <a class="hl-btn hl-btn--primary hl-btn--lg hl-btn--block" id="continue" href="${siteUrl(next)}">계속하기</a>
        <button class="hl-btn hl-btn--ghost hl-btn--block" type="button" id="switch">다른 계정으로 로그인</button>
      </div>
    </section>`,
  );
  $('#switch').addEventListener('click', async () => {
    await auth.signOut({ local: true }).catch(() => {});
    showForm();
  });
}

function showError(message) {
  const holder = $('#formError');
  if (!holder) return;
  holder.textContent = message;
  holder.hidden = !message;
  $('#email')?.setAttribute('aria-invalid', message ? 'true' : 'false');
}

function showForm() {
  const mock = auth.mode() === 'mock';
  $('#demoNote').hidden = !mock;
  if (mock) {
    render(
      stage,
      html`<form class="hl-card hl-login__card" id="mockForm" aria-labelledby="mock-title" novalidate>
        <h2 class="hl-card__title hl-login__title" id="mock-title">이메일로 가입하고 시작해요</h2>
        <p class="hl-login__guide"><strong>처음 오셨다면 먼저 가입해 주세요.</strong> 비밀번호나 확인 코드 없이 이메일만 입력하면 돼요.</p>
        ${notices()}
        <div class="hl-field">
          <label class="hl-label" for="email">이메일</label>
          <input class="hl-input" id="email" name="email" type="email" inputmode="email" autocomplete="email" autocapitalize="none" spellcheck="false" placeholder="you@gmail.com" aria-describedby="formError" required data-autofocus />
          <p class="hl-hint hl-hint--error" id="formError" role="alert" hidden></p>
        </div>
        <button class="hl-btn hl-btn--primary hl-btn--lg hl-btn--block" type="button" id="signUpBtn">${raw(extraIcon('mail'))}이메일로 가입하기</button>
        <div class="hl-login__or" role="separator"><span>이미 가입된 계정이 있으시면 로그인으로 진행해 주세요</span></div>
        <button class="hl-btn hl-btn--secondary hl-btn--block" type="submit" id="signInBtn">이메일로 로그인</button>
      </form>`,
    );
    $('#email').focus();
    const submit = async (signUp) => {
      showError('');
      const button = $(signUp ? '#signUpBtn' : '#signInBtn');
      button.classList.add('is-loading');
      try {
        const result = await auth.signIn({ email: $('#email').value, returnTo: next, signUp });
        go(result.returnTo ?? next);
      } catch (error) {
        button.classList.remove('is-loading');
        showError(error?.code === 'invalid_email' ? error.message : '로그인하지 못했어요. 잠시 후 다시 시도해 주세요.');
        $('#email').focus();
      }
    };
    $('#mockForm').addEventListener('submit', (event) => {
      event.preventDefault();
      submit(false);
    });
    $('#signUpBtn').addEventListener('click', () => submit(true));
    return;
  }

  render(
    stage,
    html`<section class="hl-card hl-login__card" aria-labelledby="entra-title">
      <h2 class="hl-card__title hl-login__title" id="entra-title">이메일로 가입하고 시작해요</h2>
      <p class="hl-login__guide"><strong>처음 오셨다면 먼저 가입해 주세요.</strong> 다음 화면(Microsoft)에서 이메일을 입력하고, 메일로 받은 일회용 코드만 입력하면 돼요. 비밀번호는 필요 없어요.</p>
      ${notices()}
      <p class="hl-hint hl-hint--error" id="formError" role="alert" hidden></p>
      <button class="hl-btn hl-btn--primary hl-btn--lg hl-btn--block" type="button" id="msSignUp">${raw(extraIcon('mail'))}이메일로 가입하기</button>
      <div class="hl-login__or" role="separator"><span>이미 가입된 계정이 있으시면 로그인으로 진행해 주세요</span></div>
      <button class="hl-btn hl-btn--secondary hl-btn--block" type="button" id="msSignIn">이메일로 로그인</button>
      <p class="hl-hint">혹시 가입한 적이 없는데 '로그인'을 누르면 Microsoft 가 계정을 찾을 수 없다고 안내해요. 그때는 위의 '이메일로 가입하기'를 눌러 주세요.</p>
    </section>`,
  );
  for (const [id, signUp] of [['#msSignIn', false], ['#msSignUp', true]]) {
    $(id).addEventListener('click', async (event) => {
      const button = event.currentTarget;
      showError('');
      $$('#msSignIn, #msSignUp').forEach((b) => (b.disabled = true));
      button.classList.add('is-loading');
      try {
        await auth.signIn({ returnTo: next, signUp }); // navigates to Microsoft; only returns on failure
      } catch (error) {
        button.classList.remove('is-loading');
        $$('#msSignIn, #msSignUp').forEach((b) => (b.disabled = false));
        showError(error?.message || '로그인하지 못했어요. 잠시 후 다시 시도해 주세요.');
      }
    });
  }
}

async function run() {
  loading();
  const init = await auth.init();
  stage.setAttribute('aria-busy', 'false');
  showNotice(NOTICES[reason]);

  if (init.error?.code === 'work_account') showNotice({ tone: 'warn', icon: 'alert', title: '가입을 마치지 못했어요', text: WORK_ACCOUNT_MESSAGE });
  else if (init.error) showNotice({ tone: 'warn', icon: 'alert', title: init.error.message });
  if (init.state === 'unconfigured' && auth.status().state === 'unconfigured') return showNotConfigured();

  // after Microsoft sends the user back: go where they were heading
  if (init.returnTo && auth.getAccount()) return go(init.returnTo);

  const forced = reason === 'expired';
  if (forced) await auth.signOut({ local: true }).catch(() => {});

  const account = auth.getAccount();
  if (account && !forced && !init.error) return go(next);
  if (account && !forced) return showSignedIn(account);
  showForm();
}

run();
