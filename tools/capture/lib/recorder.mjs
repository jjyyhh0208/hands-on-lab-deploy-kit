// 스텝 레코더: 학습자의 "한 번의 동작"마다
//   (1) 화면이 잠잠해질 때까지 기다리고(+개인정보 blur) BEFORE 프레임을 뷰포트 크기 PNG 로 저장,
//   (2) 대상 요소의 boundingBox() 를 핫스팟 box 로 기록,
//   (3) 실제 클릭/입력을 수행하고,
//   (4) 다음 프레임을 저장하며 lab.json 조각(섹션)에 액션을 추가합니다.
// 한 액션의 "다음 프레임"은 다음 액션의 BEFORE 프레임으로 그대로 재사용돼요(= 같은 PNG 한 장).
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { bringToFront, contentRect, ensureVisible } from './browser.mjs';
import { LABS_DIR, OUT_DIR, VIEWPORT } from './config.mjs';
import { blurRegions, meanDiffOutside, pngSize } from './images.mjs';
import { assertInsideDialog } from './dialogcheck.mjs';
import { applyPrivacy, settle } from './privacy.mjs';
import { win } from './win.mjs';
import { ScrollRegion } from './scrollcap.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const toLocator = async (page, target) => (typeof target === 'string' ? page.locator(target) : typeof target === 'function' ? await target(page) : target);
const stripExt = (s) => s.replace(/\.[A-Za-z0-9]{1,5}$/, '');

export function displayUrl(url) {
  try {
    const u = new URL(url);
    return (u.host + u.pathname).replace(/\/$/, '');
  } catch {
    return url;
  }
}

export class Recorder {
  constructor({ labId, browser, page, pid, viewport = VIEWPORT, windowMetrics }) {
    this.labId = labId;
    this.browser = browser;
    this.page = page;
    this.pid = pid;
    this.viewport = viewport;
    this.windowMetrics = windowMetrics;
    this.dir = join(OUT_DIR, labId);
    this.section = null;
    this.pending = null;
    this.seq = 0;
    this.stepCount = 0;
    this.resume = false;
    this.resuming = false;
    this.redo = null; // { from, to } 스텝 id 범위만 다시 찍고, 나머지는 기존 섹션 파일 그대로 둬요
    this.warnings = [];
    this.privacyExtra = {}; // 섹션 진행 중에만 추가로 가릴 이름/선택자 (스크립트가 설정)
    this.completed = new Set();
    this.log = (m) => console.log(m);
  }

  /** 캡처 중에는 다른 창이 가리지 않도록 Edge 창을 최상위로 고정해요. */
  async lockWindow() {
    await ensureVisible(this.browser, this.page, this.pid);
    await bringToFront(this.pid, true);
    await sleep(600);
    this.region = await contentRect(this.pid, this.windowMetrics);
  }

  async unlockWindow() {
    await bringToFront(this.pid, false).catch(() => {});
  }

  beginSection(meta) {
    this.sectionDir = join(this.dir, 'raw', meta.id);
    const partialFile = join(this.dir, 'sections', `${meta.id}.partial.json`);
    const doneFile = join(this.dir, 'sections', `${meta.id}.json`);
    if (this.redo && existsSync(doneFile)) {
      // 일부 스텝만 다시 찍기: 완성된 섹션을 바탕으로 범위 안의 스텝만 새로 바꿔 넣어요 (프레임 번호는 이어서 매겨요)
      this.section = JSON.parse(readFileSync(doneFile, 'utf8'));
      this.completed = new Set();
      this.resuming = false;
      mkdirSync(this.sectionDir, { recursive: true });
      this.seq = Math.max(0, ...readdirSync(this.sectionDir).map((f) => Number(f.match(/(\d+)\.png$/)?.[1] ?? 0))); // HOL_FRAME_TAG 가 붙은 이름(1-1-ko005.png)도 읽어요
      this.pending = null;
      this.log(`↻ 섹션 ${meta.id}: ${this.redo.from} ~ ${this.redo.to} 스텝만 다시 찍어요`);
      return this;
    }
    if (this.resume && existsSync(partialFile)) {
      // 중간에 실패한 섹션을 이어서 캡처: 끝낸 스텝은 건너뛰고 화면은 지금 상태 그대로 둬요 (긴 AI 생성을 다시 하지 않기 위해)
      const saved = JSON.parse(readFileSync(partialFile, 'utf8'));
      this.completed = new Set(saved.completed);
      this.section = { ...saved.section, steps: saved.section.steps.filter((s) => this.completed.has(s.id)) };
      this.seq = saved.seq;
      this.resuming = true;
      this.pending = null;
      this.log(`↻ 섹션 ${meta.id} 이어서 캡처 — 끝난 스텝 ${this.completed.size}개는 건너뛰어요`);
      return this;
    }
    this.section = { id: meta.id, title: meta.title, summary: meta.summary, estMinutes: meta.estMinutes, steps: [] };
    this.completed = new Set();
    this.resuming = false;
    rmSync(this.sectionDir, { recursive: true, force: true });
    mkdirSync(this.sectionDir, { recursive: true });
    this.seq = 0;
    this.pending = null;
    return this;
  }

  /** 진행 상황을 저장해 두어, 실패해도 `--resume` 으로 이어서 캡처할 수 있게 해요. */
  flush() {
    mkdirSync(join(this.dir, 'sections'), { recursive: true });
    const file = join(this.dir, 'sections', `${this.section.id}.partial.json`);
    writeFileSync(file, JSON.stringify({ section: this.section, completed: [...this.completed], seq: this.seq }, null, 2), 'utf8');
  }

  endSection() {
    mkdirSync(join(this.dir, 'sections'), { recursive: true });
    const file = join(this.dir, 'sections', `${this.section.id}.json`);
    writeFileSync(file, JSON.stringify(this.section, null, 2), 'utf8');
    rmSync(join(this.dir, 'sections', `${this.section.id}.partial.json`), { force: true });
    const n = this.section.steps.reduce((a, s) => a + s.actions.length, 0);
    this.log(`■ 섹션 ${this.section.id} 저장 — 스텝 ${this.section.steps.length} · 액션 ${n}`);
    return file;
  }

  step(meta) {
    if (this.redo) {
      if (meta.id < this.redo.from) return new SkippedStep();
      if (meta.id > this.redo.to) throw new StopCapture();
      const redone = new Step(this, { id: meta.id, title: meta.title, url: meta.url, body: meta.body ?? [] });
      const at = this.section.steps.findIndex((s) => s.id === meta.id);
      if (at >= 0) this.section.steps[at] = redone.data;
      else this.section.steps.push(redone.data);
      this.flush();
      return redone;
    }
    if (this.resuming && this.completed.has(meta.id)) return new SkippedStep();
    this.resuming = false;
    const prev = this.section.steps.at(-1);
    if (prev) this.completed.add(prev.id);
    const step = new Step(this, { id: meta.id, title: meta.title, url: meta.url, body: meta.body ?? [] });
    this.section.steps.push(step.data);
    this.flush();
    return step;
  }

  invalidate() {
    this.pending = null;
  }

  async goto(url, { settleMs = 1500 } = {}) {
    if (this.resuming) return;
    await this.page.goto(url, { waitUntil: 'domcontentloaded' });
    await sleep(settleMs);
    this.invalidate();
  }

  nextName() {
    // HOL_FRAME_TAG: 다시 찍을 때 프레임 이름을 바꿔요(같은 이름이면 브라우저가 옛 이미지를 캐시해서 보여 줘요)
    return `${this.section.id}-${process.env.HOL_FRAME_TAG ?? ''}${String(++this.seq).padStart(3, '0')}`;
  }

  /** 현재 화면(다음 액션의 BEFORE 프레임)의 일부 영역을 blur */
  async blurPending(rects) {
    const frame = await this.currentFrame();
    await blurRegions(frame.file, rects);
  }

  /** 방금 기록한 액션의 BEFORE 프레임 파일에서 일부 영역을 blur (iframe 안처럼 DOM 으로 못 가리는 계정 표시용). 좌표는 뷰포트 픽셀 */
  async blurSaved(step, rects) {
    const file = join(this.sectionDir, step.data.actions.at(-1).img.replace(/^shots\//, ''));
    await blurRegions(file, rects);
  }

  /**
   * 이미 만든 랩(labs/<srcLab>)의 스텝을 이 섹션으로 그대로 가져와요(다시 캡처하지 않고 재사용).
   * 이미지는 이 랩의 새 프레임 이름으로 복사해서, 랩 폴더가 자기 shots 만 쓰게 해요(다른 랩 폴더 참조 금지).
   * list: [{ from: '1-1-09', id: '1-1-04', title?, url?, body?, edit?: (step) => void }] — 순서대로 가져오고, 합성 프레임 기록(meta.synthesized)도 따라와요.
   * 재사용한 프레임이 최신 UI 와 어긋나면 그 스텝만 이 목록에서 빼고 직접 캡처(rec.step)하세요. 반환: 가져온 프레임 수.
   */
  importSteps(srcLabId, list) {
    const srcFile = join(LABS_DIR, srcLabId, 'lab.json');
    const src = JSON.parse(readFileSync(srcFile, 'utf8'));
    if (src.viewport.w !== this.viewport.w || src.viewport.h !== this.viewport.h) throw new Error(`${srcLabId} 의 viewport ${src.viewport.w}x${src.viewport.h} 가 이 캡처(${this.viewport.w}x${this.viewport.h})와 달라 재사용할 수 없어요.`);
    const byId = new Map(src.sections.flatMap((s) => s.steps).map((s) => [s.id, s]));
    const synth = new Map((src.meta?.synthesized ?? []).map((s) => [s.img, s]));
    const copied = new Map(); // 원본 shots/… -> 이 섹션의 새 shots/…
    let frames = 0;
    const take = (rel) => {
      if (!copied.has(rel)) {
        const from = join(LABS_DIR, srcLabId, rel);
        if (!existsSync(from)) throw new Error(`가져올 프레임이 없어요: ${from}`);
        const name = this.nextName();
        copyFileSync(from, join(this.sectionDir, `${name}.png`));
        copied.set(rel, `shots/${name}.png`);
        frames++;
        const s = synth.get(rel);
        if (s) (this.section._synth ??= []).push({ img: `shots/${name}.png`, kind: s.kind, reason: s.reason });
      }
      return copied.get(rel);
    };
    for (const item of list) {
      const from = byId.get(item.from);
      if (!from) throw new Error(`${srcLabId} 에 스텝 ${item.from} 이 없어요.`);
      const id = item.id ?? item.from;
      if (this.redo) {
        if (id > this.redo.to) throw new StopCapture();
        if (id < this.redo.from) continue;
      } else if (this.resuming && this.completed.has(id)) continue;
      this.resuming = false;
      const step = JSON.parse(JSON.stringify(from));
      step.id = id;
      if (item.title) step.title = item.title;
      if (item.url) step.url = item.url;
      if (item.body) step.body = item.body;
      for (const a of step.actions) {
        a.img = take(a.img);
        if (a.wait?.img) a.wait.img = take(a.wait.img);
        if (a.choices?.selectedImg) a.choices.selectedImg = take(a.choices.selectedImg);
        if (a.scroll?.img) a.scroll.img = take(a.scroll.img);
      }
      item.edit?.(step);
      const at = this.section.steps.findIndex((s) => s.id === id);
      if (at >= 0) this.section.steps[at] = step;
      else this.section.steps.push(step);
      this.completed.add(id);
      this.flush();
      this.log(`  ⤓ ${id} ← ${srcLabId}/${item.from} "${step.title}" (액션 ${step.actions.length}, 프레임 ${copied.size})`);
    }
    this.pending = null;
    return frames;
  }

  /**
   * 현재 화면(다음 액션의 BEFORE 프레임)을 합성(편집)합니다. 사용자가 허용한 범위(협업자 아이콘 등)에만 쓰고,
   * 어떤 프레임을 왜 편집했는지 섹션에 기록해 lab.json meta 와 EXPLORATION 에 남겨요. fn(file) 은 프라이버시 처리가 끝난 PNG 를 제자리에서 고쳐요.
   */
  async synthesize(fn, { kind, reason }) {
    const frame = await this.currentFrame();
    await fn(frame.file);
    (this.section._synth ??= []).push({ img: frame.rel, kind, reason });
    this.log(`    ✎ 합성(${kind}): ${frame.rel}`);
    this.flush();
  }

  /** 창이 최소화돼 있으면 복구한 뒤 뷰포트 크기 PNG 로 저장. 멈추면(가려짐/최소화) 복구 후 한 번 더 시도 */
  async screenshotTo(file) {
    await ensureVisible(this.browser, this.page, this.pid);
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        await this.page.screenshot({ path: file, type: 'png', animations: 'disabled', caret: 'hide', scale: 'css', timeout: 15000 });
        return;
      } catch (e) {
        if (attempt === 2) throw e;
        this.log('    ! 스크린샷이 멈춰 창을 복구하고 다시 시도해요.');
        await ensureVisible(this.browser, this.page, this.pid, { force: true });
        await sleep(1000);
      }
    }
  }

  /** 영역(clip, 뷰포트 좌표)만 PNG Buffer 로. screenshotTo 와 같이 창이 가려지면 복구 후 다시 시도 */
  async screenshotBuffer(clip) {
    await ensureVisible(this.browser, this.page, this.pid);
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        return await this.page.screenshot({ type: 'png', animations: 'disabled', caret: 'hide', scale: 'css', timeout: 15000, clip });
      } catch (e) {
        if (attempt === 2) throw e;
        this.log('    ! 스크롤 영역 스크린샷이 멈춰 창을 복구하고 다시 시도해요.');
        await ensureVisible(this.browser, this.page, this.pid, { force: true });
        await sleep(1000);
      }
    }
  }

  /** 현재 화면을 뷰포트 크기 PNG 로 저장 */
  async frame() {
    await this.beforeFrame?.(); // 스크립트가 거는 점검(예: 조직 계정이 화면에 보이면 던져서 멈춤) — 프레임을 찍기 직전에 매번 불러요
    await applyPrivacy(this.page, this.privacyExtra);
    await settle(this.page);
    await applyPrivacy(this.page, this.privacyExtra);
    const name = this.nextName();
    const file = join(this.sectionDir, `${name}.png`);
    await this.screenshotTo(file);
    const size = await pngSize(file);
    if (size.w !== this.viewport.w || size.h !== this.viewport.h) {
      throw new Error(`프레임 크기 ${size.w}x${size.h} 가 viewport ${this.viewport.w}x${this.viewport.h} 와 달라요. (창 크기 보정을 다시 하세요: npm run calibrate)`);
    }
    return { name, file, rel: `shots/${name}.png` };
  }

  async currentFrame() {
    if (!this.pending) this.pending = await this.frame();
    return this.pending;
  }

  boxOf(rect) {
    const { w: W, h: H } = this.viewport;
    const x = Math.max(0, Math.floor(rect.x));
    const y = Math.max(0, Math.floor(rect.y));
    const w = Math.min(W - x, Math.ceil(rect.x + rect.width) - x);
    const h = Math.min(H - y, Math.ceil(rect.y + rect.height) - y);
    return [x, y, w, h];
  }
}

/** --redo 범위 뒤의 스텝에 닿으면 던져서 섹션 실행을 멈춰요 (오류가 아니에요) */
export class StopCapture extends Error {
  constructor() {
    super('redo 범위 끝');
    this.name = 'StopCapture';
  }
}

/** --resume 으로 이어 찍을 때, 이미 끝난 스텝 자리에 들어가는 빈 스텝 */
class SkippedStep {
  // 건너뛴 스텝(--resume/--redo)에서도 스크립트가 영역 좌표를 계산하다 멈추지 않게, 빈 영역을 돌려줘요
  async scrollArea() {
    return { skipped: true, result: { contentHeight: 0, box: [0, 0, 0, 0], startAt: 0 }, contentRect: async () => [0, 0, 0, 0], setTop: async () => {} };
  }
  async scroll() {}
  async click() {}
  async input() {}
  async pick() {}
}

class Step {
  constructor(rec, meta) {
    this.rec = rec;
    this.data = { id: meta.id, title: meta.title, url: meta.url ?? displayUrl(rec.page.url()), body: meta.body, actions: [] };
  }

  get page() {
    return this.rec.page;
  }

  /** 대상 요소를 찾고 화면 안에 있게 한 뒤, BEFORE 프레임과 box 를 확정. target 이 [x,y,w,h] 배열이면 고정 좌표(iframe 안의 Word 등) */
  async _prepare(target, o = {}) {
    if (o.scroll) return this._prepareInScroll(target, o);
    if (Array.isArray(target)) {
      const frame = await this.rec.currentFrame();
      const [x, y, w, h] = target;
      return { loc: null, frame, box: this.rec.boxOf({ x, y, width: w, height: h }), center: [x + w / 2, y + h / 2] };
    }
    const loc = (await toLocator(this.page, target)).first();
    await loc.waitFor({ state: 'visible', timeout: o.timeout ?? 30000 });
    const { w: W, h: H } = this.rec.viewport;
    let rect = await loc.boundingBox();
    const inView = rect && rect.x >= 0 && rect.y >= 0 && rect.x + rect.width <= W + 1 && rect.y + rect.height <= H + 1;
    if (!inView) {
      await loc.scrollIntoViewIfNeeded();
      await sleep(400);
      this.rec.invalidate();
      rect = await loc.boundingBox();
    }
    if (o.hover) {
      await loc.hover({ force: o.force });
      await sleep(400);
      this.rec.invalidate();
    }
    // 박스를 재는 일: 메뉴·팝오버·대화상자는 열리는 동안 위치가 움직여요(이전 액션이 남긴 프레임이 그 도중일 수도 있어요).
    // 그래서 ① 박스가 멈출 때까지(250ms 간격 두 번 같게) 기다리고 ② 그 시점의 프레임을 새로 찍고 ③ 찍은 뒤에도 같은 자리인지 다시 재서, 프레임과 박스가 같은 순간의 것이 되게 해요.
    const measure = async () => {
      const r = await loc.boundingBox();
      if (!r || !o.box) return r;
      return typeof o.box === 'function' ? o.box(loc, r) : { x: o.box[0], y: o.box[1], width: o.box[2], height: o.box[3] };
    };
    const same = (a, b) => a && b && ['x', 'y', 'width', 'height'].every((k) => Math.abs(a[k] - b[k]) <= 1);
    let prev = await measure();
    let frame = null;
    for (let attempt = 0; attempt < 8 && !frame; attempt++) {
      await sleep(250);
      const cur = await measure();
      if (!same(prev, cur)) {
        prev = cur;
        continue;
      }
      this.rec.invalidate();
      const shot = await this.rec.currentFrame();
      const post = await measure();
      prev = post;
      if (same(cur, post)) frame = shot;
    }
    if (!frame) {
      this.rec.log(`    ! 박스가 안정되지 않았어요(움직이는 화면?) — 마지막 위치로 기록해요: "${o.label}"`);
      this.rec.invalidate();
      frame = await this.rec.currentFrame();
      prev = (await measure()) ?? prev;
    }
    return { loc, frame, box: this.rec.boxOf(prev) };
  }

  /**
   * 스크롤 영역 안의 대상: BEFORE 프레임은 스크롤하기 전 화면이고, box 는 스크롤 이미지의 **콘텐츠 좌표**예요.
   * 실제 클릭을 위해 영역을 스크롤해서 대상을 화면에 보이게 하지만, 프레임은 이미 찍어 둔 것을 써요.
   */
  async _prepareInScroll(target, o) {
    const region = o.scroll;
    if (!region?.result) throw new Error('scroll 옵션에는 s.scrollArea() 가 돌려준 영역을 넘기세요.');
    const frame = await this.rec.currentFrame();
    const loc = (await toLocator(this.page, target)).first();
    await loc.waitFor({ state: 'visible', timeout: o.timeout ?? 30000 });
    await loc.scrollIntoViewIfNeeded();
    await sleep(350);
    let box = await region.contentRect(loc);
    if (o.box) box = typeof o.box === 'function' ? await o.box(loc, box) : o.box;
    return { loc, frame, box, region };
  }

  /**
   * 이 스텝의 스크롤 영역을 캡처해서 긴 이미지를 저장하고 영역을 돌려줘요. (docs/lab-contract.md "스크롤 캡처")
   * target: 스크롤 요소(선택자/Locator/함수) 또는 null(문서). o: { overlap, maxHeight, seamMax, hide:[css], keepSticky, range:[from,to], startAt:0|'initial'|px, allowClip }
   * 결과는 s.scroll(region, …) 과 s.click(target, { scroll: region, … }) 에 넘겨요.
   * 호출 전 화면(= 베이스 프레임)이 액션 이미지가 되고, 영역 안 픽셀은 플레이어가 긴 이미지로 덮어요.
   */
  async scrollArea(target, o = {}) {
    const rec = this.rec;
    const base = await rec.currentFrame(); // 베이스 프레임(스크롤 전 원래 화면)을 먼저
    await applyPrivacy(this.page, rec.privacyExtra);
    await settle(this.page);
    const region = await ScrollRegion.capture({
      page: this.page,
      target,
      shoot: (clip) => rec.screenshotBuffer(clip),
      beforeShot: () => applyPrivacy(this.page, rec.privacyExtra),
      baseFile: base.file,
      viewport: rec.viewport,
      log: (m) => rec.log(m),
      opts: o,
    });
    const name = rec.nextName();
    writeFileSync(join(rec.sectionDir, `${name}.png`), region.result.png);
    region.img = `shots/${name}.png`;
    region._warn = (m) => rec.log(`    ! ${m}`);
    const c = region.result.meta.capture;
    rec.log(`    ⇵ 스크롤 영역 ${region.result.box.join(',')} · 콘텐츠 ${region.result.contentHeight}px · 프레임 ${c.frames} · 이음새 최대 ${c.seamMaxDiff}${c.aligned ? ` · 자동 정렬 ${c.aligned.length}곳` : ''}${c.hiddenSelectors.length ? ` · 숨김 ${c.hiddenSelectors.length}개` : ''}`);
    return region;
  }

  /**
   * "이 영역이 보일 때까지 스크롤" (kind: scroll). reveal: 보여야 할 대상(선택자/Locator/함수) 또는 콘텐츠 좌표 [x,y,w,h].
   * o: { label, hint, tolerancePx, wait, popup, after, settleMs }. 실제로 페이지를 스크롤해서 그 상태를 다음 프레임으로 저장해요.
   */
  async scroll(region, o) {
    if (!region?.result) throw new Error('s.scroll() 에는 s.scrollArea() 가 돌려준 영역을 넘기세요.');
    const frame = await this.rec.currentFrame();
    const tol = o.tolerancePx ?? 0;
    let reveal;
    if (Array.isArray(o.reveal)) reveal = o.reveal;
    else {
      const loc = (await toLocator(this.page, o.reveal)).first();
      await loc.waitFor({ state: 'attached', timeout: o.timeout ?? 30000 });
      await loc.scrollIntoViewIfNeeded().catch(() => {});
      reveal = await region.contentRect(loc);
      await region.setTop(region.result.startAt + region.result.from); // 측정이 끝났으니 시작 위치로
      await sleep(200);
    }
    const sameRegionBefore = this.data.actions.some((a) => a.scroll?.img === region.img);
    if (!sameRegionBefore && region.revealVisibleAtStart(reveal, tol)) throw new Error(`reveal [${reveal}] 이 시작 위치에서 이미 다 보여요 — 스크롤이 필요 없는 액션이에요(계약 위반). 더 아래/위의 대상을 고르거나 startAt 을 바꾸세요.`);
    const action = { kind: 'scroll', img: frame.rel, label: o.label, hint: o.hint, scroll: region.scrollData(), reveal, ...(tol ? { tolerancePx: tol } : {}) };
    if (o.popup) action.popup = o.popup;
    this.rec.pending = null;
    await region.scrollToReveal(reveal, tol);
    const wait = await this._after(o);
    if (wait) action.wait = wait;
    return this._push(action);
  }

  /** 동작 후: (선택) 생성 중 프레임 → 결과 프레임을 다음 BEFORE 프레임으로 저장 */
  async _after(o = {}) {
    let wait;
    if (o.wait) {
      await sleep(o.wait.afterMs ?? 1500);
      const busy = await this.rec.frame();
      wait = { img: busy.rel, ms: o.wait.ms ?? 2500, ...(o.wait.label ? { label: o.wait.label } : {}) };
      if (o.wait.until) await o.wait.until(this.page);
    }
    if (o.after) await o.after(this.page);
    await sleep(o.settleMs ?? 300);
    this.rec.pending = await this.rec.frame();
    return wait;
  }

  _push(action) {
    this.data.actions.push(action);
    this.rec.flush();
    const where = action.box ? ` box=[${action.box.join(',')}]` : ` reveal=[${action.reveal.join(',')}]`;
    this.rec.log(`  ✔ ${this.data.id}.${this.data.actions.length} ${action.kind} "${action.label}"${where}${action.scroll ? ' +scroll' : ''}${action.wait ? ' +wait' : ''}`);
    return action;
  }

  /** 클릭. o: {label, hint, wait:{label,ms,afterMs,until}, after, hover, box, perform, force, settleMs, timeout, scroll(= s.scrollArea 결과: 스크롤 영역 안의 대상, box 는 콘텐츠 좌표)} */
  async click(target, o) {
    const { loc, frame, box, center } = await this._prepare(target, o);
    const action = { kind: 'click', img: frame.rel, box, label: o.label, hint: o.hint };
    if (o.scroll) action.scroll = o.scroll.scrollData();
    if (o.popup) action.popup = o.popup; // 액션 직후 알림 카드로 뜨는 설명 (클라이언트 전용)
    this.rec.pending = null;
    if (o.perform) await o.perform(loc, this.page);
    else if (!loc) await this.page.mouse.click(center[0], center[1]);
    else await loc.click({ timeout: o.timeout ?? 30000, force: o.force });
    const wait = await this._after(o);
    if (wait) action.wait = wait;
    return this._push(action);
  }

  /** 입력. 실제로 글자를 쳐서 넣고, lab.json 에는 기대값(value)과 match 방식을 기록. o.keysBefore: 입력 전에 누를 키들 */
  async input(target, text, o) {
    const { loc, frame, box, center } = await this._prepare(target, o);
    const action = { kind: 'input', img: frame.rel, box, label: o.label, hint: o.hint, value: o.value ?? text, match: o.match ?? 'normalized' }; // o.value: 학습자에게 보이는 기대값(앞뒤 공백 없이)이 실제로 친 글자와 다를 때
    if (o.popup) action.popup = o.popup;
    this.rec.pending = null;
    if (o.noClick) await sleep(o.preDelay ?? 800);
    else if (loc) await loc.click();
    else await this.page.mouse.click(center[0], center[1]);
    for (const key of o.keysBefore ?? []) await this.page.keyboard.press(key);
    if (o.fill && loc) await loc.fill(text);
    else if (o.paste) {
      // 학습자가 복사 블록을 복사해 붙여 넣는 것과 같게: 포커스된 입력칸에 붙여넣기 이벤트를 보내요 (직접 치면 "- " 같은 글머리 서식이 자동으로 바뀌어요)
      await this.page.evaluate((t) => {
        const dt = new DataTransfer();
        dt.setData('text/plain', t);
        document.activeElement.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
      }, text);
    } else {
      // 여러 줄 글은 줄 사이를 Shift+Enter 로 이어 쳐요 (Enter 는 채팅 입력창에서 보내기라서)
      const lines = String(text).split('\n');
      for (let i = 0; i < lines.length; i++) {
        if (i) await this.page.keyboard.press('Shift+Enter');
        if (lines[i]) await this.page.keyboard.type(lines[i], { delay: o.typeDelay ?? 12 });
      }
    }
    for (const key of o.keysAfter ?? []) await this.page.keyboard.press(key);
    const wait = await this._after(o);
    if (wait) action.wait = wait;
    return this._push(action);
  }

  /**
   * 실제 OS 대화상자로 파일/폴더 고르기. 액션 2개(트리거 클릭 → 대화상자에서 선택)를 기록해요.
   * o: { kind:'file'|'folder', trigger, triggerLabel, triggerHint, dir, name, label, hint,
   *      targetText, confirmLabel, maxDecoys, after }
   *  - dir: 대화상자를 먼저 이동시킬 폴더(샘플 폴더). name: 고를 파일/폴더 이름.
   */
  async pick(o) {
    const rec = this.rec;
    await rec.lockWindow(); // 영역/창 상태 갱신 (최소화 복구 포함)
    const region = rec.region;
    if (!region) throw new Error('rec.lockWindow() 를 먼저 호출하세요.');
    const kind = o.kind ?? 'file';

    await applyPrivacy(this.page, rec.privacyExtra);
    const { loc, frame, box } = await this._prepare(o.trigger, { timeout: o.timeout });
    this._push({ kind: 'click', img: frame.rel, box, label: o.triggerLabel, hint: o.triggerHint });
    rec.pending = null;

    // 1) 실제 클릭 → 진짜 OS 대화상자가 열려요 (파일 선택기를 가로채지 않음)
    await ensureVisible(rec.browser, rec.page, rec.pid);
    await loc.click({ timeout: o.timeout ?? 30000 });
    let dlg = null;
    for (let i = 0; i < 50 && !dlg; i++) {
      await sleep(300);
      dlg = await win('dialog-find', { owner: region.top.hwnd });
      if (!dlg && i % 8 === 7) await ensureVisible(rec.browser, rec.page, rec.pid);
    }
    if (!dlg) throw new Error('OS 파일/폴더 대화상자가 열리지 않았어요.');

    // 2) 캡처 영역 가운데로 옮기고, 깨끗한 샘플 폴더로 이동
    const dw = Math.min(dlg.w, region.w - 40);
    const dh = Math.min(dlg.h, region.h - 40);
    const dx = region.x + Math.round((region.w - dw) / 2);
    const dy = region.y + Math.round((region.h - dh) / 2);
    await win('move', { hwnd: dlg.hwnd, x: dx, y: dy, w: dw, h: dh });
    if (kind === 'folder') await win('dialog-goto', { owner: region.top.hwnd, path: o.dir });
    else await win('dialog-set-path', { owner: region.top.hwnd, path: o.dir });
    await sleep(1500);
    // 이전에 골랐던 이름이 입력칸에 남아 있으면 지워서 깨끗한 상태로 캡처
    await win('dialog-set-path', { owner: region.top.hwnd, path: '', noconfirm: true });
    await sleep(500);

    const rel = (r) => ({ x: r.x - region.x, y: r.y - region.y, w: r.w, h: r.h });
    const boxOfRel = (r) => {
      const q = rel(r);
      return rec.boxOf({ x: q.x, y: q.y, width: q.w, height: q.h });
    };
    // UI Automation 은 가로로 스크롤되는 목록의 행 전체 폭(대화상자 밖까지)을 줘요. 눈에 보이는 대화상자 안쪽 영역과 겹치는 부분만 핫스팟으로 써요.
    const clip = (r, ...bounds) => {
      let [x1, y1, x2, y2] = [r.x, r.y, r.x + r.w, r.y + r.h];
      for (const b of bounds.filter(Boolean)) [x1, y1, x2, y2] = [Math.max(x1, b.x), Math.max(y1, b.y), Math.min(x2, b.x + b.w), Math.min(y2, b.y + b.h)];
      if (x2 <= x1 || y2 <= y1) return null;
      return { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
    };
    const clipBox = (r, info, what, ...extra) => {
      const c = clip(r, info.frame, ...extra);
      if (!c) throw new Error(`${what} 이(가) 대화상자 밖에 있어요.`);
      return boxOfRel(c);
    };
    const frameBox = (info) => boxOfRel(info.frame);
    const shoot = async (tag) => {
      // 캡처 직전에 창이 움직이지 않았는지 확인 (알림/사용자 조작으로 최소화되었다 복구되면 위치가 달라질 수 있어요)
      const now = await contentRect(rec.pid, rec.windowMetrics);
      if (now.x !== region.x || now.y !== region.y) {
        await win('dialog-cancel', { owner: region.top.hwnd }).catch(() => {});
        throw new Error(`캡처 중에 Edge 창이 움직였어요 (${region.x}, ${region.y}) → (${now.x}, ${now.y}). 다시 실행하세요(--resume).`);
      }
      const info = await win('dialog-info', { owner: region.top.hwnd });
      if (info.error) throw new Error('대화상자 정보를 읽지 못했어요.');
      const masks = [info.navPane, info.crumb, ...(info.address ?? []).map((a) => a.rect)].filter(Boolean).map(rel);
      const exclude = [{ x: info.dialog.x - region.x - 60, y: info.dialog.y - region.y - 60, w: info.dialog.w + 120, h: info.dialog.h + 120 }];
      const name = rec.nextName();
      const file = join(rec.sectionDir, `${name}.png`);
      let diff = 0;
      for (let attempt = 0; attempt < 4; attempt++) {
        await win('capture', { x: region.x, y: region.y, w: region.w, h: region.h, out: file });
        await blurRegions(file, masks);
        diff = await meanDiffOutside(file, frame.file, exclude);
        if (diff < 10) break;
        await sleep(800);
      }
      if (diff >= 10) {
        const msg = `OS 캡처(${tag})가 페이지와 많이 달라요(평균 오차 ${diff.toFixed(1)}). 다른 창이 가리지 않았는지 확인하세요.`;
        rec.log(`    ! ${msg}`);
        rec.warnings.push(msg);
      }
      return { name, file, rel: `shots/${name}.png`, info };
    };

    const d1 = await shoot('dialog');
    const items = d1.info.items;
    const target = items.find((it) => it.name === o.name) ?? items.find((it) => it.name === stripExt(o.name)) ?? items.find((it) => stripExt(it.name) === stripExt(o.name));
    if (!target) throw new Error(`대화상자에서 "${o.name}" 항목을 찾지 못했어요. 보이는 항목: ${items.map((i) => i.name).join(', ')}`);
    const decoys = items
      .filter((it) => it !== target)
      .slice(0, o.maxDecoys ?? 3)
      .map((it) => ({ box: clipBox(it.rect, d1.info, `방해 항목 "${it.name}"`, d1.info.itemsRect), label: it.name }))
      .filter((d) => d.box[2] > 0 && d.box[3] > 0);
    const targetBox = clipBox(target.rect, d1.info, `대상 항목 "${target.name}"`, d1.info.itemsRect);

    // 3) 실제 마우스로 항목 선택 → 선택된 모습 캡처
    await win('dialog-select', { owner: region.top.hwnd, name: target.name });
    await sleep(700);
    const d2 = await shoot('selected');
    const ok = d2.info.ok;

    const action = {
      kind: kind === 'folder' ? 'folderpick' : 'filepick',
      img: d1.rel,
      box: targetBox,
      label: o.label,
      hint: o.hint,
      choices: {
        target: o.targetText ?? o.name,
        selectedImg: d2.rel,
        confirm: { box: clipBox(ok.rect, d2.info, '확인 버튼'), label: o.confirmLabel ?? ok.name.replace(/\(.\)/, '') },
        ...(decoys.length ? { decoys } : {}),
      },
      // finalize 가 박스가 대화상자 밖으로 나가지 않았는지 다시 검사하고 lab.json 에는 넣지 않아요
      _dialog: { img: frameBox(d1.info), selected: frameBox(d2.info) },
    };
    assertInsideDialog(action);

    // 4) 확인 → 진짜로 선택이 완료되어 웹 앱이 업로드를 진행
    await win('dialog-confirm', { owner: region.top.hwnd });
    for (let i = 0; i < 20; i++) {
      await sleep(300);
      if (!(await win('dialog-find', { owner: region.top.hwnd }))) break;
    }
    if (o.after) await o.after(this.page);
    await sleep(o.settleMs ?? 1500);
    rec.pending = await rec.frame();
    return this._push(action);
  }
}
