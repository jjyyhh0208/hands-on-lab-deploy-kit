import { brandMark, icon } from '../assets/js/shared/icons.js';
import { mountThemeToggle } from '../assets/js/shared/theme.js';
import { $, escapeHtml, html, raw } from '../assets/js/shared/dom.js';
import { classLabs, loadIndex } from '../assets/js/shared/registry.js';

export function mountChrome() {
  const mark = $('#brandMark');
  if (mark) mark.innerHTML = brandMark();
  mountThemeToggle('#themeToggle');
}

const LAB_STATUS = {
  published: { label: '바로 시작', tone: 'green' },
  draft: { label: '준비 중', tone: 'amber' },
  example: { label: '예시', tone: 'violet' },
};
export const labStatus = (lab) => LAB_STATUS[lab?.status] ?? LAB_STATUS.published;
export const labChip = (lab) => html`<span class="hl-chip hl-chip--${labStatus(lab).tone}">${labStatus(lab).label}</span>`;

/** Lab id → index entry for class screens (join, admin). Challenges are excluded unless includeChallenges is set. */
export async function loadLabMap({ includeChallenges = false } = {}) {
  try {
    const { labs } = await loadIndex();
    return new Map((includeChallenges ? labs : classLabs(labs)).map((lab) => [lab.id, lab]));
  } catch {
    return new Map();
  }
}

export const initialOf = (name) => [...String(name ?? '').trim()][0]?.toUpperCase() ?? '?';

export function toneOf(name) {
  let hash = 0;
  for (const ch of String(name ?? '')) hash = (hash * 31 + ch.codePointAt(0)) >>> 0;
  return hash % 6;
}

export function sectionPills(lab, max = 4) {
  const sections = lab.sections ?? [];
  return html`${sections.slice(0, max).map(
    (s, i) => html`<span class="kit-sec"><span class="kit-sec__no">${i + 1}</span><span class="kit-sec__t">${s.title}</span><span class="kit-sec__m">${s.estMinutes}분</span></span>`,
  )}${sections.length > max ? html`<span class="hl-chip hl-chip--outline">+${sections.length - max}</span>` : ''}`;
}

export const banner = ({ tone = '', icon: name = 'info', title, text = '', action = '' }) =>
  html`<div class="kit-banner ${tone ? `kit-banner--${tone}` : ''}" role="${tone === 'error' ? 'alert' : 'status'}">
    ${raw(icon(name))}
    <div class="kit-banner__body">
      <div class="kit-banner__title">${title}</div>
      ${text ? html`<div class="kit-banner__text">${text}</div>` : ''}
    </div>
    ${action}
  </div>`;

export const emptyState = ({ iconName = 'sparkle', title, text = '', action = '' }) =>
  html`<div class="hl-empty">
    <div class="kit-art">${raw(icon(iconName))}</div>
    <div class="hl-empty__title">${title}</div>
    ${text ? html`<p class="hl-empty__desc">${text}</p>` : ''}
    ${action}
  </div>`;

let modalSeq = 0;

/**
 * Form dialog. `fields` is SafeHtml. onSubmit(FormData, form) may throw — its message is shown in the dialog.
 * Resolves with onSubmit's return value (or true), or null when dismissed.
 */
export function openFormModal({ title, description = '', fields, submitLabel = '확인', cancelLabel = '취소', danger = false, onSubmit }) {
  return new Promise((resolve) => {
    const previous = document.activeElement;
    const id = `kit-modal-${++modalSeq}`;
    const overlay = document.createElement('div');
    overlay.className = 'hl-modal kit-modal';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-labelledby', `${id}-title`);
    overlay.innerHTML = `
      <form class="hl-modal__panel" novalidate>
        <h3 class="hl-modal__title" id="${id}-title">${escapeHtml(title)}</h3>
        ${description ? `<p class="kit-modal__desc">${escapeHtml(description)}</p>` : ''}
        <div class="kit-modal__form">${fields.toString()}
          <div class="kit-modal__error" role="alert"></div>
        </div>
        <div class="hl-modal__actions">
          <button type="button" class="hl-btn hl-btn--secondary" data-close>${escapeHtml(cancelLabel)}</button>
          <button type="submit" class="hl-btn hl-btn--${danger ? 'danger' : 'primary'}">${escapeHtml(submitLabel)}</button>
        </div>
      </form>`;
    const form = overlay.querySelector('form');
    const errorEl = overlay.querySelector('.kit-modal__error');
    const submit = overlay.querySelector('[type="submit"]');
    let busy = false;

    const finish = (value) => {
      document.removeEventListener('keydown', onKey, true);
      overlay.remove();
      previous?.focus?.();
      resolve(value);
    };
    const onKey = (event) => {
      if (event.key === 'Escape' && !busy) {
        event.stopPropagation();
        finish(null);
      } else if (event.key === 'Tab') {
        const items = [...overlay.querySelectorAll('button, input, select, textarea, [tabindex]:not([tabindex="-1"])')].filter((n) => !n.disabled && n.offsetParent !== null);
        if (!items.length) return;
        const first = items[0];
        const last = items[items.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
    };
    overlay.addEventListener('mousedown', (event) => {
      if (event.target === overlay && !busy) finish(null);
    });
    overlay.querySelector('[data-close]').addEventListener('click', () => !busy && finish(null));
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (busy) return;
      busy = true;
      submit.classList.add('is-loading');
      errorEl.classList.remove('is-on');
      try {
        finish((await onSubmit(new FormData(form), form)) ?? true);
      } catch (error) {
        errorEl.textContent = error?.message || '잠시 후 다시 시도해 주세요.';
        errorEl.classList.add('is-on');
        busy = false;
        submit.classList.remove('is-loading');
      }
    });

    document.addEventListener('keydown', onKey, true);
    document.body.append(overlay);
    const target = overlay.querySelector('[data-autofocus]') || overlay.querySelector('input, select, textarea') || submit;
    target.focus();
    if (target.matches?.('input[type="text"]')) target.select();
  });
}
