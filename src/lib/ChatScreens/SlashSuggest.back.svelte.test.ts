// @vitest-environment jsdom
/**
 * Back on the slash command list: it does what Escape does, the field keeps its focus and the chat stays; the press
 * after that leaves it. A sidebar that covers the chat closes first. The real list and Back registry run.
 */
import { flushSync, mount, unmount } from 'svelte'
import { get } from 'svelte/store'
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'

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
vi.mock(import('../../ts/stores.svelte'), async () => {
    const { writable: store } = await import('svelte/store')
    return {
        get DBState() { return { db: { characters: [] } } },
        selectedCharID: store(0), DynamicGUI: store(false), sideBarStore: store(false), alertStore: store({ type: 'none', msg: '' }),
    } as unknown as typeof import('../../ts/stores.svelte')
})
vi.mock(import('../../ts/storage/database.svelte'), () => ({
    getDatabase: vi.fn(() => ({ characters: [] })),
    getCurrentCharacter: vi.fn(),
    getCurrentChat: vi.fn(),
    setDatabase: vi.fn(),
}) as unknown as typeof import('../../ts/storage/database.svelte'))

import SlashSuggest from './SlashSuggest.svelte'
import { dispatchLayers, openLayerCount, registerBackHandler, resetBackHandlersForTests } from '../../ts/backHandlers'
import { registerChatLeaveBack } from '../../ts/chatLeaveBack'
import { DynamicGUI, selectedCharID, sideBarStore } from '../../ts/stores.svelte'

beforeAll(async () => {
    await import('../../ts/process/slashSuggest')
    await import('../../ts/process/modules')
    await import('../../ts/process/chatOrigin')
}, 60_000)

/** Stands in for the sidebar's own handler: registered before the layers, as the mounted backdrop's is. */
function registerSidebar(): void {
    registerBackHandler(() => {
        if (!get(sideBarStore)) return false
        sideBarStore.set(false)
        return true
    }, () => get(sideBarStore))
}

function coverChat(): void {
    DynamicGUI.set(true)
    sideBarStore.set(true)
    flushSync()
}

let app: ReturnType<typeof mount> | null = null
let host: HTMLElement | null = null

beforeEach(() => {
    selectedCharID.set(0)
    DynamicGUI.set(false)
    sideBarStore.set(false)
    registerChatLeaveBack()
    registerSidebar()
})

afterEach(async () => {
    if (app) await unmount(app)
    host?.remove()
    app = null
    host = null
    resetBackHandlersForTests()
})

async function showList(): Promise<{ host: HTMLElement, area: HTMLTextAreaElement }> {
    host = document.createElement('div')
    document.body.appendChild(host)
    const area = document.createElement('textarea')
    host.appendChild(area)
    area.focus()
    area.value = '/'
    area.setSelectionRange(1, 1)
    app = mount(SlashSuggest, {
        target: host,
        props: { area, text: '/', locked: false, surface: 'chat', owner: { type: 'character', triggerscript: [] }, origin: null, listId: 'list-1', onaccept: () => {} },
    })
    await vi.waitFor(() => {
        flushSync()
        expect(host!.querySelector('[data-part="chat-slash-list"]')).not.toBeNull()
    })
    return { host, area }
}

const listed = () => host!.querySelector('[data-part="chat-slash-list"]') !== null

function back(): boolean {
    const taken = dispatchLayers()
    flushSync()
    return taken
}

describe('the slash list and Back', () => {
    test('closes the list, keeps the focus and the chat, and the next press leaves it', async () => {
        const { area } = await showList()
        expect(back()).toBe(true)
        expect(listed()).toBe(false)
        expect(document.activeElement).toBe(area)
        expect(get(selectedCharID)).toBe(0)
        expect(back()).toBe(true)
        expect(get(selectedCharID)).toBe(-1)
    })

    test('closes a sidebar that covers the chat before the list under it', async () => {
        await showList()
        coverChat()
        back()
        expect(get(sideBarStore)).toBe(false)
        expect(listed()).toBe(true)
        back()
        expect(listed()).toBe(false)
    })

    test('a list that is closed leaves no registration', async () => {
        await showList()
        expect(openLayerCount()).toBe(2)
        back()
        expect(openLayerCount()).toBe(1)
    })
})
