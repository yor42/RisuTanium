// The Ooba parameter and argument paths of the preset advanced form through the real adapter over a real `$state`
// database and the real producers (`presetFromWorkingSettings`, `changeToPreset`, `saveCurrentPreset`): every path routes
// to the copy that is live now and survives a save and a switch (P-c1); an absent slot `ooba` is written as a plain copy
// of the whole effective object (P-c2, P-c2b); an optional argument keeps a classic-written `null` and any other stored
// type as a foreign reading and puts it back (P-c4); an absent `ooba` leaf reads per home (P-c4b to P-c4f).
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { writable } from 'svelte/store'
import type { FieldValue, WriteOp } from 'src/ts/studio/history/historyModel'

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
import { changeToPreset, defaultOoba, presetFromWorkingSettings, saveCurrentPreset, type Database } from 'src/ts/storage/database.svelte'
import { PRESET_FIELDS, type PresetPath } from '../presetFields'
import { presetAdapter, presetStoredValue, readPresetField } from '../presetTarget'
import { PRESET_706C_PATHS } from 'src/ts/studio/history/tests/presetPaths.test-helpers'
import { presetNamed, seedPresetDb } from './presetFixture.test-helpers'

const dbBag = (): Record<string, unknown> => DBState.db as unknown as Record<string, unknown>
const slotBag = (index: number): Record<string, unknown> => DBState.db.botPresets[index] as unknown as Record<string, unknown>
const oobaOf = (holder: Record<string, unknown>): Record<string, unknown> => holder.ooba as Record<string, unknown>
const formatingOf = (holder: Record<string, unknown>): Record<string, unknown> => oobaOf(holder).formating as Record<string, unknown>
const argsOf = (holder: Record<string, unknown>): Record<string, unknown> => holder.reverseProxyOobaArgs as Record<string, unknown>

const setOp = (path: PresetPath, value: string | boolean | number): WriteOp => ({ op: 'set', path, value: { had: true, value } })
const foreignOp = (path: PresetPath, value: string | number | null): WriteOp => ({ op: 'set', path, value: { had: 'foreign', value } })
const unsetOp = (path: PresetPath): WriteOp => ({ op: 'set', path, value: { had: false } })

// The working settings as the product holds them, slot 0 active and slots 1 and 2 built by the real producer from the
// working settings, each with its own id.
let ids: string[]

function seed(): void {
    ids = seedPresetDb([presetNamed('A', 'a'), presetNamed('B', 'b'), presetNamed('C', 'c')], 0, 'a')
    dbBag().ooba = structuredClone(defaultOoba)
    dbBag().reverseProxyOobaArgs = { mode: 'instruct' }
    for (const index of [1, 2]) {
        DBState.db.botPresets[index] = { ...presetFromWorkingSettings(DBState.db as unknown as Database, `P${index}`, ''), id: ids[index] }
    }
}

beforeEach(seed)

// A value the form may write to the path that differs from what the path holds after `seed`.
function sampleValue(path: PresetPath): string | boolean | number {
    const spec = PRESET_FIELDS[path]
    if (spec.value === 'bool') {
        return spec.workingDefault === undefined ? true : !spec.workingDefault
    }
    if (spec.value === 'number') {
        const range = spec.range
        if (range?.max !== undefined && range.min !== undefined) {
            return spec.workingDefault === range.max ? range.min : range.max
        }
        return 7
    }
    return path === 'presetOobaArgsMode' ? 'chat' : 'text'
}

// The stored value of a path in one holder: the leaf of its container, or of its sub-container.
function storedIn(holder: Record<string, unknown>, path: PresetPath): unknown {
    const spec = PRESET_FIELDS[path]
    const box = holder[spec.slot] as Record<string, unknown> | undefined
    const leafHolder = spec.subContainer === undefined ? box : (box?.[spec.subContainer] as Record<string, unknown> | undefined)
    return leafHolder?.[spec.key as string]
}

describe('P-c1: every Ooba path routes to the copy that is live now and survives a save and a switch', () => {
    test('the stage adds 54 paths', () => {
        expect(PRESET_706C_PATHS).toHaveLength(54)
        expect(new Set(PRESET_706C_PATHS).size).toBe(54)
    })

    test.each(PRESET_706C_PATHS)('%s: an active write lands on the working settings, an inactive one on its slot', (path) => {
        const value = sampleValue(path)
        expect(presetAdapter.write(ids[0], [setOp(path, value)])).toBe(true)
        expect(storedIn(dbBag(), path)).toBe(value)
        expect(readPresetField(ids[0], path)).toEqual({ had: true, value })
        expect(storedIn(slotBag(0), path), 'the active slot is not written').not.toBe(value)
        expect(presetAdapter.write(ids[1], [setOp(path, value)])).toBe(true)
        expect(storedIn(slotBag(1), path)).toBe(value)
        expect(readPresetField(ids[1], path)).toEqual({ had: true, value })
        // The working settings hold the active preset's write only: writing the inactive slot leaves them.
        expect(storedIn(dbBag(), path)).toBe(value)
        expect(storedIn(slotBag(2), path), 'a third preset is untouched').not.toBe(value)
    })

    test('every active write is saved with the slot and comes back after a switch away and back', () => {
        const wrote = new Map<PresetPath, string | boolean | number>()
        for (const path of PRESET_706C_PATHS) {
            const value = sampleValue(path)
            wrote.set(path, value)
            expect(presetAdapter.write(ids[0], [setOp(path, value)]), path).toBe(true)
        }
        saveCurrentPreset()
        changeToPreset(1)
        for (const [path, value] of wrote) {
            expect(storedIn(slotBag(0), path), `${path} saved to slot 0`).toBe(value)
            expect(storedIn(dbBag(), path), `${path} left the working settings`).not.toBe(value)
        }
        changeToPreset(0)
        for (const [path, value] of wrote) {
            expect(readPresetField(ids[0], path), path).toEqual({ had: true, value })
        }
    })
})

describe('P-c2: an absent slot ooba is written as a plain copy of the whole effective object', () => {
    // The working settings carry a value that differs from the default, so a copy from the default or a one-key object
    // shows after the switch.
    beforeEach(() => {
        oobaOf(dbBag()).top_p = 0.5
        formatingOf(dbBag()).useName = true
    })

    test.each([['absent', undefined], ['null', null]] as const)('a slot with ooba %s: one key written stores every working key, and a switch yields them', (_label, stored) => {
        if (stored === undefined) {
            delete slotBag(2).ooba
        } else {
            slotBag(2).ooba = stored
        }
        expect(readPresetField(ids[2], 'presetOobaTopP'), 'the slot reads the working value').toEqual({ had: true, value: 0.5 })
        expect(presetAdapter.write(ids[2], [setOp('presetOobaTopK', 33)])).toBe(true)
        const written = oobaOf(slotBag(2))
        expect(written).toEqual({ ...(structuredClone(defaultOoba) as unknown as Record<string, unknown>), top_k: 33, top_p: 0.5, formating: { ...defaultOoba.formating, useName: true } })
        expect(written, 'not the working object').not.toBe(oobaOf(dbBag()))
        expect(written.formating, 'not the working formating').not.toBe(formatingOf(dbBag()))
        changeToPreset(2)
        expect(oobaOf(dbBag()).top_k).toBe(33)
        expect(oobaOf(dbBag()).top_p, 'a one-key object would have dropped it').toBe(0.5)
        expect(formatingOf(dbBag()).useName).toBe(true)
    })

    test('undoing the first write restores the leaf and keeps the container', () => {
        delete slotBag(2).ooba
        const before = readPresetField(ids[2], 'presetOobaTopK')
        expect(before).toEqual({ had: true, value: 20 })
        expect(presetAdapter.write(ids[2], [setOp('presetOobaTopK', 33)])).toBe(true)
        expect(presetAdapter.check(ids[2], [{ op: 'set', path: 'presetOobaTopK', value: before }])).toBe('ok')
        expect(presetAdapter.write(ids[2], [{ op: 'set', path: 'presetOobaTopK', value: before }])).toBe(true)
        expect(oobaOf(slotBag(2)).top_k).toBe(20)
        expect(oobaOf(slotBag(2)).top_p).toBe(0.5)
    })

    test('the first write of the nested key copies the whole object too, and a later working change does not reach the slot', () => {
        delete slotBag(2).ooba
        expect(presetAdapter.write(ids[2], [setOp('presetOobaUseName', false)])).toBe(true)
        expect(oobaOf(slotBag(2)).top_p).toBe(0.5)
        expect(formatingOf(slotBag(2)).useName).toBe(false)
        expect(formatingOf(slotBag(2))).not.toBe(formatingOf(dbBag()))
        formatingOf(dbBag()).useName = true
        expect(formatingOf(slotBag(2)).useName, 'the copy is pinned').toBe(false)
    })

    test('a write to the active preset never creates or copies a container', () => {
        expect(presetAdapter.write(ids[0], [setOp('presetOobaTopK', 41)])).toBe(true)
        expect(oobaOf(dbBag()).top_k).toBe(41)
        expect(slotBag(0).ooba, 'the active slot is rebuilt from the working settings on save, not written now').toBeUndefined()
    })
})

describe('P-c2b: a nested key never creates its sub-container', () => {
    test('a slot without ooba copies the working object, formating included, for the nested key', () => {
        delete slotBag(1).ooba
        expect(presetAdapter.write(ids[1], [setOp('presetOobaUseName', true)])).toBe(true)
        expect(formatingOf(slotBag(1))).toEqual({ ...defaultOoba.formating, useName: true })
    })

    test('a slot ooba without formating refuses the nested key, reads not set, and writes nothing', () => {
        delete oobaOf(slotBag(1)).formating
        const before = JSON.stringify(DBState.db)
        expect(readPresetField(ids[1], 'presetOobaUseName')).toEqual({ had: false })
        expect(presetAdapter.check(ids[1], [setOp('presetOobaUseName', true)])).toBe('precondition')
        expect(presetAdapter.write(ids[1], [setOp('presetOobaUseName', true)])).toBe(false)
        expect(JSON.stringify(DBState.db)).toBe(before)
    })

    test('an active preset whose working ooba has no formating reads not set and refuses (the absent sub-container is never filled)', () => {
        delete oobaOf(dbBag()).formating
        expect(readPresetField(ids[0], 'presetOobaUseName')).toEqual({ had: false })
        expect(presetAdapter.write(ids[0], [setOp('presetOobaUseName', true)])).toBe(false)
        expect(oobaOf(dbBag()).formating).toBeUndefined()
        // The other leaves of the same object still read and write.
        expect(readPresetField(ids[0], 'presetOobaTopA')).toEqual({ had: true, value: 0 })
        expect(presetAdapter.write(ids[0], [setOp('presetOobaTopA', 0.5)])).toBe(true)
    })

    test('a formating that is not a plain object is refused the same way', () => {
        oobaOf(slotBag(1)).formating = 'text'
        expect(readPresetField(ids[1], 'presetOobaUseName')).toEqual({ had: false })
        expect(presetAdapter.write(ids[1], [setOp('presetOobaUseName', true)])).toBe(false)
        expect(oobaOf(slotBag(1)).formating).toBe('text')
    })

    test('an ooba that is not a plain object is refused for every leaf; the working object is never copied over it', () => {
        slotBag(1).ooba = 'text'
        expect(presetAdapter.write(ids[1], [setOp('presetOobaTopK', 33)])).toBe(false)
        expect(presetAdapter.check(ids[1], [setOp('presetOobaTopK', 33)])).toBe('precondition')
        expect(slotBag(1).ooba).toBe('text')
        dbBag().ooba = null
        expect(readPresetField(ids[0], 'presetOobaTopK')).toEqual({ had: false })
        expect(presetAdapter.write(ids[0], [setOp('presetOobaTopK', 33)])).toBe(false)
    })
})

describe('P-c4: an optional argument keeps null and any stored type as a foreign reading, and puts it back', () => {
    const MIN_P: PresetPath = 'presetOobaArgMinP'

    test('absent reads not set; a stored null reads a foreign null; a stored string reads a foreign string', () => {
        expect(readPresetField(ids[0], MIN_P)).toEqual({ had: false })
        argsOf(dbBag()).min_p = null
        expect(readPresetField(ids[0], MIN_P)).toEqual({ had: 'foreign', value: null })
        argsOf(dbBag()).min_p = '0.3'
        expect(readPresetField(ids[0], MIN_P)).toEqual({ had: 'foreign', value: '0.3' })
        argsOf(dbBag()).min_p = 0.5
        expect(readPresetField(ids[0], MIN_P)).toEqual({ had: true, value: 0.5 })
    })

    test('a foreign null is written as null, never as undefined, and a not-set write removes the key', () => {
        argsOf(dbBag()).min_p = 0.5
        expect(presetAdapter.write(ids[0], [foreignOp(MIN_P, null)])).toBe(true)
        expect(Object.hasOwn(argsOf(dbBag()), 'min_p')).toBe(true)
        expect(argsOf(dbBag()).min_p).toBeNull()
        expect(presetAdapter.write(ids[0], [setOp(MIN_P, 0.5)])).toBe(true)
        expect(presetAdapter.write(ids[0], [unsetOp(MIN_P)])).toBe(true)
        expect(Object.hasOwn(argsOf(dbBag()), 'min_p')).toBe(false)
        expect(JSON.stringify(argsOf(dbBag()))).not.toContain('undefined')
    })

    test('a foreign string goes back byte for byte, as a copy', () => {
        argsOf(dbBag()).min_p = 0.5
        expect(presetAdapter.write(ids[0], [foreignOp(MIN_P, '0.3')])).toBe(true)
        expect(argsOf(dbBag()).min_p).toBe('0.3')
    })

    test('a foreign value is refused on a path without keepForeign and on a value the codec cannot store', () => {
        expect(presetAdapter.write(ids[0], [foreignOp('presetMainPrompt', 'x')])).toBe(false)
        const cyclic: Record<string, unknown> = {}
        cyclic.self = cyclic
        const op = { op: 'set', path: MIN_P, value: { had: 'foreign', value: cyclic } } as unknown as WriteOp
        expect(presetAdapter.write(ids[0], [op])).toBe(false)
    })

    test('the first write into a slot whose args are null creates the container from the seed with only that key', () => {
        slotBag(1).reverseProxyOobaArgs = null
        expect(presetAdapter.write(ids[1], [setOp(MIN_P, 0.2)])).toBe(true)
        expect(argsOf(slotBag(1))).toEqual({ mode: 'instruct', min_p: 0.2 })
    })

    test('the mode reads the seed when absent and an inactive slot never reads the working args', () => {
        argsOf(dbBag()).mode = 'chat'
        delete argsOf(slotBag(1)).mode
        expect(readPresetField(ids[1], 'presetOobaArgsMode')).toEqual({ had: true, value: 'instruct' })
        expect(readPresetField(ids[0], 'presetOobaArgsMode')).toEqual({ had: true, value: 'chat' })
    })
})

describe('P-c4b to P-c4f: the reading of an absent ooba leaf per home', () => {
    const ABSENT = ['presetOobaTopA', 'presetOobaRepetitionPenalty', 'presetOobaSkipSpecialTokens', 'presetOobaUseName'] as const
    const dropFrom = (holder: Record<string, unknown>): void => {
        const ooba = oobaOf(holder)
        delete ooba.top_a
        delete ooba.repetition_penalty
        delete ooba.skip_special_tokens
        delete formatingOf(holder).useName
    }

    test('the active preset reads the working default for an absent leaf, and the view writes nothing', () => {
        dropFrom(dbBag())
        const before = JSON.stringify(DBState.db)
        expect(readPresetField(ids[0], 'presetOobaTopA')).toEqual({ had: true, value: 0 })
        expect(readPresetField(ids[0], 'presetOobaRepetitionPenalty')).toEqual({ had: true, value: 1.15 })
        expect(readPresetField(ids[0], 'presetOobaSkipSpecialTokens')).toEqual({ had: true, value: true })
        expect(readPresetField(ids[0], 'presetOobaUseName')).toEqual({ had: true, value: false })
        expect(presetStoredValue(ids[0], 'presetOobaTopA')).toBeUndefined()
        expect(JSON.stringify(DBState.db)).toBe(before)
    })

    test('a stored null is a foreign reading on the active preset, never filled', () => {
        oobaOf(dbBag()).top_a = null
        expect(readPresetField(ids[0], 'presetOobaTopA')).toEqual({ had: 'foreign', value: null })
        expect(presetStoredValue(ids[0], 'presetOobaTopA')).toBeNull()
    })

    test('an inactive own ooba lacking a leaf reads not set (a switch yields undefined)', () => {
        dropFrom(slotBag(1))
        for (const path of ABSENT) {
            expect(readPresetField(ids[1], path), path).toEqual({ had: false })
        }
        changeToPreset(1)
        expect(oobaOf(dbBag()).top_a).toBeUndefined()
    })

    test('an inactive slot without ooba reads the working leaf under the inactive rule: absent stays not set', () => {
        dropFrom(dbBag())
        delete slotBag(2).ooba
        for (const path of ABSENT) {
            expect(readPresetField(ids[2], path), path).toEqual({ had: false })
        }
        expect(readPresetField(ids[2], 'presetOobaTopK')).toEqual({ had: true, value: 20 })
    })

    test('a write of the filled default on an absent active leaf changes nothing', () => {
        dropFrom(dbBag())
        expect(presetAdapter.write(ids[0], [setOp('presetOobaTopA', 0)])).toBe(true)
        expect(Object.hasOwn(oobaOf(dbBag()), 'top_a')).toBe(false)
        expect(presetAdapter.write(ids[0], [setOp('presetOobaTopA', 0.5)])).toBe(true)
        expect(presetAdapter.write(ids[0], [setOp('presetOobaTopA', 0)])).toBe(true)
        expect(oobaOf(dbBag()).top_a).toBe(0)
    })

    test('P-c4f: the check refuses a not-set write onto the active copy for every ooba leaf and accepts it on an own inactive ooba', () => {
        const leaves = PRESET_706C_PATHS.filter((path) => PRESET_FIELDS[path].slot === 'ooba')
        expect(leaves).toHaveLength(12)
        for (const path of leaves) {
            expect(presetAdapter.check(ids[0], [unsetOp(path)]), `${path} active`).toBe('precondition')
            expect(presetAdapter.check(ids[1], [unsetOp(path)]), `${path} inactive`).toBe('ok')
        }
    })

    test('the not-set write on an own inactive ooba deletes the leaf and leaves the container', () => {
        expect(presetAdapter.write(ids[1], [unsetOp('presetOobaTopA')])).toBe(true)
        expect(Object.hasOwn(oobaOf(slotBag(1)), 'top_a')).toBe(false)
        expect(oobaOf(slotBag(1)).top_k).toBe(20)
    })

    test('the active copy refuses a not-set replay even through write, as the keeps rule says (check is the gate)', () => {
        const read: FieldValue = readPresetField(ids[0], 'presetOobaTopK')
        expect(read).toEqual({ had: true, value: 20 })
        expect(presetAdapter.check(ids[0], [unsetOp('presetOobaTopK')])).toBe('precondition')
    })
})
