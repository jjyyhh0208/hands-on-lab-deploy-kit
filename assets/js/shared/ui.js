import { icon } from './icons.js';
import { escapeHtml, SafeHtml } from './dom.js';

const TOAST_ICONS = { success: 'check-circle', error: 'alert', warn: 'alert', info: 'info' };

function toastRegion() {
  let region = document.querySelector('.hl-toast-region');
  if (!region) {
    region = document.createElement('div');
    region.className = 'hl-toast-region';
    region.setAttribute('role', 'status');
    region.setAttribute('aria-live', 'polite');
    document.body.append(region);
  }
  return region;
}

export function toast(message, { tone = 'info', duration = 2800 } = {}) {
  const node = document.createElement('div');
  node.className = `hl-toast hl-toast--${tone}`;
  node.innerHTML = `${icon(TOAST_ICONS[tone] || 'info')}<span>${escapeHtml(message)}</span>`;
  toastRegion().append(node);
  const close = () => {
    node.classList.add('is-leaving');
    node.addEventListener('animationend', () => node.remove(), { once: true });
    setTimeout(() => node.remove(), 400);
  };
  const timer = setTimeout(close, duration);
  node.addEventListener('click', () => {
    clearTimeout(timer);
    close();
  });
  return close;
}

/**
 * Opens a modal (or bottom sheet) and resolves with the chosen action value (null when dismissed).
 * actions: [{ label, value, variant: 'primary'|'secondary'|'ghost'|'danger' }]
 */
export function openModal({ title, body = '', actions = [], sheet = false, dismissible = true, className = '' } = {}) {
  return new Promise((resolve) => {
    const previous = document.activeElement;
    const overlay = document.createElement('div');
    overlay.className = `hl-modal${sheet ? ' hl-modal--sheet' : ''}`;
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    const bodyHtml = body instanceof SafeHtml ? body.value : escapeHtml(body);
    const overlayClass = `hl-modal__panel${className ? ` ${className}` : ''}`;
    overlay.innerHTML = `
      <div class="${overlayClass}">
        ${sheet ? '<div class="hl-modal__grabber"></div>' : ''}
        <h3 class="hl-modal__title">${escapeHtml(title)}</h3>
        <div class="hl-modal__body">${bodyHtml}</div>
        <div class="hl-modal__actions">${actions
          .map(
            (a, i) =>
              `<button type="button" class="hl-btn hl-btn--${a.variant || 'secondary'}" data-i="${i}">${escapeHtml(a.label)}</button>`,
          )
          .join('')}</div>
      </div>`;
    const finish = (value) => {
      document.removeEventListener('keydown', onKey);
      overlay.remove();
      previous?.focus?.();
      resolve(value);
    };
    const onKey = (event) => {
      if (event.key === 'Escape' && dismissible) finish(null);
    };
    overlay.addEventListener('click', (event) => {
      const btn = event.target.closest('[data-i]');
      if (btn) finish(actions[Number(btn.dataset.i)].value ?? null);
      else if (event.target === overlay && dismissible) finish(null);
    });
    document.addEventListener('keydown', onKey);
    document.body.append(overlay);
    (overlay.querySelector('.hl-btn--primary, .hl-btn--danger') || overlay.querySelector('button'))?.focus();
  });
}

export async function confirmDialog({ title, body = '', confirmLabel = '확인', cancelLabel = '취소', danger = false, sheet = false } = {}) {
  const result = await openModal({
    title,
    body,
    sheet,
    actions: [
      { label: cancelLabel, value: false, variant: 'secondary' },
      { label: confirmLabel, value: true, variant: danger ? 'danger' : 'primary' },
    ],
  });
  return result === true;
}

export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const area = document.createElement('textarea');
    area.value = text;
    area.style.cssText = 'position:fixed;opacity:0;pointer-events:none';
    document.body.append(area);
    area.select();
    let ok = false;
    try {
      ok = document.execCommand('copy');
    } catch {}
    area.remove();
    return ok;
  }
}
