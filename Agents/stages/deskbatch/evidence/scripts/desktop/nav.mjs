import { attach } from './lib.mjs'
const c=await attach()
const mode=process.argv[2]
// find element by text and real-click its center
async function clickText(t){
  const r=await c.ev(`(()=>{const q=[...document.querySelectorAll('button,[role=button],a,li,div,span')].filter(e=>e.offsetParent&&((e.innerText||e.getAttribute('aria-label')||'').trim()===${JSON.stringify(t)}&&e.getBoundingClientRect().width>0));const e=q[q.length-1];if(!e)return null;e.scrollIntoView({block:'center'});const b=e.getBoundingClientRect();return {x:b.x+b.width/2,y:b.y+b.height/2}})()`)
  if(!r){console.log('NOTFOUND',t);return false}
  await c.click(r.x,r.y);console.log('clicked',t,JSON.stringify(r));await new Promise(r=>setTimeout(r,1000));return true
}
if(mode==='list'){
  console.log(await c.ev(`JSON.stringify([...document.querySelectorAll('button,[role=button]')].filter(e=>e.offsetParent).map(e=>(e.innerText||e.getAttribute('aria-label')||e.title||'').trim().slice(0,40)))`))
}else{
  for(const t of process.argv.slice(3)) await clickText(t)
  await c.shot(process.argv[2])
  console.log((await c.ev(`document.body.innerText.slice(0,1800)`)))
}
c.ws.close()



