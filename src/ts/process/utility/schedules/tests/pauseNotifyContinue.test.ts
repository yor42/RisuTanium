// @vitest-environment jsdom

/**
 * One notification per question of a run that goes on: each of up to three questions gets its own, a re-ask of one posts no
 * second. REAL: the notification module and the rows' notice. FAKE: `Notification` and the answer of the page check.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

vi.mock('../pageCanNotify', () => ({ pagePostsHere: () => true, markNotificationThrew: () => { } }))

import { resetToastHostForTests, toastHost } from 'src/ts/toast/toastHost.svelte'
import { closePauseNotifications, notifyPausedQuestions, pauseNoticesPossible } from '../pauseNotify'
import { resetPausedQuestionsForTests, showPausedQuestions, type PausedQuestion } from '../pausedQuestions.svelte'

const posted: Array<{ tag: string, closed: boolean }> = []

class FakeNotification {
    static permission = 'granted'
    closed = false
    onclick: (() => void) | null = null
    tag: string
    constructor(_title: string, options: { tag: string }) {
        this.tag = options.tag
        posted.push(this)
    }
    close(): void {
        this.closed = true
    }
}

const row = (extra: Partial<PausedQuestion> = {}): PausedQuestion => ({
    key: 'k', id: 'item-1', name: 'Tidy', slot: '2026-12-25T10:00', slotAt: 1, state: 'waiting', answer: null, question: 1, firstQuestion: 1, expired: false,
    expires: 1000, ...extra,
})
const notify = (...rows: PausedQuestion[]) => notifyPausedQuestions(rows, () => { })

beforeEach(() => {
    posted.length = 0
    localStorage.clear()
    vi.stubGlobal('Notification', FakeNotification)
    resetToastHostForTests()
    resetPausedQuestionsForTests()
})

afterEach(() => {
    closePauseNotifications()
    resetToastHostForTests()
    resetPausedQuestionsForTests()
    vi.unstubAllGlobals()
})

describe('T28 the questions of one run', () => {
    test('each new question posts once, also when the page never saw the one before end', () => {
        notify(row())
        notify(row({ question: 2, firstQuestion: 2 }))
        notify(row({ question: 3, firstQuestion: 3 }))

        expect(posted.map((each) => each.tag)).toEqual(['risu-pause-k', 'risu-pause-k#2', 'risu-pause-k#3'])
        expect(posted.map((each) => each.closed)).toEqual([true, true, false])
    })

    test('a question asked again after a revoke posts none, and a reload posts none', () => {
        notify(row({ question: 2, firstQuestion: 2 }))
        closePauseNotifications()

        notify(row({ question: 3, firstQuestion: 2 }))

        expect(posted).toHaveLength(1)
    })

    test('a first question remembered by its key alone, as an earlier page wrote it, posts none', () => {
        localStorage.setItem('risu-pause-notified', JSON.stringify(['k']))

        notify(row())

        expect(posted).toHaveLength(0)
    })

    test('closing the notice of question 1 does not hide question 2', () => {
        showPausedQuestions([row()])
        toastHost.dismissTask(toastHost.tasks[0].id)

        showPausedQuestions([row({ question: 2, firstQuestion: 2 })])

        expect(toastHost.tasks).toHaveLength(1)
    })
})

/** A registration whose list replaces a notice of the same tag, as browsers do. */
type Listed = { title: string, body?: string, tag: string, data: { open: string, at: number }, close: () => void }
const listed: Listed[] = []
const shows: string[] = []
let showMode: 'ok' | 'fails' | 'hangs' | 'held' = 'ok'
let release: (() => void) | null = null
let hasRegistration = true

const registration = {
    showNotification: async (title: string, options: { tag: string, body: string, data: Listed['data'] }) => {
        shows.push(options.tag)
        if (showMode === 'fails') {
            throw new Error('refused')
        }
        if (showMode === 'hangs') {
            await new Promise<void>(() => { })
        }
        if (showMode === 'held') {
            await new Promise<void>((done) => { release = done })
        }
        const notice: Listed = { title, body: options.body, tag: options.tag, data: options.data, close: () => { listed.splice(listed.indexOf(notice), 1) } }
        const at = listed.findIndex((each) => each.tag === options.tag)
        if (at >= 0) {
            listed.splice(at, 1, notice)
        } else {
            listed.push(notice)
        }
    },
    getNotifications: async (filter?: { tag: string }) => listed.filter((each) => filter === undefined || each.tag === filter.tag),
}
const getRegistration = vi.fn(async () => hasRegistration ? registration : undefined)
const flush = () => new Promise((done) => setTimeout(done, 0))
const pushNotice = (tag: string, age: number) => listed.push({ title: 'push', tag, data: { open: '', at: Date.now() - age }, close() { listed.splice(listed.indexOf(this), 1) } })

describe('questions while push is on', () => {
    beforeEach(() => {
        listed.length = 0
        shows.length = 0
        showMode = 'ok'
        release = null
        hasRegistration = true
        getRegistration.mockClear()
        Object.defineProperty(navigator, 'serviceWorker', { value: { getRegistration }, configurable: true })
        localStorage.setItem('risu-push', JSON.stringify({ v: 1, id: 'a', key: 'b' }))
        vi.spyOn(console, 'error').mockImplementation(() => { })
    })

    afterEach(async () => {
        closePauseNotifications()
        release?.()
        await flush()
        Reflect.deleteProperty(navigator, 'serviceWorker')
        vi.restoreAllMocks()
    })

    test('a question is posted once through the registration, with the push\'s tag and target', async () => {
        notify(row())
        notify(row())
        await flush()
        notify(row())
        await flush()

        expect(shows).toEqual(['risu-pause-k'])
        expect(listed.map((each) => [each.tag, each.body, each.data.open])).toEqual([['risu-pause-k', 'Tidy', 'pause:k']])
        expect(posted).toEqual([])
    })

    test.each([
        ['no registration', () => { hasRegistration = false }],
        ['a refused notice', () => { showMode = 'fails' }],
    ])('with %s it is posted as without push, once', async (_name, arrange) => {
        arrange()
        notify(row())
        await flush()
        notify(row())
        await flush()

        expect(posted.map((each) => each.tag)).toEqual(['risu-pause-k'])
        expect(listed).toEqual([])
    })

    test('a question that ended while it was being posted is closed, and no fallback is made for it', async () => {
        showMode = 'held'
        notify(row())
        await flush()
        notify()
        release?.()
        await flush()
        await flush()
        expect(listed).toEqual([])

        showMode = 'fails'
        notify(row({ key: 'other' }))
        notify()
        await flush()
        expect(posted).toEqual([])
    })

    test('a notification that never ends holds the next question back from nothing', async () => {
        showMode = 'hangs'
        notify(row({ key: 'hung' }))
        await flush()
        showMode = 'ok'
        notify(row({ key: 'hung' }), row({ key: 'second' }))
        await flush()

        expect(shows).toEqual(['risu-pause-hung', 'risu-pause-second'])
    })

    test('the page\'s own notice of an ended question closes at once', async () => {
        notify(row())
        await flush()
        notify()
        await flush()

        expect(listed).toEqual([])
    })

    test('a push of an ended question closes once it is ten seconds old; a waiting one stays', async () => {
        pushNotice('risu-pause-gone', 60_000)
        pushNotice('risu-pause-new', 2_000)
        pushNotice('risu-pause-k', 60_000)
        localStorage.setItem('risu-pause-notified', JSON.stringify(['k']))

        notify(row())
        await flush()

        expect(listed.map((each) => each.tag)).toEqual(['risu-pause-new', 'risu-pause-k'])
    })

    test('the card does not say that notifications are off', () => {
        vi.stubGlobal('Notification', undefined)
        expect(pauseNoticesPossible()).toBe(true)
        localStorage.removeItem('risu-push')
        expect(pauseNoticesPossible()).toBe(false)
    })

    test('guard: without a mark it is posted at once by new Notification and no service worker is asked', async () => {
        localStorage.removeItem('risu-push')
        notify(row())
        expect(posted.map((each) => each.tag)).toEqual(['risu-pause-k'])
        notify()
        await flush()
        expect(posted[0].closed).toBe(true)
        expect(getRegistration).not.toHaveBeenCalled()
    })
})
