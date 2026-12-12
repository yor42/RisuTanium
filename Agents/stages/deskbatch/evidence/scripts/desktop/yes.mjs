import { attach } from './lib.mjs'
const c=await attach()
const tag=process.argv[2], label=process.argv[3]||'YES'
const info=await c.ev(`(()=>{const b=[...document.querySelectorAll('button')].filter(e=>e.offsetParent&&e.innerText.trim()===${JSON.stringify(label)}).pop();if(!b)return null;let p=b.parentElement;while(p&&p.innerText.trim()===b.innerText.trim())p=p.parentElement;const r=b.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2,text:(b.closest('[class*=fixed],dialog,[role=dialog]')||p.parentElement||p).innerText}})()`)
if(!info){console.log('NO '+label+' BUTTON')}else{
 console.log('PROMPT: '+JSON.stringify(info.text)); await c.shot(tag+'-pre')
 await Promise.race([c.click(info.x,info.y),new Promise(r=>setTimeout(r,3000))])}
await new Promise(r=>setTimeout(r,1500))
console.log('AFTER:'+JSON.stringify(await Promise.race([c.ev(`document.body.innerText.length+'|'+[...document.querySelectorAll('button')].filter(e=>e.offsetParent).map(e=>e.innerText.trim()).filter(t=>/^(YES|NO|OK)$/.test(t)).join(',')`),new Promise(r=>setTimeout(()=>r('eval timeout'),3000))])))
c.ws.close(); process.exit(0)
