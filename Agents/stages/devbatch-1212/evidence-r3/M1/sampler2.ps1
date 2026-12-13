param([string]$Tag)
$run='C:\Users\yor42\AppData\Local\Temp\devbatch-1212\runs\M1'
while(-not (Test-Path "$run\mem-$Tag.stop")){
  $t=(Get-Date).ToString('HH:mm:ss.fff')
  $o=(& "$run\g.ps1" shell dumpsys meminfo --package io.github.yor42.risutanium | Out-String)
  $parts=[regex]::Matches($o,'MEMINFO in pid (\d+) \[([^\]\r\n]*)[\s\S]*?\n\s+TOTAL\s+(\d+)')
  $s=($parts | % { ($_.Groups[2].Value -replace '^.*(sandboxed_process\d*).*$','$1') + ':' + $_.Groups[1].Value + '=' + $_.Groups[3].Value }) -join ' '
  Add-Content "$run\mem2-$Tag.log" "$t $s"
  Start-Sleep 4
}
