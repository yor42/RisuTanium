export default async ({ev,send,sleep,touch}) => {
  await ev(`(()=>{const t=document.querySelector('textarea');t.focus()})()`)
  await send('Input.insertText',{text:'list my files'}); await sleep(300)
  const tap=async(pred)=>{const r=JSON.parse(await ev(`(()=>{const e=[...document.querySelectorAll('button')].find(${pred});if(!e)return JSON.stringify({miss:1});const b=e.getBoundingClientRect();return JSON.stringify({x:b.x+b.width/2,y:b.y+b.height/2})})()`)); if(r.miss) return 'miss'; await touch(r.x,r.y); return 'ok'}
  const t0=Date.now()
  console.log('send', await tap(`b=>b.textContent.trim()==='Send'`), Date.now()-t0)
  await sleep(700)
  console.log('back', await tap(`b=>(b.getAttribute('aria-label')||b.textContent.trim())==='Back'`), Date.now()-t0)
  for(let i=0;i<30;i++){ await sleep(500); const s=JSON.parse(await ev(`JSON.stringify({t:document.body.innerText.slice(0,500),dlg:[...document.querySelectorAll('[role=dialog],[role=alertdialog],dialog')].map(d=>d.innerText.slice(0,300))})`)); console.log(Date.now()-t0, JSON.stringify(s.dlg), s.t.slice(0,80).replace(/\n/g,'|')); if(s.dlg.length) break }
}
