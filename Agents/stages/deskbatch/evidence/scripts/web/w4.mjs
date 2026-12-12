import { c, xy, mclick, sleep } from './k.mjs'
await mclick('OK', true); await sleep(500)
await xy(40, 23); await sleep(1000); await xy(40, 84); await sleep(1500)
console.log('bf', await mclick('Backup & Files')); await sleep(1500)
console.log('load', await mclick('Load Backup Locally', true)); await sleep(1500)
console.log('confirm', JSON.stringify((await c.text()).replace(/\s+/g,' ').slice(-90)))
await c.shotN('50-w4-confirm')
console.log('no', await mclick('NO', true)); await sleep(2500)
console.log(JSON.stringify((await c.text()).replace(/\s+/g,' ').slice(-120))); console.log(await c.shotN('51-w4-after-no')); process.exit(0)
