import fs from 'node:fs'
import { connect } from './lib.mjs'
const c = await connect()
const v = await c.ev(`JSON.stringify({t0:window.__h1759t0, L:window.__h1759||[]})`)
fs.writeFileSync(process.argv[2], v); console.log('bytes', v.length)
process.exit(0)
