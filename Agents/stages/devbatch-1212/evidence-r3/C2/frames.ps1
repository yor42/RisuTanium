param([string]$Tag)
Set-Location $PSScriptRoot
./g2.ps1 forward --remove tcp:6270 | Out-Null
./g2.ps1 shell am force-stop io.github.yor42.risutanium | Out-Null
Start-Sleep 4
./g2.ps1 net-status
$t0=[DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
./g2.ps1 shell am start -n io.github.yor42.risutanium/.MainActivity | Out-Null
$p=''
for($i=0;$i -lt 80;$i++){ $p=((./g2.ps1 shell pidof io.github.yor42.risutanium)|Out-String).Trim(); if($p -match '^\d+$'){break}; Start-Sleep -Milliseconds 100 }
"pid=$p hostSinceAm=$([DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()-$t0)"
./g2.ps1 forward tcp:6270 localabstract:webview_devtools_remote_$p | Out-Null
"forward done hostSinceAm=$([DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()-$t0)"
node frames.mjs $Tag $t0
