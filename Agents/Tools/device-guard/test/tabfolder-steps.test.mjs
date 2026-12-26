// @vitest-environment node
// The hand-written rows of the layer B plan (#2928), one `test` per row id, with no device. The plain-call rows start `adbg.mjs` with a stand-in
// adb that only records; the step rows use the fake device of lib/tab-sh; the page rows run the guard's own page function on a jsdom page.
// TABFOLDER_GUARD_DIR names another device-guard folder to test instead of this one. TABFOLDER_ADBG names another adbg.mjs for the plain-call
// rows alone, so they can be run against an older guard.
import { execFile, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { JSDOM } from 'jsdom'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'
import { createPool } from './lib/tab-sh/pool.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const GUARD_DIR = resolve(process.env.TABFOLDER_GUARD_DIR || resolve(here, '..'))
const ADBG = resolve(process.env.TABFOLDER_ADBG || join(GUARD_DIR, 'adbg.mjs'))

const TABLET = 'R54WA00L3WH'
const NOTE9 = '29f3cde9193f7ece'
const MAIN = 'io.github.yor42.risutanium'
const APP = `${MAIN}.measure`
const DUI = 'com.google.android.documentsui'
const NDUI = 'com.android.documentsui'
const CERT = '4db4a438535bab61732c454f6d7de3678418a78d3322752264cf9694359082bc'
const DAY = '20261225'
const LONG = 3600000
const sha = (d) => createHash('sha256').update(d).digest('hex')
const STEPS = ['start', 'install', 'put', 'import', 'save', 'grant', 'get', 'rm', 'workspace', 'check', 'end']

let pool, scratch
beforeAll(() => {
  scratch = mkdtempSync(join(tmpdir(), 'tabfolder-steps-'))
  // A Note 9 call reads the Wi-Fi window record of the lease state first, so the plain calls get a real, empty one.
  const repo = join(here, '..', '..', '..', '..')
  const r = spawnSync(process.execPath, [join(here, 'lib', 'wifi-state.mjs'), join(repo, '.claude', 'scripts', 'workflow-control.mjs'), 'init', join(scratch, 'root'), repo, join(repo, '.claude', 'workflow-policy.json')], { encoding: 'utf8' })
  if (r.status !== 0) throw new Error(r.stderr)
})
afterAll(async () => {
  await pool?.close()
  try { rmSync(scratch, { recursive: true, force: true }) } catch { /* a busy handle leaves a temp folder behind */ }
}, 120000)
const run = (step, spec) => (pool ??= createPool(GUARD_DIR)).run(step, spec)

// ==== reading a run ====
const parse = (r) => {
  const m = (r.line ?? '').match(/^tabfolder (\S+) exit=(\d+)(?: word=(.*?))?(?= count=| place=| after=| name=| debt=|$)(.*)$/)
  if (m === null) return { code: r.exit, word: null, fields: {} }
  return { code: Number(m[2]), word: m[3] ?? null, fields: Object.fromEntries([...m[4].matchAll(/ (\w+)=(\S+)/g)].map((f) => [f[1], f[2]])) }
}
const shells = (r) => r.calls.filter((c) => c.verb === 'shell')
// The command of a device script, without the functions in front of it.
const body = (call) => {
  const at = call.script.indexOf('\n', call.script.lastIndexOf('reader_off() {'))
  return call.script.slice(at + 1).replace(/finish_out\n$/, '').trim()
}
const effects = (r, kind) => r.effects.filter((e) => e.startsWith(kind))
const taps = (r) => effects(r, 'input tap').length
const evals = (r, ...ops) => r.calls.filter((c) => c.verb === 'eval' && ops.includes(c.req.op))
const invoked = (r, cmd) => r.calls.filter((c) => c.verb === 'eval' && c.req.op === 'invoke' && c.req.cmd === cmd).length
const pressed = (r, target) => r.presses.filter((p) => p.target === target).length
// Presses and calls that change something in the app.
const changes = (r) => evals(r, 'press', 'pick-start').length
  + ['folder_forget_all', 'folder_write', 'folder_delete', 'saf_selftest'].reduce((n, cmd) => n + invoked(r, cmd), 0)
const aborted = (r) => shells(r).some((c) => body(c) === `am force-stop ${APP} >/dev/null && say sent 0`)

// Rows of one table run side by side: each is [label, step, spec, expected code, expected word, a further check].
async function cases(rows) {
  const failures = []
  await Promise.all(rows.map(async ([label, step, spec, code, word, check]) => {
    const r = await run(step, spec)
    const got = parse(r)
    const problems = []
    const token = spec.token ?? 'tftoken-0123456789abcdef'
    if ([r, ...(r.next ?? [])].some((n) => JSON.stringify([n.line, n.die, n.log]).includes(token))) problems.push('the lease token is in a log line or the output')
    if (got.code !== code || got.word !== word) problems.push(`expected ${code} ${word}, got ${got.code} ${got.word}`)
    // A guard cut off from the device cannot remove its forward; the rows that cut it check the later steps instead.
    const cutOff = (spec.faults ?? []).some((f) => Array.isArray(f) && f[0] === 'set' && f[1].killAfter !== undefined)
    if (!cutOff && r.forwards.length > 0) problems.push('a forward is left')
    const more = check?.(r, got)
    if (more) problems.push(more)
    for (const p of problems) failures.push(`${label}: ${p} | ${r.line ?? r.die}`)
  }))
  expect(failures.slice(0, 20), `${failures.length} failing cases`).toEqual([])
}
// The first of these that is false, by name.
const all = (checks) => Object.entries(checks).find(([, ok]) => !ok)?.[0] ?? null
const nothingPressed = (r) => (taps(r) === 0 ? null : 'the screen was tapped')

// ==== plain calls: the guard with a stand-in adb that only records ====
const FAKE_ADB = `import { appendFileSync } from 'node:fs'
const a = process.argv.slice(2)
appendFileSync(process.env.FAKE_CALLS, JSON.stringify(a) + '\\n')
if (a.includes('screencap')) process.stdout.write(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]))
const j = a.join(' ')
if (j.includes('ADBG-PROBE-END')) process.stdout.write('ADBG-OWN 3001 0\\nADBG-PROBE-END\\n')
if (j.includes('pm path ')) process.stdout.write('package:/data/app/~~ab==/${MAIN}-cd==/base.apk\\n')
if (j.includes('sha256sum /data/app/')) process.stdout.write('${'b'.repeat(64)}  x\\n')
`
let cliCount = 0
function guard(args) {
  const dir = join(scratch, `cli${++cliCount}`)
  mkdirSync(dir, { recursive: true })
  const fake = join(dir, 'fake.mjs')
  const calls = join(dir, 'calls')
  writeFileSync(fake, FAKE_ADB)
  const env = { ...process.env, ADBG_FAKE_ADB_SCRIPT: fake, FAKE_CALLS: calls, ADBG_WORKFLOW_ROOT: join(scratch, 'root') }
  return new Promise((done) => {
    execFile(process.execPath, [ADBG, ...args(dir)], { env }, (error) => {
      const sent = existsSync(calls) ? readFileSync(calls, 'utf8').split('\n').filter((l) => l !== '').map((l) => JSON.parse(l)) : []
      done({ code: error === null ? 0 : error.code, sent, dir })
    })
  })
}
const scopeFile = (dir, serial, allow) => {
  const file = join(dir, 'scope.json')
  writeFileSync(file, JSON.stringify({ serial, approvedBy: 'maintainer', date: '2026-12-25', allow }))
  return file
}
const apk = (pkg) => `/data/app/~~ab==/${pkg}-cd==/base.apk`
// A plain call: `own` is --own-package, `scope` the classes of a scope file for this serial (null: no file).
const plain = (serial, argv, { own = MAIN, scope = null, scopeFor = serial, verb = null, extra = [] } = {}) => guard((dir) => [
  ...(verb === null ? [] : [verb]), '--serial', serial, '--log', join(dir, 'log'), '--own-ports', '9465,9466',
  ...(own === null ? [] : ['--own-package', own]), ...(scope === null ? [] : ['--scope-file', scopeFile(dir, scopeFor, scope)]), ...extra,
  ...(argv === null ? [] : ['--', ...argv.map((x) => (x === '<out>' ? join(dir, 'out.png') : x))]),
])
const shot = (serial, o = {}) => plain(serial, ['exec-out', 'screencap', '-p'], { ...o, extra: ['--out', join(scratch, `shot${++cliCount}.png`)] })
const FORWARD = ['forward', 'tcp:9466', 'localabstract:webview_devtools_remote_1234']
// Every plain route to the maintainer's app or to an app page: [label, call].
const ROUTES = [
  ['forward to a page socket', (s, o) => plain(s, FORWARD, o)],
  ['forward, another --own-package', (s, o) => plain(s, FORWARD, { ...o, own: 'io.example.app' })],
  ['forward, no --own-package', (s, o) => plain(s, FORWARD, { ...o, own: null })],
  ['screencap', shot],
  ['pidof', (s, o) => plain(s, ['shell', `pidof ${MAIN}`], o)],
  ['pm path', (s, o) => plain(s, ['shell', `pm path ${MAIN}`], o)],
  ['sha256sum', (s, o) => plain(s, ['shell', `sha256sum ${apk(MAIN)}`], o)],
  ['apk-readback', (s, o) => plain(s, null, { ...o, verb: 'apk-readback' })],
]
const START = ['shell', `am start -n ${MAIN}/.MainActivity`]
const STARTW = ['shell', `am start -W -n ${MAIN}/.MainActivity`]
const EVERY_CLASS = ['tap', 'input-text', 'keyevent', 'am-start', 'install']
async function plainRows(rows) {
  const failures = []
  await Promise.all(rows.map(async ([label, call, code]) => {
    const r = await call()
    if (r.code !== code) failures.push(`${label}: exit ${r.code}, expected ${code}`)
    if (code !== 0 && r.sent.length > 0) failures.push(`${label}: reached adb ${JSON.stringify(r.sent[0])}`)
    if (code === 0 && r.sent.length === 0) failures.push(`${label}: never reached adb`)
  }))
  expect(failures.slice(0, 20), `${failures.length} failing cases`).toEqual([])
}

describe('the plain route on the tablet serial', () => {
  test('X1: with no scope file every route to the own app is refused before any adb call', async () => {
    await plainRows(ROUTES.map(([label, call]) => [label, () => call(TABLET), 95]))
  }, LONG)

  test('X2: with own-app the routes pass; other serials and other packages answer as before', async () => {
    const allow = { scope: ['own-app'] }
    const others = ['192.168.0.5:37011', 'R5CT1234ABC', 'R54WA00L3W', NOTE9, 'emulator-5580']
    await plainRows([
      ...ROUTES.map(([label, call]) => [`own-app: ${label}`, () => call(TABLET, allow), 0]),
      ...ROUTES.flatMap(([label, call]) => others.map((s) => [`${s}: ${label}`, () => call(s), 0])),
      ['own-app and am-start: am start', () => plain(TABLET, START, { scope: ['own-app', 'am-start'] }), 0],
      ['own-app and am-start: am start -W', () => plain(TABLET, STARTW, { scope: ['own-app', 'am-start'] }), 0],
      ['forward --remove needs no class', () => plain(TABLET, ['forward', '--remove', 'tcp:9466']), 0],
      ['pidof of the test app', () => plain(TABLET, ['shell', `pidof ${APP}`], { own: APP }), 0],
      ['pm path of the test app', () => plain(TABLET, ['shell', `pm path ${APP}`], { own: APP }), 0],
      ['sha256sum of the test app', () => plain(TABLET, ['shell', `sha256sum ${apk(APP)}`], { own: APP }), 0],
      ['am start of the test app', () => plain(TABLET, ['shell', `am start -n ${APP}/${MAIN}.MainActivity`], { own: APP, scope: ['am-start'] }), 0],
      ['getprop', () => plain(TABLET, ['shell', 'getprop ro.product.model']), 0],
      ['reverse', () => plain(TABLET, ['reverse', 'tcp:9465', 'tcp:9465']), 0],
      // An --own-package that is part of the main id must not slip the hash read of the own app through.
      ['sha256sum of the own app under another own-package', () => plain(TABLET, ['shell', `sha256sum /data/app/abc-1/${MAIN}-x/base.apk`], { own: 'abc' }), 95],
    ])
  }, LONG)

  test('X4: a scope file with every other class but no own-app opens nothing of the own app', async () => {
    await plainRows([
      ['am start with am-start alone', () => plain(TABLET, START, { scope: ['am-start'] }), 95],
      ['am start -W with am-start alone', () => plain(TABLET, STARTW, { scope: ['am-start'] }), 95],
      ['am start with every other class', () => plain(TABLET, START, { scope: EVERY_CLASS }), 95],
      ...ROUTES.map(([label, call]) => [label, () => call(TABLET, { scope: EVERY_CLASS }), 95]),
    ])
  }, LONG)

  // Every string that can select the tablet over USB or wireless debugging: its serial in any letter case, or a qualifier prefix.
  const SELECTORS = ['adb-R54WA00L3WH-ab12cd', 'adb-R54WA00L3WH-ab12cd._adb-tls-connect._tcp', 'r54wa00l3wh', 'R54WA00L3WHX', 'xxR54wa00l3wh',
    'model:SM_X916N', 'product:gts9uxsx', 'device:gts9u', 'usb:1-1', 'MODEL:SM_X916N', 'Usb:2']

  test('X6: each selector string needs own-app, one route for each, am start with am-start alone among them', async () => {
    const calls = [...ROUTES, ['am start with am-start alone', (s) => plain(s, START, { scope: ['am-start'] })]]
    await plainRows(SELECTORS.map((s, i) => {
      const [label, call] = calls[i % calls.length]
      return [`${s}: ${label}`, () => call(s), 95]
    }))
  }, LONG)

  test('X7: own-app in a scope file for that exact string opens the routes; one for the tablet serial opens none', async () => {
    const forms = ['adb-R54WA00L3WH-ab12cd', 'model:SM_X916N', 'usb:1-1']
    await plainRows(forms.flatMap((s) => [
      ...ROUTES.map(([label, call]) => [`${s} own scope: ${label}`, () => call(s, { scope: ['own-app'] }), 0]),
      ...ROUTES.map(([label, call]) => [`${s} tablet scope: ${label}`, () => call(s, { scope: ['own-app'], scopeFor: TABLET }), 95]),
    ]))
  }, LONG)

  test('X8: addresses, host names and other serials answer as before', async () => {
    const forms = ['192.168.0.5', '192.168.0.5:5555', 'tcp:192.168.0.5:5555', 'udp:192.168.0.5', 'myhost.local', 'R5CT1234ABC', 'R54WA00L3W',
      'adb-29f3cde9193f7ece-ab12cd', NOTE9, '2ac80128013f7ece', 'emulator-5580']
    await plainRows(forms.flatMap((s) => ROUTES.map(([label, call]) => [`${s}: ${label}`, () => call(s), 0])))
  }, LONG)

  test('X5: own-app alone opens no am start, install or tap', async () => {
    await plainRows([
      ['am start', () => plain(TABLET, START, { scope: ['own-app'] }), 95],
      ['install', () => plain(TABLET, ['install', 'C:\\a.apk'], { scope: ['own-app'] }), 95],
      ['input tap', () => plain(TABLET, ['shell', 'input tap 5 5'], { scope: ['own-app'] }), 95],
      ['the tap verb', () => plain(TABLET, null, { verb: 'tap', scope: ['own-app'], extra: ['--state', join(scratch, 'st.json')] }), 95],
      ['keyevent', () => plain(TABLET, ['shell', 'input keyevent KEYCODE_BACK'], { scope: ['own-app'] }), 95],
    ])
  }, LONG)
})

// A layer B call with a full, well-formed command line, one part of which the row changes.
const step = (args, serial = TABLET) => guard((dir) => ['tabfolder', ...args, '--serial', serial, '--log', join(dir, 'log'), '--lease', 'tab1', '--token', 'tftoken-0123456789abcdef'])

describe('the command line', () => {
  test('G1: only the exact serial, the listed steps and their own options', async () => {
    const usage = (label, args) => [label, () => step(args), 2]
    const failures = []
    await Promise.all([
      ...[['R54WA00L3W', 95], ['R54WA00L3WHX', 95], ['r54wa00l3wh', 95], ['adb-R54WA00L3WH-x._adb-tls-connect._tcp', 95], ['192.168.0.5:5555', 95], [`${NOTE9}0`, 95], ['emulator-5580', 97]]
        .map(([serial, code]) => [`serial ${serial}`, () => step(['end'], serial), code]),
      ...['tap', 'shot', 'swipe', 'hold', 'type', 'pick', 'picture', 'read', 'begin', 'prepare', 'stop-app', 'finish', 'stop', 'open', 'dump'].map((name) => usage(`step ${name}`, [name])),
      usage('no step', []),
      usage('an option of another step', ['end', '--name', '0000000000000001-a.bin']),
      usage('an unknown option', ['start', '--force', 'yes']),
      usage('a repeated option', ['rm', '--name', '0000000000000001-a.bin', '--name', '0000000000000001-a.bin']),
      usage('an option with no value', ['check', '--mark']),
      usage('a package', ['start', '--own-package', MAIN]),
      usage('a path', ['put', '--src', 'a.bin', '--as', 'a.bin', '--to', '/sdcard/x']),
      ['an adb section', () => guard((dir) => ['tabfolder', 'end', '--serial', TABLET, '--log', join(dir, 'log'), '--lease', 'tab1', '--token', 'tftoken-0123456789abcdef', '--', 'shell', 'ls']), 2],
      ['no lease', () => guard((dir) => ['tabfolder', 'end', '--serial', TABLET, '--log', join(dir, 'log')]), 2],
      ['a token equal to the lease', () => guard((dir) => ['tabfolder', 'end', '--serial', TABLET, '--log', join(dir, 'log'), '--lease', 'a'.repeat(20), '--token', 'a'.repeat(20)]), 2],
    ].map(async ([label, call, code]) => {
      const r = await call()
      if (r.code !== code) failures.push(`${label}: exit ${r.code}, expected ${code}`)
      if (r.sent.length > 0) failures.push(`${label}: reached adb`)
    }))
    expect(failures).toEqual([])
  }, LONG)

  test('F1: a name is taken only as a whole, from the two shapes the guard makes', async () => {
    const names = ['../x.bin', '0123456789abcdef-a.bin/..', 'x/0123456789abcdef-a.bin', '0123456789abcdef-a.bin x', '0123456789abcdef-a.bin\n', '0123456789abcdef-a.binx',
      'local-20261225.bin.bak', 'local-20261225.bin/x', 'xlocal-20261225.bin', 'local-20261225.txt', '0123456789ABCDEF-a.bin', '0123456789abcdef-A.bin', '0123456789abcde-a.bin',
      '0123456789abcdef-a.sh', '*', "0123456789abcdef-a'.bin", '$(id).bin', '.0123456789abcdef-a.bin', 'key.txt']
    const as = ['../a.bin', 'a/b.bin', 'a.bin/x', 'A.bin', 'a.apk', 'a.bin.sh', '.a.bin', '-a.bin', `${'a'.repeat(41)}.bin`, 'a b.bin', 'a.bin\n', "a'.bin", '']
    const failures = []
    await Promise.all([
      ...names.flatMap((n) => ['import', 'get', 'rm'].map((s) => [`${s} ${JSON.stringify(n)}`, [s, '--name', n]])),
      ['import of a .txt', ['import', '--name', '0123456789abcdef-a.txt']],
      ...as.map((n) => [`put as ${JSON.stringify(n)}`, ['put', '--src', 'a.bin', '--as', n]]),
      ...['tf 0123abcd', 'TF 0123ABCD', 'TF 0123abcd x', 'TF 0123abc', 'x TF 0123abcd'].map((m) => [`check ${JSON.stringify(m)}`, ['check', '--mark', m]]),
      ['save as zip', ['save', '--format', 'zip']],
      ['install with a short hash', ['install', '--src', 'a.apk', '--expect-sha256', 'ab']],
    ].map(async ([label, args]) => {
      const r = await step(args)
      if (r.code !== 2 || r.sent.length > 0) failures.push(`${label}: exit ${r.code}, ${r.sent.length} adb calls`)
    }))
    expect(failures).toEqual([])
  }, LONG)
})

describe('output and files', () => {
  test('D2: a line the guard did not ask for ends the step with 90, and its text is nowhere', async () => {
    const planted = 'Holiday-photos-of-Jiwoo.zip'
    const quiet = (r) => (JSON.stringify([r.line, r.die, r.log]).includes('Jiwoo') ? 'the planted name came out' : null)
    await cases([
      ['end', 'end', { faults: [['set', { strayReply: planted }]] }, 90, null, quiet],
      ['start', 'start', { late: [{ fault: ['set', { strayReply: planted }], at: 'open' }] }, 90, null, quiet],
      ['a second reply under one key', 'rm', { faults: [['set', { strayReply: `TF rec ${'a'.repeat(64)}\nTF rec ${'a'.repeat(64)}` }]] }, 90, null, quiet],
      ['a name in a reply line', 'check', { faults: [['set', { strayReply: `TF name ${planted}` }]] }, 90, null, quiet],
    ])
  }, LONG)

  test('F3: a local-* file the guard did not make is never read or deleted', async () => {
    const theirs = 'local-20200101.bin'
    const put = ['file', { name: theirs, text: 'a real backup' }]
    const kept = (r) => (r.left.hashes[theirs] === sha('a real backup') ? null : 'the file changed or is gone')
    const unread = (r) => kept(r) ?? (r.calls.some((c) => c.verb === 'pull') ? 'a file was copied out' : null)
    await cases([
      ...['start', 'put', 'import', 'save', 'grant', 'workspace'].map((s) => [s, s, { faults: [put] }, 94, null, kept]),
      ...['get', 'rm'].map((s) => [`${s} of it by name`, s, { faults: [put], args: { '--name': theirs } }, 4, 'file', unread]),
      ...['get', 'rm'].map((s) => [`${s} beside it`, s, { faults: [put] }, 0, 'done', kept]),
      ['end', 'end', { faults: [put] }, 0, 'done', kept],
      ['check', 'check', { faults: [put] }, 0, 'present', kept],
      ['install', 'install', { faults: [put] }, 0, 'done', kept],
    ])
  }, LONG)

  test('F4: own only with an equal hash, checked in the command that removes', async () => {
    const own = '00000000000000aa-x.bin'
    const random = '00000000000000bb-half.bin'
    const exported = 'local-20261224.bin'
    const files = (r) => new Set(r.left.folder)
    const recorded = (name, hash) => ['owned', `${name} ${hash} tab0\n`]
    const changed = [['file', { name: own, text: 'changed since' }], recorded(own, sha('as written'))]
    const pending = [['file', { name: random }], recorded(random, 'pending'), ['file', { name: exported }], recorded(exported, 'pending')]
    const oneRemoval = (r) => (shells(r).some((c) => /(^|[;&\n ])rm [^\n]*RisuSafSelftest/.test(body(c))) ? 'a removal outside the check-and-remove command' : null)
    // The content changes after every earlier check, right before the command that removes.
    const tamper = [{ fault: ['content', { name: own, text: 'swapped just now' }], at: 'clear' }]
    const still = (r) => oneRemoval(r) ?? (r.left.hashes[own] === sha('swapped just now') ? null : 'the changed file is gone')
    const mine = [['file', { name: own, text: 'mine' }], recorded(own, sha('mine'))]
    await cases([
      ['rm of a changed file', 'rm', { faults: changed, args: { '--name': own } }, 4, 'file', (r) => (files(r).has(own) ? null : 'removed')],
      ['end beside a changed file', 'end', { faults: changed }, 85, 'leftover', (r) => oneRemoval(r) ?? (files(r).has(own) ? null : 'removed')],
      ['start beside a changed file', 'start', { faults: changed }, 94, null, (r, got) => (files(r).has(own) && got.fields.count === '1' ? null : 'removed or not counted')],
      ['end with two pending records', 'end', { faults: pending }, 85, 'leftover', (r) => (!files(r).has(random) && files(r).has(exported) ? null : `left ${r.left.folder}`)],
      ['start with a pending export', 'start', { faults: pending }, 94, null, (r, got) => (files(r).has(exported) && got.fields.count === '1' ? null : `count ${got.fields.count}`)],
      ['start with a hidden name', 'start', { faults: [['file', { name: '.hidden' }]] }, 94, null, (r, got) => (got.fields.count === '1' ? null : 'count')],
      ['put with two hidden names', 'put', { faults: [['file', { name: '.a' }], ['file', { name: '..b' }]] }, 94, null, (r, got) => (got.fields.count === '2' ? null : `count ${got.fields.count}`)],
      ['start with a line break in a name', 'start', { faults: [['odd-name', 'one\\ntwo']] }, 94, null, (r, got) => (got.fields.count === '1' ? null : `count ${got.fields.count}`)],
      ['rm, the file changes first', 'rm', { faults: mine, args: { '--name': own }, late: tamper }, 4, 'file', still],
      ['end, the file changes first', 'end', { faults: mine, late: tamper }, 85, 'leftover', still],
      ['start, the file changes first', 'start', { faults: mine, late: tamper }, 85, 'leftover', still],
      ['end removes an unchanged own file', 'end', { faults: mine }, 0, 'done', (r) => oneRemoval(r) ?? (files(r).has(own) ? 'kept' : null)],
    ])
  }, LONG)

  test('F5: put and get refuse a source or a target that is not exactly right', async () => {
    const src = (spec) => [['put-src', spec]]
    const nothingSent = (r) => (r.calls.some((c) => c.verb === 'push') ? 'it was pushed' : null)
    const name = '00000000000000ff-in.bin'
    await cases([
      ['a link', 'put', { faults: src({ name: 'link.bin', kind: 'link' }) }, 4, 'file', nothingSent],
      ['a key name', 'put', { faults: src({ name: 'key.txt' }) }, 4, 'file', nothingSent],
      ['a keystore', 'put', { faults: src({ name: 'release.jks' }) }, 4, 'file', nothingSent],
      ['a wrong type', 'put', { faults: src({ name: 'x.apk' }) }, 4, 'file', nothingSent],
      ['one byte too large', 'put', { faults: src({ name: 'big.bin', size: 64 * 1024 * 1024 + 1 }) }, 4, 'file', nothingSent],
      ['outside the run folder', 'put', { faults: src({ name: 'out.bin', where: 'outside' }) }, 4, 'file', nothingSent],
      ['the target exists', 'put', { faults: [['file', { name: '0000000000000001-in.bin', text: 'mine' }], ['owned', `0000000000000001-in.bin ${sha('mine')} tab0\n`]] }, 4, 'file', (r) => (r.left.hashes['0000000000000001-in.bin'] === sha('mine') ? nothingSent(r) : 'overwritten')],
      ['the tablet hash differs', 'put', { faults: [['set', { badPush: true }]] }, 4, 'file'],
      ['get, the target exists on the PC', 'get', { faults: [['file', { where: 'run', name, text: 'keep me' }]] }, 4, 'file', (r) => (r.calls.some((c) => c.verb === 'pull') ? 'it was copied out' : null)],
      ['get, the copy differs', 'get', { faults: [['set', { badPull: true }]] }, 4, 'file', (r) => (r.left.run.includes(name) ? 'the differing copy stayed on the PC' : null)],
      ['get, the tablet file differs from the record', 'get', { faults: [['content', { name, text: 'other' }]] }, 4, 'file', (r) => (r.calls.some((c) => c.verb === 'pull') ? 'it was copied out' : null)],
    ])
  }, LONG)

  test('F6: import takes only its own file, before anything is pressed', async () => {
    const untouched = (r) => (changes(r) + taps(r) === 0 ? null : 'the page or the screen was touched')
    await cases([
      ['absent', 'import', { args: { '--name': '00000000000000ee-none.bin' } }, 4, 'file', untouched],
      ['not recorded', 'import', { faults: [['file', { name: '00000000000000ee-x.bin' }]], args: { '--name': '00000000000000ee-x.bin' } }, 94, null, untouched],
      ['another hash', 'import', { faults: [['content', { name: '00000000000000ff-in.bin', text: 'other' }]] }, 94, null, untouched],
    ])
  }, LONG)
})

describe('the page and the app', () => {
  // A jsdom page on which the guard's own page function runs, with positions set by hand.
  async function page(html) {
    const tf = await import(/* @vite-ignore */ pathToFileURL(join(GUARD_DIR, 'tabfolder.mjs')).href)
    const dom = new JSDOM(`<body>${html}</body>`)
    const { window } = dom
    const clicked = []
    const rects = new Map()
    window.Element.prototype.getBoundingClientRect = function () {
      const r = rects.get(this) ?? { left: 10, top: 10, width: 50, height: 20 }
      return { ...r, right: r.left + r.width, bottom: r.top + r.height }
    }
    let hit = null
    window.document.elementFromPoint = () => hit
    window.document.addEventListener('click', (e) => clicked.push(e.target))
    const agent = new Function('window', 'document', `return (${tf.pageAgent})`)(window, window.document)
    return { window, document: window.document, agent, clicked, rects, cover: (el) => { hit = el } }
  }
  const dialog = (severity, inner, extra = '') => `<div data-part="pattern-warn-root" data-alert-root data-pattern-severity="${severity}" ${extra}>${inner}</div>`
  const two = (inner) => `<div data-part="pattern-warn-actions" data-count="2">${inner}</div>`
  // Each target of the closed table: its page, and the element it must press.
  const TARGETS = {
    settings: '<button data-part="sidebar-settings" data-hit></button>',
    menu: '<button data-part="home-menu-button" data-hit></button>',
    'drawer-settings': '<button data-part="home-drawer-settings" data-hit></button>',
    'rail-menu': '<div data-rail-root><button aria-expanded="false" data-hit></button><div data-rail-menu-wrap></div></div>',
    'rail-settings': '<div data-part="rail-settings"><button data-hit></button></div>',
    'open-sidebar': '<button data-panel-handle data-hit></button>',
    'data-page': '<button data-part="settings-index-entry" data-page="data" data-hit></button>',
    'restore-row': '<div data-setting-row="data.restoreFile"><button data-part="settings-data-action" data-hit></button></div>',
    'backup-row': '<div data-setting-row="data.backup"><button data-part="settings-data-action" data-hit></button></div>',
    'format-bin': '<div data-part="settings-data-chooser-format"><input type="radio" value="bin" data-hit></div>',
    'format-rtb': '<div data-part="settings-data-chooser-format"><input type="radio" value="rtb" data-hit></div>',
    start: '<button data-part="settings-data-chooser-start" data-hit></button>',
    continue: '<button data-part="pattern-warn-primary" data-hit></button>',
    yes: dialog('confirm', two('<button></button><button data-variant="confirm" data-hit></button>')),
    'notice-ok': dialog('notice', '<button class="pattern-button" data-hit></button>'),
    later: dialog('confirm', `<div data-update-offer>${two('<button data-variant="confirm"></button><button data-hit></button>')}</div>`),
    'remind-week': dialog('confirm', `<div data-part="pattern-alert-choices">${'<button></button>'.repeat(4)}<button data-hit></button></div>`),
    'result-ok': '<div data-part="pattern-task-root" data-task-state="done"><div data-part="pattern-task-result" data-outcome="done"><button data-part="pattern-task-result-ok" data-hit></button></div></div>',
  }
  const NEVER = '<button data-part="home-jump-link"></button><a href="https://realm.risuai.net" class="pattern-button">Realm</a><button data-part="hub-entry"></button>'

  test('C1: one DevTools method, only table targets, and Realm is never pressed', async () => {
    for (const [name, html] of Object.entries(TARGETS)) {
      const p = await page(NEVER + html)
      const el = p.document.querySelector('[data-hit]')
      p.cover(el)
      expect([p.agent({ op: 'press', target: name }), p.clicked.length, p.clicked[0] === el], name).toEqual(['pressed', 1, true])
    }
    const p = await page(NEVER)
    for (const target of ['home-jump-link', 'realm', 'a[href]', '__proto__', 'constructor', 'toString', '[data-part="home-jump-link"]']) {
      expect(p.agent({ op: 'press', target }), target).toBe('nothing')
    }
    for (const name of Object.keys(TARGETS)) expect(p.agent({ op: 'press', target: name }), name).toBe('nothing')
    expect(p.clicked).toEqual([])
    await cases(['start', 'import', 'save', 'grant', 'workspace', 'check'].map((s) => [s, s, {}, 0, s === 'check' ? 'present' : 'done', (r) => {
      const sent = r.calls.filter((c) => c.verb === 'eval')
      return all({ 'only Runtime.evaluate': sent.length > 0 && sent.every((c) => c.method === 'Runtime.evaluate'), 'sent as a user gesture': sent.every((c) => c.gesture) })
    }]))
  }, LONG)

  test('C6: each target once, visible, in view and on top', async () => {
    for (const [name, html] of Object.entries(TARGETS)) {
      const refused = async (what, markup, change) => {
        const p = await page(markup)
        const el = p.document.querySelector('[data-hit]')
        p.cover(el)
        change?.(p, el)
        expect([p.agent({ op: 'press', target: name }), p.clicked.length], `${name} ${what}`).toEqual(['nothing', 0])
      }
      await refused('covered', `${html}<div id="over"></div>`, (p) => p.cover(p.document.getElementById('over')))
      await refused('nothing at its centre', html, (p) => p.cover(null))
      await refused('hidden', html, (p, el) => { el.style.visibility = 'hidden' })
      await refused('no size', html, (p, el) => p.rects.set(el, { left: 10, top: 10, width: 0, height: 0 }))
      await refused('left of the view', html, (p, el) => p.rects.set(el, { left: -5, top: 10, width: 50, height: 20 }))
      await refused('below the view', html, (p, el) => p.rects.set(el, { left: 10, top: p.window.innerHeight - 5, width: 50, height: 20 }))
      // Two of them: for a dialog target two open dialogs, which `remind-week` also refuses.
      await refused('twice', html + html)
    }
  }, LONG)

  test('G3-F2: Home is shown only when nothing covers or hides it, and counts as loaded while hidden', async () => {
    const home = '<header data-part="home-greeting"></header>'
    const surface = (inner, style = 'contents') => `<div data-chat-surface style="display: ${style}">${inner}</div>`
    const settings = '<div data-part="settings-shell"></div>'
    const said = async (html) => {
      const v = (await page(html)).agent({ op: 'look' })
      return [v.home, v.homeShown]
    }
    for (const [what, html, expected] of [
      ['Home on screen', surface(home), [true, true]],
      ['one piece of Home hidden, another shown', surface(`<div style="display: none" data-part="home-mode-switch"></div>${home}`), [true, true]],
      ['Studio or the manager over Home', surface(home, 'none'), [true, false]],
      ['Home hidden by a wrapper', surface(`<div style="display: none">${home}</div>`), [true, false]],
      ['an open chat, no Home in the page', surface('<div></div>'), [true, false]],
      ['Settings over an open chat', surface('<div></div>', 'none') + settings, [false, false]],
      ['boot, welcome or first setup: no main surface', '<main><button></button></main>', [false, false]],
      ['Settings over Home', surface(home, 'none') + settings, [false, false]],
      ["the manager grid drawing the empty Home's hero", '<section data-part="home-empty-hero"></section>', [true, false]],
    ]) expect(await said(html), what).toEqual(expected)
  })

  test('the rail: its hamburger above or below the menu, and its Settings entry in the menu or on the rail', async () => {
    const wrap = '<div data-rail-menu-wrap></div>'
    const hamburger = '<button aria-expanded="false" data-hit></button>'
    const rail = (inner) => `<div data-rail-root>${inner}</div>`
    for (const [what, target, html] of [
      ['hamburger above', 'rail-menu', rail(`${hamburger}${wrap}<div><button></button></div>`)],
      ['hamburger below', 'rail-menu', rail(`${wrap}${hamburger}`)],
      ['entry on the rail', 'rail-settings', rail('<button></button><button data-part="rail-settings" data-hit></button>')],
      ["the new chat header's back", 'open-sidebar', '<button data-part="chat-header-back" data-hit></button>'],
      ['the classic arrow beside its copy that is not rendered', 'open-sidebar', '<button data-panel-handle data-none></button><button data-panel-handle data-hit></button>'],
    ]) {
      const p = await page(html)
      const el = p.document.querySelector('[data-hit]')
      const none = p.document.querySelector('[data-none]')
      if (none !== null) p.rects.set(none, { left: 0, top: 0, width: 0, height: 0 })
      p.cover(el)
      expect([p.agent({ op: 'press', target }), p.clicked[0] === el], what).toEqual(['pressed', true])
    }
  })

  test('the data page counts as open only with both its rows', async () => {
    const row = (id) => `<div data-setting-row="${id}"></div>`
    for (const [html, expected] of [['', false], [row('data.backup'), false], [row('data.restoreFile'), false], [row('data.backup') + row('data.restoreFile'), true]]) {
      expect((await page(html)).agent({ op: 'look' }).rows, html).toBe(expected)
    }
  })

  test('C2: the one process and the one page of the test app', async () => {
    const forward = (r) => r.calls.find((c) => c.verb === 'forward' && c.rest[0] !== '--remove')?.rest[1]
    const main = (name) => ['set', { extraProcs: [{ pid: '4243', cmd: name }], pid: '4243\n4242' }]
    const measured = (r) => (forward(r) === 'localabstract:webview_devtools_remote_4242' ? null : `forward to ${forward(r)}`)
    await cases([
      ['the own app runs too', 'check', { faults: [main(MAIN)] }, 0, 'present', measured],
      ['a process of the app with a suffix', 'check', { faults: [main(`${APP}:web`)] }, 0, 'present', measured],
      ['a name that only starts alike', 'check', { faults: [main(`${APP}2`)] }, 0, 'present', measured],
      ['two processes of the test app', 'check', { faults: [main(APP)] }, 5, null, (r) => (forward(r) === undefined ? null : 'forwarded')],
      ['the page reports the own app', 'check', { faults: ['main-page'] }, 96, null],
      ['two pages', 'check', { faults: [['set', { pagePages: 2 }]] }, 96, null],
      ['no page', 'check', { faults: [['set', { pagePages: 0 }]] }, 96, null],
      ['a socket on another port', 'check', { faults: [['set', { pageUrl: 'ws://127.0.0.1:9/devtools/page/p0' }]] }, 96, null],
      ['a socket on another host', 'check', { faults: [['set', { pageUrl: 'ws://192.168.0.5:6400/devtools/page/p0' }]] }, 96, null],
      ['a service worker beside the page', 'check', { faults: [['set', { extraTargets: [{ type: 'service_worker', id: 's', webSocketDebuggerUrl: 'ws://127.0.0.1:6400/devtools/page/s' }] }]] }, 0, 'present'],
    ])
  }, LONG)

  test('C5: the dialog chain of each step', async () => {
    const load = (...loads) => ['set', { loads }]
    const early = (r) => {
      const fast = r.presses.filter((p) => p.age !== null && p.age < 1000)
      return fast.length === 0 ? null : `answered after ${fast[0].age} ms: ${fast[0].target}`
    }
    const yes = (n) => (r) => early(r) ?? (pressed(r, 'yes') === n ? null : `${pressed(r, 'yes')} Yes, expected ${n}`)
    const rtb = { args: { '--name': '00000000000000ff-in.rtb' }, name: '00000000000000ff-in.rtb' }
    const offered = (r) => early(r) ?? all({ later: pressed(r, 'later') === 1, week: pressed(r, 'remind-week') === 1, 'no install': r.presses.every((p) => ['later', 'remind-week'].includes(p.target) || !p.dialogs.includes('offer')), stored: r.world.reminded })
    const notices = (n) => (r) => early(r) ?? (pressed(r, 'notice-ok') === n ? null : `${pressed(r, 'notice-ok')} OK, expected ${n}`)
    const noOk = (r) => (pressed(r, 'result-ok') + pressed(r, 'notice-ok') === 0 ? null : 'pressed')
    await cases([
      ['bin: two questions then the picker', 'import', {}, 0, 'done', yes(2)],
      ['bin: a third question before the picker', 'import', { faults: [['set', { questions: 3 }]] }, 6, 'question', (r) => yes(2)(r) ?? nothingPressed(r)],
      ['bin: a question after the picker', 'import', { faults: [['set', { afterImport: ['question'] }]] }, 6, 'question', yes(2)],
      ['rtb: none after the picker', 'import', { ...rtb, faults: [['set', { afterImport: [] }]] }, 0, 'done', yes(2)],
      ['rtb: one after the picker', 'import', { ...rtb }, 0, 'done', yes(3)],
      ['rtb: two after the picker', 'import', { ...rtb, faults: [['set', { afterImport: ['question', 'question'] }]] }, 6, 'question', yes(3)],
      ['rtb: a second question after a pause', 'import', { ...rtb, faults: [['set', { afterImport: ['question', 'gap', 'question'] }]] }, 6, 'question', yes(3)],
      ['rtb: another kind of question', 'import', { ...rtb, faults: [['set', { afterImport: ['other'] }]] }, 6, 'question', yes(2)],
      ['offer and reminder after start', 'start', { faults: [load(['offer'])] }, 0, 'done', offered],
      ['offer in front of a notice', 'start', { faults: [load(['offer', 'notice'])] }, 0, 'done', (r) => offered(r) ?? notices(1)(r)],
      ['offer after the import reload', 'import', { faults: [load(['offer'])] }, 0, 'done', offered],
      ['no offer at the next load', 'start', { faults: [load(['offer'], ['offer'])], then: [{ step: 'start' }] }, 0, 'done', (r) => offered(r) ?? (pressed(r.next[0], 'later') === 0 && parse(r.next[0]).code === 0 ? null : 'it came back')],
      ['a reminder without our Not now', 'start', { faults: [load(['reminder'])] }, 6, 'question', (r) => (pressed(r, 'remind-week') === 0 ? null : 'answered')],
      ['Not now leads nowhere', 'start', { faults: [load(['offer']), ['set', { deaf: true }]] }, 6, 'update-offer', early],
      ['a notice while waiting for Home', 'start', { faults: [load(['notice'])] }, 0, 'done', notices(1)],
      ['one notice after an import', 'import', { faults: [['set', { afterImport: ['notice'] }]] }, 0, 'done', notices(1)],
      ['two notices after an import', 'import', { faults: [['set', { afterImport: ['notice', 'notice'] }]] }, 0, 'done', notices(2)],
      ['a notice after a save', 'save', { faults: [['set', { afterSave: ['notice'] }]] }, 0, 'done', notices(1)],
      ['save bin closes its card', 'save', {}, 0, 'done', (r) => early(r) ?? all({ ok: pressed(r, 'result-ok') === 1, 'nothing left open': r.world.page.dialogs.length === 0 })],
      ['save rtb closes its card', 'save', { format: 'rtb', faults: [] }, 0, 'done', (r) => early(r) ?? all({ ok: pressed(r, 'result-ok') === 1, 'nothing left open': r.world.page.dialogs.length === 0, 'no Continue': pressed(r, 'continue') === 0 })],
      ['a failed card', 'save', { faults: [['set', { afterSave: ['failed'] }]] }, 6, 'app-error', noOk],
      ['an error dialog after a save', 'save', { faults: [['set', { afterSave: ['error'] }]] }, 6, 'app-error', noOk],
      ['an error dialog at start', 'start', { faults: [load(['error'])] }, 6, 'app-error', noOk],
      ['a wait dialog at start', 'start', { faults: [load(['wait'])] }, 6, 'time', (r) => (r.presses.length === 0 ? null : 'pressed')],
      ['a chat instead of Home', 'start', { faults: ['chat-open'] }, 0, 'done'],
      ['the welcome steps instead of Home', 'start', { faults: ['welcome'] }, 6, 'not-home'],
    ])
  }, LONG)
})

describe('the folder calls', () => {
  test('W1: with no folder key nothing is written', async () => {
    await cases([['no key', 'workspace', { faults: [['set', { noKey: true }]] }, 88, 'folder-key', (r) => (changes(r) === 0 && !r.calls.some((c) => c.verb === 'push') && r.left.folder.length === 0 ? null : 'something was written')]])
  }, LONG)

  test('W2: the tablet file decides, not the answer of the app', async () => {
    await cases([
      ['the app says ok, the content differs', 'workspace', { faults: [['set', { writeLies: true }]] }, 4, 'workspace', (r) => (invoked(r, 'folder_read_many') + invoked(r, 'folder_delete') === 0 ? null : 'it went on')],
      ['the app says ok, the file stays', 'workspace', { faults: [['set', { deleteLies: true }]] }, 4, 'workspace', (r) => (invoked(r, 'saf_selftest') === 0 ? null : 'it went on')],
      ['the app reports another hash', 'workspace', { faults: [['set', { hashLies: true }]] }, 4, 'workspace', (r) => (invoked(r, 'folder_write') === 0 ? null : 'it went on')],
    ])
  }, LONG)

  test('W3: no export in the folder, and names the self-test accepts', async () => {
    const exported = [['file', { name: 'local-20261224.bin', text: 'mine' }], ['owned', `local-20261224.bin ${sha('mine')} tab0\n`]]
    const shape = /^[0-9a-f]{16}-/
    await cases([
      ['a recorded export', 'workspace', { faults: exported }, 4, 'exports-present', (r) => (changes(r) === 0 && !r.calls.some((c) => c.verb === 'push') && r.left.folder.join() === 'local-20261224.bin' ? null : 'something was written')],
      ['names', 'workspace', {}, 0, 'done', (r) => {
        const made = r.calls.filter((c) => c.verb === 'eval' && c.req.cmd === 'folder_write').map((c) => JSON.parse(decodeURIComponent(c.req.headers['x-risu-folder-args'])).rel)
        const names = [...made, ...r.left.folder]
        return made.length === 2 && names.every((n) => shape.test(n)) ? null : `names ${names}`
      }],
      ['put', 'put', {}, 0, 'done', (r) => (r.left.folder.every((n) => shape.test(n)) && r.left.folder.length === 1 ? null : `names ${r.left.folder}`)],
      ['import marker', 'import', {}, 0, 'done', (r) => (r.left.folder.every((n) => shape.test(n)) ? null : `names ${r.left.folder}`)],
    ])
  }, LONG)

  test('S2: start logs the guard code, where it ran from, and the installed build', async () => {
    const digest = (file) => sha(readFileSync(join(GUARD_DIR, file))).slice(0, 16)
    const from = /[\\/]\.claude[\\/]worktrees[\\/]/.test(GUARD_DIR) ? 'worktree' : 'main'
    const control = sha(readFileSync(join(GUARD_DIR, '..', '..', '..', '.claude', 'scripts', 'workflow-control.mjs'))).slice(0, 16)
    await cases([['start', 'start', {}, 0, 'done', (r) => all({
      hashes: r.log.some((l) => l.endsWith(`guard=${from} adbg=${digest('adbg.mjs')} tabfolder=${digest('tabfolder.mjs')} control=${control}`)),
      build: r.log.some((l) => l.endsWith(`build=${'a'.repeat(64)}`)),
    })]])
  }, LONG)
})

describe('install', () => {
  // The text the real tools print, with the package, label and certificate of the test build.
  const badging = (over = {}) => {
    const v = { name: APP, code: '10', label: 'RisuTanium Measure', split: '', ...over }
    return `package: name='${v.name}' versionCode='${v.code}' versionName='1'${v.split} platformBuildVersionName='16' platformBuildVersionCode='36' compileSdkVersion='36' compileSdkVersionCodename='16'\n`
      + `sdkVersion:'24'\napplication-label:'${v.label}'\napplication: label='${v.label}' icon='res/BW.xml'\n`
  }
  const signer = (n, digest) => `Signer #${n} certificate DN: C=US, O=Android, CN=Android Debug\nSigner #${n} certificate SHA-256 digest: ${digest}\n`
    + `Signer #${n} certificate SHA-1 digest: ${'2'.repeat(40)}\nSigner #${n} certificate MD5 digest: ${'3'.repeat(32)}\n`
  const OTHER = '1a09df80de5b40eb464e694315a2d82d2ae889b0b0aa05e824407a59334ba182'
  const notInstalled = (r) => (effects(r, 'pm install').length === 0 ? null : 'pm install was called')
  const refusedApk = (label, values) => [label, 'install', { faults: [['set', values]] }, 4, 'apk', notInstalled]

  test('N1 to N5: only the right APK reaches pm install', async () => {
    await cases([
      ['the real text of a good build', 'install', { faults: [['set', { badging: badging(), certs: signer(1, CERT), certsInstalled: signer(1, CERT) }]] }, 0, 'done', (r) => (effects(r, 'pm install').length === 1 ? null : 'no install')],
      refusedApk('N1 the own app under a test file name', { badging: badging({ name: MAIN }) }),
      refusedApk('N1 the own label', { badging: badging({ label: 'RisuTanium' }) }),
      refusedApk('N2 a split APK', { badging: badging({ split: " split='config.arm64_v8a'" }) }),
      refusedApk('N3 another signer', { certs: signer(1, OTHER) }),
      refusedApk('N3 a second signer', { certs: signer(1, CERT) + signer(2, OTHER) }),
      refusedApk('N3 the installed app has another signer', { certsInstalled: signer(1, OTHER) }),
      refusedApk('N4 a lower version', { badging: badging({ code: '4' }) }),
      ['N4 the same version', 'install', { faults: [['set', { badging: badging({ code: '5' }) }]] }, 0, 'done'],
      // The source changes after the guard has copied it: what is installed is the copy that was checked.
      ['N5 the file changes after the check', 'install', { faults: [['set', { swapSrc: true }]] }, 0, 'done'],
      refusedApk('N5 the tablet hash differs', { badPush: true }),
      ['N5 another file than the expected hash', 'install', { args: { '--expect-sha256': 'c'.repeat(64) } }, 4, 'apk', notInstalled],
    ])
  }, LONG)

  test('N6 and N7: an install that does not return, and no first install', async () => {
    await cases([
      ['N6', 'install', { faults: [['hang', 'install']] }, 85, 'install-open'],
      ['N7', 'install', { faults: [['set', { installed: false }]] }, 4, 'app-missing', (r) => notInstalled(r) ?? (r.calls.some((c) => c.verb === 'push') ? 'pushed' : null)],
    ])
  }, LONG)

  test('N8: the exact install command, the hash afterwards, and nothing left', async () => {
    const gone = (r) => (r.left.priv.includes('in.apk') ? 'in.apk stayed' : null)
    const command = (r) => {
      const sent = shells(r).map(body).filter((b) => b.includes('pm install'))
      return sent.length === 1 && sent[0].endsWith(' && { pm install -r --user 0 --pkg io.github.yor42.risutanium.measure /data/local/tmp/adbg-tf/in.apk >/dev/null; say sent $?; }') && !/ -[dtgp] /.test(sent[0]) ? null : `sent ${sent}`
    }
    await cases([
      ['success', 'install', {}, 0, 'done', (r) => gone(r) ?? command(r)],
      ['the installed hash differs', 'install', { faults: [['set', { installs: false }]] }, 4, 'build', gone],
      ['tools missing', 'install', { faults: [['set', { noTools: true }]] }, 88, 'tool', (r) => (r.calls.some((c) => c.verb === 'push') ? 'pushed' : null)],
      ['refused after the push', 'install', { faults: [['set', { badPush: true }]] }, 4, 'apk', gone],
      ['time limit', 'install', { faults: [['hang', 'install']] }, 85, 'install-open', gone],
      ['the next start removes one', 'start', { faults: [['file', { where: 'priv', name: 'in.apk' }]] }, 0, 'done', gone],
    ])
  }, LONG)
})

// ==== the picker proofs, on the fixtures of both devices ====
const edit = (screen, ...edits) => ['edit-dump', { screen, edits }]
const titleNode = (pkg, text, cls = 'android.widget.TextView') => `<node index="0" text="${text}" resource-id="android:id/title" class="${cls}" package="${pkg}" enabled="true" bounds="[5,5][9,9]" />`
const TITLE = (text, cls = 'android.widget.TextView') => `text="${text}" resource-id="android:id/title" class="${cls}"`
const extra = (markup) => ['</hierarchy>', `${markup}</hierarchy>`]
const refusedPicker = (label, stepName, faults, spec = {}) => [label, stepName, { ...spec, faults }, ...(stepName === 'grant' ? [85, 'owed'] : [6, 'picker']), nothingPressed]

describe('the picker proofs', () => {
  test('P1: the path bar and the window size, on the dumps of both devices', async () => {
    const folder = `text="RisuSafSelftest" resource-id="${DUI}:id/breadcrumb_text"`
    const tablet = [
      ['wrong name', [[folder, folder.replace('RisuSafSelftest', 'Download')]]],
      ['no folder crumb', [[`${folder}`, `text="RisuSafSelftest" resource-id="${DUI}:id/none"`]]],
      ['no path bar', [[`${DUI}:id/horizontal_breadcrumb`, `${DUI}:id/none`]]],
      ['the folder twice', [[folder, `text="RisuSafSelftest" resource-id="${DUI}:id/breadcrumb_text" class="android.widget.TextView" package="${DUI}" bounds="[1,1][9,9]" /><node ${folder}`]]],
      ['not last', [[folder, `text="RisuSafSelftest" resource-id="${DUI}:id/breadcrumb_text" class="android.widget.TextView" package="${DUI}" bounds="[1,1][9,9]" /><node text="deeper" resource-id="${DUI}:id/breadcrumb_text"`]]],
      ['a third item in front', [[folder, `text="more" resource-id="${DUI}:id/breadcrumb_text" class="android.widget.TextView" package="${DUI}" bounds="[1,1][9,9]" /><node ${folder}`]]],
      ['another window size', [['bounds="[0,0][2960,1848]"', 'bounds="[0,0][1848,2960]"']]],
    ]
    await cases([
      ...['import', 'save'].flatMap((s) => tablet.map(([label, edits]) => refusedPicker(`tablet ${s}: ${label}`, s, [edit(s, ...edits)]))),
      refusedPicker('tablet grant: wrong name', 'grant', [edit('tree', [folder, folder.replace('RisuSafSelftest', 'Download')])]),
      refusedPicker('tablet grant: third item', 'grant', [edit('tree', [folder, `text="more" resource-id="${DUI}:id/breadcrumb_text" class="android.widget.TextView" package="${DUI}" bounds="[1,1][9,9]" /><node ${folder}`])]),
      refusedPicker('note9: wrong name', 'import', [edit('import', ['text="RisuSafSelftest"', 'text="Download"'])], { serial: NOTE9 }),
      refusedPicker('note9: no path bar', 'import', [edit('import', [`${NDUI}:id/dropdown_breadcrumb`, `${NDUI}:id/none`])], { serial: NOTE9 }),
      refusedPicker('note9: another window size', 'import', [edit('import', ['bounds="[0,0][1080,2094]"', 'bounds="[0,0][2094,1080]"'])], { serial: NOTE9 }),
      refusedPicker('the Note 9 dump on the tablet', 'import', [['swap-dump', { screen: 'import', fixture: 'note9-import' }]]),
      refusedPicker('the tablet dump on the Note 9', 'import', [['swap-dump', { screen: 'import', fixture: 'tablet-import' }]], { serial: NOTE9 }),
      ['note9 control', 'import', { serial: NOTE9 }, 0, 'done'],
    ])
  }, LONG)

  test('P2: the marker once, by its text, in the file list', async () => {
    const rows = ['import', 'save'].flatMap((s) => [
      refusedPicker(`${s}: marker absent`, s, [edit(s, [TITLE('@MARKER@'), TITLE('other')])]),
      refusedPicker(`${s}: marker twice`, s, [edit(s, [TITLE('@MARKER@'), `text="@MARKER@" resource-id="android:id/title" class="android.widget.TextView" package="${DUI}" enabled="true" bounds="[5,5][9,9]" /><node index="1" ${TITLE('@MARKER@')}`])]),
    ])
    await cases([
      ...rows,
      refusedPicker('the name only in a description', 'import', [edit('import', [TITLE('@MARKER@'), TITLE('other')], extra(`<node content-desc="Preview @MARKER@" resource-id="android:id/title" class="android.widget.TextView" package="${DUI}" bounds="[5,5][9,9]" />`))]),
      refusedPicker('the whole name as a description in the list', 'import', [edit('import', [TITLE('@MARKER@'), `content-desc="@MARKER@" ${TITLE('other')}`])]),
      // The fixture itself names the file in its title and in the description of its preview button.
      ['title and description', 'import', {}, 0, 'done', (r) => (taps(r) === 1 ? null : 'no tap')],
    ])
  }, LONG)

  test('A3: the needle counts only inside its container', async () => {
    const row = TITLE('@ROW@')
    const away = [row, TITLE('other')]
    await cases([
      refusedPicker('no file list', 'import', [edit('import', [`${DUI}:id/dir_list`, `${DUI}:id/none`])]),
      refusedPicker('the row outside the list', 'import', [edit('import', away, extra(titleNode(DUI, '@ROW@')))]),
      refusedPicker('two lists, each with the row', 'import', [edit('import', extra(`<node resource-id="${DUI}:id/dir_list" bounds="[0,0][9,9]">${titleNode(DUI, '@ROW@')}</node>`))]),
      // Nodes nested in the list do not end it early: the row behind them is still inside.
      ['a nested subtree before the row', 'import', { faults: [edit('import', [row, `text="" resource-id="" bounds="[5,5][9,9]"><node text="" bounds="[5,5][9,9]"><node text="" bounds="[5,5][9,9]" /></node></node><node index="1" ${row}`])] }, 0, 'done', (r) => (taps(r) === 1 ? null : 'no tap')],
      refusedPicker('no save bar', 'save', [edit('save', [`${DUI}:id/container_save`, `${DUI}:id/none`])]),
      refusedPicker('the button outside the save bar', 'save', [edit('save', ['resource-id="android:id/button1"', 'resource-id="android:id/none"'], extra(`<node resource-id="android:id/button1" class="android.widget.Button" package="${DUI}" bounds="[5,5][9,9]" />`))]),
      refusedPicker('two buttons in the save bar', 'save', [edit('save', extra(`<node resource-id="${DUI}:id/container_save" bounds="[0,0][9,9]"><node resource-id="android:id/button1" class="android.widget.Button" package="${DUI}" bounds="[5,5][9,9]" /></node>`))]),
    ])
  }, LONG)

  test('P4: each step presses only on its own screen, with a fresh dump', async () => {
    const field = TITLE('@ROW@', 'android.widget.EditText')
    const swap = (screen, fixture) => ['swap-dump', { screen, fixture }]
    const exportThere = [['file', { name: `local-${DAY}.bin`, text: 'mine' }], ['owned', `local-${DAY}.bin ${sha('mine')} tab0\n`]]
    const old = (at, nth, ms) => ({ late: [{ fault: ['clock', ms], at, nth }] })
    await cases([
      refusedPicker('save: another name in the field', 'save', [edit('save', [field, field.replace('@ROW@', 'local-20200101.bin')])]),
      refusedPicker('save: a replace question', 'save', [edit('save', extra(`<node resource-id="${DUI}:id/alertTitle" text="Replace?" bounds="[5,5][9,9]" />`))]),
      ['save: the export name is taken', 'save', { faults: exportThere }, 4, 'file', (r) => (changes(r) + taps(r) === 0 ? null : 'it went on')],
      refusedPicker('import: row absent', 'import', [edit('import', [TITLE('@ROW@'), TITLE('other')])]),
      refusedPicker('import: row twice', 'import', [edit('import', [TITLE('@ROW@'), `text="@ROW@" resource-id="android:id/title" class="android.widget.TextView" package="${DUI}" enabled="true" bounds="[5,5][9,9]" /><node index="1" ${TITLE('@ROW@')}`])]),
      refusedPicker('import: row disabled', 'import', [edit('import', [`${TITLE('@ROW@')} package="${DUI}" content-desc="" checkable="false" checked="false" clickable="false" enabled="true"`, `${TITLE('@ROW@')} package="${DUI}" content-desc="" checkable="false" checked="false" clickable="false" enabled="false"`])]),
      ...['tablet-save', 'tablet-tree', 'tablet-allow'].map((f) => refusedPicker(`import on ${f}`, 'import', [swap('import', f)])),
      ...['tablet-import', 'tablet-tree', 'tablet-allow'].map((f) => refusedPicker(`save on ${f}`, 'save', [swap('save', f)])),
      ...['tablet-import', 'tablet-save', 'tablet-allow'].map((f) => refusedPicker(`grant on ${f}`, 'grant', [swap('tree', f)])),
      ['grant: the folder screen where Allow is due', 'grant', { faults: [swap('allow', 'tablet-tree')] }, 85, 'owed', (r) => (taps(r) === 1 ? null : `${taps(r)} taps`)],
      ...[11000, -5000].flatMap((ms) => [
        [`import dump ${ms} ms old`, 'import', old('dump', 1, ms), 6, 'picker', nothingPressed],
        [`save dump ${ms} ms old`, 'save', old('dump', 1, ms), 6, 'picker', nothingPressed],
        [`grant folder dump ${ms} ms old`, 'grant', old('dump', 1, ms), 85, 'owed', nothingPressed],
        [`grant Allow dump ${ms} ms old`, 'grant', old('dump', 2, ms), 85, 'owed', (r) => (taps(r) === 1 ? null : `${taps(r)} taps`)],
      ]),
      ['a dump 9 seconds old is good', 'import', old('dump', 1, 9000), 0, 'done'],
    ])
  }, LONG)

  test('P6: a broken grep is not a "no match"', async () => {
    const broken = (pattern) => [['set', { badGrep: pattern }]]
    await cases([
      refusedPicker('import: the alert title proof', 'import', broken('alertTitle')),
      refusedPicker('import: the no-text-field proof', 'import', broken('EditText')),
      refusedPicker('save: the button panel proof', 'save', broken('buttonPanel')),
      ['grant: the Allow question', 'grant', { faults: broken('dropdown_breadcrumb') }, 85, 'owed', (r) => (taps(r) === 1 ? null : `${taps(r)} taps`)],
    ])
  }, LONG)
})

describe('grant, its debt and start', () => {
  const nothingPicked = (r) => (invoked(r, 'folder_forget_all') === 0 && evals(r, 'pick-start').length === 0 && taps(r) === 0 ? null : 'something was called')
  const owed = (r) => (r.left.priv.includes('debt') ? null : 'no debt')
  const clear = (r) => (r.left.priv.includes('debt') ? 'the debt stayed' : null)
  const undone = (r, grants = 0) => {
    const got = parse(r)
    if (got.code !== 0 || got.word !== 'undone') return `start: ${got.code} ${got.word}`
    return clear(r) ?? (r.world.grants === grants ? null : `${r.world.grants} accesses`)
  }
  const untouched = (r) => (changes(r) + r.effects.length === 0 && invoked(r, 'saf_measure_release') === 0 ? null : 'something was stopped, opened or counted')

  test('P7: no press without a readable debt', async () => {
    await cases([
      ['cannot be written', 'grant', { late: [{ fault: 'debt-is-folder', at: 'debtwrite' }] }, 4, 'debt-write', nothingPicked],
      ['reads back wrong', 'grant', { faults: [['set', { badCat: true }]] }, 4, 'debt-write', nothingPicked],
    ])
  }, LONG)

  test('P5 (a) (b) (c): what grant proves, and what it never undoes', async () => {
    const forgotOnce = (r) => owed(r) ?? (invoked(r, 'folder_forget_all') === 1 ? null : `${invoked(r, 'folder_forget_all')} forgets`)
    const oneTap = (r) => forgotOnce(r) ?? (taps(r) === 1 ? null : `${taps(r)} taps`)
    const noTap = (r) => forgotOnce(r) ?? nothingPressed(r)
    const allow = (from, to) => [edit('allow', [from, to])]
    await cases([
      ['(a) an access already held is dropped first', 'grant', { faults: [['set', { grants: 1 }]] }, 0, 'done', (r) => clear(r) ?? (r.world.grants === 1 ? null : 'not held')],
      ['(a) the drop fails', 'grant', { faults: [['set', { grants: 1, forgetFails: true }]] }, 85, 'owed', (r) => owed(r) ?? (evals(r, 'pick-start').length === 0 ? null : 'folder_pick was called')],
      ['(b) the count is unreadable', 'grant', { faults: [['set', { countUnreadable: true }]] }, 88, 'count', (r) => clear(r) ?? nothingPicked(r)],
      ['(b) the folder screen is not proved', 'grant', { faults: ['bad-dump'] }, 85, 'owed', noTap],
      ['(b) the marker is not listed', 'grant', { faults: [edit('tree', [TITLE('@MARKER@'), TITLE('other')])] }, 85, 'owed', noTap],
      ['(c) the title is without the test app', 'grant', { faults: allow('RisuTanium Measure', 'Another app') }, 85, 'owed', oneTap],
      ['(c) the message is without the folder', 'grant', { faults: allow('"RisuSafSelftest"', '"Download"') }, 85, 'owed', oneTap],
      // The question is readable only after the fifteen seconds are over.
      ['(c) over fifteen seconds', 'grant', { faults: [['set', { allowAfter: 16000 }]] }, 85, 'owed', oneTap],
      ['(c) no reply in time', 'grant', { faults: [['set', { noReply: true }]] }, 85, 'owed', forgotOnce],
      // The access can land after a count read zero, so a zero never clears the debt.
      ['(c) a good reply and a count of zero', 'grant', { late: [{ fault: ['set', { countAs: 0 }], at: 'tap', nth: 2 }] }, 85, 'owed', forgotOnce],
      ['(c) the reply is an error, and the access lands later', 'grant', { faults: [['set', { replyKind: 'error' }]] }, 85, 'owed', forgotOnce],
    ])
  }, LONG)

  test('P5 (d1) (i): killed or aborted with the Allow question in front', async () => {
    const others = STEPS.filter((s) => s !== 'start').map((s) => ({ step: s }))
    const picker = { step: 'start' }
    const closed = (allow) => ({ step: 'start', faults: [['close-picker', allow]] })
    const refused = (r) => {
      const wrong = r.next.slice(0, others.length).filter((n) => parse(n).code !== 87 || parse(n).word !== 'debt' || changes(n) + n.effects.length > 0)
      if (wrong.length > 0) return `a step was not refused: ${wrong[0].line}`
      const held = r.next[others.length]
      const got = parse(held)
      if (got.code !== 93 || got.word !== 'front' || got.fields.debt !== 'owed') return `start with the picker: ${held.line}`
      const last = r.next.at(-1)
      return untouched(held) ?? owed(held) ?? undone(last) ?? (last.forwards.length === 0 ? null : 'a forward is left after the last start')
    }
    for (const allow of [false, true]) {
      await cases([
        [`(d1) killed after Use this folder, then ${allow ? 'Allow' : 'closed'}`, 'grant', { faults: [['set', { killAfter: 1 }]], then: [...others, picker, closed(allow)] }, 85, 'owed', (r) => (r.next.length === others.length + 2 ? refused(r) : 'steps missing')],
      ])
    }
    await cases([
      ['(i) the normal abort leaves the picker', 'grant', { faults: ['stop-leaves-picker'], late: [{ fault: ['front', 'other'], at: 'dump', nth: 2 }], then: [{ step: 'start' }, { step: 'start', faults: [['close-picker', false], ['set', { stopFront: 'home' }]] }] }, 85, 'owed', (r, got) => {
        if (got.fields.after !== 'picker' || !aborted(r)) return `after=${got.fields.after}`
        const held = parse(r.next[0])
        return held.code === 93 && held.fields.debt === 'owed' ? untouched(r.next[0]) ?? undone(r.next[1]) : r.next[0].line
      }],
    ])
  }, LONG)

  test('P5 (d2) (h): killed after Allow, and a pick left open in the old process', async () => {
    await cases([
      ['(d2) killed right after Allow', 'grant', { faults: [['set', { killAfter: 2 }]], then: [{ step: 'start' }, { step: 'end' }] }, 85, 'owed', (r) => {
        const start = r.next[0]
        if (effects(start, 'am force-stop').length !== 1 || effects(start, 'am start').length !== 1) return 'not stopped and opened'
        if (start.forwards.length > 0) return 'a forward is left after start'
        return undone(start) ?? (parse(r.next[1]).code === 0 ? null : r.next[1].line)
      }],
      ['(h) the old process does not end', 'start', { faults: ['debt', ['set', { pickAlive: true, pick: { done: false }, stopWorks: false }]] }, 85, 'owed', (r) => (invoked(r, 'folder_forget_all') + invoked(r, 'saf_measure_release') === 0 ? owed(r) : 'something was called in the old process')],
    ])
  }, LONG)

  test('P5 (e) (f) (g) (j): the debt goes only after a count of zero in the new process', async () => {
    const then = [{ step: 'start', faults: [['set', { canon: 'saf:5ea86fa2eca156aedfa695bef9a83432', countAs: null }]] }]
    const later = (r) => owed(r) ?? undone(r.next[0])
    await cases([
      ['(e) a release fails in start', 'start', { faults: ['debt', ['set', { grants: 1, releaseFails: true }]] }, 85, 'owed', owed],
      ['(f) the key differs', 'grant', { faults: [['set', { canon: 'saf:11111111111111111111111111111111' }]], then }, 85, 'owed', later],
      ['(f) the count is two', 'grant', { faults: [['set', { countAs: null }]], late: [{ fault: ['set', { countAs: 2 }], at: 'tap', nth: 2 }], then }, 85, 'owed', later],
      ['(g) a good grant keeps the access', 'grant', {}, 0, 'done', (r) => clear(r) ?? (r.world.grants === 1 ? null : 'the access is gone')],
      ['(j) a debt and an unknown dialog', 'start', { faults: ['debt', ['set', { loads: [['other']] }]] }, 6, 'question', (r, got) => clear(r) ?? (got.fields.debt === 'none' ? null : 'debt')],
      ['(j) a debt and an update offer', 'start', { faults: ['debt', ['set', { loads: [['offer']] }]] }, 0, 'undone', (r) => {
        const settled = r.calls.findIndex((c) => c.verb === 'eval' && c.req.cmd === 'folder_forget_all')
        const press = r.calls.findIndex((c) => c.verb === 'eval' && c.req.op === 'press')
        return settled >= 0 && settled < press ? clear(r) : 'the dialog was answered before the settle'
      }],
    ])
  }, LONG)

  test('P8: the order of start', async () => {
    const counts = (stops, opens) => (r) => (effects(r, 'am force-stop').length === stops && effects(r, 'am start').length === opens ? null : `${effects(r, 'am force-stop').length} stops, ${effects(r, 'am start').length} opens`)
    const front = ['front', 'app']
    await cases([
      ['the test app in front', 'start', { faults: [front] }, 0, 'done', counts(1, 1)],
      ['home shows only after three seconds', 'start', { faults: [front, ['set', { homeAfter: 3000 }]] }, 0, 'done', counts(1, 1)],
      ['home does not show within five seconds', 'start', { faults: [front, ['set', { homeAfter: 6000 }]] }, 93, 'front', counts(1, 0)],
      ['the process does not end, no debt', 'start', { faults: [front, 'stop-fails'] }, 85, 'app-running', (r, got) => counts(1, 0)(r) ?? (got.fields.debt === 'none' ? null : 'owed printed')],
    ])
  }, LONG)

  test('A1: start without the test app stops and opens nothing and touches no debt', async () => {
    const idle = (r) => (r.effects.length + changes(r) === 0 && !r.calls.some((c) => c.verb === 'forward' && c.rest[0] !== '--remove') ? null : 'something was done')
    await cases([
      ['no test app', 'start', { faults: [['set', { installed: false }]] }, 4, 'app-missing', (r, got) => idle(r) ?? (got.fields.debt === 'none' ? null : 'debt')],
      ['no test app, a debt', 'start', { faults: ['debt', ['set', { installed: false }]] }, 4, 'app-missing', (r, got) => idle(r) ?? owed(r) ?? (got.fields.debt === 'owed' ? null : 'debt')],
    ])
  }, LONG)
})

// ==== N1: the words of the ready check, against what visit 1 and the rehearsal read ====
// Columns: screen, the model's front, awake, windows [3], windows [4], then the measured words wake2 lock1 lock2 focus1 pick1 wins3 wins4 reader.
const tabletReadings = [
  ['tf-02 dark', 'shade', false, 0, 1, 'off open open other none 0 1 off'],
  ['tf-03 home', 'home', true, 1, 1, 'on open open home none 1 1 off'],
  ['tf-04 shade', 'shade', true, 1, 1, 'on open open other none 1 1 off'],
  ['tf-05 app', 'app', true, 1, 1, 'on open open app none 1 1 off'],
  ['tf-06 popup', 'app', true, 2, 2, 'on open open app none 2 2 off'],
  ['tf-07 split', 'app', true, 2, 3, 'on open open app none 2 3 off'],
  ...['tf-08 import', 'tf-09 save', 'tf-10 tree', 'tf-11 allow', 'tf-12 save again', 'tf-13 import again'].map((s) => [s, 'picker', true, 1, 1, 'on open open picker gdocs 1 1 off']),
]
const note9Readings = [
  ['reh tf-03 dark', 'shade', false, 0, 1, 'off open open other none 0 1 off'],
  ['reh tf-05 home', 'home', true, 1, 1, 'on open open home none 1 1 off'],
  ['reh tf-06 shade', 'shade', true, 1, 1, 'on open open other none 1 1 off'],
  ['reh tf-07 app', 'app', true, 1, 1, 'on open open app none 1 1 off'],
  ['reh tf-09 popup', 'app', true, 2, 2, 'on open open app none 2 2 off'],
  ['reh tf-10 split', 'app', true, 2, 2, 'on open open app none 2 2 off'],
  ...['reh tf-11 import', 'reh tf-12 save', 'reh tf-13 tree'].map((s) => [s, 'picker', true, 1, 1, 'on open open picker adocs 1 1 off']),
]

describe('the ready check reads what was measured', () => {
  test('N1: the stand-ins give the words of the measured screens', async () => {
    const tf = await import(/* @vite-ignore */ pathToFileURL(join(GUARD_DIR, 'tabfolder.mjs')).href)
    const { createRig } = await import('./lib/tab-sh/device.mjs')
    const saved = { TEMP: process.env.TEMP, TMP: process.env.TMP, TMPDIR: process.env.TMPDIR }
    const rig = await createRig(GUARD_DIR)
    const stubs = readFileSync(join(here, 'lib', 'tab-sh', 'stubs.sh'), 'utf8').replace(/\r/g, '')
    const failures = []
    try {
      await Promise.all([[TABLET, tabletReadings], [NOTE9, note9Readings]].flatMap(([serial, rows]) => rows.map(async ([screen, front, awake, w3, w4, words]) => {
        const world = Object.assign(rig.newWorld(serial, 'check'), { front, awake: awake ? 'INTERACTIVE_STATE_AWAKE' : 'INTERACTIVE_STATE_SLEEP', windows3: w3, windows4: w4 })
        const dir = mkdtempSync(join(scratch, 'n1-'))
        for (const [name, text] of Object.entries(rig.stateFiles(world))) writeFileSync(join(dir, name), text)
        const paths = { ...tf.PATHS, m0: `${dir.replace(/\\/g, '/')}/m0`, proc: `${dir.replace(/\\/g, '/')}/proc` }
        mkdirSync(join(dir, 'm0'))
        writeFileSync(join(dir, 'm0', 'ready'), 'hold')
        const script = join(dir, 'script.sh')
        writeFileSync(script, stubs + tf.readScript(tf.ROWS[serial], paths, 'home', 'hold'))
        const out = await new Promise((done) => execFile(rig.shell, [script.replace(/\\/g, '/')], { env: { FX: dir.replace(/\\/g, '/'), PATH: dirname(rig.shell), SystemRoot: process.env.SystemRoot ?? '' } }, (e, stdout) => done(stdout)))
        const said = Object.fromEntries([...out.matchAll(/^TF (\w+) (\w+)$/gm)].map((m) => [m[1], m[2]]))
        // The Note 9 row does not use count [3], so it is not compared there.
        const keys = ['wake2', 'lock1', 'lock2', 'focus1', 'pick1', 'wins3', 'wins4', 'reader']
        const differ = keys.filter((k, i) => !(serial === NOTE9 && k === 'wins3') && said[k] !== words.split(' ')[i])
        if (differ.length > 0) failures.push(`${screen}: ${differ.map((k) => `${k}=${said[k]}`).join(' ')}, measured ${words}`)
      })))
    } finally {
      Object.assign(process.env, saved)
      rig.close()
    }
    expect(failures).toEqual([])
  }, LONG)
})

// ==== limits, leftovers, records and proofs that must fail closed ====
// Each step's least lease time and time limit in seconds, as the reviewed step table has it.
const LIMIT = { start: 120, install: 300, put: 120, import: 240, save: 240, grant: 150, get: 120, rm: 60, workspace: 240, check: 60, end: 120 }
const sends = (word) => (c) => c.verb === 'shell' && body(c).includes(word)
const asks = (key, value) => (c) => c.verb === 'eval' && c.req[key] === value
const ABORT_BODY = `am force-stop ${APP} >/dev/null && say sent 0`
const OUTSIDE = 'tabfolder outside\n'
const MARK_TEXT = 'tabfolder marker\n'

describe('a step past its time limit sends nothing more', () => {
  test('G2-2a: every step, with a clock that moves on each device command and page message', async () => {
    // [step, what the call that falls due after the limit would be, code, word, whether the abort stop belongs]
    const rows = [
      ['start', sends('am start'), 4, 'adb', false],
      ['install', sends('pm install'), 4, 'adb', false],
      ['put', (c) => c.verb === 'push', 4, 'adb', false],
      ['get', (c) => c.verb === 'pull', 4, 'adb', false],
      ['rm', sends('own_rm '), 4, 'adb', false],
      ['end', sends('am force-stop'), 4, 'adb', false],
      ['check', asks('op', 'has-text'), 6, 'time', false],
      ['workspace', asks('cmd', 'saf_selftest'), 6, 'time', false],
      ['import', asks('target', 'restore-row'), 6, 'time', false],
      ['save', asks('target', 'start'), 6, 'time', true],
      ['grant', asks('cmd', 'folder_forget_all'), 85, 'owed', false],
    ]
    const failures = []
    await Promise.all(rows.map(async ([name, due, code, word, abort]) => {
      const good = await run(name, {})
      const limit = LIMIT[name] * 1000
      const nth = good.calls.filter((c) => c.verb !== 'http').findIndex(due)
      if (nth < 1) return failures.push(`${name}: the good run has no such call`)
      const r = await run(name, { faults: [['set', { callMs: Math.ceil(limit / nth) }]] })
      const got = parse(r)
      if (got.code !== code || got.word !== word) failures.push(`${name}: expected ${code} ${word}, got ${got.code} ${got.word}`)
      if (r.calls.some(due)) failures.push(`${name}: the call that fell due after the limit was sent`)
      if (aborted(r) !== abort) failures.push(`${name}: abort stop ${aborted(r)}`)
      for (const c of r.calls.filter((x) => x.verb !== 'http')) {
        const exempt = (c.verb === 'shell' && (body(c) === ABORT_BODY || body(c).includes('say left ') || (abort && c.at >= limit && /^home_pkg; read_c1\n/.test(body(c)))))
          || (c.verb === 'forward' && c.rest[0] === '--remove')
        if (exempt) continue
        const what = c.verb === 'shell' ? body(c).slice(0, 60) : c.verb === 'eval' ? `${c.req.op} ${c.req.target ?? c.req.cmd ?? ''}` : c.verb
        if (!(c.at < limit)) failures.push(`${name}: sent at ${c.at} of ${limit}: ${what}`)
        else if (!(c.timeout > 0 && c.timeout <= limit - c.at)) failures.push(`${name}: at ${c.at} of ${limit} bounded by ${c.timeout}: ${what}`)
      }
    }))
    expect(failures.slice(0, 20), `${failures.length} failing cases`).toEqual([])
  }, LONG)

  // The pause between two readings crosses the limit, so the next reading is the one that is refused.
  test('G2-2c: a wait that reaches the limit ends with the code of what it waited for', async () => {
    await cases(['import', 'save'].map((s) => [`${s}: no picker`, s, { faults: ['no-picker'] }, 6, 'time', (r) => (r.slept >= LIMIT[s] * 1000 ? null : `waited ${r.slept}`)]))
  }, LONG)

  test('G2-2b: the abort stop is sent only while the lease is live', async () => {
    const other = { fault: ['front', 'other'], at: 'dump' }
    await cases([
      ['live', 'import', { late: [other] }, 93, 'front', (r) => (aborted(r) ? null : 'no abort stop')],
      ['ran out', 'import', { late: [other, { fault: ['clock', 2000000], at: 'dump' }] }, 93, 'front', (r) => (aborted(r) ? 'the abort stop was sent' : null)],
    ])
  }, LONG)
})

describe('what is left is reported', () => {
  test('G2-3: a record whose file is still there after the removal is 85 leftover', async () => {
    const own = '00000000000000aa-x.bin'
    const mine = [['file', { name: own, text: 'mine' }], ['owned', `${own} ${sha('mine')} tab0\n`]]
    const stays = (r) => (r.left.folder.includes(own) && r.left.owned.includes(own) ? null : 'the file or its record is gone')
    await cases([
      ['end, rm fails', 'end', { faults: [...mine, ['set', { noRm: true }]] }, 85, 'leftover', (r) => stays(r) ?? (effects(r, 'am force-stop').length === 1 ? null : 'the app was not stopped')],
      ['start, rm fails', 'start', { faults: [...mine, ['set', { noRm: true }]] }, 85, 'leftover', stays],
    ])
  }, LONG)

  test('G2-4: a record that does not read back ends the step, and nothing is made after it', async () => {
    const bad = (text) => [['set', { badMv: text }]]
    const nothing = (r) => (r.calls.some((c) => c.verb === 'push') || r.left.folder.length > 0 ? 'something was made' : null)
    const quiet = (r) => (changes(r) + taps(r) === 0 ? null : 'the page or the screen was touched')
    const onlySource = (r) => (r.left.folder.join() === '00000000000000ff-in.bin' ? quiet(r) : `folder ${r.left.folder}`)
    await cases([
      ['put, the pending record', 'put', { faults: bad(' pending ') }, 4, 'file', nothing],
      ['put, the hash', 'put', { faults: bad(sha('synthetic backup')) }, 4, 'file'],
      ['import, the marker pending', 'import', { faults: bad('-mk.txt pending') }, 4, 'file', onlySource],
      ['import, the marker hash', 'import', { faults: bad(`-mk.txt ${sha(MARK_TEXT)}`) }, 4, 'file', quiet],
      ['save, the export pending', 'save', { faults: bad(`local-${DAY}.bin pending`) }, 4, 'file', nothingPressed],
      ['save, the export hash', 'save', { faults: bad(sha('synthetic export')) }, 4, 'file'],
      ['workspace, the put hash', 'workspace', { faults: bad(sha(OUTSIDE)) }, 4, 'file', (r) => (invoked(r, 'folder_hash') === 0 ? null : 'it went on')],
      ['workspace, the second pending', 'workspace', { faults: bad('-wsb.txt pending') }, 4, 'file', (r) => (invoked(r, 'folder_write') === 0 ? null : 'written')],
      ['workspace, the written hash', 'workspace', { faults: bad(sha('tabfolder first\n')) }, 4, 'file', (r) => (invoked(r, 'folder_read_many') === 0 ? null : 'it went on')],
      ['start, a folder record', 'start', { faults: bad(' dir ') }, 4, 'file', (r) => (r.left.folder.join() === 'a' ? null : `folder ${r.left.folder}`)],
    ])
  }, LONG)

  test('G2-5: a notice over a running card is no result, and an empty export is refused', async () => {
    await cases([
      ['a notice while the card runs', 'save', { faults: [['set', { afterSave: ['notice', 'running'] }]] }, 6, 'time', (r, got) => (got.fields.size === undefined ? null : 'a size was reported')],
      ['size 0', 'save', { faults: [['set', { exportText: '' }]] }, 4, 'file'],
    ])
  }, LONG)

  test('G2-6: a source is judged by the file it names, and a drive with no root is refused', async () => {
    const nothingSent = (r) => (r.calls.some((c) => c.verb === 'push') ? 'it was pushed' : null)
    await cases([
      ['a key file behind a drive letter', 'put', { faults: [['drive-src', { name: 'key.txt', option: '--src' }]] }, 4, 'file', nothingSent],
      ['any file behind a drive letter', 'put', { faults: [['drive-src', { name: 'other.bin', option: '--src' }]] }, 4, 'file', nothingSent],
      ['an APK behind a drive letter', 'install', { faults: [['drive-src', { name: 'new.apk', option: '--src' }]] }, 4, 'apk', nothingSent],
    ])
  }, LONG)

  test('G2-7: a malformed page reading is 6 element, and only a programming error widens the abort stop', async () => {
    const quiet = (r) => (aborted(r) ? 'the abort stop was sent' : null)
    await cases([
      ['an empty look in import', 'import', { faults: [['set', { emptyReading: true }]] }, 6, 'element', quiet],
      ['an empty look in check', 'check', { faults: [['set', { emptyReading: true }]] }, 6, 'element'],
      ['an empty answer to has-text', 'check', { faults: [['set', { emptyText: true }]] }, 6, 'element'],
      ['another error before any screen is asked for', 'import', { faults: [['set', { throwOn: { op: 'press', target: 'restore-row' } }]] }, 1, null, quiet],
      ['another error once one is asked for', 'save', { faults: [['set', { throwOn: { op: 'press', target: 'start' } }]] }, 1, null, (r) => (aborted(r) ? null : 'no abort stop')],
    ])
  }, LONG)

  test('G2-8: a settle checks the front before each try', async () => {
    await cases([
      ['another app after the first try', 'start', { faults: ['debt', ['set', { forgetFails: true, onForget: 'other' }]] }, 93, 'front',
        (r, got) => (invoked(r, 'folder_forget_all') === 1 && got.fields.debt === 'owed' ? null : `${invoked(r, 'folder_forget_all')} forgets, debt ${got.fields.debt}`)],
    ])
  }, LONG)

  test('G2-9: text inside a name is not a row or a marker', async () => {
    // A name with a `"` in it is written in single quotes with nothing inside them escaped.
    const imitation = (name) => `text='x text="${name}" resource-id="android:id/title" class="android.widget.TextView" package="${DUI}" enabled="true" bounds="[1,1][9,9]"' resource-id="android:id/title" class="android.widget.TextView"`
    await cases([
      refusedPicker('a row that only a name shows', 'import', [edit('import', [TITLE('@ROW@'), imitation('@ROW@')])]),
      refusedPicker('a marker that only a name shows, import', 'import', [edit('import', [TITLE('@MARKER@'), imitation('@MARKER@')])]),
      refusedPicker('a marker that only a name shows, save', 'save', [edit('save', [TITLE('@MARKER@'), imitation('@MARKER@')])]),
    ])
  }, LONG)

  test('G2-10: only the two name shapes are ever own', async () => {
    const planted = 'holiday.jpg'
    const record = [['file', { name: planted, text: 'a photo' }], ['owned', `${planted} ${sha('a photo')} tab0\n`]]
    const kept = (r) => (r.left.hashes[planted] === sha('a photo') ? null : 'the planted file is gone')
    const shaped = ['00000000000000aa-a.txt', '00000000000000ab-b-2.rtb', 'local-20261224.bin', 'local-20261223.rtb']
    const made = shaped.flatMap((name) => [['file', { name, text: 'mine' }], ['owned', `${name} ${sha('mine')} tab0\n`]])
    await cases([
      ['end beside a planted record', 'end', { faults: record }, 85, 'leftover', kept],
      ['start beside a planted record', 'start', { faults: record }, 94, null, (r, got) => kept(r) ?? (got.fields.count === '1' ? null : `count ${got.fields.count}`)],
      ['every shape the guard makes', 'end', { faults: made }, 0, 'done', (r) => (r.left.folder.length === 0 ? null : `left ${r.left.folder}`)],
    ])
  }, LONG)

  test('G2-11: each container of a needle occurs exactly once', async () => {
    const second = (pkg, id) => extra(`<node index="9" resource-id="${pkg}:id/${id}" bounds="[0,0][9,9]" />`)
    const twice = (stepName, screen, id, pkg = DUI, spec = {}) => refusedPicker(`${stepName} ${screen}: two ${id} (${pkg})`, stepName, [edit(screen, second(pkg, id))], spec)
    const nine = { serial: NOTE9 }
    const allow = (label, pkg, spec = {}) => [label, 'grant', { ...spec, faults: [edit('allow', second(pkg, 'buttonPanel'))] }, 85, 'owed', (r) => (taps(r) === 1 ? null : `${taps(r)} taps`)]
    await cases([
      twice('import', 'import', 'dir_list'),
      twice('import', 'import', 'horizontal_breadcrumb'),
      twice('save', 'save', 'dir_list'),
      twice('save', 'save', 'container_save'),
      twice('grant', 'tree', 'container_save'),
      twice('import', 'import', 'dir_list', NDUI, nine),
      twice('import', 'import', 'dropdown_breadcrumb', NDUI, nine),
      twice('save', 'save', 'container_save', NDUI, nine),
      twice('grant', 'tree', 'container_save', NDUI, nine),
      allow('tablet allow: two buttonPanel', DUI),
      allow('note9 allow: two buttonPanel', NDUI, nine),
    ])
  }, LONG)

  test('G2-12: a process that cannot be named counts as running', async () => {
    const stays = [['set', { linger: '4243' }]]
    await cases([
      ['end', 'end', { faults: stays }, 85, 'app-running'],
      ['start', 'start', { faults: stays }, 85, 'app-running', (r) => (effects(r, 'am start').length === 0 ? null : 'it was opened')],
    ])
  }, LONG)

  test('G2-14: the page link is closed before the step goes on', async () => {
    const tf = await import(/* @vite-ignore */ pathToFileURL(join(GUARD_DIR, 'tabfolder.mjs')).href)
    const real = globalThis.WebSocket
    let closed = false
    globalThis.WebSocket = class extends EventTarget {
      constructor() {
        super()
        this.readyState = 0
        setTimeout(() => { this.readyState = 1; this.dispatchEvent(new Event('open')) }, 0)
      }
      send() {}
      close() {
        this.readyState = 2
        setTimeout(() => { this.readyState = 3; closed = true; this.dispatchEvent(new Event('close')) }, 200)
      }
    }
    try {
      const link = await tf.realNet.socket('ws://127.0.0.1:1/devtools/page/p0')
      await link.close()
      expect(closed, 'close() returned while the socket was still closing').toBe(true)
    } finally { globalThis.WebSocket = real }
    await cases([['check', 'check', {}, 0, 'present', (r) => (r.closedFirst ? null : 'the line was printed before the link had closed')]])
  }, LONG)

  // The middle of each button or row, worked out from the bounds in the fixtures.
  test('G2-15a: each press lands in the middle of the proved node', async () => {
    const at = (...points) => (r) => (effects(r, 'input tap').join() === points.map((p) => `input tap ${p}`).join() ? null : `pressed ${effects(r, 'input tap')}`)
    await cases([
      ['tablet import', 'import', {}, 0, 'done', at('179 646')],
      ['tablet save', 'save', {}, 0, 'done', at('2873 1800')],
      ['tablet grant', 'grant', {}, 0, 'done', at('1480 1812', '2049 1791')],
      ['note9 import', 'import', { serial: NOTE9 }, 0, 'done', at('492 964')],
      ['note9 save', 'save', { serial: NOTE9 }, 0, 'done', at('927 2026')],
      ['note9 grant', 'grant', { serial: NOTE9 }, 0, 'done', at('540 2031', '870 1250')],
    ])
  }, LONG)

  test('G2-15b: a or b as a link is foreign, and workspace reads back what it wrote', async () => {
    const counted = (r, got) => (got.fields.count === '1' ? null : `count ${got.fields.count}`)
    await cases([
      ...['a', 'b'].flatMap((name) => ['start', 'put'].map((s) => [`${s} with ${name} as a link`, s, { faults: [['link-entry', name]] }, 94, null, counted])),
      ['the app reads other content', 'workspace', { faults: [['set', { readLies: true }]] }, 4, 'workspace', (r) => (invoked(r, 'folder_write') === 1 && invoked(r, 'folder_delete') === 0 ? null : 'it went on')],
    ])
  }, LONG)

  test('G2-15c: save waits for a size that no longer changes', async () => {
    const grown = 'synthetic export, grown'
    await cases([
      ['the file grows between two readings', 'save', { late: [{ fault: ['content', { name: `local-${DAY}.bin`, text: grown }], at: 'size', nth: 2 }] }, 0, 'done',
        (r, got) => (r.applied.length === 1 && got.fields.size === String(grown.length) && got.fields.sha256 === sha(grown) ? null : `size ${got.fields.size}, changed ${r.applied.length}`)],
    ])
  }, LONG)
})

// ==== a person's file with the export's name ====
describe('save never presses Save onto a name that is taken', () => {
  const theirs = 'their backup'
  const name = (format) => `local-${DAY}.${format}`
  const kept = (r) => (r.left.hashes[name('bin')] === sha(theirs) ? null : 'their file is changed or gone')
  const untapped = (r) => (taps(r) === 0 ? null : 'the screen was tapped')
  const recordLine = (r, format = 'bin') => (r.left.owned ?? '').split('\n').find((l) => l.startsWith(`${name(format)} `))
  const arrives = (at) => [{ fault: ['content', { name: name('bin'), text: theirs }], at }]
  const then = [{ step: 'end' }]

  test('F7a: theirs lands when the marker is written', async () => {
    await cases([['save', 'save', { late: arrives('marker'), then }, 4, 'file', (r) => untapped(r)
      ?? (recordLine(r) === undefined ? null : `recorded: ${recordLine(r)}`) ?? kept(r.next[0]) ?? (parse(r.next[0]).code === 0 ? null : r.next[0].line)]])
  }, LONG)

  test('F7b: theirs lands right before the Save tap', async () => {
    await cases([['save', 'save', { late: arrives('tap'), then }, 4, 'file', (r) => untapped(r) ?? kept(r.next[0])]])
  }, LONG)

  test('F7f: the folder becomes a link right before the Save tap', async () => {
    await cases([['save', 'save', { late: [{ fault: 'folder-link', at: 'tap' }] }, 4, 'folder', (r) => (r.applied.length === 1 ? untapped(r) : 'never swapped')]])
  }, LONG)

  test('F7g: a good save records the hash, and end removes the export', async () => {
    await cases(['bin', 'rtb'].map((format) => [format, 'save', { format, then }, 0, 'done', (r) => all({
      'the record holds the hash': recordLine(r, format)?.split(' ')[1] === sha('synthetic export'),
      'end is done': parse(r.next[0]).code === 0,
      'the folder is empty after end': r.next[0].left.folder.length === 0,
    })]))
  }, LONG)
})

describe('a screen that has just opened gets up to three looks', () => {
  const dumps = (r) => effects(r, 'uiautomator').length
  const looked = (n) => (r) => (dumps(r) === n ? null : `${dumps(r)} dumps`)
  // Nothing is pressed or tapped from the first dump on.
  const still = (r) => {
    const from = r.calls.findIndex((c) => c.verb === 'shell' && /uiautomator dump /.test(body(c)))
    return nothingPressed(r) ?? (r.calls.slice(from).some((c) => c.verb === 'eval' && c.req.op === 'press') ? 'the page was pressed' : null)
  }
  const badAt = (nth, badDump) => ({ fault: ['set', { badDump }], at: 'dump', nth })

  test('G3-F1a: the first dump is incomplete and the second is good', async () => {
    const late = [badAt(1, true), badAt(2, false)]
    await cases([
      ['import', 'import', { late }, 0, 'done', looked(2)],
      ['save', 'save', { late }, 0, 'done', looked(2)],
      // The folder screen twice, then the Allow question once.
      ['grant', 'grant', { late }, 0, 'done', looked(3)],
    ])
  }, LONG)

  test('G3-F1b: a screen that stays wrong is refused after three dumps, with nothing pressed', async () => {
    const wrong = (screen) => ({ faults: [edit(screen, [TITLE('@MARKER@'), TITLE('other')])] })
    const three = (r) => looked(3)(r) ?? still(r)
    await cases([
      ['import', 'import', wrong('import'), 6, 'picker', three],
      ['save', 'save', wrong('save'), 6, 'picker', three],
      ['grant', 'grant', wrong('tree'), 85, 'owed', three],
    ])
  }, LONG)

  test('G3-F1c: a front that changes between two dumps ends the looks at once', async () => {
    const late = [badAt(1, true), { fault: ['front', 'other'], at: 'dump', nth: 2 }]
    const one = (r) => looked(1)(r) ?? still(r)
    await cases([
      ['import', 'import', { late }, 93, 'front', one],
      ['save', 'save', { late }, 93, 'front', one],
      ['grant', 'grant', { late }, 85, 'owed', one],
    ])
  }, LONG)
})

describe('an open chat', () => {
  test('stops check, and neither start nor import', async () => {
    const chat = ['chat-open']
    await cases([
      ['check', 'check', { faults: chat }, 6, 'not-home'],
      ['start', 'start', { faults: chat }, 0, 'done'],
      ['import', 'import', { faults: chat }, 0, 'done'],
    ])
  }, LONG)
})

describe('the way to Settings', () => {
  test('save and import reach the data page from Home and from either chat screen', async () => {
    // The presses before the data page's menu entry.
    const route = (...expected) => (r) => {
      const got = r.presses.map((p) => p.target)
      const way = got.slice(0, got.indexOf('data-page'))
      return way.join() === expected.join() ? null : `way ${way.join()}`
    }
    const menu = ['menu', 'settings', 'rail-settings', 'rail-menu', 'rail-settings']
    const direct = ['menu', 'settings', 'rail-settings']
    const closed = ['menu', 'settings', 'rail-settings', 'rail-menu', 'open-sidebar', 'settings', 'rail-settings', 'rail-menu', 'rail-settings']
    const closedNew = ['menu', 'settings', 'rail-settings', 'rail-menu', 'open-sidebar', 'settings']
    const layouts = [
      ['Home', {}, menu],
      ['a classic chat', { faults: ['chat-open'] }, menu],
      ['Home, the hamburger at the bottom', { faults: [['set', { hamburgerBottom: true }]] }, menu],
      ['Home, the entry on the rail', { faults: [['set', { menuSideBar: true }]] }, direct],
      ['a classic chat, the entry on the rail', { faults: ['chat-open', ['set', { menuSideBar: true }]] }, direct],
      ['a chat on the new chat screen', { faults: ['new-chat'] }, ['menu', 'settings']],
      ['a classic chat with the sidebar closed', { faults: ['chat-open', 'sidebar-closed'] }, closed],
      ['a new chat screen with the sidebar closed', { faults: ['new-chat', 'sidebar-closed'] }, closedNew],
      ['a classic chat on the phone layout', { serial: NOTE9, faults: ['chat-open'] }, closed],
      ['a new chat screen on the phone layout', { serial: NOTE9, faults: ['new-chat'] }, closedNew],
    ]
    await cases(['save', 'import'].flatMap((step) => layouts.map(([what, spec, way]) => [`${step}: ${what}`, step, spec, 0, 'done', route(...way)])))
  }, LONG)
})

describe('a step after a step that leaves the data page open', () => {
  test('does not press the menu entry that is no longer there', async () => {
    const again = (r) => {
      const got = parse(r.next[0])
      if (got.code !== 0) return `then: ${r.next[0].line}`
      return pressed(r.next[0], 'data-page') === 0 ? null : 'pressed the menu entry again'
    }
    const gone = ['marker-gone']
    await cases([
      ['save, then save', 'save', { then: [{ step: 'save', format: 'rtb', faults: gone }] }, 0, 'done', again],
      ['save, then import', 'save', { then: [{ step: 'import', faults: gone }] }, 0, 'done', again],
    ])
  }, LONG)
})

describe('check after a step that leaves Settings open', () => {
  test('G3-F2b: Home hidden under Settings is 6 not-home, never absent', async () => {
    await cases([
      ['save, then check', 'save', { then: [{ step: 'check' }] }, 0, 'done', (r) => {
        const got = parse(r.next[0])
        return got.code === 6 && got.word === 'not-home' ? null : `check: ${r.next[0].line}`
      }],
    ])
  }, LONG)
})
