import { connect, RUN } from './lib.mjs'
const c = await connect()
console.log(await c.ev(`JSON.stringify({w:innerWidth,h:innerHeight,dpr:devicePixelRatio,nav:[...document.querySelectorAll('nav,[role=navigation],aside')].map(e=>e.tagName+'.'+(e.className+'').slice(0,60)+' '+Math.round(e.getBoundingClientRect().width)+'x'+Math.round(e.getBoundingClientRect().height)),ch:(document.body.innerText.match(/Characters \\(\\d+\\)/)||[])[0]})`))
await c.shot('wm-1'); process.exit(0)
