export default async ({ev,send,sleep,touch,on}) => {
 await ev(`(()=>{const t=document.querySelector('textarea');t.focus()})()`)
 await send('Input.insertText',{text:process.env.MSG||'hello synthetic'}); await sleep(300)
 const r=JSON.parse(await ev(`(()=>{const b=document.querySelector('[data-part=chat-send]');const r=b.getBoundingClientRect();return JSON.stringify({x:r.x+r.width/2,y:r.y+r.height/2})})()`))
 await touch(r.x,r.y); console.log('sent at',new Date().toISOString())
 const rl=+(process.env.RELOAD||0)
 if(rl){ await send('Page.enable'); let dlg=0; on(async m=>{ if(m.method==='Page.javascriptDialogOpening'){dlg++; console.log('dialog',m.params.type,String(m.params.message).slice(0,60)); try{await send('Page.handleJavaScriptDialog',{accept:true})}catch(e){console.log('hd err',e.message)}}})
  await sleep(rl); console.log('reload at',new Date().toISOString()); try{await send('Page.reload')}catch(e){console.log('reload err',e.message)}; await sleep(4000); console.log('dialogs',dlg) }
 return 'done'
}
