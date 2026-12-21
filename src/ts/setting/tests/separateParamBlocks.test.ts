import { describe, expect, test } from 'vitest'
import type { LLMParameter } from '../../process/request/shared'
import { LLMFlags } from '../../model/types'
import { languageEnglish } from '../../../lang/en'
import { BLOCK_PARAMETERS } from '../../storage/taskParameterModes'
import {
    clampAdaptiveEffort,
    clampForStudio,
    clampReasoningEffort,
    NULL_SENDS_ZERO,
    parseSepParamsFile,
    SEP_NOT_SENT_KEYS,
    SEP_PARAM_ROWS,
    SEP_PURPOSES,
    SEP_ROW_KEYS,
    sepLabelText,
    sepPurposeModel,
    sepRow,
    type SepModelInfo,
} from '../separateParamBlocks'

const info = (parameters: LLMParameter[] = [], flags: number[] = []): SepModelInfo => ({ parameters, flags })
const XHIGH = [LLMFlags.claudeXHighEffort]

describe('rows', () => {
    test('the 15 keys are in classic order and the number keys are exactly the block parameters', () => {
        expect(SEP_ROW_KEYS).toEqual([
            'temperature', 'top_k', 'repetition_penalty', 'min_p', 'top_a', 'top_p', 'frequency_penalty', 'presence_penalty',
            'thinking_type', 'thinking_tokens', 'adaptive_thinking_effort', 'deepseek_thinking_type', 'deepseek_reasoning_effort',
            'reasoning_effort', 'verbosity',
        ])
        const numberKeys = SEP_PARAM_ROWS.filter((row) => row.kind !== 'select').map((row) => row.key)
        expect([...numberKeys].sort()).toEqual([...BLOCK_PARAMETERS].sort())
        expect(SEP_PARAM_ROWS.filter((row) => row.kind === 'select').map((row) => row.key)).toEqual([...SEP_NOT_SENT_KEYS])
    })

    test('the scaled keys and the unread keys', () => {
        expect(NULL_SENDS_ZERO).toEqual(['temperature', 'frequency_penalty', 'presence_penalty'])
        expect(SEP_NOT_SENT_KEYS).toEqual(['thinking_type', 'adaptive_thinking_effort', 'deepseek_thinking_type', 'deepseek_reasoning_effort'])
    })

    test('the ranges are the classic ones', () => {
        const range = (key: Parameters<typeof sepRow>[0]) => {
            const row = sepRow(key)
            return row.kind === 'slider' ? [row.min, row.max, row.step, row.multiple, row.fixed] : []
        }
        expect(range('temperature')).toEqual([0, 200, undefined, 0.01, 2])
        expect(range('top_k')).toEqual([0, 100, 1, undefined, undefined])
        expect(range('frequency_penalty')).toEqual([0, 200, 0.01, undefined, 2])
        expect(range('thinking_tokens')).toEqual([0, 64000, 200, undefined, 0])
    })

    test('visibility follows the model parameters and the block', () => {
        expect(sepRow('temperature').visible(info(['temperature']), {})).toBe(true)
        expect(sepRow('temperature').visible(info(), {})).toBe(false)
        expect(sepRow('top_p').visible(info(), {})).toBe(true)
        expect(sepRow('thinking_tokens').visible(info(), { thinking_type: 'budget' })).toBe(true)
        expect(sepRow('thinking_tokens').visible(info(), { thinking_type: 'adaptive' })).toBe(false)
        expect(sepRow('adaptive_thinking_effort').visible(info(), { thinking_type: 'adaptive' })).toBe(true)
        expect(sepRow('adaptive_thinking_effort').visible(info(), {})).toBe(false)
        expect(sepRow('deepseek_thinking_type').visible(info(), {})).toBe(false)
        expect(sepRow('deepseek_thinking_type').visible(info(), { deepseek_thinking_type: 'off' })).toBe(true)
        expect(sepRow('deepseek_reasoning_effort').visible(info(), { deepseek_thinking_type: 'off' })).toBe(false)
        expect(sepRow('deepseek_reasoning_effort').visible(info(), { deepseek_thinking_type: 'enabled' })).toBe(true)
        expect(sepRow('verbosity').visible(info(['verbosity']), {})).toBe(true)
        expect(sepRow('verbosity').visible(info(), {})).toBe(false)
        for (const name of ['reasoning_effort', 'reasoning_effort_min_medium', 'reasoning_effort_none', 'reasoning_effort_xhigh', 'reasoning_effort_max'] as const) {
            expect(sepRow('reasoning_effort').visible(info([name]), {})).toBe(true)
        }
        expect(sepRow('reasoning_effort').visible(info(), {})).toBe(false)
    })

    test('DeepSeek reasoning effort offers low, high and max', () => {
        expect(sepRow('deepseek_reasoning_effort').options(info()).map((option) => option.value)).toEqual(['low', 'high', 'max'])
    })
    test('reasoning effort options by parameter set', () => {
        const values = (parameters: LLMParameter[]) => sepRow('reasoning_effort').options(info(parameters)).map((option) => option.value)
        const label = (parameters: LLMParameter[]) => sepRow('reasoning_effort').options(info(parameters))[0].label
        expect(values(['reasoning_effort'])).toEqual([-1, 0, 1, 2])
        expect(label(['reasoning_effort'])).toEqual({ key: 'optMinimal' })
        expect(label(['reasoning_effort', 'reasoning_effort_none'])).toEqual({ key: 'none' })
        expect(values(['reasoning_effort_min_medium'])).toEqual([1, 2])
        expect(values(['reasoning_effort_xhigh'])).toEqual([-1, 0, 1, 2, 3])
        expect(sepRow('reasoning_effort').options(info(['reasoning_effort_xhigh'])).at(-1)?.label).toEqual({ literal: 'XHigh' })
        expect(values(['reasoning_effort_xhigh', 'reasoning_effort_max'])).toEqual([-1, 0, 1, 2, 3, 4])
        expect(sepRow('reasoning_effort').options(info(['reasoning_effort_xhigh', 'reasoning_effort_max'])).at(-1)?.label).toEqual({ literal: 'Max' })
    })

    test('adaptive effort options carry xhigh only with the flag', () => {
        const values = (flags: number[]) => sepRow('adaptive_thinking_effort').options(info([], flags)).map((option) => option.value)
        expect(values([])).toEqual(['low', 'medium', 'high', 'max'])
        expect(values(XHIGH)).toEqual(['low', 'medium', 'high', 'xhigh', 'max'])
    })

    test('labels resolve from a table, a fallback or a literal', () => {
        const table = { ...languageEnglish }
        expect(sepLabelText({ key: 'temperature' }, table)).toBe('Temperature')
        expect(sepLabelText({ key: 'thinkingType', fallback: 'Fallback' }, table)).toBe(languageEnglish.thinkingType)
        Reflect.deleteProperty(table, 'thinkingType')
        expect(sepLabelText({ key: 'thinkingType', fallback: 'Fallback' }, table)).toBe('Fallback')
        expect(sepLabelText({ literal: 'Top K' }, table)).toBe('Top K')
    })
})

describe('purposes', () => {
    test('four tasks then overrides, the overrides label is the literal word', () => {
        expect(SEP_PURPOSES.map((entry) => entry.purpose)).toEqual(['memory', 'emotion', 'translate', 'otherAx', 'overrides'])
        expect(SEP_PURPOSES.map((entry) => entry.pathName)).toEqual(['Memory', 'Emotion', 'Translate', 'OtherAx', 'Overrides'])
        expect(SEP_PURPOSES.map((entry) => entry.task)).toEqual([true, true, true, true, false])
        expect(SEP_PURPOSES.at(-1)?.label).toEqual({ literal: 'overrides' })
        expect(SEP_PURPOSES.slice(0, 4).map((entry) => entry.label)).toEqual([
            { key: 'longTermMemory' }, { key: 'emotionImage' }, { key: 'translator' }, { key: 'others' },
        ])
    })

    test('the model is the slot model, else the sub model; overrides is the literal', () => {
        expect(sepPurposeModel('memory', { memory: 'gpt-x' }, 'sub')).toBe('gpt-x')
        expect(sepPurposeModel('memory', { memory: '' }, 'sub')).toBe('sub')
        expect(sepPurposeModel('emotion', { emotion: 5 }, 'sub')).toBe('sub')
        expect(sepPurposeModel('translate', null, 'sub')).toBe('sub')
        expect(sepPurposeModel('otherAx', undefined, 'sub')).toBe('sub')
        expect(sepPurposeModel('overrides', { overrides: 'x' }, 'sub')).toBe('overrides')
    })
})

describe('clamps', () => {
    test('reasoning effort 3 falls to 2 without the xhigh parameter and stays with it', () => {
        expect(clampReasoningEffort(3, ['reasoning_effort'])).toBe(2)
        expect(clampReasoningEffort(3, ['reasoning_effort_xhigh'])).toBe(3)
    })

    test('reasoning effort 4 stays with the max parameter and steps down to 3 or 2 without it', () => {
        expect(clampReasoningEffort(4, ['reasoning_effort_xhigh', 'reasoning_effort_max'])).toBe(4)
        expect(clampReasoningEffort(4, ['reasoning_effort_xhigh'])).toBe(3)
        expect(clampReasoningEffort(4, ['reasoning_effort'])).toBe(2)
    })

    test('min_medium lifts anything below 1 to 1, classic coercion of null included', () => {
        const parameters: LLMParameter[] = ['reasoning_effort_min_medium']
        expect(clampReasoningEffort(0, parameters)).toBe(1)
        expect(clampReasoningEffort(-1, parameters)).toBe(1)
        expect(clampReasoningEffort(null, parameters)).toBe(1)
        expect(clampReasoningEffort(2, parameters)).toBe(2)
    })

    test('undefined and NaN pass through, so the classic effect never loops', () => {
        const parameters: LLMParameter[] = ['reasoning_effort_min_medium']
        expect(clampReasoningEffort(undefined, parameters)).toBeUndefined()
        expect(Object.is(clampReasoningEffort(NaN, parameters), NaN)).toBe(true)
    })

    test('null passes through when no min_medium parameter applies', () => {
        expect(clampReasoningEffort(null, ['reasoning_effort'])).toBeNull()
    })

    test('adaptive effort xhigh becomes high without the flag; null and other values pass', () => {
        expect(clampAdaptiveEffort('xhigh', false)).toBe('high')
        expect(clampAdaptiveEffort('xhigh', true)).toBe('xhigh')
        expect(clampAdaptiveEffort('max', false)).toBe('max')
        expect(clampAdaptiveEffort(null, false)).toBeNull()
        expect(clampAdaptiveEffort(undefined, false)).toBeUndefined()
    })

    test('the Studio clamp never touches null, even under min_medium', () => {
        const minMedium = info(['reasoning_effort_min_medium'])
        expect(clampForStudio('reasoning_effort', null, minMedium)).toBeNull()
        expect(clampForStudio('reasoning_effort', 0, minMedium)).toBe(1)
        expect(clampForStudio('adaptive_thinking_effort', null, info())).toBeNull()
    })

    test('the Studio clamp acts on a number reasoning effort and a string adaptive effort only', () => {
        expect(clampForStudio('reasoning_effort', 3, info(['reasoning_effort']))).toBe(2)
        expect(clampForStudio('reasoning_effort', NaN, info(['reasoning_effort_min_medium']))).toBeNaN()
        expect(clampForStudio('adaptive_thinking_effort', 'xhigh', info())).toBe('high')
        expect(clampForStudio('adaptive_thinking_effort', 'xhigh', info([], XHIGH))).toBe('xhigh')
        expect(clampForStudio('adaptive_thinking_effort', 3, info())).toBe(3)
        expect(clampForStudio('top_k', 3, info())).toBe(3)
        expect(clampForStudio('verbosity', -1000, info(['reasoning_effort_min_medium']))).toBe(-1000)
        expect(clampForStudio('thinking_type', 'xhigh', info())).toBe('xhigh')
    })
})

describe('parseSepParamsFile', () => {
    const refused = (text: string) => expect(parseSepParamsFile(text)).toEqual({ ok: false })

    test('a full valid file is accepted, row keys in classic order, outputImageModal kept apart', () => {
        const result = parseSepParamsFile(JSON.stringify({
            verbosity: 1, thinking_type: 'budget', top_k: 5, outputImageModal: true, temperature: -1000, thinking_tokens: null,
        }))
        expect(result.ok).toBe(true)
        if (!result.ok) {
            return
        }
        expect(Object.keys(result.parsed.values)).toEqual(['temperature', 'top_k', 'thinking_type', 'thinking_tokens', 'verbosity'])
        expect(result.parsed.values).toEqual({ temperature: -1000, top_k: 5, thinking_type: 'budget', thinking_tokens: null, verbosity: 1 })
        expect(result.parsed.outputImageModal).toBe(true)
    })

    test('S-e3 null is accepted on every number key', () => {
        for (const key of BLOCK_PARAMETERS) {
            expect(parseSepParamsFile(JSON.stringify({ [key]: null }))).toEqual({ ok: true, parsed: { values: { [key]: null } } })
        }
    })

    test('an empty object is accepted', () => {
        expect(parseSepParamsFile('{}')).toEqual({ ok: true, parsed: { values: {} } })
    })

    test('S-e4 null on a select key or outputImageModal refuses', () => {
        for (const key of ['thinking_type', 'adaptive_thinking_effort', 'deepseek_thinking_type', 'deepseek_reasoning_effort', 'outputImageModal']) {
            refused(JSON.stringify({ [key]: null }))
        }
    })

    test('S-e5 a key outside SeparateParameters refuses the whole file', () => {
        refused(JSON.stringify({ top_k: 5, foo: 1 }))
        refused(JSON.stringify({ top_k: 5, taskModes: {} }))
        refused(JSON.stringify({ top_k: 5, 'gpt-4': { top_k: 1 } }))
        refused('{"top_k":5,"__proto__":{}}')
    })

    test('S-e6 wrong types and non-objects refuse', () => {
        refused('{"top_k":"5"}')
        refused('{"thinking_type":5}')
        refused('{"top_k":1e999}')
        refused('{"top_k":true}')
        refused('{"top_k":{}}')
        refused('{"outputImageModal":"true"}')
        refused('[]')
        refused('"text"')
        refused('5')
        refused('null')
        refused('not json')
        refused('')
    })

    test('S-e7 negative numbers are accepted', () => {
        expect(parseSepParamsFile('{"temperature":-1000,"reasoning_effort":-1}')).toEqual({
            ok: true, parsed: { values: { temperature: -1000, reasoning_effort: -1 } },
        })
    })

    test('a string outside the TS union is accepted on a select key', () => {
        expect(parseSepParamsFile('{"thinking_type":"other"}')).toEqual({ ok: true, parsed: { values: { thinking_type: 'other' } } })
    })
})
