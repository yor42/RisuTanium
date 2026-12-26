// @vitest-environment happy-dom

/**
 * "Open as plain text" in a chat row's menu of the new shell's sidebar: the real `ShellSidebar.svelte` and row menu
 * open the plain view for the chat of that row, and switch no chat themselves.
 */
import { flushSync, mount, unmount } from 'svelte'
import { get, writable } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Chat, Database } from '../../../ts/storage/database.svelte'

vi.mock('localforage', () => ({
    default: {
        createInstance: () => ({
            getItem: vi.fn(async () => null),
            setItem: vi.fn(async () => {}),
            removeItem: vi.fn(async () => {}),
        }),
    },
}))

const mocks = vi.hoisted(() => ({
    changeChat: vi.fn(),
    changeChar: vi.fn(),
    exportAllChats: vi.fn(),
    importChat: vi.fn(),
    alertNormal: vi.fn(),
    openPlain: vi.fn(),
}))

vi.mock(import('src/ts/stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    const selectedCharID = writable(-1)
    const selIdState = $state({ selId: -1 })
    selectedCharID.subscribe((v) => { selIdState.selId = v })
    return {
        DBState: state,
        selectedCharID,
        selIdState,
        DynamicGUI: writable(false),
        sideBarClosing: writable(false),
        sideBarStore: writable(true),
        settingsOpen: writable(false),
        PlaygroundStore: writable(0),
        OpenRealmStore: writable(false),
        bookmarkListOpen: writable(false),
        alertStore: writable({ type: 'none', msg: '' }),
        additionalHamburgerMenu: [],
    } as unknown as typeof import('src/ts/stores.svelte')
})

vi.mock(import('src/ts/globalApi.svelte'), async () => {
    const { DBState, selIdState } = await import('src/ts/stores.svelte')
    return {
        changeChatTo: (i: number) => {
            mocks.changeChat(i)
            DBState.db.characters[selIdState.selId].chatPage = i
        },
    } as unknown as typeof import('src/ts/globalApi.svelte')
})

vi.mock(import('src/ts/characters'), () => ({
    getCharImage: vi.fn(async () => null),
    changeChar: mocks.changeChar,
    exportAllChats: mocks.exportAllChats,
    importChat: mocks.importChat,
    // The producer's shape: a new chat enters at the front of the list.
    createNewChat: (cha: { chats: Chat[] }) => {
        const chats = cha.chats
        chats.unshift({ id: `new-${chats.length}`, message: [], note: '', name: `New Chat ${chats.length + 1}`, localLore: [], fmIndex: -1 } as unknown as Chat)
        cha.chats = chats
        return 0
    },
}) as unknown as typeof import('src/ts/characters'))

vi.mock(import('src/ts/plainChat'), () => ({
    openPlainChat: mocks.openPlain,
}) as unknown as typeof import('src/ts/plainChat'))

vi.mock(import('src/ts/alert'), () => ({
    alertNormal: mocks.alertNormal,
    alertError: vi.fn(),
}) as unknown as typeof import('src/ts/alert'))

vi.mock(import('src/ts/process/index.svelte'), () => ({
    doingChat: writable(false),
}) as unknown as typeof import('src/ts/process/index.svelte'))

vi.mock('../../SideBars/CharConfig.svelte', () => ({ default: () => {} }))
vi.mock('../../SideBars/DevTool.svelte', () => ({ default: () => {} }))
vi.mock('../../Others/PluginDefinedIcon.svelte', () => ({ default: () => {} }))

import { DBState, DynamicGUI, alertStore, bookmarkListOpen, selectedCharID, selIdState, sideBarClosing } from 'src/ts/stores.svelte'
import { doingChat as doingChatStore } from 'src/ts/process/index.svelte'
import { registerWork } from 'src/ts/process/chatOrigin'
import { language } from 'src/lang'
import { takeOverlayReturnFocus } from '../../../ts/chatShell/overlayFocus'
import { clearPending } from '../../../ts/chatShell/switchTarget.svelte'
import ShellSidebar from './ShellSidebar.svelte'
import type { Writable } from 'svelte/store'
const doingChat = doingChatStore as Writable<boolean>

type Entry = Database['characters'][number]

function chat(name: string): Chat {
    return { id: `id-${name}`, name, message: [], note: '', localLore: [], fmIndex: -1 } as unknown as Chat
}

function character(chaId: string, chats: Chat[], extra: Record<string, unknown> = {}): Entry {
    return { type: 'character', chaId, name: `Name ${chaId}`, image: '', chats, chatPage: 0, lastInteraction: 0, ...extra } as unknown as Entry
}

function install(characters: Entry[]): Entry[] {
    DBState.db = { characters, enableDevTools: false } as unknown as Database
    return DBState.db.characters
}

let mounted: Array<Record<string, unknown>> = []
let target: HTMLElement
const reseter = vi.fn()
const openGrid = vi.fn()

function render() {
    target = document.createElement('div')
    document.body.append(target)
    mounted.push(mount(ShellSidebar, { target, props: { openGrid, reseter } }) as Record<string, unknown>)
    flushSync()
}

function byLabel(label: string): HTMLButtonElement {
    const found = Array.from(target.querySelectorAll<HTMLButtonElement>('button')).find((b) => (b.getAttribute('aria-label') ?? b.textContent ?? '').trim() === label)
    if (!found) {
        throw new Error(`button not found: ${label}`)
    }
    return found
}

function stripButton(name: string): HTMLButtonElement {
    const found = Array.from(target.querySelectorAll<HTMLButtonElement>('[data-part="strip-avatar"]')).find((b) => b.getAttribute('aria-label') === name)
    if (!found) {
        throw new Error(`strip avatar not found: ${name}`)
    }
    return found
}

beforeEach(() => {
    mocks.changeChat.mockReset()
    mocks.changeChar.mockReset()
    mocks.changeChar.mockResolvedValue('selected')
    mocks.exportAllChats.mockReset()
    mocks.importChat.mockReset()
    mocks.alertNormal.mockReset()
    mocks.openPlain.mockReset()
    reseter.mockReset()
    openGrid.mockReset()
    localStorage.clear()
    doingChat.set(false)
    DynamicGUI.set(false)
    sideBarClosing.set(false)
    bookmarkListOpen.set(false)
    alertStore.set({ type: 'none', msg: '' })
    selectedCharID.set(-1)
    clearPending()
    takeOverlayReturnFocus()
})

afterEach(() => {
    for (const app of mounted) {
        unmount(app)
    }
    mounted = []
    flushSync()
    target?.remove()
})

describe('the row menu', () => {
    test.each([['docked', false], ['in the overlay', true]])('"Open as plain text" opens the view for that chat, %s', async (_name, overlay) => {
        install([character('a', [chat('a1'), chat('a2')])])
        selectedCharID.set(0)
        DynamicGUI.set(overlay)
        render()
        const row = Array.from(target.querySelectorAll<HTMLElement>('[data-part="chat-row-host"]')).find((el) => el.textContent?.includes('a2'))!
        row.querySelector<HTMLButtonElement>('[data-part="chat-row-menu"]')!.click()
        flushSync()
        const item = Array.from(document.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')).find((el) => el.textContent?.trim() === language.plainChatOpen)
        expect(item, 'the menu item').toBeDefined()

        item!.click()
        flushSync()

        expect(mocks.openPlain.mock.calls).toEqual([['a', 'id-a2']])
        expect(mocks.changeChat).not.toHaveBeenCalled()
        expect(get(sideBarClosing)).toBe(overlay)
        expect(document.querySelector('[data-part="row-menu"]')).toBeNull()
    })
})
