param([string]$name)
$r='C:\Users\yor42\AppData\Local\Temp\devbatch-1212\runs\A2'
& node C:\Projects\RisuAI\Agents\Tools\device-guard\adbg.mjs --serial 29f3cde9193f7ece --log $r\adb-commands.log --own-ports 6271,6272 --own-package io.github.yor42.risutanium --out $r\$name.png -- exec-out screencap -p
exit $LASTEXITCODE
