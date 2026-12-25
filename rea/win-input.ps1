# Drive a Windows desktop window like a user: click / drag / type / key / scroll.
# Windows counterpart of Ultimate REA's desktop app interaction (Linux/X11 only today).
# Usage:
#   powershell -NoProfile -File rea\win-input.ps1 -Action click -X 1624 -Y 77
# Coordinates are WINDOW-RELATIVE pixels, the same space as rea\win-shot.ps1 captures.
param(
  [string]$ProcessName = 'Rive',
  [string]$TitleMatch = '',
  [Parameter(Mandatory = $true)][ValidateSet('click', 'dblclick', 'rclick', 'move', 'drag', 'key', 'type', 'scroll', 'wheel')][string]$Action,
  [double]$X = 0,
  [double]$Y = 0,
  [double]$ToX = 0,
  [double]$ToY = 0,
  [string]$Text = '',
  [int]$Steps = 12,
  [int]$Delta = 0,
  [int]$DelayMs = 90
)
Add-Type -AssemblyName System.Windows.Forms
Add-Type @"
using System;
using System.Runtime.InteropServices;
public static class Win32Input {
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int L, T, R, B; }
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int cmd);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, IntPtr pid);
  [DllImport("kernel32.dll")] public static extern uint GetCurrentThreadId();
  [DllImport("user32.dll")] public static extern bool AttachThreadInput(uint attach, uint attachTo, bool on);
  [DllImport("user32.dll")] public static extern bool BringWindowToTop(IntPtr h);
  [DllImport("user32.dll")] public static extern IntPtr SetFocus(IntPtr h);
  [DllImport("user32.dll")] public static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);
  [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int cx, int cy, uint flags);
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] public static extern void mouse_event(uint flags, uint dx, uint dy, int data, UIntPtr extra);
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  // Keyboard: Flutter hosts its view in a CHILD window ("FLUTTERVIEW"); SendKeys goes to the focus window of the
  // foreground top-level window and the Rive canvas shortcuts (R, O, V ...) never fire. Posting WM_KEYDOWN/UP +
  // WM_CHAR straight to the Flutter child window's message queue does reach the canvas.
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern IntPtr FindWindowEx(IntPtr parent, IntPtr after, string cls, string title);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetClassName(IntPtr h, System.Text.StringBuilder sb, int max);
  [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr h, uint msg, IntPtr w, IntPtr l);
  [DllImport("user32.dll")] public static extern uint MapVirtualKey(uint code, uint type);
  public static long KeyLParam(int scan, bool up) { long v = 1L | ((long)(scan & 0xFF) << 16); if (up) v |= 0x40000000L | 0x80000000L; return v; }
}
"@
# Find the Flutter view child window (depth-first). Returns IntPtr.Zero when the app has no Flutter child.
function FindFlutterView([IntPtr]$parent) {
  $child = [Win32Input]::FindWindowEx($parent, [IntPtr]::Zero, $null, $null)
  while ($child -ne [IntPtr]::Zero) {
    $sb = New-Object System.Text.StringBuilder 256
    [Win32Input]::GetClassName($child, $sb, 256) | Out-Null
    if ($sb.ToString() -match 'FLUTTER') { return $child }
    $found = FindFlutterView $child
    if ($found -ne [IntPtr]::Zero) { return $found }
    $child = [Win32Input]::FindWindowEx($parent, $child, $null, $null)
  }
  return [IntPtr]::Zero
}
[Win32Input]::SetProcessDPIAware() | Out-Null
$procs = Get-Process -Name $ProcessName -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 }
if ($TitleMatch) { $procs = $procs | Where-Object { $_.MainWindowTitle -match $TitleMatch } }
$p = $procs | Select-Object -First 1
if (-not $p) { Write-Output "no visible window for process '$ProcessName'"; exit 2 }
$h = $p.MainWindowHandle
if ([Win32Input]::IsIconic($h)) { [Win32Input]::ShowWindow($h, 9) | Out-Null; Start-Sleep -Milliseconds 800 }
[Win32Input]::ShowWindow($h, 5) | Out-Null
# Activate the window for REAL: a topmost-but-inactive window receives mouse clicks, but (a) Flutter can swallow
# the first click that activates it and (b) SendKeys (key/type) goes to the ACTIVE window, not the topmost one.
# A background process may call SetForegroundWindow only while it owns the foreground, so temporarily attach to
# the foreground thread's input queue and tap ALT (the classic unlock).
$fg = [Win32Input]::GetForegroundWindow()
$fgThread = [Win32Input]::GetWindowThreadProcessId($fg, [IntPtr]::Zero)
$me = [Win32Input]::GetCurrentThreadId()
[Win32Input]::AttachThreadInput($me, $fgThread, $true) | Out-Null
[Win32Input]::keybd_event(0x12, 0, 0, [UIntPtr]::Zero); [Win32Input]::keybd_event(0x12, 0, 2, [UIntPtr]::Zero)
[Win32Input]::BringWindowToTop($h) | Out-Null
[Win32Input]::SetForegroundWindow($h) | Out-Null
[Win32Input]::SetFocus($h) | Out-Null
[Win32Input]::AttachThreadInput($me, $fgThread, $false) | Out-Null
# SetForegroundWindow can still be refused; synthetic mouse input then goes to whatever is on top at the screen
# point. Raise the window to topmost for the input too, like win-shot.ps1 -Mode screen does.
[Win32Input]::SetWindowPos($h, [IntPtr](-1), 0, 0, 0, 0, 0x0053) | Out-Null
Start-Sleep -Milliseconds 450
$isFg = ([Win32Input]::GetForegroundWindow() -eq $h)
$r = New-Object Win32Input+RECT
[Win32Input]::GetWindowRect($h, [ref]$r) | Out-Null
function AbsX([double]$v) { return [int][Math]::Round($r.L + $v) }
function AbsY([double]$v) { return [int][Math]::Round($r.T + $v) }
function MoveTo([int]$ax, [int]$ay) { [Win32Input]::SetCursorPos($ax, $ay) | Out-Null; Start-Sleep -Milliseconds 25 }
$DOWN = 0x0002; $UP = 0x0004; $RDOWN = 0x0008; $RUP = 0x0010; $WHEEL = 0x0800

switch ($Action) {
  'move' { MoveTo (AbsX $X) (AbsY $Y) }
  'click' {
    MoveTo (AbsX $X) (AbsY $Y); Start-Sleep -Milliseconds $DelayMs
    [Win32Input]::mouse_event($DOWN, 0, 0, 0, [UIntPtr]::Zero); Start-Sleep -Milliseconds 45
    [Win32Input]::mouse_event($UP, 0, 0, 0, [UIntPtr]::Zero); Start-Sleep -Milliseconds $DelayMs
  }
  'dblclick' {
    MoveTo (AbsX $X) (AbsY $Y); Start-Sleep -Milliseconds $DelayMs
    1..2 | ForEach-Object { [Win32Input]::mouse_event($DOWN, 0, 0, 0, [UIntPtr]::Zero); Start-Sleep -Milliseconds 35; [Win32Input]::mouse_event($UP, 0, 0, 0, [UIntPtr]::Zero); Start-Sleep -Milliseconds 70 }
    Start-Sleep -Milliseconds $DelayMs
  }
  'rclick' {
    MoveTo (AbsX $X) (AbsY $Y); Start-Sleep -Milliseconds $DelayMs
    [Win32Input]::mouse_event($RDOWN, 0, 0, 0, [UIntPtr]::Zero); Start-Sleep -Milliseconds 45
    [Win32Input]::mouse_event($RUP, 0, 0, 0, [UIntPtr]::Zero); Start-Sleep -Milliseconds $DelayMs
  }
  'drag' {
    $x0 = AbsX $X; $y0 = AbsY $Y; $x1 = AbsX $ToX; $y1 = AbsY $ToY
    MoveTo $x0 $y0; Start-Sleep -Milliseconds $DelayMs
    [Win32Input]::mouse_event($DOWN, 0, 0, 0, [UIntPtr]::Zero); Start-Sleep -Milliseconds 60
    for ($i = 1; $i -le $Steps; $i += 1) { $t = $i / $Steps; MoveTo ([int]($x0 + ($x1 - $x0) * $t)) ([int]($y0 + ($y1 - $y0) * $t)); Start-Sleep -Milliseconds 18 }
    Start-Sleep -Milliseconds 80
    [Win32Input]::mouse_event($UP, 0, 0, 0, [UIntPtr]::Zero); Start-Sleep -Milliseconds $DelayMs
  }
  'key' {
    $fv = FindFlutterView $h
    $how = 'flutter child'
    if ($fv -eq [IntPtr]::Zero) { $fv = $h; $how = 'top-level window (newer Flutter runners have no child view)' }
    if ($fv -ne [IntPtr]::Zero) {
      foreach ($ch in $Text.ToCharArray()) {
        $vk = [uint32][char]::ToUpper($ch)
        $sc = [int][Win32Input]::MapVirtualKey($vk, 0)
        $down = [IntPtr]([Win32Input]::KeyLParam($sc, $false))
        $up = [IntPtr]([Win32Input]::KeyLParam($sc, $true))
        [Win32Input]::PostMessage($fv, 0x0100, [IntPtr]([int64]$vk), $down) | Out-Null   # WM_KEYDOWN
        Start-Sleep -Milliseconds 40
        [Win32Input]::PostMessage($fv, 0x0102, [IntPtr]([int64][int][char]$ch), $down) | Out-Null   # WM_CHAR
        [Win32Input]::PostMessage($fv, 0x0101, [IntPtr]([int64]$vk), $up) | Out-Null     # WM_KEYUP
        Start-Sleep -Milliseconds 60
      }
      Write-Output "key -> posted to $how 0x$($fv.ToString('X')) text '$Text'"
    }
    Start-Sleep -Milliseconds $DelayMs
  }
  'type' { [System.Windows.Forms.Clipboard]::SetText($Text); [System.Windows.Forms.SendKeys]::SendWait('^v'); Start-Sleep -Milliseconds ([Math]::Max($DelayMs, 150)) }
  'scroll' { MoveTo (AbsX $X) (AbsY $Y); Start-Sleep -Milliseconds 80; [Win32Input]::mouse_event($WHEEL, 0, 0, $Delta, [UIntPtr]::Zero); Start-Sleep -Milliseconds $DelayMs }
  'wheel' { MoveTo (AbsX $X) (AbsY $Y); Start-Sleep -Milliseconds 80; [Win32Input]::mouse_event($WHEEL, 0, 0, $Delta, [UIntPtr]::Zero); Start-Sleep -Milliseconds $DelayMs }
}
# Drop back to the normal z-order after the input (same as win-shot.ps1).
[Win32Input]::SetWindowPos($h, [IntPtr](-2), 0, 0, 0, 0, 0x0053) | Out-Null
Write-Output "$Action at ($X,$Y) screen($(AbsX $X),$(AbsY $Y)) window '$($p.MainWindowTitle)' rect=($($r.L),$($r.T)) foreground=$isFg"
