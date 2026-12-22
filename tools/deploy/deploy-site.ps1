#Requires -Version 7
<#
.SYNOPSIS
  정적 사이트를 빌드해서 Azure Static Web Apps 에 배포해요 — 콘텐츠를 고친 뒤 다시 배포할 때 쓰는 "한 줄 명령"이에요.
      pwsh tools/deploy/deploy-site.ps1
.DESCRIPTION
  랩 검증 → labs/index.json 일치 확인 → 공개 파일만 dist/site 로 복사(build-site.mjs, API 주소는 산출물의 config.js 에만 주입)
  → staticwebapp.config.json(캐시/보안 헤더) 생성 → 산출물 점검(비밀·개발 파일 없음) → SWA CLI 로 배포 → 실제 URL 확인.
  SWA 배포 토큰은 az 로 가져와 이 프로세스의 환경 변수로만 쓰고 출력하지 않아요.
.PARAMETER BuildOnly
  배포하지 않고 산출물만 만들어요 (Azure 로그인 불필요, -ApiBase 또는 환경 변수 API_BASE_URL 필요, -Mock 이면 불필요).
.PARAMETER Mock
  API 주소를 비워서(브라우저 mock 모드) 배포해요. API 가 아직 없거나 점검 중일 때 임시로 공개하는 용도예요 — 혼자 해보기는 되지만 강사/수강생 클래스는 같은 브라우저 안에서만 동작해요.
.PARAMETER SkipValidate
  랩 검증/매니페스트 확인을 건너뛰어요.
.PARAMETER ApiBase
  【여기에 입력】 API 주소 (환경 변수 API_BASE_URL 로도 줄 수 있어요. 배포 모드에서는 인프라 출력에서 자동으로 알아서 -BuildOnly 일 때만 필요해요) — 예: https://<앱 이름>.azurewebsites.net — 확인 방법: az deployment group show -g <리소스 그룹> -n main --query properties.outputs.apiBaseUrl.value -o tsv
.PARAMETER SiteUrl
  【여기에 입력】 -BuildOnly 로 로그인(Entra) 설정을 넣어 빌드할 때 쓸 사이트 주소(리디렉션 URI 계산용, 환경 변수 SITE_URL 로도 가능) — 예: https://<이름>.azurestaticapps.net — 확인 방법: az deployment group show -g <리소스 그룹> -n main --query properties.outputs.staticSiteUrl.value -o tsv. 배포 모드에서는 인프라 출력에서 자동으로 알아요.
.PARAMETER ClassMode
  클래스(핸즈온) 화면 스위치(산출물 config.js 의 features.classMode). 기본 off = 숨김(챌린지 전용: 포털은 챌린지 중심, /admin/ 은 챌린지 현황만, /join/·/lab/?lab=·?class= 는 안내 화면). on 이면 클래스 화면이 다시 열려요(서버의 클래스 기능과 데이터는 항상 그대로).
  다시 켜기:  pwsh tools/deploy/deploy-site.ps1 -ClassMode on
#>
[CmdletBinding()]
param(
  [switch]$BuildOnly,
  [switch]$Mock,
  [switch]$SkipValidate,
  [ValidateSet('on', 'off')][string]$ClassMode = 'off',
  [string]$ApiBase = $env:API_BASE_URL,
  [string]$SiteUrl = $env:SITE_URL,
  [string]$OutDir = 'dist/site'
)

. (Join-Path $PSScriptRoot 'lib.ps1')
$cfg = Get-DeployConfig
$out = $null
if ($Mock) { $ApiBase = '' }
if (-not $BuildOnly) {
  $null = Connect-Azure $cfg
  $out = Get-InfraOutputs $cfg
  if (-not $out.staticSiteName) { throw '이 인프라에는 Static Web Apps 가 없어요 (deployStaticSite=false).' }
  if (-not $ApiBase -and -not $Mock) { $ApiBase = $out.apiBaseUrl }
  if (-not $SiteUrl) { $SiteUrl = $out.staticSiteUrl }
}
if (-not $ApiBase -and -not $Mock) { throw "API 주소가 필요해요: -ApiBase https://<앱>.azurewebsites.net, 환경 변수 API_BASE_URL, 또는 -Mock" }

Push-Location $script:RepoRoot
try {
  if (-not (Test-Path (Join-Path $script:RepoRoot 'node_modules' 'ajv'))) {
    Write-Step '루트 의존성 설치 (npm ci)'
    npm ci --no-audit --no-fund
    if ($LASTEXITCODE -ne 0) { throw 'npm ci 실패' }
  }
  if (-not $SkipValidate) {
    Write-Step '랩 검증 (스키마·이미지·박스·ID) + labs/index.json 일치 확인'
    node tools/build/validate-lab.mjs
    if ($LASTEXITCODE -ne 0) { throw '랩 검증 실패' }
    node tools/build/build-manifest.mjs --check
    if ($LASTEXITCODE -ne 0) { throw 'labs/index.json 이 lab.json 과 달라요. npm run build-manifest 후 다시 실행하세요.' }
  }

  Write-Step "사이트 빌드 → $OutDir  (API: $(if ($ApiBase) { $ApiBase } else { '없음 — 브라우저 mock 모드' }))"
  # 로그인(Entra): 공개 식별자뿐(tools/deploy/entra.config.json). API 주소가 없으면(mock) 로그인 설정을 넣지 않아요 — mock 모드는 브라우저 안 가짜 로그인이에요.
  $entra = if ($ApiBase) { Get-EntraConfig } else { $null }
  $buildArgs = @('tools/build/build-site.mjs', '--out', $OutDir)
  if ($ApiBase) { $buildArgs += @('--api-base', $ApiBase) }
  $buildArgs += @('--class-mode', $ClassMode)
  if ($entra) {
    if (-not $SiteUrl) { throw '로그인(Entra)을 넣으려면 사이트 주소가 필요해요: -SiteUrl https://<사이트> (배포 모드에서는 자동으로 알아요).' }
    # Entra 는 리디렉션 URI 를 문자 그대로 비교해요: 항상 끝 슬래시가 있는 <사이트>/login/ (HL SPA 앱 등록에 같은 값이 있어야 해요, docs/auth-entra.md 5절).
    $login = "$($SiteUrl.TrimEnd('/'))/login/"
    $buildArgs += @('--auth-authority', $entra.authority, '--auth-client-id', $entra.spaClientId, '--auth-scopes', $entra.scope, '--auth-redirect-uri', $login, '--auth-post-logout-redirect-uri', $login)
  }
  node @buildArgs
  if ($LASTEXITCODE -ne 0) { throw '사이트 빌드 실패' }
  $dist = (Resolve-Path $OutDir).Path

  # SWA 설정: 폴더 주소 정리, 캐시/보안 헤더. HTML/JS/CSS/JSON 은 매번 재검증(ETag)해서 재배포가 바로 반영돼요.
  # 랩 스크린샷은 파일명이 같은 채로 재촬영될 수 있어서 기본 1시간만 캐시해요 (deploy.local.json 의 shotsMaxAgeSec).
  $manifest = Get-Content (Join-Path $dist 'labs' 'index.json') -Raw | ConvertFrom-Json
  $routes = @()
  # 주의: SWA 는 /admin 과 /admin/ 를 같은 경로로 취급해서 폴더 리다이렉트 규칙을 넣으면 /admin/?class=… 까지 쿼리가 사라지며 리다이렉트돼요.
  # 그래서 규칙 없이 두고, 주소는 항상 슬래시를 붙여 쓰세요(/admin/, /join/, /lab/ — 사이트 안의 링크는 모두 그래요).
  foreach ($lab in $manifest.labs) {
    $routes += [ordered]@{ route = "/labs/$($lab.id)/shots/*"; headers = [ordered]@{ 'cache-control' = "public, max-age=$($cfg.shotsMaxAgeSec)" } }
  }
  $routes += [ordered]@{ route = '/labs/*'; headers = [ordered]@{ 'cache-control' = 'no-cache' } }
  $swaConfig = [ordered]@{
    routes          = $routes
    globalHeaders   = [ordered]@{
      'cache-control'          = 'no-cache'
      'x-content-type-options' = 'nosniff'
      'referrer-policy'        = 'strict-origin-when-cross-origin'
    }
  }
  $swaConfig | ConvertTo-Json -Depth 6 | Set-Content (Join-Path $dist 'staticwebapp.config.json') -Encoding utf8

  Write-Step '산출물 점검 (비밀·개발 파일 없음, 하위 경로 안전)'
  $bad = Get-ChildItem $dist -Recurse -Force | Where-Object { $_.Name -match '^(node_modules|local\.settings\.json|package(-lock)?\.json|\.env.*)$' -or $_.Extension -in '.map', '.ps1', '.bicep', '.md' }
  if ($bad) { throw "산출물에 공개하면 안 되는 파일이 있어요: $(($bad | ForEach-Object { $_.FullName.Substring($dist.Length) }) -join ', ')" }
  $secretPattern = 'AccountKey=|SharedAccessSignature|BEGIN (RSA |EC )?PRIVATE KEY|LAB_ADMIN_KEY|TOKEN_SECRET|ghp_[A-Za-z0-9]{20}|gho_[A-Za-z0-9]{20}'
  $leaks = Get-ChildItem $dist -Recurse -File -Include *.html, *.js, *.css, *.json, *.svg | Select-String -Pattern $secretPattern -List
  if ($leaks) { throw "산출물에서 비밀로 보이는 문자열을 찾았어요: $(($leaks | ForEach-Object { $_.Path.Substring($dist.Length) }) -join ', ')" }
  $absolute = Get-ChildItem $dist -Recurse -File -Include *.html | Select-String -Pattern '(href|src|action)="/[^/]' -List
  if ($absolute) { throw "절대 경로(/…) 링크가 있어요. 하위 경로 호스팅에서 깨져요: $(($absolute | ForEach-Object { $_.Path.Substring($dist.Length) }) -join ', ')" }
  $config = Get-Content (Join-Path $dist 'assets' 'js' 'shared' 'config.js') -Raw
  $expected = if ($ApiBase) { ([uri]$ApiBase).GetLeftPart([UriPartial]::Authority) } else { '' }
  if ($config -notmatch [regex]::Escape("apiBase: '$expected'")) { throw "config.js 의 apiBase 가 '$expected' 가 아니에요." }
  $wantClass = if ($ClassMode -eq 'on') { 'true' } else { 'false' }
  if ($config -notmatch "features:\s*\{\s*classMode:\s*$wantClass\s*\}") { throw "config.js 의 features.classMode 가 $wantClass 가 아니에요 (-ClassMode $ClassMode)." }
  Write-Ok "클래스(핸즈온) 화면: $(if ($ClassMode -eq 'on') { '켜짐' } else { '숨김 (챌린지 전용)' })"
  if ($entra) {
    foreach ($needle in "`"authority`": `"$($entra.authority)`"", "`"clientId`": `"$($entra.spaClientId)`"", "`"redirectUri`": `"$login`"", $entra.scope) {
      if ($config -notmatch [regex]::Escape($needle)) { throw "config.js 의 auth 블록에 '$needle' 가 없어요." }
    }
    foreach ($page in 'login', 'challenges') { if (-not (Test-Path (Join-Path $dist $page 'index.html'))) { throw "산출물에 $page/index.html 이 없어요." } }
    if (-not (Test-Path (Join-Path $dist 'assets' 'vendor' 'msal' 'msal-browser.min.js'))) { throw '산출물에 assets/vendor/msal/msal-browser.min.js 가 없어요.' }
  } elseif ($config -match '(?m)^\s*auth:') { throw 'API 주소 없이(mock) 만든 산출물의 config.js 에 auth 블록이 있어요.' }
  Write-Ok '산출물 점검 통과'
  if ($BuildOnly) { Write-Ok "산출물: $dist"; return }

  $name = $out.staticSiteName
  Write-Step "Static Web Apps '$name' 에 배포 중…"
  $token = Invoke-Az staticwebapp secrets list -g $cfg.resourceGroup -n $name --query properties.apiKey -o tsv
  if (-not $token) { throw 'SWA 배포 토큰을 가져오지 못했어요.' }
  $env:SWA_CLI_DEPLOYMENT_TOKEN = $token
  try {
    $log = npx --yes '@azure/static-web-apps-cli@2.1.0' deploy $dist --env production --no-use-keychain 2>&1 | ForEach-Object { "$_" }
    $code = $LASTEXITCODE
  } finally { Remove-Item Env:SWA_CLI_DEPLOYMENT_TOKEN -ErrorAction SilentlyContinue }
  $log | ForEach-Object { $_.Replace($token, '***') } | Select-Object -Last 15
  $token = $null
  if ($code -ne 0) { throw "swa deploy 실패 (종료 코드 $code)" }
} finally { Pop-Location }

$site = $out.staticSiteUrl
Write-Step "배포 확인 → $site"
$response = Wait-Http "$site/" 180
Write-Ok "사이트 응답 $($response.StatusCode): $site/"
$index = Wait-Http "$site/labs/index.json" 60
Write-Ok "labs/index.json $($index.StatusCode), Cache-Control: $($index.Headers['Cache-Control'])"
