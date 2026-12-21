# Fake-adb cases for the adbg r25 Wi-Fi window (#2428, MC-14170, MC-14171, MC-14176) on the two playground Note 9s: `wifi-window open|close|status`,
# the one DZ-8 exception for `svc wifi enable|disable` inside an open window, the preflight that restores an ended window before any other call,
# and the seam that keeps every test off the live workflow state.
# Every guard call runs with ADBG_FAKE_ADB_SCRIPT and, unless a case says otherwise, ADBG_WORKFLOW_ROOT set to a fixture under the temp folder.
# A fixture state is built from `git show HEAD:Agents/Workflow-State.json` with deviceLeases deleted (never copied from a checkout); leases come
# from the real lease-acquire verb and a window from the guard's own open verb, then aged through the controller's state lock (test/lib/wifi-state.mjs).
# Usage: pwsh -File wifi-window.test.ps1 -GuardPath <adbg.mjs> [-Only <regex of case ids, e.g. 'W1|W13'>]
# WIFI_TEST_STATE_REPO names the git checkout whose HEAD supplies the state when the guard under test sits in a scratch copy without .git.
param([Parameter(Mandatory = $true)][string]$GuardPath, [string]$Only = '')
$PSNativeCommandArgumentPassing = 'Standard'
$GuardPath = (Resolve-Path -LiteralPath $GuardPath).Path
$testDir = Join-Path ([IO.Path]::GetTempPath()) ('adbg-test-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $testDir | Out-Null
$libDir = Join-Path $PSScriptRoot 'lib'
$fake = Join-Path $libDir 'fake-wifi.mjs'
$stateTool = Join-Path $libDir 'wifi-state.mjs'
$guardRepo = (Resolve-Path -LiteralPath (Join-Path (Split-Path -Parent $GuardPath) '../../..')).Path
$ctlPath = Join-Path $guardRepo '.claude/scripts/workflow-control.mjs'
$policyFile = Join-Path $guardRepo '.claude/workflow-policy.json'
$stateRepo = if ($env:WIFI_TEST_STATE_REPO) { $env:WIFI_TEST_STATE_REPO } else { $guardRepo }
$leaseTtlMs = [int](Get-Content -Raw -LiteralPath $policyFile | ConvertFrom-Json).devicePool.leaseTtlSeconds * 1000
$errFile = Join-Path $testDir 'stderr.txt'
$script:failures = 0
$script:lastOut = ''
$pg = @('29f3cde9193f7ece', '2ac80128013f7ece')
$envNames = @('ADBG_FAKE_ADB_SCRIPT', 'ADBG_WORKFLOW_ROOT', 'ADBG_WIFI_READBACK_S', 'FAKE_CALLS', 'FAKE_WIFI_FILE', 'FAKE_MODES', 'FAKE_STATE_FILE', 'FAKE_SERIAL', 'FAKE_WAIT_OTHER_SVC', 'FAKE_WAIT_RECORD_GONE', 'FAKE_PICK', 'FAKE_PIDS', 'FAKE_ADJ', 'FAKE_DUMP_SEQ', 'ANDROID_ADB_SERVER_PORT', 'ADB_SERVER_SOCKET')
foreach ($n in $envNames) { Remove-Item -LiteralPath ('Env:' + $n) -ErrorAction SilentlyContinue }
if (-not (Test-Path -LiteralPath $fake) -or -not (Test-Path -LiteralPath $stateTool)) { throw 'the fake adb or the state tool is missing: refusing to run' }
function Want([string]$id) { $Only -eq '' -or $id -match ('^(' + $Only + ')') }
function Test-Result([string]$label, [bool]$ok, [string]$detail) {
    if (-not $ok) { $script:failures++ }
    ($(if ($ok) { 'ok  ' } else { 'FAIL' })) + ' ' + $label + ' ' + $detail
}
function Invoke-Case([string]$id, [scriptblock]$body) {
    if (-not (Want $id)) { return }
    try { & $body } catch { Test-Result ($id + ' threw') $false ($_.Exception.Message + ' @ ' + $_.ScriptStackTrace) }
}
# ---- fixtures ----
function Invoke-State([string[]]$toolArgs) {
    $o = & node $stateTool $ctlPath @toolArgs 2>&1 | Out-String
    if ($LASTEXITCODE -ne 0) { throw ('state tool ' + $toolArgs[0] + ' failed: ' + $o) }
    $o.Trim()
}
function Invoke-Ctl([string[]]$ctlArgs, [switch]$AllowFail) {
    $o = & node $ctlPath @ctlArgs 2>&1 | Out-String
    $rc = $LASTEXITCODE
    if ($rc -ne 0 -and -not $AllowFail) { throw ('controller ' + $ctlArgs[0] + ' failed: ' + $o) }
    [pscustomobject]@{ rc = $rc; text = $o }
}
function New-Root {
    $dir = Join-Path $testDir ('c' + [guid]::NewGuid().ToString('N').Substring(0, 8))
    New-Item -ItemType Directory -Path $dir | Out-Null
    $root = Join-Path $dir 'root'
    $init = Invoke-State @('init', $root, $stateRepo, $policyFile) | ConvertFrom-Json
    $c = @{ dir = $dir; root = $root; log = (Join-Path $dir 'log.txt'); calls = (Join-Path $dir 'calls.txt'); wifi = (Join-Path $dir 'wifi.txt'); state = (Join-Path $root 'Agents/Workflow-State.json'); init = $init; leases = @{} }
    $c
}
# A lease through the real lease-acquire verb; the first request gets phone 1, the second phone 2.
function Add-Lease($c, [string]$id) {
    $tok = 'wwtok-' + [guid]::NewGuid().ToString('N')
    $o = Invoke-Ctl @('lease-acquire', '--root', $c.root, '--pool', 'note9', '--request', $id, '--token', $tok, '--holder', $id, '--priority', 'normal', '--ticket', '2428')
    $g = $o.text | ConvertFrom-Json
    if ($g.status -ne 'granted') { throw ('lease ' + $id + ' not granted: ' + $o.text) }
    $c.leases[$id] = @{ token = $tok; serial = [string]$g.serial; resetRequired = [bool]$g.resetRequired }
    $c.leases[$id]
}
function New-Case([string]$prior = 'off') {
    $c = New-Root
    $l = Add-Lease $c 'r1'
    $c.request = 'r1'; $c.token = $l.token; $c.serial = $l.serial
    Set-Content -LiteralPath $c.wifi -Value $(if ($prior -eq 'on') { '1' } else { '0' }) -NoNewline
    $c
}
function Get-Rec($c, [string]$serial = '') {
    $s = if ($serial) { $serial } else { $c.serial }
    $t = Invoke-State @('record', $c.root, $s)
    if ($t -eq 'null') { $null } else { $t | ConvertFrom-Json }
}
function Get-WifiOn($c) { (Get-Content -LiteralPath $c.wifi -Raw).Trim() }
# ---- guard calls ----
function Set-FakeEnv($c, [hashtable]$fx) {
    foreach ($n in $envNames) { Remove-Item -LiteralPath ('Env:' + $n) -ErrorAction SilentlyContinue }
    $env:ADBG_FAKE_ADB_SCRIPT = $fake
    $env:FAKE_CALLS = $c.calls
    $env:FAKE_WIFI_FILE = $c.wifi
    $env:FAKE_STATE_FILE = $c.state
    $env:FAKE_SERIAL = $c.serial
    $env:ADBG_WORKFLOW_ROOT = $c.root
    $env:ADBG_WIFI_READBACK_S = '2'
    foreach ($k in $fx.Keys) { if ($null -eq $fx[$k]) { Remove-Item -LiteralPath ('Env:' + $k) -ErrorAction SilentlyContinue } else { Set-Item -LiteralPath ('Env:' + $k) -Value ([string]$fx[$k]) } }
}
function Invoke-G($c, [string[]]$guardArgs, [hashtable]$fx = @{}, [switch]$Keep, [string]$Guard = $GuardPath) {
    Set-FakeEnv $c $fx
    if (-not $Keep) { Remove-Item -LiteralPath $c.calls -ErrorAction SilentlyContinue }
    Remove-Item -LiteralPath $errFile -ErrorAction SilentlyContinue
    $out = (& node $Guard @guardArgs 2>$errFile) -join "`n"
    $rc = [string]$LASTEXITCODE
    $err = if (Test-Path -LiteralPath $errFile) { '' + (Get-Content -LiteralPath $errFile -Raw) } else { '' }
    # Every adb argument of every call of the case stays in one file, for the cases that look for a secret in them.
    if (Test-Path -LiteralPath $c.calls) { Add-Content -LiteralPath (Join-Path $c.dir 'all-calls.txt') -Value (Get-Content -LiteralPath $c.calls -Raw) }
    [pscustomobject]@{ rc = $rc; out = $out; err = $err }
}
function Get-Com($c, [string]$serial = '') { @('--serial', $(if ($serial) { $serial } else { $c.serial }), '--log', $c.log) }
function Invoke-W($c, [string]$verb, [string[]]$more, [hashtable]$fx = @{}, [switch]$Keep) { Invoke-G $c (@('wifi-window', $verb) + (Get-Com $c) + $more) $fx -Keep:$Keep }
function Open-W($c, [string]$minutes = '30', [hashtable]$fx = @{}) { Invoke-W $c 'open' @('--lease', $c.request, '--token', $c.token, '--minutes', $minutes) $fx }
function Close-W($c, [hashtable]$fx = @{}, [string]$request = '', [string]$token = '') { Invoke-W $c 'close' @('--lease', $(if ($request) { $request } else { $c.request }), '--token', $(if ($token) { $token } else { $c.token })) $fx }
# A plain adb call through the guard; $flags adds the window's --lease and --token before `--`.
function Invoke-P($c, [string[]]$adbArgs, [switch]$Flags, [hashtable]$fx = @{}, [switch]$Keep, [string]$Guard = $GuardPath) {
    $g = Get-Com $c
    if ($Flags) { $g += @('--lease', $c.request, '--token', $c.token) }
    Invoke-G $c ($g + @('--') + $adbArgs) $fx -Keep:$Keep -Guard $Guard
}
function Get-Cmds($c) {
    if (-not (Test-Path -LiteralPath $c.calls)) { return , @() }
    , @(Get-Content -LiteralPath $c.calls | ForEach-Object { (ConvertFrom-Json -InputObject $_ | Select-Object -Skip 2) -join ' ' })
}
function Get-LogText($c) { if (Test-Path -LiteralPath $c.log) { [string](Get-Content -LiteralPath $c.log -Raw) } else { '' } }
function Test-NoSvc($c) { @((Get-Cmds $c) | Where-Object { $_ -match 'svc ' }).Count -eq 0 }
function Age-Window($c, [int]$minutes) { $null = Invoke-State @('age-window', $c.root, $c.serial, [string]($minutes * 60000)) }
function Age-Lease($c, [string]$id, [long]$ms) { $null = Invoke-State @('age-lease', $c.root, $id, [string]$ms) }
$getprop = @('shell', 'getprop', 'ro.product.model')
# A call a restricted serial refuses, so a 95 proves the serial check ran and not the call's own shape.
$keyevent = @('shell', 'input keyevent KEYCODE_HOME')
function Test-CallsText([string[]]$have, [string[]]$want) { ($have -join '|') -eq ($want -join '|') }
function New-Tree([string]$name, [bool]$withController = $true) {
    $tree = Join-Path $testDir $name
    New-Item -ItemType Directory -Path (Join-Path $tree 'Agents/Tools/device-guard') -Force | Out-Null
    New-Item -ItemType Directory -Path (Join-Path $tree '.claude/scripts') -Force | Out-Null
    Copy-Item -LiteralPath $GuardPath -Destination (Join-Path $tree 'Agents/Tools/device-guard/adbg.mjs')
    if ($withController) { Copy-Item -LiteralPath $ctlPath -Destination (Join-Path $tree '.claude/scripts/workflow-control.mjs') }
    Copy-Item -LiteralPath $policyFile -Destination (Join-Path $tree '.claude/workflow-policy.json')
    $tree
}

# ---------------------------------------------------------------------------------------------------------------------
Invoke-Case 'W30' {
    $c = New-Root
    $src = $c.init
    $before = Get-Content -Raw -LiteralPath $c.state | ConvertFrom-Json
    Test-Result 'W30 the fixture state comes from the tracked snapshot and holds no deviceLeases before lease-acquire' ($src.source -eq 'git HEAD:Agents/Workflow-State.json' -and $src.hasDeviceLeases -eq $false -and $null -eq $before.deviceLeases) ('source=' + $src.source)
    $live = Join-Path (Resolve-Path -LiteralPath (Join-Path $guardRepo '.')).Path 'Agents/Workflow-State.json'
    Test-Result 'W30 the fixture is a temp folder and not the canonical live state path' ($c.root.StartsWith([IO.Path]::GetTempPath().TrimEnd('\')) -and (Resolve-Path -LiteralPath $c.state).Path -ne $live) $c.state
}
Invoke-Case 'W1' {
    $c = New-Case 'off'
    $r = Open-W $c '30'
    $cmds = Get-Cmds $c
    $rec = Get-Rec $c
    Test-Result 'W1 open: exit 0, the prior read, the enable, the read-back, in that order' ($r.rc -eq '0' -and (Test-CallsText $cmds @('shell settings get global wifi_on', 'shell svc wifi enable', 'shell settings get global wifi_on'))) ('-> ' + $r.rc + ' calls=' + ($cmds -join ' | ') + ' ' + $r.err.Trim())
    $keys = if ($rec) { ($rec.PSObject.Properties.Name | Sort-Object) -join ',' } else { '' }
    Test-Result 'W1 the record has exactly request, serial, prior, openedAt, endsAt' ($keys -eq 'endsAt,openedAt,prior,request,serial' -and $rec.request -eq 'r1' -and $rec.serial -eq $c.serial -and $rec.prior -eq 'off' -and ([long]$rec.endsAt - [long]$rec.openedAt) -eq 1800000) ('keys=' + $keys)
    Test-Result 'W1 stdout names the serial, the prior state and the end; Wi-Fi reads on; the log has the open line' ($r.out -match ('^wifi-window open serial=' + $c.serial + ' prior=off endsAt=\d{4}-\d\d-\d\dT') -and (Get-WifiOn $c) -eq '1' -and (Get-LogText $c).Contains('WIFI-WINDOW open request=r1 prior=off minutes=30')) $r.out
    $lease = (Invoke-Ctl @('lease-status', '--root', $c.root)).text | ConvertFrom-Json
    $m = @($lease.pools.note9.members | Where-Object { $_.resource -eq ('device:' + $c.serial) })[0]
    Test-Result 'W1 lease-status shows the window on the member' ($m.wifiWindow.request -eq 'r1' -and $m.wifiWindow.prior -eq 'off') ''
    $c2 = New-Case 'on'
    $r2 = Open-W $c2 '60'
    $rec2 = Get-Rec $c2
    Test-Result 'W1 a phone that already has Wi-Fi on records prior on (60 minutes is accepted)' ($r2.rc -eq '0' -and $rec2.prior -eq 'on' -and ([long]$rec2.endsAt - [long]$rec2.openedAt) -eq 3600000) ('-> ' + $r2.rc)
}
Invoke-Case 'W2' {
    $c = New-Case 'off'
    foreach ($m in @('0', '61', '99', '1.5', '030', '-5', 'abc', '1e1', '', '+5')) {
        $r = Open-W $c $m
        Test-Result ('W2 --minutes [' + $m + '] is refused: exit 2, no adb call, no record') ($r.rc -eq '2' -and (Get-Cmds $c).Count -eq 0 -and $null -eq (Get-Rec $c)) ('-> ' + $r.rc)
    }
    $r = Invoke-W $c 'open' @('--lease', $c.request, '--token', $c.token)
    Test-Result 'W2 a missing --minutes is refused: exit 2, no adb call, no record' ($r.rc -eq '2' -and (Get-Cmds $c).Count -eq 0 -and $null -eq (Get-Rec $c)) ('-> ' + $r.rc)
    $r = Open-W $c '30'
    $rec = Get-Rec $c
    Test-Result 'W2 --minutes 30 gives endsAt = openedAt + 30 min' ($r.rc -eq '0' -and ([long]$rec.endsAt - [long]$rec.openedAt) -eq 1800000) ('-> ' + $r.rc)
}
Invoke-Case 'W3' {
    $c = New-Case 'off'
    $tok2 = 'wwtok-' + [guid]::NewGuid().ToString('N')
    $r = Invoke-W $c 'open' @('--lease', 'nosuchrequest', '--token', $tok2, '--minutes', '30')
    Test-Result 'W3 an unknown request: exit 87, no adb call, no record' ($r.rc -eq '87' -and (Get-Cmds $c).Count -eq 0 -and $null -eq (Get-Rec $c)) ('-> ' + $r.rc)
    $r = Invoke-W $c 'open' @('--lease', $c.request, '--token', $tok2, '--minutes', '30')
    Test-Result 'W3 the wrong token: exit 87, no adb call, no record' ($r.rc -eq '87' -and (Get-Cmds $c).Count -eq 0 -and $null -eq (Get-Rec $c)) ('-> ' + $r.rc)
    $r = Invoke-W $c 'open' @('--lease', $c.request, '--token', 'short', '--minutes', '30')
    Test-Result 'W3 a token that is not 16-128 letters, digits or dashes: exit 2' ($r.rc -eq '2' -and (Get-Cmds $c).Count -eq 0) ('-> ' + $r.rc)
}
Invoke-Case 'W4' {
    $c = New-Case 'off'
    $l2 = Add-Lease $c 'r2'
    Set-Content -LiteralPath $c.wifi -Value '0' -NoNewline
    $r = Invoke-G $c (@('wifi-window', 'open', '--serial', $l2.serial, '--log', $c.log, '--lease', 'r1', '--token', $c.token, '--minutes', '30'))
    Test-Result 'W4 the lease of phone 1 does not open a window on phone 2: exit 87, no adb call, no record on either' ($l2.serial -ne $c.serial -and $r.rc -eq '87' -and (Get-Cmds $c).Count -eq 0 -and $null -eq (Get-Rec $c $l2.serial) -and $null -eq (Get-Rec $c)) ('-> ' + $r.rc)
}
Invoke-Case 'W5' {
    $c = New-Case 'off'
    Age-Lease $c 'r1' ($leaseTtlMs + 60000)
    $r = Open-W $c '30'
    Test-Result 'W5 an expired lease: exit 87, no adb call, no record' ($r.rc -eq '87' -and (Get-Cmds $c).Count -eq 0 -and $null -eq (Get-Rec $c)) ('-> ' + $r.rc)
    $c = New-Case 'off'
    $null = Invoke-Ctl @('lease-release', '--root', $c.root, '--request', 'r1', '--token', $c.token)
    $r = Open-W $c '30'
    Test-Result 'W5 a released lease: exit 87, no adb call, no record' ($r.rc -eq '87' -and (Get-Cmds $c).Count -eq 0 -and $null -eq (Get-Rec $c)) ('-> ' + $r.rc)
}
Invoke-Case 'W6' {
    # The real producer of an owed reset: a lapsed holder, then a new grant on the same phone.
    $c = New-Root
    $l1 = Add-Lease $c 'r1'; $null = Add-Lease $c 'r2'
    Age-Lease $c 'r1' ($leaseTtlMs + 60000)
    $l3 = Add-Lease $c 'r3'
    $c.request = 'r3'; $c.token = $l3.token; $c.serial = $l3.serial
    Set-Content -LiteralPath $c.wifi -Value '0' -NoNewline
    $r = Open-W $c '30'
    Test-Result 'W6 a lease that owes its reset: exit 87, no adb call, no record' ($l3.resetRequired -and $l3.serial -eq $l1.serial -and $r.rc -eq '87' -and (Get-Cmds $c).Count -eq 0 -and $null -eq (Get-Rec $c)) ('resetRequired=' + $l3.resetRequired + ' -> ' + $r.rc)
}
Invoke-Case 'W7' {
    $missing = Join-Path $testDir 'no-such-root'
    $c = @{ dir = $testDir; root = $missing; log = (Join-Path $testDir 'w7.log'); calls = (Join-Path $testDir 'w7.calls'); wifi = (Join-Path $testDir 'w7.wifi'); state = (Join-Path $missing 'Agents/Workflow-State.json'); serial = '' }
    $serials = @('R54WA00L3WH', 'R5CY93ABCDE', 'R5CT1234ABC', '29f3cde9193f7ecf', '29F3CDE9193F7ECE', '2AC80128013F7ECE', '29f3cde9193f7ece1')
    foreach ($s in $serials) {
        $c.serial = $s
        $tok = 'wwtok-' + [guid]::NewGuid().ToString('N')
        $r = Invoke-G $c @('wifi-window', 'open', '--serial', $s, '--log', $c.log, '--lease', 'r1', '--token', $tok, '--minutes', '30')
        $r2 = Invoke-G $c (@('--serial', $s, '--log', $c.log, '--') + $keyevent)
        Test-Result ('W7 ' + $s + ': wifi-window and a plain call exit 95, no adb call, the missing root is never touched') ($r.rc -eq '95' -and $r2.rc -eq '95' -and -not (Test-Path -LiteralPath $c.calls) -and -not (Test-Path -LiteralPath $missing)) ('-> ' + $r.rc + ' ' + $r2.rc)
    }
}
Invoke-Case 'W8' {
    $missing = Join-Path $testDir 'no-such-root8'
    $c = @{ dir = $testDir; root = $missing; log = (Join-Path $testDir 'w8.log'); calls = (Join-Path $testDir 'w8.calls'); wifi = (Join-Path $testDir 'w8.wifi'); state = (Join-Path $missing 'Agents/Workflow-State.json'); serial = 'emulator-5580' }
    $tok = 'wwtok-' + [guid]::NewGuid().ToString('N')
    $r = Invoke-G $c @('wifi-window', 'open', '--serial', 'emulator-5580', '--log', $c.log, '--lease', 'r1', '--token', $tok, '--minutes', '30')
    $r2 = Invoke-G $c @('wifi-window', 'status', '--serial', 'emulator-5580', '--log', $c.log)
    Test-Result 'W8 emulator-5580: wifi-window exits 97, no adb call, the missing root is never touched' ($r.rc -eq '97' -and $r2.rc -eq '97' -and -not (Test-Path -LiteralPath $c.calls) -and -not (Test-Path -LiteralPath $missing)) ('-> ' + $r.rc + ' ' + $r2.rc)
}
Invoke-Case 'W9' {
    $c = New-Case 'off'
    $null = Open-W $c '30'
    $r = Invoke-P $c @('shell', 'svc wifi enable') -Flags
    $cmds = Get-Cmds $c
    Test-Result 'W9 svc wifi enable with --lease and --token inside the window: exit 0, sent once, logged' ($r.rc -eq '0' -and (Test-CallsText $cmds @('shell svc wifi enable')) -and (Get-WifiOn $c) -eq '1' -and (Get-LogText $c).Contains('WIFI-WINDOW svc wifi enable request=r1')) ('-> ' + $r.rc + ' calls=' + ($cmds -join ' | '))
    $r = Invoke-P $c @('shell', 'svc wifi disable') -Flags
    Test-Result 'W9 svc wifi disable inside the window: exit 0, sent' ($r.rc -eq '0' -and (Test-CallsText (Get-Cmds $c) @('shell svc wifi disable')) -and (Get-WifiOn $c) -eq '0') ('-> ' + $r.rc)
    $r = Invoke-P $c @('shell', '  svc   wifi  enable ') -Flags
    Test-Result 'W9 blanks around and between the words collapse' ($r.rc -eq '0' -and (Test-CallsText (Get-Cmds $c) @('shell svc wifi enable'))) ('-> ' + $r.rc)
    Test-Result 'W9 the window record is still there after the calls' ($null -ne (Get-Rec $c)) ''
}
Invoke-Case 'W10' {
    $c = New-Case 'off'
    $null = Open-W $c '30'
    $forms = [ordered]@{
        'data'        = @{ a = @('shell', 'svc data enable'); rc = '89' }
        'bluetooth'   = @{ a = @('shell', 'svc bluetooth enable'); rc = '89' }
        'cmd wifi'    = @{ a = @('shell', 'cmd wifi set-wifi-enabled enabled'); rc = '89' }
        'settings'    = @{ a = @('shell', 'settings put global wifi_on 1'); rc = '89' }
        'chained'     = @{ a = @('shell', 'svc wifi enable && svc data enable'); rc = '89' }
        'semicolon'   = @{ a = @('shell', 'svc wifi enable; id'); rc = '89' }
        'quoted'      = @{ a = @('shell', 'svc wifi "enable"'); rc = '89' }
        'upper-case'  = @{ a = @('shell', 'SVC WIFI ENABLE'); rc = '89' }
        'trailing'    = @{ a = @('shell', 'svc wifi enable now'); rc = '89' }
        'prefix'      = @{ a = @('shell', 'svc wifi enabled'); rc = '89' }
        'tab'         = @{ a = @('shell', ('svc' + [char]9 + 'wifi enable')); rc = '97' }
        'newline'     = @{ a = @('shell', ('svc wifi enable' + [char]10 + 'svc data enable')); rc = '97' }
        'exec-out'    = @{ a = @('exec-out', 'svc wifi enable'); rc = '89' }
        'multi-arg'   = @{ a = @('shell', 'svc', 'wifi', 'enable'); rc = '89' }
    }
    foreach ($k in $forms.Keys) {
        $r = Invoke-P $c $forms[$k].a -Flags
        Test-Result ('W10 inside a window, ' + $k + ': exit ' + $forms[$k].rc + ', nothing sent') ($r.rc -eq $forms[$k].rc -and (Get-Cmds $c).Count -eq 0) ('-> ' + $r.rc)
    }
    $r = Invoke-P $c $getprop -Flags
    Test-Result 'W10 --lease and --token on a call that is not an svc wifi form: exit 2, nothing sent' ($r.rc -eq '2' -and (Get-Cmds $c).Count -eq 0) ('-> ' + $r.rc)
    $r = Invoke-G $c (@('net-status') + (Get-Com $c) + @('--lease', $c.request, '--token', $c.token))
    Test-Result 'W10 --lease and --token on another verb: exit 2, nothing sent' ($r.rc -eq '2' -and (Get-Cmds $c).Count -eq 0) ('-> ' + $r.rc)
    $r = Invoke-G $c ((Get-Com $c) + @('--', 'shell', 'svc wifi enable', '--lease', $c.request, '--token', $c.token))
    Test-Result 'W10 --lease after -- is an adbg option in the wrong place: exit 2, nothing sent' ($r.rc -eq '2' -and (Get-Cmds $c).Count -eq 0) ('-> ' + $r.rc)
    $r = Invoke-G $c ((Get-Com $c) + @('--lease', $c.request, '--', 'shell', 'svc wifi enable'))
    Test-Result 'W10 --lease without --token: DZ-8 stands, exit 89' ($r.rc -eq '89' -and (Get-Cmds $c).Count -eq 0) ('-> ' + $r.rc)
    $tok2 = 'wwtok-' + [guid]::NewGuid().ToString('N')
    $r = Invoke-G $c ((Get-Com $c) + @('--lease', $c.request, '--token', $tok2, '--', 'shell', 'svc wifi enable'))
    Test-Result 'W10 the wrong token inside the window: DZ-8 stands, exit 89' ($r.rc -eq '89' -and (Get-Cmds $c).Count -eq 0) ('-> ' + $r.rc)
}
Invoke-Case 'W11' {
    $c = New-Case 'off'
    $l2 = Add-Lease $c 'r2'
    Set-Content -LiteralPath $c.wifi -Value '0' -NoNewline
    $null = Open-W $c '30'
    $r = Invoke-G $c ((Get-Com $c $l2.serial) + @('--lease', 'r1', '--token', $c.token, '--', 'shell', 'svc wifi enable'))
    Test-Result 'W11 a window on phone 1 does not open svc wifi enable on phone 2 (its own lease and token included): exit 89' ($r.rc -eq '89' -and (Get-Cmds $c).Count -eq 0) ('-> ' + $r.rc)
    $r = Invoke-G $c ((Get-Com $c $l2.serial) + @('--lease', 'r2', '--token', $l2.token, '--', 'shell', 'svc wifi enable'))
    Test-Result 'W11 phone 2 holds no window, so even its own lease gets 89' ($r.rc -eq '89' -and (Get-Cmds $c).Count -eq 0) ('-> ' + $r.rc)
    $r = Invoke-G $c ((Get-Com $c) + @('--lease', 'r2', '--token', $l2.token, '--', 'shell', 'svc wifi enable'))
    Test-Result 'W11 another request cannot use the open window on phone 1: exit 89' ($r.rc -eq '89' -and (Get-Cmds $c).Count -eq 0) ('-> ' + $r.rc)
}
Invoke-Case 'W12' {
    $c = New-Case 'off'
    $r = Invoke-P $c @('shell', 'svc wifi enable') -Flags
    Test-Result 'W12 no window: svc wifi enable with --lease and --token stays 89 and names the reason' ($r.rc -eq '89' -and (Get-Cmds $c).Count -eq 0 -and $r.err.Contains('no Wi-Fi window is open')) ('-> ' + $r.rc + ' ' + $r.err.Trim())
    $r = Invoke-P $c @('shell', 'svc wifi enable')
    Test-Result 'W12 no window and no flags: exit 89' ($r.rc -eq '89' -and (Get-Cmds $c).Count -eq 0) ('-> ' + $r.rc)
    $null = Open-W $c '30'
    $r = Invoke-P $c @('shell', 'svc wifi enable')
    Test-Result 'W12 inside a window without --lease and --token: exit 89' ($r.rc -eq '89' -and (Get-Cmds $c).Count -eq 0) ('-> ' + $r.rc)
    $null = Close-W $c
    $r = Invoke-P $c @('shell', 'svc wifi enable') -Flags
    Test-Result 'W12 after the window is closed: exit 89 again' ($r.rc -eq '89' -and (Get-Cmds $c).Count -eq 0) ('-> ' + $r.rc)
}
Invoke-Case 'W13' {
    $c = New-Case 'off'
    $null = Open-W $c '30'
    Age-Window $c 31
    $r = Invoke-P $c $getprop
    $cmds = Get-Cmds $c
    Test-Result 'W13 an ended window is restored before the call: svc wifi disable, a read-back, then the call' ($r.rc -eq '0' -and (Test-CallsText $cmds @('shell svc wifi disable', 'shell settings get global wifi_on', 'shell getprop ro.product.model'))) ('-> ' + $r.rc + ' calls=' + ($cmds -join ' | '))
    Test-Result 'W13 the record is cleared and Wi-Fi reads off' ($null -eq (Get-Rec $c) -and (Get-WifiOn $c) -eq '0' -and (Get-LogText $c).Contains('WIFI-WINDOW restore-after-end request=r1 prior=off')) ''
    $c = New-Case 'on'
    $null = Open-W $c '30'
    Age-Window $c 31
    $r = Invoke-P $c $getprop
    Test-Result 'W13 a window opened over Wi-Fi on restores on' ($r.rc -eq '0' -and (Get-Cmds $c)[0] -eq 'shell svc wifi enable' -and (Get-WifiOn $c) -eq '1' -and $null -eq (Get-Rec $c)) ''
    $c = New-Case 'off'
    $null = Open-W $c '30'
    Age-Window $c 31
    $r = Invoke-G $c (@('net-status') + (Get-Com $c))
    Test-Result 'W13 the restore also runs before a non-plain verb (net-status; its own dumpsys read is unknown under the fake, so exit 4)' ($r.rc -eq '4' -and (Get-Cmds $c)[0] -eq 'shell svc wifi disable' -and $null -eq (Get-Rec $c)) ('-> ' + $r.rc)
}
Invoke-Case 'W14' {
    $c = New-Case 'off'
    $null = Open-W $c '30'
    Age-Lease $c 'r1' ($leaseTtlMs + 60000)
    $rec = Get-Rec $c
    $r = Invoke-P $c $getprop
    $cmds = Get-Cmds $c
    Test-Result 'W14 a lapsed lease ends the window even with its end in the future: restore first, then the call' ($r.rc -eq '0' -and ([long]$rec.endsAt -gt [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()) -and (Test-CallsText $cmds @('shell svc wifi disable', 'shell settings get global wifi_on', 'shell getprop ro.product.model')) -and $null -eq (Get-Rec $c) -and (Get-LogText $c).Contains('restore-after-lapse')) ('-> ' + $r.rc + ' calls=' + ($cmds -join ' | '))
}
Invoke-Case 'W15' {
    # prior off
    $c = New-Case 'off'
    $null = Open-W $c '30'
    $r = Close-W $c
    Test-Result 'W15 close (prior off): exit 0, svc wifi disable, read back, record cleared, logged as close' ($r.rc -eq '0' -and (Get-Cmds $c)[0] -eq 'shell svc wifi disable' -and (Get-WifiOn $c) -eq '0' -and $null -eq (Get-Rec $c) -and (Get-LogText $c).Contains('WIFI-WINDOW close request=r1 prior=off') -and -not (Get-LogText $c).Contains('close-after')) ('-> ' + $r.rc + ' ' + $r.out)
    # prior on
    $c = New-Case 'on'
    $null = Open-W $c '30'
    $r = Close-W $c
    Test-Result 'W15 close (prior on): exit 0, svc wifi enable, Wi-Fi reads on, record cleared' ($r.rc -eq '0' -and (Get-Cmds $c)[0] -eq 'shell svc wifi enable' -and (Get-WifiOn $c) -eq '1' -and $null -eq (Get-Rec $c)) ('-> ' + $r.rc)
    # wrong token, window open
    $c = New-Case 'off'
    $null = Open-W $c '30'
    $tok2 = 'wwtok-' + [guid]::NewGuid().ToString('N')
    $r = Close-W $c @{} 'r1' $tok2
    Test-Result 'W15 close with the wrong token: exit 87, nothing sent, the window stays' ($r.rc -eq '87' -and (Get-Cmds $c).Count -eq 0 -and $null -ne (Get-Rec $c) -and (Get-WifiOn $c) -eq '1') ('-> ' + $r.rc)
    $l2 = Add-Lease $c 'r2'
    $r = Close-W $c @{} 'r2' $l2.token
    Test-Result 'W15 close by another request with its own token: exit 87, the window stays' ($r.rc -eq '87' -and (Get-Cmds $c).Count -eq 0 -and $null -ne (Get-Rec $c)) ('-> ' + $r.rc)
    # wrong token, window ended: restored first, then 87
    Age-Window $c 31
    $r = Close-W $c @{} 'r1' $tok2
    Test-Result 'W15 close with the wrong token on an ended window: the window is restored first, then exit 87' ($r.rc -eq '87' -and (Get-Cmds $c)[0] -eq 'shell svc wifi disable' -and (Get-WifiOn $c) -eq '0' -and $null -eq (Get-Rec $c)) ('-> ' + $r.rc)
    # no record
    $r = Close-W $c
    Test-Result 'W15 close with no record: exit 86, nothing sent' ($r.rc -eq '86' -and (Get-Cmds $c).Count -eq 0) ('-> ' + $r.rc)
    # lapsed lease, right token
    $c = New-Case 'off'
    $null = Open-W $c '30'
    Age-Lease $c 'r1' ($leaseTtlMs + 60000)
    $r = Close-W $c
    Test-Result 'W15 close after the lease lapsed: exit 0, restored, logged as close-after-lapse' ($r.rc -eq '0' -and (Get-WifiOn $c) -eq '0' -and $null -eq (Get-Rec $c) -and (Get-LogText $c).Contains('WIFI-WINDOW close-after-lapse request=r1')) ('-> ' + $r.rc + ' ' + $r.err.Trim())
    # ended window, right token
    $c = New-Case 'off'
    $null = Open-W $c '30'
    Age-Window $c 31
    $r = Close-W $c
    Test-Result 'W15 close after the window ended: exit 0, restored, logged as close-after-end' ($r.rc -eq '0' -and (Get-WifiOn $c) -eq '0' -and $null -eq (Get-Rec $c) -and (Get-LogText $c).Contains('WIFI-WINDOW close-after-end request=r1') -and -not (Get-LogText $c).Contains('restore-after')) ('-> ' + $r.rc + ' ' + $r.err.Trim())
}
Invoke-Case 'W16' {
    $c = New-Case 'off'
    $null = Open-W $c '30'
    Age-Window $c 31
    $r = Invoke-P $c $getprop @{ FAKE_MODES = 'disable-noop' }
    Test-Result 'W16 a restore that does not read back: exit 88, the call is never sent, the record is kept' ($r.rc -eq '88' -and @((Get-Cmds $c) | Where-Object { $_ -match 'getprop' }).Count -eq 0 -and $null -ne (Get-Rec $c)) ('-> ' + $r.rc + ' ' + $r.err.Trim())
    $r = Invoke-P $c $getprop @{ FAKE_MODES = 'disable-noop' }
    Test-Result 'W16 the next call is refused the same way' ($r.rc -eq '88' -and @((Get-Cmds $c) | Where-Object { $_ -match 'getprop' }).Count -eq 0 -and $null -ne (Get-Rec $c)) ('-> ' + $r.rc)
    $r = Invoke-P $c $getprop
    Test-Result 'W16 once the phone reads back, the next call restores, clears and goes through' ($r.rc -eq '0' -and $null -eq (Get-Rec $c) -and (Get-WifiOn $c) -eq '0') ('-> ' + $r.rc)
}
Invoke-Case 'W17' {
    $c = New-Case 'off'
    $null = Open-W $c '30'
    $before = Get-Rec $c
    $r = Open-W $c '10'
    $after = Get-Rec $c
    Test-Result 'W17 open while a window is open: exit 86, no adb call, the first record unchanged' ($r.rc -eq '86' -and (Get-Cmds $c).Count -eq 0 -and $after.openedAt -eq $before.openedAt -and $after.endsAt -eq $before.endsAt) ('-> ' + $r.rc)
}
Invoke-Case 'W18' {
    $c = New-Case 'off'
    $r = Open-W $c '30' @{ FAKE_MODES = 'read-null' }
    Test-Result 'W18 the prior state cannot be read: exit 4, nothing enabled, no record' ($r.rc -eq '4' -and (Test-NoSvc $c) -and $null -eq (Get-Rec $c)) ('-> ' + $r.rc + ' ' + $r.err.Trim())
    $c = New-Case 'off'
    $r = Open-W $c '30' @{ FAKE_MODES = 'enable-noop' }
    $cmds = Get-Cmds $c
    $enableAt = [array]::IndexOf($cmds, 'shell svc wifi enable')
    $disableAt = [array]::IndexOf($cmds, 'shell svc wifi disable')
    Test-Result 'W18 Wi-Fi does not read back on: the prior state is restored, then exit 4, no record' ($r.rc -eq '4' -and $enableAt -ge 0 -and $disableAt -gt $enableAt -and (Get-WifiOn $c) -eq '0' -and $null -eq (Get-Rec $c)) ('-> ' + $r.rc + ' calls=' + ($cmds -join ' | '))
}
Invoke-Case 'W19' {
    $c = New-Case 'off'
    $null = Open-W $c '30'
    $rec = Get-Rec $c
    $s = $c.serial
    $bad = [ordered]@{
        'end = start + 61 min' = (@{ request = 'r1'; serial = $s; prior = 'off'; openedAt = 1000; endsAt = 3661000 } | ConvertTo-Json -Compress)
        'end before start'     = (@{ request = 'r1'; serial = $s; prior = 'off'; openedAt = 5000; endsAt = 4000 } | ConvertTo-Json -Compress)
        'an extra key'         = (@{ request = 'r1'; serial = $s; prior = 'off'; openedAt = 1000; endsAt = 2000; note = 'x' } | ConvertTo-Json -Compress)
        'a missing key'        = (@{ request = 'r1'; serial = $s; prior = 'off'; openedAt = 1000 } | ConvertTo-Json -Compress)
        'prior unknown'        = (@{ request = 'r1'; serial = $s; prior = 'maybe'; openedAt = 1000; endsAt = 2000 } | ConvertTo-Json -Compress)
        'another serial'       = (@{ request = 'r1'; serial = $pg[1]; prior = 'off'; openedAt = 1000; endsAt = 2000 } | ConvertTo-Json -Compress)
        'a text time'          = '{"request":"r1","serial":"' + $s + '","prior":"off","openedAt":"1000","endsAt":"2000"}'
        'null'                 = 'null'
    }
    foreach ($k in $bad.Keys) {
        $null = Invoke-State @('put-record', $c.root, $s, $bad[$k])
        $r = Invoke-P $c $getprop
        $r2 = Invoke-W $c 'status' @()
        Test-Result ('W19 a record with ' + $k + ': exit 88 on a plain call and on status, nothing sent') ($r.rc -eq '88' -and $r2.rc -eq '88' -and (Get-Cmds $c).Count -eq 0) ('-> ' + $r.rc + ' ' + $r2.rc)
    }
    $null = Invoke-State @('put-record', $c.root, $s, ($rec | ConvertTo-Json -Compress))
    $r = Invoke-P $c $getprop
    Test-Result 'W19 a repaired record is read again: the call goes through' ($r.rc -eq '0' -and (Get-Cmds $c).Count -eq 1) ('-> ' + $r.rc)
    $null = Invoke-State @('corrupt', $c.root)
    $r = Invoke-P $c $getprop
    Test-Result 'W19 an unparseable state file: exit 88, nothing sent' ($r.rc -eq '88' -and (Get-Cmds $c).Count -eq 0) ('-> ' + $r.rc)
}
Invoke-Case 'W20' {
    $c = New-Case 'off'
    $l2 = Add-Lease $c 'r2'
    Set-Content -LiteralPath $c.wifi -Value '0' -NoNewline
    $seen = @()
    $r = Open-W $c '30'; $seen += $r.out, $r.err
    $r = Invoke-W $c 'status' @() -Keep; $seen += $r.out, $r.err
    $r = Invoke-P $c @('shell', 'svc wifi enable') -Flags -Keep; $seen += $r.out, $r.err
    $r = Invoke-P $c @('shell', 'svc data enable') -Flags -Keep; $seen += $r.out, $r.err
    $r = Close-W $c @{} 'r1' $l2.token; $seen += $r.out, $r.err
    $r = Open-W $c '0'; $seen += $r.out, $r.err
    $r = Close-W $c; $seen += $r.out, $r.err
    $all = ($seen -join "`n") + (Get-LogText $c) + (Get-Content -Raw -LiteralPath (Join-Path $c.dir 'all-calls.txt')) + (Get-Content -Raw -LiteralPath $c.state)
    Test-Result 'W20 neither token appears in stdout, stderr, the log, the adb arguments or the state' (-not $all.Contains($c.token) -and -not $all.Contains($l2.token) -and $all.Contains('WIFI-WINDOW open request=r1')) ''
}
Invoke-Case 'W21' {
    $c = New-Case 'off'
    $null = Invoke-State @('lock', $c.root)
    $r = Open-W $c '30'
    $held = Get-Cmds $c
    $null = Invoke-State @('unlock', $c.root)
    Test-Result 'W21 the state lock is held: exit 88 and svc wifi enable is never sent, no record' ($r.rc -eq '88' -and @($held | Where-Object { $_ -match 'svc wifi enable' }).Count -eq 0 -and $null -eq (Get-Rec $c)) ('-> ' + $r.rc + ' ' + $r.err.Trim())
    $r = Open-W $c '30'
    Test-Result 'W21 with the lock free the same open succeeds' ($r.rc -eq '0' -and $null -ne (Get-Rec $c)) ('-> ' + $r.rc)
}
Invoke-Case 'W22' {
    $c = New-Case 'off'
    $null = Invoke-State @('marker-off', $c.root)
    $r = Open-W $c '30'
    Test-Result 'W22 the lease root controller lacks the release-check marker: open exits 87, no adb call, no record' ($r.rc -eq '87' -and (Get-Cmds $c).Count -eq 0 -and $null -eq (Get-Rec $c)) ('-> ' + $r.rc + ' ' + $r.err.Trim())
}
Invoke-Case 'W23' {
    $c = New-Case 'off'
    $r = Open-W $c '30' @{ FAKE_MODES = 'clear-record-on-enable' }
    $cmds = Get-Cmds $c
    $enableAt = [array]::IndexOf($cmds, 'shell svc wifi enable')
    $disableAt = [array]::IndexOf($cmds, 'shell svc wifi disable')
    Test-Result 'W23 the record is cleared during the enable call: the prior state is restored, then exit 86' ($r.rc -eq '86' -and $enableAt -ge 0 -and $disableAt -gt $enableAt -and (Get-WifiOn $c) -eq '0' -and $null -eq (Get-Rec $c)) ('-> ' + $r.rc + ' calls=' + ($cmds -join ' | '))
    $c = New-Case 'off'
    $null = Open-W $c '30'
    $r = Invoke-P $c @('shell', 'svc wifi enable') -Flags @{ FAKE_MODES = 'clear-record-on-enable' }
    Test-Result 'W23 the same through the plain svc wifi enable inside a window: restored, exit 86' ($r.rc -eq '86' -and (Get-WifiOn $c) -eq '0') ('-> ' + $r.rc)
    # A concurrent close that also leaves the phone on: the record is gone, so the 88 text must not say it is kept.
    $c = New-Case 'off'
    $r = Open-W $c '30' @{ FAKE_MODES = 'clear-record-on-enable,disable-noop' }
    Test-Result 'W23 the record is cleared during the enable call and the restore does not read back: exit 88 with a message that says the record is gone, not kept' ($r.rc -eq '88' -and $r.err.Contains('is gone') -and $r.err.Contains('stop and hand back') -and -not $r.err.Contains('record is kept') -and $null -eq (Get-Rec $c) -and (Get-WifiOn $c) -eq '1') ('-> ' + $r.rc + ' ' + $r.err.Trim())
}
Invoke-Case 'W24' {
    # A scratch tree holding copies of the guard and the controller, with no .git: its default root is the tree itself.
    $c = New-Case 'off'
    $null = Open-W $c '30'
    Age-Window $c 31
    $tree = New-Tree 'SeamTree24'
    Copy-Item -LiteralPath $c.state -Destination (Join-Path $tree 'Agents/Workflow-State.json')
    $stateFile = Join-Path $tree 'Agents/Workflow-State.json'
    $hash = (Get-FileHash -LiteralPath $stateFile).Hash
    $treeGuard = Join-Path $tree 'Agents/Tools/device-guard/adbg.mjs'
    Set-FakeEnv $c @{ ADBG_WORKFLOW_ROOT = $null }
    Remove-Item -LiteralPath $c.calls -ErrorAction SilentlyContinue
    $null = & node $treeGuard '--serial' $c.serial '--log' $c.log '--' @getprop 2>$errFile
    $rc = [string]$LASTEXITCODE
    $cmds = Get-Cmds $c
    Test-Result 'W24 with only the fake set the guard never reads the default root: the call runs, no svc, the state bytes are identical' ($rc -eq '0' -and (Test-CallsText $cmds @('shell getprop ro.product.model')) -and (Get-FileHash -LiteralPath $stateFile).Hash -eq $hash) ('-> ' + $rc + ' calls=' + ($cmds -join ' | '))
}
Invoke-Case 'W25' {
    $c = New-Case 'off'
    $tree = New-Tree 'SeamTree25'
    $treeGuard = Join-Path $tree 'Agents/Tools/device-guard/adbg.mjs'
    Copy-Item -LiteralPath $c.state -Destination (Join-Path $tree 'Agents/Workflow-State.json')
    foreach ($variant in @(@('the default root', $tree), @('the default root in lower case', $tree.ToLowerInvariant()), @('the default root with a trailing separator', ($tree + '\')), @('a missing directory', (Join-Path $testDir 'no-such-seam')))) {
        $r = Invoke-G $c (@('--serial', $c.serial, '--log', $c.log, '--') + $getprop) @{ ADBG_WORKFLOW_ROOT = $variant[1] } -Guard $treeGuard
        Test-Result ('W25 ADBG_WORKFLOW_ROOT = ' + $variant[0] + ': exit 2, no adb call') ($r.rc -eq '2' -and (Get-Cmds $c).Count -eq 0) ('-> ' + $r.rc + ' ' + $r.err.Trim())
    }
    # The same directory through the administrative share: realpath keeps the UNC spelling, so only the file identity names it.
    $unc = if ($tree -match '^([A-Za-z]):\\(.*)$') { '\\localhost\' + $Matches[1].ToUpperInvariant() + '$\' + $Matches[2] } else { '' }
    if ($unc -ne '' -and (Test-Path -LiteralPath $unc)) {
        $r = Invoke-G $c (@('--serial', $c.serial, '--log', $c.log, '--') + $getprop) @{ ADBG_WORKFLOW_ROOT = $unc } -Guard $treeGuard
        Test-Result 'W25 ADBG_WORKFLOW_ROOT = the default root through a UNC administrative share: exit 2, no adb call' ($r.rc -eq '2' -and $r.err.Contains('live workflow root') -and (Get-Cmds $c).Count -eq 0) ('-> ' + $r.rc + ' ' + $r.err.Trim())
    } else {
        'skip W25 UNC alias row: the administrative share is not reachable on this machine'
    }
    $r = Invoke-G $c (@('--serial', $c.serial, '--log', $c.log, '--') + $getprop) @{} -Guard $treeGuard
    Test-Result 'W25 a fixture root that is not the default root is accepted' ($r.rc -eq '0' -and (Get-Cmds $c).Count -eq 1) ('-> ' + $r.rc)
    $r = Invoke-G $c (@('wifi-window', 'status') + (Get-Com $c)) @{ ADBG_WORKFLOW_ROOT = $null } -Guard $treeGuard
    Test-Result 'W25 a wifi-window verb under the fake without ADBG_WORKFLOW_ROOT: exit 2, no adb call' ($r.rc -eq '2' -and $r.err.Contains('ADBG_WORKFLOW_ROOT') -and (Get-Cmds $c).Count -eq 0) ('-> ' + $r.rc + ' ' + $r.err.Trim())
    $r = Invoke-G $c ((Get-Com $c) + @('--lease', 'r1', '--token', $c.token, '--') + $getprop) @{ ADBG_WORKFLOW_ROOT = $null } -Guard $treeGuard
    Test-Result 'W25 --lease and --token under the fake without ADBG_WORKFLOW_ROOT: exit 2, no adb call' ($r.rc -eq '2' -and (Get-Cmds $c).Count -eq 0) ('-> ' + $r.rc)
}
Invoke-Case 'W26' {
    $c = New-Case 'off'
    $tree = New-Tree 'SeamTree26'
    $treeGuard = Join-Path $tree 'Agents/Tools/device-guard/adbg.mjs'
    $ctlCopy = Join-Path $tree '.claude/scripts/workflow-control.mjs'
    $r = Invoke-P $c $getprop -Guard $treeGuard
    Test-Result 'W26 control: the intact scratch controller lets the call through' ($r.rc -eq '0' -and (Get-Cmds $c).Count -eq 1) ('-> ' + $r.rc)
    $text = Get-Content -Raw -LiteralPath $ctlCopy
    Set-Content -LiteralPath $ctlCopy -Value $text.Replace('export function wifiWindowFor', 'function wifiWindowForX') -NoNewline
    $r = Invoke-P $c $getprop -Guard $treeGuard
    Test-Result 'W26 a controller without wifiWindowFor: exit 88 on a playground call, no adb call' ($r.rc -eq '88' -and (Get-Cmds $c).Count -eq 0) ('-> ' + $r.rc + ' ' + $r.err.Trim())
    Set-Content -LiteralPath $ctlCopy -Value ($text + "`nexport const = ;`n") -NoNewline
    $r = Invoke-P $c $getprop -Guard $treeGuard
    Test-Result 'W26 a controller that does not load: exit 88 on a playground call, no adb call' ($r.rc -eq '88' -and (Get-Cmds $c).Count -eq 0) ('-> ' + $r.rc)
    $r = Invoke-G $c (@('--serial', 'R54WA00L3WH', '--log', $c.log, '--') + $keyevent) @{} -Guard $treeGuard
    Test-Result 'W26 a non-playground serial never imports the controller: still exit 95' ($r.rc -eq '95' -and (Get-Cmds $c).Count -eq 0) ('-> ' + $r.rc)
}
# The DocumentsUI tree and dialog dumps of the merged confirm form, and the fake-adb variables that serve them.
function New-PickFixture($c) {
    $dui = 'com.android.documentsui'
    $attrs = 'content-desc="" checkable="false" checked="false" clickable="false" enabled="true" focusable="false" focused="false" scrollable="false" long-clickable="false" password="false" selected="false"'
    function N([string]$text, [string]$rid, [string]$cls, [string]$b, [string]$kids = '', [int]$idx = 0, [switch]$Leaf) {
        $s = '<node index="' + $idx + '" text="' + $text + '" resource-id="' + $rid + '" class="' + $cls + '" package="' + $dui + '" ' + $attrs + ' bounds="' + $b + '"'
        if ($Leaf) { $s + ' />' } else { $s + '>' + $kids + '</node>' }
    }
    function Write-Dump([string]$name, [string]$body) {
        $path = Join-Path $c.dir ($name + '.xml')
        [IO.File]::WriteAllText($path, "<?xml version='1.0' encoding='UTF-8' standalone='yes' ?><hierarchy rotation=""0"">" + $body + '</hierarchy>', (New-Object System.Text.UTF8Encoding($false)))
        $path
    }
    $folder = 'adbg-synth-x'
    $label = "'" + $folder.ToUpperInvariant() + "'" + [string][char]0xC744 + ' ' + [string][char]0xC120 + [string][char]0xD0DD
    $title = N $folder 'android:id/title' 'android.widget.TextView' '[210,111][766,182]' -Leaf
    $bc = N '' ($dui + ':id/dropdown_breadcrumb') 'android.widget.Spinner' '[210,84][787,210]' (N '' '' 'android.widget.LinearLayout' '[210,111][787,182]' $title) 1
    $toolbar = N '' ($dui + ':id/toolbar') 'android.view.ViewGroup' '[21,84][1059,210]' $bc 1
    $row = N '' ($dui + ':id/item_root') 'android.widget.LinearLayout' '[0,389][1080,578]' (N 'sub1' 'android:id/title' 'android.widget.TextView' '[189,450][295,517]' -Leaf)
    $dirList = N '' ($dui + ':id/dir_list') 'androidx.recyclerview.widget.RecyclerView' '[0,63][1080,2094]' $row
    $btn = N $label 'android:id/button1' 'android.widget.Button' '[37,1964][1043,2094]' -Leaf
    $save = N '' ($dui + ':id/container_save') 'android.view.ViewGroup' '[0,1964][1080,2094]' (N '' '' 'android.widget.LinearLayout' '[0,1964][1080,2094]' $btn) 2
    $drawer = N '' ($dui + ':id/drawer_layout') 'androidx.drawerlayout.widget.DrawerLayout' '[0,63][1080,2094]' ((N '' '' 'android.view.ViewGroup' '[0,63][1080,2094]' ($toolbar + $dirList)) + $save)
    $tree = Write-Dump 'tree' (N '' ($dui + ':id/action_bar_root') 'android.widget.FrameLayout' '[0,0][1080,2094]' (N '' ($dui + ':id/content') 'android.widget.FrameLayout' '[0,0][1080,2094]' $drawer))
    $at = N 'UNIQTITLE9931' ($dui + ':id/alertTitle') 'android.widget.TextView' '[126,1638][953,1760]' -Leaf
    $top = N '' ($dui + ':id/topPanel') 'android.widget.LinearLayout' '[63,1591][1016,1781]' (N '' ($dui + ':id/title_template') 'android.widget.LinearLayout' '[63,1591][1016,1760]' $at)
    $msg = N 'UNIQMSG7742' 'android:id/message' 'android.widget.TextView' '[63,1781][1016,1922]' -Leaf
    $contentPanel = N '' ($dui + ':id/contentPanel') 'android.widget.FrameLayout' '[63,1781][1016,1922]' (N '' ($dui + ':id/scrollView') 'android.widget.ScrollView' '[63,1781][1016,1922]' (N '' '' 'android.widget.LinearLayout' '[63,1781][1016,1922]' $msg)) 1
    $b2 = N 'Deny' 'android:id/button2' 'android.widget.Button' '[638,1927][806,2057]' -Leaf
    $b1 = N 'Allow' 'android:id/button1' 'android.widget.Button' '[827,1927][995,2057]' -idx 1 -Leaf
    $panel = N '' ($dui + ':id/buttonPanel') 'android.widget.ScrollView' '[63,1922][1016,2062]' (N '' '' 'android.widget.LinearLayout' '[63,1922][1016,2062]' ($b2 + $b1)) 2
    $parent = N '' ($dui + ':id/parentPanel') 'androidx.appcompat.widget.LinearLayoutCompat' '[63,1591][1016,2062]' ($top + $contentPanel + $panel)
    $allow = Write-Dump 'allow' (N '' ($dui + ':id/action_bar_root') 'android.widget.FrameLayout' '[63,1591][1016,2062]' (N '' 'android:id/content' 'android.widget.FrameLayout' '[63,1591][1016,2062]' $parent))
    $seq = '["' + ($tree -replace '\\', '/') + '","' + ($allow -replace '\\', '/') + '"]'
    $pickEnv = @{ FAKE_PICK = '1'; FAKE_PIDS = '{"com.android.documentsui":5151}'; FAKE_ADJ = '{"5151":0}'; FAKE_DUMP_SEQ = $seq }
    $pickEnv
}
Invoke-Case 'W27' {
    # The merged confirm form (PR 1) with no record: the idle preflight writes no line and makes no adb call of its own.
    $c = New-Case 'off'
    $folder = 'adbg-synth-x'
    $pickEnv = New-PickFixture $c
    $st = Join-Path $c.dir 'state-27.json'
    $confirm = @('pick') + (Get-Com $c) + @('--state', $st, '--confirm', 'folder', '--folder', $folder)
    $r = Invoke-G $c $confirm $pickEnv
    # The guard names each device dump file after its pid and the clock; everything else in the call list must agree.
    $withRoot = @(Get-Content -LiteralPath $c.calls | ForEach-Object { $_ -replace 'adbg-pick-\d+-\d+\.xml', 'adbg-pick-DUMP.xml' })
    $logWith = Get-LogText $c
    Remove-Item -LiteralPath $c.log, $st -ErrorAction SilentlyContinue
    $r2 = Invoke-G $c $confirm ($pickEnv + @{ ADBG_WORKFLOW_ROOT = $null })
    $without = @(Get-Content -LiteralPath $c.calls | ForEach-Object { $_ -replace 'adbg-pick-\d+-\d+\.xml', 'adbg-pick-DUMP.xml' })
    $firstDiff = @(0..([Math]::Max($withRoot.Count, $without.Count) - 1) | Where-Object { $withRoot[$_] -ne $without[$_] } | ForEach-Object { '#' + $_ + ' [' + $withRoot[$_] + '] vs [' + $without[$_] + ']' })
    Test-Result 'W27 no record, merged confirm form: exit 0 with the same adb calls as a run that has no window state at all' ($r.rc -eq '0' -and $r2.rc -eq '0' -and $withRoot.Count -gt 3 -and $firstDiff.Count -eq 0) ('-> ' + $r.rc + ' ' + $r2.rc + ' calls=' + $withRoot.Count + '/' + $without.Count + ' ' + ($firstDiff | Select-Object -First 1))
    Test-Result 'W27 the idle preflight writes no WIFI-WINDOW line' (-not $logWith.Contains('WIFI-WINDOW') -and $logWith.Contains('done; app-level grant only')) ''
}
Invoke-Case 'W28' {
    # An ended record on the phone, then the merged confirm call: the preflight restores first and the confirm still runs to the allow tap.
    $c = New-Case 'off'
    $null = Open-W $c '30'
    Age-Window $c 31
    $pickEnv = New-PickFixture $c
    $st = Join-Path $c.dir 'state-28.json'
    $r = Invoke-G $c (@('pick') + (Get-Com $c) + @('--state', $st, '--confirm', 'folder', '--folder', 'adbg-synth-x')) $pickEnv
    $cmds = Get-Cmds $c
    $taps = @($cmds | Where-Object { $_ -match '^shell input tap ' })
    $log = Get-LogText $c
    Test-Result 'W28 an ended window before the merged confirm call: the restore and its read-back come first, the record is cleared and Wi-Fi reads 0, then the tree tap and the allow tap, exit 0' ($r.rc -eq '0' -and $cmds.Count -gt 3 -and $cmds[0] -eq 'shell svc wifi disable' -and $cmds[1] -eq 'shell settings get global wifi_on' -and $null -eq (Get-Rec $c) -and (Get-WifiOn $c) -eq '0' -and $taps.Count -eq 2 -and $taps[0] -eq 'shell input tap 540 2029' -and $taps[1] -eq 'shell input tap 911 1992' -and [array]::IndexOf($cmds, $taps[0]) -gt 1 -and $log.Contains('WIFI-WINDOW restored request=r1 prior=off record=cleared') -and $log.Contains('done; app-level grant only')) ('-> ' + $r.rc + ' calls=' + ($cmds -join ' | '))
}
Invoke-Case 'W31' {
    # The screencap form skips the playground profile block, so the flag refusal has its own test.
    $c = New-Case 'off'
    $null = Open-W $c '30'
    $png = Join-Path $c.dir 'shot.png'
    $r = Invoke-G $c ((Get-Com $c) + @('--lease', $c.request, '--token', $c.token, '--out', $png, '--', 'exec-out', 'screencap', '-p'))
    Test-Result 'W31 --lease and --token on the screencap form: exit 2, nothing sent, no capture written' ($r.rc -eq '2' -and (Get-Cmds $c).Count -eq 0 -and -not (Test-Path -LiteralPath $png)) ('-> ' + $r.rc + ' calls=' + ((Get-Cmds $c) -join ' | '))
}
Invoke-Case 'W29' {
    # Two guard calls find the same ended record at once. The fake holds the first one's read-back until the second one has sent its
    # restore, and holds the second one's read-back until the first has cleared the record.
    $c = New-Case 'off'
    $null = Open-W $c '30'
    Age-Window $c 31
    $callsA = Join-Path $c.dir 'calls-a.txt'; $callsB = Join-Path $c.dir 'calls-b.txt'
    $logA = Join-Path $c.dir 'log-a.txt'; $logB = Join-Path $c.dir 'log-b.txt'
    function Start-Guard([string]$calls, [string]$logFile, [hashtable]$fx) {
        Set-FakeEnv $c (@{ FAKE_CALLS = $calls; ADBG_WIFI_READBACK_S = '15' } + $fx)
        $argList = @('"' + $GuardPath + '"', '--serial', $c.serial, '--log', ('"' + $logFile + '"'), '--', 'shell', 'getprop', 'ro.product.model')
        Start-Process -FilePath node -ArgumentList $argList -PassThru -NoNewWindow -RedirectStandardOutput (Join-Path $c.dir ([IO.Path]::GetFileName($calls) + '.out')) -RedirectStandardError (Join-Path $c.dir ([IO.Path]::GetFileName($calls) + '.err'))
    }
    $pa = Start-Guard $callsA $logA @{ FAKE_WAIT_OTHER_SVC = $callsB }
    $deadline = (Get-Date).AddSeconds(20)
    while ((Get-Date) -lt $deadline -and -not ((Test-Path -LiteralPath $callsA) -and (Get-Content -Raw -LiteralPath $callsA).Contains('svc wifi'))) { Start-Sleep -Milliseconds 100 }
    $pb = Start-Guard $callsB $logB @{ FAKE_WAIT_RECORD_GONE = '1' }
    $okA = $pa.WaitForExit(60000); $okB = $pb.WaitForExit(60000)
    Test-Result 'W29 two restores of one ended record in parallel: both exit 0, the second finds the record already cleared' ($okA -and $okB -and $pa.ExitCode -eq 0 -and $pb.ExitCode -eq 0 -and $null -eq (Get-Rec $c) -and (Get-WifiOn $c) -eq '0') ('exits=' + $pa.ExitCode + ',' + $pb.ExitCode)
}

foreach ($n in $envNames) { Remove-Item -LiteralPath ('Env:' + $n) -ErrorAction SilentlyContinue }
Remove-Item -LiteralPath $testDir -Recurse -Force -ErrorAction SilentlyContinue
'failures=' + $script:failures
exit $script:failures
