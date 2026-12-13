# force-stop, cold start, re-forward the DevTools port; prints pid. Optional -Extra "args" appended to am start.
param([string[]]$Extra = @())
Set-Location $PSScriptRoot
$cfg = Get-Content "$PSScriptRoot\cfg.json" -Raw | ConvertFrom-Json
$fp = $cfg.ports[0]
./g.ps1 net-status
./g.ps1 forward --remove tcp:$fp | Out-Null
./g.ps1 shell am force-stop io.github.yor42.risutanium | Out-Null
Start-Sleep 3
$st = @('shell','am','start','-n','io.github.yor42.risutanium/.MainActivity') + $Extra
./g.ps1 @st | Out-Null
Start-Sleep 12
$pid_ = ((./g.ps1 shell pidof io.github.yor42.risutanium) | Out-String).Trim()
"pid=$pid_"
./g.ps1 forward tcp:$fp localabstract:webview_devtools_remote_$pid_ | Out-Null
Start-Sleep 2
