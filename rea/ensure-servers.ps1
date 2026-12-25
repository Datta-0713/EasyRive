# Ensure the clone's local servers are listening: 4183 = project root (static), 4182 = built SPA (dist).
# Servers started hidden die between commands in this environment, so call this before render/UI runs.
foreach ($p in 4182,4183) {
  $r = Get-NetTCPConnection -LocalPort $p -State Listen -ErrorAction SilentlyContinue
  if (-not $r) {
    if ($p -eq 4182) { Start-Process node -ArgumentList 'rea/app-serve.mjs','dist',"$p" -WorkingDirectory 'D:\Rive clone' -WindowStyle Hidden }
    else { Start-Process node -ArgumentList 'rea/static-serve.mjs','.',"$p" -WorkingDirectory 'D:\Rive clone' -WindowStyle Hidden }
  }
}
Start-Sleep -Milliseconds 900
foreach ($p in 4182,4183) {
  $r = Get-NetTCPConnection -LocalPort $p -State Listen -ErrorAction SilentlyContinue
  if ($r) { "listening $p" } else { "NOT listening $p" }
}
