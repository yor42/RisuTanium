// node restore-inpage.mjs <port> --file <fixture.bin> --out <result.json> [--chunk-mib 3] [--nav-wait-sec 120] [--trigger-wait-sec 90] [--no-nav]
// In-page File route for the S3 restore rows (maintainer ruling 2026-12-11): streams the fixture into the page over the forwarded devtools
// port as base64 chunks (each becomes one Blob part), builds a File with the fixture's name, checks size and sha256 against the host file,
// then runs the app's own Settings > Data "restore from file" button handler (settingsRestore.restoreFromBinFile ->
// backupRouter.loadBackupFromPicker -> openDomPicker). Only the system picker is skipped: the page hands the File to the file input the
// handler clicks and fires its `change`. The replace-data confirmations are answered yes in-page. The upload ends before the trigger, so
// the recorder's t0 (set at that `change`) excludes the transfer. Exit 0 = the change was delivered (the restore is running);
// 2 = no page / bad args, 3 = upload or verify failed, 4 = restore entry not reachable or no change within the wait, 5 = unexpected.
import { createReadStream, writeFileSync, openSync, readSync, closeSync, statSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { basename } from 'node:path'
import { planChunks, MIB, PAGE_INIT, pageAppend, pageBuild, pageHash, PAGE_ARM_PICK, PAGE_FIND_BUTTON, PAGE_NAV, PAGE_CLICK_RESTORE, PAGE_STATE } from './inpage-lib.mjs'

const argv = process.argv.slice(2)
const port = argv[0]; const o = { chunkMib: 3, navWait: 120, trigWait: 90, nav: true }
for (let i = 1; i < argv.length; i++) {
  if (argv[i] === '--file') o.file = argv[++i]
  else if (argv[i] === '--out') o.out = argv[++i]
  else if (argv[i] === '--chunk-mib') o.chunkMib = Number(argv[++i])
  else if (argv[i] === '--nav-wait-sec') o.navWait = Number(argv[++i])
  else if (argv[i] === '--trigger-wait-sec') o.trigWait = Number(argv[++i])
  else if (argv[i] === '--no-nav') o.nav = false
}
if (!port || !o.file || !o.out) { console.error('usage: node restore-inpage.mjs <port> --file <fixture> --out <result.json> [--chunk-mib N] [--nav-wait-sec N] [--trigger-wait-sec N] [--no-nav]'); process.exit(2) }
const out = { file: o.file, name: basename(o.file), chunkMib: o.chunkMib, phase: 'start', ok: false }
const done = (code) => { try { writeFileSync(o.out, JSON.stringify(out, null, 1)) } catch (e) {} process.exit(code) }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const size = statSync(o.file).size
const hostSha = await new Promise((resolve, reject) => { const h = createHash('sha256'); createReadStream(o.file).on('data', (d) => h.update(d)).on('end', () => resolve(h.digest('hex'))).on('error', reject) })
out.hostSize = size; out.hostSha = hostSha

const targets = await (await fetch('http://127.0.0.1:' + port + '/json', { signal: AbortSignal.timeout(15000) })).json()
const page = targets.find((t) => t.type === 'page' && !String(t.url).startsWith('devtools://'))
if (!page) { out.error = 'no page target'; done(2) }
const socket = new WebSocket(page.webSocketDebuggerUrl)
let nextId = 1; const waiting = new Map()
socket.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id !== undefined && waiting.has(m.id)) { const r = waiting.get(m.id); waiting.delete(m.id); r(m) } }
await new Promise((r) => { socket.onopen = r })
const send = (method, params = {}, timeoutMs = 120000) => new Promise((resolve, reject) => {
  const id = nextId++; const t = setTimeout(() => { waiting.delete(id); reject(new Error('cdp timeout ' + method)) }, timeoutMs)
  waiting.set(id, (m) => { clearTimeout(t); resolve(m) }); socket.send(JSON.stringify({ id, method, params }))
})
const evalJs = async (expression, timeoutMs = 120000) => {
  const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }, timeoutMs)
  if (r.error || (r.result && r.result.exceptionDetails)) throw new Error('page error: ' + JSON.stringify(r.error || r.result.exceptionDetails.exception || r.result.exceptionDetails).slice(0, 300))
  return r.result.result.value
}

try {
  // 1. Upload: base64 chunks appended as Blob parts; the transfer is finished (and verified) before anything is triggered.
  out.phase = 'upload'
  await evalJs(PAGE_INIT, 20000)
  const plan = planChunks(size, Math.round(o.chunkMib * MIB))
  const fd = openSync(o.file, 'r'); const upStart = Date.now()
  try {
    let sent = 0; let lastLog = 0
    for (const [off, len] of plan) {
      const buf = Buffer.allocUnsafe(len); let got = 0
      while (got < len) { const n = readSync(fd, buf, got, len - got, off + got); if (n <= 0) throw new Error('short host read at ' + (off + got)); got += n }
      const total = await evalJs(pageAppend(buf.toString('base64')), 120000)
      sent += len
      if (total !== sent) throw new Error('page byte count ' + total + ' != sent ' + sent)
      if (Date.now() - lastLog > 10000) { lastLog = Date.now(); console.log('upload ' + Math.round(sent / MIB) + '/' + Math.round(size / MIB) + ' MiB') }
    }
  } finally { closeSync(fd) }
  out.uploadMs = Date.now() - upStart; out.chunks = plan.length
  // 2. File + verification against the host file.
  out.phase = 'verify'
  const built = await evalJs(pageBuild(out.name, statSync(o.file).mtimeMs), 60000)
  out.pageSize = built.size; out.pageName = built.name
  const hs = Date.now()
  const hashed = await evalJs(pageHash(), 30 * 60 * 1000)
  out.hashMs = Date.now() - hs; out.pageSha = hashed.sha
  if (built.size !== size || built.name !== out.name || hashed.size !== size || hashed.sha !== hostSha) { out.error = 'verification mismatch (size, name or sha256)'; done(3) }
  out.verified = true
  // 3. The restore entry: the Settings > Data restore-file button (the page must show it; reached through the app's own buttons).
  out.phase = 'trigger'
  await evalJs(PAGE_ARM_PICK, 20000)
  let found = await evalJs(PAGE_FIND_BUTTON, 20000)
  const navEnd = Date.now() + o.navWait * 1000; out.navLog = []
  while (!found.found && Date.now() < navEnd) {
    if (o.nav) out.navLog.push((await evalJs(PAGE_NAV, 20000)).log)
    await sleep(1500)
    found = await evalJs(PAGE_FIND_BUTTON, 20000)
  }
  if (!found.found) { out.error = 'restore button not reachable'; out.visibleParts = found.parts; done(4) }
  out.hostTriggerMs = Date.now()
  const clicked = await evalJs(PAGE_CLICK_RESTORE, 20000)
  if (!clicked) { out.error = 'restore button vanished before the click'; done(4) }
  // 4. Wait for the first-question answers and the change; the page then restores and finally reloads (evaluate may fail from then on).
  const endAt = Date.now() + o.trigWait * 1000; let st = null
  while (Date.now() < endAt) {
    try { const raw = await evalJs(PAGE_STATE, 8000); st = raw ? JSON.parse(raw) : null } catch (e) { out.stateError = String(e.message || e); break }
    if (st && st.changed) break
    await sleep(500)
  }
  out.state = st
  if (!st || !st.changed) { out.error = 'no file change within the wait (busy refusal, a question left open or the entry did not open a picker)'; done(4) }
  out.ok = true; out.phase = 'delivered'
  console.log('IN-PAGE RESTORE DELIVERED name=' + out.name + ' confirms=' + st.confirms.length + ' uploadMs=' + out.uploadMs)
  done(0)
} catch (e) {
  out.error = String(e && e.message || e)
  done(out.phase === 'trigger' ? 4 : 3)
}
