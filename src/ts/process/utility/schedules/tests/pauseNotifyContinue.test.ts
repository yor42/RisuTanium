// @vitest-environment jsdom

/**
 * One notification per question of a run that goes on: each of up to three questions gets its own, a re-ask of one posts no
 * second. REAL: the notification module and the rows' notice. FAKE: `Notification` and the answer of the page check.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

vi.mock('../pageCanNotify', () => ({ pagePostsHere: () => true, markNotificationThrew: () => { } }))

import { resetToastHostForTests, toastHost } from 'src/ts/toast/toastHost.svelte'
import { closePauseNotifications, notifyPausedQuestions } from '../pauseNotify'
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
