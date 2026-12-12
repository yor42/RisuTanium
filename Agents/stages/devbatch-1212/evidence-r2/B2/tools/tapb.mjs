export default async ({ev,sleep,touch}) => {
  const txt=process.env.TXT
  const p=JSON.parse(await ev(`(()=>{const e=[...document.querySelectorAll('button,[role=menuitem],[role=button],a,[data-part]')].filter(b=>b.offsetParent!==null||getComputedStyle(b).position==='fixed').find(b=>(b.innerText||b.getAttribute('aria-label')||'').trim()===${JSON.stringify(txt)});if(!e)return 'null';e.scrollIntoView({block:'center'});const r=e.getBoundingClientRect();return JSON.stringify({x:r.x+r.width/2,y:r.y+r.height/2})})()`))
  if(!p) return 'NOTFOUND '+txt
  await touch(p.x,p.y,120); await sleep(+(process.env.WAIT||1500))
  return 'tapped '+txt+' | '+await ev(`document.body.innerText.slice(-300)`)
}
