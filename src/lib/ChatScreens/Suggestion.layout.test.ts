import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'

const css = readFileSync('src/styles.css', 'utf8')
const markup = readFileSync('src/lib/ChatScreens/Suggestion.svelte', 'utf8')

describe('auto-suggest quote styling and layout', () => {
    test('regression reproducer: suggestion text takes the chat quote and blockquote colors', () => {
        for (const kind of ['quote1', 'quote2', 'blockquote1', 'blockquote2']) {
            expect(css).toContain(`.suggestion-text mark[risu-mark="${kind}"] {`)
        }
    })

    test('regression reproducer: each suggestion is a full-width row that wraps long text', () => {
        expect(markup).toContain('suggestion-text')
        expect(markup).toContain('wrap-anywhere')
        expect(markup).toContain('flex-col')
    })
})
