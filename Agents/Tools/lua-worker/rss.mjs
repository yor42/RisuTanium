// node rss.mjs --pid <renderer pid>   (on a PC: reads the process working set through PowerShell)
// import { deviceRssKb } from './rss.mjs' for the Android renderer: VmRSS of a pid through the guarded adb prefix.
// The adb prefix is a JSON array in LUA_HARNESS_ADB: the adbg.mjs command line up to and including its `--`
// (docs/workflow/live-checks.md). Direct adb is never called here.
// The renderer is the process whose cmdline holds `sandboxed` or `webview`; find it by pid, never by name alone, and check
// every metric against a window known to be busy (STAGE_HANDOFF.md item 7).
import { execFileSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'

export function adbPrefix() {
  const raw = process.env.LUA_HARNESS_ADB
  if (!raw) throw new Error('LUA_HARNESS_ADB is not set')
  const prefix = JSON.parse(raw)
  if (!Array.isArray(prefix) || prefix.length === 0) throw new Error('LUA_HARNESS_ADB must be a JSON array')
  return prefix
}

export function adbShell(...args) {
  const prefix = adbPrefix()
  return execFileSync(prefix[0], [...prefix.slice(1), 'shell', ...args], { encoding: 'utf8' })
}

export function deviceRssKb(pid) {
  if (!Number.isInteger(pid)) throw new Error('bad pid')
  const status = adbShell('cat', `/proc/${pid}/status`)
  const match = status.match(/^VmRSS:\s+(\d+) kB/m)
  if (!match) throw new Error('no VmRSS for pid ' + pid)
  return Number(match[1])
}

export function pcRssKb(pid) {
  if (!Number.isInteger(pid)) throw new Error('bad pid')
  const text = execFileSync('powershell', ['-NoProfile', '-Command', `(Get-Process -Id ${pid}).WorkingSet64`], { encoding: 'utf8' })
  return Math.round(Number(text.trim()) / 1024)
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const i = process.argv.indexOf('--pid')
  const pid = Number(process.argv[i + 1])
  console.log(JSON.stringify({ pid, rssKb: process.env.LUA_HARNESS_ADB ? deviceRssKb(pid) : pcRssKb(pid) }))
}
