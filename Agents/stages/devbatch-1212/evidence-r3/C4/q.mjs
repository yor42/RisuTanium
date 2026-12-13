// q.mjs <js expression>  : evaluate once, print JSON
import { connect } from './lib.mjs'
const c = await connect()
const v = await c.ev(process.argv[2])
console.log(typeof v === 'string' ? v : JSON.stringify(v))
process.exit(0)
