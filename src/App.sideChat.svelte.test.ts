// @vitest-environment jsdom

/**
 * `App.svelte` hosts the side-chat layer (#2647 stage A) after the Quick Chat compact layer and before the overlay host: while
 * the layer is shown the wrapper around the screen chain is inert and the lazy layer is mounted; hidden again, the wrapper is
 * live and the layer is unmounted. A chunk that cannot load hides the layer and reports the error. The layer state is the real
 * leaf; every child component of the app is a stand-in, as in `App.quickChat.svelte.test.ts`.
 */
import { flushSync, mount, tick, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const stub = vi.hoisted(() => () => ({ default: () => { } }))
const h = vi.hoisted(() => ({ failSideChatLoad: false, alertError: vi.fn() }))
const countingStub = (kind: string) => async () => {
    const { default: Counting } = await import('./App.keepChatCountingStub.svelte')
    return { default: (anchor: Parameters<typeof Counting>[0], props: object) => Counting(anchor, { ...props, kind }) }
}

vi.mock('@lucide/svelte', () => {
    const icon = () => { }
    return { ArrowUpIcon: icon, GlobeIcon: icon, PlusIcon: icon }
})
vi.mock('./lib/SideBars/Sidebar.svelte', () => countingStub('sidebar')())
vi.mock('./lib/ChatScreens/ChatScreen.svelte', () => countingStub('chat')())
vi.mock('./lib/SideChat/SideChatLayer.svelte', async () => {
    if (h.failSideChatLoad) {
        throw new Error('chunk load failed')
    }
    return countingStub('sidechat')()
})
vi.mock('./lib/QuickChat/QuickChatCompact.svelte', stub)
vi.mock('./lib/Setting/Settings.svelte', stub)
vi.mock('./lib/SettingsShell/SettingsShell.svelte', stub)
vi.mock('./lib/Others/GridCatalog.svelte', stub)
vi.mock('./lib/Studio/StudioScreen.svelte', stub)
vi.mock('./ts/alert', () => ({ alertError: h.alertError }))
vi.mock('./lib/Others/AlertComp.svelte', stub)
vi.mock('./lib/UI/Realm/RealmPopUp.svelte', stub)
vi.mock('./lib/Others/WelcomeRisu.svelte', stub)
vi.mock('./lib/Others/BookmarkList.svelte', stub)
vi.mock('./lib/UI/Realm/RealmFrame.svelte', stub)
vi.mock('./lib/Others/SavePopupIcon.svelte', stub)
vi.mock('./lib/Setting/botpreset.svelte', stub)
vi.mock('./lib/Setting/listedPersona.svelte', stub)
vi.mock('./lib/Setting/Pages/CustomGUISettingMenu.svelte', stub)
vi.mock('./lib/Others/HypaV3Modal.svelte', stub)
vi.mock('./lib/Others/HypaV3Progress.svelte', stub)
vi.mock('./lib/UI/PopupList.svelte', stub)
vi.mock('./lib/Others/ProTools/EasyPanel.svelte', stub)
vi.mock('./lib/Others/PopupEditor.svelte', stub)
vi.mock('./lib/Others/LoadoutModal.svelte', stub)
vi.mock('./lib/Others/IrisModal.svelte', stub)
vi.mock('./lib/Others/Legal.svelte', stub)
vi.mock('./lib/Others/CustomSidebarConfig.svelte', stub)

vi.mock('./ts/quickChat/compactController.svelte', () => {
    const view = $state({ shown: false, busy: false })
    return { quickChatCompact: { view, dismiss: async () => { }, restore: async () => { }, openFull: async () => { } } }
})

vi.mock('./ts/stores.svelte', async () => {
    const { writable } = await import('svelte/store')
    return {
        DynamicGUI: writable(false),
        settingsOpen: writable(false),
        selectedCharID: writable(-1),
        SettingsMenuIndex: writable(-1),
        selIdState: { selId: -1 },
        sideBarStore: writable(false),
        ShowRealmFrameStore: writable(false),
        openPresetList: writable(false),
        openPersonaList: writable(false),
        MobileGUI: writable(false),
        ReloadGUIPointer: writable(0),
        ReloadChatPointer: writable({}),
        CustomGUISettingMenuStore: writable(false),
        loadedStore: writable(true),
        alertStore: writable({ type: 'none', msg: '' }),
        LoadingStatusState: { text: '' },
        bookmarkListOpen: writable(false),
        popupStore: { children: null },
        easyPanelStore: { open: false },
        popUpEditorStore: { open: false },
        loadoutModalStore: { open: false },
        irisStore: { open: false },
        customSideBarConfigDialogStore: { open: false },
        hypaV3ModalOpen: writable(false),
        hypaV3ProgressStore: writable({ open: false }),
        DBState: { db: { didFirstSetup: true } },
    }
})
vi.mock('./ts/characterCards', async () => {
    const { writable } = await import('svelte/store')
    return { showRealmInfoStore: writable(null) }
})
vi.mock('./ts/storage/database.svelte', () => ({ getDatabase: () => ({}), setDatabase: () => { } }))
vi.mock('./ts/dropImport', () => ({ importDroppedFile: async () => { } }))
vi.mock('./ts/keepAliveAudio', () => ({ createKeepAliveAudio: () => ({}) }))
vi.mock('./ts/storage/tauriByteTransport', () => ({ isAndroidTransport: () => false }))

import { hideSideChatLayer, showSideChatLayer } from './lib/SideChat/sideChatLayerState.svelte'
import { resetBootScreenForTests } from './ts/storage/store2/ui/bootScreen.svelte'
import { resetChatSurfaceForTests } from './lib/ChatScreens/chatSurface.svelte'
import { resetStubCounts, stubCount } from './App.keepChatCountingStub.svelte'
import { changeLanguage } from './lang'
import { resetTopLevelChangesForTests } from './ts/storage/topLevelChanges'

let mountedApp: Record<string, unknown> | null = null
let target: HTMLElement | null = null

beforeEach(() => {
    vi.stubEnv('VITE_RISU_LEGAL_CONFIGURED', 'TRUE')
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 5, 15))
    resetStubCounts()
    h.failSideChatLoad = false
    h.alertError.mockReset()
    hideSideChatLayer()
})

afterEach(async () => {
    if (mountedApp !== null && target !== null) {
        await unmount(mountedApp as never)
        target.remove()
    }
    mountedApp = null
    target = null
    hideSideChatLayer()
    resetChatSurfaceForTests()
    resetTopLevelChangesForTests()
    changeLanguage('en')
    resetBootScreenForTests()
    vi.useRealTimers()
    vi.unstubAllEnvs()
})

async function showApp() {
    const { default: App } = await import('./App.svelte')
    target = document.createElement('div')
    document.body.appendChild(target)
    mountedApp = mount(App, { target, props: {} }) as unknown as Record<string, unknown>
    flushSync()
    return target
}

/** Svelte sets `inert` as a property; jsdom keeps it as a plain property rather than an attribute. */
function isInert(element: HTMLElement): boolean {
    return (element as HTMLElement & { inert?: boolean }).inert === true
}

/** The wrapper around the screen chain is the direct parent of the kept-mounted chat surface. */
function chainWrapper(root: HTMLElement): HTMLElement {
    const wrapper = root.querySelector<HTMLElement>('[data-chat-surface]')?.parentElement
    expect(wrapper).not.toBeNull()
    return wrapper!
}

async function settleLazyImports() {
    for (let attempt = 0; attempt < 3; attempt += 1) {
        await new Promise<void>((resolve) => setTimeout(resolve, 0))
        await tick()
        flushSync()
    }
}

// The chunk that cannot load runs first: a module that loaded once stays loaded for the rest of the file.
describe('a side-chat layer chunk that cannot load', () => {
    test('a chunk that cannot load hides the layer and reports the error', async () => {
        h.failSideChatLoad = true
        await showApp()
        showSideChatLayer()
        flushSync()
        await settleLazyImports()

        expect(h.alertError).toHaveBeenCalledTimes(1)
        expect(stubCount('sidechat').mounts).toBe(0)
        const { sideChatLayer } = await import('./lib/SideChat/sideChatLayerState.svelte')
        expect(sideChatLayer.shown).toBe(false)
    })
})

describe('T26: App hosts the side-chat layer over the screen chain', () => {
    test('shown: the chain wrapper is inert and the layer is mounted; hidden again: not inert and the layer is unmounted', async () => {
        const root = await showApp()
        const wrapper = chainWrapper(root)
        expect(isInert(wrapper)).toBe(false)
        expect(stubCount('sidechat').mounts).toBe(0)

        showSideChatLayer()
        flushSync()
        await settleLazyImports()

        expect(isInert(wrapper)).toBe(true)
        expect(root.querySelector('[data-stub="sidechat"]')).not.toBeNull()
        expect(stubCount('sidechat').mounts).toBe(1)
        expect(wrapper.contains(root.querySelector('[data-stub="sidechat"]'))).toBe(false)

        hideSideChatLayer()
        flushSync()
        await settleLazyImports()

        expect(isInert(wrapper)).toBe(false)
        expect(root.querySelector('[data-stub="sidechat"]')).toBeNull()
        expect(stubCount('sidechat').destroys).toBe(1)
    })

    test('guard: with the layer hidden from the start the chain is live and no layer is mounted', async () => {
        const root = await showApp()
        await settleLazyImports()
        expect(isInert(chainWrapper(root))).toBe(false)
        expect(stubCount('sidechat').mounts).toBe(0)
    })
})
