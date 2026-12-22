// @vitest-environment node
/**
 * The schedule state file module (`server/node/scheduleState.cjs`) over the
 * real lease: the v1 file format, the write order and commit point, the
 * holder-memory validity, fencing and error containment. Files come from the
 * real `encodeStateFile` or a real put; locks from the real `encodeLock`.
 * Every row is a new rule proven by its mutant: the base has no schedule
 * routes, so there is no pre-fix reproducer.
 */
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, test } from 'vitest'
import {
    cleanupTempDirs,
    change,
    createClock,
    createRecordingFs,
    createStateRig,
    errorWithCode,
    expectNoThen,
    foreignLockText,
    listDir,
    lockPathOf,
    makeTempDir,
    nextWriteId,
    readLockFields,
    readStateText,
    stateModule,
    statePathOf,
    writeLockText,
    writeStateDoc,
    type Answer,
    type StateRig,
} from './scheduleTestHarness'

afterEach(() => {
    cleanupTempDirs()
})

const STRAY = '__schedule-state.json.tmp-0123456789abcdef'
const STRAY_B = '__schedule-state.json.tmp-fedcba9876543210'
const RENAME_STATE = 'renameSync state-tmp>state'

// The epoch the rig's seeded generator yields on its nth draw: the 16 bytes
// are the 2-byte draw counter, the seed byte and a zero last byte.
function epochHex(draw: number): string {
    return `${draw.toString(16).padStart(4, '0')}${'65'.repeat(13)}00`
}

// A state file as the server writes it after a first put or a clear: the
// epoch member follows the doc.
function stateText(rev: number, doc: string, draw: number): string {
    return `{"v":1,"rev":${rev},"doc":${doc},"outboxEpoch":"${epochHex(draw)}"}`
}

function stateTemps(dir: string): string[] {
    return listDir(dir).filter((name) => name.startsWith('__schedule-state.json.tmp-'))
}

function lockTemps(dir: string): string[] {
    return listDir(dir).filter((name) => name.startsWith('__schedule.lock.tmp-'))
}

function ok(answer: Answer, status = 200): Record<string, unknown> {
    expect(answer.status).toBe(status)
    return answer.body
}

// A rig whose lease already holds the lock and has written rev 1.
function writtenRig(doc: Record<string, unknown> = { a: 1 }, options: Parameters<typeof createStateRig>[0] = {}): StateRig {
    const rig = createStateRig(options)
    expect(rig.state.put(change(0, doc)).status).toBe(200)
    return rig
}

describe('file format', () => {
    test('encodeStateFile writes v, rev, doc and then the extra members in their order', () => {
        const text = stateModule.encodeStateFile({ rev: 3, doc: { a: 1 }, extra: { z: 1, a: { b: 2 } } })
        expect(text).toBe('{"v":1,"rev":3,"doc":{"a":1},"z":1,"a":{"b":2}}')
        expect(Object.keys(JSON.parse(text))).toEqual(['v', 'rev', 'doc', 'z', 'a'])
        expect(stateModule.encodeStateFile({ rev: 1, doc: {}, extra: { rev: 9, v: 9, doc: 9 } })).toBe('{"v":1,"rev":1,"doc":{}}')
    })

    describe('decodeStateFile classification', () => {
        function decode(prepare: (dir: string) => void, limit = stateModule.STATE_LIMIT_BYTES, setup?: (rec: ReturnType<typeof createRecordingFs>) => void) {
            const dir = makeTempDir()
            prepare(dir)
            const rec = createRecordingFs(dir)
            setup?.(rec)
            return stateModule.decodeStateFile(rec.fs, statePathOf(dir), limit)
        }

        test('a missing file is absent', () => {
            expect(decode(() => undefined)).toMatchObject({ mode: 'absent', rev: 0, doc: null })
        })

        test('a whole, valid v1 file is ok and keeps its unknown members', () => {
            const decoded = decode((dir) => writeStateDoc(dir, 4, { a: 1 }, { later: [1, 2] }))
            expect(decoded).toEqual({ mode: 'ok', rev: 4, doc: { a: 1 }, extra: { later: [1, 2] } })
        })

        test.each([
            ['garbage bytes', 'not json'],
            ['torn JSON', '{"v":1,"rev":2,"doc":{"a"'],
            ['a newer version', '{"v":2,"rev":1,"doc":{}}'],
            ['rev 0', '{"v":1,"rev":0,"doc":{}}'],
            ['a fractional rev', '{"v":1,"rev":1.5,"doc":{}}'],
            ['a doc that is an array', '{"v":1,"rev":1,"doc":[]}'],
            ['a missing doc', '{"v":1,"rev":1}'],
            ['an empty file', ''],
        ])('%s is unreadable', (_name, text) => {
            const decoded = decode((dir) => writeFileSync(statePathOf(dir), text))
            expect(decoded).toMatchObject({ mode: 'unreadable', doc: null })
        })

        test('a regular file over the cap is unreadable without being read', () => {
            const dir = makeTempDir()
            writeStateDoc(dir, 1, { pad: 'x'.repeat(200) })
            const rec = createRecordingFs(dir)
            expect(stateModule.decodeStateFile(rec.fs, statePathOf(dir), 100).mode).toBe('unreadable')
            expect(rec.ops()).not.toContain('readFileSync state')
        })

        test('a stat error, a read error and a directory are errors, never unreadable', () => {
            expect(() => decode((dir) => writeStateDoc(dir, 1, {}), undefined, (rec) => rec.fail('statSync', 'state', { code: 'EIO' }))).toThrow(stateModule.StateIoError)
            expect(() => decode((dir) => writeStateDoc(dir, 1, {}), undefined, (rec) => rec.fail('readFileSync', 'state', { code: 'EIO' }))).toThrow(stateModule.StateIoError)
            expect(() => decode((dir) => writeStateDoc(dir, 1, {}), undefined, (rec) => rec.fail('statSync', 'state', () => errorWithCode('EACCES')))).toThrow(/stat/)
            // A directory named like the file.
            expect(() => decode((dir) => mkdirSync(statePathOf(dir)))).toThrow(/regular file/)
        })
    })

    describe('request parsing', () => {
        const base = { kind: 'change', ifRev: 0, writeId: 'a'.repeat(32), doc: {} }

        test('a complete body is accepted and unknown members are ignored', () => {
            expect(stateModule.parsePutBody({ ...base, extra: 1 })).toEqual({
                ok: true,
                value: { kind: 'change', ifRev: 0, writeId: 'a'.repeat(32), doc: {}, replaceUnreadable: false },
            })
            expect(stateModule.parsePutBody({ ...base, kind: 'restore-clear', replaceUnreadable: true })).toMatchObject({ ok: true, value: { replaceUnreadable: true } })
        })

        test.each([
            ['an array body', []],
            ['a null body', null],
            ['an unknown kind', { ...base, kind: 'delete' }],
            ['a negative ifRev', { ...base, ifRev: -1 }],
            ['a fractional ifRev', { ...base, ifRev: 1.5 }],
            ['a string ifRev', { ...base, ifRev: '1' }],
            ['an unsafe ifRev', { ...base, ifRev: 2 ** 53 }],
            ['an upper-case writeId', { ...base, writeId: 'A'.repeat(32) }],
            ['a short writeId', { ...base, writeId: 'a'.repeat(31) }],
            ['an array doc', { ...base, doc: [] }],
            ['a null doc', { ...base, doc: null }],
            ['replaceUnreadable on a change', { ...base, replaceUnreadable: true }],
            ['replaceUnreadable on a notice', { ...base, kind: 'notice', replaceUnreadable: true }],
        ])('%s is a 400', (_name, body) => {
            const parsed = stateModule.parsePutBody(body)
            expect(parsed).toMatchObject({ status: 400, body: { code: 'schedule-bad-request' } })
        })

        test('the read query takes since and writeId only in their forms', () => {
            expect(stateModule.parseReadQuery({})).toEqual({ ok: true, value: { since: undefined, writeId: undefined } })
            expect(stateModule.parseReadQuery({ since: '5', writeId: 'b'.repeat(32) })).toEqual({ ok: true, value: { since: 5, writeId: 'b'.repeat(32) } })
            for (const query of [{ since: '-1' }, { since: '1.5' }, { since: 'abc' }, { since: '' }, { since: ['1'] }, { writeId: 'zz' }, { writeId: 'B'.repeat(32) }]) {
                expect(stateModule.parseReadQuery(query)).toMatchObject({ status: 400 })
            }
        })
    })
})

describe('T1-4b write order and the directory sync', () => {
    test('a write is temp write and fsync, guard reads, rename, then directory open, fsync and close', () => {
        const rig = writtenRig()
        rig.rec.clearLog()
        expect(ok(rig.state.put(change(1, { a: 2 })))).toEqual({ rev: 2, flushed: true })
        expect(rig.rec.ops()).toEqual([
            'openSync state-tmp',
            'writeSync state-tmp',
            'fsyncSync state-tmp',
            'closeSync state-tmp',
            'statSync state',
            'readFileSync state',
            'readFileSync lock',
            RENAME_STATE,
            'openSync dir',
            'fsyncSync dir',
            'closeSync dir',
        ])
        expect(rig.rec.log[0]).toMatchObject({ flags: 'wx', mode: 0o600 })
        expect(rig.rec.openFds()).toEqual([])
        expect(stateTemps(rig.dir)).toEqual([])
        expect(readStateText(rig.dir)).toBe(stateText(2, '{"a":2}', 1))
    })

    test.each(['EPERM', 'EISDIR', 'EINVAL'])('a directory sync %s answers 200 flushed:false and warns once over two writes', (code) => {
        const rig = createStateRig()
        rig.rec.fail('fsyncSync', 'dir', { code })
        expect(ok(rig.state.put(change(0, { a: 1 })))).toEqual({ rev: 1, flushed: false })
        expect(ok(rig.state.put(change(1, { a: 2 })))).toEqual({ rev: 2, flushed: false })
        expect(rig.logs.filter((message) => message.includes('cannot be synced'))).toHaveLength(1)
        expect(rig.rec.openFds()).toEqual([])
    })

    test('a directory open that is refused also answers flushed:false', () => {
        const rig = createStateRig()
        rig.rec.fail('openSync', 'dir', { code: 'EISDIR' })
        expect(ok(rig.state.put(change(0, { a: 1 })))).toEqual({ rev: 1, flushed: false })
    })

    test('a directory sync EIO answers 500 schedule-flush-failed, yet the file, the memory and the writeId are applied', () => {
        const rig = createStateRig()
        rig.rec.fail('fsyncSync', 'dir', { code: 'EIO' })
        const value = change(0, { a: 1 })
        const answer = rig.state.put(value)
        expect(answer.status).toBe(500)
        expect(answer.body).toMatchObject({ code: 'schedule-flush-failed', rev: 1, applied: true })
        expect(readStateText(rig.dir)).toBe(stateText(1, '{"a":1}', 1))
        expect(rig.state.read().body).toMatchObject({ rev: 1, mode: 'ok' })
        expect(rig.state.read({ writeId: value.writeId }).body).toMatchObject({ applied: true, rev: 1 })
        expect(rig.rec.openFds()).toEqual([])
    })

    test('an equal doc after a failed flush syncs the directory again and answers flushed:true with no temp or rename', () => {
        const rig = createStateRig()
        rig.rec.fail('fsyncSync', 'dir', { code: 'EIO' })
        expect(rig.state.put(change(0, { a: 1 })).status).toBe(500)
        rig.rec.clearFaults()
        rig.rec.clearLog()
        expect(ok(rig.state.put(change(1, { a: 1 })))).toEqual({ rev: 1, flushed: true, unchanged: true })
        const ops = rig.rec.ops()
        expect(ops.slice(-3)).toEqual(['openSync dir', 'fsyncSync dir', 'closeSync dir'])
        expect(ops).not.toContain(RENAME_STATE)
        expect(ops).not.toContain('openSync state-tmp')
    })

    test('an equal doc over an unsupported directory sync answers flushed:false', () => {
        const rig = writtenRig()
        rig.rec.fail('fsyncSync', 'dir', { code: 'EPERM' })
        expect(ok(rig.state.put(change(1, { a: 1 })))).toEqual({ rev: 1, flushed: false, unchanged: true })
    })

    test('an equal doc whose directory sync fails with EIO answers 500 applied:true and the writeId is applied', () => {
        const rig = writtenRig()
        rig.rec.fail('fsyncSync', 'dir', { code: 'EIO' })
        const value = change(1, { a: 1 })
        const answer = rig.state.put(value)
        expect(answer.status).toBe(500)
        expect(answer.body).toMatchObject({ code: 'schedule-flush-failed', rev: 1, applied: true })
        expect(rig.state.read({ writeId: value.writeId }).body).toMatchObject({ applied: true, rev: 1 })
    })
})

describe('T1-6 write failures leave nothing applied', () => {
    test.each([
        ['the temp write (ENOSPC)', 'writeSync', 'state-tmp', 'ENOSPC'],
        ['the temp open (EACCES)', 'openSync', 'state-tmp', 'EACCES'],
        ['the temp fsync (EIO)', 'fsyncSync', 'state-tmp', 'EIO'],
        ['the rename (EPERM)', 'renameSync', 'state-tmp>state', 'EPERM'],
    ])('%s answers 500 schedule-write-failed with the temp removed and nothing applied', (_name, op, match, code) => {
        const rig = writtenRig()
        const before = readStateText(rig.dir)
        rig.rec.fail(op, match, { code })
        const value = change(1, { a: 2 })
        const answer = rig.state.put(value)
        expect(answer.status).toBe(500)
        expect(answer.body).toMatchObject({ code: 'schedule-write-failed' })
        expect(stateTemps(rig.dir)).toEqual([])
        expect(readStateText(rig.dir)).toBe(before)
        expect(rig.state.read().body).toMatchObject({ rev: 1, doc: { a: 1 } })
        expect(rig.state.read({ writeId: value.writeId }).body).toMatchObject({ applied: false, rev: 1 })
        expect(rig.rec.openFds()).toEqual([])
        rig.rec.clearFaults()
        expect(ok(rig.state.put(change(1, { a: 2 })))).toMatchObject({ rev: 2 })
    })
})

describe('T1-5d / T1-5e / T1-5h fencing and the own-nonce rule', () => {
    test('a foreign nonce on the lock refuses the write with 423 lost and never renames', () => {
        const rig = writtenRig()
        writeLockText(rig.dir, foreignLockText())
        rig.rec.clearLog()
        const answer = rig.state.put(change(1, { a: 2 }))
        expect(answer).toEqual({ status: 423, body: { error: 'schedule-lock', code: 'schedule-lock', kind: 'change', reason: 'lost' } })
        expect(rig.rec.ops()).not.toContain(RENAME_STATE)
        expect(stateTemps(rig.dir)).toEqual([])
        expect(readStateText(rig.dir)).toBe(stateText(1, '{"a":1}', 1))
    })

    test('a foreign nonce followed by a refresh tick stays foreign and the next put is 423', () => {
        const rig = writtenRig()
        const text = foreignLockText()
        writeLockText(rig.dir, text)
        rig.clock.advance(60_000)
        rig.lease.tick()
        expect(readFileSync(lockPathOf(rig.dir), 'utf8')).toBe(text)
        expect(rig.state.put(change(1, { a: 2 })).status).toBe(423)
        expect(readStateText(rig.dir)).toBe(stateText(1, '{"a":1}', 1))
    })

    test('an applied writeId stays applied after the lock is lost', () => {
        const rig = createStateRig()
        const value = change(0, { a: 1 })
        expect(rig.state.put(value).status).toBe(200)
        writeLockText(rig.dir, foreignLockText())
        expect(rig.state.put(change(1, { a: 2 })).status).toBe(423)
        expect(rig.state.read({ writeId: value.writeId }).body).toMatchObject({ applied: true, rev: 1, holder: false })
    })

    test('an own nonce with a disk rev made ahead answers 409 with the disk rev and never renames', () => {
        const rig = writtenRig()
        writeStateDoc(rig.dir, 5, { other: true })
        rig.rec.clearLog()
        const answer = rig.state.put(change(1, { a: 2 }))
        expect(answer.status).toBe(409)
        expect(answer.body).toMatchObject({ code: 'schedule-rev', rev: 5, mode: 'ok' })
        expect(rig.rec.ops()).not.toContain(RENAME_STATE)
        expect(stateTemps(rig.dir)).toEqual([])
        expect(rig.state.read().body).toMatchObject({ rev: 5, doc: { other: true }, holder: true })
        expect(ok(rig.state.put(change(5, { a: 3 })))).toMatchObject({ rev: 6 })
    })

    test('a write passes at 119.999 s without a refresh and is refused 423 fenced at 120 s', () => {
        const rig = writtenRig()
        rig.clock.advance(119_999)
        expect(rig.state.put(change(1, { a: 2 })).status).toBe(200)
        rig.clock.advance(1)
        const answer = rig.state.put(change(2, { a: 3 }))
        expect(answer.status).toBe(423)
        expect(answer.body).toMatchObject({ code: 'schedule-lock', kind: 'change', reason: 'fenced' })
        expect(rig.state.isLoaded()).toBe(false)
        expect(readStateText(rig.dir)).toBe(stateText(2, '{"a":2}', 1))
    })

    test('every kind is refused during the fence', () => {
        const rig = writtenRig()
        rig.clock.advance(120_000)
        for (const kind of ['change', 'notice', 'restore-clear'] as const) {
            const answer = rig.state.put(change(1, { a: 5 }, kind))
            expect(answer.status).toBe(423)
            expect(answer.body).toMatchObject({ kind, reason: 'fenced' })
        }
    })

    test('h1: no request during the fence, then the late refresh reloads the disk doc and a restore-clear clears it', () => {
        const rig = writtenRig()
        rig.clock.advance(125_000)
        writeStateDoc(rig.dir, 2, { late: true })
        rig.lease.tick()
        rig.rec.clearLog()
        expect(ok(rig.state.read())).toEqual({ mode: 'ok', rev: 2, doc: { late: true }, holder: true })
        expect(rig.rec.ops()).not.toContain('statSync state')
        expect(rig.rec.ops()).not.toContain('readFileSync state')
        expect(ok(rig.state.put(change(2, {}, 'restore-clear')))).toMatchObject({ rev: 3 })
        expect(readStateText(rig.dir)).toBe(stateText(3, '{}', 3))
    })

    test('h2: one put refused during the fence, then the late refresh reloads the disk doc', () => {
        const rig = writtenRig()
        rig.clock.advance(125_000)
        expect(rig.state.put(change(1, { a: 9 })).body).toMatchObject({ reason: 'fenced' })
        writeStateDoc(rig.dir, 2, { late: true })
        rig.lease.tick()
        rig.rec.clearLog()
        expect(ok(rig.state.read())).toEqual({ mode: 'ok', rev: 2, doc: { late: true }, holder: true })
        expect(rig.rec.ops()).not.toContain('readFileSync state')
        expect(ok(rig.state.put(change(2, {}, 'restore-clear')))).toMatchObject({ rev: 3 })
    })

    test('a read during the fence answers from the disk and not as the holder', () => {
        const rig = writtenRig()
        rig.clock.advance(125_000)
        writeStateDoc(rig.dir, 2, { late: true })
        expect(ok(rig.state.read())).toEqual({ mode: 'ok', rev: 2, doc: { late: true }, holder: false })
    })
})

describe('T1-11 / T1-12 holder memory is valid only when loaded', () => {
    test('a doc on disk at start is read after acquisition and a restore-clear clears it', () => {
        const dir = makeTempDir()
        writeStateDoc(dir, 3, { m: [1] }, { x: 1 })
        const rig = createStateRig({ dir })
        rig.lease.startIfTriggered()
        expect(rig.lease.state()).toBe('holder')
        expect(ok(rig.state.read())).toEqual({ mode: 'ok', rev: 3, doc: { m: [1] }, holder: true })
        expect(ok(rig.state.put(change(3, {}, 'restore-clear')))).toMatchObject({ rev: 4 })
        expect(JSON.parse(readStateText(dir))).toMatchObject({ rev: 4, doc: {}, x: 1 })
    })

    test('a first request that is a restore-clear on a not yet started server clears the doc on disk', () => {
        const dir = makeTempDir()
        writeStateDoc(dir, 3, { m: [1] })
        const rig = createStateRig({ dir })
        const body = ok(rig.state.put(change(3, {}, 'restore-clear')))
        expect(body).toMatchObject({ rev: 4 })
        expect(body).not.toHaveProperty('written')
    })

    test('a contender that takes over inside tick() serves and clears the disk doc at rev 5', () => {
        const dir = makeTempDir()
        writeStateDoc(dir, 5, { n: 5 })
        writeLockText(dir, foreignLockText())
        const rig = createStateRig({ dir })
        rig.lease.ensure()
        expect(rig.lease.state()).toBe('contender')
        rig.clock.advance(180_000)
        rig.lease.tick()
        expect(rig.lease.state()).toBe('holder')
        expect(rig.state.isLoaded()).toBe(true)
        expect(ok(rig.state.read())).toEqual({ mode: 'ok', rev: 5, doc: { n: 5 }, holder: true })
        expect(ok(rig.state.put(change(5, {}, 'restore-clear')))).toMatchObject({ rev: 6 })
    })

    test('put and read return plain values for every status class, never a thenable', () => {
        const dir = makeTempDir()
        const rig = createStateRig({ dir, limitBytes: 400 })
        const answers: Answer[] = []
        answers.push(rig.state.put(change(0, { a: 1 }))) // 200
        answers.push(rig.state.put(change(0, { a: 2 }))) // 409
        answers.push(rig.state.put(change(1, { big: 'x'.repeat(500) }))) // 413
        rig.rec.fail('writeSync', 'state-tmp', { code: 'ENOSPC' })
        answers.push(rig.state.put(change(1, { a: 3 }))) // 500
        rig.rec.clearFaults()
        writeLockText(dir, foreignLockText())
        answers.push(rig.state.put(change(1, { a: 4 }))) // 423
        answers.push(rig.state.read())
        expect(answers.map((answer) => answer.status)).toEqual([200, 409, 413, 500, 423, 200])
        for (const answer of answers) {
            expect(answer).not.toBeInstanceOf(Promise)
            expect(expectNoThen(answer)).toBe(true)
        }
    })
})

describe('T1-13 fs errors are contained', () => {
    test('i: a stat error at acquisition still sweeps, leaves the state unloaded and reads as 500 schedule-io', () => {
        const dir = makeTempDir()
        writeStateDoc(dir, 1, { a: 1 })
        writeFileSync(join(dir, STRAY), 'torn')
        const rig = createStateRig({ dir })
        rig.rec.fail('statSync', 'state', { code: 'EIO' })
        expect(() => rig.lease.startIfTriggered()).not.toThrow()
        expect(rig.lease.state()).toBe('holder')
        expect(rig.state.isLoaded()).toBe(false)
        expect(listDir(dir)).not.toContain(STRAY)
        const answer = rig.state.read()
        expect(answer.status).toBe(500)
        expect(answer.body).toMatchObject({ code: 'schedule-io' })
    })

    test('ii: a read error never makes the file unreadable, so a replacing restore-clear is refused and nothing is touched', () => {
        const dir = makeTempDir()
        writeStateDoc(dir, 1, { a: 1 })
        const before = readStateText(dir)
        const rig = createStateRig({ dir })
        rig.rec.fail('readFileSync', 'state', { code: 'EIO' })
        const answer = rig.state.put({ ...change(1, {}, 'restore-clear'), replaceUnreadable: true })
        expect(answer.status).toBe(500)
        expect(answer.body).toMatchObject({ code: 'schedule-io' })
        expect(readStateText(dir)).toBe(before)
        expect(rig.rec.ops()).not.toContain(RENAME_STATE)
        expect(existsSync(lockPathOf(dir))).toBe(false)
    })

    test('ii: a read error at the guard answers 500 schedule-io, removes the temp and never renames', () => {
        const rig = writtenRig()
        const before = readStateText(rig.dir)
        rig.rec.clearLog()
        rig.rec.fail('readFileSync', 'state', { code: 'EIO' })
        const answer = rig.state.put(change(1, { a: 2 }))
        expect(answer.status).toBe(500)
        expect(answer.body).toMatchObject({ code: 'schedule-io' })
        expect(stateTemps(rig.dir)).toEqual([])
        expect(readStateText(rig.dir)).toBe(before)
        expect(rig.rec.ops()).not.toContain(RENAME_STATE)
    })

    test('iii: a takeover inside tick() with a failing state read still holds with one refresh timer and the next put loads', () => {
        const dir = makeTempDir()
        writeStateDoc(dir, 5, { n: 5 })
        writeLockText(dir, foreignLockText())
        const rig = createStateRig({ dir, autoTimers: true })
        rig.lease.ensure()
        rig.rec.fail('readFileSync', 'state', { code: 'EIO' })
        rig.clock.advance(180_000)
        expect(() => rig.lease.tick()).not.toThrow()
        expect(rig.lease.state()).toBe('holder')
        expect(rig.timers.pending().map((entry) => entry.delay)).toEqual([60_000])
        expect(rig.state.isLoaded()).toBe(false)
        rig.rec.clearFaults()
        expect(ok(rig.state.put(change(5, { n: 6 })))).toMatchObject({ rev: 6 })
    })

    test('iv: an unlink error on one stray temp does not stop the sweep or the acquisition', () => {
        const dir = makeTempDir()
        writeStateDoc(dir, 1, { a: 1 })
        writeFileSync(join(dir, STRAY), 'a')
        writeFileSync(join(dir, STRAY_B), 'b')
        const rig = createStateRig({ dir })
        rig.rec.fail('unlinkSync', STRAY, { code: 'EPERM' })
        rig.lease.startIfTriggered()
        expect(rig.lease.state()).toBe('holder')
        expect(listDir(dir)).toContain(STRAY)
        expect(listDir(dir)).not.toContain(STRAY_B)
        expect(rig.state.isLoaded()).toBe(true)
    })

    test('v: a lock acquire that fails with EACCES stays idle with no timer, the put answers 500 and the next put acquires', () => {
        const dir = makeTempDir()
        writeStateDoc(dir, 1, { a: 1 })
        const rig = createStateRig({ dir, autoTimers: true })
        rig.rec.fail('linkSync', 'lock-tmp>lock', { code: 'EACCES' })
        rig.rec.fail('openSync', 'lock', { code: 'EACCES' })
        expect(() => rig.lease.startIfTriggered()).not.toThrow()
        expect(rig.lease.state()).toBe('idle')
        expect(rig.timers.pending()).toEqual([])
        const answer = rig.state.put(change(1, { a: 2 }))
        expect(answer.status).toBe(500)
        expect(answer.body).toMatchObject({ code: 'schedule-lock-io' })
        expect(rig.timers.pending()).toEqual([])
        expect(lockTemps(dir)).toEqual([])
        rig.rec.clearFaults()
        expect(ok(rig.state.put(change(1, { a: 2 })))).toMatchObject({ rev: 2 })
        expect(rig.lease.state()).toBe('holder')
    })

    test('vi: a failing directory listing in the sweep is logged and the acquisition and load stand', () => {
        const dir = makeTempDir()
        writeStateDoc(dir, 2, { a: 1 })
        writeFileSync(join(dir, STRAY), 'a')
        const rig = createStateRig({ dir })
        rig.rec.fail('readdirSync', 'dir', { code: 'EIO' })
        rig.lease.startIfTriggered()
        expect(rig.lease.state()).toBe('holder')
        expect(rig.state.isLoaded()).toBe(true)
        expect(rig.logs.some((message) => message.includes('sweep'))).toBe(true)
        expect(ok(rig.state.read())).toMatchObject({ rev: 2 })
    })

    test('viii: a lock temp whose unlink fails after the link is swept after acquisition', () => {
        const dir = makeTempDir()
        writeStateDoc(dir, 1, { a: 1 })
        const rig = createStateRig({ dir, autoTimers: true })
        rig.rec.fail('unlinkSync', 'lock-tmp', { code: 'EPERM' }, true)
        rig.lease.startIfTriggered()
        expect(rig.lease.state()).toBe('holder')
        expect(rig.timers.pending().map((entry) => entry.delay)).toEqual([60_000])
        expect(lockTemps(dir)).toEqual([])
    })
})

describe('sweep after acquisition only', () => {
    test('a holder removes both schedule temp kinds and leaves other files', () => {
        const dir = makeTempDir()
        writeStateDoc(dir, 1, { a: 1 })
        writeFileSync(join(dir, STRAY), 'a')
        writeFileSync(join(dir, '__schedule.lock.tmp-0123456789abcdef'), 'b')
        writeFileSync(join(dir, '__schedule-state.json.tmp-short'), 'c')
        writeFileSync(join(dir, 'other.tmp-0123456789abcdef'), 'd')
        const rig = createStateRig({ dir })
        rig.lease.startIfTriggered()
        expect(listDir(dir)).toEqual(['__schedule-state.json', '__schedule-state.json.tmp-short', '__schedule.lock', 'other.tmp-0123456789abcdef'])
        expect(rig.state.isLoaded()).toBe(true)
    })

    test('a contender never removes a stray temp', () => {
        const dir = makeTempDir()
        writeStateDoc(dir, 1, { a: 1 })
        writeFileSync(join(dir, STRAY), 'a')
        writeLockText(dir, foreignLockText())
        const rig = createStateRig({ dir })
        rig.lease.startIfTriggered()
        expect(rig.lease.state()).toBe('contender')
        rig.clock.advance(100_000)
        rig.lease.tick()
        expect(listDir(dir)).toContain(STRAY)
    })

    test('the takeover of a stale lock sweeps the stray after the load', () => {
        const dir = makeTempDir()
        writeStateDoc(dir, 3, { a: 1 })
        writeFileSync(join(dir, STRAY), 'a')
        writeLockText(dir, foreignLockText())
        const rig = createStateRig({ dir })
        rig.lease.ensure()
        rig.clock.advance(180_000)
        rig.lease.tick()
        expect(listDir(dir)).not.toContain(STRAY)
        expect(ok(rig.state.read())).toMatchObject({ rev: 3, holder: true })
    })
})

describe('T1-9u reads and absent restore-clear take no lock', () => {
    test('reads over ten minutes of fake time only read, and a restore-clear of a missing file writes nothing', () => {
        const rig = createStateRig({ autoTimers: true })
        expect(ok(rig.state.read())).toEqual({ mode: 'absent', rev: 0, doc: null, holder: false })
        rig.clock.advance(600_000)
        expect(ok(rig.state.read())).toMatchObject({ mode: 'absent' })
        expect(ok(rig.state.put(change(0, {}, 'restore-clear')))).toEqual({ rev: 0, written: false })
        const writeOps = ['openSync', 'writeSync', 'fsyncSync', 'renameSync', 'linkSync', 'unlinkSync']
        expect(rig.rec.log.filter((entry) => writeOps.includes(entry.op))).toEqual([])
        expect(listDir(rig.dir)).toEqual([])
        expect(rig.timers.pending()).toEqual([])
        expect(rig.lease.state()).toBe('idle')
    })

    test('the first change acquires the lock', () => {
        const rig = createStateRig()
        expect(rig.state.put(change(0, { a: 1 })).status).toBe(200)
        expect(readLockFields(rig.dir)).toMatchObject({ v: 1 })
    })
})

describe('R-1 / R-3 / R-4 / R-9 put rules', () => {
    test('a stale ifRev answers 409 with the current rev and writes no temp', () => {
        const rig = writtenRig()
        rig.rec.clearLog()
        const answer = rig.state.put(change(0, { a: 2 }))
        expect(answer.status).toBe(409)
        expect(answer.body).toMatchObject({ code: 'schedule-rev', rev: 1, mode: 'ok' })
        expect(rig.rec.ops()).not.toContain('openSync state-tmp')
        expect(readStateText(rig.dir)).toBe(stateText(1, '{"a":1}', 1))
    })

    test('a wrapper over the cap, with a large seeded extra member, answers 413 and leaves the file', () => {
        const dir = makeTempDir()
        writeStateDoc(dir, 1, {}, { pad: 'x'.repeat(400) })
        const before = readStateText(dir)
        const rig = createStateRig({ dir, limitBytes: 600 })
        const answer = rig.state.put(change(1, { big: 'y'.repeat(300) }))
        expect(answer.status).toBe(413)
        expect(answer.body).toMatchObject({ code: 'schedule-too-large' })
        expect(readStateText(dir)).toBe(before)
        expect(stateTemps(dir)).toEqual([])
        expect(ok(rig.state.put(change(1, { small: 1 })))).toMatchObject({ rev: 2 })
    })

    test('a non-holder refuses every kind with 423 naming it, and a restore-clear of a missing file takes no lock', () => {
        const clock = createClock()
        const dir = makeTempDir()
        const holder = createStateRig({ dir, clock, seed: 1 })
        expect(holder.state.put(change(0, { a: 1 })).status).toBe(200)
        const other = createStateRig({ dir, clock, seed: 2 })
        for (const kind of ['change', 'notice', 'restore-clear'] as const) {
            const answer = other.state.put(change(1, { a: 2 }, kind))
            expect(answer).toEqual({ status: 423, body: { error: 'schedule-lock', code: 'schedule-lock', kind, reason: 'not-holder' } })
        }
        expect(ok(other.state.read())).toMatchObject({ rev: 1, doc: { a: 1 }, holder: false })

        const fresh = createStateRig()
        expect(ok(fresh.state.put(change(0, {}, 'restore-clear')))).toEqual({ rev: 0, written: false })
        expect(existsSync(lockPathOf(fresh.dir))).toBe(false)
    })

    test('an equal doc renames nothing but still runs the guard', () => {
        const rig = writtenRig()
        rig.rec.clearLog()
        expect(ok(rig.state.put(change(1, { a: 1 })))).toEqual({ rev: 1, flushed: true, unchanged: true })
        expect(rig.rec.ops()).not.toContain(RENAME_STATE)
        expect(rig.rec.ops()).not.toContain('openSync state-tmp')
        expect(rig.rec.ops()).toContain('readFileSync lock')
        writeLockText(rig.dir, foreignLockText())
        const refused = rig.state.put(change(1, { a: 1 }))
        expect(refused.status).toBe(423)
        expect(refused.body).toMatchObject({ reason: 'lost' })
    })
})

describe('R-5 writeId and since', () => {
    test('an applied writeId reports its rev, an unknown one is not applied and the 65th write evicts the first', () => {
        const rig = createStateRig()
        const ids: string[] = []
        for (let index = 0; index < 65; index += 1) {
            const value = change(index, { n: index })
            ids.push(value.writeId)
            expect(rig.state.put(value).status).toBe(200)
        }
        expect(rig.state.read({ writeId: ids[0] }).body).toMatchObject({ applied: false, rev: 65 })
        expect(rig.state.read({ writeId: ids[1] }).body).toMatchObject({ applied: true, rev: 2 })
        expect(rig.state.read({ writeId: ids[64] }).body).toMatchObject({ applied: true, rev: 65, holder: true })
        expect(rig.state.read({ writeId: nextWriteId() }).body).toMatchObject({ applied: false, rev: 65 })
    })

    test('since equal to the current rev answers same:true and a different since answers the doc', () => {
        const rig = writtenRig()
        expect(ok(rig.state.read({ since: 1 }))).toEqual({ same: true })
        expect(ok(rig.state.read({ since: 0 }))).toMatchObject({ rev: 1, doc: { a: 1 } })
        expect(ok(rig.state.read({ since: 2 }))).toMatchObject({ rev: 1 })
    })
})

describe('R-6 unreadable files are kept', () => {
    test.each([
        ['garbage bytes', 'not json'],
        ['a newer version', '{"v":2,"rev":1,"doc":{}}'],
        ['an oversize file', JSON.stringify({ v: 1, rev: 1, doc: { pad: 'x'.repeat(200) } })],
    ])('%s: read says unreadable, a change is refused 409, a replacing restore-clear writes v1', (_name, text) => {
        const dir = makeTempDir()
        writeFileSync(statePathOf(dir), text)
        const rig = createStateRig({ dir, limitBytes: 100 })
        expect(ok(rig.state.read())).toMatchObject({ mode: 'unreadable', rev: 0, doc: null })
        const refused = rig.state.put(change(0, { a: 1 }))
        expect(refused.status).toBe(409)
        expect(refused.body).toMatchObject({ code: 'schedule-unreadable' })
        expect(readStateText(dir)).toBe(text)
        const replaced = rig.state.put({ ...change(0, {}, 'restore-clear'), replaceUnreadable: true })
        expect(ok(replaced)).toMatchObject({ rev: 1 })
        expect(readStateText(dir)).toBe(stateText(1, '{}', 1))
    })

    test('a file that turns unreadable after rev 2 is replaced at rev 3, never at a repeated rev', () => {
        const rig = writtenRig()
        expect(rig.state.put(change(1, { a: 2 })).status).toBe(200)
        writeFileSync(statePathOf(rig.dir), 'torn')
        const refused = rig.state.put(change(2, { a: 3 }))
        expect(refused.status).toBe(409)
        expect(refused.body).toMatchObject({ code: 'schedule-rev', rev: 2, mode: 'unreadable' })
        expect(readStateText(rig.dir)).toBe('torn')
        const replaced = rig.state.put({ ...change(2, {}, 'restore-clear'), replaceUnreadable: true })
        expect(ok(replaced)).toMatchObject({ rev: 3 })
    })
})

describe('R-7 unknown members survive', () => {
    test('two writes keep members the build does not know, after doc and in order', () => {
        const dir = makeTempDir()
        writeStateDoc(dir, 1, { a: 1 }, { z: 1, a: { b: 2 } })
        const rig = createStateRig({ dir })
        expect(rig.state.put(change(1, { a: 2 })).status).toBe(200)
        expect(rig.state.put(change(2, { a: 3 })).status).toBe(200)
        expect(readStateText(dir)).toBe('{"v":1,"rev":3,"doc":{"a":3},"z":1,"a":{"b":2}}')
    })
})

describe('outbox epoch rules', () => {
    function epochOnDisk(dir: string): string {
        return stateModule.outboxEpochOf(JSON.parse(readStateText(dir)) as Record<string, unknown>)
    }

    test('the first put writes an epoch after the doc and a later change keeps it', () => {
        const rig = createStateRig()
        expect(rig.state.put(change(0, { a: 1 })).status).toBe(200)
        expect(rig.state.outboxView()).toEqual({ mode: 'ok', g: 0, epoch: epochHex(1) })
        expect(rig.state.put(change(1, { a: 2 })).status).toBe(200)
        expect(readStateText(rig.dir)).toBe(stateText(2, '{"a":2}', 1))
    })

    test('a restore-clear renews the epoch in the same rename that raises the doc', () => {
        const rig = writtenRig()
        const before = epochOnDisk(rig.dir)
        expect(ok(rig.state.put(change(1, { a: 1, restoreGen: 1 }, 'restore-clear')))).toMatchObject({ rev: 2 })
        const after = epochOnDisk(rig.dir)
        expect(after).toMatch(/^[0-9a-f]{32}$/)
        expect(after).not.toBe(before)
        expect(rig.state.outboxView()).toEqual({ mode: 'ok', g: 1, epoch: after })
    })

    test('a restore-clear of an unchanged doc still renames and renews the epoch', () => {
        const rig = writtenRig()
        const before = epochOnDisk(rig.dir)
        rig.rec.clearLog()
        const body = ok(rig.state.put(change(1, { a: 1 }, 'restore-clear')))
        expect(body).toEqual({ rev: 2, flushed: true })
        expect(rig.rec.ops()).toContain(RENAME_STATE)
        expect(epochOnDisk(rig.dir)).not.toBe(before)
    })

    test('a change of an unchanged doc renames nothing and keeps the epoch', () => {
        const rig = writtenRig()
        const before = epochOnDisk(rig.dir)
        rig.rec.clearLog()
        expect(ok(rig.state.put(change(1, { a: 1 })))).toEqual({ rev: 1, flushed: true, unchanged: true })
        expect(rig.rec.ops()).not.toContain(RENAME_STATE)
        expect(epochOnDisk(rig.dir)).toBe(before)
    })

    test('the epoch commits at the rename: a failed clear rename keeps the epoch in memory and on disk', () => {
        const rig = writtenRig()
        const before = readStateText(rig.dir)
        rig.rec.fail('renameSync', 'state-tmp>state', { code: 'EPERM' })
        expect(rig.state.put(change(1, { a: 1, restoreGen: 1 }, 'restore-clear')).status).toBe(500)
        expect(readStateText(rig.dir)).toBe(before)
        expect(rig.state.outboxView().epoch).toBe(epochHex(1))
        expect(rig.state.outboxView().g).toBe(0)
    })

    test('a put over an unreadable file writes an epoch', () => {
        const dir = makeTempDir()
        writeFileSync(statePathOf(dir), 'torn')
        const rig = createStateRig({ dir })
        expect(ok(rig.state.put({ ...change(0, {}, 'restore-clear'), replaceUnreadable: true }))).toMatchObject({ rev: 1 })
        expect(epochOnDisk(dir)).toBe(epochHex(1))
    })

    test('a doc deleted by hand and recreated by a change gets a new epoch', () => {
        const rig = writtenRig()
        const before = epochOnDisk(rig.dir)
        rmSync(statePathOf(rig.dir))
        rig.state.loadSync()
        expect(rig.state.outboxView().mode).toBe('absent')
        expect(rig.state.put(change(1, { a: 2 })).status).toBe(200)
        const after = epochOnDisk(rig.dir)
        expect(after).toMatch(/^[0-9a-f]{32}$/)
        expect(after).not.toBe(before)
    })

    test('a member named __proto__ stays an own member through a write', () => {
        const dir = makeTempDir()
        writeFileSync(statePathOf(dir), '{"v":1,"rev":1,"doc":{},"__proto__":{"x":1},"z":2}')
        const rig = createStateRig({ dir })
        expect(rig.state.put(change(1, { a: 1 })).status).toBe(200)
        expect(readStateText(dir)).toBe('{"v":1,"rev":2,"doc":{"a":1},"__proto__":{"x":1},"z":2}')
    })

    test('the guard refuses a same-rev doc whose epoch differs, with a 409 and no rename', () => {
        const rig = writtenRig()
        writeStateDoc(rig.dir, 1, { a: 1 }, { outboxEpoch: 'f'.repeat(32) })
        rig.rec.clearLog()
        const answer = rig.state.put(change(1, { a: 2 }))
        expect(answer.status).toBe(409)
        expect(answer.body).toMatchObject({ code: 'schedule-rev', rev: 1, mode: 'ok' })
        expect(rig.rec.ops()).not.toContain(RENAME_STATE)
        expect(rig.state.outboxView().epoch).toBe('f'.repeat(32))
    })

    test('guardWrite answers null for an unchanged holder and refuses a foreign lock', () => {
        const rig = writtenRig()
        expect(rig.state.guardWrite('outbox', null)).toBeNull()
        writeLockText(rig.dir, foreignLockText())
        expect(rig.state.guardWrite('outbox', null)).toMatchObject({ status: 423, body: { kind: 'outbox', reason: 'lost' } })
    })

    test('holderReady refuses a non-holder with its kind and answers null for the holder', () => {
        const clock = createClock()
        const dir = makeTempDir()
        const holder = createStateRig({ dir, clock, seed: 1 })
        expect(holder.state.holderReady('outbox')).toBeNull()
        const other = createStateRig({ dir, clock, seed: 2 })
        expect(other.state.holderReady('outbox')).toEqual({ status: 423, body: { error: 'schedule-lock', code: 'schedule-lock', kind: 'outbox', reason: 'not-holder' } })
    })

    test('loadGeneration rises on every load and acquisitionCount only on an acquisition', () => {
        const dir = makeTempDir()
        writeStateDoc(dir, 1, { a: 1 })
        const rig = createStateRig({ dir })
        expect(rig.state.acquisitionCount()).toBe(0)
        const gen = rig.state.loadGeneration()
        rig.lease.startIfTriggered()
        expect(rig.state.acquisitionCount()).toBe(1)
        expect(rig.state.loadGeneration()).toBeGreaterThan(gen)
        const afterAcquire = rig.state.loadGeneration()
        rig.state.loadSync()
        expect(rig.state.loadGeneration()).toBe(afterAcquire + 1)
        expect(rig.state.acquisitionCount()).toBe(1)
    })

    test('restoreGenOf takes a safe integer of at least 0 and otherwise 0', () => {
        expect(stateModule.restoreGenOf({ restoreGen: 4 })).toBe(4)
        for (const value of [-1, 1.5, '3', null, Number.MAX_SAFE_INTEGER + 1]) {
            expect(stateModule.restoreGenOf({ restoreGen: value })).toBe(0)
        }
        expect(stateModule.restoreGenOf(null)).toBe(0)
        expect(stateModule.restoreGenOf({})).toBe(0)
    })

    test('outboxEpochOf takes the string member and otherwise an empty string', () => {
        expect(stateModule.outboxEpochOf({ outboxEpoch: 'ab' })).toBe('ab')
        expect(stateModule.outboxEpochOf({ outboxEpoch: 3 })).toBe('')
        expect(stateModule.outboxEpochOf({})).toBe('')
        expect(stateModule.outboxEpochOf(undefined)).toBe('')
    })
})
