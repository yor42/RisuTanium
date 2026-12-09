// node pc-serve.mjs <dir> [--port 6301]
// A static loopback server for the built harness page. It answers only 127.0.0.1 and serves nothing outside <dir>.
// Run it as a background job; it stays up until stopped. Exit codes: 2 bad argument, 3 port in use.
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'

const argv = process.argv.slice(2)
const root = argv[0] ? path.resolve(argv[0]) : null
const flag = argv.indexOf('--port')
const port = flag >= 0 ? Number(argv[flag + 1]) : 6301
if (!root || !fs.existsSync(root) || !Number.isInteger(port) || port < 1024 || port > 65535) {
  console.error('usage: node pc-serve.mjs <dir> [--port 6301]')
  process.exit(2)
}
const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.json': 'application/json' }

const server = http.createServer((req, res) => {
  const target = path.resolve(root, '.' + decodeURIComponent(new URL(req.url, 'http://127.0.0.1').pathname))
  const rel = path.relative(root, target)
  const file = rel === '' ? path.join(root, 'index.html') : target
  if (rel.startsWith('..') || path.isAbsolute(rel) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
    res.writeHead(404).end()
    return
  }
  res.writeHead(200, { 'content-type': types[path.extname(file)] || 'application/octet-stream' })
  fs.createReadStream(file).pipe(res)
})
server.on('error', (e) => { console.error('pc-serve: ' + e.message); process.exit(e.code === 'EADDRINUSE' ? 3 : 1) })
server.listen(port, '127.0.0.1', () => console.log('pc-serve: http://127.0.0.1:' + port + '/'))
