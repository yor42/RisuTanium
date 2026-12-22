# Fake-adb cases for the adbg r26 coordinate-input gate on the two spare Note 9s (#2439): while a system file picker is visible, plain
# coordinate `input` forms (tap, swipe, touchscreen, -d, any command but text and keyevent) and the verbs tap, tap-home, swipe and hold on a
# non-pick locate are refused (93); an unreadable picker probe refuses (90); nothing is sent but the guard's own fixed probe. Pick-label
# locates, Back, keyevent and text never probe. Usage: pwsh -File picker-coord.test.ps1 -GuardPath <adbg.mjs>
param([Parameter(Mandatory = $true)][string]$GuardPath)
$testDir = Join-Path ([IO.Path]::GetTempPath()) ('adbg-test-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $testDir | Out-Null
$fake = Join-Path $testDir 'fake.mjs'
$calls = Join-Path $testDir 'calls.txt'
# The fake adb records every call as one JSON array. It answers the guard's fixed probe the way the device shell's echo does (one
# `ADBG-PICKER <pid> <adj>` line per documentsui pid, one `ADBG-OWN <pid> <adj>` line per own pid, then `ADBG-PROBE-END`; FAKE_PROBE_MODE
# noend drops the end marker) and the foreground check's `pidof` and `cat /proc/<pid>/oom_score_adj` calls from the same FAKE_PIDS and FAKE_ADJ maps.
$fakeSource = @'
import { appendFileSync } from "node:fs"
const a = process.argv.slice(2)
appendFileSync(process.env.FAKE_CALLS, JSON.stringify(a) + "\n")
const j = a.slice(2)
const pids = JSON.parse(process.env.FAKE_PIDS ?? "{}")
const adj = JSON.parse(process.env.FAKE_ADJ ?? "{}")
const mode = process.env.FAKE_PROBE_MODE ?? ""
let m
if (j[0] === "shell" && String(j[1]).includes("ADBG-PROBE-END")) {
  const lines = []
  for (const pkg of ["com.android.documentsui", "com.google.android.documentsui"]) for (const p of pids[pkg] ?? []) lines.push("ADBG-PICKER " + p + " " + (adj[p] ?? ""))
  for (const p of pids["io.github.yor42.risutanium"] ?? []) lines.push("ADBG-OWN " + p + " " + (adj[p] ?? ""))
  if (mode !== "noend") lines.push("ADBG-PROBE-END")
  process.stdout.write(lines.join("\n") + "\n")
} else if ((m = a.slice(2).join(" ").match(/^shell pidof (\S+)$/))) {
  const list = pids[m[1]] ?? []
  if (list.length === 0) process.exit(1)
  process.stdout.write(list.join(" "))
} else if ((m = a.slice(2).join(" ").match(/^shell cat \/proc\/(\d+)\/oom_score_adj$/))) {
  process.stdout.write(String(adj[m[1]] ?? 900))
}
process.exit(0)
'@
Set-Content $fake $fakeSource
$env:ADBG_FAKE_ADB_SCRIPT = $fake
$env:FAKE_CALLS = $calls
# Every guard spawn goes through the stand-in adb; never run a case where it is not in place.
if (-not $env:ADBG_FAKE_ADB_SCRIPT -or -not (Test-Path -LiteralPath $env:ADBG_FAKE_ADB_SCRIPT)) { throw 'ADBG_FAKE_ADB_SCRIPT is not set to an existing fake: refusing to run' }
$log = Join-Path $testDir 'log.txt'
$st = Join-Path $testDir 'state.json'
$script:failures = 0
$pg = @('29f3cde9193f7ece', '2ac80128013f7ece')
$pkg = 'io.github.yor42.risutanium'
function Test-Result([string]$label, [bool]$ok, [string]$detail) {
    if (-not $ok) { $script:failures++ }
    ($(if ($ok) { 'ok  ' } else { 'FAIL' })) + ' ' + $label + ' ' + $detail
}
function Reset-Run { foreach ($f in @($calls, $log, $st)) { Remove-Item $f -ErrorAction SilentlyContinue } }
# The leading comma keeps a single call an array, so indexing and Count behave the same for one call as for several.
function Get-Calls { if (Test-Path $calls) { , @(Get-Content $calls) } else { , @() } }
function Get-LogText { if (Test-Path $log) { Get-Content $log -Raw } else { '' } }
# The probe is the one call that carries the end marker; every other call is shown as recorded.
function Get-Kinds { (@(Get-Calls | ForEach-Object { $_ }) | ForEach-Object { if ($_ -match 'ADBG-PROBE-END') { 'probe' } else { $_ } }) -join ' | ' }
function Get-ProbeCount { @(Get-Calls | ForEach-Object { $_ } | Where-Object { $_ -match 'ADBG-PROBE-END' }).Count }
# A picker pid at 0 is a picker in front (visible); 900 is a cached picker process. The own app sits at the given adj.
function Set-FakeDevice([string]$pickerAdj, [string]$ownAdj = '0', [string]$mode = '') {
    $env:FAKE_PIDS = ConvertTo-Json -Compress -InputObject @{ 'com.android.documentsui' = @(2001); 'io.github.yor42.risutanium' = @(3001) }
    $env:FAKE_ADJ = ConvertTo-Json -Compress -InputObject @{ '2001' = $pickerAdj; '3001' = $ownAdj }
    $env:FAKE_PROBE_MODE = $mode
}
# The locate is 100x50 at (10,10), so its centre is 60,35. A pick label carries the empty protected-node record of a pick that saw none.
function Set-LocateRecord([string]$ser, [string]$label) {
    $now = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
    $rec = @{ id = 1; time = $now; label = $label; bounds = @{ l = 10; t = 10; r = 110; b = 60 }; used = $false; serial = $ser }
    if ($label -match '^pick') { $rec.protV = 1; $rec.prot = @() }
    $o = @{ picks = @(); pickErrors = 0; offset = $null; pickLocked = $false; locates = @($rec) }
    ConvertTo-Json $o -Depth 6 | Set-Content $st
}
function Get-LocateUsed { [bool]((Get-Content $st -Raw | ConvertFrom-Json).locates[0].used) }
function Invoke-Plain([string]$ser, [string[]]$adbArgs, [switch]$Kit) {
    Reset-Run
    $k = @(); if ($Kit) { $k = @('--kit') }
    $text = (& node $GuardPath --serial $ser --log $log --own-package $pkg --own-ports '9465' @k -- @adbArgs 2>&1 | ForEach-Object { "$_" }) -join "`n"
    [pscustomobject]@{ rc = [string]$LASTEXITCODE; text = $text }
}
function Invoke-Verb([string]$ser, [string]$verb, [string]$label) {
    Reset-Run
    Set-LocateRecord $ser $label
    $c = @('--serial', $ser, '--log', $log, '--state', $st, '--own-package', $pkg, '--max-age', '10')
    $x = switch ($verb) {
        'tap' { @() }
        'tap-home' { @('--delay-ms', '0') }
        'swipe' { @('--dx', '0', '--dy', '-300', '--duration-ms', '400') }
        'hold' { @('--duration-ms', '800') }
    }
    $text = (& node $GuardPath $verb @c @x 2>&1 | ForEach-Object { "$_" }) -join "`n"
    [pscustomobject]@{ rc = [string]$LASTEXITCODE; text = $text }
}
function Get-InputCall([string]$ser, [string]$cmd) { '["-s","' + $ser + '","shell","input",' + (($cmd -split ' ' | ForEach-Object { '"' + $_ + '"' }) -join ',') + ']' }

# Coordinate forms, plain and kit. The first text pins the message; the rest pin the exit code and that only the probe went out.
$coordForms = @(
    @{ n = 'input tap'; a = @('shell', 'input tap 5 5') },
    @{ n = 'input swipe'; a = @('shell', 'input swipe 1 2 3 4 500') },
    @{ n = 'input touchscreen tap'; a = @('shell', 'input touchscreen tap 5 5') },
    @{ n = 'input -d 0 tap'; a = @('shell', 'input -d 0 tap 5 5') },
    @{ n = 'args shell input tap'; a = @('shell', 'input', 'tap', '5', '5') },
    @{ n = 'exec-out input tap'; a = @('exec-out', 'input tap 5 5') },
    @{ n = 'kit input swipe'; a = @('shell', 'input swipe 540 900 540 300 150'); kit = $true }
)

foreach ($s in $pg) {
    # CG-1: a picker in front refuses every coordinate form; only the probe goes out and nothing is logged as allowed.
    foreach ($f in $coordForms) {
        Set-FakeDevice '0'
        $r = if ($f.kit) { Invoke-Plain $s $f.a -Kit } else { Invoke-Plain $s $f.a }
        Test-Result ('CG-1 ' + $s + ' ' + $f.n + ' with a picker in front: 93, only the probe') ($r.rc -eq '93' -and (Get-Kinds) -eq 'probe' -and -not (Get-LogText).Contains('allow=')) ('-> ' + $r.rc + ' calls=' + (Get-Kinds))
    }
    Set-FakeDevice '0'
    $r = Invoke-Plain $s @('shell', 'input tap 5 5')
    Test-Result ('CG-1 ' + $s + ' the refusal names the picker and the coordinate input') ($r.text.Contains('system file picker is visible on ' + $s) -and $r.text.Contains('coordinate input is not sent')) ('text=' + $r.text)
    # A picker process that is cached (adj 900) is not visible: the call is sent, after the probe.
    Set-FakeDevice '900'
    $r = Invoke-Plain $s @('shell', 'input tap 5 5')
    Test-Result ('CG-9 ' + $s + ' raw tap with no picker visible is sent after one probe') ($r.rc -eq '0' -and (Get-Kinds) -eq ('probe | ["-s","' + $s + '","shell","input tap 5 5"]'))('-> ' + $r.rc + ' calls=' + (Get-Kinds))

    # CG-3: an unreadable probe refuses (90) and nothing is sent.
    foreach ($f in $coordForms[0..1]) {
        Set-FakeDevice '900' '0' 'noend'
        $r = Invoke-Plain $s $f.a
        Test-Result ('CG-3 ' + $s + ' ' + $f.n + ' with an unreadable probe: 90, only the probe') ($r.rc -eq '90' -and (Get-Kinds) -eq 'probe') ('-> ' + $r.rc + ' calls=' + (Get-Kinds))
    }

    # CG-4: Back, keyevent, text, sendevent and dumpsys never probe, whatever the picker or the probe says.
    $quiet = @(
        @{ n = 'input keyevent KEYCODE_BACK'; a = @('shell', 'input keyevent KEYCODE_BACK') },
        @{ n = 'input text hello'; a = @('shell', 'input text hello') },
        @{ n = 'input touchscreen keyevent 4'; a = @('shell', 'input touchscreen keyevent 4') },
        @{ n = 'input -d 0 keyevent KEYCODE_BACK'; a = @('shell', 'input -d 0 keyevent KEYCODE_BACK') },
        @{ n = 'input touchscreen -d 0 text hi'; a = @('shell', 'input touchscreen -d 0 text hi') },
        @{ n = 'sendevent'; a = @('shell', 'sendevent /dev/input/event1 3 0 5') },
        @{ n = 'dumpsys window'; a = @('shell', 'dumpsys window') }
    )
    foreach ($state in @(@{ n = 'picker in front'; d = @('0', '0', '') }, @{ n = 'unreadable probe'; d = @('0', '0', 'noend') })) {
        foreach ($f in $quiet) {
            Set-FakeDevice $state.d[0] $state.d[1] $state.d[2]
            $r = Invoke-Plain $s $f.a
            Test-Result ('CG-4 ' + $s + ' ' + $f.n + ' (' + $state.n + '): sent, no probe') ($r.rc -eq '0' -and (Get-Calls).Count -eq 1 -and (Get-ProbeCount) -eq 0) ('-> ' + $r.rc + ' calls=' + (Get-Kinds))
        }
    }

    # CG-5: a danger-zone text is refused before any call, probe included.
    Set-FakeDevice '0'
    $r = Invoke-Plain $s @('shell', 'input tap 1 2; reboot')
    Test-Result ('CG-5 ' + $s + ' danger zone beside a coordinate input: 89, zero calls') ($r.rc -eq '89' -and (Get-Calls).Count -eq 0) ('-> ' + $r.rc)

    # CG-7: a non-pick locate over a visible picker: 93, the locate consumed, only the probe sent.
    foreach ($case in @(@('tap', 'css:#a'), @('tap-home', 'shot:x'), @('swipe', 'css:#a'), @('hold', 'css:#a'))) {
        Set-FakeDevice '0' '100'
        $r = Invoke-Verb $s $case[0] $case[1]
        Test-Result ('CG-7 ' + $s + ' ' + $case[0] + ' on ' + $case[1] + ' with a picker in front: 93, locate used, only the probe') ($r.rc -eq '93' -and (Get-Kinds) -eq 'probe' -and (Get-LocateUsed)) ('-> ' + $r.rc + ' calls=' + (Get-Kinds))
    }
    # CG-8: an unreadable probe on a non-pick locate: 90, the locate consumed, nothing sent.
    Set-FakeDevice '900' '0' 'noend'
    $r = Invoke-Verb $s 'tap' 'css:#a'
    Test-Result ('CG-8 ' + $s + ' tap on css: with an unreadable probe: 90, locate used, only the probe') ($r.rc -eq '90' -and (Get-Kinds) -eq 'probe' -and (Get-LocateUsed)) ('-> ' + $r.rc + ' calls=' + (Get-Kinds))

    # CG-9: a pick locate never probes; a tap goes to the centre and a swipe keeps its MC-2273 front check. No picker: a css tap probes once, then sends.
    Set-FakeDevice '0' '0'
    $r = Invoke-Verb $s 'tap' 'pick:adbg-row'
    Test-Result ('CG-9 ' + $s + ' tap on a pick locate with a picker in front: exactly the tap') ($r.rc -eq '0' -and (Get-Kinds) -eq (Get-InputCall $s 'tap 60 35') -and (Get-LocateUsed)) ('-> ' + $r.rc + ' calls=' + (Get-Kinds))
    Set-FakeDevice '0' '100'
    $r = Invoke-Verb $s 'swipe' 'pick:adbg-row'
    $got = @(Get-Calls | ForEach-Object { $_ })
    Test-Result ('CG-9 ' + $s + ' swipe on a pick locate with the picker in front: front check, no probe, swipe sent') ($r.rc -eq '0' -and (Get-ProbeCount) -eq 0 -and $got.Count -gt 0 -and $got[-1] -eq (Get-InputCall $s 'swipe 60 35 60 -265 400')) ('-> ' + $r.rc + ' calls=' + (Get-Kinds))
    Set-FakeDevice '900' '0'
    $r = Invoke-Verb $s 'tap' 'css:#a'
    Test-Result ('CG-9 ' + $s + ' css tap with no picker visible: probe, then the tap') ($r.rc -eq '0' -and (Get-Kinds) -eq ('probe | ' + (Get-InputCall $s 'tap 60 35')) -and (Get-LocateUsed)) ('-> ' + $r.rc + ' calls=' + (Get-Kinds))
}

Remove-Item Env:ADBG_FAKE_ADB_SCRIPT; Remove-Item Env:FAKE_CALLS; Remove-Item Env:FAKE_PIDS; Remove-Item Env:FAKE_ADJ; Remove-Item Env:FAKE_PROBE_MODE
Remove-Item -LiteralPath $testDir -Recurse -Force -ErrorAction SilentlyContinue
'failures=' + $script:failures
exit $script:failures
