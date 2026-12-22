// 강사 화면(챌린지 모드)의 "사용자" 카드(검색 · 정렬 · 사용자별 포인트 · 더 보기)가 맨 위에 있는 레이아웃을 사이트에서 점검하는 시험. 읽기 전용이에요.
//   LIVE_ADMIN_KEY=<강사 키> node tests/live/admin-users-top.mjs https://<사이트> [--out dir]        로컬 리허설: npm run serve -- --port 8213 → node tests/live/admin-users-top.mjs http://127.0.0.1:8213
// 강사 키는 환경 변수로만 받고(로컬 mock 서버는 'demo'), 어디에도 출력하지 않아요. 로그인은 한 번만 해요(강사 로그인은 IP 당 분당 5번 한도): 같은 탭에서 창 크기 · 테마를 바꾸고 새로고침해서 봐요.
// 서버에 쓰는 요청은 없어요: 로그인(POST /api/admin/login) 말고는 GET 만 나가는지 마지막에 확인하고, 사용자 삭제 단추는 보기만 하고 누르지 않아요.
//   ① 사용자 카드가 DOM 에서 맨 앞(Tab 순서 = 화면 순서)이고 화면에서 "한눈에 보기" 타일보다 위 ② PC 1920 · 1440 · 1280 · 1024 × 라이트/다크: 목록 상자 높이(clamp(320px, 100vh − 507px, 720px)) · 열 머리줄 고정(sticky) ·
//   검색창이 첫 화면 안 · 가로 넘침 0 · 레이아웃 감사 0 ③ 로딩(스켈레톤) → 목록 → 검색(결과 있음 · 없음) 동안 타일 시작 위치가 그대로 ④ 검색 · 정렬(서버로 sort=points 요청이 나가고 포인트 많은 순으로 정렬) ·
//   행을 누르면 상세 서랍이 열리고 Esc 로 닫히면 그 행으로 포커스가 돌아와요 ⑤ 사용자별 포인트 합 = "지급한 포인트" 타일 ⑥ 더 보기는 목록 상자 안에 있어요(사용자가 50명을 넘을 때만 나와요)
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { ROOT } from '../e2e/lib/site.mjs';
import { auditPageLayout } from '../player/game-audit.mjs';

const args = process.argv.slice(2);
const BASE = args.find((a) => /^https:\/\/|^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?/.test(a))?.replace(/\/+$/, '');
const LOCAL = /^http:/.test(BASE ?? '');
const OUT = args.includes('--out') ? args[args.indexOf('--out') + 1] : join(ROOT, '.tmp', 'admin-users-top');
const KEY = process.env.LIVE_ADMIN_KEY || (LOCAL ? 'demo' : '');
if (!BASE || !KEY) {
  console.error('사용법: LIVE_ADMIN_KEY=<강사 키> node tests/live/admin-users-top.mjs https://<사이트> [--out dir]');
  process.exit(2);
}
mkdirSync(OUT, { recursive: true });

let failures = 0;
const mask = (text) => String(text ?? '').replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, '***@***'); // 라이브 화면에는 실제 이메일이 있어서 출력에는 남기지 않아요
const check = (ok, message) => {
  if (!ok) failures++;
  console.log(`${ok ? '✔' : '✖'} ${mask(message)}`);
};
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const clean = (text) => String(text ?? '').split(KEY).join('***');
const num = (text) => Number(String(text ?? '').replace(/[^0-9]/g, ''));
const SIZES = [[1920, 1080], [1440, 900], [1280, 800], [1024, 768]];
const SCHEMES = ['light', 'dark'];
const PAGE = 50; // admin/challenge-model.js PAGE_SIZE

/** Runs in the page: where the user card, the summary tiles, the list box and the search box sit. */
function geometry() {
  const r = (el) => el?.getBoundingClientRect();
  const users = document.querySelector('.adm-ch-users');
  const tiles = document.querySelector('.adm-ch-tiles');
  const body = document.querySelector('.adm-ch-body');
  const list = document.querySelector('.adm-ch-list');
  const search = document.querySelector('#chSearch');
  const head = document.querySelector('.adm-ch-head-row');
  const rows = [...document.querySelectorAll('.adm-ch-rows .adm-ch-item')];
  const u = r(users);
  const t = r(tiles);
  const l = r(list);
  const s = r(search);
  return {
    firstIsUsers: body?.firstElementChild === users,
    above: Boolean(u && t) && u.bottom <= t.top + 1,
    usersTop: u ? Math.round(u.top + scrollY) : null,
    tilesTop: t ? Math.round(t.top + scrollY) : null,
    listH: l ? Math.round(l.height) : null,
    listScrolls: l ? l.scrollHeight - l.clientHeight : null,
    listOverflowY: list ? getComputedStyle(list).overflowY : null,
    headSticky: head ? getComputedStyle(head).position : null,
    searchVisible: Boolean(s) && s.top >= 0 && s.bottom <= innerHeight,
    searchBottom: s ? Math.round(s.bottom) : null,
    rowCount: rows.length,
    visibleRows: rows.filter((x) => {
      const b = x.getBoundingClientRect();
      return b.top >= 0 && b.bottom <= innerHeight;
    }).length,
    pts: rows.map((x) => Number((x.querySelector('.adm-ch-pts b')?.textContent ?? '').replace(/[^0-9]/g, ''))),
    nick: rows[0]?.querySelector('.adm-ch-nick')?.textContent?.trim() ?? '',
    tilePoints: Number((document.querySelector('[data-tile="points"] b')?.textContent ?? '').replace(/[^0-9]/g, '')),
    moreInList: Boolean(document.querySelector('.adm-ch-list [data-act="more"]')),
    moreAnywhere: Boolean(document.querySelector('[data-act="more"]')),
    overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    vh: innerHeight,
    vw: innerWidth,
  };
}
const expectedBox = (vh) => Math.min(720, Math.max(320, vh - 507));

async function main() {
  let browser;
  for (const options of [process.env.PW_CHANNEL ? { channel: process.env.PW_CHANNEL } : null, { channel: 'chrome' }, { channel: 'msedge' }, {}].filter(Boolean)) {
    try {
      browser = await chromium.launch({ ...options, args: ['--no-first-run', '--disable-background-networking', '--disable-gpu'] });
      break;
    } catch {}
  }
  if (!browser) {
    console.error('브라우저를 실행할 수 없어요');
    process.exit(2);
  }
  let mockLatency = 15;
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: 'light', deviceScaleFactor: 1 });
  context.setDefaultTimeout(30000);
  await context.route('https://cdn.jsdelivr.net/**', (r) => r.fulfill({ status: 200, contentType: 'text/css', body: '' }));
  if (LOCAL) {
    // 로컬 mock 서버: 브라우저 안 가짜 API (서버 호출 없음). 지연은 단계마다 바꿔 끼울 수 있어요.
    await context.route('**/assets/js/shared/config.js', (r) =>
      r.fulfill({ contentType: 'text/javascript', body: `window.HL_CONFIG = { apiBase: '', timeoutMs: 10000, pollMs: 2000, mockAdminKey: 'demo', mockLatencyMs: ${mockLatency}, features: { classMode: false } };` }),
    );
  }
  const page = await context.newPage();
  const errs = [];
  const writes = [];
  page.on('console', (m) => m.type() === 'error' && !/Failed to load resource/.test(m.text()) && errs.push(`console: ${clean(m.text())}`));
  page.on('pageerror', (e) => errs.push(`pageerror: ${clean(e.message)}`));
  page.on('response', (r) => r.status() >= 400 && !/jsdelivr/.test(r.url()) && errs.push(`HTTP ${r.status()} ${r.request().method()} ${new URL(r.url()).pathname}`));
  page.on('request', (req) => {
    const u = new URL(req.url());
    if (u.pathname.startsWith('/api/') && !['GET', 'HEAD', 'OPTIONS'].includes(req.method())) writes.push(`${req.method()} ${u.pathname}`);
  });
  const sorts = [];
  page.on('request', (req) => {
    const u = new URL(req.url());
    if (u.pathname === '/api/admin/users' && u.searchParams.get('sort')) sorts.push(u.searchParams.get('sort'));
  });

  const rowsLoaded = (min = 1) => page.waitForFunction((n) => document.querySelectorAll('[data-f="table"]:not([hidden]) .adm-ch-rows .adm-ch-item').length >= n, min, { timeout: 45000 });
  const tilesTop = () => page.locator('.adm-ch-tiles').evaluate((el) => Math.round(el.getBoundingClientRect().top + scrollY));

  /* ── 로그인(한 번) ── */
  await page.goto(`${BASE}/admin/`, { waitUntil: 'domcontentloaded' });
  await page.locator('#adminKey').waitFor();
  // 로컬 mock 서버에는 사용자가 없어서 브라우저 안 mock DB 에 데모 사용자를 채워요 (DEMO_USERS=60 이면 "더 보기"도 나와요)
  if (LOCAL) await page.evaluate(async (n) => (await import('/assets/js/shared/mock-api.js')).seedChallengeDemo({ users: n }), Number(process.env.DEMO_USERS) || 12);
  await page.locator('#adminKey').fill(KEY);
  await page.locator('#adminKey').press('Enter');
  await page.locator('.adm-ch-tiles').waitFor({ timeout: 45000 });
  await rowsLoaded(1);
  await sleep(500);

  /* ── ① 기본 모양(1440x900 라이트) ── */
  {
    const g = await page.evaluate(geometry);
    check(g.firstIsUsers && g.above, `사용자 카드가 DOM 맨 앞이고(Tab 순서 = 화면 순서) 화면에서 "한눈에 보기" 타일 위에 있어요 (카드 위 ${g.usersTop}px · 타일 위 ${g.tilesTop}px)`);
    check(/이메일이나 닉네임으로 찾기/.test((await page.locator('#chSearch').getAttribute('placeholder')) ?? '') && g.pts.length > 0 && g.pts.every((p) => Number.isFinite(p)), `검색창 · 정렬 · 사용자별 포인트(${g.pts.length}명, 숫자 열)가 첫 카드에 있어요`);
    if (LOCAL) await page.screenshot({ path: join(OUT, 'admin-1440-light.png') }); // 라이브 화면에는 사용자 이메일이 보여서 스크린샷은 로컬 mock 에서만 남겨요
  }

  /* ── ③ 타일 위치: 로딩(스켈레톤) → 목록 → 검색 동안 그대로 ── */
  {
    await page.addInitScript(() => {
      window.__tops = [];
      const t0 = performance.now();
      const id = setInterval(() => {
        const el = document.querySelector('.adm-ch-tiles');
        const rows = document.querySelectorAll('.adm-ch-rows .adm-ch-item').length;
        const skel = Boolean(document.querySelector('.adm-ch-list.is-skel, .adm-ch-skel:not([hidden])'));
        if (el) window.__tops.push([Math.round(performance.now() - t0), Math.round(el.getBoundingClientRect().top + scrollY), rows, skel]);
        if (performance.now() - t0 > 14000) clearInterval(id);
      }, 30);
    });
    // 사용자 목록 응답을 1.5초 늦춰서 스켈레톤 구간을 길게 만들어요 (읽기 전용: 응답을 그대로 전달만 해요)
    if (LOCAL) mockLatency = 1500;
    else
      await page.route(/\/api\/admin\/users(\?|$)/, async (route) => {
        if (route.request().method() === 'GET') await sleep(1500);
        await route.continue();
      });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await rowsLoaded(1);
    await sleep(600);
    const tops = await page.evaluate(() => window.__tops);
    const set = new Set(tops.map((t) => t[1]));
    const loading = tops.filter((t) => t[2] === 0);
    const loaded = tops.filter((t) => t[2] > 0);
    check(set.size === 1 && loading.length >= 3 && loaded.length >= 3, `로딩 전후 타일 시작 위치가 같아요: 읽은 ${tops.length}번 중 목록이 비어 있는 동안 ${loading.length}번 · 목록이 뜬 뒤 ${loaded.length}번, 위치 ${[...set].join('/')}px (하나여야 해요)`);
    if (LOCAL) mockLatency = 15;
    else await page.unroute(/\/api\/admin\/users(\?|$)/);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await rowsLoaded(1);
    await sleep(400);
  }

  /* ── ④ 검색 · 정렬 · 행 → 상세 · 더 보기 ── */
  {
    const g0 = await page.evaluate(geometry);
    const top0 = g0.tilesTop;
    const total = g0.rowCount;
    const term = Array.from(g0.nick).slice(0, 2).join('');
    if (term.length >= 1) {
      await page.locator('#chSearch').pressSequentially(term, { delay: 40 });
      await page.waitForFunction((n) => /^검색 결과 \d+명$/.test(document.querySelector('[data-f="matched"]')?.textContent?.trim() ?? '') && document.querySelectorAll('.adm-ch-rows .adm-ch-item').length <= n, total, { timeout: 15000 }).catch(() => {});
      await sleep(500);
      const hit = await page.evaluate(geometry);
      const matched = (await page.locator('[data-f="matched"]').innerText()).trim();
      check(/^검색 결과 \d+명$/.test(matched) && hit.rowCount >= 1 && hit.rowCount <= total && hit.tilesTop === top0, `검색(닉네임 앞 ${term.length}글자): "${matched}" · 목록 ${total}명 → ${hit.rowCount}명 · 타일 위치 ${top0} → ${hit.tilesTop}px (그대로여야 해요)`);
      await page.locator('[data-act="clear-search"]').click();
      await rowsLoaded(total);
    } else console.log('  (첫 사용자에게 닉네임이 없어서 검색 점검은 건너뛰었어요)');
    await page.locator('#chSearch').fill('없는사람zzz');
    await page.locator('[data-f="usersState"]').getByText('찾는 사용자가 없어요').waitFor({ timeout: 15000 });
    const none = await page.evaluate(geometry);
    check(none.rowCount === 0 && none.tilesTop === top0 && none.listH === g0.listH, `검색 결과 없음: "찾는 사용자가 없어요" · 타일 위치 ${top0} → ${none.tilesTop}px · 목록 상자 높이 ${g0.listH} → ${none.listH}px (그대로여야 해요)`);
    await page.locator('[data-f="usersState"]').getByRole('button', { name: '검색어 지우기' }).click();
    await rowsLoaded(total);

    // 정렬: 서버로 sort=points 요청이 나가고(로컬 mock 은 요청이 없어요) 목록이 포인트 많은 순이에요
    const before = sorts.length;
    await page.locator('#chSort').selectOption('points');
    await page.waitForFunction(() => {
      const v = [...document.querySelectorAll('.adm-ch-rows .adm-ch-item .adm-ch-pts b')].map((b) => Number((b.textContent ?? '').replace(/[^0-9]/g, '')));
      return v.length > 0 && v.every((x, i) => i === 0 || v[i - 1] >= x);
    }, undefined, { timeout: 15000 }).catch(() => {});
    await sleep(400);
    const byPts = await page.evaluate(geometry);
    const desc = byPts.pts.every((x, i) => i === 0 || byPts.pts[i - 1] >= x);
    check(desc && byPts.pts.length === total && (LOCAL || sorts.slice(before).includes('points')), `정렬 "포인트 많은 순": 포인트 ${byPts.pts.slice(0, 6).join(' ≥ ')}${byPts.pts.length > 6 ? ' …' : ''} 내림차순 ${desc} · ${LOCAL ? '(mock: 요청 없음)' : `서버 요청 sort=${[...new Set(sorts.slice(before))].join(',')}`}`);
    await page.locator('#chSort').selectOption('lastSeenAt');
    await sleep(600);
    await rowsLoaded(1);

    // 사용자별 포인트 합 = "지급한 포인트" 타일 (목록이 한 쪽에 다 들어올 때)
    let g1 = await page.evaluate(geometry);
    if (!g1.moreAnywhere) {
      let sum = g1.pts.reduce((a, b) => a + b, 0);
      if (sum !== g1.tilePoints) {
        await sleep(6000); // 5초마다 새로 읽는 통계가 따라올 시간을 줘요
        g1 = await page.evaluate(geometry);
        sum = g1.pts.reduce((a, b) => a + b, 0);
      }
      check(sum === g1.tilePoints, `사용자별 포인트 합 ${sum.toLocaleString('en-US')} = "지급한 포인트" 타일 ${g1.tilePoints.toLocaleString('en-US')} (사용자 ${g1.rowCount}명)`);
    } else console.log('  (사용자가 한 쪽을 넘어서 포인트 합 비교는 건너뛰었어요)');

    // 행 → 상세 서랍 (보기만: 삭제 단추는 누르지 않아요)
    await page.locator('.adm-ch-row').first().click();
    await page.locator('.adm-ch-drawer__panel').waitFor({ timeout: 15000 });
    await page.waitForFunction(() => document.querySelector('.adm-ch-drawer [data-f="body"]')?.getAttribute('aria-busy') === 'false', undefined, { timeout: 20000 }).catch(() => {});
    await sleep(700); // 서랍이 옆에서 밀려 들어오는 움직임이 끝날 때까지
    const dr = await page.evaluate(() => {
      const panel = document.querySelector('.adm-ch-drawer__panel');
      const b = panel?.getBoundingClientRect();
      return { text: (panel?.innerText ?? '').length, del: Boolean(panel?.querySelector('[data-act="delete"]')), inside: Boolean(b) && b.right <= innerWidth + 1 && b.left >= 0, overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth, title: (document.querySelector('.adm-ch-drawer .adm-ch-nick')?.textContent ?? '').trim().length };
    });
    check(dr.text > 40 && dr.title > 0 && dr.del && dr.inside && dr.overflowX <= 0, `행을 누르면 상세 서랍이 열려요: 내용 ${dr.text}자 · 이름 있음 · "사용자 삭제" 단추 보임(누르지 않음) · 화면 안 ${dr.inside} · 가로 넘침 ${dr.overflowX}`);
    await page.keyboard.press('Escape');
    await page.locator('.adm-ch-drawer').waitFor({ state: 'detached', timeout: 10000 }).catch(() => {});
    const back = await page.evaluate(() => ({ closed: !document.querySelector('.adm-ch-drawer'), focusRow: Boolean(document.activeElement?.matches?.('.adm-ch-row')) }));
    check(back.closed && back.focusRow, `Esc 로 서랍이 닫히고 그 행으로 포커스가 돌아와요 (닫힘 ${back.closed} · 포커스 ${back.focusRow})`);

    // 더 보기: 목록 상자 안에 있어요 (사용자가 50명을 넘을 때만 나와요)
    const more = await page.evaluate(geometry);
    if (more.moreAnywhere) {
      check(more.moreInList, '"더 보기" 단추가 목록 상자 안에 있어요');
      const rowsBefore = more.rowCount;
      await page.locator('[data-act="more"]').click();
      await page.waitForFunction((n) => document.querySelectorAll('.adm-ch-rows .adm-ch-item').length > n, rowsBefore, { timeout: 15000 }).catch(() => {});
      const after = await page.evaluate(geometry);
      check(after.rowCount > rowsBefore && after.tilesTop === top0, `"더 보기": 사용자 ${rowsBefore}명 → ${after.rowCount}명 · 타일 위치 그대로 ${after.tilesTop}px`);
    } else console.log(`  (사용자 ${more.rowCount}명이라 "더 보기"는 안 나와요 — 50명이 넘는 경우는 로컬 e2e 가 확인해요)`);
  }

  /* ── ② PC 폭 4 × 라이트/다크 ── */
  for (const scheme of SCHEMES) {
    for (const [w, h] of SIZES) {
      const tag = `${w}x${h} ${scheme}`;
      await page.setViewportSize({ width: w, height: h });
      await page.emulateMedia({ colorScheme: scheme });
      await page.reload({ waitUntil: 'domcontentloaded' });
      await rowsLoaded(1);
      await sleep(500);
      const g = await page.evaluate(geometry);
      const issues = (await page.evaluate(auditPageLayout, { roots: ['.adm-ch-users', '.adm-ch-tiles'], header: false })).filter((p) => !/span\.adm-sr\(|span\.adm-ch-chip__t\(|span\.adm-ch-mail\(/.test(p)); // .adm-sr = 화면 낭독기용 숨은 글 · .adm-ch-chip__t = 긴 챌린지 이름을 …로 줄여 보이는 칩(전체 이름은 title 에 있어요) · .adm-ch-mail = 긴 이메일을 …로 줄이는 칸(아래에서 전체 주소가 title 에 있는지 따로 확인): 셋 다 일부러 잘려 있어요
      // 말줄임이 된 이메일(수령 열이 생긴 뒤 좁은 폭에서 긴 주소가 …로 보일 수 있어요)은 전체 주소가 title 로 남아 있어야 해요. 주소 자체는 출력하지 않고 개수만 적어요.
      const mails = await page.evaluate(() => {
        const cut = [...document.querySelectorAll('.adm-ch-mail')].filter((e) => e.scrollWidth > e.clientWidth + 0.5);
        return { cut: cut.length, noTitle: cut.filter((e) => !e.title || e.title.trim() !== e.textContent.trim()).length };
      });
      const wantH = expectedBox(h);
      const ok = g.firstIsUsers && g.above && Math.abs(g.listH - wantH) <= 2 && g.listOverflowY === 'auto' && g.headSticky === 'sticky' && g.searchVisible && g.overflowX <= 0 && issues.length === 0 && mails.noTitle === 0;
      check(
        ok,
        `강사 화면 ${tag}: 사용자 카드가 타일 위(${g.usersTop} < ${g.tilesTop}px) · 목록 상자 ${g.listH}px(기대 ${wantH}) 안에서 스크롤(${g.listOverflowY}) · 열 머리줄 ${g.headSticky} · 검색창이 첫 화면 안(아래 ${g.searchBottom}/${h}px) · 첫 화면에 보이는 사용자 ${g.visibleRows}/${g.rowCount}줄 · 가로 넘침 ${g.overflowX} · 말줄임 이메일 ${mails.cut}개(전체 주소가 title 에 없는 것 ${mails.noTitle}) · 레이아웃 감사 ${issues.length === 0 ? '문제 0' : issues.slice(0, 2).join(' | ')}`,
      );
      if (w === 1440 && LOCAL) await page.screenshot({ path: join(OUT, `admin-${w}-${scheme}.png`) });
    }
  }
  const first = await page.evaluate(geometry);
  void first;

  check(writes.length === 0 || (writes.length === 1 && /admin\/login/.test(writes[0])), `서버에 쓰는 요청 없음: 로그인 말고는 GET 만 나갔어요 (쓰기 요청 ${writes.length}개${writes.length ? ': ' + writes.join(', ') : ''})`);
  check(errs.length === 0, `콘솔 오류 · 요청 실패 0건${errs.length ? ' — ' + errs.slice(0, 3).join(' | ') : ''}`);
  await browser.close();
}

try {
  await main();
} catch (error) {
  console.error(`✖ 시험이 중간에 멈췄어요: ${clean(error?.message ?? error).split('\n').slice(0, 6).join('\n')}`);
  failures++;
}
console.log(failures === 0 ? '✔ 모두 통과' : `✖ 실패 ${failures}건`);
process.exit(failures ? 1 : 0);
