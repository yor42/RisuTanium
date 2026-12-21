// Scratch mock 2 for rowsweep2. node mock2.mjs <port>. Control file ctl.json (re-read per request):
// {delayMs, text, tickMs, toolCalls:[{name,args}]}. Log: time path stream status tools? toolresult-head.
import https from 'node:https'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
const dir = path.dirname(fileURLToPath(import.meta.url))
const port = Number(process.argv[2])
if (!Number.isInteger(port) || port < 1) { console.error('usage: node mock2.mjs <port>'); process.exit(2) }
const logFile = path.join(dir, `mock-${port}.log`)
const cert = fs.readFileSync(path.join(dir, 'leaf.pem'), 'utf8') + fs.readFileSync(path.join(dir, 'ca.pem'), 'utf8')
const key = fs.readFileSync(path.join(dir, 'leaf.key'))
const ctl = () => { try { return JSON.parse(fs.readFileSync(path.join(dir, `ctl-${port}.json`), 'utf8')) } catch { return {} } }
const log = (s) => fs.appendFileSync(logFile, `${new Date().toISOString()} ${s}\n`)
const chunk = (delta, fin) => 'data: ' + JSON.stringify({ id: 'mock-1', object: 'chat.completion.chunk', created: 1, model: 'mock', choices: [{ index: 0, delta, finish_reason: fin }] }) + '\n\n'
const server = https.createServer({ key, cert }, (req, res) => {
  const p = (req.url || '').split('?')[0]
  const bufs = []
  req.on('data', (d) => bufs.push(d))
  req.on('end', () => {
    const c = ctl()
    let body = {}
    try { body = JSON.parse(Buffer.concat(bufs).toString('utf8') || '{}') } catch { /* not json */ }
    const stream = body.stream === true
    const msgs = Array.isArray(body.messages) ? body.messages : []
    const hasTools = Array.isArray(body.tools) && body.tools.length > 0
    const toolMsgs = msgs.filter((m) => m && m.role === 'tool')
    const names = hasTools ? body.tools.map((t) => t?.function?.name).filter(Boolean).join(',') : ''
    if (req.method !== 'POST' || !(p.endsWith('/chat/completions') || p === '/v1' || p === '/v1/')) {
      res.writeHead(404, { 'content-type': 'application/json' }); res.end('{"error":"not found"}'); log(`${p} stream=${stream} status=404`); return
    }
    log(`${p} stream=${stream} ARRIVE tools=[${names}] toolmsgs=${toolMsgs.length}`)
    const last = toolMsgs[toolMsgs.length - 1]
    if (last) log(`toolresult#${toolMsgs.length}: ${String(typeof last.content === 'string' ? last.content : JSON.stringify(last.content)).replace(/\s+/g, ' ').slice(0, 160)}`)
    const calls = Array.isArray(c.toolCalls) ? c.toolCalls : []
    const next = hasTools ? calls[toolMsgs.length] : undefined
    setTimeout(() => {
      if (next) {
        const tc = { index: 0, id: `call_${toolMsgs.length}`, type: 'function', function: { name: next.name, arguments: JSON.stringify(next.args || {}) } }
        if (stream) {
          res.writeHead(200, { 'content-type': 'text/event-stream' })
          res.write(chunk({ role: 'assistant', content: null, tool_calls: [tc] }, null)); res.write(chunk({}, 'tool_calls')); res.end('data: [DONE]\n\n')
        } else {
          const b = JSON.stringify({ id: 'mock-1', object: 'chat.completion', created: 1, model: 'mock', choices: [{ index: 0, message: { role: 'assistant', content: null, tool_calls: [{ id: tc.id, type: 'function', function: tc.function }] }, finish_reason: 'tool_calls' }], usage: { prompt_tokens: 5, completion_tokens: 3, total_tokens: 8 } })
          res.writeHead(200, { 'content-type': 'application/json', 'content-length': Buffer.byteLength(b) }); res.end(b)
        }
        log(`${p} stream=${stream} status=200 TOOLCALL ${next.name}`); return
      }
      const TEXT = typeof c.text === 'string' ? c.text : 'Synthetic reply one'
      if (stream) {
        res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' })
        res.write(chunk({ role: 'assistant', content: '' }, null))
        let i = 0
        const parts = TEXT.split(/(?<=[ .!?\n])/)
        const tick = () => {
          if (i < parts.length) { res.write(chunk({ content: parts[i++] }, null)); setTimeout(tick, Number(c.tickMs) || 20); return }
          res.write(chunk({}, 'stop')); res.end('data: [DONE]\n\n'); log(`${p} stream=${stream} status=200 DONE text`)
        }
        tick()
      } else {
        const b = JSON.stringify({ id: 'mock-1', object: 'chat.completion', created: 1, model: 'mock', choices: [{ index: 0, message: { role: 'assistant', content: TEXT }, finish_reason: 'stop' }], usage: { prompt_tokens: 5, completion_tokens: 3, total_tokens: 8 } })
        res.writeHead(200, { 'content-type': 'application/json', 'content-length': Buffer.byteLength(b) }); res.end(b); log(`${p} stream=${stream} status=200 DONE text`)
      }
    }, Number(c.delayMs) || 0)
  })
})
server.listen(port, '127.0.0.1', () => console.log(`mock2 listening 127.0.0.1:${port}`))
