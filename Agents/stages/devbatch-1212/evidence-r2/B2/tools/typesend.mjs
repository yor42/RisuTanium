export default async ({ev,send,sleep,touch}) => {
  await ev(`(()=>{const t=document.querySelector('textarea');t.focus()})()`)
  await send('Input.insertText',{text:'list my files'}); await sleep(400)
  console.log(await ev(`JSON.stringify({ta:document.querySelector('textarea').value,dis:[...document.querySelectorAll('button')].filter(b=>b.textContent.trim()==='Send').map(b=>b.disabled)})`))
  const r=JSON.parse(await ev(`(()=>{const e=[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='Send');const b=e.getBoundingClientRect();return JSON.stringify({x:b.x+b.width/2,y:b.y+b.height/2})})()`)); await touch(r.x,r.y); await sleep(1000)
  console.log(await ev(`document.body.innerText.slice(0,700)`))
}
