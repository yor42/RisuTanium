export default async ({ev,touch,sleep})=>{
 const tapq=async(q)=>{const b=JSON.parse(await ev(`(()=>{const e=${q};if(!e)return JSON.stringify({miss:1});const r=e.getBoundingClientRect();return JSON.stringify({x:r.x+r.width/2,y:r.y+r.height/2})})()`)); if(b.miss) return false; await touch(b.x,b.y); await sleep(1500); return true}
 const out={}
 out.sb=await tapq(`[...document.querySelectorAll("button")].find(b=>b.getAttribute("aria-label")==="Sidebar"&&b.getBoundingClientRect().width>0)`)
 out.menu=await tapq(`[...document.querySelectorAll("button")].find(b=>b.getAttribute("aria-label")==="Menu"&&b.getBoundingClientRect().x<40)`)
 out.btns=await ev(`[...document.querySelectorAll("button")].filter(b=>b.getBoundingClientRect().width>0&&b.getBoundingClientRect().x<80).map(b=>(b.getAttribute("aria-label")||b.textContent.trim()).slice(0,20)+"@"+Math.round(b.getBoundingClientRect().y)).join(" ; ")`)
 return JSON.stringify(out)
}
