// Capture proxy for the updater's native requests. Forwards nothing. Usage: node proxy.mjs <port> <refuse|tls> <logfile>
import http from 'node:http'
import tls from 'node:tls'
import fs from 'node:fs'
const R = 'C:/Users/yor42/AppData/Local/Temp/risu-deskbatch/d1c'
const [port, mode, log] = [Number(process.argv[2]), process.argv[3], process.argv[4]]
const out = (o) => fs.appendFileSync(log, JSON.stringify({ t: new Date().toISOString(), ...o }) + '\n')
const key = fs.readFileSync(R + '/k.pem')
const cert = fs.readFileSync(R + '/c.pem')
const srv = http.createServer((req, res) => {
  out({ kind: 'http', method: req.method, url: req.url, headers: req.headers })
  res.writeHead(502); res.end('blocked')
})
const tlsSrv = tls.createServer({ key, cert }, (s) => { out({ kind: 'tls-handshake-completed' }); s.destroy() })
tlsSrv.on('tlsClientError', (e) => out({ kind: 'tlsClientError', msg: String(e.message), code: e.code }))
srv.on('connect', (req, sock, head) => {
  out({ kind: 'CONNECT', target: req.url, headers: req.headers, headBytes: head.length })
  if (mode === 'refuse') { sock.end('HTTP/1.1 403 Forbidden\r\n\r\n'); return }
  sock.write('HTTP/1.1 200 Connection Established\r\n\r\n')
  tlsSrv.emit('connection', sock)
})
srv.on('clientError', (e, s) => { out({ kind: 'clientError', msg: String(e.message) }); s.destroy() })
srv.listen(port, '127.0.0.1', () => out({ kind: 'listening', port, mode }))
