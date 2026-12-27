// @vitest-environment jsdom

/**
 * `App.svelte` installs the reply notices at script level: an end of a Hybrid or Utility reply reported after the app
 * mounted posts one chip, also when the app was mounted more than once, and a click on the system notification of a
 * character reply reaches the launch module.
 *
 * MOCKED: every child component of the app and the stores, as in `App.runNotices.svelte.test.ts`, the launch module and the
 * chat read. The notice modules, the reply end door and the toast host are real.
 */
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const openNoticeChat = vi.hoisted(() => vi.fn())
vi.mock('./ts/android/launchTarget', () => ({ openNoticeChat }))
vi.mock('./ts/process/chatOrigin', async (importOriginal) => ({
    ...(await importOriginal<typeof import('./ts/process/chatOrigin')>()),
    readAt: (_origin: unknown, read: (context: unknown) => void) => read({ owner: { name: 'Ann', image: '' }, chat: { name: 'Chat 2' } }),
}))
const stub = vi.hoisted(() => () => ({ default: () => { } }))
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
vi.mock('./lib/Setting/Settings.svelte', () => countingStub('settings')())
vi.mock('./lib/SettingsShell/SettingsShell.svelte', stub)
vi.mock('./lib/Others/GridCatalog.svelte', () => countingStub('grid')())
vi.mock('./lib/Studio/StudioScreen.svelte', () => countingStub('studio')())
vi.mock('./ts/alert', () => ({ alertError: vi.fn() }))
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
        PlaygroundStore: writable(0),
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

import { resetStubCounts } from './App.keepChatCountingStub.svelte'
import { resetBootScreenForTests } from './ts/storage/store2/ui/bootScreen.svelte'
import { resetChatSurfaceForTests } from './lib/ChatScreens/chatSurface.svelte'
import { resetTopLevelChangesForTests } from './ts/storage/topLevelChanges'
import { resetToastHostForTests, toastHost } from './ts/toast/toastHost.svelte'
import { resetRunNoticesForTests } from './ts/process/utility/schedules/runNotices'
import { noteUtilityReplyEnd } from './ts/process/utility/utilityReplyEnd'
import { announceReply, setReplyNoticeChatOpener } from './ts/process/replyNotice'
import { DBState } from './ts/stores.svelte'

const mounted: Array<{ app: Record<string, unknown>, target: HTMLElement }> = []

beforeEach(() => {
    vi.stubEnv('VITE_RISU_LEGAL_CONFIGURED', 'TRUE')
    vi.stubGlobal('Audio', class { play(): Promise<void> { return Promise.resolve() } })
    resetStubCounts()
    resetToastHostForTests()
})

afterEach(async () => {
    for (const { app, target } of mounted.splice(0)) {
        await unmount(app as never)
        target.remove()
    }
    resetRunNoticesForTests()
    setReplyNoticeChatOpener(null)
    resetToastHostForTests()
    resetChatSurfaceForTests()
    resetTopLevelChangesForTests()
    resetBootScreenForTests()
    vi.restoreAllMocks()
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
})

async function showApp(): Promise<void> {
    const { default: App } = await import('./App.svelte')
    const target = document.createElement('div')
    document.body.appendChild(target)
    mounted.push({ app: mount(App, { target, props: {} }) as unknown as Record<string, unknown>, target })
    flushSync()
}

describe('G10: App installs the reply notice once', () => {
    test('one finished reply off screen posts one chip', async () => {
        await showApp()
        await showApp()

        noteUtilityReplyEnd({ conversationId: 'finished', mode: 'utility', assistantId: null, openConversationId: () => 'other' })

        expect(toastHost.visible).toHaveLength(1)
    }, 60000)
})

describe('a click on a character reply notice after App mounted', () => {
    test('R1: reaches the launch module with the ids of the chat that replied', async () => {
        const posted: Array<{ onclick: (() => void) | null }> = []
        vi.stubGlobal('Notification', class {
            static permission = 'granted'
            onclick: (() => void) | null = null
            constructor() {
                posted.push(this)
            }
        })
        vi.spyOn(window, 'focus').mockImplementation(() => { })
        await showApp()
        DBState.db.notification = true

        announceReply({ origin: { chaId: 'cha-1', chatId: 'chat-2' }, outcome: 'reply' }, undefined)
        posted[0].onclick!()

        await vi.waitFor(() => expect(openNoticeChat).toHaveBeenCalledWith('cha-1', 'chat-2'))
    }, 60000)
})
