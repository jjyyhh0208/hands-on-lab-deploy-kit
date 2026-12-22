// Mints a throw-away AUTH_MODE=dev user token for local runs:   npx tsx test/auth/dev-token.ts [--key <pem file>] [--oid <guid>] [--email <address>] [--ttl <seconds>]
// Without --key a fresh key pair is generated (the server must be started with the printed public key). With --key the private key is
// read from that file, or created there (owner-only) when it does not exist, so a restarted local server keeps accepting new tokens.
// Keep the key file outside the repository. Nothing printed here is a real credential; the server refuses AUTH_MODE=dev in production.
import { createPrivateKey, createPublicKey, generateKeyPairSync, randomUUID, sign, type KeyObject } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { DEV_DEFAULTS } from '../../src/auth/settings';

const args = new Map<string, string>();
for (let i = 2; i < process.argv.length; i += 2) {
  const name = process.argv[i];
  const value = process.argv[i + 1];
  if (!name?.startsWith('--') || value === undefined) {
    console.error('usage: npx tsx test/auth/dev-token.ts [--key <pem file>] [--oid <guid>] [--email <address>] [--ttl <seconds>]');
    process.exit(2);
  }
  args.set(name.slice(2), value);
}

function loadKey(file: string | undefined): KeyObject {
  if (file && existsSync(file)) return createPrivateKey(readFileSync(file, 'utf8'));
  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  if (file) writeFileSync(file, privateKey.export({ type: 'pkcs8', format: 'pem' }), { mode: 0o600 });
  return privateKey;
}

const privateKey = loadKey(args.get('key'));
const publicPem = createPublicKey(privateKey).export({ type: 'spki', format: 'pem' }).toString().trim();
const oid = (args.get('oid') ?? randomUUID()).toLowerCase();
const email = args.get('email') ?? 'dev-learner@example.com';
const now = Math.floor(Date.now() / 1000);
const ttl = Number(args.get('ttl') ?? 3600);

const part = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
const header = part({ alg: 'RS256', typ: 'JWT', kid: 'dev' });
const payload = part({
  iss: process.env.ENTRA_ISSUER?.trim() || DEV_DEFAULTS.issuer,
  aud: process.env.ENTRA_AUDIENCE?.split(',')[0]?.trim() || DEV_DEFAULTS.audience,
  tid: process.env.ENTRA_TENANT_ID?.trim() || DEV_DEFAULTS.tenantId,
  ver: '2.0',
  oid,
  email,
  iat: now,
  nbf: now,
  exp: now + ttl,
});
const token = `${header}.${payload}.${sign('RSA-SHA256', Buffer.from(`${header}.${payload}`), privateKey).toString('base64url')}`;

console.log('# 서버를 켜기 전에 (PowerShell):');
console.log(`$env:AUTH_MODE = 'dev'; $env:DEV_AUTH_PUBLIC_KEY = '${publicPem.replace(/\n/g, '\\n')}'`);
console.log('# 호출:');
console.log(`curl.exe -H "Authorization: Bearer ${token}" http://localhost:7071/api/account`);
