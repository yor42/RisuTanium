export default async ({ev,touch,sleep})=>{
 const T=process.env.ROW
 const open=async()=>{ if(!(await ev(`!!document.querySelector("[data-part=chat-row]")&&document.querySelector("[data-part=chat-sidebar]").getBoundingClientRect().width>0`))){ const b=JSON.parse(await ev(`(()=>{const r=document.querySelector("[data-part=chat-header-back]").getBoundingClientRect();return JSON.stringify({x:r.x+r.width/2,y:r.y+r.height/2})})()`)); await touch(b.x,b.y); await sleep(1200)} }
 await open()
 const p=JSON.parse(await ev(`(()=>{const e=[...document.querySelectorAll("[data-part=chat-row]")].find(x=>x.textContent.includes(${JSON.stringify(T)}));if(!e)return JSON.stringify({miss:1});const b=e.getBoundingClientRect();return JSON.stringify({x:b.x+60,y:b.y+b.height/2})})()`))
 if(p.miss) return 'miss row'
 await ev(`__risuEditDisplay.reset(); window.__t0=performance.now(); 1`)
 await touch(p.x,p.y)
 let last='',calm=0
 for(let i=0;i<60&&calm<4;i++){ await sleep(600); const s=await ev(`JSON.stringify(__risuEditDisplay.snapshot().totals.passes)+"|"+document.querySelectorAll("[data-part=chat-message]").length`); if(s===last)calm++; else {calm=0; last=s} }
 const r=await ev(`(()=>{const s=__risuEditDisplay.snapshot();const per={};s.calls.forEach(c=>per[c.row]=(per[c.row]||0)+1);return JSON.stringify({passes:s.totals.passes,calls:s.totals.calls,listenMs:Math.round(s.totals.listenMs),rows:s.totals.distinctRows,displayRuns:s.totals.displayTriggerRuns,msgs:document.querySelectorAll("[data-part=chat-message]").length,chat:document.querySelector("[data-part=chat-header-chat]")?.textContent,callsPerRow:per})})()`)
 return r
}
