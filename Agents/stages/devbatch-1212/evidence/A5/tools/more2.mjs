import fs from 'node:fs'
const R='C:/Users/yor42/AppData/Local/Temp/devbatch-1212/runs/A5/'
export default async ({send,ev,sleep,touch}) => {
  const lat=[]; const max=+(process.env.MAXTAPS||200)
  for(let i=0;i<max;i++){
    const p=JSON.parse(await ev(`(()=>{const b=document.querySelector('[data-testid=history-show-more]');if(!b)return JSON.stringify({miss:1});b.scrollIntoView({block:'center'});const r=b.getBoundingClientRect();return JSON.stringify({x:r.x+r.width/2,y:r.y+r.height/2,rows:document.querySelectorAll('[data-testid=history-row]').length,label:b.textContent.trim()})})()`))
    if(p.miss) break
    await sleep(60)
    const before=p.rows
    await ev(`(()=>{window.__t=performance.now();window.__done=null;const f=()=>{const n=document.querySelectorAll('[data-testid=history-row]').length;if(n>${before}){window.__done=[Math.round(performance.now()-window.__t),n]}else setTimeout(f,5)};f();return 1})()`)
    await touch(p.x,p.y,40)
    let d=null; for(let k=0;k<200&&!d;k++){ await sleep(15); d=JSON.parse(await ev(`JSON.stringify(window.__done)`)) }
    lat.push({tap:i+1,labelBefore:p.label,rowsBefore:before,done:d})
  }
  const st=JSON.parse(await ev(`JSON.stringify({rows:document.querySelectorAll('[data-testid=history-row]').length,total:(document.querySelector('[data-testid=history-total]')||{}).textContent,more:!!document.querySelector('[data-testid=history-show-more]')})`))
  const ms=lat.map(l=>l.done&&l.done[0]).filter(x=>x!=null)
  const sum={taps:lat.length,minMs:Math.min(...ms),maxMs:Math.max(...ms),medMs:ms.sort((a,b)=>a-b)[Math.floor(ms.length/2)],noDraw:lat.filter(l=>!l.done).length,final:st}
  fs.writeFileSync(R+'r32-showmore.json',JSON.stringify({sum,lat},null,1)); return sum
}
