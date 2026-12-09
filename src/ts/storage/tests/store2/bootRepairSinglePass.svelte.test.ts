/**
 * The boot's repair pass in its single-pass order (`prepareDatabase`, the repairs on the raw tree, `checkCharOrder`, one
 * `setDatabase`) over the real save loop and the real change effects on an active store2 session whose store is an
 * in-memory backend, against the order the boot used before (`setDatabase`, repairs on the live tree, `setDatabase`,
 * `checkCharOrder`). Both feed the same stored profile, then the first save pass settles. What this pins: the first save
 * writes the same units and leaves the same stored profile whichever order ran; the id of a preset the repair appended
 * and the persona ids are stored as the live tree holds them; the purged character is not in the store; running the
 * repairs a second time over the installed tree changes nothing. A mocked success here is not evidence of native backend
 * behaviour.
 *
 * Labels: (G) compatibility guards: the oracle is the old order run in the same test, and no application code changes
 * with them.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { h } from 'src/ts/storage/tests/saveLoopMocks.svelte'
import { createWorldKit, settled, sleepReal, type World } from 'src/ts/storage/tests/saveLoopWorld'
import { startStore2, store2Boot, type Store2Kit } from 'src/ts/storage/tests/store2SaveKit'
import { buildSmall } from 'src/ts/storage/tests/store2/codecFixtures'
import { createListDerivation } from 'src/ts/storage/store2/lists/derive'
import type { Database } from 'src/ts/storage/database.svelte'

vi.setConfig({ testTimeout: 40_000 })

vi.mock(import('src/ts/platform'), () => ({
    isTauri: false,
    isNodeServer: false,
    isIOS: () => false,
}) as unknown as typeof import('src/ts/platform'))

// A counter in place of random ids, so the two orders mint the same ids.
const ids = vi.hoisted(() => ({ next: 0 }))
vi.mock('uuid', async (importOriginal) => ({
    ...(await importOriginal<typeof import('uuid')>()),
    v4: () => `id-${++ids.next}`,
}))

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
    // The boot steps run the real `database.svelte`, which reaches these modules through the processing modules; the
    // loop reads the same state through its `getDatabase`.
    for (const path of ['src/ts/storage/database.svelte', 'src/ts/parser/parser.svelte', 'src/ts/gui/colorscheme']) {
        vi.doUnmock(path)
    }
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

/**
 * A profile that needs every repair: sparse characters, an expired trashed character out of the order, an out-of-range
 * preset index with a root legacy key (so the preset the repair appends shows whether the connections migration ran
 * before it), a persona without an id and a selection that names none, a missing character order.
 */
function everythingProfile(): { db: Database, trashedId: string } {
    const db = buildSmall(3) as unknown as Entry
    const characters = db.characters as Entry[]
    characters[1].trashTime = 1
    const trashedId = characters[1].chaId as string
    db.botPresets = [{ name: 'Kept', id: 'preset-kept', slot: 1 }]
    db.botPresetsId = 9
    db.proxyKey = 'sk-legacy'
    db.forceReplaceUrl = 'https://proxy.invalid/v1'
    db.personas = [{ name: 'Alone', personaPrompt: '', icon: '', note: '', largePortrait: false }]
    db.selectedPersona = 4
    delete db.characterOrder
    db.formatversion = 4
    return { db: db as unknown as Database, trashedId }
}

interface Run {
    w: World
    k: Store2Kit
    /** The unit types the first save pass wrote, sorted. */
    written: string[]
    /** The stored profile once the pass settled, as JSON. */
    saved: Entry
    /** The live database once the pass settled, as JSON. */
    live: Entry
}

type Order = 'single-pass' | 'old'

/** The boot's steps over the world's own module graph: the real `database.svelte` and `bootRepair.ts` over the world's state. */
async function bootSteps(w: World) {
    const stores = await import('src/ts/stores.svelte')
    const actual = await import('src/ts/storage/database.svelte')
    const { repairBootDatabase } = await import('src/ts/storage/bootRepair')
    const { takePresetIdsMinted } = await import('src/ts/storage/presetMeta')
    const { takeConnectionsMigrated } = await import('src/ts/connections/migrate')
    const { takeStoredVertexTokenDropped } = await import('src/ts/storage/legacyVertexToken')
    const { markBootWrite } = await import('src/ts/bootWindow')
    const state = stores.DBState as unknown as { db: Database }
    return {
        state,
        /** The install pass of a store2 boot: nothing reaches the live state before the one `setDatabase`. */
        async singlePass(tree: Database): Promise<void> {
            actual.prepareDatabase(tree)
            await repairBootDatabase(tree, { ask: false })
            w.api.checkCharOrder(tree)
            actual.setDatabase(tree)
        },
        /** The order the boot used before: install, repair the live tree, install again, order the characters. */
        async oldOrder(tree: Database): Promise<void> {
            actual.setDatabase(tree)
            await repairBootDatabase(state.db, { ask: true })
            actual.setDatabase(state.db)
            w.api.checkCharOrder(state.db)
        },
        /** The repairs once more over the installed tree. */
        async again(): Promise<void> {
            await repairBootDatabase(state.db, { ask: false })
            actual.setDatabase(state.db)
            w.api.checkCharOrder(state.db)
        },
        /** The boot's shared tail: ids minted or a migration run since the last take mark the boot write. */
        finish(): void {
            const minted = takePresetIdsMinted()
            const migrated = takeConnectionsMigrated()
            const dropped = takeStoredVertexTokenDropped()
            if (minted || migrated || dropped) {
                markBootWrite()
            }
        },
        snapshot(): Entry {
            return JSON.parse(JSON.stringify($state.snapshot(state.db))) as Entry
        },
    }
}

/**
 * The boot order over the stored profile: the tree a boot reads from the store is repaired and installed in `order`, the
 * boot's tail marks its write as the shared tail of the boot does, then the first save pass runs and settles.
 */
async function bootInOrder(order: Order, db: Database): Promise<Run> {
    const k = await startStore2({ db, lists: createListDerivation() })
    const w = await worlds.startWorld({ kind: 'tauri', startLoop: false, boot: store2Boot(k) })
    const steps = await bootSteps(w)
    const tree = await k.saved()
    ids.next = 0
    if (order === 'single-pass') {
        await steps.singlePass(tree)
    } else {
        await steps.oldOrder(tree)
    }
    steps.finish()
    const mark = k.memory.snapshot()
    w.start()
    await sleepReal(150)
    await settled(w)
    return {
        w,
        k,
        written: k.writtenSince(mark),
        saved: JSON.parse(JSON.stringify(await k.saved())) as Entry,
        live: steps.snapshot(),
    }
}

describe('the single-pass boot order over the real save loop on a store2 session', () => {
    test('T5-3 (G) the first save writes the units and the stored profile the old order writes', async () => {
        const single = await bootInOrder('single-pass', everythingProfile().db)
        const old = await bootInOrder('old', everythingProfile().db)

        expect(single.written.length).toBeGreaterThan(0)
        expect(single.written).toEqual(old.written)
        expect(single.saved).toEqual(old.saved)
        expect(single.live).toEqual(old.live)
    })

    test('T5-3 (G) the stored profile holds the ids the live tree holds, and not the purged character', async () => {
        const { db, trashedId } = everythingProfile()
        const run = await bootInOrder('single-pass', db)

        const livePresets = run.live.botPresets as Entry[]
        const savedPresets = run.saved.botPresets as Entry[]
        expect(livePresets.length).toBe(2)
        expect(typeof livePresets[1].id).toBe('string')
        expect(savedPresets.map((preset) => preset.id)).toEqual(livePresets.map((preset) => preset.id))
        expect(typeof livePresets[1].proxyConnectionId).toBe('string')
        expect(savedPresets[1].proxyConnectionId).toBe(livePresets[1].proxyConnectionId)
        const savedPersonas = run.saved.personas as Entry[]
        expect(savedPersonas.length).toBeGreaterThan(1)
        expect(savedPersonas.every((persona) => typeof persona.id === 'string' && persona.id !== '')).toBe(true)
        expect((run.saved.characters as Entry[]).map((c) => c.chaId)).not.toContain(trashedId)
        expect(run.saved.characters as Entry[]).toHaveLength(2)
    })

    test('T5-I (G) running the repairs again over the installed tree changes nothing', async () => {
        const { db } = everythingProfile()
        const k = await startStore2({ db, lists: createListDerivation() })
        const w = await worlds.startWorld({ kind: 'tauri', startLoop: false, boot: store2Boot(k) })
        const steps = await bootSteps(w)
        ids.next = 0
        await steps.singlePass(await k.saved())
        const once = steps.snapshot()

        await steps.again()
        const twice = steps.snapshot()

        expect(twice).toEqual(once)
    })
})
