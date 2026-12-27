// @vitest-environment jsdom

/**
 * The notice of a finished Hybrid or Utility reply: when it is posted, what it says and what a click does. REAL: the notice
 * module, the reply end door, the shared notice of `replyNotice`, the on-screen leaf, the chat surface state, the Utility
 * screen rule, the assistant and title readers and the toast host. STUBBED: the stores, the compact layer's controller, the
 * saved conversation lookup, the module that holds the open conversation, the platform, the Android host object and the
 * browser's `Notification` and `Audio`.
 */
import { flushSync } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const world = vi.hoisted(() => ({
    android: false,
    compact: false,
    saved: undefined as { record: { id: string, title: string } } | undefined,
}))
const openReply = vi.hoisted(() => vi.fn(async () => { }))

vi.mock('src/ts/stores.svelte', async () => {
    const { writable } = await import('svelte/store')
    return {
        DBState: { db: {} },
        selectedCharID: writable(-1),
        PlaygroundStore: writable(0),
        DynamicGUI: writable(false),
        sideBarStore: writable(false),
        ShowRealmFrameStore: writable(''),
    }
})
vi.mock('src/ts/quickChat/compactController.svelte', () => ({ quickChatCompact: { view: { get shown() { return world.compact } } } }))
vi.mock('src/ts/storage/tauriByteTransport', () => ({ isAndroidTransport: () => world.android, isDesktopTransport: () => true }))
vi.mock('../conversations/conversationStore', () => ({ getSavedConversation: () => world.saved, titleOf: (text: string) => text }))
vi.mock('../utilityConversation.svelte', async () => (await import('./utilityReplyNoticeEngine.svelte')))
vi.mock('../schedules/conversationOpen', () => ({ openReplyConversation: openReply }))

import { language } from 'src/lang'
import { fillLang } from 'src/lang/fill'
import { chatSurface, resetChatSurfaceForTests } from 'src/lib/ChatScreens/chatSurface.svelte'
import { hideSideChatLayer, showSideChatLayer } from 'src/lib/SideChat/sideChatLayerState.svelte'
import { utilityOpen } from 'src/lib/Utility/utilityGate'
import { holdChatView, installChatOnScreen, resetChatOnScreenForTests } from 'src/ts/process/chatOnScreen.svelte'
import { setPageStorageMode } from 'src/ts/storage/pageStorageMode'
import { DBState, PlaygroundStore, selectedCharID } from 'src/ts/stores.svelte'
import { resetToastHostForTests, toastHost } from 'src/ts/toast/toastHost.svelte'
import { setInTray } from 'src/ts/desktopShell/trayState.svelte'
import { noteUtilityReplyEnd, type UtilityReplyEnd } from '../utilityReplyEnd'
import { installUtilityReplyNotices } from '../utilityReplyNotice'
import { installReplyNotifications, state as replyNotificationState } from 'src/ts/android/replyNotifications.svelte'
import { utilityConversation } from './utilityReplyNoticeEngine.svelte'

class FakeNotification {
    static permission = 'granted'
    static posted: FakeNotification[] = []
    onclick: (() => void) | null = null
    constructor(public title: string, public options: { body: string }) {
        FakeNotification.posted.push(this)
    }
}

const chimes = { count: 0 }
let visibility: 'visible' | 'hidden' = 'visible'
let remove: () => void = () => { }

function end(extra: Partial<UtilityReplyEnd> = {}): UtilityReplyEnd {
    return { conversationId: 'open', mode: 'utility', assistantId: null, openConversationId: () => 'open', ...extra }
}

const chips = () => toastHost.visible

beforeEach(() => {
    world.android = false
    world.compact = false
    world.saved = { record: { id: 'open', title: 'Trip plan' } }
    chimes.count = 0
    visibility = 'visible'
    FakeNotification.permission = 'granted'
    FakeNotification.posted = []
    openReply.mockClear()
    DBState.db = { notification: true, characters: [] } as never
    vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visibility)
    vi.stubGlobal('Notification', FakeNotification)
    vi.stubGlobal('Audio', class {
        play(): Promise<void> {
            chimes.count += 1
            return Promise.resolve()
        }
    })
    resetToastHostForTests()
    resetChatSurfaceForTests()
    resetChatOnScreenForTests()
    hideSideChatLayer()
    setPageStorageMode({ kind: 'store2' })
    selectedCharID.set(-1)
    PlaygroundStore.set(0)
    utilityOpen.set(false)
    installChatOnScreen()
    holdChatView()
    remove = installUtilityReplyNotices()
})

afterEach(() => {
    remove()
    resetToastHostForTests()
    resetChatOnScreenForTests()
    resetChatSurfaceForTests()
    hideSideChatLayer()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
})

function expectPosted(count: 0 | 1): void {
    expect(chips()).toHaveLength(count)
    expect(chimes.count).toBe(count)
    expect(FakeNotification.posted).toHaveLength(count)
}

describe('R7: when the notice is posted', () => {
    test('nothing while the Utility screen shows the conversation', () => {
        utilityOpen.set(true)

        noteUtilityReplyEnd(end())

        expectPosted(0)
    })

    test('nothing while the Quick Chat compact view is shown', () => {
        world.compact = true

        noteUtilityReplyEnd(end())

        expectPosted(0)
    })

    test('nothing while the side-chat layer is shown', () => {
        showSideChatLayer()

        noteUtilityReplyEnd(end())

        expectPosted(0)
    })

    // Both layers lie above whatever covers the chat view, so the cover must not count against them.
    test.each<[string, () => void]>([
        ['the compact view', () => { world.compact = true }],
        ['the side-chat layer', () => { showSideChatLayer() }],
    ])('nothing while %s is shown over a covered chat view', (_name, arrange) => {
        arrange()
        chatSurface.hidden = true

        noteUtilityReplyEnd(end())

        expectPosted(0)
    })

    test.each<[string, () => void]>([
        ['Settings lies over the screen', () => { utilityOpen.set(true); chatSurface.hidden = true }],
        ['Home is shown', () => { }],
        ['a character chat is open', () => { utilityOpen.set(true); selectedCharID.set(0) }],
        ['the Playground is open', () => { utilityOpen.set(true); PlaygroundStore.set(1) }],
        ['the page is hidden on the Utility screen', () => { utilityOpen.set(true); visibility = 'hidden' }],
        ['the page is hidden with the compact view', () => { world.compact = true; visibility = 'hidden' }],
    ])('one chip, one chime and one system notice while %s', (_name, arrange) => {
        arrange()

        noteUtilityReplyEnd(end())

        expectPosted(1)
    })

    test.each<[string, () => void]>([
        ['the Utility screen', () => { utilityOpen.set(true) }],
        ['the compact view', () => { world.compact = true }],
    ])('one notice while the window is in the tray with %s open', (_name, arrange) => {
        arrange()
        setInTray(true)
        try {
            noteUtilityReplyEnd(end())
        } finally {
            setInTray(false)
        }

        expectPosted(1)
    })

    test.each<[string, () => void]>([
        ['the Utility screen', () => { utilityOpen.set(true) }],
        ['the compact view', () => { world.compact = true }],
        ['the side-chat layer', () => { showSideChatLayer() }],
    ])('another conversation open behind %s posts the notice', (_name, arrange) => {
        arrange()

        noteUtilityReplyEnd(end({ openConversationId: () => 'other' }))

        expectPosted(1)
    })

    test.each<[string, () => void]>([
        ['the setting is off', () => { DBState.db.notification = false }],
        ['permission is missing', () => { FakeNotification.permission = 'denied' }],
    ])('chip and chime only when %s', (_name, arrange) => {
        arrange()

        noteUtilityReplyEnd(end())

        expect(chips()).toHaveLength(1)
        expect(chimes.count).toBe(1)
        expect(FakeNotification.posted).toEqual([])
    })

    test('installing twice posts one notice, and the remover stops it', () => {
        expect(installUtilityReplyNotices()).toBe(remove)
        noteUtilityReplyEnd(end())
        expectPosted(1)

        remove()
        noteUtilityReplyEnd(end())

        expectPosted(1)
    })

    test('a click on the system notice opens the conversation that replied', () => {
        const focus = vi.spyOn(window, 'focus').mockImplementation(() => { })
        noteUtilityReplyEnd(end({ conversationId: 'conv-9' }))

        FakeNotification.posted[0].onclick!()

        expect(focus).toHaveBeenCalledTimes(1)
        expect(openReply).toHaveBeenCalledWith('conv-9')
    })
})

describe('#3042: the notice on Android', () => {
    const host = { refresh: vi.fn(), notifyState: vi.fn(), cancel: vi.fn() }
    const key = 'utility:reply:open'

    const switchOn = (optedIn: boolean, enabled = true): void => {
        window.__risuTaniumReplyNotificationsState!({ optedIn, enabled })
    }

    beforeEach(() => {
        remove()
        world.android = true
        utilityConversation.conversationId = 'open'
        for (const call of Object.values(host)) {
            call.mockReset()
        }
        window.__risuTaniumReplyNotificationsHost = host
        installReplyNotifications()
        switchOn(true)
        remove = installUtilityReplyNotices()
    })

    afterEach(() => {
        delete window.__risuTaniumReplyNotificationsHost
        replyNotificationState.known = false
        replyNotificationState.optedIn = false
        replyNotificationState.enabled = false
    })

    const notices = () => host.notifyState.mock.calls.map(([json]) => JSON.parse(json as string) as Record<string, unknown>)

    test('one sounding notification from a hidden page, with the conversation as its target and not its title', () => {
        utilityOpen.set(true)
        visibility = 'hidden'

        noteUtilityReplyEnd(end())

        expect(notices()).toEqual([{
            v: 2,
            key,
            name: language.utility.title,
            text: language.replyNoticeText,
            publicTitle: language.replyNoticePublicTitle,
            conversationId: 'open',
            avatar: null,
            silent: false,
        }])
        expect(JSON.stringify(notices())).not.toContain('Trip plan')
        expect(chimes.count).toBe(0)
        expect(chips()).toHaveLength(1)
        expect(FakeNotification.posted).toEqual([])
    })

    test('a visible page on another screen chimes itself, so the notification is silent', () => {
        noteUtilityReplyEnd(end())

        expect(notices()).toMatchObject([{ key, silent: true }])
        expect(chimes.count).toBe(1)
    })

    test('nothing at all while the conversation is on screen', () => {
        utilityOpen.set(true)

        noteUtilityReplyEnd(end())

        expect(notices()).toEqual([])
        expect(chips()).toEqual([])
        expect(chimes.count).toBe(0)
    })

    test.each([
        ['the switch is off', false, true],
        ['Android does not show notifications', true, false],
    ])('chip and chime but no notification while %s', (_name, optedIn, enabled) => {
        switchOn(optedIn, enabled)
        visibility = 'hidden'

        noteUtilityReplyEnd(end())

        expect(notices()).toEqual([])
        expect(chips()).toHaveLength(1)
        expect(chimes.count).toBe(1)
    })

    describe('goes away', () => {
        const comeBack = (): void => {
            visibility = 'visible'
            document.dispatchEvent(new Event('visibilitychange'))
            flushSync()
        }
        const goAway = (): void => {
            visibility = 'hidden'
            document.dispatchEvent(new Event('visibilitychange'))
            flushSync()
        }

        test('when the app comes back to the conversation', async () => {
            utilityOpen.set(true)
            goAway()
            host.cancel.mockClear()

            comeBack()

            await vi.waitFor(() => { flushSync(); expect(host.cancel).toHaveBeenCalledWith(key) })
        })

        test.each<[string, () => void]>([
            ['the Utility screen', () => { utilityOpen.set(true) }],
            ['the side-chat layer', () => { showSideChatLayer() }],
        ])('when %s opens on the conversation', async (_name, arrange) => {
            flushSync()
            expect(host.cancel).not.toHaveBeenCalled()

            arrange()
            flushSync()

            await vi.waitFor(() => { flushSync(); expect(host.cancel).toHaveBeenCalledWith(key) })
        })

        test('only for the conversation that is shown', async () => {
            utilityConversation.conversationId = 'other'
            utilityOpen.set(true)
            flushSync()
            await vi.waitFor(() => { flushSync(); expect(host.cancel).toHaveBeenCalledWith('utility:reply:other') })
            expect(host.cancel).not.toHaveBeenCalledWith(key)

            utilityConversation.conversationId = 'open'
            flushSync()

            expect(host.cancel).toHaveBeenCalledWith(key)
        })

        test('not while Settings covers the screen, and not after the notices were stopped', async () => {
            utilityOpen.set(true)
            flushSync()
            await vi.waitFor(() => { flushSync(); expect(host.cancel).toHaveBeenCalled() })
            chatSurface.hidden = true
            flushSync()
            host.cancel.mockClear()

            goAway()
            comeBack()
            expect(host.cancel).not.toHaveBeenCalled()

            remove()
            chatSurface.hidden = false
            flushSync()
            expect(host.cancel).not.toHaveBeenCalled()
        })
    })
})

describe('R8: what the notice says', () => {
    const titleOfEnd = (extra: Partial<UtilityReplyEnd>): string => {
        noteUtilityReplyEnd(end(extra))
        return FakeNotification.posted[0].title
    }

    test('names the assistant, with the conversation title as sub line and body', () => {
        DBState.db.utilityAssistants = [{ v: 1, id: 'a1', presetId: 'p1', name: 'Iris the second' }] as never

        expect(titleOfEnd({ assistantId: 'a1', mode: 'hybrid' })).toBe(fillLang(language.replyFinishedElsewhere, { name: 'Iris the second' }))
        expect(chips()[0]).toMatchObject({ text: FakeNotification.posted[0].title, sub: 'Trip plan' })
        expect(FakeNotification.posted[0].options.body).toBe('Trip plan')
    })

    test('names Hybrid when the chat has no assistant', () => {
        expect(titleOfEnd({ mode: 'hybrid' })).toBe(fillLang(language.replyFinishedElsewhere, { name: language.utility.titleHybrid }))
    })

    test('names Utility for a Utility conversation', () => {
        expect(titleOfEnd({})).toBe(fillLang(language.replyFinishedElsewhere, { name: language.utility.title }))
    })

    test.each<[string, typeof world.saved]>([
        ['an unsaved conversation', undefined],
        ['a conversation with an empty title', { record: { id: 'open', title: '' } }],
    ])('calls %s untitled', (_name, saved) => {
        world.saved = saved

        noteUtilityReplyEnd(end())

        expect(chips()[0].sub).toBe(language.utility.history.untitled)
        expect(FakeNotification.posted[0].options.body).toBe(language.utility.history.untitled)
    })
})
