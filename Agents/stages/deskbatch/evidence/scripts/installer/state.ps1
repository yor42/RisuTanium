$o=@{}
$o.installDir = Test-Path "$env:LOCALAPPDATA\RisuTanium"
$o.exe = if(Test-Path "$env:LOCALAPPDATA\RisuTanium\RisuTanium.exe"){ (Get-Item "$env:LOCALAPPDATA\RisuTanium\RisuTanium.exe").Length } else { 0 }
$o.uninstallKey = @(Get-ChildItem 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall' -EA 0 | ? { $_.PSChildName -match 'RisuTanium' -or ($_.GetValue('DisplayName') -eq 'RisuTanium') } | % { "$($_.PSChildName) v=$($_.GetValue('DisplayVersion')) pub=$($_.GetValue('Publisher'))" })
$o.shortcut = Test-Path "$env:APPDATA\Microsoft\Windows\Start Menu\Programs\RisuTanium.lnk"
foreach($e in '.risum','.risup','.charx','.byaf'){ $k="HKCU:\Software\Classes\$e"; $o[$e] = if(Test-Path $k){ "present default=[$((Get-Item $k).GetValue(''))]" } else { 'absent' } }
$o.profileTop = (Get-ChildItem "$env:APPDATA\io.github.yor42.risutanium" -Force | % Name) -join ','
$o | ConvertTo-Json
