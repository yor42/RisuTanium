// The NovelAI parameter, NovelList parameter and NovelAI flag paths of the preset advanced form through the real adapter over
// a real `$state` database and the real producers (`presetFromWorkingSettings`, `changeToPreset`, `saveCurrentPreset`).
// Regression reproducers (they fail on a staged base whose adapter rule is replaced by the named mutant): P-d1 (the three
// read-default leaves read their fill, never `{ had: false }`), P-d3 (an absent flag reads off and an inactive undo deletes
// the key), P-d4 and P-d4b (the first write into an absent inactive `NAISettings` or `ainconfig` is a non-aliased copy of
// the whole effective object), P-d6 R1 (a Studio edit never adds a default-filled key to a stored preset on switch-away),
// P-d7 (a write onto an active preset whose `NAIsettings` is not an object is refused, not recorded). Compatibility guards
// (they may pass before and after): the routing and save round trip of every path, the foreign readings, the name pin of
// the effective containers.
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
import { changeToPreset, defaultAIN, presetFromWorkingSettings, saveCurrentPreset, type Database } from 'src/ts/storage/database.svelte'
import { prebuiltNAIpresets } from 'src/ts/process/templates/templates'
import { PRESET_EFFECTIVE_CONTAINERS, PRESET_FIELDS, type PresetPath } from '../presetFields'
import { presetAdapter, presetStoredValue, readPresetField } from '../presetTarget'
import { PRESET_706D_PATHS } from 'src/ts/studio/history/tests/presetPaths.test-helpers'
import { presetNamed, seedPresetDb } from './presetFixture.test-helpers'

const dbBag = (): Record<string, unknown> => DBState.db as unknown as Record<string, unknown>
const slotBag = (index: number): Record<string, unknown> => DBState.db.botPresets[index] as unknown as Record<string, unknown>
const dbNai = (): Record<string, unknown> => dbBag().NAIsettings as Record<string, unknown>
const slotNai = (index: number): Record<string, unknown> => slotBag(index).NAISettings as Record<string, unknown>
const dbAin = (): Record<string, unknown> => dbBag().ainconfig as Record<string, unknown>
const slotAin = (index: number): Record<string, unknown> => slotBag(index).ainconfig as Record<string, unknown>

const setOp = (path: PresetPath, value: string | boolean | number): WriteOp => ({ op: 'set', path, value: { had: true, value } })
const foreignOp = (path: PresetPath, value: string | number | null): WriteOp => ({ op: 'set', path, value: { had: 'foreign', value } })
const unsetOp = (path: PresetPath): WriteOp => ({ op: 'set', path, value: { had: false } })

// A plain copy of a reactive container (a `$state` proxy cannot be structured-cloned).
const plainOf = (value: unknown): Record<string, unknown> => JSON.parse(JSON.stringify(value)) as Record<string, unknown>

const FILLED = ['cfg_scale', 'mirostat_tau', 'mirostat_lr'] as const

// The working settings as load leaves them (the prebuilt NovelAI block with the three keys filled, the default NovelList
// block), slot 0 active and slots 1 and 2 built by the real producer from the working settings. `NAIappendName` is off so
// that a toggle is a value the save keeps (the producer's fill for it is off).
let ids: string[]

function seed(): void {
    ids = seedPresetDb([presetNamed('A', 'a'), presetNamed('B', 'b'), presetNamed('C', 'c')], 0, 'a')
    dbBag().NAIsettings = { ...structuredClone(prebuiltNAIpresets), cfg_scale: 1, mirostat_tau: 0, mirostat_lr: 1 }
    dbBag().ainconfig = structuredClone(defaultAIN)
    dbBag().NAIadventure = false
    dbBag().NAIappendName = false
    for (const index of [1, 2]) {
        DBState.db.botPresets[index] = { ...presetFromWorkingSettings(DBState.db as unknown as Database, `P${index}`, ''), id: ids[index] }
    }
}

beforeEach(seed)

// A value the form may write to the path that differs from what the active preset holds after `seed`.
function sampleValue(path: PresetPath): string | boolean | number {
    const spec = PRESET_FIELDS[path]
    const current = readPresetField(ids[0], path)
    const held = current.had === true ? current.value : undefined
    if (spec.value === 'bool') {
        return held !== true
    }
    if (spec.value === 'number') {
        const max = spec.range?.max ?? 7
        return held === max ? (spec.range?.min ?? 0) : max
    }
    return 'text'
}

// The stored value of a path in one holder: the leaf of its container, or the flag itself.
function storedIn(holder: Record<string, unknown>, path: PresetPath, active: boolean): unknown {
    const spec = PRESET_FIELDS[path]
    const box = holder[active ? spec.db : spec.slot]
    return spec.key === undefined ? box : (box as Record<string, unknown> | undefined)?.[spec.key]
}

describe('P-d1: every NovelAI, NovelList and flag path routes to the copy that is live now and survives a save and a switch', () => {
    test('the stage adds 24 paths', () => {
        expect(PRESET_706D_PATHS).toHaveLength(24)
        expect(new Set(PRESET_706D_PATHS).size).toBe(24)
    })

    test.each(PRESET_706D_PATHS)('%s: an active write lands on the working settings, an inactive one on its slot', (path) => {
        const value = sampleValue(path)
        expect(presetAdapter.write(ids[0], [setOp(path, value)])).toBe(true)
        expect(storedIn(dbBag(), path, true)).toBe(value)
        expect(readPresetField(ids[0], path)).toEqual({ had: true, value })
        expect(storedIn(slotBag(0), path, false), 'the active slot is not written').not.toBe(value)
        expect(presetAdapter.write(ids[1], [setOp(path, value)])).toBe(true)
        expect(storedIn(slotBag(1), path, false)).toBe(value)
        expect(readPresetField(ids[1], path)).toEqual({ had: true, value })
        expect(storedIn(dbBag(), path, true)).toBe(value)
        expect(storedIn(slotBag(2), path, false), 'a third preset is untouched').not.toBe(value)
    })

    test('every active write is saved with the slot and comes back after a switch away and back', () => {
        const wrote = new Map<PresetPath, string | boolean | number>()
        for (const path of PRESET_706D_PATHS) {
            const value = sampleValue(path)
            wrote.set(path, value)
            expect(presetAdapter.write(ids[0], [setOp(path, value)]), path).toBe(true)
        }
        saveCurrentPreset()
        changeToPreset(1)
        for (const [path, value] of wrote) {
            expect(storedIn(slotBag(0), path, false), `${path} saved to slot 0`).toBe(value)
        }
        changeToPreset(0)
        for (const [path, value] of wrote) {
            expect(readPresetField(ids[0], path), path).toEqual({ had: true, value })
        }
    })
})

describe('P-d1: the three leaves load fills at the preset boundary read their fill when absent, on every home', () => {
    const FILL = { cfg_scale: 1, mirostat_tau: 0, mirostat_lr: 1 } as const
    const PATHS: readonly [PresetPath, (typeof FILLED)[number]][] = [
        ['presetNaiCfgScale', 'cfg_scale'],
        ['presetNaiMirostatTau', 'mirostat_tau'],
        ['presetNaiMirostatLr', 'mirostat_lr'],
    ]

    test('an inactive own container lacking them reads the fill, an active container lacking them reads the fill, and a view writes nothing', () => {
        for (const key of FILLED) {
            delete slotNai(1)[key]
            delete dbNai()[key]
        }
        const before = JSON.stringify(DBState.db)
        for (const [path, key] of PATHS) {
            expect(readPresetField(ids[1], path), `${path} inactive`).toEqual({ had: true, value: FILL[key] })
            expect(readPresetField(ids[0], path), `${path} active`).toEqual({ had: true, value: FILL[key] })
            expect(presetStoredValue(ids[1], path)).toBeUndefined()
        }
        expect(JSON.stringify(DBState.db)).toBe(before)
    })

    test('an inactive slot without NAISettings reads the working leaf, and an absent working leaf reads the fill', () => {
        delete slotBag(2).NAISettings
        delete dbNai().cfg_scale
        expect(readPresetField(ids[2], 'presetNaiCfgScale')).toEqual({ had: true, value: 1 })
        dbNai().cfg_scale = 2.5
        expect(readPresetField(ids[2], 'presetNaiCfgScale')).toEqual({ had: true, value: 2.5 })
    })

    test('a write of the fill on an absent leaf changes nothing; a write of another value stores it and the fill write puts the fill back, never a deleted key', () => {
        delete slotNai(1).cfg_scale
        expect(presetAdapter.write(ids[1], [setOp('presetNaiCfgScale', 1)])).toBe(true)
        expect(Object.hasOwn(slotNai(1), 'cfg_scale')).toBe(false)
        expect(presetAdapter.write(ids[1], [setOp('presetNaiCfgScale', 2)])).toBe(true)
        expect(slotNai(1).cfg_scale).toBe(2)
        expect(presetAdapter.write(ids[1], [setOp('presetNaiCfgScale', 1)])).toBe(true)
        expect(slotNai(1).cfg_scale).toBe(1)
        expect(JSON.stringify(slotNai(1))).not.toContain('undefined')
    })

    test('a not-set write is never assigned, on either copy: the leaf is never deleted', () => {
        for (const [path, key] of PATHS) {
            expect(presetAdapter.write(ids[0], [unsetOp(path)]), `${path} active`).toBe(false)
            expect(presetAdapter.write(ids[1], [unsetOp(path)]), `${path} inactive`).toBe(false)
            expect(Object.hasOwn(dbNai(), key)).toBe(true)
            expect(Object.hasOwn(slotNai(1), key)).toBe(true)
        }
    })
})

describe('P-d1: the reading of an absent ordinary leaf, a text leaf and a NovelList leaf per home', () => {
    test('an active container lacking the leaf reads the working default; an inactive own container reads not set', () => {
        delete dbNai().topK
        delete slotNai(1).topK
        delete dbAin().top_k
        delete slotAin(1).top_k
        expect(readPresetField(ids[0], 'presetNaiTopK')).toEqual({ had: true, value: 12 })
        expect(readPresetField(ids[1], 'presetNaiTopK')).toEqual({ had: false })
        expect(readPresetField(ids[0], 'presetAinTopK')).toEqual({ had: true, value: 140 })
        expect(readPresetField(ids[1], 'presetAinTopK')).toEqual({ had: false })
    })

    test('the not-set write is refused on the active copy and deletes the leaf of an own inactive container', () => {
        expect(presetAdapter.check(ids[0], [unsetOp('presetNaiTopK')])).toBe('precondition')
        expect(presetAdapter.check(ids[0], [unsetOp('presetAinTopK')])).toBe('precondition')
        expect(presetAdapter.write(ids[1], [unsetOp('presetNaiTopK')])).toBe(true)
        expect(Object.hasOwn(slotNai(1), 'topK')).toBe(false)
        expect(slotNai(1).topA).toBe(0.1)
        expect(presetAdapter.write(ids[1], [unsetOp('presetAinTopK')])).toBe(true)
        expect(Object.hasOwn(slotAin(1), 'top_k')).toBe(false)
        expect(slotAin(1).top_a).toBe(0.08)
    })

    test('an absent text leaf reads the empty text on both homes with a present value', () => {
        delete dbNai().starter
        delete slotNai(1).seperator
        expect(readPresetField(ids[0], 'presetNaiStarter')).toEqual({ had: true, value: '' })
        expect(readPresetField(ids[1], 'presetNaiSeperator')).toEqual({ had: true, value: '' })
        expect(readPresetField(ids[1], 'presetNaiStarter')).toEqual({ had: true, value: '' })
    })
})

describe('P-d3: an absent flag reads off; the not-set write deletes the key and never stores undefined', () => {
    const FLAGS = [['presetNaiAdventure', 'NAIadventure'], ['presetNaiAppendName', 'NAIappendName']] as const

    test('absent reads not set on both homes', () => {
        for (const [path, key] of FLAGS) {
            delete dbBag()[key]
            delete slotBag(1)[key]
            expect(readPresetField(ids[0], path), `${path} active`).toEqual({ had: false })
            expect(readPresetField(ids[1], path), `${path} inactive`).toEqual({ had: false })
        }
    })

    test('a toggle on an inactive slot without the key and its undo leave the key absent', () => {
        for (const [path, key] of FLAGS) {
            delete slotBag(1)[key]
            expect(presetAdapter.write(ids[1], [setOp(path, true)]), path).toBe(true)
            expect(slotBag(1)[key]).toBe(true)
            expect(presetAdapter.check(ids[1], [unsetOp(path)]), path).toBe('ok')
            expect(presetAdapter.write(ids[1], [unsetOp(path)]), path).toBe(true)
            expect(Object.hasOwn(slotBag(1), key), path).toBe(false)
            expect(JSON.stringify(slotBag(1))).not.toContain('undefined')
        }
    })

    test('the active copy accepts the not-set write too and deletes the working flag', () => {
        expect(presetAdapter.check(ids[0], [unsetOp('presetNaiAdventure')])).toBe('ok')
        expect(presetAdapter.write(ids[0], [setOp('presetNaiAdventure', true)])).toBe(true)
        expect(presetAdapter.write(ids[0], [unsetOp('presetNaiAdventure')])).toBe(true)
        expect(Object.hasOwn(dbBag(), 'NAIadventure')).toBe(false)
    })
})

describe('P-d4: the first write into an absent inactive NAISettings is a non-aliased copy of the whole effective object', () => {
    // The working object carries values that differ from the defaults, so a copy from the defaults, a one-key object or the
    // working object itself shows.
    beforeEach(() => {
        dbNai().topP = 0.5
        dbNai().starter = 'working-starter'
    })

    test.each([['absent', undefined], ['null', null]] as const)('a slot with NAISettings %s: one key written stores every working key, and a switch yields them', (_label, stored) => {
        if (stored === undefined) {
            delete slotBag(2).NAISettings
        } else {
            slotBag(2).NAISettings = stored
        }
        expect(readPresetField(ids[2], 'presetNaiTopP'), 'the slot reads the working value').toEqual({ had: true, value: 0.5 })
        expect(presetAdapter.write(ids[2], [setOp('presetNaiTopK', 33)])).toBe(true)
        expect(slotNai(2)).toEqual({ ...dbNai(), topK: 33 })
        expect(slotNai(2), 'not the working object').not.toBe(dbNai())
        dbNai().topP = 0.6
        expect(slotNai(2).topP, 'the copy is pinned').toBe(0.5)
        changeToPreset(2)
        expect(dbNai().topK).toBe(33)
        expect(dbNai().topP, 'a one-key object would have dropped it').toBe(0.5)
        expect(dbNai().starter).toBe('working-starter')
    })

    test('the inherited reading is the working value before the edit and the slot\'s own value after it', () => {
        delete slotBag(2).NAISettings
        expect(readPresetField(ids[2], 'presetNaiTopK')).toEqual({ had: true, value: 12 })
        expect(presetAdapter.write(ids[2], [setOp('presetNaiTopK', 33)])).toBe(true)
        dbNai().topK = 99
        expect(readPresetField(ids[2], 'presetNaiTopK')).toEqual({ had: true, value: 33 })
        expect(readPresetField(ids[2], 'presetNaiTopA')).toEqual({ had: true, value: 0.1 })
    })

    test('undoing the first write restores the leaf and keeps the container; a cfg_scale edit and its undo leave the key present', () => {
        delete slotBag(2).NAISettings
        const before = readPresetField(ids[2], 'presetNaiTopK')
        expect(before).toEqual({ had: true, value: 12 })
        expect(presetAdapter.write(ids[2], [setOp('presetNaiTopK', 33)])).toBe(true)
        expect(presetAdapter.check(ids[2], [{ op: 'set', path: 'presetNaiTopK', value: before }])).toBe('ok')
        expect(presetAdapter.write(ids[2], [{ op: 'set', path: 'presetNaiTopK', value: before }])).toBe(true)
        expect(slotNai(2).topK).toBe(12)
        expect(slotNai(2).topP).toBe(0.5)
        const cfg = readPresetField(ids[2], 'presetNaiCfgScale')
        expect(presetAdapter.write(ids[2], [setOp('presetNaiCfgScale', 2)])).toBe(true)
        expect(presetAdapter.write(ids[2], [{ op: 'set', path: 'presetNaiCfgScale', value: cfg }])).toBe(true)
        expect(Object.hasOwn(slotNai(2), 'cfg_scale')).toBe(true)
        expect(slotNai(2).cfg_scale).toBe(1)
    })

    test('the effective containers are named by the slot property, never the working spelling', () => {
        expect(PRESET_EFFECTIVE_CONTAINERS).toEqual(['ooba', 'NAISettings', 'ainconfig'])
        expect(PRESET_EFFECTIVE_CONTAINERS).not.toContain('NAIsettings')
        expect(PRESET_FIELDS.presetNaiTopK.slot).toBe('NAISettings')
        expect(PRESET_FIELDS.presetNaiTopK.db).toBe('NAIsettings')
    })

    test('a decoy working property with the slot spelling is never read', () => {
        delete slotBag(2).NAISettings
        dbBag().NAISettings = { topK: 77 }
        expect(readPresetField(ids[2], 'presetNaiTopK')).toEqual({ had: true, value: 12 })
        expect(presetAdapter.write(ids[2], [setOp('presetNaiTopA', 0.3)])).toBe(true)
        expect(slotNai(2).topK).toBe(12)
    })

    test('an absent slot container with no working object to copy refuses the write and writes nothing', () => {
        delete slotBag(2).NAISettings
        dbBag().NAIsettings = null
        const before = JSON.stringify(DBState.db)
        expect(readPresetField(ids[2], 'presetNaiTopK')).toEqual({ had: false })
        expect(presetAdapter.check(ids[2], [setOp('presetNaiTopK', 33)])).toBe('precondition')
        expect(presetAdapter.write(ids[2], [setOp('presetNaiTopK', 33)])).toBe(false)
        expect(JSON.stringify(DBState.db)).toBe(before)
    })
})

describe('P-d4b: the first write into an absent inactive ainconfig is a non-aliased copy of the whole effective object', () => {
    beforeEach(() => {
        dbAin().top_p = 0.5
        dbAin().badwords = 'working-badwords'
    })

    test.each([['absent', undefined], ['null', null]] as const)('a slot with ainconfig %s: one key written stores every working key, and a switch yields them', (_label, stored) => {
        if (stored === undefined) {
            delete slotBag(2).ainconfig
        } else {
            slotBag(2).ainconfig = stored
        }
        expect(readPresetField(ids[2], 'presetAinTopP')).toEqual({ had: true, value: 0.5 })
        expect(presetAdapter.write(ids[2], [setOp('presetAinTopK', 33)])).toBe(true)
        expect(slotAin(2)).toEqual({ ...dbAin(), top_k: 33 })
        expect(slotAin(2)).not.toBe(dbAin())
        dbAin().top_p = 0.6
        expect(slotAin(2).top_p, 'the copy is pinned').toBe(0.5)
        changeToPreset(2)
        expect(dbAin().top_k).toBe(33)
        expect(dbAin().top_p).toBe(0.5)
        expect(dbAin().badwords).toBe('working-badwords')
    })

    test('undoing the first write restores the leaf and keeps the container', () => {
        delete slotBag(2).ainconfig
        const before = readPresetField(ids[2], 'presetAinTopK')
        expect(before).toEqual({ had: true, value: 140 })
        expect(presetAdapter.write(ids[2], [setOp('presetAinTopK', 33)])).toBe(true)
        expect(presetAdapter.write(ids[2], [{ op: 'set', path: 'presetAinTopK', value: before }])).toBe(true)
        expect(slotAin(2).top_k).toBe(140)
        expect(slotAin(2).top_p).toBe(0.5)
    })
})

describe('P-d5 and P-d6: a Studio edit never adds a default-filled key to a stored preset', () => {
    test('R1: an inactive own NAISettings without the three keys keeps topK and still lacks them after a switch to it and back', () => {
        for (const key of FILLED) {
            delete slotNai(1)[key]
        }
        expect(presetAdapter.write(ids[1], [setOp('presetNaiTopK', 33)])).toBe(true)
        changeToPreset(1)
        expect(dbNai().topK).toBe(33)
        changeToPreset(0)
        expect(slotNai(1).topK).toBe(33)
        for (const key of FILLED) {
            expect(Object.hasOwn(slotNai(1), key), `${key} stays absent`).toBe(false)
        }
    })

    test('R1: a Studio read and an edit of another leaf of the active preset add nothing to a stored preset on switch-away', () => {
        const own = plainOf(dbNai())
        for (const key of FILLED) {
            delete own[key]
        }
        slotBag(0).NAISettings = own
        changeToPreset(1)
        changeToPreset(0)
        for (const key of FILLED) {
            expect(Object.hasOwn(slotNai(0), key), `${key} before`).toBe(false)
        }
        for (const path of ['presetNaiCfgScale', 'presetNaiMirostatTau', 'presetNaiMirostatLr'] as const) {
            readPresetField(ids[0], path)
        }
        expect(presetAdapter.write(ids[0], [setOp('presetNaiTopK', 44)])).toBe(true)
        changeToPreset(1)
        expect(slotNai(0).topK).toBe(44)
        for (const key of FILLED) {
            expect(Object.hasOwn(slotNai(0), key), `${key} after`).toBe(false)
        }
    })

    test('R2: an absent container, an edit, and a switch to and back leave the slot equal to the pinned copy', () => {
        delete slotBag(2).NAISettings
        expect(presetAdapter.write(ids[2], [setOp('presetNaiTopK', 33)])).toBe(true)
        const pinned = plainOf(slotNai(2))
        changeToPreset(2)
        changeToPreset(0)
        expect(slotNai(2)).toEqual(pinned)
        expect(slotNai(2).topK).toBe(33)
    })

    test('R2 for ainconfig: the pinned copy equals the slot after a switch to and back', () => {
        delete slotBag(2).ainconfig
        expect(presetAdapter.write(ids[2], [setOp('presetAinTopK', 33)])).toBe(true)
        const pinned = plainOf(slotAin(2))
        changeToPreset(2)
        changeToPreset(0)
        expect(slotAin(2)).toEqual(pinned)
    })

    test('R1 for ainconfig: an own inactive ainconfig keeps its edit through the round trip', () => {
        expect(presetAdapter.write(ids[1], [setOp('presetAinTopK', 33)])).toBe(true)
        changeToPreset(1)
        expect(dbAin().top_k).toBe(33)
        changeToPreset(0)
        expect(slotAin(1).top_k).toBe(33)
        expect(Object.keys(slotAin(1)).sort()).toEqual(Object.keys(defaultAIN).sort())
    })
})

describe('P-d7: a write onto an active preset whose container is not an object is refused and recorded nowhere', () => {
    test.each([['NAIsettings', 'presetNaiTopK'], ['ainconfig', 'presetAinTopK']] as const)('an active preset with %s null, absent or a string refuses %s', (name, path) => {
        for (const broken of [null, undefined, 'text']) {
            if (broken === undefined) {
                delete dbBag()[name]
            } else {
                dbBag()[name] = broken
            }
            const before = JSON.stringify(DBState.db)
            expect(presetAdapter.check(ids[0], [setOp(path, 33)]), String(broken)).toBe('precondition')
            expect(presetAdapter.write(ids[0], [setOp(path, 33)]), String(broken)).toBe(false)
            expect(JSON.stringify(DBState.db), String(broken)).toBe(before)
            expect(readPresetField(ids[0], path)).toEqual({ had: false })
        }
        expect(Object.hasOwn(dbBag(), name)).toBe(true)
    })

    test('a null working NAIsettings stays null after the refused write', () => {
        dbBag().NAIsettings = null
        expect(presetAdapter.write(ids[0], [setOp('presetNaiTopK', 33)])).toBe(false)
        expect(dbBag().NAIsettings).toBeNull()
    })

    test('a slot container that is not a plain object is refused for every leaf; the working object is never copied over it', () => {
        slotBag(1).NAISettings = 'text'
        slotBag(1).ainconfig = ['x']
        expect(presetAdapter.write(ids[1], [setOp('presetNaiTopK', 33)])).toBe(false)
        expect(presetAdapter.check(ids[1], [setOp('presetAinTopK', 33)])).toBe('precondition')
        expect(slotBag(1).NAISettings).toBe('text')
        expect(slotBag(1).ainconfig).toEqual(['x'])
    })
})

describe('P-d8: a foreign stored value is a foreign reading and goes back exactly', () => {
    test('a null cfg_scale on the active copy and a string on an inactive one are restored byte for byte', () => {
        dbNai().cfg_scale = null
        expect(readPresetField(ids[0], 'presetNaiCfgScale')).toEqual({ had: 'foreign', value: null })
        expect(presetStoredValue(ids[0], 'presetNaiCfgScale')).toBeNull()
        expect(presetAdapter.write(ids[0], [setOp('presetNaiCfgScale', 2)])).toBe(true)
        expect(dbNai().cfg_scale).toBe(2)
        expect(presetAdapter.write(ids[0], [foreignOp('presetNaiCfgScale', null)])).toBe(true)
        expect(Object.hasOwn(dbNai(), 'cfg_scale')).toBe(true)
        expect(dbNai().cfg_scale).toBeNull()
        slotNai(1).cfg_scale = '1.5'
        expect(readPresetField(ids[1], 'presetNaiCfgScale')).toEqual({ had: 'foreign', value: '1.5' })
        expect(presetAdapter.write(ids[1], [setOp('presetNaiCfgScale', 2)])).toBe(true)
        expect(presetAdapter.write(ids[1], [foreignOp('presetNaiCfgScale', '1.5')])).toBe(true)
        expect(slotNai(1).cfg_scale).toBe('1.5')
    })

    test('a foreign value on a NovelList leaf, a text leaf and a flag reads foreign and goes back', () => {
        dbAin().top_k = null
        expect(readPresetField(ids[0], 'presetAinTopK')).toEqual({ had: 'foreign', value: null })
        expect(presetAdapter.write(ids[0], [setOp('presetAinTopK', 9)])).toBe(true)
        expect(presetAdapter.write(ids[0], [foreignOp('presetAinTopK', null)])).toBe(true)
        expect(dbAin().top_k).toBeNull()
        slotNai(1).starter = 7
        expect(readPresetField(ids[1], 'presetNaiStarter')).toEqual({ had: 'foreign', value: 7 })
        slotBag(1).NAIadventure = 'yes'
        expect(readPresetField(ids[1], 'presetNaiAdventure')).toEqual({ had: 'foreign', value: 'yes' })
        expect(presetAdapter.write(ids[1], [setOp('presetNaiAdventure', true)])).toBe(true)
        expect(presetAdapter.write(ids[1], [foreignOp('presetNaiAdventure', 'yes')])).toBe(true)
        expect(slotBag(1).NAIadventure).toBe('yes')
    })
})
