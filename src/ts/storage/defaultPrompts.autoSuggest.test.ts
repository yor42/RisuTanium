import { describe, expect, test } from 'vitest'
import { defaultAutoSuggestPrompt } from './defaultPrompts'

describe('default auto-suggest prompt', () => {
    test('regression reproducer: asks for the conversation language, never English only', () => {
        expect(defaultAutoSuggestPrompt).not.toContain('English only')
        expect(defaultAutoSuggestPrompt.match(/in the language of the conversation only/g)).toHaveLength(2)
    })
})
