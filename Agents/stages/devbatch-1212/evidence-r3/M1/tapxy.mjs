import { connect, sleep } from './lib.mjs'
const c = await connect(); await c.tap(Number(process.argv[2]), Number(process.argv[3])); await sleep(1200)
console.log(await c.ev("document.body.innerText.replace(/\\s+/g,' ').slice(0,200)")); process.exit(0)
