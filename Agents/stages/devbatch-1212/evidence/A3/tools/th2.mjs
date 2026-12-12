export default async ({ev,touch,sleep})=>{
 const tapq=async(q)=>{const b=JSON.parse(await ev(`(()=>{const e=${q};if(!e)return JSON.stringify({miss:1});const r=e.getBoundingClientRect();return JSON.stringify({x:r.x+r.width/2,y:r.y+r.height/2})})()`)); if(b.miss) return 'miss'; await touch(b.x,b.y); await sleep(1800); return 'ok'}
 const out=[]
 // legacy: Menu rail (x<40) already open? tap Home rail button
 out.push(await tapq(`[...document.querySelectorAll("button")].find(b=>b.getAttribute("aria-label")==="Home"&&b.getBoundingClientRect().x<80&&b.getBoundingClientRect().width>0)`))
 out.push(await ev(`document.body.innerText.slice(0,40)`))
 return JSON.stringify(out)
}
