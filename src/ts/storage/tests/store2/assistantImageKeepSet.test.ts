/**
 * The asset sweep over a profile whose Hybrid assistants carry images: two passes a day apart on the Tauri path keep an
 * icon and a state image (a `.png` and a `.gif`) when the stored tree's config list names them, and keep them when only
 * the live database names them, through the resident references the sweep is given. Once the record is removed nothing
 * names them and they are swept. The tree is written by the real encoder with the real list derivation; the records are
 * built directly. A mocked backend says nothing about a native one.
 *
 * Titles: `reproducer` fails while a collector does not read `utilityAssistants`; `guard` passes before and after.
 */
import { afterEach, describe, expect, test, vi } from 'vitest'

vi.mock('../../../translator/translator', () => ({}))
vi.mock('../../../parser/parser.svelte', () => ({ risuChatParser: vi.fn() }))
vi.mock('../../../process/modules', () => ({ moduleUpdate: vi.fn() }))

import { getUncleanablesSync } from 'src/ts/globalApi.svelte'
import { createAssistant, removeAssistantRecord } from 'src/ts/process/utility/assistants/assistantStore'
import { createMemoryByteStore, type MemoryByteStore } from 'src/ts/process/files/tests/memoryByteStore'
import { setPageStorageMode } from 'src/ts/storage/pageStorageMode'
import { createMemoryBackend } from 'src/ts/storage/store2/backend'
import { createListDerivation } from 'src/ts/storage/store2/lists'
import { Store2Session } from 'src/ts/storage/store2/session'
import { runAssetSweep, type AssetSweepEnv, type AssetSweepResult } from 'src/ts/storage/store2/sweep'
import { DBState } from 'src/ts/stores.svelte'
import type { Database } from 'src/ts/storage/database.svelte'
import { createClock, seedTree, testEnv } from 'src/ts/storage/tests/store2SaveKit'
import { flushConfirming } from './flushConfirmBackend'
import { asDatabase, buildSmall, type Obj } from './codecFixtures'

const DAY = 24 * 60 * 60 * 1000
const T0 = 1_900_000_000_000

const ICON = `assets/${'4f'.repeat(32)}.png`
const STATE = `assets/${'5a'.repeat(32)}.gif`
const ORPHAN = 'orphan-one.png'

function assistantDatabase(withAssistant: boolean): Database {
    const raw: Obj = { ...buildSmall(2) as unknown as Obj }
    if (withAssistant) {
        raw.utilityAssistants = [{ v: 1, id: 'assistant-one', presetId: 'preset-one', name: 'A', icon: ICON, states: { working: STATE } }]
    }
    return asDatabase(raw)
}

async function tauriSession(memory: ReturnType<typeof createMemoryBackend>): Promise<Store2Session> {
    return Store2Session.open(createMemoryByteStore(), { kind: 'tauri', backend: flushConfirming(memory).backend, upstreamMainFile: async () => false })
}

async function passAt(session: Store2Session, store: MemoryByteStore, now: number, resident: string[]): Promise<AssetSweepResult> {
    const env: AssetSweepEnv = {
        session, store, now: () => now, residentRefs: () => resident, writtenCount: () => 0, writtenThisPage: () => [],
        peers: async () => 'alone', shouldStop: () => false, release: () => { }, hold: remove => remove(),
    }
    return runAssetSweep(env)
}

async function twoPasses(seedFrom: Database, resident: string[]): Promise<MemoryByteStore> {
    const memory = createMemoryBackend()
    await seedTree(memory, seedFrom, testEnv(createClock(), 11), createListDerivation())
    const store = createMemoryByteStore()
    store.files.set(ICON, new Uint8Array([1]))
    store.files.set(STATE, new Uint8Array([1]))
    store.files.set(`assets/${ORPHAN}`, new Uint8Array([1]))
    const session = await tauriSession(memory)
    await passAt(session, store, T0, resident)
    await passAt(session, store, T0 + DAY + 1, resident)
    return store
}

afterEach(() => {
    DBState.db = {} as unknown as Database
})

describe('the asset sweep over images named by Hybrid assistant records', () => {
    test('T1 reproducer: the stored tree\'s config list keeps the icon and the state image, an unnamed file is swept', async () => {
        const store = await twoPasses(assistantDatabase(true), [])
        expect(store.files.has(`assets/${ORPHAN}`), 'the orphan is swept, so the passes ran').toBe(false)
        expect(store.files.has(ICON)).toBe(true)
        expect(store.files.has(STATE)).toBe(true)
    })

    test('T2 reproducer: the resident references of the live database keep images the stored tree does not name', async () => {
        const resident = getUncleanablesSync(assistantDatabase(true))
        const store = await twoPasses(assistantDatabase(false), resident)
        expect(store.files.has(`assets/${ORPHAN}`), 'the orphan is swept, so the passes ran').toBe(false)
        expect(store.files.has(ICON)).toBe(true)
        expect(store.files.has(STATE)).toBe(true)
    })

    test('T3 guard: after the record is removed nothing names the images and both are swept', async () => {
        DBState.db = { taskPresets: [{ id: 'preset-one', name: 'P', instructions: 'x', model: 'm' }] } as unknown as Database
        setPageStorageMode({ kind: 'store2' })
        const made = createAssistant({ presetId: 'preset-one' })
        expect(made.ok).toBe(true)
        const id = (made as { id: string }).id
        const live = DBState.db.utilityAssistants as unknown as Array<Record<string, unknown>>
        Object.assign(live.find((entry) => entry.id === id) as Record<string, unknown>, { icon: ICON, states: { working: STATE } })
        removeAssistantRecord(id)
        const afterRemoval: Obj = { ...buildSmall(2) as unknown as Obj, utilityAssistants: JSON.parse(JSON.stringify(DBState.db.utilityAssistants)) }

        const store = await twoPasses(asDatabase(afterRemoval), getUncleanablesSync(asDatabase(afterRemoval)))

        expect(store.files.has(ICON)).toBe(false)
        expect(store.files.has(STATE)).toBe(false)
    })
})
