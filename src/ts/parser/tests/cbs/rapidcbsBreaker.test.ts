// The breaker unit: three errors inside ten minutes trip it, and a reset forgets the count.
import { beforeEach, describe, expect, test } from 'vitest'
import { noteEngineError, resetBreaker } from '../../rapidcbsBreaker'

const T0 = new Date('2026-04-10T12:00:00Z').getTime()
const WINDOW = 600_000

beforeEach(() => {
    resetBreaker()
})

describe('T16 the breaker unit', () => {
    test('the third error inside the window trips; the window edge is inclusive', () => {
        expect(noteEngineError(T0)).toBe(false)
        expect(noteEngineError(T0 + 1)).toBe(false)
        expect(noteEngineError(T0 + WINDOW)).toBe(true)
    })

    test('an error older than the window no longer counts', () => {
        expect(noteEngineError(T0)).toBe(false)
        expect(noteEngineError(T0 + 1)).toBe(false)
        expect(noteEngineError(T0 + WINDOW + 2)).toBe(false)
        expect(noteEngineError(T0 + WINDOW + 3)).toBe(false)
        expect(noteEngineError(T0 + WINDOW + 4)).toBe(true)
    })

    test('resetBreaker forgets the count', () => {
        noteEngineError(T0)
        noteEngineError(T0 + 1)
        resetBreaker()
        expect(noteEngineError(T0 + 2)).toBe(false)
    })
})
