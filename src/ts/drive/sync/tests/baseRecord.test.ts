// @vitest-environment node
/**
 * The base record as the page reads it (#410 S3b): the summary and the table bytes from `base_read`, with `missing` and
 * `damaged` told apart for the record and for the table. The folder is the recording fake; the byte layout of the reply is
 * checked against the layout `base_read` writes. Synthetic data only.
 */
import { describe, expect, test } from 'vitest'
import { baseReadOf, pullBeginRefusal, readBase, tableUsable, type BaseRead, type PendingSummary } from '../baseRecord'
import { decodeBaseRead, SyncNativeError, type PullBeginBody } from '../syncNative'
import { FakeSyncNative } from './syncNativeFake'

const FOLDER = 'f'.repeat(26)
const snap = (c: string): string => c.repeat(26)

async function opened(): Promise<{ native: FakeSyncNative, token: number }> {
    const native = new FakeSyncNative(FOLDER)
    const reply = await native.sessionOpen(new Uint8Array(32), new Uint8Array(32), FOLDER)
    return { native, token: reply.token }
}

describe('S3b base record', () => {
    test('no record is missing and a record Rust could not parse is damaged', async () => {
        const { native, token } = await opened()
        expect(await readBase(native, token)).toEqual({ kind: 'missing' })
        native.recordDamaged = true
        expect(await readBase(native, token)).toEqual({ kind: 'damaged' })
    })

    test('a newer record stops with the newer code', async () => {
        const { native, token } = await opened()
        native.recordNewer = true
        await expect(readBase(native, token)).rejects.toMatchObject({ code: 'newer' })
        await expect(readBase(native, token)).rejects.toBeInstanceOf(SyncNativeError)
    })

    test('a record with no base has no table and is usable', async () => {
        const { native, token } = await opened()
        native.ensureRecord()
        const read = await readBase(native, token)
        expect(read).toMatchObject({ kind: 'ok', table: 'none', record: { base: null, pending: null, verifyFailed: [] } })
        if (read.kind === 'ok') {
            expect(tableUsable(read)).toBe(true)
        }
    })

    test('the base summary and its table bytes come back together', async () => {
        const { native, token } = await opened()
        native.setBase(snap('a'), 'st-a', Uint8Array.of(1, 2, 3))
        const read = await readBase(native, token)
        expect(read).toMatchObject({ kind: 'ok', table: 'ok', record: { base: { snapId: snap('a'), state: 'st-a' } } })
        if (read.kind === 'ok') {
            expect(Array.from(read.tableBytes)).toEqual([1, 2, 3])
            expect(tableUsable(read)).toBe(true)
        }
    })

    test('a table that is gone or fails its check has no bytes and is not usable while a base exists', async () => {
        const { native, token } = await opened()
        native.setBase(snap('a'), 'st-a', null)
        const gone = await readBase(native, token)
        expect(gone).toMatchObject({ kind: 'ok', table: 'missing' })
        native.setBase(snap('a'), 'st-a', Uint8Array.of(9))
        native.rottedTables.add(1)
        const rotted = await readBase(native, token)
        expect(rotted).toMatchObject({ kind: 'ok', table: 'damaged' })
        for (const read of [gone, rotted]) {
            if (read.kind === 'ok') {
                expect(read.tableBytes).toHaveLength(0)
                expect(tableUsable(read)).toBe(false)
            }
        }
    })

    test('a summary that is not the shape Rust writes is damaged, not trusted', async () => {
        const { native, token } = await opened()
        native.baseRead = async () => ({ status: 'ok', summary: { v: 1, folderId: FOLDER, base: { snapId: 'x' }, pending: null, verifyFailed: [], table: 'none' }, table: new Uint8Array(0) })
        expect(await readBase(native, token)).toEqual({ kind: 'damaged' })
        native.baseRead = async () => ({ status: 'ok', summary: { v: 2 }, table: new Uint8Array(0) })
        expect(await readBase(native, token)).toEqual({ kind: 'damaged' })
    })

    test('the pending push and verifyFailed are carried through', async () => {
        const { native, token } = await opened()
        const record = native.ensureRecord()
        record.verifyFailed.push(snap('v'))
        await native.pushBegin(token, snap('b'), { ask: 'restore' })
        const read = await readBase(native, token)
        expect(read).toMatchObject({
            kind: 'ok',
            record: { verifyFailed: [snap('v')], pending: { kind: 'push', snapId: snap('b'), choice: { ask: 'restore' }, tableGen: null } },
        })
    })
})

describe('S3b base_read wire layout', () => {
    test('status, summary length, summary and table follow each other as Rust writes them', () => {
        const summary = new TextEncoder().encode('{"v":1}')
        const reply = new Uint8Array([0, summary.length, 0, 0, 0, ...summary, 7, 8])
        expect(decodeBaseRead(reply)).toEqual({ status: 'ok', summary: { v: 1 }, table: Uint8Array.of(7, 8) })
        expect(decodeBaseRead(Uint8Array.of(1, 0, 0, 0, 0))).toEqual({ status: 'missing', summary: null, table: new Uint8Array(0) })
        expect(decodeBaseRead(Uint8Array.of(2, 0, 0, 0, 0)).status).toBe('damaged')
        expect(() => decodeBaseRead(Uint8Array.of(0, 9, 0, 0, 0, 1))).toThrow()
        expect(() => decodeBaseRead(Uint8Array.of(7, 0, 0, 0, 0))).toThrow()
    })
})

const pullBody = (target = 't'): PullBeginBody => ({
    snapId: snap(target),
    target: { state: 'st-t', manifestOid: 'm-t' },
    pre: {
        state: 'st-a', manifestOid: 'm-a', baseSeq: 4, sides: { 'side.iris': 'oid-1', 'side.search': 'unreadable' },
        omitted: [{ kind: 'asset', ref: 'assets/a.png', oid: 'oid-2' }, { kind: 'inlay', ref: 'i1.png', oid: null }],
    },
})

describe('S4a-RECORD (page half): the pull members of the pending record (N14; guard, killed by MA31 on the Rust side)', () => {
    test('a pull pending read back through readBase carries every member exactly as pull_begin and pull_add_replacing wrote it', async () => {
        const { native, token } = await opened()
        await native.pullBegin(token, pullBody())
        await native.pullAddReplacing(token, { ref: 'assets/x.png', kind: 'asset', preOid: null, targetOid: 'oid-3' })
        const read = await readBase(native, token)
        expect(read).toMatchObject({ kind: 'ok', record: { pending: {
            kind: 'pull', snapId: snap('t'), packs: [], choice: null, tableGen: null,
            target: { state: 'st-t', manifestOid: 'm-t' }, pre: pullBody().pre,
            replacing: [{ ref: 'assets/x.png', kind: 'asset', preOid: null, targetOid: 'oid-3' }],
            committing: false, landed: false, sideStarted: false,
        } } })
    })

    test('a push pending holds no pull member', async () => {
        const { native, token } = await opened()
        await native.pushBegin(token, snap('b'))
        const read = await readBase(native, token)
        expect(read).toMatchObject({ kind: 'ok', record: { pending: { kind: 'push', target: null, pre: null, replacing: [], committing: false, landed: false, sideStarted: false } } })
    })

    test('a pull member that is not the shape Rust writes makes the record damaged, never half-trusted', () => {
        const good = { kind: 'pull', snapId: snap('t'), packs: [], target: { state: 's', manifestOid: 'm' }, pre: pullBody().pre, replacing: [], committing: false, landed: false, sideStarted: false }
        const damaged = (change: Record<string, unknown>): BaseRead => baseReadOf({
            status: 'ok', table: new Uint8Array(0),
            summary: { v: 1, folderId: FOLDER, base: null, pending: { ...good, ...change }, verifyFailed: [], table: 'none' },
        })
        expect(damaged({})).toMatchObject({ kind: 'ok' })
        for (const change of [
            { target: { state: 's' } },
            { target: 'x' },
            { pre: { ...pullBody().pre, baseSeq: -1 } },
            { pre: { ...pullBody().pre, sides: { a: 1 } } },
            { pre: { ...pullBody().pre, omitted: [{ kind: 'unit', ref: 'r', oid: null }] } },
            { pre: { ...pullBody().pre, omitted: [{ kind: 'asset', ref: 'r', oid: 5 }] } },
            { replacing: {} },
            { replacing: [{ ref: 'r', kind: 'asset', preOid: null }] },
            { replacing: [{ ref: 'r', kind: 'nope', preOid: null, targetOid: 't' }] },
            { committing: 'no' },
            { landed: 1 },
            { sideStarted: null },
        ]) {
            expect(damaged(change), JSON.stringify(change)).toEqual({ kind: 'damaged' })
        }
    })
})

describe('T1 pullBeginRefusal: one classifier for N1, driven by the same cases as Rust (guard; MA83a-e)', () => {
    const rootIds = new Set([snap('s'), snap('t')])
    const pending = (change: Partial<PendingSummary>): PendingSummary => ({
        kind: 'push', snapId: snap('s'), packs: [], startedAt: 1, choice: null, tableGen: null, tableCheck: null, baseState: null,
        target: null, pre: null, replacing: [], committing: false, landed: false, sideStarted: false, ...change,
    })
    const record = (value: PendingSummary | null, verifyFailed: string[] = []): BaseRead => ({
        kind: 'ok', table: 'none', tableBytes: new Uint8Array(0), record: { folderId: FOLDER, base: null, pending: value, verifyFailed },
    })
    const quiet = { newer: false, rootIds }

    test('(a) a newer view stops newer, over a missing record and over an ok one', () => {
        expect(pullBeginRefusal({ kind: 'missing' }, { newer: true, rootIds })).toBe('newer')
        expect(pullBeginRefusal(record(null), { newer: true, rootIds })).toBe('newer')
    })

    test('(b) a damaged record stops base-damaged, before a newer view is looked at', () => {
        expect(pullBeginRefusal({ kind: 'damaged' }, quiet)).toBe('base-damaged')
        expect(pullBeginRefusal({ kind: 'damaged' }, { newer: true, rootIds })).toBe('base-damaged')
    })

    test('(c) a pull pending stops pull-pending, whatever else the record holds', () => {
        expect(pullBeginRefusal(record(pending({ kind: 'pull' })), quiet)).toBe('pull-pending')
        expect(pullBeginRefusal(record(pending({ kind: 'pull', choice: { kind: 'keep' } })), quiet)).toBe('pull-pending')
    })

    test('(d) a push pending with a choice stops needs-choice, whether or not its root is in the view', () => {
        expect(pullBeginRefusal(record(pending({ choice: { kind: 'keep' } })), quiet)).toBe('needs-choice')
        expect(pullBeginRefusal(record(pending({ snapId: snap('z'), choice: { kind: 'keep' } })), quiet)).toBe('needs-choice')
    })

    test('(e) a push pending whose root is in the view and has not failed verification stops order; an absent or verify-failed root goes on', () => {
        expect(pullBeginRefusal(record(pending({})), quiet)).toBe('order')
        expect(pullBeginRefusal(record(pending({ snapId: snap('z') })), quiet)).toBeNull()
        expect(pullBeginRefusal(record(pending({}), [snap('s')]), quiet)).toBeNull()
    })

    test('no record and no pending go on', () => {
        expect(pullBeginRefusal({ kind: 'missing' }, quiet)).toBeNull()
        expect(pullBeginRefusal(record(null), quiet)).toBeNull()
    })
})
