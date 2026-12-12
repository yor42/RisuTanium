export default async ({ev,touch,sleep})=>{
 const tapq=async(q)=>{const b=JSON.parse(await ev(`(()=>{const e=${q};if(!e)return JSON.stringify({miss:1});const r=e.getBoundingClientRect();return JSON.stringify({x:r.x+r.width/2,y:r.y+r.height/2})})()`)); if(b.miss) return false; await touch(b.x,b.y); await sleep(1500); return true}
 await ev(`document.querySelectorAll("[data-chat-index]").forEach(e=>{e.__tag=1}); __risuEditDisplay.reset(); 1`)
 const out=[]
 out.push(await tapq(`[...document.querySelectorAll("button")].find(b=>b.getAttribute("aria-label")==="Menu"&&b.getBoundingClientRect().x<40)`))
 out.push(await ev(`document.body.innerText.split(String.fromCharCode(10)).slice(0,10).join(" | ")`))
 return JSON.stringify(out)
}
