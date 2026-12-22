import { describe, expect, test } from 'vitest'
import type { MessageGenerationInfo } from '../../storage/database.svelte'
import { FINISH_REASON_KEY, finishReasonOf, isTruncatedFinishReason, stopReasonOf, streamCandidates, withStopReason } from './finishReason'

describe('isTruncatedFinishReason', () => {
    test.each(['length', 'max_tokens', 'MAX_TOKENS', 'max_output_tokens', 'model_context_window_exceeded'])('%s is a cut-off', (reason) => {
        expect(isTruncatedFinishReason(reason)).toBe(true)
    })

    // Guard: every non-token-limit reason of the three providers passes before and after the change.
    test.each([
        'stop', 'tool_calls', 'content_filter', 'STOP', 'LENGTH', '',
        'end_turn', 'stop_sequence', 'tool_use', 'pause_turn', 'refusal',
        'SAFETY', 'RECITATION', 'OTHER', 'BLOCKLIST', 'PROHIBITED_CONTENT', 'SPII', 'MALFORMED_FUNCTION_CALL', 'LANGUAGE',
        'completed', 'incomplete',
    ])('%s is not', (reason) => {
        expect(isTruncatedFinishReason(reason)).toBe(false)
    })

    test('no reason is not a cut-off', () => {
        expect(isTruncatedFinishReason(undefined)).toBe(false)
        expect(isTruncatedFinishReason()).toBe(false)
    })
})

describe('streamCandidates', () => {
    test('takes the numeric keys in order, including 0', () => {
        expect(streamCandidates({ '0': 'a', '1': 'b', '2': 'c' })).toEqual(['a', 'b', 'c'])
    })

    test('skips the finish reason and tool calls', () => {
        expect(streamCandidates({ '0': 'a', [FINISH_REASON_KEY]: 'length', __tool_calls: '{}' })).toEqual(['a'])
    })

    test('a chunk of metadata alone has no candidate', () => {
        expect(streamCandidates({ [FINISH_REASON_KEY]: 'length' })).toEqual([])
    })
})

describe('finishReasonOf', () => {
    test('a non-empty string is the reason; anything else is none', () => {
        expect(finishReasonOf('max_tokens')).toBe('max_tokens')
        expect(finishReasonOf('')).toBeUndefined()
        expect(finishReasonOf(null)).toBeUndefined()
        expect(finishReasonOf(undefined)).toBeUndefined()
        expect(finishReasonOf(7)).toBeUndefined()
    })
})

describe('withStopReason', () => {
    test('returns a new object with the reason and the truncated flag, and leaves the input alone', () => {
        const info: MessageGenerationInfo = { model: 'm', inputTokens: 3 }
        const out = withStopReason(info, 'max_tokens')
        expect(out).not.toBe(info)
        expect(out).toEqual({ model: 'm', inputTokens: 3, stopReason: 'max_tokens', truncated: true })
        expect(info).toEqual({ model: 'm', inputTokens: 3 })
    })

    test('a non-cut reason stores truncated false', () => {
        expect(withStopReason({ model: 'm' }, 'end_turn')).toEqual({ model: 'm', stopReason: 'end_turn', truncated: false })
    })

    test('with no reason it returns the same object, so neither field is stored', () => {
        const info: MessageGenerationInfo = { model: 'm' }
        expect(withStopReason(info)).toBe(info)
        expect(withStopReason(info, undefined)).toBe(info)
    })
})

describe('stopReasonOf', () => {
    test('reads the key, and nothing else', () => {
        expect(stopReasonOf({ '0': 'a', [FINISH_REASON_KEY]: 'length' })).toBe('length')
        expect(stopReasonOf({ '0': 'a' })).toBeUndefined()
        expect(stopReasonOf({ '0': 'a', [FINISH_REASON_KEY]: '' })).toBeUndefined()
    })
})
