# Full regression for the Rive clone: pure scene tests, CLI pixel oracles, and the real-input UI tests.
#   powershell -NoProfile -File rea/run-regression.ps1            # everything
#   powershell -NoProfile -File rea/run-regression.ps1 -Only ui   # pure | oracle | ui
# Each run writes rea/captures/_reg-<name>.log and the summary is also saved to rea/captures/_regression-summary.txt.
param([string]$Only = 'all')
$ErrorActionPreference = 'Continue'
Set-Location (Split-Path -Parent $PSScriptRoot)
$root = (Get-Location).Path
$summary = New-Object System.Collections.Generic.List[string]
$failed = 0

function Run-One([string]$kind, [string]$name, [string]$command, [bool]$needServers) {
  if ($needServers) { powershell -NoProfile -File rea/ensure-servers.ps1 | Out-Null }
  $log = Join-Path $root "rea\captures\_reg-$name.log"
  $sw = [System.Diagnostics.Stopwatch]::StartNew()
  $cmd = "Set-Location '$root'; $command *> '$log'; exit `$LASTEXITCODE"
  $p = Start-Process powershell -ArgumentList '-NoProfile', '-Command', $cmd -WindowStyle Hidden -PassThru -Wait
  $code = $p.ExitCode
  $sw.Stop()
  $text = if (Test-Path $log) { Get-Content $log } else { @() }
  $ok = ($text | Select-String -Pattern '^ok - ').Count
  $failLines = ($text | Select-String -Pattern 'FAIL|not ok|✗' -CaseSensitive | Measure-Object).Count
  $last = ($text | Where-Object { $_.Trim() -ne '' } | Select-Object -Last 1)
  if ($last) { $last = $last.Trim() }
  $status = if ($code -eq 0) { 'PASS' } else { 'FAIL' }
  if ($code -ne 0) { $script:failed += 1 }
  $line = ('{0}  {1,-12} exit={2}  ok={3,-4} failLines={4,-2} {5,5:0.0}s  {6}' -f $status, $name, $code, $ok, $failLines, $sw.Elapsed.TotalSeconds, $last)
  if ($line.Length -gt 200) { $line = $line.Substring(0, 200) }
  $summary.Add($line)
  Write-Output $line
}

$pure = @(
  @('constraints', 'node rea\tests\constraints.test.mjs'),
  @('rig', 'node rea\tests\rig.test.mjs'),
  @('scene-core', 'node rea\tests\scene-core.test.mjs'),
  @('statemachine', 'node rea\tests\statemachine.test.mjs'),
  @('agent', 'node rea\tests\agent.test.mjs'),
  @('oracle-check', 'node rea\tests\oracle-check.mjs')
)
$ui = @(
  @('ui-smoke', 'node rea\v2-tests\ui-smoke.mjs'),
  @('pen-vertex', 'node rea\v2-tests\pen-vertex.mjs'),
  @('statemachine', 'node rea\v2-tests\statemachine.mjs'),
  @('converters', 'node rea\v2-tests\converters.mjs'),
  @('rig', 'node rea\v2-tests\rig.mjs'),
  @('agent', 'node rea\v2-tests\agent.mjs'),
  @('kiko', 'node rea\v2-tests\kiko.mjs'),
  @('bgbind', 'node rea\v2-tests\bgbind.mjs'),
  @('conbinds', 'node rea\v2-tests\conbinds.mjs'),
  @('constraints', 'node rea\v2-tests\constraints.mjs')
)
$oracles = @(
  @('sm-oracle', 'node rea\tools\sm-oracle.mjs --diff'),
  @('constraint-oracle', 'node rea\tools\constraint-oracle.mjs --diff')
)

if ($Only -eq 'all' -or $Only -eq 'pure') { foreach ($t in $pure) { Run-One 'pure' $t[0] $t[1] $false } }
if ($Only -eq 'all' -or $Only -eq 'oracle') { foreach ($t in $oracles) { Run-One 'oracle' $t[0] $t[1] $true } }
if ($Only -eq 'all' -or $Only -eq 'ui') { foreach ($t in $ui) { Run-One 'ui' $t[0] $t[1] $true } }

$summary.Add('')
if ($failed -eq 0) { $summary.Add('ALL PASS') } else { $summary.Add("FAILED: $failed") }
$summary | Set-Content (Join-Path $root 'rea\captures\_regression-summary.txt')
Write-Output ''
$summary | Select-Object -Last 1
exit $failed
