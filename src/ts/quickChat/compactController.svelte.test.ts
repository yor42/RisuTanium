// @vitest-environment jsdom

/**
 * The Quick Chat compact controller, the Hybrid entry it uses, the Open full chat navigation and the Escape paths.
 * The Escape rows drive the REAL document keydown listener of `initHotkey()` with real KeyboardEvents, the real
 * `registerShell`/`isTopmostShell`/`trapTab` of the pattern shells and the real `QuickChatCompact` layer; the window
 * is a fake native call. NEW RULE rows are DESIGNED, NOT DEMONSTRATED against the pre-change base: they are proven by
 * a scratch mutant that removes the one rule (see the implementation report). `guard:` rows pass with or without it.
 */
import { flushSync, mount, tick, unmount } from 'svelte'
import { get, writable } from 'svelte/store'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from 'src/ts/storage/database.svelte'
import 'src/ts/polyfill'

const h = vi.hoisted(() => ({
    desktop: true,
    confirm: vi.fn(async (_message: string) => true),
}))

vi.mock('localforage', () => ({
    default: {
        createInstance: () => ({
            getItem: vi.fn(async () => null),
            setItem: vi.fn(async () => {}),
            removeItem: vi.fn(async () => {}),
        }),
    },
}))

vi.mock(import('src/ts/stores.svelte'), async () => {
    const { writable: store } = await import('svelte/store')
    const state = $state({ db: {} as unknown as Database })
    return {
        DBState: state,
        selIdState: { selId: -1 },
        alertStore: store({ type: 'none', msg: '' }),
        loadoutModalStore: { open: false },
        MobileGUI: store(false),
        MobileGUIStack: store(0),
        MobileSideBar: store(0),
        openPersonaList: store(false),
        openPresetList: store(false),
        OpenRealmStore: store(false),
        PlaygroundStore: store(0),
        QuickSettings: { open: false, index: 0 },
        SafeModeStore: store(false),
        selectedCharID: store(-1),
        SettingsMenuIndex: store(-1),
        settingsOpen: store(false),
        CustomGUISettingMenuStore: store(false),
    } as unknown as typeof import('src/ts/stores.svelte')
})
vi.mock('src/ts/storage/tauriByteTransport', async (importOriginal) => ({
    ...(await importOriginal<typeof import('src/ts/storage/tauriByteTransport')>()),
    isDesktopTransport: () => h.desktop,
}))
vi.mock('src/ts/alert', async (importOriginal) => ({
    ...(await importOriginal<typeof import('src/ts/alert')>()),
    alertConfirm: h.confirm,
}))
vi.mock(import('src/ts/storage/database.svelte'), async () => {
    const { DBState: liveDBState } = await import('src/ts/stores.svelte')
    return {
        getDatabase: vi.fn(() => liveDBState.db),
        changeToPreset: vi.fn(),
        getCurrentCharacter: vi.fn(() => ({ name: 'Bob' })),
    } as unknown as typeof import('src/ts/storage/database.svelte')
})
vi.mock(import('src/ts/gui/colorscheme'), () => ({ updateTextThemeAndCSS: vi.fn() }) as unknown as typeof import('src/ts/gui/colorscheme'))
vi.mock(import('src/ts/characters'), () => ({ changeChar: vi.fn() }) as unknown as typeof import('src/ts/characters'))
vi.mock(import('src/ts/process/index.svelte'), () => ({
    doingChat: writable(false),
    sendChat: vi.fn(),
}) as unknown as typeof import('src/ts/process/index.svelte'))
vi.mock('src/ts/process/request/request', () => ({ requestChatDataMain: vi.fn() }))
vi.mock('src/ts/model/modellist', async () => {
    const types = await import('src/ts/model/types')
    return { LLMFormat: types.LLMFormat, getModelInfo: (id: string) => ({ id, format: types.LLMFormat.OpenAICompatible }), isResolvedModelId: () => true }
})

import QuickChatCompact from 'src/lib/QuickChat/QuickChatCompact.svelte'
import ToastHostView from 'src/lib/Nexus/pattern/ToastHost.svelte'
import { createToastHost, type ToastClock } from 'src/ts/toast/toastHost.svelte'
import { enterQuickChatConversation, openFullChat, quickChatCompactAvailable } from 'src/lib/Utility/hybridEntry'
import { utilityDraft } from 'src/lib/Utility/utilityDraft.svelte'
import { utilityOpen } from 'src/lib/Utility/utilityGate'
import { hasOpenShell, isTopmostShell, registerShell, trapTab } from 'src/lib/Nexus/pattern/patternFocus'
import { alertStore, CustomGUISettingMenuStore, DBState, PlaygroundStore, selectedCharID, settingsOpen } from 'src/ts/stores.svelte'
import { charGridOpen } from 'src/ts/charGridOpen'
import { coversPage } from 'src/ts/alertEscape'
import { taskShown } from 'src/ts/alertTask.svelte'
import { initHotkey } from 'src/ts/hotkey'
import { setShellBackHandler } from 'src/ts/settingsShell/settingsNavigation'
import { registerStudioField } from 'src/ts/studio/fieldFlush'
import { studioOpen } from 'src/ts/studio/studioOpen'
import { resetPageStorageModeForTests, setPageStorageMode } from 'src/ts/storage/pageStorageMode'
import { newUtilityConversation, setUtilityAssistant, utilityConversation } from 'src/ts/process/utility/utilityConversation.svelte'
import { resetConversationWriter } from 'src/ts/process/utility/conversations/conversationStore'
import { compactLayerShown } from './compactLayer'
import { createCompactController, type CompactController, type CompactDeps } from './compactController.svelte'
import { QUICK_CHAT_EVENT } from './compactNative'

//#region helpers

function deferred<T = void>() {
    let resolve!: (value: T) => void
    const promise = new Promise<T>((res) => { resolve = res })
    return { promise, resolve }
}

type Overrides = Partial<CompactDeps>

const calls: [string, Record<string, unknown> | undefined][] = []
let rejectEnter = false
let rejectLeave = false

function fakeCall(command: string, args?: Record<string, unknown>): Promise<unknown> {
    calls.push([command, args])
    if (command === 'quick_chat_compact_enter' && rejectEnter) return Promise.reject(new Error('enter failed'))
    if (command === 'quick_chat_compact_leave' && rejectLeave) return Promise.reject(new Error('leave failed'))
    return Promise.resolve(undefined)
}

function coveringShown(): boolean {
    return coversPage(get(alertStore).type) || taskShown()
}

let enterHybrid: ReturnType<typeof vi.fn<() => Promise<boolean>>>
let openFull: ReturnType<typeof vi.fn<() => Promise<void>>>
let listenHandlers: Map<string, () => void>

function makeController(overrides: Overrides = {}): CompactController {
    return createCompactController({
        call: fakeCall,
        listen: async (event, handler) => { listenHandlers.set(event, handler); return () => {} },
        isDesktop: true,
        enterHybrid,
        openFull,
        coveringShown,
        canCompact: async () => true,
        ...overrides,
    })
}

let controller: CompactController
let layer: ReturnType<typeof mount> | null = null

/** Mounts the layer the way App does while the controller shows it. */
function mountLayer(): HTMLElement {
    layer = mount(QuickChatCompact, {
        target: document.body,
        props: { onclose: () => { void controller.dismiss() }, onopenfull: () => { void controller.openFull() } },
    })
    flushSync()
    return document.querySelector<HTMLElement>('[data-part="quick-chat-compact"]')!
}

async function pressAndShow(): Promise<HTMLElement> {
    await controller.onPress()
    expect(controller.view.shown).toBe(true)
    return mountLayer()
}

function escapeKey(init: KeyboardEventInit = {}): KeyboardEvent {
    return new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true, ...init })
}

const leaveCalls = () => calls.filter(([command]) => command === 'quick_chat_compact_leave')

function seedAssistants(): void {
    DBState.db = {
        ...DBState.db,
        taskPresets: [{ id: 'p1', name: 'Fixer', instructions: 'Fix it.', model: 'gpt4o', persona: 'Voice.' }],
        utilityAssistants: [
            { v: 1, id: 'a-default', presetId: 'p1', name: 'Default one' },
            { v: 1, id: 'a-other', presetId: 'p1', name: 'Other one' },
        ],
        defaultUtilityAssistantId: 'a-default',
    } as never
}

//#endregion

beforeAll(() => {
    initHotkey()
})

beforeEach(async () => {
    h.desktop = true
    h.confirm.mockReset()
    h.confirm.mockResolvedValue(true)
    calls.length = 0
    rejectEnter = false
    rejectLeave = false
    enterHybrid = vi.fn(async () => true)
    openFull = vi.fn(async () => {})
    listenHandlers = new Map()
    resetPageStorageModeForTests()
    resetConversationWriter()
    DBState.db = { botPresets: [], characters: [], didFirstSetup: true, visibleModes: ['rp', 'hybrid', 'utility'], hideUnusedModes: false } as unknown as Database
    setPageStorageMode({ kind: 'store2' })
    utilityConversation.mode = 'utility'
    utilityConversation.preparing = false
    utilityConversation.runId = null
    await newUtilityConversation(async () => true)
    utilityDraft.text = ''
    utilityOpen.set(false)
    alertStore.set({ type: 'none', msg: '' })
    settingsOpen.set(false)
    controller = makeController()
})

afterEach(async () => {
    if (controller.view.shown) {
        await controller.dismiss()
    }
    if (layer) {
        unmount(layer)
        layer = null
    }
    setShellBackHandler(null)
    document.body.replaceChildren()
    settingsOpen.set(false)
    studioOpen.set(false)
    charGridOpen.set(false)
    PlaygroundStore.set(0)
    selectedCharID.set(-1)
    CustomGUISettingMenuStore.set(false)
    alertStore.set({ type: 'none', msg: '' })
    resetPageStorageModeForTests()
    utilityConversation.mode = 'utility'
    utilityConversation.runId = null
})

afterAll(() => {
    setShellBackHandler(null)
})

describe('the press', () => {
    test('T1: a press with Hybrid open enters the compact window and shows the layer', async () => {
        await controller.onPress()
        expect(enterHybrid).toHaveBeenCalledTimes(1)
        expect(calls).toEqual([['quick_chat_compact_enter', undefined]])
        expect(controller.view.shown).toBe(true)
        expect(compactLayerShown()).toBe(true)
        expect(hasOpenShell()).toBe(true)
    })

    test('start listens for the native event once and a press through it behaves the same; a non-desktop page does not listen', async () => {
        await controller.start()
        await controller.start()
        expect([...listenHandlers.keys()]).toEqual([QUICK_CHAT_EVENT])
        listenHandlers.get(QUICK_CHAT_EVENT)!()
        await vi.waitFor(() => expect(controller.view.shown).toBe(true))
        const web = makeController({ isDesktop: false })
        listenHandlers.clear()
        await web.start()
        expect(listenHandlers.size).toBe(0)
    })

    test('T3: a press while shown only focuses the composer; two presses during a pending ask make one ask', async () => {
        const ask = deferred<boolean>()
        enterHybrid.mockImplementationOnce(() => ask.promise)
        const first = controller.onPress()
        const second = controller.onPress()
        await second
        ask.resolve(true)
        await first
        expect(enterHybrid).toHaveBeenCalledTimes(1)
        expect(controller.view.shown).toBe(true)
        const root = mountLayer()
        document.body.focus()
        await controller.onPress()
        expect(enterHybrid).toHaveBeenCalledTimes(1)
        expect(calls.filter(([command]) => command === 'quick_chat_compact_enter')).toHaveLength(1)
        expect(document.activeElement).toBe(root.querySelector('[data-part="quick-chat-compact-input"]'))
    })

    test('a declined ask stops: no window change and nothing shown', async () => {
        enterHybrid.mockResolvedValueOnce(false)
        await controller.onPress()
        expect(calls).toEqual([])
        expect(controller.view.shown).toBe(false)
    })

    test('T3b: a covering alert or a task at the press, or a compact view that may not open, only reveals', async () => {
        alertStore.set({ type: 'ask', msg: 'Sure?' })
        await controller.onPress()
        expect(enterHybrid).not.toHaveBeenCalled()
        expect(calls).toEqual([])
        expect(controller.view.shown).toBe(false)
        alertStore.set({ type: 'none', msg: '' })
        const closed = makeController({ canCompact: async () => false })
        await closed.onPress()
        expect(enterHybrid).not.toHaveBeenCalled()
        expect(calls).toEqual([])
        expect(closed.view.shown).toBe(false)
        const task = makeController({ coveringShown: () => true })
        await task.onPress()
        expect(enterHybrid).not.toHaveBeenCalled()
        expect(task.view.shown).toBe(false)
    })

    test('T3b: Hybrid hidden, the welcome flow and the Custom GUI menu each refuse; otherwise it is available', async () => {
        expect(await quickChatCompactAvailable()).toBe(true)
        DBState.db.visibleModes = ['rp', 'utility']
        DBState.db.hideUnusedModes = true
        expect(await quickChatCompactAvailable()).toBe(false)
        DBState.db.visibleModes = ['rp', 'hybrid', 'utility']
        DBState.db.hideUnusedModes = false
        h.desktop = false
        expect(await quickChatCompactAvailable()).toBe(false)
        h.desktop = true
        DBState.db.didFirstSetup = false
        expect(await quickChatCompactAvailable()).toBe(false)
        DBState.db.didFirstSetup = true
        CustomGUISettingMenuStore.set(true)
        expect(await quickChatCompactAvailable()).toBe(false)
        CustomGUISettingMenuStore.set(false)
        expect(await quickChatCompactAvailable()).toBe(true)
    })

    test('T3c: an alert that opened while the window changed sends the window back and shows nothing', async () => {
        const slow = deferred<unknown>()
        const call = vi.fn(async (command: string, args?: Record<string, unknown>) => {
            calls.push([command, args])
            if (command === 'quick_chat_compact_enter') await slow.promise
            return undefined
        })
        const late = makeController({ call })
        const pressing = late.onPress()
        await vi.waitFor(() => expect(call).toHaveBeenCalledTimes(1))
        alertStore.set({ type: 'ask', msg: 'Sure?' })
        slow.resolve(undefined)
        await pressing
        expect(late.view.shown).toBe(false)
        expect(compactLayerShown()).toBe(false)
        expect(leaveCalls()).toEqual([['quick_chat_compact_leave', { minimize: false }]])
    })

    test('T4: a failed window change keeps the full window: nothing shown, no shell, no listener left', async () => {
        const log = vi.spyOn(console, 'error').mockImplementation(() => {})
        rejectEnter = true
        await controller.onPress()
        expect(controller.view.shown).toBe(false)
        expect(compactLayerShown()).toBe(false)
        expect(hasOpenShell()).toBe(false)
        expect(controller.view.busy).toBe(false)
        log.mockRestore()
    })

    test('T8: a focused field under the layer is blurred before the layer is shown', async () => {
        const field = document.createElement('input')
        document.body.append(field)
        field.focus()
        const shownAtBlur: boolean[] = []
        field.addEventListener('blur', () => shownAtBlur.push(controller.view.shown))
        await controller.onPress()
        expect(shownAtBlur).toEqual([false])
    })
})

describe('leaving', () => {
    test('T5: dismiss hides first, then restores and minimizes; a live run is untouched', async () => {
        utilityConversation.runId = 'run-1'
        await controller.onPress()
        const shownAtLeave: boolean[] = []
        const call = controller
        const original = calls.push.bind(calls)
        calls.push = ((...items: [string, Record<string, unknown> | undefined][]) => {
            if (items[0][0] === 'quick_chat_compact_leave') shownAtLeave.push(call.view.shown)
            return original(...items)
        }) as typeof calls.push
        await controller.dismiss()
        calls.push = original
        expect(shownAtLeave).toEqual([false])
        expect(leaveCalls()).toEqual([['quick_chat_compact_leave', { minimize: true }]])
        expect(controller.view.shown).toBe(false)
        expect(compactLayerShown()).toBe(false)
        expect(hasOpenShell()).toBe(false)
        expect(utilityConversation.runId).toBe('run-1')
        await controller.dismiss()
        expect(leaveCalls()).toHaveLength(1)
    })

    test('T6f: Open full chat restores without minimizing, then navigates, even when the restore fails', async () => {
        const log = vi.spyOn(console, 'error').mockImplementation(() => {})
        await controller.onPress()
        const leavesWhenNavigating: number[] = []
        openFull.mockImplementation(async () => { leavesWhenNavigating.push(leaveCalls().length) })
        await controller.openFull()
        expect(leaveCalls()).toEqual([['quick_chat_compact_leave', { minimize: false }]])
        expect(openFull).toHaveBeenCalledTimes(1)
        // The window is restored before the full chat is shown.
        expect(leavesWhenNavigating).toEqual([1])
        expect(controller.view.shown).toBe(false)
        await controller.onPress()
        rejectLeave = true
        await controller.leaveCompact('full')
        expect(openFull).toHaveBeenCalledTimes(2)
        log.mockRestore()
    })
})

describe('restoring the window without a navigation', () => {
    test('E3: restore leaves compact without minimizing and without opening the full chat; without a shown layer it does nothing', async () => {
        await controller.restore()
        expect(leaveCalls()).toEqual([])
        await controller.onPress()
        await controller.restore()
        expect(leaveCalls()).toEqual([['quick_chat_compact_leave', { minimize: false }]])
        expect(openFull).not.toHaveBeenCalled()
        expect(controller.view.shown).toBe(false)
    })
})

describe('the Hybrid entry for the compact view', () => {
    test('T2a: a locked Utility conversation asks once; no changes nothing; yes gives an empty Hybrid with the default assistant', async () => {
        seedAssistants()
        utilityConversation.turns = [{ role: 'user', content: 'hi' }, { role: 'assistant', content: 'yo', state: 'done' }]
        utilityConversation.runId = 'live'
        h.confirm.mockResolvedValueOnce(false)
        expect(await enterQuickChatConversation()).toBe(false)
        expect(h.confirm).toHaveBeenCalledTimes(1)
        expect(utilityConversation.mode).toBe('utility')
        expect(utilityConversation.turns).toHaveLength(2)
        h.confirm.mockResolvedValueOnce(true)
        expect(await enterQuickChatConversation()).toBe(true)
        expect(utilityConversation.mode).toBe('hybrid')
        expect(utilityConversation.turns).toHaveLength(0)
        expect(utilityConversation.assistantId).toBe('a-default')
    })

    test('T1: an already Hybrid conversation with turns is entered with no ask', async () => {
        seedAssistants()
        utilityConversation.mode = 'hybrid'
        utilityConversation.turns = [{ role: 'user', content: 'hi' }]
        expect(await enterQuickChatConversation()).toBe(true)
        expect(h.confirm).not.toHaveBeenCalled()
        expect(utilityConversation.turns).toHaveLength(1)
    })

    test('T2b: an empty, unlocked, unbound Hybrid conversation gets the default assistant with no ask', async () => {
        seedAssistants()
        utilityConversation.mode = 'hybrid'
        expect(await enterQuickChatConversation()).toBe(true)
        expect(h.confirm).not.toHaveBeenCalled()
        expect(utilityConversation.assistantId).toBe('a-default')
    })

    test('T2c: another assistant already bound, or turns present, stays as it is', async () => {
        seedAssistants()
        utilityConversation.mode = 'hybrid'
        expect(setUtilityAssistant('a-other')).toBe(true)
        expect(await enterQuickChatConversation()).toBe(true)
        expect(utilityConversation.assistantId).toBe('a-other')
        await newUtilityConversation(async () => true)
        utilityConversation.mode = 'hybrid'
        utilityConversation.turns = [{ role: 'user', content: 'hi' }]
        expect(await enterQuickChatConversation()).toBe(true)
        expect(utilityConversation.assistantId).toBeNull()
    })

    test('T2d: with no default assistant the conversation stays unbound and the entry still succeeds', async () => {
        seedAssistants()
        DBState.db.defaultUtilityAssistantId = undefined as never
        utilityConversation.mode = 'hybrid'
        expect(await enterQuickChatConversation()).toBe(true)
        expect(utilityConversation.assistantId).toBeNull()
    })
})

describe('Open full chat closes what lies over the Hybrid screen', () => {
    test('T6a: from Playground it resets the Playground screen and opens Utility', async () => {
        PlaygroundStore.set(2)
        await openFullChat()
        expect(get(PlaygroundStore)).toBe(0)
        expect(get(utilityOpen)).toBe(true)
    })

    test('T6b: from Settings with a back step registered it closes Settings outright without running the step', async () => {
        const step = vi.fn()
        setShellBackHandler(step)
        settingsOpen.set(true)
        await openFullChat()
        expect(get(settingsOpen)).toBe(false)
        expect(step).not.toHaveBeenCalled()
    })

    test('T6c: from Studio it closes through the Studio close, which flushes the held fields once', async () => {
        const flush = vi.fn()
        const unregister = registerStudioField(flush)
        studioOpen.set(true)
        await openFullChat()
        expect(get(studioOpen)).toBe(false)
        expect(flush).toHaveBeenCalledTimes(1)
        expect(flush).toHaveBeenCalledWith('leave')
        expect(get(settingsOpen)).toBe(false)
        unregister()
    })

    test('T6d: from the character grid it closes the grid', async () => {
        charGridOpen.set(true)
        await openFullChat()
        expect(get(charGridOpen)).toBe(false)
    })

    test('T6e: from an RP chat it leaves the chat and keeps the conversation and draft', async () => {
        selectedCharID.set(3)
        utilityDraft.text = 'half typed'
        const id = utilityConversation.conversationId
        await openFullChat()
        expect(get(selectedCharID)).toBe(-1)
        expect(utilityConversation.conversationId).toBe(id)
        expect(utilityDraft.text).toBe('half typed')
    })
})

describe('Escape while the compact layer is shown', () => {
    test('C2a: Escape with focus on the body dismisses the layer and leaves Settings open underneath', async () => {
        settingsOpen.set(true)
        await pressAndShow()
        ;(document.activeElement as HTMLElement | null)?.blur()
        expect(document.activeElement).toBe(document.body)
        const ev = escapeKey()
        document.body.dispatchEvent(ev)
        expect(controller.view.shown).toBe(false)
        expect(leaveCalls()).toEqual([['quick_chat_compact_leave', { minimize: true }]])
        expect(get(settingsOpen)).toBe(true)
        expect(ev.defaultPrevented).toBe(true)
    })

    test('C2b: the layer root takes focus (a click on its text), and Escape on it dismisses like on the body', async () => {
        settingsOpen.set(true)
        const root = await pressAndShow()
        expect(root.getAttribute('tabindex')).toBe('-1')
        root.focus()
        expect(document.activeElement).toBe(root)
        root.dispatchEvent(escapeKey())
        expect(controller.view.shown).toBe(false)
        expect(leaveCalls()).toHaveLength(1)
        expect(get(settingsOpen)).toBe(true)
    })

    test('C2c: an Escape the IME composes with changes nothing, whether isComposing or keyCode 229', async () => {
        settingsOpen.set(true)
        const root = await pressAndShow()
        const field = root.querySelector<HTMLTextAreaElement>('[data-part="quick-chat-compact-input"]')!
        field.focus()
        field.dispatchEvent(escapeKey({ isComposing: true }))
        field.dispatchEvent(escapeKey({ keyCode: 229 }))
        expect(controller.view.shown).toBe(true)
        expect(leaveCalls()).toEqual([])
        expect(get(settingsOpen)).toBe(true)
    })

    test('C2d: an Escape that answers an alert over the layer closes the alert only', async () => {
        settingsOpen.set(true)
        await pressAndShow()
        alertStore.set({ type: 'normal', msg: 'Note' })
        // The alert dialog takes focus when it opens, so no text field of the layer holds it; the document handler
        // leaves an unmodified key alone while a text field is focused.
        ;(document.activeElement as HTMLElement | null)?.blur()
        document.body.dispatchEvent(escapeKey())
        expect(get(alertStore).type).toBe('none')
        expect(controller.view.shown).toBe(true)
        expect(leaveCalls()).toEqual([])
        expect(get(settingsOpen)).toBe(true)
    })

    test('C2e: a sheet shell registered before the layer does not close on its own Escape listener', async () => {
        const closeSheet = vi.fn()
        const token = {}
        const release = registerShell(token)
        window.addEventListener('keydown', (event) => {
            if (event.key === 'Escape' && isTopmostShell(token)) closeSheet()
        }, true)
        const root = await pressAndShow()
        root.dispatchEvent(escapeKey())
        expect(closeSheet).not.toHaveBeenCalled()
        expect(controller.view.shown).toBe(false)
        expect(isTopmostShell(token)).toBe(true)
        release()
    })

    test('C2f: after dismissing, Escape reaches the document handler again and no shell is left open', async () => {
        settingsOpen.set(true)
        const root = await pressAndShow()
        root.dispatchEvent(escapeKey())
        expect(controller.view.shown).toBe(false)
        expect(hasOpenShell()).toBe(false)
        // App unmounts the layer when it is hidden, which takes the composer's focus with it.
        unmount(layer!)
        layer = null
        document.body.dispatchEvent(escapeKey())
        expect(get(settingsOpen)).toBe(false)
    })

    test('a repeated Escape dismisses once', async () => {
        const root = await pressAndShow()
        root.dispatchEvent(escapeKey({ repeat: true }))
        expect(controller.view.shown).toBe(true)
        expect(leaveCalls()).toEqual([])
    })
})

describe('Tab while the compact layer is shown', () => {
    test('C11: a sheet shell registered before the layer neither traps Tab nor takes focus', async () => {
        const sheet = document.createElement('div')
        const inside = document.createElement('button')
        sheet.append(inside)
        document.body.append(sheet)
        const token = {}
        const release = registerShell(token)
        window.addEventListener('keydown', (event) => {
            if (!isTopmostShell(token)) return
            trapTab(event, sheet)
        }, true)
        const root = await pressAndShow()
        const field = root.querySelector<HTMLTextAreaElement>('[data-part="quick-chat-compact-input"]')!
        field.focus()
        const ev = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true })
        field.dispatchEvent(ev)
        expect(ev.defaultPrevented).toBe(false)
        expect(document.activeElement).toBe(field)
        release()
        await tick()
    })
})

describe('the toast stack over the compact layer', () => {
    test('R21: the stack stays unpaused and unlocked above the shown compact layer, so an Undo toast is pressable', async () => {
        let time = 0
        const clock: ToastClock = { now: () => time, after: () => () => {} }
        const host = createToastHost({ clock })
        const view = mount(ToastHostView, { target: document.body, props: { host } })
        flushSync()
        await pressAndShow()
        host.postUndo({ text: 'Removed', actionLabel: 'Undo', action: { id: 'u', run: () => ({ ok: true, text: 'Restored' }), failedText: 'FAILED' } })
        flushSync()
        const root = document.querySelector<HTMLElement>('[data-part="toast-host"]')!
        expect(root.hasAttribute('data-paused')).toBe(false)
        expect(root.hasAttribute('inert')).toBe(false)
        time += 1
        unmount(view)
    })
})
