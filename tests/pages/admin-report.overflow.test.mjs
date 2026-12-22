import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { ROOT } from '../../tools/build/lib.mjs';
import { startE2E } from './helpers.mjs';
import { freeze, measureOverflow, resize, SCHEMES } from '../e2e/lib/overflow.mjs';
import { LONG_TITLE, emptyReportDb, openReport, reportDb, reportManifest, reportReady } from './admin-report.helpers.mjs';

/* Overflow / clipping audit of the instructor report (PC only): every block must stay inside its card at 1024–1920 px, in light and dark. */

const WIDTHS = [1920, 1440, 1280, 1024];

let env;
before(async () => {
  env = await startE2E();
});
after(async () => env?.close());

async function audit(page, label) {
  await freeze(page);
  const found = [];
  for (const scheme of SCHEMES) {
    for (const width of WIDTHS) {
      await resize(page, { width, scheme });
      await page.evaluate(() => window.scrollTo(0, 0)); // the sticky top bar over scrolled content is not a defect
      const { violations } = await page.evaluate(measureOverflow);
      for (const v of violations) found.push(`${label} · ${width}px ${scheme}: ${v.kind} — ${v.what} — ${v.detail}`);
      // the first screen (900 px high) shows the number tiles and the three score steps of the summary card without scrolling
      const shown = await page.evaluate(() => {
        const bottom = (selector) => document.querySelector(selector)?.getBoundingClientRect().bottom ?? null;
        return { card: bottom('.rp-sum'), tiles: bottom('.rp-sum__tiles'), tiers: bottom('.rp-tiers'), height: innerHeight, top: document.querySelector('.rp-sum')?.getBoundingClientRect().top ?? null };
      });
      if (shown.card === null) found.push(`${label} · ${width}px ${scheme}: the summary card is missing`);
      else if (shown.tiles > shown.height || shown.tiers > shown.height) found.push(`${label} · ${width}px ${scheme}: first screen — tiles end at ${Math.round(shown.tiles)}px, score steps at ${Math.round(shown.tiers)}px (screen ${shown.height}px)`);
    }
  }
  assert.deepEqual(found, [], `\n${found.join('\n')}`);
}

describe('instructor report: no overflow or clipping (1920 → 1024, light + dark)', () => {
  it('with data: long challenge names, many questions (all of them shown) and the whole event', async () => {
    const manifest = reportManifest({ titles: [LONG_TITLE, 'W'.repeat(40), '첫 프롬프트 보내기', '엑셀 피벗 테이블 만들기 — 아주아주아주 긴 이름의 챌린지 제목입니다'] });
    const { page } = await openReport(env, { manifest, db: reportDb({ manifest, users: 120 }) });
    await reportReady(page);
    await page.locator('[data-act="toggle-questions"]').click();
    await page.waitForFunction(() => document.querySelectorAll('.rp-q').length > 10);
    await page.locator('[data-act="toggle-all-cats"]').click(); // every category open: all its challenges (with the long names) must fit too
    await page.waitForFunction(() => document.querySelector('.rp-cat__detail:not([hidden])'));
    await audit(page, 'report with data');
  });

  it('with the real manifest: all 20 challenges open, all days added up in the time flow', async () => {
    const manifest = JSON.parse(readFileSync(join(ROOT, 'labs', 'index.json'), 'utf8'));
    const { page } = await openReport(env, { manifest, db: reportDb({ manifest, users: 120, power: 25 }) });
    await reportReady(page);
    await page.locator('[data-act="toggle-all-cats"]').click();
    await page.locator('[data-ctl="hourday"]').selectOption('all');
    await page.waitForFunction(() => document.querySelector('.rp-svg')?.getAttribute('aria-label')?.includes('전체 기간 합산'));
    await audit(page, 'report with the real manifest');
  });

  it('with a category that has no record and one folded row', async () => {
    const manifest = reportManifest();
    const db = reportDb({ manifest });
    const hidden = new Set(manifest.labs.filter((lab) => lab.category === 'code-runtime').map((lab) => lab.id));
    for (const rows of Object.values(db.challengeProgress)) for (const id of Object.keys(rows)) if (hidden.has(id)) delete rows[id];
    for (const rows of Object.values(db.pointLedger)) for (const id of Object.keys(rows)) if (hidden.has(id)) delete rows[id];
    const { page } = await openReport(env, { manifest, db });
    await reportReady(page);
    await page.locator('.rp-cat[data-cat="code-runtime"] [data-act="toggle-cat"]').click();
    await audit(page, 'report with an empty category');
  });

  it('without any record', async () => {
    const { page } = await openReport(env, { db: emptyReportDb() });
    await reportReady(page);
    await audit(page, 'report without records');
  });

  it('records without events', async () => {
    const { page } = await openReport(env, { db: reportDb({ events: false }) });
    await reportReady(page);
    await audit(page, 'report without events');
  });

  it('a one-day window (hourly graph)', async () => {
    const { page } = await openReport(env);
    await reportReady(page);
    await page.locator('[data-act="period"][data-range="today"]').click();
    await page.waitForFunction(() => !/전체 기간/.test(document.querySelector('.rp-period-now')?.textContent ?? ''));
    await audit(page, 'one-day window');
  });
});
