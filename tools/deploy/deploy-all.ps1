#Requires -Version 7
<#
.SYNOPSIS
  처음부터 끝까지 한 번에: 인프라(provision) → API 배포 → 사이트 배포. 모두 여러 번 실행해도 안전해요.
.EXAMPLE
  pwsh tools/deploy/deploy-all.ps1            # 전체
  pwsh tools/deploy/deploy-all.ps1 -SkipProvision   # 인프라는 이미 있고 코드만 배포
#>
[CmdletBinding()]
param([switch]$SkipProvision, [switch]$SkipApi, [switch]$SkipSite, [switch]$SkipTests, [ValidateSet('on', 'off')][string]$ClassMode = 'off')

if (-not $SkipProvision) { & (Join-Path $PSScriptRoot 'provision.ps1') }
if (-not $SkipApi) { & (Join-Path $PSScriptRoot 'deploy-api.ps1') -SkipTests:$SkipTests }
if (-not $SkipSite) { & (Join-Path $PSScriptRoot 'deploy-site.ps1') -ClassMode $ClassMode }
