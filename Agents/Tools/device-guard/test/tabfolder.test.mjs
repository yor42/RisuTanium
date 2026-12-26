// @vitest-environment node
// `adbg.mjs tabfolder <step>` (#2928, layer B), with no device. The device script runs in a real `sh` with the stand-ins of lib/tab-sh; the
// DevTools page, the screen and the app are a model; the lease checks use the real controller on a temporary root. Cases run in several
// processes (lib/tab-sh/pool.mjs). Every expected table below is typed by hand from the reviewed plan and is never read from the guard.
// TABFOLDER_GUARD_DIR names another device-guard folder (a scratch copy of a tree) to test instead of this one.
// TABFOLDER_MUTANT_LOG names a file that GT2 writes its mutant table into.
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'
import { createPool } from './lib/tab-sh/pool.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const GUARD_DIR = resolve(process.env.TABFOLDER_GUARD_DIR || resolve(here, '..'))
const tf = await import(/* @vite-ignore */ pathToFileURL(join(GUARD_DIR, 'tabfolder.mjs')).href)

const TABLET = 'R54WA00L3WH'
const NOTE9 = '29f3cde9193f7ece'
const NOTE9B = '2ac80128013f7ece'
const APP = 'io.github.yor42.risutanium.measure'
const LONG = 3600000

let pool
beforeAll(() => { pool = createPool(GUARD_DIR) })
afterAll(async () => { await pool.close() }, 120000)

// ==== the literal copy ====
const STEPS = ['start', 'install', 'put', 'import', 'save', 'grant', 'get', 'rm', 'workspace', 'check', 'end']
const PICKER_STEPS = ['import', 'save', 'grant']
const HOME_APP = ['home', 'app']
const row = (lease, debt, opening, stop, open, page, install, dump, tap, reader, folder, foreign, orientation, binding, forward) =>
  ({ lease, debt, reset: debt, opening, stop, open, page, install, dump, tap, reader, folder, foreign, orientation, binding, forward })
const NO = 'none'
const TABLE = {
  //            lease debt       opening   stop      open      page     install   dump        tap         reader folder foreign orientation  binding forward
  start: row(120, 'allowed', HOME_APP, HOME_APP, ['home'], ['app'], NO, NO, NO, NO, 'yes', '94', NO, 'yes', 'yes'),
  install: row(300, 'refused', HOME_APP, NO, NO, NO, HOME_APP, NO, NO, NO, NO, NO, NO, NO, NO),
  put: row(120, 'refused', HOME_APP, NO, NO, NO, NO, NO, NO, NO, 'yes', '94', NO, NO, NO),
  import: row(240, 'refused', ['app'], NO, NO, ['app'], NO, ['picker'], ['picker'], 'on', 'yes', '94', 'landscape', 'yes', 'yes'),
  save: row(240, 'refused', ['app'], NO, NO, ['app'], NO, ['picker'], ['picker'], 'on', 'yes', '94', 'landscape', 'yes', 'yes'),
  grant: row(150, 'refused', ['app'], NO, NO, ['app'], NO, ['picker'], ['picker'], 'on', 'yes', '94', 'landscape', 'yes', 'yes'),
  get: row(120, 'refused', HOME_APP, NO, NO, NO, NO, NO, NO, NO, 'yes', NO, NO, NO, NO),
  rm: row(60, 'refused', HOME_APP, NO, NO, NO, NO, NO, NO, NO, 'yes', NO, NO, NO, NO),
  workspace: row(240, 'refused', ['app'], NO, NO, ['app'], NO, NO, NO, NO, 'yes', '94', NO, 'yes', 'yes'),
  check: row(60, 'refused', ['app'], NO, NO, NO, NO, NO, NO, NO, NO, NO, NO, 'yes', 'yes'),
  end: row(120, 'refused', HOME_APP, HOME_APP, NO, NO, NO, NO, NO, NO, 'yes', NO, NO, NO, 'remove'),
}
const READY = ['awake', 'lockset', 'showing', 'keyguard', 'front', 'windows3', 'windows4']
const LEASE_PARTS = ['live', 'pool', 'member', 'ports', 'time-left', 'reset', 'lock']
const FOLDER_PARTS = ['directory', 'link', 'resolved']
const STOP = { idle: false, sent: true, seen: true, asked: false, closed: false }
const move = (from, on, to, steps) => ({ from, on, to, steps })
const MOVES = [
  move(['idle'], 'open', 'sent', ['import']),
  move(['idle'], 'open', 'sent', ['save']),
  move(['idle'], 'open', 'sent', ['grant']),
  move(['asked'], 'continue', 'sent', ['save']),
  move(['sent'], 'picker', 'seen', ['import', 'save', 'grant']),
  move(['asked'], 'picker', 'seen', ['save']),
  move(['sent'], 'after-question', 'asked', ['save']),
  move(['seen'], 'app', 'closed', ['import']),
  move(['seen'], 'app', 'closed', ['save']),
  move(['sent', 'seen'], 'after-folder', 'closed', ['grant']),
  move(['sent', 'seen'], 'after-cancelled', 'closed', ['grant']),
]
const WORDS = {
  0: ['done', 'undone', 'present', 'absent'],
  1: [null],
  2: [null],
  4: ['adb', 'model', 'folder', 'file', 'apk', 'app-missing', 'build', 'toolbox', 'debt-write', 'exports-present', 'workspace'],
  5: [null],
  6: ['element', 'question', 'app-error', 'not-home', 'update-offer', 'picker', 'time'],
  85: ['owed', 'app-running', 'install-open', 'leftover'],
  87: ['lease', 'time-left', 'lock', 'reset-owed', 'debt', 'hold'],
  88: ['closed', 'tool', 'count', 'folder-key', 'lease-state', 'wifi-record'],
  90: [null],
  93: ['dark', 'locked', 'lock-set', 'front', 'windows', 'orientation', 'screen-reader', 'unread', 'unread lock-set'],
  94: [null],
  96: [null],
}
const tabletValues = { pool: 'tabs9', ports: [6400, 6409], picker: 'com.google.android.documentsui', pickerWord: 'gdocs', windows: ['windows3', 'windows4'], size: [2960, 1848], orientation: 'landscape', needles: 'tablet', homeWaitMs: 5000, lock: true }
const note9Values = (ports) => ({ pool: 'note9', ports, picker: 'com.android.documentsui', pickerWord: 'adocs', windows: ['windows4'], size: [1080, 2094], orientation: 'portrait', needles: 'note9', homeWaitMs: 5000, lock: false })
const MEASURED = { [TABLET]: tabletValues, [NOTE9]: note9Values([6270, 6309]), [NOTE9B]: note9Values([6310, 6329]) }
const GOOD_WORD = { check: 'present' }
const goodWord = (step) => GOOD_WORD[step] ?? 'done'

// ==== reading a run ====
const bodyOf = (script) => {
  const at = script.indexOf('\n', script.lastIndexOf('reader_off() {'))
  return script.slice(at + 1).replace(/finish_out\n$/, '').trim()
}
const ABORT = `am force-stop ${APP} >/dev/null && say sent 0`
function kindOf(call) {
  if (call.verb === 'forward') return call.rest[0] === '--remove' ? 'forward-remove' : 'forward'
  if (call.verb === 'eval') return `eval:${call.req.op}`
  if (call.verb === 'http') return `http:${call.path}`
  if (call.verb !== 'shell') return call.verb
  const body = bodyOf(call.script)
  if (body === ABORT) return 'abort'
  if (body.includes('say left ')) return 'clean'
  if (body.includes('say debt ')) return 'debt'
  if (/^if ready [^\n]*; then say ok 0; fi$/.test(body)) return 'opening'
  if (/^if ready [^\n]*; then\nsay ok 0\nfi$/.test(body)) return 'page-check'
  if (body === 'if folder_ok; then\n:\nfi') return 'folder'
  if (body.includes('say foreign ')) return 'foreign'
  if (body.includes('am force-stop')) return 'stop'
  if (body.includes('am start')) return 'open'
  if (body.includes('pm install')) return 'install'
  if (body.includes('input tap')) return 'tap'
  if (body.includes('uiautomator dump')) return 'dump'
  return 'command'
}
const CLEANUP = ['clean', 'forward-remove']
const work = (r) => r.calls.map(kindOf).filter((k) => !CLEANUP.includes(k))
const parse = (r) => {
  const m = (r.line ?? '').match(/^tabfolder (\S+) exit=(\d+)(?: word=(.*?))?(?= count=| place=| after=| name=| debt=|$)(.*)$/)
  if (m === null) return { code: r.exit, word: null, fields: {} }
  const fields = Object.fromEntries([...m[4].matchAll(/ (\w+)=(\S+)/g)].map((f) => [f[1], f[2]]))
  return { code: Number(m[2]), word: m[3] ?? null, fields }
}
const stopped = (r) => r.calls.some((c) => kindOf(c) === 'abort')
const folderWord = (r) => r.calls.flatMap((c) => c.said ?? []).filter((l) => l.startsWith('TF folder ')).map((l) => l.slice(10)).at(-1) ?? null

// Problems that hold for every run (GT5).
function always(r, step, serial = TABLET) {
  const bad = []
  const { code, word } = parse(r)
  if (!Object.hasOwn(WORDS, code) || !WORDS[code].includes(word)) bad.push(`exit ${code} word ${word} is outside the closed list`)
  if (JSON.stringify([r.line, r.die, r.log]).includes('tftoken-0123456789abcdef')) bad.push('the lease token is in a log line or the output')
  if (r.forwards.length > 0) bad.push(`a forward is left: ${r.forwards}`)
  const port = `tcp:${MEASURED[serial].ports[0]}`
  const kinds = r.calls.map(kindOf)
  const added = kinds.indexOf('forward')
  if (added >= 0 && !(kinds[added - 1] === 'forward-remove' && r.calls[added - 1].rest[1] === port)) bad.push('a forward was added without removing a leftover one first')
  const scratch = r.left.priv.filter((n) => ['raw.xml', 'list.xml', 'save.xml', 'in.apk', 'xfer'].includes(n))
  if (scratch.length > 0) bad.push(`scratch left in PRIV: ${scratch}`)
  if (word === 'owed' && !r.left.priv.includes('debt')) bad.push('owed with no debt file')
  return bad
}

// ==== GT1: the faults ====
const but = (...names) => STEPS.filter((s) => !names.includes(s))
// `where` says how far a refused run may have gone: the list of work before the failed check, or the last piece of work before clean-up.
const refuse = (code, word, where) => ({ code, word, where })
const NONE = { exact: [] }
const READINGS = { exact: ['debt', 'opening'] }
const lease = (code, word) => () => refuse(code, word, NONE)
const ready = (word) => () => refuse(93, word, READINGS)
const only = (steps, expectation) => (step) => (steps.includes(step) ? expectation(step) : null)
const GOOD = () => null
const folderRefusal = (folder) => only(but('install', 'check'), (step) => ({ code: 4, word: 'folder', where: { last: 'folder' }, folder }))
const FAULTS = {
  'lease-none': lease(87, 'lease'),
  'lease-token': lease(87, 'lease'),
  'lease-other-pool': lease(87, 'lease'),
  'lease-ports': lease(87, 'lease'),
  'grant-pool': lease(87, 'lease'),
  'grant-member': lease(87, 'lease'),
  'lease-lapsed': lease(87, 'lease'),
  'lease-short': lease(87, 'time-left'),
  'lease-exact': GOOD,
  lock: lease(87, 'lock'),
  'lease-unreadable': lease(88, 'lease-state'),
  debt: (step) => (step === 'start' ? { code: 0, word: 'undone', debt: 'none' } : refuse(87, 'debt', { exact: ['debt'] })),
  reset: only(but('start'), () => refuse(87, 'reset-owed', NONE)),
  dark: ready('dark'),
  showing: ready('locked'),
  keyguard: ready('locked'),
  lockset: ready('lock-set'),
  'unread-awake': ready('unread'),
  'unread-lockset': ready('unread lock-set'),
  'unread-showing': ready('unread'),
  'unread-keyguard': ready('unread'),
  'front:none': ready('unread'),
  'front:shade': ready('front'),
  'front:other': ready('front'),
  'front:picker': ready('front'),
  'front:home': only(['import', 'save', 'grant', 'workspace', 'check'], ready('front')),
  'front:app': GOOD,
  popup: ready('windows'),
  split: ready('windows'),
  'windows3:0': ready('unread'),
  'windows3:2': ready('windows'),
  'windows4:0': ready('unread'),
  'windows4:2': ready('windows'),
  orientation: only(PICKER_STEPS, () => refuse(93, 'orientation', { last: 'eval:look' })),
  reader: only(PICKER_STEPS, ready('screen-reader')),
  'folder-missing': folderRefusal('missing'),
  'folder-file': folderRefusal('file'),
  'folder-link': folderRefusal('link'),
  'folder-path': folderRefusal('path'),
  foreign: only(['start', 'put', 'import', 'save', 'grant', 'workspace'], () => ({ code: 94, word: null, where: { last: 'foreign' }, count: '1' })),
  'main-page': only(['start', 'import', 'save', 'grant', 'workspace', 'check'], () => ({ code: 96, word: null, where: { last: 'http:/json' } })),
}
const named = (name) => {
  const [fault, arg] = name.split(':')
  if (arg === undefined) return fault
  return [fault, /^\d+$/.test(arg) ? Number(arg) : arg]
}
// The clean reading of one run against what the plan says about this step and fault.
function judge(r, step, expectation, serial = TABLET) {
  const bad = always(r, step, serial)
  const got = parse(r)
  if (expectation === null) {
    if (got.code !== 0 || got.word !== goodWord(step)) bad.push(`expected a good run, got ${got.code} ${got.word}`)
    return bad
  }
  if (got.code !== expectation.code || got.word !== expectation.word) bad.push(`expected ${expectation.code} ${expectation.word}, got ${got.code} ${got.word}`)
  if (expectation.count !== undefined && got.fields.count !== expectation.count) bad.push(`count ${got.fields.count}`)
  // Something foreign in the folder ends the step before any press, dump or tap.
  if (expectation.code === 94 && (changes(r) > 0 || r.effects.some((e) => /^(input tap|uiautomator)/.test(e)))) bad.push('something was pressed, dumped or tapped')
  if (expectation.debt !== undefined && got.fields.debt !== expectation.debt) bad.push(`debt ${got.fields.debt}`)
  if (expectation.folder !== undefined && folderWord(r) !== expectation.folder) bad.push(`the device said folder ${folderWord(r)}, not ${expectation.folder}`)
  const done = work(r)
  const where = expectation.where
  if (where?.exact !== undefined && done.join() !== where.exact.join()) bad.push(`left the PC: ${done.join()}, expected ${where.exact.join() || 'nothing'}`)
  if (where?.last !== undefined && done.at(-1) !== where.last) bad.push(`work after the failed check: ${done.slice(-4).join()}`)
  return bad
}

const gt1 = (step, fault, rules, serial = TABLET) => pool.run(step, { serial, faults: [named(fault)], rules })
  .then((record) => ({ record, problems: judge(record, step, FAULTS[fault](step), serial) }))

// ==== GT3: a reading changes right before an effect ====
const PART_FAULTS = [['dark', 'dark'], ['lockset', 'lock-set'], ['showing', 'locked'], ['keyguard', 'locked'], [['front', 'other'], 'front'], [['windows3', 2], 'windows'], [['windows4', 2], 'windows']]
// {step, at, nth, stop: whether the state table closes the app there, place: the word of `grant` after the debt}
const point = (step, at, nth = 1, stop = false, more = {}) => ({ step, at, nth, stop, ...more })
const EFFECTS = [
  point('start', 'stop'), point('start', 'open'), point('start', 'page', 1, false, { faults: ['debt'] }),
  point('install', 'install'),
  // The page's presses in order: the way to Settings (five presses from Home in this world, through the classic rail's menu), the Data
  // page, the row, then the two Yes; in `save` the row, the format, Start and Continue.
  ...[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => point('import', 'page', n)),
  point('import', 'dump', 1, true, { reader: true }), point('import', 'tap', 1, true, { reader: true }),
  ...[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => point('save', 'page', n)),
  point('save', 'dump', 1, true, { reader: true }), point('save', 'tap', 1, true, { reader: true }),
  point('grant', 'page', 1, false, { place: 'drop' }), point('grant', 'page', 2, false, { place: 'folder-screen' }),
  point('grant', 'dump', 1, true, { place: 'folder-screen', reader: true }), point('grant', 'tap', 1, true, { place: 'folder-screen', reader: true }),
  point('grant', 'dump', 2, true, { place: 'allow-screen', reader: true }), point('grant', 'tap', 2, true, { place: 'allow-screen', reader: true }),
  point('workspace', 'page', 1), point('workspace', 'page', 2), point('workspace', 'page', 3), point('workspace', 'page', 4),
  point('end', 'stop'),
]
const WRITES = [
  point('start', 'remove'), point('start', 'mkdir'), point('put', 'put'), point('import', 'marker'), point('save', 'marker'), point('grant', 'marker'),
  point('get', 'fetch'), point('rm', 'remove'), point('workspace', 'put'), point('end', 'remove'),
]
const effectCases = () => EFFECTS.flatMap((p) => {
  const parts = p.reader ? [...PART_FAULTS, ['reader', 'screen-reader']] : PART_FAULTS
  const cases = parts.map(([fault, word]) => ({ ...p, fault, word }))
  // After a stop, once home and once still the picker.
  if (p.stop) cases.push({ ...p, fault: ['front', 'other'], word: 'front', after: 'picker' })
  return cases
})
// What must not have happened: the effect's own stand-in, or the page's press or call.
const effectsSent = (r, kind) => r.effects.filter((e) => ({ stop: /^am force-stop/, open: /^am start/, install: /^pm install/, tap: /^input tap/, dump: /^uiautomator/ })[kind].test(e)).length
const changes = (r) => r.calls.filter((c) => c.verb === 'eval' && (c.req.op === 'press' || c.req.op === 'pick-start' || (c.req.op === 'invoke' && ['folder_forget_all', 'folder_write', 'folder_delete', 'saf_selftest'].includes(c.req.cmd)))).length
function judgeEffect(r, c) {
  const bad = always(r, c.step)
  const got = parse(r)
  const want = c.place === undefined ? { code: 93, word: c.word } : { code: 85, word: 'owed' }
  if (got.code !== want.code || got.word !== want.word) bad.push(`expected ${want.code} ${want.word}, got ${got.code} ${got.word}`)
  if (c.place !== undefined && got.fields.place !== c.place) bad.push(`place ${got.fields.place}, expected ${c.place}`)
  if (r.applied.length !== 1) bad.push('the change before the effect was never made')
  if (c.at !== 'page' && effectsSent(r, c.at) !== c.nth - 1) bad.push(`${c.at} was sent ${effectsSent(r, c.at)} times`)
  if (c.at === 'page') {
    const last = r.calls.map(kindOf).lastIndexOf('page-check')
    if (changes({ calls: r.calls.slice(last) }) !== 0) bad.push('the page got a press or call after the failed check')
  }
  if (stopped(r) !== c.stop) bad.push(`abort stop ${stopped(r)}, the state table says ${c.stop}`)
  const after = c.stop ? (c.after ?? 'home') : undefined
  if (got.fields.after !== after) bad.push(`after=${got.fields.after}, expected ${after}`)
  if (c.step === 'start' && got.fields.debt !== (c.faults?.includes('debt') ? 'owed' : 'none')) bad.push(`debt=${got.fields.debt}`)
  return bad
}
const effectSpec = (c, rules) => ({
  faults: [...(c.faults ?? []), ...(c.after === 'picker' ? ['stop-leaves-picker'] : [])],
  late: [{ fault: c.fault, at: c.at, nth: c.nth }],
  rules,
})
const gt3 = (c, rules) => pool.run(c.step, effectSpec(c, rules)).then((record) => ({ record, problems: judgeEffect(record, c) }))
const gt3Write = (p, rules) => pool.run(p.step, { late: [{ fault: 'folder-link', at: p.at, nth: p.nth }], rules }).then((record) => {
  const problems = always(record, p.step)
  const got = parse(record)
  if (got.code !== 4 || got.word !== 'folder') problems.push(`expected 4 folder, got ${got.code} ${got.word}`)
  if (record.applied.length !== 1) problems.push('the folder was never swapped')
  if (folderWord(record) !== 'link') problems.push(`the device said folder ${folderWord(record)}`)
  return { record, problems }
})

// ==== GT5: one time limit per step, and a leftover forward ====
const LIMITS = {
  start: [{ faults: ['still-loading'] }, 6, 'time'],
  install: [{ faults: [['hang', 'install']] }, 85, 'install-open'],
  put: [{ faults: [['hang', 'put']] }, 4, 'adb'],
  import: [{ faults: ['no-picker'] }, 6, 'time'],
  save: [{ faults: ['no-picker'] }, 6, 'time'],
  grant: [{ faults: ['no-picker'] }, 85, 'owed'],
  get: [{ faults: [['hang', 'fetch']] }, 4, 'adb'],
  rm: [{ faults: [['hang', 'remove']] }, 4, 'adb'],
  workspace: [{ faults: [['hang', 'put']] }, 4, 'adb'],
  check: [{ faults: ['not-home'] }, 6, 'not-home'],
  end: [{ faults: ['stop-fails'] }, 85, 'app-running'],
}
const stale = (step, rules) => pool.run(step, { faults: ['stale-forward'], rules }).then((record) => {
  const problems = always(record, step)
  if (parse(record).code !== 0) problems.push(`expected a good run, got ${parse(record).code}`)
  return { record, problems }
})

// ==== GT6 (b): the failure points of the acceptance list ====
const at = (fault, kind, nth) => ({ fault, at: kind, nth })
const press = (what) => ['on-press', what]
const app = ['front', 'app'], other = ['front', 'other']
const RTB = { format: 'rtb' }
// [row, what it says, step, spec, code, word, closed by the guard]
const ACCEPTANCE = [
  ['1', 'import: the second Yes refused by the ready check', 'import', { late: [at(other, 'page', 9)] }, 93, 'front', false],
  ['2', 'the second Yes sent, picker not up yet, front app', 'import', { faults: ['no-picker'] }, 6, 'time', true],
  ['3', 'picker read, now another app', 'import', { late: [at(other, 'dump')] }, 93, 'front', true],
  ['4', 'picker read, now unreadable', 'import', { late: [at(['front', 'none'], 'dump')] }, 93, 'unread', true],
  ['5', 'picker in front, a proof fails', 'import', { faults: ['bad-dump'] }, 6, 'picker', true],
  ['6', 'import: picker read, closed with Back, front app', 'import', { late: [at(app, 'dump')] }, 93, 'front', false],
  ['6 save', 'save: picker read, closed with Back, front app', 'save', { late: [at(app, 'dump')] }, 93, 'front', false],
  ['7', 'save: Start refused by the ready check', 'save', { late: [at(other, 'page', 9)] }, 93, 'front', false],
  ['8', 'Start sent, app still collecting, front app', 'save', { faults: ['no-picker'], format: 'rtb' }, 6, 'time', true],
  ['9', 'error dialog, picker never read, front app', 'save', { faults: [press({ target: 'start', dialogs: ['error'] })] }, 6, 'app-error', true],
  ['10', 'its own question, another app', 'save', { ...RTB, faults: [press({ target: 'start', dialogs: ['question'], front: 'other' })] }, 6, 'question', false],
  ['11', 'another question, picker in front', 'save', { ...RTB, faults: [press({ target: 'start', dialogs: ['question'], front: 'picker' })] }, 6, 'question', true],
  ['12', 'the picker read, now the notification panel', 'save', { ...RTB, late: [at(['front', 'shade'], 'dump')] }, 93, 'front', true],
  ['13 read', 'save screen open and read, another app', 'save', { late: [at(other, 'dump')] }, 93, 'front', true],
  ['13 unread', 'save screen open and never read, another app', 'save', { ...RTB, faults: [press({ target: 'start', front: 'other' })] }, 6, 'time', true],
  ['14', 'grant: folder_forget_all fails', 'grant', { faults: ['forget-fails'] }, 85, 'owed', false],
  ['15', 'folder_pick sent, screen not up yet', 'grant', { faults: ['no-picker'] }, 85, 'owed', true],
  ['16 folder', 'folder screen open, another app', 'grant', { late: [at(other, 'dump', 1)] }, 85, 'owed', true],
  ['16 allow', 'Allow question open, another app', 'grant', { late: [at(other, 'dump', 2)] }, 85, 'owed', true],
  ['17', 'an answer with a folder, another app', 'grant', { faults: [['on-pick', { kind: 'folder', front: 'other' }]] }, 85, 'owed', false],
  ['18', 'cancelled, another app', 'grant', { faults: [['on-pick', { kind: 'cancelled', front: 'other' }]] }, 85, 'owed', false],
  ['19', 'error answer, another app', 'grant', { faults: [['on-pick', { kind: 'error', front: 'other' }]] }, 85, 'owed', true],
  ['20', 'save: a question with front app, then the picker comes up', 'save', { late: [at(['front', 'picker'], 'page', 10)] }, 93, 'front', true],
  ['21', 'Continue sent, front app', 'save', { faults: ['no-picker'] }, 6, 'time', true],
  ['22 Yes', '"nothing pressed" to the second Yes', 'import', { faults: [press({ target: 'yes', nth: 2, reply: 'nothing' })] }, 6, 'element', true],
  ['22 Start', '"nothing pressed" to Start', 'save', { faults: [press({ target: 'start', reply: 'nothing' })] }, 6, 'element', true],
]
const gt6 = (entry, rules) => {
  const [id, , step, spec, code, word, closed] = entry
  return pool.run(step, { ...spec, rules }).then((record) => {
    const problems = always(record, step)
    const got = parse(record)
    if (got.code !== code || got.word !== word) problems.push(`row ${id}: expected ${code} ${word}, got ${got.code} ${got.word}`)
    if (stopped(record) !== closed) problems.push(`row ${id}: abort stop ${stopped(record)}, the list says ${closed}`)
    if ((spec.late?.length ?? 0) !== record.applied.length) problems.push(`row ${id}: the change was never made`)
    return { record, problems }
  })
}

// ==== GT6 (a): the state table alone ====
const STATES = ['idle', 'sent', 'seen', 'asked', 'closed']
const FRONTS = ['app', 'home', 'other', 'picker', 'unread']
const EVENTS = ['open', 'continue', 'question', 'folder', 'cancelled', ...FRONTS.map((f) => `front:${f}`)]
const FLAGS = [{}, { question: true }, { folder: true }, { cancelled: true }]
// The next state by the plan, or 'error' where the event is a programming error.
function next(step, state, flags, event) {
  if (event === 'open') return state === 'idle' ? 'sent' : 'error'
  if (event === 'continue') return step === 'save' && state === 'asked' ? 'sent' : 'error'
  if (!event.startsWith('front:')) return state
  const word = event.slice(6)
  const clear = word === 'app' || word === 'home' || word === 'other'
  if (word === 'picker') return state === 'sent' || (state === 'asked' && step === 'save') ? 'seen' : state
  if (step !== 'grant' && word === 'app' && state === 'seen') return 'closed'
  if (step === 'save' && state === 'sent' && flags.question && clear) return 'asked'
  if (step === 'grant' && (state === 'sent' || state === 'seen') && (flags.folder || flags.cancelled) && clear) return 'closed'
  return state
}
function stateProblems(mod, table) {
  const bad = []
  for (const step of PICKER_STEPS) for (const state of STATES) for (const flags of FLAGS) for (const event of EVENTS) {
    const machine = { ...mod.newMachine(step), state, ...flags }
    let got
    try {
      mod.advance(table, machine, event)
      got = machine.state
    } catch (e) {
      got = e instanceof mod.ProgrammingError ? 'error' : String(e)
    }
    const want = next(step, state, flags, event)
    if (got !== want) bad.push(`${step} ${state} ${JSON.stringify(flags)} ${event}: ${got}, expected ${want}`)
    // Then the failure, with each last front reading: closed by the guard only where the state says so.
    if (got === want && got !== 'error') {
      for (const last of FRONTS) {
        const copy = { ...machine }
        mod.advance(table, copy, `front:${last}`)
        // A proved question counts only until the next front reading, and an opening press or Continue starts afresh.
        const asked = event === 'question' || (flags.question === true && !['open', 'continue'].includes(event) && !event.startsWith('front:'))
        const state2 = next(step, want, { question: asked, folder: flags.folder || event === 'folder', cancelled: flags.cancelled || event === 'cancelled' }, `front:${last}`)
        if (table.stop[copy.state] !== STOP[state2]) bad.push(`${step} ${state} ${event} then ${last}: stop ${table.stop[copy.state]}, expected ${STOP[state2]}`)
      }
    }
  }
  return bad
}

// ==== GT2: each cell and part cleared once ====
const copyOfRules = () => structuredClone(tf.RULES)
const ANY = ['home', 'app', 'picker', 'other', 'unread']
const cell = (step, key, value) => () => { const r = copyOfRules(); r.table[step][key] = value; return r }
const part = (list, name) => () => { const r = copyOfRules(); r[list] = r[list].filter((p) => p !== name); return r }
const first = async (runs) => {
  for (const run of runs) {
    const { problems } = await run.go()
    if (problems.length > 0) return `${run.row}: ${problems[0]}`
  }
  return null
}
const byGt1 = (rules, step, fault) => ({ row: `GT1 ${step} x ${fault}`, go: () => gt1(step, fault, rules) })
const byGt3 = (rules, step, kind, nth = 1) => {
  const c = effectCases().find((x) => x.step === step && x.at === kind && x.nth === nth && x.after === undefined && Array.isArray(x.fault) && x.fault[0] === 'front')
  return { row: `GT3 ${step} ${kind}${nth > 1 ? ` ${nth}` : ''} x front`, go: () => gt3(c, rules) }
}
function mutants() {
  const list = []
  const add = (name, make, runs) => list.push({ name, make, runs })
  for (const step of STEPS) add(`M-${step}-lease`, cell(step, 'lease', 1), (r) => [byGt1(r, step, 'lease-short')])
  for (const step of but('start')) add(`M-${step}-debt`, cell(step, 'debt', 'allowed'), (r) => [byGt1(r, step, 'debt')])
  for (const step of but('start')) add(`M-${step}-reset`, cell(step, 'reset', 'allowed'), (r) => [byGt1(r, step, 'reset')])
  for (const step of STEPS) add(`M-${step}-front-opening`, cell(step, 'opening', ANY), (r) => [byGt1(r, step, 'front:other')])
  for (const kind of ['stop', 'open', 'page']) add(`M-start-front-${kind}`, cell('start', kind, ANY), (r) => [byGt3(r, 'start', kind)])
  add('M-install-front-install', cell('install', 'install', ANY), (r) => [byGt3(r, 'install', 'install')])
  for (const step of PICKER_STEPS) for (const kind of ['page', 'dump', 'tap']) add(`M-${step}-front-${kind}`, cell(step, kind, ANY), (r) => [byGt3(r, step, kind)])
  add('M-workspace-front-page', cell('workspace', 'page', ANY), (r) => [byGt3(r, 'workspace', 'page')])
  add('M-end-front-stop', cell('end', 'stop', ANY), (r) => [byGt3(r, 'end', 'stop')])
  for (const step of PICKER_STEPS) add(`M-${step}-reader`, cell(step, 'reader', 'none'), (r) => [byGt1(r, step, 'reader')])
  for (const step of but('install', 'check')) add(`M-${step}-folder`, cell(step, 'folder', 'none'), (r) => [byGt1(r, step, 'folder-link')])
  for (const step of ['start', 'put', 'import', 'save', 'grant', 'workspace']) add(`M-${step}-foreign`, cell(step, 'foreign', 'none'), (r) => [byGt1(r, step, 'foreign')])
  for (const step of PICKER_STEPS) add(`M-${step}-orientation`, cell(step, 'orientation', 'none'), (r) => [byGt1(r, step, 'orientation')])
  for (const step of ['start', 'import', 'save', 'grant', 'workspace', 'check']) add(`M-${step}-page`, cell(step, 'binding', 'none'), (r) => [byGt1(r, step, 'main-page')])
  for (const step of ['start', 'import', 'save', 'grant', 'workspace', 'check', 'end']) add(`M-${step}-forward`, cell(step, 'forward', 'none'), (r) => [{ row: `GT5 ${step} with a leftover forward`, go: () => stale(step, r) }])
  // The state table: each yes or no turned, each move left out.
  const alone = (r) => ({ row: 'GT6 (a)', go: async () => ({ problems: stateProblems(tf, r.state) }) })
  for (const state of STATES) {
    add(`M-state-turn-${state}`, () => { const r = copyOfRules(); r.state.stop[state] = !r.state.stop[state]; return r }, (r) => [alone(r)])
  }
  MOVES.forEach((m, i) => add(`M-state-without-${m.from.join('|')}-${m.on}-${m.steps.join('|')}`, () => { const r = copyOfRules(); r.state.moves.splice(i, 1); return r }, (r) => [alone(r)]))
  for (const [name, fault] of [['awake', 'dark'], ['showing', 'showing'], ['keyguard', 'keyguard'], ['lockset', 'lockset'], ['front', 'front:other'], ['windows3', 'windows3:2'], ['windows4', 'windows4:2']]) {
    add(`M-ready-${name}`, part('ready', name), (r) => [byGt1(r, name === 'front' ? 'check' : 'put', fault)])
  }
  for (const [name, fault] of [['live', 'lease-lapsed'], ['pool', 'grant-pool'], ['member', 'grant-member'], ['ports', 'lease-ports'], ['time-left', 'lease-short'], ['lock', 'lock']]) {
    add(`M-lease-${name}`, part('lease', name), (r) => [byGt1(r, 'rm', fault)])
  }
  for (const [name, fault] of [['directory', 'folder-file'], ['link', 'folder-link'], ['resolved', 'folder-path']]) add(`M-folder-${name}`, part('folder', name), (r) => [byGt1(r, 'rm', fault)])
  return list
}

// Every command of GT1, GT3 and the good runs, kept for GT4.
const collected = []
const keep = (step, record) => { for (const c of record.calls) if (c.verb === 'shell') collected.push({ step, script: c.script }) }

const report = (failures) => expect(failures.slice(0, 20), `${failures.length} failing cases`).toEqual([])

// ==== the tests ====
describe('GT0: the tables are the reviewed ones', () => {
  test('step table, parts, state table and frozen depth', () => {
    expect(tf.STEP_NAMES).toEqual(STEPS)
    expect(tf.RULES.table).toEqual(TABLE)
    expect(tf.RULES.ready).toEqual(READY)
    expect(tf.RULES.lease).toEqual(LEASE_PARTS)
    expect(tf.RULES.folder).toEqual(FOLDER_PARTS)
    expect(tf.RULES.state.stop).toEqual(STOP)
    expect(tf.RULES.state.moves).toEqual(MOVES)
    const frozen = (o) => Object.isFrozen(o) && Object.values(o).every((v) => v === null || typeof v !== 'object' || frozen(v))
    expect([frozen(tf.RULES), frozen(tf.MEASURED), frozen(tf.PATHS)]).toEqual([true, true, true])
  })
  test('constants', () => {
    expect([tf.APP, tf.ACT, tf.PATHS.dir, tf.PATHS.priv]).toEqual([APP, 'io.github.yor42.risutanium.MainActivity', '/sdcard/RisuSafSelftest', '/data/local/tmp/adbg-tf'])
    expect(tf.FOLDER_KEY).toBe('saf:5ea86fa2eca156aedfa695bef9a83432')
    expect(tf.COUNT_KEY).toBe('saf:00000000000000000000000000000000')
    expect(tf.TEST_CERT).toBe('4db4a438535bab61732c454f6d7de3678418a78d3322752264cf9694359082bc')
  })
  test('a table with an emptied or unknown cell does not load', () => {
    for (const step of STEPS) {
      for (const key of Object.keys(TABLE[step])) {
        for (const value of [undefined, '', 'maybe', []]) {
          const rules = copyOfRules()
          rules.table[step][key] = value
          expect(() => tf.checkRules(rules), `${step} ${key} ${JSON.stringify(value)}`).toThrow()
        }
      }
      const extra = copyOfRules()
      extra.table[step].more = 'yes'
      expect(() => tf.checkRules(extra)).toThrow()
      const gone = copyOfRules()
      delete gone.table[step]
      expect(() => tf.checkRules(gone)).toThrow()
    }
    for (const list of ['ready', 'lease', 'folder']) {
      const rules = copyOfRules()
      rules[list] = []
      expect(() => tf.checkRules(rules)).toThrow()
    }
  })
  test('the measured values of each row, and needles bound to that row alone', () => {
    expect(tf.MEASURED).toEqual(MEASURED)
    const saf = { t1: (n) => `t1 ${n}`, tb: (n) => `tb ${n}`, tq: (n) => `tq ${n}`, tr: (n) => `tr ${n}`, ab: 'ab', at: 'at', ms: 'ms' }
    const names = { marker: 'm.txt', row: 'r.bin' }
    const keys = (serial, screen) => tf.screenProbes(serial, screen, names, saf).map((k) => `${k.key}:${k.want}:${k.file}`)
    const top = ['at:no:raw', 'bp:no:raw', 'size:yes:raw', 'cdl:1:raw']
    const bar = ['bt:2:raw', 'arr:1:raw', 'hb:yes:raw', 'nxt:yes:raw', 'last:yes:raw']
    const marker = ['mk:1:list', 'mkall:1:raw']
    const file = ['row:1:list', 'rowall:1:raw', 'et:no:raw', 'b1:no:raw']
    const save = ['et:1:raw', 'nm:1:raw', 'use:1:save', 'b1:1:raw']
    const tree = ['et:no:raw', 'use:1:save', 'b1:1:raw']
    const sv = 'csv:1:raw'
    expect(keys(TABLET, 'file')).toEqual([...top, 'chb:1:raw', ...bar, ...marker, ...file])
    expect(keys(TABLET, 'save')).toEqual([...top, 'chb:1:raw', sv, ...bar, ...marker, ...save])
    expect(keys(TABLET, 'tree')).toEqual([...top, 'chb:1:raw', sv, ...bar, ...marker, ...tree])
    expect(keys(TABLET, 'allow')).toEqual(['bc:no:raw', 'hc:no:raw', 'ct:no:raw', 'cs:no:raw', 'et:no:raw', 'title:yes:raw', 'md:either:raw', 'ms:either:raw', 'ab:1:raw', 'cbp:1:raw'])
    expect(keys(NOTE9, 'file')).toEqual([...top, 'cdb:1:raw', 't1:yes:raw', ...marker, ...file])
    expect(keys(NOTE9, 'save')).toEqual([...top, 'cdb:1:raw', sv, 't1:yes:raw', ...marker, ...save])
    expect(keys(NOTE9, 'tree')).toEqual([...top, 'cdb:1:raw', sv, 't1:yes:raw', ...marker, ...tree, 'tb:any:raw', 'tq:any:raw', 'tr:any:raw'])
    expect(keys(NOTE9, 'allow')).toEqual(['bc:no:raw', 'hc:no:raw', 'ct:no:raw', 'cs:no:raw', 'et:no:raw', 'title:yes:raw', 'md:yes:raw', 'ab:1:raw', 'cbp:1:raw'])
    for (const [serial, mine, theirs] of [[TABLET, 'com\\.google\\.android\\.documentsui', 'com\\.android\\.documentsui'], [NOTE9, 'com\\.android\\.documentsui', 'com\\.google\\.android\\.documentsui']]) {
      for (const screen of ['file', 'save', 'tree', 'allow']) {
        for (const probe of tf.screenProbes(serial, screen, names, saf)) expect(probe.pat.includes(theirs), `${serial} ${screen} ${probe.key}`).toBe(false)
        expect(tf.screenProbes(serial, screen, names, saf).some((p) => p.pat.includes(mine))).toBe(true)
      }
    }
  })
  // The patterns are typed out here, so a changed needle shows as a difference from a copy the builder did not make.
  // A `'` in a pattern is written `'\\''`: the device command holds the pattern in single quotes.
  test('every needle pattern of both rows, as literal text', () => {
    const saf = { t1: (n) => `t1 ${n}`, tb: (n) => `tb ${n}`, tq: (n) => `tq ${n}`, tr: (n) => `tr ${n}`, ab: 'ab', at: 'at', ms: 'ms' }
    const names = { marker: 'm.txt', row: 'r.bin' }
    const tabletPatterns = {
      file: {
        at: String.raw`resource-id="com\.google\.android\.documentsui:id/alertTitle"`,
        bp: String.raw`resource-id="com\.google\.android\.documentsui:id/buttonPanel"`,
        size: String.raw`<hierarchy rotation="[0-9]*"><node [^>]*bounds="\[0,0\]\[2960,1848\]"`,
        cdl: String.raw`resource-id="com\.google\.android\.documentsui:id/dir_list"[^>]*bounds="\[[0-9]*,[0-9]*\]\[[0-9]*,[0-9]*\]"`,
        chb: String.raw`resource-id="com\.google\.android\.documentsui:id/horizontal_breadcrumb"[^>]*bounds="\[[0-9]*,[0-9]*\]\[[0-9]*,[0-9]*\]"`,
        bt: String.raw`resource-id="com\.google\.android\.documentsui:id/breadcrumb_text" class="android\.widget\.TextView" package="com\.google\.android\.documentsui"[^>]*bounds="\[[0-9]*,[0-9]*\]\[[0-9]*,[0-9]*\]"`,
        arr: String.raw`resource-id="com\.google\.android\.documentsui:id/breadcrumb_arrow" class="[^"]*" package="com\.google\.android\.documentsui"[^>]*bounds="\[[0-9]*,[0-9]*\]\[[0-9]*,[0-9]*\]"`,
        hb: String.raw`resource-id="com\.google\.android\.documentsui:id/horizontal_breadcrumb"[^>]*><node [^>]*><node [^>]*resource-id="com\.google\.android\.documentsui:id/breadcrumb_text"`,
        nxt: String.raw`resource-id="com\.google\.android\.documentsui:id/breadcrumb_text"[^>]*/><node [^>]*resource-id="com\.google\.android\.documentsui:id/breadcrumb_arrow"`,
        last: String.raw`text="RisuSafSelftest" resource-id="com\.google\.android\.documentsui:id/breadcrumb_text" class="android\.widget\.TextView" package="com\.google\.android\.documentsui"[^>]*/></node></node>`,
        mk: String.raw`<node index="[0-9]*" text="m\.txt" resource-id="android:id/title" class="android\.widget\.TextView" package="com\.google\.android\.documentsui"[^>]*bounds="\[[0-9]*,[0-9]*\]\[[0-9]*,[0-9]*\]"`,
        mkall: String.raw`<node index="[0-9]*" text="m\.txt" resource-id="android:id/title" class="android\.widget\.TextView" package="com\.google\.android\.documentsui"[^>]*bounds="\[[0-9]*,[0-9]*\]\[[0-9]*,[0-9]*\]"`,
        row: String.raw`<node index="[0-9]*" text="r\.bin" resource-id="android:id/title" class="android\.widget\.TextView" package="com\.google\.android\.documentsui"[^>]* enabled="true"[^>]*bounds="\[[0-9]*,[0-9]*\]\[[0-9]*,[0-9]*\]"`,
        rowall: String.raw`<node index="[0-9]*" text="r\.bin" resource-id="android:id/title" class="android\.widget\.TextView" package="com\.google\.android\.documentsui"[^>]*bounds="\[[0-9]*,[0-9]*\]\[[0-9]*,[0-9]*\]"`,
        et: String.raw`class="android\.widget\.EditText"`,
        b1: String.raw`resource-id="android:id/button1"`,
      },
      save: {
        at: String.raw`resource-id="com\.google\.android\.documentsui:id/alertTitle"`,
        bp: String.raw`resource-id="com\.google\.android\.documentsui:id/buttonPanel"`,
        size: String.raw`<hierarchy rotation="[0-9]*"><node [^>]*bounds="\[0,0\]\[2960,1848\]"`,
        cdl: String.raw`resource-id="com\.google\.android\.documentsui:id/dir_list"[^>]*bounds="\[[0-9]*,[0-9]*\]\[[0-9]*,[0-9]*\]"`,
        chb: String.raw`resource-id="com\.google\.android\.documentsui:id/horizontal_breadcrumb"[^>]*bounds="\[[0-9]*,[0-9]*\]\[[0-9]*,[0-9]*\]"`,
        csv: String.raw`resource-id="com\.google\.android\.documentsui:id/container_save"[^>]*bounds="\[[0-9]*,[0-9]*\]\[[0-9]*,[0-9]*\]"`,
        bt: String.raw`resource-id="com\.google\.android\.documentsui:id/breadcrumb_text" class="android\.widget\.TextView" package="com\.google\.android\.documentsui"[^>]*bounds="\[[0-9]*,[0-9]*\]\[[0-9]*,[0-9]*\]"`,
        arr: String.raw`resource-id="com\.google\.android\.documentsui:id/breadcrumb_arrow" class="[^"]*" package="com\.google\.android\.documentsui"[^>]*bounds="\[[0-9]*,[0-9]*\]\[[0-9]*,[0-9]*\]"`,
        hb: String.raw`resource-id="com\.google\.android\.documentsui:id/horizontal_breadcrumb"[^>]*><node [^>]*><node [^>]*resource-id="com\.google\.android\.documentsui:id/breadcrumb_text"`,
        nxt: String.raw`resource-id="com\.google\.android\.documentsui:id/breadcrumb_text"[^>]*/><node [^>]*resource-id="com\.google\.android\.documentsui:id/breadcrumb_arrow"`,
        last: String.raw`text="RisuSafSelftest" resource-id="com\.google\.android\.documentsui:id/breadcrumb_text" class="android\.widget\.TextView" package="com\.google\.android\.documentsui"[^>]*/></node></node>`,
        mk: String.raw`<node index="[0-9]*" text="m\.txt" resource-id="android:id/title" class="android\.widget\.TextView" package="com\.google\.android\.documentsui"[^>]*bounds="\[[0-9]*,[0-9]*\]\[[0-9]*,[0-9]*\]"`,
        mkall: String.raw`<node index="[0-9]*" text="m\.txt" resource-id="android:id/title" class="android\.widget\.TextView" package="com\.google\.android\.documentsui"[^>]*bounds="\[[0-9]*,[0-9]*\]\[[0-9]*,[0-9]*\]"`,
        et: String.raw`resource-id="android:id/title" class="android\.widget\.EditText"[^>]*bounds="\[[0-9]*,[0-9]*\]\[[0-9]*,[0-9]*\]"`,
        nm: String.raw`text="r\.bin" resource-id="android:id/title" class="android\.widget\.EditText"[^>]*bounds="\[[0-9]*,[0-9]*\]\[[0-9]*,[0-9]*\]"`,
        use: String.raw`resource-id="android:id/button1" class="android\.widget\.Button" package="com\.google\.android\.documentsui"[^>]*bounds="\[[0-9]*,[0-9]*\]\[[0-9]*,[0-9]*\]"`,
        b1: String.raw`resource-id="android:id/button1" class="android\.widget\.Button" package="com\.google\.android\.documentsui"[^>]*bounds="\[[0-9]*,[0-9]*\]\[[0-9]*,[0-9]*\]"`,
      },
      tree: {
        at: String.raw`resource-id="com\.google\.android\.documentsui:id/alertTitle"`,
        bp: String.raw`resource-id="com\.google\.android\.documentsui:id/buttonPanel"`,
        size: String.raw`<hierarchy rotation="[0-9]*"><node [^>]*bounds="\[0,0\]\[2960,1848\]"`,
        cdl: String.raw`resource-id="com\.google\.android\.documentsui:id/dir_list"[^>]*bounds="\[[0-9]*,[0-9]*\]\[[0-9]*,[0-9]*\]"`,
        chb: String.raw`resource-id="com\.google\.android\.documentsui:id/horizontal_breadcrumb"[^>]*bounds="\[[0-9]*,[0-9]*\]\[[0-9]*,[0-9]*\]"`,
        csv: String.raw`resource-id="com\.google\.android\.documentsui:id/container_save"[^>]*bounds="\[[0-9]*,[0-9]*\]\[[0-9]*,[0-9]*\]"`,
        bt: String.raw`resource-id="com\.google\.android\.documentsui:id/breadcrumb_text" class="android\.widget\.TextView" package="com\.google\.android\.documentsui"[^>]*bounds="\[[0-9]*,[0-9]*\]\[[0-9]*,[0-9]*\]"`,
        arr: String.raw`resource-id="com\.google\.android\.documentsui:id/breadcrumb_arrow" class="[^"]*" package="com\.google\.android\.documentsui"[^>]*bounds="\[[0-9]*,[0-9]*\]\[[0-9]*,[0-9]*\]"`,
        hb: String.raw`resource-id="com\.google\.android\.documentsui:id/horizontal_breadcrumb"[^>]*><node [^>]*><node [^>]*resource-id="com\.google\.android\.documentsui:id/breadcrumb_text"`,
        nxt: String.raw`resource-id="com\.google\.android\.documentsui:id/breadcrumb_text"[^>]*/><node [^>]*resource-id="com\.google\.android\.documentsui:id/breadcrumb_arrow"`,
        last: String.raw`text="RisuSafSelftest" resource-id="com\.google\.android\.documentsui:id/breadcrumb_text" class="android\.widget\.TextView" package="com\.google\.android\.documentsui"[^>]*/></node></node>`,
        mk: String.raw`<node index="[0-9]*" text="m\.txt" resource-id="android:id/title" class="android\.widget\.TextView" package="com\.google\.android\.documentsui"[^>]*bounds="\[[0-9]*,[0-9]*\]\[[0-9]*,[0-9]*\]"`,
        mkall: String.raw`<node index="[0-9]*" text="m\.txt" resource-id="android:id/title" class="android\.widget\.TextView" package="com\.google\.android\.documentsui"[^>]*bounds="\[[0-9]*,[0-9]*\]\[[0-9]*,[0-9]*\]"`,
        et: String.raw`class="android\.widget\.EditText"`,
        use: String.raw`resource-id="android:id/button1" class="android\.widget\.Button" package="com\.google\.android\.documentsui"[^>]*bounds="\[[0-9]*,[0-9]*\]\[[0-9]*,[0-9]*\]"`,
        b1: String.raw`resource-id="android:id/button1" class="android\.widget\.Button" package="com\.google\.android\.documentsui"[^>]*bounds="\[[0-9]*,[0-9]*\]\[[0-9]*,[0-9]*\]"`,
      },
      allow: {
        bc: String.raw`resource-id="com\.google\.android\.documentsui:id/dropdown_breadcrumb"`,
        hc: String.raw`resource-id="com\.google\.android\.documentsui:id/horizontal_breadcrumb"`,
        ct: String.raw`resource-id="com\.google\.android\.documentsui:id/breadcrumb_text"`,
        cs: String.raw`resource-id="com\.google\.android\.documentsui:id/container_save"`,
        et: String.raw`class="android\.widget\.EditText"`,
        title: String.raw`text="[^"]*RisuTanium Measure[^"]*" resource-id="com\.google\.android\.documentsui:id/alertTitle"`,
        md: String.raw`text="[^"]*RisuSafSelftest[^"]*" resource-id="android:id/message"`,
        ms: String.raw`text='\''[^'\'']*RisuSafSelftest[^'\'']*'\'' resource-id="android:id/message"`,
        ab: String.raw`resource-id="com\.google\.android\.documentsui:id/buttonPanel"[^>]*><node [^>]*><node [^>]*resource-id="android:id/button2"[^>]*/><node [^>]*resource-id="android:id/button1" class="android\.widget\.Button" package="com\.google\.android\.documentsui"[^>]*bounds="\[[0-9]*,[0-9]*\]\[[0-9]*,[0-9]*\]"`,
        cbp: String.raw`resource-id="com\.google\.android\.documentsui:id/buttonPanel"[^>]*bounds="\[[0-9]*,[0-9]*\]\[[0-9]*,[0-9]*\]"`,
      },
    }
    const note9Patterns = {
      file: {
        at: String.raw`resource-id="com\.android\.documentsui:id/alertTitle"`,
        bp: String.raw`resource-id="com\.android\.documentsui:id/buttonPanel"`,
        size: String.raw`<hierarchy rotation="[0-9]*"><node [^>]*bounds="\[0,0\]\[1080,2094\]"`,
        cdl: String.raw`resource-id="com\.android\.documentsui:id/dir_list"[^>]*bounds="\[[0-9]*,[0-9]*\]\[[0-9]*,[0-9]*\]"`,
        cdb: String.raw`resource-id="com\.android\.documentsui:id/dropdown_breadcrumb"[^>]*bounds="\[[0-9]*,[0-9]*\]\[[0-9]*,[0-9]*\]"`,
        t1: String.raw`t1 RisuSafSelftest`,
        mk: String.raw`<node index="[0-9]*" text="m\.txt" resource-id="android:id/title" class="android\.widget\.TextView" package="com\.android\.documentsui"[^>]*bounds="\[[0-9]*,[0-9]*\]\[[0-9]*,[0-9]*\]"`,
        mkall: String.raw`<node index="[0-9]*" text="m\.txt" resource-id="android:id/title" class="android\.widget\.TextView" package="com\.android\.documentsui"[^>]*bounds="\[[0-9]*,[0-9]*\]\[[0-9]*,[0-9]*\]"`,
        row: String.raw`<node index="[0-9]*" text="r\.bin" resource-id="android:id/title" class="android\.widget\.TextView" package="com\.android\.documentsui"[^>]* enabled="true"[^>]*bounds="\[[0-9]*,[0-9]*\]\[[0-9]*,[0-9]*\]"`,
        rowall: String.raw`<node index="[0-9]*" text="r\.bin" resource-id="android:id/title" class="android\.widget\.TextView" package="com\.android\.documentsui"[^>]*bounds="\[[0-9]*,[0-9]*\]\[[0-9]*,[0-9]*\]"`,
        et: String.raw`class="android\.widget\.EditText"`,
        b1: String.raw`resource-id="android:id/button1"`,
      },
      save: {
        at: String.raw`resource-id="com\.android\.documentsui:id/alertTitle"`,
        bp: String.raw`resource-id="com\.android\.documentsui:id/buttonPanel"`,
        size: String.raw`<hierarchy rotation="[0-9]*"><node [^>]*bounds="\[0,0\]\[1080,2094\]"`,
        cdl: String.raw`resource-id="com\.android\.documentsui:id/dir_list"[^>]*bounds="\[[0-9]*,[0-9]*\]\[[0-9]*,[0-9]*\]"`,
        cdb: String.raw`resource-id="com\.android\.documentsui:id/dropdown_breadcrumb"[^>]*bounds="\[[0-9]*,[0-9]*\]\[[0-9]*,[0-9]*\]"`,
        csv: String.raw`resource-id="com\.android\.documentsui:id/container_save"[^>]*bounds="\[[0-9]*,[0-9]*\]\[[0-9]*,[0-9]*\]"`,
        t1: String.raw`t1 RisuSafSelftest`,
        mk: String.raw`<node index="[0-9]*" text="m\.txt" resource-id="android:id/title" class="android\.widget\.TextView" package="com\.android\.documentsui"[^>]*bounds="\[[0-9]*,[0-9]*\]\[[0-9]*,[0-9]*\]"`,
        mkall: String.raw`<node index="[0-9]*" text="m\.txt" resource-id="android:id/title" class="android\.widget\.TextView" package="com\.android\.documentsui"[^>]*bounds="\[[0-9]*,[0-9]*\]\[[0-9]*,[0-9]*\]"`,
        et: String.raw`resource-id="android:id/title" class="android\.widget\.EditText"[^>]*bounds="\[[0-9]*,[0-9]*\]\[[0-9]*,[0-9]*\]"`,
        nm: String.raw`text="r\.bin" resource-id="android:id/title" class="android\.widget\.EditText"[^>]*bounds="\[[0-9]*,[0-9]*\]\[[0-9]*,[0-9]*\]"`,
        use: String.raw`resource-id="android:id/button1" class="android\.widget\.Button" package="com\.android\.documentsui"[^>]*bounds="\[[0-9]*,[0-9]*\]\[[0-9]*,[0-9]*\]"`,
        b1: String.raw`resource-id="android:id/button1" class="android\.widget\.Button" package="com\.android\.documentsui"[^>]*bounds="\[[0-9]*,[0-9]*\]\[[0-9]*,[0-9]*\]"`,
      },
      tree: {
        at: String.raw`resource-id="com\.android\.documentsui:id/alertTitle"`,
        bp: String.raw`resource-id="com\.android\.documentsui:id/buttonPanel"`,
        size: String.raw`<hierarchy rotation="[0-9]*"><node [^>]*bounds="\[0,0\]\[1080,2094\]"`,
        cdl: String.raw`resource-id="com\.android\.documentsui:id/dir_list"[^>]*bounds="\[[0-9]*,[0-9]*\]\[[0-9]*,[0-9]*\]"`,
        cdb: String.raw`resource-id="com\.android\.documentsui:id/dropdown_breadcrumb"[^>]*bounds="\[[0-9]*,[0-9]*\]\[[0-9]*,[0-9]*\]"`,
        csv: String.raw`resource-id="com\.android\.documentsui:id/container_save"[^>]*bounds="\[[0-9]*,[0-9]*\]\[[0-9]*,[0-9]*\]"`,
        t1: String.raw`t1 RisuSafSelftest`,
        mk: String.raw`<node index="[0-9]*" text="m\.txt" resource-id="android:id/title" class="android\.widget\.TextView" package="com\.android\.documentsui"[^>]*bounds="\[[0-9]*,[0-9]*\]\[[0-9]*,[0-9]*\]"`,
        mkall: String.raw`<node index="[0-9]*" text="m\.txt" resource-id="android:id/title" class="android\.widget\.TextView" package="com\.android\.documentsui"[^>]*bounds="\[[0-9]*,[0-9]*\]\[[0-9]*,[0-9]*\]"`,
        et: String.raw`class="android\.widget\.EditText"`,
        use: String.raw`resource-id="android:id/button1" class="android\.widget\.Button" package="com\.android\.documentsui"[^>]*bounds="\[[0-9]*,[0-9]*\]\[[0-9]*,[0-9]*\]"`,
        b1: String.raw`resource-id="android:id/button1" class="android\.widget\.Button" package="com\.android\.documentsui"[^>]*bounds="\[[0-9]*,[0-9]*\]\[[0-9]*,[0-9]*\]"`,
        tb: String.raw`tb RisuSafSelftest`,
        tq: String.raw`tq RisuSafSelftest`,
        tr: String.raw`tr RisuSafSelftest`,
      },
      allow: {
        bc: String.raw`resource-id="com\.android\.documentsui:id/dropdown_breadcrumb"`,
        hc: String.raw`resource-id="com\.android\.documentsui:id/horizontal_breadcrumb"`,
        ct: String.raw`resource-id="com\.android\.documentsui:id/breadcrumb_text"`,
        cs: String.raw`resource-id="com\.android\.documentsui:id/container_save"`,
        et: String.raw`class="android\.widget\.EditText"`,
        title: String.raw`at`,
        md: String.raw`ms`,
        ab: String.raw`ab`,
        cbp: String.raw`resource-id="com\.android\.documentsui:id/buttonPanel"[^>]*bounds="\[[0-9]*,[0-9]*\]\[[0-9]*,[0-9]*\]"`,
      },
    }
    for (const [serial, expected] of [[TABLET, tabletPatterns], [NOTE9, note9Patterns]]) {
      for (const [screen, patterns] of Object.entries(expected)) {
        const built = Object.fromEntries(tf.screenProbes(serial, screen, names, saf).map((k) => [k.key, k.pat]))
        expect(built, `${serial} ${screen}`).toEqual(patterns)
      }
    }
  })
  test('a row without a measured value closes the steps that need it, before any device call', async () => {
    for (const key of ['picker', 'pickerWord', 'size', 'orientation', 'needles']) {
      const measured = structuredClone(MEASURED)
      delete measured[TABLET][key]
      for (const step of PICKER_STEPS) {
        const r = await pool.run(step, { measured })
        expect([parse(r).code, parse(r).word, r.calls.length], `${step} without ${key}`).toEqual([88, 'closed', 0])
      }
    }
  }, LONG)
})

describe('GT1: every step against every fault', () => {
  test.each(STEPS)('%s', async (step) => {
    const failures = []
    await Promise.all(Object.keys(FAULTS).map(async (fault) => {
      const { record, problems } = await gt1(step, fault)
      keep(step, record)
      for (const p of problems) failures.push(`${fault}: ${p} | ${record.line ?? record.die}`)
    }))
    report(failures)
  }, LONG)
  test.each([NOTE9, NOTE9B])('good runs on %s, where count 3 is not read and the lock file is not looked at', async (serial) => {
    const failures = []
    await Promise.all(STEPS.flatMap((step) => [['windows3:2'], ['lock']].map(async ([fault]) => {
      const record = await pool.run(step, { serial, faults: [named(fault)] })
      keep(step, record)
      for (const p of judge(record, step, null, serial)) failures.push(`${step} ${fault}: ${p} | ${record.line ?? record.die}`)
    })))
    report(failures)
  }, LONG)
})

describe('GT3: a reading changes right before an effect or a folder write', () => {
  test.each(STEPS.filter((s) => s !== 'check'))('%s', async (step) => {
    const failures = []
    await Promise.all([
      ...effectCases().filter((c) => c.step === step).map(async (c) => {
        const { record, problems } = await gt3(c)
        keep(step, record)
        for (const p of problems) failures.push(`${c.at} ${c.nth} ${JSON.stringify(c.fault)}: ${p} | ${record.line}`)
      }),
      ...WRITES.filter((w) => w.step === step).map(async (w) => {
        const { record, problems } = await gt3Write(w)
        keep(step, record)
        for (const p of problems) failures.push(`folder before ${w.at}: ${p} | ${record.line}`)
      }),
    ])
    report(failures)
  }, LONG)
})

describe('GT4: one sender, one exception', () => {
  test('every command with one of the four words starts with the ready check of its row', () => {
    // Fronts by kind of command, from the literal table.
    const fronts = { 'am force-stop': ['stop'], 'am start': ['open'], 'pm install': ['install'], 'input ': ['tap'] }
    const commands = {
      'am force-stop': `am force-stop ${APP} >/dev/null && say sent 0`,
      'am start': `am start -n ${APP}/io.github.yor42.risutanium.MainActivity >/dev/null && say sent 0`,
      'pm install': '{ pm install -r --user 0 --pkg io.github.yor42.risutanium.measure /data/local/tmp/adbg-tf/in.apk >/dev/null; say sent $?; }',
    }
    let seen = 0
    const failures = []
    for (const { step, script } of collected) {
      const body = bodyOf(script)
      for (const word of Object.keys(fronts)) {
        if (!(word === 'input ' ? /\binput (tap|swipe|text|keyevent)\b/.test(body) : body.includes(word))) continue
        seen++
        if (body === ABORT) {
          if (!PICKER_STEPS.includes(step)) failures.push(`${step}: the unchecked stop`)
          continue
        }
        const [kind] = fronts[word]
        const wanted = TABLE[step][kind]
        if (wanted === NO) { failures.push(`${step}: ${word} has no row`); continue }
        const reader = kind === 'tap' && TABLE[step].reader === 'on' ? ' && reader_off' : ''
        const head = `ready '${wanted.join(' ')}'${reader} && `
        // The one other free value of a tap is Save's export name, which is checked as free in the same command.
        const target = String.raw`'\/sdcard\/RisuSafSelftest'\/local-\d{8}\.(bin|rtb)`
        const free = step === 'save' ? String.raw`folder_ok && \{ \{ \[ ! -e ${target} \] && \[ ! -h ${target} \]; \} \|\| \{ say taken 1; false; \}; \} && ` : ''
        const command = kind === 'tap' ? new RegExp(`^${free}input tap \\d+ \\d+ && say sent 0$`) : null
        const rest = body.slice(head.length)
        if (!body.startsWith(head) || (command === null ? rest !== commands[word] : !command.test(rest))) failures.push(`${step}: ${body.slice(0, 160)}`)
      }
    }
    expect(seen).toBeGreaterThan(100)
    report(failures)
  })
  test('in the source the four words occur only in the sender, the abort stop and the measuring stop', () => {
    const source = readFileSync(join(GUARD_DIR, 'tabfolder.mjs'), 'utf8').replace(/\r/g, '').split('\n')
    const block = (start, end) => {
      const a = source.findIndex((l) => l.includes(start))
      const b = source.findIndex((l, i) => i > a && end.test(l))
      expect(a, start).toBeGreaterThanOrEqual(0)
      return [a, b]
    }
    const allowed = [block('const send = (kind, front', /^ {2}}$/), block('const abortStop = ', /^ {2}}$/), block('export function stopScript', /^}$/)]
    const hits = source.map((line, i) => [i, line]).filter(([, l]) => !/^\s*\/\//.test(l) && /am force-stop|am start\b|pm install|\binput (tap|swipe|text|keyevent)\b/.test(l))
    expect(hits.length).toBeGreaterThanOrEqual(5)
    for (const [i, line] of hits) expect(allowed.some(([a, b]) => i >= a && i <= b), line).toBe(true)
  })
})

describe('GT5: time limits and leftovers', () => {
  test('one time limit per step', async () => {
    const failures = []
    await Promise.all(Object.entries(LIMITS).map(async ([step, [spec, code, word]]) => {
      const record = await pool.run(step, spec)
      const got = parse(record)
      for (const p of always(record, step)) failures.push(`${step}: ${p}`)
      if (got.code !== code || got.word !== word) failures.push(`${step}: expected ${code} ${word}, got ${got.code} ${got.word}`)
    }))
    report(failures)
  }, LONG)
  test('a leftover forward is removed first', async () => {
    const failures = []
    await Promise.all(['start', 'import', 'save', 'grant', 'workspace', 'check', 'end'].map(async (step) => {
      for (const p of (await stale(step)).problems) failures.push(`${step}: ${p}`)
    }))
    report(failures)
  }, LONG)
})

describe('GT6: when a failed picker step closes the test app', () => {
  test('(a) every state with every event, then each last front reading', () => {
    report(stateProblems(tf, tf.RULES.state))
  })
  test('(b) every failure point of the acceptance list', async () => {
    const failures = []
    await Promise.all(ACCEPTANCE.map(async (entry) => {
      const { record, problems } = await gt6(entry)
      for (const p of problems) failures.push(`${p} | ${record.line}`)
    }))
    report(failures)
  }, LONG)
  test('an unlisted move is a programming error, and the abort stop is sent', async () => {
    for (const step of PICKER_STEPS) {
      const rules = copyOfRules()
      rules.state.moves = rules.state.moves.filter((m) => !(m.on === 'open' && m.steps.includes(step)))
      const r = await pool.run(step, { rules })
      expect([parse(r).code, stopped(r)], step).toEqual(step === 'grant' ? [85, true] : [1, true])
    }
  }, LONG)
})

describe('GT2: each checking cell and part cleared once', () => {
  test('every generated mutant fails a row', async () => {
    const all = mutants()
    expect(all.length).toBe(123)
    const table = await Promise.all(all.map(async (m) => {
      const rules = m.make()
      tf.checkRules(rules)
      return [m.name, await first(m.runs(rules))]
    }))
    if (process.env.TABFOLDER_MUTANT_LOG) writeFileSync(process.env.TABFOLDER_MUTANT_LOG, table.map(([n, f]) => `${n}\t${f ?? 'SURVIVED'}`).join('\n') + '\n')
    expect(table.filter(([, failed]) => failed === null).map(([name]) => name)).toEqual([])
  }, LONG)
})
