# 핸즈온 랩 미리보기용 아주 작은 웹 서버 (설치 필요 없음, 이 PC 안에서만 열려요).
# 더블클릭 대신 serve.bat 을 실행하세요. 끝내려면 이 창을 닫거나 Ctrl+C.
param(
  [int]$Port = 8765,
  [switch]$NoOpen
)

[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$ErrorActionPreference = 'Stop'
$root = [System.IO.Path]::GetFullPath($PSScriptRoot)

$mime = @{
  '.html' = 'text/html; charset=utf-8'
  '.css'  = 'text/css; charset=utf-8'
  '.js'   = 'text/javascript; charset=utf-8'
  '.mjs'  = 'text/javascript; charset=utf-8'
  '.json' = 'application/json; charset=utf-8'
  '.png'  = 'image/png'
  '.jpg'  = 'image/jpeg'
  '.jpeg' = 'image/jpeg'
  '.webp' = 'image/webp'
  '.svg'  = 'image/svg+xml'
  '.ico'  = 'image/x-icon'
  '.txt'  = 'text/plain; charset=utf-8'
}

$listener = $null
for ($candidate = $Port; $candidate -lt $Port + 20; $candidate++) {
  $try = New-Object System.Net.HttpListener
  $try.Prefixes.Add("http://localhost:$candidate/")
  try {
    $try.Start()
    $listener = $try
    $Port = $candidate
    break
  } catch {
    $try.Close()
  }
}
if (-not $listener) {
  Write-Host "사용할 수 있는 포트를 찾지 못했어요 ($Port~$($Port + 19)). 다른 프로그램을 닫고 다시 실행해 주세요."
  exit 1
}

$url = "http://localhost:$Port/"
Write-Host ''
Write-Host '  핸즈온 랩 미리보기가 켜졌어요.'
Write-Host "  주소: $url"
Write-Host '  강사 키: demo   (이 브라우저 안에서만 동작하는 미리보기예요)'
Write-Host '  끝내려면 이 창을 닫으세요.'
Write-Host ''
if (-not $NoOpen) { Start-Process $url }

try {
  while ($listener.IsListening) {
    $context = $listener.GetContext()
    $response = $context.Response
    try {
      $relative = [System.Uri]::UnescapeDataString($context.Request.Url.AbsolutePath).TrimStart('/')
      $file = [System.IO.Path]::GetFullPath((Join-Path $root $relative))
      if ((Test-Path -LiteralPath $file -PathType Container)) { $file = Join-Path $file 'index.html' }
      $inside = $file.StartsWith($root, [System.StringComparison]::OrdinalIgnoreCase)
      $hidden = $file.Substring($root.Length) -match '(^|[\\/])\.[^\\/]+|\.(ps1|bat)$'
      if ($inside -and -not $hidden -and (Test-Path -LiteralPath $file -PathType Leaf)) {
        $extension = [System.IO.Path]::GetExtension($file).ToLowerInvariant()
        $type = $mime[$extension]
        if (-not $type) { $type = 'application/octet-stream' }
        $bytes = [System.IO.File]::ReadAllBytes($file)
        $response.StatusCode = 200
        $response.ContentType = $type
        $response.Headers.Add('Cache-Control', 'no-store')
        $response.ContentLength64 = $bytes.Length
        $response.OutputStream.Write($bytes, 0, $bytes.Length)
      } else {
        $bytes = [System.Text.Encoding]::UTF8.GetBytes('Not found')
        $response.StatusCode = 404
        $response.ContentType = 'text/plain; charset=utf-8'
        $response.ContentLength64 = $bytes.Length
        $response.OutputStream.Write($bytes, 0, $bytes.Length)
      }
    } catch {
      # 브라우저가 연결을 먼저 끊은 경우 등은 무시해요.
    } finally {
      $response.Close()
    }
  }
} finally {
  $listener.Stop()
  $listener.Close()
}
