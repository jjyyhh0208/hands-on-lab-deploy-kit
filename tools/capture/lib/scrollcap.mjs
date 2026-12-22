// 스크롤 영역 캡처 (docs/lab-contract.md "캡처 도구 계약").
// 스크롤되는 요소(또는 문서)를 구간별로 스크롤하며 영역만 찍어 세로로 이어 붙인 긴 PNG 를 만들고,
// 영역 안 대상의 위치를 "콘텐츠 좌표"로 계산해 줘요.
//  1) 베이스 프레임(원래 화면)은 호출자가 먼저 찍어 둬요  2) 개인정보 가림은 모든 프레임 직전에 다시 적용(beforeShot)
//  3) 영역과 겹치는 sticky/fixed 요소, 스크롤바, 호버, 부드러운 스크롤을 끄고  4) 지연 로딩이 끝날 때까지 훑은 뒤
//  5) overlap 만큼 겹치게 찍고, 겹친 구간을 비교해 이음새를 검증(필요하면 몇 픽셀 자동 정렬)하고  6) 높이/용량 상한을 지켜요.
import sharp from 'sharp';

export const SCROLL_LIMITS = { maxHeight: 6000, maxPixels: 12_000_000, minBox: 64, seamMax: 2, overlapMin: 48, overlapDefault: 64 };

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ATTR = 'data-hol-scroll';
const HIDE_ATTR = 'data-hol-scrollhide';
const STYLE_ID = '__hol_scroll_style';

export class ScrollTooTall extends Error {
  constructor(message) {
    super(message);
    this.name = 'ScrollTooTall';
  }
}

// ---------- 페이지 안에서 실행되는 함수들 (직렬화되므로 자기 완결적이어야 해요) ----------

/** el 이 스크롤 영역이 아니면: 안쪽에서 가장 큰 스크롤 영역 → 바깥 조상 → 문서 순으로 찾아요 */
function pickScroller(el) {
  const de = document.documentElement;
  const isDoc = (e) => e === document.scrollingElement || e === de || e === document.body;
  const scrollable = (e) => {
    if (isDoc(e)) return (document.scrollingElement || de).scrollHeight > de.clientHeight + 1;
    return /(auto|scroll|overlay)/.test(getComputedStyle(e).overflowY) && e.scrollHeight > e.clientHeight + 1;
  };
  if (scrollable(el)) return el;
  let best = null;
  let area = 0;
  for (const d of el.querySelectorAll('*')) {
    if (!scrollable(d)) continue;
    const r = d.getBoundingClientRect();
    if (r.width * r.height > area) {
      best = d;
      area = r.width * r.height;
    }
  }
  if (best) return best;
  for (let p = el.parentElement; p; p = p.parentElement) if (scrollable(p)) return p;
  return document.scrollingElement || de;
}

function geomFn(el) {
  const de = document.documentElement;
  const doc = el === document.scrollingElement || el === de || el === document.body;
  const sc = doc ? document.scrollingElement || de : el;
  const r = doc ? { left: 0, top: 0 } : el.getBoundingClientRect();
  return {
    doc,
    left: r.left + (doc ? 0 : el.clientLeft),
    top: r.top + (doc ? 0 : el.clientTop),
    clientW: doc ? de.clientWidth : el.clientWidth,
    clientH: doc ? de.clientHeight : el.clientHeight,
    scrollTop: sc.scrollTop,
    scrollHeight: sc.scrollHeight,
  };
}

function prepareFn(el, { attr, styleId, hideAttr }) {
  const de = document.documentElement;
  const root = el.getRootNode();
  const sroot = typeof ShadowRoot !== 'undefined' && root instanceof ShadowRoot ? root : null; // Shadow DOM 안의 스크롤 영역(Code 의 채팅 등)은 문서 CSS 가 닿지 않아 그 안에 스타일을 넣어요
  window.__holSr = sroot;
  document.querySelectorAll(`[${attr}]`).forEach((e) => e.removeAttribute(attr));
  sroot?.querySelectorAll(`[${attr}]`).forEach((e) => e.removeAttribute(attr));
  const doc = el === document.scrollingElement || el === de || el === document.body;
  (doc ? de : el).setAttribute(attr, '1');
  const holder = sroot ?? document;
  let st = holder.getElementById(styleId);
  if (!st) {
    st = document.createElement('style');
    st.id = styleId;
    (sroot ?? de).appendChild(st);
  }
  // 스크롤바·부드러운 스크롤·호버(pointer-events)를 꺼서 모든 프레임이 같은 모습이 되게 해요
  st.textContent = `
    [${attr}] { scrollbar-width: none !important; scroll-behavior: auto !important; }
    [${attr}]::-webkit-scrollbar { display: none !important; width: 0 !important; height: 0 !important; }
    [${attr}] * { scroll-behavior: auto !important; }
    ${sroot ? '*' : 'html, html *'} { pointer-events: none !important; }
    [${hideAttr}] { visibility: hidden !important; }`;
}

function hideFn({ ex, sc, off, win, extra, sticky, keepInside, hideAttr }) {
  const hidden = [];
  const all = (root) => {
    const out = [];
    const walk = (r) => {
      for (const e of r.querySelectorAll('*')) {
        out.push(e);
        if (e.shadowRoot) walk(e.shadowRoot);
      }
    };
    walk(root);
    return out;
  };
  const desc = (e) => e.tagName.toLowerCase() + (e.id ? `#${e.id}` : '') + (typeof e.className === 'string' && e.className.trim() ? `.${e.className.trim().split(/\s+/)[0]}` : '');
  const skip = (e) => ex && (e === ex || e.contains(ex));
  const hit = (r) => r.right + off.x > win.x && r.left + off.x < win.x + win.w && r.bottom + off.y > win.y && r.top + off.y < win.y + win.h;
  for (const e of sticky ? all(document.body) : []) {
    const cs = getComputedStyle(e);
    if (cs.position !== 'fixed' && cs.position !== 'sticky') continue;
    if (cs.visibility === 'hidden' || cs.display === 'none' || skip(e)) continue;
    const r = e.getBoundingClientRect();
    // 스크롤 영역 안의 sticky 는 스크롤하면 영역 위로 올라오므로, 지금 안 겹쳐도(또는 아직 로드 전이어도) 모두 숨겨요.
    // 단 inset(맨 위 머리글을 찍지 않고 남겨 두는 옵션)을 쓰면 머리글은 창 밖이라 그대로 두고, 창과 겹치는 것만 숨겨요.
    const insideSticky = !keepInside && sc && cs.position === 'sticky' && sc.contains(e);
    if (!insideSticky && (r.width < 2 || r.height < 2 || !hit(r))) continue;
    e.setAttribute(hideAttr, '1');
    hidden.push(desc(e));
  }
  for (const sel of extra) {
    let list = [];
    try {
      list = [...document.querySelectorAll(sel)];
    } catch {}
    for (const e of list) {
      if (skip(e)) continue;
      e.setAttribute(hideAttr, '1');
      hidden.push(desc(e));
    }
  }
  return hidden;
}

function restoreFn({ attr, styleId, hideAttr }) {
  const roots = [document, window.__holSr].filter(Boolean);
  for (const r of roots) r.getElementById?.(styleId)?.remove();
  // 숨김 표시는 Shadow DOM 안에 붙었을 수도 있어서 끝까지 찾아 지워요
  const walk = (r) => {
    for (const e of r.querySelectorAll('*')) {
      e.removeAttribute(attr);
      e.removeAttribute(hideAttr);
      if (e.shadowRoot) walk(e.shadowRoot);
    }
  };
  walk(document);
  window.__holSr = null;
}

function setTopFn(el, y) {
  const doc = el === document.scrollingElement || el === document.documentElement || el === document.body;
  (doc ? document.scrollingElement || document.documentElement : el).scrollTop = y;
}

/** 스크롤 영역 맨 위에 붙어 있는 sticky/fixed 머리글(검색창·탭 줄 등)의 높이 — scrollTop 0 일 때 영역 위쪽에서 머리글이 차지하는 px */
function insetFn(sc) {
  const doc = sc === document.scrollingElement || sc === document.documentElement || sc === document.body;
  if (doc) return 0;
  const r0 = sc.getBoundingClientRect();
  let max = 0;
  for (const e of sc.querySelectorAll('*')) {
    const cs = getComputedStyle(e);
    if (cs.position !== 'sticky' && cs.position !== 'fixed') continue;
    if (cs.visibility === 'hidden' || cs.display === 'none') continue;
    const r = e.getBoundingClientRect();
    if (r.height < 2 || r.width < sc.clientWidth * 0.3 || r.top - r0.top > 12 || r.height > sc.clientHeight * 0.5) continue;
    max = Math.max(max, r.bottom - r0.top - sc.clientTop);
  }
  return Math.ceil(max);
}

const rafTwice = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));

// ---------- 이미지 비교/이어 붙이기 ----------

async function decode(buf) {
  const { data, info } = await sharp(buf).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  return { data, w: info.width, h: info.height };
}

/** 겹친 구간(prev 의 off 행부터, cur 의 0 행부터)의 채널당 평균 절대 오차(0~255) */
function seamDiff(prev, cur, off, rowsMax = 200) {
  const rows = Math.min(prev.h - off, cur.h, rowsMax);
  if (rows < 8) return null;
  const rb = prev.w * 3;
  let sum = 0;
  let n = 0;
  for (let r = 0; r < rows; r++) {
    const pi = (off + r) * rb;
    const ci = r * rb;
    for (let x = 0; x < rb; x += 6) {
      sum += Math.abs(prev.data[pi + x] - cur.data[ci + x]) + Math.abs(prev.data[pi + x + 1] - cur.data[ci + x + 1]) + Math.abs(prev.data[pi + x + 2] - cur.data[ci + x + 2]);
      n += 3;
    }
  }
  return sum / n;
}

/** 두 프레임의 겹침을 검사해요. 기대 위치에서 어긋나면 ±maxShift 안에서 가장 잘 맞는 위치를 찾아요(스크롤이 덜 끝난 경우 대비). */
function checkSeam(prev, cur, off, { seamMax, maxShift = 12 }) {
  const base = seamDiff(prev, cur, off);
  if (base === null) return { diff: 0, shift: 0, ok: true, skipped: true };
  if (base <= seamMax) return { diff: base, shift: 0, ok: true };
  let best = { diff: base, shift: 0 };
  for (let d = -maxShift; d <= maxShift; d++) {
    if (!d) continue;
    const v = seamDiff(prev, cur, off + d);
    if (v !== null && v < best.diff - 0.5) best = { diff: v, shift: d };
  }
  return { ...best, ok: best.diff <= seamMax };
}

async function stitch(frames, width, height, from) {
  const canvas = sharp({ create: { width, height, channels: 3, background: { r: 255, g: 255, b: 255 } } });
  return canvas
    .composite(frames.map((f) => ({ input: f.buf, left: 0, top: f.y - from })))
    .png({ compressionLevel: 6 })
    .toBuffer();
}

// ---------- 스크롤 영역 ----------

export class ScrollRegion {
  /**
   * @param {object} p
   * @param p.page Playwright Page
   * @param p.target 스크롤 요소(선택자/Locator/함수) 또는 null(문서). 스크롤이 안 되는 요소면 안쪽·바깥의 스크롤 영역을 찾아요.
   * @param p.shoot (clip)=>Promise<Buffer> 영역 클립 스크린샷(PNG)
   * @param p.beforeShot ()=>Promise 각 프레임 직전에 개인정보 가림을 다시 적용
   * @param p.baseFile 베이스 프레임 PNG (스크롤 전 원래 화면) — 겹치는 프레임과 비교해 보고해요
   * @param p.viewport {w,h}
   * @param p.opts overlap(64) · maxHeight(6000) · seamMax(2) · hide([css]) · keepSticky · range([from,to]) · startAt(0|'initial'|px) · allowClip · settleMs
   *   · inset(px | 'auto'): 영역 맨 위에 붙은 머리글(검색창·탭 줄 등)을 찍지 않고 그 아래만 이어 붙여요. 플레이어가 그 부분만 덮어서 머리글이 그대로 보여요(box 는 머리글 아래부터).
   */
  static async capture({ page, target, shoot, beforeShot = async () => {}, baseFile, viewport, log = () => {}, opts = {} }) {
    const o = { overlap: SCROLL_LIMITS.overlapDefault, maxHeight: SCROLL_LIMITS.maxHeight, seamMax: SCROLL_LIMITS.seamMax, hide: [], keepSticky: false, range: null, startAt: 0, allowClip: false, settleMs: 250, inset: 0, ...opts };
    if (o.overlap < SCROLL_LIMITS.overlapMin) throw new Error(`overlap 은 ${SCROLL_LIMITS.overlapMin}px 이상이어야 해요 (이음새 검증용).`);
    if (o.maxHeight > SCROLL_LIMITS.maxHeight) throw new Error(`maxHeight 는 ${SCROLL_LIMITS.maxHeight}px 를 넘길 수 없어요 (계약 상한).`);

    const handle = await resolveScroller(page, target);
    const frame = await handle.ownerFrame();
    const region = new ScrollRegion({ page, handle, frame, viewport });
    await region._prepare();
    const hiddenSelectors = [];
    try {
      // 머리글 높이(inset): 맨 위(scrollTop 0)에서 재요. 끝나면 원래 위치로 돌려놔요
      if (o.inset) {
        const t0 = (await region.geom()).scrollTop;
        await region.setTop(0);
        await frame.evaluate(rafTwice);
        region.inset = o.inset === 'auto' ? await handle.evaluate(insetFn) : Math.max(0, Math.round(Number(o.inset)));
        await region.setTop(t0);
        log(`    ⇵ 머리글(inset) ${region.inset}px 는 찍지 않아요`);
      }
      // 영역 위치(메인 뷰포트 좌표). 스크롤바를 숨긴 뒤에 재야 너비가 클라이언트 너비와 같아요.
      await frame.evaluate(rafTwice);
      let win = await region.window();
      if (win.w < SCROLL_LIMITS.minBox || win.h < SCROLL_LIMITS.minBox) throw new Error(`스크롤 영역이 너무 작아요 (${win.w}x${win.h}, 최소 ${SCROLL_LIMITS.minBox}px).`);
      const clipped = win.vx !== win.x || win.vy !== win.y || win.vw !== win.w || win.vh !== win.h;
      if (clipped && !o.allowClip) throw new Error(`스크롤 영역이 뷰포트 밖으로 삐져나와요 (영역 ${win.w}x${win.h} @${win.x},${win.y} / 뷰포트 ${viewport.w}x${viewport.h}). 창 안에 다 보이는 영역을 고르거나 allowClip 으로 보이는 부분만 쓰세요.`);
      if (clipped) {
        win = { ...win, x: win.vx, y: win.vy, w: win.vw, h: win.vh };
        log('    ! 스크롤 영역이 뷰포트 밖으로 나가서 보이는 부분만 찍어요(allowClip). 끝부분이 빠질 수 있어요.');
      }

      // 겹치는 sticky/fixed 요소와 지정한 요소 숨기기 (영역을 품은 조상은 건드리지 않아요).
      // 지연 로딩으로 새로 생긴 sticky 도 있으니 훑기가 끝난 뒤와 각 프레임 직전에 다시 적용해요.
      const reHide = async () => {
        if (o.keepSticky && !o.hide.length) return;
        const doHide = (fr, off, ex, sc) => fr.evaluate(hideFn, { ex, sc, off, win, extra: o.hide, sticky: !o.keepSticky, keepInside: region.inset > 0, hideAttr: HIDE_ATTR }).catch(() => []);
        hiddenSelectors.push(...(await doHide(frame, region.off, handle, handle)));
        if (frame !== page.mainFrame()) {
          const fe = await frame.frameElement();
          hiddenSelectors.push(...(await doHide(page.mainFrame(), { x: 0, y: 0 }, fe, null)));
        }
      };
      await reHide();
      await page.mouse.move(0, 0).catch(() => {});

      // 지연 로딩 훑기: 맨 아래까지 내리며 scrollHeight 가 2번 연속 같아질 때까지
      const initial = await region.geom();
      let lastH = -1;
      let same = 0;
      for (let i = 0; i < 60 && same < 2; i++) {
        const g = await region.geom();
        await region.setTop(g.scrollHeight);
        await sleep(500);
        const g2 = await region.geom();
        if (g2.scrollHeight === lastH) same++;
        else {
          same = 0;
          lastH = g2.scrollHeight;
        }
        if (g2.scrollHeight > o.maxHeight * 3) break;
      }

      const geom = await region.geom();
      const total = geom.scrollHeight - region.inset; // 이미지 행 0 = 머리글 바로 아래
      const from = o.range ? o.range[0] : 0;
      const to = o.range ? Math.min(o.range[1], total) : total;
      if (to - from < win.h) throw new Error(`캡처 범위(${from}..${to})가 영역 높이(${win.h})보다 작아요.`);
      if (to - from > o.maxHeight) {
        throw new ScrollTooTall(`스크롤 높이 ${to - from}px 가 상한 ${o.maxHeight}px 를 넘어요. 영역을 나누거나(range: [from, to]) 요약/필터로 내용을 줄여야 해요.`);
      }
      if (win.w * (to - from) > SCROLL_LIMITS.maxPixels) throw new ScrollTooTall(`이미지 크기 ${win.w}x${to - from} 가 픽셀 상한 ${SCROLL_LIMITS.maxPixels} 를 넘어요.`);

      // 프레임 찍기
      const clip = { x: win.x, y: win.y, width: win.w, height: win.h };
      const step = win.h - o.overlap;
      const frames = [];
      const seams = [];
      const aligned = [];
      const grab = async (want, settleExtra = 0) => {
        await region.setTop(want);
        await frame.evaluate(rafTwice);
        await sleep(o.settleMs + settleExtra);
        await reHide();
        await beforeShot();
        const g = await region.geom();
        const buf = await shoot(clip);
        const g2 = await region.geom();
        if (g2.scrollTop !== g.scrollTop) return null; // 찍는 동안 움직였어요 → 다시
        const img = await decode(buf);
        if (img.w !== win.w || img.h !== win.h) throw new Error(`프레임 크기 ${img.w}x${img.h} 가 영역 ${win.w}x${win.h} 와 달라요 (배율/창 상태 확인).`);
        return { y: g.scrollTop, buf, img };
      };
      const lastWanted = to - win.h;
      let want = from;
      for (let guard = 0; guard < 80; guard++) {
        let f = null;
        for (let attempt = 0; attempt < 4; attempt++) {
          f = await grab(want, attempt * 500);
          if (process.env.HOL_SCROLL_DEBUG) log(`      (디버그) want=${want} → y=${f ? f.y : 'null'} (시도 ${attempt + 1}, 범위 ${from}..${to})`);
          if (!f) continue;
          if (frames.length) {
            const prev = frames[frames.length - 1];
            const off = f.y - prev.y;
            if (off <= 0) throw new Error(`스크롤 위치가 앞으로 가지 않아요 (프레임 ${frames.length + 1}, 위치 ${f.y}px). 스크롤 요소를 다시 확인하세요.`);
            const sm = checkSeam(prev.img, f.img, off, { seamMax: o.seamMax });
            if (sm.ok) {
              if (sm.shift) {
                f.y = prev.y + off + sm.shift;
                aligned.push({ frame: frames.length, shiftPx: sm.shift });
              }
              seams.push(sm.diff);
              break;
            }
            log(`    ! 이음새 ${frames.length} 차이 ${sm.diff.toFixed(2)} > ${o.seamMax} — 다시 찍어요 (${attempt + 1}/4)`);
            if (process.env.HOL_SCROLL_DEBUG && attempt === 3) {
              const { writeFileSync: w } = await import('node:fs');
              w(`${process.env.HOL_SCROLL_DEBUG}/seam-${frames.length}-prev.png`, prev.buf);
              w(`${process.env.HOL_SCROLL_DEBUG}/seam-${frames.length}-cur.png`, f.buf);
              log(`      (디버그) prev.y=${prev.y} cur.y=${f.y} off=${off}`);
            }
            f = null;
            continue;
          }
          break;
        }
        if (!f) throw new Error(`이음새 검증에 실패했어요 (프레임 ${frames.length + 1}, 위치 ${want}px). 스티키/애니메이션/움직이는 요소가 남았는지 확인하고 hide 옵션으로 숨기세요.`);
        frames.push(f);
        if (f.y >= lastWanted) break;
        want = Math.min(f.y + step, lastWanted);
        if (want <= f.y) break;
      }
      const last = frames[frames.length - 1];
      const contentHeight = last.y - from + win.h;
      if (contentHeight > o.maxHeight) throw new ScrollTooTall(`이어 붙인 높이 ${contentHeight}px 가 상한 ${o.maxHeight}px 를 넘어요.`);

      // 베이스 프레임과 비교(스크롤 0 이 같은 위치일 때) — 스티키를 숨겼으니 조금 다를 수 있어요
      let baseDiff = null;
      const same0 = frames.find((f) => f.y === initial.scrollTop);
      if (baseFile && same0) {
        try {
          const base = await decode(await sharp(baseFile).extract({ left: win.x, top: win.y, width: win.w, height: win.h }).png().toBuffer());
          baseDiff = seamDiff({ ...base, h: base.h }, { ...same0.img }, 0, win.h);
        } catch {}
      }

      const png = await stitch(frames, win.w, contentHeight, from);
      const startAt = o.startAt === 'initial' ? Math.max(0, Math.min(initial.scrollTop - from, contentHeight - win.h)) : Math.max(0, Math.min(Number(o.startAt) || 0, contentHeight - win.h));
      region.result = {
        png,
        box: [win.x, win.y, win.w, win.h],
        contentHeight,
        startAt,
        from,
        meta: {
          capture: {
            frames: frames.length,
            stepPx: step,
            overlapPx: o.overlap,
            scrollHeight: geom.scrollHeight,
            ...(region.inset ? { insetPx: region.inset } : {}),
            hiddenSelectors: [...new Set(hiddenSelectors)].slice(0, 12),
            seamMaxDiff: seams.length ? Number(Math.max(...seams).toFixed(2)) : 0,
            ...(aligned.length ? { aligned } : {}),
            ...(baseDiff !== null ? { baseDiff: Number(baseDiff.toFixed(2)) } : {}),
            capturedAt: new Date().toISOString().slice(0, 10),
          },
        },
      };
      region.win = win;
      // 원래 위치로 되돌리기
      await region.setTop(initial.scrollTop);
    } finally {
      await region._restore();
    }
    await frame.evaluate(rafTwice).catch(() => {});
    if (region.result.meta.capture.baseDiff > 15) log(`    ! 스크롤 영역의 첫 프레임이 베이스 프레임과 ${region.result.meta.capture.baseDiff} 만큼 달라요(스티키/스크롤바 숨김 영향일 수 있어요).`);
    return region;
  }

  constructor({ page, handle, frame, viewport }) {
    this.page = page;
    this.handle = handle;
    this.frame = frame;
    this.viewport = viewport;
    this.off = { x: 0, y: 0 };
    this.result = null;
    this.win = null;
    this.img = null; // 'shots/…png' (레코더가 채워요)
    this.inset = 0; // 영역 맨 위의 머리글 높이(px) — 찍지 않고 남겨 둬요
  }

  async _prepare() {
    this.off = this.frame === this.page.mainFrame() ? { x: 0, y: 0 } : await (async () => {
      const b = await (await this.frame.frameElement()).boundingBox();
      return { x: b?.x ?? 0, y: b?.y ?? 0 };
    })();
    await this.handle.evaluate(prepareFn, { attr: ATTR, styleId: STYLE_ID, hideAttr: HIDE_ATTR });
  }

  async _restore() {
    await this.frame.evaluate(restoreFn, { attr: ATTR, styleId: STYLE_ID, hideAttr: HIDE_ATTR }).catch(() => {});
    if (this.frame !== this.page.mainFrame()) await this.page.mainFrame().evaluate(restoreFn, { attr: ATTR, styleId: STYLE_ID, hideAttr: HIDE_ATTR }).catch(() => {});
  }

  geom() {
    return this.handle.evaluate(geomFn);
  }

  setTop(y) {
    return this.handle.evaluate(setTopFn, y);
  }

  /** 스크롤 창의 위치(메인 뷰포트 좌표, 정수)와 그중 뷰포트 안에 보이는 부분(vx..). inset 이 있으면 머리글 아래부터예요 */
  async window() {
    const g = await this.geom();
    const x = Math.round(this.off.x + g.left);
    const y = Math.round(this.off.y + g.top) + this.inset;
    const w = Math.round(g.clientW);
    const h = Math.round(g.clientH) - this.inset;
    const vx = Math.max(0, x);
    const vy = Math.max(0, y);
    const vw = Math.min(this.viewport.w, x + w) - vx;
    const vh = Math.min(this.viewport.h, y + h) - vy;
    return { x, y, w, h, vx, vy, vw, vh };
  }

  /** lab.json 의 `scroll` 값 (img 는 레코더가 저장한 뒤 채워요) */
  scrollData() {
    const r = this.result;
    return { box: [...r.box], img: this.img, contentHeight: r.contentHeight, ...(r.startAt ? { startAt: r.startAt } : {}), meta: JSON.parse(JSON.stringify(r.meta)) };
  }

  /** 대상(Locator/ElementHandle)의 콘텐츠 좌표 [x,y,w,h] — 지금 스크롤 위치 기준으로 계산하고 콘텐츠 경계 안으로 맞춰요 */
  async contentRect(locatorOrHandle) {
    const h = locatorOrHandle.elementHandle ? await locatorOrHandle.first().elementHandle({ timeout: 30000 }) : locatorOrHandle;
    const rect = await h.boundingBox();
    if (!rect) throw new Error('대상 요소의 위치를 알 수 없어요(화면에 렌더되지 않았어요).');
    const g = await this.geom();
    const win = this.result.box;
    const top = this.off.y + g.top + this.inset; // 영역 창(머리글 아래) 위쪽(정밀)
    const left = this.off.x + g.left;
    const x0 = rect.x - left;
    const y0 = rect.y - top + g.scrollTop - this.result.from;
    const x1 = x0 + rect.width;
    const y1 = y0 + rect.height;
    const W = win[2];
    const H = this.result.contentHeight;
    const out = [Math.max(0, Math.floor(x0)), Math.max(0, Math.floor(y0)), 0, 0];
    out[2] = Math.min(W, Math.ceil(x1)) - out[0];
    out[3] = Math.min(H, Math.ceil(y1)) - out[1];
    if (out[2] <= 0 || out[3] <= 0) throw new Error(`대상이 스크롤 영역 콘텐츠(0..${W} x 0..${H}) 밖이에요: [${[x0, y0, rect.width, rect.height].map(Math.round)}]`);
    if (x0 < -2 || y0 < -2 || x1 > W + 2 || y1 > H + 2) this._warn?.(`대상 [${[x0, y0, rect.width, rect.height].map(Math.round)}] 일부가 콘텐츠 밖이라 잘랐어요.`);
    return out;
  }

  /** reveal 이 창 안에 완전히 보이도록 실제 페이지를 스크롤해요 (kind: scroll 동작) */
  async scrollToReveal(reveal, tol = 0) {
    const H = this.result.contentHeight;
    const wh = this.result.box[3];
    if (reveal[3] > wh) throw new Error(`reveal 높이(${reveal[3]})가 창 높이(${wh})보다 커서 한 번에 보일 수 없어요.`);
    const top = Math.max(0, Math.min(Math.round(reveal[1] + reveal[3] / 2 - wh / 2), H - wh));
    await this.setTop(top + this.result.from);
    await sleep(300);
    const g = await this.geom();
    const now = g.scrollTop - this.result.from;
    if (reveal[1] < now - tol || reveal[1] + reveal[3] > now + wh + tol) throw new Error(`스크롤했지만 reveal 이 창 안에 다 들어오지 않아요 (위치 ${now}, reveal ${reveal}).`);
  }

  /** 시작 위치(startAt)에서 reveal 이 이미 다 보이면 true — 스크롤 없이 끝나는 액션은 계약 위반이에요 */
  revealVisibleAtStart(reveal, tol = 0) {
    const s = this.result.startAt;
    const wh = this.result.box[3];
    return reveal[1] >= s - tol && reveal[1] + reveal[3] <= s + wh + tol;
  }
}

async function resolveScroller(page, target) {
  if (target == null || target === 'document') {
    const h = await page.evaluateHandle(() => document.scrollingElement || document.documentElement);
    return h.asElement();
  }
  const loc = typeof target === 'string' ? page.locator(target) : typeof target === 'function' ? await target(page) : target;
  const el = await loc.first().elementHandle({ timeout: 30000 });
  const picked = await el.evaluateHandle(pickScroller);
  return picked.asElement();
}
