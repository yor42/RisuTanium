param([string]$Tag,[int]$Gap=3)
$run='C:\Users\yor42\AppData\Local\Temp\devbatch-1212\runs\M1'
$i=10
while(-not (Test-Path "$run\shots-$Tag.stop")){
  $n='{0:D3}' -f $i; $t=(Get-Date).ToString('yyyy-MM-ddTHH:mm:ss.fff')
  & "$run\g.ps1" -Out "$run\shots-$Tag-$n.png" -- exec-out screencap "-p" | Out-Null
  Add-Content "$run\shots-$Tag.log" "$n $t"
  $i++; Start-Sleep $Gap
}
