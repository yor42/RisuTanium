// @vitest-environment happy-dom
/**
 * The grant side of the folder undo journal (#2293, D1-3c): grant writes journaled under their subject (index v2), the
 * barrier order of the one write core, the resolution of a previous launch's pending entries through a grant's handle, the grant
 * undo engine addressed by the handle of the caller's own undo run, availability and the removal of a subject's entries. The
 * real consent, backend and journal over the write fake; a grant is a fake handle. Synthetic data only.
 *
 * Fixture rule: a v2 index is produced by the real `folderGrantWrite`; hand-encoded v2 bytes appear only where a row needs a
 * shape the writer cannot produce.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { resetPageStorageModeForTests, setPageStorageMode } from 'src/ts/storage/pageStorageMode'
import type { ByteStore } from 'src/ts/storage/store/contract'
import { unbindFolder } from '../folderConsent'
import type { GrantSubject } from '../folderGrants'
import {
    clearGrantFolderUndo, executeFolderUndo, executeGrantFolderUndo, findFolderUndoGrant, folderGrantWrite, folderJournalAtBoot, folderRootKey,
    grantReplyUndoAvailable, grantRunChanges, listFolderUndo, listGrantFolderUndo, journaledWrite, precheckFolderUndo, precheckGrantFolderUndo, removeGrantFolderUndo, removeWorkspaceFolderUndo,
    settleFolderJournalForTests, type FolderJournalOp, type FolderUndoPrecheck, type FolderUndoResult,
} from '../folderUndo'
import { FOLDER_UNDO_INDEX_KEY } from '../folderUndoPlan'
import { FOLDER_WRITE_ARGS_HEADER } from '../folderBackend'
import { FolderWriteFake } from './folderWriteFake'
import { RejectWith } from './folderWire'
import { addRoot, createRig, entryOf, journalSnapshot, putIndex, readIndexOf, sha, type Rig } from './folderUndoRig'

const h = vi.hoisted(() => ({ store: null as ByteStore | null }))
const audits = vi.hoisted(() => ({ list: [] as Record<string, unknown>[] }))

vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async () => h.store }))
vi.mock('src/ts/stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: 0 } }))
vi.mock('../../toolAudit', () => ({ appendAudit: (entry: Record<string, unknown>) => { audits.list.push(entry) } }))

const enc = (text: string) => new TextEncoder().encode(text)
const WRITE_HANDLE = 'a'.repeat(32)
const UNDO_HANDLE = 'b'.repeat(32)
const OTHER_UNDO_HANDLE = 'c'.repeat(32)
const GRANT = '1'.repeat(32)
const SUB: GrantSubject = { kind: 'assistant', id: 'a1' }
const ALL = ['discover', 'read', 'create', 'modify', 'move', 'delete'] as const

let rig: Rig
let rootKey: string
let held: boolean
const holds = () => held

beforeEach(async () => {
    audits.list.length = 0
    held = true
    vi.spyOn(console, 'error').mockImplementation(() => { })
    vi.spyOn(console, 'warn').mockImplementation(() => { })
    setPageStorageMode({ kind: 'store2' })
    rig = createRig(h)
    rig.fake.grant(WRITE_HANDLE, { rights: [...ALL] }).grant(UNDO_HANDLE, { rights: [...ALL] }).grant(OTHER_UNDO_HANDLE, { rights: [...ALL] })
    rootKey = await folderRootKey(rig.canon)
})

afterEach(async () => {
    await settleFolderJournalForTests()
    rig.dispose()
    resetPageStorageModeForTests()
    vi.restoreAllMocks()
})

function grantWrite(op: FolderJournalOp, over: { undo?: 'keep' | 'no-copy' | 'off', run?: string, sub?: GrantSubject, handle?: string, signal?: AbortSignal } = {}) {
    return folderGrantWrite({
        handle: over.handle ?? WRITE_HANDLE, rootKey, sub: over.sub ?? SUB, conv: 'hybrid:c1', run: over.run ?? 'r1', op, undo: over.undo ?? 'keep',
        signal: over.signal ?? new AbortController().signal, holds,
    })
}
const replaceOp = (rel: string, from: string, to: string): FolderJournalOp => ({ op: 'replace', rel, bytes: enc(to), preHash: sha(from), preImage: enc(from) })
const createOp = (rel: string, text: string): FolderJournalOp => ({ op: 'create', rel, bytes: enc(text) })
const deleteOp = (rel: string, text: string): FolderJournalOp => ({ op: 'delete', rel, preHash: sha(text), preImage: enc(text) })

async function mustWrite(op: FolderJournalOp, over: Parameters<typeof grantWrite>[1] = {}): Promise<string> {
    const result = await grantWrite(op, over)
    if (!result.ok || result.entryId === null) {
        throw new Error(`setup grant write failed: ${JSON.stringify(result)}`)
    }
    return result.entryId
}

const index = () => readIndexOf(rig.store)
const text = (rel: string) => rig.fake.dump().files[rel]?.text
const writesWith = (handle: string) => rig.sent.filter((call) => call.cmd === 'folder_write' && call.fields.handle === handle)
const grantAt = (handle = UNDO_HANDLE, over: Partial<{ sub: GrantSubject, grant: string }> = {}) => ({ sub: over.sub ?? SUB, grant: over.grant ?? GRANT, handle, holds })
const precheck = (scope: Parameters<typeof precheckGrantFolderUndo>[1], handle = UNDO_HANDLE) => precheckGrantFolderUndo({ ...grantAt(handle), rootKey }, scope)

function done(pre: FolderUndoPrecheck): FolderUndoResult {
    if (pre.kind !== 'done') {
        throw new Error(`expected done, got ${JSON.stringify(pre)}`)
    }
    return pre.result
}

describe('what one run changed across the granted folders (#2679)', () => {
    const CANON_2 = 'C:\\work\\second'
    const HANDLE_2 = 'd'.repeat(32)
    const view = (id: string, label: string, canon: string, over: Record<string, unknown> = {}) => ({
        id: id.repeat(32), subject: SUB, label, canon, rights: [...ALL], duration: 'remembered', state: 'ok', at: 1, name: null, auto: null, always: { changes: false, delete: null }, ...over,
    })
    let views: Array<Record<string, unknown>>
    let key2: string

    beforeEach(async () => {
        const second = new FolderWriteFake(CANON_2)
        second.grant(HANDLE_2, { rights: [...ALL] })
        key2 = await folderRootKey(CANON_2)
        views = [view('1', 'docs', rig.canon), view('2', 'notes', CANON_2)]
        const prior = rig.fw.reply
        rig.fw.reply = (cmd, args, options) => {
            const headers = (options as { headers?: Record<string, string> } | undefined)?.headers
            const fields = cmd === 'folder_write' ? JSON.parse(decodeURIComponent(headers![FOLDER_WRITE_ARGS_HEADER])) as Record<string, unknown> : (args ?? {}) as Record<string, unknown>
            if (cmd === 'folder_grants_list') {
                return { grants: views, store: 'loaded' }
            }
            if (cmd === 'folder_page_reset') {
                return {}
            }
            return fields.handle === HANDLE_2 ? second.reply(cmd, args, options) : prior(cmd, args, options)
        }
        await mustWrite(createOp('a.md', 'one'))
        await mustWrite(createOp('b.md', 'two'))
        const other = await folderGrantWrite({ handle: HANDLE_2, rootKey: key2, sub: SUB, conv: 'c', run: 'r1', op: createOp('c.md', 'three'), undo: 'keep', signal: new AbortController().signal, holds })
        expect(other.ok).toBe(true)
        await mustWrite(createOp('later.md', 'x'), { run: 'r2' })
    })

    test('lists each folder of the run with its count, and nothing of another run or subject', async () => {
        expect(await grantRunChanges(SUB, 'r1')).toEqual([
            { rootKey, alias: 'docs', state: 'available', done: 2, pending: 0 },
            { rootKey: key2, alias: 'notes', state: 'available', done: 1, pending: 0 },
        ])
        expect(await grantRunChanges(SUB, 'r9')).toEqual([])
        expect(await grantRunChanges({ kind: 'assistant', id: 'a2' }, 'r1')).toEqual([])
    })

    test('an undone folder is reversed and the other stays', async () => {
        const pre = await precheck({ kind: 'reply', run: 'r1' })
        if (pre.kind === 'choose') {
            throw new Error('unexpected question')
        }
        expect((await grantRunChanges(SUB, 'r1'))!.map((folder) => folder.state)).toEqual(['reversed', 'available'])
    })

    test.each([['removed', () => { views.shift() }], ['another subject\'s', () => { views[0].subject = { kind: 'assistant', id: 'a2' } }], ['revoked', () => { views[0].state = 'revoked' }]] as const)('a folder whose access is %s is gone', async (_label, change) => {
        change()
        expect((await grantRunChanges(SUB, 'r1'))!.map((folder) => [folder.alias, folder.state])).toEqual([[null, 'gone'], ['notes', 'available']])
    })
})

describe('a grant write is journaled under its subject (A1, A2)', () => {
    test('a keep write leaves one done v2 entry owned by the subject, with a copy of the old file', async () => {
        rig.fake.file('a.md', 'v0')
        const id = await mustWrite(replaceOp('a.md', 'v0', 'v1'))

        const { v, entries } = index()
        expect(v).toBe(2)
        expect(entries).toHaveLength(1)
        expect(entries[0]).toMatchObject({
            id, state: 'done', ws: null, owner: { kind: 'grant', sub: SUB }, rootKey, op: 'replace', rel: 'a.md', run: 'r1', conv: 'hybrid:c1', preHash: sha('v0'),
        })
        expect(new TextDecoder().decode(rig.store.files.get(entries[0].preKey as string))).toBe('v0')
        expect(text('a.md')).toBe('v1')
        expect(writesWith(WRITE_HANDLE)).toHaveLength(1)
    })

    test('a no-copy write leaves an entry with no copy; an off write leaves no entry and no index', async () => {
        rig.fake.file('a.md', 'v0').file('b.md', 'b0')
        await mustWrite(replaceOp('a.md', 'v0', 'v1'), { undo: 'no-copy' })
        expect(index().entries.map((entry) => [entry.rel, entry.preKey])).toEqual([['a.md', null]])

        rig.store.files.delete(FOLDER_UNDO_INDEX_KEY)
        const off = await grantWrite(replaceOp('b.md', 'b0', 'b1'), { undo: 'off' })
        expect(off).toEqual({ ok: true, entryId: null, settled: true })
        expect(rig.store.files.has(FOLDER_UNDO_INDEX_KEY)).toBe(false)
    })

    test('a workspace-only journal stays v1 through append, remove, settle and the workspace removal (MC-13510)', async () => {
        await rig.bind()
        rig.fake.file('a.md', 'v0')
        const base = { ws: 'ws1', conv: 'c1', run: 'r1', canon: rig.canon, undo: 'keep' as const, signal: new AbortController().signal }
        const written = await journaledWrite({ ...base, op: replaceOp('a.md', 'v0', 'v1') })
        const stored = () => JSON.parse(new TextDecoder().decode(rig.store.files.get(FOLDER_UNDO_INDEX_KEY) as Uint8Array)) as { v: number, entries: unknown[] }
        expect(written.ok).toBe(true)
        expect(stored().v).toBe(1)

        rig.failNext('folder_write', 'changed')
        const refused = await journaledWrite({ ...base, op: replaceOp('a.md', 'v1', 'v2') })
        expect(refused).toMatchObject({ ok: false, kind: 'code' })
        expect(stored().v).toBe(1)

        await removeWorkspaceFolderUndo('ws1')
        expect(stored()).toEqual({ v: 1, entries: [] })
    })

    test('a hand-encoded v2 file with a grant entry is read, kept by a workspace write and by the workspace removal, and stays v2', async () => {
        await rig.bind()
        rig.fake.file('w.md', 'w0')
        const grant = {
            id: `${(1_700_000_000_000).toString(36)}-${'a'.repeat(16)}`, at: 1_700_000_000_000, state: 'done', run: 'r1', conv: null, ws: null,
            owner: { kind: 'grant', sub: SUB }, rootKey: 'rk', op: 'create', rel: 'g.md', preKey: null, preHash: 'absent', postHash: 'b'.repeat(64),
            mode: null, tmp: null, size: 0,
        }
        rig.store.files.set(FOLDER_UNDO_INDEX_KEY, enc(JSON.stringify({ v: 2, entries: [grant] })))

        const written = await journaledWrite({
            ws: 'ws1', conv: 'c1', run: 'r2', canon: rig.canon, undo: 'keep', signal: new AbortController().signal, op: replaceOp('w.md', 'w0', 'w1'),
        })
        expect(written).toMatchObject({ ok: true })
        expect(index().v).toBe(2)
        expect(index().entries.map((entry) => entry.id)).toContain(grant.id)
        expect(index().entries).toHaveLength(2)

        await removeWorkspaceFolderUndo('ws1')
        expect(index()).toMatchObject({ v: 2, entries: [{ id: grant.id, ws: null, owner: { kind: 'grant', sub: SUB } }] })
    })

    test('every writer keeps a grant entry and the v2 version: append, remove, settle, caps, workspace removal and the boot trim', async () => {
        await rig.bind()
        rig.fake.file('a.md', 'v0').file('w.md', 'w0')
        await mustWrite(replaceOp('a.md', 'v0', 'v1'))
        const grantEntry = index().entries[0]
        const base = { ws: 'ws1', conv: 'c1', run: 'r2', canon: rig.canon, undo: 'keep' as const, signal: new AbortController().signal }
        const keptGrant = () => index().entries.filter((entry) => entry.owner !== undefined)
        const expectKept = () => {
            expect(index().v).toBe(2)
            expect(keptGrant()).toEqual([grantEntry])
            expect(rig.store.files.has(grantEntry.preKey as string)).toBe(true)
        }

        // append + settle
        await journaledWrite({ ...base, op: replaceOp('w.md', 'w0', 'w1') })
        expect(index().entries).toHaveLength(2)
        expectKept()
        // remove (a refused write removes its own entry)
        rig.failNext('folder_write', 'changed')
        await journaledWrite({ ...base, op: replaceOp('w.md', 'w1', 'w2') })
        expect(index().entries).toHaveLength(2)
        expectKept()
        // caps: 60 older workspace entries are evicted, the grant entry stays
        const older = Array.from({ length: 60 }, (_, at) => entryOf({ op: 'create', rel: `old${at}.md`, at: 1_000 + at, id: `${(1_000 + at).toString(36)}-${'0'.repeat(15)}${at % 10}` }))
        putIndex(rig.store, [...older, ...index().entries])
        await journaledWrite({ ...base, op: replaceOp('w.md', 'w1', 'w3') })
        await settleFolderJournalForTests()
        expect(index().entries.length).toBeLessThanOrEqual(50)
        expectKept()
        // boot trim: an entry older than 30 days goes, the grant entry stays
        const ancient = entryOf({ op: 'create', rel: 'ancient.md', at: 1_000, id: `${(1_000).toString(36)}-${'f'.repeat(16)}` })
        putIndex(rig.store, [ancient, ...index().entries])
        await folderJournalAtBoot({ desktop: () => true })
        expect(index().entries.some((entry) => entry.id === ancient.id)).toBe(false)
        expectKept()
        // workspace removal
        await removeWorkspaceFolderUndo('ws1')
        expect(index().entries).toEqual([grantEntry])
        expect(index().v).toBe(2)
    })
})

describe('the write core order (A3, A4)', () => {
    test('a barrier that stops holding while the entry is appended stops the native write and leaves no entry or copy', async () => {
        rig.fake.file('a.md', 'v0')
        rig.store.hold(FOLDER_UNDO_INDEX_KEY)
        const pending = grantWrite(replaceOp('a.md', 'v0', 'v1'))
        await new Promise((resolve) => setTimeout(resolve, 25))
        held = false
        rig.store.release(FOLDER_UNDO_INDEX_KEY)

        expect(await pending).toEqual({ ok: false, kind: 'code', code: 'grant-expired' })
        await settleFolderJournalForTests()
        expect(rig.sent.filter((call) => call.cmd === 'folder_write')).toHaveLength(0)
        expect(text('a.md')).toBe('v0')
        expect(index().entries).toEqual([])
        expect([...rig.store.files.keys()].filter((key) => key.startsWith('consent/folder-undo/p-'))).toEqual([])
    })

    test('an abort signal after the append stops the write and removes the entry', async () => {
        rig.fake.file('a.md', 'v0')
        const controller = new AbortController()
        rig.store.hold(FOLDER_UNDO_INDEX_KEY)
        const pending = grantWrite(replaceOp('a.md', 'v0', 'v1'), { signal: controller.signal })
        await new Promise((resolve) => setTimeout(resolve, 25))
        controller.abort()
        rig.store.release(FOLDER_UNDO_INDEX_KEY)

        expect(await pending).toEqual({ ok: false, kind: 'stopped' })
        await settleFolderJournalForTests()
        expect(index().entries).toEqual([])
        expect(rig.sent.filter((call) => call.cmd === 'folder_write')).toHaveLength(0)
    })

    test('a barrier that does not hold on entry answers grant-expired with no native call', async () => {
        held = false
        expect(await grantWrite(createOp('n.md', 'n'))).toEqual({ ok: false, kind: 'code', code: 'grant-expired' })
        expect(rig.sent).toEqual([])
    })

    test('a grant write resolves a previous launch\'s pending entry at its root through its own handle, with no workspace binding', async () => {
        await rig.bind()
        rig.fake.file('a.md', 'v0')
        rig.lostAfterStage('folder_write')
        const lost = await journaledWrite({
            ws: 'ws1', conv: 'c1', run: 'r9', canon: rig.canon, undo: 'keep', signal: new AbortController().signal, op: replaceOp('a.md', 'v0', 'v1'),
        })
        expect(lost).toMatchObject({ ok: false, kind: 'unknown' })
        const pendingId = (lost as { entryId: string }).entryId
        expect(index().entries.find((entry) => entry.id === pendingId)?.state).toBe('pending')
        expect(Object.keys(rig.fake.dump().files).some((name) => name.endsWith('.tmp'))).toBe(true)

        rig.newLaunch()
        await unbindFolder('ws1')
        rig.sent.length = 0
        expect(await grantWrite(createOp('n.md', 'n'))).toMatchObject({ ok: true })

        expect(index().entries.some((entry) => entry.id === pendingId)).toBe(false)
        expect(Object.keys(rig.fake.dump().files).some((name) => name.endsWith('.tmp'))).toBe(false)
        const resolution = rig.sent.filter((call) => call.cmd === 'folder_check_root' || call.cmd === 'folder_remove_temp')
        expect(resolution.length).toBeGreaterThan(0)
        for (const call of rig.sent) {
            expect(call.fields.handle, call.cmd).toBe(WRITE_HANDLE)
            expect('root' in call.fields, call.cmd).toBe(false)
        }
        expect(index().v).toBe(2)
    })

    test('a handle that lost its grant leaves the previous launch\'s pending entry pending (compat guard: also true before the change)', async () => {
        await rig.bind()
        rig.fake.file('a.md', 'v0')
        rig.lostAfterStage('folder_write')
        const lost = await journaledWrite({
            ws: 'ws1', conv: 'c1', run: 'r9', canon: rig.canon, undo: 'keep', signal: new AbortController().signal, op: replaceOp('a.md', 'v0', 'v1'),
        })
        const pendingId = (lost as { entryId: string }).entryId
        rig.newLaunch()
        await unbindFolder('ws1')
        rig.fake.expire(WRITE_HANDLE)

        expect(await grantWrite(createOp('n.md', 'n'))).toMatchObject({ ok: false, kind: 'code', code: 'grant-expired' })
        expect(index().entries.find((entry) => entry.id === pendingId)?.state).toBe('pending')
    })

    test('a handle without the read right leaves the pending entry pending: the grant abort codes stop the resolution', async () => {
        await rig.bind()
        rig.fake.file('a.md', 'v0')
        const NO_READ = 'd'.repeat(32)
        rig.fake.grant(NO_READ, { rights: ['create'] })
        rig.lostAfterStage('folder_write')
        const lost = await journaledWrite({
            ws: 'ws1', conv: 'c1', run: 'r9', canon: rig.canon, undo: 'keep', signal: new AbortController().signal, op: replaceOp('a.md', 'v0', 'v1'),
        })
        const pendingId = (lost as { entryId: string }).entryId
        rig.newLaunch()
        await unbindFolder('ws1')

        await grantWrite(createOp('n.md', 'n'), { handle: NO_READ, undo: 'off' })
        expect(index().entries.find((entry) => entry.id === pendingId)?.state).toBe('pending')
    })
})

describe('availability (A6)', () => {
    function listGrants(grants: unknown): void {
        const prior = rig.fw.reply
        rig.fw.reply = (cmd, args, options) => cmd === 'folder_grants_list' ? (grants instanceof RejectWith ? grants : { grants, store: 'loaded' }) : prior(cmd, args, options)
    }
    const view = (over: Record<string, unknown> = {}) => ({
        id: GRANT, subject: SUB, label: 'l', canon: rig.canon, rights: ['read'], duration: 'session', state: 'ok', at: 1, name: null, auto: null, always: { changes: false, delete: null }, ...over,
    })

    test.each([
        ['a session grant', { duration: 'session' }],
        ['a remembered grant', { duration: 'remembered' }],
        ['a once grant (engine level: the UI cannot reach it while the grant\'s own run is open)', { duration: 'once' }],
        ['a grant whose state is unchecked', { state: 'unchecked' }],
    ])('%s of the subject at the folder is found', async (_name, over) => {
        listGrants([view(over)])
        expect(await findFolderUndoGrant(SUB, rootKey)).toBe(GRANT)
    })

    test.each([
        ['a grant in another state', { state: 'root-missing' }],
        ['another subject', { subject: { kind: 'assistant', id: 'a2' } }],
        ['the same id of another subject kind', { subject: { kind: 'utility-task', id: 'a1' } }],
        ['another folder', { canon: 'C:\\work\\other' }],
    ])('%s is not found', async (_name, over) => {
        listGrants([view(over)])
        expect(await findFolderUndoGrant(SUB, rootKey)).toBeNull()
    })

    test('no grant, and a failed list, are not found', async () => {
        listGrants([])
        expect(await findFolderUndoGrant(SUB, rootKey)).toBeNull()
        listGrants(new RejectWith('io'))
        expect(await findFolderUndoGrant(SUB, rootKey)).toBeNull()
    })
})

describe('the read-only grant listing twins (G)', () => {
    const OTHER_SUB: GrantSubject = { kind: 'assistant', id: 'a2' }
    const GRANT_B = '2'.repeat(32)
    const GRANT_R2 = '3'.repeat(32)
    const OTHER_CANON = 'C:\\work\\other'
    let otherKey: string

    function listGrants(grants: unknown): void {
        const prior = rig.fw.reply
        rig.fw.reply = (cmd, args, options) => cmd === 'folder_grants_list' ? (grants instanceof RejectWith ? grants : { grants, store: 'loaded' }) : prior(cmd, args, options)
    }
    const view = (over: Record<string, unknown> = {}) => ({
        id: GRANT, subject: SUB, label: 'l', canon: rig.canon, rights: ['read'], duration: 'session', state: 'ok', at: 1, name: null, auto: null, always: { changes: false, delete: null }, ...over,
    })
    const liveGrants = () => [view(), view({ id: GRANT_B, subject: OTHER_SUB }), view({ id: GRANT_R2, canon: OTHER_CANON })]

    /** The real writer: A at R (run r1), B at R (run r1), A at R2 (run r2), and a workspace write at R (run r1). */
    async function seed(): Promise<{ a1: string, b1: string, a2: string, w1: string }> {
        otherKey = await folderRootKey(OTHER_CANON)
        rig.fake.file('a.md', 'v0').file('b.md', 'b0').file('c.md', 'c0').file('w.md', 'w0')
        const a1 = await mustWrite(replaceOp('a.md', 'v0', 'v1'))
        const b1 = await mustWrite(replaceOp('b.md', 'b0', 'b1'), { sub: OTHER_SUB })
        const a2 = await folderGrantWrite({
            handle: WRITE_HANDLE, rootKey: otherKey, sub: SUB, conv: 'hybrid:c1', run: 'r2', op: replaceOp('c.md', 'c0', 'c1'), undo: 'keep',
            signal: new AbortController().signal, holds,
        })
        await rig.bind()
        const w1 = await journaledWrite({ ws: 'ws1', conv: 'c1', run: 'r1', canon: rig.canon, undo: 'keep', signal: new AbortController().signal, op: replaceOp('w.md', 'w0', 'w1') })
        if (!a2.ok || a2.entryId === null || !w1.ok || w1.entryId === null) {
            throw new Error('setup write failed')
        }
        return { a1, b1, a2: a2.entryId, w1: w1.entryId }
    }

    test('(NR) grant_undo_lists_by_sub_rootkey: only the subject\'s done entries at that folder, none of another subject, folder or workspace', async () => {
        const ids = await seed()
        listGrants(liveGrants())

        const forA = await listGrantFolderUndo(SUB, rootKey)
        expect(forA.status).toBe('ok')
        expect(forA.items.map((item) => item.id)).toEqual([ids.a1])
        expect(forA.items[0].undoable).toBe('yes')
        expect(forA.hiddenOtherFolder).toBe(0)
        expect((await listGrantFolderUndo(OTHER_SUB, rootKey)).items.map((item) => item.id)).toEqual([ids.b1])
        expect((await listGrantFolderUndo(SUB, otherKey)).items.map((item) => item.id)).toEqual([ids.a2])
    })

    test('(NR) grant_reply_available_by_sub_rootkey_run: the subject, folder and run must all match', async () => {
        await seed()
        listGrants(liveGrants())

        expect(await grantReplyUndoAvailable(SUB, rootKey, 'r1')).toBe(true)
        expect(await grantReplyUndoAvailable(SUB, rootKey, 'r2')).toBe(false)
        expect(await grantReplyUndoAvailable(SUB, otherKey, 'r2')).toBe(true)
        expect(await grantReplyUndoAvailable(SUB, otherKey, 'r1')).toBe(false)
        expect(await grantReplyUndoAvailable(OTHER_SUB, rootKey, 'r1')).toBe(true)
        expect(await grantReplyUndoAvailable({ kind: 'assistant', id: 'a3' }, rootKey, 'r1')).toBe(false)
    })

    test('(NR) grant_reply_unavailable_without_copies: a matching reply whose only step lost its copy has nothing to undo', async () => {
        const ids = await seed()
        listGrants(liveGrants())

        const preKey = index().entries.find((entry) => entry.id === ids.a1)?.preKey
        expect(typeof preKey).toBe('string')
        rig.store.files.delete(preKey as string)

        expect(await grantReplyUndoAvailable(SUB, rootKey, 'r1')).toBe(false)
    })

    test('(NR) grant_undo_unavailable_after_revoke: without a live grant of the subject at the folder both twins answer empty and the journal is not touched', async () => {
        await seed()
        listGrants(liveGrants())
        expect((await listGrantFolderUndo(SUB, rootKey)).items).toHaveLength(1)
        expect(await grantReplyUndoAvailable(SUB, rootKey, 'r1')).toBe(true)
        const before = journalSnapshot(rig.store)

        for (const gone of [[], [view({ state: 'root-missing' })], [view({ subject: OTHER_SUB })], new RejectWith('io')]) {
            listGrants(gone)
            expect(await listGrantFolderUndo(SUB, rootKey)).toEqual({ status: 'ok', items: [], hiddenOtherFolder: 0 })
            expect(await grantReplyUndoAvailable(SUB, rootKey, 'r1')).toBe(false)
        }
        expect(journalSnapshot(rig.store)).toEqual(before)
    })

    test('(RR) the grant list shows every kept change, more than the entries limit', async () => {
        await seed()
        listGrants(liveGrants())
        const one = index().entries[0]
        putIndex(rig.store, Array.from({ length: 60 }, (_, n) => ({ ...one, id: `g-${n}`, op: 'create' as const, rel: `g${n}.md`, preKey: null })))

        expect((await listGrantFolderUndo(SUB, rootKey)).items).toHaveLength(60)
    })

    test('an unreadable index answers disabled', async () => {
        listGrants(liveGrants())
        rig.store.files.set(FOLDER_UNDO_INDEX_KEY, enc('not json'))

        expect((await listGrantFolderUndo(SUB, rootKey)).status).toBe('disabled')
        expect(await grantReplyUndoAvailable(SUB, rootKey, 'r1')).toBe(false)
    })

    test('(guard) the workspace listing never lists a grant entry and counts none as hidden', async () => {
        await seed()

        const listing = await listFolderUndo('ws1', rig.canon)

        expect(listing.items.map((item) => item.rel)).toEqual(['w.md'])
        expect(listing.hiddenOtherFolder).toBe(0)
    })

    test('(guard) workspace_precheck_of_grant_entry_is_empty_scope: a workspace undo cannot reach a grant entry', async () => {
        const ids = await seed()

        const answer = await precheckFolderUndo('ws1', rig.canon, { kind: 'step', id: ids.a1 })

        expect(answer).toEqual({ kind: 'refused', reason: 'empty-scope' })
        expect(text('a.md')).toBe('v1')
    })
})

describe('the grant undo engine (A5)', () => {
    test('a step restores through the undo handle only; the undo entry and the audit carry the subject and no workspace', async () => {
        rig.fake.file('a.md', 'v0')
        const id = await mustWrite(replaceOp('a.md', 'v0', 'v1'))
        rig.sent.length = 0

        const result = done(await precheck({ kind: 'step', id }))

        expect(result).toEqual({ restored: 1, total: 1, stop: null, skipped: [], noCopy: [] })
        expect(text('a.md')).toBe('v0')
        expect(writesWith(UNDO_HANDLE)).toHaveLength(1)
        for (const call of rig.sent) {
            expect(call.fields.handle, call.cmd).toBe(UNDO_HANDLE)
            expect('root' in call.fields, call.cmd).toBe(false)
        }
        const undo = index().entries.find((entry) => entry.undoOf !== undefined)
        expect(undo).toMatchObject({ state: 'done', ws: null, owner: { kind: 'grant', sub: SUB }, undoOf: [id], rootKey })
        expect(index().v).toBe(2)
        expect(audits.list).toHaveLength(1)
        expect(audits.list[0]).toMatchObject({ dec: 'undone', folderGrant: { subject: SUB, grant: GRANT } })
        expect('ws' in audits.list[0]).toBe(false)
    })

    test('a reply restores every step of the run in the subject\'s folder, newest first', async () => {
        rig.fake.file('a.md', 'v0').file('b.md', 'b0')
        await mustWrite(replaceOp('a.md', 'v0', 'v1'))
        await mustWrite(replaceOp('b.md', 'b0', 'b1'))
        await mustWrite(createOp('c.md', 'c'))

        const result = done(await precheck({ kind: 'reply', run: 'r1' }))

        expect(result).toMatchObject({ restored: 3, total: 3, stop: null })
        expect([text('a.md'), text('b.md'), text('c.md')]).toEqual(['v0', 'b0', undefined])
    })

    test('a grant precheck ignores a workspace entry at the same folder and another subject\'s entry', async () => {
        await rig.bind()
        rig.fake.file('a.md', 'v0').file('w.md', 'w0').file('o.md', 'o0')
        const ws = await journaledWrite({
            ws: 'ws1', conv: 'c1', run: 'r1', canon: rig.canon, undo: 'keep', signal: new AbortController().signal, op: replaceOp('w.md', 'w0', 'w1'),
        })
        const other = await mustWrite(replaceOp('o.md', 'o0', 'o1'), { sub: { kind: 'assistant', id: 'a2' } })
        const mine = await mustWrite(replaceOp('a.md', 'v0', 'v1'))

        expect(await precheck({ kind: 'step', id: (ws as { entryId: string }).entryId })).toEqual({ kind: 'refused', reason: 'empty-scope' })
        expect(await precheck({ kind: 'step', id: other })).toEqual({ kind: 'refused', reason: 'empty-scope' })
        expect(done(await precheck({ kind: 'reply', run: 'r1' }))).toMatchObject({ restored: 1, total: 1 })
        expect([text('a.md'), text('w.md'), text('o.md')]).toEqual(['v0', 'w1', 'o1'])
        expect(mine).toBeTruthy()
        // and a workspace precheck never selects the grant entries
        expect(await precheckFolderUndo('ws1', rig.canon, { kind: 'step', id: mine })).toEqual({ kind: 'refused', reason: 'empty-scope' })
    })

    test('a lost grant or handle refuses the pre-check as not-consented with no write', async () => {
        rig.fake.file('a.md', 'v0')
        const id = await mustWrite(replaceOp('a.md', 'v0', 'v1'))
        rig.sent.length = 0
        held = false
        expect(await precheck({ kind: 'step', id })).toEqual({ kind: 'refused', reason: 'not-consented' })
        held = true
        rig.fake.expire(UNDO_HANDLE)
        expect(await precheck({ kind: 'step', id })).toEqual({ kind: 'refused', reason: 'not-consented' })
        expect(rig.sent.filter((call) => call.cmd === 'folder_write')).toEqual([])
    })

    async function conflicted(): Promise<{ id: string, ticket: FolderUndoPrecheck & { kind: 'choose' } }> {
        rig.fake.file('a.md', 'v0')
        const id = await mustWrite(replaceOp('a.md', 'v0', 'v1'))
        rig.fake.file('a.md', 'edited by the user')
        const pre = await precheck({ kind: 'step', id })
        if (pre.kind !== 'choose') {
            throw new Error(`expected choose, got ${JSON.stringify(pre)}`)
        }
        return { id, ticket: pre }
    }

    test('a conflict gives a ticket with no handle; its execution runs through the handle of the execution\'s own undo run', async () => {
        const { ticket } = await conflicted()
        expect(Object.keys(ticket.ticket)).toEqual(['token'])
        expect(JSON.stringify(ticket)).not.toContain(UNDO_HANDLE)
        rig.sent.length = 0

        const result = await executeGrantFolderUndo(ticket.ticket, 'restore-anyway', grantAt(OTHER_UNDO_HANDLE))

        expect(result).toMatchObject({ restored: 1, stop: null })
        expect(text('a.md')).toBe('v0')
        expect(writesWith(OTHER_UNDO_HANDLE)).toHaveLength(1)
        expect(writesWith(UNDO_HANDLE)).toHaveLength(0)
        expect(index().entries.find((entry) => entry.undoOf !== undefined)).toMatchObject({ ws: null, owner: { kind: 'grant', sub: SUB } })
    })

    test('(RR) T48 a grant reply leaves a file with a missing first copy alone and restores the other file (MC-16636)', async () => {
        rig.fake.file('a.md', 'v0').file('b.md', 'w0')
        const first = await mustWrite(replaceOp('a.md', 'v0', 'v1'))
        await mustWrite(replaceOp('a.md', 'v1', 'v2'))
        await mustWrite(replaceOp('b.md', 'w0', 'w1'))
        rig.store.files.delete(index().entries.find((entry) => entry.id === first)!.preKey as string)
        rig.fake.file('b.md', 'edited by the user')
        const pre = await precheck({ kind: 'reply', run: 'r1' })
        if (pre.kind !== 'choose') {
            throw new Error(`expected choose, got ${JSON.stringify(pre)}`)
        }
        expect(await executeGrantFolderUndo(pre.ticket, 'restore-anyway', grantAt(OTHER_UNDO_HANDLE))).toMatchObject({ restored: 1, total: 1, stop: null, skipped: [{ rel: 'a.md', reason: 'unrestorable' }] })
        expect([text('a.md'), text('b.md')]).toEqual(['v2', 'w0'])
        expect(pre).toMatchObject({ conflicts: [{ rel: 'b.md', reason: 'conflict' }, { rel: 'a.md', reason: 'unrestorable' }], offer: 'restore-or-skip' })
    })

    test('another grant id or subject is refused as not-consented with no native call, and the ticket stays usable', async () => {
        const { ticket } = await conflicted()
        rig.sent.length = 0

        expect(await executeGrantFolderUndo(ticket.ticket, 'restore-anyway', grantAt(UNDO_HANDLE, { grant: '2'.repeat(32) }))).toEqual({ refused: 'not-consented' })
        expect(await executeGrantFolderUndo(ticket.ticket, 'restore-anyway', grantAt(UNDO_HANDLE, { sub: { kind: 'assistant', id: 'a2' } }))).toEqual({ refused: 'not-consented' })
        expect(rig.sent).toEqual([])
        expect(await executeGrantFolderUndo(ticket.ticket, 'restore-anyway', grantAt())).toMatchObject({ restored: 1 })
    })

    test('the workspace executor refuses a grant ticket as not-consented, drops it, and sends nothing', async () => {
        const { ticket } = await conflicted()
        rig.sent.length = 0

        expect(await executeFolderUndo(ticket.ticket, 'restore-anyway')).toEqual({ refused: 'not-consented' })
        expect(rig.sent).toEqual([])
        expect(await executeGrantFolderUndo(ticket.ticket, 'restore-anyway', grantAt())).toEqual({ refused: 'expired' })
    })

    test('a barrier that stops holding while an undo action\'s entry is appended stops its native call and removes the entry', async () => {
        rig.fake.file('a.md', 'v0')
        const id = await mustWrite(replaceOp('a.md', 'v0', 'v1'))
        rig.sent.length = 0
        const before = index().entries.length
        rig.store.hold(FOLDER_UNDO_INDEX_KEY)
        const pending = precheck({ kind: 'step', id })
        await new Promise((resolve) => setTimeout(resolve, 25))
        held = false
        rig.store.release(FOLDER_UNDO_INDEX_KEY)

        const result = done(await pending)
        await settleFolderJournalForTests()
        expect(result.stop).toEqual({ kind: 'failed', rel: 'a.md', reason: 'blocked' })
        expect(rig.sent.filter((call) => call.cmd === 'folder_write')).toEqual([])
        expect(text('a.md')).toBe('v1')
        expect(index().entries).toHaveLength(before)
    })

    test('a barrier that stops holding after the last action writes no mark', async () => {
        rig.fake.file('a.md', 'v0')
        await mustWrite(replaceOp('a.md', 'v0', 'v1'))
        await mustWrite(createOp('b.md', 'b'))
        // b.md was removed by a later run: undoing run r1 finds it already absent, which becomes a mark.
        await mustWrite(deleteOp('b.md', 'b'), { run: 'r2' })
        const prior = rig.fw.reply
        rig.fw.reply = (cmd, args, options) => {
            const answer = prior(cmd, args, options)
            if (cmd === 'folder_write') {
                held = false
            }
            return answer
        }
        const pre = await precheck({ kind: 'reply', run: 'r1' })
        const result = pre.kind === 'done' ? pre.result : pre.kind === 'choose' ? await executeGrantFolderUndo(pre.ticket, 'restore-anyway', grantAt()) : null
        await settleFolderJournalForTests()

        expect(result).toMatchObject({ stop: null })
        expect(text('a.md')).toBe('v0')
        expect(index().entries.filter((entry) => entry.op === 'mark')).toEqual([])
    })

    test('the marks of a grant undo are written, owned by the subject, while its barrier holds', async () => {
        await mustWrite(createOp('b.md', 'b'))
        await mustWrite(deleteOp('b.md', 'b'), { run: 'r2' })
        const pre = await precheck({ kind: 'reply', run: 'r1' })
        const result = pre.kind === 'choose' ? await executeGrantFolderUndo(pre.ticket, 'restore-anyway', grantAt()) : pre.kind === 'done' ? pre.result : null

        expect(result, JSON.stringify([pre, result])).not.toBeNull()
        const marks = index().entries.filter((entry) => entry.op === 'mark')
        expect(marks.length).toBeGreaterThan(0)
        for (const mark of marks) {
            expect(mark).toMatchObject({ ws: null, owner: { kind: 'grant', sub: SUB } })
        }
        expect(index().v).toBe(2)
    })
})

describe('removing a subject\'s entries (A8) and the grant-history clear', () => {
    async function seedMixed(): Promise<{ workspaceId: string, otherSub: string, utility: string, mine: string }> {
        await rig.bind()
        rig.fake.file('a.md', 'v0').file('o.md', 'o0').file('u.md', 'u0').file('w.md', 'w0')
        const mine = await mustWrite(replaceOp('a.md', 'v0', 'v1'))
        const otherSub = await mustWrite(replaceOp('o.md', 'o0', 'o1'), { sub: { kind: 'assistant', id: 'a2' } })
        const utility = await mustWrite(replaceOp('u.md', 'u0', 'u1'), { sub: { kind: 'utility-task', id: 'a1' } })
        const workspace = await journaledWrite({
            ws: 'ws1', conv: 'c1', run: 'r1', canon: rig.canon, undo: 'keep', signal: new AbortController().signal, op: replaceOp('w.md', 'w0', 'w1'),
        })
        return { workspaceId: (workspace as { entryId: string }).entryId, otherSub, utility, mine }
    }
    const ids = () => index().entries.map((entry) => entry.id).sort()

    test('removeGrantFolderUndo drops the subject\'s entries and copies and keeps every other subject\'s and the workspace\'s', async () => {
        const seeded = await seedMixed()
        const mineKey = index().entries.find((entry) => entry.id === seeded.mine)?.preKey as string

        await removeGrantFolderUndo(SUB)

        expect(ids()).toEqual([seeded.workspaceId, seeded.otherSub, seeded.utility].sort())
        expect(rig.store.files.has(mineKey)).toBe(false)
        expect(index().v).toBe(2)
    })

    test('removeGrantFolderUndo never rejects over an unreadable or newer index and leaves its bytes', async () => {
        for (const bytes of ['not json', '{"v":9,"entries":[]}']) {
            rig.store.files.set(FOLDER_UNDO_INDEX_KEY, enc(bytes))
            const before = journalSnapshot(rig.store)
            await expect(removeGrantFolderUndo(SUB)).resolves.toBeUndefined()
            expect(journalSnapshot(rig.store)).toEqual(before)
        }
    })

    test('removeGrantFolderUndo never rejects when the store fails to write', async () => {
        rig.fake.file('a.md', 'v0')
        await mustWrite(replaceOp('a.md', 'v0', 'v1'))
        vi.spyOn(rig.store, 'write').mockRejectedValue(new Error('disk full'))

        await expect(removeGrantFolderUndo(SUB)).resolves.toBeUndefined()
        expect(await clearGrantFolderUndo()).toEqual({ ok: false, detail: 'disk full' })
    })

    test('the drop and the clear take an entry whose native write is still under way, and the write then leaves none behind', async () => {
        rig.fake.file('a.md', 'v0').file('b.md', 'b0')
        for (const [name, run] of [['drop', () => removeGrantFolderUndo(SUB)], ['clear', () => clearGrantFolderUndo()]] as const) {
            rig.store.files.delete(FOLDER_UNDO_INDEX_KEY)
            const from = name === 'drop' ? 'v0' : 'b0'
            const rel = name === 'drop' ? 'a.md' : 'b.md'
            const gate = rig.holdWire('folder_write')
            const pending = grantWrite(replaceOp(rel, from, `${from}-new`))
            await vi.waitFor(() => expect(index().entries.map((entry) => entry.state)).toEqual(['pending']), { timeout: 2000 })
            const blobKey = index().entries[0].preKey as string

            await run()
            expect(index().entries, name).toEqual([])
            expect(rig.store.files.has(blobKey), name).toBe(false)

            gate.release()
            expect(await pending, name).toMatchObject({ ok: true })
            await settleFolderJournalForTests()
            expect(index().entries, name).toEqual([])
        }
    })

    test('clearGrantFolderUndo removes every grant entry with its copy, keeps the workspace entry, and returns the file to v1', async () => {
        const seeded = await seedMixed()
        const keys = index().entries.filter((entry) => entry.owner !== undefined).map((entry) => entry.preKey as string)
        expect(index().v).toBe(2)

        expect(await clearGrantFolderUndo()).toEqual({ ok: true, removed: true })

        expect(ids()).toEqual([seeded.workspaceId])
        expect(index().v).toBe(1)
        for (const key of keys) {
            expect(rig.store.files.has(key)).toBe(false)
        }
        expect(rig.store.files.has(index().entries[0].preKey as string)).toBe(true)
    })

    test('clearGrantFolderUndo with no grant entry writes nothing', async () => {
        await rig.bind()
        rig.fake.file('w.md', 'w0')
        await journaledWrite({
            ws: 'ws1', conv: 'c1', run: 'r1', canon: rig.canon, undo: 'keep', signal: new AbortController().signal, op: replaceOp('w.md', 'w0', 'w1'),
        })
        await settleFolderJournalForTests()
        const before = journalSnapshot(rig.store)
        rig.store.log.length = 0

        expect(await clearGrantFolderUndo()).toEqual({ ok: true, removed: false })
        expect(rig.store.log).toEqual([])
        expect(journalSnapshot(rig.store)).toEqual(before)
    })

    test('clearGrantFolderUndo fails and writes nothing over an unreadable or newer index', async () => {
        for (const bytes of ['not json', '{"v":9,"entries":[]}']) {
            rig.store.files.set(FOLDER_UNDO_INDEX_KEY, enc(bytes))
            const before = journalSnapshot(rig.store)
            const result = await clearGrantFolderUndo()
            expect(result).toMatchObject({ ok: false })
            expect(journalSnapshot(rig.store)).toEqual(before)
        }
    })

    test('a grant-owned entry hand-encoded as v2 with an unknown subject kind is unreadable: the clear fails and keeps the bytes', async () => {
        const bad = JSON.stringify({ v: 2, entries: [{ ...entryOf({ op: 'create', rel: 'x.md' }), ws: null, owner: { kind: 'grant', sub: { kind: 'robot', id: 'x' } } }] })
        rig.store.files.set(FOLDER_UNDO_INDEX_KEY, enc(bad))
        expect(await clearGrantFolderUndo()).toMatchObject({ ok: false })
        expect(new TextDecoder().decode(rig.store.files.get(FOLDER_UNDO_INDEX_KEY))).toBe(bad)
    })
})

describe('a grant reply that lost older changes (#2888)', () => {
    const workspaceEdit = async (canon: string, rel: string) => {
        const result = await journaledWrite({
            ws: 'ws1', conv: 'c1', run: 'r1', canon, undo: 'keep', signal: new AbortController().signal,
            op: { op: 'replace', rel, bytes: enc('new'), preHash: sha('old'), preImage: enc('old') },
        })
        if (!result.ok || result.entryId === null) {
            throw new Error(`setup edit failed: ${JSON.stringify(result)}`)
        }
        return result.entryId
    }
    const drop = (id: string) => putIndex(rig.store, index().entries.filter((entry) => entry.id !== id))

    test('(RR) E3 a grant reply over the limit asks first, and a second undo run restores the rest', async () => {
        for (let n = 0; n < 51; n++) {
            rig.fake.file(`f${n}.md`, 'old')
            await mustWrite(replaceOp(`f${n}.md`, 'old', 'new'))
        }
        const answer = await precheck({ kind: 'reply', run: 'r1' })
        expect(text('f50.md')).toBe('new')
        expect(answer).toEqual({ kind: 'older-gone' })

        expect(done(await precheck({ kind: 'reply', run: 'r1', rest: true }, OTHER_UNDO_HANDLE))).toMatchObject({ restored: 50, total: 50 })
        expect(text('f1.md')).toBe('old')
    })

    test('(NR) E3 a workspace and a grant change of one run at one root do not link to each other', async () => {
        rig.fake.file('w.md', 'old').file('g.md', 'old')
        await rig.bind()
        const workspace = await workspaceEdit(rig.canon, 'w.md')
        await mustWrite(replaceOp('g.md', 'old', 'new'))
        drop(workspace)
        expect((await precheck({ kind: 'reply', run: 'r1' })).kind).toBe('done')
    })

    test('(NR) E3 changes of one run at two roots do not link to each other', async () => {
        const canonB = 'C:\\work\\other'
        const other = addRoot(rig, canonB)
        rig.fake.file('a.md', 'old')
        other.file('b.md', 'old')
        await rig.bind()
        const first = await workspaceEdit(rig.canon, 'a.md')
        await rig.bind('ws1', canonB)
        await workspaceEdit(canonB, 'b.md')
        drop(first)
        expect((await precheckFolderUndo('ws1', canonB, { kind: 'reply', run: 'r1' })).kind).toBe('done')
    })
})
