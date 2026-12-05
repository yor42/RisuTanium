import { describe, expect, test } from 'vitest'
import {
    AUTO_COMPACT_RATIO, checkSummary, compactionTarget, effectiveSummaryBytes, overWindow, shouldAutoCompact, summaryMaxTokens, uncoveredCount,
} from '../conversations/compaction'
import type { UtilityLimits } from '../conversations/conversationLimits'
import { HARD_SUMMARY_BYTES } from '../conversations/conversationModel'

type Role = 'user' | 'assistant'
const limitsWith = (summaryBytes: number): UtilityLimits => ({ count: 0, turnBytes: 0, summaryBytes, conversationBytes: 0, totalBytes: 0 })
const ids = ['t0', 't1', 't2', 't3', 't4']
const roles: Role[] = ['user', 'assistant', 'user', 'assistant', 'user']

describe('compactionTarget', () => {
    test('through is the turn just before the newest user turn, so the newest user message is never covered', () => {
        expect(compactionTarget(ids, roles, null)).toEqual({ through: 't3', coveredFrom: 0, coveredTo: 3 })
    })

    test('a conversation whose last turn is an assistant reply still stops before the newest user turn', () => {
        expect(compactionTarget(ids.slice(0, 4), roles.slice(0, 4), null)).toEqual({ through: 't1', coveredFrom: 0, coveredTo: 1 })
    })

    test('covers only what is after the current through', () => {
        expect(compactionTarget(ids, roles, 't1')).toEqual({ through: 't3', coveredFrom: 2, coveredTo: 3 })
    })

    test('null when nothing new would be covered', () => {
        expect(compactionTarget(ids, roles, 't3')).toBeNull()
        expect(compactionTarget(ids.slice(0, 4), roles.slice(0, 4), 't1')).toBeNull()
    })

    test('null with no user turn or a user turn first', () => {
        expect(compactionTarget(['a'], ['user'], null)).toBeNull()
        expect(compactionTarget(['a', 'b'], ['assistant', 'assistant'], null)).toBeNull()
        expect(compactionTarget([], [], null)).toBeNull()
    })

    test('an unknown current through covers from the start', () => {
        expect(compactionTarget(ids, roles, 'gone')).toEqual({ through: 't3', coveredFrom: 0, coveredTo: 3 })
    })
})

describe('uncoveredCount', () => {
    test('counts the turns after through, or all when null or unknown', () => {
        expect(uncoveredCount(ids, null)).toBe(5)
        expect(uncoveredCount(ids, 'gone')).toBe(5)
        expect(uncoveredCount(ids, 't1')).toBe(3)
        expect(uncoveredCount(ids, 't4')).toBe(0)
    })
})

describe('shouldAutoCompact and overWindow', () => {
    test('the automatic threshold is >= 0.8 of the window', () => {
        expect(AUTO_COMPACT_RATIO).toBe(0.8)
        expect(shouldAutoCompact(800, 1000)).toBe(true)
        expect(shouldAutoCompact(799, 1000)).toBe(false)
        expect(shouldAutoCompact(900, 1000)).toBe(true)
    })

    test('an unknown or non-positive window never triggers', () => {
        expect(shouldAutoCompact(1_000_000, undefined)).toBe(false)
        expect(shouldAutoCompact(1_000_000, 0)).toBe(false)
        expect(overWindow(1_000_000, undefined)).toBe(false)
    })

    test('over the window is >= the window', () => {
        expect(overWindow(1000, 1000)).toBe(true)
        expect(overWindow(999, 1000)).toBe(false)
    })
})

describe('summary limits', () => {
    test('effective bytes: the setting, capped by the hard ceiling; off (0) uses the ceiling', () => {
        expect(effectiveSummaryBytes(limitsWith(1024))).toBe(1024)
        expect(effectiveSummaryBytes(limitsWith(0))).toBe(HARD_SUMMARY_BYTES)
        expect(effectiveSummaryBytes(limitsWith(HARD_SUMMARY_BYTES * 2))).toBe(HARD_SUMMARY_BYTES)
    })

    test('max tokens: the smallest of the preset, 8192 and a quarter of the byte limit', () => {
        expect(summaryMaxTokens(4000, 64 * 1024)).toBe(4000)
        expect(summaryMaxTokens(undefined, 64 * 1024)).toBe(8192)
        expect(summaryMaxTokens(100000, 64 * 1024)).toBe(8192)
        expect(summaryMaxTokens(undefined, 1024)).toBe(256)
    })

    test('a summary over its byte limit fails and is never cut; empty fails; the limit itself passes', () => {
        expect(checkSummary('abcd', 4)).toEqual({ ok: true, summary: 'abcd' })
        expect(checkSummary('abcde', 4)).toEqual({ ok: false, reason: 'over-limit' })
        expect(checkSummary('  \n ', 100)).toEqual({ ok: false, reason: 'empty' })
        // Bytes, not characters: three 3-byte characters are 9 bytes.
        expect(checkSummary('€€€', 8)).toEqual({ ok: false, reason: 'over-limit' })
        expect(checkSummary('€€€', 9).ok).toBe(true)
    })
})
