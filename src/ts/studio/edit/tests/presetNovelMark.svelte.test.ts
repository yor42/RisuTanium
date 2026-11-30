// A write of a NovelAI, NovelList or flag path marks the save through the real change effects: the value of the active preset
// is a key nested in `db.NAIsettings` or `db.ainconfig` (or the flag itself), an inactive preset's is nested in `botPresets`,
// and the whole-object copy a first write makes is one more nested assignment. The dependency is the generic loop's deep
// snapshot of the top-level setting and of the preset block, so each case below must dirty it. The tests are compatibility
// guards: they pass before the change as soon as the paths exist, and fail only if a later change skips the mark. Real
// `$state` root, the real adapter and the real `registerDbChangeEffects` inside `$effect.root`.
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
import { defaultAIN, presetFromWorkingSettings, type Database } from 'src/ts/storage/database.svelte'
import { prebuiltNAIpresets } from 'src/ts/process/templates/templates'
import { registerDbChangeEffects } from 'src/ts/storage/dbChangeEffects.svelte'
import { presetAdapter } from '../presetTarget'
import type { PresetPath } from '../presetFields'
import { presetNamed, seedPresetDb } from './presetFixture.test-helpers'

const dbBag = (): Record<string, unknown> => DBState.db as unknown as Record<string, unknown>
const slotBag = (index: number): Record<string, unknown> => DBState.db.botPresets[index] as unknown as Record<string, unknown>

function makeTracker(): toSaveType {
    return { character: [], chat: [], botPreset: false, modules: false, loadouts: false, plugins: false, pluginCustomStorage: false }
}

const setOp = (path: PresetPath, value: string | boolean | number): WriteOp => ({ op: 'set', path, value: { had: true, value } })

let ids: string[]
let tracker: toSaveType
let markChanged: Mock<(markDirty: boolean) => void>
let cleanup: (() => void) | undefined

beforeEach(() => {
    ids = seedPresetDb([presetNamed('A', 'a'), presetNamed('B', 'b'), presetNamed('C', 'c')], 0, 'a')
    Object.assign(dbBag(), { modules: [], loadouts: [], plugins: [], pluginCustomStorage: {} })
    dbBag().NAIsettings = { ...structuredClone(prebuiltNAIpresets), cfg_scale: 1, mirostat_tau: 0, mirostat_lr: 1 }
    dbBag().ainconfig = structuredClone(defaultAIN)
    dbBag().NAIadventure = false
    dbBag().NAIappendName = false
    for (const index of [1, 2]) {
        DBState.db.botPresets[index] = { ...presetFromWorkingSettings(DBState.db as unknown as Database, `P${index}`, ''), id: ids[index] }
    }
    delete slotBag(2).NAISettings
    delete slotBag(2).ainconfig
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

describe('P-d5: a NovelAI, NovelList or flag write dirties the save through the real change effects', () => {
    test('a leaf of the working NovelAI block and of the working NovelList block marks a save', () => {
        expect(presetAdapter.write(ids[0], [setOp('presetNaiTopK', 33)])).toBe(true)
        flushSync()
        expect(markChanged).toHaveBeenCalled()
        markChanged.mockClear()
        expect(presetAdapter.write(ids[0], [setOp('presetAinTopK', 33)])).toBe(true)
        flushSync()
        expect(markChanged).toHaveBeenCalled()
    })

    test('the working flag marks a save', () => {
        expect(presetAdapter.write(ids[0], [setOp('presetNaiAdventure', true)])).toBe(true)
        flushSync()
        expect(markChanged).toHaveBeenCalled()
    })

    test('a leaf of an inactive preset\'s NovelAI and NovelList blocks and its flag set the preset flag', () => {
        for (const path of ['presetNaiTopK', 'presetAinTopK'] as const) {
            tracker.botPreset = false
            expect(presetAdapter.write(ids[1], [setOp(path, 33)]), path).toBe(true)
            flushSync()
            expect(tracker.botPreset, path).toBe(true)
        }
        tracker.botPreset = false
        expect(presetAdapter.write(ids[1], [setOp('presetNaiAppendName', true)])).toBe(true)
        flushSync()
        expect(tracker.botPreset).toBe(true)
    })

    test('the whole-object copy of an inactive slot without the container sets the preset flag', () => {
        for (const path of ['presetNaiTopK', 'presetAinTopK'] as const) {
            tracker.botPreset = false
            expect(presetAdapter.write(ids[2], [setOp(path, 33)]), path).toBe(true)
            flushSync()
            expect(tracker.botPreset, path).toBe(true)
        }
    })
})
