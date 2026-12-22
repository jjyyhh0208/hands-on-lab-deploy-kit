// Visual + geometry review of a real lab in the real player (npm run lab-review [-- <labId>] [--out <dir>]):
//   1) contact sheets of every captured frame with the click areas drawn on top (red = target, green = confirm, orange = decoys)
//   2) hotspot geometry for every action on desktop and on a 390px phone (inside the picture? big enough to tap?)
//   3) player screenshots of the interesting steps (file dialogs, wait frames, inputs) in light/dark and on mobile
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { launchBrowser } from './lib/env.mjs';
import { ROOT, startSite } from './lib/site.mjs';
import { clickAt, flatActions, hit, loadLabFile, readyHotspot, waitImg } from './lib/ui.mjs';

const args = process.argv.slice(2);
const labId = args.find((a) => !a.startsWith('--')) ?? 'copilot-superapp';
const at = args.indexOf('--out');
const OUT = at > -1 ? args[at + 1] : join(ROOT, '.tmp', 'lab-review');
mkdirSync(OUT, { recursive: true });

const lab = loadLabFile(labId);
const flat = flatActions(lab);
const VP = lab.viewport;
const site = await startSite({ fixtures: false });
const browser = await launchBrowser();
const embed = (g) => `${site.base}/tests/player/embed.html?lab=${labId}&start=${g}`;

async function newPage(viewport, scheme = 'light') {
  const context = await browser.newContext({ viewport, colorScheme: scheme, deviceScaleFactor: 1 });
  await context.route('https://cdn.jsdelivr.net/**', (route) => route.fulfill({ status: 200, contentType: 'text/css', body: '' }));
  const page = await context.newPage();
  page.setDefaultTimeout(30000);
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(e.message));
  return { context, page };
}

/* ───────── 1) contact sheets ───────── */
{
  const tiles = [];
  for (const f of flat) {
    const a = f.action;
    // 스크롤 영역이 있으면 box/reveal 은 콘텐츠 좌표라서 뷰포트 프레임에는 창(scroll.box)만 그리고, 긴 이미지는 아래 "scroll sheets" 에서 따로 봐요.
    tiles.push({ title: `#${f.g} ${f.stepId}/${f.ai} ${a.kind}${a.scroll ? '+scroll' : ''}${a.wait ? '+wait' : ''}`, img: a.img, box: a.scroll ? undefined : a.box, window: a.scroll?.box, confirm: a.choices?.confirm?.box, decoys: (a.choices?.decoys ?? []).map((d) => d.box), label: a.label });
    if (a.choices?.selectedImg) tiles.push({ title: `#${f.g} ${f.stepId}/${f.ai} selected`, img: a.choices.selectedImg, box: a.choices.confirm.box, label: a.choices.confirm.label, confirmOnly: true });
    if (a.wait) tiles.push({ title: `#${f.g} ${f.stepId}/${f.ai} wait: ${a.wait.label}`, img: a.wait.img, label: 'wait frame' });
  }
  const { page, context } = await newPage({ width: 800, height: 600 });
  await page.goto(`${site.base}/index.html`);
  const COLS = 4;
  const ROWS = 3;
  const W = 360;
  const H = Math.round((W * VP.h) / VP.w);
  const perSheet = COLS * ROWS;
  const sheets = Math.ceil(tiles.length / perSheet);
  for (let s = 0; s < sheets; s++) {
    const slice = tiles.slice(s * perSheet, (s + 1) * perSheet);
    const data = await page.evaluate(
      async ({ slice, COLS, W, H, base, labId, VP }) => {
        const canvas = document.createElement('canvas');
        canvas.width = COLS * W;
        canvas.height = Math.ceil(slice.length / COLS) * (H + 18);
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        const load = (src) =>
          new Promise((resolve, reject) => {
            const img = new Image();
            img.onload = () => resolve(img);
            img.onerror = () => reject(new Error(src));
            img.src = src;
          });
        const k = W / VP.w;
        for (let i = 0; i < slice.length; i++) {
          const t = slice[i];
          const x = (i % COLS) * W;
          const y = Math.floor(i / COLS) * (H + 18);
          const img = await load(`${base}/labs/${labId}/${t.img}`);
          ctx.drawImage(img, x, y + 18, W, H);
          ctx.fillStyle = '#0b1b3f';
          ctx.font = '11px sans-serif';
          ctx.fillText(`${t.title}${t.label ? ` — ${t.label}` : ''}`.slice(0, 70), x + 3, y + 12);
          const rect = (box, color, dash) => {
            ctx.setLineDash(dash ? [4, 3] : []);
            ctx.strokeStyle = color;
            ctx.lineWidth = 2;
            ctx.strokeRect(x + box[0] * k, y + 18 + box[1] * k, box[2] * k, box[3] * k);
          };
          for (const d of t.decoys ?? []) rect(d, '#f59e0b', true);
          if (t.window) rect(t.window, '#2563eb', true); // 스크롤 창 (이 안은 긴 이미지가 덮어요)
          if (t.box) rect(t.box, t.confirmOnly ? '#16a34a' : '#e11d48');
          if (t.confirm) rect(t.confirm, '#16a34a');
          ctx.setLineDash([]);
          ctx.strokeStyle = '#94a3b8';
          ctx.lineWidth = 1;
          ctx.strokeRect(x + 0.5, y + 18.5, W - 1, H - 1);
        }
        return canvas.toDataURL('image/png').split(',')[1];
      },
      { slice, COLS, W, H, base: site.base, labId, VP },
    );
    writeFileSync(join(OUT, `sheet-${String(s + 1).padStart(2, '0')}.png`), Buffer.from(data, 'base64'));
  }
  await context.close();
  console.log(`✔ contact sheets: ${sheets} (${tiles.length} frames) → ${OUT}`);
}

/* ───────── 1b) zoomed crop sheets: every action cropped around its box (native pixels, no scaling) so small icon boxes can be judged by eye ───────── */
{
  const tiles = [];
  for (const f of flat) {
    const a = f.action;
    const tag = `#${f.g} ${f.stepId}/${f.ai} ${a.kind}`;
    // 스크롤 영역의 대상은 긴 이미지(콘텐츠 좌표)에서 잘라 봐요: click+scroll 은 box, kind scroll 은 reveal
    const region = a.scroll ? { w: a.scroll.box[2], h: a.scroll.contentHeight } : undefined;
    const box = a.scroll ? (a.kind === 'scroll' ? a.reveal : a.box) : a.box;
    tiles.push({ title: tag, img: a.scroll ? a.scroll.img : a.img, box, region, label: a.label, decoys: (a.choices?.decoys ?? []).map((d) => d.box), confirmBoxes: [] });
    if (a.choices?.selectedImg) tiles.push({ title: `${tag} → 열기`, img: a.choices.selectedImg, box: a.choices.confirm.box, label: a.choices.confirm.label, confirmOnly: true });
  }
  const { page, context } = await newPage({ width: 800, height: 600 });
  await page.goto(`${site.base}/index.html`);
  const COLS = 3;
  const TW = 520;
  const TH = 330;
  const perSheet = COLS * 4;
  const sheets = Math.ceil(tiles.length / perSheet);
  for (let s = 0; s < sheets; s++) {
    const slice = tiles.slice(s * perSheet, (s + 1) * perSheet);
    const data = await page.evaluate(
      async ({ slice, COLS, TW, TH, base, labId, VP }) => {
        const rows = Math.ceil(slice.length / COLS);
        const canvas = document.createElement('canvas');
        canvas.width = COLS * TW;
        canvas.height = rows * (TH + 20);
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        const load = (src) => new Promise((resolve, reject) => { const img = new Image(); img.onload = () => resolve(img); img.onerror = () => reject(new Error(src)); img.src = src; });
        for (let i = 0; i < slice.length; i++) {
          const t = slice[i];
          const tx = (i % COLS) * TW;
          const ty = Math.floor(i / COLS) * (TH + 20);
          const img = await load(`${base}/labs/${labId}/${t.img}`);
          const [bx, by, bw, bh] = t.box;
          // region: native scale when the box is small, scaled down only when it does not fit
          const R = t.region ?? VP; // 스크롤 영역이면 긴 이미지의 크기
          const scale = Math.min(1.4, (TW - 24) / bw, (TH - 24) / bh);
          const rw = TW / scale;
          const rh = TH / scale;
          let rx = bx + bw / 2 - rw / 2;
          let ry = by + bh / 2 - rh / 2;
          rx = Math.min(Math.max(0, rx), Math.max(0, R.w - rw));
          ry = Math.min(Math.max(0, ry), Math.max(0, R.h - rh));
          ctx.save();
          ctx.beginPath();
          ctx.rect(tx, ty + 20, TW, TH);
          ctx.clip();
          ctx.imageSmoothingEnabled = true;
          ctx.drawImage(img, rx, ry, rw, rh, tx, ty + 20, TW, TH);
          const rect = (box, color, dash) => {
            ctx.setLineDash(dash ? [5, 3] : []);
            ctx.strokeStyle = color;
            ctx.lineWidth = 2;
            ctx.strokeRect(tx + (box[0] - rx) * scale, ty + 20 + (box[1] - ry) * scale, box[2] * scale, box[3] * scale);
          };
          for (const d of t.decoys ?? []) rect(d, '#f59e0b', true);
          rect(t.box, t.confirmOnly ? '#16a34a' : '#e11d48');
          ctx.restore();
          ctx.fillStyle = '#0b1b3f';
          ctx.font = '12px sans-serif';
          ctx.fillText(`${t.title} — ${t.label} [${bw}x${bh}]`.slice(0, 78), tx + 3, ty + 14);
          ctx.strokeStyle = '#94a3b8';
          ctx.lineWidth = 1;
          ctx.setLineDash([]);
          ctx.strokeRect(tx + 0.5, ty + 20.5, TW - 1, TH - 1);
        }
        return canvas.toDataURL('image/png').split(',')[1];
      },
      { slice, COLS, TW, TH, base: site.base, labId, VP },
    );
    writeFileSync(join(OUT, `crops-${String(s + 1).padStart(2, '0')}.png`), Buffer.from(data, 'base64'));
  }
  await context.close();
  console.log(`✔ crop sheets: ${sheets} (${tiles.length} boxes) → ${OUT}`);
}

/* ───────── 1c) scroll sheets: each long scroll image at half size with the hotspots (red = click box, blue = reveal), the start window (green) and a 500px ruler ───────── */
{
  const regions = new Map();
  for (const f of flat) {
    const sc = f.action.scroll;
    if (!sc) continue;
    const r = regions.get(sc.img) ?? { img: sc.img, w: sc.box[2], h: sc.contentHeight, winH: sc.box[3], startAt: sc.startAt ?? 0, meta: sc.meta?.capture, marks: [] };
    r.marks.push(f.action.kind === 'scroll' ? { box: f.action.reveal, color: '#2563eb', label: `#${f.g} ${f.stepId}/${f.ai} reveal` } : { box: f.action.box, color: '#e11d48', label: `#${f.g} ${f.stepId}/${f.ai} ${f.action.label}` });
    regions.set(sc.img, r);
  }
  if (regions.size) {
    const { page, context } = await newPage({ width: 800, height: 600 });
    await page.goto(`${site.base}/index.html`);
    let n = 0;
    for (const r of regions.values()) {
      n++;
      const data = await page.evaluate(
        async ({ r, base, labId }) => {
          const k = 0.5;
          const img = await new Promise((resolve, reject) => { const i = new Image(); i.onload = () => resolve(i); i.onerror = () => reject(new Error(r.img)); i.src = `${base}/labs/${labId}/${r.img}`; });
          const pad = 150;
          const canvas = document.createElement('canvas');
          canvas.width = Math.round(r.w * k) + pad * 2;
          canvas.height = Math.round(r.h * k) + 24;
          const ctx = canvas.getContext('2d');
          ctx.fillStyle = '#fff';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          ctx.drawImage(img, pad, 24, Math.round(r.w * k), Math.round(r.h * k));
          ctx.font = '11px sans-serif';
          ctx.fillStyle = '#0b1b3f';
          ctx.fillText(`${r.img}  ${r.w}x${r.h}${r.meta ? `  frames ${r.meta.frames} seam ${r.meta.seamMaxDiff}` : ''}`, 4, 14);
          for (let y = 0; y <= r.h; y += 500) {
            ctx.strokeStyle = '#94a3b8';
            ctx.beginPath();
            ctx.moveTo(pad - 8, 24 + y * k);
            ctx.lineTo(pad, 24 + y * k);
            ctx.stroke();
            ctx.fillStyle = '#475569';
            ctx.fillText(`${y}`, pad - 40, 24 + y * k + 4);
          }
          ctx.setLineDash([6, 4]);
          ctx.strokeStyle = '#16a34a';
          ctx.lineWidth = 2;
          ctx.strokeRect(pad, 24 + r.startAt * k, r.w * k, r.winH * k);
          ctx.setLineDash([]);
          for (const m of r.marks) {
            ctx.strokeStyle = m.color;
            ctx.lineWidth = 2;
            ctx.strokeRect(pad + m.box[0] * k, 24 + m.box[1] * k, m.box[2] * k, m.box[3] * k);
            ctx.fillStyle = m.color;
            ctx.fillText(m.label.slice(0, 26), pad + r.w * k + 4, 24 + m.box[1] * k + 10);
          }
          return canvas.toDataURL('image/png').split(',')[1];
        },
        { r, base: site.base, labId },
      );
      writeFileSync(join(OUT, `scroll-${String(n).padStart(2, '0')}.png`), Buffer.from(data, 'base64'));
    }
    await context.close();
    console.log(`✔ scroll sheets: ${regions.size} → ${OUT}`);
  }
}

/* ───────── 2) hotspot geometry ───────── */
/** A section's first action opens on its intro screen (section.intro): press its start button so the captured frame is shown. */
const skipIntro = (page) => page.locator('.pl-screen [data-act="start-section"]').click({ timeout: 2500 }).catch(() => {});
async function geometry(name, viewport) {
  const { page, context } = await newPage(viewport);
  const rows = [];
  for (const f of flat) {
    await page.goto(embed(f.g), { waitUntil: 'domcontentloaded' });
    await skipIntro(page);
    await page.locator('.pl [data-pl="viewport"] img[data-pl="img"]').waitFor();
    await page.waitForFunction(() => document.querySelector('.pl [data-pl="viewport"] img[data-pl="img"]')?.complete);
    // kind "scroll" 은 눌러야 할 핫스팟이 없고 스크롤 창(role="region")이 있어요
    if (f.action.kind === 'scroll') await page.locator('.pl [role="region"][tabindex="0"]').first().waitFor({ timeout: 5000 }).catch(() => {});
    else await readyHotspot(page);
    rows.push({
      g: f.g,
      id: `${f.stepId}/${f.ai}`,
      kind: f.action.kind,
      ...(await page.evaluate(() => {
        const v = document.querySelector('.pl [data-pl="viewport"]').getBoundingClientRect();
        const img = document.querySelector('.pl [data-pl="viewport"] img[data-pl="img"]');
        const scroller = document.querySelector('.pl [role="region"][tabindex="0"]');
        const hs = document.querySelector('.pl [data-pl="hotspot"]');
        const h = hs?.getBoundingClientRect();
        const input = document.querySelector('.pl [data-pl="input"]')?.getBoundingClientRect();
        const sr = scroller?.getBoundingClientRect();
        const r = h ?? input ?? sr;
        // 스크롤 영역 안의 핫스팟은 창 밖(스크롤해야 보이는 곳)에 있을 수 있어서 가로만 비교하고, 스크롤 창은 캡처 안에 있는지 봐요
        const inScroller = !!(hs && scroller && scroller.contains(hs));
        return {
          natural: `${img.naturalWidth}x${img.naturalHeight}`,
          view: `${Math.round(v.width)}x${Math.round(v.height)}`,
          w: r ? Math.round(r.width * 10) / 10 : null,
          h: r ? Math.round(r.height * 10) / 10 : null,
          scroller: !!scroller,
          inScroller,
          inside: r ? (inScroller ? r.left >= sr.left - 1 && r.right <= sr.right + 1 : r.left >= v.left - 1 && r.top >= v.top - 1 && r.right <= v.right + 1 && r.bottom <= v.bottom + 1) : null,
          scrollX: document.documentElement.scrollWidth - innerWidth,
        };
      })),
    });
  }
  await context.close();
  const bad = rows.filter((r) => r.w == null || !r.inside || r.natural !== `${VP.w}x${VP.h}` || (r.kind === 'scroll' && !r.scroller));
  // 스크롤 창은 크기 기준(24px)에서 제외 — 눌러야 할 대상이 아니에요
  const small = rows.filter((r) => r.kind !== 'scroll' && r.w != null && (r.w < 24 || r.h < 24));
  const overflow = rows.filter((r) => r.scrollX > 0);
  writeFileSync(join(OUT, `geometry-${name}.json`), JSON.stringify({ viewport, bad, small, overflow: overflow.length, rows }, null, 1));
  console.log(`${bad.length ? '✖' : '✔'} geometry ${name} ${viewport.width}px: ${rows.length} actions, 이상 ${bad.length}, 24px 미만 ${small.length} (최소 ${Math.min(...rows.map((r) => Math.min(r.w ?? 999, r.h ?? 999)))}px), 가로 넘침 ${overflow.length}`);
  for (const r of bad.slice(0, 10)) console.log('   ', JSON.stringify(r));
  return { bad, small };
}
await geometry('desktop', { width: 1440, height: 900 });
await geometry('mobile', { width: 390, height: 844 });

/* ───────── 3) player screenshots ───────── */
// 랩에 맞춰 자동으로 고른 대표 장면: 첫 액션, 처음 나오는 입력 · 파일 선택 · 대기 프레임 · 스크롤 · 마지막 액션 (특정 랩의 스텝 id 에 묶이지 않아요)
const firstOf = (pred) => flat.find(pred)?.g;
const SHOTS = [
  { name: 'click-first', g: 0 },
  { name: 'input-first', g: firstOf((f) => f.action.kind === 'input') },
  { name: 'filepick-first', g: firstOf((f) => f.action.kind === 'filepick'), pick: true },
  { name: 'wait-first', g: firstOf((f) => f.action.wait && f.action.kind !== 'filepick'), wait: true },
  { name: 'scroll-first', g: firstOf((f) => f.action.kind === 'scroll'), scroll: true },
  { name: 'click-in-scroll', g: firstOf((f) => f.action.kind === 'click' && f.action.scroll) },
  { name: 'last-action', g: flat.length - 1 },
].filter((s) => s.g != null);
const names = (...list) => list.filter((n) => SHOTS.some((s) => s.name === n));

async function shoot(scheme, device, viewport, only) {
  const { page, context } = await newPage(viewport, scheme);
  for (const s of SHOTS.filter((x) => !only || only.includes(x.name))) {
    await page.goto(embed(s.g), { waitUntil: 'domcontentloaded' });
    await skipIntro(page);
    if (s.scroll) await page.locator('.pl [role="region"][tabindex="0"]').first().waitFor({ timeout: 5000 }).catch(() => {});
    else await readyHotspot(page).catch(() => {});
    await page.waitForFunction(() => document.querySelector('.pl [data-pl="viewport"] img[data-pl="img"]')?.complete);
    await page.waitForTimeout(500);
    const file = (suffix = '') => join(OUT, `${device}-${scheme}-${s.name}${suffix}.png`);
    await page.screenshot({ path: file() });
    if (s.scroll) {
      // 스크롤 창을 끝까지 내린 모습 (플레이어가 스크롤 영역을 그리지 않으면 건너뛰어요)
      const moved = await page.evaluate(() => {
        const el = document.querySelector('.pl [role="region"][tabindex="0"]');
        if (!el) return false;
        el.scrollTop = el.scrollHeight;
        return true;
      });
      if (moved) {
        await page.waitForTimeout(400);
        await page.screenshot({ path: file('-scrolled') });
      }
    }
    if (s.pick) {
      const [x, y, w, h] = flat[s.g].action.box;
      await clickAt(page, x + w / 2, y + h / 2, VP);
      await waitImg(page, flat[s.g].action.choices.selectedImg.split('/').pop().replace(/\.\w+$/, ''));
      await readyHotspot(page);
      await page.waitForTimeout(400);
      await page.screenshot({ path: file('-selected') });
    }
    if (s.wait) {
      await hit(page);
      await page.locator('.pl-busy').waitFor({ state: 'visible' });
      await page.waitForTimeout(500);
      await page.screenshot({ path: file('-busy') });
    }
  }
  const errors = page.errors;
  await context.close();
  if (errors.length) console.log(`✖ ${device}-${scheme} 페이지 오류: ${errors.join(' | ')}`);
}
await shoot('light', 'desktop', { width: 1440, height: 900 });
await shoot('dark', 'desktop', { width: 1440, height: 900 }, names('click-first', 'filepick-first', 'wait-first', 'input-first', 'scroll-first'));
await shoot('light', 'mobile', { width: 390, height: 844 }, names('click-first', 'input-first', 'filepick-first', 'wait-first', 'scroll-first'));
await shoot('dark', 'mobile', { width: 390, height: 844 }, names('filepick-first', 'input-first'));
console.log(`✔ player screenshots → ${OUT}`);

await Promise.race([browser.close(), new Promise((resolve) => setTimeout(resolve, 5000))]);
site.close();
process.exit(0);
