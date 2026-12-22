import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { startE2E } from './helpers.mjs';
import { buildAccountsDb, challengeManifest, contractUser, openChallengeAdmin, openLiveChallengeAdmin } from './admin-challenges.helpers.mjs';
import { prizeServer } from './admin-prize.helpers.mjs';

/*
 * Screenshots of the prize hand-out (상품 수령 체크 + 메모) for review: node tests/pages/admin-prize.shots.mjs [outDir]
 * Writes <state>-<width>-<scheme>.png for 1440 light, 1440 dark and 1024 light: the list, the drawer, the list after a failed save, the drawer
 * after a failed memo save and the "미수령" filter. Only made-up people (example.com) are used.
 */

const OUT = process.argv[2] || join(tmpdir(), 'admin-prize-shots');
mkdirSync(OUT, { recursive: true });

const TITLES = ['첫 프롬프트 보내기', '파일 올려 요약 받기', '엑셀 피벗 테이블 만들기'];
const MANIFEST = challengeManifest({ count: 3, titles: TITLES });
const VARIANTS = [
  { width: 1440, height: 900, scheme: 'light' },
  { width: 1440, height: 900, scheme: 'dark' },
  { width: 1024, height: 768, scheme: 'light' },
];
const PEOPLE = [
  { email: 'minji@example.com', nickname: '민지', seen: 1, done: { 'ch-1': 'all', 'ch-2': 'all', 'ch-3': 2 }, sec: 540 },
  { email: 'junho.park@contoso.com', nickname: '준호', seen: 5, done: { 'ch-1': 'all', 'ch-2': 3 }, sec: 300 },
  { email: 'seoyeon@example.com', nickname: '서연', seen: 22, done: { 'ch-1': 4 }, misses: 2, hints: 1 },
  { email: 'doyun.kim@fabrikam.com', nickname: '도윤', seen: 190, done: { 'ch-1': 'all' }, sec: 660 },
  { email: 'haeun@example.com', nickname: '하은', seen: 60 * 3, done: {} },
  { email: 'yuna@example.com', nickname: '유나', seen: 60 * 5, done: { 'ch-1': 'all', 'ch-2': 'all' }, sec: 480 },
  { email: 'siwoo@example.com', nickname: '시우', seen: 60 * 8, done: { 'ch-2': 'all' }, sec: 420 },
  { email: 'arin.choi@example.com', nickname: '아린', seen: 60 * 26, done: { 'ch-1': 2 } },
];

const env = await startE2E();
const settle = (page, ms = 600) => page.waitForTimeout(ms);
const file = (name, v) => join(OUT, `${name}-${v.width}-${v.scheme}.png`);
const today = (h, m) => new Date(new Date().setHours(h, m, 0, 0)).getTime();

/** The mock DB of the people above; a few of them already got their prize (one with a memo), one has only a memo. */
function seededDb() {
  const db = buildAccountsDb({ users: PEOPLE, manifest: MANIFEST });
  const idOf = (email) => Object.values(db.users).find((u) => u.email === email).id;
  db.userPrizes = {
    [idOf('minji@example.com')]: { received: true, receivedAt: today(14, 3), note: '팀원 대리 수령 (박OO 님)', updatedAt: today(14, 3) },
    [idOf('junho.park@contoso.com')]: { received: true, receivedAt: today(13, 41), note: '', updatedAt: today(13, 41) },
    [idOf('doyun.kim@fabrikam.com')]: { received: true, receivedAt: today(11, 20), note: '', updatedAt: today(11, 20) },
    [idOf('seoyeon@example.com')]: { received: false, receivedAt: 0, note: '명찰 확인 후 지급', updatedAt: today(14, 0) },
  };
  return db;
}

const liveUsers = () =>
  PEOPLE.slice(0, 5).map((p, i) =>
    contractUser(i + 1, { email: p.email, nickname: p.nickname, totalPoints: [130, 80, 0, 50, 0][i], completedChallenges: [['ch-1', 'ch-2'], ['ch-1'], [], ['ch-1'], []][i], lastSeenAt: new Date(Date.now() - p.seen * 60000).toISOString() }),
  );
const liveChallenges = () =>
  TITLES.map((title, i) => ({
    id: `ch-${i + 1}`,
    title,
    points: [50, 75, 100][i],
    published: true,
    state: i < 2 ? { status: 'completed', doneActions: 0, percent: 0, completed: true, completedAt: new Date().toISOString(), pointsAwarded: [50, 75][i], runFinished: false } : { status: 'not_started', doneActions: 0, percent: 0, completed: false, pointsAwarded: 0, runFinished: false },
    misses: 0,
    hints: 0,
    ...(i < 2 ? { durationSec: 420 + i * 120 } : {}),
  }));

try {
  for (const v of VARIANTS) {
    const viewport = { width: v.width, height: v.height };
    const shot = (page, name) => page.screenshot({ path: file(name, v) });

    // the list and the drawer (mock API; saved on the "server")
    {
      const { page } = await openChallengeAdmin(env, { manifest: MANIFEST, db: seededDb(), viewport, colorScheme: v.scheme });
      await page.locator('.adm-ch-item').nth(7).waitFor();
      await settle(page, 900);
      await shot(page, '1-목록');

      await page.getByRole('button', { name: /^미수령/ }).click();
      await page.waitForFunction(() => document.querySelectorAll('.adm-ch-item').length === 5);
      await settle(page);
      await shot(page, '5-미수령필터');
      await page.getByRole('button', { name: /^전체/ }).click();
      await page.waitForFunction(() => document.querySelectorAll('.adm-ch-item').length === 8);

      await page.locator('.adm-ch-item', { hasText: '민지' }).locator('[data-open]').click();
      await page.locator('.adm-prize textarea').waitFor();
      await page.locator('.adm-ch-prog').first().waitFor();
      await settle(page, 800);
      await shot(page, '2-서랍');
    }

    // a save that failed: the check stays, with the reason and a retry (live API stub that fails once)
    {
      const server = prizeServer({ users: liveUsers(), challenges: liveChallenges() });
      server.state.failNext = 1;
      const { page } = await openLiveChallengeAdmin(env, { manifest: MANIFEST, routes: server.routes, viewport, colorScheme: v.scheme });
      await page.locator('.adm-ch-item').nth(4).waitFor();
      await page.locator('.adm-ch-item', { hasText: '서연' }).locator('[data-act="prize-toggle"]').check();
      await page.locator('.adm-ch-item.has-error').waitFor();
      await page.locator('.hl-toast', { hasText: '저장하지 못했어요' }).waitFor();
      await settle(page, 700);
      await shot(page, '3-저장실패-목록');
    }
    {
      const server = prizeServer({ users: liveUsers(), challenges: liveChallenges() });
      server.state.failNext = 1;
      const { page } = await openLiveChallengeAdmin(env, { manifest: MANIFEST, routes: server.routes, viewport, colorScheme: v.scheme });
      await page.locator('.adm-ch-item').nth(4).waitFor();
      await page.locator('.adm-ch-item', { hasText: '준호' }).locator('[data-open]').click();
      const panel = page.locator('.adm-ch-drawer__panel');
      await panel.locator('.adm-ch-prog').first().waitFor();
      await panel.locator('textarea').fill('수령 확인 · 명찰 번호 B-17');
      await panel.locator('[data-f="pSave"]').focus(); // leaving the field saves the memo, which fails once
      await panel.locator('[data-f="pError"]').waitFor({ state: 'visible' });
      await settle(page, 900);
      await shot(page, '4-저장실패-서랍');
    }
    console.log('done', v.width, v.scheme);
  }
} finally {
  await env.close();
}
console.log('screenshots in', OUT);
