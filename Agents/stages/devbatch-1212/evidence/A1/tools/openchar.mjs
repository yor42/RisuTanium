export default async ({send,ev,sleep,touch}) => {
  const name=process.env.CHARNAME
  const tapT=async(txt)=>{const p=JSON.parse(await ev(`(()=>{const e=[...document.querySelectorAll('button')].filter(b=>b.offsetParent!==null).find(b=>(b.innerText||b.getAttribute('aria-label')||'').trim()===${JSON.stringify(txt)});if(!e)return 'null';const r=e.getBoundingClientRect();return JSON.stringify({x:r.x+r.width/2,y:r.y+r.height/2})})()`)); if(!p) return false; await touch(p.x,p.y); await sleep(1500); return true}
  const out=[]
  if(process.env.GOHOME==='1') out.push('home '+await tapT('Home'))
  const p=JSON.parse(await ev(`(()=>{const e=[...document.querySelectorAll('[data-part*=library-row]')].find(b=>b.innerText.trim().startsWith(${JSON.stringify(name)}));if(!e)return 'null';e.scrollIntoView({block:'center'});const r=e.getBoundingClientRect();return JSON.stringify({x:r.x+r.width/2,y:r.y+r.height/2,tag:e.tagName})})()`))
  out.push('row '+JSON.stringify(p)); if(!p) return out
  await sleep(300); const p2=JSON.parse(await ev(`(()=>{const e=[...document.querySelectorAll('[data-part*=library-row]')].find(b=>b.innerText.trim().startsWith(${JSON.stringify(name)}));const r=e.getBoundingClientRect();return JSON.stringify({x:r.x+r.width/2,y:r.y+r.height/2})})()`))
  await touch(p2.x,p2.y); await sleep(2500)
  out.push(await ev(`document.body.innerText.slice(0,90).replace(/\\n/g,' | ')`))
  return out
}
