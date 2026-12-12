export default async ({ev,touch,sleep}) => {
 const N=process.env.NAME
 const p=JSON.parse(await ev(`(()=>{const e=[...document.querySelectorAll('[data-part*=library-row]')].find(x=>x.innerText.trim().startsWith(${JSON.stringify(N)}));if(!e)return JSON.stringify({miss:1,names:[...document.querySelectorAll('[data-part=home-story]')].map(x=>x.textContent.slice(0,20))});e.scrollIntoView({block:'center'});const b=e.getBoundingClientRect();const t=document.elementFromPoint(b.x+b.width/2,b.y+b.height/2);return JSON.stringify({x:b.x+b.width/2,y:b.y+b.height/2,hit:t&&e.contains(t)})})()`))
 if(p.miss||!p.hit) return 'miss '+JSON.stringify(p)
 await touch(p.x,p.y); await sleep(3000)
 return await ev(`JSON.stringify({ta:!!document.querySelector('textarea'),shell:!!document.querySelector('[data-part=chat-shell]'),msgs:[...document.querySelectorAll('[data-part=chat-message]')].map(x=>x.textContent.trim().slice(0,70)),alerts:[...document.querySelectorAll('[role=alert],[role=status]')].map(x=>x.textContent.trim().slice(0,100))})`)
}

