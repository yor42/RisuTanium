// node device-run.mjs --port <forwarded devtools port> --row <row> [--out <dir outside the checkout>]
// One device or PC measurement-build row through __risuScriptMeasure over CDP (Runtime.evaluate, awaitPromise,
// returnByValue). The forward to the WebView devtools socket (`adb forward tcp:<port> localabstract:webview_devtools_remote_<pid>`)
// is the caller's, made through the guard. Rows (the fixtures are src/ts/process/mcp/script/tests/luaFixtures.ts):
//   control          return 2+2
//   hang:<A|B|Cprime|D>   one hang shape at the real 10 s cap
//   kill-cycle       one D4 cycle (12 MiB ballast, then a loop, killed at 400 ms); the caller loops 20 times
//   stair            D5(i) the staircase at timeMs 60000, through run
//   stair-caps       D5(ii) the staircase at the real caps, through run
//   corpus:<name>    D5(iv) one corpus script at the real caps
//   uncaught40       D5(v) uncaught 40 MiB, expects memory-cap
//   pcall40          D5(v) pcall variant, expects ok 'survived:false:not enough memory'
//   churn            D5(v) 8 MiB churn, expects ok 8388608
// Output: one JSON line on stdout and <out>/device-run-<row>.json. Renderer RSS is read separately by rss.mjs, by pid.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { CHURN, CORPUS, HANG_SHAPES, STAIR } from '../../../src/ts/process/mcp/script/tests/luaFixtures.ts'

const require = createRequire(import.meta.url)
const WebSocket = require('ws')
const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..')
const argv = process.argv.slice(2)
const arg = (k) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : null }
const port = Number(arg('--port'))
const row = arg('--row')
const out = path.resolve(arg('--out') || path.join(os.tmpdir(), 'lua-worker', 'out'))
if (!Number.isInteger(port) || !row || !path.relative(repo, out).startsWith('..')) {
  console.error('usage: node device-run.mjs --port <n> --row <row> [--out <dir outside the checkout>]')
  process.exit(2)
}

const rows = {
  control: ['run', 'return 2+2', {}],
  'kill-cycle': ['run', `local b = string.rep('x', 12*1048576) while true do end`, { timeMs: 400 }],
  stair: ['run', STAIR, { timeMs: 60000 }],
  'stair-caps': ['run', STAIR, {}],
  uncaught40: ['run', `return #string.rep('x', 40*1024*1024)`, {}],
  pcall40: ['run', `local ok, e = pcall(string.rep, 'x', 40*1024*1024) return 'survived:' .. tostring(ok) .. ':' .. tostring(e)`, {}],
  churn: ['run', CHURN, {}],
}
for (const [name, source] of Object.entries(HANG_SHAPES)) rows['hang:' + name] = ['run', source, {}]
for (const [name, source] of CORPUS) rows['corpus:' + name] = ['run', source, {}]
if (!rows[row]) { console.error('unknown row: ' + row + '; rows: ' + Object.keys(rows).join(', ')); process.exit(2) }

const list = await (await fetch(`http://127.0.0.1:${port}/json`)).json()
const page = list.find((x) => x.type === 'page')
if (!page) { console.error('device-run: no page target'); process.exit(2) }
const ws = new WebSocket(page.webSocketDebuggerUrl, { perMessageDeflate: false })
await new Promise((r) => ws.on('open', r))
const [method, source, caps] = rows[row]
const expression = `(async () => { if (typeof __risuScriptMeasure !== 'object') return { missing: true }; return await __risuScriptMeasure.${method}(${JSON.stringify(source)}, {}, undefined, ${JSON.stringify(caps)}) })()`
const reply = await new Promise((resolve, reject) => {
  ws.on('message', (data) => {
    const m = JSON.parse(data)
    if (m.id === 1) m.error ? reject(new Error(JSON.stringify(m.error))) : resolve(m.result)
  })
  ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true } }))
})
ws.close()
const value = reply.exceptionDetails ? { exception: JSON.stringify(reply.exceptionDetails).slice(0, 400) } : reply.result.value
fs.mkdirSync(out, { recursive: true })
const record = { row, at: new Date().toISOString(), value }
fs.writeFileSync(path.join(out, `device-run-${row.replace(/[^\w-]/g, '_')}.json`), JSON.stringify(record, null, 2))
console.log(JSON.stringify(record))
