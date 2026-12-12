param([string]$name)
$R='C:\Users\yor42\AppData\Local\Temp\devbatch-1212\runs\B3'; $a="$R\tools\a.ps1"
& $a shell input keyevent KEYCODE_HOME; Start-Sleep 2
& $a shell input swipe 540 1500 540 500 300; Start-Sleep 2
& $a shell input swipe 900 1000 150 1000 250; Start-Sleep 1
& $a shell input swipe 900 1000 150 1000 250; Start-Sleep 1
& $R\tools\shot.ps1 "$name-drawer"
& $a shell input swipe 340 635 340 635 1200; Start-Sleep 1
& $R\tools\shot.ps1 "$name-menu"
& $a shell input tap 250 350; Start-Sleep 2
& $R\tools\shot.ps1 $name
