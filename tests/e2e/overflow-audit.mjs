// Overflow audit CLI (npm run overflow-audit [-- --out <dir>] [--shots] [--pages portal,admin,join,lab] [--cases <substring>] [--widths 1920,390]):
// prints every violation grouped by kind/element, optionally saves a full-page screenshot per state × width × scheme plus one overview sheet per state.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { launchBrowser } from './lib/env.mjs';
import { HEIGHT, SCHEMES, WIDTHS, auditCases, measureOverflow, openCase, resize } from './lib/overflow.mjs';
import { ROOT, startSite } from './lib/site.mjs';

const args = process.argv.slice(2);
const opt = (name) => {
  const at = args.indexOf(`--${name}`);
  return at > -1 ? args[at + 1] : null;
};
const OUT = opt('out') ?? join(ROOT, '.tmp', 'overflow-audit');
const shots = args.includes('--shots');
const pages = opt('pages')?.split(',');
const only = opt('cases');
const widths = opt('widths')?.split(',').map(Number) ?? null;
const schemes = opt('schemes')?.split(',') ?? SCHEMES;
const root = opt('root');
mkdirSync(OUT, { recursive: true });

const site = await startSite({ fixtures: false, ...(root ? { root } : {}) });
const browser = await launchBrowser();
const cases = auditCases().filter((c) => (!pages || pages.includes(c.page)) && (!only || c.id.includes(only)));
const groups = new Map();
let total = 0;
let checks = 0;

for (const c of cases) {
  const { context, page, errors } = await openCase(browser, site, c, { width: 1440, scheme: 'light' });
  const files = [];
  try {
    for (const scheme of schemes) {
      for (const width of widths ?? c.widths ?? WIDTHS) {
        await resize(page, { width, scheme });
        const { violations } = await page.evaluate(measureOverflow);
        checks++;
        for (const v of violations) {
          total++;
          const key = `${c.id} · ${v.kind} · ${v.what.replace(/ ".*$/, '')}`;
          const g = groups.get(key) ?? { n: 0, at: [], detail: v.detail };
          g.n++;
          g.at.push(`${width}${scheme[0]}`);
          groups.set(key, g);
        }
        if (shots) {
          const file = `${c.id.replace(/[/+]/g, '-')}-${width}-${scheme}.png`;
          await page.screenshot({ path: join(OUT, file), fullPage: true });
          files.push({ file, width, scheme });
        }
      }
    }
    if (errors.length) console.log(`  ✖ ${c.id}: 페이지 오류 ${errors.join(' | ')}`);
    if (shots) await writeSheet(c.id, files);
  } finally {
    await context.close();
  }
}

async function writeSheet(id, files) {
  const { readFileSync } = await import('node:fs');
  const context = await browser.newContext({ viewport: { width: 800, height: 600 } });
  const page = await context.newPage();
  await page.goto(`${site.base}/index.html`);
  const items = files.map((f) => ({ ...f, data: readFileSync(join(OUT, f.file)).toString('base64') }));
  const png = await page.evaluate(
    async ({ items, K, schemes }) => {
      const load = (src) => new Promise((resolve, reject) => { const img = new Image(); img.onload = () => resolve(img); img.onerror = () => reject(new Error('img')); img.src = src; });
      const imgs = await Promise.all(items.map((i) => load(`data:image/png;base64,${i.data}`)));
      const widthsSeen = [...new Set(items.map((i) => i.width))];
      const colW = widthsSeen.map((w) => Math.round(w * K) + 12);
      const rows = schemes.map((scheme) => Math.max(...items.filter((i) => i.scheme === scheme).map((i, n) => Math.round(imgs[items.indexOf(i)].height * K))) + 24);
      const canvas = document.createElement('canvas');
      canvas.width = colW.reduce((a, b) => a + b, 0);
      canvas.height = rows.reduce((a, b) => a + b, 0);
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#888';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      let y = 0;
      schemes.forEach((scheme, ri) => {
        let x = 0;
        widthsSeen.forEach((w, ci) => {
          const idx = items.findIndex((i) => i.scheme === scheme && i.width === w);
          if (idx > -1) {
            ctx.drawImage(imgs[idx], x + 6, y + 18, Math.round(w * K), Math.round(imgs[idx].height * K));
            ctx.fillStyle = '#fff';
            ctx.font = '12px sans-serif';
            ctx.fillText(`${w}px ${scheme}`, x + 8, y + 13);
          }
          x += colW[ci];
        });
        y += rows[ri];
      });
      return canvas.toDataURL('image/png').split(',')[1];
    },
    { items, K: 0.22, schemes: [...new Set(files.map((f) => f.scheme))] },
  );
  writeFileSync(join(OUT, `sheet-${id.replace(/[/+]/g, '-')}.png`), Buffer.from(png, 'base64'));
  await context.close();
}

console.log(`${total ? '✖' : '✔'} 오버플로 감사: ${cases.length}개 상태 × 폭(${widths ? widths.length : '7, 플레이어 8'}개) × ${schemes.length}개 테마 = ${checks}회, 위반 ${total}건${shots ? ` · 스크린샷 → ${OUT}` : ''}`);
for (const [key, g] of [...groups.entries()].sort((a, b) => b[1].n - a[1].n)) console.log(`  ${String(g.n).padStart(3)}× ${key}\n        ${g.detail}  [${[...new Set(g.at)].slice(0, 8).join(' ')}${new Set(g.at).size > 8 ? ' …' : ''}]`);
await Promise.race([browser.close(), new Promise((resolve) => setTimeout(resolve, 5000))]);
site.close();
void HEIGHT;
process.exit(total ? 1 : 0);
