# Capture a top-level Windows app window to a PNG (Windows counterpart of REA's Linux desktop capture).
# Usage: powershell -NoProfile -File rea\win-shot.ps1 -ProcessName Rive -Out rea\captures\desktop\shot.png [-Mode print|screen]
# Modes:
#   print  (default) PrintWindow(..., PW_RENDERFULLCONTENT) — captures the window's own surface even when it is
#          occluded or not focused. Works for most Win32/Flutter/Chromium windows.
#   screen CopyFromScreen of the window rect after raising it with HWND_TOPMOST — use when print comes back blank.
# Prints window title, rect, sampled distinct colours (blank detector) and the output path.
param(
  [string]$ProcessName = 'Rive',
  [string]$TitleMatch = '',
  [Parameter(Mandatory = $true)][string]$Out,
  [ValidateSet('print', 'screen')][string]$Mode = 'print'
)
Add-Type -AssemblyName System.Drawing
Add-Type @"
using System;
using System.Runtime.InteropServices;
public static class Win32Shot {
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int L, T, R, B; }
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] public static extern bool PrintWindow(IntPtr h, IntPtr hdc, uint flags);
  [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int cx, int cy, uint flags);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int cmd);
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr h, System.Text.StringBuilder sb, int max);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
}
"@
[Win32Shot]::SetProcessDPIAware() | Out-Null
$procs = Get-Process -Name $ProcessName -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 }
if ($TitleMatch) { $procs = $procs | Where-Object { $_.MainWindowTitle -match $TitleMatch } }
$p = $procs | Select-Object -First 1
if (-not $p) { Write-Output "no visible window for process '$ProcessName'"; exit 2 }
$h = $p.MainWindowHandle
# A minimized window reports rect (-32000,-32000) and PrintWindow yields a 199x34 stub; restore it first.
if ([Win32Shot]::IsIconic($h)) { [Win32Shot]::ShowWindow($h, 9) | Out-Null; Start-Sleep -Milliseconds 900 }
$r = New-Object Win32Shot+RECT
[Win32Shot]::GetWindowRect($h, [ref]$r) | Out-Null
$w = $r.R - $r.L; $hgt = $r.B - $r.T
if ($w -le 0 -or $hgt -le 0) { Write-Output "window has empty bounds ($w x $hgt)"; exit 3 }
$bmp = New-Object System.Drawing.Bitmap($w, $hgt)
$g = [System.Drawing.Graphics]::FromImage($bmp)
if ($Mode -eq 'print') {
  $hdc = $g.GetHdc()
  # PW_RENDERFULLCONTENT = 2 (needed for DirectComposition / Flutter / Chromium surfaces)
  $ok = [Win32Shot]::PrintWindow($h, $hdc, 2)
  $g.ReleaseHdc($hdc)
  if (-not $ok) { Write-Output "PrintWindow returned false; retrying without full-content flag"; $hdc = $g.GetHdc(); [Win32Shot]::PrintWindow($h, $hdc, 0) | Out-Null; $g.ReleaseHdc($hdc) }
} else {
  # HWND_TOPMOST = -1, SWP_NOSIZE|SWP_NOMOVE|SWP_SHOWWINDOW = 0x0053
  [Win32Shot]::ShowWindow($h, 9) | Out-Null
  [Win32Shot]::SetWindowPos($h, [IntPtr](-1), 0, 0, 0, 0, 0x0053) | Out-Null
  Start-Sleep -Milliseconds 700
  [Win32Shot]::GetWindowRect($h, [ref]$r) | Out-Null
  $g.CopyFromScreen($r.L, $r.T, 0, 0, (New-Object System.Drawing.Size($w, $hgt)))
  [Win32Shot]::SetWindowPos($h, [IntPtr](-2), 0, 0, 0, 0, 0x0053) | Out-Null
}
$g.Dispose()
$dir = Split-Path -Parent $Out
if ($dir -and -not (Test-Path $dir)) { New-Item -ItemType Directory -Force -Path $dir | Out-Null }
$bmp.Save($Out, [System.Drawing.Imaging.ImageFormat]::Png)
$set = New-Object 'System.Collections.Generic.HashSet[int]'
for ($y = 4; $y -lt $hgt; $y += [Math]::Max(1, [int]($hgt / 16))) { for ($x = 4; $x -lt $w; $x += [Math]::Max(1, [int]($w / 16))) { [void]$set.Add($bmp.GetPixel($x, $y).ToArgb()) } }
$bmp.Dispose()
$sb = New-Object System.Text.StringBuilder 256
[Win32Shot]::GetWindowText($h, $sb, 256) | Out-Null
Write-Output "mode=$Mode window '$($sb.ToString())' rect=($($r.L),$($r.T)) ${w}x${hgt} distinct_sample_colours=$($set.Count) -> $Out"
if ($set.Count -le 2) { Write-Output 'WARNING: capture looks blank'; exit 4 }
