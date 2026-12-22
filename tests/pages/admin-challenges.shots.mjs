import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { startE2E } from './helpers.mjs';
import { buildAccountsDb, challengeManifest, openChallengeAdmin } from './admin-challenges.helpers.mjs';

/*
 * Screenshots of the admin challenge mode for design review: node tests/pages/admin-challenges.shots.mjs [outDir]
 * Writes <state>-<width>-<scheme>.png for light/dark × 1440/390: mode switch (both states), challenge page with the seeded demo data,
 * user detail, reset dialog, delete confirmation, empty list and accounts off.
 */

const OUT = process.argv[2] || join(tmpdir(), 'admin-challenges-shots');
mkdirSync(OUT, { recursive: true });

const TITLES = ['첫 프롬프트 보내기', '파일 올려 요약 받기', '엑셀 피벗 테이블 만들기', '회의록 자동 정리하기', '메일 초안 한 번에 쓰기'];
const MANIFEST = challengeManifest({ count: 5, titles: TITLES });
const WIDTHS = [1440, 390];
const SCHEMES = ['light', 'dark'];

const env = await startE2E();
const settle = (page, ms = 700) => page.waitForTimeout(ms);
const file = (name, width, scheme) => join(OUT, `${name}-${width}-${scheme}.png`);

async function seeded(options) {
  const ctx = await openChallengeAdmin(env, { manifest: MANIFEST, mode: null, ...options });
  await ctx.page.evaluate(async () => (await (await import('/assets/js/shared/api-client.js')).api.devtools()).seedChallengeDemo());
  return ctx;
}

try {
  for (const scheme of SCHEMES) {
    for (const width of WIDTHS) {
      const viewport = { width, height: width > 500 ? 900 : 844 };
      const tag = `${width}px ${scheme}`;
      const clip = { x: 0, y: 0, width, height: width > 500 ? 360 : 300 };

      // mode switch: both states
      {
        const { page } = await openChallengeAdmin(env, { manifest: MANIFEST, mode: 'class', viewport, colorScheme: scheme });
        await page.locator('.adm-topic').first().waitFor();
        await settle(page);
        await page.screenshot({ path: file('toggle-class', width, scheme), clip });
        await page.getByRole('tab', { name: '챌린지' }).click();
        await page.locator('.adm-ch-card').first().waitFor();
        await settle(page);
        await page.screenshot({ path: file('toggle-challenge', width, scheme), clip });
      }

      // challenge page with demo data, detail, dialogs
      {
        const { page } = await seeded({ viewport, colorScheme: scheme });
        await page.goto(`${env.base}/admin/?mode=challenge`);
        await page.locator('.adm-ch-item').nth(11).waitFor();
        await settle(page, 900);
        await page.screenshot({ path: file('challenge-page', width, scheme), fullPage: true });

        await page.evaluate(() => document.querySelector('.adm-ch-users').scrollIntoView());
        await page.locator('.adm-ch-item').first().locator('[data-open]').click();
        await page.locator('.adm-ch-prog').first().waitFor();
        await settle(page);
        await page.screenshot({ path: file('user-detail', width, scheme) });

        await page.locator('.adm-ch-prog', { has: page.locator('.hl-chip--green') }).first().getByRole('button', { name: '진행 초기화' }).click();
        await page.locator('.kit-modal').waitFor();
        await settle(page, 400);
        await page.screenshot({ path: file('reset-dialog', width, scheme) });
        await page.keyboard.press('Escape');
        await page.locator('.kit-modal').waitFor({ state: 'detached' });

        await page.getByRole('button', { name: '사용자 삭제' }).click();
        await page.locator('.kit-modal').waitFor();
        await settle(page, 400);
        await page.screenshot({ path: file('delete-dialog', width, scheme) });
      }

      // empty list, accounts off
      {
        const { page } = await openChallengeAdmin(env, { manifest: MANIFEST, db: buildAccountsDb({ users: [], manifest: MANIFEST }), viewport, colorScheme: scheme });
        await page.locator('[data-f="usersState"]').getByText('아직 가입한 사용자가 없어요').waitFor();
        await settle(page);
        await page.screenshot({ path: file('empty', width, scheme), fullPage: true });
      }
      {
        const { page } = await openChallengeAdmin(env, { manifest: MANIFEST, viewport, colorScheme: scheme, accounts: 'off' });
        await page.getByText('계정 기능이 아직 꺼져 있어요').waitFor();
        await settle(page);
        await page.screenshot({ path: file('accounts-off', width, scheme) });
      }
      console.log('done', tag);
    }
  }
} finally {
  await env.close();
}
console.log('screenshots in', OUT);
