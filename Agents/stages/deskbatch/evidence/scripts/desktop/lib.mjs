import { createRequire } from 'node:module'
import fs from 'node:fs'
const require=createRequire('C:\\Projects\\RisuAI\\.claude\\worktrees\\deskbatch\\package.json')
const WebSocket=require('ws')
const R='C:\\Users\\yor42\\AppData\\Local\\Temp\\risu-deskbatch\\d3'
export async function attach(){
  const j=await (await fetch('http://127.0.0.1:9742/json')).json()
  const p=j.find(x=>x.type==='page')
  const ws=new WebSocket(p.webSocketDebuggerUrl,{perMessageDeflate:false})
  await new Promise(r=>ws.on('open',r))
  let id=0; const pend=new Map(); const events=[]
  ws.on('message',m=>{const d=JSON.parse(m); if(d.id&&pend.has(d.id)){pend.get(d.id)(d);pend.delete(d.id)} else events.push(d)})
  const send=(method,params={})=>new Promise(r=>{const i=++id;pend.set(i,r);ws.send(JSON.stringify({id:i,method,params}))})
  const ev=async(expr)=>{const r=await send('Runtime.evaluate',{expression:expr,returnByValue:true,awaitPromise:true}); return r.result&&r.result.result?r.result.result.value:r}
  const shot=async(name)=>{const r=await send('Page.captureScreenshot',{format:'png'}); fs.writeFileSync(R+'\\out\\shots\\'+name+'.png',Buffer.from(r.result.data,'base64'))}
  const click=async(x,y)=>{for(const t of ['mouseMoved','mousePressed','mouseReleased'])await send('Input.dispatchMouseEvent',{type:t,x,y,button:'left',clickCount:1})}
  await send('Runtime.enable');await send('Log.enable');await send('Page.enable')
  return {ws,send,ev,shot,click,events}
}

