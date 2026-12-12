export default async ({send,ev,sleep,touch}) => {
  const tap = async (txt)=>{ const p=JSON.parse(await ev(`(()=>{const e=[...document.querySelectorAll('button')].filter(b=>b.offsetParent!==null||getComputedStyle(b).position==='fixed').find(b=>b.innerText.trim()===${JSON.stringify(txt)});if(!e)return 'null';const r=e.getBoundingClientRect();return JSON.stringify({x:r.x+r.width/2,y:r.y+r.height/2})})()`)); if(!p) return false; await touch(p.x,p.y); await sleep(1500); return true }
  const a=await tap('Import'); await sleep(2500)
  return {a, tail: await ev(`document.body.innerText.slice(-250)`)}
}
