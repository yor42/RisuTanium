import fs from 'node:fs'
export default async ({send,ev,sleep,touch}) => {
  const out=[]; const t0=Date.now(); const T=()=>Date.now()-t0
  const live=()=>ev(`JSON.stringify({polite:document.querySelector('[data-part=toast-live-polite]').textContent,assertive:document.querySelector('[data-part=toast-live-assertive]').textContent,vis:window.__tm.u.visible.map(v=>v.text)})`)
  await ev(`(async()=>{window.__tm=await import('/assets/toastHost.svelte-CO82wDJl.js')})()`)
  out.push(['before',T(),await live()])
  const p=JSON.parse(await ev(`(()=>{const t=[...document.querySelectorAll('div')].find(e=>e.children.length===0&&e.textContent==='R68 toast one'&&!e.closest('[data-part^=toast-live]'));if(!t)return 'null';let n=t.parentElement;for(let i=0;i<4&&n;i++){const b=n.querySelector('button');if(b){const r=b.getBoundingClientRect();return JSON.stringify({label:b.getAttribute('aria-label')||b.innerText,x:r.x+r.width/2,y:r.y+r.height/2})}n=n.parentElement}return 'null'})()`))
  out.push(['dismiss button',p]); if(!p) return out
  await touch(p.x,p.y); await sleep(500); out.push(['dismiss+0.5s',T(),await live()])
  await sleep(5000); out.push(['dismiss+5.5s',T(),await live()])
  await sleep(5500); out.push(['dismiss+11s',T(),await live()])
  await sleep(1000); out.push(['dismiss+12s',T(),await live()])
  const id2=await ev(`window.__tm.s({kind:'info',text:'R68 toast two',durationMs:60000})`); out.push(['posted2',id2]); await sleep(500)
  out.push(['post2+0.5s',T(),await live()])
  // cleanup: dismiss toast two programmatically
  await ev(`window.__tm.o(${id2})`); await sleep(300); out.push(['cleanup',await live()])
  fs.writeFileSync('C:/Users/yor42/AppData/Local/Temp/devbatch-1212/runs/A1/r68c-raw.json',JSON.stringify(out,null,1))
  return out
}
