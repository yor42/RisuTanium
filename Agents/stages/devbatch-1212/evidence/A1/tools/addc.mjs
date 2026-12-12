export default async ({send,ev,sleep,touch,on}) => {
  const log=[]; let opened=null
  on(m=>{ if(m.method==='Page.fileChooserOpened') opened=m.params })
  await send('Page.enable'); await send('DOM.enable'); await send('Page.setInterceptFileChooserDialog',{enabled:true})
  const tap = async (txt)=>{ const p=JSON.parse(await ev(`(()=>{const e=[...document.querySelectorAll('button,[role=menuitem],a')].filter(b=>b.offsetParent!==null||getComputedStyle(b).position==='fixed').find(b=>(b.innerText||b.getAttribute('aria-label')||'').trim()===${JSON.stringify(txt)});if(!e)return 'null';e.scrollIntoView({block:'center'});const r=e.getBoundingClientRect();return JSON.stringify({x:r.x+r.width/2,y:r.y+r.height/2})})()`)); if(!p) return false; await touch(p.x,p.y); await sleep(700); return true }
  log.push('labels '+await ev(`[...document.querySelectorAll('button,[role=menuitem]')].map(b=>(b.innerText||b.getAttribute('aria-label')||'').trim()).filter(Boolean).slice(0,30).join('|')`))
  return log
}
