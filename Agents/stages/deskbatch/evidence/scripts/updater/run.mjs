import { spawn, execSync } from 'node:child_process'
import fs from 'node:fs'
import { createRequire } from 'node:module'
const WS = createRequire('C:/Projects/RisuAI/.claude/worktrees/deskbatch/package.json')('ws')
const R = 'C:/Users/yor42/AppData/Local/Temp/risu-deskbatch/d1c'
const mode = process.argv[2]  // refuse | tls
const exe = process.argv[3] || 'C:/Users/yor42/AppData/Local/Temp/risu-deskbatch/risuai-main.exe'
const PP = 9852, CP = 9743
const plog = `${R}/out/${mode}-proxy.jsonl`
const px = spawn(process.execPath, [R + '/proxy.mjs', String(PP), mode, plog], { shell: false, stdio: 'ignore', windowsHide: true }); 
await new Promise(r => setTimeout(r, 800))
const px_url = `http://127.0.0.1:${PP}`
const a = [`--remote-debugging-port=${CP}`, '--remote-allow-origins=*', '"--host-resolver-rules=MAP * ~NOTFOUND,EXCLUDE localhost,EXCLUDE 127.0.0.1,EXCLUDE *.localhost"', '--proxy-server=http://127.0.0.1:9', '--proxy-bypass-list=localhost;127.0.0.1;*.localhost'].join(' ')
const env = { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: a, HTTPS_PROXY: px_url, HTTP_PROXY: px_url, https_proxy: px_url, http_proxy: px_url }
const t0 = Date.now()
const app = spawn(exe, [], { shell: false, stdio: 'ignore', env, cwd: R + '/out' })
fs.appendFileSync(R + '/out/pids.txt', `${mode} app ${app.pid} proxy ${px.pid} ${new Date(t0).toISOString()}\n`)
// netstat samples of the app pid, every 2 s for 60 s
const samples = []
let page = null
for (let i = 0; i < 30; i++) {
  let ns = ''
  try { const all = execSync('netstat -ano', { encoding: 'utf8' }).split('\n').map(l => l.trim().replace(/\s+/g, ' ')).filter(l => l.startsWith('TCP')); const by = (p) => all.filter(l => l.split(' ').pop() === String(p)).join(' | '); ns = 'app[' + by(app.pid) + '] proxy[' + by(px.pid) + ']' } catch (e) { ns = 'ERR ' + e.message }
  samples.push({ t: Date.now() - t0, ns })
  if (!page) { try { const j = await (await fetch(`http://127.0.0.1:${CP}/json`)).json(); page = j.find(x => x.type === 'page') } catch {} }
  await new Promise(r => setTimeout(r, 2000))
}
let text = null, url = null, title = null
if (page) {
  const ws = new WS(page.webSocketDebuggerUrl, { perMessageDeflate: false }); await new Promise(r => ws.on('open', r))
  const ev = (expr) => new Promise(r => { const id = 1; ws.once('message', m => r(JSON.parse(m))); ws.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression: expr, returnByValue: true } })) })
  const r = await ev(`JSON.stringify({u:location.href,t:document.title,dlg:[...document.querySelectorAll('dialog,[role=dialog],[role=alert]')].map(e=>e.innerText.slice(0,100)),txt:document.body.innerText.slice(0,300)})`)
  text = r.result.result.value; ws.close()
}
fs.writeFileSync(`${R}/out/${mode}-run.json`, JSON.stringify({ msToTarget: page ? 'found' : null, text, samples }, null, 1))
console.log(text)
console.log('uniq netstat lines:', [...new Set(samples.map(s => s.ns))].join('\n'))
try { process.kill(app.pid) } catch {}
try { process.kill(px.pid) } catch {}
process.exit(0)
