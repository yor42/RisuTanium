import fs from 'node:fs'
const R='C:/Users/yor42/AppData/Local/Temp/devbatch-1212/runs/A5/'
export default async ({send,ev,sleep,touch}) => {
  const name=process.env.NAME||'r32-open'
  const p=JSON.parse(await ev(`(()=>{const b=[...document.querySelectorAll('button')].find(b=>b.textContent.trim()===${JSON.stringify(process.env.TXT||'History')}&&b.getBoundingClientRect().width>0);if(!b)return JSON.stringify({miss:1});b.scrollIntoView({block:'center'});const r=b.getBoundingClientRect();return JSON.stringify({x:r.x+r.width/2,y:r.y+r.height/2})})()`))
  if(p.miss) return 'miss'
  await ev(`(()=>{window.__h=[];const t0=performance.now();const f=()=>{const rows=document.querySelectorAll('[data-testid=history-row]').length;const tot=document.querySelector('[data-testid=history-total]');window.__h.push([Math.round(performance.now()-t0),rows,tot?tot.textContent.trim():null]);if(window.__h.length<500)setTimeout(f,10)};f();return 1})()`)
  await touch(p.x,p.y); await sleep(5000)
  const h=JSON.parse(await ev(`JSON.stringify(window.__h)`))
  const tl=h.filter((r,i,a)=>i===0||r[1]!==a[i-1][1]||r[2]!==a[i-1][2])
  const st=JSON.parse(await ev(`JSON.stringify({rows:document.querySelectorAll('[data-testid=history-row]').length,total:(document.querySelector('[data-testid=history-total]')||{}).textContent,more:(document.querySelector('[data-testid=history-show-more]')||{}).textContent,unreadable:!!document.querySelector('[data-testid=history-unreadable]')})`))
  const shot=await send('Page.captureScreenshot',{format:'png'}); fs.writeFileSync(R+name+'.png',Buffer.from(shot.data,'base64'))
  const out={name,tl,st}; fs.writeFileSync(R+name+'.json',JSON.stringify(out,null,1)); return out
}
