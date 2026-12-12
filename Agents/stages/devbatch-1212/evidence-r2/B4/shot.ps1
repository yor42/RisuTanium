param([string]$Name)
$Serial = '2ac80128013f7ece'
$Port = 6314
$Run = 'C:\Users\yor42\AppData\Local\Temp\devbatch-1212\runs\B4'
node C:\Projects\RisuAI\Agents\Tools\device-guard\adbg.mjs --serial $Serial --log "$Run\adb-commands.log" --own-ports $Port --own-package io.github.yor42.risutanium --out "$Run\$Name.png" -- exec-out screencap -p
"exit=$LASTEXITCODE"
