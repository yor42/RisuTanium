[CmdletBinding(PositionalBinding=$false)]param([string]$Out, [Parameter(ValueFromRemainingArguments = $true)][string[]]$Rest)
$run = $PSScriptRoot
$cfg = Get-Content "$run\cfg.json" -Raw | ConvertFrom-Json
$adbg = 'C:\Projects\RisuAI\Agents\Tools\device-guard\adbg.mjs'
if ($Rest[0] -eq 'net-status') { node $adbg net-status --serial $cfg.serial --log "$run\adb-commands.log"; exit $LASTEXITCODE }
$a = @($adbg, '--serial', $cfg.serial, '--log', "$run\adb-commands.log", '--own-ports', ($cfg.ports -join ','), '--own-package', 'io.github.yor42.risutanium')
if ($Out) { $a += @('--out', $Out) }
$a += '--'
$a += $Rest
node @a
exit $LASTEXITCODE
