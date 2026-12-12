export default async ({ev,send,sleep,touch}) => {
  await ev(`(()=>{const t=document.querySelector('textarea');t.scrollIntoView({block:'center'});t.focus()})()`)
  await send('Input.insertText',{text:process.env.MSG||'r71 synthetic request'}); await sleep(400)
  const r=JSON.parse(await ev(`(()=>{const b=[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='Send');b.scrollIntoView({block:'center'});const r=b.getBoundingClientRect();return JSON.stringify({x:r.x+r.width/2,y:r.y+r.height/2,dis:b.disabled})})()`))
  await touch(r.x,r.y); await sleep(3500)
  return await ev(`JSON.stringify({t:document.body.innerText.slice(0,2500),btn:[...document.querySelectorAll('button')].filter(b=>b.getBoundingClientRect().width>0).map(b=>(b.getAttribute('aria-label')||b.textContent.trim()).slice(0,40))})`)
}
