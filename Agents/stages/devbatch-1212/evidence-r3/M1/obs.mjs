import { connect } from './lib.mjs'
import fs from 'node:fs'
const c = await connect(); console.log(await c.ev(fs.readFileSync('obs.js','utf8').replace(/\n/g,'\n'))); process.exit(0)
