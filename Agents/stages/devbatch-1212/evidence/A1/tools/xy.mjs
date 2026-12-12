export default async ({ev,sleep,touch}) => {
  const x=+process.env.X/2.627, y=(+process.env.Y-63)/2.627
  const at=await ev(`(()=>{const e=document.elementFromPoint(${x},${y});return e?e.tagName+'|'+(e.getAttribute('role')||'')+'|'+(e.innerText||'').slice(0,30).replace(/\\n/g,' '):'none'})()`)
  await touch(x,y); await sleep(+(process.env.WAIT||1500))
  const items=await ev(`JSON.stringify([...document.querySelectorAll('[role=treeitem],button,[role=tab]')].filter(b=>b.offsetParent!==null).map(b=>(b.innerText||b.getAttribute('aria-label')||'').trim().replace(/\\n/g,' ').slice(0,30)).filter(Boolean).slice(0,40))`)
  return 'at '+at+' :: '+items
}

