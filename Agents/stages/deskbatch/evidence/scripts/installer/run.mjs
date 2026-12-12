import { spawnSync } from 'node:child_process'
const [exe, ...args] = process.argv.slice(2)
const t = Date.now()
const r = spawnSync(exe, args, { shell: false, stdio: 'ignore', timeout: 120000 })
console.log(JSON.stringify({ exe: exe.split(/[\/]/).pop(), status: r.status, signal: r.signal, ms: Date.now() - t }))
