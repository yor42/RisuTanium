import fs from 'node:fs'
export default async ({send,ev,sleep,touch}) => {
  const out=[]; const t0=Date.now(); const T=()=>Date.now()-t0
  const live=()=>ev(`JSON.stringify({polite:document.querySelector('[data-part=toast-live-polite]').textContent,assertive:document.querySelector('[data-part=toast-live-assertive]').textContent,vis:window.__tm.u.visible.map(v=>v.text)})`)
  await ev(`(async()=>{window.__tm=await import('/assets/toastHost.svelte-CO82wDJl.js')})()`)
  out.push(['start',T(),await live()])
  const id=await ev(`window.__tm.s({kind:'info',text:'R68 toast one',durationMs:60000})`); out.push(['posted',id]); await sleep(500)
  out.push(['after post',T(),await live()])
  out.push(['dom',await ev(`(()=>{const e=[...document.querySelectorAll('*')].filter(e=>e.children.length===0&&e.textContent.includes('R68 toast one')&&!e.closest('[data-part^=toast-live]'));return JSON.stringify(e.map(x=>({tag:x.tagName,par:x.parentElement.getAttribute('role')||x.parentElement.className.slice(0,40),btns:[...x.closest('[role],div').parentElement.querySelectorAll('button')].map(b=>(b.getAttribute('aria-label')||b.innerText).trim())})))})()`)])
  fs.writeFileSync('C:/Users/yor42/AppData/Local/Temp/devbatch-1212/runs/A1/r68b-raw.json',JSON.stringify(out,null,1))
  return out
}
