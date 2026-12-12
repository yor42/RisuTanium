export default async ({ev,touch,sleep})=>{
 // go home if in chat
 if(await ev(`!!document.querySelector("[data-part=chat-shell]")`)){
  if(!(await ev(`!!document.querySelector("[data-part=sidebar-home]")&&document.querySelector("[data-part=chat-sidebar]").getBoundingClientRect().width>0`))){ const b=JSON.parse(await ev(`(()=>{const r=document.querySelector("[data-part=chat-header-back]").getBoundingClientRect();return JSON.stringify({x:r.x+r.width/2,y:r.y+r.height/2})})()`)); await touch(b.x,b.y); await sleep(1200)}
  const h=JSON.parse(await ev(`(()=>{const r=document.querySelector("[data-part=sidebar-home]").getBoundingClientRect();return JSON.stringify({x:r.x+r.width/2,y:r.y+r.height/2})})()`)); await touch(h.x,h.y); await sleep(1800)
 }
 return 'home'
}

