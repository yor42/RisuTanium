import { spawn } from 'node:child_process'
import fs from 'node:fs'
const R = 'C:/Users/yor42/AppData/Local/Temp/risu-deskbatch/w1'
const W = 'C:/Projects/RisuAI/.claude/worktrees/deskbatch'
const which = process.argv[2]
const pids = R + '/out/pids.txt'
function go(name, cmd, args, opts, log) {
  const o = fs.openSync(R + '/out/' + log + '.log', 'a')
  const c = spawn(cmd, args, { ...opts, shell: false, detached: true, stdio: ['ignore', o, o], windowsHide: which === 'server' })
  c.unref(); fs.appendFileSync(pids, name + ' ' + c.pid + '\n'); console.log(name, c.pid)
}
if (which === 'server') go('server', process.execPath, [W + '/server/node/server.cjs'], { cwd: R + '/srv', env: { ...process.env, PORT: '6011' } }, 'server')
if (which === 'chrome') go('launcher', process.execPath, [W + '/Agents/Tools/chatshell-cdp/launch-chrome.mjs', '--port', '9470', '--profile', R + '/data/chrome-profile', '--out', R + '/out/chrome'], { cwd: R }, 'launcher')
