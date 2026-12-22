// Overflow / layout audit for the three static pages (portal, admin, join): runs in the real browser against the real site.
//   measureOverflow()  – in-page measurement (passed to page.evaluate): anything sticking out of its card, page-level horizontal scroll,
//                        clipped/spilling text and overlapping buttons/pills.
//   AUDIT_CASES        – page states (portal with 1/2/3/5 topics, admin login/home/class view, join states, the player in class mode with a long
//                        nickname and class name) × WIDTHS × SCHEMES.
// Used by tests/e2e/overflow.test.mjs (must stay at zero violations) and tests/e2e/overflow-audit.mjs (screenshot sheets).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildDb, installKeepAlive, ROSTER_12 } from '../../pages/helpers.mjs';
import { overflowManifests } from '../../fixtures/overflow-manifests.mjs';
import { ROOT } from './site.mjs';

export const WIDTHS = [1920, 1600, 1440, 1280, 1024, 820, 390];
/** The player page (class mode) is also used on the narrowest phones; its top bar carries the nickname. 640/560/440 are the breakpoints of the bar and the guide sheet. */
export const LAB_WIDTHS = [1920, 1600, 1440, 1280, 1024, 820, 640, 560, 440, 390, 360];
export const SCHEMES = ['light', 'dark'];
export const HEIGHT = 900;
export const DB_KEY = 'hl.mock.db.v1';

/** Runs inside the page. Returns { violations: [{ kind, what, detail }], info: {...} }. Pure DOM measurement, no side effects. */
export function measureOverflow() {
  const TOL = 1.5;
  const violations = [];
  const info = { truncated: 0, elements: 0 };
  const doc = document.documentElement;
  // with a modal open only the modal is on screen for the user; the dimmed page behind it is not part of what we judge
  const modal = [...document.querySelectorAll('.hl-modal, .kit-modal, [role="dialog"], dialog[open]')].find((n) => n.getBoundingClientRect().width > 0 && getComputedStyle(n).visibility !== 'hidden') ?? null;
  const inScope = (el) => !modal || modal.contains(el);

  if (doc.scrollWidth > innerWidth + 1) violations.push({ kind: 'page-hscroll', what: 'document', detail: `scrollWidth ${doc.scrollWidth} > ${innerWidth}` });

  const describe = (el) => {
    const cls = typeof el.className === 'string' ? el.className.trim().split(/\s+/).filter(Boolean).slice(0, 3).join('.') : '';
    const text = (el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 28);
    return `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ''}${cls ? `.${cls}` : ''}${text ? ` "${text}"` : ''}`;
  };
  const r2 = (n) => Math.round(n * 10) / 10;
  const rectOf = (el) => el.getBoundingClientRect();
  const visible = (el) => {
    if (el.closest('[hidden], [inert]')) return false;
    for (let n = el; n && n !== document.body; n = n.parentElement) {
      const s = getComputedStyle(n);
      if (s.display === 'none' || s.visibility === 'hidden') return false;
    }
    const r = rectOf(el);
    const s = getComputedStyle(el);
    return r.width > 1 && r.height > 1 && Number(s.opacity) > 0.02;
  };
  const alpha = (color) => {
    const m = /rgba?\(([^)]+)\)/.exec(color);
    if (!m) return color === 'transparent' ? 0 : 1;
    const parts = m[1].split(/[,\s/]+/).filter(Boolean);
    return parts.length > 3 ? Number(parts[3]) : 1;
  };
  const isBox = (el) => {
    const s = getComputedStyle(el);
    return alpha(s.backgroundColor) > 0.02 || (s.boxShadow && s.boxShadow !== 'none') || ['Top', 'Right', 'Bottom', 'Left'].some((side) => parseFloat(s[`border${side}Width`]) > 0 && s[`border${side}Style`] !== 'none') || /\bhl-card\b/.test(el.className);
  };
  const scrolls = (s) => ['auto', 'scroll'].includes(s.overflowX);
  /** The part of el that is actually on screen: clipped by every clipping/scrolling ancestor (a modal body that scrolls under its footer is not an overlap). */
  const visibleRect = (el) => {
    const r = rectOf(el);
    let left = r.left;
    let right = r.right;
    let top = r.top;
    let bottom = r.bottom;
    for (let a = el.parentElement; a && a !== document.body && a !== doc; a = a.parentElement) {
      const s = getComputedStyle(a);
      if (s.display === 'contents' || s.position === 'fixed') continue;
      if (['hidden', 'clip', 'auto', 'scroll'].some((v) => s.overflowX === v || s.overflowY === v)) {
        const c = rectOf(a);
        left = Math.max(left, c.left);
        right = Math.min(right, c.right);
        top = Math.max(top, c.top);
        bottom = Math.min(bottom, c.bottom);
      }
    }
    return { left, right, top, bottom, width: right - left, height: bottom - top };
  };
  /** How far text boxes stick out past `box` horizontally: `own` = text nodes directly in el, `any` = any text inside el. */
  const textSpill = (el, box) => {
    let own = 0;
    let any = 0;
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (!node.textContent.trim()) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      for (const t of range.getClientRects()) {
        if (t.width < 1) continue;
        const out = Math.max(t.right - box.right, box.left - t.left);
        if (out > any) any = out;
        if (node.parentNode === el && out > own) own = out;
      }
    }
    return { own, any };
  };

  const all = [...document.body.querySelectorAll('*')]
    .filter((el) => !el.closest('svg') || el.tagName.toLowerCase() === 'svg')
    .filter((el) => !['SCRIPT', 'STYLE', 'LINK', 'META', 'TEMPLATE', 'NOSCRIPT', 'OPTION'].includes(el.tagName))
    .filter(inScope);
  const seen = [];
  for (const el of all) {
    if (!visible(el)) continue;
    info.elements++;
    const r = rectOf(el);
    const s = getComputedStyle(el);

    if (s.position === 'fixed') {
      if (r.left < -TOL || r.right > innerWidth + TOL) violations.push({ kind: 'fixed-outside-viewport', what: describe(el), detail: `x ${r2(r.left)}..${r2(r.right)} / ${innerWidth}` });
      continue;
    }

    // 1) a child sticking out of a visible box (card, pill, button, panel) that holds it — small absolutely-positioned badges/dots
    //    (presence dot on an avatar, count bubbles) are meant to overhang their anchor
    const badge = s.position === 'absolute' && r.width <= 24 && r.height <= 24;
    for (let a = badge ? null : el.parentElement; a && a !== document.body && a !== doc; a = a.parentElement) {
      const as = getComputedStyle(a);
      if (as.display === 'contents') continue;
      if (scrolls(as)) break;
      if (!isBox(a)) continue;
      const ar = rectOf(a);
      const over = Math.max(ar.left - r.left, r.right - ar.right);
      if (over > TOL) {
        seen.push({ el, a, violation: { kind: 'sticks-out', what: describe(el), detail: `${r2(over)}px outside ${describe(a)} (x ${r2(r.left)}..${r2(r.right)} vs ${r2(ar.left)}..${r2(ar.right)})` } });
      }
      if (['hidden', 'clip'].includes(as.overflowY) && (!as.webkitLineClamp || as.webkitLineClamp === 'none') && (r.bottom > ar.bottom + TOL || r.top < ar.top - TOL)) {
        seen.push({ el, a, violation: { kind: 'clipped-vertically', what: describe(el), detail: `cut off by ${describe(a)} (y ${r2(r.top)}..${r2(r.bottom)} vs ${r2(ar.top)}..${r2(ar.bottom)})` } });
      }
      break; // the nearest box decides; an outer box would only repeat it
    }

    // 2) text spilling out of its own box (overflow visible) or clipped without an ellipsis (overflow hidden) — measured on the real text boxes,
    //    so decorative absolutely-positioned glows inside a clipping hero do not count
    if (el.clientWidth > 0 && s.display !== 'inline' && s.display !== 'contents') {
      const clips = ['hidden', 'clip'].includes(s.overflowX);
      const spill = textSpill(el, r);
      if (s.overflowX === 'visible' && spill.own > TOL) {
        violations.push({ kind: 'text-spills', what: describe(el), detail: `text ${r2(spill.own)}px past the box (${r2(r.right)})` });
      } else if (clips && el.scrollWidth > el.clientWidth + 1) {
        if (s.textOverflow === 'ellipsis') info.truncated++;
        else if (spill.any > TOL) violations.push({ kind: 'clipped-text', what: describe(el), detail: `text ${r2(spill.any)}px cut off, no ellipsis` });
      }
    }
  }
  // report only the outermost offender of a chain (a card whose pill sticks out should not also list the pill's text)
  const offenders = new Set(seen.map((x) => x.el));
  for (const { el, a, violation } of seen) {
    let p = el.parentElement;
    let nested = false;
    while (p && p !== a) {
      if (offenders.has(p)) nested = true;
      p = p.parentElement;
    }
    if (!nested) violations.push(violation);
  }

  // 3) buttons / pills / inputs that overlap each other (what is really visible; an absolutely-positioned control inside the same field wrapper,
  //    like the "보기" button inside the key input, is a deliberate overlay)
  const controls = [...document.body.querySelectorAll('button, a[href], input:not([type="hidden"]), select, textarea, .hl-btn, .hl-chip, .kit-sec, [role="button"], [role="tab"], [role="switch"]')].filter((el) => visible(el) && inScope(el) && !el.closest('svg') && getComputedStyle(el).position !== 'fixed');
  for (let i = 0; i < controls.length; i++) {
    for (let j = i + 1; j < controls.length; j++) {
      const a = controls[i];
      const b = controls[j];
      if (a.contains(b) || b.contains(a)) continue;
      const overlay = (x, y) => getComputedStyle(x).position === 'absolute' && x.parentElement?.contains(y);
      if (overlay(a, b) || overlay(b, a)) continue;
      const ra = visibleRect(a);
      const rb = visibleRect(b);
      const w = Math.min(ra.right, rb.right) - Math.max(ra.left, rb.left);
      const h = Math.min(ra.bottom, rb.bottom) - Math.max(ra.top, rb.top);
      if (w > 2 && h > 2) violations.push({ kind: 'overlap', what: describe(a), detail: `overlaps ${describe(b)} by ${r2(w)}x${r2(h)}px` });
    }
  }
  // 4) text that is meant to sit on one line (wordmark, buttons, chips, tabs) but wrapped, and top-bar content hanging out of the bar
  const lines = (el) => {
    const rows = [];
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (!node.textContent.trim()) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      for (const t of range.getClientRects()) {
        if (t.width < 1) continue;
        // same line = the vertical ranges overlap by more than half of the shorter box (a 12px count next to 14px text shares a line)
        const row = rows.find((q) => Math.min(q.bottom, t.bottom) - Math.max(q.top, t.top) > Math.min(q.bottom - q.top, t.height) / 2);
        if (row) {
          row.top = Math.min(row.top, t.top);
          row.bottom = Math.max(row.bottom, t.bottom);
        } else rows.push({ top: t.top, bottom: t.bottom });
      }
    }
    return rows.length;
  };
  for (const el of document.body.querySelectorAll('.hl-brand, .hl-btn, .hl-chip, [role="tab"], .hl-tab, .kit-sec__t')) {
    if (!visible(el) || !inScope(el)) continue;
    const n = lines(el);
    if (n > 1) violations.push({ kind: 'wrapped-text', what: describe(el), detail: `${n} lines for a single-line control` });
  }
  const bar = document.querySelector('.hl-topbar');
  if (bar && visible(bar) && !modal) {
    const br = rectOf(bar);
    for (const el of bar.querySelectorAll('*')) {
      if (!visible(el) || el.closest('svg') || getComputedStyle(el).position === 'fixed') continue;
      const r = rectOf(el);
      if (r.top < br.top - TOL || r.bottom > br.bottom + TOL) violations.push({ kind: 'sticks-out-of-topbar', what: describe(el), detail: `y ${r2(r.top)}..${r2(r.bottom)} vs bar ${r2(br.top)}..${r2(br.bottom)}` });
    }
  }
  return { violations, info };
}

/** Freeze animations so rects are the final layout, and make every image decodable for screenshots. */
export async function freeze(page) {
  await page.addStyleTag({ content: '*, *::before, *::after { animation: none !important; transition: none !important; scroll-behavior: auto !important; }' });
  await page.evaluate(async () => {
    for (const img of document.images) img.loading = 'eager';
    await Promise.all([...document.images].map((img) => (img.complete ? Promise.resolve() : new Promise((done) => ((img.onload = done), (img.onerror = done))))));
  });
}

/* ───────── page states ───────── */

const realIndex = () => JSON.parse(readFileSync(join(ROOT, 'labs', 'index.json'), 'utf8'));
const seededDb = (classes, manifest) => buildDb({ classes, manifest });

export function auditCases() {
  const real = realIndex();
  const variants = overflowManifests(real);
  const realLab = real.labs.find((l) => l.status === 'published' && l.kind !== 'challenge'); // the class lab (challenges cannot be classes)
  const longTitle = '2026년 하반기 신규 입사자 온보딩 합동 교육 (본사·지사·재택 근무자 전원 대상 아주 긴 이름의 클래스)';
  // raised hands: one just now on the first step, one on the very last step of the lab (long section · step titles), one with the longest allowed nickname
  const handRoster = [
    ...ROSTER_12.map((s, i) => (i === 2 ? { ...s, hand: 8 } : i === 7 ? { ...s, hand: 190, handAt: 'last', handCount: 3 } : s)),
    { nick: '가나다라마바사아자차카타파하거너더러머버', done: 3, seen: 2, hand: 3700, handAt: 'last' },
  ];
  const classes = (labId = realLab.id) => [
    { title: '11월 Copilot 교육', labId, open: 1, students: ROSTER_12.slice(0, 4) },
    { title: longTitle, labId, open: 2, ageMin: 400, students: handRoster },
    { title: '참여 닫힘 클래스', labId, enrollmentOpen: false, open: 1, students: ROSTER_12.slice(0, 2) },
    { title: '종료된 클래스', labId, archived: true, open: 3, students: ROSTER_12.slice(0, 3) },
  ];
  const lab = (manifest) => manifest.labs.filter((l) => l.status !== 'example');
  const login = async (page, base) => {
    await page.getByLabel('강사 키').fill('demo');
    await page.getByRole('button', { name: '로그인', exact: true }).click();
    await page.locator('#session').waitFor();
  };
  const seedAndReload = async (page, db) => {
    await page.evaluate(([key, value]) => localStorage.setItem(key, value), [DB_KEY, JSON.stringify(db)]);
    await page.reload();
  };

  const portal = (id, manifest, { open = true } = {}) => ({
    id: `portal/${id}`,
    page: 'portal',
    manifest,
    async setup(page, { base }) {
      await page.goto(`${base}/index.html`);
      await page.locator('.ptl-topic').first().waitFor();
      if (open) await page.evaluate(() => { const d = document.querySelector('#samples'); if (d && !d.hidden) d.open = true; });
      await page.locator('#labs[aria-busy="false"]').waitFor();
    },
  });

  /* the player in class mode: a student with the longest allowed nickname (20 chars, Korean/Latin mixed) in a class with a very long name */
  const LONG_NICK = 'Ethan민지-Park가나다라마바사아';
  const labClass = (id, { open = 1, then = null } = {}) => ({
    id: `lab/${id}`,
    page: 'lab',
    widths: LAB_WIDTHS,
    async setup(page, { base }) {
      await page.goto(`${base}/join/`);
      await seedAndReload(page, seededDb([{ title: longTitle, labId: realLab.id, open }], real));
      await page.locator('#nick').fill(LONG_NICK);
      await page.locator('#submit').click();
      await page.waitForURL(/\/lab\//);
      await page.waitForFunction(() => document.querySelector('.pl')?.dataset.phase);
      await then?.(page);
    },
  });
  const startSection = async (page) => {
    await page.locator('.pl-screen [data-act="start-section"]').click();
    await page.locator('.pl [data-pl="hotspot"]').waitFor();
    await page.waitForFunction(() => document.querySelector('.pl [data-pl="viewport"] img')?.complete);
  };
  const raiseHand = async (page, selector) => {
    await page.locator(selector).click();
    await page.waitForFunction(() => document.querySelector('.pl')?.dataset.help === 'raised');
  };
  /** Finishes the lab's first step (2 clicks) and goes one step back: the read-only step review with its "복습 중이에요" bar in the guide head card. */
  const reviewFirstStep = async (page) => {
    await startSection(page);
    for (let done = 1; done <= 2; done++) {
      await page.locator('.pl [data-pl="hotspot"]').click();
      await page.waitForFunction((n) => document.querySelector('.pl')?.dataset.done === String(n), done);
      await page.locator('.pl [data-pl="hotspot"]').waitFor();
    }
    await page.locator('.pl-tool--prev').click();
    await page.waitForFunction(() => document.querySelector('.pl')?.dataset.phase === 'review' && document.querySelector('.pl')?.dataset.review === 'true');
    await page.locator('.pl-reviewbar').waitFor();
  };
  const labSolo = (id, then) => ({
    id: `lab/${id}`,
    page: 'lab',
    widths: LAB_WIDTHS,
    async setup(page, { base }) {
      await page.goto(`${base}/lab/?lab=${realLab.id}`);
      await page.waitForFunction(() => document.querySelector('.pl')?.dataset.phase);
      await then(page);
    },
  });

  return [
    portal('real-1', null, { open: false }),
    portal('real-1+example', null),
    portal('two', variants.two),
    portal('three', variants.three),
    portal('five-long-names', variants.five),
    {
      id: 'admin/login',
      page: 'admin',
      async setup(page, { base }) {
        await page.goto(`${base}/admin/`);
        await page.getByLabel('강사 키').waitFor();
      },
    },
    {
      id: 'admin/home-empty',
      page: 'admin',
      async setup(page, { base }) {
        await page.goto(`${base}/admin/`);
        await login(page, base);
        await page.locator('#newClass').waitFor();
      },
    },
    {
      id: 'admin/home-classes',
      page: 'admin',
      async setup(page, { base }) {
        await page.goto(`${base}/admin/`);
        await seedAndReload(page, seededDb(classes(), real));
        await login(page, base);
        await page.locator('.adm-cc').first().waitFor();
      },
    },
    {
      id: 'admin/home-many-topics',
      page: 'admin',
      manifest: variants.five,
      async setup(page, { base }) {
        await page.goto(`${base}/admin/`);
        await seedAndReload(page, seededDb(classes(), real));
        await login(page, base);
        await page.locator('.adm-topic').first().waitFor();
      },
    },
    {
      id: 'admin/class-roster',
      page: 'admin',
      async setup(page, { base }) {
        const db = seededDb(classes(), real);
        await page.goto(`${base}/admin/`);
        await seedAndReload(page, db);
        await login(page, base);
        await page.goto(`${base}/admin/?class=${Object.values(db.classes).find((c) => c.title === longTitle).id}`);
        await page.locator('.adm-row').first().waitFor();
      },
    },
    {
      id: 'admin/class-hands-filter',
      page: 'admin',
      async setup(page, { base }) {
        const db = seededDb(classes(), real);
        await page.goto(`${base}/admin/`);
        await seedAndReload(page, db);
        await login(page, base);
        await page.goto(`${base}/admin/?class=${Object.values(db.classes).find((c) => c.title === longTitle).id}`);
        await page.locator('.adm-row').first().waitFor();
        await page.locator('[data-filter="hand"]').click();
        await page.locator('.adm-row.is-hand').first().waitFor();
      },
    },
    {
      id: 'admin/class-small',
      page: 'admin',
      async setup(page, { base }) {
        const db = seededDb(classes(), real);
        await page.goto(`${base}/admin/`);
        await seedAndReload(page, db);
        await login(page, base);
        await page.goto(`${base}/admin/?class=${Object.values(db.classes).find((c) => c.title === '11월 Copilot 교육').id}`);
        await page.locator('.adm-row').first().waitFor();
      },
    },
    {
      id: 'admin/class-archived-empty',
      page: 'admin',
      async setup(page, { base }) {
        const db = seededDb([{ title: '빈 클래스', labId: realLab.id, enrollmentOpen: false, archived: true, open: 0, students: [] }], real);
        await page.goto(`${base}/admin/`);
        await seedAndReload(page, db);
        await login(page, base);
        await page.goto(`${base}/admin/?class=${Object.keys(db.classes)[0]}`);
        await page.locator('.adm-head__title').waitFor();
      },
    },
    {
      id: 'admin/new-class-dialog',
      page: 'admin',
      async setup(page, { base }) {
        await page.goto(`${base}/admin/`);
        await login(page, base);
        await page.locator('#newClass').click();
        await page.locator('#newTitle').waitFor();
      },
    },
    {
      id: 'join/no-classes',
      page: 'join',
      async setup(page, { base }) {
        await page.goto(`${base}/join/`);
        await page.locator('.jn-empty').waitFor();
      },
    },
    {
      id: 'join/one-class',
      page: 'join',
      async setup(page, { base }) {
        await page.goto(`${base}/join/`);
        await seedAndReload(page, seededDb([{ title: '11월 Copilot 교육', labId: realLab.id, open: 1 }], real));
        await page.locator('#nick').waitFor();
      },
    },
    {
      id: 'join/many-classes-long-nick',
      page: 'join',
      async setup(page, { base }) {
        await page.goto(`${base}/join/`);
        await seedAndReload(page, seededDb([...classes(), { title: '예시 랩 클래스', labId: '_example', open: 1 }].filter((c) => c.enrollmentOpen !== false && !c.archived), real));
        await page.locator('.kit-choice').first().waitFor();
        await page.locator('.kit-choice').nth(1).click();
        await page.locator('#nick').fill('가'.repeat(24));
      },
    },
    {
      id: 'join/invited-class-closed',
      page: 'join',
      async setup(page, { base }) {
        const db = seededDb(classes(), real);
        const closed = Object.values(db.classes).find((c) => c.enrollmentOpen === false);
        await page.goto(`${base}/join/`);
        await seedAndReload(page, db);
        await page.goto(`${base}/join/?class=${closed.id}`);
        await page.locator('#liveNotice .kit-banner').waitFor();
      },
    },
    {
      id: 'join/resume',
      page: 'join',
      async setup(page, { base }) {
        await page.goto(`${base}/join/`);
        await seedAndReload(page, seededDb([{ title: '11월 Copilot 교육', labId: realLab.id, open: 1 }], real));
        await page.locator('#nick').fill('민지');
        await page.locator('#submit').click();
        await page.waitForURL(/\/lab\//);
        await page.goto(`${base}/join/`);
        await page.locator('.jn-card').waitFor();
      },
    },
    labClass('intro-long-nick'),
    labClass('play-hand-raised-long-nick', {
      then: async (page) => {
        await startSection(page);
        await raiseHand(page, '[data-pl="guide"] [data-act="help"]');
      },
    }),
    labClass('review-long-nick', {
      then: async (page) => {
        await startSection(page);
        await page.locator('.pl-tool--prev').click();
        await page.waitForFunction(() => document.querySelector('.pl')?.dataset.phase === 'intro' && document.querySelector('.pl')?.dataset.review === 'true');
      },
    }),
    labClass('waiting-hand-raised-long-nick', {
      open: 0,
      then: async (page) => {
        await page.waitForFunction(() => document.querySelector('.pl')?.dataset.phase === 'ready');
        await raiseHand(page, '.pl-screen [data-act="help"]');
      },
    }),
    // the step review bar ("복습 중이에요 · 읽기 전용") sits in the guide head card; on phones/tablets that card has no padding
    labClass('review-step-long-nick', { then: reviewFirstStep }),
    labClass('review-step-hand-raised-long-nick', {
      then: async (page) => {
        await startSection(page);
        await raiseHand(page, '[data-pl="guide"] [data-act="help"]');
        await page.locator('.pl [data-pl="hotspot"]').click();
        await page.waitForFunction(() => document.querySelector('.pl')?.dataset.done === '1');
        await page.locator('.pl [data-pl="hotspot"]').click();
        await page.waitForFunction(() => document.querySelector('.pl')?.dataset.done === '2');
        await page.locator('.pl-tool--prev').click();
        await page.waitForFunction(() => document.querySelector('.pl')?.dataset.phase === 'review');
        await page.locator('.pl-reviewbar').waitFor();
      },
    }),
    labSolo('solo-review-step', reviewFirstStep),
  ];
}

/** Opens one case in a fresh context (mock API, localStorage DB), returns { context, page } ready to measure. */
export async function openCase(browser, site, caseDef, { width = 1440, scheme = 'light', timeout = 30000 } = {}) {
  const context = await browser.newContext({ viewport: { width, height: HEIGHT }, colorScheme: scheme, deviceScaleFactor: 1 });
  await context.route('https://cdn.jsdelivr.net/**', (route) => route.fulfill({ status: 200, contentType: 'text/css', body: '' }));
  if (caseDef.manifest) await context.route('**/labs/index.json', (route) => route.fulfill({ contentType: 'application/json', body: JSON.stringify(caseDef.manifest) }));
  await installKeepAlive(context);
  context.setDefaultTimeout(timeout);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
  await caseDef.setup(page, { base: site.base });
  await freeze(page);
  return { context, page, errors };
}

export async function resize(page, { width, scheme }) {
  await page.setViewportSize({ width, height: HEIGHT });
  await page.emulateMedia({ colorScheme: scheme });
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  await page.waitForTimeout(120);
}
