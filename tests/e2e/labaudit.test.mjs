// Quality gate for published labs (+ the synthetic e2e-intro lab for intro screens and explanation blocks), in the real player: static checks (lib/labcheck.mjs),
// file-dialog hotspots inside the OS dialog (pixels), the copy → clipboard → paste → pass replay for every input action, layout at every width.
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { matchInput } from '../../assets/player/model.js';
import { launchBrowser } from './lib/env.mjs';
import { FIXTURE_LABS, FIXTURE_LAB_IDS, ROOT, startSite } from './lib/site.mjs';
import { auditLab } from './lib/labcheck.mjs';
import { blockTargets, measureLayout, measurePopup, openPopupAt, openSoloAt, openTarget, popupTargets } from './lib/layoutcheck.mjs';
import { measureOverflow } from './lib/overflow.mjs';
import { counters, flatActions, loadLabFile } from './lib/ui.mjs';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const index = JSON.parse(readFileSync(join(ROOT, 'labs', 'index.json'), 'utf8'));
const published = index.labs.filter((l) => l.status === 'published' && !l.game).map((l) => l.id); // a game challenge has no screenshots to audit (tests/build/game-challenge.test.mjs checks its folder)
const audited = [...published, ...FIXTURE_LAB_IDS.filter((id) => id === 'e2e-intro')];

let site;
let browser;
before(async () => {
  site = await startSite({ fixtures: true });
  browser = await launchBrowser();
});
after(async () => {
  await Promise.race([browser?.close(), new Promise((resolve) => setTimeout(resolve, 5000))]);
  site?.close();
});

async function newPage({ width = 1600, height = 1000 } = {}) {
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1 });
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: site.base });
  await context.route('https://cdn.jsdelivr.net/**', (route) => route.fulfill({ status: 200, contentType: 'text/css', body: '' }));
  context.setDefaultTimeout(30000);
  const page = await context.newPage();
  return { context, page };
}

for (const labId of audited) {
  const lab = loadLabFile(labId);
  const flat = flatActions(lab);

  describe(`lab ${labId}: content audit`, () => {
    it('files, boxes, hints, copy blocks, characters and tone are clean', () => {
      const result = auditLab(lab, labId, { root: FIXTURE_LAB_IDS.includes(labId) ? FIXTURE_LABS : join(ROOT, 'labs') });
      assert.deepEqual(result.problems, [], `\n${result.problems.join('\n')}`);
      assert.deepEqual(result.missing, []);
      if (result.unused.length) console.log(`  (참고) 랩에서 쓰이지 않는 캡처: ${result.unused.join(', ')}`);
      assert.equal(result.stat.actions, flat.length);
    });

    it('synthesized frames are recorded in meta.synthesized and mentioned to the learner', () => {
      const recorded = lab.meta?.synthesized ?? [];
      for (const s of recorded) {
        const hit = flat.find((f) => f.action.img === s.img);
        assert.ok(hit, `${s.img} 는 합성 프레임으로 기록됐지만 랩에서 쓰이지 않아요`);
        const step = lab.sections.flatMap((x) => x.steps).find((t) => t.id === hit.stepId);
        const text = step.body.map((b) => b.html ?? b.text ?? '').join(' ');
        assert.match(text, /합성/, `${s.img} (${hit.stepId}): 학습자에게 합성 화면이라는 안내가 없어요`);
      }
    });
  });

  describe(`lab ${labId}: file dialogs are real dialogs`, () => {
    it('every file-dialog hotspot (target, decoys, confirm) lies on the dark OS dialog, flush with its right edge', async () => {
      const { context, page } = await newPage();
      await page.goto(`${site.base}/index.html`);
      const picks = flat.filter((f) => f.action.kind === 'filepick');
      const rows = await page.evaluate(
        async ({ base, labId, picks }) => {
          const load = (src) => new Promise((resolve, reject) => { const img = new Image(); img.onload = () => resolve(img); img.onerror = () => reject(new Error(src)); img.src = src; });
          const out = [];
          const grab = async (src) => {
            const img = await load(`${base}/labs/${labId}/${src}`);
            const canvas = document.createElement('canvas');
            canvas.width = img.naturalWidth;
            canvas.height = img.naturalHeight;
            const ctx = canvas.getContext('2d', { willReadFrequently: true });
            ctx.drawImage(img, 0, 0);
            return (x, y) => {
              const [r, g, b] = ctx.getImageData(Math.round(x), Math.round(y), 1, 1).data;
              return 0.2126 * r + 0.7152 * g + 0.0722 * b;
            };
          };
          for (const f of picks) {
            const luma = await grab(f.action.img);
            const sel = await grab(f.action.choices.selectedImg);
            const boxes = [{ what: 'target', box: f.action.box }, ...(f.action.choices.decoys ?? []).map((d) => ({ what: `decoy ${d.label}`, box: d.box }))];
            for (const { what, box } of boxes) {
              const [x, y, w, h] = box;
              const corners = [[x + 4, y + 4], [x + w - 4, y + 4], [x + 4, y + h - 4], [x + w - 4, y + h - 4]].map(([cx, cyy]) => luma(cx, cyy));
              // distance from the box's right edge to the dialog's right edge, measured on the dark row background (text-free lines)
              const reach = (yy) => { let e = x + w - 3; while (e < 1599 && luma(e, yy) < 110) e++; return e - (x + w); };
              out.push({ g: f.g, what, corners, slack: Math.max(reach(y + 4), reach(y + h - 4)) });
            }
            const [cx, cy, cw, ch] = f.action.choices.confirm.box;
            out.push({ g: f.g, what: 'confirm', corners: [sel(cx + cw / 2, cy + ch / 2), sel(cx + 6, cy + ch / 2), sel(cx + cw - 6, cy + ch / 2)], slack: 0 });
          }
          return out;
        },
        { base: site.base, labId, picks: picks.map((f) => ({ g: f.g, action: f.action })) },
      );
      await context.close();
      assert.ok(rows.length >= picks.length * 3, 'checked at least target + decoys + confirm for every file dialog');
      const bad = rows.filter((r) => r.corners.some((l) => l > 110) || r.slack > 6);
      assert.deepEqual(bad, [], `대화상자(어두운 영역) 밖으로 나갔거나 오른쪽 끝에서 6px 넘게 모자란 박스:\n${JSON.stringify(bad)}`);
    });
  });

  describe(`lab ${labId}: guide and captured screen never stick out, clip or cover the hotspot`, () => {
    // the heaviest steps (long text, copy blocks, many actions) are the ones that overflow first
    const weight = (step) => step.body.reduce((n, b) => n + (b.html ?? b.text ?? (b.items ?? []).join('')).length, 0) + step.actions.length * 60;
    const heavy = lab.sections
      .flatMap((s) => s.steps)
      .sort((a, b) => weight(b) - weight(a))
      .slice(0, 5)
      .flatMap((step) => {
        // kind "scroll" 은 누를 핫스팟이 없어서(스크롤 창만 있어요) 레이아웃 점검 대상에서 제외하고 같은 스텝의 마지막 클릭/입력을 써요
        const last = flat.filter((f) => f.stepId === step.id && f.action.kind !== 'scroll').at(-1);
        return last ? [last] : [];
      });
    const picks = [...new Map([...heavy, ...flat.filter((f) => f.action.kind === 'filepick').slice(0, 1)].map((f) => [f.g, f])).values()];
    const SIZES = [
      { width: 1280, height: 720 },
      { width: 1440, height: 900 },
      { width: 820, height: 1180 },
      { width: 390, height: 844 },
    ];
    for (const size of SIZES) {
      it(`${size.width}x${size.height}: ${picks.length} heaviest steps`, async () => {
        const { context, page } = await newPage(size);
        try {
          const problems = [];
          for (const f of picks) {
            await openSoloAt(page, site.base, labId, lab, flat, f.g);
            await page.waitForFunction(() => document.querySelector('.pl [data-pl="hotspot"]') && document.querySelector('.pl [data-pl="viewport"] img')?.complete);
            await page.waitForTimeout(300);
            const result = await page.evaluate(measureLayout, { allowGuideScroll: true });
            for (const p of result.problems) problems.push(`${f.stepId}/${f.ai}: ${p}`);
          }
          assert.deepEqual(problems, []);
        } finally {
          await context.close();
        }
      });
    }
  });

  /* section intro screens + steps with compare/cards/flow blocks (+ the read-only review of an intro), every width, light and dark */
  const targets = blockTargets(lab, flat);
  describe(`lab ${labId}: intro screens and explanation blocks never stick out, clip or overlap`, { skip: targets.length ? false : '이 랩에는 섹션 소개/설명 블록이 없어요' }, () => {
    const SIZES = [1920, 1440, 1280, 1024, 820, 390];
    for (const width of SIZES) {
      it(`${width}px (${targets.length} screens × light/dark)`, async () => {
        const { context, page } = await newPage({ width, height: width < 700 ? 844 : 900 });
        try {
          const problems = [];
          for (const t of targets) {
            await openTarget(page, site.base, labId, lab, flat, t);
            for (const scheme of ['light', 'dark']) {
              await page.emulateMedia({ colorScheme: scheme });
              await page.waitForTimeout(150);
              const { violations } = await page.evaluate(measureOverflow);
              for (const v of violations) problems.push(`${t.label} ${scheme} [${v.kind}] ${v.what} — ${v.detail}`);
              if (t.kind === 'blocks') {
                const { problems: layout } = await page.evaluate(measureLayout, { allowGuideScroll: true });
                for (const p of layout) problems.push(`${t.label} ${scheme} ${p}`);
                // a block that is cramped in the guide opens full size in a dialog (not offered on phones); that dialog must not overflow either
                const zoom = page.locator('.pl-guide .pl-blk__zoom:visible');
                const blockWidth = await page.evaluate(() => document.querySelector('.pl-guide .pl-blk')?.getBoundingClientRect().width ?? 0);
                const narrowBlock = blockWidth > 0 && blockWidth < 520; // 0 = the phone/tablet sheet is collapsed (peek): the block is not shown
                if (width <= 700 || !narrowBlock) {
                  if ((await zoom.count()) !== 0) problems.push(`${t.label} ${scheme} 폰이거나 블록이 충분히 넓으면 "크게 보기"가 없어야 해요`);
                } else if ((await zoom.count()) === 0) {
                  problems.push(`${t.label} ${scheme} 좁은 가이드에서 "크게 보기"가 보여야 해요`);
                } else {
                  await zoom.first().click();
                  await page.locator('.hl-modal .pl-blk').first().waitFor();
                  await page.waitForTimeout(150);
                  const box = await page.locator('.hl-modal__panel').boundingBox();
                  if (box.width < 520) problems.push(`${t.label} ${scheme} 크게 보기 대화상자가 너무 좁아요 (${Math.round(box.width)}px)`);
                  const dlg = await page.evaluate(measureOverflow);
                  for (const v of dlg.violations) problems.push(`${t.label} ${scheme} 크게 보기 [${v.kind}] ${v.what} — ${v.detail}`);
                  await page.keyboard.press('Escape');
                  await page.locator('.hl-modal').waitFor({ state: 'detached' });
                }
              }
            }
          }
          assert.deepEqual(problems, [], `\n${problems.slice(0, 30).join('\n')}`);
        } finally {
          await context.close();
        }
      });
    }
  });

  /* action popups (action.popup): the card/sheet fits the window, its confirm button is reachable, nothing sticks out or overlaps — long text included (e2e-intro) */
  const popups = popupTargets(flat);
  describe(`lab ${labId}: action popups fit the window at every width, light and dark`, { skip: popups.length ? false : '이 랩에는 액션 팝업이 없어요' }, () => {
    for (const width of [1920, 1440, 1280, 1024, 820, 640, 390, 360]) {
      it(`${width}px (${popups.length} popups × light/dark)`, async () => {
        const { context, page } = await newPage({ width, height: width < 700 ? 844 : 900 });
        try {
          const problems = [];
          for (const t of popups) {
            await openPopupAt(page, site.base, labId, lab, flat, t);
            for (const scheme of ['light', 'dark']) {
              await page.emulateMedia({ colorScheme: scheme });
              await page.waitForTimeout(150);
              const { violations } = await page.evaluate(measureOverflow);
              for (const v of violations) problems.push(`${t.label} ${scheme} [${v.kind}] ${v.what} — ${v.detail}`);
              for (const p of await page.evaluate(measurePopup)) problems.push(`${t.label} ${scheme} ${p}`);
            }
            const [done, misses] = await page.evaluate(() => [document.querySelector('.pl')?.dataset.done, document.querySelector('[data-pl="misses"] b')?.textContent]);
            if (Number(done) !== t.g + 1 || Number(misses) !== 0) problems.push(`${t.label} 팝업이 진행/오답에 영향을 줬어요 (done ${done}, 오답 ${misses})`);
          }
          assert.deepEqual(problems, [], `\n${problems.slice(0, 30).join('\n')}`);
        } finally {
          await context.close();
        }
      });
    }
  });

  describe(`lab ${labId}: copy → clipboard → paste passes every input action`, () => {
    const inputs = flat.filter((f) => f.action.kind === 'input');
    for (const f of inputs) {
      it(`#${f.g} ${f.stepId}/${f.ai} "${f.action.label}" (${f.action.match ?? 'normalized'})`, async () => {
        const { context, page } = await newPage();
        try {
          await page.goto(`${site.base}/tests/player/embed.html?lab=${labId}&start=${f.g}`, { waitUntil: 'domcontentloaded' });
          await page.locator('[data-act="start-section"]').click({ timeout: 2500 }).catch(() => {}); // a section intro comes first when this input opens a section
          const field = page.locator('.pl [data-pl="input"]');
          await field.waitFor({ state: 'visible' });
          await page.waitForFunction(() => document.querySelector('.pl [data-pl="viewport"] img')?.complete);

          // 1) a wrong answer is a miss; the second one brings the hint of this action
          const wrong = f.action.match === 'contains' ? '전혀 다른 문장이에요' : `${f.action.value.slice(0, Math.max(1, f.action.value.length - 3))}틀림`;
          assert.equal(matchInput(f.action, wrong), false, 'test premise: the wrong text must not match');
          await field.fill(wrong);
          await field.press(f.action.box[3] >= 110 ? 'Control+Enter' : 'Enter');
          await page.waitForFunction(() => Number(document.querySelector('[data-pl="misses"] b')?.textContent) >= 1);
          await field.press(f.action.box[3] >= 110 ? 'Control+Enter' : 'Enter');
          await page.waitForFunction(() => Number(document.querySelector('[data-pl="misses"] b')?.textContent) >= 2);
          assert.equal((await counters(page)).misses, 2);
          assert.equal(await page.locator('.pl-hint__box p').textContent(), f.action.hint, '오답 2번째에 이 액션의 힌트가 보여야 해요');

          // 2) the copy button of the guide puts exactly the block text on the clipboard
          const buttons = await page.locator('.pl-guide [data-pl="copyblock"] [data-act="copy"]').evaluateAll((nodes) => nodes.map((n) => n.dataset.copy));
          const text = buttons.find((t) => matchInput(f.action, t));
          assert.ok(text, `복사 버튼 문구 ${JSON.stringify(buttons)} 중 이 입력을 통과하는 것이 없어요`);
          const copyButton = page.locator('.pl-guide [data-pl="copyblock"] [data-act="copy"]').nth(buttons.indexOf(text));
          await copyButton.click();
          await page.waitForFunction(async (want) => (await navigator.clipboard.readText()) === want, text);

          // 3) paste it into the field: no Enter needed, the player checks pasted text
          await field.fill('');
          await field.focus();
          await page.keyboard.press('Control+V');
          const next = flat[f.g + 1];
          if (next && next.sectionId === f.sectionId) await page.waitForFunction((n) => document.querySelector('.pl')?.dataset.done === String(n), f.g + 1, { timeout: 8000 });
          else await page.waitForFunction((n) => document.querySelector('.pl')?.dataset.done === String(n) && document.querySelector('.pl')?.dataset.phase !== 'play', f.g + 1, { timeout: 8000 });
        } finally {
          await context.close();
        }
      });
    }
  });
}
