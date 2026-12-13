import { connect, sleep } from './lib.mjs'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
const c = await connect(); const t0 = Date.now()
while (Date.now() - t0 < 600000) {
  const s = await c.ev(`[...document.querySelectorAll('li[data-part=pattern-task-step]')].filter(l=>l.getAttribute('aria-current')||l.getAttribute('data-step-state')==='now').map(l=>l.innerText.trim()).join('|')`)
  if (/Add chats|Add other/.test(s)) {
    fs.writeFileSync('d4-home-sent.txt', Date.now() + ' step=' + s)
    const r = spawnSync('pwsh', ['-NoProfile','-File','g.ps1','shell','input','keyevent','KEYCODE_HOME'], { encoding: 'utf8' })
    fs.appendFileSync('d4-home-sent.txt', '\nexit ' + r.status + ' ' + Date.now())
    break
  }
  await sleep(30)
}
process.exit(0)
