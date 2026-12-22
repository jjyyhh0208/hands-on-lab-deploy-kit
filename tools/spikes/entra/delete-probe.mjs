#!/usr/bin/env node
// 계정 삭제 프로브: 앱 전용(client credentials) 토큰으로 사용자 1명을 삭제(soft) → 영구 삭제(purge) 하는 데 필요한 최소 Graph 앱 권한을 검증한다.
// - 임시 클라이언트 시크릿은 메모리에만 있다가 마지막에 제거한다 (파일/로그에 쓰지 않음).
// - 대상은 반드시 --oid 로 지정. 관리자(#EXT#) 계정은 거부한다.
// - 권한 조합을 User.DeleteRestore.All 단독 → (실패 시) User.ReadWrite.All 순으로 시도하고, purge 는 필요하면 DeleteRestore 를 추가한다.
// 사용: node delete-probe.mjs --oid <삭제할 사용자 objectId>
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';
import { decodeJwt } from './decode-token.mjs';
import { deviceLogin, graphClient } from './graph-admin.mjs';

const argv = process.argv.slice(2);
const oid = argv[argv.indexOf('--oid') + 1];
if (!oid || !/^[0-9a-f-]{36}$/i.test(oid)) {
  console.error('--oid <GUID> 필요');
  process.exit(2);
}
// --az: 이미 로그인된 az CLI 토큰으로 관리 호출 (device code 불필요). --purge-only: 이미 soft delete 된 대상의 영구 삭제만 검증.
const useAz = argv.includes('--az');
const purgeOnly = argv.includes('--purge-only');
const cfg = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'config.local.json'), 'utf8'));
const GRAPH_APP_ID = '00000003-0000-0000-c000-000000000000';
const log = (m) => console.log(m);
const maskMail = (s) => (s ? `${s.slice(0, 2)}***@${s.split('@')[1]}` : '(null)');

const adminToken = useAz
  ? execFileSync('az', ['account', 'get-access-token', '--resource', 'https://graph.microsoft.com', '--query', 'accessToken', '-o', 'tsv'], { shell: process.platform === 'win32', stdio: ['ignore', 'pipe', 'inherit'] }).toString().trim()
  : await deviceLogin({ tenantId: cfg.tenantId, scopes: ['Application.ReadWrite.All', 'AppRoleAssignment.ReadWrite.All', 'User.Read.All'] });
const g = graphClient(adminToken);

const target = await g.get(purgeOnly ? `/directory/deletedItems/${oid}` : `/users/${oid}?$select=id,userPrincipalName,mail,userType`);
if (String(target.userPrincipalName).includes('#EXT#')) throw new Error('관리자 계정은 삭제할 수 없습니다.');
log(`대상: ${oid.slice(0, 8)}… type=${target.userType ?? '(deleted item)'} mail=${maskMail(target.mail)}`);

const q = (appId) => `/servicePrincipals?$filter=${encodeURIComponent(`appId eq '${appId}'`)}`;
const adminApp = (await g.get(`/applications?$filter=${encodeURIComponent(`appId eq '${cfg.adminClientId}'`)}`)).value[0];
const adminSp = (await g.get(q(cfg.adminClientId))).value[0];
const graphSp = (await g.get(q(GRAPH_APP_ID))).value[0];
const roleIdOf = (value) => graphSp.appRoles.find((r) => r.value === value).id;

// Graph 앱 역할 할당을 정확히 `values` 로 맞춘다.
async function setRoles(values) {
  const want = new Set(values.map(roleIdOf));
  const current = (await g.get(`/servicePrincipals/${adminSp.id}/appRoleAssignments`)).value.filter((a) => a.resourceId === graphSp.id);
  for (const a of current) if (!want.has(a.appRoleId)) await g.del(`/servicePrincipals/${adminSp.id}/appRoleAssignments/${a.id}`);
  for (const id of want) if (!current.some((a) => a.appRoleId === id)) await g.post(`/servicePrincipals/${adminSp.id}/appRoleAssignments`, { principalId: adminSp.id, resourceId: graphSp.id, appRoleId: id });
  log(`\n[역할 설정] HL Account Admin → ${values.join(' + ')}`);
}

const secret = await g.post(`/applications/${adminApp.id}/addPassword`, { passwordCredential: { displayName: 'spike-temp', endDateTime: new Date(Date.now() + 3600e3).toISOString() } });

async function appClient(values) {
  const endpoints = [
    ['ciamlogin.com', `https://${cfg.subdomain}.ciamlogin.com/${cfg.tenantId}/oauth2/v2.0/token`],
    ['login.microsoftonline.com', `https://login.microsoftonline.com/${cfg.tenantId}/oauth2/v2.0/token`],
  ];
  for (let attempt = 0; attempt < 10; attempt++) {
    for (const [label, url] of endpoints) {
      const body = new URLSearchParams({ grant_type: 'client_credentials', client_id: cfg.adminClientId, client_secret: secret.secretText, scope: 'https://graph.microsoft.com/.default' });
      const r = await (await fetch(url, { method: 'POST', body })).json();
      if (!r.access_token) {
        if (attempt === 0) log(`  토큰 요청 실패 via ${label}: ${r.error} ${String(r.error_description ?? '').split('\r')[0].slice(0, 100)}`);
        continue;
      }
      const roles = decodeJwt(r.access_token).payload.roles ?? [];
      if (values.every((v) => roles.includes(v)) && roles.length === values.length) {
        log(`  앱 전용 토큰 OK via ${label} (roles=${roles.join(',')}, expires_in=${r.expires_in}s)`);
        return graphClient(r.access_token);
      }
    }
    await sleep(6000); // 앱 역할 전파 대기
  }
  throw new Error('원하는 roles 가 담긴 앱 전용 토큰을 받지 못했습니다');
}

const ALLOW = { allow: [400, 401, 403, 404] };
const step = async (label, fn) => {
  const r = await fn();
  const s = r?.__status ?? 'OK';
  log(`  ${label.padEnd(48)} → ${s}${r?.error?.code ? ` (${r.error.code})` : ''}`);
  return s === 'OK';
};

try {
  let softDeleted = false;
  for (const roles of [['User.DeleteRestore.All'], ['User.ReadWrite.All']]) {
    await setRoles(roles);
    const app = await appClient(roles);
    if (!purgeOnly) {
      await step('GET    /users/{oid}  (읽기 가능 여부)', () => app.get(`/users/${oid}?$select=id`, ALLOW));
      softDeleted = await step('DELETE /users/{oid}  (soft delete)', () => app.del(`/users/${oid}`, ALLOW));
      if (!softDeleted) continue;
    } else softDeleted = true;
    // 삭제 직후에는 디렉터리 복제 지연으로 deletedItems 에 바로 안 보일 수 있다 → 보일 때까지 폴링한다.
    let visibleAfter = null;
    for (let i = 0; i < 12 && visibleAfter === null; i++) {
      const r = await app.get(`/directory/deletedItems/${oid}`, ALLOW);
      if (!r.__status) visibleAfter = i * 5;
      else await sleep(5000);
    }
    log(`  deletedItems 노출까지 대기: ${visibleAfter === null ? '60초 내 미노출' : `${visibleAfter}초 후 노출`}`);
    let purged = false;
    for (let i = 0; i < 6 && !purged; i++) {
      const r = await app.del(`/directory/deletedItems/${oid}`, ALLOW);
      purged = !r?.__status;
      log(`  DELETE /directory/deletedItems/{oid} (purge) #${i + 1} → ${purged ? 'OK' : r.__status}`);
      if (!purged && r.__status !== 404) break;
      if (!purged) await sleep(5000);
    }
    if (!purged) {
      const withRestore = [...new Set([...roles, 'User.DeleteRestore.All'])];
      if (withRestore.length > roles.length) {
        await setRoles(withRestore);
        const app2 = await appClient(withRestore);
        purged = await step('DELETE /directory/deletedItems/{oid} (+DeleteRestore)', () => app2.del(`/directory/deletedItems/${oid}`, ALLOW));
      }
    }
    await sleep(5000);
    const gone = await g.get(`/users/${oid}?$select=id`, { allow: [404] });
    const gone2 = await g.get(`/directory/deletedItems/${oid}`, { allow: [404] });
    log(`\n결과: soft delete 최소 권한 = ${roles.join(' + ')}, purge ${purged ? '성공' : '실패'}`);
    log(`관리자 확인: GET /users/{oid} → ${gone.__status ?? '아직 존재'}, GET /directory/deletedItems/{oid} → ${gone2.__status ?? '아직 존재(soft-deleted)'}`);
    break;
  }
  if (!softDeleted) log('\n결과: 두 권한 조합 모두 soft delete 실패');
} finally {
  await g.post(`/applications/${adminApp.id}/removePassword`, { keyId: secret.keyId }).catch((e) => log(`시크릿 제거 실패: ${e.message}`));
  log('임시 시크릿 제거 완료');
}
