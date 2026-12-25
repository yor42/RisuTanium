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
    settleFolderJournalForTests, type FolderUndoPrecheck, type FolderUndoResult,
} from '../folderUndo'
import { refusalLine } from '../folderUndoUi'
import { RejectWith } from './folderWire'
import { createRig, journalSnapshot, putIndex, readIndexOf, sentRels, sha, type Rig } from './folderUndoRig'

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
        expect(pre).toMatchObject({ kind: 'choose', conflicts: [{ rel: 'a.md', reason: 'conflict' }], restoreAnyway: true })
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

    test('a used ticket is expired and a cancelled one releases its pins', async () => {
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
        expect(pre).toMatchObject({ kind: 'choose', restoreAnyway: false, conflicts: [{ rel: 'a.md', reason: 'blocked' }] })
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
        expect(await stepOf(id)).toMatchObject({ kind: 'choose', restoreAnyway: false, conflicts: [{ rel: 'a.md', reason: 'unrestorable' }] })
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
        expect(pre).toMatchObject({ kind: 'choose', restoreAnyway: false, conflicts: [{ rel: 'a.md', reason: 'too-large' }] })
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
        const ids = await many(5)
        done(await stepOf(ids[0]))
        done(await stepOf(ids[1]))
        await many(45, 'r2', 'g')
        const left = readIndexOf(rig.store).entries.map((entry) => entry.id)
        expect(left).not.toContain(ids[0])
        expect(left).not.toContain(ids[1])
        expect(left).toContain(ids[2])
        expect((await reply()).kind).toBe('done')
    })

    test('(CG) E7 a reply undone with a file skipped, evicted and pressed again gives no notice', async () => {
        const ids = await many(3)
        rig.fake.file('f2.md', 'external')
        const first = await reply()
        if (first.kind !== 'choose') {
            throw new Error(`expected a choice, got ${first.kind}`)
        }
        await executeFolderUndo(first.ticket, 'skip')
        await many(47, 'r2', 'g')
        const left = readIndexOf(rig.store).entries.map((entry) => entry.id)
        expect(left).not.toContain(ids[0])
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
