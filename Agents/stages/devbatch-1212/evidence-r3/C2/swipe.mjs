import { connect, sleep } from './lib.mjs'
const c = await connect()
const rd = `(()=>{const e=[...document.querySelectorAll('div')].find(e=>/relative flex grow w-full flex-col items-center overflow-x-h/.test(e.className+''));return e?e.scrollTop:null})()`
console.log('before', await c.ev(rd))
for (let k=0;k<6;k++){ await c.touch('touchStart',[[50,280]]); for(let y=280;y>=40;y-=20){ await c.touch('touchMove',[[50,y]]); await sleep(16)} await c.touch('touchEnd',[]); await sleep(500) }
await sleep(1500)
console.log('after', await c.ev(rd))
await c.shot('rail-scrolled'); process.exit(0)
