/*
 * Header chips of a GAME challenge (lab/main.js, the top bar of lab/?challenge=<game id>): what the learner reads next to the brand and the theme toggle.
 * That strip is narrow on a phone (the theme toggle alone takes 136 px), so the chips come in steps and lab/main.js takes the first step that fits —
 * nothing is ever cut off with an ellipsis, and the full words stay in the page for screen readers (.hl-sr-only) and in title="".
 *   step 0  full words      "만점 150점" · "최대 150점 · 최고 90점" · "내 포인트 1350점"
 *   step 1  short status    "만점" · "최고 90점"                       (points as before)
 *   step 2  short points    "◇ 1350점"                                 (status as in step 1)
 *   step 3  points only     "◇ 1350점"                                 (the status is also in the bar above the game; screen readers still get it)
 * Pure (no DOM access): tests/player/game-header.test.mjs. The player page measures with fitGameHeader().
 */
import { html, raw } from '../js/shared/dom.js';
import { icon } from '../js/shared/icons.js';

export const HEADER_STEPS = 4;

/** `status` = what game-session.js reports (statusOf): { completed, points, bestPoints, totalPoints }. Returns an html fragment. */
export function gameHeaderChips(status, step = 0) {
  const { completed, points, bestPoints = 0, totalPoints } = status;
  const best = bestPoints > 0;
  const fullState = completed ? `만점 ${points}점` : `최대 ${points}점${best ? ` · 최고 ${bestPoints}점` : ''}`;
  let state = '';
  if (step === 3) {
    state = html`<span class="hl-sr-only">${fullState}</span>`; // not shown any more (the bar above the game says it), but still read out
  } else if (completed) {
    state =
      step === 0
        ? html`<span class="hl-chip hl-chip--green pl-chip--state" title="최고 점수 달성"><span class="pl-chip__text">${fullState}</span></span>`
        : html`<span class="hl-chip hl-chip--green pl-chip--state" title="최고 점수 달성"><span class="hl-sr-only">${fullState}</span><span class="pl-chip__text" aria-hidden="true">만점</span></span>`;
  } else {
    const short = best ? `최고 ${bestPoints}점` : fullState;
    state =
      step === 0 || short === fullState
        ? html`<span class="hl-chip hl-chip--outline pl-chip--reward pl-chip--state" title="최고 점수가 내 포인트가 돼요"><span class="pl-chip__text">${fullState}</span></span>`
        : html`<span class="hl-chip hl-chip--outline pl-chip--reward pl-chip--state" title="최고 점수가 내 포인트가 돼요"><span class="hl-sr-only">${fullState}</span><span class="pl-chip__text" aria-hidden="true">${short}</span></span>`;
  }
  const mine =
    step < 2
      ? html`<span class="hl-chip hl-chip--violet" title="내 포인트 ${totalPoints}점"><span class="pl-chip__text">내 포인트 <span class="hl-nums" data-pl="my-points">${totalPoints}</span>점</span></span>`
      : html`<span class="hl-chip hl-chip--violet" title="내 포인트 ${totalPoints}점"><span class="hl-sr-only">내 포인트 <span data-pl="my-points">${totalPoints}</span>점</span><span class="pl-chip__text pl-chip__text--mini" aria-hidden="true">${raw(icon('sparkle'))}<span class="hl-nums">${totalPoints}</span>점</span></span>`;
  return html`${state}${mine}`;
}

/** True when any chip of the header has text that does not fit (an ellipsis would show). */
export const headerClipped = (host) => [...host.querySelectorAll('.pl-chip__text')].some((text) => text.scrollWidth > text.clientWidth + 1);

/**
 * Renders the first step of `gameHeaderChips` that fits into `host` (the #topTitle element) through `paint(step)`, which must put that step's chips
 * into the page. Returns the step used. The last step stays when even it does not fit (the ellipsis is the last resort — never seen above 300 px).
 */
export function fitGameHeader(host, paint) {
  let step = 0;
  for (; step < HEADER_STEPS; step++) {
    paint(step);
    if (!headerClipped(host)) return step;
  }
  return HEADER_STEPS - 1;
}
