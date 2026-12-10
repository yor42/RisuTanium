/**
 * Files a duplicated character shares with its source, under the asset sweep: two passes a day apart on the Tauri path
 * keep the library thumbnail and the card asset the clone's own fields name after the source is deleted (T4-N5), a clone
 * given a new thumbnail lets the old file go once nothing names it and keeps it while a retained manifest does (T4-N8),
 * and two characters naming one path keep it when one is deleted (T4-G3, passes before and after).
 *
 * The profile is built with the real meta writer (`copyEntry`, `setThumb`, `reconcileCharMeta`) and stored through the real
 * encoder and list derivation. A mocked backend says nothing about a native one. No row has a pre-fix base: the clone
 * is new; each is accepted by the named mutant it fails.
 */
import { describe, expect, test, vi } from 'vitest'

vi.mock('../../../translator/translator', () => ({}))
vi.mock('../../../parser/parser.svelte', () => ({ risuChatParser: vi.fn() }))
vi.mock('../../../process/modules', () => ({ moduleUpdate: vi.fn() }))

import { createMemoryByteStore, type MemoryByteStore } from 'src/ts/process/files/tests/memoryByteStore'
import { createMemoryBackend } from 'src/ts/storage/store2/backend'
import { createListDerivation } from 'src/ts/storage/store2/lists'
import { Store2Session } from 'src/ts/storage/store2/session'
import { runAssetSweep, type AssetSweepEnv, type AssetSweepResult } from 'src/ts/storage/store2/sweep'
import { copyEntry, reconcileCharMeta, setThumb, type CharMetaHost } from 'src/ts/characterMeta'
import type { Database } from 'src/ts/storage/database.svelte'
import { createClock, seedTree, testEnv } from 'src/ts/storage/tests/store2SaveKit'
import { flushConfirming } from './flushConfirmBackend'
import { asDatabase, buildSmall, type Obj } from './codecFixtures'

const DAY = 24 * 60 * 60 * 1000
const T0 = 1_900_000_000_000

const THUMB = 'assets/sharedthumb0123456789.jpg'
const NEW_THUMB = 'assets/clonethumb0123456789.jpg'
const CARD_ASSET = `assets/${'a'.repeat(63)}0.PNG`
const ORPHAN = 'assets/orphan-one.png'

type Host = CharMetaHost & Obj

/** A profile of a source ('src') and its clone ('clone') as `duplicateCharacter` leaves them: same card asset, meta copied. */
function profile(): Host {
    const raw = { ...buildSmall(2) as unknown as Obj } as Host
    const slots = raw.characters as unknown as Obj[]
    slots[0].chaId = 'src'
    slots[1] = { ...structuredClone(slots[0]), chaId: 'clone', name: 'Small 0 (copy)' }
    raw.characterOrder = ['src', 'clone']
    raw.risutaniumCharMeta = { v: 1, entries: [{ chaId: 'src', thumb: THUMB }] }
    expect(copyEntry(raw, 'src', 'clone')).toBe('written')
    return raw
}

/** The source is deleted for good: its slot and order entry go, and the meta entry is pruned as `removeChar` does. */
function deleteSource(raw: Host): void {
    raw.characters = (raw.characters as unknown as { chaId: string }[]).filter((slot) => slot.chaId !== 'src')
    raw.characterOrder = ['clone']
    reconcileCharMeta(raw)
}

async function tauriSession(memory: ReturnType<typeof createMemoryBackend>): Promise<Store2Session> {
    return Store2Session.open(createMemoryByteStore(), { kind: 'tauri', backend: flushConfirming(memory).backend, upstreamMainFile: async () => false })
}

async function passAt(session: Store2Session, store: MemoryByteStore, now: number): Promise<AssetSweepResult> {
    const env: AssetSweepEnv = {
        session, store, now: () => now, residentRefs: () => [], writtenCount: () => 0, writtenThisPage: () => [],
        peers: async () => 'alone', shouldStop: () => false, release: () => { }, hold: remove => remove(),
    }
    return runAssetSweep(env)
}

async function twoPasses(raw: Host, files: string[]): Promise<MemoryByteStore> {
    const memory = createMemoryBackend()
    await seedTree(memory, asDatabase(raw) as Database, testEnv(createClock(), 11), createListDerivation())
    const store = createMemoryByteStore()
    for (const file of [...files, ORPHAN]) {
        store.files.set(file, new Uint8Array([1]))
    }
    const session = await tauriSession(memory)
    await passAt(session, store, T0)
    await passAt(session, store, T0 + DAY + 1)
    expect(store.files.has(ORPHAN), 'the orphan is swept, so the passes ran').toBe(false)
    return store
}

describe('files a clone shares with its deleted source', () => {
    test('T4-N5: after the source is deleted, the shared thumbnail and the card asset stay', async () => {
        const raw = profile()
        deleteSource(raw)

        const store = await twoPasses(raw, [THUMB, CARD_ASSET])

        expect(store.files.has(THUMB)).toBe(true)
        expect(store.files.has(CARD_ASSET)).toBe(true)
    })

    test('T4-N8a: a clone given a new thumbnail lets the old file go once the source is deleted, and keeps the new one', async () => {
        const raw = profile()
        expect(setThumb(raw, 'clone', NEW_THUMB)).toBe('written')
        deleteSource(raw)

        const store = await twoPasses(raw, [THUMB, NEW_THUMB])

        expect(store.files.has(NEW_THUMB)).toBe(true)
        expect(store.files.has(THUMB), 'nothing names the old thumbnail any more').toBe(false)
    })

    test('T4-N8b: the old thumbnail stays while a retained manifest of a surviving character names it', async () => {
        const raw = profile()
        expect(setThumb(raw, 'clone', NEW_THUMB)).toBe('written')
        const clone = (raw.characters as unknown as Obj[])[1]
        clone.risutanium_asset_retained = [['old', THUMB]]
        deleteSource(raw)

        const store = await twoPasses(raw, [THUMB, NEW_THUMB])

        expect(store.files.has(THUMB)).toBe(true)
        expect(store.files.has(NEW_THUMB)).toBe(true)
    })

    test('T4-G3 guard (passes before and after): two characters naming one path keep it when one is deleted', async () => {
        const raw = profile()
        const entries = (raw.risutaniumCharMeta as { entries: { chaId: string, thumb?: string }[] }).entries
        expect(entries.map((entry) => [entry.chaId, entry.thumb])).toEqual([['src', THUMB], ['clone', THUMB]])
        deleteSource(raw)

        const store = await twoPasses(raw, [THUMB])

        expect(store.files.has(THUMB)).toBe(true)
    })
})
