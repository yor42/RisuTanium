import { describe, expect, test } from 'vitest'
import { assembleCompactionPrompt, assembleUtilityPrompt, COMPACTION_INSTRUCTIONS, SUMMARY_PREFIX } from '../utilityPrompt'

describe('assembleCompactionPrompt (golden)', () => {
    test('without a previous summary: the instructions, then the labelled transcript', () => {
        expect(assembleCompactionPrompt(null, [
            { role: 'user', content: 'Fix the build.' },
            { role: 'assistant', content: 'Done.' },
        ])).toEqual([
            { role: 'system', content: COMPACTION_INSTRUCTIONS },
            { role: 'user', content: 'User: Fix the build.\n\nAssistant: Done.' },
        ])
    })

    test('a previous summary comes first, folded in', () => {
        expect(assembleCompactionPrompt('Earlier we chose Vite.', [{ role: 'user', content: 'Next?' }])[1]).toEqual({
            role: 'user',
            content: 'Earlier summary:\nEarlier we chose Vite.\n\nUser: Next?',
        })
    })

    test('stopped and failed assistant turns are labelled', () => {
        expect(assembleCompactionPrompt(null, [
            { role: 'user', content: 'a' },
            { role: 'assistant', content: 'partial', state: 'stopped' },
            { role: 'user', content: 'b' },
            { role: 'assistant', content: '', state: 'failed', error: 'timeout' },
        ])[1].content).toBe('User: a\n\nAssistant (stopped): partial\n\nUser: b\n\nAssistant (failed: timeout): ')
    })

    test('the instruction text is fixed English', () => {
        expect(COMPACTION_INSTRUCTIONS).toBe('Summarize the conversation below so it can be continued later. Keep the facts, decisions, open tasks, names and file paths that matter for continuing. Write plain text with no preamble.')
        expect(SUMMARY_PREFIX).toBe('Summary of the earlier part of this conversation:')
    })
})

describe('assembleUtilityPrompt with a summary', () => {
    const preset = { instructions: 'Be brief.' }
    const turns = [{ role: 'user' as const, content: 'hi' }]

    test('the summary is a second system message right after the first', () => {
        expect(assembleUtilityPrompt(preset, turns, 'WS', 'S')).toEqual([
            { role: 'system', content: 'Be brief.\n\nWS' },
            { role: 'system', content: `${SUMMARY_PREFIX}\nS` },
            { role: 'user', content: 'hi' },
        ])
    })

    test('with no first system message the summary comes first', () => {
        expect(assembleUtilityPrompt({ instructions: ' ' }, turns, '', 'S')[0]).toEqual({ role: 'system', content: `${SUMMARY_PREFIX}\nS` })
    })

    test('without a summary the output is what it was before', () => {
        expect(assembleUtilityPrompt(preset, turns, 'WS')).toEqual([
            { role: 'system', content: 'Be brief.\n\nWS' },
            { role: 'user', content: 'hi' },
        ])
    })
})
