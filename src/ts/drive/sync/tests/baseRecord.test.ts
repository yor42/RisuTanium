// @vitest-environment node
/**
 * The base record as the page reads it (#410 S3b): the summary and the table bytes from `base_read`, with `missing` and
 * `damaged` told apart for the record and for the table. The folder is the recording fake; the byte layout of the reply is
 * checked against the layout `base_read` writes. Synthetic data only.
 */
import { describe, expect, test } from 'vitest'
import { baseReadOf, pullBeginRefusal, pushBeginRefusal, readBase, tableUsable, type BaseRead, type PendingSummary } from '../baseRecord'
import { decodeBaseRead, SyncNativeError, type PullBeginBody } from '../syncNative'
import { FakeSyncNative } from './syncNativeFake'

const FOLDER = 'f'.repeat(26)
const snap = (c: string): string => c.repeat(26)

async function opened(): Promise<{ native: FakeSyncNative, token: number }> {
    const native = new FakeSyncNative(FOLDER)
    const reply = await native.sessionOpen(new Uint8Array(32), new Uint8Array(32), FOLDER)
    await native.view(reply.token)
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
            committing: false, landed: false, sideStarted: null, lineage: null, omittedList: null,
        } } })
    })

    test('a push pending holds no pull member', async () => {
        const { native, token } = await opened()
        await native.pushBegin(token, snap('b'))
        const read = await readBase(native, token)
        expect(read).toMatchObject({
            kind: 'ok',
            record: { pending: { kind: 'push', target: null, pre: null, replacing: [], committing: false, landed: false, sideStarted: null, lineage: null, omittedList: null } },
        })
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
        ]) {
            expect(damaged(change), JSON.stringify(change)).toEqual({ kind: 'damaged' })
        }
    })
})

describe('T1 pullBeginRefusal: one classifier for N1, driven by the same cases as Rust (guard; MA83a-e)', () => {
    const rootIds = new Set([snap('s'), snap('t')])
    const pending = (change: Partial<PendingSummary>): PendingSummary => ({
        kind: 'push', snapId: snap('s'), packs: [], startedAt: 1, choice: null, tableGen: null, tableCheck: null, baseState: null,
        target: null, pre: null, replacing: [], committing: false, landed: false, sideStarted: null, lineage: null, omittedList: null, mark: null, supersedes: [], ...change,
    })
    const record = (value: PendingSummary | null, verifyFailed: string[] = []): BaseRead => ({
        kind: 'ok', table: 'none', tableBytes: new Uint8Array(0), record: { folderId: FOLDER, base: null, pending: value, verifyFailed, flushOwed: false, heldSides: {}, mark: null },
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

describe('S4b-LENIENT (page half): the members a committing pull adds to the pending record (N22; MB10a-d)', () => {
    const base = { kind: 'pull', snapId: snap('t'), packs: [], target: { state: 's', manifestOid: 'm' }, pre: pullBody().pre, replacing: [{ ref: 'assets/a.png', kind: 'asset', preOid: null, targetOid: 't' }], committing: false, landed: false }
    const read = (change: Record<string, unknown>, drop: readonly string[] = []): BaseRead => {
        const pending: Record<string, unknown> = { ...base, ...change }
        for (const name of drop) {
            delete pending[name]
        }
        return baseReadOf({ status: 'ok', table: new Uint8Array(0), summary: { v: 1, folderId: FOLDER, base: null, pending, verifyFailed: [], table: 'none' } })
    }
    const pendingOf = (value: BaseRead): PendingSummary | null => (value.kind === 'ok' ? value.record.pending : null)

    test('sideStarted absent, null and false are no side (S4a\'s false form is read); a side id is that id', () => {
        expect(pendingOf(read({}, ['sideStarted']))?.sideStarted).toBeNull()
        expect(pendingOf(read({ sideStarted: null }))?.sideStarted).toBeNull()
        expect(pendingOf(read({ sideStarted: false }))?.sideStarted).toBeNull()
        expect(pendingOf(read({ sideStarted: 'side.iris' }))?.sideStarted).toBe('side.iris')
        expect(pendingOf(read({ sideStarted: 'é'.repeat(512) }))?.sideStarted).toBe('é'.repeat(512))
    })

    test('sideStarted true, another type, an empty id and an id over 1,024 bytes make the record damaged and kept, never read as a side or as none', () => {
        for (const bad of [true, 1, {}, [], '', 'x'.repeat(1025), 'é'.repeat(513)]) {
            expect(read({ sideStarted: bad }), JSON.stringify(bad)).toEqual({ kind: 'damaged' })
        }
        expect(pendingOf(read({ sideStarted: 'x'.repeat(1024) }))?.sideStarted).toBe('x'.repeat(1024))
    })

    test('replacing[i].failed defaults to 0 and reads a count up to u32', () => {
        expect(pendingOf(read({}))?.replacing).toEqual([{ ref: 'assets/a.png', kind: 'asset', preOid: null, targetOid: 't', failed: 0 }])
        const counted = (failed: unknown): BaseRead => read({ replacing: [{ ...base.replacing[0], failed }] })
        expect(pendingOf(counted(3))?.replacing[0].failed).toBe(3)
        expect(pendingOf(counted(4294967295))?.replacing[0].failed).toBe(4294967295)
        for (const bad of [-1, 1.5, '2', null, 4294967296]) {
            expect(counted(bad), JSON.stringify(bad)).toEqual({ kind: 'damaged' })
        }
    })

    test('lineage and omittedList default absent and read when written; a lineage with a bad id, over 256 ids, or an omittedList that is no token is damaged', () => {
        const none = pendingOf(read({}))
        expect(none).toMatchObject({ lineage: null, omittedList: null, baseState: null })
        const committed = pendingOf(read({ committing: true, baseState: 'st-after', lineage: [snap('a'), snap('b')], omittedList: 'om-1' }))
        expect(committed).toMatchObject({ committing: true, baseState: 'st-after', lineage: [snap('a'), snap('b')], omittedList: 'om-1' })
        expect(pendingOf(read({ lineage: [] }))?.lineage).toEqual([])
        expect(pendingOf(read({ lineage: null, omittedList: null }))).toMatchObject({ lineage: null, omittedList: null })
        for (const change of [
            { lineage: ['x'] }, { lineage: 'a' }, { lineage: [1] }, { lineage: Array.from({ length: 257 }, () => snap('a')) },
            { omittedList: '' }, { omittedList: 'a b' }, { omittedList: 'a'.repeat(129) }, { omittedList: 5 },
        ]) {
            expect(read(change), JSON.stringify(change).slice(0, 40)).toEqual({ kind: 'damaged' })
        }
        expect(pendingOf(read({ lineage: Array.from({ length: 256 }, () => snap('a')) }))?.lineage).toHaveLength(256)
    })

    const owed = (value: unknown, drop = false): BaseRead => {
        const summary: Record<string, unknown> = { v: 1, folderId: FOLDER, base: null, pending: null, verifyFailed: [], table: 'none', flushOwed: value }
        if (drop) {
            delete summary.flushOwed
        }
        return baseReadOf({ status: 'ok', table: new Uint8Array(0), summary })
    }
    const flushOwedOf = (value: BaseRead): boolean | null => (value.kind === 'ok' ? value.record.flushOwed : null)

    test('flushOwed absent is false, true is true and false (written by no build) is false (S4b-LENIENT flushOwed arms)', () => {
        expect(flushOwedOf(owed(undefined, true))).toBe(false)
        expect(flushOwedOf(owed(true))).toBe(true)
        expect(flushOwedOf(owed(false))).toBe(false)
    })

    test('a flushOwed that is not a boolean makes the record damaged and kept, never read as owed or as not owed', () => {
        for (const bad of ['yes', 1, 0, null, {}, []]) {
            expect(owed(bad), JSON.stringify(bad)).toEqual({ kind: 'damaged' })
        }
    })

    test('the page reads flushOwed from the fake as Rust shows it: set by pullDrop, cleared by pullAdvance, kept by a fresh pull and the commit commands', async () => {
        const { native, token } = await opened()
        const owedNow = async (): Promise<boolean | null> => flushOwedOf(await readBase(native, token))
        native.ensureRecord()
        expect(await owedNow()).toBe(false)
        await native.pullBegin(token, pullBody())
        expect(await owedNow()).toBe(false)
        await native.pullDrop(token)
        expect(await owedNow()).toBe(true)
        await native.pullBegin(token, pullBody())
        await native.pullAddReplacing(token, { ref: 'assets/a.png', kind: 'asset', preOid: null, targetOid: 'tgt' })
        expect(await owedNow()).toBe(true)
        await native.pullCommitting(token, { baseState: 'st-new', lineage: [], omittedList: null })
        await native.pullLanded(token)
        expect(await owedNow()).toBe(true)
        await native.pullAdvance(token, Uint8Array.of(1))
        expect(await owedNow()).toBe(false)
    })

    test('a push pending reads with no pull member, in the S3b form it was always written in (push records byte-identical)', () => {
        const value = baseReadOf({
            status: 'ok', table: new Uint8Array(0),
            summary: { v: 1, folderId: FOLDER, base: null, pending: { kind: 'push', snapId: snap('b'), packs: [], startedAt: 2 }, verifyFailed: [], table: 'none' },
        })
        expect(pendingOf(value)).toEqual({
            kind: 'push', snapId: snap('b'), packs: [], startedAt: 2, choice: null, tableGen: null, tableCheck: null, baseState: null,
            target: null, pre: null, replacing: [], committing: false, landed: false, sideStarted: null, lineage: null, omittedList: null,
            mark: null, supersedes: [],
        })
    })
})

describe('the members S5 adds to the record (page half; a malformed one is damaged and kept)', () => {
    const base = { snapId: snap('a'), state: 'st-a', manifestOid: 'm-a', lineage: [], tableGen: 1, tableCheck: 'c' }
    const push = { kind: 'push', snapId: snap('b'), packs: [], startedAt: 2 }
    const pull = { kind: 'pull', snapId: snap('t'), packs: [], startedAt: 2, committing: false, landed: false }
    const read = (extra: Record<string, unknown>): BaseRead => baseReadOf({
        status: 'ok', table: new Uint8Array(0), summary: { v: 1, folderId: FOLDER, base: null, pending: null, verifyFailed: [], table: 'none', ...extra },
    })
    const ids = (count: number): string[] => Array.from({ length: count }, () => snap('c'))
    const held = (count: number): Record<string, unknown> => Object.fromEntries(Array.from({ length: count }, (_, i) => [`side.${i}`, { target: 'h', at: null }]))

    test('a record without them reads with the empty values', () => {
        expect(read({ base })).toMatchObject({ kind: 'ok', record: { heldSides: {}, mark: null, base: { supersedes: [] } } })
        expect(read({ pending: push })).toMatchObject({ kind: 'ok', record: { pending: { mark: null, supersedes: [] } } })
    })

    test('the members read back as written, at the bounds Rust holds', () => {
        expect(read({
            mark: 'm-1', base: { ...base, supersedes: ids(256) }, pending: { ...push, mark: 'p-1' },
            heldSides: { 'side.iris': { target: 'h-1', at: 'unreadable' }, ['x'.repeat(1024)]: { target: 'h-2', at: null } },
        })).toMatchObject({
            kind: 'ok',
            record: {
                mark: 'm-1', pending: { mark: 'p-1' },
                heldSides: { 'side.iris': { target: 'h-1', at: 'unreadable' }, ['x'.repeat(1024)]: { target: 'h-2', at: null } },
            },
        })
        expect(read({ pending: { ...pull, supersedes: ids(256) } })).toMatchObject({ kind: 'ok', record: { pending: { supersedes: ids(256) } } })
        expect(read({ heldSides: held(64) }).kind).toBe('ok')
    })

    test.each<readonly [string, Record<string, unknown>]>([
        ['a mark that is no token', { mark: 'a b' }],
        ['an empty mark', { mark: '' }],
        ['a mark over 128 characters', { mark: 'm'.repeat(129) }],
        ['a mark that is no string', { mark: 1 }],
        ['257 superseded ids', { base: { ...base, supersedes: ids(257) } }],
        ['a superseded id that is none', { base: { ...base, supersedes: ['x'] } }],
        ['a pending mark that is no token', { pending: { ...push, mark: 'a b' } }],
        ['a pull pending with a mark', { pending: { ...pull, mark: 'p-1' } }],
        ['a push pending with supersedes', { pending: { ...push, supersedes: [] } }],
        ['257 ids on a pull pending', { pending: { ...pull, supersedes: ids(257) } }],
        ['65 held entries', { heldSides: held(65) }],
        ['a held map that is a list', { heldSides: [] }],
        ['a held id that is empty', { heldSides: { '': { target: 'h', at: null } } }],
        ['a held id over 1024 bytes', { heldSides: { ['x'.repeat(1025)]: { target: 'h', at: null } } }],
        ['a held target that is no token', { heldSides: { a: { target: 'h h', at: null } } }],
        ['a held entry without a target', { heldSides: { a: { at: null } } }],
        ['a held at that is no token', { heldSides: { a: { target: 'h', at: 'o o' } } }],
        ['a held entry with another member', { heldSides: { a: { target: 'h', at: null, extra: 1 } } }],
    ])('%s is damaged', (_name, extra) => {
        expect(read(extra)).toEqual({ kind: 'damaged' })
    })
})

describe('the classifiers of a begin that names `over` and of push_begin (guard; rust.s5 binds them to Rust\'s answers)', () => {
    const record = (pending: Record<string, unknown> | null, extra: Record<string, unknown> = {}): BaseRead => baseReadOf({
        status: 'ok', table: new Uint8Array(0), summary: { v: 1, folderId: FOLDER, base: null, pending, verifyFailed: [], table: 'none', ...extra },
    })
    const pull = { kind: 'pull', snapId: snap('t'), packs: [], startedAt: 1, committing: true, landed: false }
    const push = { kind: 'push', snapId: snap('s'), packs: [], startedAt: 1, choice: { kind: 'keep' } }
    const view = { newer: false, rootIds: new Set([snap('s')]), roots: [] }
    const over = { kind: 'pull', snapId: snap('t'), phase: 'committing' } as const
    const choice = { kind: 'keep' }

    test('over names the pending by kind, snapId and phase, and a newer view comes before a damaged record', () => {
        expect(pullBeginRefusal(record(pull), view, over)).toBeNull()
        expect(pullBeginRefusal(record(pull), view, { ...over, phase: 'landed' })).toBe('order')
        expect(pullBeginRefusal(record(pull), view, { ...over, snapId: snap('u') })).toBe('order')
        expect(pullBeginRefusal(record(null), view, over)).toBe('order')
        expect(pullBeginRefusal(record(push), view, over)).toBe('order')
        expect(pullBeginRefusal({ kind: 'damaged' }, view, over)).toBe('base-damaged')
        expect(pullBeginRefusal({ kind: 'damaged' }, view, 'damaged')).toBeNull()
        expect(pullBeginRefusal({ kind: 'missing' }, view, 'damaged')).toBe('order')
        expect(pullBeginRefusal(record(null), view, 'damaged')).toBe('order')
        expect(pullBeginRefusal({ kind: 'damaged' }, { ...view, newer: true }, 'damaged')).toBe('newer')
    })

    test('a push over is refused for a root in the view that has not failed verification', () => {
        const overPush = { kind: 'push', snapId: snap('s') } as const
        expect(pullBeginRefusal(record(push), view, overPush)).toBe('order')
        expect(pullBeginRefusal(record(push, { verifyFailed: [snap('s')] }), view, overPush)).toBeNull()
        expect(pullBeginRefusal(record(push), { ...view, rootIds: new Set<string>() }, overPush)).toBeNull()
    })

    test('push_begin: an over without a choice is bad-request, the tips and a kept choice decide without one', () => {
        expect(pushBeginRefusal(record(pull), view, { over })).toBe('bad-request')
        expect(pushBeginRefusal(record(pull), view, { over, choice })).toBeNull()
        expect(pushBeginRefusal(record(pull), view, {})).toBe('pull-pending')
        expect(pushBeginRefusal(record(pull), view, { choice })).toBe('pull-pending')
        expect(pushBeginRefusal({ kind: 'damaged' }, view, {})).toBe('base-damaged')
        const root = { snapId: snap('a'), links: { lineage: [], supersedes: [] } }
        const based = { base: { snapId: snap('a'), state: 'st-a', manifestOid: 'm-a', lineage: [], tableGen: 1, tableCheck: 'c' } }
        expect(pushBeginRefusal(record(null), { ...view, roots: [root] }, {})).toBe('not-fast-forward')
        expect(pushBeginRefusal(record(null, based), { ...view, roots: [root] }, {})).toBeNull()
        expect(pushBeginRefusal(record(null, based), { ...view, roots: [root, { snapId: snap('b'), links: null }] }, {})).toBeNull()
        expect(pushBeginRefusal(record(null, based), view, {})).toBe('not-fast-forward')
        expect(pushBeginRefusal(record(push, based), { ...view, roots: [root] }, {})).toBe('needs-choice')
        expect(pushBeginRefusal(record(push, based), { ...view, roots: [root] }, { choice })).toBeNull()
    })
})
