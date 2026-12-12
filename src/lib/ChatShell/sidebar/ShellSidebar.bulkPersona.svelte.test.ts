// @vitest-environment happy-dom

/**
 * Select mode and bulk persona in `ShellSidebar.svelte` (#1681).
 *
 * Invariants exercised here:
 * - The chat list offers a Select mode; a press then toggles the row and opens nothing.
 * - An archived chat cannot be picked and its binding is never written.
 * - Applying asks once, and only when a picked chat is bound to a different persona; N counts those chats alone. Replace rebinds
 *   all, Keep existing binds only unbound chats, and dismissing writes nothing.
 *
 * MOCKED: the stores module, `changeChatTo`, the alert module (`alertSelect` answers are scripted) and the save mark. The live
 * character write and the bulk module run for real.
 */
import { flushSync, mount, tick, unmount } from 'svelte'
import { get, writable } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Chat, ChatFolder, Database } from '../../../ts/storage/database.svelte'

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
    alertError: vi.fn(),
    alertSelect: vi.fn(),
    mark: vi.fn(),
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
    changeChar: vi.fn(),
    supersedeChangeChar: vi.fn(),
    exportAllChats: vi.fn(),
    importChat: vi.fn(),
    createNewChat: vi.fn(),
}) as unknown as typeof import('src/ts/characters'))

vi.mock(import('src/ts/alert'), () => ({
    alertNormal: vi.fn(),
    alertError: mocks.alertError,
    alertSelect: mocks.alertSelect,
    alertConfirm: vi.fn(async () => true),
}) as unknown as typeof import('src/ts/alert'))

vi.mock(import('src/ts/process/index.svelte'), () => ({
    doingChat: writable(false),
}) as unknown as typeof import('src/ts/process/index.svelte'))

vi.mock('src/ts/storage/characterSaveMarks', () => ({
    markCharacterForSave: mocks.mark,
}))

vi.mock('../../SideBars/CharConfig.svelte', () => ({ default: () => {} }))
vi.mock('../../SideBars/DevTool.svelte', () => ({ default: () => {} }))
vi.mock('../../Others/PluginDefinedIcon.svelte', () => ({ default: () => {} }))

import { DBState, selectedCharID } from 'src/ts/stores.svelte'
import { language } from 'src/lang'
import { coldStorageHeader } from '../../../ts/process/coldstorageData'
import ShellSidebar from './ShellSidebar.svelte'

type Entry = Database['characters'][number]

function chat(name: string, extra: Partial<Chat> = {}): Chat {
    return { id: `id-${name}`, name, message: [{ role: 'char', data: name, time: 5 }], note: '', localLore: [], fmIndex: -1, ...extra } as unknown as Chat
}

function archivedChat(name: string, extra: Partial<Chat> = {}): Chat {
    return chat(name, { message: [{ role: 'char', data: `${coldStorageHeader}x`, time: 5 }] as unknown as Chat['message'], ...extra })
}

let mounted: Array<Record<string, unknown>> = []
let target: HTMLElement

function setup(list: Chat[]) {
    DBState.db = {
        characters: [{ type: 'character', chaId: 'A', name: 'Alice', image: '', chats: list, chatPage: 0, chatFolders: [], lastInteraction: 0 }],
        personas: [{ id: 'p1', name: 'One' }, { id: 'p2', name: 'Two' }],
        username: 'Me',
        enableDevTools: false,
    } as unknown as Database
    selectedCharID.set(0)
    localStorage.setItem('risuChatShell.chatSort', 'recent')
    target = document.createElement('div')
    document.body.append(target)
    mounted.push(mount(ShellSidebar, { target, props: { openGrid: vi.fn(), reseter: vi.fn() } }) as Record<string, unknown>)
    flushSync()
}

// The store proxies the chats, so the written values are read back through it.
function bound(): Array<string | undefined> {
    return DBState.db.characters[0].chats.map((c) => c.bindedPersona)
}

function selectButton(): HTMLButtonElement {
    return target.querySelector<HTMLButtonElement>('[data-part="sidebar-select"]')!
}

function row(name: string): HTMLElement {
    const found = [...target.querySelectorAll<HTMLElement>('[data-part="chat-row"]')].find((el) => el.querySelector('[data-part="chat-row-name"]')?.textContent === name)
    if (!found) {
        throw new Error(`row ${name} not found`)
    }
    return found
}

function pick(name: string) {
    row(name).click()
    flushSync()
}

function choosePersona(index: string) {
    const select = target.querySelector<HTMLSelectElement>('[data-part="chat-bulk-persona"]')!
    select.value = index
    select.dispatchEvent(new Event('change', { bubbles: true }))
    flushSync()
}

async function apply() {
    target.querySelector<HTMLButtonElement>('[data-part="chat-bulk-apply"]')!.click()
    await tick()
    await tick()
    flushSync()
}

function status(): string {
    return target.querySelector('[data-part="chat-bulk-status"]')?.textContent ?? ''
}

beforeEach(() => {
    mocks.changeChat.mockReset()
    mocks.alertError.mockReset()
    mocks.alertSelect.mockReset()
    mocks.mark.mockReset()
})

afterEach(() => {
    for (const component of mounted) {
        unmount(component)
    }
    mounted = []
    target?.remove()
    localStorage.clear()
})

describe('select mode', () => {
    // T7c-N3: without the mode the chat list has no way to pick several chats.
    test('Select toggles a mode where a press picks the row and opens nothing', () => {
        setup([chat('a'), chat('b')])
        expect(target.querySelector('[data-part="chat-bulk-bar"]')).toBeNull()
        selectButton().click()
        flushSync()
        expect(selectButton().getAttribute('aria-pressed')).toBe('true')
        pick('b')
        expect(row('b').getAttribute('aria-selected')).toBe('true')
        expect(row('a').getAttribute('aria-selected')).toBe('false')
        expect(target.querySelector('[data-part="chat-bulk-count"]')?.textContent).toBe(language.chatShellSelectedCount(1))
        expect(DBState.db.characters[0].chatPage).toBe(0)
        pick('b')
        expect(row('b').getAttribute('aria-selected')).toBe('false')
        selectButton().click()
        flushSync()
        expect(target.querySelector('[data-part="chat-bulk-bar"]')).toBeNull()
    })

    // T7c-N1: an archived placeholder is never read or written by a bulk action.
    test('an archived chat cannot be picked and keeps its binding', async () => {
        setup([chat('a'), archivedChat('old', { bindedPersona: 'p2' })])
        selectButton().click()
        flushSync()
        pick('old')
        expect(row('old').getAttribute('aria-disabled')).toBe('true')
        expect(target.querySelector('[data-part="chat-bulk-count"]')?.textContent).toBe(language.chatShellSelectedCount(0))
        pick('a')
        choosePersona('0')
        await apply()
        expect(bound()[0]).toBe('p1')
        expect(bound()[1]).toBe('p2')
        expect(mocks.alertSelect).not.toHaveBeenCalled()
    })
})

describe('apply', () => {
    function pickAll(names: string[]) {
        selectButton().click()
        flushSync()
        for (const name of names) {
            pick(name)
        }
    }

    // T7c-N2: the ask names only chats bound to a different persona, once.
    test('asks once with the count of other-persona bindings only, and Replace rebinds all', async () => {
        setup([chat('a'), chat('b', { bindedPersona: 'p1' }), chat('c', { bindedPersona: 'p2' }), chat('d', { bindedPersona: 'p2' })])
        pickAll(['a', 'b', 'c', 'd'])
        choosePersona('0')
        mocks.alertSelect.mockResolvedValue('1')
        await apply()
        expect(mocks.alertSelect).toHaveBeenCalledTimes(1)
        expect(mocks.alertSelect.mock.calls[0][1]).toBe(language.chatShellBulkPersonaAsk(2, 'One'))
        expect(bound()).toEqual(['p1', 'p1', 'p1', 'p1'])
        expect(mocks.mark).toHaveBeenCalledWith('A')
        expect(status()).toContain(language.chatShellBulkPersonaDone(3, 'One'))
    })

    // Regression reproducer (#1866): the selected persona is renamed on the mirror before Settings copies it into the entry.
    test('#1866: the picker and the ask name the selected persona by the mirror after a Settings rename', async () => {
        setup([chat('a'), chat('b', { bindedPersona: 'p2' })])
        DBState.db.selectedPersona = 0
        DBState.db.username = 'Renamed'
        flushSync()
        pickAll(['a', 'b'])
        const options = Array.from(target.querySelectorAll<HTMLOptionElement>('option')).map((option) => option.textContent?.trim())
        expect(options).toContain('Renamed')
        expect(options).not.toContain('One')
        choosePersona('0')
        mocks.alertSelect.mockResolvedValue('1')
        await apply()
        expect(mocks.alertSelect.mock.calls[0][1]).toBe(language.chatShellBulkPersonaAsk(1, 'Renamed'))
    })

    test('Keep existing binds only the unbound chats', async () => {
        setup([chat('a'), chat('b', { bindedPersona: 'p2' })])
        pickAll(['a', 'b'])
        choosePersona('0')
        mocks.alertSelect.mockResolvedValue('2')
        await apply()
        expect(bound()).toEqual(['p1', 'p2'])
    })

    test('dismissing the ask writes and marks nothing', async () => {
        setup([chat('a'), chat('b', { bindedPersona: 'p2' })])
        pickAll(['a', 'b'])
        choosePersona('0')
        mocks.alertSelect.mockResolvedValue('0')
        await apply()
        expect(bound()).toEqual([undefined, 'p2'])
        expect(mocks.mark).not.toHaveBeenCalled()
    })

    test('no ask when nothing picked is bound to a different persona', async () => {
        setup([chat('a'), chat('b', { bindedPersona: 'p1' })])
        pickAll(['a', 'b'])
        choosePersona('0')
        await apply()
        expect(mocks.alertSelect).not.toHaveBeenCalled()
        expect(bound()).toEqual(['p1', 'p1'])
        expect(status()).toContain(language.chatShellBulkPersonaDone(1, 'One'))
    })

    test('the default persona clears the binding', async () => {
        setup([chat('a', { bindedPersona: 'p1' })])
        pickAll(['a'])
        choosePersona('')
        mocks.alertSelect.mockResolvedValue('1')
        await apply()
        expect(bound()[0]).toBe('')
    })
})
