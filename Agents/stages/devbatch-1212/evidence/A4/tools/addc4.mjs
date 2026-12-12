export default async ({send,ev,sleep,touch,on}) => {
  const log=[]; let opened=null
  on(m=>{ if(m.method==='Page.fileChooserOpened') opened=m.params })
  await send('Page.enable'); await send('DOM.enable'); await send('Page.setInterceptFileChooserDialog',{enabled:true})
  const tap = async (txt)=>{ const p=JSON.parse(await ev(`(()=>{const e=[...document.querySelectorAll('button,[role=menuitem]')].filter(b=>b.offsetParent!==null||getComputedStyle(b).position==='fixed').find(b=>(b.innerText||b.getAttribute('aria-label')||'').trim()===${JSON.stringify(txt)});if(!e)return 'null';e.scrollIntoView({block:'center'});const r=e.getBoundingClientRect();return JSON.stringify({x:r.x+r.width/2,y:r.y+r.height/2})})()`)); if(!p) return false; await touch(p.x,p.y); await sleep(900); return true }
  log.push('tap Add Character '+await tap('Add Character'))
  log.push('labels '+await ev(`[...document.querySelectorAll('button,[role=menuitem]')].map(b=>(b.innerText||b.getAttribute('aria-label')||'').trim()).filter(Boolean).filter(x=>x.length<40).slice(0,40).join('|')`))
  log.push('tap Import Character '+await tap('Import Character'))
  for(let i=0;i<20&&!opened;i++) await sleep(300)
  if(!opened){ log.push('NO CHOOSER'); return log }
  log.push('chooser mode '+opened.mode)
  const base='/sdcard/Android/data/io.github.yor42.risutanium/files/'
  await send('DOM.setFileInputFiles',{files:['L1Err','L2Disp','L4Ok','L5Vis','L6Llm'].map(n=>base+n+'.json'),backendNodeId:opened.backendNodeId})
  await sleep(4000); await send('Page.setInterceptFileChooserDialog',{enabled:false})
  log.push('after '+await ev(`document.body.innerText.slice(-300)`))
  return log
}

