/*
 * Publishing under a GitHub *project* page (https://<user>.github.io/<repo>/): the BUILT site (tools/build/build-site.mjs,
 * the same output the Pages workflow deploys) is served under /hands-on-lab/ and driven only through its own links.
 * Any root-absolute URL would escape the prefix and shows up in site.misses.
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { modesFromEnv, startEnv } from './lib/env.mjs';
import { ROOT } from './lib/site.mjs';
import { dialog, joinUi, readRow, sleep, until, waitDone, waitPhase, waitRow } from './lib/ui.mjs';
import { hit } from '../player/helpers.mjs';

const PREFIX = 'hands-on-lab';

const walk = (dir) =>
  readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    return statSync(full).isDirectory() ? walk(full) : [full];
  });

describe('하위 경로 게시: 소스에 루트 절대 경로(/assets/…)가 없어요', () => {
  const files = ['index.html', 'admin', 'join', 'lab', 'login', 'challenges', 'portal', 'assets'].flatMap((entry) => {
    const full = join(ROOT, entry);
    return statSync(full).isDirectory() ? walk(full) : [full];
  });
  const SITE_DIRS = 'assets|admin|join|lab|login|challenges|labs|portal|docs';
  const RULES = [
    { name: 'HTML 속성', test: /\s(?:href|src|action|poster|content)=["']\/(?!\/)/, only: /\.html$/ },
    { name: 'CSS url()', test: /url\(\s*["']?\/(?!\/)/, only: /\.css$/ },
    { name: 'JS 문자열 경로', test: new RegExp(`["'\`]/(?:${SITE_DIRS})(?:/|["'\`])`), only: /\.m?js$/ },
    { name: 'JS import/fetch/URL 의 / 시작', test: /(?:from\s+|import\(\s*|fetch\(\s*|new URL\(\s*|location\.(?:href|assign|replace)\s*[=(]\s*)["'`]\/(?!\/)/, only: /\.m?js$/ },
  ];

  it('html/css/js 를 훑어 봐도 위반이 없어요', () => {
    const hits = [];
    for (const file of files) {
      const text = readFileSync(file, 'utf8');
      for (const rule of RULES) {
        if (!rule.only.test(file)) continue;
        text.split('\n').forEach((line, i) => {
          if (rule.test.test(line)) hits.push(`${relative(ROOT, file)}:${i + 1} [${rule.name}] ${line.trim().slice(0, 120)}`);
        });
      }
    }
    assert.deepEqual(hits, [], hits.join('\n'));
  });
});

/** Topic card on the portal; example-only deployments list samples directly, otherwise they sit in a collapsed <details>. */
async function topicCard(page, labId) {
  await page.locator('.ptl-topic').first().waitFor();
  const samples = page.locator('#samples');
  if ((await samples.isVisible()) && !(await samples.evaluate((node) => node.open))) await page.locator('#samplesTitle').click();
  return page.locator(`.ptl-topic[data-lab="${labId}"]`);
}

for (const mode of modesFromEnv(['mock', 'real'])) {
  describe(`하위 경로 게시 · 빌드 결과를 /${PREFIX}/ 아래에서 (${mode === 'real' ? '실제 핸들러' : '브라우저 mock'})`, { concurrency: false }, () => {
    let env;
    let instructor;
    let student;
    let classId;
    before(async () => {
      env = await startEnv({ mode, built: { prefix: PREFIX, designSystem: true } });
      const shared = await env.newContext();
      instructor = await env.newPage(shared, { name: 'instructor' });
      student = await env.newPage(mode === 'real' ? await env.newContext() : shared, { name: 'student' });
    });
    after(async () => env?.close());

    it('빌드 결과에는 공개할 파일만 있어요 (api/infra/tests/tools/node_modules 없음), config.js 는 API 오리진을 가져요', async () => {
      const top = readdirSync(env.dist).sort();
      assert.deepEqual(top, ['.nojekyll', 'admin', 'assets', 'challenges', 'docs', 'index.html', 'join', 'lab', 'labs', 'login', 'portal']);
      const all = walk(env.dist).map((f) => relative(env.dist, f).replaceAll('\\', '/'));
      const forbidden = all.filter((f) => /(^|\/)(node_modules|tests|tools|infra|api|\.github)\//.test(f) || /(^|\/)(local\.settings\.json|\.env[^/]*|package(-lock)?\.json|README[^/]*)$/i.test(f));
      assert.deepEqual(forbidden, [], '공개 사이트에 들어가면 안 되는 파일');
      assert.ok(all.includes('labs/index.json') && all.includes('labs/_example/lab.json'));
      assert.ok(!all.some((f) => f.startsWith('labs/e2e-')), '테스트용 합성 랩은 게시물에 없어요');
      const config = readFileSync(join(env.dist, 'assets', 'js', 'shared', 'config.js'), 'utf8');
      assert.match(config, new RegExp(`apiBase: '${mode === 'real' ? env.apiBase.replaceAll('.', '\\.') : ''}'`));
      for (const hidden of ['api/package.json', 'tests/e2e/lib/site.mjs', 'infra/main.bicep', 'tools/build/lib.mjs', 'package.json', 'node_modules/playwright/package.json', '.git/config']) {
        const res = await fetch(`${env.base}/${hidden}`);
        assert.ok([403, 404].includes(res.status), `${hidden} → ${res.status}`);
      }
      assert.equal((await fetch(`${env.base}/docs/design-system.html`)).status, 200, '디자인 시스템 문서는 선택적으로 포함돼요');
      env.site.misses.length = 0; // 위에서 일부러 요청한 없는 파일은 누수 집계에서 뺍니다
    });

    it('포털 → 강사 입장: 링크를 따라가면 /admin/ 이 같은 하위 경로 아래에서 열려요', async () => {
      await instructor.goto(`${env.base}/`);
      const card = await topicCard(instructor, 'e2e-multi');
      await card.waitFor();
      await card.getByRole('link', { name: /강사 입장/ }).click();
      await instructor.waitForURL(`${env.base}/admin/?lab=e2e-multi`);
      await instructor.locator('#adminKey').fill(env.adminKey);
      await instructor.locator('#loginSubmit').click();
      await instructor.locator('[data-create="e2e-multi"]').first().waitFor();
      await instructor.locator('.adm-topic[data-lab="e2e-multi"] [data-create]').click();
      const modal = instructor.locator('.kit-modal');
      await modal.locator('#newTitle').fill('프로젝트 페이지 교육');
      await modal.getByRole('button', { name: '만들기' }).click();
      await instructor.locator('.adm-head__title').waitFor();
      classId = new URL(instructor.url()).searchParams.get('class');
      assert.ok(classId);
      assert.ok(instructor.url().startsWith(`${env.base}/admin/`));
      await instructor.locator('#enrollToggle').check();
      await instructor.locator('[data-gate="1-1"]').check();
    });

    it('포털 → 클래스 참여 → 닉네임 → 수업 화면까지 모두 하위 경로 안에서 이어져요', async () => {
      await student.goto(`${env.base}/`);
      await (await topicCard(student, 'e2e-multi')).getByRole('link', { name: '클래스 참여' }).click();
      await student.waitForURL(`${env.base}/join/?lab=e2e-multi`);
      await student.locator('.jn-class', { hasText: '프로젝트 페이지 교육' }).waitFor();
      await student.locator('#nick').fill('하위경로');
      await student.locator('#submit').click();
      await student.locator('.jn-card').waitFor();
      await student.waitForURL(`${env.base}/lab/?class=${classId}`, { timeout: 20000 });
      await waitPhase(student, 'play');
      await student.waitForFunction(() => document.querySelector('.pl [data-pl="viewport"] img')?.complete && document.querySelector('.pl [data-pl="viewport"] img').naturalWidth > 0);
      assert.match(await student.locator('.pl [data-pl="viewport"] img').getAttribute('src'), new RegExp(`/${PREFIX}/labs/e2e-multi/shots/`));
      await hit(student);
      await waitDone(student, 1);
      await waitRow(instructor, '하위경로', (row) => row.pct === '1/6 · 17%' && row.online, { message: '명단에 1/6' });
    });

    it('혼자 해보기(솔로)와 디자인 시스템 문서도 하위 경로에서 열려요', async () => {
      const solo = await env.newPage(await env.newContext(), { name: 'solo' });
      await solo.goto(`${env.base}/`);
      await solo.locator('.ptl-topic').first().waitFor();
      await solo.locator('#labs .ptl-topic[data-lab="_example"], #sampleLabs .ptl-topic[data-lab="_example"]').first().waitFor({ state: 'attached' });
      await solo.goto(`${env.base}/lab/?lab=_example`);
      await solo.locator('.pl [data-pl="hotspot"]').waitFor();
      await solo.goto(`${env.base}/docs/design-system.html`);
      await solo.locator('h1').first().waitFor();
    });

    it('로그인 · 챌린지 허브 · 벤더링된 MSAL 도 하위 경로 안에서 열려요', async () => {
      const page = await env.newPage(await env.newContext(), { name: 'accounts' });
      const vendor = await fetch(`${env.base}/assets/vendor/msal/msal-browser.min.js`);
      assert.equal(vendor.status, 200, 'assets/vendor 는 공개 산출물에 포함돼요');
      assert.equal(createHash('sha256').update(Buffer.from(await vendor.arrayBuffer())).digest('hex'), '2b580165064a6a4ec041ebd44832299172688a23a42c3b81d65314799dba04eb', 'MSAL 파일이 README 의 SHA-256 과 같아요');
      assert.equal((await fetch(`${env.base}/assets/vendor/msal/LICENSE`)).status, 200, 'MIT 라이선스 사본도 함께 나가요');

      await page.goto(`${env.base}/login/`);
      if (mode === 'mock') {
        await page.locator('#email').fill('subpath@example.com');
        await page.locator('#signInBtn').click();
        await page.waitForURL(`${env.base}/challenges/`);
        await page.locator('#list').waitFor();
        await page.locator('#list[aria-busy="false"]').waitFor();
      } else {
        // 실제 API + auth 설정 없음(= 로그인이 아직 설정되지 않음): 오류 없이 안내만 나와요
        await page.locator('#stage').waitFor();
        await page.getByText(/로그인이 아직 (준비|설정)되지 않았어요/).first().waitFor();
        await page.goto(`${env.base}/challenges/`);
        await page.locator('#list[aria-busy="false"]').waitFor();
      }
      assert.deepEqual(page.errors, []);
    });

    it('루트 절대 경로로 새어 나간 요청이 없어요 (404 · 콘솔 오류 없음)', () => {
      const leaks = env.site.misses.filter((url) => !/favicon\.ico$/.test(url));
      assert.deepEqual(leaks, [], `하위 경로 밖/없는 파일을 요청했어요: ${leaks.join(', ')}`);
      const bad = [instructor, student].flatMap((page) => page.errors);
      assert.deepEqual(bad, [], bad.join('\n'));
    });
  });
}
