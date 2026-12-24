/**
 * The rule that decides whether a parse result may replace a text (`refusesCbsResult`, `keepOnCbsError`).
 *
 * The base has no such rule, so these tests are neither reproducers nor before-and-after guards: they pin the rule
 * itself and carry no title prefix.
 */
import { describe, test, expect } from 'vitest'
import { CBS_TEXT_LIMIT, keepOnCbsError, refusesCbsResult } from './cbsLimits'

const ALLOC = 'ERROR: Allocation limit reached'
const DEPTH = 'ERROR: Call stack limit reached'
const TAG = '{{a}}'
const x = (n: number) => 'x'.repeat(n)

describe('refusesCbsResult', () => {
    test.each([ALLOC, DEPTH])('refuses the engine sentence %s', (sentence) => {
        expect(refusesCbsResult('a', sentence)).toBe(true)
    })

    test('keeps a text that only quotes the sentence', () => {
        expect(refusesCbsResult('a', `x ${DEPTH}`)).toBe(false)
    })

    test('a result of exactly the limit with a tag is accepted and one more character is refused', () => {
        expect(refusesCbsResult(TAG, x(CBS_TEXT_LIMIT - TAG.length) + TAG)).toBe(false)
        expect(refusesCbsResult(TAG, x(CBS_TEXT_LIMIT - TAG.length + 1) + TAG)).toBe(true)
    })

    test('a message at the limit that grows by one character and keeps its tag is refused', () => {
        const atLimit = x(CBS_TEXT_LIMIT - TAG.length) + TAG

        expect(refusesCbsResult(atLimit, 'x' + atLimit)).toBe(true)
    })

    test('a result over the limit without {{ is accepted, also with single braces', () => {
        expect(refusesCbsResult(TAG, x(CBS_TEXT_LIMIT + 1))).toBe(false)
        expect(refusesCbsResult(TAG, x(CBS_TEXT_LIMIT) + 'a{b}')).toBe(false)
    })

    test('a result over the limit that is shorter than or as long as the text is accepted', () => {
        expect(refusesCbsResult(x(CBS_TEXT_LIMIT + 50) + TAG + TAG, x(CBS_TEXT_LIMIT + 50) + TAG)).toBe(false)
        expect(refusesCbsResult(x(CBS_TEXT_LIMIT) + TAG, x(CBS_TEXT_LIMIT) + TAG)).toBe(false)
    })
})

describe('keepOnCbsError', () => {
    const source = '{{q}}'

    test('gives the source for the sentence and for an oversized result with a tag', () => {
        expect(keepOnCbsError(source, ALLOC)).toBe(source)
        expect(keepOnCbsError(source, x(CBS_TEXT_LIMIT) + '{{b}}')).toBe(source)
    })

    test('gives the parsed text for a quote and for an oversized result without tags', () => {
        const quote = `x ${DEPTH}`
        const plain = x(CBS_TEXT_LIMIT + 1)

        expect(keepOnCbsError(source, quote)).toBe(quote)
        expect(keepOnCbsError(source, plain) === plain).toBe(true)
    })
})
