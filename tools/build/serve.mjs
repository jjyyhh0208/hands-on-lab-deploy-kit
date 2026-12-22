// Tiny static file server for local preview.  Usage: npm run serve [-- --port 8080] [--api http://localhost:7071]
import { createReadStream, existsSync, readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ROOT } from './lib.mjs';
import { normalizeClassMode, withClassMode } from './build-site.mjs';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.md': 'text/markdown; charset=utf-8',
  '.yaml': 'text/yaml; charset=utf-8',
  '.mp4': 'video/mp4',
  '.ico': 'image/x-icon',
};

const portArg = process.argv.indexOf('--port');
const port = Number(portArg > -1 ? process.argv[portArg + 1] : process.env.PORT) || 8080;
const apiArg = process.argv.indexOf('--api');
const apiFromCli = apiArg > -1 ? process.argv[apiArg + 1] : process.env.HL_API_BASE;
const classArg = process.argv.indexOf('--class-mode');
const classModeFromCli = classArg > -1 ? process.argv[classArg + 1] : process.env.HL_CLASS_MODE;
const CONFIG_PATH = '/assets/js/shared/config.js';

/**
 * apiBase (optional) and classMode (optional, true/false/'on'/'off') are injected into the served config.js only —
 * the file on disk keeps apiBase: '' (mock) and features.classMode: false (class screens hidden).
 */
export function startServer(listenPort = port, { apiBase = apiFromCli, classMode = classModeFromCli } = {}) {
  const classModeValue = typeof classMode === 'boolean' ? classMode : normalizeClassMode(classMode);
  const server = createServer((req, res) => {
    const url = new URL(req.url, 'http://localhost');
    if ((apiBase || classModeValue !== null) && url.pathname === CONFIG_PATH) {
      let source = readFileSync(join(ROOT, CONFIG_PATH), 'utf8');
      if (apiBase) source = source.replace(/apiBase:\s*'[^']*'/, `apiBase: '${String(apiBase).replace(/\/+$/, '')}'`);
      if (classModeValue !== null) source = withClassMode(source, classModeValue);
      res.writeHead(200, { 'Content-Type': MIME['.js'], 'Cache-Control': 'no-store' });
      res.end(source);
      return;
    }
    let rel = normalize(decodeURIComponent(url.pathname)).replace(/^([/\\])+/, '');
    let file = resolve(ROOT, rel);
    if (!file.startsWith(ROOT) || /(^|[/\\])(node_modules|\.git|\.env)/.test(rel)) {
      res.writeHead(403).end('Forbidden');
      return;
    }
    if (existsSync(file) && statSync(file).isDirectory()) file = join(file, 'index.html');
    if (!existsSync(file)) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Not found');
      return;
    }
    res.writeHead(200, { 'Content-Type': MIME[extname(file).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    createReadStream(file).pipe(res);
  });
  return new Promise((done) => server.listen(listenPort, () => done(server)));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  startServer().then(() => console.log(`http://localhost:${port}  (디자인 시스템: /docs/design-system.html)`));
}
