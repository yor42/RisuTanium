// @vitest-environment jsdom

/**
 * Slash stage S5, the custom command rows of the autocomplete (T5.18 suggest, T5.23, T5.30): active customs follow the
 * built-ins they rank with, carry their string description, and are never listed on the utility surface. The list is
 * given the customs as `activeCustoms` returns them, so the rows below read stored data through the real model.
 */

import { flushSync, mount, unmount } from 'svelte'
import { afterEach, describe, expect, test, vi } from 'vitest'

const store = vi.hoisted(() => ({ db: { characters: [] } as Record<string, unknown> }))

vi.mock('../../../lang', async () => {
    const { languageEnglish } = await import('../../../lang/en')
    return { language: { ...languageEnglish } }
})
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
    get DBState() { return store },
    selectedCharID: { subscribe: (run: (value: number) => void) => { run(0); return () => {} } },
}) as unknown as typeof import('../../stores.svelte'))
vi.mock(import('../../storage/database.svelte'), () => ({
    getDatabase: vi.fn(() => ({ characters: [] })),
    getCurrentCharacter: vi.fn(),
    getCurrentChat: vi.fn(),
    setDatabase: vi.fn(),
}) as unknown as typeof import('../../storage/database.svelte'))

import SlashSuggest from '../../../lib/ChatScreens/SlashSuggest.svelte'
import { activeCustoms } from '../customCommands'
import { acceptItem, suggest, SLASH_SUGGEST_LIMIT, type SlashCustomRow } from '../slashSuggest'

function record(name: string, extra: Record<string, unknown> = {}): Record<string, unknown> {
    return { v: 1, name, expansion: 'hello', ...extra }
}

function rowsOf(stored: unknown, surface: 'chat' | 'utility' = 'chat'): SlashCustomRow[] {
    return activeCustoms(stored, surface).flatMap((view) => view.name === null ? [] : [{ name: view.name, description: view.description }])
}

function list(text: string, customs: readonly SlashCustomRow[], surface: 'chat' | 'utility' = 'chat') {
    return suggest(text, text.length, surface, {}, false, customs)
}

describe('suggest: custom rows (T5.23)', () => {
    test('a custom follows the built-ins it ranks with and shows its string description', () => {
        const customs = rowsOf([record('mycmd', { description: 'Does my thing' })])
        const result = list('/mycm', customs)!
        expect(result.items.map((item) => item.key)).toEqual(['custom:mycmd'])
        expect(result.items[0]).toMatchObject({ label: '/mycmd', insert: '/mycmd', descKey: null, desc: 'Does my thing', argSource: null, kind: 'command' })
    })

    test('a non-string description shows no text', () => {
        const customs = rowsOf([record('mycmd', { description: 42 })])
        expect(customs).toEqual([{ name: 'mycmd', description: null }])
        expect(list('/mycmd', customs)!.items[0].desc).toBeNull()
    })

    test('a custom with a utility-only surface is not listed (T5.18)', () => {
        const stored = [record('mycmd', { surfaces: ['utility'] })]
        expect(rowsOf(stored)).toEqual([])
        expect(list('/mycmd', rowsOf(stored))).toBeNull()
    })

    test('the utility surface lists no custom even when one is passed (M5.38)', () => {
        const customs = rowsOf([record('mycmd')])
        expect(list('/mycmd', customs, 'utility')).toBeNull()
        expect(list('/mycmd', customs, 'chat')!.items.map((item) => item.key)).toEqual(['custom:mycmd'])
    })

    test('an inactive custom (built-in name, later duplicate, unreadable) is not listed', () => {
        const stored = [record('send'), record('dup'), record('dup', { description: 'second' }), { v: 9, name: 'future', expansion: 'x' }, 'text']
        expect(rowsOf(stored).map((row) => row.name)).toEqual(['dup'])
        const keys = list('/dup', rowsOf(stored))!.items.map((item) => item.key)
        expect(keys.filter((key) => key.startsWith('custom:'))).toEqual(['custom:dup'])
    })

    test('a custom is a full name once typed, whatever its case', () => {
        const customs = rowsOf([record('mycmd')])
        expect(list('/mycmd', customs)!.fullName).toBe(true)
        expect(list('/MyCmd', customs)!.fullName).toBe(true)
        expect(list('/mycm', customs)!.fullName).toBe(false)
    })

    test('accepting a custom writes its name and the separating space', () => {
        const customs = rowsOf([record('mycmd')])
        const result = list('/myc', customs)!
        expect(acceptItem('/myc', result, result.items[0])).toEqual({ text: '/mycmd ', caret: 7 })
    })
})

describe('suggest: ranking with customs (T5.30)', () => {
    test('/se: the custom seance follows every rank-1 built-in (G4)', () => {
        const customs = rowsOf([record('seance')])
        const without = suggest('/se', 3, 'chat', {})!.items.map((item) => item.key)
        const keys = list('/se', customs)!.items.map((item) => item.key)
        const at = keys.indexOf('custom:seance')
        expect(at).toBeGreaterThan(0)
        // The built-ins of the same rank come first, in the order they had without the custom.
        expect(keys.slice(0, at)).toEqual(without.slice(0, at))
        expect(keys.slice(0, at).every((key) => key.startsWith('command:'))).toBe(true)
        expect(at).toBe(4)
    })

    test('/mu: the custom mute keeps the built-ins before it in their own order', () => {
        const customs = rowsOf([record('mute')])
        const without = suggest('/mu', 3, 'chat', {})!.items.map((item) => item.key)
        const keys = list('/mu', customs)!.items.map((item) => item.key)
        const at = keys.indexOf('custom:mute')
        expect(at).toBeGreaterThanOrEqual(0)
        expect(keys.slice(0, at)).toEqual(without.slice(0, at))
        expect(keys.filter((key) => key !== 'custom:mute')).toEqual(without.slice(0, keys.length - 1))
    })

    test('on an equal rank the built-in is listed first', () => {
        // The stored-data rules never admit a built-in name, but the list must still keep the built-in first.
        const keys = list('/send', [{ name: 'send', description: null }])!.items.map((item) => item.key)
        expect(keys.indexOf('custom:send')).toBeGreaterThan(keys.findIndex((key) => key.startsWith('command:')))
    })

    test('the cut at eight applies to the merged list', () => {
        const stored = Array.from({ length: 12 }, (_value, at) => record(`aa${String.fromCharCode(97 + at)}`))
        const keys = list('/aa', rowsOf(stored))!.items.map((item) => item.key)
        expect(keys).toHaveLength(SLASH_SUGGEST_LIMIT)
    })
})

describe('SlashSuggest component: custom rows read the live setting (T5.23 component)', () => {
    let app: ReturnType<typeof mount> | null = null
    let host: HTMLElement | null = null

    afterEach(async () => {
        if (app) await unmount(app)
        host?.remove()
        app = null
        host = null
        delete store.db.slashCommands
    })

    async function mountList(text: string, surface: 'chat' | 'utility' = 'chat'): Promise<HTMLElement> {
        host = document.createElement('div')
        document.body.appendChild(host)
        const area = document.createElement('textarea')
        host.appendChild(area)
        area.focus()
        area.value = text
        area.setSelectionRange(text.length, text.length)
        app = mount(SlashSuggest, {
            target: host,
            props: { area, text, locked: false, surface, owner: { type: 'character', triggerscript: [] }, origin: null, sources: {}, listId: 'list-1', onaccept: () => {} },
        })
        await new Promise((resolve) => setTimeout(resolve, 0))
        await vi.dynamicImportSettled()
        flushSync()
        return host
    }

    function names(node: HTMLElement): string[] {
        return [...node.querySelectorAll('[data-part="chat-slash-name"]')].map((item) => item.textContent ?? '')
    }

    test('an active custom is listed with its string description; inactive and non-string cases are not', async () => {
        store.db.slashCommands = [record('mycmd', { description: 'Does my thing' }), record('mynum', { description: 7 }), record('myquiet', { surfaces: ['utility'] }), record('send')]
        const node = await mountList('/my')
        expect(names(node)).toEqual(['/mycmd', '/mynum'])
        const options = [...node.querySelectorAll('[data-part="chat-slash-option"]')]
        expect(options[0].querySelector('[data-part="chat-slash-desc"]')?.textContent).toBe('Does my thing')
        expect(options[1].querySelector('[data-part="chat-slash-desc"]')).toBeNull()
    })

    test('the utility surface lists no custom', async () => {
        store.db.slashCommands = [record('mycmd')]
        const node = await mountList('/my', 'utility')
        expect(names(node)).toEqual([])
    })
})