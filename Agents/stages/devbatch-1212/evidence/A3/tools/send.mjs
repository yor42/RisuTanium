export default async ({ev,send,sleep,touch}) => {
  await ev(`(()=>{const t=document.querySelector('textarea');t.focus()})()`)
  await send('Input.insertText',{text:process.env.MSG||'hello synthetic'}); await sleep(300)
  const r=JSON.parse(await ev(`(()=>{const b=document.querySelector('[data-part=chat-send]');const r=b.getBoundingClientRect();return JSON.stringify({x:r.x+r.width/2,y:r.y+r.height/2})})()`))
  await touch(r.x,r.y)
  for(let i=0;i<40;i++){ await sleep(500); const st=await ev(`JSON.stringify({gen:document.querySelectorAll('[data-part=chat-stop],[aria-label*=Stop]').length,count:document.querySelectorAll('[data-part=chat-message]').length})`); if(i>3&&JSON.parse(st).gen===0) {return st+' after '+(i+1)*500+'ms'} }
  return 'timeout'
}
