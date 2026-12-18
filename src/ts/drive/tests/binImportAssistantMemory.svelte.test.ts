/**
 * T-A11: the assistant memory over the `.bin` import of a store2 page. A `.bin` carries no `utilityMemory` (the export leaves
 * it out), so the profile keeps the page's own, by value and as it is now, and drops whatever the file's database entry carries
 * under that key. An inert container (a newer `v`, a non-array member) and an entry this build cannot read survive verbatim,
 * on the whole path (`prepareImport`) and on the streamed path (`importStream`) alike. A boot import has no page and installs
 * none.
 *
 * Runs over the real, unmocked `saveDb()` store2 loop in a world of its own against an in-memory store2 backend and a fake
 * Web Locks manager, as `binImportAssistants.svelte.test.ts` does. A mocked success here is not evidence of native backend
 * behaviour. The file's database entry is a block-format save of a profile that holds the key, which is the worst case: it is
 * what an older fork build's `.bin` could carry.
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
import { readUnit, UNIT_TYPE } from 'src/ts/storage/store2/format'
import { fakeLists, seededEnv } from 'src/ts/storage/tests/store2/codecFixtures'
import { readerOver } from 'src/ts/storage/tests/store2/legacyFixtures'
import type { Store2Session } from 'src/ts/storage/store2/session'
import type { Committer } from 'src/ts/storage/store2/commit'
import type { Database } from 'src/ts/storage/database.svelte'
import * as kitCommit from 'src/ts/storage/store2/commit'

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

function note(id: string, text: string): Entry {
    return { v: 1, id, assistantId: 'a-1', audience: 'private', author: { kind: 'user' }, text, createdAt: 1, updatedAt: 1 }
}

/** The page's container, shaped as the writers write it. */
function pageContainer(): Entry {
    return { v: 1, notes: [note('page-n1', 'page-note-marker')], legacyChats: { v: 1, choice: 'include', at: 1 }, recallCount: 5 }
}

/** The file's own container, which the import must drop. */
function fileContainer(): Entry {
    return { v: 1, notes: [note('file-n1', 'file-note-marker')] }
}

/** A newer build's note, hand-added (no writer produces `v: 2`): this build cannot read it. */
const NEWER_NOTE: Entry = { v: 2, id: 'future-1', assistantId: 'a-1', body: { deep: [1, 2] } }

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

for (const arm of ['whole', 'stream'] as const) describe(`the assistant memory over the .bin import of a store2 page (${arm} arm)`, () => {
    beforeEach(() => { armBox.arm = arm })

    test('T-A11 reproducer: the page\'s container is kept by value, an unreadable note included; the file\'s own is dropped', async () => {
        const page = await openPage()
        const held = { ...pageContainer(), notes: [...(pageContainer().notes as Entry[]), NEWER_NOTE] }
        await pageHolds(page, { utilityMemory: held })

        await loadBin(page, await binWith(page, { utilityMemory: fileContainer() }))

        const stored = await storedDatabase(page)
        expect(stored.mainPrompt).toBe('backup')
        expect(stored.utilityMemory).toEqual(held)
        expect(JSON.stringify(stored)).not.toContain('file-note-marker')
        expect(JSON.stringify(stored)).not.toContain('file-n1')
    })

    test('T-A11 reproducer: with nothing on the page, the file\'s own key creates none', async () => {
        const page = await openPage()

        await loadBin(page, await binWith(page, { utilityMemory: fileContainer() }))

        const stored = await storedDatabase(page)
        expect(Object.hasOwn(stored, 'utilityMemory')).toBe(false)
        expect(JSON.stringify(stored)).not.toContain('file-note-marker')
    })

    test('T-A11 reproducer: a v2 container survives verbatim', async () => {
        const inertV2 = { v: 2, future: { marker: 'future-container' } }
        const page = await openPage()
        await pageHolds(page, { utilityMemory: inertV2 })

        await loadBin(page, await binWith(page, { utilityMemory: fileContainer() }))

        expect((await storedDatabase(page)).utilityMemory).toEqual(inertV2)
    })

    test('T-A11 reproducer: a v1 container with object notes survives verbatim too', async () => {
        const objectNotes = { v: 1, notes: { 'page-n1': note('page-n1', 'page-note-marker') } }
        const page = await openPage()
        await pageHolds(page, { utilityMemory: objectNotes })

        await loadBin(page, await binWith(page, { utilityMemory: fileContainer() }))

        expect((await storedDatabase(page)).utilityMemory).toEqual(objectNotes)
    })

    test('T-A11 guard: a page with no field and a file with none leaves the profile without the key', async () => {
        const page = await openPage()

        await loadBin(page, await binWith(page, {}))

        expect(Object.hasOwn(await storedDatabase(page), 'utilityMemory')).toBe(false)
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

describe('the assistant memory over the imports that have no page', () => {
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

    test('T-A11 reproducer: prepareImport drops the tree\'s own key when no carry is passed (the boot import passes none)', async () => {
        await openPage()
        const { makeDb: freshDb } = await import('src/ts/storage/tests/saveLoopSupport')
        const tree = { ...freshDb('file', ['alpha']), utilityMemory: fileContainer() } as Entry

        const config = await buildConfig(tree, {})

        expect(Object.hasOwn(config, 'utilityMemory')).toBe(false)
    })

    test('T-A11 reproducer: prepareImport sets the carry the request names, and the tree\'s own is gone', async () => {
        await openPage()
        const { makeDb: freshDb } = await import('src/ts/storage/tests/saveLoopSupport')
        const tree = { ...freshDb('file', ['alpha']), utilityMemory: fileContainer() } as Entry

        const config = await buildConfig(tree, { utilityMemory: pageContainer() })

        expect(config.utilityMemory).toEqual(pageContainer())
    })
})
