# usage: g.ps1 [-Out file.png] args...   renews the lease, then one guarded adb call. Reads cfg.json (serial, ports, request, tokfile).
[CmdletBinding(PositionalBinding=$false)]param([string]$Out, [Parameter(ValueFromRemainingArguments = $true)][string[]]$Rest)
$run = $PSScriptRoot
$cfg = Get-Content "$run\cfg.json" -Raw | ConvertFrom-Json
$tok = (Get-Content $cfg.tokfile -Raw).Trim()
node C:\Projects\RisuAI\.claude\scripts\workflow-control.mjs lease-renew --request $cfg.request --token $tok | Out-Null
if ($LASTEXITCODE -ne 0) { Write-Output 'LEASE-REFUSED'; exit 50 }
$adbg = 'C:\Projects\RisuAI\Agents\Tools\device-guard\adbg.mjs'
if ($Rest[0] -eq 'net-status') { node $adbg net-status --serial $cfg.serial --log "$run\adb-commands.log"; exit $LASTEXITCODE }
$a = @($adbg, '--serial', $cfg.serial, '--log', "$run\adb-commands.log", '--own-ports', ($cfg.ports -join ','), '--own-package', 'io.github.yor42.risutanium')
if ($Out) { $a += @('--out', $Out) }
$a += '--'
$a += $Rest
node @a
exit $LASTEXITCODE
