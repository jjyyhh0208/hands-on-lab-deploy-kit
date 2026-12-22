/*
 * Desktop preview bundle (npm run bundle-preview): built into a temp folder here, then served by the bundled serve.ps1
 * exactly like a user would (serve.bat → PowerShell HttpListener) and driven in a browser with the mock API.
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { after, before, describe, it } from 'node:test';
import { BUNDLE_NAME, bundlePreview, resolveDesktop } from '../../tools/build/bundle-preview.mjs';
import { launchBrowser } from './lib/env.mjs';
import { ROOT } from './lib/site.mjs';
import { sleep } from './lib/ui.mjs';

const freePort = () =>
  new Promise((resolve, reject) => {
    const probe = createServer();
    probe.once('error', reject);
    probe.listen(0, () => {
      const { port } = probe.address();
      probe.close(() => resolve(port));
    });
  });

describe('Windows 바탕 화면 미리보기 번들', { concurrency: false, skip: process.platform !== 'win32' }, () => {
  const work = join(ROOT, '.tmp', 'e2e', `bundle-${process.pid}`);
  let bundle;
  let server;
  let browser;
  let origin;

  before(async () => {
    rmSync(work, { recursive: true, force: true });
    mkdirSync(work, { recursive: true });
    bundle = bundlePreview({ baseDir: work, classMode: true });
    const port = await freePort();
    server = spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', join(bundle.target, 'serve.ps1'), '-Port', String(port), '-NoOpen'], { windowsHide: true, stdio: 'ignore' });
    origin = `http://localhost:${port}`;
    for (let i = 0; i < 100; i++) {
      try {
        if ((await fetch(`${origin}/`)).ok) break;
      } catch {}
      await sleep(200);
    }
    browser = await launchBrowser();
  });
  after(async () => {
    server?.kill();
    await Promise.race([browser?.close(), sleep(5000)]);
    rmSync(work, { recursive: true, force: true });
  });

  it('바탕 화면 경로를 Windows 알려진 폴더로 찾아요 (OneDrive 리디렉션 포함)', () => {
    const desktop = resolveDesktop();
    assert.ok(existsSync(desktop), desktop);
    assert.ok(!process.env.USERPROFILE || desktop.toLowerCase().startsWith(process.env.USERPROFILE.toLowerCase()) || /onedrive/i.test(desktop) || existsSync(desktop));
  });

  it('번들 폴더에는 사이트 + serve.bat/serve.ps1/읽어보세요.txt 만 있고 mock 설정이에요', () => {
    assert.equal(bundle.target, join(work, BUNDLE_NAME));
    for (const file of ['index.html', 'serve.bat', 'serve.ps1', '읽어보세요.txt', 'admin/index.html', 'lab/index.html', 'join/index.html', 'labs/index.json', 'labs/_example/lab.json']) {
      assert.ok(existsSync(join(bundle.target, file)), file);
    }
    assert.match(readFileSync(join(bundle.target, 'assets/js/shared/config.js'), 'utf8'), /apiBase: ''/);
    assert.equal(readFileSync(join(bundle.target, 'serve.ps1'))[0], 0xef, 'PowerShell 5.1 이 한글을 읽도록 UTF-8 BOM');
    assert.ok(!existsSync(join(bundle.target, 'api')) && !existsSync(join(bundle.target, 'tests')) && !existsSync(join(bundle.target, 'node_modules')));
  });

  it('serve.ps1 이 파일을 서빙하고, 스크립트/숨김 파일은 숨겨요', async () => {
    assert.equal((await fetch(`${origin}/`)).status, 200);
    assert.match((await fetch(`${origin}/assets/js/shared/config.js`)).headers.get('content-type'), /javascript/);
    assert.equal((await fetch(`${origin}/labs/index.json`)).headers.get('content-type'), 'application/json; charset=utf-8');
    for (const hidden of ['serve.ps1', 'serve.bat', '.hl-preview-bundle', '../package.json', '%2e%2e/%2e%2e/Windows/win.ini', 'nope.html']) {
      assert.equal((await fetch(`${origin}/${hidden}`)).status, 404, hidden);
    }
  });

  it('브라우저에서: 포털 → 강사 로그인(demo) → 클래스 만들기 → 수강생 참여가 한 브라우저 안에서 동작해요', async () => {
    const context = await browser.newContext({ viewport: { width: 1280, height: 860 } });
    await context.route('https://cdn.jsdelivr.net/**', (route) => route.fulfill({ status: 200, contentType: 'text/css', body: '' }));
    const errors = [];
    const admin = await context.newPage();
    admin.on('pageerror', (e) => errors.push(e.message));
    await admin.goto(`${origin}/`);
    await admin.locator('.ptl-topic').first().waitFor();
    await admin.goto(`${origin}/admin/`);
    await admin.locator('#adminKey').fill('demo');
    await admin.locator('#loginSubmit').click();
    await admin.locator('#newClass').waitFor();
    await admin.locator('#newClass').click();
    await admin.locator('.kit-modal #newTitle').fill('번들 확인');
    await admin.locator('.kit-modal label.kit-choice').first().click();
    await admin.locator('.kit-modal').getByRole('button', { name: '만들기' }).click();
    await admin.locator('.adm-head__title').waitFor();
    const classId = new URL(admin.url()).searchParams.get('class');
    await admin.locator('#enrollToggle').check();
    await admin.locator('[data-gate="1-1"]').check();

    const student = await context.newPage();
    student.on('pageerror', (e) => errors.push(e.message));
    await student.goto(`${origin}/join/?class=${classId}`);
    await student.locator('#nick').fill('미리보기');
    await student.locator('#submit').click();
    await student.waitForURL(/\/lab\/\?class=/, { timeout: 20000 });
    // the first topic's first section opens on its intro screen (when it has one): "시작하기" is client only
    await student.waitForFunction(() => ['intro', 'play'].includes(document.querySelector('.pl')?.dataset.phase), undefined, { timeout: 20000 });
    await student.locator('.pl-screen [data-act="start-section"]').click({ timeout: 1500 }).catch(() => {});
    await student.locator('.pl [data-pl="hotspot"]').waitFor();
    assert.deepEqual(errors, []);
    await context.close();
  });

  it('참고: file:// 로 index.html 을 직접 열면 ES 모듈/fetch 제한으로 주제 목록이 뜨지 않아요 (그래서 serve.bat 이 필요)', async (t) => {
    const context = await browser.newContext();
    await context.route('https://cdn.jsdelivr.net/**', (route) => route.fulfill({ status: 200, contentType: 'text/css', body: '' }));
    const page = await context.newPage();
    const errors = [];
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(pathToFileURL(join(bundle.target, 'index.html')).href);
    await page.waitForTimeout(2500);
    const topics = await page.locator('.ptl-topic').count();
    t.diagnostic(`file:// → 주제 카드 ${topics}개, 오류 ${errors.length}건 (${errors[0] ?? '-'})`);
    assert.equal(topics, 0, 'file:// 에서도 열린다면 serve.bat 안내를 줄여도 돼요');
    await context.close();
  });
});
