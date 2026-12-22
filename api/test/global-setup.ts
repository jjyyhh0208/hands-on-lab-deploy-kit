import { spawn, type ChildProcess } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { connect as createConnection, createServer } from 'node:net';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { GlobalSetupContext } from 'vitest/node';

declare module 'vitest' {
  export interface ProvidedContext {
    azuriteConnection: string | null;
  }
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const freePort = () =>
  new Promise<number>((resolve, reject) => {
    const server = createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address() as { port: number };
      server.close(() => resolve(port));
    });
  });

const canConnect = (port: number) =>
  new Promise<boolean>((resolve) => {
    const socket = createConnection({ port, host: '127.0.0.1' });
    socket.on('error', () => resolve(false));
    socket.once('connect', () => {
      socket.destroy();
      resolve(true);
    });
  });

function resolveAzurite(): string | null {
  try {
    const path = createRequire(__filename).resolve('azurite/dist/src/table/main.js');
    return existsSync(path) ? path : null;
  } catch {
    return null;
  }
}

interface Running {
  connection: string;
  stop: () => Promise<void>;
}

async function startOnce(script: string): Promise<Running> {
  const port = await freePort();
  const dir = mkdtempSync(join(tmpdir(), 'hl-azurite-'));
  const account = 'testacct';
  const key = randomBytes(64).toString('base64');
  const child: ChildProcess = spawn(
    process.execPath,
    [script, '--tableHost', '127.0.0.1', '--tablePort', String(port), '--location', dir, '--silent', '--loose', '--skipApiVersionCheck'],
    { env: { ...process.env, AZURITE_ACCOUNTS: `${account}:${key}` }, stdio: ['ignore', 'pipe', 'pipe'] },
  );

  let output = '';
  let exitCode: number | null | undefined;
  child.stdout?.on('data', (d) => (output += String(d)));
  child.stderr?.on('data', (d) => (output += String(d)));
  child.once('exit', (code) => (exitCode = code));

  const stop = async () => {
    child.stdout?.destroy();
    child.stderr?.destroy();
    child.kill();
    await sleep(200);
    rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
  };

  for (let i = 0; i < 150; i++) {
    if (exitCode !== undefined) {
      await stop();
      throw new Error(`Azurite 가 종료됐어요 (code ${exitCode}).\n${output}`);
    }
    if (await canConnect(port)) {
      return {
        connection: `DefaultEndpointsProtocol=http;AccountName=${account};AccountKey=${key};TableEndpoint=http://127.0.0.1:${port}/${account};`,
        stop,
      };
    }
    await sleep(200);
  }
  await stop();
  throw new Error(`Azurite Table 서비스가 시작되지 않았어요.\n${output}`);
}

/** Starts a throw-away Azurite Table service so the real TableStore adapter is exercised without any Azure credentials. */
export default async function setup({ provide }: GlobalSetupContext) {
  const script = resolveAzurite();
  if (!script) {
    console.warn('[tests] azurite 가 설치되어 있지 않아 Tables 어댑터 테스트는 건너뜁니다 (npm install 필요).');
    provide('azuriteConnection', null);
    return;
  }

  let lastError: unknown;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const running = await startOnce(script);
      provide('azuriteConnection', running.connection);
      return running.stop;
    } catch (error) {
      lastError = error;
      console.warn(`[tests] Azurite 시작 재시도 (${attempt}/3)`);
    }
  }
  throw lastError;
}
