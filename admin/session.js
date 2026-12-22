import { tokenExpiry } from '../assets/js/shared/token-store.js';
import { toast } from '../assets/js/shared/ui.js';

export const readExpiry = () => tokenExpiry('admin');

export function formatRemaining(ms) {
  const totalMin = Math.max(0, Math.floor(ms / 60000));
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  return h ? `로그인 ${h}시간 ${m}분 남음` : totalMin ? `로그인 ${m}분 남음` : '로그인 1분 미만 남음';
}

export function toneFor(ms) {
  if (ms <= 5 * 60000) return 'danger';
  if (ms <= 30 * 60000) return 'warn';
  return '';
}

/** Keeps the topbar session chip current and fires onExpire when the 8h session ends. */
export function startSessionClock({ chip, textEl, expiresAt, onExpire }) {
  const end = Date.parse(expiresAt);
  if (!Number.isFinite(end)) {
    chip.hidden = true;
    return () => {};
  }
  let warned = false;
  let timer = null;
  const tick = () => {
    clearTimeout(timer);
    const left = end - Date.now();
    if (left <= 0) {
      stop();
      onExpire();
      return;
    }
    textEl.textContent = formatRemaining(left);
    const tone = toneFor(left);
    if (tone) chip.dataset.tone = tone;
    else delete chip.dataset.tone;
    if (!warned && left <= 10 * 60000) {
      warned = true;
      toast('10분 뒤 로그인이 만료돼요. 만료되면 다시 로그인해 주세요.', { tone: 'warn', duration: 5000 });
    }
    timer = setTimeout(tick, Math.min(15000, left + 50));
  };
  const onVisible = () => !document.hidden && tick();
  document.addEventListener('visibilitychange', onVisible);
  const stop = () => {
    clearTimeout(timer);
    document.removeEventListener('visibilitychange', onVisible);
  };
  chip.hidden = false;
  tick();
  return stop;
}
