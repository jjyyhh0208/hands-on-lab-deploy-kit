// 캡처 도구 공통 설정. 환경변수로 덮어쓸 수 있어요. (프로필/인증 상태는 항상 레포 밖에 둡니다)
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const TOOL_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const REPO_ROOT = resolve(TOOL_DIR, '..', '..');
export const OUT_DIR = join(TOOL_DIR, 'out'); // .gitignore 대상
export const LABS_DIR = process.env.HOL_LABS_DIR ? resolve(process.env.HOL_LABS_DIR) : join(REPO_ROOT, 'labs'); // HOL_LABS_DIR: 점검용 임시 labs 폴더

const localAppData = process.env.LOCALAPPDATA ?? join(process.env.USERPROFILE ?? '.', 'AppData', 'Local');

// 로그인 상태가 들어 있는 브라우저 프로필 — 레포 밖(%LOCALAPPDATA%)에 둡니다. 절대 커밋 금지.
export const PROFILE_DIR = process.env.HOL_PROFILE_DIR ?? join(localAppData, 'hands-on-lab', 'playwright-profile');

// 모든 캡처 이미지의 크기. lab.json 의 viewport 와 같아야 해요. (물리 픽셀 = CSS 픽셀, 배율 1)
// 다른 크기는 HOL_VIEWPORT=1600x1000 처럼 지정하고 `node capture.mjs calibrate` 로 먼저 점검하세요.
const vp = /^(\d{3,4})x(\d{3,4})$/.exec(process.env.HOL_VIEWPORT ?? '');
export const VIEWPORT = vp ? { w: Number(vp[1]), h: Number(vp[2]) } : { w: 1600, h: 1000 };

export const CDP_PORT = Number(process.env.HOL_CDP_PORT ?? 9333);
export const LOCALE = 'ko-KR';

export const COPILOT_URL = process.env.HOL_START_URL ?? 'https://m365.cloud.microsoft/chat';

// Windows 가 알려 주는 설치 폴더(환경 변수)를 먼저 쓰고, 없을 때만 표준 위치로 돌아가요.
const programFiles = process.env.ProgramFiles ?? 'C:\\Program Files';
const programFilesX86 = process.env['ProgramFiles(x86)'] ?? 'C:\\Program Files (x86)';
const systemRoot = process.env.SystemRoot ?? process.env.windir ?? 'C:\\Windows';

const edgeCandidates = [
  process.env.HOL_EDGE_PATH,
  join(programFilesX86, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
  join(programFiles, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
].filter(Boolean);

export function findEdge() {
  const found = edgeCandidates.find((p) => existsSync(p));
  if (!found) throw new Error('Microsoft Edge 를 찾지 못했어요. HOL_EDGE_PATH 환경변수로 msedge.exe 경로를 알려 주세요.');
  return found;
}

export const POWERSHELL = join(systemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
export const WIN_SCRIPT = join(TOOL_DIR, 'lib', 'win', 'win.ps1');
