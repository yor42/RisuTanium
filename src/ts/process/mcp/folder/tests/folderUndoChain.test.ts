// @vitest-environment happy-dom
/**
 * Pending resolution, stops and chains of the folder undo (#1269, T6-3b): the rows J12, J17, J21-J38, J40, J41 and J43 over
 * the stateful write fake at the invoke wire, with the real consent, backend and journal. The write fake and the rig's
 * `folder_list` and `folder_read_many` answers are test-local emulations of the native shapes; a pass here is not evidence
 * about native behaviour (the fixture rows pin the fake's `folder_hash` to Rust). Synthetic data only.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { resetPageStorageModeForTests, setPageStorageMode } from 'src/ts/storage/pageStorageMode'
import type { ByteStore } from 'src/ts/storage/store/contract'
import {
    cancelFolderUndo, executeFolderUndo, folderJournalAtBoot, folderRootKey, journaledWrite, listFolderUndo, precheckFolderUndo,
    replyUndoAvailable, settleFolderJournalForTests, type FolderUndoPrecheck, type FolderUndoResult, type JournaledWriteInput,
} from '../folderUndo'
import { FOLDER_UNDO_BLOB_PREFIX, FOLDER_UNDO_INDEX_KEY } from '../folderUndoPlan'
import { RejectWith } from './folderWire'
import { createRig, entryOf, indexDroppedBeforeBlob, journalOps, putIndex, readIndexOf, sha, type Rig } from './folderUndoRig'

const h = vi.hoisted(() => ({ store: null as ByteStore | null }))

vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async () => h.store }))
vi.mock('src/ts/stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: 0 } }))
vi.mock('../../toolAudit', () => ({ appendAudit: () => { } }))

const enc = (text: string) => new TextEncoder().encode(text)
let rig: Rig
const ops = journalOps(() => rig)

beforeEach(async () => {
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

const MIB = 1024 * 1024
const MUTATING = ['folder_write', 'folder_delete', 'folder_move']
/** The write-side commands sent since `from` (an index into `rig.sent`). */
const mutationsSince = (from: number) => rig.sent.slice(from).filter((call) => MUTATING.includes(call.cmd))
const removeTemps = () => rig.sent.filter((call) => call.cmd === 'folder_remove_temp')
const blobKeys = () => [...rig.store.files.keys()].filter((key) => key.startsWith(FOLDER_UNDO_BLOB_PREFIX))
const boot = async () => {
    await folderJournalAtBoot({ desktop: () => true })
    await settleFolderJournalForTests()
}
const input = (op: JournaledWriteInput['op']): JournaledWriteInput => ({
    ws: 'ws1', conv: 'c1', run: 'r1', canon: rig.canon, undo: 'keep', signal: new AbortController().signal, op,
})
const replaceOp = (rel: string, from: string, to: string): JournaledWriteInput['op'] => ({ op: 'replace', rel, bytes: enc(to), preHash: sha(from), preImage: enc(from) })

let tokenCounter = 0
/** A change the user makes outside the model: the file at `rel` (holding `text`) is deleted. */
function externalDelete(rel: string, text: string): void {
    const token = (++tokenCounter).toString(16).padStart(16, '0')
    const answer = rig.fake.reply('folder_delete', { root: rig.canon, rel, expectPreHash: sha(text), token })
    if (answer instanceof RejectWith) {
        throw new Error(`the external delete was refused: ${String(answer.value)}`)
    }
}

/** A write whose Rust call is lost before the fake: its entry stays pending with its temp name, the file unchanged. */
async function lostWrite(rel: string, from: string, to: string) {
    rig.failNext('folder_write', new Error('the reply was lost'))
    const result = await journaledWrite(input(replaceOp(rel, from, to)))
    expect(result).toMatchObject({ ok: false, kind: 'unknown' })
    const entry = readIndexOf(rig.store).entries.find((candidate) => candidate.rel === rel && candidate.state === 'pending')
    if (!entry) {
        throw new Error('the lost write left no pending entry')
    }
    return entry
}

function choose(pre: FolderUndoPrecheck) {
    if (pre.kind !== 'choose') {
        throw new Error(`expected choose, got ${JSON.stringify(pre)}`)
    }
    return pre
}
async function chosen(pre: FolderUndoPrecheck, choice: 'restore-anyway' | 'skip'): Promise<FolderUndoResult> {
    const result = await executeFolderUndo(choose(pre).ticket, choice)
    if ('refused' in result) {
        throw new Error(`refused: ${result.refused}`)
    }
    return result
}

describe('the reply undo is offered only when a step of the reply is undoable', () => {
    test('a reply whose only step is a delete with no kept copy has no reply undo', async () => {
        const rootKey = await folderRootKey(rig.canon)
        putIndex(rig.store, [entryOf({ op: 'delete', rel: 'big.txt', rootKey, preKey: null })])
        expect(await replyUndoAvailable('ws1', rig.canon, 'r1')).toBe(false)
    })

    test('a reply whose only step has a copy the store cannot read has no reply undo', async () => {
        const rootKey = await folderRootKey(rig.canon)
        putIndex(rig.store, [entryOf({ op: 'delete', rel: 'a.md', rootKey, preKey: `${FOLDER_UNDO_BLOB_PREFIX}missing`, preHash: sha('v0') })])
        expect(await replyUndoAvailable('ws1', rig.canon, 'r1')).toBe(false)
    })

    test('a no-copy delete next to a restorable edit keeps the reply undo', async () => {
        const rootKey = await folderRootKey(rig.canon)
        const kept = entryOf({ op: 'replace', rel: 'a.md', rootKey, preKey: `${FOLDER_UNDO_BLOB_PREFIX}kept`, preHash: sha('v0'), postHash: sha('v1') })
        rig.store.files.set(kept.preKey as string, enc('v0'))
        putIndex(rig.store, [kept, entryOf({ op: 'delete', rel: 'big.txt', rootKey, preKey: null })])
        expect(await replyUndoAvailable('ws1', rig.canon, 'r1')).toBe(true)
    })
})

describe('an over-limit current content on a plain undo (J12)', () => {
    test('a matching over-limit file proceeds without a copy and names the path', async () => {
        // The write path refuses a body this large, so the matching file is seeded: the user's own big file is the step's result.
        const big = 'x'.repeat(5 * MIB + 1)
        rig.fake.file('a.md', big)
        const seeded = entryOf({
            op: 'replace', rel: 'a.md', rootKey: await folderRootKey(rig.canon), preKey: `${FOLDER_UNDO_BLOB_PREFIX}seeded`,
            preHash: sha('v0'), postHash: sha(big), size: 2,
        })
        rig.store.files.set(seeded.preKey as string, enc('v0'))
        putIndex(rig.store, [seeded])
        const id = seeded.id
        const reads = rig.sent.filter((call) => call.cmd === 'folder_read_many').length
        const result = ops.done(await ops.stepOf(id))
        expect(result).toEqual({ restored: 1, total: 1, stop: null, skipped: [], noCopy: ['a.md'] })
        expect(ops.text('a.md')).toBe('v0')
        expect(rig.sent.filter((call) => call.cmd === 'folder_read_many').length).toBe(reads)
        const undo = readIndexOf(rig.store).entries.find((entry) => entry.undoOf !== undefined)
        expect(undo).toMatchObject({ preKey: null, size: 0, preHash: sha(big), state: 'done' })
    })

    test('in a reply with two conflicts the over-limit one is skip-only and restore anyway restores the other', async () => {
        rig.fake.file('a.md', 'a0')
        rig.fake.file('b.md', 'b0')
        await ops.edit('a.md', 'a0', 'a1')
        await ops.edit('b.md', 'b0', 'b1')
        rig.fake.file('a.md', 'x'.repeat(5 * MIB + 1))
        rig.fake.file('b.md', 'external')
        const pre = choose(await ops.reply())
        expect(pre.conflicts).toEqual(expect.arrayContaining([{ rel: 'a.md', reason: 'too-large' }, { rel: 'b.md', reason: 'conflict' }]))
        expect(pre.offer).toBe('restore-or-skip')
        const result = await chosen(pre, 'restore-anyway')
        expect(result).toMatchObject({ restored: 1, total: 1, stop: null, skipped: [{ rel: 'a.md', reason: 'too-large' }] })
        expect(ops.text('b.md')).toBe('b0')
        expect(ops.text('a.md')).toHaveLength(5 * MIB + 1)
    })
})

describe('pending resolution (J17)', () => {
    test('(a) a done state promotes the entry and lists it', async () => {
        rig.fake.file('a.md', 'v0')
        rig.fake.commitThenReject('outcome-unknown')
        expect(await journaledWrite(input(replaceOp('a.md', 'v0', 'v1')))).toMatchObject({ ok: false, kind: 'unknown' })
        expect((await listFolderUndo('ws1', rig.canon)).items).toEqual([])
        rig.newLaunch()
        await boot()
        expect(readIndexOf(rig.store).entries.map((entry) => entry.state)).toEqual(['done'])
        expect((await listFolderUndo('ws1', rig.canon)).items).toHaveLength(1)
        expect(removeTemps()).toEqual([])
    })

    test('(b) a pre state removes the entry and its copy and removes the temp with a fresh token', async () => {
        rig.fake.file('a.md', 'v0')
        const entry = await lostWrite('a.md', 'v0', 'v1')
        rig.newLaunch()
        await boot()
        expect(readIndexOf(rig.store).entries).toEqual([])
        expect(blobKeys()).toEqual([])
        expect(removeTemps()).toHaveLength(1)
        const call = removeTemps()[0].fields
        expect(call).toMatchObject({ dir: '', tmp: entry.tmp })
        expect(String(call.token)).toMatch(/^[0-9a-f]{16}$/)
        expect(call.token).not.toBe(String(entry.tmp).slice('.rt-'.length, -'.tmp'.length))
        expect(ops.text('a.md')).toBe('v0')
        expect(indexDroppedBeforeBlob(rig.store.log)).toBe(true)
    })

    test('(c) neither state becomes done and removes nothing', async () => {
        rig.fake.file('a.md', 'v0')
        await lostWrite('a.md', 'v0', 'v1')
        rig.fake.file('a.md', 'external')
        rig.newLaunch()
        await boot()
        const entries = readIndexOf(rig.store).entries
        expect(entries.map((entry) => entry.state)).toEqual(['done'])
        expect(blobKeys()).toHaveLength(1)
        expect(removeTemps()).toEqual([])
    })

    test('(d) an unbound root stays pending and unlisted, and a root that is missing at boot resolves at a later use', async () => {
        rig.fake.file('a.md', 'v0')
        await lostWrite('a.md', 'v0', 'v1')
        const { unbindFolder } = await import('../folderConsent')
        await unbindFolder('ws1')
        rig.newLaunch()
        await boot()
        expect(readIndexOf(rig.store).entries.map((entry) => entry.state)).toEqual(['pending'])
        await rig.bind()
        expect((await listFolderUndo('ws1', rig.canon)).items).toEqual([])
        rig.rootMissing(true)
        await boot()
        expect(readIndexOf(rig.store).entries.map((entry) => entry.state)).toEqual(['pending'])
        rig.rootMissing(false)
        await boot()
        expect(readIndexOf(rig.store).entries).toEqual([])
        expect(removeTemps()).toHaveLength(1)
    })

    test('(e) delete and move entries in their pre state are removed without a temp call', async () => {
        rig.fake.file('a.md', 'v0')
        rig.fake.file('m.md', 'mv')
        rig.failNext('folder_delete', new Error('the reply was lost'))
        expect(await journaledWrite(input({ op: 'delete', rel: 'a.md', preHash: sha('v0'), preImage: enc('v0') }))).toMatchObject({ kind: 'unknown' })
        rig.failNext('folder_move', new Error('the reply was lost'))
        expect(await journaledWrite(input({ op: 'move', rel: 'm.md', to: 'm2.md', preHash: sha('mv'), preImage: enc('mv') }))).toMatchObject({ kind: 'unknown' })
        expect(readIndexOf(rig.store).entries.map((entry) => [entry.op, entry.tmp])).toEqual([['delete', null], ['move', null]])
        rig.newLaunch()
        await boot()
        expect(readIndexOf(rig.store).entries).toEqual([])
        expect(removeTemps()).toEqual([])
    })

    test('(f) a lazy pass that aborted leaves this launch\'s in-flight entry alone at the next write', async () => {
        rig.fake.file('a.md', 'v0')
        rig.fake.file('b.md', 'b0')
        rig.failNext('folder_check_root', 'io')
        rig.failNext('folder_write', new Error('the reply was lost'))
        expect(await journaledWrite(input(replaceOp('a.md', 'v0', 'v1')))).toMatchObject({ ok: false, kind: 'unknown' })
        expect(await journaledWrite(input(replaceOp('b.md', 'b0', 'b1')))).toMatchObject({ ok: true })
        await settleFolderJournalForTests()
        const states = readIndexOf(rig.store).entries.map((entry) => [entry.rel, entry.state])
        expect(states).toEqual([['a.md', 'pending'], ['b.md', 'done']])
        expect(removeTemps()).toEqual([])
    })

    test('(g) an aborted lazy pass does not refuse the write, and the root resolves at the next one', async () => {
        rig.fake.file('a.md', 'v0')
        rig.fake.file('b.md', 'b0')
        rig.fake.file('c.md', 'c0')
        const stale = await lostWrite('a.md', 'v0', 'v1')
        rig.newLaunch()
        rig.failNext('folder_check_root', 'io')
        expect(await journaledWrite(input(replaceOp('b.md', 'b0', 'b1')))).toMatchObject({ ok: true })
        await settleFolderJournalForTests()
        expect(readIndexOf(rig.store).entries.find((entry) => entry.id === stale.id)?.state).toBe('pending')
        expect(await journaledWrite(input(replaceOp('c.md', 'c0', 'c1')))).toMatchObject({ ok: true })
        await settleFolderJournalForTests()
        expect(readIndexOf(rig.store).entries.some((entry) => entry.id === stale.id)).toBe(false)
        expect(removeTemps()).toHaveLength(1)
    })

    test.each(['io', 'root-missing', 'not-consented'])('(h) a hash that answers %s aborts the pass: the pre-state entry stays pending with its temp until a later pass', async (code) => {
        rig.fake.file('a.md', 'v0')
        const entry = await lostWrite('a.md', 'v0', 'v1')
        rig.newLaunch()
        rig.failNext('folder_hash', code)
        await boot()
        expect(readIndexOf(rig.store).entries.map((candidate) => [candidate.id, candidate.state])).toEqual([[entry.id, 'pending']])
        expect(blobKeys()).toHaveLength(1)
        expect(removeTemps()).toEqual([])
        await boot()
        expect(readIndexOf(rig.store).entries).toEqual([])
        expect(blobKeys()).toEqual([])
        expect(removeTemps()).toHaveLength(1)
        expect(removeTemps()[0].fields).toMatchObject({ dir: '', tmp: entry.tmp })
    })
})

describe('a stop inside a plan (J21)', () => {
    test('a copy write that fails stops with copy-failed and keeps the restored files', async () => {
        rig.fake.file('a.md', 'v0')
        rig.fake.file('b.md', 'v0')
        await ops.edit('a.md', 'v0', 'v1')
        await ops.edit('b.md', 'v0', 'v1')
        const write = rig.store.write.bind(rig.store)
        let blobWrites = 0
        rig.store.write = async (key, bytes, condition) => {
            if (key.startsWith(FOLDER_UNDO_BLOB_PREFIX) && ++blobWrites === 2) {
                throw new Error('disk full')
            }
            return await write(key, bytes, condition)
        }
        const result = ops.done(await ops.reply())
        expect(result).toMatchObject({ restored: 1, total: 2, stop: { kind: 'failed', rel: 'b.md', reason: 'copy-failed' } })
        expect([ops.text('a.md'), ops.text('b.md')]).toEqual(['v0', 'v1'])
    })

    test('an op answering in-use stops with in-use and keeps the restored files', async () => {
        rig.fake.file('a.md', 'v0')
        rig.fake.file('b.md', 'v0')
        await ops.edit('a.md', 'v0', 'v1')
        await ops.edit('b.md', 'v0', 'v1')
        let writes = 0
        const inner = rig.fw.reply
        rig.fw.reply = (cmd, args, options) => cmd === 'folder_write' && ++writes === 1 ? new RejectWith('in-use') : inner(cmd, args, options)
        const result = ops.done(await ops.reply())
        expect(result).toMatchObject({ restored: 0, total: 2, stop: { kind: 'failed', rel: 'a.md', reason: 'in-use' } })
        expect([ops.text('a.md'), ops.text('b.md')]).toEqual(['v1', 'v1'])
        await settleFolderJournalForTests()
        expect(readIndexOf(rig.store).entries.filter((entry) => entry.state === 'pending')).toEqual([])
    })
})

describe('chains over one file (J22, J24)', () => {
    test('(J22) two edits of one file undo with one replace expecting the newest hash', async () => {
        rig.fake.file('a.md', 'v0')
        const first = await ops.edit('a.md', 'v0', 'v1')
        const second = await ops.edit('a.md', 'v1', 'v2')
        const from = rig.sent.length
        const result = ops.done(await ops.reply())
        expect(result).toMatchObject({ restored: 1, total: 1, stop: null })
        const sent = mutationsSince(from)
        expect(sent).toHaveLength(1)
        expect(sent[0]).toMatchObject({ cmd: 'folder_write', fields: { rel: 'a.md', expectPreHash: sha('v2'), size: 2 } })
        expect(ops.text('a.md')).toBe('v0')
        const undo = readIndexOf(rig.store).entries.filter((entry) => entry.undoOf !== undefined)
        expect(undo).toHaveLength(1)
        expect([...(undo[0].undoOf ?? [])].sort()).toEqual([first, second].sort())
    })

    test('(J22 variant) undoing step 2 alone, then the reply, reverses only step 1', async () => {
        rig.fake.file('a.md', 'v0')
        await ops.edit('a.md', 'v0', 'v1')
        const second = await ops.edit('a.md', 'v1', 'v2')
        let from = rig.sent.length
        ops.done(await ops.stepOf(second))
        expect(mutationsSince(from)).toMatchObject([{ cmd: 'folder_write', fields: { rel: 'a.md', expectPreHash: sha('v2') } }])
        expect(ops.text('a.md')).toBe('v1')
        from = rig.sent.length
        expect(ops.done(await ops.reply())).toMatchObject({ restored: 1, total: 1, stop: null })
        expect(mutationsSince(from)).toMatchObject([{ cmd: 'folder_write', fields: { rel: 'a.md', expectPreHash: sha('v1') } }])
        expect(ops.text('a.md')).toBe('v0')
    })

    test('(J24a) a create then a delete of one file undoes with no mutation and a mark, and the reply is then empty', async () => {
        await ops.create('c.md', 'x')
        await ops.remove('c.md', 'x')
        const from = rig.sent.length
        expect(ops.done(await ops.reply())).toMatchObject({ restored: 1, total: 1, stop: null })
        expect(mutationsSince(from)).toEqual([])
        expect(readIndexOf(rig.store).entries.filter((entry) => entry.op === 'mark')).toHaveLength(1)
        expect(await ops.reply()).toEqual({ kind: 'refused', reason: 'empty-scope' })
    })

    test('(J24b) a create then an edit of one file undoes with one delete expecting the edited hash', async () => {
        await ops.create('c.md', 'x')
        await ops.edit('c.md', 'x', 'y')
        const from = rig.sent.length
        expect(ops.done(await ops.reply())).toMatchObject({ restored: 1, total: 1, stop: null })
        expect(mutationsSince(from)).toMatchObject([{ cmd: 'folder_delete', fields: { rel: 'c.md', expectPreHash: sha('y') } }])
        expect(ops.text('c.md')).toBeUndefined()
    })
})

describe('chains with moves (J23, J32, J33)', () => {
    test('(J23a) a move then an edit of the destination: a create of the move\'s pre-image, then a delete', async () => {
        rig.fake.file('a.md', 'A')
        await ops.move('a.md', 'b.md', 'A')
        await ops.edit('b.md', 'A', 'A2')
        const from = rig.sent.length
        expect(ops.done(await ops.reply())).toMatchObject({ restored: 2, total: 2, stop: null })
        expect(mutationsSince(from).map((call) => [call.cmd, call.fields.rel, call.fields.expectPreHash])).toEqual([
            ['folder_write', 'a.md', 'absent'], ['folder_delete', 'b.md', sha('A2')],
        ])
        expect([ops.text('a.md'), ops.text('b.md')]).toEqual(['A', undefined])
    })

    test('(J23b) an edit then a move: the create carries the edit\'s pre-image', async () => {
        rig.fake.file('a.md', 'H0')
        await ops.edit('a.md', 'H0', 'H1')
        await ops.move('a.md', 'b.md', 'H1')
        expect(ops.done(await ops.reply())).toMatchObject({ restored: 2, total: 2, stop: null })
        expect([ops.text('a.md'), ops.text('b.md')]).toEqual(['H0', undefined])
    })

    test('(J32) a move chain a to b to c creates a, deletes c and leaves b alone', async () => {
        rig.fake.file('a.md', 'A')
        await ops.move('a.md', 'b.md', 'A')
        await ops.move('b.md', 'c.md', 'A')
        const from = rig.sent.length
        expect(ops.done(await ops.reply())).toMatchObject({ restored: 3, total: 3, stop: null })
        const sent = mutationsSince(from)
        expect(sent.map((call) => [call.cmd, call.fields.rel])).toEqual([['folder_write', 'a.md'], ['folder_delete', 'c.md']])
        expect([ops.text('a.md'), ops.text('b.md'), ops.text('c.md')]).toEqual(['A', undefined, undefined])
    })

    test('(J32) a swap through a temp name makes two replaces and no call on the temp name', async () => {
        rig.fake.file('a.md', 'A')
        rig.fake.file('b.md', 'B')
        await ops.move('a.md', 't.md', 'A')
        await ops.move('b.md', 'a.md', 'B')
        await ops.move('t.md', 'b.md', 'A')
        const from = rig.sent.length
        expect(ops.done(await ops.reply())).toMatchObject({ restored: 3, total: 3, stop: null })
        const sent = mutationsSince(from)
        expect(sent.map((call) => [call.cmd, call.fields.rel])).toEqual([['folder_write', 'a.md'], ['folder_write', 'b.md']])
        expect([ops.text('a.md'), ops.text('b.md'), ops.text('t.md')]).toEqual(['A', 'B', undefined])
    })

    test('(J33) a move\'s undo that stops halfway leaves the second reply only the delete', async () => {
        rig.fake.file('a.md', 'A')
        await ops.move('a.md', 'b.md', 'A')
        rig.failNext('folder_delete', 'in-use')
        const result = ops.done(await ops.reply())
        expect(result).toMatchObject({ restored: 1, total: 2, stop: { kind: 'failed', rel: 'b.md', reason: 'in-use' } })
        expect([ops.text('a.md'), ops.text('b.md')]).toEqual(['A', 'A'])
        const from = rig.sent.length
        expect(ops.done(await ops.reply())).toMatchObject({ restored: 1, total: 1, stop: null })
        expect(mutationsSince(from).map((call) => [call.cmd, call.fields.rel])).toEqual([['folder_delete', 'b.md']])
        expect(ops.text('b.md')).toBeUndefined()
    })

    test('(J33 variant) a failed create issues no delete', async () => {
        rig.fake.file('a.md', 'A')
        await ops.move('a.md', 'b.md', 'A')
        const from = rig.sent.length
        rig.failNext('folder_write', 'io')
        expect(ops.done(await ops.reply())).toMatchObject({ restored: 0, total: 2, stop: { kind: 'failed', reason: 'io' } })
        expect(mutationsSince(from).filter((call) => call.cmd === 'folder_delete')).toEqual([])
        expect(ops.text('b.md')).toBe('A')
    })

    test('(J33 second variant) a failed create of the moved file issues no replace of the file it overwrote', async () => {
        rig.fake.file('a.md', 'H9')
        rig.fake.file('z.md', 'H')
        await ops.remove('a.md', 'H9')
        await ops.move('z.md', 'a.md', 'H')
        const from = rig.sent.length
        rig.failNext('folder_write', 'io')
        const result = ops.done(await ops.reply())
        expect(result).toMatchObject({ restored: 0, total: 2, stop: { kind: 'failed', rel: 'z.md', reason: 'io' } })
        expect(mutationsSince(from).map((call) => call.fields.rel)).toEqual(['z.md'])
        expect(ops.text('a.md')).toBe('H')
    })
})

describe('conflicts in chains (J25, J26, J27)', () => {
    async function conflictedChain() {
        rig.fake.file('a.md', 'H0')
        rig.fake.file('b.md', 'b0')
        const first = await ops.edit('a.md', 'H0', 'H1')
        const second = await ops.edit('a.md', 'H1', 'H2')
        await ops.edit('b.md', 'b0', 'b1')
        rig.fake.file('a.md', 'H3')
        return { first, second }
    }

    test('(J25) skip leaves both steps on the path and restores the rest; a later reply lists the path again', async () => {
        const { first, second } = await conflictedChain()
        const pre = choose(await ops.reply())
        expect(pre.conflicts).toEqual([{ rel: 'a.md', reason: 'conflict' }])
        const from = rig.sent.length
        const result = await chosen(pre, 'skip')
        expect(result).toMatchObject({ restored: 1, total: 1, stop: null, skipped: [{ rel: 'a.md', reason: 'chained' }] })
        expect(mutationsSince(from).map((call) => call.fields.rel)).toEqual(['b.md'])
        expect([ops.text('a.md'), ops.text('b.md')]).toEqual(['H3', 'b0'])
        const again = choose(await ops.reply())
        expect(again.conflicts).toEqual([{ rel: 'a.md', reason: 'conflict' }])
        expect(await chosen(again, 'restore-anyway')).toMatchObject({ restored: 1, total: 1, stop: null })
        const undo = readIndexOf(rig.store).entries.filter((entry) => entry.undoOf !== undefined && entry.rel === 'a.md')
        expect([...(undo[0].undoOf ?? [])].sort()).toEqual([first, second].sort())
    })

    test('(J25) restore anyway makes one replace expecting the external hash, journaled first', async () => {
        await conflictedChain()
        const from = rig.sent.length
        const result = await chosen(choose(await ops.reply()), 'restore-anyway')
        expect(result).toMatchObject({ restored: 2, total: 2, stop: null })
        expect(mutationsSince(from).filter((call) => call.fields.rel === 'a.md')).toMatchObject([{ cmd: 'folder_write', fields: { expectPreHash: sha('H3') } }])
        const undo = readIndexOf(rig.store).entries.find((entry) => entry.rel === 'a.md' && entry.undoOf !== undefined)
        expect(undo).toMatchObject({ preHash: sha('H3'), state: 'done' })
        expect(rig.store.files.get(undo?.preKey as string)).toEqual(enc('H3'))
        expect([ops.text('a.md'), ops.text('b.md')]).toEqual(['H0', 'b0'])
    })

    test('(J26) a path that changes after the pre-check stops with changed and writes nothing for it', async () => {
        rig.fake.file('a.md', 'a0')
        rig.fake.file('b.md', 'b0')
        await ops.edit('b.md', 'b0', 'b1')
        await ops.edit('b.md', 'b1', 'b2')
        await ops.edit('a.md', 'a0', 'a1')
        const inner = rig.fw.reply
        rig.fw.reply = (cmd, args, options) => {
            const answer = inner(cmd, args, options)
            if (cmd === 'folder_write' && rig.sent.filter((call) => call.cmd === 'folder_write').length === 4) {
                rig.fake.file('b.md', 'changed meanwhile')
            }
            return answer
        }
        const result = ops.done(await ops.reply())
        expect(result).toMatchObject({ restored: 1, total: 2, stop: { kind: 'changed', rel: 'b.md' } })
        expect([ops.text('a.md'), ops.text('b.md')]).toEqual(['a0', 'changed meanwhile'])
        await settleFolderJournalForTests()
        expect(readIndexOf(rig.store).entries.filter((entry) => entry.state === 'pending')).toEqual([])
    })

    test('(J27) a pending resolution and a write on one root both finish, and no backend call happens inside a journal write', async () => {
        rig.fake.file('a.md', 'v0')
        rig.fake.file('b.md', 'b0')
        await lostWrite('a.md', 'v0', 'v1')
        rig.newLaunch()
        const write = rig.store.write.bind(rig.store)
        const overlaps: number[] = []
        rig.store.write = async (key, bytes, condition) => {
            const before = rig.sent.length
            const result = await write(key, bytes, condition)
            overlaps.push(rig.sent.length - before)
            return result
        }
        const results = await Promise.all([
            folderJournalAtBoot({ desktop: () => true }),
            journaledWrite(input(replaceOp('b.md', 'b0', 'b1'))),
        ])
        expect(results[1]).toMatchObject({ ok: true })
        await settleFolderJournalForTests()
        expect(readIndexOf(rig.store).entries.map((entry) => [entry.rel, entry.state])).toEqual([['b.md', 'done']])
        expect(overlaps.length).toBeGreaterThan(0)
        expect(overlaps.every((count) => count === 0)).toBe(true)
    })
})

describe('conflicting moves and interior breaks (J28-J31)', () => {
    test('(J28) edit, move, then an external edit of the destination: restore anyway creates the source and deletes the edited file', async () => {
        rig.fake.file('a.md', 'H0')
        await ops.edit('a.md', 'H0', 'H1')
        await ops.move('a.md', 'b.md', 'H1')
        rig.fake.file('b.md', 'H5')
        const pre = choose(await ops.reply())
        expect(pre.conflicts).toEqual([{ rel: 'b.md', reason: 'conflict' }])
        const from = rig.sent.length
        const result = await chosen(pre, 'restore-anyway')
        expect(result).toMatchObject({ restored: 2, total: 2, stop: null })
        expect(mutationsSince(from).map((call) => [call.cmd, call.fields.rel, call.fields.expectPreHash])).toEqual([
            ['folder_write', 'a.md', 'absent'], ['folder_delete', 'b.md', sha('H5')],
        ])
        const undo = readIndexOf(rig.store).entries.find((entry) => entry.rel === 'b.md' && entry.undoOf !== undefined)
        expect(undo).toMatchObject({ preHash: sha('H5'), state: 'done' })
        expect(rig.store.files.get(undo?.preKey as string)).toEqual(enc('H5'))
        expect([ops.text('a.md'), ops.text('b.md')]).toEqual(['H0', undefined])
    })

    test('(J29a) a conflicting move whose source is now occupied is replaced and the destination deleted', async () => {
        rig.fake.file('a.md', 'A')
        await ops.move('a.md', 'b.md', 'A')
        rig.fake.file('a.md', 'H7')
        const pre = choose(await ops.reply())
        expect(pre.conflicts).toEqual([{ rel: 'a.md', reason: 'conflict' }])
        const from = rig.sent.length
        const result = await chosen(pre, 'restore-anyway')
        expect(result).toMatchObject({ restored: 2, total: 2, stop: null, skipped: [] })
        expect(mutationsSince(from).map((call) => [call.cmd, call.fields.rel, call.fields.expectPreHash])).toEqual([
            ['folder_write', 'a.md', sha('H7')], ['folder_delete', 'b.md', sha('A')],
        ])
        const undo = readIndexOf(rig.store).entries.find((entry) => entry.rel === 'a.md' && entry.undoOf !== undefined)
        expect(rig.store.files.get(undo?.preKey as string)).toEqual(enc('H7'))
        expect([ops.text('a.md'), ops.text('b.md')]).toEqual(['A', undefined])
    })

    test('(J29b) a conflicting move whose destination was deleted creates the source and marks the destination', async () => {
        rig.fake.file('a.md', 'A')
        await ops.move('a.md', 'b.md', 'A')
        externalDelete('b.md', 'A')
        const pre = choose(await ops.reply())
        expect(pre.conflicts).toEqual([{ rel: 'b.md', reason: 'conflict' }])
        const from = rig.sent.length
        const result = await chosen(pre, 'restore-anyway')
        expect(result).toMatchObject({ restored: 2, total: 2, stop: null })
        expect(mutationsSince(from).map((call) => [call.cmd, call.fields.rel])).toEqual([['folder_write', 'a.md']])
        expect(readIndexOf(rig.store).entries.filter((entry) => entry.op === 'mark').map((entry) => entry.rel)).toEqual(['b.md'])
    })

    test('(J30) a conflicting create whose file is already gone is marked, counted, and not listed again', async () => {
        rig.fake.file('a.md', 'a0')
        await ops.create('c.md', 'x')
        await ops.edit('a.md', 'a0', 'a1')
        externalDelete('c.md', 'x')
        const pre = choose(await ops.reply())
        expect(pre.conflicts).toEqual([{ rel: 'c.md', reason: 'conflict' }])
        const from = rig.sent.length
        const result = await chosen(pre, 'restore-anyway')
        expect(result).toMatchObject({ restored: 2, total: 2, stop: null })
        expect(mutationsSince(from).map((call) => call.fields.rel)).toEqual(['a.md'])
        expect(readIndexOf(rig.store).entries.filter((entry) => entry.op === 'mark').map((entry) => entry.rel)).toEqual(['c.md'])
        expect(await ops.reply()).toEqual({ kind: 'refused', reason: 'empty-scope' })
    })

    async function interiorBreak() {
        rig.fake.file('a.md', 'H0')
        await ops.edit('a.md', 'H0', 'H1')
        rig.fake.file('a.md', 'H5')
        return { second: await ops.edit('a.md', 'H5', 'H6') }
    }

    test('(J31) skip undoes the newest step with its own pre-image and a later reply lists the older step', async () => {
        const { second } = await interiorBreak()
        const pre = choose(await ops.reply())
        expect(pre.conflicts).toEqual([{ rel: 'a.md', reason: 'conflict' }])
        const from = rig.sent.length
        const result = await chosen(pre, 'skip')
        expect(result).toMatchObject({ restored: 1, total: 1, stop: null, skipped: [] })
        expect(mutationsSince(from)).toMatchObject([{ cmd: 'folder_write', fields: { rel: 'a.md', expectPreHash: sha('H6') } }])
        expect(ops.text('a.md')).toBe('H5')
        const undo = readIndexOf(rig.store).entries.find((entry) => entry.undoOf !== undefined)
        expect(undo?.undoOf).toEqual([second])
        expect(choose(await ops.reply()).conflicts).toEqual([{ rel: 'a.md', reason: 'conflict' }])
    })

    test('(J31) restore anyway makes one replace with the oldest pre-image, the newest content journaled first', async () => {
        await interiorBreak()
        const from = rig.sent.length
        const result = await chosen(choose(await ops.reply()), 'restore-anyway')
        expect(result).toMatchObject({ restored: 1, total: 1, stop: null })
        expect(mutationsSince(from)).toMatchObject([{ cmd: 'folder_write', fields: { rel: 'a.md', expectPreHash: sha('H6') } }])
        const undo = readIndexOf(rig.store).entries.find((entry) => entry.undoOf !== undefined)
        expect(rig.store.files.get(undo?.preKey as string)).toEqual(enc('H6'))
        expect(ops.text('a.md')).toBe('H0')
    })
})

describe('eviction pins (J34)', () => {
    const fillers = (count: number) => Array.from({ length: count }, (_, i) => entryOf({ op: 'create', rel: `z${i}.md`, ws: 'ws2', rootKey: 'other' }))
    const addFillers = (count: number) => {
        const list = fillers(count)
        putIndex(rig.store, [...readIndexOf(rig.store).entries, ...list])
        return list
    }
    const ids = () => readIndexOf(rig.store).entries.map((entry) => entry.id)

    test('(a) a single-step undo at the cap takes no slot and removes nothing', async () => {
        rig.fake.file('a.md', 'v0')
        const id = await ops.edit('a.md', 'v0', 'v1')
        const filler = addFillers(49)
        expect(ops.done(await ops.stepOf(id))).toMatchObject({ restored: 1, total: 1, stop: null })
        await settleFolderJournalForTests()
        expect(ops.text('a.md')).toBe('v0')
        expect(ids()).toHaveLength(51)
        expect(ids()).toContain(id)
        expect(ids()).toContain(filler[0].id)
        const entry = readIndexOf(rig.store).entries.find((candidate) => candidate.id === id)
        expect(rig.store.files.has(entry?.preKey as string)).toBe(true)
    })

    test('(b) a reply undo at the cap evicts no entry or copy of its scope, nor anything else', async () => {
        const scope: string[] = []
        for (const rel of ['a.md', 'b.md', 'c.md']) {
            rig.fake.file(rel, 'v0')
            scope.push(await ops.edit(rel, 'v0', 'v1'))
        }
        addFillers(47)
        expect(ops.done(await ops.reply())).toMatchObject({ restored: 3, total: 3, stop: null })
        await settleFolderJournalForTests()
        for (const id of scope) {
            expect(ids()).toContain(id)
            const entry = readIndexOf(rig.store).entries.find((candidate) => candidate.id === id)
            expect(rig.store.files.has(entry?.preKey as string)).toBe(true)
        }
        expect(ids()).toHaveLength(53)
        expect([ops.text('a.md'), ops.text('b.md'), ops.text('c.md')]).toEqual(['v0', 'v0', 'v0'])
    })

    test('(c) marks are not counted, and a mark goes with the eviction of its last step', async () => {
        const created = await ops.create('c.md', 'x')
        const deleted = await ops.remove('c.md', 'x')
        addFillers(47)
        expect(ops.done(await ops.reply())).toMatchObject({ restored: 1, total: 1, stop: null })
        await settleFolderJournalForTests()
        expect(ids()).toHaveLength(50)
        expect(ids()).toContain(created)
        const markOf = () => readIndexOf(rig.store).entries.filter((entry) => entry.op === 'mark').length
        expect(markOf()).toBe(1)
        for (const rel of ['d0.md', 'd1.md', 'd2.md']) {
            rig.fake.file(rel, 'v0')
        }
        await ops.edit('d0.md', 'v0', 'v1')
        await settleFolderJournalForTests()
        expect(ids()).toContain(created)
        expect(ids()).toContain(deleted)
        expect(markOf()).toBe(1)
        await ops.edit('d1.md', 'v0', 'v1')
        await settleFolderJournalForTests()
        expect(ids()).not.toContain(created)
        expect(ids()).toContain(deleted)
        expect(markOf()).toBe(1)
        await ops.edit('d2.md', 'v0', 'v1')
        await settleFolderJournalForTests()
        expect(ids()).not.toContain(deleted)
        expect(markOf()).toBe(0)
    })
    test('(d) the undo entries of a partly undone move take no slot while the move is kept, and share one after it', async () => {
        rig.fake.file('a.md', 'A')
        const move = await ops.move('a.md', 'b.md', 'A')
        rig.failNext('folder_delete', 'in-use')
        expect(ops.done(await ops.reply())).toMatchObject({ restored: 1, total: 2, stop: { kind: 'failed', reason: 'in-use' } })
        const partial = readIndexOf(rig.store).entries.find((entry) => entry.undoOf?.includes(move))
        expect(partial?.op).toBe('create')
        const filler = addFillers(48)
        expect(ops.done(await ops.reply())).toMatchObject({ restored: 1, total: 1, stop: null })
        await settleFolderJournalForTests()
        expect(ids()).toContain(move)
        expect(ids()).toContain(partial?.id)
        expect(ids()).toHaveLength(51)

        rig.fake.file('x0.md', 'v0')
        await ops.edit('x0.md', 'v0', 'v1')
        await settleFolderJournalForTests()
        expect(ids()).toHaveLength(52)
        expect(ids()).toContain(move)
        expect(ids()).toContain(partial?.id)
        rig.fake.file('x1.md', 'v0')
        await ops.edit('x1.md', 'v0', 'v1')
        await settleFolderJournalForTests()
        expect(ids()).toHaveLength(50)
        expect(ids()).not.toContain(move)
        expect(ids()).not.toContain(partial?.id)
        expect(ids()).not.toContain(filler[0].id)
        expect(ids()).toContain(filler[1].id)
    })
})

describe('blocked paths (J35)', () => {
    test('(a) a deleted file\'s path that is now a directory is left alone, and Undo the rest restores the other files (MC-16639)', async () => {
        rig.fake.file('d.md', 'D')
        rig.fake.file('a.md', 'a0')
        const removed = await ops.remove('d.md', 'D')
        await ops.edit('a.md', 'a0', 'a1')
        rig.fake.dir('d.md')
        const single = choose(await ops.stepOf(removed))
        expect(single).toMatchObject({ offer: 'close', conflicts: [{ rel: 'd.md', reason: 'blocked' }] })
        cancelFolderUndo(single.ticket)
        const pre = choose(await ops.reply())
        expect(pre.conflicts).toEqual([{ rel: 'd.md', reason: 'blocked' }])
        expect(pre.offer).toBe('rest')
        const from = rig.sent.length
        const result = await chosen(pre, 'skip')
        expect(result).toMatchObject({ restored: 1, total: 1, stop: null, skipped: [{ rel: 'd.md', reason: 'blocked' }] })
        expect(mutationsSince(from).map((call) => call.fields.rel)).toEqual(['a.md'])
        expect(ops.text('a.md')).toBe('a0')
    })

    test('(a2) restore anyway leaves both paths of a blocked move untouched', async () => {
        rig.fake.file('a.md', 'a0')
        rig.fake.file('m.md', 'mov')
        await ops.edit('a.md', 'a0', 'a1')
        await ops.move('m.md', 'm2.md', 'mov')
        rig.fake.file('a.md', 'a2')
        externalDelete('m2.md', 'mov')
        rig.fake.dir('m2.md')
        const pre = choose(await ops.reply())
        expect(pre.offer).toBe('restore-or-skip')
        expect(pre.conflicts).toContainEqual({ rel: 'm2.md', reason: 'blocked' })
        const from = rig.sent.length
        const result = await chosen(pre, 'restore-anyway')
        expect(result).toMatchObject({ stop: null })
        expect(result.skipped.map((item) => item.reason)).toContain('blocked')
        expect(mutationsSince(from).map((call) => call.fields.rel)).toEqual(['a.md'])
        expect(ops.text('m.md')).toBeUndefined()
    })

    test('(b) a created file\'s path that is now a directory is blocked, with no mark and no call', async () => {
        const created = await ops.create('n.md', 'x')
        externalDelete('n.md', 'x')
        rig.fake.dir('n.md')
        const pre = choose(await ops.stepOf(created))
        expect(pre).toMatchObject({ offer: 'close', conflicts: [{ rel: 'n.md', reason: 'blocked' }] })
        const from = rig.sent.length
        const result = await chosen(pre, 'restore-anyway')
        expect(result).toMatchObject({ restored: 0, total: 0, stop: null, skipped: [{ rel: 'n.md', reason: 'blocked' }] })
        expect(mutationsSince(from)).toEqual([])
        expect(readIndexOf(rig.store).entries.filter((entry) => entry.op === 'mark')).toEqual([])
    })

    test('(c) a case variant on an insensitive volume is blocked', async () => {
        rig.dispose()
        rig = createRig(h, { fake: { insensitive: true } })
        await rig.bind()
        rig.fake.file('A.md', 'v1')
        const seeded = entryOf({
            op: 'replace', rel: 'a.md', run: 'r9', rootKey: await folderRootKey(rig.canon), preKey: `${FOLDER_UNDO_BLOB_PREFIX}case`,
            preHash: sha('v0'), postHash: sha('v1'), size: 2,
        })
        rig.store.files.set(seeded.preKey as string, enc('v0'))
        putIndex(rig.store, [seeded])
        const pre = choose(await ops.reply('r9'))
        expect(pre).toMatchObject({ offer: 'close', conflicts: [{ rel: 'a.md', reason: 'blocked' }] })
    })
})

describe('redo and per-step undo (J36, J38)', () => {
    test('(J36) undoing a step, then that undo, then the reply restores both steps', async () => {
        rig.fake.file('a.md', 'H0')
        await ops.edit('a.md', 'H0', 'H1')
        const second = await ops.edit('a.md', 'H1', 'H2')
        ops.done(await ops.stepOf(second))
        const undone = (await listFolderUndo('ws1', rig.canon)).items.find((item) => item.isUndo)
        expect(ops.text('a.md')).toBe('H1')
        ops.done(await ops.stepOf(undone?.id as string))
        expect(ops.text('a.md')).toBe('H2')
        const result = ops.done(await ops.reply())
        expect(result).toMatchObject({ restored: 1, total: 1, stop: null })
        expect(ops.text('a.md')).toBe('H0')
        const runs = readIndexOf(rig.store).entries.filter((entry) => entry.undoOf !== undefined).map((entry) => entry.run)
        expect(runs.every((run) => run !== 'r1' && String(run).startsWith('u-'))).toBe(true)
        expect(new Set(runs).size).toBe(runs.length)
    })

    test('(J38) a single-step undo with restore anyway hides the reply undo, and the redo brings it back', async () => {
        rig.fake.file('a.md', 'H0')
        const first = await ops.edit('a.md', 'H0', 'H1')
        const second = await ops.edit('a.md', 'H1', 'H2')
        const pre = choose(await ops.stepOf(first))
        expect(pre.conflicts).toEqual([{ rel: 'a.md', reason: 'conflict' }])
        let from = rig.sent.length
        expect(await chosen(pre, 'restore-anyway')).toMatchObject({ restored: 1, total: 1, stop: null })
        expect(mutationsSince(from)).toMatchObject([{ cmd: 'folder_write', fields: { rel: 'a.md', expectPreHash: sha('H2') } }])
        const undo = readIndexOf(rig.store).entries.find((entry) => entry.undoOf !== undefined)
        expect([...(undo?.undoOf ?? [])].sort()).toEqual([first, second].sort())
        expect(await replyUndoAvailable('ws1', rig.canon, 'r1')).toBe(false)
        from = rig.sent.length
        expect(await ops.reply()).toEqual({ kind: 'refused', reason: 'empty-scope' })
        expect(mutationsSince(from)).toEqual([])
        expect(ops.text('a.md')).toBe('H0')

        expect(ops.done(await ops.stepOf(undo?.id as string))).toMatchObject({ restored: 1, total: 1, stop: null })
        expect(ops.text('a.md')).toBe('H2')
        expect(await replyUndoAvailable('ws1', rig.canon, 'r1')).toBe(true)
        expect(ops.done(await ops.reply())).toMatchObject({ restored: 1, total: 1, stop: null })
        expect(ops.text('a.md')).toBe('H0')
    })

    test('(J38 variant) undoing step 2 of three leaves step 1 live and the reply restores the original', async () => {
        rig.fake.file('a.md', 'H0')
        const first = await ops.edit('a.md', 'H0', 'H1')
        const second = await ops.edit('a.md', 'H1', 'H2')
        const third = await ops.edit('a.md', 'H2', 'H3')
        const from = rig.sent.length
        expect(await chosen(choose(await ops.stepOf(second)), 'restore-anyway')).toMatchObject({ restored: 1, total: 1, stop: null })
        expect(mutationsSince(from)).toMatchObject([{ cmd: 'folder_write', fields: { rel: 'a.md', expectPreHash: sha('H3') } }])
        expect(ops.text('a.md')).toBe('H1')
        const undo = readIndexOf(rig.store).entries.find((entry) => entry.undoOf !== undefined)
        expect(undo?.undoOf).toEqual([second, third])
        expect(first).not.toBe(second)
        expect(ops.done(await ops.reply())).toMatchObject({ restored: 1, total: 1, stop: null })
        expect(ops.text('a.md')).toBe('H0')
    })
})

describe('tokens, temps and unknown outcomes (J40)', () => {
    const digitsOf = () => rig.sent.flatMap((call) => {
        if (call.cmd === 'folder_write') {
            return [String(call.fields.tmp).slice('.rt-'.length, -'.tmp'.length)]
        }
        return ['folder_delete', 'folder_move', 'folder_remove_temp'].includes(call.cmd) ? [String(call.fields.token)] : []
    })

    test('(a) every token and temp digit of a three-action undo and a resolution is distinct', async () => {
        rig.fake.file('d.md', 'v0')
        await lostWrite('d.md', 'v0', 'v1')
        rig.newLaunch()
        await boot()
        for (const rel of ['a.md', 'b.md', 'c.md']) {
            rig.fake.file(rel, 'v0')
            await ops.edit(rel, 'v0', 'v1')
        }
        expect(ops.done(await ops.reply())).toMatchObject({ restored: 3, total: 3, stop: null })
        const digits = digitsOf()
        expect(digits.length).toBeGreaterThanOrEqual(8)
        expect(new Set(digits).size).toBe(digits.length)
    })

    test('(b) a re-sent write call is answered from the record and the entry is done', async () => {
        rig.fake.file('a.md', 'v0')
        rig.fake.replayNext()
        expect(await journaledWrite(input(replaceOp('a.md', 'v0', 'v1')))).toMatchObject({ ok: true, settled: true })
        expect(readIndexOf(rig.store).entries.map((entry) => entry.state)).toEqual(['done'])
        expect(ops.text('a.md')).toBe('v1')
    })

    test('(c) no temp is removed after a definite code', async () => {
        rig.fake.file('a.md', 'v0')
        rig.failNext('folder_write', 'io')
        expect(await journaledWrite(input(replaceOp('a.md', 'v0', 'v1')))).toEqual({ ok: false, kind: 'code', code: 'io' })
        rig.newLaunch()
        await boot()
        expect(removeTemps()).toEqual([])
    })

    test('(d) an undo replace whose reply was lost keeps its temp name, hides the steps, and its temp is removed at the next launch', async () => {
        rig.fake.file('a.md', 'H0')
        await ops.edit('a.md', 'H0', 'H1')
        rig.lostAfterStage('folder_write')
        const result = ops.done(await ops.reply())
        expect(result).toMatchObject({ restored: 0, total: 1, stop: { kind: 'failed', rel: 'a.md', reason: 'unknown' } })
        const pending = readIndexOf(rig.store).entries.find((entry) => entry.state === 'pending')
        expect(pending).toBeDefined()
        expect(pending?.tmp).toBe(String(rig.sent.filter((call) => call.cmd === 'folder_write').slice(-1)[0].fields.tmp))
        expect(await replyUndoAvailable('ws1', rig.canon, 'r1')).toBe(false)
        expect(Object.keys(rig.fake.dump().files).some((rel) => rel.includes('.rt-'))).toBe(true)

        rig.newLaunch()
        await boot()
        expect(ops.text('a.md')).toBe('H1')
        expect(readIndexOf(rig.store).entries.filter((entry) => entry.undoOf !== undefined)).toEqual([])
        expect(removeTemps()).toHaveLength(1)
        const call = removeTemps()[0].fields
        expect(call).toMatchObject({ dir: '', tmp: pending?.tmp })
        expect(call.token).not.toBe(String(pending?.tmp).slice('.rt-'.length, -'.tmp'.length))
        expect(Object.keys(rig.fake.dump().files).some((rel) => rel.includes('.rt-'))).toBe(false)
        expect(await replyUndoAvailable('ws1', rig.canon, 'r1')).toBe(true)
    })

    test('(e) an undo create whose reply was lost has its temp removed from the entry\'s directory', async () => {
        rig.fake.dir('x')
        rig.fake.file('x/y.md', 'Y')
        await ops.remove('x/y.md', 'Y')
        rig.lostAfterStage('folder_write')
        expect(ops.done(await ops.reply())).toMatchObject({ stop: { kind: 'failed', rel: 'x/y.md', reason: 'unknown' } })
        const pending = readIndexOf(rig.store).entries.find((entry) => entry.state === 'pending')
        expect(pending).toMatchObject({ op: 'create', rel: 'x/y.md' })
        expect(Object.keys(rig.fake.dump().files).some((rel) => rel.startsWith('x/.rt-'))).toBe(true)
        rig.newLaunch()
        await boot()
        expect(removeTemps()).toHaveLength(1)
        expect(removeTemps()[0].fields).toMatchObject({ dir: 'x', tmp: pending?.tmp })
        expect(Object.keys(rig.fake.dump().files).some((rel) => rel.includes('.rt-'))).toBe(false)
        expect(readIndexOf(rig.store).entries.filter((entry) => entry.undoOf !== undefined)).toEqual([])
    })
})

describe('permission bits (J41)', () => {
    async function freshRig(options: Parameters<typeof createRig>[1]): Promise<void> {
        rig.dispose()
        rig = createRig(h, options)
        await rig.bind()
    }
    const writesTo = (rel: string) => rig.sent.filter((call) => call.cmd === 'folder_write' && call.fields.rel === rel)
    const permOf = (rel: string) => rig.fake.dump().files[rel]?.perm

    test('(a) a model delete of an executable stores its mode and the undo create sends it', async () => {
        await freshRig({ os: 'linux' })
        rig.fake.file('run.sh', '#!/bin/sh', { perm: 0o755 })
        await ops.remove('run.sh', '#!/bin/sh')
        expect(readIndexOf(rig.store).entries[0].mode).toBe(493)
        expect(ops.done(await ops.reply())).toMatchObject({ restored: 1, total: 1, stop: null })
        expect(writesTo('run.sh')[0].fields.mode).toBe(493)
        expect(permOf('run.sh')).toBe(0o755)
    })

    test('(b) a model move stores the source mode, and its undo restores it and deletes the destination', async () => {
        await freshRig({ os: 'linux' })
        rig.fake.file('a.sh', '#!/bin/sh', { perm: 0o755 })
        await ops.move('a.sh', 'b.sh', '#!/bin/sh')
        expect(readIndexOf(rig.store).entries[0].mode).toBe(493)
        expect(ops.done(await ops.reply())).toMatchObject({ restored: 2, total: 2, stop: null })
        expect(writesTo('a.sh')[0].fields.mode).toBe(493)
        expect(permOf('a.sh')).toBe(0o755)
        expect(ops.text('b.sh')).toBeUndefined()
        const undoOfDestination = readIndexOf(rig.store).entries.find((entry) => entry.rel === 'b.sh' && entry.undoOf !== undefined)
        expect(undoOfDestination?.mode).toBe(493)
    })

    test('(c) an undo that deletes a chmodded file stores its mode, and the redo creates it with that mode', async () => {
        await freshRig({ os: 'linux' })
        await ops.create('run.sh', '#!/bin/sh')
        rig.fake.file('run.sh', '#!/bin/sh', { perm: 0o755 })
        expect(ops.done(await ops.reply())).toMatchObject({ restored: 1, total: 1, stop: null })
        const undo = readIndexOf(rig.store).entries.find((entry) => entry.undoOf !== undefined)
        expect(undo).toMatchObject({ op: 'delete', mode: 493 })
        expect(ops.done(await ops.stepOf(undo?.id as string))).toMatchObject({ restored: 1, total: 1, stop: null })
        expect(writesTo('run.sh').slice(-1)[0].fields.mode).toBe(493)
        expect(permOf('run.sh')).toBe(0o755)
    })

    test('(d) an undo replace stores the observed mode and sends none, and a redo after the user deleted the file creates it with that mode', async () => {
        await freshRig({ os: 'linux' })
        rig.fake.file('a.sh', 'H0', { perm: 0o755 })
        await ops.edit('a.sh', 'H0', 'H1')
        expect(ops.done(await ops.reply())).toMatchObject({ restored: 1, total: 1, stop: null })
        expect('mode' in writesTo('a.sh').slice(-1)[0].fields).toBe(false)
        const undo = readIndexOf(rig.store).entries.find((entry) => entry.undoOf !== undefined)
        expect(undo).toMatchObject({ op: 'replace', mode: 493 })
        externalDelete('a.sh', 'H0')
        const pre = choose(await ops.stepOf(undo?.id as string))
        expect(pre.conflicts).toEqual([{ rel: 'a.sh', reason: 'conflict' }])
        expect(await chosen(pre, 'restore-anyway')).toMatchObject({ restored: 1, total: 1, stop: null })
        expect(writesTo('a.sh').slice(-1)[0].fields).toMatchObject({ expectPreHash: 'absent', mode: 493 })
        expect(permOf('a.sh')).toBe(0o755)
        expect(ops.text('a.sh')).toBe('H1')
    })

    test('(e) a volume without permission bits stores no mode and the undo create sends none', async () => {
        await freshRig({ os: 'windows', fake: { nullMode: true } })
        rig.fake.file('run.sh', '#!/bin/sh', { perm: 0o755 })
        await ops.remove('run.sh', '#!/bin/sh')
        expect(readIndexOf(rig.store).entries[0].mode).toBeNull()
        expect(ops.done(await ops.reply())).toMatchObject({ restored: 1, total: 1, stop: null })
        expect('mode' in writesTo('run.sh').slice(-1)[0].fields).toBe(false)
    })
})

describe('the directory probe and the fake\'s hash answers (J43)', () => {
    test('(f) a path whose parent the user deleted reads absent, so restore anyway marks it and makes no call', async () => {
        const seeded = entryOf({
            op: 'create', rel: 'x/y.md', run: 'r9', rootKey: await folderRootKey(rig.canon), postHash: sha('Y'),
        })
        putIndex(rig.store, [seeded])
        const pre = choose(await ops.reply('r9'))
        expect(pre).toMatchObject({ offer: 'restore-or-skip', conflicts: [{ rel: 'x/y.md', reason: 'conflict' }] })
        const from = rig.sent.length
        const result = await chosen(pre, 'restore-anyway')
        expect(result).toMatchObject({ restored: 1, total: 1, stop: null, skipped: [] })
        expect(mutationsSince(from)).toEqual([])
        expect(readIndexOf(rig.store).entries.filter((entry) => entry.op === 'mark').map((entry) => entry.rel)).toEqual(['x/y.md'])
    })

    test('(f) a path under a file reads absent as well', async () => {
        rig.fake.file('x', 'a file where a directory was')
        putIndex(rig.store, [entryOf({
            op: 'create', rel: 'x/y.md', run: 'r9', rootKey: await folderRootKey(rig.canon), postHash: sha('Y'),
        })])
        expect(choose(await ops.reply('r9'))).toMatchObject({ offer: 'restore-or-skip', conflicts: [{ rel: 'x/y.md', reason: 'conflict' }] })
    })
})
