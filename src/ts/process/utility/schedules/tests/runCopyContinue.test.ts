/** The words of a run that went on: the line of its state, and of why no reply followed. */
import { describe, expect, test } from 'vitest'
import { language } from 'src/lang'
import { pausedThenText, pauseStateText } from '../runCopy'

describe('the words of a run that went on', () => {
    test.each<[string, { d: string }, boolean]>([
        ['allowed', { d: 'once' }, false],
        ['allowed, past the time limit', { d: 'once' }, true],
        ['denied', { d: 'deny' }, false],
    ])('says it is continuing when it was %s', (_label, answer, expired) => {
        expect(pauseStateText({ state: 'continuing', answer, expired, expires: 1 })).toBe(language.scheduledRuns.pauseContinuing)
    })

    test('keeps the lines of the other states', () => {
        expect(pauseStateText({ state: 'answered', answer: { d: 'deny' }, expired: false, expires: 1 })).toBe(language.scheduledRuns.pauseDenied)
        expect(pauseStateText({ state: 'resuming', answer: { d: 'once' }, expired: false, expires: 1 })).toBe(language.scheduledRuns.pauseAllowed)
    })

    test('every reason has a line', () => {
        for (const reason of ['timeout', 'interrupted', 'cap-tokens', 'stopped', 'rounds', 'tool-errors', 'provider-error', 'request-failed', 'empty-reply', 'conversation-cap', 'conversation-full', 'not-delivered']) {
            expect(pausedThenText(reason)).not.toBe('')
        }
    })
})
