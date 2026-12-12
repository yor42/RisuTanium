import fs from 'node:fs'
const R='C:/Users/yor42/AppData/Local/Temp/devbatch-1212/runs/A5/'
export default async ({send,ev,sleep,touch,on}) => {
  const log=[]
  on(m=>{ if(m.method==='Page.javascriptDialogOpening'){ log.push('jsdialog '+m.params.type+' '+m.params.message.slice(0,150)); send('Page.handleJavaScriptDialog',{accept:true}).catch(()=>{}) }
    if(m.method==='Network.requestWillBeSent'&&/UtilityScreen/.test(m.params.request.url)) log.push('req '+m.params.request.url.replace(/^https?:\/\/[^/]+/,''))
    if(m.method==='Network.loadingFailed') log.push('loadingFailed '+m.params.errorText+' '+(m.params.blockedReason||'')) })
  await send('Page.enable'); await send('Network.enable')
  log.push(await send('Network.setBlockedURLs',{urls:['*UtilityScreen*']}).then(()=>'setBlockedURLs ok').catch(e=>'err '+e.message))
  const pos=async(txt)=>JSON.parse(await ev(`(()=>{const b=[...document.querySelectorAll('button')].find(b=>b.textContent.trim()===${JSON.stringify(txt)}&&b.getBoundingClientRect().width>0);if(!b)return 'null';b.scrollIntoView({block:'center'});const r=b.getBoundingClientRect();return JSON.stringify({x:r.x+r.width/2,y:r.y+r.height/2})})()`))
  const state=async()=>JSON.parse(await ev(`JSON.stringify({utilityScreen:!!document.querySelector('[data-testid=utility-screen]'),alerts:[...document.querySelectorAll('[role=alert],[role=alertdialog],dialog')].map(a=>a.innerText.slice(0,250)),body:document.body.innerText.slice(0,200),btn:[...document.querySelectorAll('button')].filter(b=>b.getBoundingClientRect().width>0).map(b=>b.textContent.trim().slice(0,25)).slice(0,14)})`))
  out0: { }
  await ev(`window.__u=[];const f=()=>{window.__u.push([Math.round(performance.now()),!!document.querySelector('[data-testid=utility-screen]')]);if(window.__u.length<300)setTimeout(f,25)};f();1`)
  const p=await pos('New Utility conversation'); await touch(p.x,p.y); await sleep(3500)
  const after=await state()
  const shot=await send('Page.captureScreenshot',{format:'png'}); fs.writeFileSync(R+'r35-after-tap.png',Buffer.from(shot.data,'base64'))
  const seen=JSON.parse(await ev(`JSON.stringify(window.__u.filter(r=>r[1]).length)`))
  const res={log,after,samplesWithUtilityScreen:seen}
  fs.writeFileSync(R+'r35-log.json',JSON.stringify(res,null,1)); return res
}
