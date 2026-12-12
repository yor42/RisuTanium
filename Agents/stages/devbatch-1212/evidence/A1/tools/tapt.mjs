// usage: env SEL, TXT
export default async ({ev,touch,sleep}) => {
  const r = JSON.parse(await ev(`(()=>{const sel=${JSON.stringify(process.env.SEL)},txt=${JSON.stringify(process.env.TXT||'')};const els=[...document.querySelectorAll(sel)].filter(e=>e.offsetParent||getComputedStyle(e).position==='fixed');const e=txt?els.find(x=>(x.innerText||x.getAttribute('aria-label')||'').trim()===txt):els[0];if(!e)return JSON.stringify(null);e.scrollIntoView({block:'center'});const r=e.getBoundingClientRect();return JSON.stringify({x:r.x+r.width/2,y:r.y+r.height/2,n:els.length})})()`))
  if(!r) return 'NOT FOUND'
  await touch(r.x,r.y); await sleep(400); return 'tapped '+JSON.stringify(r)
}
