# Cold starts for #282. Env: S282_SERIAL, S282_PORT, S282_REQUEST, RISU_LEASE_TOKEN, S282_RUN (absolute run dir). Never presses anything in the app.
param([int]$From = 1, [int]$To = 5, [string]$Tag = 'cold', [int]$Until = 6000, [int[]]$ProfileRuns = @())
$S = $env:S282_SERIAL; $Port = $env:S282_PORT; $Req = $env:S282_REQUEST; $Run = $env:S282_RUN; $Pkg = 'io.github.yor42.risutanium'
if (-not $S -or -not $Port -or -not $Req -or -not $Run -or -not $env:RISU_LEASE_TOKEN) { throw 'env missing' }
$adbg = 'C:\Projects\RisuAI\Agents\Tools\device-guard\adbg.mjs'
function G { param([string[]]$A) node $adbg --serial $S --log "$Run\adb-commands.log" --own-ports $Port --own-package $Pkg -- @A }
function Renew { node C:\Projects\RisuAI\.claude\scripts\workflow-control.mjs lease-renew --request $Req --token $env:RISU_LEASE_TOKEN | Out-Null; if ($LASTEXITCODE -ne 0) { throw 'LEASE LAPSED' } }
function Temp { $o = G @('shell','dumpsys battery') | Out-String; if ($o -match 'temperature:\s*(\d+)') { [int]$Matches[1]/10.0 } else { '?' } }
for ($i = $From; $i -le $To; $i++) {
    Renew
    "$Tag $i temp before $(Temp)"
    G @('shell', "am force-stop $Pkg") | Out-Null
    G @('forward', '--remove', "tcp:$Port") | Out-Null
    Start-Sleep 6
    "net-status: $(node $adbg net-status --serial $S --log "$Run\adb-commands.log")"
    G @('shell', 'logcat -b main -b system -b events -c') | Out-Null
    $t0 = Get-Date
    $am = G @('shell', "am start -W -n $Pkg/.MainActivity") | Out-String
    "am start TotalTime=$([regex]::Match($am,'TotalTime:\s*(\d+)').Groups[1].Value) LaunchState=$([regex]::Match($am,'LaunchState:\s*(\w+)').Groups[1].Value) (+$([int]((Get-Date)-$t0).TotalMilliseconds) ms)"
    $pidv = $null
    for ($k = 0; $k -lt 80; $k++) {
        $o = (G @('shell', "pidof $Pkg") | Out-String).Trim()
        if ($o -match '^\d+') { $pidv = ($o -split '\s+')[0]; break }
        Start-Sleep -Milliseconds 100
    }
    G @('forward', "tcp:$Port", "localabstract:webview_devtools_remote_$pidv") | Out-Null
    "pid $pidv forward exit $LASTEXITCODE (+$([int]((Get-Date)-$t0).TotalMilliseconds) ms from am call)"
    $args2 = @("$Run\attach282.mjs", $Port, '--out', "$Run\$Tag-$i.json", '--until', $Until)
    if ($ProfileRuns -contains $i) { $args2 += @('--profile-from', '0', '--profile-to', '3600', '--profile-out', "$Run\$Tag-$i.cpuprofile") }
    node @args2
    "attach exit $LASTEXITCODE (+$([int]((Get-Date)-$t0).TotalMilliseconds) ms)"
    $lc = G @('shell', 'logcat -d -v epoch -b main -b system -b events') | Out-String
    [IO.File]::WriteAllText("$Run\$Tag-$i.logcat.txt", $lc)
    $mem = G @('shell', "dumpsys meminfo $Pkg") | Out-String
    [IO.File]::WriteAllText("$Run\$Tag-$i.meminfo.txt", $mem)
    "TOTAL PSS line: $(($mem -split "`n" | Where-Object { $_ -match '^\s*TOTAL\s' } | Select-Object -First 1).Trim())"
    "$Tag $i temp after $(Temp)"
    G @('forward', '--remove', "tcp:$Port") | Out-Null
    if ($i -lt $To) { Start-Sleep 15 }
}
