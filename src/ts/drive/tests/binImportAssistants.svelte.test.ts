/**
 * T8: the Hybrid assistants over the `.bin` import of a store2 page. A `.bin` carries neither `utilityAssistants` nor
 * `defaultUtilityAssistantId` (the export leaves them out), so the profile keeps the page's own, by value and as they are now,
 * and drops whatever the file's database entry carries under those keys. A defined container that is not an array, a record
 * this build cannot read and a default id that names nothing survive verbatim, and a conversation bound to a page assistant
 * still resolves afterwards. A boot import has no page and installs none.
 *
 * Runs over the real, unmocked `saveDb()` store2 loop in a world of its own against an in-memory store2 backend and a fake
 * Web Locks manager, as `binImportSlashCommands.svelte.test.ts` does. A mocked success here is not evidence of native
 * backend behaviour. The file's database entry is a block-format save of a profile that holds the keys, which is the worst
 * case: it is what an older fork build's `.bin` could carry.
 *
 * Titles: `reproducer` fails when the carry or the drop is absent; `guard` passes before and after. The records use short
 * strings in the file's database entry: msgpackr under Node refuses a string of 64 or more characters.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { h } from 'src/ts/storage/tests/saveLoopMocks.svelte'
import { makeDb } from 'src/ts/storage/tests/saveLoopSupport'
import { createWorldKit, nextCommit, settled, sleepReal, type World } from 'src/ts/storage/tests/saveLoopWorld'
import { startStore2, store2Boot, type Store2Kit } from 'src/ts/storage/tests/store2SaveKit'
import { FakeLockManagerCore, FakeTabLockManagerView } from 'src/ts/storage/tests/fakeWebLocks'
import { assembleDatabase } from 'src/ts/storage/store2/codec'
import { readTreeBytes } from 'src/ts/storage/store2/treeBytes'
import { keyOfTail, readUnit, UNIT_TYPE, type AssetList, type Manifest } from 'src/ts/storage/store2/format'
import { listHolds } from 'src/ts/storage/tests/store2/listsFixtures'
import { createListDerivation } from 'src/ts/storage/store2/lists'
import { fakeLists, seededEnv } from 'src/ts/storage/tests/store2/codecFixtures'
import { readerOver } from 'src/ts/storage/tests/store2/legacyFixtures'
import type { Store2Session } from 'src/ts/storage/store2/session'
import type { Committer } from 'src/ts/storage/store2/commit'
import type { Database } from 'src/ts/storage/database.svelte'
import * as kitCommit from 'src/ts/storage/store2/commit'
import { conversation, turn } from 'src/ts/storage/tests/store2/conversationFixtures'

vi.setConfig({ testTimeout: 60_000 })

type ImportStreamModule = typeof import('src/ts/storage/store2/legacy/importStream')
type Arm = 'whole' | 'stream'

/** The arm the running test is in, and what the streamed prepare decided in it (`onPrepared`, once per attempt that reached it). */
const armBox = vi.hoisted(() => ({ arm: 'whole' as 'whole' | 'stream', verdicts: [] as string[] }))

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
    const k = await startStore2({ db: h.db as unknown as Database, lists: createListDerivation() })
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

async function currentKey(page: Page): Promise<string | undefined> {
    return (await page.k.commitKey()).current?.key
}

async function storedDatabase(page: Page): Promise<Entry> {
    const read = await readTreeBytes(page.k.memory, (await currentKey(page)) as string)
    if (read.status !== 'ok') {
        throw new Error(`The stored tree reads ${read.status}.`)
    }
    return assembleDatabase(read.tree.manifest, read.tree.source) as unknown as Entry
}

/** The asset list the current manifest names for the config unit. */
async function configAssetList(page: Page): Promise<AssetList> {
    const entries = page.k.memory.snapshot()
    const key = (await currentKey(page)) as string
    const manifest = readUnit(entries.get(key) as Uint8Array, UNIT_TYPE.manifest)
    if (manifest.status !== 'ok') {
        throw new Error(`The current manifest is ${manifest.status}.`)
    }
    const list = readUnit(entries.get(keyOfTail((manifest.value.body as Manifest).fixed.configAl[0])) as Uint8Array, UNIT_TYPE.assetList)
    if (list.status !== 'ok') {
        throw new Error(`The config asset list is ${list.status}.`)
    }
    return list.value.body as AssetList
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
async function loadBin(page: Page, bytes: Uint8Array): Promise<void> {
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
    await observeArm(page)
}


// ---- fixtures ----

/** The page's record, shaped as `createAssistant` writes it. */
function pageEntry(): Entry {
    return { v: 1, id: 'page-1', presetId: 'p-1', name: 'Helper' }
}

/** The file's own record, which the import must drop. */
function fileEntry(): Entry {
    return { ...pageEntry(), id: 'file-1', name: 'file-assistant-marker' }
}

/** A newer build's record, hand-added (no writer produces `v: 2`): this build cannot read it. */
const NEWER_BUILD_RECORD: Entry = { v: 2, id: 'future-1', presetId: 'p-2', future: { deep: [1, 2] } }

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
// ---- the whole and the stream arm ----

/** What one import showed: the fields the two arms must give alike. */
interface ArmView {
    errors: string[]
    reloads: number
    /** The committed current tree as JSON with the minted ids replaced; null when it cannot be read. */
    stored: string | null
}

interface ArmRecord {
    view: ArmView
    verdicts: string[]
}

/** By test name without the arm: the last import of the test in each arm. */
const observed = new Map<string, Partial<Record<Arm, ArmRecord>>>()

/** Records what the import that just ended showed, under the running test's name, for the arm agreement test at the end of the file. */
async function observeArm(page: Page): Promise<void> {
    let stored: string | null = null
    try {
        stored = JSON.stringify(await storedDatabase(page)).replace(/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}/g, '<id>')
    } catch {
        stored = null
    }
    const view: ArmView = {
        errors: vi.mocked(page.alert.alertError).mock.calls.map((call) => String(call[0])),
        reloads: vi.mocked(window.location.reload).mock.calls.length,
        stored,
    }
    const name = (expect.getState().currentTestName ?? '').replace(/ \((whole|stream) arm\)/, '')
    observed.set(name, { ...observed.get(name), [armBox.arm]: { view, verdicts: [...armBox.verdicts] } })
}

for (const arm of ['whole', 'stream'] as const) describe(`the Hybrid assistants over the .bin import of a store2 page (${arm} arm)`, () => {
    beforeEach(() => { armBox.arm = arm })

    test('T8 reproducer M18: the page\'s list and default are kept by value, an unreadable record included; the file\'s own are dropped', async () => {
        const page = await openPage()
        await pageHolds(page, { utilityAssistants: [pageEntry(), NEWER_BUILD_RECORD], defaultUtilityAssistantId: 'page-1' })

        await loadBin(page, await binWith(page, { utilityAssistants: [fileEntry()], defaultUtilityAssistantId: 'file-1' }))

        const stored = await storedDatabase(page)
        expect(stored.mainPrompt).toBe('backup')
        expect(stored.utilityAssistants).toEqual([pageEntry(), NEWER_BUILD_RECORD])
        expect(stored.defaultUtilityAssistantId).toBe('page-1')
        expect(JSON.stringify(stored)).not.toContain('file-assistant-marker')
        expect(JSON.stringify(stored)).not.toContain('file-1')
    })

    test('G5 guard (passes before and after): the page\'s reads epochs are kept by value, a non-string one included', async () => {
        const page = await openPage()
        const held = [{ ...pageEntry(), readsEpoch: 'page-epoch' }, { ...NEWER_BUILD_RECORD, readsEpoch: 5 }]
        await pageHolds(page, { utilityAssistants: held })

        await loadBin(page, await binWith(page, { utilityAssistants: [fileEntry()] }))

        expect((await storedDatabase(page)).utilityAssistants).toEqual(held)
    })

    test('E2b-T4 reproducer: the page\'s side-chat assistant id is kept by value, a non-string included; the file\'s own is dropped', async () => {
        const page = await openPage()
        await pageHolds(page, { utilityAssistants: [pageEntry()], sideChatAssistantId: 'page-1' })

        await loadBin(page, await binWith(page, { utilityAssistants: [fileEntry()], sideChatAssistantId: 'file-side-marker' }))

        const stored = await storedDatabase(page)
        expect(stored.sideChatAssistantId).toBe('page-1')
        expect(JSON.stringify(stored)).not.toContain('file-side-marker')
    })

    test('E2b-T4 reproducer: a non-string side-chat id on the page survives verbatim', async () => {
        const page = await openPage()
        await pageHolds(page, { sideChatAssistantId: 7 })

        await loadBin(page, await binWith(page, { sideChatAssistantId: 'file-side-marker' }))

        expect((await storedDatabase(page)).sideChatAssistantId).toBe(7)
    })

    test('E2b-T4 guard: a page without the pointer ends without it, whatever the file carries', async () => {
        const page = await openPage()

        await loadBin(page, await binWith(page, { sideChatAssistantId: 'file-side-marker' }))

        const stored = await storedDatabase(page)
        expect(Object.hasOwn(stored, 'sideChatAssistantId')).toBe(false)
        expect(JSON.stringify(stored)).not.toContain('file-side-marker')
    })

    test('T10 reproducer: an assistant with an icon and a state image survives the import, and the stored config list names both images', async () => {
        const icon = `assets/${'4f'.repeat(32)}.png`
        const state = `assets/${'5a'.repeat(32)}.gif`
        const withImages = { ...pageEntry(), icon, states: { working: state } }
        const page = await openPage()
        await pageHolds(page, { utilityAssistants: [withImages], defaultUtilityAssistantId: 'page-1' })

        await loadBin(page, await binWith(page, { utilityAssistants: [fileEntry()] }))

        const stored = await storedDatabase(page)
        expect(stored.utilityAssistants).toEqual([withImages])
        const list = await configAssetList(page)
        expect(listHolds(list, icon)).toBe(true)
        expect(listHolds(list, state)).toBe(true)
    })

    test('T8 reproducer: a conversation bound to a page assistant still resolves after the import', async () => {
        const page = await openPage()
        const bound = conversation('bound-1', [turn('t1', 'user', 'hi'), turn('t2', 'assistant', 'yo')], { mode: 'hybrid', assistantId: 'page-1' })
        await pageHolds(page, { utilityAssistants: [pageEntry()], utilityConversations: [bound] })

        await loadBin(page, await binWith(page, { utilityAssistants: [fileEntry()] }))

        const stored = await storedDatabase(page)
        const kept = (stored.utilityAssistants as Entry[]).map((record) => record.id)
        const conversations = stored.utilityConversations as Array<{ record: Entry }>
        expect(conversations).toHaveLength(1)
        expect(kept).toContain(conversations[0].record.assistantId)
    })

    // E2-T22 (MC-15242). The page's built-in record is the literal shape `seedBuiltinIris` writes (this harness holds the page
    // in its own module graph, so the seed is not called here); the file is a block-format save of a db with no `irisEnabled`,
    // as the fork export and an upstream file are.
    const BUILTIN: Entry = { v: 1, id: '0f3c9a52-7d1e-4b8a-9c21-5e6f4a7b8c90', presetId: '6a2d4e81-3b5c-4f97-a0d8-1c2e3f4a5b6d', name: 'Iris', persona: 'own', readsAppData: true }
    const BUILTIN_PRESET: Entry = { id: '6a2d4e81-3b5c-4f97-a0d8-1c2e3f4a5b6d', name: 'Iris', instructions: '', model: 'm' }

    test('E2-T22 reproducer: an import that leaves Iris off turns only the built-in reads off, and keeps the record, preset, default and conversation (T6b: the record and preset stay)', async () => {
        const second: Entry = { v: 1, id: 'page-2', presetId: 'p-1', name: 'Second', readsAppData: true }
        const page = await openPage()
        const bound = conversation('bound-1', [turn('t1', 'user', 'hi'), turn('t2', 'assistant', 'yo')], { mode: 'hybrid', assistantId: BUILTIN.id as string })
        await pageHolds(page, {
            irisEnabled: true,
            taskPresets: [BUILTIN_PRESET],
            utilityAssistants: [BUILTIN, second],
            defaultUtilityAssistantId: BUILTIN.id,
            utilityConversations: [bound],
        })

        await loadBin(page, await binWith(page, {}))

        const stored = await storedDatabase(page)
        expect(stored.irisEnabled).not.toBe(true)
        expect(stored.utilityAssistants).toEqual([{ ...BUILTIN, readsAppData: false, readsEpoch: expect.any(String) }, second])
        expect(stored.taskPresets).toEqual([BUILTIN_PRESET])
        expect(stored.defaultUtilityAssistantId).toBe(BUILTIN.id)
        const conversations = stored.utilityConversations as Array<{ record: Entry }>
        expect(conversations).toHaveLength(1)
        expect(conversations[0].record.assistantId).toBe(BUILTIN.id)
        expect(vi.mocked(window.location.reload)).toHaveBeenCalledTimes(1)
    })

    test('T8 reproducer: with nothing on the page, the file\'s own keys create none', async () => {
        const page = await openPage()

        await loadBin(page, await binWith(page, { utilityAssistants: [fileEntry()], defaultUtilityAssistantId: 'file-1' }))

        const stored = await storedDatabase(page)
        expect(Object.hasOwn(stored, 'utilityAssistants')).toBe(false)
        expect(Object.hasOwn(stored, 'defaultUtilityAssistantId')).toBe(false)
        expect(JSON.stringify(stored)).not.toContain('file-assistant-marker')
    })

    test('T8 reproducer: a container that is not an array and a default id that names nothing survive verbatim', async () => {
        const page = await openPage()
        await pageHolds(page, { utilityAssistants: { v: 9, future: { marker: 'future-container' } }, defaultUtilityAssistantId: 'nobody' })

        await loadBin(page, await binWith(page, { utilityAssistants: [fileEntry()] }))

        const stored = await storedDatabase(page)
        expect(stored.utilityAssistants).toEqual({ v: 9, future: { marker: 'future-container' } })
        expect(stored.defaultUtilityAssistantId).toBe('nobody')
    })

    test('T8 guard: a page with no fields and a file with none leaves the profile without the keys', async () => {
        const page = await openPage()

        await loadBin(page, await binWith(page, {}))

        const stored = await storedDatabase(page)
        expect(Object.hasOwn(stored, 'utilityAssistants')).toBe(false)
        expect(Object.hasOwn(stored, 'defaultUtilityAssistantId')).toBe(false)
    })

    test('guard (passes before and after): an upstream-shaped .bin leaves the RapidCBS switch off, with the page holding true beforehand', async () => {
        const page = await openPage()
        await pageHolds(page, { rapidCbsEngine: true, useExperimental: true })
        expect((await storedDatabase(page)).rapidCbsEngine).toBe(true)

        await loadBin(page, await binWith(page, {}))

        const stored = await storedDatabase(page)
        expect(stored.mainPrompt).toBe('backup')
        expect(stored.rapidCbsEngine).toBeUndefined()
        expect(vi.mocked(window.location.reload)).toHaveBeenCalledTimes(1)
    })

    test('guard (passes before and after): an upstream-shaped .bin leaves the slow-plugin warning switch off, with the page holding true beforehand', async () => {
        const page = await openPage()
        await pageHolds(page, { pluginSlowNotice: true })
        expect((await storedDatabase(page)).pluginSlowNotice).toBe(true)

        await loadBin(page, await binWith(page, {}))

        const stored = await storedDatabase(page)
        expect(stored.mainPrompt).toBe('backup')
        expect(stored.pluginSlowNotice).toBeUndefined()
        expect(vi.mocked(window.location.reload)).toHaveBeenCalledTimes(1)
    })

    // Compatibility guard (passes before and after): `useLegacyCBS` is an upstream key outside the leave-out list, so a .bin that holds it keeps it.
    test('guard (passes before and after): a .bin holding useLegacyCBS true stores true', async () => {
        const page = await openPage()

        await loadBin(page, await binWith(page, { useLegacyCBS: true }))

        expect((await storedDatabase(page)).useLegacyCBS).toBe(true)
    })

    // Compatibility guard (passes before and after): the import stores the file's own fields and invents no key; the
    // default is applied where the stored database is read at boot (databaseLegacyCbsDefault.test.ts).
    test('guard (passes before and after): a .bin without useLegacyCBS leaves the key unset in the store', async () => {
        const page = await openPage()

        await loadBin(page, await binWith(page, {}))

        expect(Object.hasOwn(await storedDatabase(page), 'useLegacyCBS')).toBe(false)
    })

    // T5a/T5b (#2646). The record of removed Iris history imports is fork-only: no `.bin` carries it (the exporter deletes it),
    // so the import keeps the page's own, by value and verbatim, beside the page's conversations.
    const REMOVED_MAP = { 'current_dialogue': { at: 11 }, 'dialogue:gone': { at: 22, future: ['kept'] } }

    test('T5a reproducer M6a: the page\'s removed-import record and its imported conversation survive a .bin that has none', async () => {
        const page = await openPage()
        const imported = conversation('imp-1', [turn('t1', 'user', 'hi'), turn('t2', 'assistant', 'yo')], { mode: 'hybrid', importedFrom: 'dialogue:alive' })
        await pageHolds(page, { irisHistoryImports: REMOVED_MAP, utilityConversations: [imported] })

        await loadBin(page, await binWith(page, {}))

        const stored = await storedDatabase(page)
        expect(stored.mainPrompt).toBe('backup')
        expect(stored.irisHistoryImports).toEqual(REMOVED_MAP)
        const conversations = stored.utilityConversations as Array<{ record: Entry }>
        expect(conversations).toHaveLength(1)
        expect(conversations[0].record.importedFrom).toBe('dialogue:alive')
    })

    test('T5b reproducer M6b: the file\'s own record is dropped when the page has none', async () => {
        const page = await openPage()

        await loadBin(page, await binWith(page, { irisHistoryImports: { 'dialogue:file-marker': { at: 5 } } }))

        const stored = await storedDatabase(page)
        expect(Object.hasOwn(stored, 'irisHistoryImports')).toBe(false)
        expect(JSON.stringify(stored)).not.toContain('file-marker')
    })

    test('T5b reproducer M6b: a container this build cannot read on the page survives verbatim, and the file\'s own record is dropped', async () => {
        const page = await openPage()
        await pageHolds(page, { irisHistoryImports: 'not-a-map' })

        await loadBin(page, await binWith(page, { irisHistoryImports: { 'dialogue:file-marker': { at: 5 } } }))

        const stored = await storedDatabase(page)
        expect(stored.irisHistoryImports).toBe('not-a-map')
        expect(JSON.stringify(stored)).not.toContain('file-marker')
    })
})

// The arm tests above ran first (one file, tests in order): what each import showed in the two arms must be equal.
describe('the whole arm and the stream arm agree', () => {
    test('every import showed the same error texts, reload count and stored database in both arms', () => {
        const compared: string[] = []
        for (const [name, arms] of observed) {
            if (arms.whole === undefined || arms.stream === undefined) {
                continue
            }
            compared.push(name)
            expect(arms.whole.verdicts.filter((verdict) => verdict === 'stream'), `${name}: the whole arm streamed`).toEqual([])
            expect(arms.stream.verdicts.filter((verdict) => verdict === 'whole'), `${name}: the stream arm fell back to the whole path`).toEqual([])
            expect(arms.stream.view, name).toEqual(arms.whole.view)
        }
        expect(compared.length).toBeGreaterThan(0)
        expect([...observed.values()].some((arms) => arms.stream?.verdicts.includes('stream')), 'no import took the streamed path').toBe(true)
    })
})

describe('the Hybrid assistants over the imports that have no page', () => {
    /** The config fields of a built commit: the field table of its config unit, decoded. */
    function configOf(built: { units: { bytes: Uint8Array }[] }): Entry | null {
        for (const unit of built.units) {
            if (unit.bytes[5] === UNIT_TYPE.configRoot) {
                const read = readUnit(unit.bytes, UNIT_TYPE.configRoot)
                if (read.status === 'ok' || read.status === 'stale') {
                    return (read.value.body as unknown as { f: Entry }).f
                }
            }
        }
        return null
    }

    async function buildConfig(tree: Entry, request: Entry): Promise<Entry> {
        const { prepareImport, buildImport } = await import('src/ts/storage/store2/legacy/importTree')
        const { createKeyMint } = await import('src/ts/storage/store2/commit')
        const source = { tree: tree as unknown as Database }
        const prepared = await prepareImport({ source, reader: readerOver(new Map()), lists: fakeLists, env: seededEnv(5), ...request }, {
            async confirmIncomplete() { return true },
        })
        if ('status' in prepared) {
            throw new Error(`The import stopped: ${prepared.status}`)
        }
        const built = await buildImport(prepared.plan).build({ mint: createKeyMint(seededEnv(6), null).mint, seq: 1, now: 1 })
        const config = configOf(built as unknown as { units: { bytes: Uint8Array }[] })
        if (config === null) {
            throw new Error('The build holds no config unit.')
        }
        return config
    }

    test('T8 reproducer: prepareImport drops the tree\'s own keys when no carry is passed (the boot import passes none)', async () => {
        await openPage()
        const { makeDb: freshDb } = await import('src/ts/storage/tests/saveLoopSupport')
        const tree = { ...freshDb('file', ['alpha']), utilityAssistants: [fileEntry()], defaultUtilityAssistantId: 'file-1' } as Entry

        const config = await buildConfig(tree, {})

        expect(Object.hasOwn(config, 'utilityAssistants')).toBe(false)
        expect(Object.hasOwn(config, 'defaultUtilityAssistantId')).toBe(false)
    })

    test('T8 reproducer: prepareImport sets the carry the request names, and the tree\'s own is gone', async () => {
        await openPage()
        const { makeDb: freshDb } = await import('src/ts/storage/tests/saveLoopSupport')
        const tree = { ...freshDb('file', ['alpha']), utilityAssistants: [fileEntry()], defaultUtilityAssistantId: 'file-1' } as Entry

        const config = await buildConfig(tree, { utilityAssistants: [pageEntry()], defaultUtilityAssistantId: 'page-1' })

        expect(config.utilityAssistants).toEqual([pageEntry()])
        expect(config.defaultUtilityAssistantId).toBe('page-1')
    })

    test('E2b-T4 reproducer: prepareImport drops the tree\'s own side-chat id without a carry and sets the request\'s with one', async () => {
        await openPage()
        const { makeDb: freshDb } = await import('src/ts/storage/tests/saveLoopSupport')
        const tree = { ...freshDb('file', ['alpha']), sideChatAssistantId: 'file-side-marker' } as Entry

        expect(Object.hasOwn(await buildConfig(tree, {}), 'sideChatAssistantId')).toBe(false)
        expect((await buildConfig(tree, { sideChatAssistantId: 'page-1' })).sideChatAssistantId).toBe('page-1')
    })
})