import { language } from 'src/lang'
import { toastHost, type TaskToastContent, type ToastId } from 'src/ts/toast/toastHost.svelte'

/**
 * The waiting calls of paused scheduled runs as the page knows them, and the one staying notice over them. The watcher fills the
 * rows and answers; the Settings list and the notice only read them. Closing the notice hides the questions it counted for the
 * rest of this page's life, and only those: a question asked again, or a new one, brings it back. This module imports the
 * language table and the toast host only, so a screen can read it without loading the watcher.
 */

export type PausedQuestion = {
    key: string
    /** The schedule the question belongs to. */
    id: string
    /** The name a notice gives the run: from the first line of its message, never a path or content. */
    name: string
    /** The slot of the run that asks, which a Stop names. */
    slot: string
    slotAt: number
    state: 'waiting' | 'answered' | 'resuming' | 'continuing'
    answer: { d: 'once' | 'deny', at: number } | null
    question: number
    /** The number `question` had when the current question was first asked. */
    firstQuestion: number
    expired: boolean
    expires: number
}

export const pausedQuestions = $state<{ rows: PausedQuestion[] }>({ rows: [] })

/** What the running watcher does for a screen. */
export type PauseWatcher = {
    read: () => void
    answer: (key: string) => void
}

let watcher: PauseWatcher | null = null
const closed = new Set<string>()
let taskId: ToastId | null = null
/** The questions the notice counts, the first to end first. */
let counted: PausedQuestion[] = []

const markOf = (row: PausedQuestion): string => JSON.stringify([row.key, row.question])

/** Binds the watcher; the returned function unbinds it, ends the notice and empties the rows. */
export function bindPauseWatcher(next: PauseWatcher): () => void {
    watcher = next
    return () => {
        if (watcher === next) {
            watcher = null
            showPausedQuestions([])
        }
    }
}

/** Asks the watcher, when one runs, for a fresh read. */
export function requestPauseRead(): void {
    watcher?.read()
}

export function answerPausedQuestion(key: string): void {
    watcher?.answer(key)
}

function contentFor(): TaskToastContent {
    return {
        title: language.scheduledRuns.pauseNotice(counted.length),
        line: counted[0].name,
        mark: 'waiting',
        fraction: 0,
        determinate: false,
        badge: false,
        phase: 'stays',
        openLabel: language.scheduledRuns.pauseAnswer,
    }
}

function syncNotice(before: number): void {
    if (counted.length === 0) {
        if (taskId !== null) {
            const id = taskId
            taskId = null
            toastHost.endTask(id, { returnFocus: false })
        }
        return
    }
    const content = contentFor()
    // A repeated read says nothing again: only a new notice or another count is announced.
    const announce = taskId === null || before !== counted.length ? { text: content.title } : undefined
    if (taskId !== null) {
        toastHost.updateTask(taskId, content, announce)
        return
    }
    taskId = toastHost.postTask({
        ...content,
        announce,
        onOpen: () => {
            if (counted.length > 0) {
                answerPausedQuestion(counted[0].key)
            }
        },
        onEnd: () => {
            for (const row of counted) {
                closed.add(markOf(row))
            }
            counted = []
            taskId = null
        },
    })
}

/** Takes the rows of one read and keeps the notice on the questions that still wait and were not closed. */
export function showPausedQuestions(rows: PausedQuestion[]): void {
    pausedQuestions.rows = rows
    const before = counted.length
    counted = rows
        .filter((row) => row.state === 'waiting' && !row.expired && !closed.has(markOf(row)))
        .sort((a, b) => a.expires - b.expires)
    syncNotice(before)
}

export function resetPausedQuestionsForTests(): void {
    watcher = null
    closed.clear()
    counted = []
    if (taskId !== null) {
        toastHost.endTask(taskId, { returnFocus: false })
        taskId = null
    }
    pausedQuestions.rows = []
}
