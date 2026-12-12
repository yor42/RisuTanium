export default async ({send,ev,sleep,touch}) => {
  const p=JSON.parse(await ev(`(()=>{const e=[...document.querySelectorAll('button')].filter(b=>b.offsetParent!==null).find(b=>(b.innerText||b.getAttribute('aria-label')||'').trim()==='Menu');const r=e.getBoundingClientRect();return JSON.stringify({x:r.x+r.width/2,y:r.y+r.height/2})})()`))
  await touch(p.x,p.y); await sleep(1500)
  return await ev(`JSON.stringify({t:[...document.querySelectorAll('button,a,[role=menuitem]')].filter(b=>b.offsetParent!==null).map(b=>(b.innerText||b.getAttribute('aria-label')||'').trim().slice(0,30)).filter(Boolean).slice(0,40)})`)
}
