// Lab-wide layout audit in the real player (npm run lab-layout-audit [-- <labId>] [--out <dir>] [--quick]):
// every action × window size (1920x1080, 1600x1000, 1440x900, 1280x720, tablet 820, phone 390 fit + touch 2x) in light, plus dark for the first action of every step.
// Reports anything that sticks out, is clipped, overlaps the captured screen, or covers the hotspot. Also saves a screenshot of every problem.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { launchBrowser } from './lib/env.mjs';
import { measureLayout } from './lib/layoutcheck.mjs';
import { ROOT, startSite } from './lib/site.mjs';
import { flatActions, loadLabFile } from './lib/ui.mjs';

const args = process.argv.slice(2);
const labId = args.find((a) => !a.startsWith('--')) ?? 'copilot-superapp';
const at = args.indexOf('--out');
const OUT = at > -1 ? args[at + 1] : join(ROOT, '.tmp', 'layout-audit');
const quick = args.includes('--quick');
const opt = (name) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3).split(',');
const onlySizes = opt('sizes');
const onlySteps = opt('steps');
const allShots = args.includes('--shots');
mkdirSync(OUT, { recursive: true });

const lab = loadLabFile(labId);
const flat = flatActions(lab);
const firstOfStep = flat.filter((f) => f.ai === 0);
const interesting = flat.filter((f) => f.ai === 0 || ['input', 'filepick'].includes(f.action.kind) || f.action.wait);
const pick = (list) => (onlySteps ? list.filter((f) => onlySteps.includes(f.stepId) || onlySteps.includes(`${f.stepId}/${f.ai}`)) : list);

const SIZES = [
  { name: '1920x1080', width: 1920, height: 1080 },
  { name: '1600x1000', width: 1600, height: 1000 },
  { name: '1440x900', width: 1440, height: 900 },
  { name: '1280x720', width: 1280, height: 720 },
  { name: '820x1180', width: 820, height: 1180 },
  { name: '390x844-fit', width: 390, height: 844 },
  { name: '390x844-touch', width: 390, height: 844, touch: true },
].filter((s) => !onlySizes || onlySizes.includes(s.name));

const site = await startSite({ fixtures: false });
const browser = await launchBrowser();
const report = [];
let checked = 0;

async function run(size, scheme, list) {
  const context = await browser.newContext({ viewport: { width: size.width, height: size.height }, colorScheme: scheme, deviceScaleFactor: 1, ...(size.touch ? { hasTouch: true, isMobile: true } : {}) });
  await context.route('https://cdn.jsdelivr.net/**', (r) => r.fulfill({ status: 200, contentType: 'text/css', body: '' }));
  context.setDefaultTimeout(30000);
  const page = await context.newPage();
  for (const f of list) {
    try {
      await page.goto(`${site.base}/lab/?lab=${labId}`, { waitUntil: 'domcontentloaded' });
      await page.evaluate(
        ([key, saved]) => localStorage.setItem(key, JSON.stringify(saved)),
        [`hl.player.solo.v1.${labId}`, { v: 1, version: lab.version, total: flat.length, done: f.g, stats: { ms: 0, misses: 0, hints: 0, sections: {} }, updatedAt: Date.now() }],
      );
      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.locator('.pl-screen [data-act="continue"]').click({ timeout: f.g === 0 ? 2500 : 30000 }).catch((error) => {
        if (f.g !== 0) throw error;
      });
      await page.waitForFunction((isScroll) => (isScroll ? document.querySelector('.pl [role="region"][tabindex="0"]') : document.querySelector('.pl [data-pl="hotspot"]')) && document.querySelector('.pl [data-pl="viewport"] img')?.complete, f.action.kind === 'scroll');
      await page.waitForTimeout(size.touch ? 700 : 250);
      const result = await page.evaluate(measureLayout, { allowGuideScroll: true });
      checked++;
      if (result.problems.length || allShots) {
        const shot = `${size.name}-${scheme}-${f.stepId}-${f.ai}.png`;
        await page.screenshot({ path: join(OUT, shot) });
        report.push({ size: size.name, scheme, g: f.g, step: `${f.stepId}/${f.ai}`, kind: f.action.kind, problems: result.problems, info: result.info, shot });
      } else if (f.g === 0 || f.g === 22) {
        report.push({ size: size.name, scheme, g: f.g, step: `${f.stepId}/${f.ai}`, ok: true, info: result.info });
      }
    } catch (error) {
      report.push({ size: size.name, scheme, g: f.g, step: `${f.stepId}/${f.ai}`, problems: [`측정 실패: ${error.message.split('\n')[0]}`] });
    }
  }
  await context.close();
}

const light = pick(quick ? firstOfStep : interesting);
await Promise.all(SIZES.map((size) => run(size, 'light', light)));
await Promise.all(SIZES.filter((s) => s.width >= 820 || s.touch).map((size) => run(size, 'dark', pick(firstOfStep))));

const bad = report.filter((r) => r.problems?.length);
writeFileSync(join(OUT, 'report.json'), JSON.stringify(report, null, 1));
console.log(`${bad.length ? '✖' : '✔'} 레이아웃 점검 ${checked}회: 문제 ${bad.length}건 → ${OUT}`);
const byProblem = new Map();
for (const r of bad) for (const p of r.problems) byProblem.set(p.replace(/"[^"]*"/g, '"…"').replace(/\d+/g, 'N'), [...(byProblem.get(p.replace(/"[^"]*"/g, '"…"').replace(/\d+/g, 'N')) ?? []), `${r.size}/${r.scheme}/${r.step}`]);
for (const [p, where] of byProblem) console.log(`  - ${p}  (${where.length}곳: ${where.slice(0, 4).join(', ')}${where.length > 4 ? ' …' : ''})`);
for (const r of report.filter((x) => x.ok)) console.log(`  ok ${r.size} ${r.scheme} ${r.step}: ${JSON.stringify(r.info)}`);

await Promise.race([browser.close(), new Promise((resolve) => setTimeout(resolve, 5000))]);
site.close();
process.exit(bad.length ? 1 : 0);
