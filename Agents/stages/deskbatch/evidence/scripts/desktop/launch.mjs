import { spawn } from 'node:child_process'
import fs from 'node:fs'
const R='C:\\Users\\yor42\\AppData\\Local\\Temp\\risu-deskbatch\\d3'
const exe='C:/Users/yor42/AppData/Local/Temp/risu-deskbatch/risuai-main.exe'
const a=['--remote-debugging-port=9742','--remote-allow-origins=*','"--host-resolver-rules=MAP * ~NOTFOUND,EXCLUDE localhost,EXCLUDE 127.0.0.1,EXCLUDE *.localhost"','--proxy-server=http://127.0.0.1:9','--proxy-bypass-list=localhost;127.0.0.1;*.localhost'].join(' ')
const env={...process.env,HTTPS_PROXY:'http://127.0.0.1:9',HTTP_PROXY:'http://127.0.0.1:9',https_proxy:'http://127.0.0.1:9',http_proxy:'http://127.0.0.1:9',WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS:a}
const t0=Date.now()
const app=spawn(exe,[],{shell:false,stdio:'ignore',env,cwd:R+'\\data',detached:true})
app.unref()
fs.appendFileSync(R+'\\out\\pids.txt','app '+app.pid+' '+new Date().toISOString()+'\n')
let tgt=null
for(let i=0;i<300;i++){ try{ const r=await fetch('http://127.0.0.1:9742/json'); const j=await r.json(); const p=j.find(x=>x.type==='page'); if(p){tgt=p;break} }catch{} await new Promise(r=>setTimeout(r,100)) }
console.log(JSON.stringify({pid:app.pid,msToTarget:Date.now()-t0,url:tgt&&tgt.url,title:tgt&&tgt.title}))

