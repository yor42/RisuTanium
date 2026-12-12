export default async ({ev,send,sleep,touch,on}) => {
 const out={}; const dlg=[]
 await send('Page.enable'); on(async m=>{ if(m.method==='Page.javascriptDialogOpening'){dlg.push(m.params.type+':'+String(m.params.message).slice(0,80)); try{await send('Page.handleJavaScriptDialog',{accept:true})}catch(e){}}})
 const snap=()=>ev(`JSON.stringify((()=>{const m=[...document.querySelectorAll('[data-part=chat-message]')];const txt=m.map(x=>x.textContent).join(' ');const nr=m.filter(x=>x.textContent.includes('[mock-reply]')).length;return {n:m.length,marker:txt.split('[mock-reply]').length-1,replyMsgs:nr,gen:document.querySelectorAll('[data-part=chat-stop],[aria-label*=Stop]').length,alerts:[...document.querySelectorAll('[role=alert],[role=alertdialog],[role=dialog]')].map(e=>e.textContent.trim().slice(0,100)).filter(x=>x),vis:document.visibilityState,pager:(document.body.innerText.match(/\\d+ \\/ \\d+/g)||[]).slice(-2)}})())`)
 out.before=JSON.parse(await snap())
 const p=JSON.parse(await ev(`(()=>{const b=[...document.querySelectorAll('button')].filter(x=>/New reply/i.test(x.textContent)&&x.getBoundingClientRect().width>0).pop();if(!b)return JSON.stringify({miss:1});b.scrollIntoView({block:'center'});const r=b.getBoundingClientRect();return JSON.stringify({x:r.x+r.width/2,y:r.y+r.height/2})})()`))
 if(p.miss) return {...out,err:'no New reply button'}
 await sleep(500)
 const p2=JSON.parse(await ev(`(()=>{const b=[...document.querySelectorAll('button')].filter(x=>/New reply/i.test(x.textContent)&&x.getBoundingClientRect().width>0).pop();const r=b.getBoundingClientRect();return JSON.stringify({x:r.x+r.width/2,y:r.y+r.height/2})})()`))
 out.tapAt=new Date().toISOString(); await touch(p2.x,p2.y,120)
 const tl=[]; for(let i=0;i<40;i++){ await sleep(1000); const s=JSON.parse(await snap()); tl.push(`${i+1}s n=${s.n} marker=${s.marker} replyMsgs=${s.replyMsgs} gen=${s.gen} alerts=${s.alerts.length} pager=${s.pager.join(',')}`); if(i>3&&s.gen===0) break }
 out.timeline=tl; await sleep(3000); out.final=JSON.parse(await snap()); out.dialogs=dlg; return out
}

