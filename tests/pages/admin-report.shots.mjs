import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { ROOT } from '../../tools/build/lib.mjs';
import { startE2E } from './helpers.mjs';
import { emptyReportDb, openReport, reportDb, reportReady } from './admin-report.helpers.mjs';
import { shareHtml } from '../../admin/report-share.js';

/*
 * Screenshots of the instructor report for design review: node tests/pages/admin-report.shots.mjs [outDir]
 * 저장 위치를 정하려면 첫 인자로 폴더를 넣으세요. 없으면 OS 임시 폴더의 hol-shots/admin-report 에 저장하고, 끝에 저장 위치를 한 줄 출력해요.
 * Mock data only (invented people, example.com addresses) on the real manifest (20 challenges, 4 categories). Files are overwritten under the same names:
 *   리포트-<폭>-<라이트|다크>-<데이터있음|한카테고리0건|데이터없음>.png          the whole report
 *   카테고리카드-<폭>-<라이트|다크>-<데이터있음|한카테고리0건>.png               the category card (rows opened as noted in the file name)
 *   시간흐름-1440-라이트.png · 퀴즈점수분포-1440-라이트.png                        the other two new cards
 *   공유용-요약-미리보기.png, 공유용-요약-샘플.html / .pdf
 */

const OUT = process.argv[2] || join(tmpdir(), 'hol-shots', 'admin-report');
mkdirSync(OUT, { recursive: true });

const manifest = JSON.parse(readFileSync(join(ROOT, 'labs', 'index.json'), 'utf8'));
const env = await startE2E();
const settle = (page, ms = 900) => page.waitForTimeout(ms);
const SCHEME = { light: '라이트', dark: '다크' };

/** The demo event, with nobody having done anything in one category (a "0건" category). */
function dbWithoutCategory(categoryId) {
  const db = reportDb({ manifest, users: 64 });
  const hidden = new Set(manifest.labs.filter((lab) => lab.category === categoryId).map((lab) => lab.id));
  for (const rows of Object.values(db.challengeProgress)) for (const id of Object.keys(rows)) if (hidden.has(id)) delete rows[id];
  for (const rows of Object.values(db.pointLedger)) for (const id of Object.keys(rows)) if (hidden.has(id)) delete rows[id];
  return db;
}

try {
  const cases = [
    [1440, 'light', 'data'],
    [1440, 'dark', 'data'],
    [1024, 'light', 'data'],
    [1440, 'light', 'zero'],
    [1440, 'light', 'none'],
  ];
  const LABEL = { data: '데이터있음', zero: '한카테고리0건', none: '데이터없음' };
  for (const [width, scheme, kind] of cases) {
    const db = kind === 'data' ? reportDb({ manifest, users: 64 }) : kind === 'zero' ? dbWithoutCategory('studio-agent365') : emptyReportDb();
    const { page } = await openReport(env, { manifest, db, viewport: { width, height: 900 }, colorScheme: scheme });
    await reportReady(page);
    await page.addStyleTag({ content: '.hl-topbar { position: static !important; }' }); // a sticky bar would be drawn in the middle of the stitched screenshot
    // the category rows: all open for the main case, only the first one for the others (the dropdown, shown both ways)
    if (kind === 'data' && width === 1440 && scheme === 'light') await page.locator('[data-act="toggle-all-cats"]').click();
    else if (kind !== 'none') await page.locator('[data-act="toggle-cat"]').first().click();
    await settle(page);
    const base = `${width}-${SCHEME[scheme]}-${LABEL[kind]}`;
    await page.screenshot({ path: join(OUT, `리포트-${base}.png`), fullPage: true });
    if (kind !== 'none') {
      await page.locator('[aria-labelledby="rpCatTitle"]').screenshot({ path: join(OUT, `카테고리카드-${base}.png`) });
    }
    if (kind === 'data' && width === 1440 && scheme === 'light') {
      await page.locator('[aria-labelledby="rpTimeTitle"]').screenshot({ path: join(OUT, '시간흐름-1440-라이트.png') });
      await page.locator('[aria-labelledby="rpQuizTitle"]').screenshot({ path: join(OUT, '퀴즈점수분포-1440-라이트.png') });
    }
  }

  // the share page: built from the same anonymous response, shown and printed as a file would be
  const { page, context } = await openReport(env, { manifest, db: reportDb({ manifest, users: 64 }), viewport: { width: 1100, height: 900 } });
  await reportReady(page);
  const report = await page.evaluate(async () => (await import('/assets/js/shared/api-client.js')).api.admin.report());
  const html = shareHtml(report);
  writeFileSync(join(OUT, '공유용-요약-샘플.html'), html, 'utf8');
  const preview = await context.newPage();
  await preview.setViewportSize({ width: 1100, height: 900 });
  await preview.setContent(html, { waitUntil: 'load' });
  await settle(preview, 300);
  await preview.screenshot({ path: join(OUT, '공유용-요약-미리보기.png'), fullPage: true });
  await preview.locator('section', { hasText: '챌린지 카테고리별 완주' }).first().screenshot({ path: join(OUT, '공유용-요약-카테고리.png') });
  await preview.emulateMedia({ media: 'print' });
  await preview.pdf({ path: join(OUT, '공유용-요약-샘플.pdf'), format: 'A4', printBackground: true });
  console.log(`saved to ${OUT}`);
} finally {
  await env.close();
}
