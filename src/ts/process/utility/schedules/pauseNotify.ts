import { language } from 'src/lang'
import { isMobile, isTauri } from 'src/ts/platform'
import { pushOnHere } from 'src/ts/push/pushMark'
import { closeEndedNotices, showThroughWorker, type ShownNotice } from 'src/ts/push/pushNotices'
import { markNotificationThrew, pagePostsHere } from './pageCanNotify'
import type { PausedQuestion } from './pausedQuestions.svelte'

/**
 * The system notification of a waiting call: one per question of a run on one browser profile. It carries the schedule's name
 * only, never a path, a summary or content. A question is remembered only after the notification was made, and by its key and
 * the number it was first asked with, so one asked again posts no second one while the run's next question does. With push
 * on, the same notice goes through the worker's registration, with the tag and the open value of the push.
 */

const STORE_KEY = 'risu-pause-notified'
/** The most questions remembered; one falls out only after this many newer ones. */
const REMEMBERED_MAX = 64

/** The notifications of this page that are still open, by the mark of their question. */
const open = new Map<string, ShownNotice>()
/** The marks being posted through the worker, so a read that comes meanwhile posts none a second time. */
const posting = new Set<string>()
/** The marks that waited at the last read; a notice made for another one is closed at once. */
let wanted: ReadonlySet<string> = new Set()

/** A run's first question is remembered by its key, as a page that knew one question per run wrote it. */
function markOf(row: PausedQuestion): string {
    return row.firstQuestion === 1 ? row.key : `${row.key}#${row.firstQuestion}`
}

function tagOf(mark: string): string {
    return `risu-pause-${mark}`
}

function remembered(): string[] {
    try {
        const stored: unknown = JSON.parse(localStorage.getItem(STORE_KEY) ?? '[]')
        return Array.isArray(stored) ? stored.filter((key): key is string => typeof key === 'string') : []
    } catch {
        return []
    }
}

function remember(mark: string): void {
    try {
        localStorage.setItem(STORE_KEY, JSON.stringify([...remembered().filter((other) => other !== mark), mark].slice(-REMEMBERED_MAX)))
    } catch (error) {
        console.error('Schedules: A posted notification was not remembered:', error)
    }
}

function post(row: PausedQuestion, onOpen: (key: string) => void): void {
    let notification: Notification
    try {
        notification = new Notification(language.scheduledRuns.pauseNotice(1), { body: row.name, tag: tagOf(markOf(row)) })
    } catch (error) {
        console.error('Schedules: A notification could not be made:', error)
        markNotificationThrew()
        return
    }
    open.set(markOf(row), notification)
    remember(markOf(row))
    notification.onclick = () => {
        window.focus()
        onOpen(row.key)
        notification.close()
    }
}

/** Posts as the push does, and as a page without push does when there is no registration or it refuses. */
async function postThroughWorker(row: PausedQuestion, onOpen: (key: string) => void): Promise<void> {
    const mark = markOf(row)
    posting.add(mark)
    const shown = await showThroughWorker(language.scheduledRuns.pauseNotice(1), { body: row.name, tag: tagOf(mark) }, `pause:${row.key}`)
    posting.delete(mark)
    if (shown === null) {
        if (wanted.has(mark)) {
            post(row, onOpen)
        }
        return
    }
    remember(mark)
    if (wanted.has(mark)) {
        open.set(mark, shown)
    } else {
        shown.close()
    }
}

/** Posts for the questions that wait and were not posted before, and closes the ones that no longer wait. */
export function notifyPausedQuestions(rows: readonly PausedQuestion[], onOpen: (key: string) => void): void {
    const waiting = rows.filter((row) => row.state === 'waiting' && !row.expired)
    const marks = new Set(waiting.map(markOf))
    wanted = marks
    const push = pushOnHere()
    for (const [mark, notification] of open) {
        if (!marks.has(mark)) {
            notification.close()
            open.delete(mark)
        }
    }
    for (const row of waiting) {
        if (!open.has(markOf(row)) && !posting.has(markOf(row)) && !remembered().includes(markOf(row)) && pagePostsHere()) {
            if (push) {
                void postThroughWorker(row, onOpen)
            } else {
                post(row, onOpen)
            }
        }
    }
    if (push) {
        void closeEndedNotices(new Set([...marks].map(tagOf)))
    }
}

export function closePauseNotifications(): void {
    wanted = new Set()
    for (const notification of open.values()) {
        notification.close()
    }
    open.clear()
}

/**
 * Whether this page can show the notification of a waiting question at all, for the card's words. Passing reasons do not
 * count here, unlike in `canNotify()`. A browser needs a secure page for one; the desktop app does not. With push on, the
 * server notifies whatever this page can do.
 */
export function pauseNoticesPossible(): boolean {
    if (pushOnHere()) {
        return true
    }
    const secure = isTauri || (typeof isSecureContext !== 'undefined' && isSecureContext)
    return secure && !isMobile && typeof Notification !== 'undefined' && Notification.permission === 'granted'
}
