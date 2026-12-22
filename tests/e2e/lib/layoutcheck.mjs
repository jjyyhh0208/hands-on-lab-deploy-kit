// Layout checks of the real player at one moment: nothing sticks out of the window or the guide, nothing is clipped, the captured screen is not
// covered, the current hotspot sits on the picture and is the topmost element at its centre. Used by labaudit.test.mjs and lab-layout-audit.mjs.

/** Opens the real /lab/ page (solo) with `g` finished actions saved and walks past the "resume" prompt: lands exactly where a learner would be at flat[g].
 *  intro: 'start' (default) also presses the start button of a section intro; 'stay' leaves the intro screen showing. */
export async function openSoloAt(page, base, labId, lab, flat, g, { intro = 'start' } = {}) {
  await page.goto(`${base}/lab/?lab=${labId}`, { waitUntil: 'domcontentloaded' });
  await page.evaluate(
    ([key, saved]) => localStorage.setItem(key, JSON.stringify(saved)),
    [`hl.player.solo.v1.${labId}`, { v: 1, version: lab.version, total: flat.length, done: g, stats: { ms: 0, misses: 0, hints: 0, sections: {} }, updatedAt: Date.now() }],
  );
  await page.reload({ waitUntil: 'domcontentloaded' });
  if (g > 0) await page.locator('.pl-screen [data-act="continue"]').click();
  await page.waitForFunction(() => ['intro', 'play'].includes(document.querySelector('.pl')?.dataset.phase));
  if (intro === 'start' && (await page.evaluate(() => document.querySelector('.pl').dataset.phase)) === 'intro') await page.locator('[data-act="start-section"]').click();
}

/** The screens a lab's intro/explanation blocks show up on: section intros (live and read-only review) and steps whose body has compare / cards / flow. */
export function blockTargets(lab, flat) {
  const visual = (body) => body.some((b) => ['compare', 'cards', 'flow'].includes(b.t));
  const targets = [];
  for (const section of lab.sections) {
    const first = flat.find((f) => f.sectionId === section.id).g;
    if (section.intro) {
      targets.push({ kind: 'intro', label: `섹션 ${section.id} 소개`, g: first });
      targets.push({ kind: 'intro-review', label: `섹션 ${section.id} 소개(복습)`, g: first });
    }
    for (const step of section.steps) if (visual(step.body)) targets.push({ kind: 'blocks', label: `스텝 ${step.id}`, g: flat.find((f) => f.stepId === step.id).g });
  }
  return targets;
}

/** Actions with an action popup that a test can trigger by itself (click / input; file pickers are skipped). */
export function popupTargets(flat) {
  return flat.filter((f) => f.action.popup && ['click', 'input'].includes(f.action.kind)).map((f) => ({ g: f.g, label: `${f.stepId}/${f.ai} "${f.action.popup.title.slice(0, 24)}"`, action: f.action }));
}

/** Plays flat[g] (solo) and waits until its popup is open and settled (the sheet/card animation is over). */
export async function openPopupAt(page, base, labId, lab, flat, t) {
  await openSoloAt(page, base, labId, lab, flat, t.g);
  if (t.action.kind === 'input') {
    const field = page.locator('.pl [data-pl="input"]');
    await field.waitFor({ state: 'visible' });
    await field.fill(t.action.value ?? 'hello');
    await field.press('Enter');
  } else {
    await page.locator('.pl [data-pl="hotspot"]').waitFor();
    await page.waitForFunction(() => {
      const h = document.querySelector('.pl [data-pl="hotspot"]');
      const v = document.querySelector('.pl [data-pl="viewport"]');
      return h && h.dataset.state !== 'done' && v && !v.classList.contains('is-locked') && !v.classList.contains('is-busy');
    });
    await page.locator('.pl [data-pl="hotspot"]').first().click();
  }
  await page.locator('[data-pl="popup"]').waitFor({ state: 'visible', timeout: 10000 });
  await page.waitForTimeout(750);
}

/** Problems of an open popup: the card stays inside the window, its confirm button is reachable, nothing but the body scrolls. Runs in the page. */
export function measurePopup() {
  const problems = [];
  const panel = document.querySelector('[data-pl="popup"] .pl-popup__panel');
  const ok = document.querySelector('[data-pl="popup"] [data-popup="ok"]');
  const body = document.querySelector('[data-pl="popup"] .pl-popup__body');
  if (!panel || !ok) return ['팝업이 열려 있지 않아요'];
  const r = panel.getBoundingClientRect();
  const o = ok.getBoundingClientRect();
  if (r.left < -0.5 || r.right > innerWidth + 0.5 || r.top < -0.5 || r.bottom > innerHeight + 0.5) problems.push(`카드가 창 밖으로 나가요 (${[r.left, r.top, r.right, r.bottom].map(Math.round)} / ${innerWidth}x${innerHeight})`);
  if (o.bottom > innerHeight + 0.5 || o.top < 0 || o.right > innerWidth + 0.5 || o.left < -0.5) problems.push('확인 버튼이 창 밖이에요');
  if (o.height < 44) problems.push(`확인 버튼이 작아요 (${Math.round(o.height)}px)`);
  if (panel.scrollHeight > panel.clientHeight + 1) problems.push('카드 자체가 넘쳐요(본문만 스크롤돼야 해요)');
  if (body && body.scrollWidth > body.clientWidth + 1) problems.push(`본문이 가로로 넘쳐요 (${body.scrollWidth} > ${body.clientWidth})`);
  // the heading must be readable: whole title/lead inside the head, the head above the (scrolling) body, nothing squashed under it
  const head = document.querySelector('[data-pl="popup"] .pl-popup__head');
  const title = document.querySelector('[data-pl="popup"] .pl-popup__title');
  const lead = document.querySelector('[data-pl="popup"] .pl-popup__lead');
  if (head && body && title) {
    const h = head.getBoundingClientRect();
    const b = body.getBoundingClientRect();
    const t = title.getBoundingClientRect();
    if (h.bottom > b.top + 1) problems.push(`제목 영역이 본문과 겹쳐요 (머리 ${Math.round(h.bottom)} > 본문 ${Math.round(b.top)})`);
    if (t.height < 16 || t.bottom > h.bottom + 1 || head.scrollHeight > head.clientHeight + 1) problems.push('제목이 잘려요');
    if (lead && lead.getBoundingClientRect().bottom > h.bottom + 1) problems.push('lead 가 잘려요');
  }
  if (document.documentElement.scrollWidth > innerWidth + 1) problems.push('페이지 가로 스크롤');
  return problems;
}

/** Brings the player to one of blockTargets() and waits until it is settled. */
export async function openTarget(page, base, labId, lab, flat, t) {
  if (t.kind === 'intro') {
    await openSoloAt(page, base, labId, lab, flat, t.g, { intro: 'stay' });
    await page.waitForFunction(() => document.querySelector('.pl')?.dataset.phase === 'intro');
  } else if (t.kind === 'intro-review') {
    await openSoloAt(page, base, labId, lab, flat, t.g);
    await page.locator('[data-pl="hotspot"]').waitFor();
    await page.locator('.pl-tool--prev').click();
    await page.waitForFunction(() => document.querySelector('.pl')?.dataset.phase === 'intro' && document.querySelector('.pl')?.dataset.review === 'true');
  } else {
    await openSoloAt(page, base, labId, lab, flat, t.g);
    await page.waitForFunction(() => document.querySelector('.pl [data-pl="hotspot"]') && document.querySelector('.pl [data-pl="viewport"] img')?.complete);
  }
  await page.waitForTimeout(250);
}

/** Runs in the page. Returns { problems: string[], info: {...} }. */
export function measureLayout({ allowGuideScroll = true } = {}) {
  const problems = [];
  const doc = document.documentElement;
  const info = {};
  const rect = (el) => el.getBoundingClientRect();
  const visible = (el) => {
    const r = rect(el);
    const s = getComputedStyle(el);
    return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none';
  };
  const label = (el) => `${el.tagName.toLowerCase()}${el.className && typeof el.className === 'string' ? `.${el.className.trim().split(/\s+/).slice(0, 2).join('.')}` : ''}`;

  const wide = innerWidth >= 901;
  if (doc.scrollWidth - innerWidth > 1) problems.push(`가로 스크롤이 생겨요 (+${doc.scrollWidth - innerWidth}px)`);
  if (wide && doc.scrollHeight - innerHeight > 1) problems.push(`페이지가 세로로 스크롤돼요 (+${doc.scrollHeight - innerHeight}px)`);

  const view = document.querySelector('.pl [data-pl="viewport"]');
  const guide = document.querySelector('.pl-guide');
  const img = view?.querySelector('img');
  if (!view || !img) return { problems: ['스테이지를 찾을 수 없어요'], info };
  const v = rect(view);
  info.stage = `${Math.round(v.width)}x${Math.round(v.height)}`;
  info.stagePct = Math.round((v.width / innerWidth) * 100);
  if (v.left < -1 || v.right > innerWidth + 1) {
    const zoomed = document.querySelector('.pl-browser')?.dataset.zoom && document.querySelector('.pl-browser').dataset.zoom !== '1';
    if (!zoomed) problems.push(`캡처가 창 밖으로 나가요 (${Math.round(v.left)}..${Math.round(v.right)} / ${innerWidth})`);
  }
  const topbar = document.querySelector('.hl-topbar');
  if (wide && topbar && getComputedStyle(topbar).display !== 'none' && v.top < rect(topbar).bottom - 1 && rect(topbar).height > 0) problems.push('상단 바가 캡처를 가려요');

  if (guide && visible(guide)) {
    const g = rect(guide);
    if (wide && v.left < g.right - 1) problems.push(`캡처가 가이드와 겹치거나 가이드보다 왼쪽에 있어요 (캡처 왼쪽 ${Math.round(v.left)} < 가이드 오른쪽 ${Math.round(g.right)})`);
    if (g.bottom > innerHeight + 1 && wide) problems.push('가이드 아래쪽이 화면 밖이에요');
    info.guideW = Math.round(g.width);
    const scrolls = guide.scrollHeight > guide.clientHeight + 1 || guide.querySelector('.pl-guide__body')?.scrollHeight > (guide.querySelector('.pl-guide__body')?.clientHeight ?? 0) + 1;
    info.guideScrolls = scrolls;
    // every visible descendant stays inside the guide box and is not clipped sideways
    for (const el of guide.querySelectorAll('*')) {
      if (!visible(el) || el.closest('[hidden]') || el.closest('.hl-sr-only, .pl-grab__label')) continue;
      const r = rect(el);
      if (wide && (r.right > g.right + 1 || r.left < g.left - 1)) problems.push(`가이드 밖으로 삐져나와요: ${label(el)} "${(el.textContent || '').trim().slice(0, 24)}"`);
      const s = getComputedStyle(el);
      if (el.scrollWidth > el.clientWidth + 1 && el.clientWidth > 0 && ['hidden', 'clip'].includes(s.overflowX) && el.tagName !== 'svg' && !el.closest('svg')) problems.push(`가로로 잘려요: ${label(el)} "${(el.textContent || '').trim().slice(0, 24)}"`);
      if (s.textOverflow === 'ellipsis' && el.scrollWidth > el.clientWidth + 1) info.ellipsis = (info.ellipsis || 0) + 1;
    }
    const current = guide.querySelector('[aria-current="step"]');
    if (wide && current && visible(current)) {
      const c = rect(current);
      const body = guide.querySelector('.pl-guide__body');
      const b = body ? rect(body) : g;
      if (c.bottom > Math.min(g.bottom, innerHeight) + 1 || c.top < b.top - 1) problems.push('"지금 할 일" 항목이 가이드 보이는 영역 밖이에요');
    }
    if (!allowGuideScroll && info.guideScrolls) problems.push('가이드가 스크롤돼요');
  }

  const spot = document.querySelector('.pl [data-pl="hotspot"]');
  // 스크롤 영역(role="region" + tabindex=0): 창은 캡처 안에 있어야 하고, 그 안의 핫스팟은 창 밖(스크롤해야 보이는 곳)에 있어도 괜찮아요
  const scroller = document.querySelector('.pl [role="region"][tabindex="0"]');
  if (scroller && visible(scroller)) {
    const sr = rect(scroller);
    info.scroller = `${Math.round(sr.width)}x${Math.round(sr.height)}`;
    if (sr.left < v.left - 1 || sr.top < v.top - 1 || sr.right > v.right + 1 || sr.bottom > v.bottom + 1) problems.push(`스크롤 창이 캡처 밖이에요 (${[sr.left, sr.top, sr.right, sr.bottom].map(Math.round)} / 캡처 ${[v.left, v.top, v.right, v.bottom].map(Math.round)})`);
    if (sr.width < 120 || sr.height < 80) problems.push(`스크롤 창이 너무 작아요 (${Math.round(sr.width)}x${Math.round(sr.height)})`);
  }
  if (spot) {
    const s = rect(spot);
    const sr = scroller && scroller.contains(spot) ? rect(scroller) : null;
    if (sr) {
      if (s.left < sr.left - 1 || s.right > sr.right + 1) problems.push(`클릭 영역이 스크롤 창 가로 밖이에요 (${Math.round(s.left)}..${Math.round(s.right)} / ${Math.round(sr.left)}..${Math.round(sr.right)})`);
    } else if (s.left < v.left - 1 || s.top < v.top - 1 || s.right > v.right + 1 || s.bottom > v.bottom + 1) problems.push(`클릭 영역이 캡처 밖이에요 (${Math.round(s.left)},${Math.round(s.top)} ${Math.round(s.width)}x${Math.round(s.height)})`);
    info.hotspot = `${Math.round(s.width * 10) / 10}x${Math.round(s.height * 10) / 10}`;
    const cx = s.left + s.width / 2;
    const cy = s.top + s.height / 2;
    const reachable = !sr || (cy >= sr.top && cy <= sr.bottom); // 스크롤 창 밖의 핫스팟은 겹침을 따지지 않아요
    if (reachable && cx >= 0 && cy >= 0 && cx <= innerWidth && cy <= innerHeight) {
      const top = document.elementFromPoint(cx, cy);
      if (top && !(top === spot || spot.contains(top) || top.closest('[data-pl="hotspot"]'))) problems.push(`클릭 영역 위를 다른 요소가 덮어요: ${label(top)}`);
    }
  }
  if (img.naturalWidth && Math.abs(img.naturalWidth / img.naturalHeight - v.width / v.height) > 0.01 && !document.querySelector('.pl-browser[data-zoom="2"], .pl-browser[data-zoom="3"]')) problems.push('캡처 비율이 달라졌어요(찌그러짐)');
  return { problems, info };
}
