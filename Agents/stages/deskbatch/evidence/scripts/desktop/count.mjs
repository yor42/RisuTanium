import { attach } from './lib.mjs'
const c = await attach()
const expr = String.raw`JSON.stringify({m:document.body.innerText.match(/\d+\s+(characters|Characters)/g),ver:(document.body.innerText.match(/Version [^\n]+/)||[])[0],cards:[...document.querySelectorAll('button')].filter(b=>b.offsetParent&&/^Synthetic/.test(b.innerText.trim())).length,trash:(document.body.innerText.match(/Trash[^\n]*/)||[])[0]})`
console.log(await c.ev(expr))
c.ws.close(); process.exit(0)
