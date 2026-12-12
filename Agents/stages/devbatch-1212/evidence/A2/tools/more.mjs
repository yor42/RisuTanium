export default async ({ev,touch,sleep}) => {
  const find = `(()=>{const bs=[...document.querySelectorAll('[data-part=chat-message]')].filter(m=>m.getAttribute('data-role')==='char').map(m=>[...m.querySelectorAll('button')].find(b=>b.getAttribute('aria-label')==='More actions')).filter(Boolean);const b=bs[bs.length-1];if(!b)return JSON.stringify({miss:1});b.scrollIntoView({block:'center'});const r=b.getBoundingClientRect();return JSON.stringify({x:r.x+r.width/2,y:r.y+r.height/2})})()`
  await ev(find); await sleep(500)
  const p = JSON.parse(await ev(find))
  if (p.miss) return 'no more button'
  await touch(p.x, p.y, 100); await sleep(1200)
  return await ev(`JSON.stringify([...document.querySelectorAll('button,[role=menuitem]')].filter(b=>b.getBoundingClientRect().width>0).map(b=>(b.getAttribute('aria-label')||b.textContent.trim()).slice(0,30)).filter(x=>x))`)
}
