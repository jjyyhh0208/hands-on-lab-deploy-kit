// 배포된 사이트의 포털 레이아웃 점검 (Playwright, 아무것도 stub 하지 않음): 폭 × 라이트/다크 에서
//   · 문서 가로 스크롤 없음, 카드 밖으로 나가는 요소 없음 (tests/e2e/lib/overflow.mjs 의 measureOverflow 재사용)
//   · 주제 카드가 한 줄 전체 폭, "바로 시작" 칩이 썸네일과 겹치지 않음
//   node tests/live/portal-layout.mjs https://<사이트> [--out dir] [--tag after] [--widths 1920,1440,1024,820,390] [--schemes light,dark] [--shots 1440,390]
import { mkdirSync } from 'node:fs';
import { skipUnlessClassUi } from './class-ui.mjs';
import { join } from 'node:path';
import { launchBrowser } from '../e2e/lib/env.mjs';
import { ROOT } from '../e2e/lib/site.mjs';
import { freeze, measureOverflow } from '../e2e/lib/overflow.mjs';

const args = process.argv.slice(2);
const opt = (name, fallback) => {
  const at = args.indexOf(`--${name}`);
  return at > -1 ? args[at + 1] : fallback;
};
const BASE = args.find((a) => /^https?:\/\//.test(a))?.replace(/\/+$/, '');
if (!BASE) {
  console.error('사용법: node tests/live/portal-layout.mjs https://<사이트> [--out dir] [--tag after] [--widths a,b] [--schemes light,dark] [--shots w1,w2]');
  process.exit(2);
}
await skipUnlessClassUi(BASE, 'portal-layout');
const OUT = opt('out', join(ROOT, '.tmp', 'live-portal'));
const TAG = opt('tag', 'live');
const WIDTHS = opt('widths', '1920,1440,1024,820,390').split(',').map(Number);
const SCHEMES = opt('schemes', 'light,dark').split(',');
const SHOT_WIDTHS = new Set(opt('shots', '1440,390').split(',').map(Number));
mkdirSync(OUT, { recursive: true });

const browser = await launchBrowser();
let failures = 0;
const consoleErrors = [];

for (const scheme of SCHEMES) {
  for (const width of WIDTHS) {
    const context = await browser.newContext({ viewport: { width, height: 900 }, colorScheme: scheme, deviceScaleFactor: 1 });
    await context.route('https://cdn.jsdelivr.net/**', (route) => route.fulfill({ status: 200, contentType: 'text/css', body: '' }));
    context.setDefaultTimeout(45000);
    const page = await context.newPage();
    page.on('pageerror', (e) => consoleErrors.push(`${scheme}/${width}: ${e.message}`));
    page.on('response', (r) => r.status() >= 400 && consoleErrors.push(`${scheme}/${width}: HTTP ${r.status()} ${r.url()}`));
    await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' });
    await page.locator('.ptl-topic').first().waitFor();
    await page.locator('#labs[aria-busy="false"]').waitFor();
    await freeze(page);

    const { violations } = await page.evaluate(measureOverflow);
    const layout = await page.evaluate(() => {
      const topics = [...document.querySelectorAll('.ptl-topic')];
      const host = document.querySelector('#labs');
      const hostRect = host.getBoundingClientRect();
      const cs = getComputedStyle(host);
      const inner = hostRect.width - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
      const rect = (el) => el?.getBoundingClientRect();
      return {
        hscroll: document.documentElement.scrollWidth - innerWidth,
        topics: topics.map((card) => {
          const c = rect(card);
          const thumb = rect(card.querySelector('.ptl-topic__thumb'));
          const chips = [...card.querySelectorAll('.ptl-topic__status .hl-chip, .ptl-topic__status > *')].map(rect);
          const overlap = thumb ? chips.some((r) => r && Math.min(r.right, thumb.right) - Math.max(r.left, thumb.left) > 1 && Math.min(r.bottom, thumb.bottom) - Math.max(r.top, thumb.top) > 1) : false;
          return { id: card.dataset.lab, width: Math.round(c.width), container: Math.round(inner), chipOverThumb: overlap };
        }),
      };
    });
    const problems = [];
    if (layout.hscroll > 1) problems.push(`문서 가로 스크롤 ${layout.hscroll}px`);
    for (const t of layout.topics) {
      if (t.width < t.container - 2) problems.push(`카드 ${t.id} 폭 ${t.width}px < 한 줄 전체 폭 ${t.container}px`);
      if (t.chipOverThumb) problems.push(`카드 ${t.id}: "바로 시작" 칩이 썸네일과 겹쳐요`);
    }
    for (const v of violations) problems.push(`${v.kind}: ${v.what} — ${v.detail}`);
    if (SHOT_WIDTHS.has(width)) await page.screenshot({ path: join(OUT, `${TAG}-${scheme}-${width}.png`), fullPage: true });
    const summary = layout.topics.map((t) => `${t.id} ${t.width}/${t.container}px`).join(', ');
    console.log(`${problems.length ? '✖' : '✔'} ${scheme} ${String(width).padStart(4)}px  ${summary}${problems.length ? `\n    - ${problems.join('\n    - ')}` : ''}`);
    failures += problems.length ? 1 : 0;
    await context.close();
  }
}

if (consoleErrors.length) {
  console.log(`✖ 페이지 오류/요청 실패 ${consoleErrors.length}건: ${consoleErrors.slice(0, 5).join(' | ')}`);
  failures++;
}
await Promise.race([browser.close(), new Promise((resolve) => setTimeout(resolve, 8000))]);
console.log(failures ? `\n실패 ${failures}건 — 스크린샷: ${OUT}` : `\n모두 통과 — 스크린샷: ${OUT}`);
process.exit(failures ? 1 : 0);
