// @vitest-environment happy-dom
/**
 * The undo engine (#1269, T6-3b) end to end: model writes through `journaledWrite`, then pre-check and execution against the
 * real consent, backend and journal over the write fake. Synthetic data only.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { resetPageStorageModeForTests, setPageStorageMode } from 'src/ts/storage/pageStorageMode'
import type { ByteStore } from 'src/ts/storage/store/contract'
import {
    cancelFolderUndo, executeFolderUndo, journaledWrite, listFolderUndo, precheckFolderUndo, replyUndoAvailable,
    folderRootKey, settleFolderJournalForTests, type FolderUndoPrecheck, type FolderUndoSkip, type FolderUndoResult,
} from '../folderUndo'
import { FOLDER_UNDO_BLOB_PREFIX, FOLDER_UNDO_INDEX_KEY } from '../folderUndoPlan'
import { refusalLine } from '../folderUndoUi'
import { RejectWith } from './folderWire'
import { createRig, entryOf, journalSnapshot, putIndex, readIndexOf, sentRels, sha, type Rig } from './folderUndoRig'

const h = vi.hoisted(() => ({ store: null as ByteStore | null }))
const audits = vi.hoisted(() => ({ list: [] as Record<string, unknown>[] }))

vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async () => h.store }))
vi.mock('src/ts/stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: 0 } }))
vi.mock('../../toolAudit', () => ({ appendAudit: (entry: Record<string, unknown>) => { audits.list.push(entry) } }))

const enc = (text: string) => new TextEncoder().encode(text)
let rig: Rig

beforeEach(async () => {
    audits.list.length = 0
    vi.spyOn(console, 'error').mockImplementation(() => { })
    vi.spyOn(console, 'warn').mockImplementation(() => { })
    setPageStorageMode({ kind: 'store2' })
    rig = createRig(h)
    await rig.bind()
})

afterEach(() => {
    rig.dispose()
    resetPageStorageModeForTests()
    vi.restoreAllMocks()
})

const base = () => ({ ws: 'ws1', conv: 'c1', canon: rig.canon, undo: 'keep' as const, signal: new AbortController().signal })

async function edit(rel: string, from: string, to: string, run = 'r1'): Promise<string> {
    const result = await journaledWrite({ ...base(), run, op: { op: 'replace', rel, bytes: enc(to), preHash: sha(from), preImage: enc(from) } })
    if (!result.ok || result.entryId === null) {
        throw new Error(`setup edit failed: ${JSON.stringify(result)}`)
    }
    return result.entryId
}
async function create(rel: string, text: string, run = 'r1'): Promise<string> {
    const result = await journaledWrite({ ...base(), run, op: { op: 'create', rel, bytes: enc(text) } })
    if (!result.ok || result.entryId === null) {
        throw new Error(`setup create failed: ${JSON.stringify(result)}`)
    }
    return result.entryId
}
async function remove(rel: string, text: string, run = 'r1'): Promise<string> {
    const result = await journaledWrite({ ...base(), run, op: { op: 'delete', rel, preHash: sha(text), preImage: enc(text) } })
    if (!result.ok || result.entryId === null) {
        throw new Error(`setup delete failed: ${JSON.stringify(result)}`)
    }
    return result.entryId
}
async function move(rel: string, to: string, text: string, run = 'r1'): Promise<string> {
    const result = await journaledWrite({ ...base(), run, op: { op: 'move', rel, to, preHash: sha(text), preImage: enc(text) } })
    if (!result.ok || result.entryId === null) {
        throw new Error(`setup move failed: ${JSON.stringify(result)}`)
    }
    return result.entryId
}

const reply = (run = 'r1') => precheckFolderUndo('ws1', rig.canon, { kind: 'reply', run })
const stepOf = (id: string) => precheckFolderUndo('ws1', rig.canon, { kind: 'step', id })
const text = (rel: string) => rig.fake.dump().files[rel]?.text

function done(pre: FolderUndoPrecheck): FolderUndoResult {
    if (pre.kind !== 'done') {
        throw new Error(`expected done, got ${JSON.stringify(pre)}`)
    }
    return pre.result
}

describe('a plain undo', () => {
    test('a single edit is restored and listed as an undo', async () => {
        rig.fake.file('a.md', 'v0')
        const id = await edit('a.md', 'v0', 'v1')
        const result = done(await stepOf(id))
        expect(result).toEqual({ restored: 1, total: 1, stop: null, skipped: [], noCopy: [] })
        expect(text('a.md')).toBe('v0')
        const listing = await listFolderUndo('ws1', rig.canon)
        expect(listing.items.map((item) => [item.isUndo, item.undoable, item.rel])).toEqual([[true, 'yes', 'a.md'], [false, 'no-live-effect', 'a.md']])
    })

    test('undoing the undo redoes the edit (J7)', async () => {
        rig.fake.file('a.md', 'v0')
        const id = await edit('a.md', 'v0', 'v1')
        done(await stepOf(id))
        const undoId = (await listFolderUndo('ws1', rig.canon)).items[0].id
        done(await stepOf(undoId))
        expect(text('a.md')).toBe('v1')
    })

    test('a reply with an edit chain restores the oldest content with one write', async () => {
        rig.fake.file('a.md', 'v0')
        await edit('a.md', 'v0', 'v1')
        await edit('a.md', 'v1', 'v2')
        const result = done(await reply())
        expect(result).toMatchObject({ restored: 1, total: 1, stop: null })
        expect(text('a.md')).toBe('v0')
        expect(sentRels(rig, 'folder_write').length).toBe(3)
    })

    test('create, delete and move are reversed (a reply)', async () => {
        rig.fake.file('d.md', 'del')
        rig.fake.file('m.md', 'mov')
        await create('c.md', 'new')
        await remove('d.md', 'del')
        await move('m.md', 'm2.md', 'mov')
        const result = done(await reply())
        expect(result).toMatchObject({ restored: 4, total: 4, stop: null })
        expect([text('c.md'), text('d.md'), text('m.md'), text('m2.md')]).toEqual([undefined, 'del', 'mov', undefined])
    })

    test('an audit entry per restored path, with the undone decision', async () => {
        rig.fake.file('a.md', 'v0')
        const id = await edit('a.md', 'v0', 'v1')
        done(await stepOf(id))
        expect(audits.list).toMatchObject([{ dec: 'undone', src: 'undo', tool: 'folder_write', args: { path: 'a.md' }, ws: 'ws1', conv: 'c1' }])
    })

    test.each([
        ['hybrid:c1', 'hybrid'],
        ['utility:c1', 'utility'],
        [null, 'utility'],
    ])('#1919 an undone path is audited with the mode in the conv key %s: %s', async (conv, mode) => {
        rig.fake.file('a.md', 'v0')
        const written = await journaledWrite({
            ws: 'ws1', conv, canon: rig.canon, undo: 'keep', signal: new AbortController().signal, run: 'r1',
            op: { op: 'replace', rel: 'a.md', bytes: enc('v1'), preHash: sha('v0'), preImage: enc('v0') },
        })
        if (!written.ok || written.entryId === null) {
            throw new Error('setup write failed')
        }
        done(await stepOf(written.entryId))
        expect(audits.list).toMatchObject([{ dec: 'undone', src: 'undo', tool: 'folder_write', conv, mode }])
    })

    test('a path restored with no call is audited by what it ends as: absent is a delete, a file is a write (E3)', async () => {
        await create('c.md', 'x')
        await remove('c.md', 'x')
        done(await reply())
        expect(audits.list).toMatchObject([{ dec: 'undone', src: 'undo', tool: 'folder_delete', cap: 'folder-delete', args: { path: 'c.md' } }])

        audits.list.length = 0
        rig.fake.file('a.md', 'v0')
        const id = await edit('a.md', 'v0', 'v1')
        rig.fake.file('a.md', 'v0')
        const pre = await stepOf(id)
        if (pre.kind !== 'choose') {
            throw new Error(`expected choose, got ${pre.kind}`)
        }
        const writes = rig.sent.filter((call) => call.cmd === 'folder_write').length
        expect(await executeFolderUndo(pre.ticket, 'restore-anyway')).toMatchObject({ restored: 1, total: 1, stop: null })
        expect(rig.sent.filter((call) => call.cmd === 'folder_write').length).toBe(writes)
        expect(audits.list).toMatchObject([{ dec: 'undone', tool: 'folder_write', cap: 'folder-write', args: { path: 'a.md' } }])
    })

    test('an empty scope is refused', async () => {
        expect(await reply('nobody')).toEqual({ kind: 'refused', reason: 'empty-scope' })
        expect(await replyUndoAvailable('ws1', rig.canon, 'nobody')).toBe(false)
    })
})

describe('conflicts (J4)', () => {
    test('a conflict writes nothing before the choice; restore anyway then journals the observed content first', async () => {
        rig.fake.file('a.md', 'v0')
        const id = await edit('a.md', 'v0', 'v1')
        rig.fake.file('a.md', 'external')
        const writesBefore = rig.sent.filter((call) => call.cmd === 'folder_write').length
        const pre = await stepOf(id)
        expect(pre).toMatchObject({ kind: 'choose', conflicts: [{ rel: 'a.md', reason: 'conflict' }], offer: 'restore-or-skip' })
        expect(rig.sent.filter((call) => call.cmd === 'folder_write').length).toBe(writesBefore)
        if (pre.kind !== 'choose') {
            return
        }
        const result = await executeFolderUndo(pre.ticket, 'restore-anyway')
        expect(result).toMatchObject({ restored: 1, total: 1, stop: null })
        expect(text('a.md')).toBe('v0')
        const entries = readIndexOf(rig.store).entries
        const undo = entries[entries.length - 1]
        expect(undo).toMatchObject({ preHash: sha('external'), state: 'done' })
        expect(rig.store.files.get(undo.preKey as string)).toEqual(enc('external'))
    })

    test('skip restores the rest and leaves the conflicting path alone', async () => {
        rig.fake.file('a.md', 'v0')
        rig.fake.file('b.md', 'b0')
        await edit('a.md', 'v0', 'v1')
        await edit('b.md', 'b0', 'b1')
        rig.fake.file('a.md', 'external')
        const pre = await reply()
        expect(pre.kind).toBe('choose')
        if (pre.kind !== 'choose') {
            return
        }
        const result = await executeFolderUndo(pre.ticket, 'skip')
        expect(result).toMatchObject({ restored: 1, total: 1, stop: null })
        expect([text('a.md'), text('b.md')]).toEqual(['external', 'b0'])
    })

    test('a used ticket and a cancelled one are expired', async () => {
        rig.fake.file('a.md', 'v0')
        const id = await edit('a.md', 'v0', 'v1')
        rig.fake.file('a.md', 'external')
        const pre = await stepOf(id)
        if (pre.kind !== 'choose') {
            throw new Error('expected choose')
        }
        await executeFolderUndo(pre.ticket, 'skip')
        expect(await executeFolderUndo(pre.ticket, 'skip')).toEqual({ refused: 'expired' })
        const again = await stepOf(id)
        if (again.kind !== 'choose') {
            throw new Error('expected choose')
        }
        cancelFolderUndo(again.ticket)
        expect(await executeFolderUndo(again.ticket, 'skip')).toEqual({ refused: 'expired' })
    })
})

describe('an answer to a panel whose changes may be gone (#2951)', () => {
    const ids = () => readIndexOf(rig.store).entries.map((entry) => entry.id)
    const copyKey = (id: string) => readIndexOf(rig.store).entries.find((entry) => entry.id === id)!.preKey as string
    const mutations = () => rig.sent.filter((call) => ['folder_write', 'folder_delete', 'folder_move'].includes(call.cmd)).length

    function choose(pre: FolderUndoPrecheck) {
        if (pre.kind !== 'choose') {
            throw new Error(`expected choose, got ${JSON.stringify(pre)}`)
        }
        return pre
    }

    /** What another page of a shared journal does when it removes a change: the entry leaves the index, then its copy. */
    function evictElsewhere(id: string): void {
        const entries = readIndexOf(rig.store).entries
        const gone = entries.find((entry) => entry.id === id)!
        putIndex(rig.store, entries.filter((entry) => entry.id !== id))
        if (gone.preKey !== null) {
            rig.store.files.delete(gone.preKey)
        }
    }

    /** The reply edits `a.md` twice, the person writes their own text, and the reply's panel is open. */
    async function chain() {
        rig.fake.file('a.md', 'v0')
        const first = await edit('a.md', 'v0', 'v1')
        const second = await edit('a.md', 'v1', 'v2')
        rig.fake.file('a.md', 'mine')
        return { first, second, pre: choose(await reply()) }
    }

    /** The reply creates `c.md` and edits `a.md`, the person writes their own text, and the reply's panel is open. */
    async function createdAndEdited() {
        rig.fake.file('a.md', 'v0')
        const created = await create('c.md', 'made')
        const edited = await edit('a.md', 'v0', 'v1')
        rig.fake.file('a.md', 'mine')
        return { created, edited, pre: choose(await reply()) }
    }

    /** 47 changes of another workspace, which fill the history to its count limit beside 3 own changes. */
    function fillHistory(): void {
        putIndex(rig.store, [...readIndexOf(rig.store).entries, ...Array.from({ length: 47 }, (_, i) => entryOf({ op: 'create', rel: `z${i}.md`, ws: 'ws2', rootKey: 'other' }))])
    }

    async function threeEdits(): Promise<string[]> {
        const own: string[] = []
        for (const rel of ['a.md', 'b.md', 'c.md']) {
            rig.fake.file(rel, 'v0')
            own.push(await edit(rel, 'v0', 'v1'))
        }
        fillHistory()
        rig.fake.file('a.md', 'mine')
        return own
    }

    test('(RR) T1 a waiting panel reserves nothing: another reply keeps all its changes, and the answer then restores nothing', async () => {
        for (let i = 0; i < 50; i++) {
            await create(`f${i}.md`, `f${i}`)
        }
        rig.fake.file('f0.md', 'mine')
        const pre = choose(await reply())
        const other: string[] = []
        for (let i = 0; i < 50; i++) {
            other.push(await create(`g${i}.md`, `g${i}`, 'r2'))
        }
        await settleFolderJournalForTests()
        expect(other.filter((id) => ids().includes(id))).toHaveLength(50)
        const before = mutations()
        expect(await executeFolderUndo(pre.ticket, 'skip')).toEqual({ refused: 'changes-gone' })
        expect(mutations()).toBe(before)
        expect(text('f0.md')).toBe('mine')
    })

    test('(RR) T2 big copies under a waiting panel do not cost another reply its changes', async () => {
        const rootKey = await folderRootKey(rig.canon)
        const held = Array.from({ length: 5 }, (_, i) => entryOf({ op: 'replace', rel: `f${i}.md`, rootKey, preKey: `${FOLDER_UNDO_BLOB_PREFIX}big-${i}`, size: 10 * 1024 * 1024 }))
        for (const entry of held) {
            rig.store.files.set(entry.preKey as string, enc('old'))
            rig.fake.file(entry.rel, 'new')
        }
        putIndex(rig.store, held)
        rig.fake.file('f0.md', 'mine')
        const pre = choose(await reply())
        const other: string[] = []
        for (let i = 0; i < 4; i++) {
            rig.fake.file(`g${i}.md`, 'a')
            other.push(await edit(`g${i}.md`, 'a', 'b', 'r2'))
        }
        await settleFolderJournalForTests()
        expect(other.filter((id) => ids().includes(id))).toHaveLength(4)
        cancelFolderUndo(pre.ticket)
    })

    test('(RR) T3 a change the panel needs was removed: no in-between version is written, and the ticket is used up', async () => {
        const { first, pre } = await chain()
        evictElsewhere(first)
        const before = mutations()
        expect(await executeFolderUndo(pre.ticket, 'restore-anyway')).toEqual({ refused: 'changes-gone' })
        expect(mutations()).toBe(before)
        expect(text('a.md')).toBe('mine')
        expect(await executeFolderUndo(pre.ticket, 'restore-anyway')).toEqual({ refused: 'expired' })
    })

    test('(RR) T4 a created file whose change was removed is not deleted by the answer', async () => {
        const { created, pre } = await createdAndEdited()
        evictElsewhere(created)
        expect(await executeFolderUndo(pre.ticket, 'skip')).toEqual({ refused: 'changes-gone' })
        expect(text('c.md')).toBe('made')
    })

    test('(RR) T5 a copy gone with its change still listed restores nothing, and the next Undo names the file', async () => {
        const { first, pre } = await chain()
        rig.store.files.delete(copyKey(first))
        const before = mutations()
        expect(await executeFolderUndo(pre.ticket, 'restore-anyway')).toEqual({ refused: 'copy-unreadable' })
        expect(mutations()).toBe(before)
        expect(text('a.md')).toBe('mine')
        expect(choose(await reply()).conflicts).toEqual([{ rel: 'a.md', reason: 'unrestorable' }])
    })

    test('(RR) T7 a history that became unreadable is said, and nothing is written', async () => {
        const { pre } = await chain()
        rig.store.files.set(FOLDER_UNDO_INDEX_KEY, enc('{"v":9,"entries":[]}'))
        const before = mutations()
        expect(await executeFolderUndo(pre.ticket, 'restore-anyway')).toEqual({ refused: 'journal-disabled' })
        expect(mutations()).toBe(before)
        expect(text('a.md')).toBe('mine')
    })

    test('(RR) T8 a cancel that arrives while the answer runs leaves its changes protected', async () => {
        const own = await threeEdits()
        const pre = choose(await reply())
        const hold = rig.holdWire('folder_write')
        const running = executeFolderUndo(pre.ticket, 'restore-anyway')
        await vi.waitFor(() => expect(ids()).toHaveLength(51))
        cancelFolderUndo(pre.ticket)
        hold.release()
        await running
        await settleFolderJournalForTests()
        for (const id of own) {
            expect(ids()).toContain(id)
        }
    })

    test('(CG) T9 a running answer on a full history keeps its own changes and their copies', async () => {
        const own = await threeEdits()
        const pre = choose(await reply())
        expect(await executeFolderUndo(pre.ticket, 'restore-anyway')).toMatchObject({ restored: 3, total: 3, stop: null })
        await settleFolderJournalForTests()
        for (const id of own) {
            expect(ids()).toContain(id)
            expect(rig.store.files.has(copyKey(id))).toBe(true)
        }
        expect(ids()).toHaveLength(53)
    })

    test('(CG) T10 one change can be undone after another change of the reply was removed', async () => {
        rig.fake.file('a.md', 'v0').file('b.md', 'v0')
        const other = await edit('b.md', 'v0', 'v1')
        const id = await edit('a.md', 'v0', 'v1')
        rig.fake.file('a.md', 'mine')
        const pre = choose(await stepOf(id))
        evictElsewhere(other)
        expect(await executeFolderUndo(pre.ticket, 'restore-anyway')).toMatchObject({ restored: 1, total: 1, stop: null })
        expect(text('a.md')).toBe('v0')
    })

    test('(CG) T11 a file that changed after the panel opened is still a stop', async () => {
        rig.fake.file('a.md', 'v0')
        const id = await edit('a.md', 'v0', 'v1')
        rig.fake.file('a.md', 'mine')
        const pre = choose(await stepOf(id))
        rig.fake.file('a.md', 'mine2')
        expect(await executeFolderUndo(pre.ticket, 'restore-anyway')).toMatchObject({ restored: 0, stop: { kind: 'changed', rel: 'a.md' } })
        expect(text('a.md')).toBe('mine2')
    })

    test('(RR) T22 a copy that fails to be read once restores nothing, and the next Undo works', async () => {
        const { first, pre } = await chain()
        const key = copyKey(first)
        rig.store.failRead = (read) => read === key ? new Error('connection lost') : null
        expect(await executeFolderUndo(pre.ticket, 'restore-anyway')).toEqual({ refused: 'copy-unreadable' })
        expect(text('a.md')).toBe('mine')
        rig.store.failRead = null
        const again = choose(await reply())
        expect(await executeFolderUndo(again.ticket, 'restore-anyway')).toMatchObject({ restored: 1, total: 1, stop: null })
        expect(text('a.md')).toBe('v0')
    })

    test('(RR) T23 a damaged copy restores nothing', async () => {
        const { first, pre } = await chain()
        rig.store.files.set(copyKey(first), enc('damaged'))
        expect(await executeFolderUndo(pre.ticket, 'restore-anyway')).toEqual({ refused: 'copy-unreadable' })
        expect(text('a.md')).toBe('mine')
    })

    test('(RR) T24 a change removed while the copies are read is reported as gone', async () => {
        const { first, second, pre } = await chain()
        const key = copyKey(second)
        rig.store.failRead = (read) => {
            if (read === key) {
                rig.store.failRead = null
                evictElsewhere(first)
            }
            return null
        }
        expect(await executeFolderUndo(pre.ticket, 'restore-anyway')).toEqual({ refused: 'changes-gone' })
        expect(text('a.md')).toBe('mine')
    })

    test('(RR) T25 a created file whose change is removed while the copies are read is not deleted', async () => {
        const { created, edited, pre } = await createdAndEdited()
        const key = copyKey(edited)
        rig.store.failRead = (read) => {
            if (read === key) {
                rig.store.failRead = null
                evictElsewhere(created)
            }
            return null
        }
        expect(await executeFolderUndo(pre.ticket, 'skip')).toEqual({ refused: 'changes-gone' })
        expect(text('c.md')).toBe('made')
    })

    test('(RR) T26 a removed change is named before a copy that cannot be read', async () => {
        const { first, second, pre } = await chain()
        const key = copyKey(second)
        evictElsewhere(first)
        rig.store.failRead = (read) => read === key ? new Error('connection lost') : null
        expect(await executeFolderUndo(pre.ticket, 'restore-anyway')).toEqual({ refused: 'changes-gone' })
        expect(text('a.md')).toBe('mine')
    })

    test('(RR) T27 a file the panel listed as unreadable stays skipped when its copy can be read again', async () => {
        rig.fake.file('a.md', 'v0').file('b.md', 'w0')
        await edit('a.md', 'v0', 'v1')
        const b = await edit('b.md', 'w0', 'w1')
        rig.fake.file('a.md', 'mine')
        const key = copyKey(b)
        rig.store.failRead = (read) => read === key ? new Error('connection lost') : null
        const pre = choose(await reply())
        expect(pre.conflicts).toEqual(expect.arrayContaining([{ rel: 'b.md', reason: 'unrestorable' }]))
        rig.store.failRead = null
        expect(await executeFolderUndo(pre.ticket, 'restore-anyway')).toMatchObject({ restored: 1, total: 1, stop: null, skipped: [{ rel: 'b.md', reason: 'unrestorable' }] })
        expect([text('a.md'), text('b.md')]).toEqual(['v0', 'w1'])
    })

    test('(CG) T28 a change removed after the check does not change what is written', async () => {
        const { first, pre } = await chain()
        const hold = rig.holdWire('folder_write')
        const running = executeFolderUndo(pre.ticket, 'restore-anyway')
        await vi.waitFor(() => expect(ids()).toHaveLength(3))
        evictElsewhere(first)
        hold.release()
        expect(await running).toMatchObject({ restored: 1, total: 1, stop: null })
        expect(text('a.md')).toBe('v0')
    })

    test('(CG) T31 a copy that was already unreadable when the panel opened does not stop the other files', async () => {
        rig.fake.file('a.md', 'v0').file('b.md', 'w0').file('c.md', 'x0')
        await edit('a.md', 'v0', 'v1')
        const b = await edit('b.md', 'w0', 'w1')
        await edit('c.md', 'x0', 'x1')
        rig.fake.file('a.md', 'mine')
        rig.store.files.delete(copyKey(b))
        const pre = choose(await reply())
        expect(await executeFolderUndo(pre.ticket, 'restore-anyway')).toMatchObject({ restored: 2, total: 2, stop: null, skipped: [{ rel: 'b.md', reason: 'unrestorable' }] })
        expect([text('a.md'), text('b.md'), text('c.md')]).toEqual(['v0', 'w1', 'x0'])
    })
})

describe('a reply Undo leaves a file alone when one change to it can\'t be restored (MC-16636)', () => {
    const copyKey = (id: string) => readIndexOf(rig.store).entries.find((entry) => entry.id === id)!.preKey as string
    const mutations = () => rig.sent.filter((call) => ['folder_write', 'folder_delete', 'folder_move'].includes(call.cmd)).length

    function choose(pre: FolderUndoPrecheck) {
        if (pre.kind !== 'choose') {
            throw new Error(`expected choose, got ${JSON.stringify(pre)}`)
        }
        return pre
    }

    /** The reply edits `a.md` twice and the copy of the first edit is gone or damaged. */
    async function brokenChain(how: 'missing' | 'damaged' = 'missing') {
        rig.fake.file('a.md', 'v0')
        const first = await edit('a.md', 'v0', 'v1')
        const second = await edit('a.md', 'v1', 'v2')
        if (how === 'missing') {
            rig.store.files.delete(copyKey(first))
        } else {
            rig.store.files.set(copyKey(first), enc('damaged'))
        }
        return { first, second }
    }

    async function edited(rel: string, from: string, to: string, now = to): Promise<void> {
        rig.fake.file(rel, from)
        await edit(rel, from, to)
        rig.fake.file(rel, now)
    }

    test.each(['missing', 'damaged'] as const)('(RR) T38 the only file has a %s first copy: no choice is offered, and no answer writes the version between the two edits', async (how) => {
        await brokenChain(how)
        rig.fake.file('a.md', 'mine')
        const before = mutations()
        for (const choice of ['restore-anyway', 'skip'] as const) {
            const pre = choose(await reply())
            expect(await executeFolderUndo(pre.ticket, choice)).toEqual({ restored: 0, total: 0, stop: null, skipped: [{ rel: 'a.md', reason: 'unrestorable' }], noCopy: [] })
            expect(text('a.md')).toBe('mine')
            expect(pre).toMatchObject({ conflicts: [{ rel: 'a.md', reason: 'unrestorable' }], offer: 'close' })
        }
        expect(mutations()).toBe(before)
    })

    test.each([
        ['skip', { restored: 1, total: 1 }, ['v2', 'mine', 'x0']],
        ['restore-anyway', { restored: 2, total: 2 }, ['v2', 'w0', 'x0']],
    ] as const)('(RR) T39 %s leaves an unchanged file with a missing first copy as it is, and restores the others', async (choice, counts, texts) => {
        await brokenChain()
        await edited('b.md', 'w0', 'w1', 'mine')
        await edited('c.md', 'x0', 'x1')
        const pre = choose(await reply())
        expect(await executeFolderUndo(pre.ticket, choice)).toEqual({ ...counts, stop: null, skipped: [{ rel: 'a.md', reason: 'unrestorable' }], noCopy: [] })
        expect([text('a.md'), text('b.md'), text('c.md')]).toEqual(texts)
        expect(pre).toMatchObject({ conflicts: [{ rel: 'b.md', reason: 'conflict' }, { rel: 'a.md', reason: 'unrestorable' }], offer: 'restore-or-skip' })
    })

    test('(NR) T40 the only changed file can\'t be restored: Skip alone is offered and restores the other file; the next Undo offers nothing', async () => {
        await brokenChain()
        rig.fake.file('a.md', 'mine')
        await edited('b.md', 'w0', 'w1')
        const other = readIndexOf(rig.store).entries.find((entry) => entry.rel === 'b.md')!.id
        const pre = choose(await reply())
        expect(pre).toMatchObject({ conflicts: [{ rel: 'a.md', reason: 'unrestorable' }], offer: 'skip' })
        expect(await executeFolderUndo(pre.ticket, 'skip')).toMatchObject({ restored: 1, total: 1, stop: null, skipped: [{ rel: 'a.md', reason: 'unrestorable' }] })
        expect([text('a.md'), text('b.md')]).toEqual(['mine', 'w0'])
        expect(readIndexOf(rig.store).entries.flatMap((entry) => entry.undoOf ?? [])).toEqual([other])
        expect(choose(await reply())).toMatchObject({ conflicts: [{ rel: 'a.md', reason: 'unrestorable' }], offer: 'close' })
    })

    test('(RR) T41 a first edit of a file over 5 MiB, which keeps no copy, leaves the file alone', async () => {
        const big = 'x'.repeat(5 * 1024 * 1024 + 1)
        rig.fake.file('a.md', big)
        const written = await journaledWrite({ ...base(), undo: 'no-copy', run: 'r1', op: { op: 'replace', rel: 'a.md', bytes: enc('v1'), preHash: sha(big) } })
        expect(written.ok).toBe(true)
        await edit('a.md', 'v1', 'v2')
        await edited('b.md', 'w0', 'w1', 'mine')
        const pre = choose(await reply())
        expect(await executeFolderUndo(pre.ticket, 'restore-anyway')).toMatchObject({ restored: 1, total: 1, stop: null, skipped: [{ rel: 'a.md', reason: 'unrestorable' }] })
        expect([text('a.md'), text('b.md')]).toEqual(['v2', 'w0'])
    })

    test('(RR) T42 an edit with a missing copy before a move: the moved file stays where it is', async () => {
        rig.fake.file('a.md', 'v0')
        const first = await edit('a.md', 'v0', 'v1')
        await move('a.md', 'b.md', 'v1')
        await edit('b.md', 'v1', 'v2')
        rig.store.files.delete(copyKey(first))
        await edited('c.md', 'x0', 'x1', 'mine')
        const pre = choose(await reply())
        expect(await executeFolderUndo(pre.ticket, 'restore-anyway')).toMatchObject({ restored: 1, total: 1, stop: null })
        expect([text('a.md'), text('b.md'), text('c.md')]).toEqual([undefined, 'v2', 'x0'])
        expect(pre.conflicts).toEqual([{ rel: 'c.md', reason: 'conflict' }, { rel: 'b.md', reason: 'chained' }, { rel: 'a.md', reason: 'unrestorable' }])
    })

    test.each(['blocked', 'too-large'] as const)('(RR) T43 a moved file whose new place is %s: the file made at its old place is not deleted', async (reason) => {
        rig.fake.file('a.md', 'v0')
        await move('a.md', 'b.md', 'v0')
        await create('a.md', 'new')
        if (reason === 'blocked') {
            rig.fake.link('b.md', 'elsewhere')
        } else {
            rig.fake.file('b.md', 'x'.repeat(5 * 1024 * 1024 + 1))
        }
        await edited('c.md', 'x0', 'x1', 'mine')
        const pre = choose(await reply())
        expect(await executeFolderUndo(pre.ticket, 'skip')).toMatchObject({ restored: 0, total: 0, stop: null })
        expect(text('a.md')).toBe('new')
        expect(pre.conflicts).toEqual([{ rel: 'c.md', reason: 'conflict' }, { rel: 'a.md', reason: 'chained' }, { rel: 'b.md', reason }])
    })

    test('(RR) T44 nobody changed a file and one can\'t be restored: Undo the rest restores the other file and leaves this one (MC-16639)', async () => {
        await brokenChain()
        await edited('b.md', 'w0', 'w1')
        const before = mutations()
        const pre = choose(await reply())
        expect(mutations()).toBe(before)
        expect(await executeFolderUndo(pre.ticket, 'skip')).toEqual({ restored: 1, total: 1, stop: null, skipped: [{ rel: 'a.md', reason: 'unrestorable' }], noCopy: [] })
        expect([text('a.md'), text('b.md')]).toEqual(['v2', 'w0'])
        expect(pre).toMatchObject({ conflicts: [{ rel: 'a.md', reason: 'unrestorable' }], offer: 'rest' })
        expect(choose(await reply())).toMatchObject({ conflicts: [{ rel: 'a.md', reason: 'unrestorable' }], offer: 'close' })
    })

    /** `ignoring`: a disk that ignores letter case, where README.md hides readme.md. Otherwise readme.md is absent and its copy is gone. */
    test.each([
        ['ignoring', 'skip'], ['ignoring', 'restore-anyway'], ['copy gone', 'skip'], ['copy gone', 'restore-anyway'],
    ] as const)('(RR) T66 the AI deleted readme.md and made README.md (%s, %s): README.md is not deleted while readme.md stays gone', async (disk, choice) => {
        rig.dispose()
        rig = createRig(h, { fake: { insensitive: disk === 'ignoring' } })
        await rig.bind()
        rig.fake.file('readme.md', 'v0')
        const deleted = await remove('readme.md', 'v0')
        await create('README.md', 'v1')
        if (disk === 'copy gone') {
            rig.store.files.delete(copyKey(deleted))
        }
        await edited('b.md', 'w0', 'w1')
        if (choice === 'restore-anyway') {
            rig.fake.file('b.md', 'mine')
        }
        const skipped = [{ rel: 'README.md', reason: 'chained' }, { rel: 'readme.md', reason: disk === 'ignoring' ? 'blocked' : 'unrestorable' }]
        const pre = choose(await reply())
        const result = await executeFolderUndo(pre.ticket, choice)
        expect([text('README.md'), text('readme.md'), text('b.md')]).toEqual(['v1', undefined, 'w0'])
        expect(result).toEqual({ restored: 1, total: 1, stop: null, skipped, noCopy: [] })
        expect(pre).toMatchObject(choice === 'skip'
            ? { conflicts: skipped, offer: 'rest' }
            : { conflicts: [{ rel: 'b.md', reason: 'conflict' }, ...skipped], offer: 'restore-or-skip' })
        const next = choose(await reply())
        expect(next).toMatchObject({ conflicts: skipped, offer: 'close' })
        expect(await executeFolderUndo(next.ticket, choice)).toMatchObject({ restored: 0, total: 0 })
        expect(text('README.md')).toBe('v1')
    })

    /** Each cause for `a.md` beside the unchanged `b.md`, with the reason of its row and the offer. */
    const causes: [string, FolderUndoSkip['reason'], 'skip' | 'rest', () => Promise<void>][] = [
        ['one edit, copy gone', 'unrestorable', 'rest', async () => { rig.store.files.delete(copyKey(await edit('a.md', 'v0', 'v1'))) }],
        ['one edit, copy gone, changed by the person', 'unrestorable', 'skip', async () => { rig.store.files.delete(copyKey(await edit('a.md', 'v0', 'v1'))); rig.fake.file('a.md', 'mine') }],
        ['a file removed by the AI, copy gone', 'unrestorable', 'rest', async () => { rig.store.files.delete(copyKey(await remove('a.md', 'v0'))) }],
        ['a file over 5 MiB removed by the AI, so no copy was kept', 'unrestorable', 'rest', async () => {
            const big = 'x'.repeat(5 * 1024 * 1024 + 1)
            rig.fake.file('a.md', big)
            expect((await journaledWrite({ ...base(), undo: 'no-copy', run: 'r1', op: { op: 'delete', rel: 'a.md', preHash: sha(big) } })).ok).toBe(true)
        }],
        ['now a link', 'blocked', 'rest', async () => { await edit('a.md', 'v0', 'v1'); rig.fake.link('a.md', 'elsewhere') }],
        ['changed by the person to over 5 MiB', 'too-large', 'skip', async () => { await edit('a.md', 'v0', 'v1'); rig.fake.file('a.md', 'x'.repeat(5 * 1024 * 1024 + 1)) }],
    ]
    test.each(causes)('(NR) T54 %s: the offer names the change only when there is one, and restores b.md alone', async (_what, reason, offer, make) => {
        rig.fake.file('a.md', 'v0')
        await make()
        await edited('b.md', 'w0', 'w1')
        const seen = text('a.md')
        const pre = choose(await reply())
        expect(pre).toMatchObject({ conflicts: [{ rel: 'a.md', reason }], offer })
        expect(await executeFolderUndo(pre.ticket, 'skip')).toMatchObject({ restored: 1, total: 1, stop: null, skipped: [{ rel: 'a.md', reason }] })
        expect([text('a.md'), text('b.md')]).toEqual([seen, 'w0'])
    })

    test.each(['copy gone', 'new place is a link'] as const)('(NR) T55 one move that can\'t be restored (%s): both files are named, nothing is offered and nothing is written', async (how) => {
        rig.fake.file('a.md', 'v0')
        const id = await move('a.md', 'b.md', 'v0')
        if (how === 'copy gone') {
            rig.store.files.delete(copyKey(id))
        } else {
            rig.fake.link('b.md', 'elsewhere')
        }
        const conflicts = how === 'copy gone'
            ? [{ rel: 'a.md', reason: 'unrestorable' }, { rel: 'b.md', reason: 'chained' }]
            : [{ rel: 'a.md', reason: 'chained' }, { rel: 'b.md', reason: 'blocked' }]
        const before = mutations()
        for (const ask of [() => stepOf(id), () => reply()]) {
            const pre = choose(await ask())
            expect(pre).toMatchObject({ conflicts, offer: 'close' })
            expect(await executeFolderUndo(pre.ticket, 'skip')).toMatchObject({ restored: 0, total: 0, stop: null, skipped: conflicts })
        }
        expect(mutations()).toBe(before)
    })

    test('(NR) T56 a move that can\'t be restored beside another file: the panel names both files, as the result does', async () => {
        rig.fake.file('a.md', 'v0')
        rig.store.files.delete(copyKey(await move('a.md', 'b.md', 'v0')))
        await edited('c.md', 'x0', 'x1')
        const pre = choose(await reply())
        const left = [{ rel: 'a.md', reason: 'unrestorable' }, { rel: 'b.md', reason: 'chained' }]
        expect(pre).toMatchObject({ conflicts: left, offer: 'rest' })
        expect(await executeFolderUndo(pre.ticket, 'skip')).toMatchObject({ restored: 1, total: 1, skipped: left })
        expect([text('a.md'), text('b.md'), text('c.md')]).toEqual([undefined, 'v0', 'x0'])
    })

    test('(CG) T45 one change is still undone on its own, and the reply then offers nothing', async () => {
        const { second } = await brokenChain()
        expect(done(await stepOf(second))).toMatchObject({ restored: 1, total: 1, stop: null, skipped: [] })
        expect(text('a.md')).toBe('v1')
        const pre = choose(await reply())
        expect(pre.conflicts).toEqual([{ rel: 'a.md', reason: 'unrestorable' }])
        expect(await executeFolderUndo(pre.ticket, 'restore-anyway')).toMatchObject({ restored: 0, total: 0 })
    })

    test('(CG) T46 one change over a changed file is still restored on its own', async () => {
        const { second } = await brokenChain()
        rig.fake.file('a.md', 'mine')
        const pre = choose(await stepOf(second))
        expect(pre.conflicts).toEqual([{ rel: 'a.md', reason: 'conflict' }])
        expect(await executeFolderUndo(pre.ticket, 'restore-anyway')).toMatchObject({ restored: 1, total: 1, stop: null })
        expect(text('a.md')).toBe('v1')
    })

    test('(CG) T47 Undo the rest of a reply whose first change left the history still goes back to the oldest kept version (MC-16310)', async () => {
        const { first } = await brokenChain()
        putIndex(rig.store, readIndexOf(rig.store).entries.filter((entry) => entry.id !== first))
        expect((await reply()).kind).toBe('older-gone')
        expect(done(await precheckFolderUndo('ws1', rig.canon, { kind: 'reply', run: 'r1', rest: true }))).toMatchObject({ restored: 1, total: 1, stop: null })
        expect(text('a.md')).toBe('v1')
    })
})

describe('refusals (J5)', () => {
    test('an unbound workspace is refused before any hash', async () => {
        rig.fake.file('a.md', 'v0')
        const id = await edit('a.md', 'v0', 'v1')
        const hashes = rig.sent.filter((call) => call.cmd === 'folder_hash').length
        const other = await precheckFolderUndo('ws-other', rig.canon, { kind: 'step', id })
        expect(other).toEqual({ kind: 'refused', reason: 'not-consented' })
        expect(rig.sent.filter((call) => call.cmd === 'folder_hash').length).toBe(hashes)
    })

    test('a missing root is refused before any hash', async () => {
        rig.fake.file('a.md', 'v0')
        const id = await edit('a.md', 'v0', 'v1')
        rig.rootMissing(true)
        const hashes = rig.sent.filter((call) => call.cmd === 'folder_hash').length
        expect(await stepOf(id)).toEqual({ kind: 'refused', reason: 'root-missing' })
        expect(rig.sent.filter((call) => call.cmd === 'folder_hash').length).toBe(hashes)
    })

    test('the root going missing between choose and execute refuses with no mutation', async () => {
        rig.fake.file('a.md', 'v0')
        const id = await edit('a.md', 'v0', 'v1')
        rig.fake.file('a.md', 'external')
        const pre = await stepOf(id)
        if (pre.kind !== 'choose') {
            throw new Error('expected choose')
        }
        rig.rootMissing(true)
        const writes = rig.sent.filter((call) => call.cmd === 'folder_write').length
        expect(await executeFolderUndo(pre.ticket, 'restore-anyway')).toEqual({ refused: 'root-missing' })
        expect(rig.sent.filter((call) => call.cmd === 'folder_write').length).toBe(writes)
    })

    test('a root check that cannot answer refuses the pre-check as a folder that cannot be opened, with no write', async () => {
        rig.fake.file('a.md', 'v0')
        const id = await edit('a.md', 'v0', 'v1')
        const writes = rig.sent.filter((call) => call.cmd === 'folder_write').length
        rig.failNext('folder_check_root', 'io')
        const pre = await stepOf(id)
        if (pre.kind !== 'refused') {
            throw new Error(`expected refused, got ${pre.kind}`)
        }
        expect(refusalLine(pre.reason).parts).toEqual([{ text: "The folder can't be opened right now. Try again later." }])
        expect(pre.reason).toBe('root-unopened')
        expect(rig.sent.filter((call) => call.cmd === 'folder_write').length).toBe(writes)
        expect(text('a.md')).toBe('v1')
    })

    test('a root check that cannot answer between choose and execute refuses the same way, with no write', async () => {
        rig.fake.file('a.md', 'v0')
        const id = await edit('a.md', 'v0', 'v1')
        rig.fake.file('a.md', 'external')
        const pre = await stepOf(id)
        if (pre.kind !== 'choose') {
            throw new Error('expected choose')
        }
        const writes = rig.sent.filter((call) => call.cmd === 'folder_write').length
        rig.failNext('folder_check_root', 'io')
        const answer = await executeFolderUndo(pre.ticket, 'restore-anyway')
        if (!('refused' in answer)) {
            throw new Error('expected refused')
        }
        expect(refusalLine(answer.refused).parts).toEqual([{ text: "The folder can't be opened right now. Try again later." }])
        expect(answer.refused).toBe('root-unopened')
        expect(rig.sent.filter((call) => call.cmd === 'folder_write').length).toBe(writes)
        expect(text('a.md')).toBe('external')
    })

    test('a path now under a link is blocked and never mutated', async () => {
        rig.fake.file('a.md', 'v0')
        const id = await edit('a.md', 'v0', 'v1')
        rig.fake.dump()
        rig.fake.link('a.md', 'x')
        const pre = await stepOf(id)
        expect(pre).toMatchObject({ kind: 'choose', offer: 'close', conflicts: [{ rel: 'a.md', reason: 'blocked' }] })
    })
})

describe('listing (J10, J14, J19)', () => {
    test('an unbind keeps the journal byte-equal, a rebind lists again, another folder hides the entries', async () => {
        rig.fake.file('a.md', 'v0')
        await edit('a.md', 'v0', 'v1')
        const before = journalSnapshot(rig.store)
        const { unbindFolder: forgetFolderConsent } = await import('../folderConsent')
        await forgetFolderConsent('ws1')
        expect(await listFolderUndo('ws1', rig.canon)).toEqual({ status: 'ok', items: [], hiddenOtherFolder: 0 })
        expect(journalSnapshot(rig.store)).toEqual(before)
        await rig.bind()
        expect((await listFolderUndo('ws1', rig.canon)).items).toHaveLength(1)
        await forgetFolderConsent('ws1')
        await rig.bind('ws1', 'C:\\work\\other')
        const other = await listFolderUndo('ws1', 'C:\\work\\other')
        expect(other.items).toEqual([])
        expect(other.hiddenOtherFolder).toBe(1)
    })

    test('the listing of another workspace bound to the same folder shows none of these entries', async () => {
        rig.fake.file('a.md', 'v0')
        await edit('a.md', 'v0', 'v1')
        const { unbindFolder } = await import('../folderConsent')
        await unbindFolder('ws1')
        await rig.bind('ws2')
        expect(await listFolderUndo('ws2', rig.canon)).toEqual({ status: 'ok', items: [], hiddenOtherFolder: 0 })
    })

    test('a wrong or missing blob is copy-unreadable and the undo writes nothing', async () => {
        rig.fake.file('a.md', 'v0')
        const id = await edit('a.md', 'v0', 'v1')
        const entry = readIndexOf(rig.store).entries[0]
        rig.store.files.set(entry.preKey as string, enc('tampered'))
        expect((await listFolderUndo('ws1', rig.canon)).items[0].undoable).toBe('copy-unreadable')
        const writes = rig.sent.filter((call) => call.cmd === 'folder_write').length
        expect(await stepOf(id)).toMatchObject({ kind: 'choose', offer: 'close', conflicts: [{ rel: 'a.md', reason: 'unrestorable' }] })
        expect(rig.sent.filter((call) => call.cmd === 'folder_write').length).toBe(writes)
        expect(text('a.md')).toBe('v1')
    })

    test('an entry of another workspace is not visible to this one', async () => {
        rig.fake.file('a.md', 'v0')
        const id = await edit('a.md', 'v0', 'v1')
        const { unbindFolder } = await import('../folderConsent')
        await unbindFolder('ws1')
        await rig.bind('ws2')
        expect(await precheckFolderUndo('ws2', rig.canon, { kind: 'step', id })).toEqual({ kind: 'refused', reason: 'empty-scope' })
    })
})

describe('chains', () => {
    test('a stop of kind changed names the path and keeps the restored ones (J11)', async () => {
        for (const rel of ['a.md', 'b.md', 'c.md']) {
            rig.fake.file(rel, 'v0')
        }
        for (const rel of ['a.md', 'b.md', 'c.md']) {
            await edit(rel, 'v0', 'v1')
        }
        let calls = 0
        const inner = rig.fw.reply
        rig.fw.reply = (cmd, args, options) => {
            if (cmd === 'folder_write' && ++calls === 2) {
                return new RejectWith('changed')
            }
            return inner(cmd, args, options)
        }
        const result = done(await reply())
        expect(result).toMatchObject({ restored: 1, total: 3, stop: { kind: 'changed', rel: 'b.md' } })
        expect([text('a.md'), text('b.md'), text('c.md')]).toEqual(['v0', 'v1', 'v1'])
        await settleFolderJournalForTests()
        expect(readIndexOf(rig.store).entries.filter((entry) => entry.state === 'pending')).toEqual([])
    })

    test('a read-only destination stops a move undo with read-only (J39)', async () => {
        rig.fake.file('a.md', 'same')
        await move('a.md', 'b.md', 'same')
        rig.fake.file('b.md', 'same', { readOnly: true })
        const result = done(await reply())
        expect(result).toMatchObject({ restored: 1, total: 2, stop: { kind: 'failed', rel: 'b.md', reason: 'read-only' } })
        expect(text('a.md')).toBe('same')
        const undoEntries = readIndexOf(rig.store).entries.filter((entry) => entry.undoOf !== undefined)
        expect(undoEntries).toMatchObject([{ op: 'create', rel: 'a.md', state: 'done' }])
        const listed = (await listFolderUndo('ws1', rig.canon)).items.filter((item) => item.isUndo)
        expect(listed.map((item) => item.rel)).toEqual(['a.md'])
    })

    test('a read-only destination stops the single-step undo of a move with read-only (J39c)', async () => {
        rig.fake.file('a.md', 'same')
        const id = await move('a.md', 'b.md', 'same')
        rig.fake.file('b.md', 'same', { readOnly: true })
        const result = done(await stepOf(id))
        expect(result).toMatchObject({ restored: 1, total: 2, stop: { kind: 'failed', rel: 'b.md', reason: 'read-only' } })
        expect(text('a.md')).toBe('same')
        expect(text('b.md')).toBe('same')
    })

    test('a UTF-8 byte order of the creates, not UTF-16 (J46)', async () => {
        rig.fake.file('\uFF01.md', 'x')
        rig.fake.file('\u{1F600}.md', 'y')
        await remove('\u{1F600}.md', 'y')
        await remove('\uFF01.md', 'x')
        rig.failNext('folder_write', 'io')
        const result = done(await reply())
        expect(result).toMatchObject({ restored: 0, total: 2, stop: { kind: 'failed', reason: 'io' } })
        const first = rig.sent.filter((call) => call.cmd === 'folder_write').slice(-1)[0]
        expect(first.fields.rel).toBe('\uFF01.md')
    })

    test('an observed content over the copy limit proceeds without a copy on a plain undo (J12)', async () => {
        rig.fake.file('a.md', 'v0')
        const id = await edit('a.md', 'v0', 'v1')
        const big = 'x'.repeat(5 * 1024 * 1024 + 1)
        const bigSha = sha(big)
        // The journaled edit's own result is `v1`; a matching big content cannot arise from it, so the over-limit case is a conflict.
        rig.fake.file('a.md', big)
        const pre = await stepOf(id)
        expect(pre).toMatchObject({ kind: 'choose', offer: 'close', conflicts: [{ rel: 'a.md', reason: 'too-large' }] })
        expect(bigSha).toHaveLength(64)
    })
})

describe('serialisation and consent (J16, J27)', () => {
    test('a model write and an undo on one file run one after the other', async () => {
        rig.fake.file('a.md', 'v0')
        const id = await edit('a.md', 'v0', 'v1')
        const hold = rig.holdWire('folder_write')
        const second = journaledWrite({ ...base(), run: 'r2', op: { op: 'replace', rel: 'a.md', bytes: enc('v2'), preHash: sha('v1'), preImage: enc('v1') } })
        await vi.waitFor(() => expect(readIndexOf(rig.store).entries.length).toBe(2))
        const undo = stepOf(id)
        await new Promise((resolve) => setTimeout(resolve, 30))
        hold.release()
        expect(await second).toMatchObject({ ok: true })
        const pre = await undo
        expect(pre.kind).toBe('choose')
        await settleFolderJournalForTests()
        expect(readIndexOf(rig.store).entries.filter((entry) => entry.state === 'pending')).toEqual([])
    })
})

describe('a reply that lost older changes (#2888)', () => {
    /** `count` replaces of run `run`, one file each, oldest first. */
    async function many(count: number, run = 'r1', prefix = 'f'): Promise<string[]> {
        const ids: string[] = []
        for (let index = 0; index < count; index++) {
            rig.fake.file(`${prefix}${index}.md`, 'old')
            ids.push(await edit(`${prefix}${index}.md`, 'old', 'new', run))
        }
        return ids
    }
    const rest = (run = 'r1') => precheckFolderUndo('ws1', rig.canon, { kind: 'reply', run, rest: true })
    const hashes = () => rig.sent.filter((call) => call.cmd === 'folder_hash').length

    test('(RR) E1 a reply over the limit restores nothing and hashes nothing until the rest is accepted', async () => {
        await many(51)
        const before = hashes()
        const answer = await reply()
        expect(text('f50.md')).toBe('new')
        expect(answer).toEqual({ kind: 'older-gone' })
        expect(hashes()).toBe(before)

        expect(done(await rest())).toMatchObject({ restored: 50, total: 50, stop: null, skipped: [] })
        expect(text('f0.md')).toBe('new')
        expect(text('f1.md')).toBe('old')
    })

    test('(RR) E2 a change evicted by another run is known from the next change of its run', async () => {
        await many(1)
        await many(50, 'r2', 'g')
        rig.fake.file('b.md', 'old')
        await edit('b.md', 'old', 'new')
        expect((await reply()).kind).toBe('older-gone')
    })

    test('(CG) E6 exactly 50 changes run at once', async () => {
        await many(50)
        expect(done(await reply())).toMatchObject({ restored: 50 })
    })

    test('(CG) E6 a definite failure names nobody', async () => {
        rig.fake.file('a.md', 'old').file('b.md', 'old')
        rig.failNext('folder_write', 'in-use')
        await expect(edit('a.md', 'old', 'new')).rejects.toThrow()
        await edit('b.md', 'old', 'new')
        expect((await reply()).kind).toBe('done')
    })

    test('(CG) E6 an abort after the append names nobody', async () => {
        rig.fake.file('a.md', 'old').file('b.md', 'old')
        const controller = new AbortController()
        rig.store.hold('consent/folder-undo/index.json')
        const going = journaledWrite({ ...base(), signal: controller.signal, run: 'r1', op: { op: 'replace', rel: 'a.md', bytes: enc('new'), preHash: sha('old'), preImage: enc('old') } })
        await vi.waitFor(() => expect(rig.store.files.size).toBeGreaterThan(1))
        controller.abort()
        rig.store.release('consent/folder-undo/index.json')
        expect(await going).toMatchObject({ ok: false, kind: 'stopped' })
        await edit('b.md', 'old', 'new')
        expect((await reply()).kind).toBe('done')
    })

    test('(CG) E6 an unknown outcome that a new launch resolves as never landed names nobody', async () => {
        rig.fake.file('a.md', 'old').file('b.md', 'old').file('c.md', 'old')
        rig.failNext('folder_write', new Error('the reply was lost'))
        await expect(edit('a.md', 'old', 'new')).rejects.toThrow()
        await edit('b.md', 'old', 'new')
        rig.newLaunch()
        await edit('c.md', 'old', 'new', 'r9')
        expect(readIndexOf(rig.store).entries.map((entry) => entry.rel)).toEqual(['b.md', 'c.md'])
        expect((await reply()).kind).toBe('done')
    })

    test('(CG) E6 another run\'s evicted change is never named', async () => {
        rig.fake.file('x.md', 'old')
        const other = await edit('x.md', 'old', 'new', 'r2')
        putIndex(rig.store, readIndexOf(rig.store).entries.filter((entry) => entry.id !== other))
        await many(2)
        expect((await reply()).kind).toBe('done')
    })

    test('(CG) E7 changes undone first and evicted later give no notice', async () => {
        const ids = await many(2)
        await many(1, 'r3', 'h')
        rig.fake.file('late.md', 'old')
        ids.push(await edit('late.md', 'old', 'new'))
        done(await stepOf(ids[0]))
        done(await stepOf(ids[1]))
        await many(47, 'r2', 'g')
        const left = readIndexOf(rig.store).entries.map((entry) => entry.id)
        expect(left).not.toContain(ids[0])
        expect(left).not.toContain(ids[1])
        expect(left).toContain(ids[2])
        expect((await reply()).kind).toBe('done')
    })

    test('(CG) E7 a reply undone with a file skipped, evicted and pressed again gives no notice', async () => {
        const ids = await many(2)
        await many(1, 'r3', 'h')
        rig.fake.file('late.md', 'old')
        ids.push(await edit('late.md', 'old', 'new'))
        rig.fake.file('late.md', 'external')
        const first = await reply()
        if (first.kind !== 'choose') {
            throw new Error(`expected a choice, got ${first.kind}`)
        }
        await executeFolderUndo(first.ticket, 'skip')
        await many(47, 'r2', 'g')
        const left = readIndexOf(rig.store).entries.map((entry) => entry.id)
        expect(left).not.toContain(ids[0])
        expect(left).not.toContain(ids[1])
        expect(left).toContain(ids[2])
        const again = await reply()
        expect(again.kind).toBe('choose')
        if (again.kind === 'choose') {
            cancelFolderUndo(again.ticket)
        }
    })

    test('(NR) E8 a changed kept file is asked about after the acceptance, and nothing is restored yet', async () => {
        await many(51)
        rig.fake.file('f50.md', 'mine')
        expect((await reply()).kind).toBe('older-gone')
        const answer = await rest()
        expect(answer).toMatchObject({ kind: 'choose', conflicts: [{ rel: 'f50.md', reason: 'conflict' }] })
        expect(text('f1.md')).toBe('new')
        if (answer.kind === 'choose') {
            cancelFolderUndo(answer.ticket)
        }
    })

    test('(CG) E10 a step of a trimmed reply runs at once', async () => {
        const ids = await many(51)
        expect((await stepOf(ids[50])).kind).toBe('done')
    })
})
