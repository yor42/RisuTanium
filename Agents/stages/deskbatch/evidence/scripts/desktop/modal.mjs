import { attach } from './lib.mjs'
const c = await attach()
console.log(await c.ev(`(()=>{const b=[...document.querySelectorAll('button')].filter(e=>e.offsetParent&&e.innerText.trim()==='OK').pop();if(!b)return 'no modal';let p=b;for(let i=0;i<4&&p.parentElement;i++)p=p.parentElement;return p.innerText.slice(0,700)})()`))
await c.shot('modal-'+(process.argv[2]||'x')); c.ws.close(); process.exit(0)
