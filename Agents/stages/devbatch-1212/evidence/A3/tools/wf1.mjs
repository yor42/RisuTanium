export default async ({ev,touch,sleep})=>{
 await ev(`[...document.querySelectorAll("button")].find(b=>b.getAttribute("aria-label")==="Sidebar").scrollIntoView({inline:"center"});1`); await sleep(600)
 const r=JSON.parse(await ev(`(()=>{const r=[...document.querySelectorAll("button")].find(b=>b.getAttribute("aria-label")==="Sidebar").getBoundingClientRect();return JSON.stringify({x:r.x+r.width/2,y:r.y+r.height/2,iw:innerWidth,sx:document.scrollingElement.scrollLeft})})()`))
 if(r.x<0||r.x>r.iw) return 'offscreen '+JSON.stringify(r)
 await touch(r.x,r.y); await sleep(1500)
 return JSON.stringify(r)+await ev(`document.body.innerText.slice(0,100)`)
}
