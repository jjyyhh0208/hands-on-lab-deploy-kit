// Writes a static, mock-API-backed copy of the site to the Windows Desktop folder "핸즈온랩_미리보기".
//   npm run bundle-preview                 → <Desktop>\핸즈온랩_미리보기   (Desktop = Windows known folder, OneDrive-redirected OK)
//   npm run bundle-preview -- --out <dir>  → <dir>\핸즈온랩_미리보기       (for tests / other machines)
// The bundle needs a local web server (ES modules + fetch do not work from file://), so serve.bat/serve.ps1 are included.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ROOT } from './lib.mjs';
import { buildSite } from './build-site.mjs';

export const BUNDLE_NAME = '핸즈온랩_미리보기';
const MARKER = '.hl-preview-bundle';
const BOM = '\uFEFF';

/** Windows known-folder lookup (handles OneDrive "바탕 화면"). Base64 keeps Korean paths intact through the pipe. */
export function resolveDesktop() {
  if (process.platform === 'win32') {
    try {
      const script = "[Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes([Environment]::GetFolderPath('Desktop')))";
      const out = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { encoding: 'utf8', windowsHide: true }).trim();
      const path = Buffer.from(out, 'base64').toString('utf8');
      if (path && existsSync(path)) return path;
    } catch {}
  }
  const fallback = join(homedir(), 'Desktop');
  if (existsSync(fallback)) return fallback;
  throw new Error('바탕 화면 폴더를 찾지 못했어요. --out <폴더> 로 위치를 직접 알려 주세요.');
}

export function bundlePreview({ baseDir, classMode = null } = {}) {
  const target = join(baseDir ? resolve(baseDir) : resolveDesktop(), BUNDLE_NAME);
  if (existsSync(target) && readdirSync(target).length && !existsSync(join(target, MARKER))) {
    throw new Error(`이미 있는 폴더라서 덮어쓰지 않았어요: ${target}\n(미리보기 번들이 만든 폴더만 다시 만들 수 있어요. 폴더 이름을 바꾸거나 지우고 다시 실행해 주세요.)`);
  }
  // classMode null = the shipped default (class screens hidden, challenge-only); `--class-mode on` brings them back
  const { labs } = buildSite({ out: target, apiBase: '', designSystem: false, classMode });
  mkdirSync(target, { recursive: true });
  writeFileSync(join(target, MARKER), 'created by npm run bundle-preview\n');

  const templates = join(ROOT, 'tools', 'preview');
  const crlf = (text) => text.replace(/^\uFEFF/, '').replace(/\r?\n/g, '\r\n');
  // .bat needs CRLF + ASCII; .ps1/.txt get a BOM so Windows PowerShell 5.1 / Notepad read the Korean text as UTF-8
  writeFileSync(join(target, 'serve.bat'), crlf(readFileSync(join(templates, 'serve.bat'), 'utf8')));
  for (const [source, name] of [['serve.ps1', 'serve.ps1'], ['README.txt', '읽어보세요.txt']]) {
    writeFileSync(join(target, name), BOM + crlf(readFileSync(join(templates, source), 'utf8')));
  }
  return { target, labs };
}

function main() {
  const at = process.argv.indexOf('--out');
  const classAt = process.argv.indexOf('--class-mode');
  try {
    const { target, labs } = bundlePreview({ baseDir: at > -1 ? process.argv[at + 1] : undefined, classMode: classAt > -1 ? process.argv[classAt + 1] : process.env.CLASS_MODE });
    console.log(`✔ 미리보기 번들 생성 → ${target}`);
    console.log(`  랩 ${labs.length}개: ${labs.join(', ')}  ·  API: 브라우저 mock (강사 키 demo)`);
    console.log('  실행: 폴더의 serve.bat 더블클릭 → http://localhost:8765/');
    console.log('  (file:// 로 index.html 을 직접 열면 ES 모듈/fetch 제한으로 동작하지 않아요)');
  } catch (error) {
    console.error(`✖ ${error.message}`);
    process.exit(1);
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
