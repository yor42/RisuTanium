// @vitest-environment happy-dom

/**
 * Slash stage S3a, the autocomplete dimming (T3a.11): `/reroll` and `/continue` list with the busy reason
 * only while a generation holds the chat; every other command, and an idle chat, list with no reason.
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

import { suggest } from '../slashSuggest'

// The list shows at most eight rows, so each command is read through its own name.
const reasonsOf = (names: string[], busy: boolean) =>
    Object.fromEntries(names.map((name) => [name, suggest(name, name.length, 'chat', {}, busy)?.items.find((item) => item.label === name)?.reason]))

describe('suggest: busy dimming (T3a.11)', () => {
    test('reproducer: busy dims /reroll and /continue with the busy reason', () => {
        const reasons = reasonsOf(['/reroll', '/continue', '/memory', '/persona', '/preset', '/model'], true)
        expect(reasons['/reroll']).toBe('slashReasonBusy')
        expect(reasons['/continue']).toBe('slashReasonBusy')
    })

    test('guard: idle lists them with no reason', () => {
        const reasons = reasonsOf(['/reroll', '/continue'], false)
        expect(reasons['/reroll']).toBeNull()
        expect(reasons['/continue']).toBeNull()
    })

    test('guard: busy leaves the other new commands undimmed', () => {
        const reasons = reasonsOf(['/reroll', '/continue', '/memory', '/persona', '/preset', '/model'], true)
        for (const name of ['/memory', '/persona', '/preset', '/model']) expect(reasons[name]).toBeNull()
    })
})
