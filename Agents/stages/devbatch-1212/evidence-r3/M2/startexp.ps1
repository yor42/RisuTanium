param([string]$t)
Set-Location $PSScriptRoot
node obs.mjs
$p1=Start-Process node -ArgumentList 'armpoll2.mjs',$t -PassThru -WindowStyle Hidden; $p2=Start-Process pwsh -ArgumentList '-NoProfile','-File','sampler2.ps1',$t -PassThru -WindowStyle Hidden; $p3=Start-Process pwsh -ArgumentList '-NoProfile','-File','shots.ps1',$t,'2' -PassThru -WindowStyle Hidden
"$($p1.Id) poll-$t`n$($p2.Id) sampler-$t`n$($p3.Id) shots-$t" | Add-Content pids.txt
Start-Sleep 3; (Get-Date).ToString('o') | Set-Content "$t-tapstart.txt"; node tapbtn.mjs Start | select -First 1
