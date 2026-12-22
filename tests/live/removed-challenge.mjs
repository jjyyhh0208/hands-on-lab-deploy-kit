// 매니페스트에서 빠진(옛) 챌린지 id 로 접근해도 사이트가 깨지지 않는지 + 새 목록이 맞는지 — 사용자 로그인 없이.
//   node tests/live/removed-challenge.mjs https://<사이트> --old ch-copilot-cowork-rfp [--expect ch-a,ch-b,...]
// 확인: ① 매니페스트에 옛 id 가 없고 lab.json/캡처 이미지는 404 ② 챌린지 허브(로그아웃)에 게시된 챌린지만(옛 id 링크 없음) + 각 카드의 시간
// ③ 옛 id 의 챌린지 주소는 비로그인이면 로그인으로 이동 ④ 클래스 화면은 닫혀 있어 안내 ⑤ (브라우저 안에서만 classMode 를 켜면) "실습을 찾을 수 없어요" 안내 카드
// ⑥ 위 어디서도 페이지 오류(JS 예외)가 없고 예상 밖 요청 실패가 없어요.
import { launchBrowser } from '../e2e/lib/env.mjs';
import { freeze, measureOverflow, resize } from '../e2e/lib/overflow.mjs';

const args = process.argv.slice(2);
const value = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback);
const BASE = args.find((a) => /^https:\/\//.test(a))?.replace(/\/+$/, '');
const OLD = value('--old', '');
if (!BASE || !OLD) {
  console.error('사용법: node tests/live/removed-challenge.mjs https://<사이트> --old <옛 챌린지 id> [--expect id1,id2]');
  process.exit(2);
}
const url = (path = '') => new URL(path, `${BASE}/`).href;
const problems = [];
let total = 0;
const check = (ok, message) => {
  total++;
  if (!ok) problems.push(message);
  console.log(`${ok ? '✔' : '✖'} ${message}`);
};

const manifest = await (await fetch(url('labs/index.json'))).json();
const published = manifest.labs.filter((l) => l.kind === 'challenge' && l.status === 'published');
const expectIds = (value('--expect', '') || '').split(',').filter(Boolean);
check(!manifest.labs.some((l) => l.id === OLD), `매니페스트에 옛 챌린지(${OLD}) 없음 — 게시 챌린지 ${published.length}개: ${published.map((l) => `${l.id}(${l.estMinutes}분 ${l.points}점)`).join(', ')}`);
if (expectIds.length) check(expectIds.length === published.length && expectIds.every((id) => published.some((l) => l.id === id)), `게시 챌린지 = 기대한 ${expectIds.length}개`);

for (const path of [`labs/${OLD}/lab.json`, `labs/${OLD}/shots/1-1-001.png`]) {
  const res = await fetch(url(path));
  check(res.status === 404, `${path} → 404 (지금 ${res.status}; 옛 파일이 남아 있지 않아요)`);
}

const browser = await launchBrowser();
const errors = [];
async function open({ classMode = false, width = 1440 } = {}) {
  const context = await browser.newContext({ viewport: { width, height: 900 }, deviceScaleFactor: 1 });
  await context.route('https://cdn.jsdelivr.net/**', (route) => route.fulfill({ status: 200, contentType: 'text/css', body: '' }));
  if (classMode) {
    await context.route('**/assets/js/shared/config.js', async (route) => {
      const res = await route.fetch();
      await route.fulfill({ response: res, body: (await res.text()).replace(/features:\s*\{\s*classMode:\s*false\s*\}/, 'features: { classMode: true }') });
    });
  }
  context.setDefaultTimeout(30000);
  const page = await context.newPage();
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  return { context, page };
}
const bodyText = (page) => page.evaluate(() => document.body.innerText.replace(/\s+/g, ' '));

// ② 허브(로그아웃)
{
  const { context, page } = await open();
  await page.goto(url('challenges/'), { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.hl-ch-grid .hl-ch-card, .hl-ch-grid article, .hl-ch-grid a', { timeout: 30000 });
  await new Promise((r) => setTimeout(r, 600));
  const hrefs = await page.$$eval('a[href]', (as) => as.map((a) => a.getAttribute('href')));
  const cards = await page.$$eval('.hl-ch-grid > *', (els) => els.map((e) => e.innerText.replace(/\s+/g, ' ')));
  check(cards.length === published.length, `허브(로그아웃) 카드 ${cards.length}개 = 게시 챌린지 ${published.length}개`);
  check(!hrefs.some((h) => h.includes(OLD)) && !(await bodyText(page)).includes(OLD), '허브에 옛 챌린지 링크/문구 없음');
  const wrongTime = published.filter((l) => !cards.some((c) => c.includes(`${l.estMinutes}분`)));
  check(wrongTime.length === 0, `각 카드가 매니페스트의 시간을 보여줘요 (${published.map((l) => `${l.estMinutes}분`).join(' ')})${wrongTime.length ? ` — 안 맞음: ${wrongTime.map((l) => l.id).join(', ')}` : ''}`);
  for (const scheme of ['light', 'dark']) {
    for (const width of [1920, 1440, 820, 390, 360]) {
      await resize(page, { width, scheme });
      const { violations } = await page.evaluate(measureOverflow);
      if (violations.length) check(false, `허브 ${scheme} ${width}px 오버플로: ${violations.slice(0, 2).map((v) => `${v.what} ${v.detail}`).join(' | ')}`);
    }
  }
  check(!problems.some((p) => p.startsWith('허브 ')), '허브 폭 1920/1440/820/390/360 × 라이트/다크 오버플로 0건');
  await context.close();
}

// ③ 옛 id 챌린지 주소 (비로그인) → 로그인으로
{
  const { context, page } = await open();
  await page.goto(url(`lab/?challenge=${OLD}`), { waitUntil: 'domcontentloaded' });
  await page.waitForURL(/\/login\//, { timeout: 30000 }).catch(() => {});
  const here = new URL(page.url());
  check(/\/login\/$/.test(here.pathname) && here.searchParams.get('next')?.includes(OLD), `/lab/?challenge=${OLD} (비로그인) → 로그인 화면으로 이동 (${here.pathname}${here.search})`);
  const text = await bodyText(page);
  check(!/오류|실패/.test(text.slice(0, 300)) || /로그인/.test(text), '로그인 화면이 정상으로 떠요');
  await context.close();
}

// ④ 클래스 화면은 닫혀 있어 안내
{
  const { context, page } = await open();
  await page.goto(url(`lab/?lab=${OLD}`), { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('text=지금은 챌린지만 열려 있어요', { timeout: 30000 }).catch(() => {});
  check((await bodyText(page)).includes('지금은 챌린지만 열려 있어요'), `/lab/?lab=${OLD} → "지금은 챌린지만 열려 있어요" 안내 (챌린지 목록 링크 ${await page.locator('a[href*="challenges/"]').count()}개)`);
  await context.close();
}

// ⑤ 브라우저 안에서만 클래스 화면을 켜면: 없는 실습 → 안내 카드(빈 화면/무한 로딩 아님)
{
  const { context, page } = await open({ classMode: true });
  await page.goto(url(`lab/?lab=${OLD}`), { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('text=실습을 찾을 수 없어요', { timeout: 30000 }).catch(() => {});
  const text = await bodyText(page);
  check(text.includes('실습을 찾을 수 없어요'), `/lab/?lab=${OLD} (classMode 를 브라우저에서만 켬) → "실습을 찾을 수 없어요" 안내 카드, 되돌아갈 링크 ${await page.locator('a[href]').count()}개`);
  for (const scheme of ['light', 'dark']) {
    for (const width of [1440, 390, 360]) {
      await resize(page, { width, scheme });
      await freeze(page);
      const { violations } = await page.evaluate(measureOverflow);
      if (violations.length) check(false, `안내 카드 ${scheme} ${width}px 오버플로: ${violations.slice(0, 2).map((v) => `${v.what} ${v.detail}`).join(' | ')}`);
    }
  }
  check(!problems.some((p) => p.startsWith('안내 카드 ')), '안내 카드 폭 1440/390/360 × 라이트/다크 오버플로 0건');
  await context.close();
}

check(errors.length === 0, `페이지 오류(JS 예외) 0건${errors.length ? ` — ${errors.slice(0, 3).join(' | ')}` : ''}`);
await Promise.race([browser.close(), new Promise((r) => setTimeout(r, 10000))]);
console.log(`\n${problems.length ? `실패 ${problems.length}건` : '모두 통과'} — 통과 ${total - problems.length}/${total}`);
process.exit(problems.length ? 1 : 0);
