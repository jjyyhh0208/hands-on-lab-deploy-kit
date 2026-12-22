// Overflow audit of the portal, the instructor admin, the join page and the player in class mode (see lib/overflow.mjs): every state × 7 widths
// (the player also 360px) × light/dark must have
// ZERO violations — nothing sticking out of its card, no page-level horizontal scroll, no clipped/spilling text, no overlapping buttons or pills.
// Regression for the "주제 고르기 cards stick out of a 360px column" report and the player top bar that clipped a long nickname;
// `npm run overflow-audit` writes the screenshot sheets.
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { launchBrowser } from './lib/env.mjs';
import { LAB_WIDTHS, SCHEMES, WIDTHS, auditCases, measureOverflow, openCase, resize } from './lib/overflow.mjs';
import { startSite } from './lib/site.mjs';

let site;
let browser;
before(async () => {
  site = await startSite({ fixtures: false });
  browser = await launchBrowser();
});
after(async () => {
  await Promise.race([browser?.close(), new Promise((resolve) => setTimeout(resolve, 5000))]);
  site?.close();
});

const cases = auditCases();
for (const pageName of ['portal', 'admin', 'join', 'lab']) {
  const widths = (c) => c.widths ?? WIDTHS;
  describe(`${pageName}: nothing sticks out, clips or overlaps (${pageName === 'lab' ? LAB_WIDTHS.join(' / ') : WIDTHS.join(' / ')}px × light/dark)`, () => {
    for (const c of cases.filter((x) => x.page === pageName)) {
      it(c.id, async () => {
        const { context, page, errors } = await openCase(browser, site, c, { width: 1440, scheme: 'light' });
        try {
          const problems = [];
          for (const width of widths(c)) {
            for (const scheme of SCHEMES) {
              await resize(page, { width, scheme });
              const { violations } = await page.evaluate(measureOverflow);
              for (const v of violations) problems.push(`${width}px ${scheme} [${v.kind}] ${v.what} — ${v.detail}`);
            }
          }
          assert.deepEqual(problems, [], `\n${problems.slice(0, 40).join('\n')}${problems.length > 40 ? `\n… +${problems.length - 40}` : ''}`);
          assert.deepEqual(errors, []);
        } finally {
          await context.close();
        }
      });
    }
  });
}
