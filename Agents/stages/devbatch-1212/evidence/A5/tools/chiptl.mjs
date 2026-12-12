import fs from 'node:fs'
const R='C:/Users/yor42/AppData/Local/Temp/devbatch-1212/runs/A5/'
export default async ({send,ev,sleep,touch}) => {
  const tag=process.env.NAME||'chip'
  const pos=async(txt)=>JSON.parse(await ev(`(()=>{const b=[...document.querySelectorAll('button')].find(b=>b.textContent.trim()===${JSON.stringify(txt)}&&b.getBoundingClientRect().width>0);if(!b)return 'null';b.scrollIntoView({block:'center'});const r=b.getBoundingClientRect();return JSON.stringify({x:r.x+r.width/2,y:r.y+r.height/2})})()`))
  await ev(`(()=>{const t=document.querySelector('textarea');t.scrollIntoView({block:'center'});t.focus()})()`)
  await send('Input.insertText',{text:'chip check '+tag}); await sleep(400)
  let p=await pos('Send'); await touch(p.x,p.y)
  let ok=false
  for(let i=0;i<80&&!ok;i++){ await sleep(250); ok=await ev(`!![...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='Allow file writes for this reply')`) }
  if(!ok) return 'no prompt'
  await ev(`(()=>{window.__c=[];const t0=performance.now();const f=()=>{const c=document.querySelector('[data-testid=utility-allowance]');window.__c.push([Math.round(performance.now()-t0),c?c.innerText.replace(/\\n/g,'|'):null,document.querySelectorAll('[role=status]').length]);if(window.__c.length<400)setTimeout(f,50)};f();return 1})()`)
  p=await pos('Allow file writes for this reply'); await touch(p.x,p.y)
  await sleep(14000)
  const s=JSON.parse(await ev(`JSON.stringify(window.__c)`))
  const tl=s.filter((r,i,a)=>i===0||r[1]!==a[i-1][1])
  fs.writeFileSync(R+tag+'-chip-timeline.json',JSON.stringify(tl)); return tl
}
