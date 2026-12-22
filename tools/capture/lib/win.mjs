// Windows 보조 스크립트(win.ps1) 호출 래퍼. 모든 좌표는 물리 픽셀이에요.
import { execFile } from 'node:child_process';
import { POWERSHELL, WIN_SCRIPT } from './config.mjs';

export function win(command, args = {}) {
  const b64 = Buffer.from(JSON.stringify(args), 'utf8').toString('base64');
  return new Promise((resolve, reject) => {
    execFile(
      POWERSHELL,
      ['-NoProfile', '-NonInteractive', '-STA', '-ExecutionPolicy', 'Bypass', '-File', WIN_SCRIPT, command, b64],
      { encoding: 'utf8', windowsHide: true, maxBuffer: 32 * 1024 * 1024 },
      (error, stdout, stderr) => {
        if (error) return reject(new Error(`win.ps1 ${command} 실패: ${stderr || error.message}`));
        const last = stdout.trim().split(/\r?\n/).filter(Boolean).pop();
        try {
          resolve(last ? JSON.parse(last) : null);
        } catch {
          reject(new Error(`win.ps1 ${command} 출력 파싱 실패: ${stdout}`));
        }
      },
    );
  });
}
