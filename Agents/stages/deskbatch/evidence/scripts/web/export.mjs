import { c, xy, mclick, sleep } from './k.mjs'
import fs from 'node:fs'
const D = 'C:/Users/yor42/AppData/Local/Temp/risu-deskbatch/w1/data/dl/'
const [,, label, newname, tag] = process.argv
await mclick('OK', true); await sleep(800)
console.log('count', JSON.stringify((await c.text()).match(/\d+ (characters|캐릭터)/)?.[0]))
await xy(40, 23); await sleep(1000); await xy(40, 84); await sleep(1500)
console.log('bf', await mclick('Backup & Files')); await sleep(1500)
const before = new Set(fs.readdirSync(D))
console.log('save', await mclick(label, true)); await sleep(1500)
console.log('confirm', JSON.stringify((await c.text()).replace(/\s+/g,' ').slice(-60)))
console.log('yes', await mclick('YES', true))
let nf = null
for (let i = 0; i < 60 && !nf; i++) { await sleep(3000); nf = fs.readdirSync(D).find(n => !before.has(n) && !/crdownload|tmp/.test(n)) }
await sleep(2000)
console.log('new file', nf, nf && fs.statSync(D + nf).size)
if (nf) fs.renameSync(D + nf, D + newname)
console.log(JSON.stringify((await c.text()).replace(/\s+/g,' ').slice(-200))); console.log(await c.shotN(tag)); process.exit(0)
