// 학생 플레이어 상단 막대(390/360px)의 닉네임·클래스 이름 길이별 오버플로 측정 (API 로 클래스/참가자를 만들고 토큰을 심어서 바로 열어요).
//   LIVE_ADMIN_KEY=<키> node tests/live/topbar-probe.mjs https://<사이트> [--out dir]
// 만든 클래스는 마지막에 참가자 삭제 + 보관 처리해요. 강사 로그인은 API 로 1번만 써요.
import { mkdirSync } from 'node:fs';
import { skipUnlessClassUi } from './class-ui.mjs';
import { join } from 'node:path';
import { launchBrowser } from '../e2e/lib/env.mjs';
import { freeze, measureOverflow } from '../e2e/lib/overflow.mjs';
import { ROOT } from '../e2e/lib/site.mjs';

const args = process.argv.slice(2);
const KEY = process.env.LIVE_ADMIN_KEY;
const BASE = args.find((a) => /^https:\/\//.test(a))?.replace(/\/+$/, '');
const OUT = args.includes('--out') ? args[args.indexOf('--out') + 1] : join(ROOT, '.tmp', 'topbar-probe');
if (!KEY || !BASE) {
  console.error('사용법: LIVE_ADMIN_KEY=<키> node tests/live/topbar-probe.mjs https://<사이트> [--out dir]');
  process.exit(2);
}
await skipUnlessClassUi(BASE, 'topbar-probe');
mkdirSync(OUT, { recursive: true });

const config = await (await fetch(`${BASE}/assets/js/shared/config.js`)).text();
const API = /apiBase:\s*'(https:\/\/[^']+)'/.exec(config)[1];
const call = async (path, { method = 'GET', body, bearer } = {}) => {
  const res = await fetch(`${API}${path}`, { method, headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text();
  return { status: res.status, json: text ? JSON.parse(text) : null };
};
const login = await call('/api/admin/login', { method: 'POST', body: { key: KEY } });
const admin = login.json.token;
const manifest = await (await fetch(`${BASE}/labs/index.json`)).json();
const labId = 'copilot-superapp';

const NICKS = ['민지', '지수민지', '여섯글자닉네임', '아홉글자짜리닉네임이에요', '열두글자닉네임이니까요요', '가나다라마바사아자차카타파하거너더러머버'];
const TITLES = ['11월 교육', 'Copilot 교육 11월 1차 (본사)'];
const browser = await launchBrowser();
const created = [];
console.log('| 클래스 이름 | 닉네임(글자수) | 폭 | 라이트 | 다크 |\n| --- | --- | --- | --- | --- |');
for (const title of TITLES) {
  const cls = await call('/api/admin/classes', { method: 'POST', bearer: admin, body: { title: `${title} [probe]`, labId } });
  const classId = cls.json.class.id;
  created.push(classId);
  await call(`/api/admin/classes/${classId}`, { method: 'PATCH', bearer: admin, body: { enrollmentOpen: true } });
  for (const nick of NICKS) {
    const joined = await call(`/api/classes/${classId}/join`, { method: 'POST', body: { nickname: nick } });
    if (joined.status !== 201) {
      console.log(`| ${title} | ${nick} | – | join ${joined.status} ${joined.json?.code} | |`);
      continue;
    }
    for (const width of [390, 360]) {
      const cells = [];
      for (const scheme of ['light', 'dark']) {
        const context = await browser.newContext({ viewport: { width, height: 800 }, colorScheme: scheme, deviceScaleFactor: 1 });
        await context.route('https://cdn.jsdelivr.net/**', (route) => route.fulfill({ status: 200, contentType: 'text/css', body: '' }));
        await context.addInitScript((t) => sessionStorage.setItem('hl.student.token', JSON.stringify({ token: t, expiresAt: null })), joined.json.token);
        const page = await context.newPage();
        await page.goto(`${BASE}/lab/?class=${classId}`, { waitUntil: 'domcontentloaded' });
        await page.waitForFunction(() => document.querySelector('.pl')?.dataset.phase, undefined, { timeout: 40000 });
        await freeze(page);
        const { violations } = await page.evaluate(measureOverflow);
        const top = violations.filter((v) => /topbar|topTitle|hl-chip/.test(`${v.what} ${v.kind}`));
        cells.push(top.length ? `✖ ${top.map((v) => `${v.kind} ${v.detail.split(' ').slice(0, 3).join(' ')}`).join('; ')}` : '✔');
        if (scheme === 'light' && width === 390 && nick.length >= 12 && title === TITLES[1]) await page.screenshot({ path: join(OUT, `topbar-${nick.length}chars-390.png`), clip: { x: 0, y: 0, width, height: 140 } });
        await context.close();
      }
      console.log(`| ${title} (${title.length}) | ${nick} (${nick.length}) | ${width} | ${cells[0]} | ${cells[1]} |`);
    }
  }
}
await Promise.race([browser.close(), new Promise((r) => setTimeout(r, 8000))]);
for (const id of created) {
  const detail = await call(`/api/admin/classes/${id}`, { bearer: admin });
  for (const p of detail.json?.roster ?? []) await call(`/api/admin/classes/${id}/participants/${p.id}`, { method: 'DELETE', bearer: admin });
  await call(`/api/admin/classes/${id}`, { method: 'PATCH', bearer: admin, body: { archived: true } });
}
console.log(`\n정리: 클래스 ${created.length}개 보관 + 참가자 삭제`);
void manifest;
