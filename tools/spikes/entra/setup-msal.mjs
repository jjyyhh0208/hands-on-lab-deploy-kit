#!/usr/bin/env node
// 테스트 페이지용 MSAL.js 배포본(UMD)을 npm 타르볼에서 .vendor/ 로 꺼낸다 (저장소에는 커밋하지 않음).
// 사용: node setup-msal.mjs [버전=4.30.0]   → .vendor/msal-browser.min.js (+ sha256 출력)
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const version = process.argv[2] ?? '4.30.0';
const here = dirname(fileURLToPath(import.meta.url));
const work = mkdtempSync(join(tmpdir(), 'msal-'));
try {
  const run = (cmd, args) => execFileSync(cmd, args, { cwd: work, stdio: ['ignore', 'pipe', 'inherit'], shell: process.platform === 'win32' }).toString();
  run('npm', ['pack', `@azure/msal-browser@${version}`, '--silent']);
  run('tar', ['-xzf', `azure-msal-browser-${version}.tgz`]);
  const src = join(work, 'package', 'lib', 'msal-browser.min.js');
  mkdirSync(join(here, '.vendor'), { recursive: true });
  const dest = join(here, '.vendor', 'msal-browser.min.js');
  copyFileSync(src, dest);
  const bytes = readFileSync(dest);
  console.log(`@azure/msal-browser@${version} (MIT) → ${dest}`);
  console.log(`크기 ${bytes.length} B, sha256 ${createHash('sha256').update(bytes).digest('hex')}`);
} finally {
  rmSync(work, { recursive: true, force: true });
}
