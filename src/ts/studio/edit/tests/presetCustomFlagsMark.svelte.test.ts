// A write of the custom flag switch or list marks the save through the real change effects: the value of the active preset
// is a top-level setting (`db.enableCustomFlags`, `db.customFlags`) and an inactive preset's is a key of its `botPresets`
// slot. The dependency is the generic loop's deep snapshot of the top-level setting and of the preset block, so each case
// below must dirty it. The tests are compatibility guards: they pass before the change as soon as the paths exist, and fail
// only if a later change skips the mark. Real `$state` root, the real adapter and the real `registerDbChangeEffects`
// inside `$effect.root`.
import { flushSync } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi, type Mock } from 'vitest'
import { writable } from 'svelte/store'
import type { toSaveType } from 'src/ts/storage/risuSave'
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
import { presetFromWorkingSettings, type Database } from 'src/ts/storage/database.svelte'
import { registerDbChangeEffects } from 'src/ts/storage/dbChangeEffects.svelte'
import { presetAdapter } from '../presetTarget'
import type { PresetPath } from '../presetFields'
import { presetNamed, seedPresetDb } from './presetFixture.test-helpers'

const dbBag = (): Record<string, unknown> => DBState.db as unknown as Record<string, unknown>

function makeTracker(): toSaveType {
    return { character: [], chat: [], botPreset: false, modules: false, loadouts: false, plugins: false, pluginCustomStorage: false }
}

const setOp = (path: PresetPath, value: boolean | number[]): WriteOp => ({ op: 'set', path, value: { had: true, value } })

let ids: string[]
let tracker: toSaveType
let markChanged: Mock<(markDirty: boolean) => void>
let cleanup: (() => void) | undefined

beforeEach(() => {
    ids = seedPresetDb([presetNamed('A', 'a'), presetNamed('B', 'b'), presetNamed('C', 'c')], 0, 'a')
    Object.assign(dbBag(), { modules: [], loadouts: [], plugins: [], pluginCustomStorage: {} })
    dbBag().customFlags = []
    dbBag().enableCustomFlags = false
    for (const index of [1, 2]) {
        DBState.db.botPresets[index] = { ...presetFromWorkingSettings(DBState.db as unknown as Database, `P${index}`, ''), id: ids[index] }
    }
    tracker = makeTracker()
    markChanged = vi.fn()
    cleanup = $effect.root(() => {
        registerDbChangeEffects({ tracker, markChanged })
    })
    flushSync()
    tracker.botPreset = false
    markChanged.mockClear()
})

afterEach(() => {
    cleanup?.()
    cleanup = undefined
})

describe('P-e3c: a custom flag write dirties the save through the real change effects', () => {
    test('the working switch and the working list each mark a save', () => {
        expect(presetAdapter.write(ids[0], [setOp('presetEnableCustomFlags', true)])).toBe(true)
        flushSync()
        expect(markChanged).toHaveBeenCalled()
        markChanged.mockClear()
        expect(presetAdapter.write(ids[0], [setOp('presetCustomFlags', [3, 5])])).toBe(true)
        flushSync()
        expect(markChanged).toHaveBeenCalled()
    })

    test('the switch and the list of an inactive preset set the preset flag', () => {
        tracker.botPreset = false
        expect(presetAdapter.write(ids[1], [setOp('presetEnableCustomFlags', true)])).toBe(true)
        flushSync()
        expect(tracker.botPreset, 'switch').toBe(true)
        tracker.botPreset = false
        expect(presetAdapter.write(ids[2], [setOp('presetCustomFlags', [3, 5])])).toBe(true)
        flushSync()
        expect(tracker.botPreset, 'list').toBe(true)
    })

    test('a list edit of an inactive preset sets the preset flag even when the list was absent from its slot', () => {
        delete (DBState.db.botPresets[1] as unknown as Record<string, unknown>).customFlags
        tracker.botPreset = false
        expect(presetAdapter.write(ids[1], [setOp('presetCustomFlags', [7])])).toBe(true)
        flushSync()
        expect(tracker.botPreset).toBe(true)
    })

    test('a second write of the working list marks a save', () => {
        expect(presetAdapter.write(ids[0], [setOp('presetCustomFlags', [3])])).toBe(true)
        flushSync()
        markChanged.mockClear()
        expect(presetAdapter.write(ids[0], [setOp('presetCustomFlags', [3, 4])])).toBe(true)
        flushSync()
        expect(markChanged).toHaveBeenCalled()
    })
})
