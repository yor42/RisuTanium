import fs from 'node:fs'
const R='C:/Users/yor42/AppData/Local/Temp/devbatch-1212/runs/A5/'
export default async ({send,ev,sleep,touch}) => {
  const name=process.env.NAME||'open'
  const p=JSON.parse(await ev(`(()=>{const T=${JSON.stringify(process.env.TXT||'Utility')};const e=[...document.querySelectorAll('button,[role=button],[role=tab],[role=menuitem]')].filter(x=>(x.getAttribute('aria-label')||x.textContent.trim())===T&&x.getBoundingClientRect().width>0)[${+(process.env.IDX||0)}];if(!e)return JSON.stringify({miss:1});const b=e.getBoundingClientRect();return JSON.stringify({x:b.x+b.width/2,y:b.y+b.height/2})})()`))
  if(p.miss) return 'miss'
  await ev(`(()=>{window.__s=[];const t0=performance.now();window.__t0=t0;const f=()=>{const u=document.querySelector('[data-testid=utility-screen]'),h=document.querySelector('[data-testid=utility-header]');window.__s.push([Math.round(performance.now()-t0),u?1:0,h?1:0,document.body.innerText.length]);if(window.__s.length<600&&!window.__stop)setTimeout(f,10)};f();return 1})()`)
  await touch(p.x,p.y)
  await sleep(4000)
  const s=JSON.parse(await ev(`JSON.stringify(window.__s)`))
  const first=s.find(r=>r[1]===1)
  const firstH=s.find(r=>r[2]===1)
  const res=JSON.parse(await ev(`JSON.stringify(performance.getEntriesByType('resource').filter(r=>/Utility/i.test(r.name)).map(r=>[r.name.split('/').pop(),Math.round(r.startTime),Math.round(r.duration)]))`))
  // blank samples: neither utility-screen present while body text empty
  const blank=s.filter(r=>r[1]===0&&r[3]<40).length
  const info=JSON.parse(await ev(`(()=>{const b=document.querySelector('[aria-label=Back]')||[...document.querySelectorAll('[data-testid=utility-header] button')][0];const r=b?b.getBoundingClientRect():null;return JSON.stringify({back:r&&{x:r.x,y:r.y,w:r.width,h:r.height},hit:r?(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)===b||b.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))):null,vw:innerWidth,header:(()=>{const h=document.querySelector('[data-testid=utility-header]');return h&&h.innerText})()})})()`))
  const shot=await send('Page.captureScreenshot',{format:'png'}); fs.writeFileSync(R+name+'.png',Buffer.from(shot.data,'base64'))
  const out={name,tapped:p,firstScreenMs:first&&first[0],firstHeaderMs:firstH&&firstH[0],samples:s.length,blankSamples:blank,chunkRes:res,info,firstFew:s.slice(0,12),tail:s.slice(-2)}
  fs.writeFileSync(R+name+'.json',JSON.stringify(out,null,1)); return out
}
