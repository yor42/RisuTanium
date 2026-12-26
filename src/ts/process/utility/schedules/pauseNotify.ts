import { language } from 'src/lang'
import { isMobile } from 'src/ts/platform'
import { markNotificationThrew, pagePostsHere } from './pageCanNotify'
import type { PausedQuestion } from './pausedQuestions.svelte'

/**
 * The system notification of a waiting call: one per question on one browser profile. It carries the schedule's name only, never
 * a path, a summary or content. A key is remembered only after the notification was made, and by the key alone, so a question
 * asked again posts no second one.
 */

const STORE_KEY = 'risu-pause-notified'
/** The most keys remembered; a key falls out only after this many newer ones. */
const REMEMBERED_MAX = 64

/** The notifications of this page that are still open, by key. */
const open = new Map<string, Notification>()

function remembered(): string[] {
    try {
        const stored: unknown = JSON.parse(localStorage.getItem(STORE_KEY) ?? '[]')
        return Array.isArray(stored) ? stored.filter((key): key is string => typeof key === 'string') : []
    } catch {
        return []
    }
}

function remember(key: string): void {
    try {
        localStorage.setItem(STORE_KEY, JSON.stringify([...remembered().filter((other) => other !== key), key].slice(-REMEMBERED_MAX)))
    } catch (error) {
        console.error('Schedules: A posted notification was not remembered:', error)
    }
}

function post(row: PausedQuestion, onOpen: (key: string) => void): void {
    let notification: Notification
    try {
        notification = new Notification(language.scheduledRuns.pauseNotice(1), { body: row.name, tag: `risu-pause-${row.key}` })
    } catch (error) {
        console.error('Schedules: A notification could not be made:', error)
        markNotificationThrew()
        return
    }
    open.set(row.key, notification)
    remember(row.key)
    notification.onclick = () => {
        window.focus()
        onOpen(row.key)
        notification.close()
    }
}

/** Posts for the questions that wait and were not posted before, and closes the ones that no longer wait. */
export function notifyPausedQuestions(rows: readonly PausedQuestion[], onOpen: (key: string) => void): void {
    const waiting = rows.filter((row) => row.state === 'waiting' && !row.expired)
    const keys = new Set(waiting.map((row) => row.key))
    for (const [key, notification] of open) {
        if (!keys.has(key)) {
            notification.close()
            open.delete(key)
        }
    }
    for (const row of waiting) {
        if (!open.has(row.key) && !remembered().includes(row.key) && pagePostsHere()) {
            post(row, onOpen)
        }
    }
}

export function closePauseNotifications(): void {
    for (const notification of open.values()) {
        notification.close()
    }
    open.clear()
}

/**
 * Whether this browser can show the notification of a waiting question at all, for the card's words. Passing reasons do not
 * count here, unlike in `canNotify()`.
 */
export function pauseNoticesPossible(): boolean {
    return typeof isSecureContext !== 'undefined' && isSecureContext && !isMobile
        && typeof Notification !== 'undefined' && Notification.permission === 'granted'
}
