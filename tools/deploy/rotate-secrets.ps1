#Requires -Version 7
<#
.SYNOPSIS
  강사 키 / TOKEN_SECRET 을 새 값으로 바꿔요 (Function App 앱 설정 갱신 → 앱이 자동 재시작).
.DESCRIPTION
  -Admin : 강사 키 교체. 기존 관리자 세션은 무효가 되고 수강생 토큰은 유지돼요.
  -Token : TOKEN_SECRET 교체. 모든 토큰(강사+수강생)이 무효가 돼서 수강생이 다시 참여해야 해요 → 수업 중에는 하지 마세요.
  -MinLength <8~64> : 서버가 받아 주는 강사 키 최소 길이(앱 설정 LAB_ADMIN_KEY_MIN_LENGTH)를 함께 바꿔요. 키와 최소 길이를 **한 번의 설정 변경**으로 넣어서
    앱이 "새 키는 짧은데 최소 길이는 12" 같은 어긋난 상태로 재시작하지 않게 해요. 지정하지 않으면 deploy.local.json 의 adminKeyMinLength 를 써요.
  새 강사 키를 직접 정하려면 환경 변수 LAB_ADMIN_KEY 에 넣고 -KeyFromEnv 와 함께 실행하세요(값은 이 스크립트가 화면/파일/로그에 출력하지 않아요).
  -KeyFromEnv 없이 -Admin 만 쓰면 환경 변수가 있으면 그 값을, 없으면 랜덤 생성해요(후자는 show-admin-key.ps1 로 확인).
  값은 임시 파일(즉시 삭제)로 az 에 넘겨서 명령줄/로그에 남지 않아요. provision.ps1 은 다음 배포에서 앱 설정의 현재 값을 그대로 재사용해요.
  ⚠ 최소 길이를 새 API 코드가 지원해야(LAB_ADMIN_KEY_MIN_LENGTH) 짧은 키가 통해요. 옛 코드는 12자 미만 키를 서버 설정 오류(500)로 거부해요 → API 를 먼저 배포하세요.
.EXAMPLE
  $env:LAB_ADMIN_KEY = Read-Host '새 강사 키'      # 직접 입력 (셸 히스토리에 남지 않아요)
  pwsh tools/deploy/rotate-secrets.ps1 -Admin -KeyFromEnv -MinLength 8
#>
[CmdletBinding()]
param([switch]$Admin, [switch]$Token, [ValidateRange(8, 64)][int]$MinLength, [switch]$KeyFromEnv)

. (Join-Path $PSScriptRoot 'lib.ps1')
if (-not $Admin -and -not $Token -and -not $PSBoundParameters.ContainsKey('MinLength')) { throw '-Admin, -Token, -MinLength 중 하나 이상을 지정하세요.' }
if ($KeyFromEnv -and -not $Admin) { throw '-KeyFromEnv 는 -Admin 과 함께 써요.' }
if ($KeyFromEnv -and -not $env:LAB_ADMIN_KEY) { throw '-KeyFromEnv: 환경 변수 LAB_ADMIN_KEY 에 새 강사 키를 먼저 넣으세요 (랜덤 키로 잘못 바뀌는 걸 막으려는 안전장치예요).' }
$cfg = Get-DeployConfig
if ($PSBoundParameters.ContainsKey('MinLength')) { $cfg.adminKeyMinLength = $MinLength }
$null = Connect-Azure $cfg
$out = Get-InfraOutputs $cfg

$settings = @{}
if ($Admin) {
  $value = if ($env:LAB_ADMIN_KEY) { $env:LAB_ADMIN_KEY } else { New-AdminKey }
  if ($value.Length -lt $cfg.adminKeyMinLength) { throw "LAB_ADMIN_KEY 는 $($cfg.adminKeyMinLength)자 이상이어야 해요 (-MinLength 또는 deploy.local.json 의 adminKeyMinLength 로 최소 길이를 정해요)." }
  if ($value.Length -lt 12) { Write-Warn "강사 키가 12자보다 짧아요($($value.Length)자). 무차별 대입에 약해져요 — 로그인 시도 제한(IP 당 1분 5회)에만 기대는 상태예요." }
  $settings['LAB_ADMIN_KEY'] = $value
  $settings['LAB_ADMIN_KEY_MIN_LENGTH'] = "$($cfg.adminKeyMinLength)"
} elseif ($PSBoundParameters.ContainsKey('MinLength')) {
  # 키는 그대로 두고 최소 길이만 바꿀 때: 현재 키가 새 최소 길이를 만족하는지 먼저 확인해요(안 그러면 앱이 500 으로 떠요).
  $current = Get-AppSetting $cfg $out.functionAppName 'LAB_ADMIN_KEY'
  if ($current -and $current.Length -lt $cfg.adminKeyMinLength) { throw "현재 강사 키가 새 최소 길이($($cfg.adminKeyMinLength)자)보다 짧아요. -Admin 으로 키도 함께 바꾸세요." }
  $settings['LAB_ADMIN_KEY_MIN_LENGTH'] = "$($cfg.adminKeyMinLength)"
}
if ($Token) { $settings['TOKEN_SECRET'] = New-TokenSecret }
Set-AppSettings $cfg $out.functionAppName $settings
Write-Ok "교체했어요: $($settings.Keys -join ', ') (앱 설정 변경으로 앱이 자동 재시작돼요)"
if ($Token) { Write-Warn '모든 기존 토큰이 무효가 돼요.' }
if ($Admin) { Write-Warn '기존 강사 로그인 세션은 모두 무효가 됐어요. 새 키로 다시 로그인하세요.' }
Write-Host '새 강사 키 확인: tools/deploy/show-admin-key.ps1 -Clipboard'
