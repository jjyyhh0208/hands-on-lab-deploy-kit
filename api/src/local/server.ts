// Local dev server without Azure Functions Core Tools:  npm run dev:local
// In-memory storage unless TABLES_CONNECTION is set (e.g. Azurite). Point the frontend at it with window.HL_CONFIG.apiBase.
import { randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import { Readable } from 'node:stream';
import { createApp } from '../app';
import { createUserTokenVerifier } from '../auth/index';
import { ConfigError, loadConfig } from '../config';
import { clientIp, readLimitedBody, type ByteStream } from '../http';
import { createCatalog } from '../labs';
import { createStore } from '../store';

const env: Record<string, string | undefined> = { ...process.env };
env.ALLOW_LOCALHOST ??= 'true';
if (!env.TABLES_CONNECTION && !env.TABLES_ENDPOINT && !env.AzureWebJobsStorage) env.HL_STORE ??= 'memory';
const generatedKey = !env.LAB_ADMIN_KEY && !env.ADMIN_KEY;
if (generatedKey) env.LAB_ADMIN_KEY = randomBytes(12).toString('base64url');
env.TOKEN_SECRET ??= randomBytes(32).toString('base64url');

async function main() {
  const config = loadConfig(env);
  const store = createStore(config);
  await store.init();
  const app = createApp({ config, store, catalog: createCatalog(config), userVerifier: createUserTokenVerifier(env), log: (m, d) => console.error(m, d ?? '') });

  const server = createServer(async (req, res) => {
    const headers: Record<string, string> = {};
    for (const [key, value] of Object.entries(req.headers)) if (typeof value === 'string') headers[key] = value;
    const url = new URL(req.url ?? '/', 'http://localhost');
    const { text, tooLarge } = await readLimitedBody(Readable.toWeb(req) as ByteStream, Number(headers['content-length'] ?? 0), config.maxBodyBytes);
    const response = await app.handle({
      method: req.method ?? 'GET',
      path: url.pathname,
      query: Object.fromEntries(url.searchParams),
      headers,
      body: text,
      bodyTooLarge: tooLarge,
      ip: clientIp(headers, req.socket.remoteAddress, config.trustedProxyHops),
    });
    res.writeHead(response.status, response.headers);
    res.end(response.body);
  });

  const port = Number(env.PORT) || 7071;
  server.listen(port, () => {
    console.log(`Hands-on Lab API (local) → http://localhost:${port}/api/health`);
    console.log(`  저장소: ${config.storage.kind}   허용 오리진: ${config.allowedOrigins.join(', ')}`);
    if (generatedKey) console.log(`  이번 실행용 강사 키(임시): ${config.adminKey}`);
    console.log(`  프론트엔드: window.HL_CONFIG.apiBase = 'http://localhost:${port}'`);
  });
}

main().catch((error) => {
  console.error(error instanceof ConfigError ? error.message : error);
  process.exit(1);
});
