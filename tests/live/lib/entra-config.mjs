// 라이브 시험이 "배포된 사이트가 이 값으로 설정돼 있어야 한다"고 기대하는 로그인(Entra) 공개 식별자를 읽어요. 이 저장소에는 특정 환경의 값이 들어 있지 않아요.
// 읽는 순서(뒤가 앞을 덮어써요):
//   1) tools/deploy/entra.config.json  2) deploy.local.json 의 entra 항목 (환경 변수 HOL_DEPLOY_CONFIG 로 다른 파일을 지정할 수 있어요)  3) 환경 변수
// 【여기에 입력】 배포에 쓴 값과 같은 값 — 위 파일에 이미 넣었다면 따로 할 일이 없어요. 환경 변수로 주려면:
//   HOL_ENTRA_TENANT_ID · HOL_ENTRA_AUTHORITY_HOST · HOL_ENTRA_SPA_CLIENT_ID · HOL_ENTRA_API_CLIENT_ID · (선택) HOL_ENTRA_REQUIRED_SCOPE
//   예: HOL_ENTRA_TENANT_ID=11111111-2222-3333-4444-555555555555, HOL_ENTRA_AUTHORITY_HOST=contoso.ciamlogin.com
//   확인 방법: 배포에 쓴 tools/deploy/entra.config.json 의 같은 이름 항목, 또는 node tools/spikes/entra/configure-tenant.mjs 가 만든 tools/spikes/entra/config.local.json
// 값이 없거나 자리표시(0000… · your-subdomain)이면 다른 값으로 조용히 진행하지 않고 무엇을 어디에 넣을지 알려 주며 멈춰요.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../../../', import.meta.url));
const GUID = /^[0-9a-f]{8}-([0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const ZERO_GUID = /^0{8}-0{4}-0{4}-0{4}-0{12}$/;
const ENV_NAMES = {
  tenantId: 'HOL_ENTRA_TENANT_ID',
  authorityHost: 'HOL_ENTRA_AUTHORITY_HOST',
  spaClientId: 'HOL_ENTRA_SPA_CLIENT_ID',
  apiClientId: 'HOL_ENTRA_API_CLIENT_ID',
  requiredScope: 'HOL_ENTRA_REQUIRED_SCOPE',
};

const readJson = (file) => (existsSync(file) ? JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/, '')) : null);
const overlay = (into, source) => {
  for (const key of Object.keys(ENV_NAMES)) if (typeof source?.[key] === 'string' && source[key].trim()) into[key] = source[key].trim();
};

export function loadExpectedEntra(env = process.env) {
  const cfg = { requiredScope: 'access_as_user' };
  overlay(cfg, readJson(join(ROOT, 'tools', 'deploy', 'entra.config.json')));
  overlay(cfg, readJson(env.HOL_DEPLOY_CONFIG || join(ROOT, 'tools', 'deploy', 'deploy.local.json'))?.entra);
  overlay(cfg, Object.fromEntries(Object.entries(ENV_NAMES).map(([key, name]) => [key, env[name]])));

  const bad = [];
  for (const key of ['tenantId', 'spaClientId', 'apiClientId']) if (!GUID.test(cfg[key] ?? '') || ZERO_GUID.test(cfg[key])) bad.push(key);
  if (!/^[a-z0-9-]+\.ciamlogin\.com$/.test(cfg.authorityHost ?? '') || /^your-subdomain\./.test(cfg.authorityHost)) bad.push('authorityHost');
  if (bad.length) {
    throw new Error(
      `로그인(Entra) 기대값이 비어 있거나 자리표시예요: ${bad.join(', ')}\n` +
        '  넣는 곳: tools/deploy/entra.config.json (배포에 쓴 값 그대로) 또는 환경 변수 HOL_ENTRA_TENANT_ID · HOL_ENTRA_AUTHORITY_HOST · HOL_ENTRA_SPA_CLIENT_ID · HOL_ENTRA_API_CLIENT_ID\n' +
        '  형식: ID 는 GUID, authorityHost 는 <서브도메인>.ciamlogin.com (자세한 목록: docs/configuration.md)',
    );
  }
  return { ...cfg, tenantId: cfg.tenantId.toLowerCase(), authority: `https://${cfg.authorityHost}/`, scope: `api://${cfg.apiClientId}/${cfg.requiredScope}` };
}
