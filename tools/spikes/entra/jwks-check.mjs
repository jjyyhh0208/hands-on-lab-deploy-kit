#!/usr/bin/env node
// 외부 테넌트(ciamlogin.com)의 OIDC 메타데이터·JWKS를 확인하고, (선택) 토큰을 API와 같은 규칙으로 검증한다.
// 사용:
//   node jwks-check.mjs --subdomain <tenant 서브도메인> --tenant-id <GUID>
//   node jwks-check.mjs ... --token-file <파일> --audience <API client id> [--skew 300] [--scope access_as_user]
//   【여기에 입력】 --subdomain  외부 테넌트 서브도메인 — 예: contoso — 확인 방법: tools/spikes/entra/config.local.json 의 subdomain
//   【여기에 입력】 --tenant-id  외부 테넌트 ID(GUID) — 확인 방법: config.local.json 의 tenantId
//   【여기에 입력】 --audience   HL API 앱의 클라이언트 ID(GUID, 토큰 검증 때만) — 확인 방법: config.local.json 의 apiClientId
// 토큰 파일은 JWT 원문이거나 {"accessToken": "..."} JSON. 토큰은 출력하지 않는다.
import { createPublicKey, verify as cryptoVerify } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { decodeJwt } from './decode-token.mjs';

const argv = process.argv.slice(2);
const args = {};
for (let i = 0; i < argv.length; i++) {
  if (!argv[i].startsWith('--')) continue;
  const next = argv[i + 1];
  args[argv[i].slice(2)] = next === undefined || next.startsWith('--') ? true : next;
}
const need = (name) => {
  if (!args[name] || args[name] === true) {
    console.error(`--${name} 이(가) 필요해요 (값을 알아내는 방법은 이 파일 맨 위 설명을 보세요)`);
    process.exit(2);
  }
  return args[name];
};

const subdomain = need('subdomain');
const tenantId = need('tenant-id');
const skewSec = Number(args.skew ?? 300);

const getJson = async (url) => {
  const res = await fetch(url, { headers: { accept: 'application/json' } });
  if (!res.ok) throw new Error(`${url} → HTTP ${res.status}`);
  return res.json();
};

let failed = 0;
const check = (name, ok, detail) => {
  if (!ok) failed++;
  console.log(`${ok ? 'OK  ' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`);
};

const wellKnown = `https://${subdomain}.ciamlogin.com/${tenantId}/v2.0/.well-known/openid-configuration`;
const meta = await getJson(wellKnown);
console.log(`metadata: ${wellKnown}`);
console.log(`issuer (metadata): ${meta.issuer}`);
console.log(`jwks_uri: ${meta.jwks_uri}`);
console.log(`authorization_endpoint: ${meta.authorization_endpoint}`);
console.log(`token_endpoint: ${meta.token_endpoint}`);
check('metadata issuer가 ciamlogin.com v2.0 형식', /^https:\/\/[^/]+\.ciamlogin\.com\/[0-9a-f-]{36}\/v2\.0$/i.test(meta.issuer), meta.issuer);

const jwks = await getJson(meta.jwks_uri);
console.log(`JWKS keys: ${jwks.keys.length}개 → ${jwks.keys.map((k) => `${k.kid?.slice(0, 8)}…/${k.kty}/${k.use ?? '-'}`).join(', ')}`);
check('JWKS에 RSA 서명 키 존재', jwks.keys.some((k) => k.kty === 'RSA' && (k.use ?? 'sig') === 'sig'));

if (args['token-file']) {
  const raw = readFileSync(args['token-file'], 'utf8').trim();
  const token = raw.startsWith('{') ? JSON.parse(raw).accessToken : raw;
  const [h, p, s] = token.split('.');
  const { header, payload } = decodeJwt(token);
  const jwk = jwks.keys.find((k) => k.kid === header.kid);
  check('토큰 kid가 JWKS에 있음', Boolean(jwk), header.kid?.slice(0, 8));
  check('alg = RS256', header.alg === 'RS256', header.alg);
  if (jwk) {
    const signature = Buffer.from(s.replace(/-/g, '+').replace(/_/g, '/'), 'base64');
    check('서명 검증', cryptoVerify('RSA-SHA256', Buffer.from(`${h}.${p}`), createPublicKey({ key: jwk, format: 'jwk' }), signature));
  }
  const now = Math.floor(Date.now() / 1000);
  check('iss == metadata.issuer', payload.iss === meta.issuer, payload.iss);
  check('tid == 테넌트 ID', payload.tid === tenantId);
  if (args.audience) check('aud == API client id', payload.aud === args.audience, String(payload.aud));
  check(`exp 유효 (skew ${skewSec}s)`, payload.exp + skewSec > now, `남은 ${payload.exp - now}s`);
  check(`nbf 유효 (skew ${skewSec}s)`, !payload.nbf || payload.nbf - skewSec <= now);
  check('ver == 2.0 (accessTokenAcceptedVersion=2)', payload.ver === '2.0', payload.ver);
  if (args.scope) check(`scp에 ${args.scope} 포함`, String(payload.scp ?? '').split(' ').includes(args.scope), payload.scp);
  check('oid 존재 (userId로 사용)', typeof payload.oid === 'string' && payload.oid.length === 36);
  console.log(`email 계열 클레임: ${['email', 'emails', 'preferred_username', 'upn'].filter((k) => payload[k] !== undefined).join(', ') || '(없음)'}`);
}

process.exit(failed ? 1 : 0);
