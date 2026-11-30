// @vitest-environment jsdom
// The separate-parameter paths of the preset owner through the real adapter over a real `$state` database and the real
// producers (`presetFromWorkingSettings`, `setTaskMode` as the oracle): the mode pair `presetSepParamsModes` (reading, one
// assignment, exact undo, the shape and container refusals before and after the preset is resolved) and the 75 value rows
// of the five blocks (the absent-sub-container rule that only `subSeed` rows have, the five-object seed, the off and foreign
// encodings). All rows are new behaviour except the S-m14 and E8-G guards, which pass before and after the change.
// Mutants each test kills (reasoned unless run): M-s33 reading, M-s25 null container, M-s29 check shape, M-s30 container
// test, M-s21 / S-m14 foreign not gated on keepForeign, M-f1 subSeed ignored, M-f2 seed branch ignores
// the sub-container, M-f3 shape test after resolve, M-f14 absent-sub exemption not gated on subSeed.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { writable } from 'svelte/store'
import type { FieldValue, WriteOp } from 'src/ts/studio/history/historyModel'
import type { JsonValue } from 'src/ts/storage/blockFrame'

const h = vi.hoisted(() => ({ marks: 0 }))

vi.mock(import('src/ts/stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Record<string, unknown> })
    return {
        DBState: state,
        selectedCharID: writable(-1),
        selIdState: { selId: -1 },
        MobileGUI: writable(false),
        settingsOpen: writable(false),
        clearCharEmotionCache: vi.fn(),
    } as unknown as typeof import('src/ts/stores.svelte')
})

vi.mock(import('src/ts/globalApi.svelte'), () => ({
    getSaveMarkCount: () => h.marks,
    downloadFile: vi.fn(),
    saveAsset: vi.fn(),
    readImage: vi.fn(),
}) as unknown as typeof import('src/ts/globalApi.svelte'))

vi.mock('src/ts/alert', () => ({ alertSelect: vi.fn() }))

import { DBState } from 'src/ts/stores.svelte'
import { presetFromWorkingSettings, type Database } from 'src/ts/storage/database.svelte'
import { BLOCK_PARAMETERS, setTaskMode, type TaskCopySource, type TaskKey, type TaskMode, type TaskModeRecord, type MainValueFields } from 'src/ts/storage/taskParameterModes'
import { PRESET_FIELDS, PRESET_SEP_MODES_PATH, type PresetFieldPath } from '../presetFields'
import { presetAdapter, presetModeRecord, presetOwnerKey, readPresetField } from '../presetTarget'
import { resetStudioScreenForTests } from 'src/ts/studio/studioScreen.svelte'
import { createOwnerHistoryService, type OwnerHistoryService } from 'src/ts/studio/history/ownerHistory.svelte'
import { createFakeClock } from 'src/ts/studio/history/tests/historyTestKit.test-helpers'
import { createClaimDouble, createMemoryStudioStore } from 'src/ts/studio/history/tests/studioStoreDoubles'
import { presetNamed, seedPresetDb } from './presetFixture.test-helpers'

const PAIR = PRESET_SEP_MODES_PATH

const dbBag = (): Record<string, unknown> => DBState.db as unknown as Record<string, unknown>
const slotBag = (index: number): Record<string, unknown> => DBState.db.botPresets[index] as unknown as Record<string, unknown>
const containerOf = (holder: Record<string, unknown>): Record<string, unknown> => holder.seperateParameters as Record<string, unknown>
const plain = (value: unknown): string => JSON.stringify(value)

const FIVE = (): Record<string, unknown> => ({ memory: {}, emotion: {}, translate: {}, otherAx: {}, overrides: {} })
const MODES_MEMORY_OWN = { memory: 'own', emotion: 'same', translate: 'same', otherAx: 'same' }

const pairOp = (value: JsonValue): WriteOp => ({ op: 'set', path: PAIR, value: { had: 'foreign', value } })
const rawPairOp = (value: FieldValue): WriteOp => ({ op: 'set', path: PAIR, value })
const rowOp = (path: PresetFieldPath, value: number | string): WriteOp => ({ op: 'set', path, value: { had: true, value } })
const foreignRowOp = (path: PresetFieldPath, value: JsonValue): WriteOp => ({ op: 'set', path, value: { had: 'foreign', value } })
const unsetRowOp = (path: PresetFieldPath): WriteOp => ({ op: 'set', path, value: { had: false } })

// The path of one block key's row, found from the table (the names are not rebuilt here).
function rowPath(purpose: string, key: string): PresetFieldPath {
    const found = (Object.entries(PRESET_FIELDS) as [PresetFieldPath, (typeof PRESET_FIELDS)[PresetFieldPath]][]).find(([, spec]) => spec.subContainer === purpose && spec.key === key)
    if (found === undefined) {
        throw new Error(`no row for ${purpose}.${key}`)
    }
    return found[0]
}

// The working settings as load leaves them (the five empty blocks, the flag off, a null thinking budget), slot 0 active and
// slots 1 and 2 built by the real producer from the working settings, each with its own id.
let ids: string[]

function seed(): void {
    ids = seedPresetDb([presetNamed('A', 'a'), presetNamed('B', 'b'), presetNamed('C', 'c')], 0, 'a')
    dbBag().seperateParameters = FIVE()
    dbBag().seperateParametersEnabled = false
    dbBag().thinkingTokens = null
    for (const index of [1, 2]) {
        DBState.db.botPresets[index] = { ...presetFromWorkingSettings(DBState.db as unknown as Database, `P${index}`, ''), id: ids[index] }
    }
}

beforeEach(seed)

// A reactive record keeps the position of a key that was deleted and written again, so an arrangement that removes a key
// replaces the record with a plain copy instead: the key order a write produces is then the one the oracle produces.
function arrangeSlot(index: number, arrange: (record: Record<string, unknown>) => void): void {
    const copy = JSON.parse(plain(slotBag(index))) as Record<string, unknown>
    arrange(copy)
    DBState.db.botPresets[index] = copy as unknown as (typeof DBState.db.botPresets)[number]
}

function arrangeWorking(arrange: (record: Record<string, unknown>) => void): void {
    const record: Record<string, unknown> = { seperateParameters: JSON.parse(plain(dbBag().seperateParameters)), seperateParametersEnabled: dbBag().seperateParametersEnabled }
    arrange(record)
    for (const key of Object.keys(record)) {
        dbBag()[key] = record[key]
    }
    for (const key of ['seperateParameters', 'seperateParametersEnabled']) {
        if (!Object.hasOwn(record, key)) {
            delete dbBag()[key]
        }
    }
}

describe('pair reading (3.1)', () => {
    test('a resolved preset holding neither key reads a foreign empty object, never had:false (M-s33)', () => {
        delete slotBag(1).seperateParameters
        delete slotBag(1).seperateParametersEnabled
        expect(readPresetField(ids[1], PAIR)).toEqual({ had: 'foreign', value: {} })
        delete dbBag().seperateParameters
        delete dbBag().seperateParametersEnabled
        expect(readPresetField(ids[0], PAIR)).toEqual({ had: 'foreign', value: {} })
    })

    test('the members are taskModes then flag, each carried as stored (arrays, partial and extra-key objects, null)', () => {
        const shapes: unknown[] = [MODES_MEMORY_OWN, ['own', 'same'], { memory: 'own', extra: 1 }, 'text', null, {}]
        for (const shape of shapes) {
            containerOf(slotBag(1)).taskModes = shape
            slotBag(1).seperateParametersEnabled = shape === null ? null : true
            const read = readPresetField(ids[1], PAIR)
            expect(read.had).toBe('foreign')
            const value = (read as { value: Record<string, unknown> }).value
            expect(Object.keys(value)).toEqual(['taskModes', 'flag'])
            expect(value.taskModes).toEqual(shape)
            expect(value.flag).toBe(shape === null ? null : true)
        }
    })

    test('a taskModes that is absent or undefined and a flag that is absent or undefined are left out', () => {
        expect(readPresetField(ids[1], PAIR)).toEqual({ had: 'foreign', value: { flag: false } })
        containerOf(slotBag(1)).taskModes = undefined
        slotBag(1).seperateParametersEnabled = undefined
        expect(readPresetField(ids[1], PAIR)).toEqual({ had: 'foreign', value: {} })
    })

    test('a container that is null, absent, a string or an array reads no taskModes (M-s25), the flag still reads', () => {
        for (const container of [null, 'text', ['x'], undefined]) {
            slotBag(1).seperateParameters = container
            slotBag(1).seperateParametersEnabled = true
            expect(readPresetField(ids[1], PAIR), String(container)).toEqual({ had: 'foreign', value: { flag: true } })
        }
    })

    test('a member the codec refuses is left out instead of throwing', () => {
        containerOf(slotBag(1)).taskModes = 10n
        expect(readPresetField(ids[1], PAIR)).toEqual({ had: 'foreign', value: { flag: false } })
    })

    test('the active preset reads the working settings, an inactive one its slot, a gone preset is absent', () => {
        dbBag().seperateParametersEnabled = true
        slotBag(0).seperateParametersEnabled = false
        expect(readPresetField(ids[0], PAIR)).toEqual({ had: 'foreign', value: { flag: true } })
        slotBag(1).seperateParametersEnabled = true
        dbBag().seperateParametersEnabled = false
        expect(readPresetField(ids[1], PAIR)).toEqual({ had: 'foreign', value: { flag: true } })
        expect(readPresetField('no-such-id', PAIR)).toEqual({ had: false })
    })
})

describe('pair write (3.1): one assignment, exact undo, the oracle order', () => {
    const before = (id: string): FieldValue => readPresetField(id, PAIR)
    const backOp = (value: FieldValue): WriteOp => rawPairOp(value)

    test('every stored shape comes back byte for byte after a forward write and its undo', () => {
        const arrangements: [string, () => void][] = [
            ['absent taskModes, flag false', () => {}],
            ['flag key absent', () => { delete slotBag(1).seperateParametersEnabled }],
            ['flag null', () => { slotBag(1).seperateParametersEnabled = null }],
            ['extra-key taskModes', () => { containerOf(slotBag(1)).taskModes = { memory: 'own', extra: 1 } }],
            ['string-array taskModes', () => { containerOf(slotBag(1)).taskModes = ['own', 'same'] }],
            ['neither key, container absent', () => { delete slotBag(1).seperateParameters; delete slotBag(1).seperateParametersEnabled }],
            ['container null', () => { slotBag(1).seperateParameters = null }],
        ]
        for (const [name, arrange] of arrangements) {
            seed()
            arrange()
            const stored = plain(slotBag(1))
            const prior = before(ids[1])
            expect(presetAdapter.check(ids[1], [pairOp({ taskModes: MODES_MEMORY_OWN, flag: true })]), name).toBe('ok')
            expect(presetAdapter.write(ids[1], [pairOp({ taskModes: MODES_MEMORY_OWN, flag: true })]), name).toBe(true)
            expect(before(ids[1]), name).toEqual({ had: 'foreign', value: { taskModes: MODES_MEMORY_OWN, flag: true } })
            expect(presetAdapter.write(ids[1], [backOp(prior)]), name).toBe(true)
            // A container the forward write created from the seed is never deleted: it was absent or null before.
            const restored = plain(slotBag(1))
            if (name === 'neither key, container absent' || name === 'container null') {
                expect(containerOf(slotBag(1)), name).toEqual(FIVE())
                expect(before(ids[1]), name).toEqual(prior)
            } else {
                expect(restored, name).toBe(stored)
            }
        }
    })

    test('a write equal to the live reading under key order changes nothing', () => {
        containerOf(slotBag(1)).taskModes = { memory: 'own', emotion: 'same', translate: 'same', otherAx: 'same' }
        slotBag(1).seperateParametersEnabled = true
        const stored = plain(slotBag(1))
        expect(presetAdapter.write(ids[1], [pairOp({ flag: true, taskModes: { otherAx: 'same', translate: 'same', emotion: 'same', memory: 'own' } })])).toBe(true)
        expect(plain(slotBag(1))).toBe(stored)
    })

    test('the container key is assigned first and the flag second: a record with neither gets the oracle key order', () => {
        arrangeSlot(1, (record) => { delete record.seperateParameters; delete record.seperateParametersEnabled })
        const record = JSON.parse(plain(slotBag(1))) as TaskModeRecord & MainValueFields
        setTaskMode(record, 'memory', 'own')
        expect(presetAdapter.write(ids[1], [pairOp({ taskModes: record.seperateParameters.taskModes as unknown as JsonValue, flag: record.seperateParametersEnabled })])).toBe(true)
        expect(plain(slotBag(1))).toBe(plain(record))
        const keys = Object.keys(slotBag(1))
        expect(keys.indexOf('seperateParameters')).toBeLessThan(keys.indexOf('seperateParametersEnabled'))
        expect(Object.keys(containerOf(slotBag(1)))).toEqual(['memory', 'emotion', 'translate', 'otherAx', 'overrides', 'taskModes'])
    })

    test('a deletion never creates a container and a container is never deleted', () => {
        delete slotBag(1).seperateParameters
        expect(presetAdapter.write(ids[1], [pairOp({ flag: false })])).toBe(true)
        expect(Object.hasOwn(slotBag(1), 'seperateParameters')).toBe(false)
        slotBag(1).seperateParameters = null
        slotBag(1).seperateParametersEnabled = true
        expect(presetAdapter.write(ids[1], [pairOp({})])).toBe(true)
        expect(slotBag(1).seperateParameters).toBeNull()
        expect(Object.hasOwn(slotBag(1), 'seperateParametersEnabled')).toBe(false)
        slotBag(1).seperateParameters = { ...FIVE(), taskModes: MODES_MEMORY_OWN }
        expect(presetAdapter.write(ids[1], [pairOp({})])).toBe(true)
        expect(containerOf(slotBag(1))).toEqual(FIVE())
    })

    test('the active preset writes the working settings only, an inactive one its slot only', () => {
        const slotZero = plain(slotBag(0))
        expect(presetAdapter.write(ids[0], [pairOp({ taskModes: MODES_MEMORY_OWN, flag: true })])).toBe(true)
        expect(containerOf(dbBag()).taskModes).toEqual(MODES_MEMORY_OWN)
        expect(dbBag().seperateParametersEnabled).toBe(true)
        expect(plain(slotBag(0))).toBe(slotZero)
        const working = plain({ c: dbBag().seperateParameters, f: dbBag().seperateParametersEnabled })
        expect(presetAdapter.write(ids[1], [pairOp({ taskModes: MODES_MEMORY_OWN, flag: true })])).toBe(true)
        expect(containerOf(slotBag(1)).taskModes).toEqual(MODES_MEMORY_OWN)
        expect(plain({ c: dbBag().seperateParameters, f: dbBag().seperateParametersEnabled })).toBe(working)
    })

    test('the pair is assigned from a fresh plain copy, never the op value object', () => {
        const modes = { ...MODES_MEMORY_OWN }
        expect(presetAdapter.write(ids[1], [pairOp({ taskModes: modes, flag: true })])).toBe(true)
        modes.memory = 'same'
        expect(containerOf(slotBag(1)).taskModes).toEqual(MODES_MEMORY_OWN)
    })

    test('a batch verifies every op before the first assignment: a bad second op leaves the pair unwritten', () => {
        const stored = plain(DBState.db)
        expect(presetAdapter.write(ids[1], [pairOp({ taskModes: MODES_MEMORY_OWN, flag: true }), rowOp(rowPath('memory', 'temperature'), 'not a number')])).toBe(false)
        expect(plain(DBState.db)).toBe(stored)
    })
})

describe('the mode step shape equals setTaskMode (S-m2 adapter arm, S-m3 source)', () => {
    type Arrange = (record: Record<string, unknown>) => void
    const cases: [string, Arrange][] = [
        ['absent taskModes, flag false', () => {}],
        ['flag key absent', (record) => { delete record.seperateParametersEnabled }],
        ['container absent and flag absent', (record) => { delete record.seperateParameters; delete record.seperateParametersEnabled }],
        ['container null', (record) => { record.seperateParameters = null }],
        ['container without the task block key', (record) => { delete containerOf(record).memory }],
        ['a mix whose flag disagrees', (record) => { containerOf(record).taskModes = { memory: 'own', emotion: 'same', translate: 'same', otherAx: 'same' }; record.seperateParametersEnabled = false }],
    ]

    // The oracle runs on a plain clone of the holder; the Studio step is the copy ops in BLOCK_PARAMETERS order, then the pair.
    function stepFor(holder: Record<string, unknown>, task: TaskKey, source: TaskCopySource): { oracle: TaskModeRecord & MainValueFields; ops: WriteOp[] } {
        const oracle = JSON.parse(plain(holder)) as TaskModeRecord & MainValueFields
        const priorBlock = (oracle.seperateParameters as unknown as Record<string, Record<string, unknown> | undefined>)?.[task]
        const wasEmpty = priorBlock === undefined || priorBlock === null || typeof priorBlock !== 'object' || Object.keys(priorBlock).length === 0
        setTaskMode(oracle, task, 'own', { copyIntoEmpty: source })
        const block = (oracle.seperateParameters as unknown as Record<string, Record<string, number | null>>)[task]
        const ops: WriteOp[] = []
        if (wasEmpty) {
            for (const key of BLOCK_PARAMETERS) {
                if (Object.hasOwn(block, key)) {
                    const value = block[key]
                    ops.push(value === null ? foreignRowOp(rowPath(task, key), null) : rowOp(rowPath(task, key), value))
                }
            }
        }
        ops.push(pairOp({ taskModes: oracle.seperateParameters.taskModes as unknown as JsonValue, flag: oracle.seperateParametersEnabled }))
        return { oracle, ops }
    }

    test.each(cases)('inactive slot, %s: the record equals the oracle under JSON.stringify, key order included', (_name, arrange) => {
        arrangeSlot(1, arrange)
        const { oracle, ops } = stepFor(slotBag(1), 'memory', 'slot')
        expect(presetAdapter.check(ids[1], ops)).toBe('ok')
        expect(presetAdapter.write(ids[1], ops)).toBe(true)
        expect(plain(slotBag(1))).toBe(plain(oracle))
    })

    test.each(cases.filter(([name]) => !name.includes('absent and flag')))('active preset, %s: the working container and flag equal the oracle, the slot is untouched', (_name, arrange) => {
        arrangeWorking(arrange)
        const slotZero = plain(slotBag(0))
        const { oracle, ops } = stepFor(dbBag(), 'memory', 'working')
        expect(presetAdapter.write(ids[0], ops)).toBe(true)
        expect(plain({ c: dbBag().seperateParameters, f: dbBag().seperateParametersEnabled })).toBe(plain({ c: oracle.seperateParameters, f: oracle.seperateParametersEnabled }))
        expect(plain(slotBag(0))).toBe(slotZero)
    })

    test('a copied null lands as a stored null in a block created by the first copy op', () => {
        arrangeSlot(1, (record) => { delete containerOf(record).memory })
        const { oracle, ops } = stepFor(slotBag(1), 'memory', 'slot')
        expect(plain(ops)).toContain('"had":"foreign","value":null')
        expect(presetAdapter.write(ids[1], ops)).toBe(true)
        expect(plain(slotBag(1))).toBe(plain(oracle))
        expect(containerOf(slotBag(1)).memory).toHaveProperty('thinking_tokens', null)
    })

    test('presetModeRecord is a plain copy setTaskMode turns into the oracle result, with the source of the live copy', () => {
        const active = presetModeRecord(ids[0])
        const inactive = presetModeRecord(ids[1])
        expect(active?.source).toBe('working')
        expect(inactive?.source).toBe('slot')
        expect(presetModeRecord('no-such-id')).toBeNull()
        for (const [index, found, holder] of [[0, active, dbBag()], [1, inactive, slotBag(1)]] as const) {
            if (found === null) {
                throw new Error('no record')
            }
            const oracle = JSON.parse(plain(holder)) as TaskModeRecord & MainValueFields
            const stored = plain(DBState.db)
            setTaskMode(oracle, 'memory', 'own', { copyIntoEmpty: found.source })
            setTaskMode(found.record, 'memory', 'own', { copyIntoEmpty: found.source })
            expect(plain({ c: found.record.seperateParameters, f: found.record.seperateParametersEnabled }), `preset ${index}`).toBe(plain({ c: oracle.seperateParameters, f: oracle.seperateParametersEnabled }))
            expect(plain(DBState.db), 'the live copy is not touched').toBe(stored)
        }
    })

    test('a slot copies with setPreset fallbacks (top_p 1) and a working null thinking budget stays null in the block', () => {
        delete slotBag(1).top_p
        const found = presetModeRecord(ids[1])
        if (found === null) {
            throw new Error('no record')
        }
        setTaskMode(found.record, 'memory', 'own', { copyIntoEmpty: found.source })
        const block = (found.record.seperateParameters as unknown as Record<string, Record<string, unknown>>).memory
        expect(block.top_p).toBe(1)
        expect(block.thinking_tokens).toBeNull()
    })
})

describe('pair check (S-m15, S-m17)', () => {
    const generic: [string, FieldValue][] = [
        ['had:true with a string list', { had: true, value: ['a'] }],
        ['had:true with a text', { had: true, value: 'text' }],
        ['had:false', { had: false }],
        ['a foreign array', { had: 'foreign', value: [] }],
        ['a foreign null', { had: 'foreign', value: null }],
        ['a foreign string', { had: 'foreign', value: 'x' }],
        ['a foreign object with an extra member', { had: 'foreign', value: { taskModes: {}, extra: 1 } }],
    ]

    test.each(generic)('%s is refused precondition and writes nothing (M-s29)', (_name, value) => {
        const stored = plain(DBState.db)
        expect(presetAdapter.check(ids[1], [rawPairOp(value)])).toBe('precondition')
        expect(presetAdapter.check(ids[0], [rawPairOp(value)])).toBe('precondition')
        expect(presetAdapter.write(ids[1], [rawPairOp(value)])).toBe(false)
        expect(plain(DBState.db)).toBe(stored)
    })

    test.each(generic)('%s is refused precondition for a gone preset too, never gone (M-f3)', (_name, value) => {
        expect(presetAdapter.check('no-such-id', [rawPairOp(value)])).toBe('precondition')
        expect(presetAdapter.check('no-such-id', [rowOp(rowPath('memory', 'temperature'), 1), rawPairOp(value)])).toBe('precondition')
    })

    test('a well-formed pair write is ok, also for a gone preset, whose write is refused by resolution', () => {
        expect(presetAdapter.check('no-such-id', [pairOp({ flag: true })])).toBe('ok')
        expect(presetAdapter.check(ids[1], [pairOp({})])).toBe('ok')
        expect(presetAdapter.write('no-such-id', [pairOp({ flag: true })])).toBe(false)
    })

    test('S-m17 pair-only arm: a string container refuses the step whole and the flag is not touched (M-s30)', () => {
        slotBag(1).seperateParameters = 'text'
        slotBag(1).seperateParametersEnabled = true
        const stored = plain(slotBag(1))
        // Only the flag member differs, so a flag assigned before the container is verified would change the record.
        for (const op of [pairOp({ taskModes: MODES_MEMORY_OWN }), pairOp({}), pairOp({ flag: false })]) {
            expect(presetAdapter.check(ids[1], [op])).toBe('precondition')
            expect(presetAdapter.write(ids[1], [op])).toBe(false)
            expect(plain(slotBag(1))).toBe(stored)
        }
        // The same on the working settings of the active preset.
        dbBag().seperateParameters = ['x']
        dbBag().seperateParametersEnabled = true
        const working = plain({ c: dbBag().seperateParameters, f: dbBag().seperateParametersEnabled })
        expect(presetAdapter.check(ids[0], [pairOp({})])).toBe('precondition')
        expect(presetAdapter.write(ids[0], [pairOp({})])).toBe(false)
        expect(plain({ c: dbBag().seperateParameters, f: dbBag().seperateParametersEnabled })).toBe(working)
    })

    test('S-m17 copy arm: the value rows refuse the same container, whether or not the pair has its own refusal', () => {
        slotBag(1).seperateParameters = 'text'
        slotBag(1).seperateParametersEnabled = false
        const stored = plain(slotBag(1))
        const copy = rowOp(rowPath('memory', 'temperature'), 5)
        expect(presetAdapter.check(ids[1], [copy])).toBe('precondition')
        expect(presetAdapter.write(ids[1], [copy])).toBe(false)
        expect(presetAdapter.check(ids[1], [copy, pairOp({ taskModes: MODES_MEMORY_OWN, flag: true })])).toBe('precondition')
        expect(presetAdapter.write(ids[1], [copy, pairOp({ taskModes: MODES_MEMORY_OWN, flag: true })])).toBe(false)
        expect(plain(slotBag(1))).toBe(stored)
    })
})

describe('pair through the real service (S-m15)', () => {
    let service: OwnerHistoryService

    beforeEach(() => {
        h.marks = 0
        resetStudioScreenForTests()
        service = createOwnerHistoryService({
            store: createMemoryStudioStore({ pageSession: 'p1' }),
            claim: createClaimDouble(),
            clock: createFakeClock(1000),
            pageSession: 'p1',
            getVisitId: () => 'v1',
            getMarkCount: () => h.marks,
            registerLeaveFlush: () => () => {},
            openModuleId: () => 'M1',
        })
    })

    afterEach(() => {
        resetStudioScreenForTests()
    })

    test('field, clear, text, value and null on the pair path are refused precondition, nothing is written or recorded', () => {
        const key = presetOwnerKey(ids[1])
        const stored = plain(DBState.db)
        const results = [
            service.editField(key, PAIR, ['own', 'same'], { coalesceKey: null }),
            service.clearField(key, PAIR),
            service.editText(key, PAIR, 'text'),
            service.editValue(key, PAIR, 1, { coalesce: false }),
            service.setNull(key, PAIR),
        ]
        for (const result of results) {
            expect(result).toEqual({ ok: false, reason: 'precondition' })
        }
        expect(plain(DBState.db)).toBe(stored)
        expect(service.undo(key).ok).toBe(false)
    })
})

describe('value rows: the absent sub-container rule that only subSeed rows have (S-h, S-c, M-f1, M-f2, M-f14)', () => {
    const temperature = (): PresetFieldPath => rowPath('memory', 'temperature')

    test('S-h: an absent inactive container is created as the five empty objects with the value in its block, never taskModes, never db (M-f2)', () => {
        delete slotBag(1).seperateParameters
        const working = plain({ c: dbBag().seperateParameters, f: dbBag().seperateParametersEnabled })
        expect(readPresetField(ids[1], temperature())).toEqual({ had: false })
        expect(presetAdapter.check(ids[1], [rowOp(temperature(), 50)])).toBe('ok')
        expect(presetAdapter.write(ids[1], [rowOp(temperature(), 50)])).toBe(true)
        expect(containerOf(slotBag(1))).toEqual({ ...FIVE(), memory: { temperature: 50 } })
        expect(Object.keys(containerOf(slotBag(1)))).toEqual(['memory', 'emotion', 'translate', 'otherAx', 'overrides'])
        expect(plain({ c: dbBag().seperateParameters, f: dbBag().seperateParametersEnabled })).toBe(working)
        expect(readPresetField(ids[1], temperature())).toEqual({ had: true, value: 50 })
    })

    test('S-h: a null container is replaced by the seed on the first changing write, an absent working container too', () => {
        slotBag(1).seperateParameters = null
        expect(readPresetField(ids[1], temperature())).toEqual({ had: false })
        expect(presetAdapter.write(ids[1], [rowOp(temperature(), 50)])).toBe(true)
        expect(containerOf(slotBag(1))).toEqual({ ...FIVE(), memory: { temperature: 50 } })
        delete dbBag().seperateParameters
        expect(presetAdapter.write(ids[0], [rowOp(rowPath('translate', 'top_k'), 3)])).toBe(true)
        expect(containerOf(dbBag())).toEqual({ ...FIVE(), translate: { top_k: 3 } })
    })

    test('a plain container without the block key is writable: the block is created empty in place, siblings and unknown keys stay (M-f1)', () => {
        arrangeSlot(1, (record) => { delete containerOf(record).overrides; containerOf(record).byModel = { gpt: { temperature: 1 } } })
        const overridesTemperature = rowPath('overrides', 'temperature')
        expect(readPresetField(ids[1], overridesTemperature)).toEqual({ had: false })
        expect(presetAdapter.check(ids[1], [rowOp(overridesTemperature, 20)])).toBe('ok')
        expect(presetAdapter.write(ids[1], [rowOp(overridesTemperature, 20)])).toBe(true)
        expect(containerOf(slotBag(1)).overrides).toEqual({ temperature: 20 })
        expect(containerOf(slotBag(1)).byModel).toEqual({ gpt: { temperature: 1 } })
        expect(Object.keys(containerOf(slotBag(1))).slice(-2)).toEqual(['byModel', 'overrides'])
    })

    test('a deletion never creates the block and a write equal to the reading creates nothing', () => {
        delete containerOf(slotBag(1)).memory
        const stored = plain(slotBag(1))
        expect(presetAdapter.write(ids[1], [unsetRowOp(temperature())])).toBe(true)
        expect(plain(slotBag(1))).toBe(stored)
        delete slotBag(1).seperateParameters
        const noContainer = plain(slotBag(1))
        expect(presetAdapter.write(ids[1], [unsetRowOp(temperature())])).toBe(true)
        expect(plain(slotBag(1))).toBe(noContainer)
        expect(presetAdapter.write(ids[1], [foreignRowOp(temperature(), null)])).toBe(true)
        expect(containerOf(slotBag(1)).memory).toEqual({ temperature: null })
    })

    test('a block that is null, a string or an array refuses every write and reads not set (the exemption is for an absent block only)', () => {
        for (const block of [null, 'text', [1]]) {
            containerOf(slotBag(1)).memory = block
            const stored = plain(slotBag(1))
            expect(readPresetField(ids[1], temperature())).toEqual({ had: false })
            expect(presetAdapter.check(ids[1], [rowOp(temperature(), 5)])).toBe('precondition')
            expect(presetAdapter.write(ids[1], [rowOp(temperature(), 5)])).toBe(false)
            expect(plain(slotBag(1))).toBe(stored)
        }
    })

    test('a container that is a string, an array or a number refuses every write', () => {
        for (const container of ['text', ['x'], 3]) {
            slotBag(1).seperateParameters = container
            expect(presetAdapter.check(ids[1], [rowOp(temperature(), 5)])).toBe('precondition')
            expect(presetAdapter.write(ids[1], [rowOp(temperature(), 5)])).toBe(false)
            expect(slotBag(1).seperateParameters).toEqual(container)
        }
    })

    test('S-c: -1000 reads as a number, off writes -1000, a deleted key reads not set, undo is exact and the block stays {}', () => {
        const row = temperature()
        expect(readPresetField(ids[1], row)).toEqual({ had: false })
        expect(presetAdapter.write(ids[1], [rowOp(row, -1000)])).toBe(true)
        expect(containerOf(slotBag(1)).memory).toEqual({ temperature: -1000 })
        expect(readPresetField(ids[1], row)).toEqual({ had: true, value: -1000 })
        const stored = plain(slotBag(1))
        expect(presetAdapter.write(ids[1], [unsetRowOp(row)])).toBe(true)
        expect(containerOf(slotBag(1)).memory).toEqual({})
        expect(presetAdapter.write(ids[1], [rowOp(row, -1000)])).toBe(true)
        expect(plain(slotBag(1))).toBe(stored)
    })

    test('a stored null, a text in a number row and a number in a select row read foreign and are put back as they were', () => {
        const topP = rowPath('memory', 'top_p')
        const thinkingType = rowPath('memory', 'thinking_type')
        const tokens = rowPath('memory', 'thinking_tokens')
        Object.assign(containerOf(slotBag(1)).memory as Record<string, unknown>, { thinking_tokens: null, top_p: 'x', thinking_type: 5 })
        expect(readPresetField(ids[1], tokens)).toEqual({ had: 'foreign', value: null })
        expect(readPresetField(ids[1], topP)).toEqual({ had: 'foreign', value: 'x' })
        expect(readPresetField(ids[1], thinkingType)).toEqual({ had: 'foreign', value: 5 })
        const stored = plain(slotBag(1))
        expect(presetAdapter.write(ids[1], [rowOp(tokens, 4000), rowOp(topP, 0.5)])).toBe(true)
        expect(presetAdapter.write(ids[1], [foreignRowOp(tokens, null), foreignRowOp(topP, 'x')])).toBe(true)
        expect(plain(slotBag(1))).toBe(stored)
        expect(readPresetField(ids[1], tokens)).toEqual({ had: 'foreign', value: null })
    })

    test('a select row reads and writes text, a foreign value the codec refuses is not assignable', () => {
        const thinkingType = rowPath('memory', 'thinking_type')
        expect(presetAdapter.write(ids[1], [rowOp(thinkingType, 'adaptive')])).toBe(true)
        expect(readPresetField(ids[1], thinkingType)).toEqual({ had: true, value: 'adaptive' })
        const stored = plain(slotBag(1))
        expect(presetAdapter.write(ids[1], [{ op: 'set', path: thinkingType, value: { had: 'foreign', value: 10n as unknown as JsonValue } }])).toBe(false)
        expect(plain(slotBag(1))).toBe(stored)
    })

    test('the five purposes are separate: a write names one block and leaves the others', () => {
        expect(presetAdapter.write(ids[1], [rowOp(rowPath('emotion', 'min_p'), 0.2), rowOp(rowPath('otherAx', 'top_a'), 0.3)])).toBe(true)
        expect(containerOf(slotBag(1))).toEqual({ ...FIVE(), emotion: { min_p: 0.2 }, otherAx: { top_a: 0.3 } })
    })

    test('a key the block holds that no row names is kept by every row write', () => {
        Object.assign(containerOf(slotBag(1)).memory as Record<string, unknown>, { outputImageModal: true, stray: 1 })
        expect(presetAdapter.write(ids[1], [rowOp(temperature(), 9)])).toBe(true)
        expect(containerOf(slotBag(1)).memory).toEqual({ outputImageModal: true, stray: 1, temperature: 9 })
    })
})

describe('S-m14 and E8-G: rows without keepForeign and without subSeed read, check and write exactly as before (guards: pass before and after)', () => {
    test('presetThinkingTokens with a stored null reads not set, a foreign write is refused, an unset writes null as today (M-s21)', () => {
        expect(readPresetField(ids[0], 'presetThinkingTokens')).toEqual({ had: false })
        expect(readPresetField(ids[1], 'presetThinkingTokens')).toEqual({ had: false })
        const stored = plain(DBState.db)
        expect(presetAdapter.write(ids[0], [{ op: 'set', path: 'presetThinkingTokens', value: { had: 'foreign', value: null } }])).toBe(false)
        expect(presetAdapter.write(ids[1], [{ op: 'set', path: 'presetTemperature', value: { had: 'foreign', value: null } }])).toBe(false)
        expect(plain(DBState.db)).toBe(stored)
        dbBag().thinkingTokens = 5
        expect(presetAdapter.write(ids[0], [{ op: 'set', path: 'presetThinkingTokens', value: { had: false } }])).toBe(true)
        expect(dbBag().thinkingTokens).toBeNull()
    })

    test('a nested ooba key whose sub-container is absent stays refused: the exemption belongs to subSeed rows only (M-f14)', () => {
        dbBag().ooba = { top_k: 1, formating: { useName: false } }
        slotBag(1).ooba = { top_k: 1 }
        const stored = plain(DBState.db)
        const useName: WriteOp = { op: 'set', path: 'presetOobaUseName', value: { had: true, value: true } }
        expect(readPresetField(ids[1], 'presetOobaUseName')).toEqual({ had: false })
        expect(presetAdapter.check(ids[1], [useName])).toBe('precondition')
        expect(presetAdapter.write(ids[1], [useName])).toBe(false)
        expect(plain(DBState.db)).toBe(stored)
    })
})
