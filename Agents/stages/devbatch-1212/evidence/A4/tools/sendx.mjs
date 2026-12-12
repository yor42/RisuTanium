export default async ({ev,send,sleep,touch}) => {
  const state=()=>ev(`JSON.stringify({msgs:[...document.querySelectorAll('[data-part=chat-message]')].map(x=>x.textContent.trim().replace(/\\s+/g,' ').slice(0,70)),draft:[...document.querySelectorAll('textarea')].pop()?.value,gen:document.querySelectorAll('[data-part=chat-stop],[aria-label*=Stop]').length,toast:[...document.querySelectorAll('[role=status],[role=alert],[data-part*=toast]')].map(x=>x.textContent.trim().slice(0,120)).filter(Boolean),dlg:[...document.querySelectorAll('[role=dialog],[role=alertdialog]')].map(x=>x.textContent.trim().slice(0,120))})`)
  const before=await state()
  if(!process.env.NOTYPE){ await ev(`(()=>{const t=[...document.querySelectorAll('textarea')].pop();t.focus()})()`); await send('Input.insertText',{text:process.env.MSG||'synthetic hello'}); await sleep(300) }
  const mid=await state()
  const r=JSON.parse(await ev(`(()=>{const b=document.querySelector('[data-part=chat-send]');const r=b.getBoundingClientRect();return JSON.stringify({x:r.x+r.width/2,y:r.y+r.height/2})})()`))
  const t0=Date.now(); await touch(r.x,r.y,120)
  const seq=[]
  for(let i=0;i<+(process.env.POLLS||12);i++){ await sleep(500); seq.push(Date.now()-t0) }
  const after=await state()
  return JSON.stringify({before:JSON.parse(before),typed:JSON.parse(mid).draft,after:JSON.parse(after)},null,1)
}

