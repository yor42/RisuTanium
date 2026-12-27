/**
 * T-1c': the key-to-text mapper. NEW (no pre-fix base): its value is the mutants it kills, UM5 (`refusal.deleting` shows the
 * gone text), UM5b (a bound is printed instead of the param given) and UM14 (a bound fallback hides a dropped param). The
 * params are synthetic values distinct from every exported bound, so a mapper that prints a constant fails.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { language } from '../../../lang'
import { memoryNoticeText } from '../memory/memoryNotice'
import type { RefusalKey } from '../memory/memoryRefusalKey'

const text = language.utility.memory

const ALL_KEYS: readonly RefusalKey[] = [
    'newerContainer', 'newerLegacyChoice', 'refusal.deleting', 'refusal.failed', 'refusal.assistantGone', 'refusal.assistantNewer',
    'refusal.noteGone', 'refusal.noteNewer', 'refusal.fullNotes', 'refusal.fullSize', 'refusal.fullLeftOut', 'noteTooLong', 'recallNewer', 'recallInvalid', 'recallTooSmall',
    'legacyNotAsked',
]

const SYNTHETIC: Record<string, number> = { max: 7, kb: 3, def: 5, min: 2 }
const PARAMS: Partial<Record<RefusalKey, Record<string, number>>> = {
    'refusal.fullNotes': { max: SYNTHETIC.max },
    'refusal.fullSize': { kb: SYNTHETIC.kb },
    'refusal.fullLeftOut': { max: SYNTHETIC.max },
    noteTooLong: { max: SYNTHETIC.max },
    recallNewer: { def: SYNTHETIC.def },
    recallInvalid: { min: SYNTHETIC.min, max: 9 },
    recallTooSmall: { min: SYNTHETIC.min },
}

let errors: ReturnType<typeof vi.spyOn>
beforeEach(() => {
    errors = vi.spyOn(console, 'error').mockImplementation(() => undefined)
})
afterEach(() => {
    errors.mockRestore()
})

describe('memoryNoticeText', () => {
    test('every RefusalKey maps to its text, without placeholders, undefined or NaN', () => {
        const expected: Record<RefusalKey, string> = {
            newerContainer: text.newerContainer,
            newerLegacyChoice: text.newerLegacyChoice,
            casualNewer: text.casualNewer,
            'refusal.deleting': text.refusal.deleting,
            'refusal.failed': text.refusal.failed,
            'refusal.assistantGone': text.refusal.assistantGone,
            'refusal.assistantNewer': text.refusal.assistantNewer,
            'refusal.noteGone': text.refusal.noteGone,
            'refusal.noteNewer': text.refusal.noteNewer,
            'refusal.fullNotes': text.refusal.fullNotes(7),
            'refusal.fullSize': text.refusal.fullSize(3),
            'refusal.fullLeftOut': text.refusal.fullLeftOut(7),
            noteTooLong: text.noteTooLong(7),
            recallNewer: text.recallNewer(5),
            recallInvalid: text.recallInvalid(2, 9),
            recallTooSmall: text.recallTooSmall(2),
            legacyNotAsked: text.legacyNotAsked,
        }
        for (const key of ALL_KEYS) {
            const shown = memoryNoticeText({ key, params: PARAMS[key] })
            expect(shown, key).toBe(expected[key])
            expect(shown, key).not.toMatch(/[{}]|undefined|NaN/)
        }
        expect(errors).not.toHaveBeenCalled()
    })

    test('UM5: the deleting text differs from the gone text', () => {
        expect(memoryNoticeText({ key: 'refusal.deleting' })).not.toBe(memoryNoticeText({ key: 'refusal.assistantGone' }))
    })

    test('UM5b: the digits of the given params appear, not the exported bounds', () => {
        expect(memoryNoticeText({ key: 'refusal.fullNotes', params: { max: 7 } })).toContain('7')
        expect(memoryNoticeText({ key: 'refusal.fullNotes', params: { max: 7 } })).not.toContain('500')
        expect(memoryNoticeText({ key: 'refusal.fullSize', params: { kb: 3 } })).toContain('3 KB')
        expect(memoryNoticeText({ key: 'noteTooLong', params: { max: 7 } })).toContain('7')
        expect(memoryNoticeText({ key: 'refusal.fullLeftOut', params: { max: 7 } })).toContain('Up to 7 messages')
        expect(memoryNoticeText({ key: 'recallNewer', params: { def: 5 } })).toContain('5')
        expect(memoryNoticeText({ key: 'recallInvalid', params: { min: 2, max: 9 } })).toContain('2 to 9')
    })

    test('UM14: a param-taking key with a missing or NaN param shows refusal.failed and logs once', () => {
        const cases: Array<{ key: RefusalKey, params?: Record<string, number> }> = [
            { key: 'refusal.fullNotes' },
            { key: 'refusal.fullSize', params: {} },
            { key: 'refusal.fullLeftOut', params: { kb: 3 } },
            { key: 'noteTooLong', params: { max: Number.NaN } },
            { key: 'recallNewer', params: { other: 8 } },
        ]
        for (const notice of cases) {
            errors.mockClear()
            expect(memoryNoticeText(notice), notice.key).toBe(text.refusal.failed)
            expect(errors, notice.key).toHaveBeenCalledTimes(1)
        }
        errors.mockClear()
        expect(memoryNoticeText({ key: 'recallInvalid', params: { min: 2 } })).toBe(text.refusal.failed)
        expect(errors).toHaveBeenCalledTimes(1)
    })

    test('a null key shows nothing', () => {
        expect(memoryNoticeText({ key: null })).toBe('')
    })
})
