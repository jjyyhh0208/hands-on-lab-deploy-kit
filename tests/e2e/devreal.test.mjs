/* npm run dev:real — site + real handlers with one command; the on-disk config.js keeps apiBase '' (mock). */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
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

if ((process.env.E2E_API ?? 'real').split(',').includes('real')) {
  describe('npm run dev:real', { concurrency: false }, () => {
    let child;
    let output = '';
    let sitePort;
    let apiPort;
    let key;
    let browser;

    before(async () => {
      [sitePort, apiPort] = [await freePort(), await freePort()];
      child = spawn(process.execPath, [join(ROOT, 'tools', 'build', 'dev-real.mjs'), '--port', String(sitePort), '--api-port', String(apiPort)], { cwd: ROOT, windowsHide: true, env: { ...process.env, HL_CLASS_MODE: 'on' } });
      child.stdout.on('data', (chunk) => (output += chunk));
      child.stderr.on('data', (chunk) => (output += chunk));
      for (let i = 0; i < 300 && !/강사 키\s+\S+/.test(output); i++) await sleep(200);
      key = /강사 키\s+(\S+)/.exec(output)?.[1];
      assert.ok(key, `dev:real 이 시작되지 않았어요:\n${output}`);
      browser = await launchBrowser();
    });
    after(async () => {
      child?.kill();
      await Promise.race([browser?.close(), sleep(5000)]);
    });

    it('config.js 는 응답에서만 API 주소로 바뀌고, 디스크의 파일은 mock 그대로예요', async () => {
      const served = await (await fetch(`http://localhost:${sitePort}/assets/js/shared/config.js`)).text();
      assert.match(served, new RegExp(`apiBase: 'http://localhost:${apiPort}'`));
      assert.match(readFileSync(join(ROOT, 'assets', 'js', 'shared', 'config.js'), 'utf8'), /apiBase: ''/);
      assert.ok(!output.includes('TOKEN_SECRET'));
    });

    it('브라우저에서 임시 강사 키로 로그인하면 실제 API 로 클래스를 만들 수 있어요 (CORS 포함)', async () => {
      const context = await browser.newContext({ viewport: { width: 1280, height: 860 } });
      await context.route('https://cdn.jsdelivr.net/**', (route) => route.fulfill({ status: 200, contentType: 'text/css', body: '' }));
      const page = await context.newPage();
      page.setDefaultTimeout(30000);
      const bad = [];
      page.on('pageerror', (e) => bad.push(e.message));
      await page.goto(`http://localhost:${sitePort}/admin/`);
      await page.locator('#adminKey').fill(key);
      await page.locator('#loginSubmit').click();
      await page.locator('#newClass').waitFor();
      await page.locator('#newClass').click();
      await page.locator('.kit-modal #newTitle').fill('dev:real 확인');
      await page.locator('.kit-modal label.kit-choice').first().click();
      await page.locator('.kit-modal').getByRole('button', { name: '만들기' }).click();
      await page.locator('.adm-head__title').waitFor();
      const classes = await (await fetch(`http://localhost:${apiPort}/api/classes/open`)).json();
      assert.deepEqual(classes, { classes: [] }, '참여는 아직 닫혀 있어요');
      assert.deepEqual(bad, []);
      await context.close();
    });
  });
}
