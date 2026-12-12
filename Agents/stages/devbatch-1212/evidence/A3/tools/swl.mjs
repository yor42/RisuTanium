export default async ({ev,touch,sleep})=>{
 const T=process.env.ROW
 const vis=`(function(){var L=document.querySelectorAll("*");for(var i=0;i<L.length;i++){var e=L[i];if(e.children.length===0&&e.textContent.trim()===${JSON.stringify(T)}&&e.getBoundingClientRect().width>0)return e}return null})()`
 if(!(await ev(`!!(${vis})`))){ const b=JSON.parse(await ev(`(()=>{const e=[...document.querySelectorAll("button")].find(b=>b.getAttribute("aria-label")==="Sidebar");const r=e.getBoundingClientRect();return JSON.stringify({x:r.x+r.width/2,y:r.y+r.height/2})})()`)); await touch(b.x,b.y); await sleep(1200) }
 const p=JSON.parse(await ev(`(()=>{const e=(${vis});if(!e)return JSON.stringify({miss:1});const r=e.getBoundingClientRect();return JSON.stringify({x:r.x+r.width/2,y:r.y+r.height/2})})()`))
 if(p.miss) return 'miss row'
 const before=await ev(`document.querySelectorAll("[data-chat-index]").length`)
 await ev(`__risuEditDisplay.reset(); 1`)
 await touch(p.x,p.y)
 let last='',calm=0
 for(let i=0;i<60&&calm<4;i++){ await sleep(600); const s=await ev(`__risuEditDisplay.snapshot().totals.passes+"|"+document.querySelectorAll("[data-chat-index]").length`); if(s===last)calm++; else {calm=0; last=s} }
 return await ev(`(()=>{const s=__risuEditDisplay.snapshot();return JSON.stringify({before:${before},passes:s.totals.passes,displayRuns:s.totals.displayTriggerRuns,rowsAfter:document.querySelectorAll("[data-chat-index]").length,header:document.body.innerText.slice(0,60).split(String.fromCharCode(10)).join(" | ")})})()`)
}


