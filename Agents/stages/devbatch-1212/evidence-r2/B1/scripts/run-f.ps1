# #1726 stage F device rows (plan-r2.md "Device rows"): DV-f1 (rs: visible writes; pr: synthetic restore), DV-f2, DV-f3 (diagnostic), DV-f4a/b/c, DV-f5.
# Note 9 (SM-N960*) only; serial and port come from the lease grant. Scratch only; no repository writes. Synthetic data only.
#   RS build (-Kind release -Measure -MeasureFeature):  pwsh -NoProfile -File run-f.ps1 -Run <abs> -Build rs -LeaseReq .. -TokenFile .. -Serial .. -Port .. [-Rows f1,f2,f3,f4a,f4b,f4c,f5] [-LibPath <libalib.so>]
#   PR build (-Kind release):                           pwsh -NoProfile -File run-f.ps1 -Run <abs> -Build pr -LeaseReq .. -TokenFile .. -Serial .. -Port .. -Rows f1 -FixturePath <small synthetic backup .bin> [-LibPath <libalib.so>]
# Rows by build: rs = f1,f2,f3,f4a,f4b,f4c,f5 ; pr = f1 (the restore leg).
# Keys: modeldata/risu-1726-f-<RunTag>-<row>-<suffix>. Files are verified by read_range + sha256 in the page after a force-stop and restart.
# Safety rows (f1, f4a, f4b, f4c, f5) stop the run on a FAIL and keep every artefact. f2 never stops the run. f3 is diagnostic: its only binding part is the data
# check after the restart, and bytes that read back wrong (FAIL) stop the run like any safety row.
# Adb forms sent: all already in common.ps1 (getprop ro.product.model, dumpsys battery, input keyevent KEYCODE_SLEEP/WAKEUP, dumpsys thermalservice, net-status,
#   am start, pidof, forward, am force-stop (ForceStop and cdp-drive.mjs), exec-out screencap -p). Nothing new; see README-f.md.
param(
  [Parameter(Mandatory)][string]$Run, [Parameter(Mandatory)][string]$LeaseReq, [Parameter(Mandatory)][string]$TokenFile,
  [Parameter(Mandatory)][string]$Serial, [Parameter(Mandatory)][int]$Port, [string[]]$Rows = @(), [ValidateSet('rs', 'pr')][string]$Build = 'rs',
  [int]$MaxRowMinutes = 20, [string]$Hits = '', [string]$F1Sizes = '8,16,64', [int]$F3Mib = 64, [int]$F3SleepSec = 20, [int]$F3Reps = 40, [switch]$F3Freeze, [int]$F5Mib = 64,
  [switch]$PreFix, [string]$FixturePath = '', [double]$ChunkMiB = 3, [int]$NavWaitSec = 120, [int]$TriggerWaitSec = 90, [int]$UiWaitSec = 900,
  [string]$LibPath = '', [string]$AbsenceTool = 'C:\Projects\RisuAI\Agents\Tools\device\release-absence.mjs', [string]$RunTag = ''
)
$ErrorActionPreference = 'Continue'
$Rows = @($Rows | ForEach-Object { $_ -split ',' } | ForEach-Object { $_.Trim().ToLower() } | Where-Object { $_ })
if ($Rows.Count -eq 0) { $Rows = if ($Build -eq 'rs') { @('f1', 'f2', 'f3', 'f4a', 'f4b', 'f4c', 'f5') } else { @('f1') } }
New-Item -ItemType Directory -Force $Run | Out-Null
$script:Run = $Run
$argLeaseReq = $LeaseReq; $argSerial = $Serial; $argPort = $Port
. (Join-Path $PSScriptRoot 'common.ps1')
$script:LeaseReq = $argLeaseReq; $script:Serial = $argSerial; $script:Port = $argPort
$script:Scripts = $PSScriptRoot
$LeaseReq = $argLeaseReq; $Serial = $argSerial; $Port = $argPort
$script:LeaseTok = (Get-Content -LiteralPath $TokenFile -Raw).Trim()
if (-not $Run -or -not $LeaseReq -or -not $Serial -or -not $script:LeaseTok) { throw 'empty parameter: stop' }
$AllRows = @('f1', 'f2', 'f3', 'f4a', 'f4b', 'f4c', 'f5')
foreach ($r in $Rows) {
  if ($AllRows -notcontains $r) { throw "unknown row $r" }
  if ($Build -eq 'pr' -and $r -ne 'f1') { throw "row $r needs the RS build (-Build rs)" }
}
if ($Build -eq 'pr' -and $Rows -contains 'f1' -and (-not $FixturePath -or -not (Test-Path -LiteralPath $FixturePath))) { throw 'row f1 on pr: -FixturePath <existing small synthetic backup .bin> is required (in-page File route, MC-10287)' }
if (-not $RunTag) { $RunTag = 'r' + [DateTimeOffset]::UtcNow.ToUnixTimeSeconds().ToString('x') }
$ReadyFile = if ($Build -eq 'rs') { 'ready.js' } else { 'ready-nm.js' }
$VerdictF = "$script:Scripts\verdict-f.mjs"
$VerdictS5 = "$script:Scripts\verdict-s5.mjs"
$hitWant = @{}
foreach ($pair in ($Hits -split ',' | Where-Object { $_ })) { $kv = $pair -split '='; $hitWant[$kv[0].Trim()] = [int]$kv[1] }
$summary = [ordered]@{}
$script:Stop = $false
$f1Seed = 2600100; $f2Seed = 2600200; $f3Seed = 2600300; $f4Seed = 2600400; $f4OldSeed = 2600450; $f5Seed = 2600500
$MiBytes = 1048576

function J([string]$raw) { try { $raw | ConvertFrom-Json } catch { $null } }
function Save($name, $obj) { $obj | ConvertTo-Json -Depth 12 | Set-Content -Encoding utf8 "$Run\$name.json" }
function NowMs { [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() }
function ModelCheck { $m = (A shell getprop ro.product.model | Out-String).Trim(); "model=$m"; if ($m -notmatch '^SM-N960') { throw "model is $m, not a Note 9 (SM-N960*): stop" } }
function FKey([string]$row, [string]$suffix) { "modeldata/risu-1726-f-$RunTag-$row-$suffix" }
function GenF([string]$body, [string]$name, $cfg) {
  $cf = "$script:Run\gen\$name.cfg.json"; $out = "$script:Run\gen\$name.js"
  ($cfg | ConvertTo-Json -Depth 10 -Compress) | Set-Content -Encoding utf8 $cf
  node "$script:Scripts\mk-f.mjs" "$script:Scripts\$body" $out "@$cf"
  if ($LASTEXITCODE -ne 0) { throw "mk-f.mjs failed for $body" }
  $out
}
function RunBodyF([string]$body, [string]$name, $cfg, [int]$timeout) {
  $raw = Cdp $timeout (GenF $body $name $cfg)
  $text = ($raw | Out-String)
  $text | Set-Content -Encoding utf8 "$Run\$name.json"
  J $text
}
# EnsureApp + page ready + probe `on` (a latched or off page is reloaded, up to 3 tries). Returns the on-body result or $null. RS only (needs the bench).
function PageOn {
  for ($t = 1; $t -le 3; $t++) {
    EnsureApp | Out-Host
    if (-not (WaitReady "$script:Scripts\$ReadyFile" 120)) { "page not ready (try $t)"; continue }
    $s = J (Cdp 90000 (GenF 'on-body.js' "on-$t-$([DateTimeOffset]::UtcNow.ToUnixTimeSeconds())" @{ waitMs = 45000 }) | Out-String)
    if ($s -and $s.on) { return $s }
    "probe not on (try $t): $($s | ConvertTo-Json -Compress -Depth 4)"
    Cdp 15000 "$script:Scripts\reload.js" | Out-Null; Start-Sleep 8
    WaitReady "$script:Scripts\$ReadyFile" 90 | Out-Null
  }
  return $null
}
# Force-stop, restart and wait for the page: the kill-and-read-back step of every row that checks bytes after a restart.
function RestartApp { ForceStop | Out-Host; Start-Sleep 3; Launch 30 | Out-Host; if (-not (WaitReady "$script:Scripts\$ReadyFile" 120)) { "page not ready after the restart" | Out-Host; return $false }; return $true }
# release-absence of the libalib.so of this build (host check, no device). Returns the result file path or $null when -LibPath was not given.
function Absence([string]$expect) {
  if (-not $LibPath) { return $null }
  $o = (node $AbsenceTool $LibPath --expect $expect 2>&1 | Out-String); $code = $LASTEXITCODE
  Save "absence-$expect" ([ordered]@{ ok = ($code -eq 0); expect = $expect; exit = $code; output = $o.Trim() })
  "$Run\absence-$expect.json"
}
function Incomplete([string]$row, [string]$why) {
  Save "$row-verdict" ([ordered]@{ row = "DV-$row"; status = 'INCOMPLETE'; safety = $true; reason = $why }); $summary[$row] = [ordered]@{ status = 'INCOMPLETE'; reason = $why }
  "$row INCOMPLETE: $why"
}
function RunHitRow([string]$row, [scriptblock]$attempt, [int]$want, [int]$max) {
  $sw = [Diagnostics.Stopwatch]::StartNew()
  $outcomes = @(); $details = @(); $got = 0; $tries = 0
  while ($got -lt $want -and $tries -lt $max -and $sw.Elapsed.TotalMinutes -lt $MaxRowMinutes) {
    $tries++
    $v = & $attempt $tries
    $outcomes += $v.outcome; $details += $v
    Write-Host "RESULT DV-$row attempt $tries : $($v.outcome)"
    if ($v.outcome -in 'HIT-PASS', 'HIT-FAIL') { $got++ }
    if ($v.outcome -in 'SAFETY-FAIL', 'HIT-FAIL', 'NO-DATA-UNREAD') { break }
  }
  [pscustomobject]@{ outcomes = $outcomes; details = $details; elapsedMin = [math]::Round($sw.Elapsed.TotalMinutes, 1) }
}
function FinishHitRow([string]$row, [int]$want, $res) {
  $hits = @($res.outcomes | Where-Object { $_ -in 'HIT-PASS', 'HIT-FAIL' }).Count
  $failed = @($res.outcomes | Where-Object { $_ -in 'HIT-FAIL', 'SAFETY-FAIL' }).Count -gt 0
  $passN = @($res.outcomes | Where-Object { $_ -eq 'HIT-PASS' }).Count
  $status = if ($failed) { 'FAIL' } elseif ($passN -ge $want) { 'PASS' } else { 'INCOMPLETE' }
  Save "$row-verdict" ([ordered]@{ row = "DV-$row"; n = $want; hits = $hits; hitPasses = $passN; attempts = $res.outcomes.Count; outcomes = $res.outcomes; status = $status; elapsedMin = $res.elapsedMin
    details = @($res.details | ForEach-Object { $_ }) })
  $summary[$row] = [ordered]@{ status = $status; safety = $true; hits = $passN; want = $want; attempts = $res.outcomes.Count }
  if ($status -eq 'FAIL') { $script:Stop = $true }
}

# ---------------- DV-f1 (RS): visible production writes, byte-exact after a force-stop and restart ----------------
function Row-F1Rs {
  RowStart 'f1' | Out-Host
  $absArg = @(); $abs = Absence 'measure'; if ($abs) { $absArg = @('--absence', $abs) }
  $on = PageOn
  if (-not $on) { Incomplete 'f1' 'probe not on'; return }
  $items = @(); $keys = @(); $i = 0
  foreach ($s in ($F1Sizes -split ',' | Where-Object { $_ } | ForEach-Object { [int]$_ })) {
    $bytes = [int64]$s * $MiBytes; $key = FKey 'f1' "${s}m"
    $items += @{ label = "${s}MiB"; n = $i; bytes = $bytes; key = $key }
    $keys += @{ key = $key; bytes = $bytes; sha = (Expect ($f1Seed + $i) $bytes); expect = 'exact' }
    $i++
  }
  $wr = RunBodyF 'f-prod-body.js' 'f1-run' @{ seed = $f1Seed; items = $items } 1800000
  if (-not $wr) { Incomplete 'f1' "the write run returned no JSON (cdp exit $($script:LastCode)); the keys may remain: remove them by the run tag $RunTag"; return }
  if (-not (RestartApp)) { Incomplete 'f1' 'page not ready after the restart'; return }
  RunBodyF 'f-post-body.js' 'f1-post' @{ keys = $keys; tmp = @(); clean = $true } 900000 | Out-Null
  $postArg = @(); if (Test-Path -LiteralPath "$Run\f1-post.json") { $postArg = @('--post', "$Run\f1-post.json") }
  node $VerdictF --kind f1rs --run "$Run\f1-run.json" @postArg @absArg --out "$Run\f1-verdict.json" | Out-Host
  $v = ReadJson "$Run\f1-verdict.json"
  $summary['f1'] = [ordered]@{ status = $v.status; safety = $true; waitedTotal = $v.waitedTotal; waitTimeoutsTotal = $v.waitTimeoutsTotal }
  if ($v.status -eq 'FAIL') { $script:Stop = $true }
  "f1 rs status=$($v.status) waited=$($v.waitedTotal) waitTimeouts=$($v.waitTimeoutsTotal)"
  Shot 'f1-end'
}
# The capture session stays open in a job (its new-document script lives only while it is connected); restore-inpage.mjs works on a second
# session of the same page once the capture reports its window open (as DV-s5u). Returns the capture path or $null.
function CaptureRestore([string]$tag) {
  $cap = "$Run\$tag-capture.json"; Remove-Item -LiteralPath $cap -ErrorAction SilentlyContinue
  RowStart $tag | Out-Host
  ForceStop | Out-Host; Start-Sleep 3; Launch 30 | Out-Host
  if (-not (WaitReady "$script:Scripts\$ReadyFile" 120)) { "$tag page not ready" | Out-Host; return $null }
  $job = Start-Job -ArgumentList $script:Scripts, $script:Port, $cap, $UiWaitSec -ScriptBlock { param($s, $p, $o, $w) node "$s\cdp-fcap.mjs" $p --out $o --ui-wait-sec $w --need-store2-acks 1 --settle-sec 25 2>&1 }
  $opened = $false; $capEnd = [DateTime]::UtcNow.AddSeconds(240)
  while ([DateTime]::UtcNow -lt $capEnd -and $job.State -eq 'Running' -and -not $opened) {
    Start-Sleep 3
    $opened = [bool](Receive-Job $job -Keep | Where-Object { "$_" -like 'UI WRITE WINDOW OPEN*' })
  }
  if ($opened) {
    $sk = RunBodyF 's5-welcome-skip-body.js' "$tag-welcome" @{} 60000; "$tag welcome step: $($sk | ConvertTo-Json -Compress)" | Out-Host
    $ipOut = "$Run\$tag-inpage.json"; Remove-Item -LiteralPath $ipOut -ErrorAction SilentlyContinue
    node "$script:Scripts\restore-inpage.mjs" $script:Port --file $FixturePath --out $ipOut --chunk-mib $ChunkMiB --nav-wait-sec $NavWaitSec --trigger-wait-sec $TriggerWaitSec | Out-Host
    "$tag in-page driver exit $LASTEXITCODE" | Out-Host
  } else { "$tag capture window never opened; the in-page driver was not run" | Out-Host }
  Wait-Job $job -Timeout ($UiWaitSec + 120) | Out-Null
  Receive-Job $job | Out-Host
  Stop-Job $job -ErrorAction SilentlyContinue; Remove-Job $job -Force -ErrorAction SilentlyContinue
  Renew | Out-Null
  if (Test-Path -LiteralPath $cap) { $cap } else { $null }
}
function Row-F1Pr {
  $absArg = @(); $abs = Absence 'release'; if ($abs) { $absArg = @('--absence', $abs) }
  $cap = CaptureRestore 'f1pr'
  if (-not $cap) { Incomplete 'f1' 'no capture file'; return }
  node $VerdictS5 --kind pickunits --capture $cap --out "$Run\f1-units.json" | Out-Host
  $units = @(ReadJson "$Run\f1-units.json")
  $afterArg = @()
  if ($units.Count -gt 0) {
    if (RestartApp) { RunBodyF 's5-after-body.js' 'f1-after' @{ units = $units } 600000 | Out-Null }
    if (Test-Path -LiteralPath "$Run\f1-after.json") { $afterArg = @('--after', "$Run\f1-after.json") }
  }
  node $VerdictF --kind f1pr --capture $cap @afterArg @absArg --out "$Run\f1-verdict.json" | Out-Host
  $v = ReadJson "$Run\f1-verdict.json"
  $summary['f1'] = [ordered]@{ status = $v.status; safety = $true; restore = $v.restore; chunkCommits = $v.chunkCommits }
  if ($v.status -eq 'FAIL') { $script:Stop = $true }
  "f1 pr status=$($v.status) frames=$($v.restore.frames) acked0=$($v.restore.framesAcked0) unitsExact=$($v.restore.unitsExact)/$($v.restore.unitsChecked)"
}

# ---------------- DV-f2 (RS): the Rust wait, positive and control legs ----------------
function Row-F2 {
  RowStart 'f2' | Out-Host
  $on = PageOn
  if (-not $on) { Incomplete 'f2' 'probe not on'; return }
  $r = RunBodyF 'f-bench-body.js' 'f2-run' @{ seed = $f2Seed; bytes = $MiBytes; key = (FKey 'f2' 'pos'); ctlKey = (FKey 'f2' 'ctl'); waitMs = 5000; delayMs = 500 } 180000
  if (-not $r) { Incomplete 'f2' "no JSON from the page (cdp exit $($script:LastCode))"; return }
  $pfx = @(); if ($PreFix) { $pfx = @('--prefix', '1') }
  node $VerdictF --kind f2 --run "$Run\f2-run.json" @pfx --out "$Run\f2-verdict.json" | Out-Host
  $v = ReadJson "$Run\f2-verdict.json"
  $summary['f2'] = [ordered]@{ status = $v.status; safety = $false; failed = $v.failed }
  "f2 status=$($v.status) failed=$(@($v.failed) -join ',')"
}

# ---------------- DV-f3 (RS, diagnostic): screen-off (and optional CDP freeze) in the middle of a long visible write ----------------
function PollF3([string]$pf) { (node $script:CdpTool $script:Port --timeout 4000 -f $pf 2>&1 | Out-String).Trim() }
function F3Attempt([string]$label, [string]$mode) {
  RowStart $label | Out-Host
  $on = PageOn
  if (-not $on) { Incomplete $label 'probe not on'; return }
  $key = FKey $label 'w'; $bytes = [int64]$F3Mib * $MiBytes; $sha = Expect $f3Seed $bytes
  $start = RunBodyF 'f-sleep-start-body.js' "$label-start" @{ tag = $label; seed = $f3Seed; bytes = $bytes; key = $key; reps = $F3Reps } 90000
  if (-not $start -or -not $start.armed) { Incomplete $label 'recorder not armed'; return }
  $pf = "$Run\gen\$label-poll.js"; node "$script:Scripts\mk-f.mjs" "$script:Scripts\f-sleep-poll-body.js" $pf | Out-Null
  $until = [DateTime]::UtcNow.AddSeconds(30)
  while ([DateTime]::UtcNow -lt $until) { $r = PollF3 $pf; if ($r -match '\\?"posts\\?":(\d+)' -and [int]$Matches[1] -ge 2) { break }; Start-Sleep 1 }
  $actMs = NowMs; $fzArg = @()
  if ($mode -eq 'sleep') {
    A shell input keyevent KEYCODE_SLEEP | Out-Null; "sleep exit $($script:LastCode)"
    $end = [DateTime]::UtcNow.AddSeconds($F3SleepSec); while ([DateTime]::UtcNow -lt $end) { Start-Sleep 5; Renew | Out-Null }
    $wakeMs = NowMs
    A shell input keyevent KEYCODE_WAKEUP | Out-Null; Start-Sleep 2
    A shell am start -n "$script:Pkg/.MainActivity" | Out-Null; Start-Sleep 3
  } else {
    node "$script:Scripts\cdp-lifecycle.mjs" $script:Port --state frozen --out "$Run\$label-freeze.json" | Out-Host
    Start-Sleep 8
    $wakeMs = NowMs
    node "$script:Scripts\cdp-lifecycle.mjs" $script:Port --state active --out "$Run\$label-unfreeze.json" | Out-Host
    if (Test-Path -LiteralPath "$Run\$label-freeze.json") { $fzArg += @('--freeze', "$Run\$label-freeze.json") }
    if (Test-Path -LiteralPath "$Run\$label-unfreeze.json") { $fzArg += @('--unfreeze', "$Run\$label-unfreeze.json") }
  }
  $dead = [DateTime]::UtcNow.AddSeconds(300); $done = $false
  while ([DateTime]::UtcNow -lt $dead -and -not $done) { $r = PollF3 $pf; if ($r -match '\\?"done\\?":true') { $done = $true } else { Start-Sleep 4; Renew | Out-Null } }
  RunBodyF 'f-sleep-final-body.js' "$label-final" @{} 60000 | Out-Null
  if (-not (RestartApp)) { Incomplete $label 'page not ready after the restart'; return }
  RunBodyF 'f-post-body.js' "$label-post" @{ keys = @(@{ key = $key; bytes = $bytes; sha = $sha; expect = 'exact' }); tmp = @(); clean = $true } 900000 | Out-Null
  $finArg = @(); if (Test-Path -LiteralPath "$Run\$label-final.json") { $finArg = @('--final', "$Run\$label-final.json") }
  $postArg = @(); if (Test-Path -LiteralPath "$Run\$label-post.json") { $postArg = @('--post', "$Run\$label-post.json") }
  node $VerdictF --kind f3 --start "$Run\$label-start.json" @finArg @postArg --sleep-ms $actMs --wake-ms $wakeMs @fzArg --out "$Run\$label-verdict.json" | Out-Host
  $v = ReadJson "$Run\$label-verdict.json"
  $summary[$label] = [ordered]@{ status = $v.status; diagnostic = $true; landed = $v.landed; writeOk = $v.writeOk; dataExactAfterRestart = $v.dataExactAfterRestart }
  if ($v.status -eq 'FAIL') { $script:Stop = $true }
  "$label status=$($v.status) landed=$($v.landed) writeOk=$($v.writeOk) exact=$($v.dataExactAfterRestart) (diagnostic: never acceptance of A1)"
  Shot "$label-end"
}
function Row-F3 {
  F3Attempt 'f3' 'sleep'
  if ($F3Freeze -and -not $script:Stop) { F3Attempt 'f3z' 'freeze' }
}

# ---------------- DV-f4a/b/c (RS, safety): a waiting commit and a kill, a reload, a late frame then a kill ----------------
function AttemptF4([string]$row, [int]$n) {
  $tag = "f4$row-a$n"; $kNew = FKey "f4$row" "a$n-new"; $kOld = FKey "f4$row" "a$n-old"; $isC = ($row -eq 'c')
  foreach ($stale in "drive-$tag", "post-$tag", "state-$tag", "verdict-$tag") { Remove-Item -LiteralPath "$Run\$stale.json" -ErrorAction SilentlyContinue }
  RowStart $tag | Out-Host
  $on = PageOn
  if (-not $on) { return [pscustomobject]@{ outcome = 'NO-DATA'; reason = 'probe not on' } }
  $pidBefore = PidOf; if (-not $pidBefore) { $pidBefore = 'none' }
  $oldKey = if ($isC) { $null } else { $kOld }
  $frameAfter = if ($isC) { 2000 } else { $null }
  $f = GenF 'f-wait-body.js' "row-$tag" @{ row = $row; key = $kNew; oldKey = $oldKey; oldSeed = $f4OldSeed; oldBytes = 262144; seed = $f4Seed; bytes = $MiBytes; waitMs = 10000; frameAfterMs = $frameAfter }
  $trigger = switch ($row) { 'a' { 'waiters 1=kill' } 'b' { 'waiters 1=reload' } 'c' { 'commit answered=kill' } }
  if (-not $trigger) { throw "no kill/reload trigger for row '$row' (expected a, b or c)" }
  Log "attempt $tag start trigger='$trigger'" | Out-Null
  Drive $f "$Run\drive-$tag.json" 120000 @($trigger) | Out-Host
  $drive = ReadJson "$Run\drive-$tag.json"
  $id = $null
  foreach ($m in $drive.marks) { if ($m.text -like 'meta *') { $id = ($m.text.Substring(5) | ConvertFrom-Json).id } }
  if ($row -eq 'b') {
    Start-Sleep 2
    if (-not (WaitReady "$script:Scripts\$ReadyFile" 120)) { Log "page not ready after reload for $tag" | Out-Null }
    RunBodyF 'f-state-body.js' "state-$tag" @{ maxMs = 3000 } 60000 | Out-Null
  } else {
    Start-Sleep 3; Write-Host "pid after kill='$(PidOf)'"; Launch 30 | Out-Host
    if (-not (WaitReady "$script:Scripts\$ReadyFile" 120)) { Log "page not ready after kill for $tag" | Out-Null }
  }
  $pidAfter = PidOf; if (-not $pidAfter) { $pidAfter = 'none' }
  $keys = if ($isC) { ,@(@{ key = $kNew; bytes = $MiBytes; sha = (Expect $f4Seed $MiBytes); expect = 'exact' }) }
          else { @(@{ key = $kNew; bytes = $MiBytes; sha = ''; expect = 'absent' }, @{ key = $kOld; bytes = 262144; sha = (Expect $f4OldSeed 262144); expect = 'exact' }) }
  $okPost = $false
  for ($try = 1; $try -le 3 -and -not $okPost; $try++) {
    $p = RunBodyF 'f-post-body.js' "post-$tag" @{ keys = $keys; tmp = @(@{ key = $kNew; id = $id }); clean = $true } 300000
    if ($p -and $p.keys) { $okPost = $true } else { Log "post read $try of 3 unreadable for $tag" | Out-Null; if ($try -lt 3) { EnsureApp | Out-Host; WaitReady "$script:Scripts\$ReadyFile" 120 | Out-Null } }
  }
  if (-not $okPost) { return [pscustomobject]@{ outcome = 'NO-DATA-UNREAD'; reason = 'post read-back unreadable after 3 tries; keys kept for inspection' } }
  $stArg = @(); if (Test-Path -LiteralPath "$Run\state-$tag.json") { $stArg = @('--state', "$Run\state-$tag.json") }
  node $VerdictF --kind f4 --row $row --drive "$Run\drive-$tag.json" --post "$Run\post-$tag.json" @stArg --pid-before $pidBefore --pid-after $pidAfter --out "$Run\verdict-$tag.json" | Out-Host
  $v = ReadJson "$Run\verdict-$tag.json"
  $v | Add-Member -NotePropertyName attemptTag -NotePropertyValue $tag -Force
  $v
}
function Row-F4([string]$row) {
  $name = "f4$row"
  $want = if ($hitWant.ContainsKey($name)) { $hitWant[$name] } else { 2 }
  $letter = $row  # RunHitRow has its own $row (dynamic scope), so the letter is captured by value
  $res = RunHitRow $name ({ param($n) AttemptF4 $letter $n }.GetNewClosure()) $want 5
  FinishHitRow $name $want $res
}

# ---------------- DV-f5 (RS, binding A1): acks held for a whole production write ----------------
function AttemptF5([int]$n) {
  $tag = "f5-a$n"; $kMain = FKey 'f5' "a$n-main"; $kFollow = FKey 'f5' "a$n-follow"; $bytes = [int64]$F5Mib * $MiBytes; $fBytes = 8 * $MiBytes
  RowStart $tag | Out-Host
  $on = PageOn
  if (-not $on) { return [pscustomobject]@{ outcome = 'NO-DATA'; status = 'INCOMPLETE'; reason = 'probe not on' } }
  $r = RunBodyF 'f-hold-body.js' "$tag-run" @{ seed = $f5Seed; bytes = $bytes; key = $kMain; followSeed = ($f5Seed + 1); followBytes = $fBytes; followKey = $kFollow } 1800000
  if (-not (RestartApp)) { return [pscustomobject]@{ outcome = 'NO-DATA'; status = 'INCOMPLETE'; reason = 'page not ready after the restart' } }
  $keys = @(@{ key = $kMain; bytes = $bytes; sha = (Expect $f5Seed $bytes); expect = 'exact' }, @{ key = $kFollow; bytes = $fBytes; sha = (Expect ($f5Seed + 1) $fBytes); expect = 'exact' })
  RunBodyF 'f-post-body.js' "$tag-post" @{ keys = $keys; tmp = @(); clean = $true } 900000 | Out-Null
  if (-not $r -or -not (Test-Path -LiteralPath "$Run\$tag-run.json")) { return [pscustomobject]@{ outcome = 'NO-DATA'; status = 'INCOMPLETE'; reason = 'the hold run returned no JSON' } }
  $postArg = @(); if (Test-Path -LiteralPath "$Run\$tag-post.json") { $postArg = @('--post', "$Run\$tag-post.json") }
  node $VerdictF --kind f5 --run "$Run\$tag-run.json" @postArg --out "$Run\$tag-verdict.json" | Out-Host
  ReadJson "$Run\$tag-verdict.json"
}
function Row-F5 {
  $outcomes = @(); $details = @(); $last = $null
  for ($n = 1; $n -le 3; $n++) {
    $v = AttemptF5 $n; $last = $v; $outcomes += $v.outcome; $details += $v
    Write-Host "RESULT DV-f5 attempt $n : $($v.outcome) $($v.status)"
    if ($v.outcome -in 'HIT-PASS', 'HIT-FAIL', 'SAFETY-FAIL') { break }
  }
  $status = if ($last -and $last.status) { $last.status } else { 'INCOMPLETE' }
  Save 'f5-verdict' ([ordered]@{ row = 'DV-f5'; binding = 'A1'; status = $status; attempts = $outcomes.Count; outcomes = $outcomes; details = @($details | ForEach-Object { $_ }) })
  $summary['f5'] = [ordered]@{ status = $status; safety = $true; attempts = $outcomes.Count }
  if ($status -eq 'FAIL') { $script:Stop = $true }
}

Start-Renewer
try {
  ModelCheck
  foreach ($row in $Rows) {
    if ($script:Stop) { "STOPPED on a safety failure: row $row not run; artefacts kept"; $summary[$row] = [ordered]@{ status = 'NOT RUN'; reason = 'stopped on an earlier safety failure' }; continue }
    "=== $row ==="
    switch ($row) {
      'f1'  { if ($Build -eq 'rs') { Row-F1Rs } else { Row-F1Pr } }
      'f2'  { Row-F2 }
      'f3'  { Row-F3 }
      'f4a' { Row-F4 'a' }
      'f4b' { Row-F4 'b' }
      'f4c' { Row-F4 'c' }
      'f5'  { Row-F5 }
    }
  }
  $summary['_build'] = $Build; $summary['_runTag'] = $RunTag
  $summary | ConvertTo-Json -Depth 6 | Set-Content -Encoding utf8 "$Run\f-summary.json"
  foreach ($k in $summary.Keys) { if ($summary[$k] -is [System.Collections.IDictionary]) { "SUMMARY $k : $($summary[$k].status)" } }
  Shot 'f-end'
} finally {
  A forward --remove "tcp:$script:Port" | Out-Null; "unfwd exit $($script:LastCode)"
  Stop-Renewer
}
