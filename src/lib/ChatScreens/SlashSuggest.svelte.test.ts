// @vitest-environment jsdom
/**
 * The REAL `SlashSuggest.svelte` mounted on its own over a plain textarea: the listbox structure
 * (T2.4 roles and parts), the key handler's return value (the composer returns early only when it
 * is true), and the accept callback (a composer writes through it, never the component).
 *
 * Test kinds: every row fails on the base for want of the component file.
 */
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeAll, describe, expect, test, vi } from 'vitest'

vi.mock('../../lang', async () => {
    const { languageEnglish } = await import('../../lang/en')
    return { language: { ...languageEnglish } }
})
vi.mock(import('../../ts/alert'), () => ({
    alertInput: vi.fn(),
    alertMd: vi.fn(),
    alertNormal: vi.fn(),
    alertSelect: vi.fn(),
}) as unknown as typeof import('../../ts/alert'))
vi.mock(import('../../ts/process/tts'), () => ({ sayTTS: vi.fn() }) as unknown as typeof import('../../ts/process/tts'))
vi.mock(import('../../ts/parser/parser.svelte'), () => ({
    risuChatParser: vi.fn((text: string) => text),
}) as unknown as typeof import('../../ts/parser/parser.svelte'))
vi.mock(import('../../ts/process/index.svelte'), () => ({
    doingChat: { subscribe: (run: (value: boolean) => void) => { run(false); return () => {} } },
    sendChat: vi.fn(),
}) as unknown as typeof import('../../ts/process/index.svelte'))
vi.mock(import('../../ts/process/lorebook.svelte'), () => ({ loadLoreBookV3Prompt: vi.fn() }) as unknown as typeof import('../../ts/process/lorebook.svelte'))
vi.mock(import('../../ts/process/triggers'), () => ({ runTrigger: vi.fn() }) as unknown as typeof import('../../ts/process/triggers'))
vi.mock(import('../../ts/process/generationOwnership.svelte'), () => ({
    isComposerWindowOpen: vi.fn(() => false),
    composerWindowFor: vi.fn(() => false),
}) as unknown as typeof import('../../ts/process/generationOwnership.svelte'))
vi.mock(import('../../ts/stores.svelte'), () => ({
    get DBState() { return { db: { characters: [] } } },
    selectedCharID: { subscribe: (run: (value: number) => void) => { run(0); return () => {} } },
}) as unknown as typeof import('../../ts/stores.svelte'))
vi.mock(import('../../ts/storage/database.svelte'), () => ({
    getDatabase: vi.fn(() => ({ characters: [] })),
    getCurrentCharacter: vi.fn(),
    getCurrentChat: vi.fn(),
    setDatabase: vi.fn(),
}) as unknown as typeof import('../../ts/storage/database.svelte'))

import SlashSuggest from './SlashSuggest.svelte'

// The dynamic imports of the composer and its slash engine can exceed the default hook timeout when many files run in parallel.
beforeAll(async () => {
    await import('../../ts/process/slashSuggest')
    await import('../../ts/process/modules')
    await import('../../ts/process/chatOrigin')
}, 60_000)

let app: ReturnType<typeof mount> | null = null
let host: HTMLElement | null = null
afterEach(async () => {
    if (app) await unmount(app)
    host?.remove()
    app = null; host = null
})

async function mountList(text: string, extra: { locked?: boolean, onaccept?: (text: string, caret: number) => void, sources?: Record<string, () => string[]>, chats?: unknown[] } = {}) {
    host = document.createElement('div')
    document.body.appendChild(host)
    const area = document.createElement('textarea')
    host.appendChild(area)
    area.focus()
    area.value = text
    area.setSelectionRange(text.length, text.length)
    const props = $state({ open: false, activeId: undefined as string | undefined })
    let handle: { handleKey: (event: KeyboardEvent) => boolean } | undefined
    app = mount(SlashSuggest, {
        target: host,
        props: {
            area, text, locked: extra.locked ?? false, surface: 'chat', owner: { type: 'character', triggerscript: [], chats: extra.chats as never }, origin: null, sources: extra.sources ?? {}, listId: 'list-1',
            onaccept: extra.onaccept ?? (() => {}),
            get open() { return props.open }, set open(value: boolean) { props.open = value },
            get activeId() { return props.activeId }, set activeId(value: string | undefined) { props.activeId = value },
        },
    })
    handle = app as unknown as { handleKey: (event: KeyboardEvent) => boolean }
    // The list loads its engine the first time the draft holds a slash.
    await new Promise((resolve) => setTimeout(resolve, 0))
    flushSync()
    return { host, area, props, handle }
}

describe('SlashSuggest on its own', () => {
    test('T2.4 renders a listbox of options with the data-parts and reports open and the active id', async () => {
        const { host: node, props } = await mountList('/ech')
        const list = node.querySelector('[role="listbox"]')!
        expect(list.id).toBe('list-1')
        expect(node.querySelector('[data-part="chat-slash-list"]')).not.toBeNull()
        const option = node.querySelector('[data-part="chat-slash-option"]')!
        expect(option.getAttribute('role')).toBe('option')
        expect(option.getAttribute('aria-selected')).toBe('true')
        expect(option.querySelector('[data-part="chat-slash-name"]')?.textContent).toBe('/echo')
        expect(node.querySelector('[data-part="chat-slash-count"]')?.getAttribute('aria-live')).toBe('polite')
        expect(props.open).toBe(true)
        expect(props.activeId).toBe(option.id)
    })

    test('T2.6 a locked draft renders nothing', async () => {
        const { host: node, props } = await mountList('/ech', { locked: true })
        expect(node.querySelector('[data-part="chat-slash-list"]')).toBeNull()
        expect(props.open).toBe(false)
    })

    test('a tap accepts through onaccept with the new draft and caret', async () => {
        const onaccept = vi.fn()
        const { host: node } = await mountList('/ech', { onaccept })
        node.querySelector<HTMLElement>('[data-part="chat-slash-option"]')!.click()
        expect(onaccept).toHaveBeenCalledWith('/echo ', 6)
    })

    test('handleKey returns true only for the keys it takes', async () => {
        const { handle } = await mountList('/ech')
        const key = (init: KeyboardEventInit) => new KeyboardEvent('keydown', { cancelable: true, ...init })
        const instance = handle as unknown as { handleKey: (event: KeyboardEvent) => boolean }
        expect(instance.handleKey(key({ key: 'a' }))).toBe(false)
        expect(instance.handleKey(key({ key: 'Enter', shiftKey: true }))).toBe(false)
        expect(instance.handleKey(key({ key: 'Enter', isComposing: true }))).toBe(false)
        expect(instance.handleKey(key({ key: 'ArrowDown' }))).toBe(true)
    })

    test('T3b.19 /chat lists the owner chats by name, leaving out a chat in storage and a name that holds a quote', async () => {
        const { coldStorageHeader } = await import('../../ts/process/coldstorageData')
        const chats = [
            { name: 'Alpha one', message: [] },
            { name: 'Gone', message: [{ data: `${coldStorageHeader}x` }] },
            { name: 'Say "hi"', message: [] },
            { name: 'Beta', message: [] },
        ]
        const { host: node } = await mountList('/chat ', { chats })
        const labels = [...node.querySelectorAll('[data-part="chat-slash-name"]')].map((item) => item.textContent)
        expect(labels).toEqual(['Alpha one', 'Beta'])
    })

    test('T3b.19 accepting a persona name with a space writes it inside quotes', async () => {
        const onaccept = vi.fn()
        const { host: node } = await mountList('/persona ', { onaccept, sources: { persona: () => ['Ann B'] } })
        node.querySelector<HTMLElement>('[data-part="chat-slash-option"]')!.click()
        expect(onaccept).toHaveBeenCalledWith('/persona "Ann B"', 16)
    })
})
