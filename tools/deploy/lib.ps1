#Requires -Version 7
# 배포 스크립트 공용 함수 (dot-source 해서 써요: . "$PSScriptRoot/lib.ps1")
# 비밀 값(강사 키·토큰 서명 비밀)은 이 폴더의 어떤 파일에도 저장하지 않아요. 비밀은 스크립트가 만들어 Function App 앱 설정에만 둬요(Key Vault 는 쓰지 않아요).
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$script:RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot '..' '..')).Path

function Write-Step([string]$Message) { Write-Host "▶ $Message" -ForegroundColor Cyan }
function Write-Ok([string]$Message) { Write-Host "✔ $Message" -ForegroundColor Green }
function Write-Warn([string]$Message) { Write-Host "! $Message" -ForegroundColor Yellow }

# 설정: tools/deploy/deploy.local.json (gitignore) → 환경 변수(HOL_*) 순으로 덮어써요. 비밀 값은 넣지 않아요.
# 이 파일에는 특정 환경의 값을 기본값으로 두지 않아요. 필수 값(resourceGroup)이 없으면 Assert-DeployConfig 가 어디에 넣을지 알려 주며 멈춰요.
function Get-DeployConfig {
  $cfg = [ordered]@{
    subscription       = ''             # 【여기에 입력】 구독 이름 또는 ID (HOL_SUBSCRIPTION) — 예: My Subscription — 확인 방법: az account list -o table (비우면 az 의 현재 구독)
    resourceGroup      = ''             # 【여기에 입력】 리소스 그룹 이름 (HOL_RESOURCE_GROUP, 필수) — 예: rg-hands-on-lab — 없으면 provision.ps1 이 만들어요. 기존 그룹 확인: az group list -o table
    location           = 'koreacentral' # 기본값(리전): Flex Consumption 을 지원하는 리전 (HOL_LOCATION) — 확인 방법: az functionapp list-flexconsumption-locations -o table
    baseName           = 'handson'      # 기본값: 리소스 이름 앞부분, 소문자·숫자·하이픈 3~20자 (HOL_BASE_NAME). 뒤에 해시가 붙어 이름이 겹치지 않아요
    staticSiteLocation = 'eastasia'     # 기본값(리전): Static Web Apps Free 가 지원하는 리전 (HOL_SWA_LOCATION)
    deployStaticSite   = $true
    extraOrigins       = ''             # 추가 CORS 오리진 (쉼표 구분, 예: 커스텀 도메인)
    shotsMaxAgeSec     = 3600           # 랩 스크린샷(labs/*/shots) 브라우저 캐시 시간
    adminKeyMinLength  = 12             # 서버가 받아 주는 강사 키 최소 길이 (앱 설정 LAB_ADMIN_KEY_MIN_LENGTH, 8~64). 낮추면 무차별 대입에 약해져요
  }
  $path = if ($env:HOL_DEPLOY_CONFIG) { $env:HOL_DEPLOY_CONFIG } else { Join-Path $PSScriptRoot 'deploy.local.json' }
  if (Test-Path $path) {
    $file = Get-Content $path -Raw | ConvertFrom-Json
    foreach ($property in $file.PSObject.Properties) {
      if ($cfg.Contains($property.Name)) { $cfg[$property.Name] = $property.Value }
      elseif ($property.Name -eq 'entra') { continue } # Get-EntraConfig 가 읽어요
      elseif (-not $property.Name.StartsWith('_')) { Write-Warn "deploy.local.json 의 알 수 없는 항목은 무시해요: $($property.Name)" }
    }
  }
  $overrides = @{
    HOL_SUBSCRIPTION = 'subscription'; HOL_RESOURCE_GROUP = 'resourceGroup'; HOL_LOCATION = 'location'; HOL_BASE_NAME = 'baseName'
    HOL_SWA_LOCATION = 'staticSiteLocation'; HOL_EXTRA_ORIGINS = 'extraOrigins'; HOL_ADMIN_KEY_MIN_LENGTH = 'adminKeyMinLength'
  }
  foreach ($name in $overrides.Keys) {
    $value = [Environment]::GetEnvironmentVariable($name)
    if ($value) { $cfg[$overrides[$name]] = $value }
  }
  if ($env:HOL_DEPLOY_STATIC_SITE) { $cfg['deployStaticSite'] = ($env:HOL_DEPLOY_STATIC_SITE -eq 'true') }
  $min = 0
  if (-not [int]::TryParse("$($cfg['adminKeyMinLength'])", [ref]$min) -or $min -lt 8 -or $min -gt 64) { throw "adminKeyMinLength(HOL_ADMIN_KEY_MIN_LENGTH)는 8~64 사이의 정수여야 해요 (받은 값: $($cfg['adminKeyMinLength']))." }
  $cfg['adminKeyMinLength'] = $min
  return [pscustomobject]$cfg
}

# Azure 를 건드리기 전에(네트워크 호출 없이) 필수 값이 채워졌는지 확인해요. 자리표시(<…>)가 남아 있어도 멈춰요.
function Assert-DeployConfig($Config) {
  foreach ($name in 'subscription', 'resourceGroup', 'location', 'baseName', 'staticSiteLocation', 'extraOrigins') {
    if ("$($Config.$name)" -match '^\s*<.*>\s*$') {
      throw "설정 '$name' 이 아직 자리표시($($Config.$name))예요. tools/deploy/deploy.local.json 에서 실제 값으로 바꾸세요(구독을 따로 안 정하려면 `"`" 로 비우세요). 자세한 목록: docs/configuration.md"
    }
  }
  if (-not "$($Config.resourceGroup)".Trim()) {
    throw "리소스 그룹 이름이 필요해요. tools/deploy/deploy.local.json 의 resourceGroup 에 넣거나 환경 변수 HOL_RESOURCE_GROUP 으로 주세요 (예: rg-hands-on-lab, 없으면 provision.ps1 이 만들어요). 자세한 목록: docs/configuration.md"
  }
}

# 로그인(Entra External ID) 설정: tools/deploy/entra.config.json (공개 식별자만, 커밋됨) → deploy.local.json 의 entra 항목 → HOL_ENTRA_ENABLED=false 순으로 덮어써요.
# 계산된 값(issuer·jwks·scope·authority)도 함께 돌려줘요. enabled 가 아니면 $null.
function Get-EntraConfig {
  $cfg = [ordered]@{ enabled = $false; tenantId = ''; authorityHost = ''; spaClientId = ''; apiClientId = ''; requiredScope = 'access_as_user' }
  $files = @((Join-Path $PSScriptRoot 'entra.config.json'))
  $local = if ($env:HOL_DEPLOY_CONFIG) { $env:HOL_DEPLOY_CONFIG } else { Join-Path $PSScriptRoot 'deploy.local.json' }
  foreach ($file in $files) {
    if (-not (Test-Path $file)) { continue }
    $json = Get-Content $file -Raw | ConvertFrom-Json
    foreach ($property in $json.PSObject.Properties) { if ($cfg.Contains($property.Name)) { $cfg[$property.Name] = $property.Value } }
  }
  if (Test-Path $local) {
    $json = Get-Content $local -Raw | ConvertFrom-Json
    if ($json.PSObject.Properties.Name -contains 'entra' -and $json.entra) {
      foreach ($property in $json.entra.PSObject.Properties) { if ($cfg.Contains($property.Name)) { $cfg[$property.Name] = $property.Value } }
    }
  }
  if ($env:HOL_ENTRA_ENABLED) { $cfg['enabled'] = ($env:HOL_ENTRA_ENABLED -eq 'true') }
  if (-not $cfg['enabled']) { return $null }
  $guid = '^[0-9a-fA-F]{8}-([0-9a-fA-F]{4}-){3}[0-9a-fA-F]{12}$'
  foreach ($name in 'tenantId', 'spaClientId', 'apiClientId') { if ("$($cfg[$name])" -notmatch $guid) { throw "entra.$name 은 GUID 여야 해요 (tools/deploy/entra.config.json)." } }
  if ("$($cfg['authorityHost'])" -notmatch '^[a-z0-9-]+\.ciamlogin\.com$') { throw 'entra.authorityHost 는 <서브도메인>.ciamlogin.com 형식이어야 해요.' }
  # 키트에 들어 있는 자리표시 값(0000… / your-subdomain)으로는 배포하지 않아요: 로그인이 전부 실패하는 배포가 "성공"하는 걸 막아요.
  foreach ($name in 'tenantId', 'spaClientId', 'apiClientId') {
    if ("$($cfg[$name])" -match '^0{8}-0{4}-0{4}-0{4}-0{12}$') { throw "entra.$name 이 아직 자리표시(0000…)예요. tools/deploy/entra.config.json 에 새 외부 테넌트의 실제 값을 넣으세요(로그인 없이 배포하려면 enabled 를 false 로 두거나 HOL_ENTRA_ENABLED=false). 자세한 목록: docs/configuration.md" }
  }
  if ("$($cfg['authorityHost'])" -match '^your-subdomain\.') { throw 'entra.authorityHost 가 아직 자리표시(your-subdomain)예요. tools/deploy/entra.config.json 에 <새 서브도메인>.ciamlogin.com 을 넣으세요. 자세한 목록: docs/configuration.md' }
  $tid = "$($cfg['tenantId'])".ToLower()
  $cfg['issuer'] = "https://$tid.ciamlogin.com/$tid/v2.0"
  $cfg['jwksUri'] = "https://$tid.ciamlogin.com/$tid/discovery/v2.0/keys"
  $cfg['authority'] = "https://$($cfg['authorityHost'])/"
  $cfg['scope'] = "api://$($cfg['apiClientId'])/$($cfg['requiredScope'])"
  return [pscustomobject]$cfg
}

# az 호출: 실패하면 예외, 성공하면 stdout 문자열. 인자에 비밀 값을 넣지 마세요(프로세스 목록에 보여요).
function Invoke-Az {
  $lines = & az @args --only-show-errors 2>&1
  $code = $LASTEXITCODE
  $text = (@($lines) | ForEach-Object { "$_" }) -join "`n"
  if ($code -ne 0) { throw ("az " + (($args | Select-Object -First 3) -join ' ') + " … 실패 (종료 코드 $code)`n$text") }
  return $text.Trim()
}

# az 호출 (실패해도 예외 없이 $null): 존재 여부 확인용
function Try-Az {
  $lines = & az @args --only-show-errors 2>$null
  if ($LASTEXITCODE -ne 0) { return $null }
  return ((@($lines) | ForEach-Object { "$_" }) -join "`n").Trim()
}

function Connect-Azure($Config) {
  Assert-DeployConfig $Config
  $account = Try-Az account show --query '{id:id,name:name}' -o json
  if (-not $account) { throw 'Azure 에 로그인되어 있지 않아요. 먼저 실행하세요:  az login --use-device-code' }
  if ($Config.subscription) { Invoke-Az account set --subscription $Config.subscription | Out-Null }
  $current = Invoke-Az account show --query '{id:id,name:name}' -o json | ConvertFrom-Json
  Write-Ok "구독: $($current.name)"
  return $current
}

function Get-InfraOutputs($Config, [switch]$Optional) {
  $json = Try-Az deployment group show -g $Config.resourceGroup -n main --query properties.outputs -o json
  if (-not $json) {
    if ($Optional) { return $null }
    throw "리소스 그룹 '$($Config.resourceGroup)' 에서 인프라 배포('main')를 찾지 못했어요. 먼저 tools/deploy/provision.ps1 을 실행하세요."
  }
  $outputs = $json | ConvertFrom-Json
  $result = @{}
  foreach ($property in $outputs.PSObject.Properties) { $result[$property.Name] = $property.Value.value }
  return $result
}

function New-RandomBytes([int]$Count) {
  $bytes = New-Object byte[] $Count
  $generator = [System.Security.Cryptography.RandomNumberGenerator]::Create()
  try { $generator.GetBytes($bytes) } finally { $generator.Dispose() }
  return , $bytes
}

# 강사 키: 헷갈리는 글자(0/O/1/I)를 뺀 32자 알파벳 × 20자 = 100비트, 5자씩 하이픈으로 구분
function New-AdminKey {
  $alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  $text = -join ((New-RandomBytes 20) | ForEach-Object { $alphabet[$_ % 32] })
  return ($text -split '(.{5})' | Where-Object { $_ }) -join '-'
}

function New-TokenSecret { return [Convert]::ToBase64String((New-RandomBytes 48)) }

function Get-AppSetting($Config, [string]$App, [string]$Name) {
  $json = Try-Az functionapp config appsettings list -g $Config.resourceGroup -n $App -o json
  if (-not $json) { return $null }
  $found = $json | ConvertFrom-Json | Where-Object { $_.name -eq $Name } | Select-Object -First 1
  if (-not $found -or -not $found.value) { return $null }
  if ($found.value.StartsWith('@Microsoft.KeyVault')) { return $null } # 예전(Key Vault 참조) 구성의 값은 읽을 수 없어요
  return [string]$found.value
}

# 앱 설정 값을 임시 JSON 파일(사용자 전용 임시 폴더, 즉시 삭제)로 넘겨요. 명령줄 인자에 값이 남지 않게 하려는 거예요.
function Set-AppSettings($Config, [string]$App, [hashtable]$Settings) {
  $file = Join-Path ([IO.Path]::GetTempPath()) ([IO.Path]::GetRandomFileName() + '.json')
  try {
    $items = foreach ($name in $Settings.Keys) { [ordered]@{ name = $name; value = $Settings[$name]; slotSetting = $false } }
    [IO.File]::WriteAllText($file, (ConvertTo-Json -InputObject @($items)), (New-Object Text.UTF8Encoding($false)))
    Invoke-Az functionapp config appsettings set -g $Config.resourceGroup -n $App --settings "@$file" -o none | Out-Null
  } finally { Remove-Item -Force -ErrorAction SilentlyContinue $file }
}

function Wait-Http([string]$Url, [int]$TimeoutSec = 240, [int[]]$OkStatus = @(200)) {
  $deadline = (Get-Date).AddSeconds($TimeoutSec)
  $last = ''
  while ((Get-Date) -lt $deadline) {
    try {
      $response = Invoke-WebRequest -Uri $Url -TimeoutSec 30 -SkipHttpErrorCheck
      if ($OkStatus -contains [int]$response.StatusCode) { return $response }
      $last = "HTTP $($response.StatusCode)"
    } catch { $last = $_.Exception.Message }
    Start-Sleep -Seconds 8
  }
  throw "$Url 이 ${TimeoutSec}초 안에 준비되지 않았어요 (마지막: $last)"
}
