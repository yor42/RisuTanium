// @vitest-environment jsdom
// The Studio import and export of a task's block file (`importBuild`, `exportText`) through the real history service, the real
// preset adapter and the real file validator over a real `$state` database (MC-6012): one step of per-key sets in classic row
// order, a file `null` stored as a foreign `null`, clamps for the purpose's model that never touch `null`, the stored keys
// without a row and `outputImageModal` left alone, the mode and the flag never named, and a refusal of the whole file that writes
// and records nothing. Fixtures come from the real producers: `setTaskMode` on `presetFromWorkingSettings` output for the
// `thinking_tokens: null` block, `exportText` for the file.
// Mutants each test kills: M-s5 (an unknown key accepted), M-s6 (overrides rewritten whole), M-s15 (import sets mode or flag),
// M-s14 (taskModes accepted), M-f12/M-f13 (null clamped), M-f15 (null or Infinity accepted by the validator), M-f16 (the block
// replaced whole instead of per-key ops), the import target resolved before the write (S-f).
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { writable } from 'svelte/store'

const h = vi.hoisted(() => ({
    marks: 0,
    models: {
        'm-re-mm': { parameters: ['reasoning_effort_min_medium'], claudeX: false },
        'm-re-xhigh': { parameters: ['reasoning_effort_xhigh'], claudeX: false },
        'm-re-max': { parameters: ['reasoning_effort_xhigh', 'reasoning_effort_max'], claudeX: false },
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
import { languageEnglish } from 'src/lang/en'
import { presetFromWorkingSettings, type Database } from 'src/ts/storage/database.svelte'
import { setTaskMode, type MainValueFields, type TaskModeRecord } from 'src/ts/storage/taskParameterModes'
import { SEP_ROW_KEYS, parseSepParamsFile, type SepRowKey, type SepTaskPurpose } from 'src/ts/setting/separateParamBlocks'
import { PRESET_SEP_MODES_PATH } from 'src/ts/studio/edit/presetFields'
import { presetOwnerKey, readPresetField } from 'src/ts/studio/edit/presetTarget'
import { exportText, importBuild, sepValuePath } from 'src/ts/studio/edit/presetSepParams'
import { presetNamed, seedPresetDb } from 'src/ts/studio/edit/tests/presetFixture.test-helpers'
import { fieldLabelText } from 'src/ts/studio/history/fieldAccess'
import { resetStudioScreenForTests } from 'src/ts/studio/studioScreen.svelte'
import { createOwnerHistoryService, type OwnerHistoryService, type StudioResult } from 'src/ts/studio/history/ownerHistory.svelte'
import { createFakeClock } from 'src/ts/studio/history/tests/historyTestKit.test-helpers'
import { createClaimDouble, createMemoryStudioStore } from 'src/ts/studio/history/tests/studioStoreDoubles'
import type { OwnerKey } from 'src/ts/studio/history/ownerPhase'

const dbBag = (): Record<string, unknown> => DBState.db as unknown as Record<string, unknown>
const slotBag = (index: number): Record<string, unknown> => DBState.db.botPresets[index] as unknown as Record<string, unknown>
const plain = (value: unknown): string => JSON.stringify(value)
const FIVE = (): Record<string, unknown> => ({ memory: {}, emotion: {}, translate: {}, otherAx: {}, overrides: {} })
const containerOf = (index: number): Record<string, unknown> => slotBag(index).seperateParameters as Record<string, unknown>
const blockOf = (index: number, purpose: string): Record<string, unknown> => containerOf(index)[purpose] as Record<string, unknown>

let service: OwnerHistoryService
let ids: string[]
let keys: OwnerKey[]

function seed(): void {
    ids = seedPresetDb([presetNamed('A', 'a'), presetNamed('B', 'b'), presetNamed('C', 'c')], 0, 'a')
    keys = ids.map((id) => presetOwnerKey(id))
    dbBag().seperateParameters = FIVE()
    dbBag().seperateParametersEnabled = false
    dbBag().thinkingTokens = null
    dbBag().subModel = 'sub'
    for (const index of [1, 2]) {
        DBState.db.botPresets[index] = { ...presetFromWorkingSettings(DBState.db as unknown as Database, `P${index}`, ''), id: ids[index] }
    }
}

beforeEach(() => {
    h.marks = 0
    resetStudioScreenForTests()
    seed()
    service = createOwnerHistoryService({
        store: createMemoryStudioStore({ pageSession: 'p1' }),
        claim: createClaimDouble(),
        clock: createFakeClock(1000),
        pageSession: 'p1',
        getVisitId: () => 'v1',
        getMarkCount: () => h.marks,
        registerLeaveFlush: () => () => {},
        openModuleId: () => null,
    })
})

afterEach(() => {
    resetStudioScreenForTests()
})

// The slot's own mode setting as classic's helper stores it (no copy), then the block the test wants stored.
function makeOwn(index: number, purpose: SepTaskPurpose, block: Record<string, unknown>): void {
    setTaskMode(slotBag(index) as unknown as TaskModeRecord & MainValueFields, purpose, 'own')
    containerOf(index)[purpose] = block
}

// The flow of the form's import: the file is validated whole first, then one session entry writes it.
function importText(index: number, purpose: SepTaskPurpose, text: string): StudioResult | 'invalid' {
    const parsed = parseSepParamsFile(text)
    if (!parsed.ok) {
        return 'invalid'
    }
    return service.sessionEdit(keys[index], importBuild(purpose, parsed.parsed))
}

const reading = (index: number, purpose: SepTaskPurpose, key: SepRowKey) => readPresetField(ids[index], sepValuePath(purpose, key))
const doneOps = (index: number) => service.view(keys[index]).done.flatMap((entry) => entry.ops.map((op) => (op.op === 'set' ? op.path : op.op)))

describe('S-e: the import is one step of per-key ops in classic row order', () => {
    test('the file\'s keys are set, a stored row key the file lacks is deleted, and the other stored keys stay', () => {
        makeOwn(1, 'memory', { temperature: 50, top_k: 5, outputImageModal: false, custom: { keep: 1 } })
        const result = importText(1, 'memory', JSON.stringify({ verbosity: 2, top_k: 7, thinking_type: 'off', outputImageModal: true }))
        expect(result).toEqual({ ok: true })
        const block = blockOf(1, 'memory')
        expect(block).toEqual({ top_k: 7, outputImageModal: false, custom: { keep: 1 }, thinking_type: 'off', verbosity: 2 })
        // One step; ops in classic row order whatever the file's key order (E-r2-4); the label is the first op's path.
        const done = service.view(keys[1]).done
        expect(done).toHaveLength(1)
        expect(doneOps(1)).toEqual([sepValuePath('memory', 'temperature'), sepValuePath('memory', 'top_k'), sepValuePath('memory', 'thinking_type'), sepValuePath('memory', 'verbosity')])
        expect(done[0].label).toEqual({ kind: 'field', field: sepValuePath('memory', 'temperature') })
    })

    test('one undo puts the block back exactly and a redo lands it again', () => {
        makeOwn(1, 'memory', { temperature: 50, top_k: 5, custom: 1 })
        const stored = plain(slotBag(1))
        expect(importText(1, 'memory', JSON.stringify({ top_k: 9, min_p: 0.5 }))).toEqual({ ok: true })
        const landed = plain(slotBag(1))
        expect(service.undo(keys[1])).toEqual({ ok: true })
        expect(JSON.parse(plain(slotBag(1)))).toEqual(JSON.parse(stored))
        expect(service.redo(keys[1])).toEqual({ ok: true })
        expect(JSON.parse(plain(slotBag(1)))).toEqual(JSON.parse(landed))
    })

    test('the label is composed in the history list: the row and its purpose (S-e9)', () => {
        makeOwn(1, 'translate', {})
        expect(importText(1, 'translate', JSON.stringify({ temperature: 3 }))).toEqual({ ok: true })
        const label = service.view(keys[1]).done[0].label
        expect(label).toEqual({ kind: 'field', field: sepValuePath('translate', 'temperature') })
        expect(label.kind === 'field' ? fieldLabelText(label.field, languageEnglish) : '').toBe(`${languageEnglish.temperature} (${languageEnglish.translator})`)
    })

    test('an import whose values equal the block records nothing (S-e8)', () => {
        makeOwn(1, 'memory', { temperature: 50, top_k: 5, thinking_tokens: null })
        const stored = plain(DBState.db)
        expect(importText(1, 'memory', JSON.stringify({ temperature: 50, top_k: 5, thinking_tokens: null, outputImageModal: true }))).toEqual({ ok: true, unchanged: true })
        expect(plain(DBState.db)).toBe(stored)
        expect(service.view(keys[1]).done).toHaveLength(0)
    })
})

describe('S-e7 and M-f16: only the fifteen row keys are touched', () => {
    test('-1000 is accepted; outputImageModal in the file is accepted and never written; a stored unknown key stays', () => {
        makeOwn(1, 'memory', { temperature: 50, outputImageModal: false, legacy_key: [1, 2], top_p: 0.4 })
        expect(importText(1, 'memory', JSON.stringify({ temperature: -1000, outputImageModal: true }))).toEqual({ ok: true })
        const block = blockOf(1, 'memory')
        expect(block.temperature).toBe(-1000)
        expect(block.outputImageModal).toBe(false)
        expect(block.legacy_key).toEqual([1, 2])
        // top_p is a row key the file lacks, so it is deleted.
        expect(Object.hasOwn(block, 'top_p')).toBe(false)
        expect(doneOps(1)).toEqual([sepValuePath('memory', 'temperature'), sepValuePath('memory', 'top_p')])
    })

    test('the other purposes, taskModes and the flag are byte-identical after an import (S-m7, S-m8, M-s6, M-s14, M-s15)', () => {
        makeOwn(1, 'memory', { temperature: 50 })
        containerOf(1).overrides = { 'gpt-x': { temperature: 1 }, other: { top_k: 2 } }
        containerOf(1).emotion = { top_k: 4 }
        const pairBefore = readPresetField(ids[1], PRESET_SEP_MODES_PATH)
        const outside = plain({ overrides: containerOf(1).overrides, emotion: containerOf(1).emotion, taskModes: containerOf(1).taskModes, flag: slotBag(1).seperateParametersEnabled })
        expect(importText(1, 'memory', JSON.stringify({ top_k: 1 }))).toEqual({ ok: true })
        expect(plain({ overrides: containerOf(1).overrides, emotion: containerOf(1).emotion, taskModes: containerOf(1).taskModes, flag: slotBag(1).seperateParametersEnabled })).toBe(outside)
        expect(readPresetField(ids[1], PRESET_SEP_MODES_PATH)).toEqual(pairBefore)
        // The step never names the pair, so it is never a mode step.
        expect(doneOps(1)).not.toContain(PRESET_SEP_MODES_PATH)
    })
})

describe('MC-6012: a null is stored as a foreign null and never clamped', () => {
    test('S-e3: the block classic\'s writer makes (thinkingTokens null) exports, imports into another own task and undoes exactly', () => {
        setTaskMode(slotBag(1) as unknown as TaskModeRecord & MainValueFields, 'memory', 'own', { copyIntoEmpty: 'slot' })
        expect(blockOf(1, 'memory').thinking_tokens).toBeNull()
        const text = exportText(ids[1], 'memory')
        expect(text).not.toBeNull()
        makeOwn(1, 'translate', {})
        const stored = plain(slotBag(1))
        expect(importText(1, 'translate', text ?? '')).toEqual({ ok: true })
        expect(reading(1, 'translate', 'thinking_tokens')).toEqual({ had: 'foreign', value: null })
        expect(blockOf(1, 'translate').thinking_tokens).toBeNull()
        // Every row key of the file arrived with the file's value.
        const source = JSON.parse(text ?? '{}') as Record<string, unknown>
        for (const key of Object.keys(source)) {
            expect(blockOf(1, 'translate')[key], key).toEqual(source[key])
        }
        expect(service.undo(keys[1])).toEqual({ ok: true })
        expect(plain(slotBag(1))).toBe(stored)
    })

    test('a null into a purpose whose model has reasoning_effort_min_medium stays null while 0 becomes 1 (S-d3; M-f12, M-f13)', () => {
        slotBag(1).seperateModels = { memory: 'm-re-mm', emotion: '', translate: '', otherAx: '' }
        makeOwn(1, 'memory', {})
        expect(importText(1, 'memory', JSON.stringify({ reasoning_effort: null }))).toEqual({ ok: true })
        expect(blockOf(1, 'memory').reasoning_effort).toBeNull()
        expect(reading(1, 'memory', 'reasoning_effort')).toEqual({ had: 'foreign', value: null })
        expect(importText(1, 'memory', JSON.stringify({ reasoning_effort: 0 }))).toEqual({ ok: true })
        expect(blockOf(1, 'memory').reasoning_effort).toBe(1)
    })

    test('the effort clamps use the purpose\'s model: 3 is 2 without the xhigh parameter, xhigh is high without the flag', () => {
        slotBag(1).seperateModels = { memory: 'm-re-xhigh', emotion: '', translate: 'm-claude-x', otherAx: '' }
        makeOwn(1, 'memory', {})
        makeOwn(1, 'translate', {})
        makeOwn(1, 'otherAx', {})
        const file = JSON.stringify({ reasoning_effort: 3, adaptive_thinking_effort: 'xhigh' })
        expect(importText(1, 'memory', file)).toEqual({ ok: true })
        expect(blockOf(1, 'memory')).toEqual({ adaptive_thinking_effort: 'high', reasoning_effort: 3 })
        expect(importText(1, 'translate', file)).toEqual({ ok: true })
        expect(blockOf(1, 'translate')).toEqual({ adaptive_thinking_effort: 'xhigh', reasoning_effort: 2 })
        // -1000 and other numbers are never clamped.
        expect(importText(1, 'otherAx', JSON.stringify({ reasoning_effort: -1000, temperature: -1000 }))).toEqual({ ok: true })
        expect(blockOf(1, 'otherAx')).toEqual({ temperature: -1000, reasoning_effort: -1000 })
    })

    test('an upstream Max (4) round-trips on a max model and is clamped, never turned into medium, on others', () => {
        slotBag(1).seperateModels = { memory: 'm-re-max', emotion: '', translate: 'm-re-xhigh', otherAx: 'm-re-mm' }
        makeOwn(1, 'memory', {})
        makeOwn(1, 'translate', {})
        makeOwn(1, 'otherAx', {})
        const file = JSON.stringify({ reasoning_effort: 4 })
        expect(importText(1, 'memory', file)).toEqual({ ok: true })
        expect(blockOf(1, 'memory').reasoning_effort).toBe(4)
        // The fork's own export of that block is a file upstream reads as 4 again.
        const out = exportText(ids[1], 'memory')
        expect(JSON.parse(out ?? '{}').reasoning_effort).toBe(4)
        expect(importText(1, 'translate', file)).toEqual({ ok: true })
        expect(blockOf(1, 'translate').reasoning_effort).toBe(3)
        expect(importText(1, 'otherAx', file)).toEqual({ ok: true })
        expect(blockOf(1, 'otherAx').reasoning_effort).toBe(2)
    })

    test('an absent key and a file null: the null is written as a foreign null; null over null drops the op', () => {
        makeOwn(1, 'memory', { top_p: null })
        expect(importText(1, 'memory', JSON.stringify({ top_p: null, temperature: null }))).toEqual({ ok: true })
        expect(doneOps(1)).toEqual([sepValuePath('memory', 'temperature')])
        expect(blockOf(1, 'memory')).toEqual({ temperature: null, top_p: null })
    })
})

describe('refusals of the whole file write and record nothing (S-e4..S-e6, M-s5, M-f15)', () => {
    const BAD: [string, string][] = [
        ['null on thinking_type', '{"thinking_type":null}'],
        ['null on adaptive_thinking_effort', '{"adaptive_thinking_effort":null}'],
        ['null on deepseek_thinking_type', '{"deepseek_thinking_type":null}'],
        ['null on deepseek_reasoning_effort', '{"deepseek_reasoning_effort":null}'],
        ['null on outputImageModal', '{"outputImageModal":null}'],
        ['outputImageModal of another type', '{"outputImageModal":"yes"}'],
        ['taskModes in the file', '{"taskModes":{"memory":"own"}}'],
        ['an unknown key beside valid ones', '{"temperature":1,"foo":1}'],
        ['a model id key', '{"gpt-4o":{"temperature":1}}'],
        ['a string number', '{"top_k":"5"}'],
        ['a number select', '{"thinking_type":5}'],
        ['an infinite number', '{"temperature":1e999}'],
        ['a root array', '[1,2]'],
        ['a root string', '"x"'],
        ['a root null', 'null'],
        ['not JSON', '{temperature'],
    ]

    test.each(BAD)('%s', (_name, text) => {
        makeOwn(1, 'memory', { temperature: 50 })
        const stored = plain(DBState.db)
        expect(importText(1, 'memory', text)).toBe('invalid')
        expect(plain(DBState.db)).toBe(stored)
        expect(service.view(keys[1]).done).toHaveLength(0)
    })
})

describe('the target is judged at write time (S-f, S-m8 logic)', () => {
    test('a task that is not own, a block that is not an object and a container that is damaged refuse precondition', () => {
        const stored = plain(DBState.db)
        expect(importText(1, 'emotion', '{"temperature":1}')).toEqual({ ok: false, reason: 'precondition' })
        makeOwn(1, 'memory', {})
        containerOf(1).memory = null
        expect(importText(1, 'memory', '{"temperature":1}')).toEqual({ ok: false, reason: 'precondition' })
        containerOf(1).memory = 'text'
        expect(importText(1, 'memory', '{"temperature":1}')).toEqual({ ok: false, reason: 'precondition' })
        slotBag(1).seperateParameters = 'broken'
        expect(importText(1, 'memory', '{"temperature":1}')).toEqual({ ok: false, reason: 'precondition' })
        expect(service.view(keys[1]).done).toHaveLength(0)
        expect(stored).not.toBe('')
    })

    test('a builder made while the task was own refuses when the task went back to same before the write', () => {
        makeOwn(1, 'memory', { temperature: 50 })
        const parsed = parseSepParamsFile('{"temperature":1}')
        if (!parsed.ok) {
            throw new Error('fixture file refused')
        }
        const builder = importBuild('memory', parsed.parsed)
        setTaskMode(slotBag(1) as unknown as TaskModeRecord & MainValueFields, 'memory', 'same')
        const stored = plain(DBState.db)
        expect(service.sessionEdit(keys[1], builder)).toEqual({ ok: false, reason: 'precondition' })
        expect(plain(DBState.db)).toBe(stored)
    })

    test('a preset deleted after the file was read writes nothing and records nothing', () => {
        makeOwn(1, 'memory', { temperature: 50 })
        const parsed = parseSepParamsFile('{"temperature":1}')
        if (!parsed.ok) {
            throw new Error('fixture file refused')
        }
        const builder = importBuild('memory', parsed.parsed)
        DBState.db.botPresets.splice(1, 1)
        const stored = plain(DBState.db)
        const result = service.sessionEdit(keys[1], builder)
        expect(result.ok).toBe(false)
        expect(plain(DBState.db)).toBe(stored)
    })

    test('the values are read from the block at write time, not from an earlier copy', () => {
        makeOwn(1, 'memory', { temperature: 50 })
        const parsed = parseSepParamsFile('{"temperature":50,"top_k":3}')
        if (!parsed.ok) {
            throw new Error('fixture file refused')
        }
        const builder = importBuild('memory', parsed.parsed)
        // The block changed meanwhile: top_k is now already 3, so only the temperature op is left... and it equals too.
        blockOf(1, 'memory').top_k = 3
        expect(service.sessionEdit(keys[1], builder)).toEqual({ ok: true, unchanged: true })
    })
})

describe('export (S-m7, S-f)', () => {
    test('the file is the purpose\'s block only, as classic writes it, and never carries taskModes', () => {
        makeOwn(1, 'memory', { temperature: 50, top_k: 5, outputImageModal: true })
        containerOf(1).taskModes = { memory: 'own', emotion: 'same', translate: 'same', otherAx: 'same' }
        const text = exportText(ids[1], 'memory')
        expect(text).toBe(JSON.stringify({ temperature: 50, top_k: 5, outputImageModal: true }, null, 2))
        expect(text).not.toContain('taskModes')
    })

    test('no file while the task is same, the block is not an object or the preset is gone', () => {
        expect(exportText(ids[1], 'memory')).toBeNull()
        makeOwn(1, 'memory', {})
        containerOf(1).memory = 'text'
        expect(exportText(ids[1], 'memory')).toBeNull()
        expect(exportText('no-such-id', 'memory')).toBeNull()
    })

    test('the key list of the module is exactly what a row key file can hold', () => {
        const everyKey = Object.fromEntries(SEP_ROW_KEYS.map((key) => [key, key.includes('type') || key.includes('effort') && key !== 'reasoning_effort' ? 'low' : 1]))
        expect(parseSepParamsFile(JSON.stringify(everyKey)).ok).toBe(true)
    })
})
