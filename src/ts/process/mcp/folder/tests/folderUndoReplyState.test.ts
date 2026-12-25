// @vitest-environment happy-dom
/**
 * T3b-33 / T3b-38 journal half: the reader behind the imported scheduled reply's control (`replyUndoState`) and the run counts
 * behind the failed-run notice (`runJournalCounts`), over the real journal (`journaledWrite`) and the real undo (`executeFolderUndo`)
 * in the stateful write fake. A state is `available` (copies remain), `gone` (live effects, no copy), `none` (no entry of the run),
 * `reversed` (every entry undone) or `off` (no usable bound journal).
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { resetPageStorageModeForTests, setPageStorageMode } from 'src/ts/storage/pageStorageMode'
import type { ByteStore } from 'src/ts/storage/store/contract'
import {
    executeFolderUndo, folderRootKey, journaledWrite, listFolderUndo, precheckFolderUndo, settleFolderJournalForTests, replyUndoAvailable, replyUndoState, runJournalCounts,
    type JournaledWriteInput,
} from '../folderUndo'
import { FOLDER_UNDO_BLOB_PREFIX } from '../folderUndoPlan'
import { createRig, entryOf, putIndex, sha, type Rig } from './folderUndoRig'

const h = vi.hoisted(() => ({ store: null as ByteStore | null }))

vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async () => h.store }))
vi.mock('src/ts/stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: 0 } }))
vi.mock('../../toolAudit', () => ({ appendAudit: () => { } }))

const enc = (text: string) => new TextEncoder().encode(text)
const RUN = 'sched-run-1'
let rig: Rig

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

const input = (op: JournaledWriteInput['op'], run = RUN): JournaledWriteInput => ({
    ws: 'ws1', conv: 'c1', run, canon: rig.canon, undo: 'keep', signal: new AbortController().signal, op,
})
const replaceOp = (rel: string, from: string, to: string): JournaledWriteInput['op'] => ({ op: 'replace', rel, bytes: enc(to), preHash: sha(from), preImage: enc(from) })

describe('replyUndoState', () => {
    test('no entry of the run is none, whatever other runs hold', async () => {
        rig.fake.file('a.md', 'v0')
        await journaledWrite(input(replaceOp('a.md', 'v0', 'v1'), 'someone-else'))
        expect(await replyUndoState('ws1', rig.canon, RUN)).toBe('none')
    })

    test('a settled write with its copy is available, and agrees with replyUndoAvailable', async () => {
        rig.fake.file('a.md', 'v0')
        expect(await journaledWrite(input(replaceOp('a.md', 'v0', 'v1')))).toMatchObject({ ok: true })
        expect(await replyUndoState('ws1', rig.canon, RUN)).toBe('available')
        expect(await replyUndoAvailable('ws1', rig.canon, RUN)).toBe(true)
    })

    test('entries whose copies were removed are gone, not none and not available', async () => {
        const rootKey = await folderRootKey(rig.canon)
        putIndex(rig.store, [entryOf({ op: 'delete', rel: 'a.md', rootKey, run: RUN, preKey: `${FOLDER_UNDO_BLOB_PREFIX}missing`, preHash: sha('v0') })])
        expect(await replyUndoState('ws1', rig.canon, RUN)).toBe('gone')
        expect(await replyUndoAvailable('ws1', rig.canon, RUN)).toBe(false)
    })

    test('a run whose entries were all undone is reversed: nothing is left to undo or to claim', async () => {
        rig.fake.file('a.md', 'v0')
        await journaledWrite(input(replaceOp('a.md', 'v0', 'v1')))
        const pre = await precheckFolderUndo('ws1', rig.canon, { kind: 'reply', run: RUN })
        expect(pre.kind).toBe('done')
        expect(await replyUndoState('ws1', rig.canon, RUN)).toBe('reversed')
    })

    test('a write that ended with an unknown outcome has live effects and no copy: gone', async () => {
        rig.fake.file('a.md', 'v0')
        rig.failNext('folder_write', new Error('the reply was lost'))
        expect(await journaledWrite(input(replaceOp('a.md', 'v0', 'v1')))).toMatchObject({ ok: false, kind: 'unknown' })
        expect(await replyUndoState('ws1', rig.canon, RUN)).toBe('gone')
    })

    test('a workspace the folder is not bound to is off', async () => {
        rig.fake.file('a.md', 'v0')
        await journaledWrite(input(replaceOp('a.md', 'v0', 'v1')))
        expect(await replyUndoState('ws1', 'C:\\elsewhere', RUN)).toBe('off')
        expect(await replyUndoState('ws-unbound', rig.canon, RUN)).toBe('off')
    })

    test('the real execute path leaves the same state as the precheck path', async () => {
        rig.fake.file('a.md', 'v0')
        await journaledWrite(input(replaceOp('a.md', 'v0', 'v1')))
        rig.fake.file('a.md', 'edited by the person')
        const pre = await precheckFolderUndo('ws1', rig.canon, { kind: 'reply', run: RUN })
        if (pre.kind !== 'choose') {
            throw new Error('expected a conflict')
        }
        await executeFolderUndo(pre.ticket, 'restore-anyway')
        expect(await replyUndoState('ws1', rig.canon, RUN)).toBe('reversed')
    })
})

describe('runJournalCounts', () => {
    test('settled writes count their distinct files, an unknown outcome counts as pending', async () => {
        rig.fake.file('a.md', 'v0')
        rig.fake.file('b.md', 'w0')
        await journaledWrite(input(replaceOp('a.md', 'v0', 'v1')))
        await journaledWrite(input(replaceOp('a.md', 'v1', 'v2')))
        await journaledWrite(input(replaceOp('b.md', 'w0', 'w1')))
        expect(await runJournalCounts('ws1', rig.canon, RUN)).toEqual({ done: 2, pending: 0 })
        rig.failNext('folder_write', new Error('the reply was lost'))
        await journaledWrite(input(replaceOp('b.md', 'w1', 'w2')))
        expect(await runJournalCounts('ws1', rig.canon, RUN)).toEqual({ done: 2, pending: 1 })
    })

    test('an undone run counts nothing, an unbound workspace answers null', async () => {
        rig.fake.file('a.md', 'v0')
        await journaledWrite(input(replaceOp('a.md', 'v0', 'v1')))
        await precheckFolderUndo('ws1', rig.canon, { kind: 'reply', run: RUN })
        expect(await runJournalCounts('ws1', rig.canon, RUN)).toEqual({ done: 0, pending: 0 })
        expect(await runJournalCounts('ws-unbound', rig.canon, RUN)).toBeNull()
    })
})

describe('older changes gone in the listing and the counts (#2888)', () => {
    test('(NR) E11 with one change left, only the trimmed run is named', async () => {
        const write = async (rel: string, run: string) => {
            rig.fake.file(rel, 'v0')
            expect(await journaledWrite(input(replaceOp(rel, 'v0', 'v1'), run))).toMatchObject({ ok: true })
        }
        for (let n = 0; n < 3; n++) {
            await write(`a${n}.md`, 'r1')
        }
        for (let n = 0; n < 48; n++) {
            await write(`b${n}.md`, 'r2')
        }
        await write('c.md', 'r3')
        await settleFolderJournalForTests()

        const listed = await listFolderUndo('ws1', rig.canon)
        expect(listed.items.filter((item) => item.run === 'r1')).toHaveLength(1)
        expect([...(listed.olderGone ?? [])]).toEqual(['r1'])
        expect(await runJournalCounts('ws1', rig.canon, 'r1')).toEqual({ done: 1, pending: 0, olderGone: true })
        expect(await runJournalCounts('ws1', rig.canon, 'r2')).toEqual({ done: 48, pending: 0 })
    })

    test('(NR) a listing with nothing gone carries no olderGone member', async () => {
        rig.fake.file('a.md', 'v0')
        await journaledWrite(input(replaceOp('a.md', 'v0', 'v1')))
        expect(await listFolderUndo('ws1', rig.canon)).not.toHaveProperty('olderGone')
    })
})
