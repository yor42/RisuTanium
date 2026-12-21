import { describe, expect, test } from 'vitest'
import { FINISH_REASON_KEY, isTruncatedFinishReason, stopReasonOf, streamCandidates } from './finishReason'

describe('isTruncatedFinishReason', () => {
    test.each(['length', 'max_tokens', 'MAX_TOKENS'])('%s is a cut-off', (reason) => {
        expect(isTruncatedFinishReason(reason)).toBe(true)
    })

    test.each(['stop', 'tool_calls', 'content_filter', 'STOP', 'LENGTH', ''])('%s is not', (reason) => {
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

describe('stopReasonOf', () => {
    test('reads the key, and nothing else', () => {
        expect(stopReasonOf({ '0': 'a', [FINISH_REASON_KEY]: 'length' })).toBe('length')
        expect(stopReasonOf({ '0': 'a' })).toBeUndefined()
        expect(stopReasonOf({ '0': 'a', [FINISH_REASON_KEY]: '' })).toBeUndefined()
    })
})
