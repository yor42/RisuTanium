// @vitest-environment jsdom

/**
 * `App.svelte` installs the one scheduled-run report listener at script level: an outcome emitted after the app mounted is
 * taken (its emit answers true) and reaches the real toast host.
 *
 * MOCKED: every child component of the app and the stores, as in `App.taskHost.svelte.test.ts`; `DBState.db` has no schedule
 * list, so a notice has no name. The listener, the event door and the toast host are real.
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { flushSync, mount, tick, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const stub = vi.hoisted(() => () => ({ default: () => { } }))
// What each held run's control reads in the real dialog: pending keeps a run listed, gone settles it when the dialog closes.
const control = vi.hoisted(() => ({ mode: 'pending' as 'pending' | 'gone' }))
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
vi.mock('./ts/process/utility/schedules/scheduleToolReport', async (importOriginal) => ({
    ...(await importOriginal<typeof import('./ts/process/utility/schedules/scheduleToolReport')>()),
    scheduledReplyFolders: () => control.mode === 'pending' ? new Promise<never>(() => { }) : Promise.resolve([{ rootKey: 'g:synthetic', alias: 'docs', control: 'gone' as const }]),
}))
vi.mock('./lib/Utility/folderUndoRun.svelte', async (importOriginal) => ({
    ...(await importOriginal<typeof import('./lib/Utility/folderUndoRun.svelte')>()),
    loadFolderUndoModules: async () => null,
}))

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

import { resetStubCounts } from './App.keepChatCountingStub.svelte'
import { language } from './lang'
import { resetBootScreenForTests } from './ts/storage/store2/ui/bootScreen.svelte'
import { resetChatSurfaceForTests } from './lib/ChatScreens/chatSurface.svelte'
import { resetTopLevelChangesForTests } from './ts/storage/topLevelChanges'
import { resetToastHostForTests, toastHost } from './ts/toast/toastHost.svelte'
import { returnFocus } from './lib/Nexus/pattern/patternFocus'
import { heldRuns, holdRun, resetHeldRunsForTests } from './ts/process/utility/schedules/heldRunChanges.svelte'
import { resetRunNoticesForTests } from './ts/process/utility/schedules/runNotices'
import { emitScheduleRunEvent, resetScheduleRunEventsForTests } from './ts/process/utility/schedules/scheduleRunEvents'
import { heldServices, resetHeldServicesForTests } from './ts/process/utility/schedules/heldRunServices.svelte'

let mountedApp: Record<string, unknown> | null = null
let target: HTMLElement | null = null

beforeEach(() => {
    vi.stubEnv('VITE_RISU_LEGAL_CONFIGURED', 'TRUE')
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible')
    resetStubCounts()
    resetToastHostForTests()
    resetHeldRunsForTests()
    control.mode = 'pending'
    resetScheduleRunEventsForTests()
})

afterEach(async () => {
    if (mountedApp !== null && target !== null) {
        await unmount(mountedApp as never)
        target.remove()
    }
    mountedApp = null
    target = null
    resetRunNoticesForTests()
    resetScheduleRunEventsForTests()
    resetToastHostForTests()
    resetHeldRunsForTests()
    resetChatSurfaceForTests()
    resetTopLevelChangesForTests()
    resetBootScreenForTests()
    vi.restoreAllMocks()
    vi.unstubAllEnvs()
})

async function showApp(): Promise<void> {
    const { default: App } = await import('./App.svelte')
    target = document.createElement('div')
    document.body.appendChild(target)
    mountedApp = mount(App, { target, props: {} }) as unknown as Record<string, unknown>
    flushSync()
}

const failed = (id: string, at: number) => ({ kind: 'outcome', report: { id, slot: `${id}:slot`, slotAt: at, state: 'failed', reason: 'network', at } }) as const

describe('App installs the scheduled-run report listener', () => {
    test('T9 two failed outcomes emitted after mount are taken and reach the real toast host', async () => {
        await showApp()
        expect(emitScheduleRunEvent(failed('a', 1))).toBe(true)
        expect(emitScheduleRunEvent(failed('b', 2))).toBe(true)
        await vi.waitFor(() => {
            expect(toastHost.visible.filter((toast) => toast.text === language.scheduledRuns.outcomeFailed)).toHaveLength(2)
        }, { timeout: 3000 })
    })
})

const DIALOG = '[data-testid="scheduled-runs-undo-dialog"]'
const dialogShown = () => document.querySelector(DIALOG) !== null
const heldRun = (index: number) => ({ run: `run-${index}`, assistantId: '11111111-1111-4111-8111-111111111111', text: language.scheduledRuns.runChangedFiles(1), name: '' })

describe('App mounts the held-runs dialog', () => {
    test('T13 the dialog is imported only dynamically, and the store flag mounts it and unmounts it', async () => {
        const source = readFileSync(resolve(process.cwd(), 'src/App.svelte'), 'utf8')
        expect(source).not.toMatch(/^\s*import\s[^\n]*ScheduledRunsUndoDialog/m)
        expect(source).toMatch(/import\(\s*'\.\/lib\/Utility\/ScheduledRunsUndoDialog\.svelte'\s*\)/)
        await showApp()
        expect(dialogShown()).toBe(false)
        heldRuns.open = true
        flushSync()
        await vi.waitFor(() => expect(dialogShown()).toBe(true), { timeout: 30000 })
        heldRuns.open = false
        flushSync()
        await vi.waitFor(() => expect(dialogShown()).toBe(false), { timeout: 5000 })
    }, 60000)

    test('T9b closing returns focus to the notice\'s Review button while runs remain, and leaves it on the page when the last run ended', async () => {
        // Browsers reflect `inert` to the attribute; jsdom has no such property, so the reflection is added for this test.
        const before = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'inert')
        Object.defineProperty(HTMLElement.prototype, 'inert', {
            configurable: true,
            get() { return this.hasAttribute('inert') },
            set(value: boolean) { if (value) this.setAttribute('inert', ''); else this.removeAttribute('inert') },
        })
        try {
            await showApp()
            holdRun(heldRun(0))
            holdRun(heldRun(1))
            flushSync()
            const review = document.querySelector<HTMLButtonElement>('[data-part="task-toast-open"]')!
            expect(review).not.toBeNull()
            const closeDialog = () => document.querySelector<HTMLButtonElement>('[data-testid="scheduled-runs-undo-close"]')!.click()

            // Runs remain (their controls are still pending): the notice stays and Review gets focus back.
            review.focus()
            review.click()
            await vi.waitFor(() => expect(dialogShown()).toBe(true), { timeout: 30000 })
            expect(document.activeElement === review).toBe(false)
            closeDialog()
            await vi.waitFor(() => expect(dialogShown()).toBe(false), { timeout: 5000 })
            await vi.waitFor(() => expect(document.activeElement).toBe(review), { timeout: 5000 })
            expect(toastHost.tasks).toHaveLength(1)

            // Every run's copies are gone: closing ends the notice, Review is removed and nothing is left to focus.
            control.mode = 'gone'
            review.focus()
            review.click()
            await vi.waitFor(() => expect(dialogShown()).toBe(true), { timeout: 30000 })
            await vi.waitFor(() => expect(document.querySelectorAll('[data-testid="scheduled-folder-undo-gone"]')).toHaveLength(2), { timeout: 5000 })
            closeDialog()
            await vi.waitFor(() => expect(dialogShown()).toBe(false), { timeout: 5000 })
            await tick()
            flushSync()
            expect(toastHost.tasks).toEqual([])
            expect(review.isConnected).toBe(false)
            expect(document.activeElement).toBe(document.body)
            expect(returnFocus(review)).toBe(false)
        } finally {
            if (before === undefined) {
                Reflect.deleteProperty(HTMLElement.prototype, 'inert')
            } else {
                Object.defineProperty(HTMLElement.prototype, 'inert', before)
            }
        }
    }, 90000)
})

describe('App mounts the held-servers dialog', () => {
    test('the dialog is imported only dynamically, and the store flag mounts it and unmounts it', async () => {
        const source = readFileSync(resolve(process.cwd(), 'src/App.svelte'), 'utf8')
        expect(source).not.toMatch(/^\s*import\s[^\n]*ScheduledServicesDialog/m)
        expect(source).toMatch(/import\(\s*'\.\/lib\/Utility\/ScheduledServicesDialog\.svelte'\s*\)/)
        resetHeldServicesForTests()
        await showApp()
        const shown = () => document.querySelector('[data-testid="scheduled-services-dialog"]') !== null
        expect(shown()).toBe(false)
        heldServices.open = true
        flushSync()
        await vi.waitFor(() => expect(shown()).toBe(true), { timeout: 30000 })
        heldServices.open = false
        flushSync()
        await vi.waitFor(() => expect(shown()).toBe(false), { timeout: 5000 })
    }, 60000)
})
