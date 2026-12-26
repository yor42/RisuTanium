// Downgrade check T39: data written by the branch, read by the server modules of ccac28944.
const fs = require('fs'), os = require('os'), path = require('path'), crypto = require('crypto')
const NEW = process.argv[2], OLD = process.argv[3]
const base = fs.mkdtempSync(path.join(os.tmpdir(), 't39-'))
const E = 'e'.repeat(32), HOUR = 3600000
const keyOf = (n) => `00000000-0000-4000-8000-00000000000${n}`
let failed = 0
const check = (name, ok, more = '') => { if (!ok) failed++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name} ${more}`) }
function rig(mods, saveDir) {
    const { createScheduleLease, resolvePeriods } = require(path.join(mods, 'scheduleLease.cjs'))
    const { createScheduleState, STATE_LIMIT_BYTES, encodeStateFile } = require(path.join(mods, 'scheduleState.cjs'))
    const { createScheduleOutbox } = require(path.join(mods, 'scheduleOutbox.cjs'))
    const { createSchedulePauses } = require(path.join(mods, 'schedulePauses.cjs'))
    const st = path.join(saveDir, '__schedule-state.json')
    if (!fs.existsSync(st)) fs.writeFileSync(st, encodeStateFile({ rev: 1, doc: { restoreGen: 0 }, extra: { outboxEpoch: E } }))
    const log = () => {}
    const lease = createScheduleLease({ fs, saveDir, monoNow: () => performance.now(), wallNow: Date.now, randomBytes: crypto.randomBytes, hostname: 'h', pid: process.pid, periods: resolvePeriods({ refreshMs: 60000, staleMs: 180000, pollMs: 30000 }, log), timers: { setTimeout: (f, m) => setTimeout(f, m).unref(), clearTimeout }, log })
    lease.start?.()
    const state = createScheduleState({ fs, saveDir, lease, limitBytes: STATE_LIMIT_BYTES, log })
    let pauses
    const outbox = createScheduleOutbox({ fs, saveDir, lease, state, log, releaseEntry: (k, l) => pauses.releaseEntry(k, l) })
    pauses = createSchedulePauses({ fs, saveDir, lease, state, outbox, transaction: async (f) => f(), grantsRevision: () => 3, epochOf: () => 'a'.repeat(32), log })
    return { pauses, outbox }
}
const blob = (n) => ({ kind: 'sched', v: 1, id: `item-${n}`, slot: '2026-12-25T10:00', slotAt: 1000000, conversationId: 'c', stamp: 's', text: 't' })
const pause = (n, asked, rows) => ({
    blob: blob(n), arm: { hash: 'h'.repeat(64), at: 10 }, itemAt: 20, assistant: '11111111-2222-4333-8444-555555555555',
    ask: { tool: 'folder_write', url: 'internal:folder', args: JSON.stringify({ content: 'x', path: `f${asked}.txt` }), pre: 'absent', summary: 'write', kind: 'mutating', view: { action: [], instructionTarget: false, replacement: null, offerAlways: false } },
    tools: { v: 1, ran: asked, policy: 'deny', exceptions: [] }, run: { asked, rounds: asked, covers: 0, rows },
})
const header = (n, needs, call, bodyBytes = 0) => JSON.stringify({ v: 1, kind: 'reply', key: keyOf(n), restoreGen: 0, at: 5, needs, bodyBytes, blob: { ...blob(n), call } })
const once = (q) => ({ question: q, d: 'once', auth: { epoch: 'a'.repeat(32), grants: 3 } })
const want = (name, a, s = 200) => check(name, a.status === s, `${a.status} ${JSON.stringify(a.body).slice(0, 160)}`)
const row = { tool: 'folder_write', path: 'f1.txt', outcome: 'ran', args: 'b'.repeat(64), made: true, byAnswer: true }
const files = (dir) => { const out = {}; for (const e of fs.readdirSync(dir, { recursive: true })) { const p = path.join(dir, e); if (fs.statSync(p).isFile() && !/lock|state\.json/.test(e)) out[e.replaceAll('\\', '/')] = crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex') } return out }
;(async () => {
    const a = path.join(base, 'new'); fs.mkdirSync(a)
    const n = rig(NEW, a)
    const go = async (i) => { want(`new: create ${i}`, n.pauses.create({ key: keyOf(i), restoreGen: 0, hours: 24, pause: pause(i, 1, []) })); want(`new: answer ${i}`, await n.pauses.answer(keyOf(i), once(1))); want(`new: claim ${i}`, await n.pauses.claim(keyOf(i), { claim: `c${i}` })); want(`new: continue ${i}`, await n.pauses.proceed(keyOf(i), { claim: `c${i}` })) }
    await go(1); want('new: again 1', await n.pauses.again(keyOf(1), { claim: 'c1', hours: 24, pause: pause(1, 2, [row]) }))
    await go(2)
    await go(3); await go(5)
    const held = fs.readFileSync(path.join(a, '__schedule-pauses', `${keyOf(5)}.json`))
    for (const i of [3, 5]) want(`new: finish ${i} with a reply`, n.pauses.finish(keyOf(i), { claim: `c${i}`, header: header(i, ['paused-call', 'paused-run'], { name: 'folder_write', summary: 'f1.txt', outcome: 'ran' }, 5), body64: Buffer.from('reply').toString('base64') }))
    want('new: create 4 (first question, with run)', n.pauses.create({ key: keyOf(4), restoreGen: 0, hours: 24, pause: pause(4, 1, [row]) }))
    fs.writeFileSync(path.join(a, '__schedule-pauses', `${keyOf(5)}.json`), held) // the record landed, the entry was not removed yet

    const b = path.join(base, 'old'); fs.cpSync(a, b, { recursive: true, filter: (s) => !/lock/.test(path.basename(s)) })
    const o = rig(OLD, b)
    const before = files(b)
    const same = (name, i) => { const now = files(b); const mine = Object.keys(before).filter((f) => f.includes(keyOf(i))); check(name, mine.length > 0 && mine.every((f) => now[f] === before[f]), mine.join(' ')) }
    const list = o.pauses.list(); console.log('old: list', JSON.stringify(list.body.items ?? list.body).slice(0, 900))
    console.log('old: outbox', JSON.stringify(o.outbox.list({}).body).slice(0, 600))
    want('old: answer continuing 2 refused', await o.pauses.answer(keyOf(2), once(1)), 409)
    want('old: claim continuing 2 refused', await o.pauses.claim(keyOf(2), { claim: 'x' }), 409)
    want('old: finish continuing 2 refused', o.pauses.finish(keyOf(2), { claim: 'c2', header: header(2, ['paused-call'], { name: 'folder_write', summary: 'f1.txt', outcome: 'ran' }) }), 409)
    same('old: the continuing entry keeps its bytes', 2)
    const c = o.outbox.consume({ key: keyOf(3), as: 'deliver', restoreGen: 0 }); console.log('old: consume paused-run', c.status, JSON.stringify(c.body))
    same('old: the paused-run record keeps its bytes', 3)
    for (const [i, q] of [[4, 1], [1, 2]]) {
        want(`old: answer question ${q} of ${i}`, await o.pauses.answer(keyOf(i), once(q))); want(`old: claim ${i}`, await o.pauses.claim(keyOf(i), { claim: 'k' }))
        const e = JSON.parse(fs.readFileSync(path.join(b, '__schedule-pauses', `${keyOf(i)}.json`), 'utf8')); check(`old: ${i} keeps run and firstQuestion`, e.pause.run?.asked === q && (q === 1 || e.firstQuestion === 2), `state ${e.state}`)
        want(`old: finish ${i}`, o.pauses.finish(keyOf(i), { claim: 'k', header: header(i, ['paused-call'], { name: 'folder_write', summary: 'f.txt', outcome: 'ran' }) }))
        check(`old: entry ${i} is gone after landing`, !fs.existsSync(path.join(b, '__schedule-pauses', `${keyOf(i)}.json`)))
    }
    const after = files(b); check('old: the record beside a landed entry is kept', Object.keys(before).filter((f) => f.includes(keyOf(5)) && !f.includes('pauses')).every((f) => after[f] === before[f]))
    console.log('old: entry 5 on disk after its record landed:', fs.existsSync(path.join(b, '__schedule-pauses', `${keyOf(5)}.json`)))

    const d = path.join(base, 'again'); fs.cpSync(b, d, { recursive: true, filter: (s) => !/lock/.test(path.basename(s)) })
    const u = rig(NEW, d); const l2 = u.pauses.list().body.items.map((x) => [x.key.slice(-1), x.class, x.state]); check('updated again: entry 2 is live and continuing', l2.some((x) => x[0] === '2' && x[2] === 'continuing'), JSON.stringify(l2))
    want('updated again: consume the paused-run record', u.outbox.consume({ key: keyOf(3), as: 'deliver', restoreGen: 0 }))
    fs.rmSync(base, { recursive: true, force: true })
    console.log(failed === 0 ? 'ALL OK' : `${failed} FAILED`); process.exit(failed ? 1 : 0)
})()
