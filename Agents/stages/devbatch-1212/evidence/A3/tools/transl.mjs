export default async ({ev,send,touch,sleep,on}) => {
  const dlg=[]; await send('Page.enable'); on(async m=>{ if(m.method==='Page.javascriptDialogOpening'){dlg.push(m.params.type+':'+String(m.params.message).slice(0,80)); try{await send('Page.handleJavaScriptDialog',{accept:true})}catch(e){}}})
  const find = `(()=>{const b=[...document.querySelectorAll('[data-part=chat-message] button')].filter(x=>x.textContent.trim()==='Translate'&&x.getBoundingClientRect().width>0&&x.getBoundingClientRect().y>100&&x.getBoundingClientRect().y<600)[0];if(!b)return JSON.stringify({miss:1});const r=b.getBoundingClientRect();const h=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);return JSON.stringify({x:r.x+r.width/2,y:r.y+r.height/2,hit:!!h&&(b.contains(h)||h.contains(b)),msg:b.closest('[data-part=chat-message]').textContent.slice(0,40)})})()`
  const p=JSON.parse(await ev(find)); if(p.miss||!p.hit) return {err:'cant target',p}
  const before=await ev(`document.body.innerText.length`)
  const out={target:p.msg,tapAt:new Date().toISOString()}; await touch(p.x,p.y,100)
  const tl=[]; for(let i=0;i<20;i++){ await sleep(1000); tl.push(await ev(`JSON.stringify({len:document.body.innerText.length,mock:(document.body.innerText.match(/\\[mock-reply\\]/g)||[]).length,alerts:[...document.querySelectorAll('[role=alert],[role=alertdialog],[role=dialog]')].map(e=>e.textContent.trim().slice(0,80)).filter(x=>x)})`)) }
  out.before=before; out.tl=tl; out.dialogs=dlg; return out
}
