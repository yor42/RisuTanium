param([int]$DelayMs)
$Run = 'C:\Users\yor42\AppData\Local\Temp\devbatch-1212\runs\B4'
Start-Sleep -Milliseconds $DelayMs
$t = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
$o = node C:\Projects\RisuAI\Agents\Tools\device-guard\adbg.mjs --serial 2ac80128013f7ece --log "$Run\adb-commands.log" --own-ports 6314 --own-package io.github.yor42.risutanium -- shell input keyevent KEYCODE_HOME
Set-Content "$Run\delayhome-out.txt" "hostStart=$t exit=$LASTEXITCODE $o"
