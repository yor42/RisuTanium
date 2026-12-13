[CmdletBinding(PositionalBinding=$false)]param([string]$Out, [Parameter(ValueFromRemainingArguments = $true)][string[]]$Rest)
$run = 'C:\Users\yor42\AppData\Local\Temp\devbatch-1212\runs\C2'
$S='29f3cde9193f7ece'
$adbg = 'C:\Projects\RisuAI\Agents\Tools\device-guard\adbg.mjs'
if ($Rest[0] -eq 'net-status') { node $adbg net-status --serial $S --log "$run\adb-commands.log"; exit $LASTEXITCODE }
$a = @($adbg, '--serial', $S, '--log', "$run\adb-commands.log", '--own-ports', '6270', '--own-package', 'io.github.yor42.risutanium')
if ($Out) { $a += @('--out', $Out) }
$a += '--'
$a += $Rest
node @a
exit $LASTEXITCODE
