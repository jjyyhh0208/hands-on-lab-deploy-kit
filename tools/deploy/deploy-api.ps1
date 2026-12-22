#Requires -Version 7
<#
.SYNOPSIS
  API(Azure Functions)를 빌드해서 Function App 에 배포하고 /api/health 로 확인해요. 여러 번 실행해도 안전해요.
.DESCRIPTION
  api/ 를 건드리지 않고 임시 폴더(.tmp/api-package)에서 운영 의존성만 설치해 zip 으로 만든 뒤 배포해요.
  labs/index.json 은 api 빌드(npm run build)가 번들에 복사해요 → 랩을 추가/수정했으면 npm run build-manifest 후 이 스크립트를 다시 실행하세요.
.PARAMETER SkipTests
  기본은 typecheck + 테스트(npm test)를 먼저 돌려요. 급할 때만 건너뛰세요.
#>
[CmdletBinding()]
param([switch]$SkipTests)

. (Join-Path $PSScriptRoot 'lib.ps1')
$cfg = Get-DeployConfig
$null = Connect-Azure $cfg
$out = Get-InfraOutputs $cfg
$app = $out.functionAppName
$api = Join-Path $script:RepoRoot 'api'

Write-Step 'API 의존성 설치 + 빌드'
Push-Location $api
try {
  # 의존성은 package-lock.json 이 바뀌었거나 node_modules 가 없을 때만 다시 설치해요 (OneDrive 안에서는 npm ci 가 느려요).
  $marker = Join-Path $api 'node_modules' '.package-lock.json'
  if (-not (Test-Path $marker) -or (Get-Item (Join-Path $api 'package-lock.json')).LastWriteTime -gt (Get-Item $marker).LastWriteTime) {
    npm ci --no-audit --no-fund
    if ($LASTEXITCODE -ne 0) { throw 'npm ci 실패' }
  }
  if (-not $SkipTests) {
    npm run typecheck
    if ($LASTEXITCODE -ne 0) { throw 'typecheck 실패' }
    npm test
    if ($LASTEXITCODE -ne 0) { throw 'API 테스트 실패' }
  }
  npm run build
  if ($LASTEXITCODE -ne 0) { throw 'API 빌드 실패' }
} finally { Pop-Location }

Write-Step '배포 패키지 만들기 (운영 의존성만)'
# 저장소가 OneDrive 안에 있으면 node_modules 수천 개를 동기화하느라 느려서, 패키지는 OS 임시 폴더에서 만들어요.
$work = Join-Path ([IO.Path]::GetTempPath()) 'hands-on-lab-deploy'
$stage = Join-Path $work 'api-package'
$zip = Join-Path $work 'api-package.zip'
Remove-Item -Recurse -Force -ErrorAction SilentlyContinue $stage, $zip
New-Item -ItemType Directory -Force $stage | Out-Null
foreach ($item in 'dist', 'data') { Copy-Item (Join-Path $api $item) (Join-Path $stage $item) -Recurse }
foreach ($item in 'host.json', 'package.json', 'package-lock.json') { Copy-Item (Join-Path $api $item) $stage }
Push-Location $stage
try {
  npm ci --omit=dev --ignore-scripts --no-audit --no-fund
  if ($LASTEXITCODE -ne 0) { throw '운영 의존성 설치 실패' }
} finally { Pop-Location }

Add-Type -AssemblyName System.IO.Compression.FileSystem
# 런타임에 필요 없는 파일(소스맵·타입 선언·TS 소스·문서)은 빼서 파일 수와 업로드 시간을 줄여요.
$skip = '\.(js|mjs|cjs)\.map$|\.map$|\.d\.[cm]?ts$|\.[cm]?ts$|\.md$'
$archive = [System.IO.Compression.ZipFile]::Open($zip, 'Create')
try {
  $root = (Resolve-Path $stage).Path.TrimEnd('\', '/')
  Get-ChildItem $root -Recurse -File -Force | Where-Object { $_.Name -notmatch $skip } | ForEach-Object {
    $entry = $_.FullName.Substring($root.Length + 1).Replace('\', '/')
    [void][System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($archive, $_.FullName, $entry, 'Optimal')
  }
} finally { $archive.Dispose() }
Write-Ok ("패키지 {0:N1} MB" -f ((Get-Item $zip).Length / 1MB))

Write-Step "Function App '$app' 에 배포 중…"
Invoke-Az functionapp deployment source config-zip -g $cfg.resourceGroup -n $app --src $zip -o none | Out-Null

Write-Step '/api/health 확인'
$health = Wait-Http "$($out.apiBaseUrl)/api/health" 300
Write-Ok "배포 완료 → $($out.apiBaseUrl)   $($health.Content)"
