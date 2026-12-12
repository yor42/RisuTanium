export default async ({ev,touch,sleep,send,on})=>{ const urls=[]; on(m=>{ if(m.method==="Network.requestWillBeSent") urls.push(m.params.request.url.split("/").pop()) }); await send("Network.enable");
 // go home if in chat
 if(await ev(`!!document.querySelector("[data-part=chat-shell]")`)){
  if(!(await ev(`!!document.querySelector("[data-part=sidebar-home]")&&document.querySelector("[data-part=chat-sidebar]").getBoundingClientRect().width>0`))){ const b=JSON.parse(await ev(`(()=>{const r=document.querySelector("[data-part=chat-header-back]").getBoundingClientRect();return JSON.stringify({x:r.x+r.width/2,y:r.y+r.height/2})})()`)); await touch(b.x,b.y); await sleep(1200)}
  const h=JSON.parse(await ev(`(()=>{const r=document.querySelector("[data-part=sidebar-home]").getBoundingClientRect();return JSON.stringify({x:r.x+r.width/2,y:r.y+r.height/2})})()`)); await touch(h.x,h.y); await sleep(1800)
 }
 const p=JSON.parse(await ev(`(()=>{const e=[...document.querySelectorAll("[data-part=home-story]")].find(x=>x.textContent.includes("C664 N30 ")&&!x.textContent.includes("N300"));if(!e)return JSON.stringify({miss:1});e.scrollIntoView({block:"center"});const b=e.getBoundingClientRect();return JSON.stringify({x:b.x+b.width/2,y:b.y+b.height/2})})()`))
 if(p.miss) return 'miss story'
 await sleep(600)
 await ev(`(()=>{window.__r={t0:performance.now(),first:null,full:null};const chk=()=>{const b=[...document.querySelectorAll("[data-part=chat-message-body]")].filter(x=>x.textContent.trim().length>0);if(b.length&&window.__r.first===null)window.__r.first=performance.now()-window.__r.t0;if(b.length>=31&&window.__r.full===null)window.__r.full=performance.now()-window.__r.t0;if(window.__r.full===null)requestAnimationFrame(chk)};chk();1})()`)
 await touch(p.x,p.y,40)
 await sleep(5000)
 const rr=await ev(`JSON.stringify({...window.__r,msgs:document.querySelectorAll("[data-part=chat-message]").length,res:performance.getEntriesByType("resource").map(e=>e.name.split("/").pop()).filter(n=>/katex|markdown|parserRender|highlight/i.test(n))})`)

 return rr+' NET:'+JSON.stringify(urls)
}

