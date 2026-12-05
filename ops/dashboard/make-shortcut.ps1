# Makes the "Hub dashboard" shortcut in the Start menu and on the desktop (run once):
#   powershell -ExecutionPolicy Bypass -File ops\dashboard\make-shortcut.ps1
# Windows doesn't let programs pin to the taskbar: right-click the shortcut, Show more options, Pin to taskbar.
$here = $PSScriptRoot
$shell = New-Object -ComObject WScript.Shell
$places = @([Environment]::GetFolderPath('Programs'), [Environment]::GetFolderPath('Desktop'))
foreach ($dir in $places) {
  $lnk = $shell.CreateShortcut((Join-Path $dir 'Hub dashboard.lnk'))
  $lnk.TargetPath = "$env:SystemRoot\System32\WindowsPowerShell\v1.0\powershell.exe"
  $lnk.Arguments = "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$here\open-dashboard.ps1`""
  $lnk.WorkingDirectory = $here
  $lnk.IconLocation = "$here\hub.ico,0"
  $lnk.Description = 'Engineering Hub dashboard: bots, Crux, class rep, analytics, add files'
  $lnk.WindowStyle = 7
  $lnk.Save()
  Write-Output "Made $dir\Hub dashboard.lnk"
}
