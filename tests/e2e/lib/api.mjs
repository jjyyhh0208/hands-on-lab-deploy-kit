import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { join } from 'node:path';
import { ROOT, mergedManifest } from './site.mjs';

const API_DIR = join(ROOT, 'api');
const TSX = join(API_DIR, 'node_modules', 'tsx', 'dist', 'cli.mjs');

const freePort = () =>
  new Promise((resolve, reject) => {
    const probe = createServer();
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const { port } = probe.address();
      probe.close(() => resolve(port));
    });
  });

/** A per-run manifest = site labs + synthetic fixtures, so the real handlers know the fixture lab's structure. */
function writeManifest(siteRoot, ext = false) {
  const dir = join(ROOT, '.tmp', 'e2e');
  mkdirSync(dir, { recursive: true });
  const file = join(dir, `labs-index-${process.pid}-${Date.now()}.json`);
  writeFileSync(file, JSON.stringify(mergedManifest(siteRoot, { ext })));
  return file;
}

/**
 * Starts the REAL Azure Functions handlers through `npm run dev:local` (api/src/local/server.ts, in-memory store).
 * Admin key and token secret are random per run and only live in this process' environment.
 * `ext` adds the tests/fixtures/labs-ext labs (a synthetic challenge) to the manifest; `env` overrides/extends the server environment (e.g. AUTH_MODE).
 */
export async function startRealApi({ origins, siteRoot = ROOT, env = {}, ext = false } = {}) {
  if (!existsSync(TSX)) throw new Error('api/node_modules 가 없어요. `npm install --prefix api` 를 먼저 실행하세요.');
  const port = await freePort();
  const adminKey = `e2e-${randomBytes(9).toString('base64url')}`;
  const child = spawn(process.execPath, [TSX, 'src/local/server.ts'], {
    cwd: API_DIR,
    windowsHide: true,
    env: {
      ...process.env,
      PORT: String(port),
      HL_STORE: 'memory',
      LAB_ADMIN_KEY: adminKey,
      TOKEN_SECRET: randomBytes(32).toString('base64url'),
      ALLOWED_ORIGIN: origins.join(','),
      LABS_MANIFEST_PATH: writeManifest(siteRoot, ext),
      ...env,
    },
  });

  let log = '';
  child.stdout.on('data', (chunk) => (log += chunk));
  child.stderr.on('data', (chunk) => (log += chunk));
  let exited = false;
  child.once('exit', () => (exited = true));

  const base = `http://localhost:${port}`;
  const deadline = Date.now() + 60000;
  for (;;) {
    if (exited) throw new Error(`로컬 API 가 바로 종료됐어요:\n${log}`);
    try {
      const res = await fetch(`${base}/api/health`);
      if (res.ok) break;
    } catch {}
    if (Date.now() > deadline) {
      child.kill();
      throw new Error(`로컬 API 가 시작되지 않았어요:\n${log}`);
    }
    await new Promise((resolve) => setTimeout(resolve, 150));
  }

  return {
    base,
    adminKey,
    log: () => log,
    stop: async () => {
      if (exited) return;
      child.kill();
      await new Promise((resolve) => {
        child.once('exit', resolve);
        setTimeout(resolve, 3000);
      });
    },
  };
}

/** Plain JSON call to the real API from Node (for assertions that must not depend on the UI). */
export async function apiJson(base, method, path, { token, body, origin } = {}) {
  const res = await fetch(`${base}${path}`, {
    method,
    headers: {
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(origin ? { Origin: origin } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  return { status: res.status, headers: res.headers, body: text ? JSON.parse(text) : null };
}
