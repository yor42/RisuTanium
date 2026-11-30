import { describe, expect, test, vi } from 'vitest'
import { writable } from 'svelte/store'

// The module reads the provider ids from the model list; the real enums come from where they are defined so the model list
// is not loaded. The database module is read for its exported defaults only, over plain stand-ins for the page stores.
vi.mock('../model/modellist', async () => {
    const types = await vi.importActual<typeof import('../model/types')>('../model/types')
    return { LLMFormat: types.LLMFormat, LLMProvider: types.LLMProvider }
})
vi.mock('../stores.svelte', () => ({
    DBState: { db: {} },
    selectedCharID: writable(-1),
    selIdState: { selId: -1 },
    clearCharEmotionCache: vi.fn(),
}))
vi.mock('../globalApi.svelte', () => ({
    downloadFile: vi.fn(),
    saveAsset: vi.fn(),
    readImage: vi.fn(),
}))

import { LLMFormat, LLMProvider } from '../model/types'
import { defaultAIN, PRESET_NESTED_FILLS } from '../storage/database.svelte'
import { prebuiltNAIpresets } from '../process/templates/templates'
import {
    AIN_ROWS,
    NAI_FLAG_ROWS,
    NAI_ROWS,
    showsAinParams,
    showsNaiFlags,
    showsNaiParams,
    type NaiSliderRow,
} from './novelBlocks'

const NAI_SLIDERS: readonly NaiSliderRow[] = NAI_ROWS.filter((row): row is Extract<(typeof NAI_ROWS)[number], { kind: 'slider' }> => row.kind === 'slider')

// Compatibility guards: each case is what the classic page's own conditions and rows said before they moved here.
describe('the rows', () => {
    test('15 NovelAI rows in the classic order: two text rows, then 13 sliders', () => {
        expect(NAI_ROWS).toHaveLength(15)
        expect(NAI_ROWS.map((row) => row.key)).toEqual([
            'starter', 'seperator',
            'topP', 'topK', 'topA', 'tailFreeSampling', 'typicalp', 'repetitionPenalty', 'repetitionPenaltyRange', 'repetitionPenaltySlope',
            'frequencyPenalty', 'presencePenalty', 'mirostat_lr', 'mirostat_tau', 'cfg_scale',
        ])
        expect(NAI_ROWS.slice(0, 2).every((row) => row.kind === 'text')).toBe(true)
        expect(NAI_SLIDERS).toHaveLength(13)
    })

    test('7 NovelList rows in the classic order, every one with two decimals', () => {
        expect(AIN_ROWS.map((row) => row.key)).toEqual(['top_p', 'rep_pen', 'rep_pen_range', 'rep_pen_slope', 'top_k', 'top_a', 'typical_p'])
        expect(AIN_ROWS.every((row) => row.fixed === 2)).toBe(true)
    })

    test('2 flag rows in the classic order', () => {
        expect(NAI_FLAG_ROWS.map((row) => row.key)).toEqual(['NAIadventure', 'NAIappendName'])
        expect(NAI_FLAG_ROWS.map((row) => row.labelKey)).toEqual(['textAdventureNAI', 'appendNameNAI'])
    })

    test('row ids and keys are unique across both blocks', () => {
        const ids = [...NAI_ROWS.map((row) => row.id), ...AIN_ROWS.map((row) => row.id)]
        expect(new Set(ids).size).toBe(ids.length)
        expect(new Set(NAI_ROWS.map((row) => row.key)).size).toBe(NAI_ROWS.length)
        expect(new Set(AIN_ROWS.map((row) => row.key)).size).toBe(AIN_ROWS.length)
    })

    test('every slider carries exactly one of a working default and a read default', () => {
        for (const row of NAI_SLIDERS) {
            expect([row.workingDefault !== undefined, row.readDefault !== undefined].filter(Boolean), row.key).toHaveLength(1)
        }
    })

    test('every default lies inside its slider range', () => {
        for (const row of NAI_SLIDERS) {
            const value = row.workingDefault ?? row.readDefault ?? NaN
            expect(value, row.key).toBeGreaterThanOrEqual(row.min)
            expect(value, row.key).toBeLessThanOrEqual(row.max)
        }
        for (const row of AIN_ROWS) {
            expect(row.workingDefault, row.key).toBeGreaterThanOrEqual(row.min)
            expect(row.workingDefault, row.key).toBeLessThanOrEqual(row.max)
        }
    })

    test('the working defaults are what the stored defaults hold', () => {
        for (const row of NAI_SLIDERS) {
            if (row.workingDefault !== undefined) {
                expect(row.workingDefault, row.key).toBe(prebuiltNAIpresets[row.key])
            }
        }
        for (const row of AIN_ROWS) {
            expect(row.workingDefault, row.key).toBe(defaultAIN[row.key])
        }
    })

    test('the read defaults are exactly the leaves the preset boundary fills, with the fill values', () => {
        const read = NAI_SLIDERS.filter((row) => row.readDefault !== undefined)
        expect(Object.fromEntries(read.map((row) => [row.key, row.readDefault]))).toEqual(PRESET_NESTED_FILLS.NAISettings)
        expect(read.map((row) => row.key).sort()).toEqual(Object.keys(PRESET_NESTED_FILLS.NAISettings ?? {}).sort())
    })

    test('the text rows read the empty text and take the page placeholders', () => {
        expect(NAI_ROWS.filter((row) => row.kind === 'text').map((row) => [row.key, row.placeholder, row.readDefault])).toEqual([
            ['starter', '⁂', ''],
            ['seperator', '\\n', ''],
        ])
    })
})

describe('the placement predicates', () => {
    test('the NovelAI block shows for the NovelAI format of the main model only', () => {
        expect(showsNaiParams('novelai', LLMFormat.NovelAI)).toBe(true)
        expect(showsNaiParams('novelai', LLMFormat.NovelList)).toBe(false)
        expect(showsNaiParams('gpt4o', LLMFormat.OpenAICompatible)).toBe(false)
    })

    test('the NovelList block shows for the NovelList format of the main model only', () => {
        expect(showsAinParams('novellist', LLMFormat.NovelList)).toBe(true)
        expect(showsAinParams('novellist', LLMFormat.NovelAI)).toBe(false)
        expect(showsAinParams('gpt4o', LLMFormat.OpenAICompatible)).toBe(false)
    })

    test('the Ooba parameter models take the parameter block first, whatever the format', () => {
        for (const aiModel of ['textgen_webui', 'mancer', 'local_x', 'hf:::x']) {
            expect(showsNaiParams(aiModel, LLMFormat.NovelAI), aiModel).toBe(false)
            expect(showsAinParams(aiModel, LLMFormat.NovelList), aiModel).toBe(false)
        }
    })

    test('the flags follow the main or the sub provider', () => {
        expect(showsNaiFlags(true, false)).toBe(true)
        expect(showsNaiFlags(false, true)).toBe(true)
        expect(showsNaiFlags(true, true)).toBe(true)
        expect(showsNaiFlags(false, false)).toBe(false)
    })
})
