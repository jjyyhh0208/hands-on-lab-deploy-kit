// One command to run the site against the REAL Azure Functions handlers locally (in-memory store, no Azure account):
//   npm run dev:real            → site http://localhost:8080 + API http://localhost:7071
//   npm run dev:real -- --port 8090 --api-port 7072
// The API's temporary instructor key is printed once; nothing is written to config.js on disk.
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT } from './lib.mjs';
import { startServer } from './serve.mjs';

const flag = (name, fallback) => {
  const at = process.argv.indexOf(name);
  return at > -1 ? Number(process.argv[at + 1]) || fallback : fallback;
};
const sitePort = flag('--port', 8080);
const apiPort = flag('--api-port', 7071);
const tsx = join(ROOT, 'api', 'node_modules', 'tsx', 'dist', 'cli.mjs');

if (!existsSync(tsx)) {
  console.error('api 의존성이 없어요. 먼저 실행하세요:  npm install --prefix api');
  process.exit(1);
}

const adminKey = process.env.LAB_ADMIN_KEY?.trim() || `dev-${randomBytes(9).toString('base64url')}`;
const api = spawn(process.execPath, [tsx, 'src/local/server.ts'], {
  cwd: join(ROOT, 'api'),
  stdio: ['ignore', 'pipe', 'inherit'],
  env: {
    ...process.env,
    PORT: String(apiPort),
    HL_STORE: process.env.HL_STORE || 'memory',
    LAB_ADMIN_KEY: adminKey,
    TOKEN_SECRET: process.env.TOKEN_SECRET || randomBytes(32).toString('base64url'),
    ALLOWED_ORIGIN: `http://localhost:${sitePort}`,
    ALLOW_LOCALHOST: 'true',
    LABS_MANIFEST_PATH: process.env.LABS_MANIFEST_PATH || join(ROOT, 'labs', 'index.json'),
  },
});

let ready = false;
api.stdout.on('data', (chunk) => {
  if (ready) return;
  if (!String(chunk).includes('Hands-on Lab API')) return;
  ready = true;
});

const stop = () => {
  api.kill();
  process.exit(0);
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
api.on('exit', (code) => {
  if (code) console.error(`API 가 종료됐어요 (코드 ${code}).`);
  process.exit(code ?? 0);
});

for (let i = 0; i < 100 && !ready; i++) await new Promise((resolve) => setTimeout(resolve, 150));
if (!ready) {
  console.error('API 가 시작되지 않았어요.');
  api.kill();
  process.exit(1);
}

await startServer(sitePort, { apiBase: `http://localhost:${apiPort}` });
console.log('');
console.log(`  사이트   http://localhost:${sitePort}   (config.js 의 apiBase 는 이 서버가 응답에서만 바꿔 줘요)`);
console.log(`  API      http://localhost:${apiPort}/api/health   (메모리 저장소 — 끄면 데이터가 사라져요)`);
console.log(`  강사 키  ${adminKey}   (이번 실행 전용, 저장되지 않아요)`);
console.log('  끝내려면 Ctrl+C');
