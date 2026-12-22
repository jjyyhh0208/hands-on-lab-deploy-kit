#Requires -Version 7
<#
.SYNOPSIS
  인프라(Function App · Storage(Private Endpoint) · VNet · App Insights · Static Web Apps)를 만들거나 갱신해요. 여러 번 실행해도 안전해요(idempotent).
.DESCRIPTION
  - 리소스 공급자 등록 → 리소스 그룹 → infra/main.bicep 배포.
  - 강사 키(LAB_ADMIN_KEY)와 TOKEN_SECRET 은 앱 설정에 이미 있으면 그대로 재사용하고(로테이션 안 함), 없으면 CSPRNG 로 새로 만들어요.
    값은 화면/파일/로그에 출력하지 않아요. 확인하려면 tools/deploy/show-admin-key.ps1.
  - 환경 변수 LAB_ADMIN_KEY / TOKEN_SECRET 을 미리 넣어 두면 그 값을 써요(직접 정한 키를 쓰고 싶을 때).
.PARAMETER WhatIfOnly
  변경 내용만 보여 주고(리소스 ID 목록) 배포하지 않아요.
.PARAMETER RotateSecrets
  앱 설정에 있는 값 대신 새 값으로 교체해요(로테이션은 rotate-secrets.ps1 을 쓰는 걸 권장).
#>
[CmdletBinding()]
param([switch]$WhatIfOnly, [switch]$RotateSecrets)

. (Join-Path $PSScriptRoot 'lib.ps1')
$cfg = Get-DeployConfig
$null = Connect-Azure $cfg

Write-Step '리소스 공급자 등록 확인'
foreach ($ns in 'Microsoft.Web', 'Microsoft.App', 'Microsoft.Storage', 'Microsoft.Network', 'Microsoft.Insights', 'Microsoft.OperationalInsights', 'Microsoft.ManagedIdentity') {
  if ((Try-Az provider show -n $ns --query registrationState -o tsv) -ne 'Registered') {
    Write-Step "$ns 등록 중…"
    Invoke-Az provider register -n $ns --wait | Out-Null
  }
}

Write-Step "리소스 그룹 '$($cfg.resourceGroup)'"
if ((Invoke-Az group exists -n $cfg.resourceGroup) -ne 'true') {
  Invoke-Az group create -n $cfg.resourceGroup -l $cfg.location -o none | Out-Null
  Write-Ok '리소스 그룹을 만들었어요.'
}

$existing = Get-InfraOutputs $cfg -Optional
$adminKey = $env:LAB_ADMIN_KEY
$tokenSecret = $env:TOKEN_SECRET
$generated = @()
if ($existing -and -not $RotateSecrets) {
  # 이미 배포된 앱 설정의 값을 그대로 재사용해요 (재배포해도 키가 바뀌지 않게).
  if (-not $adminKey) { $adminKey = Get-AppSetting $cfg $existing.functionAppName 'LAB_ADMIN_KEY' }
  if (-not $tokenSecret) { $tokenSecret = Get-AppSetting $cfg $existing.functionAppName 'TOKEN_SECRET' }
}
if (-not $adminKey) { $adminKey = New-AdminKey; $generated += 'LAB_ADMIN_KEY' }
if (-not $tokenSecret) { $tokenSecret = New-TokenSecret; $generated += 'TOKEN_SECRET' }
if ($adminKey.Length -lt $cfg.adminKeyMinLength) { throw "LAB_ADMIN_KEY 는 $($cfg.adminKeyMinLength)자 이상이어야 해요 (최소 길이는 deploy.local.json 의 adminKeyMinLength / HOL_ADMIN_KEY_MIN_LENGTH 로 정해요)." }
if ($adminKey.Length -lt 12 -or $cfg.adminKeyMinLength -lt 12) { Write-Warn "강사 키 최소 길이가 12자보다 짧아요(설정 $($cfg.adminKeyMinLength)자, 현재 키 $($adminKey.Length)자). 무차별 대입에 약해져요 — 로그인 시도 제한(IP 당 1분 5회)에만 기대는 상태예요." }
if ($tokenSecret.Length -lt 32) { throw 'TOKEN_SECRET 은 32자 이상이어야 해요.' }

# Bicep 파라미터 파일이 환경 변수에서 읽어요. 이 프로세스에서만 설정하고 끝나면 지워요.
$names = 'LAB_ADMIN_KEY', 'TOKEN_SECRET', 'HOL_BASE_NAME', 'HOL_LOCATION', 'HOL_SWA_LOCATION', 'HOL_DEPLOY_STATIC_SITE', 'ALLOWED_ORIGIN', 'HOL_ADMIN_KEY_MIN_LENGTH',
  'HOL_AUTH_MODE', 'HOL_ENTRA_ISSUER', 'HOL_ENTRA_AUDIENCE', 'HOL_ENTRA_TENANT_ID', 'HOL_ENTRA_JWKS_URI', 'HOL_ENTRA_REQUIRED_SCOPE'
$saved = @{}
foreach ($name in $names) { $saved[$name] = [Environment]::GetEnvironmentVariable($name) }
$entra = Get-EntraConfig
try {
  $env:LAB_ADMIN_KEY = $adminKey
  $env:TOKEN_SECRET = $tokenSecret
  $env:HOL_ADMIN_KEY_MIN_LENGTH = "$($cfg.adminKeyMinLength)"
  $env:HOL_BASE_NAME = $cfg.baseName
  $env:HOL_LOCATION = $cfg.location
  $env:HOL_SWA_LOCATION = $cfg.staticSiteLocation
  $env:HOL_DEPLOY_STATIC_SITE = "$($cfg.deployStaticSite)".ToLower()
  $env:ALLOWED_ORIGIN = $cfg.extraOrigins
  # 로그인(Entra): 공개 식별자뿐(tools/deploy/entra.config.json). 꺼져 있으면 AUTH_MODE 가 앱 설정에서 빠져서 계정 기능이 꺼져요.
  if ($entra) {
    $env:HOL_AUTH_MODE = 'entra'
    $env:HOL_ENTRA_ISSUER = $entra.issuer
    $env:HOL_ENTRA_AUDIENCE = $entra.apiClientId
    $env:HOL_ENTRA_TENANT_ID = $entra.tenantId
    $env:HOL_ENTRA_JWKS_URI = $entra.jwksUri
    $env:HOL_ENTRA_REQUIRED_SCOPE = $entra.requiredScope
  } else {
    foreach ($name in $names | Where-Object { $_ -like 'HOL_AUTH_*' -or $_ -like 'HOL_ENTRA_*' }) { [Environment]::SetEnvironmentVariable($name, $null) }
  }
  $paramFile = Join-Path $script:RepoRoot 'infra' 'main.bicepparam'

  Write-Step 'Bicep 변경 사항 미리보기 (what-if, 리소스 ID 만)'
  & az deployment group what-if -g $cfg.resourceGroup -p $paramFile --result-format ResourceIdOnly --only-show-errors
  if ($LASTEXITCODE -ne 0) { throw 'what-if 가 실패했어요.' }
  if ($WhatIfOnly) { Write-Ok 'what-if 만 실행했어요. 배포하지 않았어요.'; return }

  Write-Step 'Bicep 배포 중… (처음엔 5~10분 걸릴 수 있어요)'
  Invoke-Az deployment group create -g $cfg.resourceGroup -n main -p $paramFile -o none | Out-Null
} finally {
  foreach ($name in $names) { [Environment]::SetEnvironmentVariable($name, $saved[$name]) }
}
$adminKey = $null; $tokenSecret = $null

$out = Get-InfraOutputs $cfg
Write-Ok '인프라 배포 완료'

# Storage 는 공용 접근이 꺼져 있어요(조직 정책). 배포 후 상태를 확인만 해요 — 다시 켜지 않아요.
$publicAccess = Try-Az storage account show -g $cfg.resourceGroup -n $out.storageAccountName --query publicNetworkAccess -o tsv
Write-Host ''
Write-Host "  Function App : $($out.functionAppName)   $($out.apiBaseUrl)"
Write-Host "  Storage      : $($out.storageAccountName)  (공용 접근: $publicAccess, Private Endpoint 로만 접근)"
Write-Host "  VNet         : $($out.vnetName)"
if ($out.staticSiteName) { Write-Host "  Static Site  : $($out.staticSiteName)   $($out.staticSiteUrl)" }
Write-Host "  CORS 허용    : $($out.allowedOrigins)"
Write-Host "  로그인       : $(if ($entra) { "Entra ($($entra.authorityHost), 앱 설정 AUTH_MODE=entra)" } else { '꺼짐 (클래스 모드만)' })"
if ($generated.Count) { Write-Warn "새로 만든 비밀: $($generated -join ', ') (앱 설정에만 저장됨). 강사 키 확인: tools/deploy/show-admin-key.ps1 -Clipboard" }
