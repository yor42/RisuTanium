/**
 * The asset sweep over a profile whose `risutaniumCharMeta` names a library thumbnail: two passes a day apart on the
 * Tauri path keep the file when the stored tree's config list names it (R3a), and keep it when only the live database
 * names it, through the resident references the sweep is given (R3b). The tree is written by the real encoder with the
 * real list derivation; the value is a literal v1. A mocked backend says nothing about a native one.
 *
 * Titles: `reproducer` fails while the named collector does not read the field.
 */
import { describe, expect, test, vi } from 'vitest'

vi.mock('../../../translator/translator', () => ({}))
vi.mock('../../../parser/parser.svelte', () => ({ risuChatParser: vi.fn() }))
vi.mock('../../../process/modules', () => ({ moduleUpdate: vi.fn() }))

import { getUncleanablesSync } from 'src/ts/globalApi.svelte'
import { createMemoryByteStore, type MemoryByteStore } from 'src/ts/process/files/tests/memoryByteStore'
import { createMemoryBackend } from 'src/ts/storage/store2/backend'
import { createListDerivation } from 'src/ts/storage/store2/lists'
import { Store2Session } from 'src/ts/storage/store2/session'
import { runAssetSweep, type AssetSweepEnv, type AssetSweepResult } from 'src/ts/storage/store2/sweep'
import type { Database } from 'src/ts/storage/database.svelte'
import { createClock, seedTree, testEnv } from 'src/ts/storage/tests/store2SaveKit'
import { flushConfirming } from './flushConfirmBackend'
import { asDatabase, buildSmall, type Obj } from './codecFixtures'

const DAY = 24 * 60 * 60 * 1000
const T0 = 1_900_000_000_000

const THUMB_NAME = 'metathumb0123456789.jpg'
const THUMB = `assets/${THUMB_NAME}`
const ORPHAN = 'orphan-one.png'

function metaDatabase(withMeta: boolean): Database {
    const raw: Obj = { ...buildSmall(2) as unknown as Obj }
    if (withMeta) {
        raw.risutaniumCharMeta = { v: 1, entries: [{ chaId: 'cha-main', thumb: THUMB }] }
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
    store.files.set(THUMB, new Uint8Array([1]))
    store.files.set(`assets/${ORPHAN}`, new Uint8Array([1]))
    const session = await tauriSession(memory)
    await passAt(session, store, T0, resident)
    await passAt(session, store, T0 + DAY + 1, resident)
    return store
}

describe('the asset sweep over a library thumbnail named by risutaniumCharMeta', () => {
    test('R3a reproducer: the stored tree\'s config list keeps the thumbnail, an unnamed file is swept', async () => {
        const store = await twoPasses(metaDatabase(true), [])
        expect(store.files.has(`assets/${ORPHAN}`), 'the orphan is swept, so the passes ran').toBe(false)
        expect(store.files.has(THUMB)).toBe(true)
    })

    test('R3b reproducer: the resident references of the live database keep a thumbnail the stored tree does not name', async () => {
        const resident = getUncleanablesSync(metaDatabase(true))
        const store = await twoPasses(metaDatabase(false), resident)
        expect(store.files.has(`assets/${ORPHAN}`), 'the orphan is swept, so the passes ran').toBe(false)
        expect(store.files.has(THUMB)).toBe(true)
    })
})
