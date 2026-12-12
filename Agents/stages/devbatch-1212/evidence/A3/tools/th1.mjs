export default async ({ev,touch,sleep})=>{
 const tapq=async(q)=>{const b=JSON.parse(await ev(`(()=>{const e=${q};if(!e)return JSON.stringify({miss:1});const r=e.getBoundingClientRect();return JSON.stringify({x:r.x+r.width/2,y:r.y+r.height/2})})()`)); if(b.miss) return false; await touch(b.x,b.y); await sleep(1500); return true}
 const lab=(t)=>`[...document.querySelectorAll("button,label,div,span")].filter(b=>b.getBoundingClientRect().width>0&&b.children.length<4&&b.textContent.trim()===${JSON.stringify(t)}).pop()`
 const out={}
 out.s=await tapq(`[...document.querySelectorAll("button")].find(b=>b.textContent.trim()==="Menu"||b.getAttribute("aria-label")==="Menu")`)
 return JSON.stringify(out)+await ev(`document.body.innerText.slice(0,80)`)
}
