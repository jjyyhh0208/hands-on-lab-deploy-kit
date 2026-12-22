// "Popup right after an action" (action.popup): a modal notification card over the captured screen. Client only — it never touches progress,
// misses, hints or the server. Dismiss with the button, Enter, Esc or a click on the backdrop; Tab stays inside; the caller restores focus.
import { html, raw, sanitizeHtml } from '../js/shared/dom.js';
import { icon } from '../js/shared/icons.js';
import { blocks } from './blocks.js';

let seq = 0;
const FOCUSABLE = 'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** Opens the popup and returns { el, close }. onClose runs exactly once, after the element is gone. */
export function openPopup(popup, { onClose } = {}) {
  const id = `pl-popup-${++seq}`;
  const overlay = document.createElement('div');
  overlay.className = 'pl-popup';
  overlay.dataset.pl = 'popup';
  overlay.innerHTML = String(html`<div class="pl-popup__panel" role="dialog" aria-modal="true" aria-labelledby="${`${id}-t`}" ${popup.lead ? raw(`aria-describedby="${id}-l"`) : ''}>
    <div class="pl-popup__grab" aria-hidden="true"></div>
    <header class="pl-popup__head">
      <span class="hl-chip hl-chip--blue pl-popup__chip">${raw(icon('info'))}설명</span>
      <h2 class="pl-popup__title" id="${`${id}-t`}">${popup.title}</h2>
      ${popup.lead ? html`<p class="pl-popup__lead" id="${`${id}-l`}">${raw(sanitizeHtml(popup.lead))}</p>` : ''}
    </header>
    <div class="pl-popup__body" tabindex="0" role="region" aria-label="설명 내용">${blocks(popup.blocks)}</div>
    <footer class="pl-popup__foot"><button type="button" class="hl-btn hl-btn--primary hl-btn--lg hl-btn--glow" data-popup="ok">${popup.confirmLabel || '알겠어요'}</button></footer>
  </div>`);

  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    document.removeEventListener('keydown', onKey, true);
    document.documentElement.classList.remove('pl-popup-open');
    overlay.remove();
    onClose?.();
  };
  const onKey = (event) => {
    if (event.key === 'Escape' || (event.key === 'Enter' && !event.target.closest?.('button'))) {
      event.preventDefault();
      event.stopPropagation();
      close();
    } else if (event.key === 'Tab') {
      const items = [...overlay.querySelectorAll(FOCUSABLE)].filter((n) => n.offsetParent !== null);
      if (!items.length) return;
      const first = items[0];
      const last = items.at(-1);
      if (!overlay.contains(document.activeElement)) {
        event.preventDefault();
        first.focus();
      } else if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }
  };
  overlay.addEventListener('click', (event) => {
    if (event.target === overlay || event.target.closest('[data-popup="ok"]')) close();
  });
  document.addEventListener('keydown', onKey, true);
  document.documentElement.classList.add('pl-popup-open');
  document.body.append(overlay);
  overlay.querySelector('[data-popup="ok"]').focus({ preventScroll: true });
  return { el: overlay, close };
}
