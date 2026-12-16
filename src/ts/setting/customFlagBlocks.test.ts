import { describe, expect, test } from 'vitest'
import { LLMFlags } from '../model/types'
import { CUSTOM_FLAG_ROWS, NO_CUSTOM_FLAG_BUTTONS, customFlagRowsFor, toggledFlags } from './customFlagBlocks'

// The rows as the classic page rendered them before the move (recorded by BotSettings.customFlags.svelte.test.ts).
const GOLDEN_ROWS: ReadonlyArray<readonly [string, number]> = [
    ['hasImageInput', 0], ['hasImageOutput', 1], ['hasAudioInput', 2], ['hasAudioOutput', 3], ['hasPrefill', 4],
    ['hasFullSystemPrompt', 6], ['hasFirstSystemPrompt', 7], ['hasStreaming', 8],
    ['requiresAlternateRole', 9], ['mustStartWithUserInput', 10], ['hasVideoInput', 12], ['OAICompletionTokens', 13],
    ['DeveloperRole', 14], ['geminiThinking', 15], ['geminiBlockOff', 16], ['deepSeekPrefix', 17],
    ['deepSeekThinkingInput', 18], ['deepSeekThinkingOutput', 19], ['noCivilIntegrity', 20], ['claudeThinking', 21],
    ['claudeAdaptiveThinking', 22], ['claudeXHighEffort', 23], ['deepSeekThinkingToggle', 24], ['claudeMidSystem', 1000], ['kimiK3PreservedThinking', 1001],
]

const STORED: Record<string, number[]> = {
    empty: [],
    dupes: [3, 3, 5],
    unknown: [11, 99],
    mixed: [24, 99, 0, 12],
}

// The stored list after one click on each button, in row order, as the classic page produced it.
const CLICK_GOLDEN: Record<string, number[][]> = {
    empty: [[0], [1], [2], [3], [4], [6], [7], [8], [9], [10], [12], [13], [14], [15], [16], [17], [18], [19], [20], [21], [22], [23], [24], [1000], [1001]],
    dupes: [[3, 3, 5, 0], [3, 3, 5, 1], [3, 3, 5, 2], [5], [3, 3, 5, 4], [3, 3, 5, 6], [3, 3, 5, 7], [3, 3, 5, 8], [3, 3, 5, 9], [3, 3, 5, 10], [3, 3, 5, 12], [3, 3, 5, 13], [3, 3, 5, 14], [3, 3, 5, 15], [3, 3, 5, 16], [3, 3, 5, 17], [3, 3, 5, 18], [3, 3, 5, 19], [3, 3, 5, 20], [3, 3, 5, 21], [3, 3, 5, 22], [3, 3, 5, 23], [3, 3, 5, 24], [3, 3, 5, 1000], [3, 3, 5, 1001]],
    unknown: [[11, 99, 0], [11, 99, 1], [11, 99, 2], [11, 99, 3], [11, 99, 4], [11, 99, 6], [11, 99, 7], [11, 99, 8], [11, 99, 9], [11, 99, 10], [11, 99, 12], [11, 99, 13], [11, 99, 14], [11, 99, 15], [11, 99, 16], [11, 99, 17], [11, 99, 18], [11, 99, 19], [11, 99, 20], [11, 99, 21], [11, 99, 22], [11, 99, 23], [11, 99, 24], [11, 99, 1000], [11, 99, 1001]],
    mixed: [[24, 99, 12], [24, 99, 0, 12, 1], [24, 99, 0, 12, 2], [24, 99, 0, 12, 3], [24, 99, 0, 12, 4], [24, 99, 0, 12, 6], [24, 99, 0, 12, 7], [24, 99, 0, 12, 8], [24, 99, 0, 12, 9], [24, 99, 0, 12, 10], [24, 99, 0], [24, 99, 0, 12, 13], [24, 99, 0, 12, 14], [24, 99, 0, 12, 15], [24, 99, 0, 12, 16], [24, 99, 0, 12, 17], [24, 99, 0, 12, 18], [24, 99, 0, 12, 19], [24, 99, 0, 12, 20], [24, 99, 0, 12, 21], [24, 99, 0, 12, 22], [24, 99, 0, 12, 23], [99, 0, 12], [24, 99, 0, 12, 1000], [24, 99, 0, 12, 1001]],
}

describe('CF-c1 the rows are the classic rows and cover the flag table', () => {
    test('names, values and order equal the recorded classic block', () => {
        expect(CUSTOM_FLAG_ROWS.map((row) => [row.name, row.flag])).toEqual(GOLDEN_ROWS)
    })

    test('every row value is the value of its flag name', () => {
        for (const row of CUSTOM_FLAG_ROWS) expect(row.flag, row.name).toBe(LLMFlags[row.name])
    })

    test('every flag has a row or is a named no-button flag, and no flag has both', () => {
        const rowNames = CUSTOM_FLAG_ROWS.map((row) => row.name as string)
        const noButton = NO_CUSTOM_FLAG_BUTTONS as readonly string[]
        expect([...rowNames, ...noButton].sort()).toEqual(Object.keys(LLMFlags).sort())
        expect(NO_CUSTOM_FLAG_BUTTONS.map((name) => LLMFlags[name])).toEqual([5, 11, 25, 26, 27, 28])
    })
})

describe('customFlagRowsFor', () => {
    test('shows the rows while enabled and none otherwise', () => {
        expect(customFlagRowsFor(true)).toBe(CUSTOM_FLAG_ROWS)
        expect(customFlagRowsFor(false)).toEqual([])
    })
})

describe('CF-x1 toggledFlags equals the classic click result', () => {
    test.each(Object.keys(STORED))('every button for the stored list %s', (key) => {
        const results = CUSTOM_FLAG_ROWS.map((row) => toggledFlags(STORED[key], row.flag))
        expect(results).toEqual(CLICK_GOLDEN[key])
    })
})

describe('toggledFlags', () => {
    test('a stored hasCache flag (5) has no button and survives every button toggle untouched', () => {
        expect(CUSTOM_FLAG_ROWS.some((row) => (row.flag as number) === 5)).toBe(false)
        for (const row of CUSTOM_FLAG_ROWS) {
            const next = toggledFlags([5, 99], row.flag)
            expect(next.filter((entry) => entry === 5), row.name).toEqual([5])
        }
    })

    test('an absent flag is appended on a copy', () => {
        const list = [5, 99]
        const next = toggledFlags(list, 3)
        expect(next).toEqual([5, 99, 3])
        expect(next).not.toBe(list)
        expect(list).toEqual([5, 99])
    })

    test('a present flag removes every equal entry and keeps the rest in order', () => {
        const list = [3, 99, 3, 5, 11]
        expect(toggledFlags(list, 3)).toEqual([99, 5, 11])
        expect(list).toEqual([3, 99, 3, 5, 11])
    })

    test('toggling twice from an absent flag returns the original list', () => {
        expect(toggledFlags(toggledFlags([99, 11], 7), 7)).toEqual([99, 11])
    })
})
