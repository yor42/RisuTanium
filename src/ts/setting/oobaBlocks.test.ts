import { describe, expect, test, vi } from 'vitest'

// The placement module reads `LLMFormat` from the model list only when the format list is asked for; the real enum
// comes from where it is defined so the model list (and the page store it pulls in) is not loaded.
vi.mock('../model/modellist', async () => ({
    LLMFormat: (await vi.importActual<typeof import('../model/types')>('../model/types')).LLMFormat,
}))

import {
    OOBA_ARG_MODE_ROW,
    OOBA_ARG_ROWS,
    OOBA_LEAF_ROWS,
    OOBA_PARAM_ROWS,
    isOobaArgModeRow,
    isOptionalOff,
    oobaArgLabel,
    oobaArgRowsFor,
    oobaArgsInstructionMode,
    optionalOnValue,
    showsLocalStopStrings,
    showsOobaArgs,
    showsOobaParams,
    type OobaArgMode,
} from './oobaBlocks'

const PROSE = { userPrefix: 'user prefix', botPrefix: 'bot prefix', systemPrefix: 'system prefix', systemMessage: 'system message', startMessage: 'start message' }

// Compatibility guards: each case is what the classic page's own conditions said before they moved here.
describe('the parameter rows', () => {
    test('12 stored leaves in the classic order, with the two markers between the checks and the nested check', () => {
        expect(OOBA_LEAF_ROWS).toHaveLength(12)
        expect(OOBA_PARAM_ROWS).toHaveLength(14)
        expect(OOBA_PARAM_ROWS.map((row) => row.kind === 'marker' ? row.marker : row.key)).toEqual([
            'repetition_penalty', 'length_penalty', 'top_k', 'top_p', 'typical_p', 'top_a', 'no_repeat_ngram_size',
            'do_sample', 'add_bos_token', 'ban_eos_token', 'skip_special_tokens',
            'localStopStrings', 'chatFormat', 'useName',
        ])
    })

    test('slider ids and keys are unique', () => {
        const sliders = OOBA_LEAF_ROWS.filter((row) => row.kind === 'slider')
        expect(sliders).toHaveLength(7)
        expect(new Set(sliders.map((row) => row.id)).size).toBe(7)
        expect(new Set(OOBA_LEAF_ROWS.map((row) => row.key)).size).toBe(12)
    })

    test('every working default lies inside its slider range', () => {
        for (const row of OOBA_LEAF_ROWS) {
            if (row.kind === 'slider') {
                expect(row.workingDefault, row.key).toBeGreaterThanOrEqual(row.min)
                expect(row.workingDefault, row.key).toBeLessThanOrEqual(row.max)
            }
        }
    })

    test('the parameter block belongs to the Ooba parameter models only', () => {
        expect(['textgen_webui', 'mancer', 'local_x', 'hf:::x'].map(showsOobaParams)).toEqual([true, true, true, true])
        expect(['ooba', 'reverse_proxy', 'gpt4o', 'hf::x'].map(showsOobaParams)).toEqual([false, false, false, false])
    })

    test('custom stop strings show for the parameter models and for ooba', () => {
        expect(['textgen_webui', 'mancer', 'local_x', 'hf:::x', 'ooba'].map(showsLocalStopStrings)).toEqual([true, true, true, true, true])
        expect(['reverse_proxy', 'gpt4o', 'kobold', 'ooba2'].map(showsLocalStopStrings)).toEqual([false, false, false, false])
    })
})

describe('the argument rows', () => {
    test('41 rows, one per key, 9 of them in a mode and 32 common', () => {
        expect(OOBA_ARG_ROWS).toHaveLength(41)
        expect(new Set(OOBA_ARG_ROWS.map((row) => row.key)).size).toBe(41)
        expect(OOBA_ARG_ROWS.filter((row) => isOobaArgModeRow(row))).toHaveLength(9)
        expect(OOBA_ARG_ROWS.filter((row) => !isOobaArgModeRow(row))).toHaveLength(32)
    })

    test('the mode row offers the three classic options', () => {
        expect(OOBA_ARG_MODE_ROW.options.map((option) => [option.value, option.label])).toEqual([
            ['instruct', 'Instruct'], ['chat', 'Chat'], ['chat-instruct', 'Chat-Instruct'],
        ])
        expect(OOBA_ARG_MODE_ROW.fallback).toBe('instruct')
    })

    test('labels: prose keys resolve to the localized text, every other row shows its own name', () => {
        const labels = OOBA_ARG_ROWS.slice(0, 9).map((row) => oobaArgLabel(row, PROSE))
        expect(labels).toEqual(['user prefix', 'bot prefix', 'system prefix', 'system message', 'user prefix', 'bot prefix', 'system prefix', 'start message', 'chat_instruct_command'])
        expect(oobaArgLabel(OOBA_ARG_ROWS[9], PROSE)).toBe('tokenizer')
    })

    test('the argument block shows for ooba and for a reverse proxy with the switch on', () => {
        expect(showsOobaArgs('ooba', false)).toBe(true)
        expect(showsOobaArgs('reverse_proxy', true)).toBe(true)
        expect(showsOobaArgs('reverse_proxy', false)).toBe(false)
        expect(showsOobaArgs('gpt4o', true)).toBe(false)
        expect(showsOobaArgs('textgen_webui', true)).toBe(false)
        expect(oobaArgsInstructionMode('ooba')).toBe(true)
        expect(oobaArgsInstructionMode('reverse_proxy')).toBe(false)
    })

    test('rows per context: ooba hides the mode rows, a proxy shows the rows of its mode', () => {
        const count = (aiModel: string, on: boolean, mode: OobaArgMode) => oobaArgRowsFor(aiModel, on, mode).length
        for (const mode of ['instruct', 'chat', 'chat-instruct'] as const) {
            expect(count('ooba', false, mode), `ooba ${mode}`).toBe(32)
        }
        expect(count('reverse_proxy', true, 'instruct')).toBe(36)
        expect(count('reverse_proxy', true, 'chat')).toBe(36)
        expect(count('reverse_proxy', true, 'chat-instruct')).toBe(37)
        expect(count('reverse_proxy', false, 'instruct')).toBe(0)
        expect(count('gpt4o', true, 'instruct')).toBe(0)
        expect(oobaArgRowsFor('reverse_proxy', true, 'chat-instruct').map((row) => row.key).slice(0, 5)).toEqual(['name1', 'name2', 'context', 'greeting', 'chat_instruct_command'])
    })
})

describe('the optional encoding', () => {
    test('off is null or missing, on starts from the empty value of the kind', () => {
        expect([null, undefined].map(isOptionalOff)).toEqual([true, true])
        expect([0, false, '', 'x', 1, true].map(isOptionalOff)).toEqual([false, false, false, false, false, false])
        expect(optionalOnValue('number')).toBe(0)
        expect(optionalOnValue('bool')).toBe(false)
        expect(optionalOnValue('text')).toBe('')
    })
})
