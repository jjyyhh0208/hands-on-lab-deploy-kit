using './main.bicep'

// 값은 파일에 적지 않고 환경 변수에서 읽어요. (docs/deploy.md, docs/deployment.md, docs/configuration.md)
// tools/deploy/provision.ps1 이 deploy.local.json · entra.config.json 의 값을 아래 환경 변수로 넘겨요. az 로 직접 배포할 때만 직접 넣으세요.
// 【여기에 입력】 LAB_ADMIN_KEY(강사 키, 필수, 8자 이상·권장 12자 이상)와 TOKEN_SECRET(토큰 서명 비밀, 필수, 32자 이상 랜덤) — 환경 변수로만 주고 파일·Git 에는 적지 마세요
//   — provision.ps1 이 없으면 새로 만들어 앱 설정에만 저장해요. 확인 방법: pwsh tools/deploy/show-admin-key.ps1 -Clipboard
param baseName = readEnvironmentVariable('HOL_BASE_NAME', 'hol-api') // 기본값: 리소스 이름 앞부분 (3~20자)
param location = readEnvironmentVariable('HOL_LOCATION', 'koreacentral') // 기본값(리전): Flex Consumption 지원 리전
param allowedOrigin = readEnvironmentVariable('ALLOWED_ORIGIN', '')
param deployStaticSite = toLower(readEnvironmentVariable('HOL_DEPLOY_STATIC_SITE', 'true')) == 'true'
param staticSiteLocation = readEnvironmentVariable('HOL_SWA_LOCATION', 'eastasia') // 기본값(리전): Static Web Apps Free 지원 리전
param labAdminKey = readEnvironmentVariable('LAB_ADMIN_KEY')
param labAdminKeyMinLength = int(readEnvironmentVariable('HOL_ADMIN_KEY_MIN_LENGTH', '12'))
param tokenSecret = readEnvironmentVariable('TOKEN_SECRET')
param allowLocalhost = false
param nodeVersion = '22'
// 로그인(Entra) — 공개 식별자뿐이에요. tools/deploy/provision.ps1 이 entra.config.json 에서 환경 변수로 넘겨요(비어 있으면 계정 기능 꺼짐).
// 【여기에 입력】 az 로 직접 배포할 때만: HOL_AUTH_MODE=entra, HOL_ENTRA_ISSUER, HOL_ENTRA_AUDIENCE, HOL_ENTRA_TENANT_ID (로그인을 켤 때 필수), HOL_ENTRA_JWKS_URI · HOL_ENTRA_REQUIRED_SCOPE (선택) — 값의 뜻과 예시는 docs/configuration.md
param authMode = readEnvironmentVariable('HOL_AUTH_MODE', '')
param entraIssuer = readEnvironmentVariable('HOL_ENTRA_ISSUER', '')
param entraAudience = readEnvironmentVariable('HOL_ENTRA_AUDIENCE', '')
param entraTenantId = readEnvironmentVariable('HOL_ENTRA_TENANT_ID', '')
param entraJwksUri = readEnvironmentVariable('HOL_ENTRA_JWKS_URI', '')
param entraRequiredScope = readEnvironmentVariable('HOL_ENTRA_REQUIRED_SCOPE', '')
