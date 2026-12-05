# Opens the Hub dashboard in its own window (Edge app mode), with the current one-time key.
# The key changes every time the dashboard starts, so this reads it from ops\data\dashboard.url each time.
# Used by the "Hub dashboard" shortcut (Start menu, desktop, taskbar). Made by ops\dashboard\make-shortcut.ps1.
$root = Resolve-Path (Join-Path $PSScriptRoot '..\..')
$file = Join-Path $root 'ops\data\dashboard.url'
$listening = Get-NetTCPConnection -LocalPort 4180 -State Listen -ErrorAction SilentlyContinue
if (-not $listening) {
  # not running under the supervisor: start it on its own (it opens the browser itself)
  Start-Process -FilePath 'node' -ArgumentList 'ops\dashboard\server.js' -WorkingDirectory $root -WindowStyle Hidden
  exit
}
$url = (Select-String -Path $file -Pattern '^URL=(.+)$').Matches[0].Groups[1].Value
$edge = @("${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe", "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe") | Where-Object { Test-Path $_ } | Select-Object -First 1
if ($edge) { Start-Process -FilePath $edge -ArgumentList "--app=$url" } else { Start-Process $url }
