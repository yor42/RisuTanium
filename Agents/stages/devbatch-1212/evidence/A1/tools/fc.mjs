// env SEL, TXT, FILE (device path)
export default async ({send,ev,touch,sleep,on}) => {
  await send('Page.enable'); await send('DOM.enable')
  await send('Page.setInterceptFileChooserDialog',{enabled:true})
  let opened=null; on(m=>{ if(m.method==='Page.fileChooserOpened') opened=m.params })
  const out = await (await import('./tapt.mjs')).default({ev,touch,sleep})
  for(let i=0;i<30&&!opened;i++) await sleep(200)
  if(!opened){ await send('Page.setInterceptFileChooserDialog',{enabled:false}); return out+' | NO CHOOSER'}
  await send('DOM.setFileInputFiles',{files:[process.env.FILE],backendNodeId:opened.backendNodeId})
  await sleep(500)
  await send('Page.setInterceptFileChooserDialog',{enabled:false})
  return out+' | chooser opened mode='+opened.mode+' set '+process.env.FILE
}
