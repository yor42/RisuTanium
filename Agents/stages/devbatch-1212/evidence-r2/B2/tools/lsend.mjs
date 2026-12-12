export default async ({ev,send,sleep,touch}) => {
  await ev(`(()=>{const t=document.querySelector('textarea');t.focus()})()`)
  await send('Input.insertText',{text:process.env.MSG||'dv2b probe'}); await sleep(300)
  const r=JSON.parse(await ev(`(()=>{const e=[...document.querySelectorAll('button')].find(b=>(b.getAttribute('aria-label')||'')==='Send');const b=e.getBoundingClientRect();return JSON.stringify({x:b.x+b.width/2,y:b.y+b.height/2})})()`))
  await touch(r.x,r.y); console.log('sent at', new Date().toISOString())
}
