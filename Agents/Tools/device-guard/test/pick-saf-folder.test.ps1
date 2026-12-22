# Fake-adb cases for adbg `pick --confirm folder` (#2436, MC-14172, MC-14177, MC-14179), the protected-node rule (PNR) on every pick locate,
# `--wait-s` and `pick --name allow`. One guard call presses "Use this folder", re-reads the screen, proves the Allow dialog and presses Allow;
# after the tree tap any failed check ends in an abort (exit 85, no Allow). The dumps are synthetic, shaped like the measured DocumentsUI dumps:
# one line, nested parents, self-closing leaves, the dumper's attribute order, ids, classes, packages and bounds.
# Usage: pwsh -File pick-saf-folder.test.ps1 -GuardPath <adbg.mjs> [-Only <regex of case ids, e.g. 'FA3|N1'>]
param([Parameter(Mandatory = $true)][string]$GuardPath, [string]$Only = '')
$PSNativeCommandArgumentPassing = 'Standard'
$testDir = Join-Path ([IO.Path]::GetTempPath()) ('adbg-test-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $testDir | Out-Null
$fake = Join-Path (Join-Path $PSScriptRoot 'lib') 'fake-pick.mjs'
$calls = Join-Path $testDir 'calls.txt'
$env:ADBG_FAKE_ADB_SCRIPT = $fake
$env:FAKE_CALLS = $calls
# Every guard spawn goes through the stand-in adb; never run a case where it is not in place.
if (-not (Test-Path -LiteralPath $env:ADBG_FAKE_ADB_SCRIPT)) { throw 'the fake adb is missing: refusing to run' }
$log = Join-Path $testDir 'log.txt'
$st = Join-Path $testDir 'state.json'
$errFile = Join-Path $testDir 'err.txt'
$script:failures = 0
$pg = @('29f3cde9193f7ece', '2ac80128013f7ece')
$pkg = 'io.github.yor42.risutanium'
$dui = 'com.android.documentsui'
$knobs = @('FAKE_PIDS', 'FAKE_ADJ', 'FAKE_ADJ_AFTER', 'FAKE_PROBE_SEQ', 'FAKE_DUMP', 'FAKE_DUMP_SEQ', 'FAKE_DUMP_EXIT', 'FAKE_DUMP_EXIT_SEQ', 'FAKE_DUMP_SLEEP_MS', 'FAKE_RM_FAILED_DUMP', 'FAKE_GREP_ERROR', 'FAKE_GREP_ERROR_DUMP', 'FAKE_DROP_B', 'FAKE_LOG_BREAK', 'FAKE_LOG_BREAK_TAP', 'FAKE_TAP_EXIT', 'FAKE_LOG_INJECT')
function Want([string]$id) { $Only -eq '' -or $id -match ('^(' + $Only + ')') }
function Test-Result([string]$label, [bool]$pass, [string]$detail) {
    if (-not $pass) { $script:failures++ }
    ($(if ($pass) { 'ok  ' } else { 'FAIL' })) + ' ' + $label + ' ' + $detail
}
function ConvertTo-Json1($value) { ConvertTo-Json -Compress -InputObject $value }
function Get-Calls { if (Test-Path $calls) { , @(Get-Content $calls) } else { , @() } }
function Reset-Calls { if (Test-Path $calls) { Remove-Item $calls } }
function Get-LogText { if (Test-Path -PathType Leaf $log) { Get-Content $log -Raw } else { '' } }
function Get-State { if (Test-Path $st) { Get-Content $st -Raw | ConvertFrom-Json } else { $null } }
function Test-Locked { $s = Get-State; [bool]($s -and $s.pickLocked) }
function Get-PickErrors { $s = Get-State; if ($s) { [int]$s.pickErrors } else { 0 } }
function Reset-Run {
    Reset-Calls
    if (Test-Path -PathType Container $log) { Remove-Item -Recurse -Force $log }
    Remove-Item $log -ErrorAction SilentlyContinue
    Remove-Item $st -ErrorAction SilentlyContinue
}
function Count-Calls([string]$pattern) { @((Get-Calls) | Where-Object { $_ -match $pattern }).Count }
function Get-Dumps { Count-Calls 'uiautomator dump' }
function Get-TapCalls { , @((Get-Calls) | Where-Object { $_ -match '"input","tap"' }) }
function Get-Backs { Count-Calls 'KEYCODE_BACK' }
function Tap-Args([string]$ser, [string]$x, [string]$y) { '["-s","' + $ser + '","shell","input","tap","' + $x + '","' + $y + '"]' }

# One guard call. The fake's knobs come from $fakeEnv (all others are cleared); the picker is in front unless the case says otherwise.
$frontDui = @{ $dui = 5151 }
$adjDui = @{ '5151' = 0 }
function Invoke-Guard([string[]]$guardArgs, [hashtable]$fakeEnv = @{}) {
    foreach ($k in $knobs) { Remove-Item Env:$k -ErrorAction SilentlyContinue }
    $env:FAKE_PIDS = ConvertTo-Json1 $frontDui
    $env:FAKE_ADJ = ConvertTo-Json1 $adjDui
    foreach ($k in $fakeEnv.Keys) { Set-Item -Path ('Env:' + $k) -Value $fakeEnv[$k] }
    $out = (& node $GuardPath @guardArgs 2>$errFile) -join "`n"
    $err = if (Test-Path $errFile) { Get-Content $errFile -Raw } else { '' }
    [pscustomobject]@{ rc = [string]$LASTEXITCODE; out = $out; err = [string]$err }
}
function Get-Common([string]$ser) { @('--serial', $ser, '--log', $log, '--state', $st) }
function Invoke-Pick([string]$ser, [string[]]$pickArgs, [string]$fx, [hashtable]$fakeEnv = @{}, [switch]$Keep) {
    if (-not $Keep) { Reset-Run } else { Reset-Calls }
    $fakeEnv['FAKE_DUMP'] = $fx
    Invoke-Guard (@('pick') + (Get-Common $ser) + $pickArgs) $fakeEnv
}
# The confirm form over a dump sequence (the last fixture repeats).
function Invoke-Confirm([string]$folder, [string[]]$seq, [hashtable]$fakeEnv = @{}, [string[]]$more = @(), [string]$ser = $pg[0], [switch]$Keep) {
    if (-not $Keep) { Reset-Run } else { Reset-Calls }
    $fakeEnv['FAKE_DUMP_SEQ'] = ConvertTo-Json1 @($seq)
    Invoke-Guard (@('pick') + (Get-Common $ser) + @('--confirm', 'folder', '--folder', $folder) + $more) $fakeEnv
}
function Invoke-Gesture([string]$verb, [string]$ser, [string[]]$more = @()) {
    Reset-Calls
    Invoke-Guard (@($verb) + (Get-Common $ser) + @('--max-age', '10') + $more)
}
$gestures = [ordered]@{
    'tap'      = @()
    'tap-home' = @('--delay-ms', '100')
    'hold'     = @('--duration-ms', '800', '--own-package', $pkg)
    'swipe'    = @('--dx', '0', '--dy', '300', '--duration-ms', '300', '--own-package', $pkg)
}

# ---- fixtures: synthetic dumps shaped like the measured ones ----
$script:PK = $dui
$attrs = 'content-desc="" checkable="false" checked="false" clickable="false" enabled="true" focusable="false" focused="false" scrollable="false" long-clickable="false" password="false" selected="false"'
function N([string]$text, [string]$rid, [string]$cls, [string]$b, [string]$kids = '', [int]$idx = 0, [switch]$Leaf) {
    $s = '<node index="' + $idx + '" text="' + $text + '" resource-id="' + $rid + '" class="' + $cls + '" package="' + $script:PK + '" ' + $attrs + ' bounds="' + $b + '"'
    if ($Leaf) { $s + ' />' } else { $s + '>' + $kids + '</node>' }
}
function Write-Dump([string]$name, [string]$body) {
    $path = Join-Path $testDir ($name + '.xml')
    $xml = "<?xml version='1.0' encoding='UTF-8' standalone='yes' ?><hierarchy rotation=""0"">" + $body + '</hierarchy>'
    [IO.File]::WriteAllText($path, $xml, (New-Object System.Text.UTF8Encoding($false)))
    $path
}
# The tree picker: breadcrumb $crumb, the save bar's confirm button labelled $label (a quoted upper-case name plus a localized tail).
function Get-TreeBody([string]$crumb, [string]$label, [string]$extraList = '', [string]$extraRoot = '', [string]$saveKids = '', [switch]$NoSave, [switch]$ButtonOutside) {
    $d = $dui
    $title = N $crumb 'android:id/title' 'android.widget.TextView' '[210,111][766,182]' -Leaf
    $bc = N '' ($d + ':id/dropdown_breadcrumb') 'android.widget.Spinner' '[210,84][787,210]' (N '' '' 'android.widget.LinearLayout' '[210,111][787,182]' $title) 1
    $toolbar = N '' ($d + ':id/toolbar') 'android.view.ViewGroup' '[21,84][1059,210]' $bc 1
    $row = N '' ($d + ':id/item_root') 'android.widget.LinearLayout' '[0,389][1080,578]' (N 'sub1' 'android:id/title' 'android.widget.TextView' '[189,450][295,517]' -Leaf)
    $dirList = N '' ($d + ':id/dir_list') 'androidx.recyclerview.widget.RecyclerView' '[0,63][1080,2094]' ($row + $extraList)
    $btn = N $label 'android:id/button1' 'android.widget.Button' '[37,1964][1043,2094]' -Leaf
    $save = ''
    if (-not $NoSave) {
        $inner = if ($ButtonOutside) { N '' '' 'android.widget.LinearLayout' '[0,1964][1080,2094]' $saveKids } else { N '' '' 'android.widget.LinearLayout' '[0,1964][1080,2094]' ($btn + $saveKids) }
        $save = N '' ($d + ':id/container_save') 'android.view.ViewGroup' '[0,1964][1080,2094]' ($inner + $(if ($ButtonOutside) { $btn } else { '' })) 2
    }
    $drawer = N '' ($d + ':id/drawer_layout') 'androidx.drawerlayout.widget.DrawerLayout' '[0,63][1080,2094]' ((N '' '' 'android.view.ViewGroup' '[0,63][1080,2094]' ($toolbar + $dirList)) + $save)
    $content = N '' ($d + ':id/content') 'android.widget.FrameLayout' '[0,0][1080,2094]' $drawer
    N '' ($d + ':id/action_bar_root') 'android.widget.FrameLayout' '[0,0][1080,2094]' ($content + $extraRoot)
}
function New-Label([string]$name) { "'" + $name.ToUpperInvariant() + "'" + [string][char]0xC744 + ' ' + [string][char]0xC120 + [string][char]0xD0DD }
function New-Tree([string]$file, [string]$crumb, [string]$name, [string]$extraList = '', [string]$extraRoot = '', [string]$saveKids = '', [switch]$NoSave, [switch]$ButtonOutside) {
    Write-Dump $file (Get-TreeBody $crumb (New-Label $name) $extraList $extraRoot $saveKids -NoSave:$NoSave -ButtonOutside:$ButtonOutside)
}
# The Allow dialog over the picker.
function Get-AllowBody([string]$title = 'UNIQTITLE9931', [string]$msg = 'UNIQMSG7742', [string]$extraPanel = '', [string]$extraRoot = '', [string]$extraTitle = '', [string]$extraMsg = '', [switch]$NoTitle, [switch]$NoMessage, [switch]$Btn1Outside, [switch]$NoBtn1, [switch]$ClearPanelId, [switch]$TitleFirstId) {
    $d = $dui
    $at = ''
    if (-not $NoTitle) {
        $at = if ($TitleFirstId) { '<node index="0" resource-id="' + $d + ':id/alertTitle" text="' + $title + '" class="android.widget.TextView" package="' + $d + '" ' + $attrs + ' bounds="[126,1638][953,1760]" />' } else { N $title ($d + ':id/alertTitle') 'android.widget.TextView' '[126,1638][953,1760]' -Leaf }
    }
    $top = N '' ($d + ':id/topPanel') 'android.widget.LinearLayout' '[63,1591][1016,1781]' (N '' ($d + ':id/title_template') 'android.widget.LinearLayout' '[63,1591][1016,1760]' ($at + $extraTitle))
    $m = if ($NoMessage) { '' } else { N $msg 'android:id/message' 'android.widget.TextView' '[63,1781][1016,1922]' -Leaf }
    $contentPanel = N '' ($d + ':id/contentPanel') 'android.widget.FrameLayout' '[63,1781][1016,1922]' (N '' ($d + ':id/scrollView') 'android.widget.ScrollView' '[63,1781][1016,1922]' (N '' '' 'android.widget.LinearLayout' '[63,1781][1016,1922]' ($m + $extraMsg))) 1
    $b2 = N 'Deny' 'android:id/button2' 'android.widget.Button' '[638,1927][806,2057]' -Leaf
    $b1 = N 'Allow' 'android:id/button1' 'android.widget.Button' '[827,1927][995,2057]' -idx 1 -Leaf
    $panel = N '' $(if ($ClearPanelId) { '' } else { $d + ':id/buttonPanel' }) 'android.widget.ScrollView' '[63,1922][1016,2062]' (N '' '' 'android.widget.LinearLayout' '[63,1922][1016,2062]' ($b2 + $(if ($NoBtn1 -or $Btn1Outside) { '' } else { $b1 }))) 2
    $parent = N '' ($d + ':id/parentPanel') 'androidx.appcompat.widget.LinearLayoutCompat' '[63,1591][1016,2062]' ($top + $contentPanel + $panel + $(if ($Btn1Outside) { $b1 } else { '' }) + $extraPanel)
    N '' ($d + ':id/action_bar_root') 'android.widget.FrameLayout' '[63,1591][1016,2062]' ((N '' 'android:id/content' 'android.widget.FrameLayout' '[63,1591][1016,2062]' $parent) + $extraRoot)
}
$F = 'adbg-synth-x'
$RS = 'RisuSafSelftest'
$fxTree = New-Tree 'tree' $F $F
$fxTreeS = New-Tree 'trees' $RS $RS
$fxAllow = Write-Dump 'allow' (Get-AllowBody)
# A localized, long title and message, and a title whose node lists resource-id before text (so the record cannot read it).
$longTitle = 'Tt' + [string][char]0xC120 + ('a' * 205)
$fxAllowEsc = Write-Dump 'allowesc' (Get-AllowBody -title $longTitle -msg ('m' + [string][char]0xD0DD))
$fxAllowMiss = Write-Dump 'allowmiss' (Get-AllowBody -TitleFirstId)
$fxSave = New-Tree 'save' $F $F -saveKids (N 'notes.bin' 'android:id/title' 'android.widget.EditText' '[100,300][1300,420]' -Leaf)
$fxChild = New-Tree 'child' 'sub1' $F 
$fxVolRoot = New-Tree 'volroot' 'Internal storage' 'Internal storage'
$fxDownload = New-Tree 'download' 'Download' 'Download' -extraList (N $RS 'android:id/title' 'android.widget.TextView' '[189,600][420,660]' -Leaf)
$fxOtherName = New-Tree 'othername' 'adbg-synth-other' 'adbg-synth-other'
# Hybrids: each defeats exactly one proof.
$fxH1 = New-Tree 'h1' 'Download' $RS -extraList (N $RS 'android:id/title' 'android.widget.TextView' '[189,600][420,660]' -Leaf)
$fxH2 = New-Tree 'h2' $F 'other'
$fxH3 = New-Tree 'h3' $F $F -ButtonOutside
$fxH4 = $fxSave
$fxH5a = New-Tree 'h5a' $F $F -extraRoot (N 'UNIQTITLE9931' ($dui + ':id/alertTitle') 'android.widget.TextView' '[126,1638][953,1760]' -Leaf)
$fxH5b = New-Tree 'h5b' $F $F -extraRoot (N '' ($dui + ':id/buttonPanel') 'android.widget.ScrollView' '[63,1922][1016,2062]' (N '' '' 'android.widget.LinearLayout' '[63,1922][1016,2062]' ''))
$script:PK = $pkg
$fxH10 = Write-Dump 'h10' (Get-TreeBody $F (New-Label $F))
$script:PK = $dui
$fxTwoTb = New-Tree 'twotb' $F $F -extraRoot ''
$twoSave = (Get-Content $fxTree -Raw) -replace '</hierarchy>', ((N '' ($dui + ':id/container_save') 'android.view.ViewGroup' '[0,1964][1080,2094]' (N '' '' 'android.widget.LinearLayout' '[0,1964][1080,2094]' (N (New-Label $F) 'android:id/button1' 'android.widget.Button' '[37,1964][1043,2094]' -Leaf)) 2) + '</hierarchy>')
[IO.File]::WriteAllText($fxTwoTb, $twoSave.TrimEnd(), (New-Object System.Text.UTF8Encoding($false)))
$fxH6a = Write-Dump 'h6a' (Get-AllowBody -extraRoot (N '' ($dui + ':id/container_save') 'android.view.ViewGroup' '[0,1964][1080,2094]' -Leaf))
$fxH6b = Write-Dump 'h6b' (Get-AllowBody -extraRoot (N '' ($dui + ':id/dropdown_breadcrumb') 'android.widget.Spinner' '[210,84][787,210]' -Leaf))
$fxH6c = Write-Dump 'h6c' (Get-AllowBody -extraRoot (N 'notes.bin' 'android:id/title' 'android.widget.EditText' '[100,300][1300,420]' -Leaf))
$fxH7 = Write-Dump 'h7' (Get-AllowBody -NoTitle)
$fxH8 = Write-Dump 'h8' (Get-AllowBody -NoMessage)
$fxH9 = Write-Dump 'h9' (Get-AllowBody -Btn1Outside)
$fxH11 = Write-Dump 'h11' (Get-AllowBody -NoBtn1)
$fxAllow2T = Write-Dump 'allow2t' (Get-AllowBody -extraTitle (N 'SECONDTITLE' ($dui + ':id/alertTitle') 'android.widget.TextView' '[126,1638][953,1760]' -Leaf))
$fxAllow2M = Write-Dump 'allow2m' (Get-AllowBody -extraMsg (N 'SECONDMSG' 'android:id/message' 'android.widget.TextView' '[63,1781][1016,1922]' -Leaf))
# A second, complete button panel (a second untitled dialog): the Allow bounds are then not exactly one line.
$secondPanel = N '' ($dui + ':id/buttonPanel') 'android.widget.ScrollView' '[63,1922][1016,2062]' (N '' '' 'android.widget.LinearLayout' '[63,1922][1016,2062]' ((N 'Deny' 'android:id/button2' 'android.widget.Button' '[638,1927][806,2057]' -Leaf) + (N 'Allow' 'android:id/button1' 'android.widget.Button' '[827,1927][995,2057]' -idx 1 -Leaf))) 2
$fxAllow2P = Write-Dump 'allow2p' (Get-AllowBody -extraPanel $secondPanel)
# Protected-node fixtures.
$fxHRow = New-Tree 'hrow' 'Download' $RS -extraList (N $RS 'android:id/title' 'android.widget.TextView' '[189,1990][420,2060]' -Leaf)
$fxHCs = New-Tree 'hcs' $F $F -extraList (N 'adbg-target' 'android:id/title' 'android.widget.TextView' '[0,1970][36,2090]' -Leaf)
$fxHPp = Write-Dump 'hpp' (Get-AllowBody -extraRoot (N 'adbg-synth-x' 'android:id/title' 'android.widget.TextView' '[70,1930][600,1960]' -Leaf))
$fxHB2 = Write-Dump 'hb2' (Get-AllowBody -NoBtn1 -ClearPanelId -extraRoot (N 'adbg-target' 'android:id/title' 'android.widget.TextView' '[650,1930][800,2050]' -Leaf))
$script:PK = $pkg
$fxHOwn = Write-Dump 'hown' ((N '' 'android:id/button1' 'android.widget.Button' '[100,1000][500,1100]' -Leaf) + (N 'adbg-target' 'android:id/title' 'android.widget.TextView' '[120,1010][480,1090]' -Leaf))
$script:PK = $dui
$fxHNoProt = New-Tree 'hnoprot' $F $F -NoSave
$fxMid = New-Tree 'mid' $F $F -extraList (N 'adbg-target' 'android:id/title' 'android.widget.TextView' '[0,1000][400,1100]' -Leaf)
# The Open picker lists a container_save node with empty bounds (measured on Note 9 phone 1, #2718); an inverted rect is still malformed.
$tgtRow = N 'adbg-target' 'android:id/title' 'android.widget.TextView' '[189,600][420,660]' -Leaf
$fxZeroSave = New-Tree 'zerosave' $F $F -NoSave -extraList $tgtRow -extraRoot (N '' ($dui + ':id/container_save') 'android.view.ViewGroup' '[0,0][0,0]' -Leaf)
$fxZeroRows = New-Tree 'zerorows' 'Download' $RS -NoSave -extraList (N $RS 'android:id/title' 'android.widget.TextView' '[189,1990][420,2060]' -Leaf) -extraRoot ((N '' ($dui + ':id/buttonPanel') 'android.widget.ScrollView' '[0,0][0,0]' -Leaf) + (N '' ($dui + ':id/container_save') 'android.view.ViewGroup' '[0,5][900,5]' -Leaf))
$fxInvSave = New-Tree 'invsave' $F $F -NoSave -extraList $tgtRow -extraRoot (N '' ($dui + ':id/container_save') 'android.view.ViewGroup' '[500,2094][0,1964]' -Leaf)

function Get-Locate([int]$i) { $s = Get-State; if ($s) { @($s.locates)[$i] } else { $null } }
function Test-NoTap { (Get-TapCalls).Count -eq 0 }

# ======================================================================================================================
# Post-tap stage (FA1-FA16). Dump 1 is the tree screen, so the tree stage passes; each case fails one check and satisfies the rest.
# ======================================================================================================================
if (Want 'FA1') {
    $r = Invoke-Confirm $F @($fxTree, $fxAllow)
    $taps = Get-TapCalls
    $l = Get-LogText
    Test-Result 'FA1 happy path: exit 0, two taps, two dumps, no Back' ($r.rc -eq '0' -and $taps.Count -eq 2 -and $taps[0] -eq (Tap-Args $pg[0] '540' '2029') -and $taps[1] -eq (Tap-Args $pg[0] '911' '1992') -and (Get-Dumps) -eq 2 -and (Get-Backs) -eq 0) ('-> ' + $r.rc + ' taps=' + ($taps -join ' | '))
    Test-Result 'FA1 record and done lines' ($l.Contains('confirm-record title=UNIQTITLE9931 message=UNIQMSG7742') -and $l.Contains('confirm folder=' + $F + ' done; app-level grant only (MC-14174)') -and $l.Contains('confirm folder=' + $F + ' step=tree tap bounds=[37,1964][1043,2094]') -and $l.Contains('confirm folder=' + $F + ' step=allow tap bounds=[827,1927][995,2057]')) ''
    $loc = Get-Locate 0
    Test-Result 'FA1 the tree locate is written used before the tap and no error is charged' ($loc.label -eq ('confirm-folder:' + $F) -and $loc.used -eq $true -and (Get-PickErrors) -eq 0 -and -not (Test-Locked)) ''
    # The tree tap ends every earlier typing grant and screenshot, like the other input verbs.
    Reset-Run
    (@{ picks = @(); pickErrors = 0; locates = @(); offset = $null; pickLocked = $false; lastShot = @{ path = 'x.png'; time = 1; serial = $pg[0] }; textGrant = @{ locate = 1; x = 1; y = 1; time = 1; serial = $pg[0] } } | ConvertTo-Json -Depth 5) | Set-Content $st
    $r = Invoke-Confirm $F @($fxTree, $fxAllow) -Keep
    $s1 = Get-State
    Test-Result 'FA1 the tree tap clears the typing grant and the last screenshot' ($r.rc -eq '0' -and $null -eq $s1.textGrant -and $null -eq $s1.lastShot) ('-> ' + $r.rc)
    $r = Invoke-Confirm $RS @($fxTreeS, $fxAllow)
    Test-Result 'FA1 RisuSafSelftest is accepted (label upper-cased)' ($r.rc -eq '0' -and (Get-TapCalls).Count -eq 2) ('-> ' + $r.rc + ' ' + $r.err)
    $r = Invoke-Confirm $F @($fxTree, $fxAllowEsc)
    $want = 'confirm-record title=Tt' + '\' + 'uc120' + ('a' * 197) + ' message=m' + '\' + 'ud0dd'
    $escLine = [string](((Get-LogText) -split '\r?\n') | Where-Object { $_ -like '* confirm-record title=Tt*' } | Select-Object -First 1)
    Test-Result 'FA1 record escapes non-ASCII and cuts at 200 characters' ($r.rc -eq '0' -and $escLine.EndsWith($want)) ('-> ' + $r.rc)
    $r = Invoke-Confirm $F @($fxTree, $fxAllowMiss)
    Test-Result 'FA1 a title the record cannot read is <missing>' ($r.rc -eq '0' -and (Get-LogText).Contains('confirm-record title=<missing> message=UNIQMSG7742')) ('-> ' + $r.rc)
}
if (Want 'FA2') {
    $r = Invoke-Confirm $F @($fxTree, $fxAllow) @{ FAKE_TAP_EXIT = '[1]' }
    $l = Get-LogText
    Test-Result 'FA2 tree tap exit 1: 85, no dialog dump, one Back, one error' ($r.rc -eq '85' -and (Get-Dumps) -eq 1 -and (Get-TapCalls).Count -eq 1 -and (Get-Backs) -eq 1 -and $l.Contains('ABORTED after tree tap: tree-tap-exit; back=sent; Allow not pressed') -and $l.Contains('(MC-14174)') -and (Get-PickErrors) -eq 1 -and -not (Test-Locked)) ('-> ' + $r.rc + ' dumps=' + (Get-Dumps))
}
if (Want 'FA3') {
    $r = Invoke-Confirm $F @($fxTree)
    $l = Get-LogText
    Test-Result 'FA3 dialog never shown: 85 after 5 dialog dumps, one Back, one error' ($r.rc -eq '85' -and (Get-Dumps) -eq 6 -and (Get-Backs) -eq 1 -and (Get-TapCalls).Count -eq 1 -and $l.Contains('ABORTED after tree tap: dialog-not-shown; back=sent; Allow not pressed; no grant: app-level grant only (MC-14174), row owed') -and (Get-PickErrors) -eq 1) ('-> ' + $r.rc + ' dumps=' + (Get-Dumps) + ' backs=' + (Get-Backs))
    Test-Result 'FA3 the 85 message names the sweep and the owed row' ($r.err.Contains('the tree confirm was pressed and Allow was not') -and $r.err.Contains('front-picker sweep') -and $r.err.Contains('owed')) ''
}
if (Want 'FA4') {
    $r = Invoke-Confirm $F @($fxTree, $fxTree, $fxAllow) @{ FAKE_DUMP_SLEEP_MS = '{"2":15500}' }
    Test-Result 'FA4 age before a dialog dump (F3): 85 age, exactly one dialog dump, no Allow tap' ($r.rc -eq '85' -and (Get-Dumps) -eq 2 -and (Get-TapCalls).Count -eq 1 -and (Get-LogText).Contains('ABORTED after tree tap: age;')) ('-> ' + $r.rc + ' dumps=' + (Get-Dumps))
}
if (Want 'FA5') {
    $r = Invoke-Confirm $F @($fxTree, $fxAllow) @{ FAKE_DUMP_SLEEP_MS = '{"2":15500}' }
    $all = (Get-LogText) + $r.out + $r.err
    Test-Result 'FA5 age just before the Allow tap (F9): 85 age, one dialog dump, no Allow tap, no dialog text' ($r.rc -eq '85' -and (Get-Dumps) -eq 2 -and (Get-TapCalls).Count -eq 1 -and (Get-LogText).Contains('ABORTED after tree tap: age;') -and -not $all.Contains('UNIQTITLE9931') -and -not $all.Contains('UNIQMSG7742')) ('-> ' + $r.rc + ' dumps=' + (Get-Dumps))
}
if (Want 'FA6') {
    foreach ($c in @(@{ n = 'a'; fx = $fxH6a; why = 'dialog-proof:cs' }, @{ n = 'b'; fx = $fxH6b; why = 'dialog-proof:bc' }, @{ n = 'c'; fx = $fxH6c; why = 'dialog-proof:et' }, @{ n = 'd'; fx = $fxH8; why = 'dialog-proof:ms' })) {
        $r = Invoke-Confirm $F @($fxTree, $c.fx)
        $all = (Get-LogText) + $r.out + $r.err
        Test-Result ('FA6' + $c.n + ' ' + $c.why + ': 85, exactly one dialog dump, no Allow tap, no dialog text') ($r.rc -eq '85' -and (Get-Dumps) -eq 2 -and (Get-TapCalls).Count -eq 1 -and (Get-LogText).Contains('ABORTED after tree tap: ' + $c.why + ';') -and -not $all.Contains('UNIQTITLE9931')) ('-> ' + $r.rc + ' dumps=' + (Get-Dumps))
    }
    foreach ($c in @(@{ n = 'e'; fx = $fxH9; what = 'button1 outside the button panel' }, @{ n = 'f'; fx = $fxH7; what = 'no alertTitle' })) {
        $r = Invoke-Confirm $F @($fxTree, $c.fx)
        Test-Result ('FA6' + $c.n + ' ' + $c.what + ' counts as not shown: 5 dialog dumps, dialog-not-shown, no Allow tap') ($r.rc -eq '85' -and (Get-Dumps) -eq 6 -and (Get-TapCalls).Count -eq 1 -and (Get-LogText).Contains('ABORTED after tree tap: dialog-not-shown;')) ('-> ' + $r.rc + ' dumps=' + (Get-Dumps))
    }
    $r = Invoke-Confirm $F @($fxTree, $fxAllow) @{ FAKE_GREP_ERROR = 'cs'; FAKE_GREP_ERROR_DUMP = '2' }
    Test-Result 'FA6g grep status 2 on an absence key: dialog-proof:cs, one dialog dump' ($r.rc -eq '85' -and (Get-Dumps) -eq 2 -and (Get-TapCalls).Count -eq 1 -and (Get-LogText).Contains('ABORTED after tree tap: dialog-proof:cs;')) ('-> ' + $r.rc + ' dumps=' + (Get-Dumps))
    foreach ($k in @('at', 'ab')) {
        $r = Invoke-Confirm $F @($fxTree, $fxAllow) @{ FAKE_GREP_ERROR = $k; FAKE_GREP_ERROR_DUMP = '2' }
        Test-Result ('FA6i grep status 2 on ' + $k + ': dialog-proof:' + $k + ', one dialog dump, no Allow tap') ($r.rc -eq '85' -and (Get-Dumps) -eq 2 -and (Get-TapCalls).Count -eq 1 -and (Get-LogText).Contains('ABORTED after tree tap: dialog-proof:' + $k + ';')) ('-> ' + $r.rc + ' dumps=' + (Get-Dumps))
    }
    $r = Invoke-Confirm $F @($fxTree, $fxAllow2P)
    Test-Result 'FA6j two complete Allow button panels (more than one bounds line): dialog-proof:ab, one dialog dump, no Allow tap' ($r.rc -eq '85' -and (Get-Dumps) -eq 2 -and (Get-TapCalls).Count -eq 1 -and (Get-LogText).Contains('ABORTED after tree tap: dialog-proof:ab;')) ('-> ' + $r.rc + ' dumps=' + (Get-Dumps) + ' taps=' + (Get-TapCalls).Count)
    $r = Invoke-Confirm $F @($fxTree, $fxAllow) @{ FAKE_DROP_B = 'ab' }
    Test-Result 'FA6h status 0 for the Allow bounds with no bounds line: dialog-proof:ab' ($r.rc -eq '85' -and (Get-Dumps) -eq 2 -and (Get-TapCalls).Count -eq 1 -and (Get-LogText).Contains('ABORTED after tree tap: dialog-proof:ab;')) ('-> ' + $r.rc)
}
if (Want 'FA7') {
    foreach ($c in @(@{ n = 'title'; fx = $fxAllow2T }, @{ n = 'message'; fx = $fxAllow2M })) {
        $r = Invoke-Confirm $F @($fxTree, $c.fx)
        $all = (Get-LogText) + $r.out + $r.err
        Test-Result ('FA7 a second ' + $c.n + ' node is ambiguous: 85, one dialog dump, no Allow tap, no dialog text') ($r.rc -eq '85' -and (Get-Dumps) -eq 2 -and (Get-TapCalls).Count -eq 1 -and (Get-LogText).Contains('ABORTED after tree tap: dialog-ambiguous;') -and -not $all.Contains('UNIQTITLE9931') -and -not $all.Contains('UNIQMSG7742')) ('-> ' + $r.rc)
    }
}
if (Want 'FA8') {
    $r = Invoke-Confirm $F @($fxTree, $fxAllow) @{ FAKE_ADJ_AFTER = (ConvertTo-Json1 @{ dump = 2; adj = @{ '5151' = 900 } }) }
    $all = (Get-LogText) + $r.out + $r.err
    Test-Result 'FA8 the picker leaves the front after dump 2: front-lost, no Back, no Allow tap, no dialog text' ($r.rc -eq '85' -and (Get-LogText).Contains('ABORTED after tree tap: front-lost; back=not-sent;') -and (Get-Backs) -eq 0 -and (Get-TapCalls).Count -eq 1 -and -not $all.Contains('UNIQTITLE9931')) ('-> ' + $r.rc + ' backs=' + (Get-Backs))
}
if (Want 'FA9') {
    Reset-Run
    $inj = ConvertTo-Json1 @{ dump = 2; path = $log; line = '2026-12-21T00:00:00.000Z exit=0: adb -s ' + $pg[0] + ' ["shell","input","keyevent","4"]' }
    $r = Invoke-Confirm $F @($fxTree, $fxAllow) @{ FAKE_LOG_INJECT = $inj }
    $all = (Get-LogText) + $r.out + $r.err
    Test-Result 'FA9 a foreign action line after the tree tap: foreign-action, one Back, no Allow tap, no dialog text' ($r.rc -eq '85' -and (Get-LogText).Contains('ABORTED after tree tap: foreign-action; back=sent;') -and (Get-Backs) -eq 1 -and (Get-TapCalls).Count -eq 1 -and -not $all.Contains('UNIQTITLE9931')) ('-> ' + $r.rc)
}
if (Want 'FA10') {
    $r = Invoke-Confirm $F @($fxTree, $fxAllow) @{ FAKE_TAP_EXIT = '[0,1]' }
    Test-Result 'FA10 the Allow tap exits 1: allow-tap-exit, one Back while the picker is in front' ($r.rc -eq '85' -and (Get-TapCalls).Count -eq 2 -and (Get-Backs) -eq 1 -and (Get-LogText).Contains('ABORTED after tree tap: allow-tap-exit; back=sent;')) ('-> ' + $r.rc)
}
if (Want 'FA11') {
    $null = Invoke-Confirm $F @($fxTree)
    $null = Invoke-Confirm $F @($fxTree) -Keep
    $r = Invoke-Confirm $F @($fxTree, $fxAllow) -Keep
    Test-Result 'FA11 two aborts reach the error cap: the next confirm is 98 with no adb call' ($r.rc -eq '98' -and (Get-Calls).Count -eq 0 -and (Get-PickErrors) -eq 2 -and -not (Test-Locked)) ('-> ' + $r.rc + ' errors=' + (Get-PickErrors))
}
if (Want 'FA12') {
    $r = Invoke-Confirm $F @($fxTree, $fxAllow)
    $lines = (Get-LogText) -split "`r?`n"
    $tapAt = (0..($lines.Count - 1) | Where-Object { $lines[$_] -match 'exit=0:.*"input","tap","540","2029"' } | Select-Object -First 1)
    $after = $lines[($tapAt + 1)..($lines.Count - 1)]
    Test-Result 'FA12 the guard own dump and probe lines after the tree tap do not fail the check' ($r.rc -eq '0' -and @($after | Where-Object { $_ -match 'intent: pick confirm folder=.* dialog attempt 1' }).Count -eq 1 -and @($after | Where-Object { $_ -match 'exit=0: adb -s .*"pidof ' }).Count -ge 1) ('-> ' + $r.rc)
}
if (Want 'FA13') {
    $r = Invoke-Confirm $F @($fxTree, $fxTree, $fxTree, $fxAllow)
    Test-Result 'FA13 the dialog first appears on the third attempt: exit 0, three dialog dumps, errors unchanged' ($r.rc -eq '0' -and (Get-Dumps) -eq 4 -and (Get-PickErrors) -eq 0 -and (Get-TapCalls).Count -eq 2) ('-> ' + $r.rc + ' dumps=' + (Get-Dumps))
}
if (Want 'FA14') {
    $r = Invoke-Confirm $F @($fxTree, $fxAllow) @{ FAKE_DUMP_EXIT_SEQ = '[0,1,0]' }
    Test-Result 'FA14 a failed dialog dump (rm ok) is retried, never pressed on' ($r.rc -eq '0' -and (Get-Dumps) -eq 3 -and (Get-TapCalls).Count -eq 2) ('-> ' + $r.rc + ' dumps=' + (Get-Dumps))
    $r = Invoke-Confirm $F @($fxTree, $fxAllow) @{ FAKE_RM_FAILED_DUMP = '2' }
    Test-Result 'FA14 a dump file that could not be removed aborts: dialog-proof:rm' ($r.rc -eq '85' -and (Get-TapCalls).Count -eq 1 -and (Get-LogText).Contains('ABORTED after tree tap: dialog-proof:rm;')) ('-> ' + $r.rc)
}
if (Want 'FA15') {
    Reset-Run
    $brk = ConvertTo-Json1 @{ dump = 2; path = $log }
    $r = Invoke-Confirm $F @($fxTree, $fxAllow) @{ FAKE_LOG_BREAK = $brk }
    $isDir = Test-Path -PathType Container $log
    Test-Result 'FA15 an exception after the tree tap ends in exit 85 (internal), no Allow tap' ($r.rc -eq '85' -and $r.err.Contains('(internal)') -and (Get-TapCalls).Count -eq 1) ('-> ' + $r.rc + ' ' + $r.err.Trim())
    if ($isDir) { Remove-Item -Recurse -Force $log }
}
if (Want 'FA16') {
    # A log failure while the tree tap's own exit line is written still ends in the abort, not a bare exit 1.
    Reset-Run
    $brk = ConvertTo-Json1 @{ tap = 1; path = $log }
    $r = Invoke-Confirm $F @($fxTree, $fxAllow) @{ FAKE_LOG_BREAK_TAP = $brk }
    $isDir = Test-Path -PathType Container $log
    Test-Result 'FA16 a log failure on the tree tap exit line: exit 85 (internal), one tap, one error, no Allow tap' ($r.rc -eq '85' -and $r.err.Contains('(internal)') -and (Get-TapCalls).Count -eq 1 -and (Get-PickErrors) -eq 1) ('-> ' + $r.rc + ' ' + $r.err.Trim())
    if ($isDir) { Remove-Item -Recurse -Force $log }
}
if (Want 'FA17') {
    # The abort text names the Allow tap as sent when it was: the grant is then unknown and the cleanup still applies.
    $r = Invoke-Confirm $F @($fxTree, $fxAllow) @{ FAKE_TAP_EXIT = '[0,1]' }
    Test-Result 'FA17a allow-tap-exit: the abort line and stderr say the Allow tap was sent and the grant unknown' ($r.rc -eq '85' -and (Get-LogText).Contains('Allow tap sent, grant unknown') -and -not (Get-LogText).Contains('Allow not pressed') -and $r.err.Contains('grant is unknown') -and -not $r.err.Contains('Allow was not')) ('-> ' + $r.rc + ' ' + $r.err.Trim())
    Reset-Run
    $brk = ConvertTo-Json1 @{ tap = 2; path = $log }
    $r = Invoke-Confirm $F @($fxTree, $fxAllow) @{ FAKE_LOG_BREAK_TAP = $brk }
    $isDir = Test-Path -PathType Container $log
    Test-Result 'FA17b a log failure on the Allow tap exit line: exit 85 (internal), stderr says the Allow tap was sent' ($r.rc -eq '85' -and (Get-TapCalls).Count -eq 2 -and $r.err.Contains('(internal)') -and $r.err.Contains('grant is unknown')) ('-> ' + $r.rc + ' ' + $r.err.Trim())
    if ($isDir) { Remove-Item -Recurse -Force $log }
    $r = Invoke-Confirm $F @($fxTree, $fxAllow2P)
    Test-Result 'FA17c an abort before the Allow tap keeps the "Allow not pressed" text' ($r.rc -eq '85' -and (Get-LogText).Contains('Allow not pressed; no grant') -and $r.err.Contains('Allow was not')) ('-> ' + $r.rc)
}

# ======================================================================================================================
# Tree stage (P1-P5, P11, P12, P14, P16, P17): every refusal happens before any tap.
# ======================================================================================================================
function Test-TreeRefused([string]$label, [string]$fx, [hashtable]$fakeEnv = @{}, [string]$folder = $F) {
    $r = Invoke-Confirm $folder @($fx) $fakeEnv
    Test-Result $label ($r.rc -eq '4' -and (Test-NoTap) -and (Get-Dumps) -eq 1 -and (Get-PickErrors) -eq 1 -and -not (Test-Locked) -and -not (Get-LogText).Contains('step=tree tap')) ('-> ' + $r.rc + ' taps=' + (Get-TapCalls).Count + ' errors=' + (Get-PickErrors))
}
if (Want 'P2') {
    Test-TreeRefused 'P2 save screen (filename field) is refused' $fxSave
    Test-TreeRefused 'P2 Allow dialog is refused by the tree form' $fxAllow
    Test-TreeRefused 'P2 a child folder is refused' $fxChild
    Test-TreeRefused 'P2 a volume root is refused' $fxVolRoot
    Test-TreeRefused 'P2 Download holding a RisuSafSelftest row is refused' $fxDownload -folder $RS
    Test-TreeRefused 'P2 a folder outside the list (screen shows another synthetic name) is refused' $fxOtherName
}
if (Want 'P3') {
    Test-TreeRefused 'P3 H1 (Download, label of the folder, a folder row)' $fxH1 -folder $RS
    Test-TreeRefused 'P3 H2 (another label)' $fxH2
    Test-TreeRefused 'P3 H3 (button1 outside container_save)' $fxH3
    Test-TreeRefused 'P3 H4 (a filename field)' $fxH4
    Test-TreeRefused 'P3 H5a (an alertTitle node)' $fxH5a
    Test-TreeRefused 'P3 H5b (a buttonPanel node)' $fxH5b
    Test-TreeRefused 'P3 H10 (every package is the app)' $fxH10
}
if (Want 'P4') {
    foreach ($k in @('t1', 'et', 'at', 'bp', 'tb')) { Test-TreeRefused ('P4 grep status 2 on ' + $k) $fxTree @{ FAKE_GREP_ERROR = $k } }
}
if (Want 'P5') {
    $r = Invoke-Confirm $F @($fxTwoTb)
    Test-Result 'P5 two tree buttons: 3, PICK-LOCK, no tap' ($r.rc -eq '3' -and (Test-NoTap) -and (Test-Locked) -and (Get-LogText).Contains('PICK-LOCK pick confirm folder=' + $F)) ('-> ' + $r.rc)
    $r = Invoke-Confirm $F @($fxTree) @{ FAKE_DROP_B = 'tb' }
    Test-Result 'P5 status 0 with no tree-button bounds line: 3, PICK-LOCK, no tap' ($r.rc -eq '3' -and (Test-NoTap) -and (Test-Locked)) ('-> ' + $r.rc)
}
# AL: the save-bar button worded ALLOW ACCESS TO "NAME" (Note 9 phone 2; the dump escapes the quotes as &quot;) is pressed like the other wording (#2683).
function New-AllowLabel([string]$name) { 'ALLOW ACCESS TO &quot;' + $name.ToUpperInvariant() + '&quot;' }
$fxAl = Write-Dump 'al' (Get-TreeBody $F (New-AllowLabel $F))
$fxAlOther = Write-Dump 'alother' (Get-TreeBody $F (New-AllowLabel 'adbg-synth-other'))
$fxAlBoth = New-Tree 'alboth' $F $F
$alBothSave = (Get-Content $fxAlBoth -Raw) -replace '</hierarchy>', ((N '' ($dui + ':id/container_save') 'android.view.ViewGroup' '[0,1964][1080,2094]' (N '' '' 'android.widget.LinearLayout' '[0,1964][1080,2094]' (N (New-AllowLabel $F) 'android:id/button1' 'android.widget.Button' '[37,1964][1043,2094]' -Leaf)) 2) + '</hierarchy>')
[IO.File]::WriteAllText($fxAlBoth, $alBothSave.TrimEnd(), (New-Object System.Text.UTF8Encoding($false)))
$fxAlLit = Write-Dump 'allit' (Get-TreeBody $F ('ALLOW ACCESS TO "' + $F.ToUpperInvariant() + '"'))
$fxAlSave = Write-Dump 'alsave' (Get-TreeBody $F (New-AllowLabel $F) -saveKids (N 'notes.bin' 'android:id/title' 'android.widget.EditText' '[100,300][1300,420]' -Leaf))
# AL8 to AL10: Note 9 phone 2 writes the same button with the raw double quotes inside a single-quoted attribute, text='ALLOW ACCESS TO "NAME"' (#2723).
function New-SqDump([string]$file, [string]$crumb, [string]$name, [string]$saveKids = '') {
    $label = 'ALLOW ACCESS TO "' + $name.ToUpperInvariant() + '"'
    $p = Write-Dump $file (Get-TreeBody $crumb $label -saveKids $saveKids)
    $x = (Get-Content $p -Raw).Replace('text="' + $label + '"', 'text=''' + $label + '''')
    [IO.File]::WriteAllText($p, $x, (New-Object System.Text.UTF8Encoding($false)))
    $p
}
$fxSq = New-SqDump 'sq' $F $F
$fxSqOther = New-SqDump 'sqother' $F 'adbg-synth-other'
$fxSqSave = New-SqDump 'sqsave' $F $F (N 'notes.bin' 'android:id/title' 'android.widget.EditText' '[100,300][1300,420]' -Leaf)
if (Want 'AL') {
    $r = Invoke-Confirm $F @($fxSq, $fxAllow)
    $taps = Get-TapCalls
    Test-Result 'AL8 single-quoted Allow-access attribute (phone 2 dump): exit 0, tree tap on the button, Allow tap' ($r.rc -eq '0' -and $taps.Count -eq 2 -and $taps[0] -eq (Tap-Args $pg[0] '540' '2029') -and (Get-Backs) -eq 0) ('-> ' + $r.rc + ' taps=' + ($taps -join ' | '))
    Test-TreeRefused 'AL9 another folder in the single-quoted form is refused' $fxSqOther
    Test-TreeRefused 'AL10 single-quoted form on the save screen (filename field) is refused' $fxSqSave
    $r = Invoke-Confirm $F @($fxAl, $fxAllow)
    $taps = Get-TapCalls
    Test-Result 'AL1 Allow-access wording: exit 0, tree tap on the button, Allow tap, no Back' ($r.rc -eq '0' -and $taps.Count -eq 2 -and $taps[0] -eq (Tap-Args $pg[0] '540' '2029') -and $taps[1] -eq (Tap-Args $pg[0] '911' '1992') -and (Get-Backs) -eq 0) ('-> ' + $r.rc + ' taps=' + ($taps -join ' | '))
    Test-TreeRefused 'AL2 another folder named in the Allow-access wording is refused' $fxAlOther
    Test-TreeRefused 'AL3 an unescaped quote in the label is refused' $fxAlLit
    Test-TreeRefused 'AL4 Allow-access wording on the save screen (filename field) is refused' $fxAlSave
    Test-TreeRefused 'AL5 grep status 2 on the Allow-access key is refused' $fxAl @{ FAKE_GREP_ERROR = 'tq' }
    $r = Invoke-Confirm $F @($fxAlBoth)
    Test-Result 'AL6 both wordings at once: refused, no tap' ($r.rc -eq '4' -and (Test-NoTap)) ('-> ' + $r.rc)
    $r = Invoke-Confirm $F @($fxAl) @{ FAKE_DROP_B = 'tq' }
    Test-Result 'AL7 Allow-access status 0 with no bounds line: 3, PICK-LOCK, no tap' ($r.rc -eq '3' -and (Test-NoTap) -and (Test-Locked)) ('-> ' + $r.rc)
}
if (Want 'P11') {
    $badFolders = @('Download', 'adbg-synth-', 'ADBG-SYNTH-X', 'adbg-synth-a.b', 'adbg-synth-x/..', 'risusafselftest', 'RisuSafSelftest2', 'RisuSafSelftes', ('adbg-synth-' + ('a' * 41)), 'adbg-synth--x')
    foreach ($bf in $badFolders) {
        $r = Invoke-Confirm $bf @($fxTree)
        Test-Result ('P11 --folder ' + $bf.Substring(0, [Math]::Min(24, $bf.Length)) + ' exits 2') ($r.rc -eq '2' -and (Get-Calls).Count -eq 0) ('-> ' + $r.rc)
    }
    $okLong = 'adbg-synth-a' + ('b' * 39)
    $r = Invoke-Confirm $okLong @($fxTree, $fxAllow)
    Test-Result 'P11 the longest accepted adbg-synth name (39 + 1 chars) reaches the device' ($r.rc -eq '4' -and (Get-Calls).Count -ge 3) ('-> ' + $r.rc)
    $forms = [ordered]@{
        'allow'           = @('pick') + (Get-Common $pg[0]) + @('--confirm', 'allow', '--folder', $F)
        'tree'            = @('pick') + (Get-Common $pg[0]) + @('--confirm', 'tree', '--folder', $F)
        'empty'           = @('pick') + (Get-Common $pg[0]) + @('--confirm', '', '--folder', $F)
        'with --id'       = @('pick') + (Get-Common $pg[0]) + @('--confirm', 'folder', '--folder', $F, '--id', 'com.android.documentsui:id/toolbar')
        'with --name'     = @('pick') + (Get-Common $pg[0]) + @('--confirm', 'folder', '--folder', $F, '--name', 'abc')
        'with --myfiles'  = @('pick') + (Get-Common $pg[0]) + @('--confirm', 'folder', '--folder', $F, '--myfiles')
        'extra token'     = @('pick') + (Get-Common $pg[0]) + @('--confirm', 'folder', '--folder', $F, 'extra')
        'duplicate'       = @('pick') + (Get-Common $pg[0]) + @('--confirm', 'folder', '--folder', $F, '--folder', $F)
        'no folder'       = @('pick') + (Get-Common $pg[0]) + @('--confirm', 'folder')
        'adb section'     = @('pick') + (Get-Common $pg[0]) + @('--confirm', 'folder', '--folder', $F, '--', 'shell', 'ls')
        '--wait-s 0'      = @('pick') + (Get-Common $pg[0]) + @('--confirm', 'folder', '--folder', $F, '--wait-s', '0')
        '--wait-s 61'     = @('pick') + (Get-Common $pg[0]) + @('--confirm', 'folder', '--folder', $F, '--wait-s', '61')
        '--wait-s x'      = @('pick') + (Get-Common $pg[0]) + @('--confirm', 'folder', '--folder', $F, '--wait-s', 'x')
    }
    foreach ($k in $forms.Keys) {
        Reset-Run
        $r = Invoke-Guard $forms[$k] @{ FAKE_DUMP = $fxTree }
        $s = Get-State
        Test-Result ('P11 pick --confirm ' + $k + ' exits 2 with no adb call') ($r.rc -eq '2' -and (Get-Calls).Count -eq 0 -and ((-not $s) -or (-not $s.pickLocked -and [int]$s.pickErrors -eq 0))) ('-> ' + $r.rc)
    }
}
if (Want 'P12') {
    foreach ($ser in @('R58M12345AB', '2ac80128013f7ecf', '29F3CDE9193F7ECE', 'R54WA00L3WH')) {
        $r = Invoke-Confirm $F @($fxTree) @{} @() $ser
        Test-Result ('P12 ' + $ser + ' exits 95 with no adb call') ($r.rc -eq '95' -and (Get-Calls).Count -eq 0) ('-> ' + $r.rc)
    }
    $r = Invoke-Confirm $F @($fxTree) @{} @() 'emulator-5580'
    Test-Result 'P12 emulator-5580 exits 97 with no adb call' ($r.rc -eq '97' -and (Get-Calls).Count -eq 0) ('-> ' + $r.rc)
    $r = Invoke-Confirm $F @($fxTree, $fxAllow) @{} @() $pg[1]
    Test-Result 'P12 phone 2 is a playground serial' ($r.rc -eq '0' -and (Get-TapCalls).Count -eq 2) ('-> ' + $r.rc)
}
if (Want 'P14') {
    $r = Invoke-Confirm $F @($fxTree, $fxAllow) @{ FAKE_ADJ_AFTER = (ConvertTo-Json1 @{ dump = 1; adj = @{ '5151' = 900 } }) }
    Test-Result 'P14 the picker leaves the front just before the tree tap: 93, no tap, one error' ($r.rc -eq '93' -and (Test-NoTap) -and (Get-PickErrors) -eq 1) ('-> ' + $r.rc)
    $r = Invoke-Confirm $F @($fxTree, $fxAllow) @{ FAKE_PIDS = '{}'; FAKE_ADJ = '{}' }
    Test-Result 'P14 no picker in front at the start: 93, no dump, one error' ($r.rc -eq '93' -and (Get-Dumps) -eq 0 -and (Test-NoTap) -and (Get-PickErrors) -eq 1) ('-> ' + $r.rc)
}
if (Want 'P16') {
    $r = Invoke-Confirm $F @($fxTree, $fxAllow) @{ FAKE_PROBE_SEQ = '[null,0]' } @('--wait-s', '3')
    $l = Get-LogText
    Test-Result 'P16 the picker comes to the front at poll 2: proceeds, errors unchanged, wait lines, two probes' ($r.rc -eq '0' -and (Get-PickErrors) -eq 0 -and $l.Contains('wait-start probe=picker-probe max=3s') -and $l.Contains('wait-end polls=2 result=front') -and [regex]::Matches($l, 'intent: picker-probe').Count -eq 2) ('-> ' + $r.rc)
    $r = Invoke-Confirm $F @($fxTree, $fxAllow) @{ FAKE_PROBE_SEQ = '[null]' } @('--wait-s', '2')
    $l = Get-LogText
    Test-Result 'P16 never in front: 91, one error, no dump, no lock, timeout line' ($r.rc -eq '91' -and (Get-Dumps) -eq 0 -and (Get-PickErrors) -eq 1 -and -not (Test-Locked) -and $l.Contains('result=timeout') -and $r.err.Contains('owed')) ('-> ' + $r.rc)
    foreach ($form in @(@('--id', ($dui + ':id/toolbar')), @('--name', 'sub1'))) {
        $r = Invoke-Pick $pg[0] ($form + @('--wait-s', '3')) $fxTree @{ FAKE_PROBE_SEQ = '[null,0]' }
        Test-Result ('P16 pick ' + $form[0] + ' --wait-s waits for the picker, then matches') ($r.rc -eq '0' -and (Get-LogText).Contains('wait-end polls=2 result=front') -and (Get-PickErrors) -eq 0) ('-> ' + $r.rc + ' ' + $r.out)
        $r = Invoke-Pick $pg[0] ($form + @('--wait-s', '1')) $fxTree @{ FAKE_PROBE_SEQ = '[null]' }
        Test-Result ('P16 pick ' + $form[0] + ' --wait-s timeout: 91, no dump') ($r.rc -eq '91' -and (Get-Dumps) -eq 0 -and (Get-PickErrors) -eq 1) ('-> ' + $r.rc)
    }
    foreach ($v in @('0', '61', 'x', '1.5')) {
        $r = Invoke-Pick $pg[0] @('--name', 'sub1', '--wait-s', $v) $fxTree
        Test-Result ('P16 --wait-s ' + $v + ' exits 2 with no adb call') ($r.rc -eq '2' -and (Get-Calls).Count -eq 0) ('-> ' + $r.rc)
    }
    $r = Invoke-Guard (@('pick') + (Get-Common $pg[0]) + @('--myfiles', '--name', 'abc', '--wait-s', '3')) @{ FAKE_DUMP = $fxTree }
    Test-Result 'P16 --wait-s with --myfiles exits 2' ($r.rc -eq '2') ('-> ' + $r.rc)
}
if (Want 'P17') {
    $null = Invoke-Confirm $F @($fxTree) @{ FAKE_PROBE_SEQ = '[null]' } @('--wait-s', '1')
    $null = Invoke-Confirm $F @($fxTree) @{ FAKE_PROBE_SEQ = '[null]' } @('--wait-s', '1') -Keep
    $r = Invoke-Pick $pg[0] @('--name', 'sub1') $fxTree @{} -Keep
    Test-Result 'P17 two wait timeouts, then a pick: 98 with no adb call' ($r.rc -eq '98' -and (Get-Calls).Count -eq 0) ('-> ' + $r.rc)
}
if (Want 'P15') {
    foreach ($n in @('Allow', 'allow', 'ALLOW', 'aLLow')) {
        $r = Invoke-Pick $pg[0] @('--name', $n) $fxAllow
        Test-Result ('P15 pick --name ' + $n + ' exits 2 with no dump') ($r.rc -eq '2' -and (Get-Calls).Count -eq 0) ('-> ' + $r.rc)
    }
    $r = Invoke-Pick $pg[0] @('--name', 'Allowed') $fxTree
    Test-Result 'P15 a longer name is not the label Allow' ($r.rc -eq '3') ('-> ' + $r.rc)
}

# ======================================================================================================================
# Protected-node rule (N1-N14): gestures on pick locates.
# ======================================================================================================================
function Test-Gesture94([string]$label, [string[]]$pickArgs, [string]$fx) {
    foreach ($verb in $gestures.Keys) {
        $null = Invoke-Pick $pg[0] $pickArgs $fx
        $r = Invoke-Gesture $verb $pg[0] $gestures[$verb]
        $loc = Get-Locate 0
        Test-Result ($label + ' -> ' + $verb + ' exits 94, sends nothing, consumes the locate, charges no error') ($r.rc -eq '94' -and (Get-Calls).Count -eq 0 -and $loc.used -eq $true -and (Get-PickErrors) -eq 0) ('-> ' + $r.rc + ' calls=' + (Get-Calls).Count)
    }
}
if (Want 'N1') {
    $r = Invoke-Pick $pg[0] @('--name', $RS) $fxHRow
    $loc = Get-Locate 0
    Test-Result 'N1 pick --name over the save bar records the protected rects' ($r.rc -eq '0' -and $r.out -eq 'match bounds=[189,1990][420,2060]' -and $loc.protV -eq 1 -and @($loc.prot).Count -eq 2) ('-> ' + $r.rc + ' ' + $r.out)
    Test-Gesture94 'N1 HROW' @('--name', $RS) $fxHRow
}
if (Want 'N3') {
    foreach ($id in @('container_save', 'drawer_layout', 'dir_list', 'content', 'action_bar_root')) {
        Test-Gesture94 ('N3 ' + $id) @('--id', ($dui + ':id/' + $id)) $fxTree
    }
}
if (Want 'N4') {
    $null = Invoke-Pick $pg[0] @('--id', ($dui + ':id/action_bar_root')) $fxAllow
    $r = Invoke-Gesture 'tap' $pg[0] @('--x', '911', '--y', '1992')
    Test-Result 'N4 tap --x/--y on a pick --id locate: 99, nothing sent' ($r.rc -eq '99' -and (Get-Calls).Count -eq 0) ('-> ' + $r.rc)
    $r = Invoke-Gesture 'tap' $pg[0]
    Test-Result 'N4 the plain tap on the same locate: 94' ($r.rc -eq '94' -and (Get-Calls).Count -eq 0) ('-> ' + $r.rc)
}
if (Want 'N5') { Test-Gesture94 'N5 target inside container_save, outside button1' @('--name', 'adbg-target') $fxHCs }
if (Want 'N6') { Test-Gesture94 'N6 target inside the button panel, outside both buttons' @('--name', 'adbg-synth-x') $fxHPp }
if (Want 'N7') { Test-Gesture94 'N7 target over button2 only' @('--name', 'adbg-target') $fxHB2 }
if (Want 'N8') {
    $null = Invoke-Pick $pg[0] @('--name', 'adbg-target') $fxHOwn
    $r = Invoke-Gesture 'tap' $pg[0]
    Test-Result 'N8 a dialog of the own app is not protected: the tap is sent' ($r.rc -eq '0' -and (Get-TapCalls).Count -eq 1) ('-> ' + $r.rc)
}
if (Want 'N9') {
    $r = Invoke-Pick $pg[0] @('--id', 'android:id/button1') $fxSave
    $loc = Get-Locate 0
    Test-Result 'N9 r18 save locate records the protected rects' ($r.rc -eq '0' -and $loc.label -eq 'pick-id:android:id/button1' -and $loc.protV -eq 1 -and @($loc.prot).Count -ge 1) ('-> ' + $r.rc + ' ' + $r.out)
    $r = Invoke-Gesture 'tap' $pg[0]
    Test-Result 'N9 r18 save locate is exempt: the tap is sent' ($r.rc -eq '0' -and (Get-TapCalls).Count -eq 1 -and (Get-TapCalls)[0] -eq (Tap-Args $pg[0] '540' '2029')) ('-> ' + $r.rc)
    $null = Invoke-Pick $pg[0] @('--id', ($dui + ':id/container_save')) $fxSave
    $r = Invoke-Gesture 'tap' $pg[0]
    Test-Result 'N9 only the exact r18 label is exempt: another pick-id over the save bar is 94' ($r.rc -eq '94') ('-> ' + $r.rc)
}
if (Want 'N10') {
    $null = Invoke-Pick $pg[0] @('--name', 'sub1') $fxTree
    $r = Invoke-Gesture 'tap' $pg[0]
    Test-Result 'N10 a list row clear of the save bar is tapped' ($r.rc -eq '0' -and (Get-TapCalls).Count -eq 1) ('-> ' + $r.rc)
    $null = Invoke-Pick $pg[0] @('--id', ($dui + ':id/toolbar')) $fxTree
    $r = Invoke-Gesture 'tap' $pg[0]
    Test-Result 'N10 the toolbar is tapped at its centre' ($r.rc -eq '0' -and (Get-TapCalls).Count -eq 1 -and (Get-TapCalls)[0] -eq (Tap-Args $pg[0] '540' '147')) ('-> ' + $r.rc)
}
if (Want 'N11') {
    foreach ($c in @(
            @{ n = 'prot deleted'; f = { param($l) $l.PSObject.Properties.Remove('prot') } },
            @{ n = 'protV 0'; f = { param($l) $l.protV = 0 } },
            @{ n = 'a malformed rect'; f = { param($l) $l.prot = @([pscustomobject]@{ l = 5; t = 5; r = 2; b = 9 }) } },
            @{ n = 'a rect with a string'; f = { param($l) $l.prot = @([pscustomobject]@{ l = 'a'; t = 5; r = 20; b = 9 }) } },
            @{ n = 'prot not an array'; f = { param($l) $l.prot = 'none' } },
            @{ n = 'more than 64 rects'; f = { param($l) $l.prot = @(1..65 | ForEach-Object { [pscustomobject]@{ l = 0; t = 0; r = 1; b = 1 } }) } })) {
        $null = Invoke-Pick $pg[0] @('--name', 'sub1') $fxTree
        $s = Get-State
        & $c.f $s.locates[0]
        $s | ConvertTo-Json -Depth 8 | Set-Content $st
        $r = Invoke-Gesture 'tap' $pg[0]
        Test-Result ('N11 ' + $c.n + ': tap exits 94, nothing sent') ($r.rc -eq '94' -and (Get-Calls).Count -eq 0) ('-> ' + $r.rc)
    }
}
if (Want 'N12') {
    foreach ($k in @('pb', 'pc', 'pp')) {
        $r = Invoke-Pick $pg[0] @('--name', 'sub1') $fxTree @{ FAKE_GREP_ERROR = $k }
        $s = Get-State
        Test-Result ('N12 grep status 2 on ' + $k + ': pick 4, no locate, one error, no lock') ($r.rc -eq '4' -and @($s.locates).Count -eq 0 -and (Get-PickErrors) -eq 1 -and -not (Test-Locked)) ('-> ' + $r.rc)
    }
}
if (Want 'N13') {
    $r = Invoke-Pick $pg[0] @('--name', 'sub1') $fxTree @{ FAKE_DROP_B = 'pb' }
    Test-Result 'N13 status 0 for pb with no bounds line: pick 4, no locate' ($r.rc -eq '4' -and @((Get-State).locates).Count -eq 0) ('-> ' + $r.rc)
}
if (Want 'N14') {
    $null = Invoke-Pick $pg[0] @('--id', ($dui + ':id/toolbar')) $fxHNoProt
    $r = Invoke-Gesture 'tap' $pg[0] @('--x', '100', '--y', '100')
    Test-Result 'N14 tap --x/--y on a pick --id locate with no protected node on screen: 99, nothing sent' ($r.rc -eq '99' -and (Get-Calls).Count -eq 0) ('-> ' + $r.rc)
    $null = Invoke-Pick $pg[0] @('--id', ($dui + ':id/toolbar')) $fxHNoProt
    $r = Invoke-Gesture 'tap-home' $pg[0] @('--delay-ms', '100', '--x', '100', '--y', '100')
    Test-Result 'N14 tap-home --x/--y on a pick --id locate: 99, nothing sent' ($r.rc -eq '99' -and (Get-Calls).Count -eq 0) ('-> ' + $r.rc)
    $null = Invoke-Pick $pg[0] @('--name', 'adbg-target') $fxMid
    $r = Invoke-Gesture 'tap' $pg[0] @('--x', '100', '--y', '1050')
    Test-Result 'N14 --x/--y on a pick --name locate stays allowed' ($r.rc -eq '0' -and (Get-TapCalls).Count -eq 1) ('-> ' + $r.rc)
}

if (Want 'N15') {
    $r = Invoke-Pick $pg[0] @('--name', 'adbg-target') $fxZeroSave
    $loc = Get-Locate 0
    Test-Result 'N15 a zero-area container_save does not make the pick malformed: match, no protected rect, no error' ($r.rc -eq '0' -and $r.out -eq 'match bounds=[189,600][420,660]' -and $loc.protV -eq 1 -and @($loc.prot).Count -eq 0 -and (Get-PickErrors) -eq 0 -and -not (Test-Locked)) ('-> ' + $r.rc + ' ' + $r.out)
    $r = Invoke-Gesture 'tap' $pg[0]
    Test-Result 'N15 the tap on that locate is sent' ($r.rc -eq '0' -and (Get-TapCalls).Count -eq 1) ('-> ' + $r.rc)
}
if (Want 'N16') {
    $r = Invoke-Pick $pg[0] @('--name', 'adbg-target') $fxInvSave
    Test-Result 'N16 an inverted protected rect stays a pick error: 4, no locate, no lock' ($r.rc -eq '4' -and @((Get-State).locates).Count -eq 0 -and (Get-PickErrors) -eq 1 -and -not (Test-Locked)) ('-> ' + $r.rc)
}
if (Want 'N17') {
    $r = Invoke-Pick $pg[0] @('--name', $RS) $fxZeroRows
    $loc = Get-Locate 0
    Test-Result 'N17 empty rects are dropped, no other protected rect is' ($r.rc -eq '0' -and $loc.protV -eq 1 -and @($loc.prot).Count -eq 0) ('-> ' + $r.rc + ' ' + $r.out)
    $r = Invoke-Pick $pg[0] @('--name', $RS) $fxHRow
    Test-Result 'N17 real protected rects are still recorded beside them' ($r.rc -eq '0' -and @((Get-Locate 0).prot).Count -eq 2) ''
}

foreach ($v in $knobs + @('ADBG_FAKE_ADB_SCRIPT', 'FAKE_CALLS')) { Remove-Item Env:$v -ErrorAction SilentlyContinue }
Remove-Item -LiteralPath $testDir -Recurse -Force -ErrorAction SilentlyContinue
'failures=' + $script:failures
exit $script:failures
