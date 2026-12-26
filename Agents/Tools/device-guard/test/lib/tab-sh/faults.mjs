// Named changes to a case, so a case is plain data. A fault is 'name' or ['name', argument]. `spec.faults` apply before the run;
// `spec.late` entries are {fault, at, nth} and apply right before the nth device command of that kind.
import { appendFileSync, mkdirSync, renameSync, rmSync, symlinkSync, truncateSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

const MAIN_APP = 'io.github.yor42.risutanium'

// How each kind of device command reads in the script the guard sends.
const KINDS = {
  stop: /am force-stop /,
  open: /am start -n /,
  install: /pm install /,
  tap: /input tap /,
  dump: /uiautomator dump /,
  page: /then\nsay ok 0\nfi/,
  marker: /set -C; printf /,
  put: /then cp '[^']*xfer' /,
  fetch: /mkpriv\ncp /,
  mkdir: /then mkdir /,
  remove: /\nown_rm_all\n|\nown_rm [0-9a-z]/,
  export: /rec_set local-[0-9]+\.[a-z]+ pending/,
  debtwrite: /> '[^']*\/debt'\nif/,
  size: /say size \$\(stat -c %s/,
  any: /./,
  // A command that removes a file of the test folder under its recorded hash.
  clear: /\nown_rm_all\n|\nown_rm [0-9a-z]|\nrm -f '[^'\n]*RisuSafSelftest/,
}
export function matches(late, script) {
  if (!KINDS[late.at].test(script)) return false
  late.seen = (late.seen ?? 0) + 1
  return late.seen === (late.nth ?? 1)
}

const folderAway = (c) => rmSync(c.sd, { recursive: true, force: true })
// The folder moves aside and a junction takes its place.
const junction = (from) => {
  const elsewhere = `${from}-elsewhere`
  renameSync(from, elsewhere)
  symlinkSync(elsewhere, from, 'junction')
}
const priv = (c, name, text) => { mkdirSync(c.priv, { recursive: true }); writeFileSync(join(c.priv, name), text) }

// The place a case file goes: the test folder, the run folder of the PC, or the guard's own folder on the device.
const placed = (c, where, name) => {
  if (where === 'priv') mkdirSync(c.priv, { recursive: true })
  return join({ sd: c.sd, run: c.run, priv: c.priv }[where], name)
}

// Each is (world, case, argument).
const WORLD = {
  // ---- files of the case ----
  file: (w, c, { where = 'sd', name, text = 'not ours' }) => writeFileSync(placed(c, where, name), text),
  // Lines added to the ownership record.
  owned: (w, c, text) => appendFileSync(placed(c, 'priv', 'owned'), text),
  // A name Windows cannot hold is made by the shell itself; `format` is a printf format.
  'odd-name': (w, c, format) => { w.oddNames.push(format) },
  // Another source file for `put`: `size` makes it that long, `kind` makes a link or a folder instead of a file.
  'put-src': (w, c, { name, size, kind, where = 'run' }) => {
    const path = where === 'run' ? join(c.run, name) : join(c.dir, name)
    if (kind === 'link') { mkdirSync(`${path}-target`); symlinkSync(`${path}-target`, path, 'junction') } else {
      writeFileSync(path, 'synthetic backup')
      if (size !== undefined) truncateSync(path, size)
    }
    c.args['--src'] = path
  },
  // A link in the test folder that leads to a folder elsewhere.
  'link-entry': (w, c, name) => {
    mkdirSync(join(c.dir, `elsewhere-${name}`))
    symlinkSync(join(c.dir, `elsewhere-${name}`), join(c.sd, name), 'junction')
  },
  // A source named by its drive alone, which Windows reads from the folder the guard was started in.
  'drive-src': (w, c, { name, option }) => {
    writeFileSync(join(c.run, name), 'synthetic apk')
    c.args[option] = `${c.run.slice(0, 2)}${name}`
    w.chdir = true
  },
  // ---- what the person or the app does ----
  set: (w, c, values) => Object.assign(w, structuredClone(values)),
  clock: (w, c, ms) => { w.clockShift += ms },
  // A person closes the picker or the Allow question; with `allow` they press Allow first.
  'close-picker': (w, c, allow) => {
    if (allow === true && w.screen === 'allow' && w.running && w.pickAlive) w.grants = 1
    w.front = 'home'
    w.screen = null
  },
  // Changes to the dump of one screen: `[from, to, all]` over the fixture text.
  'edit-dump': (w, c, { screen, edits }) => { w.dumpEdits.push({ screen, edits }) },
  // The dump of this screen comes from another device's or another screen's fixture.
  'swap-dump': (w, c, { screen, fixture }) => { w.dumpSwap[screen] = fixture },
  'content': (w, c, { name, text }) => writeFileSync(join(c.sd, name), text),
  dark: (w) => { w.awake = 'INTERACTIVE_STATE_SLEEP' },
  'unread-awake': (w) => { w.awake = null },
  lockset: (w) => { w.lockDisabled = 'false' },
  'unread-lockset': (w) => { w.lockDisabled = 'weird' },
  showing: (w) => { w.showing = 'true' },
  'unread-showing': (w) => { w.showing = null },
  keyguard: (w) => { w.keyguard = 'true' },
  'unread-keyguard': (w) => { w.keyguard = null },
  front: (w, c, word) => { w.front = word },
  popup: (w) => { w.windows3 = 2; w.windows4 = 2 },
  split: (w) => { w.windows3 = 2; w.windows4 = 2 },
  windows3: (w, c, n) => { w.windows3 = n },
  windows4: (w, c, n) => { w.windows4 = n },
  orientation: (w) => { w.wide = !w.wide },
  reader: (w) => { w.reader = '1' },
  'folder-missing': (w, c) => folderAway(c),
  'folder-file': (w, c) => { folderAway(c); writeFileSync(c.sd, 'a file') },
  'folder-link': (w, c) => junction(c.sd),
  'folder-path': (w, c) => junction(dirname(c.sd)),
  foreign: (w, c) => writeFileSync(join(c.sd, 'stranger.txt'), 'not ours'),
  'main-page': (w) => { w.pagePackage = MAIN_APP },
  'stop-leaves-picker': (w) => { w.stopFront = 'picker' },
  'stop-fails': (w) => { w.stopWorks = false },
  'no-picker': (w) => { w.noPicker = true },
  'bad-dump': (w) => { w.badDump = true },
  'forget-fails': (w) => { w.forgetFails = true },
  'on-press': (w, c, what) => { w.onPress.push(what) },
  'on-pick': (w, c, what) => { w.onPick = what },
  'tap-front': (w, c, word) => { w.tapFront = word },
  hang: (w, c, kind) => { w.hang = kind },
  'still-loading': (w) => { w.stillLoading = true },
  'not-home': (w) => { w.page.home = false },
  // The model names its files by a count that starts again with each step, the real guard by chance: an earlier step's marker goes first.
  'marker-gone': (w, c) => rmSync(join(c.sd, '0000000000000001-mk.txt'), { force: true }),
  'chat-open': (w) => { w.chat = true; w.page.chat = true },
  'new-chat': (w) => { w.chat = true; w.newChat = true; Object.assign(w.page, { chat: true, newChat: true }) },
  'sidebar-closed': (w) => { w.sidebarClosed = true; w.page.sidebarOpen = false },
  welcome: (w) => { w.welcome = true; w.page.welcome = true },
  debt: (w, c) => priv(c, 'debt', 'tab0 earlier\n'),
  'debt-is-folder': (w, c) => mkdirSync(join(c.priv, 'debt'), { recursive: true }),
  lock: (w, c) => { mkdirSync(join(process.env.TEMP, 'risu-b715'), { recursive: true }); writeFileSync(join(process.env.TEMP, 'risu-b715', 'device-tabs9.lock'), 'held') },
}

// Faults that are options of the run itself rather than changes of the device. `serial` picks the request.
const OPTIONS = {
  'lease-none': () => ({ request: 'nobody' }),
  'lease-token': () => ({ token: 'another-token-0123456789' }),
  'lease-other-pool': (serial) => ({ request: serial === 'R54WA00L3WH' ? 'note1' : 'tab1', lease: 'main' }),
  'lease-ports': () => ({ lease: 'ports' }),
  'lease-lapsed': () => ({ lease: 'lapsed' }),
  // One second less than the step's least time, and exactly that time.
  'lease-short': () => ({ spare: -1000 }),
  'lease-exact': () => ({ spare: 0 }),
  'lease-unreadable': () => ({ lease: 'corrupt' }),
  reset: () => ({ lease: 'reset' }),
  'grant-pool': () => ({ grant: { pool: 'note9' } }),
  'grant-member': () => ({ grant: { serial: '29f3cde9193f7ece' } }),
  'stale-forward': () => ({ staleForward: true }),
}

export function withFaults(spec) {
  const options = { ...spec, before: [], late: [] }
  const named = (f) => (Array.isArray(f) ? f : [f])
  const change = (name, arg) => {
    if (!Object.hasOwn(WORLD, name)) throw new Error(`unknown fault ${name}`)
    return (w, c) => WORLD[name](w, c, arg)
  }
  for (const f of spec.faults ?? []) {
    const [name, arg] = named(f)
    if (Object.hasOwn(OPTIONS, name)) Object.assign(options, OPTIONS[name](spec.serial ?? 'R54WA00L3WH'))
    else options.before.push(change(name, arg))
  }
  for (const l of spec.late ?? []) {
    const [name, arg] = named(l.fault)
    options.late.push({ name, at: l.at, nth: l.nth, apply: change(name, arg) })
  }
  return options
}
