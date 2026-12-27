// @vitest-environment jsdom

/**
 * A dialog that waits for an answer posts one system notice while nobody can see the app. REAL: the alert entries, the
 * prompt controller, the notice module and the tray and minimized facts. STUBBED: the web Notification (a recording
 * class), the transport kind, the Android reply notifications and the alert store.
 */
import { writable } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const h = vi.hoisted(() => ({ desktop: true, android: false, open: vi.fn(async () => {}), notify: vi.fn(), cancel: vi.fn() }))

vi.mock(import('./stores.svelte'), () => ({
    alertStore: writable({ type: 'none', msg: '' }),
}) as unknown as typeof import('./stores.svelte'))
vi.mock(import('./storage/database.svelte'), () => ({
    getDatabase: vi.fn(() => ({})),
}) as unknown as typeof import('./storage/database.svelte'))
vi.mock(import('./platform'), () => ({
    isTauri: false,
    isNodeServer: false,
}) as unknown as typeof import('./platform'))
vi.mock('./storage/tauriByteTransport', () => ({
    isDesktopTransport: () => h.desktop,
    isAndroidTransport: () => h.android,
}))
vi.mock('./android/replyNotifications.svelte', () => ({
    notifyReply: h.notify,
    cancelReplyNotification: h.cancel,
}))
vi.mock('../lib/Utility/hybridEntry', () => ({ openWaitingQuestions: h.open }))

import { alertConfirm, alertInput, alertSelect, alertToolApproval, type ToolApprovalView } from './alert'
import { answerShownPrompt, resetAlertPromptsForTests, setHeadlessPrompts } from './alertPrompts'
import { holdNeedsYou, releaseNeedsYou } from './android/needsYouNotice'
import { setInTray, setWindowMinimized } from './desktopShell/trayState.svelte'
import { installDialogWaitNotice } from './dialogWaitNotice'
import { closeWaitingNotice, openWaitingNotice, waitUnseen } from './process/utility/utilityWaitingNotice'
import { alertStore } from './stores.svelte'

interface Posted {
    title: string
    options: { body?: string }
    closed: boolean
    onclick: null | (() => void)
}

const posted: Posted[] = []

class FakeNotification {
    static get permission() { return 'granted' }
    static async requestPermission() { return 'granted' }
    private record: Posted
    constructor(title: string, options: Posted['options']) {
        this.record = { title, options, closed: false, onclick: null }
        posted.push(this.record)
    }
    set onclick(fn: () => void) { this.record.onclick = fn }
    close() { this.record.closed = true }
}

const standing = () => posted.filter((notice) => !notice.closed)
const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0))
const view: ToolApprovalView = { server: 's', action: [], summary: 'call', instructionTarget: false, offerAlways: false, replacement: null }

function setVisibility(state: 'hidden' | 'visible'): void {
    Object.defineProperty(document, 'visibilityState', { value: state, configurable: true })
    document.dispatchEvent(new Event('visibilitychange'))
}

let stop: () => void = () => {}
const parked = {}

beforeEach(() => {
    posted.length = 0
    h.desktop = true
    h.android = false
    h.notify.mockReset()
    h.cancel.mockReset()
    h.open.mockClear()
    vi.stubGlobal('Notification', FakeNotification)
    stop = installDialogWaitNotice()
})

afterEach(async () => {
    closeWaitingNotice(parked)
    resetAlertPromptsForTests()
    alertStore.set({ type: 'none', msg: '' })
    stop()
    setInTray(false)
    setWindowMinimized(false)
    setVisibility('visible')
    await settle()
    vi.unstubAllGlobals()
})

const entries: Array<[string, () => Promise<unknown>]> = [
    ['alertToolApproval', () => alertToolApproval(view)],
    ['alertConfirm', () => alertConfirm('a question')],
    ['alertInput', () => alertInput('a question')],
    ['alertSelect', () => alertSelect(['a', 'b'])],
]

describe('a waiting dialog', () => {
    test.each(entries)('%s posts one notice while hidden, with the app text, and closes it on the answer', async (_name, ask) => {
        setInTray(true)
        const answer = ask()
        await settle()
        expect(posted).toHaveLength(1)
        expect(posted[0].title).toBe('Waiting for you')
        expect(posted[0].options.body).toBe('Open the app to answer and continue.')

        expect(answerShownPrompt('no')).toBe(true)
        await answer
        expect(posted[0].closed).toBe(true)
        expect(posted).toHaveLength(1)
    })

    test.each(entries)('%s posts nothing while the app is seen', async (_name, ask) => {
        const answer = ask()
        await settle()
        expect(posted).toHaveLength(0)
        answerShownPrompt('no')
        await answer
    })

    test('a signal abort closes the notice', async () => {
        setInTray(true)
        const controller = new AbortController()
        const answer = alertConfirm('a question', { signal: controller.signal })
        await settle()
        controller.abort()
        await answer
        expect(standing()).toEqual([])
        expect(posted).toHaveLength(1)
    })

    test('two queued prompts share one notice until both end', async () => {
        setInTray(true)
        const first = alertConfirm('one')
        const second = alertConfirm('two')
        await settle()
        expect(posted).toHaveLength(1)
        answerShownPrompt('yes')
        await first
        expect(standing()).toHaveLength(1)
        answerShownPrompt('yes')
        await second
        expect(standing()).toEqual([])
        expect(posted).toHaveLength(1)
    })

    test.each([
        ['the tray', () => setInTray(true), () => setInTray(false)],
        ['a minimized window', () => setWindowMinimized(true), () => setWindowMinimized(false)],
        ['a hidden document', () => setVisibility('hidden'), () => setVisibility('visible')],
    ])('%s counts: showing the app closes the notice and leaving again posts it again', async (_name, leave, come) => {
        const answer = alertConfirm('a question')
        await settle()
        expect(posted).toHaveLength(0)
        leave()
        expect(standing()).toHaveLength(1)
        come()
        expect(standing()).toEqual([])
        leave()
        expect(standing()).toHaveLength(1)
        expect(posted).toHaveLength(2)
        answerShownPrompt('yes')
        await answer
        expect(standing()).toEqual([])
    })

    test('a headless ask posts nothing', async () => {
        setInTray(true)
        setHeadlessPrompts(true, { onNotice: () => {}, onPending: () => {} })
        const controller = new AbortController()
        const answer = alertInput('a question')
        void alertConfirm('another', { signal: controller.signal })
        await settle()
        expect(posted).toHaveLength(0)
        controller.abort()
        void answer
    })

    test('a parked question that has its own notice does not silence a dialog', async () => {
        setInTray(true)
        openWaitingNotice(parked)
        const answer = alertConfirm('a question')
        await settle()
        expect(posted).toHaveLength(2)
        answerShownPrompt('yes')
        await answer
        expect(posted.map((notice) => notice.closed)).toEqual([false, true])
    })

    test('a dialog that ends while a run still waits behind a parked question drops the shared notice', async () => {
        setInTray(true)
        openWaitingNotice(parked)
        const endRun = waitUnseen('run')
        const answer = alertConfirm('a question')
        await settle()
        answerShownPrompt('yes')
        await answer
        expect(posted.map((notice) => notice.closed)).toEqual([false, true])
        endRun()
    })

    test('a run and its approval dialog in the tray share one notice whose click opens the sheet', async () => {
        setInTray(true)
        const endRun = waitUnseen('run')
        const answer = alertToolApproval(view)
        await settle()
        expect(posted).toHaveLength(1)
        expect(posted[0].title).toBe('A run is waiting for you')
        const focus = vi.spyOn(window, 'focus').mockImplementation(() => {})
        posted[0].onclick?.()
        await settle()
        expect(h.open).toHaveBeenCalledTimes(1)
        answerShownPrompt('deny')
        await answer
        endRun()
        expect(standing()).toEqual([])
        focus.mockRestore()
    })

    test('a click on a notice for a dialog alone only focuses the window', async () => {
        setInTray(true)
        const answer = alertConfirm('a question')
        await settle()
        const focus = vi.spyOn(window, 'focus').mockImplementation(() => {})
        posted[0].onclick?.()
        await settle()
        expect(focus).toHaveBeenCalledTimes(1)
        expect(h.open).not.toHaveBeenCalled()
        answerShownPrompt('yes')
        await answer
        focus.mockRestore()
    })
})

describe('a waiting dialog on Android', () => {
    beforeEach(() => {
        h.desktop = false
        h.android = true
    })

    test('posts once under the needs-you key while hidden and cancels it on the answer', async () => {
        const answer = alertConfirm('a question')
        await settle()
        expect(h.notify).not.toHaveBeenCalled()
        setVisibility('hidden')
        const second = alertConfirm('two')
        await settle()
        expect(h.notify.mock.calls).toEqual([['utility:needs-you', 'Waiting for you', 'Open the app to answer and continue.', false]])
        answerShownPrompt('yes')
        await answer
        expect(h.cancel).not.toHaveBeenCalled()
        answerShownPrompt('yes')
        await second
        expect(h.cancel.mock.calls).toEqual([['utility:needs-you']])
        expect(posted).toHaveLength(0)
    })

    test('shares the key with a standing Utility notice: no second post and no early cancel', async () => {
        setVisibility('hidden')
        const utility = {}
        holdNeedsYou(utility)
        const answer = alertConfirm('a question')
        await settle()
        expect(h.notify).toHaveBeenCalledTimes(1)
        answerShownPrompt('yes')
        await answer
        expect(h.cancel).not.toHaveBeenCalled()
        releaseNeedsYou(utility)
        expect(h.cancel).toHaveBeenCalledTimes(1)
    })

    test('a Utility notice ending does not cancel a standing dialog notice', async () => {
        setVisibility('hidden')
        const answer = alertConfirm('a question')
        await settle()
        const utility = {}
        holdNeedsYou(utility)
        releaseNeedsYou(utility)
        expect(h.notify).toHaveBeenCalledTimes(1)
        expect(h.cancel).not.toHaveBeenCalled()
        answerShownPrompt('yes')
        await answer
        expect(h.cancel).toHaveBeenCalledTimes(1)
    })
})
