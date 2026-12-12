export default async ({ev,touch,sleep}) => {
 const t=process.env.TXT, exact=process.env.EXACT==='1', sel=process.env.SEL||'button,[role=button],a,label,[role=tab],[role=menuitem],[role=switch],input'
 const p=JSON.parse(await ev(`(()=>{const T=${JSON.stringify(t)};const e=[...document.querySelectorAll(${JSON.stringify(sel)})].filter(x=>{const s=(x.getAttribute('aria-label')||'')+'|'+x.textContent.trim();return ${exact?'x.textContent.trim()===T||x.getAttribute("aria-label")===T':'s.includes(T)'}&&x.getBoundingClientRect().width>0})[${+(process.env.IDX||0)}];if(!e)return JSON.stringify({miss:1});e.scrollIntoView({block:'center'});const b=e.getBoundingClientRect();const x=b.x+Math.min(b.width/2,30+0*b.width),y=b.y+b.height/2;const h=document.elementFromPoint(b.x+b.width/2,y);return JSON.stringify({x:b.x+b.width/2,y,hit:!!h&&(e.contains(h)||h.contains(e)),txt:e.textContent.trim().slice(0,40)})})()`))
 if(p.miss||!p.hit) return 'miss '+JSON.stringify(p)
 await touch(p.x,p.y); await sleep(+(process.env.WAIT||1200)); return 'tapped '+p.txt
}
