export default async ({ev,touch,sleep}) => {
 const p=JSON.parse(await ev(`(()=>{const e=[...document.querySelectorAll('[data-part=home-story]')].find(x=>x.textContent.includes('C664 N30 ')&&!x.textContent.includes('N300'));e.scrollIntoView({block:'center'});const b=e.getBoundingClientRect();const t=document.elementFromPoint(b.x+b.width/2,b.y+b.height/2);return JSON.stringify({x:b.x+b.width/2,y:b.y+b.height/2,hit:t&&t.closest('[data-part=home-story]')===e})})()`))
 if(!p.hit) return 'miss '+JSON.stringify(p)
 await touch(p.x,p.y); await sleep(2500)
 return await ev(`JSON.stringify({ta:!!document.querySelector('textarea'),msgs:document.querySelectorAll('[data-part=chat-message]').length})`)
}
