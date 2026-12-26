// @vitest-environment happy-dom
/**
 * The journal I/O of the folder undo (#1269, T6-3b): the write order, the failure kinds, the unreadable-index rule (MC-350),
 * the sweep and workspace removal. Real consent, backend and journal code over the memory store and the write fake.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { resetPageStorageModeForTests, setPageStorageMode } from 'src/ts/storage/pageStorageMode'
import type { ByteStore } from 'src/ts/storage/store/contract'
import {
    cancelFolderUndo, folderJournalAtBoot, folderJournalStatus, folderRootKey, journaledWrite, listFolderUndo, precheckFolderUndo, removeWorkspaceFolderUndo,
    settleFolderJournalForTests, type JournaledWriteInput,
} from '../folderUndo'
import { FOLDER_UNDO_BLOB_PREFIX, FOLDER_UNDO_INDEX_KEY, newEntryId, type FolderUndoEntry } from '../folderUndoPlan'
import { addRoot, createRig, entryOf, indexDroppedBeforeBlob, journalSnapshot, putIndex, readIndexOf, sha, type Rig } from './folderUndoRig'

const h = vi.hoisted(() => ({ store: null as ByteStore | null, failStore: false }))

vi.mock('src/ts/storage/store/appStore', () => ({
    getAppStore: async () => {
        if (h.failStore) {
            throw new Error('the store is unavailable')
        }
        return h.store
    },
}))
vi.mock('src/ts/stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: 0 } }))

const enc = (text: string) => new TextEncoder().encode(text)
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

function replaceInput(over: Partial<JournaledWriteInput> = {}, text = 'new'): JournaledWriteInput {
    return {
        ws: 'ws1', conv: 'c1', run: 'r1', canon: rig.canon,
        op: { op: 'replace', rel: 'a.md', bytes: enc(text), preHash: sha('old'), preImage: enc('old') },
        undo: 'keep', signal: new AbortController().signal, ...over,
    }
}

const writes = () => rig.sent.filter((call) => call.cmd === 'folder_write')

describe('the write order (J1)', () => {
    test('the blob and the index are durable before the first folder_write, and the entry is settled after it', async () => {
        rig.fake.file('a.md', 'old')
        const result = await journaledWrite(replaceInput())
        expect(result).toMatchObject({ ok: true, settled: true })
        const log = rig.store.log.filter((line) => line.includes('folder-undo'))
        expect(log[0]).toMatch(/^write consent\/folder-undo\/p-/)
        expect(log[1]).toBe(`write ${FOLDER_UNDO_INDEX_KEY}`)
        expect(log).toHaveLength(3)
        expect(rig.fake.dump().files['a.md'].text).toBe('new')
        const entry = readIndexOf(rig.store).entries[0]
        expect(entry).toMatchObject({ state: 'done', op: 'replace', rel: 'a.md', preHash: sha('old'), postHash: sha('new') })
        expect(rig.store.files.get(entry.preKey as string)).toEqual(enc('old'))
    })

    test('the wire write waits for the blob and index writes', async () => {
        rig.fake.file('a.md', 'old')
        rig.store.hold(FOLDER_UNDO_INDEX_KEY)
        const pending = journaledWrite(replaceInput())
        await vi.waitFor(() => expect(rig.store.files.size).toBeGreaterThan(1))
        await new Promise((resolve) => setTimeout(resolve, 20))
        expect(writes()).toHaveLength(0)
        rig.store.release(FOLDER_UNDO_INDEX_KEY)
        await pending
        expect(writes()).toHaveLength(1)
    })

    test('a failing blob write gives copy-failed and no wire write', async () => {
        rig.fake.file('a.md', 'old')
        const write = rig.store.write.bind(rig.store)
        rig.store.write = async (key, bytes, condition) => {
            if (key.startsWith(FOLDER_UNDO_BLOB_PREFIX)) {
                throw new Error('disk full')
            }
            return await write(key, bytes, condition)
        }
        expect(await journaledWrite(replaceInput())).toEqual({ ok: false, kind: 'copy-failed' })
        expect(writes()).toHaveLength(0)
        expect(readIndexOf(rig.store).entries).toEqual([])
    })

    test('an unflushed write counts as written, with a warning', async () => {
        rig.fake.file('a.md', 'old')
        rig.store.unflushed = true
        expect(await journaledWrite(replaceInput())).toMatchObject({ ok: true })
        expect(console.warn).toHaveBeenCalled()
    })
})

describe('undo modes (J9)', () => {
    const failing = () => {
        rig.store.write = async () => { throw new Error('disk full') }
    }

    test('keep with a failing store is copy-failed with no wire write', async () => {
        rig.fake.file('a.md', 'old')
        failing()
        expect(await journaledWrite(replaceInput())).toEqual({ ok: false, kind: 'copy-failed' })
        expect(writes()).toHaveLength(0)
    })

    test('no-copy with a failing store writes through with nothing journaled', async () => {
        rig.fake.file('a.md', 'old')
        failing()
        expect(await journaledWrite(replaceInput({ undo: 'no-copy' }))).toEqual({ ok: true, entryId: null, settled: true })
        expect(writes()).toHaveLength(1)
        expect(rig.fake.dump().files['a.md'].text).toBe('new')
    })

    test('no-copy with a working store journals an entry without a copy', async () => {
        rig.fake.file('a.md', 'old')
        expect(await journaledWrite(replaceInput({ undo: 'no-copy' }))).toMatchObject({ ok: true, settled: true })
        expect(readIndexOf(rig.store).entries[0]).toMatchObject({ preKey: null, state: 'done' })
    })

    test('off writes through without an entry', async () => {
        rig.fake.file('a.md', 'old')
        expect(await journaledWrite(replaceInput({ undo: 'off' }))).toEqual({ ok: true, entryId: null, settled: true })
        expect(readIndexOf(rig.store).entries).toEqual([])
    })

    test('a preImage whose hash is wrong is copy-failed', async () => {
        rig.fake.file('a.md', 'old')
        const input = replaceInput()
        if (input.op.op === 'replace') {
            input.op.preImage = enc('other')
        }
        expect(await journaledWrite(input)).toEqual({ ok: false, kind: 'copy-failed' })
        expect(writes()).toHaveLength(0)
    })
})

describe('failure kinds (J8, J20)', () => {
    test('a definite code removes the entry and its blob', async () => {
        rig.fake.file('a.md', 'old')
        rig.failNext('folder_write', 'io')
        expect(await journaledWrite(replaceInput())).toEqual({ ok: false, kind: 'code', code: 'io' })
        await settleFolderJournalForTests()
        expect(readIndexOf(rig.store).entries).toEqual([])
        expect([...rig.store.files.keys()].filter((key) => key.startsWith(FOLDER_UNDO_BLOB_PREFIX))).toEqual([])
        expect(indexDroppedBeforeBlob(rig.store.log)).toBe(true)
    })

    test('an unknown outcome leaves the entry pending and unlisted', async () => {
        rig.fake.file('a.md', 'old')
        rig.fake.commitThenReject('outcome-unknown')
        const result = await journaledWrite(replaceInput())
        expect(result).toMatchObject({ ok: false, kind: 'unknown' })
        expect(readIndexOf(rig.store).entries[0].state).toBe('pending')
        expect((await listFolderUndo('ws1', rig.canon)).items).toEqual([])
    })

    test('an abort after the append removes the entry and its blob with no wire op', async () => {
        rig.fake.file('a.md', 'old')
        const controller = new AbortController()
        const write = rig.store.write.bind(rig.store)
        rig.store.write = async (key, bytes, condition) => {
            const result = await write(key, bytes, condition)
            if (key === FOLDER_UNDO_INDEX_KEY) {
                controller.abort()
            }
            return result
        }
        expect(await journaledWrite(replaceInput({ signal: controller.signal }))).toEqual({ ok: false, kind: 'stopped' })
        await settleFolderJournalForTests()
        expect(writes()).toHaveLength(0)
        expect(readIndexOf(rig.store).entries).toEqual([])
        expect([...rig.store.files.keys()].filter((key) => key.startsWith(FOLDER_UNDO_BLOB_PREFIX))).toEqual([])
    })

    test('a stale pre-hash is changed with no entry', async () => {
        rig.fake.file('a.md', 'other')
        expect(await journaledWrite(replaceInput())).toEqual({ ok: false, kind: 'code', code: 'changed' })
        expect(readIndexOf(rig.store).entries).toEqual([])
    })
})

describe('an index this build cannot use is never touched (J42, MC-350)', () => {
    const entry = () => entryOf({ op: 'replace', rel: 'a.md' })
    const cases: [string, () => Uint8Array][] = [
        ['unreadable bytes', () => new Uint8Array([0xff, 0xfe])],
        ['a newer version', () => enc(JSON.stringify({ v: 3, entries: [] }))],
        ['an unknown op', () => enc(JSON.stringify({ v: 1, entries: [{ ...entry(), op: 'copy' }] }))],
        ['a duplicate id', () => { const e = entry(); return enc(JSON.stringify({ v: 1, entries: [e, e] })) }],
        ['an unknown entry key', () => enc(JSON.stringify({ v: 1, entries: [{ ...entry(), extra: 1 }] }))],
    ]

    test.each(cases)('%s: every writer leaves the journal byte-equal', async (_name, bytes) => {
        rig.fake.file('a.md', 'old')
        rig.store.files.set(FOLDER_UNDO_INDEX_KEY, bytes())
        rig.store.files.set(`${FOLDER_UNDO_BLOB_PREFIX}${newEntryId(1000, 'a'.repeat(16))}`, enc('stray'))
        const before = journalSnapshot(rig.store)
        const keep = await journaledWrite(replaceInput())
        expect(keep).toEqual({ ok: false, kind: 'copy-failed' })
        rig.fake.file('b.md', 'old')
        const off = await journaledWrite(replaceInput({
            undo: 'off', op: { op: 'replace', rel: 'b.md', bytes: enc('x'), preHash: sha('old') },
        }))
        expect(off).toMatchObject({ ok: true, entryId: null })
        await removeWorkspaceFolderUndo('ws1')
        await folderJournalAtBoot({ desktop: () => true })
        await settleFolderJournalForTests()
        expect(journalSnapshot(rig.store)).toEqual(before)
        expect(await folderJournalStatus()).toBe('disabled')
        expect(await listFolderUndo('ws1', rig.canon)).toEqual({ status: 'disabled', items: [], hiddenOtherFolder: 0 })
    })

    test('a store whose read throws disables the journal', async () => {
        rig.store.read = async () => { throw new Error('boom') }
        expect(await folderJournalStatus()).toBe('disabled')
    })
})

describe('workspace removal (J18a)', () => {
    test('drops the workspace entries and blobs and keeps the others', async () => {
        rig.fake.file('a.md', 'old')
        await journaledWrite(replaceInput())
        const other = entryOf({ op: 'create', rel: 'z.md', ws: 'ws2' })
        putIndex(rig.store, [...readIndexOf(rig.store).entries, other])
        await removeWorkspaceFolderUndo('ws1')
        expect(readIndexOf(rig.store).entries.map((e) => e.id)).toEqual([other.id])
        expect([...rig.store.files.keys()].filter((key) => key.startsWith(FOLDER_UNDO_BLOB_PREFIX))).toEqual([])
        expect(indexDroppedBeforeBlob(rig.store.log)).toBe(true)
    })

    test('a removal while a write is in flight: the write\'s done link re-inserts nothing (E10)', async () => {
        rig.fake.file('a.md', 'old')
        const hold = rig.holdWire('folder_write')
        const pending = journaledWrite(replaceInput())
        await vi.waitFor(() => expect(readIndexOf(rig.store).entries).toHaveLength(1))
        const removal = removeWorkspaceFolderUndo('ws1')
        await removal
        hold.release()
        expect(await pending).toMatchObject({ ok: true })
        await settleFolderJournalForTests()
        expect(readIndexOf(rig.store).entries).toEqual([])
        expect([...rig.store.files.keys()].filter((key) => key.startsWith(FOLDER_UNDO_BLOB_PREFIX))).toEqual([])
    })
})

describe('the boot pass (J3, J18d)', () => {
    const now = Date.now()

    test('the sweep deletes an unreferenced blob over one hour old and keeps the rest', async () => {
        const oldKey = `${FOLDER_UNDO_BLOB_PREFIX}${newEntryId(now - 2 * 3_600_000, 'a'.repeat(16))}`
        const freshKey = `${FOLDER_UNDO_BLOB_PREFIX}${newEntryId(now - 1000, 'b'.repeat(16))}`
        const oddKey = `${FOLDER_UNDO_BLOB_PREFIX}not an id`
        for (const key of [oldKey, freshKey, oddKey]) {
            rig.store.files.set(key, enc('x'))
        }
        await folderJournalAtBoot({ desktop: () => true })
        await settleFolderJournalForTests()
        expect(rig.store.files.has(oldKey)).toBe(false)
        expect(rig.store.files.has(freshKey)).toBe(true)
        expect(rig.store.files.has(oddKey)).toBe(true)
    })

    test('a pass with nothing to trim or cap makes zero writes to the index', async () => {
        putIndex(rig.store, [entryOf({ op: 'create', rel: 'a.md', at: now })])
        rig.store.log.length = 0
        await folderJournalAtBoot({ desktop: () => true })
        await settleFolderJournalForTests()
        expect(rig.store.log.filter((line) => line === `write ${FOLDER_UNDO_INDEX_KEY}`)).toEqual([])
    })

    test('entries over thirty days are trimmed with their blobs', async () => {
        const old = entryOf({ op: 'replace', rel: 'a.md', at: now - 31 * 24 * 3_600_000, preKey: 'consent/folder-undo/p-old' })
        rig.store.files.set('consent/folder-undo/p-old', enc('old'))
        putIndex(rig.store, [old])
        await folderJournalAtBoot({ desktop: () => true })
        await settleFolderJournalForTests()
        expect(readIndexOf(rig.store).entries).toEqual([])
        expect(rig.store.files.has('consent/folder-undo/p-old')).toBe(false)
    })
})

describe('the boot pass with nothing bound or no store', () => {
    const now = Date.now()

    test('the trim and the sweep run with no workspace bound', async () => {
        const { unbindFolder } = await import('../folderConsent')
        await unbindFolder('ws1')
        const old = entryOf({ op: 'replace', rel: 'a.md', at: now - 31 * 24 * 3_600_000, preKey: 'consent/folder-undo/p-old' })
        const oldKey = `${FOLDER_UNDO_BLOB_PREFIX}${newEntryId(now - 2 * 3_600_000, 'f'.repeat(16))}`
        rig.store.files.set('consent/folder-undo/p-old', enc('old'))
        rig.store.files.set(oldKey, enc('stray'))
        putIndex(rig.store, [old])
        await folderJournalAtBoot({ desktop: () => true })
        await settleFolderJournalForTests()
        expect(readIndexOf(rig.store).entries).toEqual([])
        expect(rig.store.files.has('consent/folder-undo/p-old')).toBe(false)
        expect(rig.store.files.has(oldKey)).toBe(false)
    })

    test('a store that cannot be opened ends the boot pass quietly', async () => {
        h.failStore = true
        try {
            await expect(folderJournalAtBoot({ desktop: () => true })).resolves.toBeUndefined()
        } finally {
            h.failStore = false
        }
    })
})

describe('root keys (J44)', () => {
    test('the windows spellings of one folder give one key', async () => {
        expect(await folderRootKey('C:\\Work\\X')).toBe(await folderRootKey('c:\\work\\x'))
        expect(await folderRootKey('C:\\Work\\X')).not.toBe(await folderRootKey('C:\\Work\\Y'))
    })
})

const MIB = 1024 * 1024
const canonB = 'C:\\work\\b'
const canonC = 'C:\\work\\c'
const blobKeys = (store: { files: Map<string, Uint8Array> }) => [...store.files.keys()].filter((key) => key.startsWith(FOLDER_UNDO_BLOB_PREFIX))
const rowsOf = (count: number, over: Partial<FolderUndoEntry> = {}, from = 0) =>
    Array.from({ length: count }, (_, i) => entryOf({ op: 'create', rel: `f${from + i}.md`, ...over }))

describe('the caps (J2)', () => {
    test('(a) the 51st entry evicts the oldest done entry', async () => {
        const seeded = rowsOf(50)
        putIndex(rig.store, seeded)
        rig.fake.file('a.md', 'old')
        expect(await journaledWrite(replaceInput())).toMatchObject({ ok: true })
        await settleFolderJournalForTests()
        const ids = readIndexOf(rig.store).entries.map((entry) => entry.id)
        expect(ids).toHaveLength(50)
        expect(ids).not.toContain(seeded[0].id)
        expect(ids).toContain(seeded[1].id)
    })

    test('(b) over 50 MiB of copies evicts the oldest done entry and its copy', async () => {
        const big = ['x', 'y'].map((name) => entryOf({ op: 'replace', rel: `${name}.md`, preKey: `${FOLDER_UNDO_BLOB_PREFIX}big-${name}`, size: 26 * MIB }))
        for (const entry of big) {
            rig.store.files.set(entry.preKey as string, enc('copy'))
        }
        putIndex(rig.store, big)
        rig.fake.file('a.md', 'old')
        expect(await journaledWrite(replaceInput())).toMatchObject({ ok: true })
        await settleFolderJournalForTests()
        const ids = readIndexOf(rig.store).entries.map((entry) => entry.id)
        expect(ids).not.toContain(big[0].id)
        expect(ids).toContain(big[1].id)
        expect(rig.store.files.has(big[0].preKey as string)).toBe(false)
        expect(rig.store.files.has(big[1].preKey as string)).toBe(true)
    })

    test('(c) hidden done entries count and pending ones do not, and the index loses the entry before its copy is deleted', async () => {
        const victim = entryOf({ op: 'replace', rel: 'h0.md', ws: 'ws2', rootKey: 'other', preKey: `${FOLDER_UNDO_BLOB_PREFIX}victim`, size: 3 })
        rig.store.files.set(victim.preKey as string, enc('old'))
        const hidden = rowsOf(49, { ws: 'ws2', rootKey: 'other' }, 1)
        const pending = rowsOf(10, { ws: 'ws3', rootKey: 'unbound', state: 'pending' }, 100)
        putIndex(rig.store, [victim, ...hidden, ...pending])
        const indexHadVictim: boolean[] = []
        const remove = rig.store.delete.bind(rig.store)
        rig.store.delete = async (key, condition) => {
            if (key === victim.preKey) {
                indexHadVictim.push(readIndexOf(rig.store).entries.some((entry) => entry.id === victim.id))
            }
            await remove(key, condition)
        }
        rig.fake.file('a.md', 'old')
        expect(await journaledWrite(replaceInput())).toMatchObject({ ok: true })
        await settleFolderJournalForTests()
        const entries = readIndexOf(rig.store).entries
        expect(entries).toHaveLength(60)
        expect(entries.map((entry) => entry.id)).not.toContain(victim.id)
        expect(entries.filter((entry) => entry.state === 'pending')).toHaveLength(10)
        expect(indexHadVictim).toEqual([false])
    })

    test('(d) an append on one root never evicts another root\'s in-flight entry, and a waiting panel is not protected', async () => {
        const fakeC = addRoot(rig, canonC)
        addRoot(rig, canonB)
        await rig.bind('wsC', canonC)
        rig.fake.file('a.md', 'old')
        const hold = rig.holdWire('folder_write')
        const inFlight = journaledWrite(replaceInput())
        await vi.waitFor(() => expect(readIndexOf(rig.store).entries).toHaveLength(1))
        const inFlightId = readIndexOf(rig.store).entries[0].id
        const rootC = await folderRootKey(canonC)
        const pinned = Array.from({ length: 50 }, (_, i) => entryOf({ op: 'create', rel: `c${i}.md`, ws: 'wsC', rootKey: rootC, run: 'rc', postHash: sha(`c${i}`) }))
        putIndex(rig.store, [...readIndexOf(rig.store).entries, ...pinned])
        pinned.forEach((_, i) => fakeC.file(`c${i}.md`, i === 0 ? 'edited' : `c${i}`))
        const pre = await precheckFolderUndo('wsC', canonC, { kind: 'reply', run: 'rc' })
        expect(pre.kind).toBe('choose')

        const onB = await journaledWrite({
            ws: 'wsB', conv: null, run: 'rb', canon: canonB, undo: 'keep', signal: new AbortController().signal,
            op: { op: 'create', rel: 'n.md', bytes: enc('n') },
        })
        expect(onB).toMatchObject({ ok: true })
        await settleFolderJournalForTests()
        const ids = readIndexOf(rig.store).entries.map((entry) => entry.id)
        expect(ids).toHaveLength(51)
        expect(ids).toContain(inFlightId)
        expect(ids).not.toContain(pinned[0].id)
        for (const entry of pinned.slice(1)) {
            expect(ids).toContain(entry.id)
        }
        hold.release()
        expect(await inFlight).toMatchObject({ ok: true })
        if (pre.kind === 'choose') {
            cancelFolderUndo(pre.ticket)
        }
    })

    test('(e) done entries go first and pending entries are never evicted, however many there are', async () => {
        const unbound = (count: number, from: number) => rowsOf(count, { ws: 'ws3', rootKey: 'unbound', state: 'pending' }, from)
        const [oldest] = unbound(1, 0)
        const newer = unbound(48, 10)
        const doneOne = entryOf({ op: 'create', rel: 'x.md', ws: 'ws3', rootKey: 'unbound' })
        putIndex(rig.store, [oldest, doneOne, ...newer])
        rig.fake.file('a.md', 'old')
        expect(await journaledWrite(replaceInput())).toMatchObject({ ok: true })
        await settleFolderJournalForTests()
        let ids = readIndexOf(rig.store).entries.map((entry) => entry.id)
        expect(ids).toHaveLength(51)
        expect(ids).toContain(oldest.id)
        expect(ids).toContain(doneOne.id)

        const others = unbound(50, 200)
        const second = entryOf({ op: 'create', rel: 'old.md', ws: 'ws3', rootKey: 'unbound', state: 'pending' })
        putIndex(rig.store, [second, ...others])
        rig.fake.file('b.md', 'old')
        const input = replaceInput({ op: { op: 'replace', rel: 'b.md', bytes: enc('new'), preHash: sha('old'), preImage: enc('old') } })
        expect(await journaledWrite(input)).toMatchObject({ ok: true })
        await settleFolderJournalForTests()
        ids = readIndexOf(rig.store).entries.map((entry) => entry.id)
        expect(ids).toHaveLength(52)
        expect(ids).toContain(second.id)
        expect(ids).toContain(others[0].id)
    })
})

describe('interleaved appends, trim and sweep (J15)', () => {
    test('two appends under a deferred index write both persist with their copies', async () => {
        const fakeB = addRoot(rig, canonB)
        fakeB.file('b.md', 'oldb')
        rig.fake.file('a.md', 'old')
        rig.store.hold(FOLDER_UNDO_INDEX_KEY)
        const first = journaledWrite(replaceInput())
        const second = journaledWrite(replaceInput({
            canon: canonB, op: { op: 'replace', rel: 'b.md', bytes: enc('newb'), preHash: sha('oldb'), preImage: enc('oldb') },
        }))
        await vi.waitFor(() => expect(blobKeys(rig.store).length).toBeGreaterThan(0))
        rig.store.release(FOLDER_UNDO_INDEX_KEY)
        expect(await first).toMatchObject({ ok: true })
        expect(await second).toMatchObject({ ok: true })
        const entries = readIndexOf(rig.store).entries
        expect(entries.map((entry) => entry.rel).sort()).toEqual(['a.md', 'b.md'])
        for (const entry of entries) {
            expect(rig.store.files.has(entry.preKey as string)).toBe(true)
        }
    })

    test('a boot sweep two hours later keeps the copy of an append whose index write is still in flight', async () => {
        vi.useFakeTimers({ toFake: ['Date'] })
        try {
            rig.fake.file('a.md', 'old')
            rig.store.hold(FOLDER_UNDO_INDEX_KEY)
            const write = journaledWrite(replaceInput())
            await vi.waitFor(() => expect(blobKeys(rig.store)).toHaveLength(1))
            vi.setSystemTime(Date.now() + 2 * 3_600_000)
            const boot = folderJournalAtBoot({ desktop: () => true })
            await new Promise((resolve) => setTimeout(resolve, 20))
            rig.store.release(FOLDER_UNDO_INDEX_KEY)
            expect(await write).toMatchObject({ ok: true })
            await boot
            await settleFolderJournalForTests()
            const entry = readIndexOf(rig.store).entries[0]
            expect(rig.store.files.has(entry.preKey as string)).toBe(true)
            const listing = await listFolderUndo('ws1', rig.canon)
            expect(listing.items.map((item) => item.undoable)).toEqual(['yes'])
        } finally {
            vi.useRealTimers()
        }
    })
})

describe('the sweep with no index (E6)', () => {
    const now = Date.now()

    test('a missing index is swept and nothing is written for it', async () => {
        const oldKey = `${FOLDER_UNDO_BLOB_PREFIX}${newEntryId(now - 2 * 3_600_000, 'c'.repeat(16))}`
        const freshKey = `${FOLDER_UNDO_BLOB_PREFIX}${newEntryId(now - 1000, 'd'.repeat(16))}`
        rig.store.files.set(oldKey, enc('stray'))
        rig.store.files.set(freshKey, enc('stray'))
        expect(rig.store.files.has(FOLDER_UNDO_INDEX_KEY)).toBe(false)
        await folderJournalAtBoot({ desktop: () => true })
        await settleFolderJournalForTests()
        expect(rig.store.files.has(oldKey)).toBe(false)
        expect(rig.store.files.has(freshKey)).toBe(true)
        expect(rig.store.files.has(FOLDER_UNDO_INDEX_KEY)).toBe(false)
        expect(rig.store.log.filter((line) => line === `write ${FOLDER_UNDO_INDEX_KEY}`)).toEqual([])
    })

    test('an unreadable index is never swept', async () => {
        const oldKey = `${FOLDER_UNDO_BLOB_PREFIX}${newEntryId(now - 2 * 3_600_000, 'e'.repeat(16))}`
        rig.store.files.set(oldKey, enc('stray'))
        rig.store.files.set(FOLDER_UNDO_INDEX_KEY, new Uint8Array([0xff, 0xfe]))
        await folderJournalAtBoot({ desktop: () => true })
        await settleFolderJournalForTests()
        expect(rig.store.files.has(oldKey)).toBe(true)
    })
})

describe('a reply that lost older changes (#2888)', () => {
    async function many(count: number, run = 'r1', prefix = 'f'): Promise<void> {
        for (let index = 0; index < count; index++) {
            rig.fake.file(`${prefix}${index}.md`, 'old')
            const rel = `${prefix}${index}.md`
            expect(await journaledWrite(replaceInput({ run, op: { op: 'replace', rel, bytes: enc('new'), preHash: sha('old'), preImage: enc('old') } }))).toMatchObject({ ok: true })
        }
        await settleFolderJournalForTests()
    }
    const reply = () => precheckFolderUndo('ws1', rig.canon, { kind: 'reply', run: 'r1' })
    const rest = () => precheckFolderUndo('ws1', rig.canon, { kind: 'reply', run: 'r1', rest: true })

    test('(RR) E4 a change removed by the age trim is known', async () => {
        await many(2)
        const [first, second] = readIndexOf(rig.store).entries
        putIndex(rig.store, [{ ...first, at: Date.now() - 31 * 24 * 3_600_000 }, second])
        await folderJournalAtBoot({ desktop: () => true })
        await settleFolderJournalForTests()
        expect(readIndexOf(rig.store).entries.map((entry) => entry.id)).toEqual([second.id])
        expect((await reply()).kind).toBe('older-gone')
    })

    test('(RR) E5 a landed change that could not be settled and was later resolved away is known', async () => {
        const base = { run: 'r1', undo: 'keep' as const }
        const hold = rig.holdWire('folder_write')
        const going = journaledWrite(replaceInput({ ...base, op: { op: 'create', rel: 'a.md', bytes: enc('A') } }))
        await vi.waitFor(() => expect(writes()).toHaveLength(1))
        h.failStore = true
        hold.release()
        expect(await going).toMatchObject({ ok: true, settled: false })
        h.failStore = false
        expect(await journaledWrite(replaceInput({ ...base, op: { op: 'delete', rel: 'a.md', preHash: sha('A'), preImage: enc('A') } }))).toMatchObject({ ok: true })
        rig.newLaunch()
        await folderJournalAtBoot({ desktop: () => true })
        await settleFolderJournalForTests()
        expect(readIndexOf(rig.store).entries.map((entry) => entry.op)).toEqual(['delete'])
        expect((await reply()).kind).toBe('older-gone')
    })

    test('(NR) E9 the notice holds nothing: later changes stay and the oldest of the first run leave', async () => {
        await many(51)
        expect((await reply()).kind).toBe('older-gone')
        await many(5, 'r2', 'n')
        const entries = readIndexOf(rig.store).entries
        expect(entries.filter((entry) => entry.run === 'r2').map((entry) => entry.rel)).toEqual(['n0.md', 'n1.md', 'n2.md', 'n3.md', 'n4.md'])
        expect(entries.filter((entry) => entry.run === 'r1')).toHaveLength(45)
        expect(await rest()).toMatchObject({ kind: 'done', result: { restored: 45, total: 45 } })
    })

    test('(NR) a reply with nothing left to undo gets the refusal, not the notice', async () => {
        await many(3)
        putIndex(rig.store, readIndexOf(rig.store).entries.slice(1))
        expect(await rest()).toMatchObject({ kind: 'done', result: { restored: 2 } })
        await settleFolderJournalForTests()
        expect(await reply()).toEqual({ kind: 'refused', reason: 'empty-scope' })
    })

    test('(NR) E9 with nothing left at the confirmation the usual refusal comes', async () => {
        await many(51)
        expect((await reply()).kind).toBe('older-gone')
        await many(50, 'r2', 'n')
        expect(await rest()).toEqual({ kind: 'refused', reason: 'empty-scope' })
    })
})
