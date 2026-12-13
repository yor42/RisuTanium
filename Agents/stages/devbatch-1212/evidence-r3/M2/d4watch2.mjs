import { connect, sleep } from './lib.mjs'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
const c = await connect(); const t0 = Date.now(); let hidden = false
while (Date.now() - t0 < 900000) {
  const v = await c.ev(`document.visibilityState`)
  if (v === 'hidden') hidden = true
  else if (hidden && v === 'visible') {
    fs.writeFileSync('d4-visible.txt', String(Date.now()))
    await sleep(1800)
    const a = Date.now()
    const r = spawnSync('pwsh', ['-NoProfile','-File','g.ps1','shell','input','keyevent','KEYCODE_HOME'], { encoding: 'utf8' })
    fs.writeFileSync('d4-home-sent.txt', a + ' exit ' + r.status + ' ' + Date.now())
    break
  }
  await sleep(40)
}
process.exit(0)
