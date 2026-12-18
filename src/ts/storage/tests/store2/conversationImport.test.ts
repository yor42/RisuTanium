/**
 * Saved Utility conversations and history limits over the `.bin` import of a store2 page (#1266 S1, T12): a `.bin` carries
 * neither (the export leaves them out), so the profile keeps the page's own `utilityConversations` and
 * `utilityHistoryLimits` and drops whatever the file's database entry carries under those keys. A placeholder the page holds
 * is kept through the import by the Refs of the import's own base manifest.
 *
 * Runs over the real, unmocked `saveDb()` store2 loop in a world of its own, as `workspaceImport.test.ts` does, through the
 * real `LoadLocalBackup()`. Titles: `R` is a reproducer and fails on the base; `G` is a guard and passes before and after.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { h } from 'src/ts/storage/tests/saveLoopMocks.svelte'
import { makeDb } from 'src/ts/storage/tests/saveLoopSupport'
import { createWorldKit, nextCommit, settled, sleepReal, type World } from 'src/ts/storage/tests/saveLoopWorld'
import { startStore2, store2Boot, type Store2Kit } from 'src/ts/storage/tests/store2SaveKit'
import { FakeLockManagerCore, FakeTabLockManagerView } from 'src/ts/storage/tests/fakeWebLocks'
import { assembleDatabase } from 'src/ts/storage/store2/codec'
import { readTreeBytes } from 'src/ts/storage/store2/treeBytes'
import { markLiveKeys } from 'src/ts/storage/store2/gc/mark'
import type { JsonObject } from 'src/ts/storage/blockFrame'
import { FRAME_HEADER_BYTES, keyOfRef, readUnit, UNIT_TYPE, type ConversationPage, type Manifest } from 'src/ts/storage/store2/format'
import type { Store2Session } from 'src/ts/storage/store2/session'
import type { Committer } from 'src/ts/storage/store2/commit'
import type { Database } from 'src/ts/storage/database.svelte'
import * as kitCommit from 'src/ts/storage/store2/commit'

vi.setConfig({ testTimeout: 60_000 })

type ImportStreamModule = typeof import('src/ts/storage/store2/legacy/importStream')

/** The arm the running test is in, and what the streamed prepare decided in it (`onPrepared`, once per attempt that reached it). */
const armBox = vi.hoisted(() => ({ arm: 'whole' as 'whole' | 'stream', verdicts: [] as string[], refusedBeforeStream: false }))

vi.mock(import('src/ts/platform'), () => ({
    isTauri: false,
    isNodeServer: false,
    isIOS: () => false,
}) as unknown as typeof import('src/ts/platform'))

const worlds = createWorldKit({
    parked: h.parked,
    getDb: () => h.db,
    setDb: (db) => { h.db = db },
    nextId: () => ++h.worldCount,
})

type Entry = Record<string, unknown>

const originalLocks = Object.getOwnPropertyDescriptor(window.navigator, 'locks')

beforeAll(() => {
    class FakeChannel {
        onmessage: ((event: { data: unknown }) => void) | null = null
        constructor(public name: string) { h.channels.push(this) }
        postMessage(data: unknown) { h.broadcasts.push(data) }
        close() {}
    }
    Object.defineProperty(window, 'BroadcastChannel', { value: FakeChannel, configurable: true, writable: true })
    Object.defineProperty(globalThis, 'BroadcastChannel', { value: FakeChannel, configurable: true, writable: true })
})

beforeEach(() => {
    vi.clearAllMocks()
    armBox.verdicts = []
    armBox.refusedBeforeStream = false
    h.broadcasts.length = 0
    h.channels.length = 0
    vi.doUnmock('src/ts/storage/dbChangeEffects.svelte')
    vi.doMock('src/ts/stores.svelte', async () => {
        const { proxy } = await import('svelte/internal/client')
        const { writable } = await import('svelte/store')
        return {
            DBState: proxy({ db: {} as Entry }),
            selectedCharID: writable(-1),
            selIdState: { selId: -1 },
            alertStore: writable({ type: 'none', msg: '' }),
            MobileGUI: writable(false),
            botMakerMode: writable(false),
            loadedStore: writable(false),
            LoadingStatusState: { text: '' },
            ReloadGUIPointer: writable(0),
            bodyIntercepterStore: writable(null),
            savingStoppedReason: writable(''),
            frozenSaveKeysStore: writable([]),
        } as unknown as typeof import('src/ts/stores.svelte')
    })
    vi.doMock('src/ts/process/coldstorage.svelte', async () => ({
        getColdStorageItem: vi.fn(),
        getColdStorageBackupKey: (await import('src/ts/process/coldstorageData')).getColdStorageBackupKey,
        readColdStorageItem: async () => ({ status: 'missing' }),
        setColdStorageItem: vi.fn(async () => false),
    }))
    // The arm seam: production never passes `minUnits`, so the streamed prepare is steered here, through the module the
    // page's import loads. The whole arm never reaches the threshold; the stream arm always does.
    vi.doMock('src/ts/storage/store2/legacy/importStream', async () => {
        const actual = await vi.importActual<ImportStreamModule>('src/ts/storage/store2/legacy/importStream')
        return {
            ...actual,
            prepareImportStream: (request: Parameters<ImportStreamModule['prepareImportStream']>[0], hooks: Parameters<ImportStreamModule['prepareImportStream']>[1]) => actual.prepareImportStream({
                ...request,
                stream: {
                    ...request.stream,
                    minUnits: armBox.arm === 'stream' ? 0 : Number.POSITIVE_INFINITY,
                    onPrepared: (verdict) => {
                        armBox.verdicts.push(verdict)
                        request.stream.onPrepared?.(verdict)
                    },
                },
            }, hooks),
        }
    })
    // The committer of the page is built by the kit in this file's module graph, the import code runs in the world's: a
    // streamed commit always runs under a bulk marker and fails with the kit's `Store2BulkAbortError`, which the import
    // must recognise by class as it does in the one graph of the app.
    vi.doMock('src/ts/storage/store2/commit', async () => ({
        ...await vi.importActual<typeof import('src/ts/storage/store2/commit')>('src/ts/storage/store2/commit'),
        Store2BulkAbortError: kitCommit.Store2BulkAbortError,
    }))
    vi.spyOn(console, 'log').mockImplementation(() => { })
    vi.spyOn(console, 'warn').mockImplementation(() => { })
    vi.spyOn(console, 'error').mockImplementation(() => { })
    vi.spyOn(console, 'debug').mockImplementation(() => { })
})

afterEach(async () => {
    worlds.parkAll()
    vi.doMock('src/ts/platform', () => ({ isTauri: false, isNodeServer: false, isIOS: () => false }))
    vi.restoreAllMocks()
    if (originalLocks) {
        Object.defineProperty(window.navigator, 'locks', originalLocks)
    } else {
        Object.defineProperty(window.navigator, 'locks', { value: undefined, configurable: true })
    }
})

interface Page {
    w: World
    k: Store2Kit
    db: Entry
    flush(): void
    alert: typeof import('src/ts/alert')
}

async function openPage(): Promise<Page> {
    const locks = new FakeLockManagerCore()
    Object.defineProperty(window.navigator, 'locks', { value: new FakeTabLockManagerView(locks, 'this'), configurable: true })
    h.db = makeDb('base', ['alpha', 'beta'])
    const k = await startStore2({ db: h.db as unknown as Database })
    const w = await worlds.startWorld({ kind: 'tauri', startLoop: false, boot: store2Boot(k) })
    const stores = await import('src/ts/stores.svelte')
    const { flushSync } = await import('svelte')
    ;(stores.DBState as { db: unknown }).db = h.db
    h.db = (stores.DBState as { db: unknown }).db as Entry
    const bootActive = await import('src/ts/storage/store2/bootActive')
    const page: Page = { w, k, db: h.db, flush: flushSync, alert: await import('src/ts/alert') }
    bootActive.setStore2BootSession({ kind: 'tauri', backend: k.counted.backend, committer: k.committer as Committer } as unknown as Store2Session)
    w.pageMode.setPageStorageMode({ kind: 'store2' })
    vi.mocked(page.alert.alertConfirm).mockImplementation(async () => true)
    vi.spyOn(page.alert.alertStore, 'set').mockImplementation(() => { })
    vi.spyOn(window.location, 'reload').mockImplementation(() => { })
    vi.spyOn(window.history, 'replaceState').mockImplementation(() => { })
    w.start()
    await sleepReal(150)
    await settled(w)
    return page
}

async function currentTree(page: Page): Promise<{ manifest: Manifest, stored: Entry }> {
    const key = (await page.k.commitKey()).current?.key as string
    const read = await readTreeBytes(page.k.memory, key)
    if (read.status !== 'ok') {
        throw new Error(`The stored tree reads ${read.status}.`)
    }
    return { manifest: read.tree.manifest, stored: assembleDatabase(read.tree.manifest, read.tree.source) as unknown as Entry }
}

/** The entries of the conversation pages the page's current manifest names. */
async function storedPageEntries(page: Page): Promise<Entry[]> {
    const { manifest } = await currentTree(page)
    const refs = manifest.fixed.utilityConversations ?? []
    const stored = await page.k.memory.readUnits(refs.map(ref => keyOfRef(ref)))
    return refs.flatMap((ref) => {
        const unit = readUnit(stored.get(keyOfRef(ref)) as Uint8Array, UNIT_TYPE.utilityConversationPage)
        if (unit.status !== 'ok') {
            throw new Error(`The conversation page reads ${unit.status}.`)
        }
        return (unit.value.body as ConversationPage).conversations as unknown as Entry[]
    })
}

// ---- .bin construction ----

function binEntry(name: string, data: Uint8Array): Uint8Array {
    const nameBytes = new TextEncoder().encode(name)
    const out = new Uint8Array(4 + nameBytes.length + 4 + data.length)
    const view = new DataView(out.buffer)
    view.setUint32(0, nameBytes.length, true)
    out.set(nameBytes, 4)
    view.setUint32(4 + nameBytes.length, data.length, true)
    out.set(data, 8 + nameBytes.length)
    return out
}

function binOf(...entries: Uint8Array[]): Uint8Array {
    const out = new Uint8Array(entries.reduce((total, entry) => total + entry.length, 0))
    let offset = 0
    for (const entry of entries) {
        out.set(entry, offset)
        offset += entry.length
    }
    return out
}

async function blockFileBytes(page: Page, db: Entry): Promise<Uint8Array> {
    const encoder = new page.w.encoderFixture.RisuSaveEncoder()
    await encoder.init(db as unknown as Database, { compression: false })
    await encoder.set(db as unknown as Database, { character: [], chat: [], botPreset: false, modules: false, loadouts: false, plugins: false, pluginCustomStorage: false })
    return new Uint8Array(encoder.encode()!)
}

const AVATAR = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12])

/** Drives the real `LoadLocalBackup()` with `bytes` as the chosen file and awaits its change handler. */
async function loadBin(bytes: Uint8Array): Promise<void> {
    const { LoadLocalBackup } = await import('src/ts/drive/backuplocal')
    const realCreateElement = document.createElement.bind(document)
    let input: HTMLInputElement | null = null
    const spy = vi.spyOn(document, 'createElement').mockImplementation((tag: string) => {
        const element = realCreateElement(tag)
        if (tag === 'input') {
            input = element as HTMLInputElement
        }
        return element
    })
    try {
        LoadLocalBackup()
        const chosen = input as HTMLInputElement | null
        if (chosen === null) {
            throw new Error('LoadLocalBackup did not create a file input')
        }
        Object.defineProperty(chosen, 'files', { value: [new File([bytes as unknown as Uint8Array<ArrayBuffer>], 'backup.bin')], configurable: true })
        await (chosen.onchange as unknown as (event: Event) => Promise<void>).call(chosen, new Event('change'))
    } finally {
        spy.mockRestore()
    }
}

// ---- fixtures ----

function conv(id: string): Entry {
    return {
        id,
        record: { mode: 'utility', workspaceId: null, preset: null, title: `Title ${id}`, createdAt: 1, updatedAt: 2, futureRecord: { n: [1] } },
        turns: [{ id: `${id}1`, role: 'user', content: `ask ${id}`, at: 1000, state: 'done' }, { id: `${id}2`, role: 'assistant', content: `answer ${id}`, at: 1001, state: 'done', futureTurn: 7 }],
    }
}

const pageConversationsList = (): Entry[] => [conv('page-A'), conv('page-B')]
const fileConversationsList = (): Entry[] => [conv('FROM-FILE')]
const PAGE_LIMITS = { count: 12, turnBytes: 32768, futureLimit: { a: 1 } }
const FILE_LIMITS = { count: 3, turnBytes: 99999 }

/** A `.bin` whose database entry is a block-format save of a profile holding `fileFields`. */
async function binWith(page: Page, fileFields: Entry): Promise<Uint8Array> {
    const source = { ...makeDb('backup', ['alpha']), ...fileFields } as Entry
    return binOf(binEntry('golden-avatar.png', AVATAR), binEntry('database.risudat', await blockFileBytes(page, source)))
}

async function pageHolds(page: Page, fields: Entry): Promise<void> {
    await nextCommit(page.w, () => {
        Object.assign(page.db, fields)
        page.flush()
    })
}

for (const arm of ['whole', 'stream'] as const) describe(`utility conversations over the .bin import of a store2 page (${arm} arm)`, () => {
    beforeEach(() => { armBox.arm = arm })
    afterEach(() => {
        // The arm really ran: the stream arm took the streamed prepare, the whole arm never did.
        const streamed = armBox.verdicts.includes('stream')
        expect(streamed || (arm === 'stream' && armBox.refusedBeforeStream)).toBe(arm === 'stream')
    })

    test('T12a R: the page\'s conversations and limits are kept by value with every key; the file\'s own are dropped', async () => {
        const page = await openPage()
        await pageHolds(page, { utilityConversations: pageConversationsList(), utilityHistoryLimits: PAGE_LIMITS })

        await loadBin(await binWith(page, { utilityConversations: fileConversationsList(), utilityHistoryLimits: FILE_LIMITS }))

        const { manifest, stored } = await currentTree(page)
        expect(stored.mainPrompt).toBe('backup')
        expect(stored.utilityConversations).toEqual(pageConversationsList())
        expect(stored.utilityHistoryLimits).toEqual(PAGE_LIMITS)
        expect(JSON.stringify(stored)).not.toContain('FROM-FILE')
        expect(manifest.fixed.utilityConversations).toHaveLength(1)
        expect(manifest.req).toContain('utility-conversations')
    })

    test('T12a R: a placeholder the page holds keeps its stored units through the import', async () => {
        const page = await openPage()
        await pageHolds(page, { utilityConversations: pageConversationsList() })
        const held = (await storedPageEntries(page)).find(entry => entry.id === 'page-B')
        expect(held).toBeDefined()
        await pageHolds(page, { utilityConversations: [conv('page-A'), { id: 'page-B', storedEntry: held, cause: 'damaged' }] })

        await loadBin(await binWith(page, { utilityConversations: fileConversationsList() }))

        const { stored } = await currentTree(page)
        expect(stored.mainPrompt).toBe('backup')
        expect(stored.utilityConversations).toEqual(pageConversationsList())
        expect(JSON.stringify(stored)).not.toContain('FROM-FILE')
    })

    test('T12b R: with no conversations and no limits on the page, the file\'s own create no unit, no field and no token', async () => {
        const page = await openPage()

        await loadBin(await binWith(page, { utilityConversations: fileConversationsList(), utilityHistoryLimits: FILE_LIMITS }))

        const { manifest, stored } = await currentTree(page)
        expect(stored.mainPrompt).toBe('backup')
        expect(Object.hasOwn(stored, 'utilityConversations')).toBe(false)
        expect(Object.hasOwn(stored, 'utilityHistoryLimits')).toBe(false)
        expect(Object.hasOwn(manifest.fixed, 'utilityConversations')).toBe(false)
        expect(manifest.req).not.toContain('utility-conversations')
        expect(JSON.stringify(stored)).not.toContain('FROM-FILE')
    })

    test('T12b R: a page with conversations and a file with none keeps the page\'s', async () => {
        const page = await openPage()
        await pageHolds(page, { utilityConversations: pageConversationsList(), utilityHistoryLimits: PAGE_LIMITS })

        await loadBin(await binWith(page, {}))

        const { stored } = await currentTree(page)
        expect(stored.mainPrompt).toBe('backup')
        expect(stored.utilityConversations).toEqual(pageConversationsList())
        expect(stored.utilityHistoryLimits).toEqual(PAGE_LIMITS)
    })

    test('T12 R guard (passes on the base too): an import leaves every checklist value of the page unchanged: v1 with a top-level extra, an item-extra value and version 2', async () => {
        const page = await openPage()
        const checklists: unknown[] = [
            { v: 1, items: [{ text: 'a', status: 'done' }], future: { n: [1] } },
            { v: 1, items: [{ text: 'a', status: 'todo', activeForm: 'b' }] },
            { v: 2, items: [{ text: 'a', status: 'todo' }] },
        ]
        const held = checklists.map((checklist, index) => ({ ...conv(`page-C${index}`), record: { ...(conv('x').record as Entry), checklist } }))
        await pageHolds(page, { utilityConversations: held })

        await loadBin(await binWith(page, { utilityConversations: fileConversationsList() }))

        const { stored } = await currentTree(page)
        expect((stored.utilityConversations as Array<{ record: Entry }>).map((item) => item.record.checklist)).toEqual(checklists)
        expect(stored.utilityConversations).toEqual(held)
    })

    test('T40 R: an import of an unrelated file leaves the record, turn and limit extras unchanged', async () => {
        const page = await openPage()
        await pageHolds(page, { utilityConversations: pageConversationsList(), utilityHistoryLimits: PAGE_LIMITS })

        await loadBin(await binWith(page, {}))

        const { stored } = await currentTree(page)
        const first = (stored.utilityConversations as Entry[])[0] as { record: Entry, turns: Entry[] }
        expect(first.record.futureRecord).toEqual({ n: [1] })
        expect(first.turns[1].futureTurn).toBe(7)
        expect((stored.utilityHistoryLimits as Entry).futureLimit).toEqual({ a: 1 })
    })
})

describe('T31 (d): the import names a placeholder\'s stored units again from the saved page', () => {
    test('R: a placeholder whose in-memory entry names less than the saved page gets the saved page\'s entry, whose units the mark keeps', async () => {
        const page = await openPage()
        await pageHolds(page, { utilityConversations: pageConversationsList() })
        const held = (await storedPageEntries(page)).find(entry => entry.id === 'page-B') as { id: string, record: unknown[], chunks: unknown[][] } | undefined
        expect(held).toBeDefined()
        expect(held!.chunks.length).toBeGreaterThan(0)
        const keptKeys = [keyOfRef(held!.record as never), ...held!.chunks.map(ref => keyOfRef(ref as never))]
        // The page's copy lost the chunk Refs (a copy the saved page has not caught up with); only the saved page names them.
        const stale = { id: 'page-B', storedEntry: { id: 'page-B', record: held!.record, chunks: [] }, cause: 'damaged' } as JsonObject
        const readable = conv('page-A') as JsonObject

        const { withStoredConversationRefs } = await import('src/ts/drive/storeImport')
        const { indexOfCommitKey } = await import('src/ts/storage/store2/legacy/importTree')
        const backend = page.k.memory
        const named = await withStoredConversationRefs({ backend }, [readable, stale], () => indexOfCommitKey({ committer: page.k.committer as Committer, backend }))

        expect(named).toHaveLength(2)
        expect(named[0]).toBe(readable)
        expect(named[1]).toMatchObject({ id: 'page-B', cause: 'damaged', storedEntry: held })
        const marked = await markLiveKeys(backend, await backend.readCommit())
        expect(marked.status).toBe('marked')
        if (marked.status === 'marked') {
            for (const key of keptKeys) {
                expect(marked.live.has(key)).toBe(true)
            }
        }
    })
})

for (const arm of ['whole', 'stream'] as const) describe(`T31 (d): a real damaged unit survives a .bin import, named and kept (${arm} arm)`, () => {
    beforeEach(() => { armBox.arm = arm })
    afterEach(() => {
        expect(armBox.verdicts.includes('stream')).toBe(arm === 'stream')
    })

    for (const part of ['record', 'chunk'] as const) test(`R: a CRC-damaged ${part} of a placeholder stays a damaged placeholder with its bytes after the import`, async () => {
        const page = await openPage()
        await pageHolds(page, { utilityConversations: pageConversationsList() })
        const held = (await storedPageEntries(page)).find(entry => entry.id === 'page-B') as { id: string, record: unknown[], chunks: unknown[][] }
        const target = part === 'record' ? keyOfRef(held.record as never) : keyOfRef(held.chunks[0] as never)
        const bytes = new Uint8Array(page.k.memory.snapshot().get(target) as Uint8Array)
        bytes[FRAME_HEADER_BYTES + 1] ^= 0xff
        ;(page.k.memory as unknown as { poke(key: string, replacement: Uint8Array): void }).poke(target, bytes)
        await pageHolds(page, { utilityConversations: [conv('page-A'), { id: 'page-B', storedEntry: held, cause: 'damaged' }] })

        await loadBin(await binWith(page, { utilityConversations: fileConversationsList() }))

        const afterKey = (await page.k.commitKey()).current?.key as string
        const read = await readTreeBytes(page.k.memory, afterKey)
        expect(read.status).toBe('ok')
        if (read.status !== 'ok') {
            return
        }
        expect((read.kept ?? []).map(unit => unit.key)).toContain(target)
        const stored = assembleDatabase(read.tree.manifest, read.tree.source, { placeholderConversations: new Set((read.kept ?? []).map(unit => unit.key)) }) as unknown as Entry
        expect(stored.mainPrompt).toBe('backup')
        const list = stored.utilityConversations as Entry[]
        expect(list.map(item => item.id)).toEqual(['page-A', 'page-B'])
        expect(list[1].cause).toBe('damaged')
        expect(list[1].storedEntry).toEqual(held)
        const marked = await markLiveKeys(page.k.memory, await page.k.memory.readCommit())
        expect(marked.status).toBe('marked')
        if (marked.status === 'marked') {
            expect(marked.live.has(target)).toBe(true)
        }
        expect(page.k.memory.snapshot().has(target)).toBe(true)
    })
})
