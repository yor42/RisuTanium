// @vitest-environment happy-dom

/**
 * The chat list the panel shows beside the plain view of a chat, and the Home buttons.
 *
 * The three Home buttons of `Sidebar.svelte` end the plain view of a chat. With the view up nothing is
 * selected, so their store writes change nothing and the view has to be ended by the button itself.
 *
 * Mounts the REAL `Sidebar.svelte`; the module mocks follow `Sidebar.homeLanding.svelte.test.ts`.
 */
import { flushSync, mount, unmount } from 'svelte'
import { get, writable } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from '../../ts/storage/database.svelte'
import type { RisuEnvironmentLabel } from '../../ts/platform'

vi.mock('localforage', () => ({
    default: {
        createInstance: () => ({
            getItem: vi.fn(async () => null),
            setItem: vi.fn(async () => {}),
            removeItem: vi.fn(async () => {}),
        }),
    },
}))

vi.mock(
    import('src/ts/globalApi.svelte'),
    () =>
        ({
            forageStorage: {
                keys: vi.fn(async () => []),
                getItem: vi.fn(async () => null),
                setItem: vi.fn(async () => {}),
            },
            getFileSrc: vi.fn(async (loc: string) => `data:mock-image;loc=${loc}`),
            checkCharOrder: vi.fn(),
            requiresFullEncoderReload: { state: false },
            AppendableBuffer: class {},
            VirtualWriter: class {},
            LocalWriter: class {},
            BlankWriter: class {},
            downloadFile: vi.fn(),
            openURL: vi.fn(),
            loadAsset: vi.fn(),
            saveAsset: vi.fn(),
            readImage: vi.fn(),
            globalFetch: vi.fn(),
            aiWatermarkingLawApplies: vi.fn(() => false),
            changeChatTo: vi.fn(),
            hubURL: '',
            getFetchLogs: vi.fn(() => []),
            getFetchData: vi.fn(() => ({})),
            aiLawApplies: vi.fn(() => false),
        }) as unknown as typeof import('src/ts/globalApi.svelte'),
)

vi.mock(import('src/ts/storage/database.svelte'), async () => {
    const { DBState } = await import('../../ts/stores.svelte')
    return {
        getDatabase: vi.fn(() => DBState.db),
        getCurrentCharacter: vi.fn(() => DBState.db.characters?.[0]),
        presetTemplate: { name: 'test-preset' },
    } as unknown as typeof import('src/ts/storage/database.svelte')
})

vi.mock(import('src/ts/platform'), () => ({
    isTauri: false,
    isNodeServer: false,
    isIOS: () => false,
    getDetailedOSLabel: vi.fn(async () => 'test-os'),
    getFallbackOSLabel: vi.fn(() => 'test-os'),
    getRisuEnvironmentLabel: vi.fn((): RisuEnvironmentLabel => 'web'),
}))

vi.mock('@tauri-apps/plugin-fs', () => ({
    writeFile: vi.fn(),
    exists: vi.fn(async () => false),
    mkdir: vi.fn(),
    readFile: vi.fn(),
    remove: vi.fn(),
    readDir: vi.fn(async () => []),
    BaseDirectory: { AppData: 0 },
}))

vi.mock(import('../../ts/stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    return {
        DBState: state,
        selectedCharID: writable(-1),
        CharEmotion: writable(new Map()),
        OpenRealmStore: writable(false),
        alertStore: writable({ type: 'none', msg: '' }),
        selIdState: { state: -1 },
        SettingsMenuIndex: writable(0),
        ShowRealmFrameStore: writable(false),
        settingsOpen: writable(false),
        botMakerMode: writable(false),
        DynamicGUI: writable(false),
        sideBarClosing: writable(false),
        sideBarStore: writable(false),
        PlaygroundStore: writable(0),
        QuickSettings: writable([]),
        additionalHamburgerMenu: writable([]),
        CharConfigSubMenu: writable(0),
        MobileGUI: writable(false),
        hypaV3ModalOpen: writable(false),
        ReloadGUIPointer: writable(0),
        bookmarkListOpen: writable(false),
        alertGenerationInfoStore: writable(null),
    } as unknown as typeof import('../../ts/stores.svelte')
})

vi.mock('../Utility/hybridEntry', () => ({ openWaitingQuestions: vi.fn(async () => {}) }))

// The chat panel's list is not under test; a selected character would otherwise mount its full toggle tree.
vi.mock('./SideChatList.svelte', () => ({ default: () => {} }))

import { DBState, DynamicGUI, PlaygroundStore, selectedCharID, settingsOpen, sideBarStore } from '../../ts/stores.svelte'
import { plainChatTarget } from '../../ts/chatOpeningState.svelte'
import { closePlainChat, openPlainChat } from '../../ts/plainChat'
import { language } from '../../lang'
import Sidebar from './Sidebar.svelte'
import { resetRailMemory } from './sidebarDnd.testKit'

let mounted: { target: HTMLElement; app: Record<string, unknown> } | null = null

function mountSidebar(dbExtra: Record<string, unknown>): HTMLElement {
    DBState.db = {
        formatversion: 5,
        botPresetsId: 0,
        botPresets: [],
        modules: [],
        loadouts: [],
        plugins: [],
        pluginCustomStorage: {},
        characterOrder: [],
        characters: [],
        hideAllImages: false,
        ...dbExtra,
    } as unknown as Database
    const target = document.createElement('div')
    document.body.appendChild(target)
    const app = mount(Sidebar, { target, props: { hidden: false } }) as unknown as Record<string, unknown>
    flushSync()
    mounted = { target, app }
    return target
}

function hamburgerHome(dbExtra: Record<string, unknown>): HTMLButtonElement {
    const target = mountSidebar(dbExtra)
    target.querySelector<HTMLButtonElement>('button.min-w-14')!.click()
    flushSync()
    return target.querySelectorAll<HTMLButtonElement>('div.absolute.w-20 button.ico')[1]
}

const routes: Array<[string, () => HTMLButtonElement]> = [
    ['the rail Home button', () => Array.from(mountSidebar({ menuSideBar: true }).querySelectorAll('button')).find((b) => b.textContent?.includes(language.home))!],
    ['the hamburger menu Home entry at the top', () => hamburgerHome({})],
    ['the hamburger menu Home entry at the bottom', () => hamburgerHome({ hamburgerButtonBottom: true })],
]

beforeEach(() => {
    resetRailMemory()
    DynamicGUI.set(false)
    sideBarStore.set(false)
    PlaygroundStore.set(0)
    selectedCharID.set(-1)
})

afterEach(async () => {
    closePlainChat()
    if (mounted) {
        await unmount(mounted.app as never)
        mounted.target.remove()
        mounted = null
    }
    selectedCharID.set(-1)
    settingsOpen.set(false)
})

const listed = (chaId: string, extra: Record<string, unknown> = {}) => ({
    chaId,
    type: 'character',
    name: 'Ada <b>',
    image: '',
    chatPage: 0,
    chatFolders: [{ id: 'f1', name: 'Work', folded: true }, { id: 'f2', name: 'Empty', folded: false }, { id: 'f3', folded: false }],
    chats: [
        { id: 'c1', name: 'loose one', message: [] },
        { id: 'c2', name: 'in work', folderId: 'f1', message: [] },
        { id: 'c3', name: 'stale folder', folderId: 'gone', message: [] },
        { id: 'c4', name: '', folderId: 'f3', message: [] },
    ],
    ...extra,
})

const panelList = (target: HTMLElement) => target.querySelector<HTMLElement>('[data-part="plain-chat-list"]')
const rows = (root: ParentNode) => Array.from(root.querySelectorAll('button')).map((b) => b.textContent?.trim())

describe.each([false, true])('the chat list in the panel (menuSideBar %s)', (menuSideBar) => {
    test('R: the character, New Chat, each folder that holds a chat, then the rest, with the shown chat current', () => {
        const target = mountSidebar({ menuSideBar, characters: [listed('a')] })
        expect(panelList(target)).toBeNull()
        expect(target.textContent).toContain(language.sidebarWelcome)

        openPlainChat('a', 'c3')
        flushSync()

        const list = panelList(target)!
        expect(list.getAttribute('aria-label')).toBe(language.chatList)
        expect(list.querySelector('h2')!.textContent).toBe('Ada <b>')
        expect(list.querySelector('b')).toBeNull()
        expect(Array.from(list.querySelectorAll('h3')).map((h) => h.textContent)).toEqual(['Work', language.settingsPage.unnamed])
        expect(rows(list)).toEqual([language.newChat, 'in work', language.settingsPage.unnamed, 'loose one', 'stale folder'])
        expect(Array.from(list.querySelectorAll('[aria-current="true"]')).map((b) => b.textContent?.trim())).toEqual(['stale folder'])
        expect(target.textContent).not.toContain(language.sidebarWelcome)
    })

    test('R: choosing another chat moves the view, selects nothing and writes nothing', () => {
        const target = mountSidebar({ menuSideBar, characters: [listed('a')] })
        openPlainChat('a', 'c3')
        flushSync()
        const before = JSON.stringify($state.snapshot(DBState.db))

        Array.from(panelList(target)!.querySelectorAll('button')).find((b) => b.textContent?.trim() === 'in work')!.click()
        flushSync()

        expect(plainChatTarget()).toEqual({ chaId: 'a', chatId: 'c2' })
        expect(get(selectedCharID)).toBe(-1)
        expect(JSON.stringify($state.snapshot(DBState.db))).toBe(before)
    })

    test.each([
        ['no plain view', () => {}, {}],
        ['an archived character', () => openPlainChat('a', 'c1'), { coldstorage: 'unit' }],
        ['a character that is gone', () => openPlainChat('zz', 'c1'), {}],
        ['settings open', () => { openPlainChat('a', 'c1'); settingsOpen.set(true) }, {}],
    ])('G: the welcome text stays with %s', (_name, act, extra) => {
        const target = mountSidebar({ menuSideBar, characters: [listed('a', extra)] })

        act()
        flushSync()

        expect(panelList(target)).toBeNull()
        expect(target.textContent).toContain(language.sidebarWelcome)
    })

    test('G: ending the view brings the welcome text back', () => {
        const target = mountSidebar({ menuSideBar, characters: [listed('a')] })
        openPlainChat('a', 'c1')
        flushSync()

        closePlainChat()
        flushSync()

        expect(panelList(target)).toBeNull()
        expect(target.textContent).toContain(language.sidebarWelcome)
    })
})

describe.each(routes)('%s', (_name, button) => {
    test('R: ends the plain view of a chat', () => {
        const home = button()
        openPlainChat('a', 'c')
        flushSync()

        home.click()
        flushSync()

        expect(plainChatTarget()).toBeNull()
    })

    test('G: with no plain view, leaves the Playground for Home', () => {
        const home = button()
        PlaygroundStore.set(1)
        flushSync()

        home.click()
        flushSync()

        expect(get(selectedCharID)).toBe(-1)
        expect(get(PlaygroundStore)).toBe(0)
        expect(plainChatTarget()).toBeNull()
    })
})
