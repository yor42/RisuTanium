# Fake-CDP boundary cases for the adbg `locate-css` viewport tolerance (#1517): the real in-page expression is evaluated in node:vm against a
# model of the page (innerWidth 411, innerHeight 800, one element with a chosen box), so a changed expression changes the result.
# Usage: pwsh -File locate-css-tol.test.ps1 -GuardPath <adbg.mjs>
param([Parameter(Mandatory = $true)][string]$GuardPath)
$testDir = Join-Path ([IO.Path]::GetTempPath()) ('adbg-lt-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $testDir | Out-Null
$fakeCdp = Join-Path $testDir 'fake-cdp.mjs'
$cfgFile = Join-Path $testDir 'cfg.json'
$portFile = Join-Path $testDir 'port.txt'
$log = Join-Path $testDir 'log.txt'
$st = Join-Path $testDir 'state.json'
$script:failures = 0
function Test-Result([string]$label, [bool]$ok, [string]$detail) {
    if (-not $ok) { $script:failures++ }
    ($(if ($ok) { 'ok  ' } else { 'FAIL' })) + ' ' + $label + ' ' + $detail
}
# /json lists one page; the websocket answers Runtime.evaluate by running the guard's own expression against the model in cfg.json
# (re-read on every request, so each case only rewrites that file).
$src = @'
import http from "node:http"
import crypto from "node:crypto"
import vm from "node:vm"
import { readFileSync, writeFileSync } from "node:fs"
const frame = (t) => { const p = Buffer.from(t, "utf8"); return Buffer.concat([p.length < 126 ? Buffer.from([0x81, p.length]) : Buffer.from([0x81, 126, p.length >> 8, p.length & 255]), p]) }
const model = () => {
  const c = JSON.parse(readFileSync(process.env.FAKE_CFG, "utf8"))
  const el = { innerText: "", getAttribute: () => null, contains: (o) => o === el, getBoundingClientRect: () => ({ left: c.l, top: c.t, right: c.l + c.w, bottom: c.t + c.h, width: c.w, height: c.h }) }
  const cx = c.l + c.w / 2, cy = c.t + c.h / 2
  return { document: { querySelectorAll: () => [el], elementFromPoint: (x, y) => (x >= 0 && x <= 411 && y >= 0 && y <= 800 ? el : null) }, innerWidth: 411, innerHeight: 800, devicePixelRatio: 2.625 }
}
const server = http.createServer((req, res) => {
  const host = req.headers.host
  res.writeHead(200, { "Content-Type": "application/json" })
  res.end(JSON.stringify([{ id: "P1", type: "page", url: "https://appassets.androidplatform.net/index.html", webSocketDebuggerUrl: "ws://" + host + "/devtools/page/P1" }]))
})
server.on("upgrade", (req, sock) => {
  const accept = crypto.createHash("sha1").update(req.headers["sec-websocket-key"] + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11").digest("base64")
  sock.write("HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: " + accept + "\r\n\r\n")
  let buf = Buffer.alloc(0)
  sock.on("data", (d) => {
    buf = Buffer.concat([buf, d])
    if (buf.length < 2) return
    const first = buf[0]
    let len = buf[1] & 127, off = 2
    if (len === 126) { if (buf.length < 4) return; len = buf.readUInt16BE(2); off = 4 }
    if (buf.length < off + 4 + len) return
    const mask = buf.subarray(off, off + 4); off += 4
    const p = Buffer.from(buf.subarray(off, off + len)); for (let i = 0; i < p.length; i++) p[i] ^= mask[i % 4]
    buf = buf.subarray(off + len)
    if ((first & 15) !== 1) { if ((first & 15) === 8) sock.end(Buffer.from([0x88, 0])); return }
    const msg = JSON.parse(p.toString("utf8"))
    const value = vm.runInNewContext(msg.params.expression, model())
    sock.write(frame(JSON.stringify({ id: msg.id, result: { result: { type: "object", value } } })))
  })
  sock.on("error", () => {})
})
server.listen(0, "127.0.0.1", () => writeFileSync(process.env.FAKE_PORT, String(server.address().port)))
'@
Set-Content $fakeCdp $src
$env:FAKE_CFG = $cfgFile
$env:FAKE_PORT = $portFile
Set-Content $cfgFile '{"l":0,"t":0,"w":10,"h":10}'
$proc = Start-Process -FilePath node -ArgumentList @($fakeCdp) -PassThru -WindowStyle Hidden
try {
    $end = (Get-Date).AddSeconds(10)
    while (-not (Test-Path $portFile) -and (Get-Date) -lt $end) { Start-Sleep -Milliseconds 50 }
    if (-not (Test-Path $portFile)) { throw 'fake CDP did not start' }
    $port = (Get-Content $portFile -Raw).Trim()
    $serial = 'emulator-5580'
    # One case: box (left, top, width, height) in CSS px; want = expected exit code. A refused locate must leave no locate record.
    function Invoke-Case([string]$label, [double]$l, [double]$t, [double]$w, [double]$h, [string]$want) {
        ('{"l":' + $l + ',"t":' + $t + ',"w":' + $w + ',"h":' + $h + '}') | Set-Content $cfgFile
        '{"picks":[],"pickErrors":0,"locates":[],"offset":{"x":10,"y":20,"time":"2026-12-07T00:00:00.000Z"},"pickLocked":false}' | Set-Content $st
        $out = & node $GuardPath locate-css --serial $serial --log $log --state $st --own-package io.example.app --own-ports $port --port $port --url-contains appassets --selector "#x" 2>&1
        $code = [string]$LASTEXITCODE
        $n = @((Get-Content $st -Raw | ConvertFrom-Json).locates).Count
        $wantN = $(if ($want -eq '0') { 1 } else { 0 })
        Test-Result $label (($code -eq $want) -and ($n -eq $wantN)) ("$out " + "-> " + $code + ' (want ' + $want + '), locates=' + $n)
        $script:lastOut = [string]$out
    }
    $dpr = 2.625
    Invoke-Case 'exact fit' 0 0 411 800 '0'
    # The #1516 case: right edge 411.4 against innerWidth 411 (0.4 CSS px over, more than one device pixel of 0.38).
    Invoke-Case 'right edge 411.4 (the #1516 case)' 0 0 411.4 800 '0'
    $want = 'bounds=[' + [math]::Round(10 + 0 * $dpr) + ',' + [math]::Round(20) + '][' + [math]::Round(10 + 411.4 * $dpr, [MidpointRounding]::AwayFromZero) + ',' + [math]::Round(20 + 800 * $dpr) + ']'
    Test-Result 'bounds keep the real (unclamped) box' ($script:lastOut.EndsWith($want)) $script:lastOut
    Invoke-Case 'right edge exactly tolerance (412)' 0 0 412 800 '0'
    Invoke-Case 'right edge just over tolerance (412.01)' 0 0 412.01 800 '6'
    Invoke-Case 'left -1 (tolerance)' -1 0 200 100 '0'
    Invoke-Case 'left -1.01' -1.01 0 200 100 '6'
    Invoke-Case 'top -1 (tolerance)' 0 -1 200 100 '0'
    Invoke-Case 'top -1.01' 0 -1.01 200 100 '6'
    Invoke-Case 'bottom 801 (tolerance)' 0 701 200 100 '0'
    Invoke-Case 'bottom 801.01' 0 701.01 200 100 '6'
    Invoke-Case 'genuinely outside right' 500 100 100 100 '6'
    Invoke-Case 'genuinely outside below' 0 900 100 100 '6'
    Invoke-Case 'mostly clipped (starts at 410, 100 wide)' 410 100 100 100 '6'
    # Tiny box straddling the edge: within tolerance on every edge but its centre (411.75) is outside the viewport.
    Invoke-Case 'tiny box centre outside the viewport' 411.5 100 0.5 10 '6'
    Invoke-Case 'zero width' 100 100 0 10 '6'
    Invoke-Case 'zero height' 100 100 10 0 '6'
} finally {
    if ($proc -and -not $proc.HasExited) { Stop-Process -Id $proc.Id -Force }
    Remove-Item -Recurse -Force $testDir -ErrorAction SilentlyContinue
}
if ($script:failures -gt 0) { Write-Output ('FAILED: ' + $script:failures); exit 1 }
Write-Output 'all ok'
