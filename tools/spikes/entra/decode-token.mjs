#!/usr/bin/env node
// 토큰(JWT)을 로컬에서 디코딩해 "비밀이 아닌" 클레임만 출력한다. 서명 검증은 하지 않는다(jwks-check.mjs 사용).
// 사용: node decode-token.mjs <파일경로>   또는   <토큰> | node decode-token.mjs -
// 토큰 원문·이메일·oid/sub 원문은 출력하지 않는다 (마스킹).
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const SHOW = ['iss', 'aud', 'tid', 'ver', 'azp', 'azpacr', 'appid', 'scp', 'roles', 'idp', 'acr', 'amr'];
const MASK_GUID = ['oid', 'sub'];
const MASK_MAIL = ['email', 'emails', 'preferred_username', 'upn', 'unique_name'];

const maskGuid = (v) => (typeof v === 'string' ? `${v.slice(0, 8)}…(${v.length}자)` : v);
const maskMail = (v) => {
  if (Array.isArray(v)) return v.map(maskMail);
  if (typeof v !== 'string') return v;
  const [local, domain = ''] = v.split('@');
  const [host = '', ...tld] = domain.split('.');
  return `${local.slice(0, 1)}***@${host.slice(0, 1)}***${tld.length ? `.${tld.join('.')}` : ''}`;
};
const iso = (s) => (typeof s === 'number' ? new Date(s * 1000).toISOString() : s);

const b64json = (part) => JSON.parse(Buffer.from(part.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8'));

export function decodeJwt(token) {
  const parts = token.trim().split('.');
  if (parts.length !== 3) throw new Error('JWT 형식이 아닙니다 (점 3개 구간 필요).');
  return { header: b64json(parts[0]), payload: b64json(parts[1]), signature: parts[2] };
}

export function summarize(token, nowMs = Date.now()) {
  const { header, payload } = decodeJwt(token);
  const claims = {};
  for (const key of SHOW) if (payload[key] !== undefined) claims[key] = payload[key];
  for (const key of MASK_GUID) if (payload[key] !== undefined) claims[`${key}(masked)`] = maskGuid(payload[key]);
  for (const key of MASK_MAIL) if (payload[key] !== undefined) claims[`${key}(masked)`] = maskMail(payload[key]);
  for (const key of ['iat', 'nbf', 'exp']) if (payload[key] !== undefined) claims[key] = iso(payload[key]);
  if (typeof payload.exp === 'number') claims.expires_in_sec = Math.round(payload.exp - nowMs / 1000);
  return {
    header: { alg: header.alg, typ: header.typ, kid: header.kid },
    tokenKind: payload.scp || payload.roles ? 'access_token(추정)' : payload.nonce !== undefined ? 'id_token(추정)' : 'unknown',
    claims,
    allClaimNames: Object.keys(payload).sort(),
  };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const arg = process.argv[2];
  if (!arg) {
    console.error('사용: node decode-token.mjs <파일경로|->');
    process.exit(2);
  }
  const raw = (arg === '-' ? readFileSync(0, 'utf8') : readFileSync(arg, 'utf8')).trim();
  const token = raw.startsWith('{') ? (JSON.parse(raw).accessToken ?? JSON.parse(raw).idToken) : raw;
  console.log(JSON.stringify(summarize(token), null, 2));
}
