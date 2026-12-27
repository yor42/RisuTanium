// @vitest-environment jsdom

/**
 * What a click on the system notification of a finished character reply does (`announceReply`): the window comes forward
 * and the opener the app set is given the notice's own ids, whether or not that open succeeds. REAL: `replyNotice` and the
 * toast host. STUBBED: the chat read, the opener and the browser's `Notification` and `Audio`. The open itself runs
 * through the real launch rules in `launchTarget.changeChar.svelte.test.ts`.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const open = vi.hoisted(() => vi.fn())

vi.mock('src/ts/stores.svelte', async () => {
    const { writable } = await import('svelte/store')
    return { DBState: { db: { notification: true } }, selectedCharID: writable(-1), DynamicGUI: writable(false), sideBarStore: writable(false), ShowRealmFrameStore: writable('') }
})
vi.mock('src/ts/process/chatOrigin', () => ({
    readAt: (_origin: unknown, read: (context: unknown) => void) => read({ owner: { name: 'Ann', image: '' }, chat: { name: 'Chat 2' } }),
    isShownChat: () => false,
}))
vi.mock('src/ts/storage/tauriByteTransport', () => ({ isAndroidTransport: () => false }))

import { announceReply, setReplyNoticeChatOpener } from '../replyNotice'
import { resetToastHostForTests } from '../../toast/toastHost.svelte'

class FakeNotification {
    static permission = 'granted'
    static posted: FakeNotification[] = []
    onclick: (() => void) | null = null
    constructor() {
        FakeNotification.posted.push(this)
    }
}

beforeEach(() => {
    FakeNotification.posted = []
    open.mockReset().mockResolvedValue(undefined)
    setReplyNoticeChatOpener(open)
    resetToastHostForTests()
    vi.stubGlobal('Notification', FakeNotification)
    vi.stubGlobal('Audio', class { play(): Promise<void> { return Promise.resolve() } })
    vi.spyOn(console, 'error').mockImplementation(() => { })
})

afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
})

function click(): void {
    announceReply({ origin: { chaId: 'cha-1', chatId: 'chat-2' }, outcome: 'reply' }, undefined)
    FakeNotification.posted[0].onclick!()
}

describe('a click on a reply notice', () => {
    test('R1: opens the chat the notice is about, by its own ids', async () => {
        const focus = vi.spyOn(window, 'focus').mockImplementation(() => { })

        click()

        await vi.waitFor(() => expect(open).toHaveBeenCalledWith('cha-1', 'chat-2'))
        expect(focus).toHaveBeenCalledTimes(1)
    })

    test('R2: focuses the window even when the open rejects, and logs the failure', async () => {
        const focus = vi.spyOn(window, 'focus').mockImplementation(() => { })
        const failure = new Error('open failed')
        open.mockRejectedValue(failure)

        click()

        expect(focus).toHaveBeenCalledTimes(1)
        await vi.waitFor(() => expect(console.error).toHaveBeenCalledWith(failure))
    })
})
