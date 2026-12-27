// @vitest-environment jsdom

/**
 * `App.svelte` hosts the Quick Chat compact layer: while the compact view is shown, the wrapper around the screen chain
 * (inside the first alert-inert scope) is inert and the lazy compact layer is mounted; when it is not shown, the wrapper
 * is not inert and the layer is unmounted. NEW RULE row C8 (designed, not demonstrated against the pre-change base): the
 * wrapper's inert flag follows the view; a scratch mutant that removes the flag proves it. A chunk that cannot load restores
 * the window without minimizing it and reports the error.
 *
 * MOCKED: every child component of the app, as in `App.studioMount.svelte.test.ts`; `Sidebar`, `ChatScreen` and the compact
 * layer are counting stand-ins. The compact controller is a stand-in holding only the reactive `view` flag the app reads.
 */
import { flushSync, mount, tick, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const stub = vi.hoisted(() => () => ({ default: () => { } }))
const h = vi.hoisted(() => ({
    failCompactLoad: false,
    restore: vi.fn(),
    alertError: vi.fn(),
    openFull: vi.fn(async () => {}),
    compactProps: null as { onopenfull: () => unknown } | null,
}))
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
vi.mock('./lib/QuickChat/QuickChatCompact.svelte', async () => {
    if (h.failCompactLoad) {
        throw new Error('chunk load failed')
    }
    const counting = await countingStub('quickchat')()
    return {
        default: (anchor: Parameters<typeof counting.default>[0], props: object) => {
            h.compactProps = props as { onopenfull: () => unknown }
            return counting.default(anchor, props)
        },
    }
})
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
vi.mock('./lib/Others/Legal.svelte', stub)
vi.mock('./lib/Others/CustomSidebarConfig.svelte', stub)

vi.mock('./ts/quickChat/compactController.svelte', () => {
    const view = $state({ shown: false, busy: false })
    return { quickChatCompact: { view, dismiss: async () => { }, restore: h.restore, openFull: h.openFull } }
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

import { quickChatCompact } from './ts/quickChat/compactController.svelte'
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
    h.failCompactLoad = false
    h.restore.mockReset()
    h.alertError.mockReset()
    setShown(false)
})

afterEach(async () => {
    if (mountedApp !== null && target !== null) {
        await unmount(mountedApp as never)
        target.remove()
    }
    mountedApp = null
    target = null
    setShown(false)
    resetChatSurfaceForTests()
    resetTopLevelChangesForTests()
    changeLanguage('en')
    resetBootScreenForTests()
    vi.useRealTimers()
    vi.unstubAllEnvs()
})

function setShown(shown: boolean) {
    ;(quickChatCompact.view as { shown: boolean }).shown = shown
    flushSync()
}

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

describe('a compact layer chunk that cannot load', () => {
    test('E3: restores the window without minimizing it and reports the error', async () => {
        h.failCompactLoad = true
        await showApp()
        setShown(true)
        await settleLazyImports()
        expect(h.restore).toHaveBeenCalledTimes(1)
        expect(h.alertError).toHaveBeenCalledTimes(1)
        expect(stubCount('quickchat').mounts).toBe(0)
    })
})

describe('App hosts the Quick Chat compact layer over the screen chain', () => {
    test('shown: the chain wrapper is inert and the layer is mounted; hidden again: not inert and the layer is unmounted', async () => {
        const root = await showApp()
        const wrapper = chainWrapper(root)
        expect(isInert(wrapper)).toBe(false)
        expect(root.querySelector('[data-stub="quickchat"]')).toBeNull()
        expect(stubCount('quickchat').mounts).toBe(0)

        setShown(true)
        await settleLazyImports()

        expect(chainWrapper(root)).toBe(wrapper)
        expect(isInert(wrapper)).toBe(true)
        expect(root.querySelector('[data-stub="quickchat"]')).not.toBeNull()
        expect(stubCount('quickchat').mounts).toBe(1)
        expect(wrapper.contains(root.querySelector('[data-stub="quickchat"]'))).toBe(false)
        expect(wrapper.querySelector('[data-stub="sidebar"]')).not.toBeNull()

        setShown(false)
        await settleLazyImports()

        expect(isInert(wrapper)).toBe(false)
        expect(root.querySelector('[data-stub="quickchat"]')).toBeNull()
        expect(stubCount('quickchat').destroys).toBe(1)
    })

    test('the layer gets the promise of the open-full step, so it can wait for it', async () => {
        const opening = Promise.resolve()
        h.openFull.mockReturnValueOnce(opening)
        await showApp()
        setShown(true)
        await settleLazyImports()
        expect(h.compactProps!.onopenfull()).toBe(opening)
    })

    test('guard: with the view hidden from the start the chain is live and no layer is mounted', async () => {
        const root = await showApp()
        await settleLazyImports()
        expect(isInert(chainWrapper(root))).toBe(false)
        expect(stubCount('quickchat').mounts).toBe(0)
    })
})
