// @vitest-environment jsdom

/**
 * The rows of the waiting questions and the one staying notice over them: one toast for several questions, closing it keeps the
 * rows and does not come back until a question is new or asked again, and the last answer ends it. REAL: the state module and
 * the toast host.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { language } from 'src/lang'
import { resetToastHostForTests, toastHost } from 'src/ts/toast/toastHost.svelte'
import {
    answerPausedQuestion, bindPauseWatcher, pausedQuestions, requestPauseRead, resetPausedQuestionsForTests, showPausedQuestions,
    type PausedQuestion,
} from '../pausedQuestions.svelte'

const text = language.scheduledRuns
const question = (n: number, extra: Partial<PausedQuestion> = {}): PausedQuestion => ({
    key: `key-${n}`, id: `item-${n}`, name: `name ${n}`, slot: '2026-12-25T10:00', slotAt: n, state: 'waiting', answer: null, question: 1, firstQuestion: 1, expired: false,
    expires: 1000 * n, ...extra,
})
const answered = { d: 'once', at: 1 } as const

beforeEach(() => {
    resetToastHostForTests()
    resetPausedQuestionsForTests()
})

afterEach(() => {
    resetToastHostForTests()
    resetPausedQuestionsForTests()
    vi.restoreAllMocks()
})

describe('T22 the staying notice', () => {
    test('several questions make one notice with the count, the name of the first to end and Answer, which opens that one', () => {
        const opened: string[] = []
        bindPauseWatcher({ read: () => { }, answer: (key) => { opened.push(key) } })
        showPausedQuestions([question(2), question(1), question(3, { expired: true }), question(4, { state: 'answered', answer: answered })])
        expect(toastHost.tasks).toHaveLength(1)
        expect(toastHost.tasks[0]).toMatchObject({ title: text.pauseNotice(2), line: 'name 1', openLabel: text.pauseAnswer, phase: 'stays' })
        expect(toastHost.polite.text).toBe(text.pauseNotice(2))
        toastHost.openTask(toastHost.tasks[0].id)
        expect(opened).toEqual(['key-1'])
    })

    test('closing the notice keeps the rows and the next read does not bring it back', () => {
        showPausedQuestions([question(1), question(2)])
        toastHost.dismissTask(toastHost.tasks[0].id)
        expect(toastHost.tasks).toHaveLength(0)
        showPausedQuestions([question(1), question(2)])
        expect(toastHost.tasks).toHaveLength(0)
        expect(pausedQuestions.rows.map((row) => row.key)).toEqual(['key-1', 'key-2'])
    })

    test('a question asked again brings the notice back, and so does a new one', () => {
        showPausedQuestions([question(1)])
        toastHost.dismissTask(toastHost.tasks[0].id)
        showPausedQuestions([question(1, { question: 2 })])
        expect(toastHost.tasks).toHaveLength(1)
        expect(toastHost.tasks[0].title).toBe(text.pauseNotice(1))
        toastHost.dismissTask(toastHost.tasks[0].id)
        showPausedQuestions([question(1, { question: 2 }), question(5)])
        expect(toastHost.tasks[0]).toMatchObject({ title: text.pauseNotice(1), line: 'name 5' })
    })

    test('answering moves the notice to the next question, and the last answer ends it', () => {
        showPausedQuestions([question(1), question(2)])
        const id = toastHost.tasks[0].id
        showPausedQuestions([question(1, { state: 'answered', answer: answered }), question(2)])
        expect(toastHost.tasks).toHaveLength(1)
        expect(toastHost.tasks[0]).toMatchObject({ id, title: text.pauseNotice(1), line: 'name 2' })
        showPausedQuestions([question(1, { state: 'answered', answer: answered }), question(2, { state: 'resuming', answer: answered })])
        expect(toastHost.tasks).toHaveLength(0)
    })

    test('unbinding the watcher ends the notice and empties the rows; no call reaches it after', () => {
        const reads = vi.fn()
        const answers = vi.fn()
        const unbind = bindPauseWatcher({ read: reads, answer: answers })
        showPausedQuestions([question(1)])
        requestPauseRead()
        unbind()
        requestPauseRead()
        answerPausedQuestion('key-1')
        expect(reads).toHaveBeenCalledTimes(1)
        expect(answers).not.toHaveBeenCalled()
        expect(toastHost.tasks).toHaveLength(0)
        expect(pausedQuestions.rows).toEqual([])
    })
})
