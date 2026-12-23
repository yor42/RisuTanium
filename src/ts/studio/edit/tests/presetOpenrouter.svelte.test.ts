// The `openrouterProvider` container of a preset: the producers give each holder its own copy, but hand-built state, a
// plugin write or a test seed can still make two slots and the working settings hold one object. Every write of a list path
// replaces the live container with a deep plain copy, so an edit of one preset never changes another's container or
// arrays, an unknown key survives, and a container that is not a plain object is refused whole. Real `$state` root, the
// real adapter and the real producers.
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { writable } from 'svelte/store'
import type { WriteOp } from 'src/ts/studio/history/historyModel'

vi.mock(import('src/ts/stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Record<string, unknown> })
    return {
        DBState: state,
        selectedCharID: writable(-1),
        selIdState: { selId: -1 },
        clearCharEmotionCache: vi.fn(),
    } as unknown as typeof import('src/ts/stores.svelte')
})

vi.mock(import('src/ts/globalApi.svelte'), () => ({
    downloadFile: vi.fn(),
    saveAsset: vi.fn(),
    readImage: vi.fn(),
}) as unknown as typeof import('src/ts/globalApi.svelte'))

import { DBState } from 'src/ts/stores.svelte'
import { appendWorkingSettingsPreset, presetFromWorkingSettings, type Database } from 'src/ts/storage/database.svelte'
import { OPENROUTER_LIST_ROWS } from 'src/ts/setting/providerPlacement'
import { PRESET_FIELDS, type PresetPath } from '../presetFields'
import { presetAdapter, readPresetField } from '../presetTarget'
import { presetNamed, seedPresetDb } from './presetFixture.test-helpers'

const ORDER: PresetPath = 'presetOpenrouterOrder'
const ONLY: PresetPath = 'presetOpenrouterOnly'

const setList = (path: PresetPath, value: string[]): WriteOp => ({ op: 'set', path, value: { had: true, value } })
const dbBag = (): Record<string, unknown> => DBState.db as unknown as Record<string, unknown>
const slotBag = (index: number): Record<string, unknown> => DBState.db.botPresets[index] as unknown as Record<string, unknown>
const providerOf = (holder: Record<string, unknown>): Record<string, unknown> => holder.openrouterProvider as Record<string, unknown>

// The container as the tests seed it: slot 0 holds it and the working settings hold the same object (a hand-seed). The real
// append makes slot 2 a copy of it. Slot 2 is active afterwards; slot 1 holds none.
let ids: string[]
const SHARED = () => ({ order: ['o1'], only: ['n1'], ignore: ['i1'], futureKey: { nested: ['f'] } })

beforeEach(() => {
    ids = seedPresetDb([presetNamed('A', 'a'), presetNamed('B', 'b')], 0, 'a')
    slotBag(0).openrouterProvider = SHARED()
    // Hand-seeded sharing: the working settings read slot 0's container back through the root and so hold its proxy.
    dbBag().openrouterProvider = providerOf(slotBag(0))
    appendWorkingSettingsPreset(DBState.db as unknown as Database)
    ids = DBState.db.botPresets.map((preset) => preset.id as string)
})

describe('the producers give each holder its own container', () => {
    test('the appended slot owns a copy of the working container', () => {
        expect(DBState.db.botPresetsId).toBe(2)
        expect(providerOf(slotBag(2))).not.toBe(providerOf(dbBag()))
        expect(providerOf(slotBag(2))).not.toBe(providerOf(slotBag(0)))
        expect(providerOf(slotBag(2)).order).not.toBe(providerOf(dbBag()).order)
        expect(providerOf(slotBag(2))).toEqual(SHARED())
    })
})

describe('R-b6: copy on every write of a shared container', () => {
    beforeEach(() => {
        // A hand-seed standing for a holder that still shares the working container (a plugin write, an older state).
        slotBag(2).openrouterProvider = providerOf(dbBag())
    })

    test('an edit of an inactive slot changes that slot only: container, arrays and unknown key are copies', () => {
        const container = providerOf(slotBag(0))
        const twinSlot = providerOf(slotBag(2))
        const working = providerOf(dbBag())
        const arrays = [container.order, container.only, container.ignore]
        expect(presetAdapter.write(ids[0], [setList(ORDER, ['z'])])).toBe(true)
        const written = providerOf(slotBag(0))
        expect(written).not.toBe(container)
        expect(written).toEqual({ order: ['z'], only: ['n1'], ignore: ['i1'], futureKey: { nested: ['f'] } })
        expect(written.only).not.toBe(arrays[1])
        expect(written.ignore).not.toBe(arrays[2])
        expect(written.futureKey).not.toBe(container.futureKey)
        // The other holders keep the old object, untouched.
        expect(providerOf(slotBag(2))).toBe(twinSlot)
        expect(providerOf(dbBag())).toBe(working)
        expect(twinSlot).toBe(container)
        expect(container).toEqual({ order: ['o1'], only: ['n1'], ignore: ['i1'], futureKey: { nested: ['f'] } })
        expect([container.order, container.only, container.ignore]).toEqual(arrays)
        // A second write replaces the container again and still leaves the first copy as it was.
        expect(presetAdapter.write(ids[0], [setList(ONLY, ['y'])])).toBe(true)
        const second = providerOf(slotBag(0))
        expect(second).not.toBe(written)
        expect(written.only).toEqual(['n1'])
        expect(second.only).toEqual(['y'])
        expect(second.order).not.toBe(written.order)
    })

    test('an edit of the active preset replaces the working container only', () => {
        const container = providerOf(dbBag())
        expect(presetAdapter.write(ids[2], [setList(ONLY, ['y'])])).toBe(true)
        const written = providerOf(dbBag())
        expect(written).not.toBe(container)
        expect(written).toEqual({ order: ['o1'], only: ['y'], ignore: ['i1'], futureKey: { nested: ['f'] } })
        expect(written.order).not.toBe(container.order)
        expect(providerOf(slotBag(0))).toBe(container)
        expect(providerOf(slotBag(2))).toBe(container)
        expect(container).toEqual(SHARED())
    })

    test('a container missing a list key is completed from the seed and keeps what it had', () => {
        slotBag(1).openrouterProvider = { only: ['n'], other: 1 }
        expect(presetAdapter.write(ids[1], [setList(ORDER, ['a'])])).toBe(true)
        expect(providerOf(slotBag(1))).toEqual({ order: ['a'], only: ['n'], ignore: [], other: 1 })
    })

    test('a string or an array container is refused whole and nothing is written', () => {
        for (const stored of ['openai,anthropic', ['a']] as const) {
            slotBag(1).openrouterProvider = stored
            const before = JSON.stringify(DBState.db)
            expect(presetAdapter.write(ids[1], [setList(ORDER, ['z'])]), String(stored)).toBe(false)
            expect(presetAdapter.check(ids[1], [setList(ORDER, ['z'])]), String(stored)).toBe('precondition')
            expect(JSON.stringify(DBState.db), String(stored)).toBe(before)
            expect(slotBag(1).openrouterProvider).toEqual(stored)
        }
    })

    test('a container that cannot be copied as plain data is refused before anything is assigned', () => {
        // A bigint is the codec's plain-data refusal that costs nothing. A cyclic object is refused too, but through the reactive
        // root every read of its back-reference is a new proxy, so the cycle is only found when the stack overflows (tens of seconds).
        const container: Record<string, unknown> = { order: [], only: [], ignore: [], wide: 1n }
        slotBag(1).openrouterProvider = container
        const batch: WriteOp[] = [{ op: 'set', path: 'presetMainPrompt', value: { had: true, value: 'changed' } }, setList(ORDER, ['z'])]
        expect(presetAdapter.write(ids[1], batch)).toBe(false)
        expect(slotBag(1).mainPrompt).toBe('B prompt')
    })
})

describe('the no-editor allowlist over the real producer', () => {
    test('every key the producer stores in the container has a list row and a preset path', () => {
        const slot = presetFromWorkingSettings({ ...DBState.db, openrouterProvider: { order: [], only: [], ignore: [] } } as unknown as Database, 'P', '')
        const keys = Object.keys(slot.openrouterProvider ?? {}).sort()
        expect(keys).toEqual(['ignore', 'only', 'order'])
        expect(OPENROUTER_LIST_ROWS.map((row) => row.field).sort()).toEqual(keys)
        const containerPaths = (Object.keys(PRESET_FIELDS) as PresetPath[]).filter((path) => PRESET_FIELDS[path].slot === 'openrouterProvider')
        expect(containerPaths.map((path) => PRESET_FIELDS[path].key).sort()).toEqual(keys)
    })

    test('a slot the producer built without the container reads empty lists on every list path', () => {
        slotBag(1).openrouterProvider = undefined
        for (const path of [ORDER, ONLY, 'presetOpenrouterIgnore'] as PresetPath[]) {
            expect(readPresetField(ids[1], path)).toEqual({ had: true, value: [] })
        }
    })
})
