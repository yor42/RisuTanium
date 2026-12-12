export default async ({ev,touch,sleep})=>{
 await ev(`document.querySelectorAll("[data-chat-index]").forEach(e=>{e.__tag=1}); __risuEditDisplay.reset(); 1`)
 const f=async(label)=>{const b=JSON.parse(await ev(`(()=>{const e=[...document.querySelectorAll("button,a,div,span")].filter(b=>b.getBoundingClientRect().width>0&&(b.getAttribute("aria-label")===${JSON.stringify(label)}||b.textContent.trim()===${JSON.stringify(label)})).pop();if(!e)return JSON.stringify({miss:1});const r=e.getBoundingClientRect();return JSON.stringify({x:r.x+r.width/2,y:r.y+r.height/2})})()`)); if(b.miss) return 'miss '+label; await touch(b.x,b.y); await sleep(1500); return 'ok '+label}
 const out=[]
 out.push(await f('Menu'))
 out.push(await ev(`document.body.innerText.split(String.fromCharCode(10)).slice(0,12).join(" | ")`))
 return JSON.stringify(out)
}
