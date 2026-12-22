import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { ROOT } from '../../tools/build/lib.mjs';
import { startE2E } from './helpers.mjs';
import { emptyReportDb, openReport, reportDb, reportReady } from './admin-report.helpers.mjs';
import { shareHtml } from '../../admin/report-share.js';

/*
 * Screenshots of the "핵심 성과 요약" card for design review: node tests/pages/admin-report-summary.shots.mjs [outDir]
 * 저장 위치를 정하려면 첫 인자로 폴더를 넣으세요. 없으면 OS 임시 폴더의 hol-shots/admin-report-summary 에 저장하고, 끝에 저장 위치를 한 줄 출력해요.
 * Mock data only (invented people, example.com addresses) on the real manifest (20 challenges), with 14 heavy players so that every score step has people.
 * Files are overwritten under the same names:
 *   핵심요약-<폭>-<라이트|다크>-<데이터있음|데이터없음>.png   the card itself
 *   첫화면-1440-<라이트|다크>-데이터있음.png                   the first screen (1440×900, no scrolling)
 *   공유용-핵심요약-미리보기.png · 공유용-요약-샘플.html         the share page, top of the page and the file
 */

const OUT = process.argv[2] || join(tmpdir(), 'hol-shots', 'admin-report-summary');
mkdirSync(OUT, { recursive: true });

const manifest = JSON.parse(readFileSync(join(ROOT, 'labs', 'index.json'), 'utf8'));
const env = await startE2E();
const SCHEME = { light: '라이트', dark: '다크' };

try {
  const cases = [
    [1440, 'light', 'data'],
    [1440, 'dark', 'data'],
    [1024, 'light', 'data'],
    [1440, 'light', 'none'],
  ];
  for (const [width, scheme, kind] of cases) {
    const db = kind === 'data' ? reportDb({ manifest, users: 64, power: 14 }) : emptyReportDb();
    const { page } = await openReport(env, { manifest, db, viewport: { width, height: 900 }, colorScheme: scheme });
    await reportReady(page);
    await page.waitForTimeout(700);
    const label = kind === 'data' ? '데이터있음' : '데이터없음';
    if (width === 1440 && kind === 'data') await page.screenshot({ path: join(OUT, `첫화면-1440-${SCHEME[scheme]}-${label}.png`) });
    await page.locator('.rp-sum').screenshot({ path: join(OUT, `핵심요약-${width}-${SCHEME[scheme]}-${label}.png`) });
  }

  // the share page: built from the same anonymous response, shown as a file would be
  const { page, context } = await openReport(env, { manifest, db: reportDb({ manifest, users: 64, power: 14 }), viewport: { width: 1100, height: 900 } });
  await reportReady(page);
  const report = await page.evaluate(async () => (await import('/assets/js/shared/api-client.js')).api.admin.report());
  const html = shareHtml(report);
  writeFileSync(join(OUT, '공유용-요약-샘플.html'), html, 'utf8');
  const preview = await context.newPage();
  await preview.setViewportSize({ width: 1100, height: 900 });
  await preview.setContent(html, { waitUntil: 'load' });
  await preview.waitForTimeout(300);
  await preview.locator('section').first().screenshot({ path: join(OUT, '공유용-핵심요약-미리보기.png') });
  console.log(`saved to ${OUT}`);
} finally {
  await env.close();
}
