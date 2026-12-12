import { spawn } from 'node:child_process'
import fs from 'node:fs'
const exe = process.argv[2]
const p = spawn(exe, ['/S'], { shell: false, stdio: 'ignore', detached: true })
p.unref()
fs.writeFileSync('out/setup-pid.txt', String(p.pid))
console.log('pid', p.pid)
