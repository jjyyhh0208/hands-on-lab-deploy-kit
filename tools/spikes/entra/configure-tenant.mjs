#!/usr/bin/env node
// 외부 테넌트(Entra External ID) 설정 스크립트 — 멱등. 출력은 ID/상태만, 비밀은 출력/저장하지 않는다.
// 사용: node configure-tenant.mjs --tenant-id <GUID> --subdomain <서브도메인> --spa-origin https://<사이트 주소> [--only apps|userflow|branding|check]
//   【여기에 입력】 --tenant-id   새 외부 테넌트 ID(GUID) — 예: 11111111-2222-3333-4444-555555555555 — 확인 방법: Entra 관리 센터 → 개요 → 테넌트 ID
//   【여기에 입력】 --subdomain   외부 테넌트 서브도메인(<서브도메인>.ciamlogin.com 의 앞부분) — 예: contoso — 확인 방법: Entra 관리 센터 → 개요 → 기본 도메인(<서브도메인>.onmicrosoft.com)
//   【여기에 입력】 --spa-origin  배포한 사이트 주소(https 오리진, 끝 슬래시·경로 없음; --only userflow|branding|check 이면 생략 가능) — 예: https://<이름>.azurestaticapps.net
//                  — 확인 방법: az deployment group show -g <리소스 그룹> -n main --query properties.outputs.staticSiteUrl.value -o tsv
// 결과 ID는 config.local.json(.gitignore 대상)에 저장한다. 테스트 페이지가 이 파일을 읽는다.
import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { deviceLogin, graphClient } from './graph-admin.mjs';

const argv = process.argv.slice(2);
const arg = (name, fallback) => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 ? argv[i + 1] : fallback;
};
const tenantId = arg('tenant-id');
const subdomain = arg('subdomain');
const only = arg('only', 'all');
if (!tenantId || !subdomain) {
  console.error('--tenant-id <새 외부 테넌트 GUID> 와 --subdomain <서브도메인> 이 필요해요 (값을 알아내는 방법은 이 파일 맨 위 설명을 보세요).');
  process.exit(2);
}
// 사이트 주소는 기본값이 없어요: 다른 환경의 주소가 리디렉션 URI 로 조용히 등록되는 일을 막아요.
const spaOriginRaw = arg('spa-origin');
let spaOrigin;
if (only === 'all' || only === 'apps') {
  const origin = spaOriginRaw ? spaOriginRaw.replace(/\/+$/, '') : '';
  if (!/^https:\/\/[^/\s]+$/.test(origin)) {
    console.error('--spa-origin https://<사이트 주소> 가 필요해요 (예: https://<이름>.azurestaticapps.net, 끝 슬래시와 경로는 붙이지 않아요). 사이트 주소 확인: az deployment group show -g <리소스 그룹> -n main --query properties.outputs.staticSiteUrl.value -o tsv');
    process.exit(2);
  }
  spaOrigin = origin;
}
const outFile = join(dirname(fileURLToPath(import.meta.url)), 'config.local.json');

const GRAPH_APP_ID = '00000003-0000-0000-c000-000000000000';
const PERM = {
  openid: '37f7f235-527c-4136-accd-4a02d197296e',
  profile: '14dad69e-099b-42c9-810b-d002981feec1',
  offline_access: '7427e0e9-2fba-42fe-b0c0-848c9e6a8182',
  email: '64a6cdd6-aab1-4aaf-94b8-3cc8405e90d0',
};
const SCOPE_NAME = 'access_as_user';
const BRAND = { primary: '#0F6CBD', soft: '#E5F1FB', ink: '#0C4F8C' };

const token = await deviceLogin({
  tenantId,
  scopes: [
    'Application.ReadWrite.All',
    'AppRoleAssignment.ReadWrite.All',
    'DelegatedPermissionGrant.ReadWrite.All',
    'EventListener.ReadWrite.All',
    'OrganizationalBranding.ReadWrite.All',
    'IdentityProvider.Read.All',
    'Policy.Read.All',
    'User.Read.All',
  ],
});
const g = graphClient(token);
const log = (m) => console.log(m);
const previous = existsSync(outFile) ? JSON.parse(readFileSync(outFile, 'utf8')) : {};
const config = { ...previous, tenantId, subdomain, authority: `https://${subdomain}.ciamlogin.com/`, ...(spaOrigin ? { spaOrigin } : {}) };

async function findOne(path, filter) {
  const res = await g.get(`${path}?$filter=${encodeURIComponent(filter)}`);
  return res.value[0] ?? null;
}

async function ensureServicePrincipal(appId) {
  return (await findOne('/servicePrincipals', `appId eq '${appId}'`)) ?? (await g.post('/servicePrincipals', { appId }));
}

async function ensureApps() {
  // --- API 앱 ---
  let api = await findOne('/applications', "displayName eq 'HL API'");
  if (!api) {
    api = await g.post('/applications', {
      displayName: 'HL API',
      signInAudience: 'AzureADMyOrg',
      api: {
        requestedAccessTokenVersion: 2,
        oauth2PermissionScopes: [
          {
            id: randomUUID(),
            value: SCOPE_NAME,
            type: 'User',
            isEnabled: true,
            adminConsentDisplayName: '핸즈온 랩 API 사용',
            adminConsentDescription: '로그인한 사용자 권한으로 핸즈온 랩 API를 호출합니다.',
            userConsentDisplayName: '핸즈온 랩 API 사용',
            userConsentDescription: '로그인한 사용자 권한으로 핸즈온 랩 API를 호출합니다.',
          },
        ],
      },
    });
    api = await g.patch(`/applications/${api.id}`, { identifierUris: [`api://${api.appId}`] }, { allow: [204] }).then(() => g.get(`/applications/${api.id}`));
    log(`created HL API (appId=${api.appId})`);
  } else log(`exists  HL API (appId=${api.appId})`);
  // 액세스 토큰에 email 클레임을 싣는다 (기본 토큰에는 preferred_username 만 있음, 2026-11-25 검증).
  await g.patch(`/applications/${api.id}`, { optionalClaims: { accessToken: [{ name: 'email', essential: false }], idToken: [{ name: 'email', essential: false }] } });
  const apiSp = await ensureServicePrincipal(api.appId);
  const scopeId = api.api.oauth2PermissionScopes.find((s) => s.value === SCOPE_NAME).id;

  // --- SPA 앱 ---
  const redirectUris = [`${spaOrigin}/`, `${spaOrigin}/auth/callback.html`, 'http://localhost:8080/', 'http://localhost:8080/auth/callback.html'];
  let spa = await findOne('/applications', "displayName eq 'HL SPA'");
  if (!spa) {
    spa = await g.post('/applications', {
      displayName: 'HL SPA',
      signInAudience: 'AzureADMyOrg',
      spa: { redirectUris },
      requiredResourceAccess: [
        { resourceAppId: api.appId, resourceAccess: [{ id: scopeId, type: 'Scope' }] },
        { resourceAppId: GRAPH_APP_ID, resourceAccess: ['openid', 'profile', 'offline_access', 'email'].map((n) => ({ id: PERM[n], type: 'Scope' })) },
      ],
    });
    log(`created HL SPA (appId=${spa.appId})`);
  } else log(`exists  HL SPA (appId=${spa.appId})`);
  const spaSp = await ensureServicePrincipal(spa.appId);
  // SPA 가 받는 ID 토큰에 email 클레임을 싣는다.
  await g.patch(`/applications/${spa.id}`, { optionalClaims: { idToken: [{ name: 'email', essential: false }] } });
  const graphSp = await findOne('/servicePrincipals', `appId eq '${GRAPH_APP_ID}'`);

  // 외부 테넌트는 사용자 동의가 불가하므로 관리자 동의(AllPrincipals)를 미리 부여한다.
  const grants = (await g.get(`/oauth2PermissionGrants?$filter=clientId eq '${spaSp.id}'`)).value;
  const ensureGrant = async (resourceId, scope) => {
    if (grants.some((x) => x.resourceId === resourceId)) return;
    await g.post('/oauth2PermissionGrants', { clientId: spaSp.id, consentType: 'AllPrincipals', resourceId, scope });
    log(`granted admin consent: ${scope}`);
  };
  await ensureGrant(apiSp.id, SCOPE_NAME);
  await ensureGrant(graphSp.id, 'openid profile offline_access email');

  // --- 계정 삭제 테스트용 앱 (시크릿은 여기서 만들지 않는다: delete-probe.mjs 가 메모리에서만 사용) ---
  let admin = await findOne('/applications', "displayName eq 'HL Account Admin'");
  if (!admin) {
    admin = await g.post('/applications', { displayName: 'HL Account Admin', signInAudience: 'AzureADMyOrg' });
    log(`created HL Account Admin (appId=${admin.appId})`);
  } else log(`exists  HL Account Admin (appId=${admin.appId})`);
  const adminSp = await ensureServicePrincipal(admin.appId);
  const USER_RW_ALL = '741f803b-c850-494e-b5df-cde7c675a1ca';
  const assigned = (await g.get(`/servicePrincipals/${adminSp.id}/appRoleAssignments`)).value;
  if (!assigned.some((a) => a.appRoleId === USER_RW_ALL)) {
    await g.post(`/servicePrincipals/${adminSp.id}/appRoleAssignments`, { principalId: adminSp.id, resourceId: graphSp.id, appRoleId: USER_RW_ALL });
    log('granted app role: Graph User.ReadWrite.All → HL Account Admin');
  }

  Object.assign(config, { spaClientId: spa.appId, apiClientId: api.appId, apiScope: `api://${api.appId}/${SCOPE_NAME}`, adminClientId: admin.appId, redirectUris });
}

async function ensureUserFlow() {
  const flows = (await g.get('/identity/authenticationEventsFlows')).value;
  let flow = flows.find((f) => f.displayName === 'HL-SignUpSignIn');
  if (!flow) {
    flow = await g.post('/identity/authenticationEventsFlows', {
      '@odata.type': '#microsoft.graph.externalUsersSelfServiceSignUpEventsFlow',
      displayName: 'HL-SignUpSignIn',
      description: '이메일 일회용 암호(비밀번호 없음) 가입/로그인',
      onAuthenticationMethodLoadStart: {
        '@odata.type': '#microsoft.graph.onAuthenticationMethodLoadStartExternalUsersSelfServiceSignUp',
        identityProviders: [{ id: 'EmailOtpSignup-OAUTH' }],
      },
      onInteractiveAuthFlowStart: { '@odata.type': '#microsoft.graph.onInteractiveAuthFlowStartExternalUsersSelfServiceSignUp', isSignUpAllowed: true },
      onAttributeCollection: {
        '@odata.type': '#microsoft.graph.onAttributeCollectionExternalUsersSelfServiceSignUp',
        attributes: [
          { id: 'email', displayName: 'Email Address', description: 'Email address of the user', userFlowAttributeType: 'builtIn', dataType: 'string' },
          { id: 'displayName', displayName: 'Display Name', description: 'Display Name of the User.', userFlowAttributeType: 'builtIn', dataType: 'string' },
        ],
        attributeCollectionPage: {
          views: [
            {
              inputs: [
                { attribute: 'email', label: 'Email Address', inputType: 'text', hidden: true, editable: false, writeToDirectory: true, required: true, validationRegEx: '^[a-zA-Z0-9.!#$%&’\'*+/=?^_`{|}~-]+@[a-zA-Z0-9-]+(?:\\.[a-zA-Z0-9-]+)*$' },
                { attribute: 'displayName', label: '표시 이름', inputType: 'text', hidden: false, editable: true, writeToDirectory: true, required: false, validationRegEx: '^.{1,64}$' },
              ],
            },
          ],
        },
      },
    });
    log(`created user flow HL-SignUpSignIn (id=${flow.id})`);
  } else log(`exists  user flow HL-SignUpSignIn (id=${flow.id})`);
  if (!config.spaClientId) {
    const spa = await findOne('/applications', "displayName eq 'HL SPA'");
    config.spaClientId = spa?.appId;
  }
  const linked = (await g.get(`/identity/authenticationEventsFlows/${flow.id}/conditions/applications/includeApplications`)).value ?? [];
  if (!linked.some((a) => a.appId === config.spaClientId)) {
    await g.post(`/identity/authenticationEventsFlows/${flow.id}/conditions/applications/includeApplications`, { appId: config.spaClientId });
    log('linked HL SPA to user flow');
  }
  config.userFlowId = flow.id;
}

async function ensureBranding() {
  const text = {
    signInPageText: '이메일 주소를 입력하면 일회용 코드를 보내드려요. 비밀번호는 필요 없어요.',
    usernameHintText: '이메일 주소',
    backgroundColor: BRAND.soft,
    headerBackgroundColor: BRAND.primary,
  };
  // 기본 브랜딩(PATCH /branding)은 404 가 나므로, ko-KR 로컬라이제이션을 먼저 만들면 기본("0")이 자동 생성된다 (2026-11-25 검증).
  const loc = (await g.get(`/organization/${tenantId}/branding/localizations`, { allow: [404] })).value ?? [];
  if (!loc.some((x) => x.id === 'ko-KR')) await g.post(`/organization/${tenantId}/branding/localizations`, { id: 'ko-KR', ...text });
  await g.patch(`/organization/${tenantId}/branding/localizations/ko-KR`, text);
  await g.patch(`/organization/${tenantId}/branding/localizations/0`, text);
  log('branding: ko-KR + default(0) localization ensured');
}

async function check() {
  const org = await g.get(`/organization/${tenantId}`);
  log(`org: ${org.displayName} (${org.tenantType})`);
  const m = await g.get('/policies/authenticationMethodsPolicy/authenticationMethodConfigurations/email', { allow: [403, 404] });
  log(`email OTP policy: state=${m.state ?? m.__status} allowExternalIdToUseEmailOtp=${m.allowExternalIdToUseEmailOtp}`);
  const idps = await g.get('/identity/identityProviders', { allow: [403, 404] });
  log(`identity providers: ${(idps.value ?? []).map((i) => i.id ?? i.name).join(', ') || JSON.stringify(idps.__status)}`);
}

try {
  if (only === 'all' || only === 'check') await check();
  if (only === 'all' || only === 'apps') await ensureApps();
  if (only === 'all' || only === 'userflow') await ensureUserFlow();
  if (only === 'all' || only === 'branding') await ensureBranding();
} finally {
  writeFileSync(outFile, `${JSON.stringify(config, null, 2)}\n`);
  log(`\nconfig.local.json 저장 (gitignore 대상): ${Object.keys(config).join(', ')}`);
}
