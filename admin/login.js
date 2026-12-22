import { api } from '../assets/js/shared/api-client.js';
import { classModeOn } from '../assets/js/shared/features.js';
import { icon } from '../assets/js/shared/icons.js';
import { $, html, raw, render } from '../assets/js/shared/dom.js';
import { pageLinks, siteUrl } from '../assets/js/shared/registry.js';

const MAX_TRIES = 5;
const SOFT_LOCK_SEC = 30;

/** Renders the secret-key login card. onSuccess(expiresAt) runs after a successful login. */
export function mountLogin({ root, reason = '', onSuccess }) {
  let attempts = 0;
  let lockUntil = 0;
  let lockTimer = null;

  render(
    root,
    html`<div class="adm-login">
      <section class="hl-card adm-login__card kit-pop" aria-labelledby="loginTitle">
        <div class="kit-art adm-login__art">${raw(icon('shield'))}</div>
        <div class="hl-stack hl-gap-2">
          <h1 id="loginTitle">강사 전용 공간이에요</h1>
          <p class="kit-lead">${classModeOn() ? '강사 키를 입력하면 클래스를 만들고, 수강생 진도를 실시간으로 볼 수 있어요.' : '강사 키를 입력하면 챌린지 참가자 현황을 실시간으로 볼 수 있어요.'}</p>
        </div>
        <form class="adm-login__form" id="loginForm" novalidate>
          <div class="hl-field">
            <label class="hl-label" for="adminKey">강사 키</label>
            <div class="kit-inputwrap">
              <input class="hl-input" id="adminKey" name="key" type="password" autocomplete="current-password" autocapitalize="off" spellcheck="false" placeholder="키를 입력해 주세요" aria-describedby="loginMsg" />
              <button class="kit-inputwrap__btn" id="toggleKey" type="button" aria-pressed="false" aria-controls="adminKey">보기</button>
            </div>
          </div>
          <p class="adm-login__msg ${reason ? 'is-error' : ''}" id="loginMsg" role="alert">${reason}</p>
          <button class="hl-btn hl-btn--primary hl-btn--lg hl-btn--block hl-btn--glow" id="loginSubmit" type="submit">로그인</button>
        </form>
        <div class="adm-login__foot">
          ${api.mode() === 'mock' ? html`<span class="hl-chip hl-chip--amber">데모 모드 · 키는 demo 예요</span>` : ''}
          ${classModeOn() ? html`<span>수강생이신가요? <a href="${siteUrl('join/')}">클래스 참여하러 가기</a></span>` : html`<span>참가자이신가요? <a href="${pageLinks.hub()}">챌린지 보러 가기</a></span>`}
        </div>
      </section>
    </div>`,
  );

  const form = $('#loginForm', root);
  const input = $('#adminKey', root);
  const msg = $('#loginMsg', root);
  const submit = $('#loginSubmit', root);
  const card = $('.adm-login__card', root);

  const say = (text, error = true) => {
    msg.textContent = text;
    msg.classList.toggle('is-error', error);
    input.setAttribute('aria-invalid', String(error && Boolean(text)));
  };
  const shake = () => {
    card.classList.remove('kit-shake');
    void card.offsetWidth;
    card.classList.add('kit-shake');
  };

  const renderLock = () => {
    const left = Math.ceil((lockUntil - Date.now()) / 1000);
    if (left <= 0) {
      clearInterval(lockTimer);
      lockUntil = 0;
      attempts = 0;
      submit.disabled = false;
      say('다시 시도해 볼까요?', false);
      return;
    }
    submit.disabled = true;
    say(`너무 많이 틀렸어요. ${left}초 뒤에 다시 시도할 수 있어요.`);
  };
  const lock = (seconds) => {
    lockUntil = Date.now() + seconds * 1000;
    clearInterval(lockTimer);
    lockTimer = setInterval(renderLock, 500);
    renderLock();
  };

  $('#toggleKey', root).addEventListener('click', (event) => {
    const show = input.type === 'password';
    input.type = show ? 'text' : 'password';
    event.currentTarget.textContent = show ? '숨기기' : '보기';
    event.currentTarget.setAttribute('aria-pressed', String(show));
    input.focus();
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (lockUntil > Date.now()) return;
    const key = input.value;
    if (!key.trim()) {
      say('강사 키를 입력해 주세요.');
      shake();
      input.focus();
      return;
    }
    submit.classList.add('is-loading');
    submit.disabled = true;
    say('', false);
    try {
      const res = await api.admin.login(key);
      input.value = '';
      clearInterval(lockTimer);
      onSuccess(res.expiresAt);
      return;
    } catch (error) {
      shake();
      if (error.code === 'rate_limited') {
        lock(Number(error.data?.retryAfterSec) || 60);
      } else if (error.code === 'invalid_key') {
        attempts += 1;
        if (attempts >= MAX_TRIES) lock(SOFT_LOCK_SEC);
        else {
          const left = MAX_TRIES - attempts;
          say(`${error.message}${left <= 2 ? ` ${left}번 더 틀리면 잠시 잠겨요.` : ''}`);
        }
        input.select();
      } else {
        say(error.message);
      }
    } finally {
      submit.classList.remove('is-loading');
      if (!lockUntil) submit.disabled = false;
    }
  });

  input.focus();
  return { destroy: () => clearInterval(lockTimer) };
}
