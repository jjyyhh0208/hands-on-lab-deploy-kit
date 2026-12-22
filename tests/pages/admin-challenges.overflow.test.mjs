import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { startE2E } from './helpers.mjs';
import { freeze, measureOverflow, resize, SCHEMES } from '../e2e/lib/overflow.mjs';
import { CHALLENGE_TITLES, LONG_TITLE, buildAccountsDb, challengeManifest, openChallengeAdmin, sampleUsers } from './admin-challenges.helpers.mjs';

/* Overflow / clipping audit of the challenge admin: every block must stay inside its card at every width, in light and dark. */

const WIDTHS = [1920, 1440, 1024, 820, 390, 360];
const MANY = 10;
const TITLES = CHALLENGE_TITLES.map((t, i) => (i === 1 || i === 6 ? LONG_TITLE : t));
const MANIFEST = challengeManifest({ count: MANY, titles: TITLES });
const ALL = Object.fromEntries(Array.from({ length: MANY }, (_, i) => [`ch-${i + 1}`, 'all']));
const LONG_EMAIL = 'very.long.email.address.for.overflow.testing@subdomain.contoso-corporation-international.example.com';
const NICK_20 = '가나다라마바사아자차카타파하가나다라마바';

const users = () => [
  { email: LONG_EMAIL, nickname: NICK_20, seen: 3, done: ALL },
  { email: 'wwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwww@example.com', nickname: 'W'.repeat(20), seen: 9, done: { 'ch-2': 'all', 'ch-7': 'all', 'ch-1': 4 }, misses: 12, hints: 9 },
  { email: 'a@b.co', nickname: 'ㅎ', seen: 14, done: { 'ch-1': 'all' } },
  { email: null, nickname: null, seen: 60 * 24 * 40, done: {} },
  { email: '😀emoji@example.com', nickname: '😀'.repeat(10), seen: 30, done: { 'ch-3': 'all', 'ch-4': 'all', 'ch-5': 'all', 'ch-6': 'all' } },
  ...sampleUsers(),
];

let env;
before(async () => {
  env = await startE2E();
});
after(async () => env?.close());

const db = () => buildAccountsDb({ users: users(), manifest: MANIFEST });

async function audit(page, label) {
  await freeze(page);
  const found = [];
  for (const scheme of SCHEMES) {
    for (const width of WIDTHS) {
      await resize(page, { width, scheme });
      await page.evaluate(() => window.scrollTo(0, 0)); // the sticky top bar over scrolled content is not a defect
      const { violations } = await page.evaluate(measureOverflow);
      for (const v of violations) found.push(`${label} · ${width}px ${scheme}: ${v.kind} — ${v.what} — ${v.detail}`);
    }
  }
  assert.deepEqual(found, [], `\n${found.join('\n')}`);
}

const ready = async (page) => {
  await page.locator('.adm-ch-item').first().waitFor();
  await page.locator('.adm-ch-card').first().waitFor();
  await page.waitForFunction(() => [...document.querySelectorAll('.hl-skeleton')].every((n) => n.offsetParent === null));
};

describe('admin challenge mode: no overflow or clipping (1920 → 360, light + dark)', () => {
  it('the page with 10 challenges, long titles, 20-character nicknames and long e-mails', async () => {
    const { page } = await openChallengeAdmin(env, { manifest: MANIFEST, db: db() });
    await ready(page);
    assert.equal(await page.locator('.adm-ch-card').count(), MANY);
    await audit(page, 'page');
  });

  it('the user drawer for someone who finished every challenge', async () => {
    const { page } = await openChallengeAdmin(env, { manifest: MANIFEST, db: db() });
    await ready(page);
    await page.locator('.adm-ch-item', { hasText: NICK_20 }).locator('[data-open]').click();
    await page.locator('.adm-ch-prog').first().waitFor();
    assert.equal(await page.locator('.adm-ch-prog').count(), MANY);
    await audit(page, 'drawer');
  });

  it('the reset dialog (with the revoke checkbox) and the delete dialog for a long title and a long e-mail', async () => {
    const { page } = await openChallengeAdmin(env, { manifest: MANIFEST, db: db() });
    await ready(page);
    await page.locator('.adm-ch-item', { hasText: NICK_20 }).locator('[data-open]').click();
    await page.locator('.adm-ch-prog').first().waitFor();
    await page.locator('.adm-ch-prog', { hasText: '2026년 하반기' }).first().getByRole('button', { name: '진행 초기화' }).click();
    await page.locator('.kit-modal').waitFor();
    await audit(page, 'reset dialog');
    await page.keyboard.press('Escape');
    await page.locator('.kit-modal').waitFor({ state: 'detached' });
    await page.getByRole('button', { name: '사용자 삭제' }).click();
    await page.locator('.kit-modal').waitFor();
    await audit(page, 'delete dialog');
  });

  it('the empty list, the search without a match and the accounts-off screen', async () => {
    const empty = await openChallengeAdmin(env, { manifest: MANIFEST, db: buildAccountsDb({ users: [], manifest: MANIFEST }) });
    await empty.page.locator('[data-f="usersState"]').getByText('아직 가입한 사용자가 없어요').waitFor();
    await audit(empty.page, 'empty');

    const nomatch = await openChallengeAdmin(env, { manifest: MANIFEST, db: db() });
    await ready(nomatch.page);
    await nomatch.page.locator('#chSearch').fill('x'.repeat(100));
    await nomatch.page.locator('[data-f="usersState"]').getByText('찾는 사용자가 없어요').waitFor();
    await audit(nomatch.page, 'no match (100-char query)');

    const off = await openChallengeAdmin(env, { manifest: MANIFEST, db: db(), accounts: 'off' });
    await off.page.getByText('계정 기능이 아직 꺼져 있어요').waitFor();
    await audit(off.page, 'accounts off');
  });

  it('the mode switch on the class home and on the login-free topbar', async () => {
    const { page } = await openChallengeAdmin(env, { manifest: MANIFEST, db: db(), mode: 'class' });
    await page.locator('.adm-topic').first().waitFor();
    assert.equal(await page.locator('#modeBar').isVisible(), true);
    await audit(page, 'class home with the switch');
  });
});
