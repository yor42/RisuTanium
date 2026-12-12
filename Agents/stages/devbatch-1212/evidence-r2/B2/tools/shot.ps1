param([string]$name)
$r='C:\Users\yor42\AppData\Local\Temp\devbatch-1212\runs\B2'
& node C:\Projects\RisuAI\Agents\Tools\device-guard\adbg.mjs --serial 2ac80128013f7ece --log $r\adb-commands.log --own-ports 6311,6312 --own-package io.github.yor42.risutanium --out $r\$name.png -- exec-out screencap -p
exit $LASTEXITCODE
