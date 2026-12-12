export default async ({ev,touch,sleep})=>{
 const tapq=async(q)=>{const b=JSON.parse(await ev(`(()=>{const e=${q};if(!e)return JSON.stringify({miss:1});const r=e.getBoundingClientRect();return JSON.stringify({x:r.x+r.width/2,y:r.y+r.height/2})})()`)); if(b.miss) return false; await touch(b.x,b.y); await sleep(2000); return true}
 const out={}
 out.rowsBefore=await ev(`document.querySelectorAll("[data-chat-index]").length`)
 await ev(`document.querySelectorAll("[data-chat-index]").forEach(e=>{e.__tag=1}); __risuEditDisplay.reset(); 1`)
 out.gear=await tapq(`[...document.querySelectorAll("button")].find(b=>b.getAttribute("aria-label")==="Settings"&&b.getBoundingClientRect().x<80)`)
 out.settingsText=await ev(`document.body.innerText.split(String.fromCharCode(10)).slice(0,4).join(" | ")`)
 out.rowsDuring=await ev(`document.querySelectorAll("[data-chat-index]").length`)
 out.passesDuring=await ev(`__risuEditDisplay.snapshot().totals.passes`)
 out.close=await tapq(`[...document.querySelectorAll("button")].find(b=>b.getAttribute("aria-label")==="Close"&&b.getBoundingClientRect().width>0)`)
 await sleep(2500)
 out.where=await ev(`document.body.innerText.split(String.fromCharCode(10)).slice(0,4).join(" | ")`)
 out.rowsAfter=await ev(`document.querySelectorAll("[data-chat-index]").length`)
 out.tagKept=await ev(`[...document.querySelectorAll("[data-chat-index]")].filter(e=>e.__tag===1).length`)
 out.passesAfter=await ev(`__risuEditDisplay.snapshot().totals.passes`)
 return JSON.stringify(out)
}
