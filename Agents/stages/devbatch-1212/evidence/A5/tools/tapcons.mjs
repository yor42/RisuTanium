export default async ({ev,send,sleep,touch,on}) => {
  const logs=[]
  on(m=>{ if(m.method==='Runtime.consoleAPICalled') logs.push(m.params.type+': '+m.params.args.map(a=>a.value??a.description??'').join(' ').slice(0,300)); if(m.method==='Runtime.exceptionThrown') logs.push('EXC '+JSON.stringify(m.params.exceptionDetails).slice(0,300)) })
  await send('Runtime.enable')
  const p=JSON.parse(await ev(`(()=>{const e=[...document.querySelectorAll('button')].find(b=>b.offsetParent&&/GOBTN/.test(b.innerText));e.scrollIntoView({block:'center'});const r=e.getBoundingClientRect();return JSON.stringify({x:r.x+r.width/2,y:r.y+r.height/2})})()`))
  await touch(p.x,p.y,120); await sleep(6000)
  const msgs=await ev(`JSON.stringify([...document.querySelectorAll('[data-part=chat-message]')].map(x=>x.textContent.trim().replace(/\\s+/g,' ').slice(0,90)))`)
  return JSON.stringify({logs,msgs},null,1)
}
