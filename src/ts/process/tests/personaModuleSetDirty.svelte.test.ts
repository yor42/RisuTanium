/**
 * Dirty tracking of `risutaniumPersonaModules` over the real save loop and the real change effects on an active store2 session whose store
 * is an in-memory backend. A writer's whole-root assignment through the reactive database (including the first creation of the key) reaches
 * the saved config, and an unchanged pass writes nothing. The memo of the reader hands out one frozen plain array for a proxied root. A mocked success
 * here is not evidence of native backend behaviour. Module and persona ids are synthetic.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { h } from 'src/ts/storage/tests/saveLoopMocks.svelte'
import { createWorldKit, settled, sleepReal, type World } from 'src/ts/storage/tests/saveLoopWorld'
import { startStore2, store2Boot, type Store2Kit } from 'src/ts/storage/tests/store2SaveKit'
import { buildSmall } from 'src/ts/storage/tests/store2/codecFixtures'
import { createListDerivation } from 'src/ts/storage/store2/lists/derive'
import type { Database, StoredDatabase } from 'src/ts/storage/database.svelte'
import { PID_P, SET_P_M1 } from 'src/ts/process/tests/personaModuleSetFixtures'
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
    // The real effects: `saveLoopMocks.svelte.ts` replaces them, and an edit is noticed only by them.
    vi.doUnmock('src/ts/storage/dbChangeEffects.svelte')
    vi.doMock('src/ts/process/modules', () => ({
        moduleUpdate: vi.fn(async () => {}),
        refreshModules: vi.fn(),
        bumpModuleGui: vi.fn(),
    }))
    // The kit gives each world a fresh module graph with its own copy of Svelte's runtime; the state and the effects
    // must share one runtime, so the factory runs inside the world's graph.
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
    vi.doMock('src/ts/platform', () => ({ isTauri: false, isNodeServer: false, isIOS: () => false }))
    vi.restoreAllMocks()
})


interface Page {
    w: World
    k: Store2Kit
    /** The reactive database the loop and the change effects read. */
    db: Entry
    flush(): void
}

function profile(): Database {
    const db = buildSmall(2) as unknown as Record<string, unknown>
    db.personas = [{ name: 'P', icon: '', personaPrompt: '', note: '', id: PID_P }]
    db.selectedPersona = 0
    return db as unknown as Database
}

async function startPage(db: Database): Promise<Page> {
    h.db = db as unknown as Entry
    const k = await startStore2({ db, lists: createListDerivation() })
    const w = await worlds.startWorld({ kind: 'tauri', startLoop: false, boot: store2Boot(k) })
    const stores = await import('src/ts/stores.svelte')
    const { flushSync } = await import('svelte')
    ;(stores.DBState as { db: unknown }).db = h.db
    h.db = (stores.DBState as { db: unknown }).db as Entry
    w.start()
    await sleepReal(150)
    return { w, k, db: h.db, flush: flushSync }
}

describe('the persona module sets over the real save loop on a store2 session', () => {
    test('T10: the first creation of the key and a later edit reach the saved config; an unchanged pass writes nothing', async () => {
        const { setPersonaModule } = await import('src/ts/process/personaModuleSets')
        const page = await startPage(profile())
        await settled(page.w)
        expect('risutaniumPersonaModules' in page.db).toBe(false)

        expect(setPersonaModule(page.db as never, PID_P, { id: 'm1' }, true)).toBe('written')
        page.flush()
        await settled(page.w)
        let saved = await page.k.saved() as unknown as StoredDatabase
        expect((saved as unknown as Entry).risutaniumPersonaModules).toEqual(SET_P_M1)

        expect(setPersonaModule(page.db as never, PID_P, { id: 'm2' }, true)).toBe('written')
        page.flush()
        await settled(page.w)
        saved = await page.k.saved() as unknown as StoredDatabase
        expect((saved as unknown as Entry).risutaniumPersonaModules).toEqual({ v: 1, sets: [{ persona: PID_P, modules: ['m1', 'm2'] }] })

        const mark = page.k.memory.snapshot()
        expect(setPersonaModule(page.db as never, PID_P, { id: 'm2' }, true)).toBe('unchanged')
        await sleepReal(300)
        await settled(page.w)
        expect(page.k.writtenSince(mark)).toEqual([])
    })

    test('T33: repeated reads of one proxied root return one frozen non-proxy array', async () => {
        const { setPersonaModule, personaSetRefsFor } = await import('src/ts/process/personaModuleSets')
        const page = await startPage(profile())
        setPersonaModule(page.db as never, PID_P, { id: 'm1' }, true)
        const first = personaSetRefsFor(page.db.risutaniumPersonaModules, PID_P)
        expect(first).toEqual(['m1'])
        expect(Object.isFrozen(first)).toBe(true)
        expect(personaSetRefsFor(page.db.risutaniumPersonaModules, PID_P)).toBe(first)
        expect(first).not.toBe((page.db.risutaniumPersonaModules as { sets: { modules: string[] }[] }).sets[0].modules)
    })
})