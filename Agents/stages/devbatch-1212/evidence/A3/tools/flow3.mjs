// env MSG, MODE=send|abort|regen, ABORTMS
export default async ({ev,send,sleep,touch,on}) => {
 const out={}; const dlg=[]
 await send('Page.enable'); on(async m=>{ if(m.method==='Page.javascriptDialogOpening'){dlg.push(m.params.type+':'+String(m.params.message).slice(0,80)); try{await send('Page.handleJavaScriptDialog',{accept:true})}catch(e){}}})
 const snap=()=>ev(`JSON.stringify((()=>{const m=[...document.querySelectorAll('[data-part=chat-message]')];const txt=m.map(x=>x.textContent).join(' ');return {n:m.length,marker:txt.split('[mock-reply]').length-1,gen:document.querySelectorAll('[data-part=chat-stop],[aria-label*=Stop]').length,shell:!!document.querySelector('[data-part^=chat-shell],[data-shell],[data-part=shell]'),alerts:[...document.querySelectorAll('[role=alert],[role=alertdialog],[role=dialog]')].map(e=>e.textContent.trim().slice(0,100)),vis:document.visibilityState}})())`)
 if(process.env.OPEN!=='0'){
  const p=JSON.parse(await ev(`(()=>{const e=[...document.querySelectorAll('[data-part=home-story]')].find(x=>x.textContent.includes('C664 N30 ')&&!x.textContent.includes('N300'));e.scrollIntoView({block:'center'});const b=e.getBoundingClientRect();const t=document.elementFromPoint(b.x+b.width/2,b.y+b.height/2);return JSON.stringify({x:b.x+b.width/2,y:b.y+b.height/2,hit:t&&t.closest('[data-part=home-story]')===e})})()`))
  if(!p.hit) return 'miss '+JSON.stringify(p)
  out.openAt=new Date().toISOString(); await touch(p.x,p.y); await sleep(3500)
 }
 out.afterOpen=JSON.parse(await snap()); out.ta=await ev(`!!document.querySelector('textarea')`)
 out.parts=await ev(`JSON.stringify([...new Set([...document.querySelectorAll('[data-part]')].map(e=>e.getAttribute('data-part')))].slice(0,60))`)
 const mode=process.env.MODE||'send'
 if(mode==='send'||mode==='abort'){
  await ev(`document.querySelector('textarea').focus()`); await send('Input.insertText',{text:process.env.MSG||'synthetic hello'}); await sleep(300)
  const r=JSON.parse(await ev(`(()=>{const b=document.querySelector('[data-part=chat-send]');const r=b.getBoundingClientRect();return JSON.stringify({x:r.x+r.width/2,y:r.y+r.height/2})})()`))
  out.sentAt=new Date().toISOString(); await sleep(500); const r2=JSON.parse(await ev(`(()=>{const b=document.querySelector('[data-part=chat-send]');const r=b.getBoundingClientRect();return JSON.stringify({x:r.x+r.width/2,y:r.y+r.height/2})})()`)); out.sendXY=[r.x,r.y,r2.x,r2.y]; await touch(r2.x,r2.y,120)
 } else if(mode==='regen'){
  // swipe/regenerate: tap the message reroll control
  const r=await ev(`JSON.stringify([...document.querySelectorAll('button,[role=button]')].filter(b=>b.getBoundingClientRect().width>0).map(b=>(b.getAttribute('aria-label')||b.getAttribute('data-part')||'').slice(0,30)).filter(x=>x))`); out.btns=r; return out
 }
 if(mode==='abort'){
  await sleep(+(process.env.ABORTMS||1500)); out.beforeAbort=JSON.parse(await snap())
  const s=JSON.parse(await ev(`(()=>{const b=document.querySelector('[data-part=chat-stop],[aria-label*=Stop]');if(!b)return JSON.stringify({miss:1});const r=b.getBoundingClientRect();return JSON.stringify({x:r.x+r.width/2,y:r.y+r.height/2})})()`))
  if(s.miss){out.abort='no stop control'} else { out.abortAt=new Date().toISOString(); await touch(s.x,s.y); out.abort='tapped'; if(process.env.CONFIRM){ await sleep(500); const y=JSON.parse(await ev(`(()=>{const b=[...document.querySelectorAll('button')].find(x=>x.textContent.trim()==='YES');if(!b)return JSON.stringify({miss:1});const r=b.getBoundingClientRect();return JSON.stringify({x:r.x+r.width/2,y:r.y+r.height/2})})()`)); if(y.miss) out.yes='no YES button'; else { out.yesAt=new Date().toISOString(); await touch(y.x,y.y); out.yes='tapped'; out.snapYes=JSON.parse(await snap()) } } }
 }
 const tl=[]; for(let i=0;i<60;i++){ await sleep(1000); const s=JSON.parse(await snap()); tl.push(s); if(i>3&&s.gen===0) break }
 out.timeline=tl.map((s,i)=>`${i+1}s n=${s.n} marker=${s.marker} gen=${s.gen} alerts=${s.alerts.length}`)
 await sleep(3000); out.final=JSON.parse(await snap()); out.dialogs=dlg
 return out
}


