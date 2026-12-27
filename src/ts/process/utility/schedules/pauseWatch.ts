import { DBState } from '../../../stores.svelte'
import { pauseList, type RunnerAnswer } from './nodeRunnerTransport'
import { onNodeStateRevision } from './nodeStateRevision'
import { closePauseNotifications, notifyPausedQuestions } from './pauseNotify'
import { bindPauseWatcher, pausedQuestions, showPausedQuestions, type PausedQuestion } from './pausedQuestions.svelte'
import { readPauseListing } from './pausedCall'
import { noticeName } from './runCopy'
import { runIntake } from './scheduleHostLifecycle'
import { readSchedules } from './scheduleList'
import { runPauseOf } from './scheduleRunRule'

/**
 * The only reader of the waiting calls of paused scheduled runs that the desktop app and a signed-in Node page show. It reads at
 * its start, when its source reports a change (on a Node page: when the schedule state's revision moves on a visible page),
 * when the page becomes visible, when the Settings list opens and after an answer. A visible page with a known question also reads every `VISIBLE_MS`. A hidden page reads every `HIDDEN_MS`, only while a
 * schedule can pause or a question is known, and does nothing else with what it reads than to show it: no intake, no drain and
 * no state read. A failed read keeps the rows.
 */

const VISIBLE_MS = 10_000
const HIDDEN_MS = 60_000

/** Where the watcher reads the waiting calls of its host. */
export type PauseWatchSource = {
    list: () => Promise<RunnerAnswer>
    /** Calls `read` when the waiting calls may have changed; the returned function ends that. */
    onChange: (read: () => void) => () => void
    /** A question left the list, so what it landed may be waiting to be shown. */
    gone: () => void
    /** Asks the person about one question; absent for the server's answer flow. */
    answer?: (key: string) => Promise<void>
}

/** A landing does not move the revision, so the conversation line would otherwise wait for the next visit. */
const nodeSource: PauseWatchSource = {
    list: () => pauseList(),
    onChange: (read) => onNodeStateRevision(() => {
        if (document.visibilityState === 'visible') {
            read()
        }
    }),
    gone: () => {
        if (document.visibilityState === 'visible') {
            void runIntake('report')
        }
    },
}

function isObject(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** The questions of one listing answer, or null when the server did not answer with one. */
function readRows(answer: RunnerAnswer): PausedQuestion[] | null {
    const listed = readPauseListing(answer)
    const body = answer.body
    if (listed === null || !isObject(body) || !Array.isArray(body.items)) {
        return null
    }
    const raw = new Map<string, Record<string, unknown>>()
    const items: unknown[] = body.items
    for (const item of items) {
        if (isObject(item) && typeof item.key === 'string') {
            raw.set(item.key, item)
        }
    }
    return listed.flatMap(({ key, live }) => {
        const item = raw.get(key)
        const blob = item !== undefined && isObject(item.pause) ? item.pause.blob : null
        if (live === null || item === undefined || typeof item.question !== 'number' || typeof item.expires !== 'number') {
            return []
        }
        const text = isObject(blob) && typeof blob.text === 'string' ? blob.text : ''
        return [{
            key, id: live.id, name: noticeName(text), slot: live.slot, slotAt: live.slotAt, state: live.state, answer: live.answer,
            question: item.question, firstQuestion: live.firstQuestion, expired: live.expired, expires: item.expires,
        }]
    })
}

/** Whether a hidden page has something to look for, asked afresh each time. */
function hiddenNeedsRead(): boolean {
    if (pausedQuestions.rows.length > 0) {
        return true
    }
    const list = readSchedules(DBState.db?.utilitySchedules)
    return list.kind === 'list' && list.items.some((view) => view.status === 'readable' && view.envelope.action === 'run'
        && !view.envelope.paused && runPauseOf(view.raw) !== null)
}

/** Starts the watcher; the returned function stops it, with its listeners, its timer and what it showed. */
export function startPauseWatch(source: PauseWatchSource = nodeSource): () => void {
    let stopped = false
    let timer: ReturnType<typeof setTimeout> | null = null
    let reading = false
    let again = false
    /** The keys with a window open; one question has at most one. */
    const answering = new Set<string>()

    const clearTimer = (): void => {
        if (timer !== null) {
            clearTimeout(timer)
            timer = null
        }
    }

    /** The next read by the clock: a hidden page's running timer is left to run, so reads never put it off. */
    const arm = (): void => {
        if (stopped) {
            return
        }
        const hidden = document.visibilityState === 'hidden'
        if (!hidden) {
            clearTimer()
        }
        if (hidden ? !hiddenNeedsRead() : pausedQuestions.rows.length === 0) {
            clearTimer()
            return
        }
        timer ??= setTimeout(() => {
            timer = null
            void read()
        }, hidden ? HIDDEN_MS : VISIBLE_MS)
    }

    const apply = (rows: PausedQuestion[]): void => {
        const keys = new Set(rows.map((row) => row.key))
        const gone = pausedQuestions.rows.some((row) => !keys.has(row.key))
        showPausedQuestions(rows)
        notifyPausedQuestions(rows, (key) => { void answer(key) })
        if (gone) {
            source.gone()
        }
    }

    const readOnce = async (): Promise<void> => {
        let rows: PausedQuestion[] | null = null
        try {
            rows = readRows(await source.list())
        } catch (error) {
            console.error('Schedules: The waiting questions could not be read:', error)
        }
        if (rows !== null && !stopped) {
            apply(rows)
        }
    }

    /** One read at a time; a call made while one runs is answered by one more after it, so no answer older than the call stands. */
    const read = async (): Promise<void> => {
        if (stopped) {
            return
        }
        if (reading) {
            again = true
            return
        }
        reading = true
        try {
            do {
                again = false
                await readOnce()
            } while (again && !stopped)
        } finally {
            reading = false
            arm()
        }
    }

    const answer = async (key: string): Promise<void> => {
        if (stopped || answering.has(key)) {
            return
        }
        answering.add(key)
        try {
            const ask = source.answer ?? (await import('./pauseAnswer')).answerQuestion
            if (!stopped) {
                await ask(key)
            }
        } catch (error) {
            console.error('Schedules: A waiting question could not be answered:', error)
        } finally {
            answering.delete(key)
            void read()
        }
    }

    const onVisibility = (): void => {
        clearTimer()
        if (document.visibilityState === 'hidden') {
            arm()
        } else {
            void read()
        }
    }

    const unbind = bindPauseWatcher({ read: () => { void read() }, answer: (key) => { void answer(key) } })
    const stopChanges = source.onChange(() => { void read() })
    document.addEventListener('visibilitychange', onVisibility)
    if (document.visibilityState === 'hidden') {
        arm()
    }
    void read()

    return () => {
        stopped = true
        clearTimer()
        document.removeEventListener('visibilitychange', onVisibility)
        stopChanges()
        closePauseNotifications()
        unbind()
    }
}
