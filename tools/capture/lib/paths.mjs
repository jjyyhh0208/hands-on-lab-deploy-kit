// 경로 도우미: 바탕 화면(OneDrive 리디렉션 포함)과 샘플 폴더 위치
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { POWERSHELL } from './config.mjs';

export const SAMPLE_FOLDER_NAME = '핸즈온샘플';

let desktop;
export function desktopDir() {
  if (!desktop) {
    const script = "[Console]::OutputEncoding=[Text.Encoding]::UTF8; [Environment]::GetFolderPath('Desktop')";
    desktop = execFileSync(POWERSHELL, ['-NoProfile', '-Command', script], { encoding: 'utf8' }).trim();
  }
  return desktop;
}

export const sampleDir = (...parts) => join(desktopDir(), SAMPLE_FOLDER_NAME, ...parts);
