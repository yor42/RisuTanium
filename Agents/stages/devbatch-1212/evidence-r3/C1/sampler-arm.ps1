param([string]$Tag)
$run='C:\Users\yor42\AppData\Local\Temp\devbatch-1212\runs\C1'
while(-not (Test-Path "$run\mem-$Tag.stop")){
  $t=(Get-Date).ToString('HH:mm:ss.fff')
  $l=(& "$run\g.ps1" shell dumpsys meminfo io.github.yor42.risutanium | Select-String -CaseSensitive 'TOTAL' | Select-Object -First 1).Line.Trim()
  Add-Content "$run\mem-$Tag.log" "$t $l"
  Start-Sleep 5
}
