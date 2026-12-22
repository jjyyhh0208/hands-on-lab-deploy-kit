import { html, raw } from '../js/shared/dom.js';
import { icon } from '../js/shared/icons.js';

/*
 * Raise-hand ("도움 요청") pieces shared by the guide, the waiting screens and the collapsed-guide tool.
 * View model: { raised, busy, notice: null | { kind: 'resolved' | 'rate' | 'error', text } } — see Player._helpModel().
 * The state itself always comes from the server answer (no optimistic display); these functions only draw it.
 */

export const HELP_TEXT = {
  idle: '도움 요청',
  raised: '요청 취소',
  sending: '보내는 중…',
  cancelling: '취소하는 중…',
  raisedStatus: '강사에게 알렸어요. 곧 도와드릴게요',
  resolvedStatus: '강사가 확인했어요. 아직 막히면 다시 눌러 주세요',
  errorStatus: '도움 요청을 보내지 못했어요. 잠시 후 다시 눌러 주세요',
  tip: '막히면 눌러 주세요. 강사 화면에 바로 표시돼요',
  tipRaised: '강사에게 알렸어요. 누르면 요청을 취소해요',
};

export const helpLabel = (vm) => (vm.busy ? (vm.raised ? HELP_TEXT.cancelling : HELP_TEXT.sending) : vm.raised ? HELP_TEXT.raised : HELP_TEXT.idle);

/** One button; `cls` picks the look (guide row, big screen button). */
export function helpButton(vm, cls = 'hl-btn hl-btn--secondary hl-btn--sm') {
  const off = vm.busy || vm.locked;
  return html`<button type="button" class="${cls} pl-helpbtn${vm.raised ? ' is-raised' : ''}" data-act="help" aria-pressed="${String(vm.raised)}" ${off ? raw(`disabled${vm.busy ? ' aria-busy="true"' : ''}`) : ''}
    title="${vm.raised ? HELP_TEXT.tipRaised : HELP_TEXT.tip}">${raw(icon('hand'))}<span>${helpLabel(vm)}</span></button>`;
}

/** One line of state under/next to the button: raised, resolved by the instructor, rate limit or error. Empty when there is nothing to say. */
export function helpStatus(vm) {
  let tone;
  let ico;
  let text;
  if (vm.notice?.kind === 'rate' || vm.notice?.kind === 'error') {
    tone = 'warn';
    ico = vm.notice.kind === 'rate' ? 'clock' : 'alert';
    text = vm.notice.text || HELP_TEXT.errorStatus;
  } else if (vm.raised) {
    tone = 'raised';
    ico = 'hand';
    text = HELP_TEXT.raisedStatus;
  } else if (vm.notice?.kind === 'resolved') {
    tone = 'ok';
    ico = 'check-circle';
    text = HELP_TEXT.resolvedStatus;
  } else {
    return '';
  }
  return html`<p class="pl-helpstatus pl-helpstatus--${tone}">${raw(icon(ico))}<span>${text}</span></p>`;
}

/** The block on the waiting / intro screens (status line + a normal-size button). */
export function helpBlock(vm) {
  if (!vm) return '';
  return html`<div class="pl-helpblock" data-pl="help-block">${helpStatus(vm)}${helpButton(vm, 'hl-btn hl-btn--secondary')}</div>`;
}
