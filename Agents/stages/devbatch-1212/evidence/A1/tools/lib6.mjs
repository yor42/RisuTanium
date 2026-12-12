export default async ({send,ev,sleep,touch}) => {
  const tap = async (txt)=>{ const p=JSON.parse(await ev(`(()=>{const e=[...document.querySelectorAll('button')].find(b=>b.innerText.trim()===${JSON.stringify(txt)});if(!e)return 'null';const r=e.getBoundingClientRect();return JSON.stringify({x:r.x+r.width/2,y:r.y+r.height/2})})()`)); if(!p) return false; await touch(p.x,p.y); await sleep(600); return true }
  const ok = await tap('OK')
  const rows = await ev(`JSON.stringify([...document.querySelectorAll('[data-part*=library-row],[class*=library-row],[data-testid*=library-row]')].map(e=>e.innerText.split('\\n')[0]).slice(0,12))`)
  const body = await ev(`document.body.innerText.slice(0,120)`)
  return {ok,rows,body}
}
