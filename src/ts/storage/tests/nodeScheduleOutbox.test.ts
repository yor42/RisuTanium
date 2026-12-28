// @vitest-environment node
/**
 * The schedule outbox module (`server/node/scheduleOutbox.cjs`) over the real
 * lease and state file: record v1, the append steps and their order, the
 * classification, the totals and caps, listing, ranged reads and both consume
 * forms. Records come from the real `encodeRecord` or a real `append`, and docs
 * from a real `put` or `encodeStateFile`. Every row is a new rule proven by its
 * mutant: the base has no outbox, so there is no pre-fix reproducer.
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, test } from 'vitest'
import {
    change,
    cleanupTempDirs,
    createClock,
    createOutboxRig,
    createStateRig,
    foreignLockText,
    makeTempDir,
    outboxModule,
    statePathOf,
    writeLockText,
    writeStateDoc,
    type Answer,
    type OutboxRig,
    type OutboxRigOptions,
} from './scheduleTestHarness'

afterEach(() => {
    cleanupTempDirs()
})

const RENAME_REC = 'renameSync rec-tmp>rec'

interface Item {
    key: string
    class: string
    header?: Record<string, unknown>
}

function keyOf(n: number): string {
    return `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`
}

function ok(answer: Answer, status = 200): Record<string, unknown> {
    expect(answer.status).toBe(status)
    return answer.body
}

function headerOf(key: string, body: string | Buffer, overrides: Record<string, unknown> = {}): Record<string, unknown> {
    return {
        v: 1,
        kind: 'reply',
        key,
        restoreGen: 0,
        at: 5,
        bodyBytes: Buffer.byteLength(body),
        blob: { kind: 'sched', v: 1, text: 'hello' },
        ...overrides,
    }
}

function requestOf(key: string, body: string | Buffer = 'reply text', overrides: Record<string, unknown> = {}): { header: string, body64: string } {
    return { header: JSON.stringify(headerOf(key, body, overrides)), body64: Buffer.from(body).toString('base64') }
}

// A rig whose lease already holds the lock over a readable doc at rev 1.
function readyRig(options: OutboxRigOptions = {}, doc: Record<string, unknown> = { a: 1 }): OutboxRig {
    const rig = createOutboxRig(options)
    expect(rig.state.put(change(0, doc)).status).toBe(200)
    return rig
}

function epochOf(rig: OutboxRig): string {
    return rig.state.outboxView().epoch
}

function outboxDir(dir: string): string {
    return join(dir, outboxModule.OUTBOX_DIR)
}

function recPath(dir: string, key: string): string {
    return join(outboxDir(dir), `${key}.rec`)
}

function recNames(dir: string): string[] {
    return existsSync(outboxDir(dir)) ? readdirSync(outboxDir(dir)).sort() : []
}

function recBytes(dir: string, key: string): Buffer {
    return readFileSync(recPath(dir, key))
}

function put(dir: string, key: string, bytes: Buffer): void {
    mkdirSync(outboxDir(dir), { recursive: true })
    writeFileSync(recPath(dir, key), bytes)
}

// A record as the server stores it, built by the real encoder.
function recordOf(key: string, options: { epoch: string, body?: string, overrides?: Record<string, unknown>, headerLine?: string }): Buffer {
    const body = options.body ?? 'reply text'
    return outboxModule.encodeRecord({
        epoch: options.epoch,
        storedAt: 1_700_000_001_000,
        headerLine: options.headerLine ?? JSON.stringify(headerOf(key, body, options.overrides)),
        body: Buffer.from(body),
    })
}

function seed(dir: string, key: string, epoch: string, overrides: Record<string, unknown> = {}, body = 'reply text'): void {
    put(dir, key, recordOf(key, { epoch, body, overrides }))
}

function listItems(answer: Answer): Item[] {
    return ok(answer).items as Item[]
}

function classOf(rig: OutboxRig, key: string): string | undefined {
    return listItems(rig.outbox.list()).find((item) => item.key === key)?.class
}

function consumeAs(rig: OutboxRig, key: string, as: string, restoreGen?: number): Answer {
    return rig.outbox.consume({ key, as, restoreGen })
}

const WRITE_OPS = ['openSync', 'writeSync', 'fsyncSync', 'renameSync', 'linkSync', 'unlinkSync', 'mkdirSync']

function writes(rig: OutboxRig): string[] {
    // Mutating operations on outbox files and the doc; read-only opens and the
    // lease's own lock files are not writes of this module.
    return rig.rec.log
        .filter((entry) => WRITE_OPS.includes(entry.op) && entry.flags !== 'r' && /^(rec|rec-tmp|outbox-dir|state|state-tmp)(>|$)/.test(entry.label))
        .map((entry) => `${entry.op} ${entry.label}`)
}

describe('record v1 and the append order', () => {
    test('a first append makes the directory and writes temp, fsync, guard reads, rename, then the directory sync', () => {
        const rig = readyRig()
        rig.rec.clearLog()
        const key = keyOf(1)
        expect(ok(rig.outbox.append(requestOf(key)))).toEqual({ stored: true, flushed: true })
        const ops = rig.rec.ops()
        expect(ops.slice(ops.indexOf('mkdirSync outbox-dir'))).toEqual([
            'mkdirSync outbox-dir',
            'openSync dir',
            'fsyncSync dir',
            'closeSync dir',
            'openSync rec-tmp',
            'writeSync rec-tmp',
            'fsyncSync rec-tmp',
            'closeSync rec-tmp',
            'statSync state',
            'readFileSync state',
            'readFileSync lock',
            RENAME_REC,
            'openSync outbox-dir',
            'fsyncSync outbox-dir',
            'closeSync outbox-dir',
        ])
        expect(rig.rec.log.find((entry) => entry.label === 'rec-tmp' && entry.op === 'openSync')).toMatchObject({ flags: 'wx', mode: 0o600 })
        expect(rig.rec.openFds()).toEqual([])
        expect(recNames(rig.dir)).toEqual([`${key}.rec`])
    })

    test('the stored bytes are the server line, the posted header line verbatim and the raw body', () => {
        const rig = readyRig()
        const key = keyOf(2)
        const body = 'café 😀 reply'
        const request = requestOf(key, body)
        ok(rig.outbox.append(request))
        const bytes = recBytes(rig.dir, key)
        const [serverLine, headerLine, ...rest] = bytes.toString('utf8').split('\n')
        expect(JSON.parse(serverLine)).toEqual({ v: 1, epoch: epochOf(rig), storedAt: 1_700_000_001_000 })
        expect(headerLine).toBe(request.header)
        expect(rest.join('\n')).toBe(body)
        expect(bytes.equals(outboxModule.encodeRecord({ epoch: epochOf(rig), storedAt: 1_700_000_001_000, headerLine: request.header, body: Buffer.from(body) }))).toBe(true)
    })

    test('a second append finds the directory and makes no mkdir', () => {
        const rig = readyRig()
        ok(rig.outbox.append(requestOf(keyOf(1))))
        rig.rec.clearLog()
        ok(rig.outbox.append(requestOf(keyOf(2))))
        expect(rig.rec.ops()).not.toContain('mkdirSync outbox-dir')
    })

    test('an equal re-append answers exists with no temp, no rename and no directory sync', () => {
        const rig = readyRig()
        const request = requestOf(keyOf(1))
        ok(rig.outbox.append(request))
        const stored = recBytes(rig.dir, keyOf(1))
        rig.rec.clearLog()
        expect(ok(rig.outbox.append(request))).toEqual({ exists: true })
        expect(writes(rig)).toEqual([])
        expect(rig.rec.ops()).not.toContain('openSync outbox-dir')
        expect(recBytes(rig.dir, keyOf(1)).equals(stored)).toBe(true)
    })

    test('a different header or body under the same key answers 409 conflict and keeps the record', () => {
        const rig = readyRig()
        ok(rig.outbox.append(requestOf(keyOf(1))))
        const stored = recBytes(rig.dir, keyOf(1))
        for (const request of [requestOf(keyOf(1), 'other text'), requestOf(keyOf(1), 'reply text', { at: 6 })]) {
            rig.rec.clearLog()
            expect(rig.outbox.append(request)).toMatchObject({ status: 409, body: { code: 'schedule-outbox-conflict' } })
            expect(writes(rig)).toEqual([])
        }
        expect(recBytes(rig.dir, keyOf(1)).equals(stored)).toBe(true)
        expect(recNames(rig.dir)).toEqual([`${keyOf(1)}.rec`])
    })

    test('a target that cannot be split into lines is a conflict and is kept', () => {
        const rig = readyRig()
        put(rig.dir, keyOf(1), Buffer.from('no newline at all'))
        expect(rig.outbox.append(requestOf(keyOf(1)))).toMatchObject({ status: 409, body: { code: 'schedule-outbox-conflict' } })
        expect(recBytes(rig.dir, keyOf(1)).toString()).toBe('no newline at all')
    })

    test('a target over the record cap is a conflict and is never read', () => {
        const rig = readyRig()
        put(rig.dir, keyOf(1), Buffer.alloc(outboxModule.MAX_RECORD_BYTES + 1, 0x61))
        rig.rec.clearLog()
        expect(rig.outbox.append(requestOf(keyOf(1)))).toMatchObject({ status: 409, body: { code: 'schedule-outbox-conflict' } })
        expect(rig.rec.ops()).not.toContain('readFileSync rec')
    })

    test('the equal-record check runs before the caps: at the count cap exists and conflict answer, never full', () => {
        const rig = readyRig({ limits: { count: 1 } })
        ok(rig.outbox.append(requestOf(keyOf(1))))
        expect(ok(rig.outbox.append(requestOf(keyOf(1))))).toEqual({ exists: true })
        expect(rig.outbox.append(requestOf(keyOf(1), 'other'))).toMatchObject({ status: 409, body: { code: 'schedule-outbox-conflict' } })
        expect(rig.outbox.append(requestOf(keyOf(2)))).toMatchObject({ status: 409, body: { code: 'schedule-outbox-full' } })
    })

    test('the equal-record check runs before the caps: at the byte cap too', () => {
        const probe = readyRig()
        ok(probe.outbox.append(requestOf(keyOf(1))))
        const size = recBytes(probe.dir, keyOf(1)).length
        const rig = readyRig({ limits: { bytes: size } })
        ok(rig.outbox.append(requestOf(keyOf(1))))
        expect(ok(rig.outbox.append(requestOf(keyOf(1))))).toEqual({ exists: true })
        expect(rig.outbox.append(requestOf(keyOf(1), 'other'))).toMatchObject({ status: 409, body: { code: 'schedule-outbox-conflict' } })
    })

    test('the existence check comes before the temp write: a conflict leaves no temp and no directory change', () => {
        const rig = readyRig()
        put(rig.dir, keyOf(1), recordOf(keyOf(1), { epoch: epochOf(rig), body: 'earlier' }))
        rig.rec.clearLog()
        rig.outbox.append(requestOf(keyOf(1)))
        expect(rig.rec.ops()).not.toContain('openSync rec-tmp')
    })

    test.each(['EPERM', 'EISDIR', 'EINVAL'])('an outbox directory sync %s answers 200 flushed:false', (code) => {
        const rig = readyRig()
        rig.rec.fail('fsyncSync', 'outbox-dir', { code })
        expect(ok(rig.outbox.append(requestOf(keyOf(1))))).toEqual({ stored: true, flushed: false })
        expect(rig.logs.filter((message) => message.includes('cannot be synced'))).toHaveLength(1)
    })

    test('an outbox directory sync EIO answers 500 flush-failed applied:true and the record stays', () => {
        const rig = readyRig()
        rig.rec.fail('fsyncSync', 'outbox-dir', { code: 'EIO' })
        const answer = rig.outbox.append(requestOf(keyOf(1)))
        expect(answer.status).toBe(500)
        expect(answer.body).toMatchObject({ code: 'schedule-outbox-flush-failed', applied: true })
        expect(recNames(rig.dir)).toEqual([`${keyOf(1)}.rec`])
        expect(rig.rec.openFds()).toEqual([])
        rig.rec.clearFaults()
        expect(ok(rig.outbox.append(requestOf(keyOf(1))))).toEqual({ exists: true })
    })

    test.each([
        ['the temp open', 'openSync', 'rec-tmp', 'EACCES'],
        ['the temp write', 'writeSync', 'rec-tmp', 'ENOSPC'],
        ['the temp fsync', 'fsyncSync', 'rec-tmp', 'EIO'],
        ['the rename', 'renameSync', 'rec-tmp>rec', 'EPERM'],
    ])('a failure of %s answers 500 write-failed, removes the temp and leaves the totals', (_name, op, match, code) => {
        const rig = readyRig()
        ok(rig.outbox.append(requestOf(keyOf(1))))
        rig.rec.fail(op, match, { code })
        expect(rig.outbox.append(requestOf(keyOf(2)))).toMatchObject({ status: 500, body: { code: 'schedule-outbox-write-failed' } })
        expect(recNames(rig.dir)).toEqual([`${keyOf(1)}.rec`])
        expect(rig.outbox.totals().count).toBe(1)
        expect(rig.rec.openFds()).toEqual([])
        rig.rec.clearFaults()
        expect(ok(rig.outbox.append(requestOf(keyOf(2))))).toMatchObject({ stored: true })
        expect(rig.outbox.totals().count).toBe(2)
    })

    test('a directory that cannot be made answers 500 write-failed before any temp', () => {
        const rig = readyRig()
        rig.rec.fail('mkdirSync', 'outbox-dir', { code: 'EACCES' })
        expect(rig.outbox.append(requestOf(keyOf(1)))).toMatchObject({ status: 500, body: { code: 'schedule-outbox-write-failed' } })
        expect(rig.rec.ops()).not.toContain('openSync rec-tmp')
    })

    test('a stat error on the target answers 500 schedule-io and writes nothing', () => {
        const rig = readyRig()
        rig.rec.fail('statSync', 'rec', { code: 'EIO' })
        rig.rec.clearLog()
        expect(rig.outbox.append(requestOf(keyOf(1)))).toMatchObject({ status: 500, body: { code: 'schedule-io' } })
        expect(writes(rig)).toEqual([])
    })
})

describe('the guard before the rename', () => {
    test('a doc rewritten on disk after the temp answers 409 schedule-rev and stamps nothing', () => {
        const rig = readyRig()
        rig.rec.hook('after', 'closeSync', 'rec-tmp', () => writeStateDoc(rig.dir, 5, { other: true }, { outboxEpoch: epochOf(rig) }))
        const answer = rig.outbox.append(requestOf(keyOf(1)))
        expect(answer).toMatchObject({ status: 409, body: { code: 'schedule-rev', rev: 5 } })
        expect(rig.rec.ops()).not.toContain(RENAME_REC)
        expect(recNames(rig.dir)).toEqual([])
        expect(rig.outbox.totals().count).toBe(0)
    })

    test('an epoch-only change of the doc on disk answers 409 schedule-rev and stamps nothing', () => {
        const rig = readyRig()
        rig.rec.hook('after', 'closeSync', 'rec-tmp', () => writeStateDoc(rig.dir, 1, { a: 1 }, { outboxEpoch: 'e'.repeat(32) }))
        expect(rig.outbox.append(requestOf(keyOf(1)))).toMatchObject({ status: 409, body: { code: 'schedule-rev' } })
        expect(recNames(rig.dir)).toEqual([])
    })

    test('a foreign lock written after the temp answers 423 and removes the temp', () => {
        const rig = readyRig()
        rig.rec.hook('after', 'closeSync', 'rec-tmp', () => writeLockText(rig.dir, foreignLockText()))
        expect(rig.outbox.append(requestOf(keyOf(1)))).toMatchObject({ status: 423, body: { kind: 'outbox', reason: 'lost' } })
        expect(recNames(rig.dir)).toEqual([])
        expect(rig.state.isLoaded()).toBe(false)
    })

    test('a retry after a guard refusal reloads and stores', () => {
        const rig = readyRig()
        rig.rec.hook('after', 'closeSync', 'rec-tmp', () => writeStateDoc(rig.dir, 5, { other: true }))
        expect(rig.outbox.append(requestOf(keyOf(1))).status).toBe(409)
        expect(ok(rig.outbox.append(requestOf(keyOf(1), 'reply text', { restoreGen: 0 })))).toMatchObject({ stored: true })
    })
})

describe('T3-17 refusals and validation', () => {
    test('a non-holder over a shared directory answers 423 not-holder and writes nothing', () => {
        const clock = createClock()
        const dir = makeTempDir()
        const holder = readyRig({ dir, clock, seed: 1 })
        const other = createOutboxRig({ dir, clock, seed: 2 })
        expect(other.outbox.append(requestOf(keyOf(1)))).toEqual({ status: 423, body: { error: 'schedule-lock', code: 'schedule-lock', kind: 'outbox', reason: 'not-holder' } })
        expect(writes(other)).toEqual([])
        expect(recNames(holder.dir)).toEqual([])
    })

    test('a fenced holder answers 423 fenced', () => {
        const rig = readyRig()
        rig.clock.advance(120_000)
        expect(rig.outbox.append(requestOf(keyOf(1)))).toMatchObject({ status: 423, body: { kind: 'outbox', reason: 'fenced' } })
        expect(recNames(rig.dir)).toEqual([])
    })

    test('a foreign lock answers 423 lost before any file work', () => {
        const rig = readyRig()
        writeLockText(rig.dir, foreignLockText())
        rig.rec.clearLog()
        expect(rig.outbox.append(requestOf(keyOf(1)))).toMatchObject({ status: 423, body: { kind: 'outbox', reason: 'lost' } })
        expect(writes(rig)).toEqual([])
    })

    test('a lock that cannot be read answers 500 schedule-lock-io', () => {
        const rig = readyRig()
        rig.rec.fail('readFileSync', 'lock', { code: 'EIO' })
        expect(rig.outbox.append(requestOf(keyOf(1)))).toMatchObject({ status: 500, body: { code: 'schedule-lock-io' } })
    })

    test('a restoreGen other than the doc answers 409 stale and a matching one stores', () => {
        const rig = readyRig({}, { restoreGen: 2 })
        expect(rig.outbox.append(requestOf(keyOf(1), 'x', { restoreGen: 1 }))).toMatchObject({ status: 409, body: { code: 'schedule-outbox-stale' } })
        expect(rig.outbox.append(requestOf(keyOf(1), 'x', { restoreGen: 3 }))).toMatchObject({ status: 409, body: { code: 'schedule-outbox-stale' } })
        expect(recNames(rig.dir)).toEqual([])
        expect(ok(rig.outbox.append(requestOf(keyOf(1), 'x', { restoreGen: 2 })))).toMatchObject({ stored: true })
    })

    test('an unreadable doc answers 409 schedule-unreadable and is not read as generation 0', () => {
        const dir = makeTempDir()
        writeFileSync(statePathOf(dir), 'torn')
        const rig = createOutboxRig({ dir })
        expect(rig.outbox.append(requestOf(keyOf(1)))).toMatchObject({ status: 409, body: { code: 'schedule-unreadable' } })
        expect(recNames(dir)).toEqual([])
    })

    test('an absent doc answers 409 stale', () => {
        const rig = createOutboxRig()
        expect(rig.outbox.append(requestOf(keyOf(1)))).toMatchObject({ status: 409, body: { code: 'schedule-outbox-stale' } })
        expect(recNames(rig.dir)).toEqual([])
    })

    test('the count cap at the real 256 refuses a seeded outbox, so the totals are recomputed on acquisition', () => {
        const dir = makeTempDir()
        writeStateDoc(dir, 1, { a: 1 }, { outboxEpoch: 'a'.repeat(32) })
        for (let n = 1; n <= 256; n += 1) {
            seed(dir, keyOf(n), 'a'.repeat(32))
        }
        const rig = createOutboxRig({ dir })
        expect(rig.outbox.append(requestOf(keyOf(1000)))).toMatchObject({ status: 409, body: { code: 'schedule-outbox-full' } })
        expect(recNames(dir)).toHaveLength(256)
    })

    test('the totals are recomputed when the doc is reloaded', () => {
        const rig = readyRig()
        ok(rig.outbox.append(requestOf(keyOf(1))))
        expect(rig.outbox.totals().count).toBe(1)
        seed(rig.dir, keyOf(2), epochOf(rig))
        expect(rig.outbox.totals().count).toBe(1)
        rig.state.loadSync()
        expect(rig.outbox.totals().count).toBe(2)
    })

    test('the totals are recomputed after a takeover and only the new holder sweeps temps', () => {
        const clock = createClock()
        const dir = makeTempDir()
        const first = readyRig({ dir, clock, seed: 1 })
        ok(first.outbox.append(requestOf(keyOf(1))))
        const second = createOutboxRig({ dir, clock, seed: 2 })
        second.lease.ensure()
        expect(second.lease.state()).toBe('contender')
        seed(dir, keyOf(2), epochOf(first))
        const strayTemp = join(outboxDir(dir), `${keyOf(3)}.rec.tmp-0123456789abcdef`)
        writeFileSync(strayTemp, 'torn')
        second.lease.tick()
        expect(existsSync(strayTemp)).toBe(true)
        clock.advance(180_000)
        second.lease.tick()
        expect(second.lease.state()).toBe('holder')
        expect(second.outbox.totals()).toEqual({ count: 2, bytes: statSync(recPath(dir, keyOf(1))).size + statSync(recPath(dir, keyOf(2))).size })
        expect(existsSync(strayTemp)).toBe(false)
    })

    test('temps are swept after an acquisition only, not on a reload', () => {
        const rig = readyRig()
        ok(rig.outbox.append(requestOf(keyOf(1))))
        const stray = join(outboxDir(rig.dir), `${keyOf(2)}.rec.tmp-0123456789abcdef`)
        writeFileSync(stray, 'torn')
        rig.state.loadSync()
        rig.outbox.totals()
        expect(existsSync(stray)).toBe(true)
    })

    test('a body over the cap answers 413 and a body at the cap is read for its size only', () => {
        const rig = readyRig()
        const limit = outboxModule.OUTBOX_LIMITS.bodyBytes
        rig.rec.clearLog()
        const request = { header: JSON.stringify(headerOf(keyOf(1), '', { bodyBytes: limit + 1 })), body64: '' }
        expect(rig.outbox.append(request)).toMatchObject({ status: 413, body: { code: 'schedule-outbox-too-large' } })
        expect(rig.rec.log).toEqual([])
    })

    test('a header of 32 KiB + 1 UTF-8 bytes answers 400 though its string length is under 32768, and 32768 bytes stores', () => {
        const rig = readyRig()
        const key = keyOf(1)
        const wide = JSON.stringify(headerOf(key, 'x', { blob: { pad: 'é'.repeat(16_400) } }))
        expect(wide.length).toBeLessThan(32 * 1024)
        expect(Buffer.byteLength(wide)).toBeGreaterThan(32 * 1024)
        rig.rec.clearLog()
        expect(rig.outbox.append({ header: wide, body64: 'eA==' })).toMatchObject({ status: 400, body: { code: 'schedule-outbox-bad-request' } })
        expect(rig.rec.log).toEqual([])
        const base = JSON.stringify(headerOf(key, 'x', { blob: { pad: '' } }))
        const exact = JSON.stringify(headerOf(key, 'x', { blob: { pad: 'p'.repeat(32 * 1024 - Buffer.byteLength(base)) } }))
        expect(Buffer.byteLength(exact)).toBe(32 * 1024)
        expect(ok(rig.outbox.append({ header: exact, body64: 'eA==' }))).toMatchObject({ stored: true })
        const over = JSON.stringify(headerOf(key, 'x', { blob: { pad: 'p'.repeat(32 * 1024 - Buffer.byteLength(base) + 1) } }))
        expect(rig.outbox.append({ header: over, body64: 'eA==' }).status).toBe(400)
    })

    test.each([
        ['an empty key', ''],
        ['an upper-case key', keyOf(10).toUpperCase()],
        ['a traversal', '../__schedule-state.json'],
        ['a key with a suffix', `${keyOf(1)}.rec`],
        ['a short key', '0000-4000'],
        ['a number', 7],
    ])('%s answers 400 schedule-outbox-key with zero fs operations', (_name, key) => {
        const rig = readyRig()
        rig.rec.clearLog()
        const header = JSON.stringify({ ...headerOf(keyOf(1), 'x'), key })
        expect(rig.outbox.append({ header, body64: 'eA==' })).toMatchObject({ status: 400, body: { code: 'schedule-outbox-key' } })
        expect(rig.rec.log).toEqual([])
    })

    test.each([
        ['a body that is not an object', 'text'],
        ['a header that is not a string', { header: 5, body64: '' }],
        ['a header with a newline', { header: '{"v":1,\n"kind":"reply"}', body64: '' }],
        ['a header that is not JSON', { header: '{nope', body64: '' }],
        ['a header that is an array', { header: '[]', body64: '' }],
        ['v 2', requestOf(keyOf(1), 'x', { v: 2 })],
        ['kind other than reply', requestOf(keyOf(1), 'x', { kind: 'exception-report' })],
        ['a negative restoreGen', requestOf(keyOf(1), 'x', { restoreGen: -1 })],
        ['a fractional at', requestOf(keyOf(1), 'x', { at: 1.5 })],
        ['a blob that is an array', requestOf(keyOf(1), 'x', { blob: [] })],
        ['an unknown needs token', requestOf(keyOf(1), 'x', { needs: ['future-token'] })],
        ['needs that is not an array', requestOf(keyOf(1), 'x', { needs: 'a' })],
        ['a body shorter than bodyBytes', { ...requestOf(keyOf(1), 'xyz'), body64: Buffer.from('xy').toString('base64') }],
        ['a body64 that is not base64', { ...requestOf(keyOf(1), 'xyz'), body64: 'x!zz' }],
        ['a body64 that is not a string', { ...requestOf(keyOf(1), 'xyz'), body64: 7 }],
    ])('%s answers 400 schedule-outbox-bad-request with zero fs operations', (_name, request) => {
        const rig = readyRig()
        rig.rec.clearLog()
        expect(rig.outbox.append(request)).toMatchObject({ status: 400, body: { code: 'schedule-outbox-bad-request' } })
        expect(rig.rec.log).toEqual([])
    })

    test('an empty needs list is accepted and an empty body is stored', () => {
        const rig = readyRig()
        expect(ok(rig.outbox.append(requestOf(keyOf(1), '', { needs: [] })))).toMatchObject({ stored: true })
        expect(classOf(rig, keyOf(1))).toBe('deliver')
    })

    test('the file name equals the header key and the server line carries the current epoch', () => {
        const rig = readyRig()
        ok(rig.outbox.append(requestOf(keyOf(7))))
        expect(recNames(rig.dir)).toEqual([`${keyOf(7)}.rec`])
        const serverLine = JSON.parse(recBytes(rig.dir, keyOf(7)).toString('utf8').split('\n')[0]) as { epoch: string }
        expect(serverLine.epoch).toBe(epochOf(rig))
        expect(serverLine.epoch).toMatch(/^[0-9a-f]{32}$/)
    })
})

describe('T3-F3 the caps at their boundaries', () => {
    test('full() is false at 255 records and true at 256 with the real limits', () => {
        const dir = makeTempDir()
        writeStateDoc(dir, 1, {}, { outboxEpoch: 'a'.repeat(32) })
        const rig = createOutboxRig({ dir })
        for (let n = 1; n <= 255; n += 1) {
            seed(dir, keyOf(n), 'a'.repeat(32))
        }
        expect(rig.outbox.full()).toBe(false)
        seed(dir, keyOf(256), 'a'.repeat(32))
        expect(rig.outbox.full()).toBe(true)
    })

    test('full() on the bytes: cap - 1 is false, the cap is true', () => {
        const dir = makeTempDir()
        const rig = createOutboxRig({ dir, limits: { bytes: 1000 } })
        put(dir, keyOf(1), Buffer.alloc(999, 0x61))
        expect(rig.outbox.full()).toBe(false)
        put(dir, keyOf(1), Buffer.alloc(1000, 0x61))
        expect(rig.outbox.full()).toBe(true)
    })

    test('an append that makes the count exactly the cap is stored and the next one is full', () => {
        const dir = makeTempDir()
        writeStateDoc(dir, 1, { a: 1 }, { outboxEpoch: 'a'.repeat(32) })
        for (let n = 1; n <= 255; n += 1) {
            seed(dir, keyOf(n), 'a'.repeat(32))
        }
        const rig = createOutboxRig({ dir })
        expect(ok(rig.outbox.append(requestOf(keyOf(1000))))).toMatchObject({ stored: true })
        expect(rig.outbox.full()).toBe(true)
        expect(rig.outbox.append(requestOf(keyOf(1001)))).toMatchObject({ status: 409, body: { code: 'schedule-outbox-full' } })
        expect(recNames(dir)).toHaveLength(256)
    })

    test('an append that makes the bytes exactly the cap is stored and one byte more is full', () => {
        const probe = readyRig()
        ok(probe.outbox.append(requestOf(keyOf(1))))
        const size = recBytes(probe.dir, keyOf(1)).length
        const exact = readyRig({ limits: { bytes: size } })
        expect(ok(exact.outbox.append(requestOf(keyOf(1))))).toMatchObject({ stored: true })
        const tight = readyRig({ limits: { bytes: size - 1 } })
        expect(tight.outbox.append(requestOf(keyOf(1)))).toMatchObject({ status: 409, body: { code: 'schedule-outbox-full' } })
        expect(recNames(tight.dir)).toEqual([])
    })

    test('a consume lowers the totals so the outbox accepts again', () => {
        const rig = readyRig({ limits: { count: 1 } })
        ok(rig.outbox.append(requestOf(keyOf(1))))
        expect(rig.outbox.full()).toBe(true)
        expect(ok(consumeAs(rig, keyOf(1), 'deliver', 0))).toMatchObject({ result: 'removed' })
        expect(rig.outbox.full()).toBe(false)
        expect(ok(rig.outbox.append(requestOf(keyOf(2))))).toMatchObject({ stored: true })
    })
})

describe('E2 an absent outbox directory means no records', () => {
    test('a fresh server: no totals, not full, an empty list, a 404 body, an absent consume, and the first append makes the directory', () => {
        const rig = readyRig()
        expect(existsSync(outboxDir(rig.dir))).toBe(false)
        expect(rig.outbox.totals()).toEqual({ count: 0, bytes: 0 })
        expect(rig.outbox.full()).toBe(false)
        expect(ok(rig.outbox.list())).toEqual({ restoreGen: 0, items: [], next: null })
        expect(rig.outbox.readBody({ key: keyOf(1), offset: '0', len: '10' })).toMatchObject({ status: 404 })
        expect(ok(consumeAs(rig, keyOf(1), 'deliver', 0))).toEqual({ result: 'absent' })
        expect(ok(consumeAs(rig, keyOf(1), 'dropped'))).toEqual({ result: 'absent' })
        expect(rig.logs.filter((message) => message.includes('outbox'))).toEqual([])
        expect(ok(rig.outbox.append(requestOf(keyOf(1))))).toMatchObject({ stored: true })
        expect(statSync(outboxDir(rig.dir)).isDirectory()).toBe(true)
    })

    test('any other listing error is an I/O error: full() is true and logged once, list answers 500', () => {
        const rig = readyRig()
        rig.rec.fail('readdirSync', 'outbox-dir', { code: 'EIO' })
        expect(rig.outbox.full()).toBe(true)
        expect(rig.outbox.full()).toBe(true)
        expect(rig.logs.filter((message) => message.includes('outbox totals'))).toHaveLength(1)
        expect(rig.outbox.list()).toMatchObject({ status: 500, body: { code: 'schedule-io' } })
    })

    test('an outbox path that is a file is an I/O error, full() is true', () => {
        const rig = readyRig()
        writeFileSync(outboxDir(rig.dir), 'a file')
        expect(rig.outbox.full()).toBe(true)
    })
})

describe('T3-18 list and ranged read', () => {
    function filled(): { rig: OutboxRig, keys: string[] } {
        const rig = readyRig()
        const keys = [3, 1, 2].map(keyOf)
        for (const key of keys) {
            ok(rig.outbox.append(requestOf(key, `body of ${key}`)))
        }
        return { rig, keys: keys.sort() }
    }

    test('the list is sorted by key, carries the restoreGen and a header on deliver items', () => {
        const { rig, keys } = filled()
        const body = ok(rig.outbox.list())
        expect(body.restoreGen).toBe(0)
        expect(body.next).toBeNull()
        const items = body.items as Item[]
        expect(items.map((item) => item.key)).toEqual(keys)
        expect(items[0]).toMatchObject({ class: 'deliver', header: { v: 1, kind: 'reply', key: keys[0] } })
    })

    test('limit and an exclusive cursor page through the records', () => {
        const { rig, keys } = filled()
        const first = ok(rig.outbox.list({ limit: '2' }))
        expect((first.items as Item[]).map((item) => item.key)).toEqual(keys.slice(0, 2))
        expect(first.next).toBe(keys[1])
        const second = ok(rig.outbox.list({ limit: '2', cursor: first.next }))
        expect((second.items as Item[]).map((item) => item.key)).toEqual([keys[2]])
        expect(second.next).toBeNull()
    })

    test.each([
        ['limit 0', { limit: '0' }],
        ['limit 257', { limit: '257' }],
        ['a fractional limit', { limit: '1.5' }],
        ['a negative limit', { limit: '-1' }],
        ['a non-numeric limit', { limit: 'x' }],
        ['a malformed cursor', { cursor: '../x' }],
        ['an upper-case cursor', { cursor: keyOf(10).toUpperCase() }],
        ['an unknown class', { class: 'other' }],
    ])('%s answers 400 and touches no file', (_name, query) => {
        const { rig } = filled()
        rig.rec.clearLog()
        expect(rig.outbox.list(query).status).toBe(400)
        expect(rig.rec.log).toEqual([])
    })

    test('the class filter returns only that class', () => {
        const { rig, keys } = filled()
        seed(rig.dir, keyOf(9), 'b'.repeat(32))
        put(rig.dir, keyOf(10), Buffer.from('garbage'))
        expect((ok(rig.outbox.list({ class: 'dropped' })).items as Item[]).map((item) => item.key)).toEqual([keyOf(9)])
        expect((ok(rig.outbox.list({ class: 'unreadable' })).items as Item[]).map((item) => item.key)).toEqual([keyOf(10)])
        expect((ok(rig.outbox.list({ class: 'deliver' })).items as Item[]).map((item) => item.key)).toEqual(keys)
    })

    test('an unreadable item has no header and a dropped one keeps its header', () => {
        const { rig } = filled()
        put(rig.dir, keyOf(10), Buffer.from('garbage'))
        seed(rig.dir, keyOf(9), 'b'.repeat(32))
        const items = listItems(rig.outbox.list())
        expect(items.find((item) => item.key === keyOf(10))).toEqual({ key: keyOf(10), class: 'unreadable' })
        expect(items.find((item) => item.key === keyOf(9))?.header).toMatchObject({ key: keyOf(9) })
    })

    test('an unreadable doc answers 409 schedule-unreadable', () => {
        const { rig } = filled()
        writeFileSync(statePathOf(rig.dir), 'torn')
        rig.state.loadSync()
        expect(rig.outbox.list()).toMatchObject({ status: 409, body: { code: 'schedule-unreadable' } })
    })

    test('a non-holder serves the listing from the disk and a listing never writes', () => {
        const clock = createClock()
        const dir = makeTempDir()
        const holder = readyRig({ dir, clock, seed: 1 })
        ok(holder.outbox.append(requestOf(keyOf(1))))
        const other = createOutboxRig({ dir, clock, seed: 2 })
        const before = recBytes(dir, keyOf(1))
        const items = listItems(other.outbox.list())
        expect(items.map((item) => [item.key, item.class])).toEqual([[keyOf(1), 'deliver']])
        expect(writes(other)).toEqual([])
        expect(recBytes(dir, keyOf(1)).equals(before)).toBe(true)
    })

    test('a header larger than 4 KiB is read with a second ranged read and a header past the head allowance is unreadable', () => {
        const rig = readyRig()
        const big = requestOf(keyOf(1), 'x', { blob: { pad: 'p'.repeat(20_000) } })
        ok(rig.outbox.append(big))
        rig.rec.clearLog()
        const items = listItems(rig.outbox.list())
        expect(items[0]).toMatchObject({ key: keyOf(1), class: 'deliver' })
        expect(rig.rec.ops().filter((op) => op === 'readSync rec')).toHaveLength(2)
        put(rig.dir, keyOf(2), recordOf(keyOf(2), { epoch: epochOf(rig), headerLine: JSON.stringify(headerOf(keyOf(2), 'x', { blob: { pad: 'p'.repeat(41_000) } })), body: 'x' }))
        expect(classOf(rig, keyOf(2))).toBe('unreadable')
    })

    test('the body is served in ranges that assemble to the posted bytes', () => {
        const rig = readyRig()
        const body = 'héllo 😀 '.repeat(20_000)
        ok(rig.outbox.append(requestOf(keyOf(1), body)))
        const total = Buffer.byteLength(body)
        const parts: Buffer[] = []
        for (let offset = 0; offset < total; offset += 65_536) {
            const answer = ok(rig.outbox.readBody({ key: keyOf(1), offset: String(offset), len: '65536' }))
            expect(answer.total).toBe(total)
            parts.push(Buffer.from(answer.b64 as string, 'base64'))
        }
        expect(Buffer.concat(parts).toString('utf8')).toBe(body)
        expect(ok(rig.outbox.readBody({ key: keyOf(1), offset: String(total), len: '1' }))).toEqual({ b64: '', total })
    })

    test.each([
        ['len 0', { offset: '0', len: '0' }],
        ['len 65537', { offset: '0', len: '65537' }],
        ['len -1', { offset: '0', len: '-1' }],
        ['len 1.5', { offset: '0', len: '1.5' }],
        ['a numeric len 1.5', { offset: 0, len: 1.5 }],
        ['offset -1', { offset: '-1', len: '1' }],
        ['a fractional offset', { offset: '0.5', len: '1' }],
        ['an offset past the body', { offset: '999', len: '1' }],
        ['a missing len', { offset: '0', len: undefined }],
    ])('%s answers 400', (_name, range) => {
        const rig = readyRig()
        ok(rig.outbox.append(requestOf(keyOf(1), 'short')))
        expect(rig.outbox.readBody({ key: keyOf(1), ...range }).status).toBe(400)
    })

    test('a malformed key on the body answers 400 with no fs operation', () => {
        const rig = readyRig()
        rig.rec.clearLog()
        expect(rig.outbox.readBody({ key: '../x', offset: '0', len: '1' })).toMatchObject({ status: 400, body: { code: 'schedule-outbox-key' } })
        expect(rig.rec.log).toEqual([])
    })

    test('an absent record answers 404 and a dropped record stays readable', () => {
        const rig = readyRig()
        expect(rig.outbox.readBody({ key: keyOf(1), offset: '0', len: '1' }).status).toBe(404)
        seed(rig.dir, keyOf(2), 'b'.repeat(32), {}, 'dropped body')
        const answer = ok(rig.outbox.readBody({ key: keyOf(2), offset: '0', len: '100' }))
        expect(Buffer.from(answer.b64 as string, 'base64').toString()).toBe('dropped body')
    })
})

describe('T3-18 consume', () => {
    test('a deliverable record is removed once and then absent, with the directory synced', () => {
        const rig = readyRig()
        ok(rig.outbox.append(requestOf(keyOf(1))))
        rig.rec.clearLog()
        expect(ok(consumeAs(rig, keyOf(1), 'deliver', 0))).toEqual({ result: 'removed', flushed: true })
        expect(rig.rec.ops().slice(-3)).toEqual(['openSync outbox-dir', 'fsyncSync outbox-dir', 'closeSync outbox-dir'])
        expect(rig.rec.ops()).toContain('unlinkSync rec')
        expect(recNames(rig.dir)).toEqual([])
        expect(ok(consumeAs(rig, keyOf(1), 'deliver', 0))).toEqual({ result: 'absent' })
        expect(rig.outbox.totals()).toEqual({ count: 0, bytes: 0 })
    })

    test('a non-removable record answers 500 write-failed and keeps the totals', () => {
        const rig = readyRig()
        ok(rig.outbox.append(requestOf(keyOf(1))))
        rig.rec.fail('unlinkSync', 'rec', { code: 'EPERM' })
        expect(consumeAs(rig, keyOf(1), 'deliver', 0)).toMatchObject({ status: 500, body: { code: 'schedule-outbox-write-failed' } })
        expect(rig.outbox.totals().count).toBe(1)
    })

    test('a directory sync EIO after the unlink answers 500 applied:true and the record is gone', () => {
        const rig = readyRig()
        ok(rig.outbox.append(requestOf(keyOf(1))))
        rig.rec.fail('fsyncSync', 'outbox-dir', { code: 'EIO' })
        expect(consumeAs(rig, keyOf(1), 'deliver', 0)).toMatchObject({ status: 500, body: { code: 'schedule-outbox-flush-failed', applied: true } })
        expect(recNames(rig.dir)).toEqual([])
    })

    test('as=deliver with another restoreGen answers 409 dropped before the absence is looked at', () => {
        const rig = readyRig()
        expect(consumeAs(rig, keyOf(1), 'deliver', 5)).toMatchObject({ status: 409, body: { code: 'schedule-outbox-dropped' } })
        ok(rig.outbox.append(requestOf(keyOf(2))))
        expect(consumeAs(rig, keyOf(2), 'deliver', 5)).toMatchObject({ status: 409, body: { code: 'schedule-outbox-dropped' } })
        expect(recNames(rig.dir)).toEqual([`${keyOf(2)}.rec`])
    })

    test('as=deliver of a dropped record answers 409 dropped and leaves it; as=dropped removes it', () => {
        const rig = readyRig()
        seed(rig.dir, keyOf(1), 'b'.repeat(32))
        expect(consumeAs(rig, keyOf(1), 'deliver', 0)).toMatchObject({ status: 409, body: { code: 'schedule-outbox-dropped' } })
        expect(recNames(rig.dir)).toEqual([`${keyOf(1)}.rec`])
        expect(ok(consumeAs(rig, keyOf(1), 'dropped'))).toMatchObject({ result: 'removed' })
        expect(recNames(rig.dir)).toEqual([])
    })

    test('as=dropped of a deliverable record answers 409 deliverable and leaves it', () => {
        const rig = readyRig()
        ok(rig.outbox.append(requestOf(keyOf(1))))
        expect(consumeAs(rig, keyOf(1), 'dropped')).toMatchObject({ status: 409, body: { code: 'schedule-outbox-deliverable' } })
        expect(recNames(rig.dir)).toEqual([`${keyOf(1)}.rec`])
    })

    test('an unreadable record is refused 409 in both forms and kept', () => {
        const rig = readyRig()
        put(rig.dir, keyOf(1), Buffer.from('garbage'))
        expect(consumeAs(rig, keyOf(1), 'deliver', 0)).toMatchObject({ status: 409, body: { code: 'schedule-outbox-unreadable' } })
        expect(consumeAs(rig, keyOf(1), 'dropped')).toMatchObject({ status: 409, body: { code: 'schedule-outbox-unreadable' } })
        expect(recBytes(rig.dir, keyOf(1)).toString()).toBe('garbage')
    })

    test('an unreadable doc answers 409 schedule-unreadable and removes nothing', () => {
        const rig = readyRig()
        ok(rig.outbox.append(requestOf(keyOf(1))))
        writeFileSync(statePathOf(rig.dir), 'torn')
        rig.state.loadSync()
        expect(consumeAs(rig, keyOf(1), 'deliver', 0)).toMatchObject({ status: 409, body: { code: 'schedule-unreadable' } })
        expect(consumeAs(rig, keyOf(1), 'dropped')).toMatchObject({ status: 409, body: { code: 'schedule-unreadable' } })
        expect(recNames(rig.dir)).toEqual([`${keyOf(1)}.rec`])
    })

    test('a doc rewritten on disk by another writer answers 409 schedule-rev and unlinks nothing', () => {
        const rig = readyRig()
        ok(rig.outbox.append(requestOf(keyOf(1))))
        writeStateDoc(rig.dir, 7, { a: 1 }, { outboxEpoch: epochOf(rig) })
        rig.rec.clearLog()
        expect(consumeAs(rig, keyOf(1), 'deliver', 0)).toMatchObject({ status: 409, body: { code: 'schedule-rev' } })
        expect(rig.rec.ops()).not.toContain('unlinkSync rec')
        expect(recNames(rig.dir)).toEqual([`${keyOf(1)}.rec`])
    })

    test('an epoch-only change on disk answers 409 schedule-rev and unlinks nothing', () => {
        const rig = readyRig()
        ok(rig.outbox.append(requestOf(keyOf(1))))
        writeStateDoc(rig.dir, 1, { a: 1 }, { outboxEpoch: 'e'.repeat(32) })
        expect(consumeAs(rig, keyOf(1), 'deliver', 0)).toMatchObject({ status: 409, body: { code: 'schedule-rev' } })
        expect(recNames(rig.dir)).toEqual([`${keyOf(1)}.rec`])
    })

    test('a non-holder answers 423 and a fenced holder 423', () => {
        const clock = createClock()
        const dir = makeTempDir()
        const holder = readyRig({ dir, clock, seed: 1 })
        ok(holder.outbox.append(requestOf(keyOf(1))))
        const other = createOutboxRig({ dir, clock, seed: 2 })
        expect(consumeAs(other, keyOf(1), 'deliver', 0)).toMatchObject({ status: 423, body: { kind: 'outbox', reason: 'not-holder' } })
        clock.advance(120_000)
        expect(consumeAs(holder, keyOf(1), 'deliver', 0)).toMatchObject({ status: 423, body: { reason: 'fenced' } })
        expect(recNames(dir)).toEqual([`${keyOf(1)}.rec`])
    })

    test.each([
        ['a malformed key', { key: '../x', as: 'deliver', restoreGen: 0 }],
        ['an unknown form', { key: keyOf(1), as: 'both', restoreGen: 0 }],
        ['no restoreGen on deliver', { key: keyOf(1), as: 'deliver' }],
        ['a fractional restoreGen', { key: keyOf(1), as: 'deliver', restoreGen: 1.5 }],
    ])('%s answers 400 with no fs operation', (_name, request) => {
        const rig = readyRig()
        rig.rec.clearLog()
        expect(rig.outbox.consume(request).status).toBe(400)
        expect(rig.rec.log).toEqual([])
    })
})

describe('T3-21s restore discard by the epoch', () => {
    test('after a committed clear every record is dropped, including one whose restoreGen equals the new doc, and a later append delivers', () => {
        const rig = readyRig()
        ok(rig.outbox.append(requestOf(keyOf(1))))
        expect(classOf(rig, keyOf(1))).toBe('deliver')
        ok(rig.state.put(change(1, { a: 1, restoreGen: 0 }, 'restore-clear')))
        expect(classOf(rig, keyOf(1))).toBe('dropped')
        expect(ok(rig.outbox.append(requestOf(keyOf(2))))).toMatchObject({ stored: true })
        expect(classOf(rig, keyOf(2))).toBe('deliver')
        expect(classOf(rig, keyOf(1))).toBe('dropped')
    })

    test('a clear of an unchanged doc still drops the records', () => {
        const rig = readyRig()
        ok(rig.outbox.append(requestOf(keyOf(1))))
        ok(rig.state.put(change(1, { a: 1 }, 'restore-clear')))
        expect(classOf(rig, keyOf(1))).toBe('dropped')
    })

    test('a clear built like an S2 clear (a change that raises restoreGen) still drops: bodies stay readable and a late append is stale', () => {
        const rig = readyRig()
        ok(rig.outbox.append(requestOf(keyOf(1), 'kept body')))
        const epoch = epochOf(rig)
        ok(rig.state.put(change(1, { a: 1, restoreGen: 1 })))
        expect(epochOf(rig)).toBe(epoch)
        expect(classOf(rig, keyOf(1))).toBe('dropped')
        const body = ok(rig.outbox.readBody({ key: keyOf(1), offset: '0', len: '100' }))
        expect(Buffer.from(body.b64 as string, 'base64').toString()).toBe('kept body')
        expect(rig.outbox.append(requestOf(keyOf(2), 'late', { restoreGen: 0 }))).toMatchObject({ status: 409, body: { code: 'schedule-outbox-stale' } })
        expect(recNames(rig.dir)).toEqual([`${keyOf(1)}.rec`])
    })

    test('a failed clear rename keeps the epoch so the next listing still delivers the record', () => {
        const rig = readyRig()
        ok(rig.outbox.append(requestOf(keyOf(1))))
        rig.rec.fail('renameSync', 'state-tmp>state', { code: 'EPERM' })
        expect(rig.state.put(change(1, { a: 1, restoreGen: 1 }, 'restore-clear')).status).toBe(500)
        rig.rec.clearFaults()
        rig.state.loadSync()
        expect(classOf(rig, keyOf(1))).toBe('deliver')
        expect(ok(rig.outbox.append(requestOf(keyOf(2))))).toMatchObject({ stored: true })
    })

    test('a doc deleted by hand drops every record, and a recreated doc gets a new epoch so an empty-epoch record stays dropped', () => {
        const dir = makeTempDir()
        writeStateDoc(dir, 1, { a: 1 })
        seed(dir, keyOf(1), '')
        const rig = createOutboxRig({ dir })
        rig.lease.startIfTriggered()
        expect(classOf(rig, keyOf(1))).toBe('deliver')
        rmSync(statePathOf(dir))
        rig.state.loadSync()
        expect(classOf(rig, keyOf(1))).toBe('dropped')
        expect(rig.state.put(change(1, { a: 1 })).status).toBe(200)
        expect(classOf(rig, keyOf(1))).toBe('dropped')
    })

    test('records of an absent doc list dropped and consume as dropped', () => {
        const dir = makeTempDir()
        seed(dir, keyOf(1), '')
        const rig = createOutboxRig({ dir })
        expect(classOf(rig, keyOf(1))).toBe('dropped')
        expect(ok(consumeAs(rig, keyOf(1), 'dropped'))).toMatchObject({ result: 'removed' })
    })
})

describe('T3-24 records a newer producer wrote', () => {
    function rewriteServerLine(record: Buffer, edit: (line: string) => string): Buffer {
        const text = record.toString('utf8')
        const end = text.indexOf('\n')
        return Buffer.from(edit(text.slice(0, end)) + text.slice(end), 'utf8')
    }

    const variants: Array<[string, (rig: OutboxRig, key: string) => Buffer]> = [
        ['a header v 2', (rig, key) => recordOf(key, { epoch: epochOf(rig), overrides: { v: 2 } })],
        ['a server v 2', (rig, key) => rewriteServerLine(recordOf(key, { epoch: epochOf(rig) }), (line) => line.replace('"v":1', '"v":2'))],
        ['a kind other than reply', (rig, key) => recordOf(key, { epoch: epochOf(rig), overrides: { kind: 'x' } })],
        ['a needs token this build does not know', (rig, key) => recordOf(key, { epoch: epochOf(rig), overrides: { needs: ['future-token'] } })],
        ['an unparseable header line', (rig, key) => recordOf(key, { epoch: epochOf(rig), headerLine: '{not json' })],
        ['an unparseable server line', (rig, key) => rewriteServerLine(recordOf(key, { epoch: epochOf(rig) }), () => '{nope')],
        ['a header key that is not the file name', (rig, key) => recordOf(key, { epoch: epochOf(rig), overrides: { key: keyOf(999) } })],
        ['a size that is not the head plus bodyBytes', (rig, key) => Buffer.concat([recordOf(key, { epoch: epochOf(rig) }), Buffer.from('x')])],
        ['a file shorter than its bodyBytes', (rig, key) => recordOf(key, { epoch: epochOf(rig) }).subarray(0, -1)],
        ['an epoch that is not a string', (rig, key) => rewriteServerLine(recordOf(key, { epoch: epochOf(rig) }), (line) => line.replace(/"epoch":"[0-9a-f]*"/, '"epoch":5'))],
    ]

    test.each(variants)('%s lists unreadable, both consume forms and the body refuse it, and the bytes are unchanged', (_name, build) => {
        const rig = readyRig()
        const key = keyOf(1)
        const bytes = build(rig, key)
        put(rig.dir, key, bytes)
        expect(classOf(rig, key)).toBe('unreadable')
        expect(consumeAs(rig, key, 'deliver', 0)).toMatchObject({ status: 409, body: { code: 'schedule-outbox-unreadable' } })
        expect(consumeAs(rig, key, 'dropped')).toMatchObject({ status: 409, body: { code: 'schedule-outbox-unreadable' } })
        expect(rig.outbox.readBody({ key, offset: '0', len: '10' })).toMatchObject({ status: 409, body: { code: 'schedule-outbox-unreadable' } })
        expect(recBytes(rig.dir, key).equals(bytes)).toBe(true)
        expect(rig.outbox.totals().count).toBe(1)
    })

    test('unknown members on both lines are deliverable and listing and reading leave the bytes unchanged', () => {
        const rig = readyRig()
        const key = keyOf(1)
        const headerLine = JSON.stringify({ ...headerOf(key, 'reply text'), future: { a: [1] }, needs: [] })
        const bytes = rewriteServerLine(recordOf(key, { epoch: epochOf(rig), headerLine }), (line) => line.replace(/}$/, ',"later":true}'))
        put(rig.dir, key, bytes)
        expect(classOf(rig, key)).toBe('deliver')
        const answer = ok(rig.outbox.readBody({ key, offset: '0', len: '100' }))
        expect(Buffer.from(answer.b64 as string, 'base64').toString()).toBe('reply text')
        expect(recBytes(rig.dir, key).equals(bytes)).toBe(true)
    })

    test('a listing never rewrites a record', () => {
        const rig = readyRig()
        put(rig.dir, keyOf(1), Buffer.from('garbage'))
        seed(rig.dir, keyOf(2), 'b'.repeat(32))
        rig.rec.clearLog()
        rig.outbox.list()
        expect(writes(rig)).toEqual([])
    })
})

describe('who hears of a stored record (the push hook)', () => {
    function hooked(onStored: (header: unknown) => void) {
        const rig = createStateRig()
        expect(rig.state.put(change(0, { a: 1 })).status).toBe(200)
        const outbox = outboxModule.createScheduleOutbox({ fs: rig.rec.fs, saveDir: rig.dir, lease: rig.lease, state: rig.state, onStored })
        return { rig, outbox }
    }

    test('a stored record is told of once with its parsed header; a repeat and a refusal are not', () => {
        const heard: unknown[] = []
        const { outbox } = hooked((header) => heard.push(header))
        const request = requestOf(keyOf(1))
        ok(outbox.append(request))
        expect(heard).toEqual([JSON.parse(request.header)])

        expect(ok(outbox.append(request))).toMatchObject({ exists: true })
        expect(outbox.append(requestOf(keyOf(1), 'other')).status).toBe(409)
        expect(outbox.append(requestOf(keyOf(2), 'x', { restoreGen: 7 })).status).toBe(409)
        expect(heard).toHaveLength(1)
    })

    test('a hook that throws changes nothing of the answer or the record', () => {
        const { rig, outbox } = hooked(() => { throw new Error('the hook failed') })
        expect(outbox.append(requestOf(keyOf(1)))).toEqual({ status: 200, body: { stored: true, flushed: expect.any(Boolean) } })
        expect(recNames(rig.dir)).toEqual([`${keyOf(1)}.rec`])
    })
})
