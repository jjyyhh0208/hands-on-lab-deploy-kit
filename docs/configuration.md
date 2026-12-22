# 설정값 목록 — 배포하는 사람이 정하는 값

이 키트에는 원래 환경의 값이 들어 있지 않아요.
주소 · 리소스 이름 · 테넌트 ID · 클라이언트 ID 는 배포하는 사람이 직접 넣어요.
넣을 자리는 파일과 스크립트의 주석에 `【여기에 입력】` 표식으로 표시해 뒀어요.
값이 비어 있거나 자리표시(`<…>`, `0000…`, `your-subdomain`)로 남아 있으면 스크립트가 **무엇을 어디에 넣을지 알려 주고 멈춰요.** 다른 값으로 조용히 진행하지 않아요.

## 처음 나오는 용어

| 용어 | 뜻 |
| --- | --- |
| 구독 | 요금이 청구되는 Azure 단위예요 |
| 리소스 그룹 | Azure 리소스를 담는 묶음이에요 |
| Entra 외부 테넌트 (External ID) | 사이트 방문자(고객)의 가입 · 로그인 계정을 따로 보관하는 Microsoft Entra 디렉터리예요. 이메일 + 일회용 코드로 로그인해요 |
| 테넌트 ID | 디렉터리 하나를 가리키는 GUID 예요 |
| 서브도메인 | 외부 테넌트 로그인 주소 `<서브도메인>.ciamlogin.com` 의 앞부분이에요 |
| HL SPA 앱 · HL API 앱 | `configure-tenant.mjs` 가 외부 테넌트에 만드는 앱 등록이에요. SPA = 브라우저 사이트가 로그인에 쓰는 앱, API = 서버가 토큰 대상(`aud`)으로 보는 앱이에요 |
| Flex Consumption | API(Azure Functions)가 올라가는 요금제예요. 지원하는 리전에서만 만들 수 있어요 |
| Static Web Apps | 정적 사이트(HTML · JS)를 올리는 Azure 서비스예요 |
| `baseName` | 리소스 이름의 앞부분이에요. 뒤에 해시가 붙어서 이름이 겹치지 않아요 |

## 값이 들어가는 곳

| 곳 | 무엇을 | 커밋되나 |
| --- | --- | --- |
| `tools/deploy/deploy.local.json` | 구독 · 리소스 그룹 · 리전 · 이름 | 아니요 (`.gitignore`) |
| `tools/deploy/entra.config.json` | 로그인(Entra) 공개 식별자 | 예 (비밀 없음. 키트에서는 자리표시) |
| `HOL_*` 환경 변수 | 위 값을 그 창에서만 덮어써요 | 아니요 |
| `tools/spikes/entra/config.local.json` | `configure-tenant.mjs` 가 만든 ID 모음 | 아니요 (`.gitignore`) |
| Function App 앱 설정 | 강사 키 · 토큰 비밀 · 로그인 설정 | 아니요 (스크립트가 만들어 Azure 에만 둬요) |

**비밀 값(강사 키 `LAB_ADMIN_KEY`, 토큰 비밀 `TOKEN_SECRET`)은 어떤 파일에도 적지 않아요.**
`provision.ps1` 이 랜덤으로 만들어 Function App 앱 설정에만 저장해요.
강사 키 확인: `pwsh tools/deploy/show-admin-key.ps1 -Clipboard` (화면에 출력하지 않고 클립보드로만 복사해요).

## 1. 배포 값 — `tools/deploy/deploy.local.json`

`tools/deploy/deploy.local.sample.json` 을 복사해 만들어요.
`_` 로 시작하는 항목은 설명이라 스크립트가 무시해요.
읽는 순서: 코드 기본값 → 이 파일 → 환경 변수(뒤가 앞을 덮어써요).
다른 파일을 쓰려면 환경 변수 `HOL_DEPLOY_CONFIG` 에 파일 경로를 넣어요.

| 이름 | 환경 변수 | 예시 | 알아내는 방법 | 필수 · 선택 |
| --- | --- | --- | --- | --- |
| `subscription` | `HOL_SUBSCRIPTION` | `My Subscription` | `az account list -o table` | 선택. 비우면(`""`) az 의 현재 구독을 써요. `<…>` 자리표시로 두면 멈춰요 |
| `resourceGroup` | `HOL_RESOURCE_GROUP` | `rg-hands-on-lab` | 새 이름을 정해요. 없으면 `provision.ps1` 이 만들어요. 기존 그룹: `az group list -o table` | **필수** |
| `location` | `HOL_LOCATION` | `koreacentral` | `az functionapp list-flexconsumption-locations -o table` | 선택 (기본 `koreacentral`) |
| `baseName` | `HOL_BASE_NAME` | `handson` | 직접 정해요. 소문자 · 숫자 · 하이픈 3~20자 | 선택 (기본 `handson`) |
| `staticSiteLocation` | `HOL_SWA_LOCATION` | `eastasia` | `westus2` · `centralus` · `eastus2` · `westeurope` · `eastasia` 중 하나 | 선택 (기본 `eastasia`) |
| `deployStaticSite` | `HOL_DEPLOY_STATIC_SITE` | `true` | `false` 면 Static Web Apps 를 만들지 않아요 | 선택 (기본 `true`) |
| `extraOrigins` | `HOL_EXTRA_ORIGINS` | `https://lab.example.com` | 사이트를 다른 주소(커스텀 도메인 등)로도 열 때만. 쉼표로 구분, 경로 없이. Static Web Apps 주소는 자동으로 들어가요 | 선택 (기본 빈 값) |
| `adminKeyMinLength` | `HOL_ADMIN_KEY_MIN_LENGTH` | `12` | 8~64. 짧은 키는 추측에 약해요. 기본값 12 이상을 권장해요 | 선택 (기본 `12`) |
| `shotsMaxAgeSec` | (없음) | `3600` | 랩 스크린샷 브라우저 캐시 시간(초) | 선택 (기본 `3600`) |
| `entra` | (없음) | 아래 2절 | 아래 2절의 값을 이 파일에서 덮어쓸 때만 | 선택 |

- 리전 기본값(`koreacentral` · `eastasia`)과 `baseName` 기본값(`handson`)은 특정 환경의 값이 아니라 그냥 기본값이에요.
- 오타 난 항목 이름은 `deploy.local.json 의 알 수 없는 항목은 무시해요` 경고로 알려 줘요.
- 미리보기: `pwsh tools/deploy/provision.ps1 -WhatIfOnly` (Azure 에 로그인한 뒤). 리소스 공급자 등록과 리소스 그룹 만들기는 실제로 하고, 리소스 배포만 하지 않아요.

## 2. 로그인 값 — `tools/deploy/entra.config.json`

공개 식별자만 넣는 파일이에요. 비밀이 없어요. 클라이언트 시크릿은 절대 넣지 마세요.
키트의 값은 자리표시고 `enabled` 는 `false` 예요. 이 상태에서는 로그인(계정 기능) 없이 배포해요.
읽는 순서: 이 파일 → `deploy.local.json` 의 `entra` 항목 → 환경 변수 `HOL_ENTRA_ENABLED`.
**환경 변수는 `HOL_ENTRA_ENABLED`(`true` · `false`) 하나만 읽어요.**

| 이름 | 예시 | 알아내는 방법 | 필수 · 선택 |
| --- | --- | --- | --- |
| `enabled` | `true` | 로그인을 켤 때 `true`. 환경 변수 `HOL_ENTRA_ENABLED` 가 파일보다 우선해요 | 선택 (기본 `false`) |
| `tenantId` | `11111111-2222-3333-4444-555555555555` | 외부 테넌트의 테넌트 ID. `config.local.json` 의 `tenantId`, 또는 Entra 관리 센터 → 개요 | 로그인을 켤 때 필수 |
| `authorityHost` | `contoso.ciamlogin.com` | `config.local.json` 의 `subdomain` 뒤에 `.ciamlogin.com` | 로그인을 켤 때 필수 |
| `spaClientId` | `11111111-2222-3333-4444-555555555555` | HL SPA 앱의 클라이언트 ID. `config.local.json` 의 `spaClientId` | 로그인을 켤 때 필수 |
| `apiClientId` | `11111111-2222-3333-4444-555555555555` | HL API 앱의 클라이언트 ID(토큰 `aud` 와 같은 값). `config.local.json` 의 `apiClientId` | 로그인을 켤 때 필수 |
| `requiredScope` | `access_as_user` | `configure-tenant.mjs` 가 만드는 API 범위 이름. 직접 다른 이름으로 만들었을 때만 바꿔요 | 선택 (기본 `access_as_user`) |

- `enabled` 가 `true` 인데 값이 자리표시(`0000…` · `your-subdomain`)면 배포가 시작되기 전에 멈춰요.
- ID 3개는 GUID, `authorityHost` 는 `<서브도메인>.ciamlogin.com` 형식이어야 해요.
- 스크립트가 계산해 넣는 값(직접 넣지 않아요): 발급자 `https://<테넌트 ID>.ciamlogin.com/<테넌트 ID>/v2.0` · 키 주소(JWKS) · authority · API 범위 `api://<apiClientId>/<requiredScope>`.

## 3. 사이트 · API 주소를 받는 스크립트

배포 모드(`deploy-site.ps1`)는 두 주소를 인프라 출력에서 자동으로 알아요. 직접 넣을 일은 `-BuildOnly` 일 때뿐이에요.
주소 확인: `az deployment group show -g <리소스 그룹> -n main --query properties.outputs.staticSiteUrl.value -o tsv` (사이트) · `…outputs.apiBaseUrl.value` (API).

| 이름 | 어디에 넣나 | 예시 | 필수 · 선택 |
| --- | --- | --- | --- |
| API 주소 | `deploy-site.ps1 -ApiBase` · 환경 변수 `API_BASE_URL` · `build-site.mjs --api-base` | `https://<앱 이름>.azurewebsites.net` (경로 없이) | `-BuildOnly` 일 때 필수. `-Mock` 이면 불필요 |
| 사이트 주소 | `deploy-site.ps1 -SiteUrl` · 환경 변수 `SITE_URL` | `https://<이름>.azurestaticapps.net` | `-BuildOnly` 로 로그인을 넣을 때만 |
| 클래스 화면 | `deploy-all.ps1` · `deploy-site.ps1` 의 `-ClassMode on\|off`, 또는 `build-site.mjs` 의 `--class-mode` · 환경 변수 `CLASS_MODE` (환경 변수는 `build-site.mjs` 를 직접 실행할 때만 읽어요) | `on` | 선택 (기본 `off` = 숨김) |
| 로그인 5개 값 | `build-site.mjs` 의 `--auth-authority` · `--auth-client-id` · `--auth-scopes` · `--auth-redirect-uri` · `--auth-post-logout-redirect-uri` (환경 변수 `AUTH_AUTHORITY` · `AUTH_CLIENT_ID` · `AUTH_SCOPES` · `AUTH_REDIRECT_URI` · `AUTH_POST_LOGOUT_REDIRECT_URI`) | 아래 참고 | 선택. 일부만 주면 빌드가 실패해요 |

- `deploy-site.ps1` 은 `entra.config.json` 에서 위 로그인 5개 값을 직접 만들어 넣어요. 이 스크립트를 쓰면 따로 정할 일이 없어요.
- 리디렉션 URI 는 `<사이트 주소>/login/` 이에요. 끝 슬래시까지 Entra 의 HL SPA 앱 등록과 문자 그대로 같아야 해요.

## 4. 외부 테넌트 스크립트 — `tools/spikes/entra/`

| 스크립트 | 인자 | 예시 | 알아내는 방법 | 필수 · 선택 |
| --- | --- | --- | --- | --- |
| `configure-tenant.mjs` | `--tenant-id` | `11111111-2222-3333-4444-555555555555` | Entra 관리 센터 → 개요 → 테넌트 ID | 필수 |
| | `--subdomain` | `contoso` | `<서브도메인>.onmicrosoft.com` 의 앞부분 | 필수 |
| | `--spa-origin` | `https://<이름>.azurestaticapps.net` | 위 3절의 사이트 주소 확인 명령. 끝 슬래시 · 경로 없이 | `--only` 를 안 주거나 `apps` 일 때 필수. 기본값이 없어서 빼면 오류로 멈춰요 |
| | `--only` | `branding` | `apps` · `userflow` · `branding` · `check` 중 하나 | 선택 (기본 전체) |
| `jwks-check.mjs` | `--subdomain` · `--tenant-id` | 위와 같음 | `config.local.json` | 필수 |
| | `--audience` · `--token-file` · `--scope` · `--skew` | HL API 앱 클라이언트 ID | `config.local.json` 의 `apiClientId` | 토큰을 검증할 때만 |

- `configure-tenant.mjs` 는 외부 테넌트의 관리자가 직접 로그인해야 해요(device code).
- 만들어진 ID 는 `tools/spikes/entra/config.local.json` 에 저장돼요. 이 파일은 커밋되지 않아요.
- 이 스크립트는 SPA 리디렉션 URI 를 4개 등록해요(`<사이트>/` · `<사이트>/auth/callback.html` · `http://localhost:8080/` · `http://localhost:8080/auth/callback.html`). `<사이트 주소>/login/` 은 등록하지 않으니 포털에서 직접 추가해야 해요.

## 5. 강사 키 · 시험용 값

| 이름 | 어디에 넣나 | 예시 | 알아내는 방법 | 필수 · 선택 |
| --- | --- | --- | --- | --- |
| `LAB_ADMIN_KEY` | 환경 변수. `provision.ps1` (미리 정하고 싶을 때) · `rotate-secrets.ps1 -Admin -KeyFromEnv` | (직접 정한 12자 이상 키) | 정하지 않으면 스크립트가 만들어요. 확인: `show-admin-key.ps1 -Clipboard` | 선택 |
| `TOKEN_SECRET` | 환경 변수. `provision.ps1` (미리 정하고 싶을 때) | (32자 이상 랜덤) | 정하지 않으면 스크립트가 만들어요. 값은 볼 필요가 없어요 | 선택 |
| `LIVE_ADMIN_KEY` | 환경 변수. 라이브 시험 | (배포된 강사 키) | `show-admin-key.ps1 -Clipboard` | 아래 참고 |
| 사이트 주소 | 라이브 시험의 첫 인자 | `https://<이름>.azurestaticapps.net` | 위 3절의 사이트 주소 확인 명령 | 필수 |
| `HOL_ENTRA_TENANT_ID` · `HOL_ENTRA_AUTHORITY_HOST` · `HOL_ENTRA_SPA_CLIENT_ID` · `HOL_ENTRA_API_CLIENT_ID` · `HOL_ENTRA_REQUIRED_SCOPE` | 환경 변수. `tests/live/phase2-live.mjs` 만 읽어요 | 2절과 같은 값 | 배포에 쓴 `entra.config.json` | 선택. 없으면 `entra.config.json` → `deploy.local.json` 의 `entra` 항목에서 읽어요 |

- 라이브 시험은 배포된 사이트에 접속해 확인하는 시험이에요 (`tests/live/*.mjs`). 사이트 주소를 첫 인자로 받고 기본값이 없어요.
- `LIVE_ADMIN_KEY` 가 필요한 시험: `class-api` · `live-e2e` · `live-qa` · `player-states` · `topbar-probe` · `admin-users-top`. `phase2-live` 는 있으면 강사 화면까지 확인해요.
- `phase2-live.mjs` 는 로그인 값이 없거나 자리표시면 시작 전에 멈춰요.
- 강사 키는 문서나 채팅에 붙이지 마세요.

## 6. GitHub Actions 를 쓸 때 (선택)

배포는 `tools/deploy/` 스크립트로 해도 돼요. 워크플로(`.github/workflows/`)를 쓸 때만 필요해요.
**비밀(Secrets)은 필요 없어요.** 아래는 모두 저장소 **Variables** 예요 (Settings → Secrets and variables → Actions → Variables).

| 이름 | 쓰는 워크플로 | 예시 | 알아내는 방법 | 필수 · 선택 |
| --- | --- | --- | --- | --- |
| `AZURE_CLIENT_ID` | `deploy-api.yml` | `11111111-2222-3333-4444-555555555555` | OIDC 로그인용 앱 등록의 클라이언트 ID. `az ad app list --display-name <앱 이름> --query "[].appId" -o tsv` | API 자동 배포를 쓸 때 필수 |
| `AZURE_TENANT_ID` | `deploy-api.yml` | (GUID) | `az account show --query tenantId -o tsv` | 〃 |
| `AZURE_SUBSCRIPTION_ID` | `deploy-api.yml` | (GUID) | `az account show --query id -o tsv` | 〃 |
| `AZURE_FUNCTIONAPP_NAME` | `deploy-api.yml` | `<baseName>-<해시 6자>` | `az deployment group show -g <리소스 그룹> -n main --query properties.outputs.functionAppName.value -o tsv` | 〃 |
| `API_BASE_URL` | `deploy-api.yml` (헬스체크) · `pages.yml` | `https://<앱 이름>.azurewebsites.net` | `…outputs.apiBaseUrl.value` | 선택. `pages.yml` 에서 비우면 브라우저 mock 모드로 배포돼요 |
| `AUTH_AUTHORITY` | `pages.yml` | `https://<서브도메인>.ciamlogin.com/` | `entra.config.json` 의 `authorityHost` 앞에 `https://`, 뒤에 `/` | 로그인을 쓸 때 5개 모두 (일부만 주면 빌드 실패) |
| `AUTH_CLIENT_ID` | `pages.yml` | (GUID) | `entra.config.json` 의 `spaClientId` | 〃 |
| `AUTH_SCOPES` | `pages.yml` | `api://<apiClientId>/access_as_user` | `entra.config.json` 의 `apiClientId` 로 만들어요 | 〃 |
| `AUTH_REDIRECT_URI` | `pages.yml` | `https://<user>.github.io/<repo>/login/` | `<사이트 주소>/login/` (끝 슬래시 포함) | 〃 |
| `AUTH_POST_LOGOUT_REDIRECT_URI` | `pages.yml` | 보통 `AUTH_REDIRECT_URI` 와 같은 값 | 〃 | 〃 |
| `INCLUDE_DESIGN_SYSTEM` | `pages.yml` | `true` | 디자인 시스템 페이지를 같이 올릴 때만 | 선택 |

- 조직이 관리하는 GitHub 계정처럼 호스티드 러너가 꺼져 있으면 워크플로는 바로 실패해요. 스크립트 배포는 영향이 없어요.
- 자세한 설정 순서: [`deploy.md`](deploy.md) 5절.

## 7. 직접 `az deployment` 로 배포할 때 (선택)

`provision.ps1` 을 쓰면 아래 환경 변수는 스크립트가 알아서 넣어요. `az deployment group create -p infra/main.bicepparam` 으로 직접 할 때만 필요해요.

| 환경 변수 | 뜻 | 필수 · 선택 |
| --- | --- | --- |
| `LAB_ADMIN_KEY` · `TOKEN_SECRET` | 강사 키(기본 12자 이상, `HOL_ADMIN_KEY_MIN_LENGTH` 로 낮추면 최소 8자) · 토큰 서명 비밀(32자 이상) | **필수** |
| `HOL_BASE_NAME` · `HOL_LOCATION` · `HOL_SWA_LOCATION` · `HOL_DEPLOY_STATIC_SITE` · `HOL_ADMIN_KEY_MIN_LENGTH` · `ALLOWED_ORIGIN` | 1절의 값과 같아요 (`ALLOWED_ORIGIN` = `extraOrigins`) | 선택 |
| `HOL_AUTH_MODE` | `entra` 면 로그인을 켜요 | 선택 |
| `HOL_ENTRA_ISSUER` · `HOL_ENTRA_AUDIENCE` · `HOL_ENTRA_TENANT_ID` | 발급자 · API 앱 클라이언트 ID · 테넌트 ID | 로그인을 켤 때 필수 |
| `HOL_ENTRA_JWKS_URI` · `HOL_ENTRA_REQUIRED_SCOPE` | 키 주소 · 필요한 범위 이름 | 선택 |

이 이름들은 `provision.ps1` 이 이 프로세스에서만 설정하고 끝나면 원래 값으로 돌려놔요.
`phase2-live.mjs` 가 읽는 `HOL_ENTRA_*` 와 이름이 일부 같지만 서로 영향을 주지 않아요.

## 8. 로컬 개발 (선택, 배포와 무관)

| 이름 | 어디에 넣나 | 예시 | 필수 · 선택 |
| --- | --- | --- | --- |
| `LAB_ADMIN_KEY` · `TOKEN_SECRET` · `ALLOWED_ORIGIN` | `api/local.settings.json` 의 `Values` (`api/local.settings.sample.json` 을 복사) | 샘플 안의 `【여기에 입력】` 설명 참고 | `npm run dev`(Functions 호스트)를 쓸 때 필수 |
| 같은 이름 | 환경 변수 | | `npm run dev:local` 은 없으면 임시 값을 만들어요 |

- 로컬 값에 운영 강사 키를 쓰지 마세요.

## 값이 빠졌을 때 나오는 오류

| 상황 | 멈추는 곳 | 메시지 (요약) |
| --- | --- | --- |
| `resourceGroup` 이 비어 있음 | `Connect-Azure` (모든 Azure 스크립트) | 리소스 그룹 이름이 필요해요 … `HOL_RESOURCE_GROUP` |
| `subscription` 등이 `<…>` 자리표시 | 〃 | 설정 '…' 이 아직 자리표시예요 |
| `enabled: true` 인데 ID 가 `0000…` | `Get-EntraConfig` (provision · deploy-site) | `entra.…` 이 아직 자리표시(0000…)예요 |
| `authorityHost` 가 `your-subdomain…` | 〃 | `entra.authorityHost` 가 아직 자리표시예요 |
| `--spa-origin` 이 없음 | `configure-tenant.mjs` (로그인 전) | `--spa-origin https://<사이트 주소>` 가 필요해요 |
| 사이트 · API 주소가 없음 | `deploy-site.ps1 -BuildOnly` | API 주소가 필요해요 |
| 로그인 기대값이 없음 | `tests/live/phase2-live.mjs` | 로그인(Entra) 기대값이 비어 있거나 자리표시예요 |
| `LAB_ADMIN_KEY` · `TOKEN_SECRET` 이 자리표시 `<…>` | API 시작 | 예시 값(`<...>`)을 실제 값으로 바꿔 주세요 |

## 일부러 바꾸지 않은 것

- `koreacentral` · `eastasia` 같은 리전 기본값과 `baseName` 기본값 `handson` 은 기본값이라서 그대로 뒀어요. 표식에 "기본값"이라고 적었어요.
- `infra/main.bicep` 의 GUID 3개는 Azure 기본 제공 역할 정의 ID 예요. 모든 테넌트에서 같아서 바꾸지 않아요.
- 화면 캡처 이미지 속 글자(Microsoft 365 데모 테넌트 화면)는 콘텐츠라서 그대로 뒀어요.
- `docs/` 안의 `<사이트 주소>` · `<API 주소>` · `<테넌트 ID>` · `<리소스 그룹>` 같은 자리표시는 원래 환경의 값을 지운 자리예요. 내 값으로 바꿔 읽으세요.
