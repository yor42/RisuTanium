// @vitest-environment node
// `adbg.mjs tabfolder measure` (#2928, layer A), with no device: the device script runs in a real `sh` with small shell stand-ins for the
// device tools, and whole steps run the guard with a fake adb that runs the script it was sent in the same way. A case is a temporary folder.
// Every guard call names a fake adb that must exist and a PATH that holds no adb, so a missing stand-in fails the case.
// TABFOLDER_GUARD_DIR names another device-guard folder (a scratch copy of a tree) to test instead of this one.
import { spawn, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'

const here = dirname(fileURLToPath(import.meta.url))
const GUARD_DIR = resolve(process.env.TABFOLDER_GUARD_DIR || resolve(here, '..'))
const GUARD = join(GUARD_DIR, 'adbg.mjs')
const CONTROLLER = resolve(GUARD_DIR, '../../../.claude/scripts/workflow-control.mjs')
const REPO = resolve(here, '../../../..')
const STATE_TOOL = join(here, 'lib', 'wifi-state.mjs')
const POLICY = join(REPO, '.claude', 'workflow-policy.json')
const tf = await import(/* @vite-ignore */ pathToFileURL(join(GUARD_DIR, 'tabfolder.mjs')).href)

const fwd = (p) => p.replace(/\\/g, '/')
const sha256 = (d) => createHash('sha256').update(d).digest('hex')
const APP = 'io.github.yor42.risutanium.measure'
const TABLET = 'R54WA00L3WH'
const NOTE9 = '29f3cde9193f7ece'
const TOKEN = 'tftoken-0123456789abcdef'
const LEASE = 'r1'
const MARKER = 'fedcba9876543210-m0.txt'
const SLOW = 180000

let root, bin, SH, SH_DIR, FAKE_ADB

function findSh() {
  const names = process.platform === 'win32' ? ['sh.exe'] : ['sh']
  const dirs = [...(process.env.PATH ?? process.env.Path ?? '').split(delimiter), 'C:/Program Files/Git/usr/bin', '/bin', '/usr/bin']
  for (const d of dirs) for (const n of names) {
    // Git's own usr/bin holds the whole tool set; its bin and cmd folders hold wrappers only.
    if (d && existsSync(join(d, n)) && (process.platform !== 'win32' || existsSync(join(d, 'sha256sum.exe')))) return join(d, n)
  }
  throw new Error('no sh with coreutils found')
}

const STUBS = {
  dumpsys: `k=dumpsys; for a in "$@"; do k="\${k}_$a"; done; cat "$FX/$k" 2>/dev/null`,
  uiautomator: `if [ -f "$FX/dump_hook" ]; then . "$FX/dump_hook"; else cp "$FX/dump.xml" "$2"; fi`,
  pidof: `cat "$FX/pidof" 2>/dev/null`,
  pm: `cat "$FX/pm" 2>/dev/null`,
  settings: `if [ "$1" = get ]; then cat "$FX/settings_$2_$3" 2>/dev/null || echo null; fi`,
  cmd: `case "$1 $2" in 'package resolve-activity') cat "$FX/home" ;; 'activity stack') cat "$FX/stacks" ;; esac`,
  am: `if [ "$1" = force-stop ] && [ -f "$FX/after_stop" ]; then cp "$FX/after_stop" "$FX/dumpsys_window_displays"; cp "$FX/after_stop" "$FX/dumpsys_window"; fi`,
  getprop: `cat "$FX/model" 2>/dev/null`,
  svc: `if [ "$2" = enable ]; then echo 1; else echo 0; fi > "$FX/settings_global_wifi_on"`,
  sleep: `:`,
}

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), 'tabfolder-m0-'))
  bin = join(root, 'bin')
  mkdirSync(bin)
  SH = findSh()
  SH_DIR = dirname(SH)
  for (const [name, body] of Object.entries(STUBS)) {
    writeFileSync(join(bin, name), `#!/bin/sh\necho "${name} $*" >> "$FX/calls"\n${body}\n`)
    chmodSync(join(bin, name), 0o755)
  }
  // Every device tool must resolve to its stand-in.
  const names = Object.keys(STUBS).filter((n) => n !== 'sleep')
  const r = spawnSync(SH, ['-c', names.map((n) => `command -v ${n}`).join('; ')], { env: shEnv(root), encoding: 'utf8' })
  const found = r.stdout.trim().split('\n')
  expect(found).toHaveLength(names.length)
  for (const [i, n] of names.entries()) expect(found[i].endsWith(`/bin/${n}`), found[i]).toBe(true)
  FAKE_ADB = join(root, 'fake-adb.mjs')
  writeFileSync(FAKE_ADB, FAKE_ADB_SOURCE)
}, SLOW)
afterAll(() => { try { rmSync(root, { recursive: true, force: true }) } catch { /* a busy handle leaves a temp folder behind */ } })

const FAKE_ADB_SOURCE = `
import { spawnSync } from 'node:child_process'
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
const args = process.argv.slice(2)
const e = process.env
appendFileSync(e.FAKE_CALLS, JSON.stringify(args) + '\\n')
if (args[2] !== 'shell') process.exit(0)
const script = args[3]
const tabfolder = script.includes('adbg-tf') || script.includes('RisuSafSelftest')
if (tabfolder && e.FAKE_STDERR) { process.stderr.write(e.FAKE_STDERR); process.exit(1) }
if (tabfolder && e.FAKE_REPLY) { process.stdout.write(readFileSync(e.FAKE_REPLY)); process.exit(0) }
const paths = JSON.parse(e.FAKE_PATHS)
// Where Git's sh puts a Windows path depends on which sh started first, so the folder's real path is asked for now, in the script's own environment.
// It is the parent's path with the folder name, so a folder that was replaced by a link does not count as the real one.
paths.real = spawnSync(e.FAKE_SH, ['-c', "cd '" + paths.dir + "/..' && pwd -P"]).stdout.toString().trim() + '/RisuSafSelftest'
// One pass, so that a substituted case path is never substituted again. The longer name comes first.
const map = new Map([['/data/local/tmp/adbg-tf-m0', paths.m0], ['/data/local/tmp/adbg-tf', paths.priv], ['/storage/emulated/0/RisuSafSelftest', paths.real], ['/sdcard/RisuSafSelftest', paths.dir], ["'/proc'", "'" + paths.proc + "'"]])
const text = script.replace(new RegExp([...map.keys()].join('|'), 'g'), (from) => map.get(from))
const file = e.FAKE_CALLS + '.sh'
// A case may put shell text in front of the script, to replace a shell builtin.
writeFileSync(file, (e.FAKE_PRELUDE || '') + text)
const r = spawnSync(e.FAKE_SH, [file], { maxBuffer: 32 * 1024 * 1024 })
process.stdout.write(r.stdout ?? '')
process.exitCode = r.status ?? 1
`

function shEnv(dev, extra) {
  const env = { FX: fwd(dev), PATH: [extra, bin, SH_DIR].filter(Boolean).join(delimiter) }
  if (process.env.SystemRoot) env.SystemRoot = process.env.SystemRoot
  // Git's sh maps /tmp to TEMP, so every run of one case uses that case's temp folder and paths compare equal.
  Object.assign(env, { TEMP: join(dirname(dev), 'tmp'), TMP: join(dirname(dev), 'tmp'), TMPDIR: join(dirname(dev), 'tmp') })
  return env
}

// ---- a case: one device file tree, one run folder, one temp folder, one workflow root ----
const line = (title, hex = '4f3a1b2') => `  mCurrentFocus=Window{${hex} u0 ${title}}\n`
const PICKER = 'com.google.android.documentsui/com.android.documentsui.picker.PickActivity'
const OWN = `${APP}/io.github.yor42.risutanium.MainActivity`
const HOME = 'com.sec.android.app.launcher/com.sec.android.app.launcher.activities.LauncherActivity'
const DECL = `<?xml version='1.0' encoding='UTF-8' standalone='yes' ?>`
const node = (attrs, tail = ' />') => `<node ${attrs}${tail}`
const wrap = (body) => `${DECL}<hierarchy rotation="0">${body}</hierarchy>`
const PLAIN_DUMP = wrap(node(`index="0" text="Holiday-photos" resource-id="com.google.android.documentsui:id/title" class="android.widget.TextView" package="com.google.android.documentsui" content-desc="" clickable="true" bounds="[0,0][100,40]"`))

// The repository's policy with the tablet pool set as the case asks, so no case depends on what the file holds today.
function policyText({ tabs9 = false } = {}) {
  const policy = JSON.parse(readFileSync(POLICY, 'utf8'))
  delete policy.devicePool.pools.tabs9
  policy.devicePool.lockOrder = policy.devicePool.lockOrder.filter((p) => p !== 'tabs9')
  if (tabs9) {
    policy.devicePool.pools.tabs9 = { members: [{ resource: `device:${TABLET}`, ports: [6400, 6409] }] }
    policy.devicePool.lockOrder.push('tabs9')
  }
  return JSON.stringify(policy)
}

function newCase({ serial = TABLET, focus = PICKER } = {}) {
  const dir = mkdtempSync(join(root, 'c'))
  const dev = join(dir, 'dev')
  const run = join(dir, 'run')
  const tmp = join(dir, 'tmp')
  const wf = join(dir, 'wf')
  for (const d of [dev, run, tmp, join(wf, '.claude'), join(dev, 'sdcard', 'RisuSafSelftest'), join(dev, 'priv-root'), join(dev, 'proc', '4242'), join(dev, 'proc', 'net'), join(dev, 'data', 'app')]) mkdirSync(d, { recursive: true })
  writeFileSync(join(wf, '.claude', 'workflow-policy.json'), policyText())
  const real = spawnSync(SH, ['-c', `cd '${fwd(join(dev, 'sdcard', 'RisuSafSelftest'))}' && pwd -P`], { encoding: 'utf8', env: shEnv(dev) }).stdout.trim()
  const paths = { dir: fwd(join(dev, 'sdcard', 'RisuSafSelftest')), real, priv: fwd(join(dev, 'priv-root', 'adbg-tf')), m0: fwd(join(dev, 'priv-root', 'adbg-tf-m0')), proc: fwd(join(dev, 'proc')) }
  const c = { dir, dev, run, tmp, wf, paths, serial, row: tf.ROWS[serial], log: join(run, 'adb-commands.log'), calls: join(dir, 'calls.jsonl'), lock: join(tmp, 'risu-b715', 'device-tabs9.lock') }
  const apk = join(dev, 'data', 'app', 'base.apk')
  writeFileSync(apk, 'synthetic apk')
  c.apkHash = sha256('synthetic apk')
  set(c, 'pm', `package:${fwd(apk)}\n`)
  set(c, 'model', `${c.row?.model ?? 'SM-X916N'}\n`)
  set(c, 'pidof', '4242\n')
  writeFileSync(join(dev, 'proc', '4242', 'cmdline'), `${APP}\0`)
  writeFileSync(join(dev, 'proc', 'net', 'unix'), `0000: 00000002 00000000 00010000 0001 01 1234 @webview_devtools_remote_4242\n`)
  set(c, 'dumpsys_power', '  mWakefulness=Awake\n')
  set(c, 'dumpsys_window_policy', '    interactiveState=INTERACTIVE_STATE_AWAKE\n    showing=false\n')
  set(c, 'dumpsys_display', '  mScreenState=ON\n  mScreenState=ON\n')
  set(c, 'dumpsys_activity_activities', `  mKeyguardShowing=false\n  topResumedActivity=ActivityRecord{1a2 u0 ${APP}/io.github.yor42.risutanium.MainActivity t12}\n  mVisibleRequested=true\n`)
  set(c, 'dumpsys_trust', ' User "x" (id=0) (current): trustState=UNTRUSTED, deviceLocked=0, isActiveUnlockRunning=0\n')
  set(c, 'dumpsys_window_visible-apps', `  Window #3 Window{aa u0 ${OWN}}:\n`)
  set(c, 'dumpsys_window_windows', `  Window #3 Window{aa u0 ${OWN}}:\n    mAttrs={ty=BASE_APPLICATION}\n    isOnScreen=true\n  Window #4 Window{bb u0 StatusBar}:\n    mAttrs={ty=STATUS_BAR}\n    isOnScreen=true\n`)
  set(c, 'stacks', 'RootTask id=12 visible=true topActivity=x\nRootTask id=3 visible=false\n')
  set(c, 'dumpsys_accessibility', '  Bound services:{Service[label=A, x], Service[label=B, y]}\n')
  set(c, 'settings_secure_touch_exploration_enabled', '0\n')
  set(c, 'settings_secure_enabled_accessibility_services', 'a.b/.C:d.e/.F\n')
  set(c, 'settings_global_wifi_on', '0\n')
  set(c, 'home', `priority=0 preferredOrder=0 match=0x108000 specificIndex=-1 isDefault=true\n${HOME}\n`)
  setFocus(c, focus)
  set(c, 'dump.xml', PLAIN_DUMP)
  return c
}
const set = (c, name, content) => writeFileSync(join(c.dev, name), content)
function setFocus(c, title, second = title) {
  set(c, 'dumpsys_window_displays', title === null ? '' : line(title))
  set(c, 'dumpsys_window', second === null ? '' : line(second))
}
const deviceCalls = (c) => existsSync(join(c.dev, 'calls')) ? readFileSync(join(c.dev, 'calls'), 'utf8').trim().split('\n') : []
const adbCalls = (c) => existsSync(c.calls) ? readFileSync(c.calls, 'utf8').trim().split('\n').map((l) => JSON.parse(l)) : []
const logText = (c) => existsSync(c.log) ? readFileSync(c.log, 'utf8') : ''
const list = (d) => existsSync(d) ? readdirSync(d).sort() : null
// Every byte of a folder tree, so a change to any file shows.
function tree(d) {
  if (!existsSync(d)) return null
  return readdirSync(d, { recursive: true }).map(String).sort().map((n) => statSync(join(d, n)).isDirectory() ? `${n}/` : `${n}=${sha256(readFileSync(join(d, n)))}`).join('|')
}

// A hold whose `prepare` ran: the lock, the marker record and the ready file, as the steps write them.
function prepared(c, { time = new Date(), marker = MARKER } = {}) {
  const content = `tabfolder-m0 #2928 ${LEASE} ${sha256(TOKEN)} ${time.toISOString()}\n`
  let holdText = `${LEASE}\n${sha256(TOKEN)}`
  if (c.row?.hold === 'pc-lock') {
    mkdirSync(dirname(c.lock), { recursive: true })
    writeFileSync(c.lock, content)
    holdText = content
  }
  const hold = sha256(holdText).slice(0, 32)
  mkdirSync(c.paths.m0, { recursive: true })
  writeFileSync(join(c.paths.m0, 'marker'), `${marker} ${'0'.repeat(64)} ${hold}\n`)
  writeFileSync(join(c.paths.m0, 'ready'), hold)
  return hold
}

// ---- running a device script ----
function runSh(c, script, { extra, stdoutFile, pipeClosed } = {}) {
  const file = join(c.dir, `s${Math.random().toString(16).slice(2)}.sh`)
  writeFileSync(file, script)
  let args = [fwd(file)]
  if (stdoutFile) args = ['-c', `sh '${fwd(file)}' > '${fwd(stdoutFile)}'`]
  const status = join(c.dir, 'status')
  if (pipeClosed) args = ['-c', `{ sh '${fwd(file)}'; echo $? > '${fwd(status)}'; } | true`]
  return new Promise((done, fail) => {
    const p = spawn(SH, args, { env: shEnv(c.dev, extra), cwd: c.dir })
    const out = []
    p.stdout.on('data', (d) => out.push(d))
    p.on('error', fail)
    p.on('close', (code) => done({ code: pipeClosed ? Number(readFileSync(status, 'utf8')) : code, out: Buffer.concat(out).toString('latin1') }))
  })
}
const replyMap = (out) => new Map(out.split('\n').map((l) => l.match(/^TF (\S+) (\S+)$/)).filter(Boolean).map((m) => [m[1], m[2]]))
async function readWords(c, screen, hold) {
  const r = await runSh(c, tf.readScript(c.row, c.paths, screen, hold))
  return { ...r, got: replyMap(r.out) }
}
// A folder of extra stand-ins that shadow the real tools for one case.
function shadow(c, name, body) {
  const d = join(c.dir, 'extra')
  mkdirSync(d, { recursive: true })
  writeFileSync(join(d, name), `#!/bin/sh\n${body}\n`)
  chmodSync(join(d, name), 0o755)
  return d
}
const realTool = (name) => spawnSync(SH, ['-c', `command -v ${name}`], { encoding: 'utf8', env: { PATH: SH_DIR } }).stdout.trim()
// Puts a case's extra stand-ins in front of the other tools inside the fake adb's sh.
const inFront = (extra) => ({ PATH: [extra, bin, SH_DIR].join(delimiter) })
// A `grep` that answers as the device's does: for a file whose first 256 bytes are not text, one notice per match instead of the matches,
// unless `-a` is given. Counting, quiet and piped calls are not affected.
const binaryNoticeGrep = (c) => shadow(c, 'grep', `plain=1; f=''
for a; do case $a in -*) case $a in *a*|*c*|*q*) plain=0 ;; esac ;; *) f=$a ;; esac; done
if [ $plain = 1 ] && [ -f "$f" ]; then
  n=$(head -c 256 "$f" | wc -c); m=$(head -c 256 "$f" | tr -d '\\000' | wc -c)
  if [ $n -ne $m ] || ! head -c 256 "$f" | iconv -f UTF-8 -t UTF-8 >/dev/null 2>&1; then
    out=$(${realTool('grep')} "$@"); rc=$?
    [ -n "$out" ] && printf '%s\\n' "$out" | sed "s|.*|Binary file $f matches|"
    exit $rc
  fi
fi
exec ${realTool('grep')} "$@"`)

// ---- running the guard ----
function guardEnv(c, extra = {}) {
  const env = {}
  const drop = /^(path|temp|tmp|tmpdir)$|^(ADBG|FAKE|ANDROID|ADB)/i
  for (const [k, v] of Object.entries(process.env)) if (!drop.test(k)) env[k] = v
  env.PATH = (process.env.PATH ?? process.env.Path ?? '').split(delimiter).filter((d) => d && !existsSync(join(d, 'adb')) && !existsSync(join(d, 'adb.exe'))).join(delimiter)
  if (!FAKE_ADB || !existsSync(FAKE_ADB)) throw new Error('the fake adb is missing: refusing to run the guard')
  Object.assign(env, { TEMP: c.tmp, TMP: c.tmp, TMPDIR: c.tmp, ADBG_FAKE_ADB_SCRIPT: FAKE_ADB, ADBG_WORKFLOW_ROOT: c.wf, ADBG_WIFI_READBACK_S: '2', FAKE_CALLS: c.calls, FAKE_SH: SH, FAKE_PATHS: JSON.stringify(c.paths), FX: fwd(c.dev) })
  // The fake adb hands its own environment on to sh.
  env.PATH = [bin, SH_DIR, env.PATH].join(delimiter)
  return { ...env, ...extra }
}
function runGuard(c, args, extra, guard = GUARD) {
  return new Promise((done, fail) => {
    const p = spawn(process.execPath, [guard, ...args], { env: guardEnv(c, extra), cwd: c.dir })
    const out = [], err = []
    p.stdout.on('data', (d) => out.push(d))
    p.stderr.on('data', (d) => err.push(d))
    p.on('error', fail)
    p.on('close', (code) => done({ code, out: Buffer.concat(out).toString(), err: Buffer.concat(err).toString() }))
  })
}
const stepArgs = (c, name, more = []) => ['tabfolder', 'measure', name, '--serial', c.serial, '--log', c.log, '--lease', LEASE, '--token', TOKEN, ...more]
const step = (c, name, more, extra) => runGuard(c, stepArgs(c, name, more), extra)
const read = (c, screen, extra) => step(c, 'read', ['--screen', screen], extra)
const prepare = (c, extra) => step(c, 'prepare', ['--expect-sha256', c.apkHash], extra)
const tfCalls = (c) => adbCalls(c).filter((a) => a[3].includes('adbg-tf') || a[3].includes('RisuSafSelftest'))
const saved = (c, screen) => join(c.run, `m0-${screen}.xml`)

// Everything that reached the PC from a case.
const pcText = (c, ...results) => results.map((r) => r.out + r.err).join('') + logText(c) + (list(c.run) ?? []).map((n) => readFileSync(join(c.run, n), 'utf8')).join('')

// ---- a lease root built by the real controller ----
function leaseRoot(c, { tabs9 = false } = {}) {
  const file = join(c.dir, 'policy.json')
  writeFileSync(file, policyText({ tabs9 }))
  rmSync(c.wf, { recursive: true, force: true })
  const r = spawnSync(process.execPath, [STATE_TOOL, CONTROLLER, 'init', c.wf, REPO, file], { encoding: 'utf8', env: { ...process.env, TEMP: tmpdir() } })
  expect(r.status, r.stderr).toBe(0)
}
function acquire(c, pool, request = LEASE, token = TOKEN) {
  const r = spawnSync(process.execPath, [CONTROLLER, 'lease-acquire', '--root', c.wf, '--pool', pool, '--request', request, '--token', token, '--holder', request, '--priority', 'normal', '--ticket', '2928'], { encoding: 'utf8' })
  expect(r.status, r.stderr).toBe(0)
  const grant = JSON.parse(r.stdout)
  expect(grant.status).toBe('granted')
  return grant
}
const stateTool = (c, ...args) => {
  const r = spawnSync(process.execPath, [STATE_TOOL, CONTROLLER, ...args], { encoding: 'utf8' })
  expect(r.status, r.stderr).toBe(0)
}

// A complete reply of a dump screen, for cases that give the host a reply the device script would never write.
function goodReply(dumpLines, over = {}) {
  const words = { hold: 'ok', model: 'ok', self: 'ok', wake1: 'on', wake2: 'on', wake3: 'on', lock1: 'open', lock2: 'open', lock3: 'open', homeres: 'ok', focus1: 'picker', focus2: 'picker', focus3: 'app', pick1: 'gdocs', pick2: 'gdocs', wins1: '1', wins2: '1', wins3: '1', wins4: '1', reader: 'off', a11ys0: '0', a11yd0: '0', procs: '1', socks: '1', gate: 'open', dump: 'ok', ...over }
  return `${Object.entries(words).map(([k, v]) => `TF ${k} ${v}\n`).join('')}${dumpLines.map((l) => `${l}\n`).join('')}TF dumplines ${dumpLines.length}\nTF end\n`
}
const GOOD_LINES = [DECL, '<hierarchy rotation="0">', '<node text="T" package="android" />', '</hierarchy>']
function replyFile(c, text) {
  const file = join(c.dir, 'reply.txt')
  writeFileSync(file, text)
  return { FAKE_REPLY: file }
}

describe.concurrent('serials, grammar and the table', () => {
  test('A-G1 serials and options are refused before any adb call', async () => {
    const c = newCase()
    const base = (serial) => ['tabfolder', 'measure', 'begin', '--serial', serial, '--log', c.log, '--lease', LEASE, '--token', TOKEN]
    for (const serial of ['R54WA00L3W', 'R54WA00L3WHX', 'r54wa00l3wh', '29f3cde9193f7ec', `${NOTE9}0`, 'adb-R54WA00L3WH-x._adb-tls-connect._tcp', '192.168.0.5:5555', '__proto__', 'constructor']) {
      expect((await runGuard(c, base(serial))).code, serial).toBe(95)
    }
    expect((await runGuard(c, base('emulator-5580'))).code).toBe(97)
    const bad = [
      [...base(TABLET), '--lease', 'r2'], [...base(TABLET), '--screen', 'home'], [...base(TABLET), '--extra', 'x'], [...base(TABLET), '--screen'],
      [...base(TABLET), '--', 'shell', 'getprop'], [...base(TABLET), '--expect-sha256', 'a'.repeat(64)],
      base(TABLET).slice(0, -2), [...base(TABLET).slice(0, -1)], ['tabfolder', 'begin', ...base(TABLET).slice(3)],
      ['tabfolder', 'measure', 'shot', ...base(TABLET).slice(3)], ['tabfolder', 'measure', 'prepare', ...base(TABLET).slice(3)],
      ['tabfolder', 'measure', 'read', ...base(TABLET).slice(3)], ['tabfolder', 'measure', 'read', ...base(TABLET).slice(3), '--screen', 'settings'],
      ['tabfolder', 'measure', 'prepare', ...base(TABLET).slice(3), '--expect-sha256', 'ff'],
    ]
    for (const args of bad) expect((await runGuard(c, args)).code, args.join(' ')).toBe(2)
    expect(adbCalls(c)).toEqual([])
    expect(existsSync(c.lock)).toBe(false)
  }, SLOW)

  test('A-G2 the table is frozen and nothing outside it changes a script', async () => {
    expect(tf.ROWS).toEqual({ [TABLET]: { model: 'SM-X916N', hold: 'pc-lock' }, [NOTE9]: { model: 'SM-N960N', hold: 'note9' }, '2ac80128013f7ece': { model: 'SM-N960N', hold: 'note9' } })
    for (const o of [tf.ROWS, ...Object.values(tf.ROWS), tf.PATHS]) expect(Object.isFrozen(o)).toBe(true)
    expect(tf.PATHS).toEqual({ dir: '/sdcard/RisuSafSelftest', real: '/storage/emulated/0/RisuSafSelftest', priv: '/data/local/tmp/adbg-tf', m0: '/data/local/tmp/adbg-tf-m0', proc: '/proc' })
    expect([tf.APP, tf.ACT, tf.FOLDER]).toEqual([APP, 'io.github.yor42.risutanium.MainActivity', 'RisuSafSelftest'])
    const c = newCase()
    prepared(c)
    const scope = join(c.run, 'scope.json')
    writeFileSync(scope, JSON.stringify({ serial: TABLET, approvedBy: 'maintainer', date: '2026-12-25', allow: ['tap', 'install'] }))
    const reply = replyFile(c, goodReply(GOOD_LINES))
    expect((await read(c, 'tree', reply)).code).toBe(0)
    rmSync(saved(c, 'tree'))
    const r = await runGuard(c, stepArgs(c, 'read', ['--screen', 'tree']), { ...reply, TABFOLDER_APP: 'io.github.yor42.risutanium', TABFOLDER_DIR: '/sdcard/Download' })
    expect(r.code).toBe(0)
    const scripts = tfCalls(c).map((a) => a[3])
    expect(scripts[1]).toBe(scripts[0])
    expect((await runGuard(c, stepArgs(c, 'read', ['--screen', 'tree', '--scope-file', scope]), reply)).code).toBe(2)
  }, SLOW)

  test('A-G2 a wrong model exits 4 and writes nothing', async () => {
    const c = newCase()
    set(c, 'model', 'SM-X910N\n')
    expect((await step(c, 'begin')).code).toBe(0)
    expect((await prepare(c)).code).toBe(4)
    expect(existsSync(c.paths.m0)).toBe(false)
    expect(list(c.paths.dir)).toEqual([])
    prepared(c)
    expect((await read(c, 'home')).code).toBe(4)
    expect(deviceCalls(c).filter((l) => l.startsWith('dumpsys'))).toEqual([])
  }, SLOW)

  test('A-G4 a Note 9 removes the measuring app and nothing more of it', async () => {
    const c = newCase({ serial: NOTE9 })
    leaseRoot(c)
    const call = (...args) => runGuard(c, ['--serial', NOTE9, '--log', c.log, '--', ...args])
    for (const args of [['uninstall', 'io.github.yor42.tbdriver'], ['uninstall', 'com.example.app'], ['uninstall', `${APP}.x`], ['uninstall', APP.toUpperCase()], ['uninstall', '-k', APP],
      ['shell', `pm clear ${APP}`], ['shell', `pm uninstall ${APP}`], ['shell', `cmd package clear ${APP}`], ['shell', `cmd package uninstall ${APP}`]]) {
      const r = await call(...args)
      expect(r.code, `${args.join(' ')} ${r.err}`).toBe(89)
    }
    expect(adbCalls(c)).toEqual([])
    const r = await call('uninstall', APP)
    expect(r.code, r.out + r.err).toBe(0)
    expect(adbCalls(c)).toEqual([['-s', NOTE9, 'uninstall', APP]])
  }, SLOW)

  test('A-G5 only the tabfolder verb depends on tabfolder.mjs', async () => {
    const c = newCase()
    const tree2 = join(c.dir, 'tree', 'Agents', 'Tools', 'device-guard')
    mkdirSync(tree2, { recursive: true })
    cpSync(GUARD, join(tree2, 'adbg.mjs'))
    const lone = join(tree2, 'adbg.mjs')
    const r = await runGuard(c, ['offset', '--serial', 'emulator-5580', '--log', c.log, '--state', join(c.run, 'state.json'), '--x', '1', '--y', '2'], {}, lone)
    expect([r.code, r.out.trim()]).toEqual([0, 'offset x=1 y=2'])
    expect((await runGuard(c, stepArgs(c, 'begin'), {}, lone)).code).not.toBe(0)
    expect(existsSync(c.lock)).toBe(false)
    expect(adbCalls(c)).toEqual([])
  }, SLOW)
})

describe.concurrent('the hold', () => {
  test('A-L1 the lock is exclusive, its owner alone uses it, and begin calls no device', async () => {
    const c = newCase()
    const first = await step(c, 'begin')
    expect(first.code, first.err).toBe(0)
    const held = readFileSync(c.lock, 'utf8')
    expect(held).toMatch(new RegExp(`^tabfolder-m0 #2928 ${LEASE} ${sha256(TOKEN)} \\d{4}-\\d\\d-\\d\\dT[\\d:.]+Z\\n$`))
    expect(adbCalls(c)).toEqual([])
    expect((await step(c, 'begin')).code).toBe(87)
    expect(readFileSync(c.lock, 'utf8')).toBe(held)
    for (const [lease, token] of [['r2', TOKEN], [LEASE, `${TOKEN}x`]]) {
      for (const name of ['read', 'finish', 'stop-app']) {
        const args = ['tabfolder', 'measure', name, '--serial', TABLET, '--log', c.log, '--lease', lease, '--token', token, ...(name === 'read' ? ['--screen', 'home'] : [])]
        expect((await runGuard(c, args)).code, name).toBe(87)
      }
    }
    expect(readFileSync(c.lock, 'utf8')).toBe(held)
    expect(adbCalls(c)).toEqual([])
    const folder = newCase()
    mkdirSync(join(folder.lock, 'kept'), { recursive: true })
    expect((await step(folder, 'begin')).code).toBe(87)
    expect((await step(folder, 'finish')).code).toBe(87)
    expect(list(folder.lock)).toEqual(['kept'])
    const foreign = newCase()
    mkdirSync(dirname(foreign.lock), { recursive: true })
    writeFileSync(foreign.lock, 'another session holds the tablet\n')
    expect((await step(foreign, 'begin')).code).toBe(87)
    expect((await step(foreign, 'finish')).code).toBe(87)
    expect(readFileSync(foreign.lock, 'utf8')).toBe('another session holds the tablet\n')
    expect(adbCalls(foreign)).toEqual([])
  }, SLOW)

  test('A-L1 a hold older than 60 minutes only finishes', async () => {
    const c = newCase()
    prepared(c, { time: new Date(Date.now() - 61 * 60000) })
    expect((await read(c, 'home')).code).toBe(87)
    expect((await prepare(c)).code).toBe(87)
    expect((await step(c, 'stop-app')).code).toBe(87)
    expect(adbCalls(c)).toEqual([])
    expect(existsSync(c.lock)).toBe(true)
    const done = await step(c, 'finish')
    expect(done.code, done.out + done.err).toBe(0)
    expect(existsSync(c.lock)).toBe(false)
    const young = newCase({ focus: OWN })
    prepared(young, { time: new Date(Date.now() - 58 * 60000) })
    expect((await read(young, 'app')).code).toBe(0)
  }, SLOW)

  test('A-L1 finish with the tablet gone releases the lock and exits 85', async () => {
    const c = newCase()
    prepared(c)
    const r = await step(c, 'finish', [], { FAKE_STDERR: 'error: device not found' })
    expect(r.code).toBe(85)
    expect(existsSync(c.lock)).toBe(false)
  }, SLOW)

  test('A-L2 a Note 9 needs its own live note9 lease', async () => {
    const c = newCase({ serial: NOTE9 })
    leaseRoot(c)
    expect((await step(c, 'begin')).code).toBe(87)
    const grant = acquire(c, 'note9')
    expect(grant.serial).toBe(NOTE9)
    const ok = await step(c, 'begin')
    expect(ok.code, ok.err).toBe(0)
    expect((await runGuard(c, ['tabfolder', 'measure', 'begin', '--serial', NOTE9, '--log', c.log, '--lease', LEASE, '--token', `${TOKEN}x`])).code).toBe(87)
    expect((await runGuard(c, ['tabfolder', 'measure', 'begin', '--serial', '2ac80128013f7ece', '--log', c.log, '--lease', LEASE, '--token', TOKEN])).code).toBe(87)
    expect(adbCalls(c)).toEqual([])
    expect(existsSync(c.lock)).toBe(false)
  }, SLOW)

  test('A-L2 once the policy has pool tabs9 the tablet needs that lease too', async () => {
    const c = newCase()
    leaseRoot(c, { tabs9: true })
    expect((await step(c, 'begin')).code).toBe(87)
    expect(existsSync(c.lock)).toBe(false)
    acquire(c, 'tabs9')
    const ok = await step(c, 'begin')
    expect(ok.code, ok.err).toBe(0)
    stateTool(c, 'age-lease', c.wf, LEASE, String(3600000))
    expect((await read(c, 'home')).code).toBe(87)
    expect((await step(c, 'finish')).code).toBe(85)
    expect(existsSync(c.lock)).toBe(false)
    expect(adbCalls(c)).toEqual([])
  }, SLOW)

  // The repository holds pool tabs9, so each tablet verb also runs once under it with a live lease.
  test('A-L3 with the pool and a live lease, begin, prepare, read, stop-app and finish run on the tablet', async () => {
    const c = newCase({ focus: OWN })
    leaseRoot(c, { tabs9: true })
    expect((await step(c, 'begin')).code).toBe(87)
    expect(existsSync(c.lock)).toBe(false)
    acquire(c, 'tabs9')
    for (const [name, run] of [['begin', () => step(c, 'begin')], ['prepare', () => prepare(c)], ['read', () => read(c, 'app')], ['stop-app', () => step(c, 'stop-app')], ['finish', () => step(c, 'finish')]]) {
      const r = await run()
      expect(r.code, `${name}: ${r.out}${r.err}`).toBe(0)
    }
    expect(existsSync(c.lock)).toBe(false)
  }, SLOW)

  test('A-W1 the Wi-Fi window record is judged before the first tabfolder call on a Note 9', async () => {
    const broken = newCase({ serial: NOTE9 })
    leaseRoot(broken)
    acquire(broken, 'note9')
    stateTool(broken, 'corrupt', broken.wf)
    expect((await prepare(broken)).code).toBe(88)
    expect(adbCalls(broken)).toEqual([])
    const ended = newCase({ serial: NOTE9 })
    leaseRoot(ended)
    acquire(ended, 'note9')
    const open = await runGuard(ended, ['wifi-window', 'open', '--serial', NOTE9, '--log', ended.log, '--lease', LEASE, '--token', TOKEN, '--minutes', '30'])
    expect(open.code, open.err).toBe(0)
    stateTool(ended, 'age-window', ended.wf, NOTE9, String(31 * 60000))
    rmSync(ended.calls)
    const r = await prepare(ended)
    expect(r.code, r.out + r.err).toBe(0)
    const sent = adbCalls(ended).map((a) => a[3])
    const firstTf = sent.findIndex((s) => s.includes('adbg-tf'))
    expect(sent.slice(0, firstTf)).toContain('svc wifi disable')
    const tablet = newCase()
    writeFileSync(join(tablet.wf, '.claude', 'workflow-policy.json'), policyText())
    mkdirSync(join(tablet.wf, 'Agents'))
    writeFileSync(join(tablet.wf, 'Agents', 'Workflow-State.json'), '{')
    expect((await step(tablet, 'begin')).code).toBe(0)
    expect((await prepare(tablet)).code).toBe(0)
    expect(adbCalls(tablet).filter((a) => !a[3].includes('adbg-tf'))).toEqual([])
  }, SLOW)
})

describe.concurrent('prepare, marker and finish', () => {
  test('A-F1 the marker is written, recorded, counted and removed, and PRIV is never touched', async () => {
    const c = newCase()
    mkdirSync(c.paths.priv, { recursive: true })
    writeFileSync(join(c.paths.priv, 'owned'), 'abc hash lease\n')
    const privBefore = tree(c.paths.priv)
    writeFileSync(join(c.paths.dir, '.hidden'), 'h')
    writeFileSync(join(c.paths.dir, '..two'), 'h')
    mkdirSync(join(c.paths.dir, 'a'))
    expect((await step(c, 'begin')).code).toBe(0)
    const p = await prepare(c)
    expect(p.code, p.out + p.err).toBe(0)
    expect(p.out).toContain(' left=3 ')
    const names = list(c.paths.dir).filter((n) => n.endsWith('-m0.txt'))
    expect(names).toHaveLength(1)
    expect(names[0]).toMatch(/^[0-9a-f]{16}-m0\.txt$/)
    const record = readFileSync(join(c.paths.m0, 'marker'), 'utf8')
    expect(record.split(' ').slice(0, 2)).toEqual([names[0], sha256(readFileSync(join(c.paths.dir, names[0])))])
    for (let i = 1; i <= tf.TOOL_COUNT; i++) expect(p.out, `tool${i}`).toContain(` tool${i}=ok`)
    const done = await step(c, 'finish')
    expect(done.code, done.out + done.err).toBe(0)
    expect(done.out).toContain('marker=removed left=3 priv=removed')
    expect(list(c.paths.dir)).toEqual(['..two', '.hidden', 'a'])
    expect(existsSync(c.paths.m0)).toBe(false)
    expect(existsSync(c.lock)).toBe(false)
    expect(tree(c.paths.priv)).toBe(privBefore)
    expect(pcText(c, p, done)).not.toContain(names[0])
  }, SLOW)

  test('A-T1 every tool check passes with a grep that answers a binary file with a notice', async () => {
    const c = newCase()
    const extra = binaryNoticeGrep(c)
    const file = join(c.dir, 'binary')
    writeFileSync(file, Buffer.from([0x61, 0xff, 0xfe, 0x62, 0x0a]))
    // The stand-in itself: a notice without `-a`, the match with it.
    expect((await runSh(c, `grep -o a '${fwd(file)}'\n`, { extra })).out).toBe(`Binary file ${fwd(file)} matches\n`)
    expect((await runSh(c, `grep -a -o a '${fwd(file)}'\n`, { extra })).out).toBe('a\n')
    expect((await step(c, 'begin')).code).toBe(0)
    const p = await prepare(c, inFront(extra))
    expect(p.code, p.out + p.err).toBe(0)
    expect(p.out).toContain(' tool7=ok ')
  }, SLOW)

  // One stand-in per tool check, matching the call of that check and passing every other call on. `umask` is a builtin, so a function replaces it.
  const standIn = (tool, pattern, action) => ({ tool, body: () => `case "$*" in ${pattern}) ${action} ;; esac\nexec ${realTool(tool)} "$@"` })
  const BROKEN_TOOL = {
    1: standIn('grep', `'-o x '*`, 'echo x; exit 0'),
    2: standIn('grep', '*.none', 'exit 1'),
    3: standIn('grep', `'-o resource-id='*`, 'exit 1'),
    4: standIn('sed', '*bounds*', 'echo no; exit 0'),
    5: standIn('sed', `'s/^text='*`, 'echo no; exit 0'),
    6: standIn('grep', `'-o text='*`, 'exit 1'),
    7: standIn('grep', `'-a -o "'*|'-o "'*`, 'exit 1'),
    8: standIn('awk', `*'BEGIN{RS="<"}'*`, 'echo 0; exit 0'),
    9: standIn('sh', `*'echo a'*`, 'exit 0'),
    10: standIn('sh', `*'echo b'*`, 'exit 0'),
    11: { prelude: 'umask() { if [ $# -eq 0 ]; then echo 0022; else command umask "$@"; fi; }\n' },
    12: standIn('timeout', '*', 'exit 0'),
    13: standIn('stat', '*', 'echo 4; exit 0'),
    14: { tool: 'base64', body: () => `in=$(cat)\ncase $in in YWJj) echo x ;; *) printf '%s\\n' "$in" | ${realTool('base64')} "$@" ;; esac` },
  }
  test('A-T2 every tool check has its own stand-in', () => {
    expect(Object.keys(BROKEN_TOOL)).toEqual(Array.from({ length: tf.TOOL_COUNT }, (_, i) => `${i + 1}`))
  })
  test.each(Object.keys(BROKEN_TOOL))('A-T2 a failing tool check %s ends prepare with 4, no marker and no ready, and read with 87', async (i) => {
    const c = newCase()
    const broken = BROKEN_TOOL[i]
    const env = broken.prelude ? { FAKE_PRELUDE: broken.prelude } : inFront(shadow(c, broken.tool, broken.body()))
    expect((await step(c, 'begin')).code).toBe(0)
    const p = await prepare(c, env)
    expect(p.code, p.out + p.err).toBe(4)
    expect([...p.out.matchAll(/ (tool\d+)=bad/g)].map((m) => m[1])).toEqual([`tool${i}`])
    expect([...p.out.matchAll(/ tool\d+=ok/g)]).toHaveLength(tf.TOOL_COUNT - 1)
    expect(list(c.paths.dir)).toEqual([])
    expect(existsSync(join(c.paths.m0, 'ready'))).toBe(false)
    expect(existsSync(join(c.paths.m0, 'marker'))).toBe(false)
    expect((await read(c, 'home')).code).toBe(87)
  }, SLOW)

  test('A-F2 finish keeps its record when the marker could not be removed', async () => {
    const c = newCase()
    await step(c, 'begin')
    expect((await prepare(c)).code).toBe(0)
    const [name] = list(c.paths.dir)
    const extra = shadow(c, 'rm', `case "$*" in *-m0.txt) exit 0 ;; esac\nexec ${realTool('rm')} "$@"`)
    const done = await step(c, 'finish', [], inFront(extra))
    expect(done.code, done.out + done.err).toBe(85)
    expect(done.out).toContain('marker=failed left=1 priv=kept')
    expect(list(c.paths.dir)).toEqual([name])
    expect(readFileSync(join(c.paths.m0, 'marker'), 'utf8').split(' ')[0]).toBe(name)
    // The kept record lets the next prepare remove that marker.
    await step(c, 'begin')
    const again = await prepare(c)
    expect(again.out).toContain('old=removed')
    expect(list(c.paths.dir)).toHaveLength(1)
    expect(list(c.paths.dir)).not.toContain(name)
  }, SLOW)

  test('A-F1 a changed marker stays and is reported', async () => {
    const c = newCase()
    await step(c, 'begin')
    expect((await prepare(c)).code).toBe(0)
    const [name] = list(c.paths.dir)
    writeFileSync(join(c.paths.dir, name), 'edited by someone')
    const done = await step(c, 'finish')
    expect(done.code).toBe(85)
    expect(done.out).toContain('marker=changed left=1')
    expect(list(c.paths.dir)).toEqual([name])
  }, SLOW)

  test('A-F1 the next prepare clears the marker of an interrupted run only when its hash is equal', async () => {
    for (const changed of [false, true]) {
      const c = newCase()
      await step(c, 'begin')
      expect((await prepare(c)).code).toBe(0)
      const [old] = list(c.paths.dir)
      if (changed) writeFileSync(join(c.paths.dir, old), 'edited')
      const again = await prepare(c)
      expect(again.code, again.out).toBe(0)
      expect(again.out).toContain(changed ? 'old=changed' : 'old=removed')
      expect(list(c.paths.dir).includes(old)).toBe(changed)
      expect(list(c.paths.dir)).toHaveLength(changed ? 2 : 1)
    }
  }, SLOW)

  test('A-F1 a folder that is missing, a file or a link ends prepare with nothing written', async () => {
    for (const kind of ['missing', 'file', 'link']) {
      const c = newCase()
      rmSync(c.paths.dir, { recursive: true })
      const elsewhere = join(c.dir, 'elsewhere')
      mkdirSync(elsewhere)
      if (kind === 'file') writeFileSync(c.paths.dir, 'x')
      if (kind === 'link') symlinkSync(elsewhere, c.paths.dir, 'junction')
      await step(c, 'begin')
      const r = await prepare(c)
      expect([kind, r.code], r.out).toEqual([kind, 4])
      expect(r.out).toContain(`folder=${kind}`)
      expect(list(elsewhere)).toEqual([])
      if (kind === 'file') expect(readFileSync(c.paths.dir, 'utf8')).toBe('x')
      if (kind === 'missing') expect(existsSync(c.paths.dir)).toBe(false)
    }
  }, SLOW)

  test('A-P1 a debt stops prepare, read needs a prepare of this hold, and PRIV stays as it is', async () => {
    const c = newCase()
    mkdirSync(c.paths.priv, { recursive: true })
    writeFileSync(join(c.paths.priv, 'debt'), 'r0 now\n')
    writeFileSync(join(c.paths.priv, 'owned'), 'abc\n')
    const before = tree(c.paths.priv)
    await step(c, 'begin')
    const p = await prepare(c)
    expect(p.code).toBe(87)
    expect(existsSync(c.paths.m0)).toBe(false)
    expect(list(c.paths.dir)).toEqual([])
    expect((await read(c, 'home')).code).toBe(87)
    expect((await step(c, 'stop-app')).code).toBe(87)
    expect(deviceCalls(c).filter((l) => l.startsWith('dumpsys') || l.startsWith('am '))).toEqual([])
    expect((await step(c, 'finish')).code).toBe(0)
    expect(tree(c.paths.priv)).toBe(before)
    const other = newCase()
    prepared(other)
    writeFileSync(join(other.paths.m0, 'ready'), 'f'.repeat(32))
    expect((await read(other, 'home')).code).toBe(87)
    expect((await read(other, 'tree')).code).toBe(87)
    expect(deviceCalls(other).filter((l) => l.startsWith('dumpsys') || l.startsWith('uiautomator'))).toEqual([])
  }, SLOW)

  test('A-P2 another, split or absent build stops before any write or screen read', async () => {
    for (const [name, pm] of [['differs', null], ['split', 'package:/x/base.apk\npackage:/x/split_a.apk\n'], ['absent', '']]) {
      const c = newCase()
      if (pm !== null) set(c, 'pm', pm)
      await step(c, 'begin')
      const r = await step(c, 'prepare', ['--expect-sha256', pm === null ? 'a'.repeat(64) : c.apkHash])
      expect([name, r.code], r.out).toEqual([name, 4])
      expect(tfCalls(c)).toHaveLength(1)
      expect(existsSync(c.paths.m0)).toBe(false)
      expect(list(c.paths.dir)).toEqual([])
      expect(deviceCalls(c).filter((l) => /^(dumpsys|uiautomator|settings|cmd)/.test(l))).toEqual([])
    }
  }, SLOW)
})

describe.concurrent('readings', () => {
  const words = async (c, keys) => {
    const hold = prepared(c)
    const r = await readWords(c, 'home', hold)
    expect(r.code, r.out).toBe(0)
    return Object.fromEntries(keys.map((k) => [k, r.got.get(k)]))
  }
  const WAKE = ['wake1', 'wake2', 'wake3']
  const LOCK = ['lock1', 'lock2', 'lock3']

  // The Note 9 wording; the values below that no Note 9 has shown are guesses at Android 16 wording.
  test.each([
    ['Awake', 'INTERACTIVE_STATE_AWAKE', 'ON', 'on', 'false', '0', 'open', '0', 'off'],
    ['Asleep', 'INTERACTIVE_STATE_SLEEP', 'OFF', 'off', 'true', '1', 'locked', '1', 'on'],
    ['Dozing', 'INTERACTIVE_STATE_WAKING', 'DOZE', 'off', 'true', '1', 'locked', 'null', 'off'],
    ['Dreaming', 'INTERACTIVE_STATE_GOING_TO_SLEEP', 'DOZE_SUSPEND', 'off', 'false', '0', 'open', '2', 'odd'],
    ['Napping', 'INTERACTIVE_STATE_X', 'ON_SUSPEND', null, 'maybe', '7', 'odd', 'yes', 'odd'],
  ])('A-R1 mapping of %s %s %s', async (a, b, d, wake, showing, locked, lock, touch, reader) => {
    const c = newCase()
    set(c, 'dumpsys_power', `  mWakefulness=${a}\n`)
    set(c, 'dumpsys_window_policy', `    interactiveState=${b}\n    showing=${showing}\n`)
    set(c, 'dumpsys_display', `  mScreenState=${d}\n`)
    set(c, 'dumpsys_activity_activities', `  mKeyguardShowing=${showing}\n`)
    set(c, 'dumpsys_trust', ` (current): deviceLocked=${locked}\n`)
    set(c, 'settings_secure_touch_exploration_enabled', `${touch}\n`)
    const got = await words(c, [...WAKE, ...LOCK, 'reader'])
    const w3 = d === 'ON_SUSPEND' ? 'off' : wake ?? 'odd'
    // The trust reading takes only 0 or 1, so another value is no line at all.
    expect(got).toEqual({ wake1: wake ?? 'odd', wake2: wake ?? 'odd', wake3: w3, lock1: lock, lock2: lock, lock3: ['0', '1'].includes(locked) ? lock : 'none', reader })
  }, SLOW)

  test('A-R1 missing and doubled readings are none and many', async () => {
    const c = newCase()
    for (const f of ['dumpsys_power', 'dumpsys_window_policy', 'dumpsys_display', 'dumpsys_activity_activities', 'dumpsys_trust']) set(c, f, '')
    setFocus(c, null)
    const none = await words(c, [...WAKE, ...LOCK, 'focus1', 'focus2', 'focus3', 'pick1', 'pick2'])
    expect(none).toEqual({ wake1: 'none', wake2: 'none', wake3: 'none', lock1: 'none', lock2: 'none', lock3: 'none', focus1: 'none', focus2: 'none', focus3: 'none', pick1: 'none', pick2: 'none' })
    const d = newCase()
    set(d, 'dumpsys_power', '  mWakefulness=Awake\n  mWakefulness=Awake\n')
    set(d, 'dumpsys_window_policy', ' interactiveState=INTERACTIVE_STATE_AWAKE\n interactiveState=INTERACTIVE_STATE_AWAKE\n showing=false\n showing=true\n')
    set(d, 'dumpsys_display', '  mScreenState=ON\n  mScreenState=OFF\n')
    set(d, 'dumpsys_activity_activities', ` mKeyguardShowing=false mKeyguardShowing=false\n topResumedActivity=ActivityRecord{1 u0 ${PICKER} t1}\n topResumedActivity=ActivityRecord{2 u0 ${PICKER} t2}\n`)
    set(d, 'dumpsys_trust', ' (current): deviceLocked=0\n (current): deviceLocked=0\n')
    set(d, 'dumpsys_window_displays', line(PICKER) + line(PICKER))
    set(d, 'dumpsys_window', line(PICKER) + line(OWN))
    const many = await words(d, [...WAKE, ...LOCK, 'focus1', 'focus2', 'focus3', 'pick1', 'pick2'])
    expect(many).toEqual({ wake1: 'many', wake2: 'many', wake3: 'many', lock1: 'many', lock2: 'many', lock3: 'many', focus1: 'many', focus2: 'many', focus3: 'many', pick1: 'none', pick2: 'none' })
  }, SLOW)

  test.each([
    [PICKER, 'picker', 'gdocs'],
    ['com.android.documentsui/.picker.PickActivity', 'picker', 'adocs'],
    ['com.sec.android.app.myfiles/.ui.PickerActivity', 'picker', 'myfiles'],
    ['android/com.android.internal.app.ChooserActivity', 'picker', 'chooser'],
    ['com.android.intentresolver/.ChooserActivity', 'picker', 'chooser'],
    [OWN, 'app', 'none'],
    [HOME, 'home', 'none'],
    ['com.example.android/com.example.Main', 'other', 'none'],
    ['x.com.google.android.documentsui/x', 'other', 'none'],
    [`${APP}x/x.Main`, 'other', 'none'],
    ['NotificationShade', 'other', 'none'],
    ['PopupWindow:af3 com.google.android.documentsui/x', 'other', 'none'],
  ])('A-R1 focus %s reads %s', async (title, focus, picker) => {
    const c = newCase({ focus: title })
    expect(await words(c, ['focus1', 'focus2', 'pick1', 'pick2'])).toEqual({ focus1: focus, focus2: focus, pick1: picker, pick2: picker })
  }, SLOW)

  test('A-R1 another user and an unparsable line', async () => {
    const c = newCase()
    set(c, 'dumpsys_window_displays', `  mCurrentFocus=Window{4f3 u10 ${OWN}}\n`)
    set(c, 'dumpsys_window', '  mCurrentFocus=null\n')
    set(c, 'dumpsys_activity_activities', `  topResumedActivity=ActivityRecord{1 u10 ${APP}/x t1}\n`)
    expect(await words(c, ['focus1', 'focus2', 'focus3'])).toEqual({ focus1: 'other', focus2: 'odd', focus3: 'other' })
  }, SLOW)

  test('A-R3 window counts count matches, not lines', async () => {
    const c = newCase()
    set(c, 'dumpsys_window_visible-apps', '  Window #1 a  Window #2 b\n')
    set(c, 'dumpsys_activity_activities', ' mVisibleRequested=true mVisibleRequested=true\n')
    set(c, 'stacks', 'visible=true visible=true visible=true\n')
    set(c, 'dumpsys_window_windows', '  Window #1 a:\n   ty=BASE_APPLICATION\n   isOnScreen=true\n  Window #2 b:\n   ty=BASE_APPLICATION\n   isOnScreen=false\n  Window #3 c:\n   ty=BASE_APPLICATION\n   isOnScreen=true\n')
    expect(await words(c, ['wins1', 'wins2', 'wins3', 'wins4', 'a11ys0', 'a11yd0', 'procs', 'socks'])).toEqual({ wins1: '2', wins2: '2', wins3: '2', wins4: '3', a11ys0: '2', a11yd0: '2', procs: '1', socks: '1' })
    // The home screen reports the window counts too.
    setFocus(c, HOME)
    const home = await read(c, 'home')
    expect(home.code, home.out + home.err).toBe(0)
    expect(home.out).toContain(' wins1=2 wins2=2 wins3=2 wins4=3 ')
    const one = newCase()
    set(one, 'settings_secure_enabled_accessibility_services', 'null\n')
    set(one, 'pidof', '4242 4343\n')
    mkdirSync(join(one.dev, 'proc', '4343'))
    writeFileSync(join(one.dev, 'proc', '4343', 'cmdline'), `${APP}:remote\0`)
    expect(await words(one, ['wins1', 'wins2', 'wins3', 'wins4', 'a11ys0', 'procs', 'socks'])).toEqual({ wins1: '1', wins2: '1', wins3: '1', wins4: '1', a11ys0: '0', procs: '1', socks: '1' })
  }, SLOW)

  test('A-R4 the shade takes words only and ends 0 on other', async () => {
    const c = newCase({ focus: 'NotificationShade' })
    prepared(c)
    const r = await read(c, 'shade')
    expect(r.code, r.out + r.err).toBe(0)
    expect(r.out).toContain('focus1=other focus2=other focus3=app')
    expect(deviceCalls(c).filter((l) => l.startsWith('uiautomator'))).toEqual([])
    expect(existsSync(saved(c, 'shade'))).toBe(false)
    for (const screen of ['home', 'app', 'popup', 'split']) expect((await read(c, screen)).code, screen).toBe(93)
    for (const screen of ['dark', 'locked']) expect((await read(c, screen)).code, screen).toBe(0)
  }, SLOW)
})

describe.concurrent('the dump gate', () => {
  const gateCase = async (first, second, more = () => {}) => {
    const c = newCase()
    prepared(c)
    setFocus(c, first, second)
    more(c)
    const r = await read(c, 'tree')
    return { c, r, dumps: deviceCalls(c).filter((l) => l.startsWith('uiautomator')).length }
  }
  test.each([
    ['other other', 'com.example/x.Main', 'com.example/x.Main', 93],
    ['home home', HOME, HOME, 93],
    ['app app', OWN, OWN, 93],
    ['unread', null, null, 90],
    ['picker and other', PICKER, 'com.example/x.Main', 93],
    ['other and picker', 'NotificationShade', PICKER, 93],
  ])('A-R2 %s opens no dump', async (_name, first, second, code) => {
    const { c, r, dumps } = await gateCase(first, second)
    expect([r.code, dumps], r.out + r.err).toEqual([code, 0])
    expect(existsSync(saved(c, 'tree'))).toBe(false)
  }, SLOW)

  test('A-R2 the activity reading alone never opens the gate', async () => {
    const { r, dumps } = await gateCase(null, null, (c) => set(c, 'dumpsys_activity_activities', `  topResumedActivity=ActivityRecord{1 u0 ${PICKER} t1}\n`))
    expect([r.code, dumps]).toEqual([90, 0])
  }, SLOW)

  test('A-R2 picker with an unreadable second reading dumps', async () => {
    const { c, r, dumps } = await gateCase(PICKER, null)
    expect([r.code, dumps], r.out + r.err).toEqual([0, 1])
    expect(existsSync(saved(c, 'tree'))).toBe(true)
    const odd = await gateCase(null, PICKER)
    expect([odd.r.code, odd.dumps]).toEqual([0, 1])
  }, SLOW)

  test('A-R5 a screen reader stops every dump screen', async () => {
    const results = await Promise.all(tf.DUMP_SCREENS.map(async (screen) => {
      const c = newCase()
      prepared(c)
      set(c, 'settings_secure_touch_exploration_enabled', '1\n')
      const r = await read(c, screen)
      return [screen, r.code, deviceCalls(c).filter((l) => l.startsWith('uiautomator')).length, existsSync(saved(c, screen))]
    }))
    expect(results).toEqual(tf.DUMP_SCREENS.map((screen) => [screen, 93, 0, false]))
    const odd = newCase()
    prepared(odd)
    set(odd, 'settings_secure_touch_exploration_enabled', 'true\n')
    const r = await read(odd, 'tree')
    expect(r.code).toBe(90)
    expect(deviceCalls(odd).filter((l) => l.startsWith('uiautomator'))).toEqual([])
    const words = newCase({ focus: OWN })
    prepared(words)
    set(words, 'settings_secure_touch_exploration_enabled', '1\n')
    expect((await read(words, 'app')).code).toBe(0)
  }, SLOW)

  test('A-R6 a failing dump is tried three times at most and ends 4', async () => {
    const c = newCase()
    prepared(c)
    set(c, 'dump_hook', 'exit 1\n')
    const r = await read(c, 'tree')
    expect(r.code).toBe(4)
    expect(deviceCalls(c).filter((l) => l.startsWith('uiautomator'))).toHaveLength(3)
    expect(existsSync(saved(c, 'tree'))).toBe(false)
  }, SLOW)
})

// Names a person might have on the screen.
const PLANTED = ['Grandma-will', 'Tax2025', 'PlantedBare', 'PlantedForeign', 'PlantedClass', 'PlantedAttr', 'PlantedKorean', '비밀일기', 'PlantedByte']
const NASTY = Buffer.concat([
  Buffer.from(`${DECL}<hierarchy rotation="0">`
    + node(`index="0" text="Grandma-will &amp; &quot;Tax2025&quot; > 비밀일기" resource-id="PlantedBare" class="com.evil.PlantedClass" package="com.google.android.documentsui" content-desc="Grandma-will" checkable="PlantedAttr" x-PlantedKorean="PlantedAttr" hint="Tax2025" bounds="[0,0][1080,2340]" drawing-order="0" display-id="0"`, '>')
    + node(`text='Say "Tax2025"' resource-id="com.foreign.app:id/PlantedForeign" class="android.widget.TextView" package="${APP}" NAF="true"`)
    + node(`text="${MARKER}" content-desc="open ${MARKER} now" hint="local-20261225.rtb" resource-id="com.google.android.documentsui:id/title" package="com.google.android.documentsui"`)
    + node(`text="RisuSafSelftest" content-desc="in risusafselftest today" hint="RisuTanium Measure" class="${'android.x.'}${'a'.repeat(130)}" package="android"`)
    + node(`text="from RisuTanium Measure" content-desc="RisuTanium Measure RisuSafSelftest" hint="" package="android" bounds="[PlantedByte]"`)
    + '<node text="'),
  Buffer.from([0x50, 0x6c, 0x61, 0x6e, 0x74, 0x65, 0x64, 0x42, 0x79, 0x74, 0x65, 0xff, 0xfe, 0xc3]),
  Buffer.from('" package="android" /></node></hierarchy>'),
])
const NASTY_OUT = `${DECL}<hierarchy rotation="0">`
  + node('index="0" text="T" resource-id="T" class="T" package="com.google.android.documentsui" content-desc="T" checkable="T" x-attr="T" hint="T" bounds="[0,0][1080,2340]" drawing-order="0" display-id="0"', '>')
  + node(`text='T' resource-id="T" class="android.widget.TextView" package="${APP}" NAF="true"`)
  + node('text="N" content-desc="K" hint="S" resource-id="com.google.android.documentsui:id/title" package="com.google.android.documentsui"')
  + node('text="F" content-desc="C" hint="L" class="T" package="android"')
  + node('text="M" content-desc="B" hint="E" package="android" bounds="T"')
  + node('text="T" package="android"')
  + '</node></hierarchy>'

describe.concurrent('redaction', () => {
  test('A-D1 every planted name leaves as a letter', async () => {
    const c = newCase()
    prepared(c)
    set(c, 'dump.xml', NASTY)
    const r = await read(c, 'tree')
    expect(r.code, r.out + r.err).toBe(0)
    expect(readFileSync(saved(c, 'tree'), 'utf8')).toBe(NASTY_OUT)
    expect(r.out).toContain(`saved=m0-tree.xml sha256=${sha256(NASTY_OUT)}`)
    for (const name of [...PLANTED, MARKER]) expect(pcText(c, r), name).not.toContain(name)
  }, SLOW)

  test('A-D6 a dump with nothing to replace keeps its bytes', async () => {
    const c = newCase()
    prepared(c)
    const input = wrap(node(`index="0" resource-id="android:id/content" class="android.widget.FrameLayout" package="android" clickable="false" bounds="[-5,0][10,10]"`, '>') + node('index="1" class="android.view.View" package="android"') + `</node>${node('package="android"', '/>')}`)
    set(c, 'dump.xml', input)
    const r = await read(c, 'tree')
    expect(r.code, r.out + r.err).toBe(0)
    expect(readFileSync(saved(c, 'tree'), 'utf8')).toBe(input)
  }, SLOW)

  const BROKEN = {
    'a foreign package': wrap(node('text="PlantedSecret" package="com.example.bank"')),
    'a package with a bar in it': wrap(node('text="PlantedSecret" package="android|com.android.intentresolver"')),
    'a cut file': wrap(node('text="PlantedSecret" package="android"')).slice(0, -14),
    'a missing end tag': wrap(node('text="PlantedSecret" package="android"', '>')),
    'an unquoted value': wrap(node('text=PlantedSecret package="android"')),
    'an unfinished value': wrap(node('package="android" text="PlantedSecret')),
    'an unknown tag': wrap('<PlantedSecret package="android" />'),
    'text between the tags': `${DECL}<hierarchy rotation="0">PlantedSecret</hierarchy>`,
    'a second root': `${wrap('')}<hierarchy rotation="0">PlantedSecret</hierarchy>`,
    'an unknown declaration': `<?xml version='1.0' encoding='PlantedSecret' ?><hierarchy rotation="0"></hierarchy>`,
    'a node without a package': wrap(node('text="PlantedSecret"')),
    'a node with two packages': wrap(node('text="PlantedSecret" package="android" package="android"')),
  }
  // Pass 1 on its own, so that the later checks cannot hide what it lets through.
  test.each(Object.keys(BROKEN))('A-D2 pass 1 ends non-zero on %s', async (name) => {
    const c = newCase()
    const src = join(c.dir, 'in.xml')
    writeFileSync(src, BROKEN[name])
    const r = await runSh(c, tf.redactCommand(`'${fwd(src)}'`, `'${fwd(join(c.dir, 'out.xml'))}'`, `'${MARKER}'`))
    expect(r.code).not.toBe(0)
    expect(r.out).toBe('')
  }, SLOW)

  test.each(['a foreign package', 'a cut file', 'an unquoted value', 'an unknown tag', 'a node without a package'])('A-D2 %s ends 90 with nothing saved', async (name) => {
    const c = newCase()
    prepared(c)
    set(c, 'dump.xml', BROKEN[name])
    const r = await read(c, 'tree')
    expect(r.code, r.out + r.err).toBe(90)
    expect(list(c.run)).toEqual(['adb-commands.log'])
    expect(pcText(c, r)).not.toContain('PlantedSecret')
    expect(list(c.paths.m0)).toEqual(['marker', 'ready'])
  }, SLOW)

  test('A-D2 adb error text and unmatched output are counted, never shown', async () => {
    const c = newCase()
    prepared(c)
    const err = await read(c, 'tree', { FAKE_STDERR: 'cannot open /sdcard/PlantedSecret' })
    expect(err.code).toBe(4)
    expect(logText(c)).toMatch(/exit=4 stderr_bytes=33/)
    for (const reply of [`PlantedSecret\n${goodReply(GOOD_LINES)}`, goodReply(GOOD_LINES, { focus1: 'PlantedSecret' }), goodReply(GOOD_LINES, { PlantedSecret: '1' }), goodReply(GOOD_LINES).replace('TF end\n', ''), goodReply(GOOD_LINES).replace('TF wins1 1\n', ''), goodReply(GOOD_LINES).replace('TF wins1 1\n', 'TF wins1 1\nTF wins1 1\n'), goodReply(GOOD_LINES).replace('TF dumplines 4', 'TF dumplines 5')]) {
      const r = await read(c, 'tree', replyFile(c, reply))
      expect(r.code, reply).toBe(90)
      expect(pcText(c, r, err)).not.toContain('PlantedSecret')
    }
    expect(logText(c)).toMatch(/exit=90 bytes=\d+/)
    expect(list(c.run)).toEqual(['adb-commands.log'])
  }, SLOW)

  test('A-D7 an unlisted attribute name becomes x-attr', async () => {
    const c = newCase()
    prepared(c)
    set(c, 'dump.xml', wrap(node('Grandma-will="Tax2025" x-other="true" package="android"')))
    const r = await read(c, 'tree')
    expect(r.code, r.out + r.err).toBe(0)
    expect(readFileSync(saved(c, 'tree'), 'utf8')).toBe(wrap(node('x-attr="T" x-attr="true" package="android"')))
    // A node without exactly one package ends pass 1 itself, whatever the later checks would do.
    for (const name of ['a node without a package', 'a node with two packages']) {
      const src = join(c.dir, 'in.xml')
      writeFileSync(src, BROKEN[name])
      const pass1 = await runSh(c, tf.redactCommand(`'${fwd(src)}'`, `'${fwd(join(c.dir, 'out.xml'))}'`, `'${MARKER}'`))
      expect([name, pass1.code]).not.toEqual([name, 0])
    }
  }, SLOW)

  const bad = '<node PlantedName="T" package="android" />'
  test.each([
    ['a text value', '<node text="PlantedName" package="android" />'],
    ['an unlisted name', bad],
    ['a foreign package', '<node text="T" package="com.planted.PlantedName" />'],
    ['a flag value', '<node checked="PlantedName" package="android" />'],
    ['a bare id', '<node resource-id="PlantedName" package="android" />'],
    ['a stray line', 'PlantedName'],
  ])('A-D5a pass 2 alone stops %s added after pass 1', async (_name, planted) => {
    const c = newCase()
    const hold = prepared(c)
    const extra = shadow(c, 'awk', `${realTool('awk')} "$@"; rc=$?; case "$*" in *raw.xml) printf '%s\\n' '${planted}' ;; esac; exit $rc`)
    const r = await runSh(c, tf.readScript(c.row, c.paths, 'tree', hold), { extra })
    expect(r.code).toBe(90)
    expect(r.out).toBe('')
    expect(list(c.paths.m0)).toEqual(['marker', 'ready'])
  }, SLOW)

  test('A-D5b the host parser alone refuses a bad line of a complete reply', async () => {
    const c = newCase()
    prepared(c)
    expect((await read(c, 'tree', replyFile(c, goodReply(GOOD_LINES)))).code).toBe(0)
    rmSync(saved(c, 'tree'))
    const lines = (line) => [GOOD_LINES[0], GOOD_LINES[1], line, GOOD_LINES[3]]
    for (const line of [bad, '<node text="PlantedName" package="android" />', '<node text="T" />', '<node text="T" package="android" package="android" />', '<node text="T" package="com.planted.x" />',
      '<node class="evil.PlantedName" package="android" />', '<node resource-id="com.x:id/a" package="android" />', '<node bounds="PlantedName" package="android" />', '<node index="PlantedName" package="android" />',
      '<node checked="PlantedName" package="android" />', '<node text="T" package="android">', '<PlantedName />', '<node text="T" package="android" /> ']) {
      const r = await read(c, 'tree', replyFile(c, goodReply(lines(line))))
      expect(r.code, line).toBe(90)
      expect(existsSync(saved(c, 'tree')), line).toBe(false)
      expect(pcText(c, r), line).not.toContain('PlantedName')
    }
  }, SLOW)

  test('A-D4 an awk that redacts wrongly fails the self-test before any screen is read', async () => {
    const c = newCase()
    prepared(c)
    const extra = shadow(c, 'awk', `case "$*" in *RS=*|*NAMES=*) for f; do :; done; cat "$f" ;; *) ${realTool('awk')} "$@" ;; esac`)
    const hold = sha256(readFileSync(c.lock, 'utf8')).slice(0, 32)
    const r = await runSh(c, tf.readScript(c.row, c.paths, 'tree', hold), { extra })
    expect(r.out).toContain('TF self bad\nTF end\n')
    expect(deviceCalls(c).filter((l) => /^(dumpsys|uiautomator|settings|cmd)/.test(l))).toEqual([])
    expect(list(c.paths.m0)).toEqual(['marker', 'ready'])
  }, SLOW)

  test('A-D4 a failed self-test ends prepare with 4 and no marker', async () => {
    const c = newCase()
    await step(c, 'begin')
    const extra = shadow(c, 'awk', `case "$*" in *NAMES=*) echo broken ;; *) ${realTool('awk')} "$@" ;; esac`)
    // The shadow goes in front of the real tools inside the fake adb's sh.
    const r = await prepare(c, { PATH: [extra, bin, SH_DIR].join(delimiter) })
    expect(r.code, r.out).toBe(4)
    expect(r.out).toContain('self=bad')
    expect(list(c.paths.dir)).toEqual([])
  }, SLOW)
})

describe.concurrent('the raw dump file never stays', () => {
  const setup = () => {
    const c = newCase()
    const hold = prepared(c)
    return { c, script: tf.readScript(c.row, c.paths, 'tree', hold) }
  }
  const clean = (c) => expect(list(c.paths.m0).filter((n) => n.endsWith('.xml') || n.startsWith('st.'))).toEqual([])

  test('A-D3 after success nothing was on stdout while raw.xml existed, and it was gone when red.xml was read', async () => {
    const { c, script } = setup()
    const out = join(c.dir, 'out.txt')
    const seen = join(c.dir, 'seen')
    const later = join(c.dir, 'later')
    const raw = `${c.paths.m0}/raw.xml`
    // The output size while the file exists: when it is dumped, when pass 1 reads it and each time it is about to be removed.
    set(c, 'dump_hook', `cp "$FX/dump.xml" "$2"; wc -c < '${fwd(out)}' >> '${fwd(seen)}'\n`)
    const extra = shadow(c, 'awk', `case "$*" in *raw.xml) wc -c < '${fwd(out)}' >> '${fwd(seen)}' ;; esac; exec ${realTool('awk')} "$@"`)
    shadow(c, 'rm', `case "$*" in *raw.xml*) if [ -e '${raw}' ]; then wc -c < '${fwd(out)}' >> '${fwd(seen)}'; fi ;; esac; exec ${realTool('rm')} "$@"`)
    // Pass 2 and the final print both read red.xml; each notes whether raw.xml is still there.
    for (const tool of ['grep', 'cat']) shadow(c, tool, `case "$*" in *red.xml) if [ -e '${raw}' ]; then echo ${tool}-raw; else echo ${tool}-gone; fi >> '${fwd(later)}' ;; esac; exec ${realTool(tool)} "$@"`)
    const r = await runSh(c, script, { extra, stdoutFile: out })
    expect(r.code).toBe(0)
    expect(readFileSync(later, 'utf8').trim().split(/\s+/)).toEqual(['grep-gone', 'cat-gone'])
    expect(readFileSync(seen, 'utf8').trim().split(/\s+/)).toEqual(['0', '0', '0'])
    expect(readFileSync(out, 'utf8')).toContain('TF dumplines 4')
    clean(c)
  }, SLOW)

  test('A-D3 a raw.xml still there after pass 1 ends the script before pass 2', async () => {
    const { c, script } = setup()
    const later = join(c.dir, 'later')
    // Only the removal of raw.xml on its own does nothing.
    const extra = shadow(c, 'rm', `[ $# = 2 ] && case $2 in *raw.xml) exit 0 ;; esac\nexec ${realTool('rm')} "$@"`)
    shadow(c, 'grep', `case "$*" in *red.xml) echo grep >> '${fwd(later)}' ;; esac; exec ${realTool('grep')} "$@"`)
    const r = await runSh(c, script, { extra })
    expect(r.out).toContain('TF rm failed\nTF end\n')
    expect(r.out).not.toContain('<')
    expect(existsSync(later)).toBe(false)
    clean(c)
  }, SLOW)

  test.each([
    ['dump failure', 'dump', 'printf PlantedSecret > "$2"; exit 1'],
    ['redaction failure', 'dump', 'printf "<PlantedSecret>" > "$2"'],
  ])('A-D3 gone after a %s', async (_name, _kind, hook) => {
    const { c, script } = setup()
    set(c, 'dump_hook', `${hook}\n`)
    const r = await runSh(c, script)
    expect(r.out).not.toContain('PlantedSecret')
    clean(c)
  }, SLOW)

  // 90 is what the sh of these tests reports after a trapped signal. A shell that reports another status still prints nothing, which the host
  // reads as 90.
  test.each(['HUP', 'TERM'])('A-D3 gone after %s, and no later command runs', async (signal) => {
    const { c, script } = setup()
    const after = join(c.dir, 'after')
    const extra = shadow(c, 'awk', `case "$*" in *raw.xml) kill -${signal} $PPID ;; esac; exec ${realTool('awk')} "$@"`)
    shadow(c, 'wc', `echo wc >> '${fwd(after)}'; exec ${realTool('wc')} "$@"`)
    const grepLog = join(c.dir, 'grep')
    shadow(c, 'grep', `case "$*" in *red.xml) echo grep >> '${fwd(grepLog)}' ;; esac; exec ${realTool('grep')} "$@"`)
    const r = await runSh(c, script, { extra })
    expect(r.code).toBe(90)
    expect(r.out).toBe('')
    expect(existsSync(grepLog)).toBe(false)
    clean(c)
  }, SLOW)

  test('A-D3 gone when the reader of the output is gone', async () => {
    const { c, script } = setup()
    const r = await runSh(c, script.replace('\nsay dump ok\n', '\nsay dump ok\nsh -c "sleep 0"; command -p sleep 1\n'), { pipeClosed: true })
    expect(r.code).not.toBe(0)
    clean(c)
  }, SLOW)

  test('A-D3 an old leftover is removed first, also when no dump is taken', async () => {
    const { c, script } = setup()
    writeFileSync(join(c.paths.m0, 'raw.xml'), 'PlantedSecret')
    writeFileSync(join(c.paths.m0, 'red.xml'), 'PlantedSecret')
    setFocus(c, OWN)
    const r = await runSh(c, script)
    expect(r.out).not.toContain('PlantedSecret')
    clean(c)
  }, SLOW)

  test('A-D3 a file that cannot be removed ends 85', async () => {
    const c = newCase()
    prepared(c)
    mkdirSync(join(c.paths.m0, 'raw.xml', 'x'), { recursive: true })
    const r = await read(c, 'tree')
    expect(r.code, r.out + r.err).toBe(85)
    expect(deviceCalls(c).filter((l) => l.startsWith('uiautomator'))).toEqual([])
  }, SLOW)
})

describe.concurrent('a leftover dump file', () => {
  const FILES = ['raw.xml', 'red.xml']
  const leave = (c) => { for (const n of FILES) writeFileSync(join(c.paths.m0, n), 'PlantedSecret') }
  const left = (c) => FILES.filter((n) => existsSync(join(c.paths.m0, n)))

  test('A-E1 every script after prepare removes it before the hold and the model are checked', async () => {
    const held = newCase()
    prepared(held)
    for (const screen of [...tf.WORD_SCREENS, ...tf.DUMP_SCREENS]) {
      leave(held)
      const r = await runSh(held, tf.readScript(held.row, held.paths, screen, 'f'.repeat(32)))
      expect(r.out, screen).toBe('TF hold other\nTF end\n')
      expect(left(held), screen).toEqual([])
    }
    writeFileSync(join(held.paths.m0, 'ready'), 'f'.repeat(32))
    for (const [name, more] of [['read', ['--screen', 'home']], ['stop-app', []]]) {
      leave(held)
      const r = await step(held, name, more)
      expect([name, r.code], r.out + r.err).toEqual([name, 87])
      expect(left(held), name).toEqual([])
      expect(pcText(held, r), name).not.toContain('PlantedSecret')
    }
    // A wrong model ends `prepare` and `finish` before either writes or removes anything else.
    const other = newCase()
    prepared(other)
    set(other, 'model', 'SM-X910N\n')
    for (const [name, run] of [['prepare', () => prepare(other)], ['finish', () => step(other, 'finish')]]) {
      leave(other)
      const r = await run()
      expect([name, r.code], r.out + r.err).toEqual([name, 4])
      expect(left(other), name).toEqual([])
      expect(list(other.paths.m0), name).toEqual(['marker', 'ready'])
    }
  }, SLOW)

  test('A-E1 a leftover that cannot be removed ends every step with 85', async () => {
    const c = newCase({ focus: OWN })
    prepared(c)
    const stuck = () => mkdirSync(join(c.paths.m0, 'raw.xml', 'x'), { recursive: true })
    stuck()
    for (const [name, run] of [['read', () => read(c, 'app')], ['stop-app', () => step(c, 'stop-app')], ['prepare', () => prepare(c)]]) {
      const r = await run()
      expect([name, r.code], r.out + r.err).toEqual([name, 85])
    }
    expect(deviceCalls(c)).toEqual([])
    expect(list(c.paths.dir)).toEqual([])
    const done = await step(c, 'finish')
    expect(done.code, done.out + done.err).toBe(85)
    expect(done.out).toContain('rm=failed')
    // The failed removal does not keep `finish` from handling the marker.
    expect(done.out).toMatch(/marker=(none|removed|gone)/)
  }, SLOW)
})

describe.concurrent('stop-app, saved files, the script and the token', () => {
  // Both `stop-app` rows run the guard; the `am` stand-in puts `after` in front when it is called.
  const stops = (c) => deviceCalls(c).filter((l) => l.startsWith('am '))
  const stopFrom = async (first, second, after, more = () => {}) => {
    const c = newCase()
    prepared(c)
    setFocus(c, first, second)
    if (after !== null) set(c, 'after_stop', after)
    more(c)
    const r = await step(c, 'stop-app')
    return { c, r }
  }
  const stopped = (before, focus, stop) => `front_before=${before} focus1_after=${focus} focus2_after=${focus} stop=${stop}`

  test('A-S1 stop-app stops only the test app, and only from the app or a picker', async () => {
    for (const [first, second, before] of [[OWN, OWN, 'app'], [PICKER, PICKER, 'picker'], [OWN, null, 'app'], [null, PICKER, 'picker']]) {
      const { c, r } = await stopFrom(first, second, line(HOME))
      expect(r.code, r.out + r.err).toBe(0)
      expect(r.out).toContain(stopped(before, 'home', 'closed'))
      expect(logText(c)).toContain(stopped(before, 'home', 'closed'))
      expect(stops(c)).toEqual([`am force-stop ${APP}`])
      expect(deviceCalls(c).filter((l) => l.startsWith('uiautomator'))).toEqual([])
    }
    // One hold, once from each front.
    const both = await stopFrom(OWN, OWN, line(HOME))
    setFocus(both.c, PICKER)
    set(both.c, 'after_stop', line(OWN))
    expect((await step(both.c, 'stop-app')).out).toContain(stopped('picker', 'app', 'closed'))
    expect(stops(both.c)).toHaveLength(2)
    for (const [name, first, second, word] of [
      ['home', HOME, HOME, 'front'], ['other', 'com.example/x.Main', 'com.example/x.Main', 'front'], ['shade', 'NotificationShade', 'NotificationShade', 'front'],
      ['app and home', OWN, HOME, 'front'], ['other and app', 'com.example/x.Main', OWN, 'front'], ['app and picker', OWN, PICKER, 'front'], ['picker and app', PICKER, OWN, 'front'],
      ['none readable', null, null, 'unread'],
    ]) {
      const o = await stopFrom(first, second, null)
      expect([name, o.r.code], o.r.out + o.r.err).toEqual([name, 93])
      expect(o.r.out, name).toContain(`gate=${word}`)
      expect(stops(o.c), name).toEqual([])
    }
    // Candidate 3 names the app or a picker while candidates 1 and 2 cannot be read: nothing is sent.
    for (const title of [OWN, PICKER]) {
      const o = await stopFrom(null, null, null, (c) => set(c, 'dumpsys_activity_activities', `  topResumedActivity=ActivityRecord{1 u0 ${title} t1}\n`))
      expect([o.r.code, stops(o.c)], title).toEqual([93, []])
    }
  }, SLOW)

  test('A-S2 stop-app reports what is in front after the stop', async () => {
    for (const [front, after, words] of [
      [OWN, line(HOME), stopped('app', 'home', 'closed')],
      [PICKER, line(OWN), stopped('picker', 'app', 'closed')],
      [OWN, line(PICKER), stopped('app', 'picker', 'closed')],
      [PICKER, line('com.example/x.Main'), stopped('picker', 'other', 'closed')],
      [OWN, null, stopped('app', 'app', 'still')],
      [PICKER, null, stopped('picker', 'picker', 'still')],
      [OWN, '', stopped('app', 'none', 'unknown')],
    ]) {
      const { r } = await stopFrom(front, front, after)
      expect(r.code, r.out + r.err).toBe(0)
      expect(r.out).toContain(words)
    }
  }, SLOW)

  test('A-D8 a saved dump is never overwritten', async () => {
    const c = newCase()
    prepared(c)
    expect((await read(c, 'tree')).code).toBe(0)
    const first = readFileSync(saved(c, 'tree'), 'utf8')
    const calls = adbCalls(c).length
    set(c, 'dump.xml', wrap(node('package="android"')))
    expect((await read(c, 'tree')).code).toBe(2)
    expect(adbCalls(c)).toHaveLength(calls)
    expect(readFileSync(saved(c, 'tree'), 'utf8')).toBe(first)
    set(c, 'dump_hook', `cp "$FX/dump.xml" "$2"; printf kept > '${fwd(saved(c, 'allow'))}'\n`)
    const r = await read(c, 'allow')
    expect(r.code, r.out).toBe(4)
    expect(readFileSync(saved(c, 'allow'), 'utf8')).toBe('kept')
  }, SLOW)

  test('A-L3 the token is in no output, log or file', async () => {
    // A token of the allowed characters that no other text here can contain.
    const token = 'Zq7-Xv9-Kp3-Wm5-Jd1-Rf8-token'
    const run = (c, name, more = []) => runGuard(c, ['tabfolder', 'measure', name, '--serial', c.serial, '--log', c.log, '--lease', LEASE, '--token', token, ...more])
    const prep = (c, extra) => runGuard(c, ['tabfolder', 'measure', 'prepare', '--serial', c.serial, '--log', c.log, '--lease', LEASE, '--token', token, '--expect-sha256', c.apkHash], extra)
    const everything = (c, results) => pcText(c, ...results) + (existsSync(c.lock) ? readFileSync(c.lock, 'utf8') : '') + JSON.stringify(adbCalls(c))
    const fail = { FAKE_STDERR: 'error: closed' }
    const c = newCase()
    const all = [await run(c, 'begin'), await prep(c), await run(c, 'read', ['--screen', 'tree']), await run(c, 'stop-app'), await run(c, 'begin'), await run(c, 'read'), await run(c, 'read', ['--screen', token]), await run(c, 'read', [token, token])]
    expect(everything(c, all)).not.toContain(token)
    for (const args of [['read', ['--screen', 'home']], ['stop-app'], ['finish']]) all.push(await runGuard(c, ['tabfolder', 'measure', args[0], '--serial', c.serial, '--log', c.log, '--lease', LEASE, '--token', token, ...(args[1] ?? [])], fail))
    all.push(await run(c, 'begin'), await prep(c, fail), await run(c, 'finish'))
    expect(all.map((r) => r.code)).toEqual([0, 0, 0, 0, 87, 2, 2, 2, 4, 4, 85, 0, 4, 0])
    expect(everything(c, all)).not.toContain(token)
    const note9 = newCase({ serial: NOTE9 })
    leaseRoot(note9)
    acquire(note9, 'note9', LEASE, token)
    const b = [await run(note9, 'begin'), await prep(note9), await run(note9, 'finish')]
    expect(b.map((r) => r.code), b[1].out + b[1].err).toEqual([0, 0, 0])
    expect(everything(note9, b)).not.toContain(token)
    // The log holds the intent of each device call with the script's hash, never the script.
    expect(logText(c)).toMatch(/TABFOLDER measure prepare request=r1 screen=- intent script=[0-9a-f]{12}\n/)
    expect(logText(c)).not.toMatch(/dumpsys|uiautomator/)
  }, SLOW)

  const scripts = () => {
    const row = tf.ROWS[TABLET]
    const hold = 'a'.repeat(32)
    return [tf.probeScript(row, tf.PATHS), tf.setupScript(row, tf.PATHS, hold, `tabfolder-m0 marker ${hold}\n`), tf.stopScript(row, tf.PATHS, hold), tf.finishScript(row, tf.PATHS),
      ...[...tf.WORD_SCREENS, ...tf.DUMP_SCREENS].map((s) => tf.readScript(row, tf.PATHS, s, hold))]
  }
  test('A-N1 no script sends input, starts an activity, changes a setting or takes a picture', () => {
    for (const s of scripts()) {
      expect(s).not.toMatch(/\binput\b|\bam start\b|\bsettings (put|delete)\b|\bsvc\b|screencap|screenrecord|\bmonkey\b/)
      for (const m of s.matchAll(/(?<![A-Za-z0-9_.-])pm ([a-z-]+)[^\n)]*/g)) expect(m[0]).toBe(`pm path ${APP}`)
      for (const m of s.matchAll(/(?<![A-Za-z0-9_.-])am ([a-z-]+)[^\n]*/g)) expect(m[0]).toBe(`am force-stop ${APP} >/dev/null`)
    }
  })
  test('A-N2 every script is ASCII and short enough for one command line', () => {
    for (const s of scripts()) {
      expect(s).toMatch(/^[\n\x20-\x7e]*$/)
      expect(s.length).toBeLessThan(24000)
    }
  })
})
