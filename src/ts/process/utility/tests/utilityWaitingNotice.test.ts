// @vitest-environment jsdom

/**
 * The desktop system notice of a parked Utility question (W-T10). REAL: the registry and the notice module.
 * STUBBED: the web Notification (a recording class), the transport kind and the open entry.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const h = vi.hoisted(() => ({ desktop: true, open: vi.fn(async () => {}) }))

vi.mock('../../../storage/tauriByteTransport', () => ({
    isDesktopTransport: () => h.desktop,
    isAndroidTransport: () => false,
}))
vi.mock('../../../../lib/Utility/hybridEntry', () => ({ openWaitingQuestions: h.open }))

import { PARKING_PROMPTS, parkedCount, resetParkedQuestions } from '../utilityParkedQuestions.svelte'

interface Posted {
    title: string
    options: { body?: string, silent?: boolean, tag?: string }
    closed: boolean
    onclick: null | (() => void)
}

const posted: Posted[] = []
let permission: 'default' | 'granted' | 'denied' = 'default'
let requests = 0
let dismissPrompt = false

class FakeNotification {
    static get permission() { return permission }
    static async requestPermission() {
        requests += 1
        if (!dismissPrompt) {
            permission = 'granted'
        }
        return permission
    }
    private record: Posted
    constructor(title: string, options: Posted['options']) {
        this.record = { title, options, closed: false, onclick: null }
        posted.push(this.record)
    }
    set onclick(fn: () => void) { this.record.onclick = fn }
    close() { this.record.closed = true }
}

const park = () => PARKING_PROMPTS.confirmCap({ phase: 'pre-send', used: 1, limit: 1 })
const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0))

beforeEach(() => {
    posted.length = 0
    requests = 0
    dismissPrompt = false
    permission = 'default'
    h.desktop = true
    h.open.mockClear()
    vi.stubGlobal('Notification', FakeNotification)
})

afterEach(() => {
    resetParkedQuestions()
    vi.unstubAllGlobals()
})

describe('W-T10 the desktop notice of a parked question', () => {
    test('an undecided permission is requested once, and a grant posts one silent notice per parked entry', async () => {
        void park()
        void park()
        await settle()
        expect(requests).toBe(1)
        expect(parkedCount()).toBe(2)
        expect(posted).toHaveLength(2)
        for (const notice of posted) {
            expect(notice.options).toMatchObject({ silent: true })
            expect(notice.title).toBe('A run is waiting for you')
            expect(notice.options.body).toBe('Open RisuTanium to answer.')
        }
        // One toast per question: a shared tag would let the host replace the older notice.
        expect(new Set(posted.map((notice) => notice.options.tag)).size).toBe(2)
    })

    test('closing one entry closes only its own notice', async () => {
        permission = 'granted'
        const controller = new AbortController()
        void PARKING_PROMPTS.confirmCap({ phase: 'in-run', used: 1, limit: 1, signal: controller.signal })
        void park()
        await settle()
        expect(posted).toHaveLength(2)
        controller.abort()
        expect(posted.map((notice) => notice.closed)).toEqual([true, false])
    })

    test('a dismissed permission prompt is not asked again on the next park', async () => {
        vi.resetModules()
        const fresh = await import('../utilityParkedQuestions.svelte')
        dismissPrompt = true
        void fresh.PARKING_PROMPTS.confirmCap({ phase: 'pre-send', used: 1, limit: 1 })
        await settle()
        void fresh.PARKING_PROMPTS.confirmCap({ phase: 'pre-send', used: 1, limit: 1 })
        await settle()
        expect(requests).toBe(1)
        expect(posted).toHaveLength(0)
        fresh.resetParkedQuestions()
    })

    test('a granted permission posts without asking again; the notice closes when its entry leaves', async () => {
        permission = 'granted'
        const answer = park()
        await settle()
        expect(requests).toBe(0)
        expect(posted).toHaveLength(1)
        expect(posted[0].closed).toBe(false)

        resetParkedQuestions()
        expect(await answer).toBe(false)
        expect(posted[0].closed).toBe(true)
    })

    test('a click focuses the window and opens the waiting questions', async () => {
        permission = 'granted'
        const focus = vi.spyOn(window, 'focus').mockImplementation(() => {})
        void park()
        await settle()
        posted[0].onclick?.()
        await settle()
        expect(focus).toHaveBeenCalledTimes(1)
        expect(h.open).toHaveBeenCalledTimes(1)
    })

    test('a denied permission posts nothing and never re-asks', async () => {
        permission = 'denied'
        void park()
        await settle()
        expect(posted).toHaveLength(0)
        expect(requests).toBe(0)
        expect(parkedCount()).toBe(1)
    })

    test('off the desktop app (Android, Node, web) nothing is requested or posted', async () => {
        h.desktop = false
        permission = 'granted'
        void park()
        await settle()
        expect(posted).toHaveLength(0)
        expect(requests).toBe(0)
    })

    test('a page without a Notification API posts nothing and keeps the question parked', async () => {
        vi.stubGlobal('Notification', undefined)
        void park()
        await settle()
        expect(posted).toHaveLength(0)
        expect(parkedCount()).toBe(1)
    })
})
