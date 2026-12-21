// Fixture helper for the adbg Wi-Fi window suite (#2428). Usage: node wifi-state.mjs <controller path> <command> <args...>
// Every command works on a fixture root under the temp folder, built here and never copied from a checkout:
//   init <root> <git repo> <policy file>   state = `git show HEAD:Agents/Workflow-State.json` with deviceLeases deleted, plus the policy and the controller
//   age-window <root> <serial> <ms>        moves the record's openedAt and endsAt back
//   age-lease <root> <request> <ms>        moves the lease heartbeat back (a lapse when beyond the lease ttl)
//   put-record <root> <serial> <json>      writes a raw record on the member
//   drop-record <root> <serial>            removes the record
//   record <root> <serial>                 prints the record as JSON (null when absent)
//   corrupt <root>                         makes the state file unparseable
//   lock <root> | unlock <root>            holds or frees the state lock file
//   marker-off <root>                      removes the release-check marker from the fixture's controller copy
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'

const [ctlPath, command, ...args] = process.argv.slice(2)
const ctl = await import(pathToFileURL(path.resolve(ctlPath)).href)
const stateFile = (root) => path.join(root, 'Agents/Workflow-State.json')
const underTemp = (root) => { const rel = path.relative(path.resolve(os.tmpdir()), path.resolve(root)); return !!rel && !rel.startsWith('..') && !path.isAbsolute(rel) }
const member = (serial) => `device:${serial}`

if (command === 'init') {
  const [root, repo, policyFile] = args
  if (!underTemp(root)) throw Error('a fixture root must be a folder under the temp folder')
  if (path.resolve(root) === path.resolve(ctl.defaultRoot)) throw Error('a fixture root must not be the live workflow root')
  fs.mkdirSync(path.join(root, '.claude/scripts'), { recursive: true })
  fs.mkdirSync(path.join(root, 'Agents'), { recursive: true })
  fs.copyFileSync(policyFile, path.join(root, '.claude/workflow-policy.json'))
  fs.copyFileSync(ctlPath, path.join(root, '.claude/scripts/workflow-control.mjs'))
  const shown = spawnSync('git', ['-C', repo, 'show', 'HEAD:Agents/Workflow-State.json'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
  if (shown.status !== 0) throw Error('git show of the tracked state failed')
  const state = JSON.parse(shown.stdout)
  delete state.deviceLeases
  const revision = JSON.parse(fs.readFileSync(policyFile, 'utf8')).revision
  Object.assign(state, { generation: 0, activation: 'active', policyRevision: revision, activeRevision: revision, jobs: {}, dispatches: {}, routeHealth: {}, integrations: [] })
  fs.writeFileSync(stateFile(root), JSON.stringify(state))
  console.log(JSON.stringify({ source: 'git HEAD:Agents/Workflow-State.json', hasDeviceLeases: 'deviceLeases' in JSON.parse(fs.readFileSync(stateFile(root), 'utf8')) }))
} else if (command === 'age-window') {
  const [root, serial, ms] = args
  ctl.mutateState(root, null, (s) => { const r = s.deviceLeases.members[member(serial)].wifiWindow; r.openedAt -= Number(ms); r.endsAt -= Number(ms) })
} else if (command === 'age-lease') {
  const [root, request, ms] = args
  ctl.mutateState(root, null, (s) => { s.deviceLeases.requests[request].heartbeatAt = new Date(Date.now() - Number(ms)).toISOString() })
} else if (command === 'put-record') {
  const [root, serial, json] = args
  ctl.mutateState(root, null, (s) => { s.deviceLeases.members[member(serial)].wifiWindow = JSON.parse(json) })
} else if (command === 'drop-record') {
  const [root, serial] = args
  ctl.mutateState(root, null, (s) => { delete s.deviceLeases.members[member(serial)].wifiWindow })
} else if (command === 'record') {
  const [root, serial] = args
  const s = JSON.parse(fs.readFileSync(stateFile(root), 'utf8'))
  console.log(JSON.stringify(s.deviceLeases?.members?.[member(serial)]?.wifiWindow ?? null))
} else if (command === 'corrupt') {
  fs.writeFileSync(stateFile(args[0]), '{')
} else if (command === 'lock') {
  fs.writeFileSync(`${stateFile(args[0])}.lock`, 'held by the wifi-window suite')
} else if (command === 'unlock') {
  fs.rmSync(`${stateFile(args[0])}.lock`, { force: true })
} else if (command === 'marker-off') {
  const file = path.join(args[0], '.claude/scripts/workflow-control.mjs')
  fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replaceAll('WIFI_WINDOW_RELEASE_CHECK', 'WIFI_WINDOW_NO_MARKER'))
} else {
  throw Error(`unknown command ${command}`)
}
