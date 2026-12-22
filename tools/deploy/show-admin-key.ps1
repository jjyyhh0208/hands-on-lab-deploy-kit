#Requires -Version 7
<#
.SYNOPSIS
  Function App 앱 설정에 저장된 강사 키(LAB_ADMIN_KEY)를 보여 줘요. 비밀은 파일/로그에 남기지 않아요.
.DESCRIPTION
  비밀은 Key Vault 없이 앱 설정(플랫폼 암호화 저장)에 있어요. 이 값은 Function App 에 대한 읽기 권한(Contributor/Owner 등)이 있는 사람이 볼 수 있어요.
.PARAMETER Clipboard
  화면에 출력하지 않고 클립보드에만 복사해요 (권장).
#>
[CmdletBinding()]
param([switch]$Clipboard)

. (Join-Path $PSScriptRoot 'lib.ps1')
$cfg = Get-DeployConfig
$null = Connect-Azure $cfg
$out = Get-InfraOutputs $cfg
$key = Get-AppSetting $cfg $out.functionAppName 'LAB_ADMIN_KEY'
if (-not $key) { throw "앱 설정 LAB_ADMIN_KEY 를 읽지 못했어요 (Function App '$($out.functionAppName)' 읽기 권한 필요)." }
if ($Clipboard) {
  Set-Clipboard -Value $key
  Write-Ok '강사 키를 클립보드에 복사했어요. 붙여 넣은 뒤 클립보드를 비우세요.'
} else {
  Write-Output $key
}
