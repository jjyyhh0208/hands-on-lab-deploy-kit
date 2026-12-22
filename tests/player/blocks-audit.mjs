/*
 * Layout audit of the block runner (run INSIDE the game's iframe): reports what a player would see as broken — text or buttons cut off or outside the screen,
 * overlapping pieces, signs that do not sit above their block or hide the question, cards that cover the character, buttons covered by something else,
 * targets that are too small. Used by tests/player/blocks-device.e2e.mjs for every PC size / theme / screen. Returns readable problems; [] = the screen is fine.
 */
export function auditBlocksLayout() {
  const issues = [];
  const vw = document.documentElement.clientWidth;
  const vh = window.innerHeight;
  const TOL = 1.5;
  const rectOf = (el) => el.getBoundingClientRect();
  const label = (el) => (el.id ? `#${el.id}` : `${el.tagName.toLowerCase()}${el.classList.length ? `.${[...el.classList].join('.')}` : ''}`) + (el.textContent.trim() ? `("${el.textContent.trim().replace(/\s+/g, ' ').slice(0, 24)}")` : '');
  const shown = (el) => {
    for (let n = el; n && n !== document.documentElement; n = n.parentElement) {
      const cs = getComputedStyle(n);
      if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) < 0.05) return false;
    }
    const r = rectOf(el);
    return r.width > 0 && r.height > 0;
  };
  const scrollerOf = (el) => {
    for (let n = el.parentElement; n && n !== document.documentElement; n = n.parentElement) {
      const cs = getComputedStyle(n);
      if (/(auto|scroll)/.test(cs.overflowY) && n.scrollHeight > n.clientHeight + 1) return n;
    }
    return null;
  };
  const q = (selector) => [...document.querySelectorAll(selector)];
  const cardOpen = Boolean(document.querySelector('.overlay.visible, .hl-fatal.visible'));
  const state = window.HL_GAME.state;
  const view = state.view;
  const cp = view.cssPerPx;

  if (document.documentElement.scrollWidth > vw + 1) issues.push(`the game is wider than the screen (${document.documentElement.scrollWidth} > ${vw})`);
  const canvas = document.getElementById('px');
  if (!canvas || canvas.width < 100 || canvas.height < 100) issues.push('the pixel picture is missing');
  else {
    const box = rectOf(canvas);
    if (box.width < vw - 2 || box.height < vh - 2) issues.push(`the pixel picture does not cover the game (${Math.round(box.width)}x${Math.round(box.height)} of ${vw}x${vh})`);
    // a whole number of device pixels per game pixel: the picture is crisp
    const dpr = view.dpr;
    if (!Number.isInteger(view.u) || view.u < 2 || Math.abs((canvas.width * view.u) / dpr - box.width) > 0.5) issues.push(`the pixel scale is not a whole number (u ${view.u}, ${canvas.width} px → ${Math.round(box.width)})`);
  }

  const roots = [...q('#hud, #quiz-card.is-in, #note:not([hidden]), .overlay.visible .modal, .hl-fatal.visible .hl-fatal__card, #loader-overlay:not(.is-done)'), ...(cardOpen ? [] : q('#signs.is-in .sign'))].filter(shown);
  const scope = new Set();
  for (const root of roots) {
    scope.add(root);
    for (const el of root.querySelectorAll('*')) if (!(el instanceof SVGElement && el.closest('svg') !== el) && shown(el)) scope.add(el);
  }

  for (const el of scope) {
    const r = rectOf(el);
    const cs = getComputedStyle(el);
    const scroller = scrollerOf(el);
    if (r.left < -TOL || r.right > vw + TOL) issues.push(`${label(el)} sticks out sideways (${Math.round(r.left)}..${Math.round(r.right)} of ${vw})`);
    if (!scroller && (r.top < -TOL || r.bottom > vh + TOL)) issues.push(`${label(el)} sticks out vertically (${Math.round(r.top)}..${Math.round(r.bottom)} of ${vh})`);
    for (let n = el.parentElement; n && n !== document.body; n = n.parentElement) {
      const pcs = getComputedStyle(n);
      const hidesX = /(hidden|clip)/.test(pcs.overflowX);
      const hidesY = /(hidden|clip)/.test(pcs.overflowY);
      if (!hidesX && !hidesY) continue;
      const p = rectOf(n);
      if (n.id === 'app') continue; // the stage itself clips the picture; what matters is that things are inside the screen (checked above)
      if (hidesX && (r.left < p.left - TOL || r.right > p.right + TOL) && cs.position !== 'fixed') issues.push(`${label(el)} is cut off by ${label(n)} sideways`);
      if (hidesY && (r.top < p.top - TOL || r.bottom > p.bottom + TOL) && cs.position !== 'fixed' && !(scroller && n.contains(scroller))) issues.push(`${label(el)} is cut off by ${label(n)} vertically`);
    }
    if (/(hidden|clip)/.test(cs.overflowX) && el.scrollWidth > el.clientWidth + 1 && el.children.length === 0) issues.push(`${label(el)} text is cut (${el.scrollWidth} > ${el.clientWidth})`);
    if (/(hidden|clip)/.test(cs.overflowY) && el.scrollHeight > el.clientHeight + 1 && el.children.length === 0 && el.textContent.trim()) issues.push(`${label(el)} text is cut vertically (${el.scrollHeight} > ${el.clientHeight})`);
    const parent = el.parentElement;
    if (parent && scope.has(parent) && cs.position !== 'absolute' && cs.position !== 'fixed' && !el.closest('svg') && !el.classList.contains('sign__tag')) {
      const p = rectOf(parent);
      if (r.left < p.left - 2 || r.right > p.right + 2) issues.push(`${label(el)} spills out of ${label(parent)} sideways`);
    }
  }

  // signs: each one stands right above its own block, whole, not cut, not on top of the question or of another sign
  const blockTop = (view.gy - 56 - 20) * cp; // the top of a block at rest (css px): LIFT 56 + BLOCK 20 in game pixels
  const signs = q('#signs.is-in .sign').filter((el) => !cardOpen && shown(el));
  for (const sign of signs) {
    const r = rectOf(sign);
    const pos = Number(sign.dataset.pos);
    const block = state.blocks[pos];
    if (block) {
      const centre = block.x * cp;
      if (Math.abs((r.left + r.right) / 2 - centre) > 3) issues.push(`${label(sign)} is not centred above its block (${Math.round((r.left + r.right) / 2)} vs ${Math.round(centre)})`);
    }
    if (r.bottom > blockTop + 2) issues.push(`${label(sign)} reaches into its block (${Math.round(r.bottom)} > ${Math.round(blockTop)})`);
    if (r.width < 110) issues.push(`${label(sign)} is narrow (${Math.round(r.width)}px)`);
    const text = sign.querySelector('.sign__text');
    if (text && text.scrollWidth > sign.clientWidth + 1) issues.push(`${label(sign)}: the text is wider than the sign`);
  }
  const quizCard = document.getElementById('quiz-card');
  const quizShown = quizCard && shown(quizCard) && quizCard.classList.contains('is-in');
  for (const sign of signs) {
    if (quizShown) {
      const a = rectOf(sign);
      const b = rectOf(quizCard);
      const w = Math.min(a.right, b.right) - Math.max(a.left, b.left);
      const h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
      if (w > 2 && h > 2) issues.push(`${label(sign)} is covered by the question card (${Math.round(w)}x${Math.round(h)})`);
    }
  }
  const quizText = document.getElementById('quiz-text');
  if (quizText && shown(quizText) && quizCard.classList.contains('is-in') && quizText.scrollHeight > quizText.clientHeight + 1) issues.push('the question text is cut');

  // what the mouse has to hit must really be on top at its centre
  for (const el of scope) {
    if (!(el.matches('button') && !el.disabled)) continue;
    if (cardOpen && el.closest('#hud')) continue;
    const r = rectOf(el);
    const x = r.left + r.width / 2;
    const y = r.top + r.height / 2;
    if (x < 0 || y < 0 || x > vw || y > vh) {
      if (!scrollerOf(el)) issues.push(`${label(el)} has its centre outside the screen`);
      continue;
    }
    const top = document.elementFromPoint(x, y);
    if (top && top !== el && !el.contains(top)) {
      const scroller = scrollerOf(el);
      const inView = scroller && rectOf(scroller);
      const below = scroller && (y < inView.top || y > inView.bottom || x < inView.left || x > inView.right);
      if (!below && !(scroller && scroller.contains(top))) issues.push(`${label(el)} is covered by ${label(top)}`);
    }
    if (el.matches('.btn-primary') && r.height < 44) issues.push(`${label(el)} is a small target (${Math.round(r.height)}px high)`);
    if (el.matches('.icon-btn') && (r.width < 30 || r.height < 30)) issues.push(`${label(el)} is a small target (${Math.round(r.width)}x${Math.round(r.height)})`);
  }

  const overlaps = (list, what) => {
    const items = list.filter((el) => scope.has(el));
    for (let i = 0; i < items.length; i++) {
      for (let j = i + 1; j < items.length; j++) {
        const a = rectOf(items[i]);
        const b = rectOf(items[j]);
        if (items[i].contains(items[j]) || items[j].contains(items[i])) continue;
        const w = Math.min(a.right, b.right) - Math.max(a.left, b.left);
        const h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
        if (w > 2 && h > 2) issues.push(`${what}: ${label(items[i])} overlaps ${label(items[j])} (${Math.round(w)}x${Math.round(h)})`);
      }
    }
  };
  overlaps(q('#hud .stat, #hud .icon-btn'), 'HUD');
  overlaps([...q('#hud .stat, #hud .icon-btn'), ...q('#quiz-card.is-in')], 'HUD / question');
  overlaps(q('#signs.is-in .sign'), 'signs');
  overlaps(q('.overlay.visible .btn-row button'), 'buttons');
  overlaps(q('.hl-fatal.visible .hl-fatal__card *'), 'fatal card');

  for (const modal of q('.overlay.visible .modal')) {
    if (!shown(modal)) continue;
    const m = rectOf(modal);
    const scrolls = modal.scrollHeight > modal.clientHeight + 1;
    if (m.left < -TOL || m.right > vw + TOL || m.top < -TOL || m.bottom > vh + TOL) issues.push(`${label(modal)} is bigger than the screen (${Math.round(m.left)},${Math.round(m.top)} ${Math.round(m.right)}x${Math.round(m.bottom)} of ${vw}x${vh})`);
    // a card that has to scroll hides its button: on a PC screen every card is whole
    if (scrolls && !modal.closest('#overlay-victory')) issues.push(`${label(modal)} scrolls (${modal.scrollHeight} > ${modal.clientHeight}): part of the card is hidden`);
    for (const button of modal.querySelectorAll('.btn-row button')) {
      const b = rectOf(button);
      if (b.bottom > m.bottom + TOL || b.top < m.top - TOL || b.right > m.right + TOL || b.left < m.left - TOL) issues.push(`${label(button)} is not inside its card`);
    }
  }
  // the card after a right block must leave the character in sight (he is celebrating under it)
  const correct = document.getElementById('overlay-correct');
  if (correct && correct.classList.contains('visible')) {
    const m = rectOf(correct.querySelector('.modal'));
    const headTop = (view.gy - 20) * cp;
    if (m.bottom > headTop + 2) issues.push(`the card covers the character (card bottom ${Math.round(m.bottom)} > head ${Math.round(headTop)})`);
  }
  return [...new Set(issues)];
}
