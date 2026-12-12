import { spawn } from 'node:child_process'; import fs from 'node:fs'
const R='C:\\Users\\yor42\\AppData\\Local\\Temp\\devbatch-1212\\runs\\A4'
const row=process.argv[2]; const flags=process.argv.slice(3)
try{const p=+fs.readFileSync(R+'\\mock.pid','utf8').trim(); if(p){try{process.kill(p)}catch{}}}catch{}
await new Promise(r=>setTimeout(r,500))
const c=spawn('node',['C:\\Projects\\RisuAI\\Agents\\Tools\\device\\mock-openai.mjs','--port','6271','--log',`${R}\\mock-${row}.log`,'--pid-file',R+'\\mock.pid',...flags],{detached:true,stdio:'ignore'})
c.unref(); fs.appendFileSync(R+'\\pids.txt',`${c.pid} mock ${row} ${flags.join(' ')}\n`)
await new Promise(r=>setTimeout(r,1500))
const j=await (await fetch('http://127.0.0.1:6271/__ping')).text(); console.log('spawned',c.pid,'ping',j.slice(0,100))
