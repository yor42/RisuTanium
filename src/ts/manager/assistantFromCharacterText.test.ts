// @vitest-environment jsdom

/**
 * The words of the create-from-a-character flow (#2366 UI stage): one text per refusal and per skip reason, silence for an
 * aborted create. All are diagnostic tests of a new module.
 *
 * REAL: the text module, `assistantRefusalText` and `en.ts`. MOCKED: `stores.svelte` (the limit text counts unreadable records).
 */
import { describe, expect, test, vi } from 'vitest'

vi.mock('../stores.svelte', () => ({ DBState: { db: { utilityAssistants: [] } }, selIdState: { selId: -1 } }))

import { language } from '../../lang'
import { formatByteLimit } from '../../lang/formatByteLimit'
import { SOURCE_MAX_BYTES } from '../process/utility/assistants/assistantImages'
import type { SnapshotRefusal, SnapshotSkipReason } from '../process/utility/assistants/assistantSnapshotCreate'
import { fromCharacterRefusalText, skipReasonText } from './assistantFromCharacterText'

const text = language.utility.manager

describe('fromCharacterRefusalText', () => {
    test('every refusal has its own words, and an aborted create shows nothing', () => {
        expect(fromCharacterRefusalText('container')).toBe(text.refusalContainer)
        expect(fromCharacterRefusalText('limit')).toBe(text.refusalLimit(100, 0))
        expect(fromCharacterRefusalText('preset-gone')).toBe(text.refusalPresetGone)
        expect(fromCharacterRefusalText('state-limit')).toBe(text.images.stateLimit(16))
        expect(fromCharacterRefusalText('bad-name')).toBe(text.fromCharacter.refusalBadName)
        expect(fromCharacterRefusalText('bad-key')).toBe(text.fromCharacter.refusalSaveFailed)
        expect(fromCharacterRefusalText('save-failed')).toBe(text.fromCharacter.refusalSaveFailed)
        expect(fromCharacterRefusalText('aborted')).toBeNull()
    })

    test('a bad name is not worded as a failed save', () => {
        expect(fromCharacterRefusalText('bad-name')).not.toBe(fromCharacterRefusalText('save-failed'))
    })

    test('the refusals the engine can return are all worded or silent', () => {
        const all: SnapshotRefusal[] = ['container', 'limit', 'preset-gone', 'bad-name', 'state-limit', 'bad-key', 'save-failed', 'aborted']
        for (const reason of all) {
            const words = fromCharacterRefusalText(reason)
            expect(words === null ? reason === 'aborted' : words.length > 0).toBe(true)
        }
    })
})

describe('skipReasonText', () => {
    test('every skip reason has its own words, the size one naming the limit', () => {
        const reasons: SnapshotSkipReason[] = ['missing', 'bad-key', 'source-too-large', 'unsupported', 'too-many-pixels', 'animated-too-large', 'undecodable']
        const words = reasons.map((reason) => skipReasonText(reason))
        expect(new Set(words).size).toBe(reasons.length)
        expect(skipReasonText('source-too-large')).toBe(text.fromCharacter.skip.sourceTooLarge(formatByteLimit(SOURCE_MAX_BYTES)))
        expect(skipReasonText('missing')).toBe(text.fromCharacter.skip.missing)
    })
})
