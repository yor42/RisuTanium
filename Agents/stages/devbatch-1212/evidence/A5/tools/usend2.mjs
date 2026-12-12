export default async ({send,ev,sleep,touch}) => {
  const pos=async(txt)=>JSON.parse(await ev(`(()=>{const b=[...document.querySelectorAll('button')].find(b=>b.textContent.trim()===${JSON.stringify(txt)}&&b.getBoundingClientRect().width>0);if(!b)return 'null';b.scrollIntoView({block:'center'});const r=b.getBoundingClientRect();return JSON.stringify({x:r.x+r.width/2,y:r.y+r.height/2})})()`))
  await ev(`(()=>{const t=document.querySelector('textarea');t.scrollIntoView({block:'center'});t.focus()})()`)
  await send('Input.insertText',{text:process.env.MSG}); await sleep(400)
  const p=await pos('Send'); await touch(p.x,p.y); await sleep(4000)
  return await ev(`document.body.innerText.slice(-350)`)
}
