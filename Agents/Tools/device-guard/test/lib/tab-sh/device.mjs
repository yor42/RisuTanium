// A fake device for the layer B steps of `adbg.mjs tabfolder`: the device script runs in a real `sh` with the stand-ins of stubs.sh, and the
// DevTools page, the screen and the app's processes are a small model here. The guard runs in this process with its seams replaced; the lease
// checks use the real controller on a temporary root. Nothing here holds an expected result.
import { spawnSync } from 'node:child_process'
import { JSDOM } from 'jsdom'
import { createHash } from 'node:crypto'
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, unlinkSync, writeFileSync, appendFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, dirname, join, relative } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

import { matches, withFaults } from './faults.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const REPO = join(here, '../../../../../..')
const CONTROLLER = join(REPO, '.claude', 'scripts', 'workflow-control.mjs')
const STATE_TOOL = join(here, '..', 'wifi-state.mjs')
const FIXTURES = join(here, '..', '..', 'fixtures', 'tab')

const APP = 'io.github.yor42.risutanium.measure'
export const TABLET = 'R54WA00L3WH'
export const NOTE9 = '29f3cde9193f7ece'
export const NOTE9B = '2ac80128013f7ece'
const TOKEN = 'tftoken-0123456789abcdef'
const COUNT_KEY = `saf:${'0'.repeat(32)}`
const KEY = 'saf:5ea86fa2eca156aedfa695bef9a83432'
const CERT = '4db4a438535bab61732c454f6d7de3678418a78d3322752264cf9694359082bc'
const DAY = '20261225'
const OLD_HASH = 'a'.repeat(64)
const sha = (d) => createHash('sha256').update(d).digest('hex')
const fwd = (p) => p.replace(/\\/g, '/')
const MODELS = { [TABLET]: 'SM-X916N', [NOTE9]: 'SM-N960N', [NOTE9B]: 'SM-N960N' }
const PICKER_PKG = { [TABLET]: 'com.google.android.documentsui', [NOTE9]: 'com.android.documentsui', [NOTE9B]: 'com.android.documentsui' }
const HOME = 'com.sec.android.app.launcher'

function findSh() {
  const name = process.platform === 'win32' ? 'sh.exe' : 'sh'
  const dirs = [...(process.env.PATH ?? process.env.Path ?? '').split(delimiter), 'C:/Program Files/Git/usr/bin', '/bin', '/usr/bin']
  for (const d of dirs) if (d && existsSync(join(d, name)) && (process.platform !== 'win32' || existsSync(join(d, 'sha256sum.exe')))) return join(d, name)
  throw new Error('no sh with coreutils found')
}

// The functions of adbg.mjs that the guard passes on are taken from the file itself: a copy of the guard whose tabfolder.mjs only keeps them.
async function sharedFromAdbg(guardDir, scratch) {
  const dir = mkdtempSync(join(scratch, 'adbg-'))
  writeFileSync(join(dir, 'adbg.mjs'), readFileSync(join(guardDir, 'adbg.mjs')))
  writeFileSync(join(dir, 'tabfolder.mjs'), 'export function checkSerial() {}\nexport async function run(ctx) { globalThis.__tabfolderCtx = ctx; throw new Error("captured") }\n')
  const argv = process.argv, fake = process.env.ADBG_FAKE_ADB_SCRIPT, root = process.env.ADBG_WORKFLOW_ROOT
  process.argv = ['node', join(dir, 'adbg.mjs'), 'tabfolder', 'start', '--serial', TABLET, '--log', join(dir, 'log')]
  process.env.ADBG_FAKE_ADB_SCRIPT = join(dir, 'none.mjs')
  delete process.env.ADBG_WORKFLOW_ROOT
  try {
    await import(/* @vite-ignore */ pathToFileURL(join(dir, 'adbg.mjs')).href)
  } catch (e) {
    if (e.message !== 'captured') throw e
  } finally {
    process.argv = argv
    if (fake === undefined) delete process.env.ADBG_FAKE_ADB_SCRIPT
    else process.env.ADBG_FAKE_ADB_SCRIPT = fake
    if (root !== undefined) process.env.ADBG_WORKFLOW_ROOT = root
  }
  const { dumpWrap, probeStatement, parseProbe, saf } = globalThis.__tabfolderCtx
  delete globalThis.__tabfolderCtx
  return { dumpWrap, probeStatement, parseProbe, saf }
}

class Exit extends Error {
  constructor(code) { super(`exit ${code}`); this.code = code }
}

export async function createRig(guardDir) {
  const pcTemp = tmpdir()
  const root = mkdtempSync(join(pcTemp, 'tabfolder-b-'))
  const tmp = join(root, 'tmp')
  mkdirSync(tmp)
  // The guard's lock file and its scratch folders go under this case's temp folder, never the PC's own.
  Object.assign(process.env, { TEMP: tmp, TMP: tmp, TMPDIR: tmp })
  const SH = findSh()
  const SHDIR = dirname(SH)
  const stubs = readFileSync(join(here, 'stubs.sh'), 'utf8').replace(/\r/g, '')
  const tf = await import(/* @vite-ignore */ pathToFileURL(join(guardDir, 'tabfolder.mjs')).href)
  const ctl = await import(/* @vite-ignore */ pathToFileURL(CONTROLLER).href)
  const shared = await sharedFromAdbg(guardDir, root)
  const cache = new Map()

  // ---- workflow roots with leases ----
  // The repository's policy as it is. The tablet pool is added only when the policy lacks it, `ports` moves its range, and
  // `tabletPool: false` takes the pool and its lock order entry out.
  function leaseRoot(name, { ports, tabletPool = true } = {}) {
    const dir = join(root, `wf-${name}`)
    const policy = JSON.parse(readFileSync(join(REPO, '.claude', 'workflow-policy.json'), 'utf8'))
    const { pools } = policy.devicePool
    if (!tabletPool) {
      delete pools.tabs9
      policy.devicePool.lockOrder = policy.devicePool.lockOrder.filter((p) => p !== 'tabs9')
    } else if (pools.tabs9 === undefined) {
      pools.tabs9 = { members: [{ resource: `device:${TABLET}`, ports: ports ?? [6400, 6409] }] }
      if (!policy.devicePool.lockOrder.includes('tabs9')) policy.devicePool.lockOrder.push('tabs9')
    } else if (ports !== undefined) pools.tabs9.members[0].ports = ports
    const file = join(root, `policy-${name}.json`)
    writeFileSync(file, JSON.stringify(policy))
    const node = (args) => {
      const r = spawnSync(process.execPath, args, { encoding: 'utf8', env: { ...process.env, TEMP: pcTemp, TMP: pcTemp, TMPDIR: pcTemp } })
      if (r.status !== 0) throw new Error(`${args[1]}: ${r.stderr}`)
      return r.stdout
    }
    node([STATE_TOOL, CONTROLLER, 'init', dir, REPO, file])
    const leases = {}
    const acquire = (pool, request) => {
      const grant = JSON.parse(node([CONTROLLER, 'lease-acquire', '--root', dir, '--pool', pool, '--request', request, '--token', TOKEN, '--holder', request, '--priority', 'normal', '--ticket', '2928']))
      if (grant.status !== 'granted') throw new Error(`lease ${request} not granted`)
      leases[request] = grant
    }
    // In the policy's lock order.
    // The pool hands out its members in order: the first request holds the first phone, the second the other.
    acquire('note9', 'note1')
    acquire('note9', 'note2')
    if (tabletPool) acquire('tabs9', 'tab1')
    return { dir, leases }
  }
  const main = leaseRoot('main')
  const second = leaseRoot('second', { tabletPool: false })
  const otherPorts = leaseRoot('ports', { ports: [6410, 6419] })
  const lapsed = leaseRoot('lapsed')
  ctl.mutateState(lapsed.dir, null, (s) => { s.deviceLeases.requests.tab1.heartbeatAt = new Date(Date.now() - 3600000).toISOString() })
  const reset = leaseRoot('reset')
  ctl.mutateState(reset.dir, null, (s) => { s.deviceLeases.requests.tab1.resetRequired = true })
  const corrupt = leaseRoot('corrupt')
  writeFileSync(join(corrupt.dir, 'Agents', 'Workflow-State.json'), '{')
  const roots = { main, second, ports: otherPorts, lapsed, reset, corrupt }

  // ---- one case ----
  function newWorld(serial, step) {
    return {
      serial, step,
      front: step === 'start' || step === 'install' ? 'home' : 'app',
      // Readings of the ready check: `null` leaves the line out.
      awake: 'INTERACTIVE_STATE_AWAKE', showing: 'false', keyguard: 'false', lockDisabled: 'true', windows3: 1, windows4: 1, reader: '0',
      wide: serial === TABLET, running: true, stopWorks: true, stopFront: 'home',
      pagePackage: APP, pagePages: 1, pid: '4242',
      page: { dialogs: [], shell: false, mark: false, leave: false, home: true, chat: false, welcome: false, dataPage: false, newChat: false, railMenu: false, drawer: false, sidebarOpen: null, texts: [] },
      screen: null, pick: { done: false }, grants: 0,
      marker: 'none', row: 'none', apkHash: OLD_HASH, installs: true,
      restoreQuestions: 0, saveSheet: true,
      // What a case changes in the model. `onPress` is a list of {target, nth, reply, dialogs, front, screen}: the nth press of that
      // target does that instead of what it does by itself. `onPick` is the answer `folder_pick` gives at once, and where the front is then.
      onPress: [], onPick: null, noPicker: false, forgetFails: false, badDump: false, tapFront: null, hang: null, pressed: {}, stillLoading: false,
      // The app's process, its accesses and its open pick.
      releaseFails: false, countAs: null, countUnreadable: false, canon: KEY, replyKind: 'folder', noReply: false, pickAlive: false,
      // The app's dialogs: at each page load in turn, before and after the restore's picker, and after a save.
      loads: [], loadCount: 0, reminded: false, questions: 2, afterImport: null, imported: false, afterSave: ['done'], chat: false, welcome: false, newChat: false, sidebarClosed: false, menuSideBar: false, hamburgerBottom: false,
      shownKey: '', shownAt: 0, deaf: false,
      // What the folder calls do besides their answer.
      writeLies: false, deleteLies: false, hashLies: false, noKey: false,
      // The device, the PC and the link between them.
      installed: true, badPush: false, badPull: false, extraProcs: [], extraTargets: [], pageUrl: null, dead: false, killAfter: null, taps: 0,
      dumpEdits: [], dumpSwap: {}, oddNames: [], clockShift: 0, homeAfter: null, homeAt: null, allowAfter: null, allowShown: null,
      strayReply: null, badGrep: null, badCat: false,
      // The PC's build tools.
      noTools: false, badging: null, certs: null, certsInstalled: null, swapSrc: false,
      // How long each device command and page message takes; a `rm` that fails, an `mv` that does nothing; a process that stays unnamed.
      callMs: 0, noRm: false, badMv: null, linger: null, chdir: false,
      // What the app answers besides its normal answer.
      exportText: null, readLies: false, emptyReading: false, emptyText: false, throwOn: null, onForget: null,
    }
  }

  function makeCase() {
    const dir = mkdtempSync(join(root, 'c'))
    const dev = join(dir, 'dev')
    const run = join(dir, 'run')
    const sd = join(dev, 'sdcard', 'RisuSafSelftest')
    const data = join(dev, 'tmpdata')
    for (const d of [dev, run, sd, data, join(dev, 'proc', '4242')]) mkdirSync(d, { recursive: true })
    writeFileSync(join(dev, 'proc', '4242', 'cmdline'), `${APP}\0`)
    return { dir, dev, run, sd, data, priv: join(data, 'adbg-tf'), log: join(run, 'adb-commands.log') }
  }

  // The real path of this rig's folder as the shell sees it, asked once, before any case changes what a folder resolves to.
  const realRoot = spawnSync(SH, ['-c', `cd '${fwd(root)}' && pwd -P`], { env: { PATH: SHDIR, TEMP: tmp, TMP: tmp, TMPDIR: tmp }, encoding: 'utf8' }).stdout.trim()
  function mapScript(c, script) {
    const map = new Map([
      ['/data/local/tmp/adbg-tf', fwd(c.priv)],
      ['/storage/emulated/0/RisuSafSelftest', `${realRoot}/${fwd(relative(root, c.sd))}`],
      ['/sdcard/RisuSafSelftest', fwd(c.sd)],
      ["'/proc'", `'${fwd(join(c.dev, 'proc'))}'`],
    ])
    return script.replace(new RegExp([...map.keys()].join('|'), 'g'), (from) => map.get(from))
  }
  const shEnv = (c) => {
    const env = { FX: fwd(c.dev), PATH: SHDIR, TEMP: tmp, TMP: tmp, TMPDIR: tmp }
    if (process.env.SystemRoot) env.SystemRoot = process.env.SystemRoot
    return env
  }

  function dumpText(w, now) {
    if (w.screen === null || w.badDump) return '<hierarchy rotation="0" />\n'
    if (w.screen === 'allow' && w.allowAfter !== null && now - w.allowShown < w.allowAfter) return '<hierarchy rotation="0" />\n'
    const own = `${w.serial === TABLET ? 'tablet' : 'note9'}-${w.screen}`
    let text = readFileSync(join(FIXTURES, `${w.dumpSwap[w.screen] ?? own}.xml`), 'utf8').replace(/\r/g, '')
    for (const { screen, edits } of w.dumpEdits) {
      if (screen !== w.screen) continue
      for (const [from, to, all] of edits) {
        if (!text.includes(from)) throw new Error(`the ${screen} dump has no ${from}`)
        text = all === true ? text.split(from).join(to) : text.replace(from, () => to)
      }
    }
    return text
  }

  function stateFiles(w, now = 0) {
    const lines = (list) => list.filter((l) => l !== null).join('\n') + '\n'
    const title = {
      app: `${APP}/io.github.yor42.risutanium.MainActivity`,
      home: `${HOME}/${HOME}.activities.LauncherActivity`,
      picker: `${PICKER_PKG[w.serial]}/com.android.documentsui.picker.PickActivity`,
      myfiles: 'com.sec.android.app.myfiles/.PickerActivity',
      other: 'com.sec.android.app.popupcalculator/.Calculator',
      shade: 'NotificationShade',
    }[w.front]
    return {
      dumpsys_window_policy: lines([w.awake === null ? null : `    interactiveState=${w.awake}`, w.showing === null ? null : `    showing=${w.showing}`]),
      dumpsys_activity_activities: lines([w.keyguard === null ? null : `  mKeyguardShowing=${w.keyguard}`, ...Array(w.windows3).fill('  mVisibleRequested=true')]),
      lock_disabled: `${w.lockDisabled}\n`,
      dumpsys_window_displays: title === undefined ? '' : `  mCurrentFocus=Window{4f3a1b2 u0 ${title}}\n`,
      stacks: lines(Array(w.windows4).fill('  taskId=1: visible=true')),
      settings_secure_touch_exploration_enabled: `${w.reader}\n`,
      home: `priority=0\n${HOME}/.activities.LauncherActivity\n`,
      pidof: [w.running ? w.pid : null, w.linger].filter((p) => p !== null).map((p) => `${p}\n`).join(''),
      pm: w.installed ? 'package:/data/app/~~abc==/x-1/base.apk\n' : '',
      model: `${MODELS[w.serial]}\n`,
      dumpsys_package_io_github_yor42_risutanium_measure: '    versionCode=5 minSdk=30\n',
      [`dumpsys_package_${APP}`]: '    versionCode=5 minSdk=30\n',
      marker: `${w.marker}\n`,
      row: `${w.row}\n`,
      apkhash: `${w.apkHash}\n`,
      'dump.xml': dumpText(w, now),
    }
  }

  // Everything the device holds that a script can change.
  function snapshot(c) {
    const walk = (d) => {
      let names
      try { names = readdirSync(d).sort() } catch { return 'none' }
      return names.map((n) => {
        const p = join(d, n)
        const s = lstatSync(p)
        if (s.isSymbolicLink()) return `${n}@`
        return s.isDirectory() ? `${n}/{${walk(p)}}` : `${n}:${sha(readFileSync(p))}`
      }).join(';')
    }
    const linked = (p) => { try { return lstatSync(p).isSymbolicLink() } catch { return 'none' } }
    return `${linked(join(c.dev, 'sdcard'))} ${linked(c.sd)} ${walk(join(c.dev, 'sdcard'))}|${walk(c.data)}`
  }

  // Stand-ins that only one kind of case needs: a `grep` that breaks on one needle, and a debt file that reads back wrong.
  const extraStubs = (w) => (w.badGrep === null ? '' : `grep() { case "$*" in *${w.badGrep}*) return 2 ;; esac; command grep "$@"; }\n`)
    + (w.badCat ? 'cat() { case $1 in */debt) echo other ;; *) command cat "$@" ;; esac; }\n' : '')
    + (w.noRm ? 'rm() { case "$*" in *RisuSafSelftest*) return 1 ;; esac; command rm "$@"; }\n' : '')
    // The record that would hold this text is silently not moved into place: only reading it back can tell.
    + (w.badMv === null ? '' : `mv() { case $(command cat "$1") in *'${w.badMv}'*) return 0 ;; esac; command mv "$@"; }\n`)

  function runScript(c, w, script, now) {
    const files = stateFiles(w, now)
    const extra = extraStubs(w)
    const key = sha(`${extra}${script}\n${JSON.stringify([files, w.extraProcs])}\n${snapshot(c)}`)
    const hit = cache.get(key)
    if (hit !== undefined) return { ...hit }
    const before = snapshot(c)
    for (const [name, text] of Object.entries(files)) writeFileSync(join(c.dev, name), text)
    rmSync(join(c.dev, 'effects'), { force: true })
    const file = join(c.dir, 'script.sh')
    writeFileSync(file, stubs + extra + mapScript(c, script))
    const r = spawnSync(SH, [fwd(file)], { env: shEnv(c), maxBuffer: 32 * 1024 * 1024 })
    const out = { status: r.status, stdout: r.stdout ?? Buffer.alloc(0), stderr: r.stderr, error: r.error }
    let effects = []
    try { effects = readFileSync(join(c.dev, 'effects'), 'utf8').split('\n').filter((l) => l !== '') } catch { /* none */ }
    if (effects.length === 0 && snapshot(c) === before && out.error === undefined) cache.set(key, out)
    return { ...out, effects }
  }

  const resetPage = (w) => Object.assign(w.page, { dialogs: [], shell: false, mark: false, leave: false, home: true, chat: false, welcome: false, dataPage: false, newChat: false, railMenu: false, drawer: false, sidebarOpen: null })
  // A page load: the dialogs of that load, without the offer once a reminder is stored.
  const loadPage = (w) => {
    resetPage(w)
    w.page.dialogs = (w.loads[w.loadCount++] ?? []).filter((d) => !(w.reminded && d === 'offer'))
    if (w.chat) w.page.chat = true
    if (w.welcome) w.page.welcome = true
    if (w.newChat) w.page.newChat = true
    if (w.sidebarClosed) w.page.sidebarOpen = false
  }
  function applyEffects(c, w, effects, run) {
    for (const line of effects) {
      run.effects.push(line.startsWith('uiautomator') ? 'uiautomator' : line)
      if (line.startsWith('am force-stop')) {
        if (w.stopWorks) {
          w.running = false
          w.pickAlive = false
          w.pick = { done: false }
          w.front = w.stopFront
          if (w.homeAfter !== null) { w.front = 'app'; w.homeAt = run.now() + w.homeAfter }
        }
      } else if (line.startsWith('am start')) {
        w.running = true; w.front = 'app'; loadPage(w)
        if (w.stillLoading) w.page.dialogs = ['running']
      } else if (line.startsWith('pm install')) {
        if (w.installs) w.apkHash = run.newHash
      } else if (line.startsWith('input tap')) {
        tapped(c, w, run)
        if (w.tapFront !== null) w.front = w.tapFront
        if (++w.taps === w.killAfter) w.dead = true
      }
    }
  }
  function tapped(c, w, run) {
    if (w.screen === 'import') {
      w.front = 'app'; w.screen = null
      w.imported = true
      w.page.dialogs = [...(w.afterImport ?? (w.row.endsWith('.rtb') ? ['question'] : []))]
      if (w.page.dialogs.length === 0) loadPage(w)
    } else if (w.screen === 'save') {
      w.front = 'app'; w.screen = null
      // Android never opens an existing file for a typed name: it creates the name with ` (1)`, before or after the extension.
      const name = !existsSync(join(c.sd, w.row)) ? w.row : w.row.endsWith('.rtb') ? `${w.row} (1)` : w.row.replace(/\.bin$/, ' (1).bin')
      writeFileSync(join(c.sd, name), w.exportText ?? 'synthetic export')
      w.page.dialogs = [...w.afterSave]
    } else if (w.screen === 'tree') {
      w.screen = 'allow'
      w.allowShown = run.now()
    } else if (w.screen === 'allow') {
      w.front = 'app'; w.screen = null
      if (!w.noReply) w.pick = { done: true, kind: w.replyKind, canon: w.replyKind === 'folder' ? w.canon : null }
      if (w.replyKind === 'folder') w.grants = 1
    }
  }

  const DIALOG_TARGETS = ['yes', 'notice-ok', 'later', 'remind-week', 'result-ok', 'continue']
  // What is on top of the page, and since when.
  function watch(w, now) {
    const key = JSON.stringify([w.page.dialogs[0] ?? null, w.page.leave])
    if (key !== w.shownKey) { w.shownKey = key; w.shownAt = now }
  }

  function press(w, target, run) {
    if (DIALOG_TARGETS.includes(target)) {
      const age = run.now() - w.shownAt
      run.presses.push({ target, age, dialogs: [...w.page.dialogs] })
      // The app discards an answer given in the first 400 ms.
      if (age < 400) return 'pressed'
    } else run.presses.push({ target, age: null, dialogs: [...w.page.dialogs] })
    if (w.deaf && target === 'later') return 'pressed'
    const p = w.page
    const nth = w.pressed[target] = (w.pressed[target] ?? 0) + 1
    const own = w.onPress.find((o) => o.target === target && nth === (o.nth ?? 1))
    if (own !== undefined) {
      if (own.dialogs !== undefined) p.dialogs = [...own.dialogs]
      if (own.front !== undefined) w.front = own.front
      if (own.screen !== undefined) w.screen = own.screen
      return own.reply ?? 'pressed'
    }
    const toPicker = (screen) => { if (!w.noPicker) { w.front = 'picker'; w.screen = screen; w.pickAlive = true } }
    const answer = () => { p.dialogs = p.dialogs.slice(1) }
    if (NAVIGATION.includes(target)) {
      const { reply, act } = navigate(w, target)
      if (act === 'settings') Object.assign(p, { shell: true, railMenu: false, drawer: false })
      if (act === 'rail-menu') p.railMenu = !p.railMenu
      if (act === 'drawer') p.drawer = true
      if (act === 'open-sidebar') p.sidebarOpen = true
      return reply
    }
    // On a narrow screen an open data page has no menu entry to press.
    if (target === 'data-page') { if (p.dataPage) return 'nothing'; p.dataPage = true }
    if (target === 'restore-row') { p.dialogs = ['question']; w.restoreQuestions = w.questions }
    if (target === 'yes') {
      answer()
      if (w.restoreQuestions > 0) {
        w.restoreQuestions--
        if (w.restoreQuestions > 0) p.dialogs = ['question']
        // A third question, where a case asks for one, is shown with the picker not yet up.
        else toPicker('import')
      } else if (p.dialogs.length === 0) loadPage(w)
    }
    if (target === 'start') {
      if (w.saveSheet && w.row.endsWith('.bin')) p.leave = true
      else toPicker('save')
    }
    if (target === 'continue') { p.leave = false; toPicker('save') }
    if (target === 'result-ok') answer()
    if (target === 'notice-ok') { answer(); if (w.imported && p.mark && p.dialogs.length === 0) loadPage(w) }
    if (target === 'remind-week') { answer(); w.reminded = true }
    if (target === 'later') p.dialogs = ['reminder', ...p.dialogs.slice(1)]
    return 'pressed'
  }

  function invoke(c, w, req) {
    const args = req.args ?? {}
    const file = (rel) => join(c.sd, rel)
    const ok = (value) => ({ ok: true, value })
    if (req.cmd === 'saf_measure_release') {
      // With a key that names an access it releases that access.
      if (args.canon !== COUNT_KEY) { w.grants = 0; return ok({ grants: 0 }) }
      return ok(w.countUnreadable ? {} : { grants: w.countAs ?? w.grants })
    }
    if (req.cmd === 'folder_forget_all') { if (w.onForget !== null) w.front = w.onForget; if (w.forgetFails) return { ok: false }; if (!w.releaseFails) w.grants = 0; return ok(null) }
    if (req.cmd === 'folder_check_root') return w.noKey ? { ok: false } : ok({ ok: true })
    if (req.cmd === 'folder_hash') { const d = readFileSync(file(args.rel)); return ok({ hash: w.hashLies ? sha('other') : sha(d), size: d.length, mode: 0 }) }
    if (req.cmd === 'folder_write') {
      const h = JSON.parse(decodeURIComponent(req.headers['x-risu-folder-args']))
      writeFileSync(file(h.rel), w.writeLies ? Buffer.from('something else') : Buffer.from(args.bodyBase64, 'base64'))
      return ok(null)
    }
    if (req.cmd === 'folder_read_many') return ok({ sha256: w.readLies ? sha('other') : sha(readFileSync(file(args.rels[0]))) })
    if (req.cmd === 'folder_delete') { if (!w.deleteLies) unlinkSync(file(args.rel)); return ok(null) }
    if (req.cmd === 'saf_selftest') return ok({ ok: true })
    return { ok: false }
  }

  // Home stays in the app's page, hidden, while Settings covers it. An open chat takes Home out of the page, and the welcome steps
  // have neither Home nor the main surface. A wide layout has the classic rail, its Settings entry in the rail's menu or, with
  // `menuSideBar`, on the rail; a chat on the new chat screen has the docked sidebar instead. The phone layout has Home's menu.
  // Settings unmounts both sidebars. In a chat the sidebar can be closed, and on the phone layout it starts closed: then only the
  // control that opens it is there (the classic arrow, drawn twice with one of the two not rendered, or the new chat header's
  // back). What the page then says, and which navigation element it presses, is for the guard's own page
  // function, over a page of just these parts.
  const rows = ['data.backup', 'data.restoreFile'].map((id) => `<div data-setting-row="${id}"></div>`).join('')
  const button = (attributes, act) => `<button ${attributes} data-act="${act}"></button>`
  const html = (w, p) => {
    const wide = w.serial === TABLET
    const chat = p.chat && !p.welcome
    const settings = p.shell ? `<div data-part="settings-shell">${p.dataPage ? rows : ''}</div>` : ''
    let side = ''
    const open = p.sidebarOpen ?? wide
    const there = !p.shell && !p.welcome && (chat ? open : wide)
    if (!p.shell && chat && !open) side = p.newChat ? button('data-part="chat-header-back"', 'open-sidebar') : button('data-panel-handle data-zero', 'open-sidebar') + button('data-panel-handle', 'open-sidebar')
    else if (there && chat && p.newChat) side = button('data-part="sidebar-settings"', 'settings')
    else if (there) {
      const entry = `<div data-part="rail-settings" style="display: contents">${button('', 'settings')}</div>`
      const hamburger = button('aria-expanded="false"', 'rail-menu')
      const wrap = `<div data-rail-menu-wrap>${p.railMenu ? entry : ''}</div>`
      const rail = w.menuSideBar ? button('data-part="rail-settings"', 'settings') : w.hamburgerBottom ? `${wrap}${hamburger}` : `${hamburger}${wrap}<div></div>`
      side = `<div data-rail-root>${rail}</div>`
    }
    const menu = !p.shell && !p.welcome && !wide && p.home && !chat
      ? button('data-part="home-menu-button"', 'drawer') + (p.drawer ? button('data-part="home-drawer-settings"', 'settings') : '') : ''
    const home = p.home && !chat ? `<header data-part="home-greeting"></header>${menu}` : ''
    const main = p.welcome ? '' : `<div data-chat-surface style="display: ${p.shell ? 'none' : 'contents'}">${home}</div>`
    return `<body>${settings}${side}${main}</body>`
  }
  const seen = new Map()
  const pageSaid = (w, p) => {
    const key = html(w, p)
    if (!seen.has(key)) {
      const { window } = new JSDOM(key)
      const said = new Function('window', 'document', `return (${tf.pageAgent})`)(window, window.document)({ op: 'look' })
      seen.set(key, { home: said.home, homeShown: said.homeShown, rows: said.rows })
      window.close()
    }
    return seen.get(key)
  }
  // The guard's own press over the model page; every button gets a place of its own. Gives what the pressed element does.
  const NAVIGATION = ['settings', 'menu', 'drawer-settings', 'rail-menu', 'rail-settings', 'open-sidebar']
  const navigate = (w, target) => {
    const { window } = new JSDOM(html(w, w.page))
    const buttons = Array.from(window.document.querySelectorAll('button'))
    window.Element.prototype.getBoundingClientRect = function () {
      const top = buttons.indexOf(this) * 10
      const size = this.hasAttribute('data-zero') ? 0 : 8
      return { left: 0, top, width: size, height: size, right: size, bottom: top + size }
    }
    window.document.elementFromPoint = (x, y) => buttons[Math.floor(y / 10)] ?? null
    let act = null
    window.document.addEventListener('click', (e) => { act = e.target.getAttribute('data-act') })
    const reply = new Function('window', 'document', `return (${tf.pageAgent})`)(window, window.document)({ op: 'press', target })
    window.close()
    return { reply, act }
  }

  function evaluate(c, w, req, run) {
    const p = w.page
    watch(w, run.now())
    if (w.emptyReading && req.op === 'look') return undefined
    if (w.emptyText && req.op === 'has-text') return undefined
    // A 'gap' entry is one reading with no dialog before the next one opens.
    if (req.op === 'look' && p.dialogs[0] === 'gap') {
      p.dialogs = p.dialogs.slice(1)
      return { wide: w.wide, ...pageSaid(w, p), shell: p.shell, mark: p.mark, dialogs: [], leave: p.leave }
    }
    if (req.op === 'look') return { wide: w.wide, ...pageSaid(w, p), shell: p.shell, mark: p.mark, dialogs: [...p.dialogs], leave: p.leave }
    if (req.op === 'press') { const reply = press(w, req.target, run); watch(w, run.now()); return reply }
    if (req.op === 'mark') { p.mark = true; return true }
    if (req.op === 'has-text') return pageSaid(w, p).homeShown && p.texts.includes(req.text)
    if (req.op === 'pick-start') {
      w.pick = { done: false }
      // A folder that is already held is refused.
      if (w.grants > 0) w.pick = { done: true, kind: 'error', canon: null }
      else if (w.onPick !== null) { w.pick = { done: true, kind: w.onPick.kind, canon: w.onPick.kind === 'folder' ? KEY : null }; w.front = w.onPick.front }
      else if (!w.noPicker) { w.front = 'picker'; w.screen = 'tree'; w.pickAlive = true }
      return true
    }
    if (req.op === 'pick-state') return w.pick
    if (req.op === 'invoke') return invoke(c, w, req)
    return null
  }

  // ---- the run ----
  // options: serial, args (the step's own options), lease ('main' or another root's name), request, token, short (ms taken off the
  // lease's least time, so negative is one second less), rules, measured, world (a function that changes the world before the run),
  // files (a function that lays out the case folder), tools.
  function run(step, spec = {}, prior = null) {
    const options = withFaults(spec)
    const serial = options.serial ?? TABLET
    // A lock file of an earlier case must not hold this one.
    rmSync(join(tmp, 'risu-b715'), { recursive: true, force: true })
    // A later step of the same case finds the device as the earlier one left it.
    const c = prior === null ? makeCase() : prior.c
    const w = prior === null ? newWorld(serial, step) : Object.assign(prior.w, { step, dead: false, killAfter: null, hang: null })
    c.args = {}
    const lease = roots[options.lease ?? (serial === TABLET ? 'main' : 'second')]
    const request = options.request ?? { [TABLET]: 'tab1', [NOTE9]: 'note1', [NOTE9B]: 'note2' }[serial]
    const known = lease.leases[request] ?? main.leases.tab1
    // The least time of the reviewed table, whatever table this run is given.
    const limit = tf.RULES.table[step].lease * 1000
    const start = options.spare === undefined ? Date.parse(known.expiresAt) - 1800000 + 1000 : Date.parse(known.expiresAt) - limit - options.spare
    let elapsed = 0, randoms = 0
    const record = { applied: [], calls: [], effects: [], forwards: new Set(), presses: [], line: null, case: c, world: w, newHash: null, slept: 0 }
    record.now = () => start + elapsed + w.clockShift
    const names = prepare(c, w, step, options, record)
    for (const f of options.before) f(w, c)
    const cwd = process.cwd()
    if (w.chdir) process.chdir(c.run)
    for (const { pid, cmd } of w.extraProcs) {
      mkdirSync(join(c.dev, 'proc', pid), { recursive: true })
      writeFileSync(join(c.dev, 'proc', pid, 'cmdline'), `${cmd}\0`)
    }
    Object.assign(names, c.args)
    for (const format of w.oddNames.splice(0)) spawnSync(SH, ['-c', `: > "${fwd(c.sd)}/$(printf '${format}')"`], { env: shEnv(c) })
    if (options.staleForward) record.forwards.add(`tcp:${tf.MEASURED[serial].ports[0]}`)
    const late = [...options.late]
    const lost = () => ({ status: 1, stdout: Buffer.alloc(0), stderr: Buffer.alloc(0) })
    // When a command started, in the step's own time, and the bound it was given; the command then takes `callMs`.
    const timing = (timeout) => {
      const at = elapsed + w.clockShift
      elapsed += w.callMs
      return { at, timeout }
    }
    const adb = (argv, how) => {
      const [flag, target, verb, ...rest] = argv
      // A command for any other device reaches nothing.
      if (flag !== '-s' || target !== serial) return lost()
      // A guard that was killed, or lost its cable, sends nothing more.
      if (w.dead) return lost()
      const timed = timing(how?.timeout)
      if (verb === 'shell') {
        if (w.homeAt !== null && record.now() >= w.homeAt) { w.front = 'home'; w.homeAt = null }
        const script = rest[0]
        record.calls.push({ verb, script, ...timed })
        // A change that happens right before a command: after every earlier reading, before this command's own.
        for (let i = late.length - 1; i >= 0; i--) {
          if (matches(late[i], script)) { late[i].apply(w, c); record.applied.push(late[i].name); late.splice(i, 1) }
        }
        if (w.hang !== null && matches({ at: w.hang }, script)) return { error: { code: 'ETIMEDOUT' }, status: null, stdout: Buffer.alloc(0) }
        const { effects = [], ...r } = runScript(c, w, script, record.now())
        if (w.strayReply !== null && r.stdout !== undefined) r.stdout = Buffer.from(r.stdout.toString('utf8').replace('TF end', `${w.strayReply}\nTF end`))
        // The words of the reply, so a case can read what the device said and not only how the step ended.
        record.calls.at(-1).said = (r.stdout ?? Buffer.alloc(0)).toString('utf8').split('\n').filter((l) => l.startsWith('TF '))
        applyEffects(c, w, effects, record)
        return w.dead ? lost() : r
      }
      record.calls.push({ verb, rest, ...timed })
      const done = { status: 0, stdout: Buffer.alloc(0), stderr: Buffer.alloc(0) }
      const local = (remote) => remote.replace('/data/local/tmp/adbg-tf', c.priv)
      if (verb === 'forward') {
        if (rest[0] === '--remove') record.forwards.delete(rest[1])
        else record.forwards.add(rest[0])
      } else if (verb === 'push') {
        mkdirSync(c.priv, { recursive: true })
        writeFileSync(local(rest[1]), w.badPush ? 'damaged on the way' : readFileSync(rest[0]))
      } else if (verb === 'pull') {
        writeFileSync(rest[1], rest[0].startsWith('/data/app/') ? 'installed apk' : w.badPull ? 'damaged on the way' : readFileSync(local(rest[0])))
      }
      return done
    }
    const net = {
      async getJson(port, path) {
        record.calls.push({ verb: 'http', path, port })
        if (path === '/json/version') return { 'Android-Package': w.pagePackage }
        const pages = Array.from({ length: w.pagePages }, (_, i) => ({ type: 'page', id: `p${i}`, webSocketDebuggerUrl: w.pageUrl ?? `ws://127.0.0.1:${port}/devtools/page/p${i}` }))
        return [...w.extraTargets, ...pages]
      },
      async socket() {
        return {
          async send(method, params, timeout) {
            if (w.dead) return null
            const text = params.expression
            const req = JSON.parse(text.slice(text.lastIndexOf('(/*tf*/') + 7, -1))
            record.calls.push({ verb: 'eval', method, req, gesture: params.userGesture === true, ...timing(timeout) })
            if (w.throwOn !== null && w.throwOn.op === req.op && w.throwOn.target === req.target) throw new TypeError('the link broke')
            return { result: { result: { value: evaluate(c, w, req, record) } } }
          },
          // The link is closed a moment after it is asked to.
          close: () => new Promise((done) => setTimeout(() => { record.closed = true; done() }, 50)),
        }
      },
    }
    const argv = [step]
    const given = { '--serial': serial, '--log': c.log, '--lease': request, '--token': options.token ?? TOKEN, ...names }
    for (const [k, v] of Object.entries(given)) argv.push(k, v)
    const logged = []
    const ctx = {
      opts: argv, sep: -1, serial, log: c.log,
      logLine: (l) => logged.push(l),
      die: (code, message) => { record.die = message; throw new Exit(code) },
      spawnAdb: adb,
      // `grant` changes single fields of what the real controller answers: a lease that is wrong in one thing only.
      controller: { ctl: options.grant === undefined ? ctl : { leaseGrant: (a) => ({ ...ctl.leaseGrant(a), ...options.grant }) }, root: lease.dir },
      ...shared,
      rules: options.rules, measured: options.measured, net,
      now: record.now,
      sleep: async (ms) => { elapsed += ms; record.slept += ms },
      random: () => (++randoms).toString(16).padStart(16, '0'),
      print: (l) => { record.line = l; record.closedFirst = record.closed === true },
      exit: (code) => { throw new Exit(code) },
      guardDir,
      tools: options.tools ?? {
        ready: () => !w.noTools,
        badging: () => {
          // The source file changes once the guard has read its own copy.
          if (w.swapSrc) writeFileSync(join(c.run, 'new.apk'), 'another apk')
          return w.badging ?? `package: name='${APP}' versionCode='10' versionName='1'\napplication-label:'RisuTanium Measure'\n`
        },
        certs: (apk) => (apk.endsWith('installed.apk') ? w.certsInstalled : w.certs) ?? `Signer #1 certificate SHA-256 digest: ${CERT}\n`,
      },
    }
    return tf.run(ctx).finally(() => process.chdir(cwd)).then(
      () => { throw new Error('the step returned without an exit') },
      (e) => {
        if (!(e instanceof Exit)) throw e
        record.exit = e.code
        record.log = logged
        record.left = leftovers(c)
        const rest = options.then ?? []
        if (rest.length > 0) {
          const [next, ...later] = rest
          return run(next.step, { ...next, serial, then: later, keep: options.keep }, { c, w }).then((after) => {
            record.next = [after, ...(after.next ?? [])]
            delete after.next
            return record
          })
        }
        if (options.keep !== true) { try { rmSync(c.dir, { recursive: true, force: true }) } catch { /* left for the final removal */ } }
        return record
      })
  }

  const leftovers = (c) => {
    const list = (d) => { try { return readdirSync(d).sort() } catch { return [] } }
    const text = (p) => { try { return readFileSync(p, 'utf8') } catch { return null } }
    const hashes = Object.fromEntries(list(c.sd).map((n) => [n, text(join(c.sd, n)) === null ? null : sha(text(join(c.sd, n)))]))
    return { priv: list(c.priv), folder: list(c.sd), run: list(c.run), owned: text(join(c.priv, 'owned')), hashes }
  }

  // What each step needs to be there: its own earlier file, a source file, and the fixed names the picker fixtures carry.
  function prepare(c, w, step, options, record) {
    const extra = {}
    const first = '0000000000000001'
    if (step === 'import' || step === 'get' || step === 'rm') {
      const name = options.name ?? '00000000000000ff-in.bin'
      writeFileSync(join(c.sd, name), 'synthetic backup')
      mkdirSync(c.priv, { recursive: true })
      appendFileSync(join(c.priv, 'owned'), `${name} ${sha('synthetic backup')} tab0\n`)
      extra['--name'] = name
      w.row = name
      w.marker = `${first}-mk.txt`
    }
    if (step === 'save') {
      const format = options.format ?? 'bin'
      extra['--format'] = format
      w.row = `local-${DAY}.${format}`
      w.marker = `${first}-mk.txt`
    }
    if (step === 'grant') w.marker = `${first}-mk.txt`
    if (step === 'put') {
      const src = join(c.run, 'src.bin')
      writeFileSync(src, 'synthetic backup')
      Object.assign(extra, { '--src': src, '--as': 'in.bin' })
    }
    if (step === 'install') {
      const apk = join(c.run, 'new.apk')
      writeFileSync(apk, 'synthetic apk')
      record.newHash = sha('synthetic apk')
      Object.assign(extra, { '--src': apk, '--expect-sha256': record.newHash })
    }
    if (step === 'check') {
      extra['--mark'] = 'TF 0123abcd'
      w.page.texts.push('TF 0123abcd')
    }
    Object.assign(extra, options.args ?? {})
    return extra
  }

  const close = () => { try { rmSync(root, { recursive: true, force: true }) } catch { /* a busy handle leaves a temp folder behind */ } }
  return { run, close, tf, stateFiles, newWorld, shell: SH }
}
