// 학생 플레이어의 "좁은 화면 상태"들을 실제 사이트/API 에서 점검해요: 게이트 대기 화면 · 섹션 소개 · 진행 중 · 손든 상태 · 복습 중 막대 · 긴 닉네임/클래스 이름,
// 폭 1920/1440/1024/820/390/360 × 라이트/다크 (tests/e2e/lib/overflow.mjs 의 측정기 재사용).
//   LIVE_ADMIN_KEY=<키> node tests/live/player-states.mjs https://<사이트> [--out dir]
// 강사 로그인은 API 로 1번만 써요. 만든 클래스는 마지막에 참가자 삭제 + 보관 처리해요.
import { mkdirSync } from 'node:fs';
import { skipUnlessClassUi } from './class-ui.mjs';
import { join } from 'node:path';
import { launchBrowser } from '../e2e/lib/env.mjs';
import { freeze, measureOverflow, resize } from '../e2e/lib/overflow.mjs';
import { ROOT } from '../e2e/lib/site.mjs';
import { continueFromScreen, dataset, flatActions, passIntro, playAction, sleep, until, waitPhase } from '../e2e/lib/ui.mjs';

const args = process.argv.slice(2);
const KEY = process.env.LIVE_ADMIN_KEY;
const BASE = args.find((a) => /^https:\/\//.test(a))?.replace(/\/+$/, '');
const OUT = args.includes('--out') ? args[args.indexOf('--out') + 1] : join(ROOT, '.tmp', 'player-states');
if (!KEY || !BASE) {
  console.error('사용법: LIVE_ADMIN_KEY=<키> node tests/live/player-states.mjs https://<사이트> [--out dir]');
  process.exit(2);
}
await skipUnlessClassUi(BASE, 'player-states');
mkdirSync(OUT, { recursive: true });

const WIDTHS = [1920, 1440, 1024, 820, 640, 560, 440, 390, 360];
const SCHEMES = ['light', 'dark'];
const NICK = '가나다라마바사아자차카타파하거너더러머버'; // 20자 (최대)
const TITLE = 'Copilot 교육 11월 1차 (본사·지사·재택 전원) [states]';
const LAB_ID = 'copilot-superapp';

const config = await (await fetch(`${BASE}/assets/js/shared/config.js`)).text();
const API = /apiBase:\s*'(https:\/\/[^']+)'/.exec(config)[1];
const call = async (path, { method = 'GET', body, bearer } = {}) => {
  const res = await fetch(`${API}${path}`, { method, headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text();
  return { status: res.status, json: text ? JSON.parse(text) : null };
};
const lab = await (await fetch(`${BASE}/labs/${LAB_ID}/lab.json`)).json();
const flat = flatActions(lab);

const login = await call('/api/admin/login', { method: 'POST', body: { key: KEY } });
const admin = login.json.token;
const cls = await call('/api/admin/classes', { method: 'POST', bearer: admin, body: { title: TITLE, labId: LAB_ID } });
const classId = cls.json.class.id;
await call(`/api/admin/classes/${classId}`, { method: 'PATCH', bearer: admin, body: { enrollmentOpen: true } });
const joined = await call(`/api/classes/${classId}/join`, { method: 'POST', body: { nickname: NICK } });

const browser = await launchBrowser();
const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: 'light', deviceScaleFactor: 1 });
await context.route('https://cdn.jsdelivr.net/**', (route) => route.fulfill({ status: 200, contentType: 'text/css', body: '' }));
await context.addInitScript((t) => sessionStorage.setItem('hl.student.token', JSON.stringify({ token: t, expiresAt: null })), joined.json.token);
context.setDefaultTimeout(45000);
const page = await context.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));

let failures = 0;
async function audit(label, shotName) {
  await freeze(page);
  const found = [];
  for (const scheme of SCHEMES) {
    for (const width of WIDTHS) {
      await resize(page, { width, scheme });
      const { violations } = await page.evaluate(measureOverflow);
      for (const v of violations) found.push(`${scheme} ${width}px [${v.kind}] ${v.what} — ${v.detail}`);
    }
  }
  if (shotName) {
    await resize(page, { width: 390, scheme: 'light' });
    await page.screenshot({ path: join(OUT, `${shotName}-390.png`) });
  }
  await resize(page, { width: 1440, scheme: 'light' });
  console.log(`${found.length ? '✖' : '✔'} ${label} (폭 ${WIDTHS.join('/')} × 라이트/다크)${found.length ? `\n    - ${found.slice(0, 6).join('\n    - ')}` : ''}`);
  failures += found.length ? 1 : 0;
}

try {
  await page.goto(`${BASE}/lab/?class=${classId}`, { waitUntil: 'domcontentloaded' });
  await waitPhase(page, 'ready', 40000);
  await audit('게이트 대기 화면 (20자 닉네임 · 긴 클래스 이름)', 'state-ready');

  await call(`/api/admin/classes/${classId}`, { method: 'PATCH', bearer: admin, body: { gates: { '1-1': true } } });
  await until(async () => !(await page.locator('.pl-screen [data-act="continue"]').isDisabled()), { timeout: 30000, message: '게이트 열림 반영' });
  await continueFromScreen(page);
  await waitPhase(page, 'intro');
  await audit('섹션 소개 화면', 'state-intro');
  await passIntro(page);
  await waitPhase(page, 'play');
  for (let g = 0; g < 3; g++) await playAction(page, lab, g);
  await audit('진행 중 화면 (안내 · 단계 본문)', 'state-play');

  await page.locator('.pl-tool--prev').click();
  await page.waitForFunction(() => document.querySelector('.pl')?.dataset.review === 'true');
  await audit('복습 중 (읽기 전용 막대 · 이전/다음 단계)', 'state-review');
  await page.locator('[data-rev="live"]').click();
  await page.waitForFunction(() => document.querySelector('.pl')?.dataset.review === 'false');

  const help = page.locator('[data-pl="guide"] [data-act="help"]');
  await until(async () => !(await help.isDisabled()), { timeout: 12000 });
  await help.click();
  await page.waitForFunction(() => document.querySelector('.pl')?.dataset.help === 'raised', undefined, { timeout: 12000 });
  await audit('손 든 상태 (가이드 상태 문구 · 요청 취소)', 'state-hand');

  // 안내를 접은 프레임 도구 막대 + 폰 안내 시트
  await page.locator('.pl-tool--guide').click();
  await page.waitForFunction(() => document.querySelector('.pl')?.dataset.guide === 'min');
  await audit('안내를 접은 상태 (프레임 도구 막대의 손들기/이전 버튼)', 'state-folded');
  await page.locator('.pl-tool--guide').click();
  await page.waitForFunction(() => document.querySelector('.pl')?.dataset.guide === 'open');
} catch (error) {
  failures++;
  console.log(`✖ 예외: ${String(error.message).split('\n').slice(0, 3).join(' | ')} (플레이어 ${JSON.stringify(await dataset(page).catch(() => ({})))})`);
}
if (errors.length) {
  failures++;
  console.log(`✖ 페이지 오류 ${errors.length}건: ${errors.slice(0, 3).join(' | ')}`);
}
await Promise.race([browser.close(), sleep(8000)]);

const detail = await call(`/api/admin/classes/${classId}`, { bearer: admin });
for (const p of detail.json?.roster ?? []) await call(`/api/admin/classes/${classId}/participants/${p.id}`, { method: 'DELETE', bearer: admin });
await call(`/api/admin/classes/${classId}`, { method: 'PATCH', bearer: admin, body: { archived: true } });
console.log(`\n정리: 클래스 1개 보관 + 참가자 삭제 — ${failures ? `실패 ${failures}건` : '모두 통과'} · 스크린샷: ${OUT}`);
void flat;
process.exit(failures ? 1 : 0);
