import { attach } from './lib.mjs'
import fs from 'node:fs'
const tag=process.argv[2]||'a'
const t0=Date.now()
const c=await attach()
let info
for(let i=0;i<200;i++){ info=await c.ev(`JSON.stringify({url:location.href,title:document.title,w:innerWidth,h:innerHeight,tauri:typeof window.__TAURI_INTERNALS__,len:document.body?document.body.innerText.length:0})`); if(info&&JSON.parse(info).len>20)break; await new Promise(r=>setTimeout(r,250)) }
const ms=Date.now()-t0
await new Promise(r=>setTimeout(r,4000))
await c.shot('d1-'+tag+'-first')
const txt=await c.ev(`document.body.innerText.slice(0,1500)`)
console.log(JSON.stringify({attachToContentMs:ms,info:JSON.parse(info)}))
console.log('TEXT:',txt)
console.log('EVENTS:',JSON.stringify(c.events.filter(e=>/exception|entryAdded|consoleAPI/.test(e.method)).map(e=>({m:e.method,p:JSON.stringify(e.params).slice(0,300)}))))
c.ws.close()

