/**
 * The plugin turn-off of the question after a crash (#1588) through the real store2 save loop: answering "Turn off"
 * switches the named V3 plugin off and marks a boot write, and the first pass commits `enabled: false` for that plugin
 * only. Compatibility guard of the save chain (it passes only with the new ask, which it calls). The `alertSelect` of this world is the shared mock that answers with h.selectAnswer.
 *
 * Same world as `globalApi.saveStore2.packTurnOff.svelte.test.ts`: the real, unmocked `saveDb()` over a reactive `DBState`,
 * an in-memory store2 backend and a planted record under the plugin boot key. A mocked success here is not evidence of
 * native backend behaviour.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { h } from 'src/ts/storage/tests/saveLoopMocks.svelte'
import { createWorldKit, nextCommit, settled, sleepReal, type World } from 'src/ts/storage/tests/saveLoopWorld'
import { startStore2, store2Boot, type Store2Kit } from 'src/ts/storage/tests/store2SaveKit'
import { buildSmall } from 'src/ts/storage/tests/store2/codecFixtures'
import { createListDerivation } from 'src/ts/storage/store2/lists'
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
    // The turn-off restores the scheme through the real colour module.
    vi.doUnmock('src/ts/gui/colorscheme')
    vi.doMock('src/ts/stores.svelte', async () => {
        const { proxy } = await import('svelte/internal/client')
        const { writable } = await import('svelte/store')
        // No explicit write hook: the first pass commits the turn-off through the real save loop. In this world the effects' first run asks for a pass of its own, so this file does not prove the boot-write mark; the ask tests do.
        const DBState = proxy({ db: {} as Entry })
        const selectedCharID = writable(-1)
        return {
            DBState,
            selectedCharID,
            selIdState: { selId: -1 },
            alertStore: writable({ type: 'none', msg: '' }),
            MobileGUI: writable(false),
            botMakerMode: writable(false),
            loadedStore: writable(false),
            LoadingStatusState: { text: '' },
            ReloadGUIPointer: writable(0),
            bodyIntercepterStore: writable(null),
            savingStoppedReason: writable(null),
            frozenSaveKeysStore: writable([]),
            CustomCSSStore: writable(''),
            SafeModeStore: writable(false),
        } as unknown as typeof import('src/ts/stores.svelte')
    })
    vi.doMock('src/ts/process/coldstorage.svelte', async () => ({
        getColdStorageItem: vi.fn(),
        writeColdStorageUnit: async () => 'written',
        readColdStorageItem: async () => ({ status: 'missing' }),
    }))
    vi.spyOn(console, 'log').mockImplementation(() => { })
    vi.spyOn(console, 'warn').mockImplementation(() => { })
    vi.spyOn(console, 'error').mockImplementation(() => { })
    vi.spyOn(console, 'debug').mockImplementation(() => { })
})

afterEach(() => {
    worlds.parkAll()
    vi.doUnmock('src/ts/storage/svelteStatePatch')
    vi.doMock('src/ts/platform', () => ({ isTauri: false, isNodeServer: false, isIOS: () => false }))
    vi.restoreAllMocks()
})

interface Page {
    w: World
    k: Store2Kit
    db: Entry
    flush(): void
}

const RECORD_KEY = 'derived/plugin-boot/loading.json'

function pluginEntry(name: string, version: '3.0' | '2.1'): Entry {
    return { name, script: `// ${name}`, arguments: {}, realArg: {}, customLink: [], argMeta: {}, version, enabled: true }
}

function pluginProfile(): Database {
    return {
        ...buildSmall(2),
        plugins: [pluginEntry('Crashy', '3.0'), pluginEntry('Bystander', '3.0'), pluginEntry('Legacy', '2.1')],
    } as unknown as Database
}

/** Starts the loop over `pluginProfile()` with the record planted; `beforeStart` runs while the boot window is open. */
async function startPage(beforeStart: () => void | Promise<void>): Promise<Page> {
    const db = pluginProfile()
    h.db = db as unknown as Entry
    const k = await startStore2({ db, lists: createListDerivation() })
    const record = new TextEncoder().encode(JSON.stringify({ v: 1, loading: ['Crashy', 'Legacy'] }))
    const w = await worlds.startWorld({ kind: 'tauri', startLoop: false, boot: store2Boot(k), files: new Map([[RECORD_KEY, record]]) })
    const stores = await import('src/ts/stores.svelte')
    const { flushSync } = await import('svelte')
    ;(stores.DBState as { db: unknown }).db = h.db
    h.db = (stores.DBState as { db: unknown }).db as Entry
    await beforeStart()
    w.start()
    await sleepReal(150)
    return { w, k, db: h.db, flush: flushSync }
}

/** Runs the real question; the shared `alertSelect` mock of this world answers with `answer`. */
async function askAndAnswer(answer: string): Promise<void> {
    h.selectAnswer = answer
    const { askAboutPluginsFromLastStart } = await import('src/ts/plugins/pluginBootAsk')
    await askAboutPluginsFromLastStart()
}

async function savedPlugins(page: Page): Promise<Entry[]> {
    return ((await page.k.saved()) as unknown as { plugins: Entry[] }).plugins
}

describe('the plugin turn-off after a crash is saved by the first pass', () => {
    test('Turn off before the save loop starts commits enabled false for the named V3 plugin only', async () => {
        const page = await startPage(() => askAndAnswer('0'))
        await settled(page.w)

        const saved = await savedPlugins(page)

        expect(saved.map((p) => [p.name, p.enabled])).toEqual([['Crashy', false], ['Bystander', true], ['Legacy', true]])
    })

    test('Keep on commits no change', async () => {
        const page = await startPage(() => askAndAnswer('1'))
        await settled(page.w)

        const saved = await savedPlugins(page)

        expect(saved.map((p) => [p.name, p.enabled])).toEqual([['Crashy', true], ['Bystander', true], ['Legacy', true]])
    })
})