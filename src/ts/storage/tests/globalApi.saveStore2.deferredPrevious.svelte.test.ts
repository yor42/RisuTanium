/**
 * The save loop over a store2 page booted through the real dispatch while the acknowledged encoding is still deferred:
 * the real, unmocked `saveDb()` loop over a reactive `DBState`, as `globalApi.saveStore2.viewState.svelte.test.ts` runs it,
 * over an in-memory store2 backend whose every write call is logged with the build count and the deferred state at that
 * moment. Trees come from the real writer; only the failure of the build is injected. A mocked success here is not
 * evidence of native backend behaviour.
 *
 * Labels: new behaviour (a property the deferral is built to have; each fails when its rule is broken).
 */
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { h } from 'src/ts/storage/tests/saveLoopMocks.svelte'
import { createWorldKit, sleepReal, until, type World } from 'src/ts/storage/tests/saveLoopWorld'
import { bootThroughDispatch, countedBackend, createClock, savedDatabase, seedTree, testEnv, type CountedBackend } from 'src/ts/storage/tests/store2SaveKit'
import { buildSmall, fakeLists } from 'src/ts/storage/tests/store2/codecFixtures'
import { createMemoryPreviousHint } from 'src/ts/storage/store2/deferredPrevious'
import { previousOfTree } from 'src/ts/storage/store2/previousOfTree'
import type { Database } from 'src/ts/storage/database.svelte'

vi.setConfig({ testTimeout: 40_000 })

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
    h.broadcasts.length = 0
    h.channels.length = 0
    vi.doUnmock('src/ts/storage/dbChangeEffects.svelte')
    // The factory runs inside the world's own module graph, so the state and the effects share one Svelte runtime.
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
    vi.spyOn(console, 'log').mockImplementation(() => { })
    vi.spyOn(console, 'warn').mockImplementation(() => { })
    vi.spyOn(console, 'error').mockImplementation(() => { })
    vi.spyOn(console, 'debug').mockImplementation(() => { })
})

afterEach(() => {
    worlds.parkAll()
    Reflect.deleteProperty(document, 'visibilityState')
    vi.doMock('src/ts/platform', () => ({ isTauri: false, isNodeServer: false, isIOS: () => false }))
    vi.restoreAllMocks()
})

/** The store2 write calls a page makes: exactly the commit-protocol keys (the page's other storage does not pass through the backend). */
const STORE2_WRITES: ReadonlySet<string> = new Set(['casCommit', 'casFence', 'commitOrdinary', 'putUnit', 'removeBatch'])

interface WriteSample {
    name: string
    computes: number
    state: string
}

interface Page {
    w: World
    counted: CountedBackend
    stores: typeof import('src/ts/stores.svelte')
    db: Entry
    /** Every store2 write call since the boot returned, with the build count and the deferred state when it was made. */
    log: WriteSample[]
    computes(): number
}

const characters = (db: Entry): Entry[] => db.characters as Entry[]

/** Boots a profile that keeps every character resident through the real dispatch; the loop is not started yet. */
async function bootedPage(options: { failing?: boolean } = {}): Promise<Page> {
    const clock = createClock()
    const log: WriteSample[] = []
    let armed = false
    let computes = 0
    let stateOf = (): string => 'pending'
    const counted = countedBackend({
        hooks: {
            before: (name) => {
                if (armed && STORE2_WRITES.has(name)) {
                    log.push({ name, computes, state: stateOf() })
                }
            },
        },
    })
    const seedDb = JSON.parse(JSON.stringify(buildSmall(4))) as Database
    ;(seedDb as unknown as Entry).archiveCharacters = false
    await seedTree(counted.backend, seedDb, testEnv(clock, 4242), fakeLists)
    counted.reset()
    h.db = {} as Entry
    const w = await worlds.startWorld({
        kind: 'tauri',
        startLoop: false,
        boot: async (world) => {
            const { CodecAssembleError } = await import('src/ts/storage/store2/codec')
            const booted = await bootThroughDispatch(counted.backend, {
                kind: 'tauri',
                lists: fakeLists,
                previousHint: createMemoryPreviousHint(),
                previousCompute: (tree) => {
                    computes += 1
                    const previous = previousOfTree(tree)
                    if (options.failing === true) {
                        throw new CodecAssembleError('The order names an entity that no shard lists.')
                    }
                    return previous
                },
            })
            if (booted.result.kind !== 'store2') {
                throw new Error(`The boot answered ${booted.result.kind}.`)
            }
            h.db = booted.result.database as unknown as Entry
            world.pageMode.setPageStorageMode({ kind: 'unset' })
        },
    })
    const stores = await import('src/ts/stores.svelte')
    ;(stores.DBState as { db: unknown }).db = h.db
    h.db = (stores.DBState as { db: unknown }).db as Entry
    const { getActiveStore2Save } = await import('src/ts/storage/store2/saveActive')
    stateOf = () => getActiveStore2Save()?.deferredPrevious?.state() ?? 'absent'
    expect(stateOf()).toBe('pending')
    expect(computes).toBe(0)
    armed = true
    return { w, counted, stores, db: h.db, log, computes: () => computes }
}

/** Edits the first character the way the page does and marks it for save, before the loop starts (the boot window). */
function editFirst(page: Page): string {
    const slot = characters(page.db)[0]
    slot.personality = 'edited before the build'
    page.w.marks.markCharacterForSave(slot.chaId as string)
    return slot.chaId as string
}

function expectEveryWriteAfterBuild(page: Page): void {
    expect(page.log.length).toBeGreaterThan(0)
    for (const sample of page.log) {
        expect(sample, sample.name).toMatchObject({ computes: 1, state: 'ready' })
    }
}

describe('T2: a save requested before the build commits only after it', () => {
    test('with no trigger but the loop itself, the first store2 write call follows the one build and the edit is saved', async () => {
        const page = await bootedPage()
        editFirst(page)
        let committed = false
        page.w.api.afterNextSaveCommit(() => { committed = true })

        page.w.start()
        await until(() => committed, 'the first commit', 15_000)

        expectEveryWriteAfterBuild(page)
        expect(page.computes()).toBe(1)
        expect((await savedDatabase(page.counted.memory)).characters[0]).toMatchObject({ personality: 'edited before the build' })
    })
})

describe('T5: a hidden page builds and saves without any frame trigger', () => {
    test('the save requested through the hide path commits after the loop builds the encoding', async () => {
        const page = await bootedPage()
        editFirst(page)
        Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true })
        let committed = false
        page.w.api.afterNextSaveCommit(() => { committed = true })

        page.w.start()
        page.w.api.requestSaveNow()
        await until(() => committed, 'the first commit of the hidden page', 15_000)

        expectEveryWriteAfterBuild(page)
        expect(page.computes()).toBe(1)
    })
})

describe('T6: a build that fails after the boot stops saving once and writes nothing', () => {
    test('the stop reason, one notice, no store2 write, the page unsaved', async () => {
        const page = await bootedPage({ failing: true })
        editFirst(page)
        const { get } = await import('svelte/store')
        const { language } = await import('src/lang')
        const { alertToast } = await import('src/ts/alert')

        page.w.start()
        await until(() => get(page.stores.savingStoppedReason) === 'stored-unreadable', 'the saving stop', 15_000)
        await sleepReal(1600)

        expect(page.log).toEqual([])
        const told = vi.mocked(alertToast).mock.calls.filter(([shown]) => shown === language.savingStoppedStoredUnreadableMessage)
        expect(told).toHaveLength(1)
        expect(page.w.api.isSaveClean()).toBe(false)
        expect(page.w.api.hasUnsavedSaveMarks()).toBe(true)
        expect(page.computes()).toBe(1)
    })
})
