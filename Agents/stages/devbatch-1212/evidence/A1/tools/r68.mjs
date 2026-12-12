import fs from 'node:fs'
export default async ({send,ev,sleep,touch}) => {
  const out=[]; const live=()=>ev(`JSON.stringify({polite:document.querySelector('[data-part=toast-live-polite]').textContent,assertive:document.querySelector('[data-part=toast-live-assertive]').textContent,groups:[...document.querySelectorAll('[role=group]')].map(g=>g.innerText.replace(/\\n/g,' | ').slice(0,80))})`)
  const t0=Date.now(); const T=()=>Date.now()-t0
  out.push(['start',T(),await live()])
  const id=await ev(`(async()=>{const m=await import('/assets/toastHost.svelte-CO82wDJl.js');window.__tm=m;return m.s({kind:'info',text:'R68 synthetic toast one'})})()`)
  out.push(['posted id',id]); await sleep(400)
  out.push(['after post +0.4s',T(),await live()])
  // find dismiss button inside the toast group
  const b=JSON.parse(await ev(`(()=>{const g=[...document.querySelectorAll('[role=group]')].find(g=>g.innerText.includes('R68 synthetic toast one'));if(!g)return 'null';const bs=[...g.querySelectorAll('button')].map(b=>({l:(b.getAttribute('aria-label')||b.innerText).trim(),x:b.getBoundingClientRect().x+b.getBoundingClientRect().width/2,y:b.getBoundingClientRect().y+b.getBoundingClientRect().height/2}));return JSON.stringify(bs)})()`))
  out.push(['buttons',b])
  if(b&&b.length){ const d=b[b.length-1]; await touch(d.x,d.y); out.push(['tapped',d.l]) }
  await sleep(500); const tDis=T()
  out.push(['after dismiss +0.5s',tDis,await live()])
  await sleep(5000); out.push(['dismiss+5.5s',T(),await live()])
  await sleep(5500); out.push(['dismiss+11s',T(),await live()])
  const id2=await ev(`window.__tm.s({kind:'info',text:'R68 synthetic toast two'})`)
  out.push(['posted2 id',id2]); await sleep(400)
  out.push(['after post2 +0.4s',T(),await live()])
  await sleep(11500); out.push(['post2+11.9s',T(),await live()])
  fs.writeFileSync('C:/Users/yor42/AppData/Local/Temp/devbatch-1212/runs/A1/r68-raw.json',JSON.stringify(out,null,1))
  return out
}
