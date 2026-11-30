// @vitest-environment jsdom
// The closure of the Studio separate-parameter rows over the shared module and the registry (S-b): every purpose x row key has
// exactly one registered value row of the right kind, and the rows a purpose shows (`sepParamsView`) are the classic rows the
// module's predicates allow for the purpose's model and block, only while the task is own and its block is an object. Also the
// view's purity (it writes and clamps nothing, S-d on view) and the Q4 display of a stored number.
// Mutants each test kills: M-s1 (a predicate or a step changed), M-s16 (rows shown while same), M-s17 (overrides rows shown while
// the flag is off), M-s4 (clamp on view), M-f5 (Q4 display inverted for one scaled key), a model resolved from the wrong slot.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { writable } from 'svelte/store'

const h = vi.hoisted(() => ({
    marks: 0,
    models: {
        'm-none': { parameters: [], claudeX: false },
        'm-temp': { parameters: ['temperature'], claudeX: false },
        'm-re': { parameters: ['reasoning_effort'], claudeX: false },
        'm-verb': { parameters: ['verbosity'], claudeX: false },
        'm-claude-x': { parameters: ['temperature'], claudeX: true },
    } as Record<string, { parameters: string[]; claudeX: boolean }>,
}))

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

vi.mock(import('src/ts/model/modellist'), async (importOriginal) => {
    const actual = await importOriginal()
    const types = await vi.importActual<typeof import('src/ts/model/types')>('src/ts/model/types')
    return {
        ...actual,
        getModelInfo: vi.fn((id: string) => {
            const spec = h.models[id] ?? { parameters: ['temperature'], claudeX: false }
            return { parameters: spec.parameters, flags: spec.claudeX ? [types.LLMFlags.claudeXHighEffort] : [] }
        }),
    } as unknown as typeof actual
})

import { DBState } from 'src/ts/stores.svelte'
import { LLMFlags } from 'src/ts/model/types'
import type { LLMParameter } from 'src/ts/process/request/shared'
import { presetFromWorkingSettings, type Database } from 'src/ts/storage/database.svelte'
import { TASK_KEYS, type TaskKey } from 'src/ts/storage/taskParameterModes'
import { BLOCK_PARAMETERS } from 'src/ts/storage/taskParameterModes'
import { SEP_PARAM_ROWS, SEP_PURPOSES, SEP_ROW_KEYS, type SepNumberKey, type SepRowKey } from 'src/ts/setting/separateParamBlocks'
import { PRESET_FIELDS, PRESET_SEP_MODES_PATH } from 'src/ts/studio/edit/presetFields'
import { sepDisplayNumber, sepParamsView, sepValuePath } from 'src/ts/studio/edit/presetSepParams'
import { presetNamed, seedPresetDb } from 'src/ts/studio/edit/tests/presetFixture.test-helpers'
import { factsOf } from 'src/ts/studio/history/fieldAccess'
import { SESSION_OWNER_KINDS } from 'src/ts/studio/history/sessionKinds'
import type { FieldValue } from 'src/ts/studio/history/historyModel'

const dbBag = (): Record<string, unknown> => DBState.db as unknown as Record<string, unknown>
const slotBag = (index: number): Record<string, unknown> => DBState.db.botPresets[index] as unknown as Record<string, unknown>
const plain = (value: unknown): string => JSON.stringify(value)
const FIVE = (): Record<string, unknown> => ({ memory: {}, emotion: {}, translate: {}, otherAx: {}, overrides: {} })
const containerOf = (index: number): Record<string, unknown> => slotBag(index).seperateParameters as Record<string, unknown>

let ids: string[]

beforeEach(() => {
    ids = seedPresetDb([presetNamed('A', 'a'), presetNamed('B', 'b')], 0, 'a')
    dbBag().seperateParameters = FIVE()
    dbBag().seperateParametersEnabled = false
    dbBag().thinkingTokens = null
    dbBag().subModel = 'm-temp'
    DBState.db.botPresets[1] = { ...presetFromWorkingSettings(DBState.db as unknown as Database, 'P1', ''), id: ids[1] }
})

afterEach(() => {
    vi.clearAllMocks()
})

// Slot 1 with the given task own and its block, the way classic's helper leaves them.
function ownTask(task: TaskKey, block: Record<string, unknown> | string[] | null | string, model = ''): void {
    containerOf(1).taskModes = { memory: 'same', emotion: 'same', translate: 'same', otherAx: 'same', [task]: 'own' }
    slotBag(1).seperateParametersEnabled = true
    containerOf(1)[task] = block
    slotBag(1).seperateModels = { memory: '', emotion: '', translate: '', otherAx: '', [task]: model }
}

const rowKeysOf = (task: TaskKey): SepRowKey[] => {
    const view = sepParamsView(ids[1])
    return (view?.tasks.find((entry) => entry.purpose === task)?.rows ?? []).map((row) => row.key)
}

describe('S-b: the module and the registry are in bijection', () => {
    test('every purpose x row key has one registered value row of the right kind, in the right place', () => {
        const seen = new Set<string>()
        for (const purpose of SEP_PURPOSES) {
            for (const row of SEP_PARAM_ROWS) {
                const path = sepValuePath(purpose.purpose, row.key)
                expect(seen.has(path), path).toBe(false)
                seen.add(path)
                const spec = PRESET_FIELDS[path]
                expect(spec.slot, path).toBe('seperateParameters')
                expect(spec.db, path).toBe('seperateParameters')
                expect(spec.subContainer, path).toBe(purpose.purpose)
                expect(spec.key, path).toBe(row.key)
                expect(spec.subSeed, path).toBe('empty')
                expect(spec.value, path).toBe(row.kind === 'select' ? 'text' : 'number')
                expect(factsOf(path), path).toMatchObject({ value: row.kind === 'select' ? 'text' : 'number', holders: [], keepForeign: true, editWhenAbsent: true })
            }
        }
        expect(seen.size).toBe(75)
        // No other table row lives in a purpose's block, and the registry names exactly these rows plus the pair.
        const inBlocks = Object.entries(PRESET_FIELDS).filter(([, spec]) => spec.slot === 'seperateParameters').map(([path]) => path)
        expect([...inBlocks].sort()).toEqual([...seen].sort())
        const registered = SESSION_OWNER_KINDS.preset.setPaths.filter((path) => path.startsWith('presetSepParam')).sort()
        expect(registered).toEqual([PRESET_SEP_MODES_PATH, ...seen].sort())
    })

    test('the number rows are the block parameters, the four selects are the text rows, and the purposes are the four tasks plus overrides', () => {
        expect(SEP_PARAM_ROWS.filter((row) => row.kind !== 'select').map((row) => row.key).sort()).toEqual([...BLOCK_PARAMETERS].sort())
        expect(SEP_PURPOSES.map((entry) => entry.purpose)).toEqual([...TASK_KEYS, 'overrides'])
        expect(SEP_ROW_KEYS).toHaveLength(15)
    })
})

describe('S-b: the rows a purpose shows are the module\'s rows for its model and block', () => {
    const ALWAYS: SepRowKey[] = ['top_k', 'repetition_penalty', 'min_p', 'top_a', 'top_p', 'frequency_penalty', 'presence_penalty', 'thinking_type']

    test('the model decides the temperature, the reasoning effort and the verbosity rows', () => {
        ownTask('memory', {}, 'm-none')
        expect(rowKeysOf('memory')).toEqual(ALWAYS)
        ownTask('memory', {}, 'm-temp')
        expect(rowKeysOf('memory')).toEqual(['temperature', ...ALWAYS])
        ownTask('memory', {}, 'm-re')
        expect(rowKeysOf('memory')).toEqual([...ALWAYS, 'reasoning_effort'])
        ownTask('memory', {}, 'm-verb')
        expect(rowKeysOf('memory')).toEqual([...ALWAYS, 'verbosity'])
    })

    test('the block decides the thinking rows: budget, adaptive, a deepseek type', () => {
        ownTask('translate', { thinking_type: 'budget' }, 'm-none')
        expect(rowKeysOf('translate')).toEqual([...ALWAYS, 'thinking_tokens'])
        ownTask('translate', { thinking_type: 'adaptive' }, 'm-none')
        expect(rowKeysOf('translate')).toEqual([...ALWAYS, 'adaptive_thinking_effort'])
        ownTask('translate', { deepseek_thinking_type: 'off' }, 'm-none')
        expect(rowKeysOf('translate')).toEqual([...ALWAYS, 'deepseek_thinking_type'])
        ownTask('translate', { deepseek_thinking_type: 'enabled' }, 'm-none')
        expect(rowKeysOf('translate')).toEqual([...ALWAYS, 'deepseek_thinking_type', 'deepseek_reasoning_effort'])
    })

    test('the shown rows equal the module filtered by its predicates over every model and block cell', () => {
        const blocks: Record<string, unknown>[] = [{}, { thinking_type: 'budget' }, { thinking_type: 'adaptive', deepseek_thinking_type: 'enabled' }, { deepseek_thinking_type: 'off', temperature: -1000 }]
        for (const model of [...Object.keys(h.models), 'unlisted']) {
            for (const block of blocks) {
                ownTask('otherAx', block, model)
                const spec = h.models[model] ?? { parameters: ['temperature'], claudeX: false }
                const expected = SEP_PARAM_ROWS
                    .filter((row) => row.visible({ parameters: spec.parameters as LLMParameter[], flags: spec.claudeX ? [LLMFlags.claudeXHighEffort] : [] }, block))
                    .map((row) => row.key)
                expect(rowKeysOf('otherAx'), `${model} ${plain(block)}`).toEqual(expected)
            }
        }
    })

    test('a same task shows no rows and keeps its block (M-s16); a block that is not an object shows none either', () => {
        ownTask('memory', { top_k: 3 }, 'm-temp')
        containerOf(1).taskModes = { memory: 'same', emotion: 'same', translate: 'same', otherAx: 'same' }
        slotBag(1).seperateParametersEnabled = false
        const view = sepParamsView(ids[1])
        const memory = view?.tasks.find((entry) => entry.purpose === 'memory')
        expect(memory?.mode).toBe('same')
        expect(memory?.rows).toEqual([])
        expect(memory?.block).toEqual({ top_k: 3 })
        for (const damaged of [null, 'text', ['x']]) {
            ownTask('memory', damaged, 'm-temp')
            const own = sepParamsView(ids[1])?.tasks.find((entry) => entry.purpose === 'memory')
            expect(own?.mode).toBe('own')
            expect(own?.rows).toEqual([])
            expect(own?.block).toBeNull()
        }
    })

    test('the modes are effectiveTaskModes of the plain copy: a flag that disagrees wins', () => {
        containerOf(1).taskModes = { memory: 'own', emotion: 'same', translate: 'same', otherAx: 'same' }
        slotBag(1).seperateParametersEnabled = false
        expect(sepParamsView(ids[1])?.modes).toEqual({ memory: 'same', emotion: 'same', translate: 'same', otherAx: 'same' })
        slotBag(1).seperateParametersEnabled = true
        expect(sepParamsView(ids[1])?.modes).toEqual({ memory: 'own', emotion: 'same', translate: 'same', otherAx: 'same' })
    })

    test('the overrides rows show only while the flag is on (M-s17), judged against the literal model, and an absent map is an empty one', () => {
        expect(sepParamsView(ids[1])?.overrides).toBeNull()
        slotBag(1).seperateParametersEnabled = true
        const shown = sepParamsView(ids[1])?.overrides
        expect(shown?.model).toBe('overrides')
        expect(shown?.block).toEqual({})
        expect(shown?.rows.map((row) => row.key)).toEqual(['temperature', ...ALWAYS])
        delete containerOf(1).overrides
        expect(sepParamsView(ids[1])?.overrides?.block).toEqual({})
        containerOf(1).overrides = 'text'
        expect(sepParamsView(ids[1])?.overrides?.rows).toEqual([])
    })

    test('the model is the slot\'s own, else the preset\'s sub model, else the working sub model', () => {
        const modelOf = () => sepParamsView(ids[1])?.tasks.find((entry) => entry.purpose === 'emotion')?.model
        slotBag(1).seperateModels = { memory: '', emotion: 'm-re', translate: '', otherAx: '' }
        expect(modelOf()).toBe('m-re')
        slotBag(1).seperateModels = { memory: '', emotion: '', translate: '', otherAx: '' }
        slotBag(1).subModel = 'm-verb'
        expect(modelOf()).toBe('m-verb')
        delete slotBag(1).subModel
        expect(modelOf()).toBe('m-temp')
        // The active preset reads the working settings, not its slot.
        dbBag().seperateModels = { memory: '', emotion: 'm-claude-x', translate: '', otherAx: '' }
        expect(sepParamsView(ids[0])?.tasks.find((entry) => entry.purpose === 'emotion')?.model).toBe('m-claude-x')
    })

    test('a gone preset has no view', () => {
        expect(sepParamsView('no-such-id')).toBeNull()
    })
})

describe('S-d on view: viewing writes nothing and clamps nothing (M-s4)', () => {
    test('a stored 3 on a model without the xhigh parameter and an xhigh effort stay as stored', () => {
        ownTask('memory', { reasoning_effort: 3, thinking_type: 'adaptive', adaptive_thinking_effort: 'xhigh' }, 'm-re')
        const stored = plain(DBState.db)
        const memory = sepParamsView(ids[1])?.tasks.find((entry) => entry.purpose === 'memory')
        expect(memory?.block).toEqual({ reasoning_effort: 3, thinking_type: 'adaptive', adaptive_thinking_effort: 'xhigh' })
        expect(plain(DBState.db)).toBe(stored)
    })
})

describe('Q4: how a stored number reads on its control (M-f5)', () => {
    const SLIDERS = SEP_PARAM_ROWS.filter((row) => row.kind === 'slider').map((row) => row.key as SepNumberKey)
    const SCALED: SepNumberKey[] = ['temperature', 'frequency_penalty', 'presence_penalty']
    const foreignNull: FieldValue = { had: 'foreign', value: null }

    test('a stored null is on at 0 for exactly the three scaled sliders and off for every other slider', () => {
        for (const key of SLIDERS) {
            expect(sepDisplayNumber(key, foreignNull), key).toEqual(SCALED.includes(key) ? { kind: 'on', value: 0 } : { kind: 'off' })
        }
    })

    test('absent and -1000 are off on a slider, a number is on, another foreign value is foreign', () => {
        for (const key of SLIDERS) {
            expect(sepDisplayNumber(key, { had: false }), key).toEqual({ kind: 'off' })
            expect(sepDisplayNumber(key, { had: true, value: -1000 }), key).toEqual({ kind: 'off' })
            expect(sepDisplayNumber(key, { had: true, value: 0.7 }), key).toEqual({ kind: 'on', value: 0.7 })
            expect(sepDisplayNumber(key, { had: 'foreign', value: 'x' }), key).toEqual({ kind: 'foreign' })
            expect(sepDisplayNumber(key, { had: 'foreign', value: { a: 1 } }), key).toEqual({ kind: 'foreign' })
        }
    })

    test('a segmented control selects nothing when absent, shows a number as it is (-1 too) and treats null as foreign', () => {
        for (const key of ['reasoning_effort', 'verbosity'] as SepNumberKey[]) {
            expect(sepDisplayNumber(key, { had: false }), key).toEqual({ kind: 'none' })
            expect(sepDisplayNumber(key, { had: true, value: -1 }), key).toEqual({ kind: 'on', value: -1 })
            expect(sepDisplayNumber(key, { had: true, value: -1000 }), key).toEqual({ kind: 'on', value: -1000 })
            expect(sepDisplayNumber(key, foreignNull), key).toEqual({ kind: 'foreign' })
        }
    })
})
