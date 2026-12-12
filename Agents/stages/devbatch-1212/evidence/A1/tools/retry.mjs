import fs from 'node:fs'
export default async ({send,ev,sleep,touch,on}) => {
  on(async m=>{ if(m.method==='Page.javascriptDialogOpening'){ try{await send('Page.handleJavaScriptDialog',{accept:true})}catch(e){} } })
  await send('Page.enable')
  const tap = async (txt)=>{ const p=JSON.parse(await ev(`(()=>{const e=[...document.querySelectorAll('button')].find(b=>b.innerText.trim()===${JSON.stringify(txt)});if(!e)return 'null';const r=e.getBoundingClientRect();return JSON.stringify({x:r.x+r.width/2,y:r.y+r.height/2})})()`)); if(!p) return 'no '+txt; await touch(p.x,p.y); await sleep(500); return 'tapped '+txt }
  const a = await tap('확인')
  const b = await tap('다시 시도')
  await sleep(1500)
  const s = await ev(`JSON.stringify({href:location.href,body:document.body.innerText.slice(0,200)})`).catch(e=>'ev err '+e.message)
  return {a,b,s}
}
