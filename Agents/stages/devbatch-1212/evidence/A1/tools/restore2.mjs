export default async ({send,ev,sleep,touch,on}) => {
  const log=[]; let opened=null
  on(async m=>{ if(m.method==='Page.javascriptDialogOpening'){ log.push('jsdialog '+m.params.type+' '+m.params.message.slice(0,60)); try{await send('Page.handleJavaScriptDialog',{accept:true})}catch(e){} }
    if(m.method==='Page.fileChooserOpened') opened=m.params })
  await send('Page.enable'); await send('DOM.enable'); await send('Page.setInterceptFileChooserDialog',{enabled:true})
  const tap = async (txt)=>{ const p=JSON.parse(await ev(`(()=>{const e=[...document.querySelectorAll('button')].filter(b=>b.offsetParent!==null||getComputedStyle(b).position==='fixed').find(b=>b.innerText.trim()===${JSON.stringify(txt)});if(!e)return 'null';e.scrollIntoView({block:'center'});const r=e.getBoundingClientRect();return JSON.stringify({x:r.x+r.width/2,y:r.y+r.height/2})})()`)); if(!p) return false; await touch(p.x,p.y); await sleep(500); return true }
  await tap('확인'); log.push('tap restore '+await tap('백업 복원'))
  for(let i=0;i<40&&!opened;i++){ await sleep(500); if(opened)break; const b=await ev(`[...document.querySelectorAll('button')].map(b=>b.innerText.trim()).filter(Boolean).slice(-6).join('|')`); if(i%4==0) log.push('btns '+b); if(await tap('예')) log.push('tapped 예') }
  if(!opened){ return {log,err:'NO CHOOSER'} }
  log.push('chooser mode '+opened.mode)
  await send('DOM.setFileInputFiles',{files:['/sdcard/Android/data/io.github.yor42.risutanium/files/c664-scene.bin'],backendNodeId:opened.backendNodeId})
  await sleep(500); await send('Page.setInterceptFileChooserDialog',{enabled:false})
  return {log}
}


