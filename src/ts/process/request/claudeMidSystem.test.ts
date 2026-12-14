/**
 * The placement rules and the gate of mid-conversation system messages, on the pure module.
 *
 * Diagnostic: the module is new, so there is no pre-change base to run these against. The end-to-end behaviour is
 * pinned by anthropicMidSystem.test.ts, which does not import the module.
 */
import { describe, expect, test } from 'vitest'
import { LLMFlags, LLMFormat, LLMProvider, LLMTokenizer, type LLMModel } from '../../model/types'
import type { OpenAIChat } from '../index.svelte'
import { claudeMidSystemOn, midSystemPlacement } from './claudeMidSystem'

const U = (content: string, extra: Partial<OpenAIChat> = {}): OpenAIChat => ({ role: 'user', content, ...extra })
const A = (content: string, extra: Partial<OpenAIChat> = {}): OpenAIChat => ({ role: 'assistant', content, ...extra })
const S = (content: string, extra: Partial<OpenAIChat> = {}): OpenAIChat => ({ role: 'system', content, ...extra })
const FN: OpenAIChat = { role: 'function', content: 'ignored', name: 'f' }
const IMAGE = [{ type: 'image' as const, base64: 'data:image/png;base64,AAAA' }]
const TAG = '<tool_call>idname</tool_call>\n\n'

describe('midSystemPlacement', () => {
    test('a system message after a user and before an assistant is placed', () => {
        expect(midSystemPlacement([U('U1'), S('S'), A('A1')])).toEqual([false, true, false])
    })

    test('a system message that ends the list is placed', () => {
        expect(midSystemPlacement([S('L'), U('U1'), A('A1'), U('U2'), S('S')])).toEqual([false, false, false, false, true])
    })

    test('a run of system messages is one group, placed or kept as a whole', () => {
        expect(midSystemPlacement([U('U1'), S('S1'), S('S2'), A('A1')])).toEqual([false, true, true, false])
        expect(midSystemPlacement([U('U1'), S('S1', { multimodals: IMAGE }), S('S2'), A('A1')])).toEqual([false, false, false, false])
        expect(midSystemPlacement([U('U1'), S('S1'), S('S2'), U('U2')])).toEqual([false, false, false, false])
    })

    test('rule a and b: after an assistant or before a user is not placed', () => {
        expect(midSystemPlacement([U('U1'), A('A1'), S('S'), U('U2')])).toEqual([false, false, false, false])
        expect(midSystemPlacement([U('U1'), A('A1'), S('S')])).toEqual([false, false, false])
        expect(midSystemPlacement([U('U1'), S('S'), U('U2'), A('A1')])).toEqual([false, false, false, false])
    })

    test('the first item and a leading run are not placed', () => {
        expect(midSystemPlacement([S('S0'), U('U1'), A('A1')])).toEqual([false, false, false])
        expect(midSystemPlacement([S('S0'), S('S1'), A('A0'), U('U1')])).toEqual([false, false, false, false])
    })

    test('rule c, d and e: an image, a tool call or blank text keeps the group', () => {
        expect(midSystemPlacement([U('U1'), S('S', { multimodals: IMAGE }), A('A1')])[1]).toBe(false)
        expect(midSystemPlacement([U('U1'), S(`${TAG}S`), A('A1')])[1]).toBe(false)
        expect(midSystemPlacement([U('U1'), S(''), A('A1')])[1]).toBe(false)
        expect(midSystemPlacement([U('U1'), S('  \n'), A('A1')])[1]).toBe(false)
    })

    test('rule f: a user run that is blank once tool calls are removed keeps the group', () => {
        expect(midSystemPlacement([U(TAG), S('S'), A('A1')])[1]).toBe(false)
        expect(midSystemPlacement([U('', { multimodals: IMAGE }), S('S'), A('A1')])[1]).toBe(false)
        expect(midSystemPlacement([U(`${TAG}text`), S('S'), A('A1')])[1]).toBe(true)
    })

    test('rule f reads the whole run of users before the group', () => {
        expect(midSystemPlacement([U('U1'), U(TAG), S('S'), A('A1')])[2]).toBe(true)
    })

    test('function items are transparent to the group and to both neighbours', () => {
        expect(midSystemPlacement([U('U1'), FN, S('S'), A('A1')])).toEqual([false, false, true, false])
        expect(midSystemPlacement([U('U1'), S('S'), FN, A('A1')])).toEqual([false, true, false, false])
        expect(midSystemPlacement([U('U1'), S('S1'), FN, S('S2'), A('A1')])).toEqual([false, true, false, true, false])
    })

    test('an earlier kept group does not move a later one', () => {
        expect(midSystemPlacement([U('U1'), S('S1'), U('U2'), A('A1'), U('U3'), S('S2')])).toEqual([false, false, false, false, false, true])
    })
})

const MODEL = (flags: LLMFlags[], format: LLMFormat = LLMFormat.Anthropic): LLMModel => ({
    id: 'm', name: 'm', internalID: 'm', provider: LLMProvider.Anthropic, format, flags, parameters: [], tokenizer: LLMTokenizer.Claude,
})
const DEFAULTS = { systemContentReplacement: '', systemRoleReplacement: 'user', claudeBatching: false }

describe('claudeMidSystemOn', () => {
    test('needs the flag', () => {
        expect(claudeMidSystemOn(MODEL([LLMFlags.claudeMidSystem]), DEFAULTS)).toBe(true)
        expect(claudeMidSystemOn(MODEL([]), DEFAULTS)).toBe(false)
    })

    test.each([
        ['Anthropic', LLMFormat.Anthropic, true],
        ['AnthropicLegacy', LLMFormat.AnthropicLegacy, true],
        ['AWSBedrockClaude', LLMFormat.AWSBedrockClaude, true],
        ['NanoGPTMessages', LLMFormat.NanoGPTMessages, true],
        ['OpenAICompatible', LLMFormat.OpenAICompatible, false],
        ['GoogleCloud', LLMFormat.GoogleCloud, false],
        ['Ollama', LLMFormat.Ollama, false],
    ])('format %s', (_name, format, expected) => {
        expect(claudeMidSystemOn(MODEL([LLMFlags.claudeMidSystem], format), DEFAULTS)).toBe(expected)
    })

    test.each([
        [undefined, undefined, true],
        ['', '', true],
        ['system: {{slot}}', 'user', true],
        ['<s>{{slot}}</s>', 'user', false],
        ['', 'assistant', false],
        [undefined, 'system', false],
    ])('replacement settings %j / %j', (content, role, expected) => {
        const db = { systemContentReplacement: content, systemRoleReplacement: role, claudeBatching: false }
        expect(claudeMidSystemOn(MODEL([LLMFlags.claudeMidSystem]), db)).toBe(expected)
    })

    test('batching turns the gate off', () => {
        expect(claudeMidSystemOn(MODEL([LLMFlags.claudeMidSystem]), { ...DEFAULTS, claudeBatching: true })).toBe(false)
    })
})
