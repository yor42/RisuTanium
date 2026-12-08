// #1447 plan v3 probe: what an empty or undefined glue location does in Node (mutant observability for the
// "no LuaFactory without a bundled glue location" leg), and the strict growth rule at boundary rows.
// Usage: node glue.mjs <worktree>
import { createRequire } from 'node:module'
const require = createRequire(process.argv[2] + '/package.json')
const { LuaFactory } = require('wasmoon')
for (const loc of ['', undefined]) {
  try {
    const f = new LuaFactory(loc)
    const e = await f.createEngine({ openStandardLibs: true, injectObjects: false, enableProxy: false, traceAllocations: true })
    console.log(`glue ${JSON.stringify(loc)}: engine created, 2+2 = ${e.doStringSync('return 2+2')}`)
  } catch (err) {
    console.log(`glue ${JSON.stringify(loc)}: THREW ${String(err && err.message).slice(0, 120)}`)
  }
}
const MiB = 1024 * 1024
const LINEAR = 128 * MiB
const align64k = (x) => Math.ceil(x / 65536) * 65536
const refuses = (b, nsize) => align64k(Math.max(b + nsize + MiB, b * 1.2)) > LINEAR
for (const [b, n] of [[95 * MiB, 32 * MiB], [95 * MiB, 32 * MiB + 1], [106 * MiB, 64], [107 * MiB, 64], [16 * MiB, 32 * MiB], [120 * MiB, MiB]]) {
  console.log(`b=${b / MiB} MiB nsize=${n} -> ${refuses(b, n) ? 'refused' : 'allowed'}`)
}
