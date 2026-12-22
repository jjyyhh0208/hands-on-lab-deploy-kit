/*
 * Layout audit of the real game page (run INSIDE the game's iframe): reports what a player would see as broken — text or buttons cut off or outside the
 * screen, overlapping pieces, buttons covered by something else. Used by tests/player/game-device.e2e.mjs for every size / theme / screen of the game.
 * Returns a list of readable problems; an empty list = the screen is fine.
 */
export function auditGameLayout() {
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

  const roots = [
    ...document.querySelectorAll('#hud, #quiz-panel, #feedback-toast, .overlay.visible .modal, .hl-fatal.visible .hl-fatal__card, #loader-overlay, .hl-note.visible'),
  ].filter(shown);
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
    if (!scroller && (r.top < -TOL || r.bottom > vh + TOL) && el.id !== 'hud') issues.push(`${label(el)} sticks out vertically (${Math.round(r.top)}..${Math.round(r.bottom)} of ${vh})`);

    // cut off by an ancestor that hides what overflows it
    for (let n = el.parentElement; n && n !== document.body; n = n.parentElement) {
      const pcs = getComputedStyle(n);
      const hidesX = /(hidden|clip)/.test(pcs.overflowX);
      const hidesY = /(hidden|clip)/.test(pcs.overflowY);
      if (!hidesX && !hidesY) continue;
      const p = rectOf(n);
      if (hidesX && (r.left < p.left - TOL || r.right > p.right + TOL) && cs.position !== 'fixed') issues.push(`${label(el)} is cut off by ${label(n)} sideways`);
      if (hidesY && (r.top < p.top - TOL || r.bottom > p.bottom + TOL) && cs.position !== 'fixed') issues.push(`${label(el)} is cut off by ${label(n)} vertically`);
    }
    // text that does not fit its own box
    if (/(hidden|clip)/.test(cs.overflowX) && el.scrollWidth > el.clientWidth + 1 && el.children.length === 0) issues.push(`${label(el)} text is cut (${el.scrollWidth} > ${el.clientWidth})`);
    if (/(hidden|clip)/.test(cs.overflowY) && el.scrollHeight > el.clientHeight + 1 && el.children.length === 0 && el.textContent.trim()) issues.push(`${label(el)} text is cut vertically (${el.scrollHeight} > ${el.clientHeight})`);
    // a piece that spills out of its parent box
    const parent = el.parentElement;
    if (parent && scope.has(parent) && cs.position !== 'absolute' && cs.position !== 'fixed' && !el.closest('svg')) {
      const p = rectOf(parent);
      const slack = cs.transform !== 'none' ? 8 : 2; // a card that is scaled up when selected may touch the edge of its dock
      if (r.left < p.left - slack || r.right > p.right + slack) issues.push(`${label(el)} spills out of ${label(parent)} sideways`);
    }
  }

  // everything a finger or the mouse has to hit must really be on top at its centre (behind an open card the HUD is background, covered on purpose)
  const cardOpen = Boolean(document.querySelector('.overlay.visible, .hl-fatal.visible'));
  for (const el of scope) {
    if (!(el.matches('button, .lane-card') && !el.disabled)) continue;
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
      const view = scroller && rectOf(scroller);
      const below = scroller && (y < view.top || y > view.bottom || x < view.left || x > view.right); // out of the visible part of a scrolling card: reached by scrolling
      // under the sticky button row of a scrolling card: also reached by scrolling
      if (!below && !(scroller && scroller.contains(top))) issues.push(`${label(el)} is covered by ${label(top)}`);
    }
  }

  // overlapping pieces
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
  const q = (selector) => [...document.querySelectorAll(selector)];
  overlaps(q('#hud .hud-top .hud-chip, #hud .hud-top .icon-btn, #streak-badge, #hoverboard-badge'), 'HUD');
  overlaps([...q('#hud .hud-top .hud-chip, #hud .hud-top .icon-btn, #streak-badge, #hoverboard-badge'), ...q('#quiz-panel'), ...q('.lane-card')], 'HUD / quiz / lanes');
  overlaps([...q('#feedback-toast'), ...q('#quiz-panel'), ...q('.lane-card')], 'toast');
  overlaps(q('.overlay.visible .btn-row button'), 'buttons');
  overlaps(q('.overlay.visible .stat-card, .overlay.visible .choice-chip'), 'results');
  overlaps(q('.hl-fatal.visible .hl-fatal__card *'), 'fatal card');

  // the buttons of a card must be inside the card and the screen
  for (const modal of q('.overlay.visible .modal')) {
    if (!shown(modal)) continue;
    const m = rectOf(modal);
    if (m.left < -TOL || m.right > vw + TOL || m.top < -TOL || m.bottom > vh + TOL) issues.push(`${label(modal)} is bigger than the screen (${Math.round(m.left)},${Math.round(m.top)} ${Math.round(m.right)}x${Math.round(m.bottom)} of ${vw}x${vh})`);
    for (const button of modal.querySelectorAll('.btn-row button')) {
      const b = rectOf(button);
      if (b.bottom > m.bottom + TOL || b.top < m.top - TOL || b.right > m.right + TOL || b.left < m.left - TOL) issues.push(`${label(button)} is not inside its card`);
    }
  }
  return [...new Set(issues)];
}

/**
 * Layout audit of the page AROUND a game (the player page: top bar with the chips, the bar above the game, the note, the points strip) or of any cards
 * on a page (hub / admin cards). Run in the page (page.evaluate(auditPageLayout, options)); returns readable problems, [] = fine.
 *   roots    selectors of what to look at (default: the top bar strip and everything of the game section except the stage)
 *   header   also check that the chips of the top bar (#topTitle) sit between the brand and the tools, none cut off, "내 포인트" has its number
 * What counts as broken: a piece sticking out of the screen sideways · text cut by its own box (an ellipsis or a clip) · pieces of one row that overlap ·
 * the page scrolling sideways. Used by tests/player/game.test.mjs (every state of the player page) and tests/pages/game-challenge.e2e.test.mjs (hub / admin).
 */
export function auditPageLayout({ roots = ['#topTitle', '.pl-game > :not(.pl-game__stage)'], header = true } = {}) {
  const issues = [];
  const vw = document.documentElement.clientWidth;
  const TOL = 1.5;
  const rectOf = (el) => el.getBoundingClientRect();
  const label = (el) => (el.id ? `#${el.id}` : `${el.tagName.toLowerCase()}${el.classList.length ? `.${[...el.classList].join('.')}` : ''}`) + (el.textContent.trim() ? `("${el.textContent.trim().replace(/\s+/g, ' ').slice(0, 28)}")` : '');
  const shown = (el) => {
    for (let n = el; n && n !== document.documentElement; n = n.parentElement) {
      const cs = getComputedStyle(n);
      if (cs.display === 'none' || cs.visibility === 'hidden') return false;
    }
    const r = rectOf(el);
    return r.width > 0 && r.height > 0;
  };
  const screenReaderOnly = (el) => Boolean(el.closest('.hl-sr-only, .hl-ch-sr'));

  const scope = new Set();
  for (const selector of roots) {
    for (const root of document.querySelectorAll(selector)) {
      if (!shown(root)) continue;
      scope.add(root);
      for (const el of root.querySelectorAll('*')) if (!(el.closest('svg') && el.tagName !== 'svg') && shown(el) && !screenReaderOnly(el)) scope.add(el);
    }
  }
  for (const el of scope) {
    const r = rectOf(el);
    const cs = getComputedStyle(el);
    if (r.left < -TOL || r.right > vw + TOL) issues.push(`${label(el)} sticks out sideways (${Math.round(r.left)}..${Math.round(r.right)} of ${vw})`);
    // text that does not fit its own box (an ellipsis or a clip would show)
    const clipsX = /(hidden|clip)/.test(cs.overflowX);
    if (clipsX && el.scrollWidth > el.clientWidth + 1 && el.textContent.trim() && cs.display !== 'inline') issues.push(`${label(el)} text is cut (${el.scrollWidth} > ${el.clientWidth})`);
    const clamped = cs.webkitLineClamp && cs.webkitLineClamp !== 'none'; // a title that is meant to end after N lines
    // (a single line that does not wrap can only be cut sideways, which is checked above)
    if (/(hidden|clip)/.test(cs.overflowY) && !clamped && !/nowrap/.test(cs.whiteSpace) && el.scrollHeight > el.clientHeight + 1 && el.children.length === 0 && el.textContent.trim()) issues.push(`${label(el)} text is cut vertically (${el.scrollHeight} > ${el.clientHeight})`);
  }
  // pieces of one row must not overlap
  for (const parent of scope) {
    const kids = [...parent.children].filter((k) => scope.has(k) && getComputedStyle(k).position !== 'absolute' && getComputedStyle(k).position !== 'fixed');
    for (let i = 0; i < kids.length; i++) {
      for (let j = i + 1; j < kids.length; j++) {
        const a = rectOf(kids[i]);
        const b = rectOf(kids[j]);
        const w = Math.min(a.right, b.right) - Math.max(a.left, b.left);
        const h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
        if (w > 2 && h > 2) issues.push(`${label(kids[i])} overlaps ${label(kids[j])} (${Math.round(w)}x${Math.round(h)})`);
      }
    }
  }
  const over = document.documentElement.scrollWidth - document.documentElement.clientWidth;
  if (over > 0) issues.push(`the page is ${over}px wider than the screen`);

  if (header) {
    const title = document.querySelector('#topTitle');
    const tools = document.querySelector('.pl-topbar__tools');
    const brand = document.querySelector('.hl-topbar .hl-brand');
    if (title) {
      const t = rectOf(title);
      if (title.scrollWidth > title.clientWidth + 1) issues.push(`the header chips are wider than their strip (${title.scrollWidth} > ${title.clientWidth})`);
      for (const chip of title.querySelectorAll('.hl-chip')) {
        if (!shown(chip)) continue;
        const c = rectOf(chip);
        if (c.left < t.left - TOL || c.right > t.right + TOL) issues.push(`${label(chip)} leaves the header strip (${Math.round(c.left)}..${Math.round(c.right)} of ${Math.round(t.left)}..${Math.round(t.right)})`);
        for (const other of [tools, brand]) if (other) {
          const o = rectOf(other);
          if (Math.min(c.right, o.right) - Math.max(c.left, o.left) > 2) issues.push(`${label(chip)} overlaps ${label(other)}`);
        }
        const text = chip.querySelector('.pl-chip__text');
        if (text && !text.textContent.trim()) issues.push(`${label(chip)} shows no text`);
      }
      const mine = title.querySelector('[data-pl="my-points"]');
      if (title.querySelector('.hl-chip--violet')) {
        if (!mine || !/^\d+$/.test(mine.textContent.trim())) issues.push('"내 포인트" has no number');
        else if (!title.querySelector('.hl-chip--violet').title.includes(`${mine.textContent.trim()}점`)) issues.push(`"내 포인트" chip says ${mine.textContent.trim()} but its title says ${title.querySelector('.hl-chip--violet').title}`);
      }
    }
  }
  return [...new Set(issues)];
}
