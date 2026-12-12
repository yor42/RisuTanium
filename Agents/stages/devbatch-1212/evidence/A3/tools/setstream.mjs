export default async ({ev,touch,sleep}) => {
 const want = process.env.WANT==='on'
 const p=JSON.parse(await ev(`(()=>{const i=[...document.querySelectorAll('input[type=checkbox]')].find(e=>(e.closest('label')||e).textContent.trim()==='Response Streaming');i.scrollIntoView({block:'center'});const l=i.closest('label')||i;const b=l.getBoundingClientRect();const x=b.x+20,y=b.y+b.height/2;const t=document.elementFromPoint(x,y);return JSON.stringify({x,y,hit:!!t&&(l.contains(t)||t===l),checked:i.checked})})()`))
 if(!p.hit) return 'miss '+JSON.stringify(p)
 if(p.checked!==want){ await touch(p.x,p.y); await sleep(800) }
 return await ev(`[...document.querySelectorAll('input[type=checkbox]')].find(e=>(e.closest('label')||e).textContent.trim()==='Response Streaming').checked`)
}
