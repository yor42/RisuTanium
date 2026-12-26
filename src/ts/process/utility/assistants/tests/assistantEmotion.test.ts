// @vitest-environment node
/**
 * T8 and T9: the pure rules of the emotion pick (guard for a new API: there is no earlier behaviour to fail). The hidden
 * text fixtures have the shapes the request layer and the tool encoder write into a stored reply.
 */
import { describe, expect, test } from 'vitest'

import { emotionLabels, matchEmotionAnswer, visibleReplyTail } from '../assistantEmotion'

const KEY = 'assets/probe.png'

/** `formatThinkingOutput` of the request layer. */
const withThoughts = (thinking: string, content: string) => `<Thoughts>\n${thinking}\n</Thoughts>\n\n${content}`
/** `encodeToolCall`. */
const toolCall = (id: string, name: string) => `<tool_call>${id}\uf100${name}</tool_call>\n\n`

const LONG_THOUGHT = 'I should keep the CANARY private. '.repeat(80)

describe('T8 the emotion labels', () => {
    test('stored order, without default and the six status names', () => {
        const names = ['happy', 'default', 'idle', 'thinking', 'working', 'waiting-approval', 'error', 'done', 'Very Happy', '嬉しい']
        expect(emotionLabels(new Map(names.map((name) => [name, KEY])))).toEqual(['happy', 'Very Happy', '嬉しい'])
        expect(emotionLabels(new Map())).toEqual([])
        expect(emotionLabels(null)).toEqual([])
    })
})

describe('T8 the visible tail', () => {
    test('a thought block is removed whole', () => {
        expect(LONG_THOUGHT.length).toBeGreaterThan(2000)
        expect(visibleReplyTail(withThoughts(LONG_THOUGHT, 'Glad to help.'))).toBe('Glad to help.')
    })

    test('a thought that was never closed leaves only what came before it', () => {
        expect(visibleReplyTail(`Visible part.\n<Thoughts>\n${LONG_THOUGHT}`)).toBe('Visible part.')
        expect(visibleReplyTail(`<Thoughts>\n${LONG_THOUGHT}`)).toBe('')
        expect(visibleReplyTail('<think>\nsecret')).toBe('')
    })

    test('a leading closer hides everything before it', () => {
        expect(visibleReplyTail('CANARY reasoning</think>\nSure thing.')).toBe('Sure thing.')
    })

    test('tool calls and what stands between two of them are removed', () => {
        const tail = visibleReplyTail(`Before. ${toolCall('call-CANARY', 'search')}CANARY between${toolCall('call-2', 'read')}After.`)
        expect(tail).toContain('Before.')
        expect(tail).toContain('After.')
        expect(tail).not.toContain('CANARY')
        expect(tail).not.toContain('tool_call')
    })

    test('a long visible reply is cut to its end', () => {
        const tail = visibleReplyTail(`${'Start of the reply. '.repeat(100)}The very end.`)
        expect(tail.length).toBeLessThanOrEqual(800)
        expect(tail.endsWith('The very end.')).toBe(true)
    })

    test('blank and hidden-only replies give an empty tail', () => {
        expect(visibleReplyTail('  \n ')).toBe('')
        expect(visibleReplyTail(withThoughts('secret', ''))).toBe('')
        expect(visibleReplyTail(toolCall('a', 'b'))).toBe('')
    })
})

describe('T9 the matcher', () => {
    const labels = ['Very Happy', 'sad', '嬉しい']

    test('a label with capitals, spaces or non-Latin script matches, bare or as JSON', () => {
        expect(matchEmotionAnswer('Very Happy', labels)).toBe('Very Happy')
        expect(matchEmotionAnswer('  very happy.\n', labels)).toBe('Very Happy')
        expect(matchEmotionAnswer('"VERY HAPPY"', labels)).toBe('Very Happy')
        expect(matchEmotionAnswer('{"emotion":"Very Happy"}', labels)).toBe('Very Happy')
        expect(matchEmotionAnswer('{"emotion":"very happy"}', labels)).toBe('Very Happy')
        expect(matchEmotionAnswer('嬉しい。', labels)).toBe('嬉しい')
        expect(matchEmotionAnswer('I pick: sad', labels)).toBe('sad')
    })

    test('a thought before the answer is not read', () => {
        expect(matchEmotionAnswer('<think>Maybe sad?</think>\nVery Happy', labels)).toBe('Very Happy')
        expect(matchEmotionAnswer(withThoughts('sad', '{"emotion":"嬉しい"}'), labels)).toBe('嬉しい')
    })

    test('a label inside a longer word does not match, and two matches give null', () => {
        expect(matchEmotionAnswer('unhappy', ['happy'])).toBeNull()
        expect(matchEmotionAnswer('happy or sad', ['happy', 'sad'])).toBeNull()
        expect(matchEmotionAnswer('happy', ['Happy', 'HAPPY'])).toBeNull()
        expect(matchEmotionAnswer('very happy indeed', ['happy', 'very happy'])).toBeNull()
        expect(matchEmotionAnswer('very happy', ['happy', 'very happy'])).toBe('very happy')
    })

    test('an exact label wins, and a label of symbols alone matches only exactly', () => {
        expect(matchEmotionAnswer('Happy', ['happy', 'Happy'])).toBe('Happy')
        expect(matchEmotionAnswer('😀', ['😀', '😢'])).toBe('😀')
        expect(matchEmotionAnswer('I feel 😀', ['😀', 'sad'])).toBeNull()
        expect(matchEmotionAnswer('(sad)', ['😀', 'sad'])).toBe('sad')
    })

    test('nothing, a foreign word or a JSON answer without a string label gives null', () => {
        for (const answer of ['', '   ', 'angry', '{"emotion":3}', '{"other":"sad"}', '<think>sad</think>']) {
            expect(matchEmotionAnswer(answer, labels)).toBeNull()
        }
    })
})
