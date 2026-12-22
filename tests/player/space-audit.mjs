/*
 * Layout audit of the arcade fighter quiz (run INSIDE the game's iframe): reports what a player at a desktop window would see as broken — the 3:4 screen cut off,
 * not in the middle, not a whole-number enlargement of 240x320; text or buttons cut off or outside the screen, overlapping, covered by something else, too small.
 * Used by tests/player/space-device.e2e.mjs for every window size / theme / screen. Returns readable problems; an empty list = the screen is fine.
 */
export function auditArcadeLayout() {
  const issues = [];
  const vw = document.documentElement.clientWidth;
  const vh = window.innerHeight;
  const TOL = 1.5;
  const rectOf = (el) => el.getBoundingClientRect();
  const label = (el) => (el.id ? `#${el.id}` : `${el.tagName.toLowerCase()}${el.classList.length ? `.${[...el.classList].join('.')}` : ''}`) + (el.textContent.trim() ? `("${el.textContent.trim().replace(/\s+/g, ' ').slice(0, 24)}")` : '');
  const shown = (el) => {
    for (let n = el; n && n !== document.documentElement; n = n.parentElement) {
      const cs = getComputedStyle(n);
      if (cs.display === 'none' || cs.visibility === 'hidden') return false;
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

  if (document.documentElement.scrollWidth > vw + 1) issues.push(`the game is wider than the screen (${document.documentElement.scrollWidth} > ${vw})`);
  if (document.documentElement.scrollHeight > vh + 1) issues.push(`the game is taller than the screen (${document.documentElement.scrollHeight} > ${vh})`);

  // the screen: 3:4, fully inside the window, in the middle, big (as tall as the window allows), a whole-number enlargement of the 240x320 picture
  const arcade = document.getElementById('arcade');
  const screen = document.getElementById('screen');
  const a = rectOf(arcade);
  if (a.left < -TOL || a.right > vw + TOL || a.top < -TOL || a.bottom > vh + TOL) issues.push(`the screen is not fully inside the window (${Math.round(a.left)},${Math.round(a.top)} ${Math.round(a.right)}x${Math.round(a.bottom)} of ${vw}x${vh})`);
  if (Math.abs(a.width / a.height - 0.75) > 0.012) issues.push(`the screen is not 3:4 (${a.width.toFixed(1)}x${a.height.toFixed(1)})`);
  if (Math.abs((a.left + a.right) / 2 - vw / 2) > 2) issues.push(`the screen is not in the middle sideways (${Math.round(a.left)}..${Math.round(a.right)} of ${vw})`);
  if (a.height < 0.87 * Math.min(vh - 12, (vw - 12) * (4 / 3)) - 2) issues.push(`the screen is smaller than the window allows (${Math.round(a.height)} high in a ${vh} high window)`);
  const s = rectOf(screen);
  if (Math.abs(s.width - a.width) > 1.5 || Math.abs(s.height - a.height) > 1.5) issues.push('the canvas does not fill the screen');
  if (screen.width % 240 !== 0 || screen.height % 320 !== 0 || screen.width / 240 !== screen.height / 320) issues.push(`the canvas is ${screen.width}x${screen.height}: not a whole-number enlargement of 240x320`);
  if (getComputedStyle(screen).imageRendering !== 'pixelated' && getComputedStyle(screen).imageRendering !== 'crisp-edges') issues.push('the canvas is smoothed when it is shown');

  const roots = [...q('.tools, #quiz-card, #note:not([hidden]), .overlay.visible .modal, .hl-fatal.visible .hl-fatal__card, #loader-overlay:not(.is-done)'), ...(cardOpen ? [] : q('.pack'))].filter(shown);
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
      if (hidesX && (r.left < p.left - TOL || r.right > p.right + TOL) && cs.position !== 'fixed') issues.push(`${label(el)} is cut off by ${label(n)} sideways`);
      if (hidesY && (r.top < p.top - TOL || r.bottom > p.bottom + TOL) && cs.position !== 'fixed' && !(scroller && n.contains(scroller))) issues.push(`${label(el)} is cut off by ${label(n)} vertically`);
    }
    if (/(hidden|clip)/.test(cs.overflowX) && el.scrollWidth > el.clientWidth + 1 && el.children.length === 0) issues.push(`${label(el)} text is cut (${el.scrollWidth} > ${el.clientWidth})`);
    if (/(hidden|clip)/.test(cs.overflowY) && el.scrollHeight > el.clientHeight + 1 && el.children.length === 0 && el.textContent.trim()) issues.push(`${label(el)} text is cut vertically (${el.scrollHeight} > ${el.clientHeight})`);
    const parent = el.parentElement;
    if (parent && scope.has(parent) && cs.position !== 'absolute' && cs.position !== 'fixed' && !el.closest('svg')) {
      const p = rectOf(parent);
      if (r.left < p.left - 2 || r.right > p.right + 2) issues.push(`${label(el)} spills out of ${label(parent)} sideways`);
    }
  }

  // the heal pack names: whole (no cut), inside the screen, one line, not on top of each other
  const packs = q('.pack').filter((el) => !cardOpen && shown(el));
  for (const pack of packs) {
    const name = pack.querySelector('.pack__name');
    if (name.scrollWidth > name.clientWidth + 1 || name.getBoundingClientRect().height > parseFloat(getComputedStyle(name).fontSize) * 2.2) issues.push(`${label(pack)}: the name is cut or wraps`);
    const r = rectOf(name);
    if (r.left < a.left - 1 || r.right > a.right + 1) issues.push(`${label(pack)}: the name sticks out of the screen sideways`);
  }
  for (let i = 0; i < packs.length; i++) {
    for (let j = i + 1; j < packs.length; j++) {
      const x = rectOf(packs[i]);
      const y = rectOf(packs[j]);
      const w = Math.min(x.right, y.right) - Math.max(x.left, y.left);
      const h = Math.min(x.bottom, y.bottom) - Math.max(x.top, y.top);
      if (w > 2 && h > 2) issues.push(`heal pack names overlap: ${label(packs[i])} and ${label(packs[j])} (${Math.round(w)}x${Math.round(h)})`);
    }
  }
  const quiz = document.getElementById('quiz-card');
  if (shown(quiz)) {
    const text = document.getElementById('quiz-text');
    if (text.scrollHeight > text.clientHeight + 1) issues.push('the question text is cut');
    const qr = rectOf(quiz);
    if (qr.bottom > a.top + a.height * 0.5) issues.push(`the question panel covers more than the upper half of the screen (it ends ${Math.round(qr.bottom - a.top)} px below the top of ${Math.round(a.height)})`);
  }

  // what a mouse has to hit must really be on top at its centre
  for (const el of scope) {
    if (!(el.matches('button') && !el.disabled)) continue;
    if (cardOpen && el.closest('.tools')) continue;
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
      const view = scroller && rectOf(scroller);
      const below = scroller && (y < view.top || y > view.bottom || x < view.left || x > view.right);
      if (!below && !(scroller && scroller.contains(top))) issues.push(`${label(el)} is covered by ${label(top)}`);
    }
    if (el.matches('.btn-primary') && r.height < 44) issues.push(`${label(el)} is a small target (${Math.round(r.height)}px high)`);
    if (el.matches('.icon-btn') && (r.width < 30 || r.height < 30)) issues.push(`${label(el)} is a small target (${Math.round(r.width)}x${Math.round(r.height)})`);
  }

  const overlaps = (list, what) => {
    const items = list.filter((el) => scope.has(el));
    for (let i = 0; i < items.length; i++) {
      for (let j = i + 1; j < items.length; j++) {
        const x = rectOf(items[i]);
        const y = rectOf(items[j]);
        if (items[i].contains(items[j]) || items[j].contains(items[i])) continue;
        const w = Math.min(x.right, y.right) - Math.max(x.left, y.left);
        const h = Math.min(x.bottom, y.bottom) - Math.max(x.top, y.top);
        if (w > 2 && h > 2) issues.push(`${what}: ${label(items[i])} overlaps ${label(items[j])} (${Math.round(w)}x${Math.round(h)})`);
      }
    }
  };
  overlaps(q('.tools .icon-btn'), 'tools');
  overlaps([...q('.tools .icon-btn'), ...q('#quiz-card')], 'tools / question');
  overlaps(q('.overlay.visible .btn-row button'), 'buttons');
  overlaps(q('.hl-fatal.visible .hl-fatal__card *'), 'fatal card');

  for (const modal of q('.overlay.visible .modal')) {
    if (!shown(modal)) continue;
    const m = rectOf(modal);
    if (m.left < -TOL || m.right > vw + TOL || m.top < -TOL || m.bottom > vh + TOL) issues.push(`${label(modal)} is bigger than the window (${Math.round(m.left)},${Math.round(m.top)} ${Math.round(m.right)}x${Math.round(m.bottom)} of ${vw}x${vh})`);
    for (const button of modal.querySelectorAll('.btn-row button')) {
      const b = rectOf(button);
      if (b.bottom > m.bottom + TOL || b.top < m.top - TOL || b.right > m.right + TOL || b.left < m.left - TOL) issues.push(`${label(button)} is not inside its card`);
    }
  }
  return [...new Set(issues)];
}
