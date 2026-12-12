import fs from 'node:fs'
const out = 'C:/Users/yor42/AppData/Local/Temp/devbatch-1212/runs/A1/'
export default async ({send,ev,sleep,on}) => {
  const log=[]; let blocked=0, paused=0, dialogs=0
  on(async m=>{
    if(m.method==='Fetch.requestPaused'){ paused++; const u=m.params.request.url; log.push('paused '+u.replace(/^https?:\/\/[^/]+/,''))
      try{ await send('Fetch.failRequest',{requestId:m.params.requestId,errorReason:'BlockedByClient'}); blocked++ }catch(e){log.push('failReq err '+e.message)} }
    if(m.method==='Page.javascriptDialogOpening'){ dialogs++; log.push('dialog '+m.params.type); try{await send('Page.handleJavaScriptDialog',{accept:true})}catch(e){} }
    if(m.method==='Network.loadingFailed'){ log.push('loadingFailed '+m.params.errorText+' '+(m.params.blockedReason||'')) }
    if(m.method==='Network.requestWillBeSent' && /Welcome/.test(m.params.request.url)){ log.push('req '+m.params.request.url.replace(/^https?:\/\/[^/]+/,'')) }
  })
  await send('Page.enable'); await send('Network.enable')
  await send('Fetch.enable',{patterns:[{urlPattern:'*WelcomeRisu*',requestStage:'Request'}]})
  const bu = await send('Network.setBlockedURLs',{urls:['*WelcomeRisu*']}).then(()=> 'setBlockedURLs ok').catch(e=>'setBlockedURLs err '+e.message)
  log.push(bu)
  await send('Page.reload',{ignoreCache:true})
  await sleep(9000)
  const state = await ev(`JSON.stringify({body:document.body.innerText.slice(0,400),buttons:[...document.querySelectorAll('button')].map(b=>b.innerText.trim()).slice(0,8),alerts:[...document.querySelectorAll('[role=alert],[role=alertdialog],dialog')].map(a=>a.innerText.slice(0,200))})`).catch(e=>'ev err '+e.message)
  const shot = await send('Page.captureScreenshot',{format:'png'}).catch(e=>null)
  if(shot) fs.writeFileSync(out+'r37-blocked.png', Buffer.from(shot.data,'base64'))
  fs.writeFileSync(out+'r37-log.json', JSON.stringify({log,paused,blocked,dialogs,state},null,1))
  return {log,paused,blocked,dialogs,state}
}
