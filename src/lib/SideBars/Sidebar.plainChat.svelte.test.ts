// @vitest-environment happy-dom

/**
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

import { DBState, DynamicGUI, PlaygroundStore, selectedCharID, sideBarStore } from '../../ts/stores.svelte'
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
