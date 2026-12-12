import { connect, sleep } from 'file:///C:/Projects/RisuAI/.claude/worktrees/deskbatch/Agents/Tools/chatshell-cdp/lib.mjs'
import { createRequire } from 'node:module'
import fs from 'node:fs'
const R = 'C:/Users/yor42/AppData/Local/Temp/risu-deskbatch/w1'
export { R, sleep }
const WS = createRequire('C:/Projects/RisuAI/.claude/worktrees/deskbatch/package.json')('ws')
export async function browserDl(hold) {
  const v = await (await fetch('http://127.0.0.1:9470/json/version')).json()
  const ws = new WS(v.webSocketDebuggerUrl, { perMessageDeflate: false })
  await new Promise(r => ws.on('open', r))
  ws.on('message', () => {})
  const p = new Promise(r => { ws.on('message', d => { const m = JSON.parse(d); if (m.id === 1) r(m) }) })
  ws.send(JSON.stringify({ id: 1, method: 'Browser.setDownloadBehavior', params: { behavior: 'allow', downloadPath: (R + '/data/dl').replace(/\//g, '\\'), eventsEnabled: false } }))
  const m = await p; if (!hold) ws.close(); return m
}
let n = 0
export async function open() {
  const c = await connect()
  c.shotN = async (name) => { const f = await c.send('Page.captureScreenshot', { format: 'png' }); const p = R + '/out/shots/' + name + '.png'; fs.writeFileSync(p, Buffer.from(f.data, 'base64')); return p }
  c.text = () => c.ev('document.body.innerText.slice(0,3000)')
  return c
}
export async function nav(c, url) { await c.send('Page.navigate', { url }); await sleep(6000) }

