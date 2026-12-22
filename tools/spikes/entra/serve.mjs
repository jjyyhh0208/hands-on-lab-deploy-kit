#!/usr/bin/env node
// 로컬 테스트 서버 (127.0.0.1:8080 전용). test-page/ 정적 파일 + .vendor/msal + config.local.json 제공,
// POST /save-token 으로 받은 토큰을 OS 임시 폴더(저장소 밖)에 저장한다.
import { createServer } from 'node:http';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const port = Number(process.env.PORT ?? 8080);
const tokenDir = join(tmpdir(), 'entra-spike');
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json' };

const send = (res, status, body, type = 'text/plain; charset=utf-8') => {
  res.writeHead(status, { 'content-type': type, 'cache-control': 'no-store' });
  res.end(body);
};

createServer((req, res) => {
  const url = new URL(req.url, `http://localhost:${port}`);
  if (req.method === 'POST' && url.pathname === '/save-token') {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      const { kind, token } = JSON.parse(raw || '{}');
      if (!['access', 'id'].includes(kind) || typeof token !== 'string') return send(res, 400, 'bad request');
      mkdirSync(tokenDir, { recursive: true });
      writeFileSync(join(tokenDir, `${kind}.jwt`), token);
      send(res, 200, JSON.stringify({ saved: join(tokenDir, `${kind}.jwt`) }), types['.json']);
    });
    return;
  }
  const file =
    url.pathname === '/vendor/msal-browser.min.js' ? join(here, '.vendor', 'msal-browser.min.js')
    : url.pathname === '/config.json' ? join(here, 'config.local.json')
    : url.pathname === '/' || url.pathname === '/auth/callback.html' ? join(here, 'test-page', 'index.html')
    : null;
  if (!file || !existsSync(file)) return send(res, 404, 'not found');
  send(res, 200, readFileSync(file), types[extname(file)] ?? 'application/octet-stream');
}).listen(port, '127.0.0.1', () => console.log(`테스트 서버: http://localhost:${port}/  (토큰 저장 위치: ${tokenDir})`));
