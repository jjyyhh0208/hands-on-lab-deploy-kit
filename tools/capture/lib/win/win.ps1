# Windows 전용 보조 스크립트 (Windows PowerShell 5.1 에서 실행)
# 실제 OS 대화상자(파일/폴더 선택)는 웹 페이지 안에 없으므로, 화면 영역 캡처 + UI Automation 으로 다룹니다.
# 사용: powershell.exe -NoProfile -File win.ps1 <command> <base64(utf8 json args)>
# 출력: 마지막 줄에 JSON 한 개 (UTF-8). 좌표는 모두 물리 픽셀.
param(
  [Parameter(Mandatory = $true, Position = 0)][string]$Command,
  [Parameter(Position = 1)][string]$ArgsB64 = ''
)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

Add-Type -AssemblyName System.Drawing
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes

Add-Type -ReferencedAssemblies System.Drawing -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;

public static class Native {
  public delegate bool EnumProc(IntPtr hwnd, IntPtr lParam);
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc cb, IntPtr lParam);
  [DllImport("user32.dll")] public static extern bool EnumChildWindows(IntPtr parent, EnumProc cb, IntPtr lParam);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hwnd, out uint pid);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr hwnd, StringBuilder sb, int max);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetClassName(IntPtr hwnd, StringBuilder sb, int max);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hwnd);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr hwnd);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hwnd, out RECT r);
  [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr hwnd, IntPtr after, int x, int y, int cx, int cy, uint flags);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hwnd, int cmd);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hwnd);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern bool AttachThreadInput(uint a, uint b, bool attach);
  [DllImport("kernel32.dll")] public static extern uint GetCurrentThreadId();
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] public static extern void mouse_event(uint flags, uint dx, uint dy, uint data, UIntPtr extra);
  [DllImport("user32.dll")] public static extern int GetSystemMetrics(int i);
  [DllImport("user32.dll")] public static extern IntPtr GetWindow(IntPtr hwnd, uint cmd);
  [DllImport("user32.dll")] public static extern IntPtr GetDlgItem(IntPtr dlg, int id);
  [DllImport("user32.dll")] public static extern int GetDlgCtrlID(IntPtr hwnd);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern IntPtr SendMessage(IntPtr hwnd, uint msg, IntPtr wParam, string lParam);
  [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr hwnd, uint msg, IntPtr wParam, IntPtr lParam);

  [DllImport("user32.dll")] public static extern IntPtr GetDC(IntPtr hwnd);
  [DllImport("user32.dll")] public static extern int ReleaseDC(IntPtr hwnd, IntPtr dc);
  [DllImport("gdi32.dll")] public static extern bool BitBlt(IntPtr dest, int dx, int dy, int w, int h, IntPtr src, int sx, int sy, uint rop);

  // 레이어드 창(그림자 등)까지 포함해 화면 영역을 PNG 로 저장. 마우스 커서는 포함되지 않아요.
  public static void Capture(int x, int y, int w, int h, string path) {
    IntPtr screen = GetDC(IntPtr.Zero);
    try {
      using (var bmp = new System.Drawing.Bitmap(w, h, System.Drawing.Imaging.PixelFormat.Format24bppRgb)) {
        using (var g = System.Drawing.Graphics.FromImage(bmp)) {
          IntPtr hdc = g.GetHdc();
          BitBlt(hdc, 0, 0, w, h, screen, x, y, 0x00CC0020 | 0x40000000);
          g.ReleaseHdc(hdc);
        }
        bmp.Save(path, System.Drawing.Imaging.ImageFormat.Png);
      }
    } finally { ReleaseDC(IntPtr.Zero, screen); }
  }

  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left, Top, Right, Bottom; }

  [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr hwnd, int attr, out RECT rect, int size);

  // 그림자·보이지 않는 크기 조절 테두리를 뺀, 눈에 보이는 창 영역 (DWMWA_EXTENDED_FRAME_BOUNDS = 9)
  public static int[] FrameBounds(IntPtr h) {
    RECT r;
    if (DwmGetWindowAttribute(h, 9, out r, Marshal.SizeOf(typeof(RECT))) != 0) GetWindowRect(h, out r);
    return new int[] { r.Left, r.Top, r.Right - r.Left, r.Bottom - r.Top };
  }

  public class Win { public long Hwnd; public long Owner; public uint Pid; public string Title; public string Class; public int Id; public int X, Y, W, H; public bool Visible; }

  static Win Describe(IntPtr h) {
    var t = new StringBuilder(512); var c = new StringBuilder(256);
    GetWindowText(h, t, t.Capacity); GetClassName(h, c, c.Capacity);
    uint pid; GetWindowThreadProcessId(h, out pid);
    RECT r; GetWindowRect(h, out r);
    return new Win { Hwnd = h.ToInt64(), Owner = GetWindow(h, 4).ToInt64(), Pid = pid, Title = t.ToString(), Class = c.ToString(), Id = GetDlgCtrlID(h), X = r.Left, Y = r.Top, W = r.Right - r.Left, H = r.Bottom - r.Top, Visible = IsWindowVisible(h) };
  }

  public static List<Win> TopLevel() {
    var list = new List<Win>();
    EnumWindows((h, l) => { list.Add(Describe(h)); return true; }, IntPtr.Zero);
    return list;
  }

  public static List<Win> Children(IntPtr parent) {
    var list = new List<Win>();
    EnumChildWindows(parent, (h, l) => { list.Add(Describe(h)); return true; }, IntPtr.Zero);
    return list;
  }

  public static void Front(IntPtr h) {
    if (IsIconic(h)) ShowWindow(h, 9);
    IntPtr fg = GetForegroundWindow(); uint pid;
    uint fgThread = GetWindowThreadProcessId(fg, out pid);
    uint me = GetCurrentThreadId();
    AttachThreadInput(me, fgThread, true);
    SetForegroundWindow(h);
    AttachThreadInput(me, fgThread, false);
  }
}
'@
[void][Native]::SetProcessDPIAware()

$A = [System.Windows.Automation.AutomationElement]
$TS = [System.Windows.Automation.TreeScope]
$CT = [System.Windows.Automation.ControlType]

$argsObj = $null
if ($ArgsB64) { $argsObj = [System.Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($ArgsB64)) | ConvertFrom-Json }

function Out-Json($o) { [Console]::Out.WriteLine((ConvertTo-Json -InputObject $o -Depth 8 -Compress)) }
function Rect($el) {
  $r = $el.Current.BoundingRectangle
  if ($r.IsEmpty) { return $null }
  return @{ x = [int][math]::Round($r.X); y = [int][math]::Round($r.Y); w = [int][math]::Round($r.Width); h = [int][math]::Round($r.Height) }
}
function WinObj($w) { return @{ hwnd = $w.Hwnd; owner = $w.Owner; pid = $w.Pid; title = $w.Title; cls = $w.Class; id = $w.Id; x = $w.X; y = $w.Y; w = $w.W; h = $w.H; visible = $w.Visible } }

function Get-Dialog($a) {
  # 공용 대화상자(#32770). Edge 의 파일 대화상자는 별도 유틸리티 프로세스가 띄우지만 소유 창(owner)은 Edge 창이에요.
  $cands = [Native]::TopLevel() | Where-Object { $_.Visible -and $_.Class -eq '#32770' -and $_.W -gt 200 -and $_.H -gt 150 }
  if ($a -and $a.owner) { $own = $cands | Where-Object { $_.Owner -eq [long]$a.owner }; if ($own) { return $own | Select-Object -First 1 } }
  return $cands | Select-Object -First 1
}

function Get-Ctl($dlg, [int]$id) { return [Native]::GetDlgItem([IntPtr]$dlg.Hwnd, $id) }
function Get-NameEdit($dlg) {
  return [Native]::Children([IntPtr]$dlg.Hwnd) | Where-Object { $_.Class -eq 'Edit' } | Select-Object -First 1
}

function Get-Tree($root) {
  $all = $root.FindAll($TS::Descendants, [System.Windows.Automation.Condition]::TrueCondition)
  $rows = @()
  foreach ($e in $all) {
    try {
      $rows += [pscustomobject]@{
        el = $e; name = $e.Current.Name; type = $e.Current.ControlType.ProgrammaticName -replace '^ControlType\.', ''
        id = $e.Current.AutomationId; cls = $e.Current.ClassName; rect = (Rect $e)
      }
    } catch {}
  }
  return $rows
}

switch ($Command) {
  'screen' {
    Out-Json @{ w = [Native]::GetSystemMetrics(0); h = [Native]::GetSystemMetrics(1) }
  }
  'windows' {
    $ws = [Native]::TopLevel() | Where-Object { $_.Visible -and $_.W -gt 50 -and ((-not $argsObj.pid) -or $_.Pid -eq $argsObj.pid) -and ((-not $argsObj.cls) -or $_.Class -eq $argsObj.cls) }
    Out-Json @($ws | ForEach-Object { WinObj $_ })
  }
  'render-rect' {
    # 브라우저 콘텐츠(웹 페이지) 영역의 화면 좌표. Chromium 은 Chrome_RenderWidgetHostHWND 자식 창을 가져요.
    $top = [Native]::TopLevel() | Where-Object { $_.Visible -and $_.Pid -eq $argsObj.pid -and $_.Class -eq 'Chrome_WidgetWin_1' } | Sort-Object { $_.W * $_.H } -Descending | Select-Object -First 1
    if (-not $top) { Out-Json @{ error = 'no-window' }; break }
    $iconic = [Native]::IsIconic([IntPtr]$top.Hwnd)
    $kids = [Native]::Children([IntPtr]$top.Hwnd) | Where-Object { $_.Class -eq 'Chrome_RenderWidgetHostHWND' -and $_.Visible }
    if ($argsObj.w) { $exact = $kids | Where-Object { $_.W -eq [int]$argsObj.w -and $_.H -eq [int]$argsObj.h }; if ($exact) { $kids = $exact } }
    $kid = $kids | Sort-Object { $_.W * $_.H } -Descending | Select-Object -First 1
    Out-Json @{ top = (WinObj $top); iconic = $iconic; render = $(if ($kid) { WinObj $kid } else { $null }); all = @($kids | ForEach-Object { WinObj $_ }) }
  }
  'foreground' {
    $h = [Native]::GetForegroundWindow()
    $t = New-Object System.Text.StringBuilder 256; [void][Native]::GetWindowText($h, $t, 256)
    $c = New-Object System.Text.StringBuilder 128; [void][Native]::GetClassName($h, $c, 128)
    Out-Json @{ hwnd = $h.ToInt64(); title = $t.ToString(); cls = $c.ToString() }
  }
  'front' {
    [Native]::Front([IntPtr]$argsObj.hwnd)
    if ($argsObj.topmost -ne $null) {
      $after = if ($argsObj.topmost) { [IntPtr](-1) } else { [IntPtr](-2) }
      [void][Native]::SetWindowPos([IntPtr]$argsObj.hwnd, $after, 0, 0, 0, 0, 0x0001 -bor 0x0002 -bor 0x0010)
    }
    Out-Json @{ ok = $true }
  }
  'move' {
    # 창을 (x,y)로 옮김 (크기 유지 또는 w,h 지정). 항상 TOPMOST.
    $r = New-Object Native+RECT; [void][Native]::GetWindowRect([IntPtr]$argsObj.hwnd, [ref]$r)
    $w = if ($argsObj.w) { [int]$argsObj.w } else { $r.Right - $r.Left }
    $h = if ($argsObj.h) { [int]$argsObj.h } else { $r.Bottom - $r.Top }
    [void][Native]::SetWindowPos([IntPtr]$argsObj.hwnd, [IntPtr](-1), [int]$argsObj.x, [int]$argsObj.y, $w, $h, 0x0040)
    Start-Sleep -Milliseconds 250
    [void][Native]::GetWindowRect([IntPtr]$argsObj.hwnd, [ref]$r)
    Out-Json @{ x = $r.Left; y = $r.Top; w = $r.Right - $r.Left; h = $r.Bottom - $r.Top }
  }
  'capture' {
    # 화면의 (x,y,w,h) 물리 픽셀 영역을 PNG 로 저장
    [Native]::Capture([int]$argsObj.x, [int]$argsObj.y, [int]$argsObj.w, [int]$argsObj.h, [string]$argsObj.out)
    Out-Json @{ ok = $true; out = $argsObj.out }
  }
  'mouse' {
    # 실제 마우스 이동/클릭 (물리 픽셀)
    [void][Native]::SetCursorPos([int]$argsObj.x, [int]$argsObj.y)
    Start-Sleep -Milliseconds 60
    if ($argsObj.click) {
      [Native]::mouse_event(0x0002, 0, 0, 0, [UIntPtr]::Zero); Start-Sleep -Milliseconds 40
      [Native]::mouse_event(0x0004, 0, 0, 0, [UIntPtr]::Zero)
    }
    Out-Json @{ ok = $true }
  }
  'keys' {
    [System.Windows.Forms.SendKeys]::SendWait([string]$argsObj.keys)
    Out-Json @{ ok = $true }
  }
  'dialog-find' {
    $d = Get-Dialog $argsObj
    if ($d) { Out-Json (WinObj $d) } else { Out-Json $null }
  }
  'dialog-dump' {
    $d = Get-Dialog $argsObj
    if (-not $d) { Out-Json @{ error = 'no-dialog' }; break }
    $rows = Get-Tree ($A::FromHandle([IntPtr]$d.Hwnd)) | ForEach-Object { @{ name = $_.name; type = $_.type; id = $_.id; cls = $_.cls; rect = $_.rect } }
    Out-Json @{ dialog = (WinObj $d); elements = $rows }
  }
  'dialog-info' {
    # 대화상자의 항목(행), 확인/취소 버튼, 파일 이름 칸, 주소/탐색 창/검색 영역을 한 번에 반환 (마스킹·핫스팟 좌표용)
    $d = Get-Dialog $argsObj
    if (-not $d) { Out-Json @{ error = 'no-dialog' }; break }
    $rows = Get-Tree ($A::FromHandle([IntPtr]$d.Hwnd))
    $itemsView = $rows | Where-Object { $_.type -eq 'List' -and $_.cls -eq 'UIItemsView' } | Select-Object -First 1
    $items = @()
    if ($itemsView) {
      $kids = $itemsView.el.FindAll($TS::Children, [System.Windows.Automation.Condition]::TrueCondition)
      foreach ($k in $kids) {
        if ($k.Current.ControlType.ProgrammaticName -ne 'ControlType.ListItem') { continue }
        $rc = Rect $k
        if ($rc) { $items += @{ name = $k.Current.Name; rect = $rc } }
      }
    }
    $pick = { param($id) $rows | Where-Object { $_.id -eq $id -and $_.cls -eq 'Button' -and $_.rect } | Select-Object -First 1 }
    $ok = & $pick '1'
    $cancel = & $pick '2'
    $edit = $rows | Where-Object { $_.id -eq '1148' -and $_.cls -eq 'ComboBoxEx32' -and $_.rect } | Select-Object -First 1
    $nav = $rows | Where-Object { $_.type -eq 'TreeItem' -and $_.rect } | ForEach-Object { @{ name = $_.name; rect = $_.rect } }
    $address = $rows | Where-Object { $_.cls -eq 'Address Band Root' -and $_.rect } | ForEach-Object { @{ name = $_.name; rect = $_.rect } }
    $crumb = $rows | Where-Object { $_.cls -eq 'Breadcrumb Parent' -and $_.rect } | Select-Object -First 1
    $navPane = $rows | Where-Object { $_.cls -eq 'SysTreeView32' -and $_.rect } | Select-Object -First 1
    $search = $rows | Where-Object { $_.cls -eq 'UniversalSearchBand' -and $_.rect } | ForEach-Object { @{ name = $_.name; rect = $_.rect } }
    $itemsRect = $(if ($itemsView) { $itemsView.rect } else { $null })
    $fb = [Native]::FrameBounds([IntPtr]$d.Hwnd)
    Out-Json @{
      dialog = (WinObj $d); frame = @{ x = $fb[0]; y = $fb[1]; w = $fb[2]; h = $fb[3] }; itemsRect = $itemsRect; items = @($items)
      ok = $(if ($ok) { @{ name = $ok.name; rect = $ok.rect } } else { $null })
      cancel = $(if ($cancel) { @{ name = $cancel.name; rect = $cancel.rect } } else { $null })
      edit = $(if ($edit) { @{ rect = $edit.rect } } else { $null })
      nav = @($nav); navPane = $(if ($navPane) { $navPane.rect } else { $null }); address = @($address); crumb = $(if ($crumb) { $crumb.rect } else { $null }); search = @($search)
    }
  }
  'dialog-select' {
    # 이름이 같은 항목을 실제 마우스로 한 번 눌러 선택 (UIA 로 좌표를 찾음)
    $d = Get-Dialog $argsObj
    if (-not $d) { Out-Json @{ error = 'no-dialog' }; break }
    $rows = Get-Tree ($A::FromHandle([IntPtr]$d.Hwnd))
    $it = $rows | Where-Object { $_.type -eq 'ListItem' -and $_.name -eq [string]$argsObj.name -and $_.rect } | Select-Object -First 1
    if (-not $it) { Out-Json @{ error = 'item-not-found' }; break }
    $cx = $it.rect.x + [int]($it.rect.w / 2); $cy = $it.rect.y + [int]([math]::Min($it.rect.h, 40) / 2)
    [Native]::Front([IntPtr]$d.Hwnd)
    [void][Native]::SetCursorPos($cx, $cy); Start-Sleep -Milliseconds 80
    [Native]::mouse_event(0x0002, 0, 0, 0, [UIntPtr]::Zero); Start-Sleep -Milliseconds 40
    [Native]::mouse_event(0x0004, 0, 0, 0, [UIntPtr]::Zero)
    Start-Sleep -Milliseconds 400
    # 클릭이 먹지 않았으면(포커스가 주소창에 있던 경우 등) UIA 선택으로 보강
    $selected = $false
    try { $selected = $it.el.GetCurrentPattern([System.Windows.Automation.SelectionItemPattern]::Pattern).Current.IsSelected } catch {}
    if (-not $selected) {
      try { $it.el.GetCurrentPattern([System.Windows.Automation.SelectionItemPattern]::Pattern).Select(); $selected = $true } catch {}
    }
    Out-Json @{ ok = $true; x = $cx; y = $cy; selected = $selected }
  }
  'dialog-set-path' {
    # 파일 이름(폴더) 칸에 경로를 넣고 확인. 폴더 경로면 그 폴더로 이동, 파일 경로면 선택 완료. (Win32 메시지 — 실제 입력 칸에 글자가 들어가요)
    $d = Get-Dialog $argsObj
    if (-not $d) { Out-Json @{ error = 'no-dialog' }; break }
    $edit = Get-NameEdit $d
    if (-not $edit) { Out-Json @{ error = 'edit-not-found' }; break }
    [Native]::Front([IntPtr]$d.Hwnd)
    [void][Native]::SendMessage([IntPtr]$edit.Hwnd, 0x000C, [IntPtr]::Zero, [string]$argsObj.path)
    Start-Sleep -Milliseconds 150
    if (-not $argsObj.noconfirm) { [void][Native]::PostMessage((Get-Ctl $d 1), 0x00F5, [IntPtr]::Zero, [IntPtr]::Zero) }
    Out-Json @{ ok = $true; confirmed = (-not $argsObj.noconfirm) }
  }
  'dialog-goto' {
    # 폴더 선택 대화상자에서는 "폴더 이름" 칸에 경로를 넣고 확인하면 그 폴더가 '선택 완료' 돼 버려요.
    # 그래서 실제 마우스로 이동해요: 현재 주소(주소 표시줄 이름)에서 목표 경로까지 "위로" 단추와 목록 항목 더블클릭만 써요.
    # (키보드를 쓰는 방법은 다른 창이 포커스를 가져가면 엉뚱한 창에 입력될 수 있어서, 마우스로 안 되는 경우에만 마지막 수단으로 써요.)
    $d = Get-Dialog $argsObj
    if (-not $d) { Out-Json @{ error = 'no-dialog' }; break }
    [Native]::Front([IntPtr]$d.Hwnd)
    Start-Sleep -Milliseconds 300
    $target = ([string]$argsObj.path).TrimEnd('\')
    $viaMouse = $false
    try {
      for ($guard = 0; $guard -lt 14; $guard++) {
        $rows = Get-Tree ($A::FromHandle([IntPtr]$d.Hwnd))
        $addr = $rows | Where-Object { $_.cls -eq 'ToolbarWindow32' -and $_.id -eq '1001' -and $_.name -like '주소:*' } | Select-Object -First 1
        if (-not $addr) { break }
        $cur = ($addr.name -replace '^주소:\s*', '').TrimEnd('\')
        if ($cur -ieq $target) { $viaMouse = $true; break }
        if ($target.StartsWith($cur + '\', [StringComparison]::OrdinalIgnoreCase)) {
          $seg = $target.Substring($cur.Length + 1).Split('\')[0]
          $it = $rows | Where-Object { $_.type -eq 'ListItem' -and $_.name -eq $seg -and $_.rect } | Select-Object -First 1
          if (-not $it) { break }
          $cx = $it.rect.x + [int]($it.rect.w / 2); $cy = $it.rect.y + [int]([math]::Min($it.rect.h, 40) / 2)
          [void][Native]::SetCursorPos($cx, $cy); Start-Sleep -Milliseconds 80
          foreach ($n in 1..2) { [Native]::mouse_event(0x0002, 0, 0, 0, [UIntPtr]::Zero); Start-Sleep -Milliseconds 40; [Native]::mouse_event(0x0004, 0, 0, 0, [UIntPtr]::Zero); Start-Sleep -Milliseconds 70 }
        } else {
          $up = $rows | Where-Object { $_.cls -eq 'UpBand' -and $_.rect } | Select-Object -First 1
          if (-not $up) { break }
          $cx = $up.rect.x + [int]($up.rect.w / 2); $cy = $up.rect.y + [int]($up.rect.h / 2)
          [void][Native]::SetCursorPos($cx, $cy); Start-Sleep -Milliseconds 80
          [Native]::mouse_event(0x0002, 0, 0, 0, [UIntPtr]::Zero); Start-Sleep -Milliseconds 40
          [Native]::mouse_event(0x0004, 0, 0, 0, [UIntPtr]::Zero)
        }
        Start-Sleep -Milliseconds 900
      }
    } catch {}
    if (-not $viaMouse) {
      # 마지막 수단: 주소창(Alt+D)에 붙여 넣고 Enter. (클립보드는 끝나고 복원)
      $saved = $null
      try { if ([System.Windows.Forms.Clipboard]::ContainsText()) { $saved = [System.Windows.Forms.Clipboard]::GetText() } } catch {}
      [System.Windows.Forms.Clipboard]::SetText([string]$argsObj.path)
      [System.Windows.Forms.SendKeys]::SendWait('%d')
      Start-Sleep -Milliseconds 300
      [System.Windows.Forms.SendKeys]::SendWait('^a')
      [System.Windows.Forms.SendKeys]::SendWait('^v')
      Start-Sleep -Milliseconds 300
      [System.Windows.Forms.SendKeys]::SendWait('{ENTER}')
      Start-Sleep -Milliseconds 400
      try { if ($saved -ne $null) { [System.Windows.Forms.Clipboard]::SetText($saved) } else { [System.Windows.Forms.Clipboard]::Clear() } } catch {}
    }
    Out-Json @{ ok = $true; mouse = $viaMouse }
  }
  'find-buttons' {
    # 창(hwnd) 안에서 이름이 같은 UIA 단추의 화면 좌표. Edge 가 직접 그리는 말풍선("이 사이트에 N개 파일을 업로드하시겠습니까?" 등)은 웹 페이지가 아니라서 이렇게 찾아요.
    $root = $A::FromHandle([IntPtr]$argsObj.hwnd)
    $cond = New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::NameProperty, [string]$argsObj.name)
    $found = $root.FindAll($TS::Descendants, $cond)
    $out = @()
    foreach ($e in $found) {
      try {
        if ($e.Current.ControlType.ProgrammaticName -eq 'ControlType.Button') {
          $r = Rect $e
          if ($r) { $out += @{ name = $e.Current.Name; rect = $r } }
        }
      } catch {}
    }
    Out-Json @($out)
  }
  'dialog-confirm' {
    $d = Get-Dialog $argsObj
    if (-not $d) { Out-Json @{ error = 'no-dialog' }; break }
    [void][Native]::PostMessage((Get-Ctl $d 1), 0x00F5, [IntPtr]::Zero, [IntPtr]::Zero)
    Out-Json @{ ok = $true }
  }
  'dialog-cancel' {
    $d = Get-Dialog $argsObj
    if (-not $d) { Out-Json @{ ok = $true; none = $true }; break }
    [void][Native]::PostMessage((Get-Ctl $d 2), 0x00F5, [IntPtr]::Zero, [IntPtr]::Zero)
    Out-Json @{ ok = $true }
  }
  default { throw "unknown command: $Command" }
}
