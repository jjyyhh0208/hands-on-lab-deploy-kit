// Renders the explanatory blocks of a lab (step.body[] and section.intro.blocks[]): p, ul, note, copy and the visual ones compare / cards / flow.
// Every text goes through sanitizeHtml (no emoji, no raw html). All blocks size themselves from their OWN width (container queries), so the same
// markup is a stacked card list inside the narrow guide and a side-by-side layout on the wide intro screen.
import { html, raw, sanitizeHtml } from '../js/shared/dom.js';
import { icon } from '../js/shared/icons.js';

const NOTE_ICONS = { info: 'info', tip: 'bulb', warn: 'alert' };
const rich = (text) => raw(sanitizeHtml(text));
const ico = (name) => (name ? html`<span class="pl-blk__ico" aria-hidden="true">${raw(icon(name))}</span>` : '');
const heading = (title) => html`<header class="pl-blk__head">${title ? html`<h3 class="pl-blk__title">${title}</h3>` : html`<span></span>`}<button type="button" class="pl-blk__zoom" data-act="blk-zoom" aria-label="${title ? `${title} — 크게 보기` : '크게 보기'}">${raw(icon('maximize'))}<span>크게 보기</span></button></header>`;

export function copyBlock(label, text) {
  return html`<div class="hl-copy" data-pl="copyblock">
    <div class="hl-copy__body"><div class="hl-copy__label">${label}</div><div class="hl-copy__text">${text}</div></div>
    <button class="hl-btn hl-btn--secondary hl-btn--sm pl-copybtn" type="button" data-act="copy" data-copy="${text}">${raw(icon('copy'))}<span>복사</span></button>
  </div>`;
}

function compare(b) {
  return html`<section class="pl-blk pl-compare" data-cols="${b.columns.length}">
    ${heading(b.title)}
    <div class="pl-compare__cols">
      ${b.columns.map(
        (c) => html`<article class="pl-compare__col${c.picked ? ' is-picked' : ''}">
          ${c.picked ? html`<span class="pl-compare__badge">${raw(icon('check'))}이 실습에서 사용</span>` : ''}
          <header class="pl-compare__head">
            ${ico(c.icon)}
            <div class="pl-compare__names">${c.tag ? html`<span class="pl-compare__tag">${c.tag}</span>` : ''}<h4 class="pl-compare__label">${c.label}</h4></div>
          </header>
          <ul class="pl-compare__points">${c.points.map((p) => html`<li>${rich(p)}</li>`)}</ul>
          ${c.bestFor ? html`<p class="pl-compare__best"><b>이럴 때 좋아요</b><span>${rich(c.bestFor)}</span></p>` : ''}
        </article>`,
      )}
    </div>
    ${b.note ? html`<p class="pl-compare__note">${rich(b.note)}</p>` : ''}
  </section>`;
}

function cards(b) {
  return html`<section class="pl-blk pl-cards">
    ${heading(b.title)}
    <ul class="pl-cards__grid">${b.items.map((it) => html`<li class="pl-cards__item">${ico(it.icon)}<h4 class="pl-cards__title">${it.title}</h4><p class="pl-cards__text">${rich(it.text)}</p></li>`)}</ul>
  </section>`;
}

function flow(b) {
  const last = b.items.length - 1;
  return html`<section class="pl-blk pl-flow" data-n="${b.items.length}">
    ${heading(b.title)}
    <ol class="pl-flow__list">${b.items.map(
      (it, i) => html`<li class="pl-flow__item">
        <div class="pl-flow__card">${ico(it.icon)}<h4 class="pl-flow__title">${it.title}</h4>${it.text ? html`<p class="pl-flow__text">${rich(it.text)}</p>` : ''}</div>
        ${i < last ? html`<span class="pl-flow__arrow" aria-hidden="true">${raw(icon('arrow-right'))}</span>` : ''}
      </li>`,
    )}</ol>
  </section>`;
}

export function block(b) {
  if (!b) return '';
  if (b.t === 'p') return html`<p>${rich(b.html)}</p>`;
  if (b.t === 'ul') return html`<ul class="pl-list">${b.items.map((i) => html`<li>${rich(i)}</li>`)}</ul>`;
  if (b.t === 'note') return html`<div class="hl-note hl-note--${b.tone}"><span class="hl-note__icon">${raw(icon(NOTE_ICONS[b.tone] || 'info'))}</span><div class="hl-note__body">${rich(b.html)}</div></div>`;
  if (b.t === 'copy') return copyBlock(b.label, b.text);
  if (b.t === 'compare') return compare(b);
  if (b.t === 'cards') return cards(b);
  if (b.t === 'flow') return flow(b);
  return '';
}

export const blocks = (list) => (list ?? []).map(block);
