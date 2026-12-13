import { connect } from './lib.mjs'
const c = await connect(); console.log(await c.shot('post-restore-home')); process.exit(0)
