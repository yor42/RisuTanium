// node cfgread.mjs <dir>: prints ONLY, per config unit (type 11), the unit key tail, whether `lastHomeMode` exists and its value. Nothing else is printed.
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
const dir = process.argv[2]
let configUnits = 0, unparsed = 0
for (const name of readdirSync(dir)) {
  const p = join(dir, name)
  if (!statSync(p).isFile()) continue
  const b = readFileSync(p)
  if (b.length < 20 || b.toString('latin1', 0, 4) !== 'RSAL' || b[5] !== 11) continue
  configUnits++
  const len = b.readUInt32LE(8)
  let o
  try { o = JSON.parse(b.subarray(16, 16 + len).toString('utf8')) } catch { unparsed++; console.log(name.slice(-8), 'UNPARSEABLE'); continue }
  const f = o && o.f
  const has = !!f && Object.prototype.hasOwnProperty.call(f, 'lastHomeMode')
  console.log(name.slice(-8), 'fieldCount=' + (f ? Object.keys(f).length : -1), 'lastHomeMode exists=' + has, has ? 'value=' + JSON.stringify(f.lastHomeMode) : '')
}
console.log('configUnits=' + configUnits, 'unparsed=' + unparsed)
