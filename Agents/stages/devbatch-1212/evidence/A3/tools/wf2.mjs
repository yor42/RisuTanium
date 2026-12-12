export default async ({ev,sleep})=>{
 const r=await ev(`(()=>{const b=[...document.querySelectorAll("button")].find(b=>b.getAttribute("aria-label")==="Sidebar");const R=b.getBoundingClientRect();let p=b.parentElement,sc=[];while(p){if(p.scrollWidth>p.clientWidth+5)sc.push(p.tagName+"."+String(p.className).slice(0,40)+" sw"+p.scrollWidth+" cw"+p.clientWidth+" sl"+p.scrollLeft+" ov"+getComputedStyle(p).overflowX);p=p.parentElement}return JSON.stringify({R:[R.x,R.y,R.width,R.height],iw:innerWidth,vv:visualViewport.width,sc})})()`)
 return r
}
