// @vitest-environment happy-dom

/**
 * Slash stage S3b, the argument lists of /persona, /preset, /model and /chat (T3b.19): the values come from the
 * provider of their kind, a value with a space, `|` or `=` goes in inside one quote pair, and a name that holds a
 * quote is left out because it cannot be written back. A trigger name goes in as it is.
 */

import { describe, expect, test, vi } from 'vitest'

vi.mock(import('../../alert'), () => ({
    alertInput: vi.fn(),
    alertMd: vi.fn(),
    alertNormal: vi.fn(),
    alertSelect: vi.fn(),
}) as unknown as typeof import('../../alert'))
vi.mock(import('../tts'), () => ({ sayTTS: vi.fn() }) as unknown as typeof import('../tts'))
vi.mock(import('../../parser/parser.svelte'), () => ({
    risuChatParser: vi.fn((text: string) => text),
}) as unknown as typeof import('../../parser/parser.svelte'))
vi.mock(import('../index.svelte'), () => ({
    doingChat: { subscribe: (run: (value: boolean) => void) => { run(false); return () => {} } },
    sendChat: vi.fn(),
}) as unknown as typeof import('../index.svelte'))
vi.mock(import('../lorebook.svelte'), () => ({ loadLoreBookV3Prompt: vi.fn() }) as unknown as typeof import('../lorebook.svelte'))
vi.mock(import('../triggers'), () => ({ runTrigger: vi.fn() }) as unknown as typeof import('../triggers'))
vi.mock(import('../generationOwnership.svelte'), () => ({
    isComposerWindowOpen: vi.fn(() => false),
    composerWindowFor: vi.fn(() => false),
}) as unknown as typeof import('../generationOwnership.svelte'))
vi.mock(import('../../stores.svelte'), () => ({
    get DBState() { return { db: { characters: [] } } },
    selectedCharID: { subscribe: (run: (value: number) => void) => { run(0); return () => {} } },
}) as unknown as typeof import('../../stores.svelte'))
vi.mock(import('../../storage/database.svelte'), () => ({
    getDatabase: vi.fn(() => ({ characters: [] })),
    getCurrentCharacter: vi.fn(),
    getCurrentChat: vi.fn(),
    setDatabase: vi.fn(),
}) as unknown as typeof import('../../storage/database.svelte'))

import { acceptItem, suggest } from '../slashSuggest'

const names = ['My P', 'a|b', 'x=y', 'plain', 'say "hi"']
const sources = {
    persona: () => names,
    preset: () => names,
    model: () => names,
    chat: () => names,
    trigger: () => ['two words'],
}

function offered(text: string): string[] {
    return suggest(text, text.length, 'chat', sources)?.items.map((item) => item.insert) ?? []
}

describe('suggest: name arguments (T3b.19)', () => {
    test.each(['/persona ', '/preset ', '/model ', '/chat '])('reproducer: %s lists the names, quoting those that need it and leaving out a name with a quote', (prefix) => {
        expect(offered(prefix)).toEqual(['"My P"', '"a|b"', '"x=y"', 'plain'])
    })

    test('reproducer: accepting a quoted value writes the quote pair into the draft', () => {
        const result = suggest('/persona My', 11, 'chat', sources)!
        const item = result.items.find((candidate) => candidate.label === 'My P')!
        expect(acceptItem('/persona My', result, item).text).toBe('/persona "My P"')
    })

    test('reproducer: a query filters by the unquoted name', () => {
        expect(offered('/chat a|')).toEqual([])
        expect(offered('/chat pla')).toEqual(['plain'])
    })

    test('guard: /trigger values are not quoted', () => {
        expect(suggest('/trigger ', 9, 'chat', sources)?.items.map((item) => item.insert)).toEqual(['two words'])
    })

    test('guard: a kind with no provider lists nothing', () => {
        expect(suggest('/chat ', 6, 'chat', {})).toBeNull()
    })
})
