# Dot-sourced by the 1709 S1 row drivers (copied from #1696). Requires $script:Run (absolute run folder). Phone 1 (SM-N960N) only, own port 6271.
# Every adb call goes through the guard (A) and is also logged with its exit code to $Run\guard-calls.log.
$script:Serial = '29f3cde9193f7ece'
$script:Port = 6271
$script:Pkg = 'io.github.yor42.risutanium'
$script:Guard = 'C:\Projects\RisuAI\Agents\Tools\device-guard\adbg.mjs'
$script:CdpTool = 'C:\Projects\RisuAI\Agents\Tools\device\cdp.mjs'
$script:Ctl = 'C:\Projects\RisuAI\.claude\scripts\workflow-control.mjs'
$script:Pss = 'C:\Projects\RisuAI\.claude\worktrees\1709\Agents\Tools\device\pss-sampler.ps1'
$script:Scripts = 'C:\Users\yor42\AppData\Local\Temp\risu-b715\r1709\device\scripts'
$script:LeaseReq = 'r1709-n9d'
$script:LeaseTok = 'none'
$script:LastCode = 0
$script:RenewJob = $null
$script:ExpectCache = @{}
$BytesPerMiB = 1048576
New-Item -ItemType Directory -Force "$script:Run\gen" | Out-Null

function Log([string]$text) { $line = "$([DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds())`t$text"; Add-Content -LiteralPath "$script:Run\run.log" -Value $line; $line }

# One guard call; the exit code is in $script:LastCode and in guard-calls.log.
function A {
  $text = ($args | ForEach-Object { "$_" }) -join ' '
  $ms = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
  $o = node $script:Guard --serial $script:Serial --log "$script:Run\adb-commands.log" --own-ports "$script:Port" --own-package $script:Pkg -- @args
  $script:LastCode = $LASTEXITCODE
  Add-Content -LiteralPath "$script:Run\guard-calls.log" -Value "$ms`t$($script:LastCode)`t$text"
  $o
}
function Shot($name) {
  $ms = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
  node $script:Guard --serial $script:Serial --log "$script:Run\adb-commands.log" --own-ports "$script:Port" --own-package $script:Pkg --out "$script:Run\$name.png" -- exec-out screencap -p
  $script:LastCode = $LASTEXITCODE
  Add-Content -LiteralPath "$script:Run\guard-calls.log" -Value "$ms`t$($script:LastCode)`texec-out screencap -p --out $name.png"
  "shot $name exit $($script:LastCode)"
}
# Wi-Fi must read off; anything else stops the run.
function Net {
  $ms = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
  $o = (node $script:Guard net-status --serial $script:Serial --log "$script:Run\adb-commands.log" | Out-String).Trim()
  $script:LastCode = $LASTEXITCODE
  Add-Content -LiteralPath "$script:Run\guard-calls.log" -Value "$ms`t$($script:LastCode)`tnet-status"
  Log "net exit $($script:LastCode) $o" | Out-Null
  "net exit $($script:LastCode) $o"
  if ($o -notmatch 'wifi_enabled=off') { throw "Wi-Fi is not off ($o): stop the run" }
}
function Renew { 'renew skipped (no lease token by design)' }
# Background renewer: one lease-renew every 120 s while a long CDP evaluation blocks the foreground (the 4-minute rule).
function Start-Renewer { return }
function Start-Renewer-Orig {
  $stop = "$script:Run\renewer.stop"; Remove-Item -LiteralPath $stop -ErrorAction SilentlyContinue
  $script:RenewJob = Start-Job -ArgumentList $script:Ctl, $script:LeaseReq, $script:LeaseTok, $stop -ScriptBlock {
    param($ctl, $req, $tok, $stopFile)
    while (-not (Test-Path -LiteralPath $stopFile)) {
      node $ctl lease-renew --request $req --token $tok 2>&1 | Out-Null
      for ($i = 0; $i -lt 12 -and -not (Test-Path -LiteralPath $stopFile); $i++) { Start-Sleep 10 }
    }
  }
}
function Stop-Renewer { return }
function Stop-Renewer-Orig {
  New-Item -ItemType File -Force "$script:Run\renewer.stop" | Out-Null
  if ($script:RenewJob) { Wait-Job $script:RenewJob -Timeout 30 | Out-Null; Remove-Job $script:RenewJob -Force -ErrorAction SilentlyContinue; $script:RenewJob = $null }
}
function Cdp([int]$timeout, [string]$file) { node $script:CdpTool $script:Port --timeout $timeout -f $file; $script:LastCode = $LASTEXITCODE }
function Battery { $t = (A shell dumpsys battery | Out-String); $m = [regex]::Match($t, 'temperature:\s*(\d+)'); if ($m.Success) { [int]$m.Groups[1].Value } else { -1 } }
# Thermal gate 34.0 C (tenths 340); more than 10 minutes of cooling ends the lease with partial data.
function ThermalGate($label) {
  Renew | Out-Null
  $t = Battery; "thermal $label battery_tenths=$t"
  $n = 0
  while ($t -gt 340 -and $n -lt 20) {
    A shell input keyevent KEYCODE_SLEEP | Out-Null; Start-Sleep 30; $n++; Renew | Out-Null; $t = Battery; "thermal $label cooling step $n battery_tenths=$t"
  }
  if ($n -gt 0) { A shell input keyevent KEYCODE_WAKEUP | Out-Null; Start-Sleep 10 }
  if ($t -gt 340) { throw "thermal wait over 10 minutes at $t tenths: end the lease with the partial data" }
  A shell dumpsys thermalservice | Select-Object -First 25 | Set-Content -Encoding utf8 "$script:Run\thermal-$label.txt"
  "thermal $label final battery_tenths=$(Battery) cool_steps=$n"
}
# Start of every row: renew, thermal gate, KEYCODE_WAKEUP, Wi-Fi check.
function RowStart($label) {
  Renew | Out-Null
  ThermalGate $label
  A shell input keyevent KEYCODE_WAKEUP | Out-Null; Start-Sleep 1
  Net
}
function PidOf { (A shell pidof $script:Pkg | Out-String).Trim() }
function ForceStop { A shell am force-stop $script:Pkg | Out-Null; "force-stop exit $($script:LastCode)" }
function Launch($sec) {
  Net
  A shell input keyevent KEYCODE_WAKEUP | Out-Null; Start-Sleep 2
  A shell am start -n "$script:Pkg/.MainActivity"; "start exit $($script:LastCode)"
  Start-Sleep $sec
  $p = PidOf
  for ($i = 0; $i -lt 6 -and -not $p; $i++) { Start-Sleep 5; $p = PidOf }
  "pid=$p"
  A forward --remove "tcp:$script:Port" | Out-Null
  A forward "tcp:$script:Port" "localabstract:webview_devtools_remote_$p"; "fwd exit $($script:LastCode)"
}
# Launches the app when no process is running; otherwise points the devtools forward at the running pid
# (a page left running by an earlier run has no forward, and WaitReady would time out).
function EnsureApp { $p = PidOf; if (-not $p) { Launch 30 | Out-Host } else { A forward "tcp:$script:Port" "localabstract:webview_devtools_remote_$p" | Out-Host; "fwd exit $($script:LastCode)" | Out-Host } }
# Polls a boolean page expression file until it prints true.
function WaitReady([string]$file, [int]$sec) {
  $end = [DateTime]::UtcNow.AddSeconds($sec)
  while ([DateTime]::UtcNow -lt $end) {
    $r = (node $script:CdpTool $script:Port --timeout 8000 -f $file 2>$null | Out-String).Trim()
    if ($r -eq 'true') { return $true }
    Start-Sleep 4
  }
  return $false
}
# Builds one CDP expression from a body and a CFG object (CFG goes through a file so no shell quoting is involved).
function Gen([string]$body, [string]$name, $cfg) {
  $cf = "$script:Run\gen\$name.cfg.json"; $out = "$script:Run\gen\$name.js"
  ($cfg | ConvertTo-Json -Depth 10 -Compress) | Set-Content -Encoding utf8 $cf
  node "$script:Scripts\mk.mjs" "$script:Scripts\$body" $out "@$cf"
  if ($LASTEXITCODE -ne 0) { throw "mk.mjs failed for $body" }
  $out
}
# SHA-256 (hex) of the first $bytes bytes of the synthetic stream of $seed, computed on the host.
function Expect([int]$seed, [long]$bytes) {
  $k = "$seed/$bytes"
  if (-not $script:ExpectCache.ContainsKey($k)) { $script:ExpectCache[$k] = (node "$script:Scripts\expect.mjs" $seed $bytes | Out-String).Trim() }
  $script:ExpectCache[$k]
}
# Starts the PSS sampler (app + sandbox, 500 ms) as a hidden process; returns the stop-file path.
function Start-Pss([string]$name) {
  $log = "$script:Run\pss-$name.tsv"; $stop = "$log.stop"
  Remove-Item -LiteralPath $stop -ErrorAction SilentlyContinue
  $line = "-NoProfile -File $script:Pss -Serial $script:Serial -LogPath $log -GuardLog $script:Run\pss-$name-guard.log -SleepMs 500 -MaxSeconds 1500 -StopFile $stop"
  $proc = Start-Process pwsh -ArgumentList $line -PassThru -WindowStyle Hidden
  Add-Content "$script:Run\pids.txt" "$($proc.Id) pss-$name"
  Start-Sleep 5
  $stop
}
function Stop-Pss([string]$stop) { New-Item -ItemType File -Force $stop | Out-Null; Start-Sleep 5 }
# Drives one CDP evaluation with marks and host actions (see cdp-drive.mjs). $on is a string[] of "<mark>=<action>".
function Drive([string]$file, [string]$out, [int]$timeout, [string[]]$on) {
  $args2 = @($script:Port, '--timeout', $timeout, '-f', $file, '--out', $out, '--guard', $script:Guard, '--serial', $script:Serial,
    '--log', "$script:Run\adb-commands.log", '--pkg', $script:Pkg, '--calls', "$script:Run\guard-calls.log")
  foreach ($o in $on) { $args2 += @('--on', $o) }
  node "$script:Scripts\cdp-drive.mjs" @args2
  $script:LastCode = $LASTEXITCODE
  "drive exit $($script:LastCode)"
}
function ReadJson([string]$path) { Get-Content -LiteralPath $path -Raw | ConvertFrom-Json }
