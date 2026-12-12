export default async ({send,ev,sleep,touch}) => {
  const p=JSON.parse(await ev(`(()=>{const e=[...document.querySelectorAll('button')].filter(b=>b.offsetParent!==null||getComputedStyle(b).position==='fixed').find(b=>b.innerText.trim()==='OK');if(!e)return 'null';const r=e.getBoundingClientRect();return JSON.stringify({x:r.x+r.width/2,y:r.y+r.height/2})})()`)); if(!p) return 'no OK'
  await touch(p.x,p.y); await sleep(2500); return 'tapped OK'
}
