$R='C:\Users\yor42\AppData\Local\Temp\devbatch-1212\runs\A5'; $a="$R\tools\a.ps1"
& $a forward --remove tcp:6272 | Out-Null
& $a shell am force-stop io.github.yor42.risutanium
Start-Sleep 2
& "$R\tools\net.ps1"
& $a shell am start -n io.github.yor42.risutanium/.MainActivity
$p=''
for($i=0;$i -lt 20 -and -not $p;$i++){ Start-Sleep 1; $p=(& $a shell pidof io.github.yor42.risutanium) }
$p=$p.Trim(); "pid $p"
& $a forward --no-rebind tcp:6272 localabstract:webview_devtools_remote_$p
Start-Sleep 3
