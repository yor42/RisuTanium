// node cdp-drive.mjs <port> --timeout <ms> -f <file.js> --out <result.json> --guard <adbg.mjs> --serial <s> --log <guard log>
//      --pkg <package> --calls <calls.log> [--on "<mark text>=kill" | "<mark text>=reload" | "<mark text>=meminfo:<outfile>" | "<mark text>=gfxreset"]...
// One CDP session that (a) evaluates the file, (b) receives the page's marks (the `__mark` binding) as they happen and
// (c) on the first mark equal to an --on text issues one host action at once:
//   kill      one guard call `-- shell am force-stop <pkg>` (a single guard call: the guard has no open-shell form)
//   reload    CDP Page.reload on the same session
//   meminfo   one guard call `-- shell dumpsys meminfo --package <pkg>`, stdout to <outfile>
//   gfxreset  one guard call `-- shell dumpsys gfxinfo <pkg> reset`
// The result file holds every mark with its host receive time, every action with issue time and exit code, the CDP
// disconnect time, and the evaluation value when it came back. Times are host monotonic milliseconds (hostT) and wall ms.
// Exit codes: 0 evaluation returned, 5 the socket closed before the evaluation returned (expected after a kill),
// 6 a reload ended the evaluation, 3 timeout, 4 connection or protocol error, 2 usage.
import { readFileSync, writeFileSync, appendFileSync, createWriteStream } from 'node:fs'
import { spawn } from 'node:child_process'

const argv = process.argv.slice(2)
const port = argv[0]
const o = { timeout: 600000, on: [] }
for (let i = 1; i < argv.length; i++) {
  const a = argv[i]
  if (a === '--timeout') o.timeout = Number(argv[++i])
  else if (a === '-f') o.file = argv[++i]
  else if (a === '--out') o.out = argv[++i]
  else if (a === '--guard') o.guard = argv[++i]
  else if (a === '--serial') o.serial = argv[++i]
  else if (a === '--log') o.log = argv[++i]
  else if (a === '--pkg') o.pkg = argv[++i]
  else if (a === '--calls') o.calls = argv[++i]
  else if (a === '--on') o.on.push(argv[++i])
}
if (!port || !o.file || !o.out || !o.guard || !o.serial || !o.log || !o.pkg || !Number.isFinite(o.timeout)) {
  console.error('usage: see the header of cdp-drive.mjs'); process.exit(2)
}
const triggers = new Map()
for (const spec of o.on) {
  const cut = spec.lastIndexOf('=')
  const text = spec.slice(0, cut), action = spec.slice(cut + 1)
  if (cut < 1 || !/^(kill|reload|gfxreset|meminfo:.+)$/.test(action)) { console.error('bad --on ' + spec); process.exit(2) }
  triggers.set(text, action)
}
const mono = () => Number(process.hrtime.bigint()) / 1e6
const t0 = mono(), wall0 = Date.now()
const rel = (t) => Math.round((t - t0) * 1000) / 1000
const result = { startedWall: wall0, port, file: o.file, triggers: [...triggers.entries()], marks: [], actions: [], evalValue: null, evalError: null,
  evalReturnedAt: null, disconnectedAt: null, reloadAt: null, exit: null }
let finished = false
const pendingChildren = []

function finish(code) {
  if (finished) return
  finished = true
  Promise.all(pendingChildren).then(() => {
    result.exit = code
    writeFileSync(o.out, JSON.stringify(result))
    process.exit(code)
  })
}
setTimeout(() => { result.timedOut = true; finish(3) }, o.timeout)

function guardCall(label, shellArgs, outFile) {
  const args = [o.guard, '--serial', o.serial, '--log', o.log, '--own-ports', String(port), '--own-package', o.pkg, '--', ...shellArgs]
  const action = { label, args: shellArgs, issuedAt: rel(mono()), issuedWall: Date.now(), exit: null, doneAt: null }
  result.actions.push(action)
  pendingChildren.push(new Promise((resolve) => {
    const child = spawn(process.execPath, args, { stdio: ['ignore', outFile ? 'pipe' : 'ignore', 'ignore'], windowsHide: true })
    if (outFile) child.stdout.pipe(createWriteStream(outFile))
    child.on('close', (code) => {
      action.exit = code; action.doneAt = rel(mono())
      if (o.calls) appendFileSync(o.calls, `${action.issuedWall}\t${code}\tcdp-drive ${label}: ${shellArgs.join(' ')}\n`)
      resolve()
    })
    child.on('error', () => { action.exit = -1; action.doneAt = rel(mono()); resolve() })
  }))
}

let targets
try { targets = await (await fetch('http://127.0.0.1:' + port + '/json', { signal: AbortSignal.timeout(15000) })).json() }
catch (e) { result.error = 'target list failed: ' + (e && e.message); finish(4); await new Promise(() => {}) }
const page = targets.find((t) => t.type === 'page' && !String(t.url).startsWith('devtools://'))
if (!page) { result.error = 'no page target'; finish(2); await new Promise(() => {}) }

const socket = new WebSocket(page.webSocketDebuggerUrl)
let nextId = 1
const waiting = new Map()
const send = (method, params = {}) => new Promise((resolve) => { const id = nextId++; waiting.set(id, resolve); socket.send(JSON.stringify({ id, method, params })) })
const fired = new Set()

function onMark(payload) {
  const hostT = rel(mono())
  result.marks.push({ hostT, wall: Date.now(), text: payload })
  const action = triggers.get(payload)
  if (action === undefined || fired.has(payload)) return
  fired.add(payload)
  if (action === 'kill') guardCall('kill', ['shell', 'am', 'force-stop', o.pkg])
  else if (action === 'gfxreset') guardCall('gfxreset', ['shell', 'dumpsys', 'gfxinfo', o.pkg, 'reset'])
  else if (action.startsWith('meminfo:')) guardCall('meminfo', ['shell', 'dumpsys', 'meminfo', '--package', o.pkg], action.slice(8))
  else if (action === 'reload') {
    result.reloadAt = hostT
    send('Page.reload', {}).then((r) => { result.reloadAnswer = r.error ? r.error : 'ok'; setTimeout(() => finish(6), 4000) })
  }
}

socket.onopen = async () => {
  await send('Runtime.enable')
  await send('Runtime.addBinding', { name: '__mark' })
  await send('Page.enable')
  result.evalStartedAt = rel(mono())
  const expression = readFileSync(o.file, 'utf8')
  send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }).then((r) => {
    result.evalReturnedAt = rel(mono())
    if (r.error) result.evalError = JSON.stringify(r.error)
    else if (r.result && r.result.exceptionDetails) result.evalError = JSON.stringify(r.result.exceptionDetails).slice(0, 2000)
    else result.evalValue = r.result && r.result.result ? r.result.result.value : null
    finish(result.reloadAt !== null ? 6 : 0)
  })
}
socket.onmessage = (event) => {
  const m = JSON.parse(event.data)
  if (m.id !== undefined && waiting.has(m.id)) { const r = waiting.get(m.id); waiting.delete(m.id); r(m); return }
  if (m.method === 'Runtime.bindingCalled' && m.params && m.params.name === '__mark') onMark(String(m.params.payload))
}
socket.onerror = () => { if (result.disconnectedAt === null) { result.disconnectedAt = rel(mono()); result.disconnectedWall = Date.now(); result.socketError = true } }
socket.onclose = () => {
  if (result.disconnectedAt === null) { result.disconnectedAt = rel(mono()); result.disconnectedWall = Date.now() }
  if (result.evalReturnedAt === null) finish(result.reloadAt !== null ? 6 : 5)
}
