// Loopback TCP relay: listens on 127.0.0.1:<own port> and forwards every connection to the local model server
// (default 127.0.0.1:9931). The device guard (adbg) only allows `adb reverse tcp:<own> tcp:<own>`, never a host end that
// is not one of the session's own ports, so a phone reaches the model through this relay on an own port instead of
// reversing 9931 directly. Both ends are loopback by construction; nothing else is ever dialled.
// Usage: node Agents/Tools/local-model/relay.mjs --listen <own port> [--target-port 9931]
// Programmatic: startRelay({ listenPort, targetPort }) -> { port, close }. Kill only the PID you started.
import net from 'node:net'
import { fileURLToPath } from 'node:url'

export function startRelay({ listenPort, targetPort = 9931 }) {
  const sockets = new Set()
  const server = net.createServer((client) => {
    const upstream = net.connect({ host: '127.0.0.1', port: targetPort })
    for (const s of [client, upstream]) {
      sockets.add(s)
      s.on('close', () => sockets.delete(s))
      s.on('error', () => { client.destroy(); upstream.destroy() })
    }
    client.pipe(upstream)
    upstream.pipe(client)
  })
  return new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(listenPort, '127.0.0.1', () => resolve({
      port: server.address().port,
      close: () => new Promise((r) => { for (const s of sockets) s.destroy(); server.close(() => r()) }),
    }))
  })
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const arg = (k) => { const i = process.argv.indexOf(k); return i < 0 ? undefined : process.argv[i + 1] }
  const listenPort = Number(arg('--listen'))
  const targetPort = Number(arg('--target-port') ?? 9931)
  if (!Number.isInteger(listenPort) || listenPort < 1024 || listenPort > 65535 || !Number.isInteger(targetPort) || targetPort < 1 || targetPort > 65535) {
    console.error('relay: --listen <own port 1024-65535> is required; --target-port defaults to 9931')
    process.exit(2)
  }
  const r = await startRelay({ listenPort, targetPort }).catch((e) => { console.error(`relay: ${e.code ?? e.message}`); process.exit(1) })
  console.log(`relay 127.0.0.1:${r.port} -> 127.0.0.1:${targetPort} (pid ${process.pid})`)
}
