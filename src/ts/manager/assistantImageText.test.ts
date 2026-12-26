import { describe, expect, test, vi } from 'vitest'
import { language } from '../../lang'
import { assistantImagePickText, type AssistantImageRefusalReason } from './assistantImageText'

vi.mock('../stores.svelte', () => ({ DBState: { db: { utilityAssistants: [] } }, selIdState: { selId: -1 } }))

const REASONS = [
    'container', 'absent', 'unreadable', 'preset-gone', 'limit', 'deleting',
    'bad-key', 'bad-name', 'state-limit',
    'source-too-large', 'unsupported', 'too-many-pixels', 'animated-too-large', 'undecodable', 'aborted',
    'save-failed',
] as const satisfies readonly AssistantImageRefusalReason[]

// Fails to compile when the union gains a reason the list above lacks.
type Missing = Exclude<AssistantImageRefusalReason, (typeof REASONS)[number]>
const noMissing: Missing extends never ? true : false = true

describe('assistantImagePickText', () => {
    test('the list names all 16 reasons and every one maps to defined text, aborted to none', () => {
        expect(noMissing).toBe(true)
        expect(new Set(REASONS).size).toBe(16)
        for (const reason of REASONS) {
            const text = assistantImagePickText(reason)
            if (reason === 'aborted') {
                expect(text).toBeNull()
            } else {
                expect(typeof text, reason).toBe('string')
                expect((text as string).length, reason).toBeGreaterThan(0)
            }
        }
    })

    test('exact text per image reason', () => {
        const t = language.utility.manager.images
        expect(assistantImagePickText('unreadable')).toBe(t.imageUnreadable)
        expect(assistantImagePickText('bad-key')).toBe(t.saveFailed)
        expect(assistantImagePickText('bad-name')).toBe(t.saveFailed)
        expect(assistantImagePickText('save-failed')).toBe(t.saveFailed)
        expect(assistantImagePickText('state-limit')).toBe('An assistant can have up to 16 status and emotion images. Remove one to add another.')
        expect(assistantImagePickText('source-too-large')).toBe('This file is too large. Use an image under 15 MB.')
        expect(assistantImagePickText('unsupported')).toBe(t.unsupported)
        expect(assistantImagePickText('too-many-pixels')).toBe(t.tooManyPixels)
        expect(assistantImagePickText('undecodable')).toBe(t.undecodable)
    })

    test('the manager refusals keep their existing text', () => {
        const m = language.utility.manager
        expect(assistantImagePickText('container')).toBe(m.refusalContainer)
        expect(assistantImagePickText('absent')).toBe(m.refusalAbsent)
        expect(assistantImagePickText('preset-gone')).toBe(m.refusalPresetGone)
        expect(assistantImagePickText('deleting')).toBe(m.refusalDeleting)
    })

    test('animated-too-large is the MC-13761 sentence exactly', () => {
        expect(assistantImagePickText('animated-too-large')).toBe('This animated image is too large. Use a smaller or shorter one, or a still image.')
    })
})
