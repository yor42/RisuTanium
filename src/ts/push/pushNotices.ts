import { answerPausedQuestion } from 'src/ts/process/utility/schedules/pausedQuestions.svelte'

/**
 * The page's side of the notices while push is on: its own notices go through the worker's registration, so that they and
 * the push are of one kind and the later one with a tag replaces the earlier one; a press reaches the page as an `open`
 * value. An `open` value only opens a question's window or a conversation: it never answers.
 */

export const NOTICE_HASH = '#risu-notice='
const ICON = '/logo_192.png'
const PAUSE_TAG = 'risu-pause-'
/** A push younger than this can be about a question newer than the list just read. */
const FRESH_MS = 10_000
const PAUSE_KEY = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

export type ShownNotice = { close: () => void }

/** The registration of `/`, or undefined where there is none. */
async function registrationHere(): Promise<ServiceWorkerRegistration | undefined> {
    return await navigator.serviceWorker?.getRegistration('/')
}

async function closeTagged(registration: ServiceWorkerRegistration, tag: string): Promise<void> {
    try {
        for (const notice of await registration.getNotifications({ tag })) {
            notice.close()
        }
    } catch (error) {
        console.error('Push: A notification could not be closed:', error)
    }
}

/**
 * Posts one notice through the worker's registration, shaped like the worker's own. Null when there is no registration or
 * the browser refuses, and the caller then posts as a page without push does. The answer's `close` closes what carries the
 * tag, a push included.
 */
export async function showThroughWorker(title: string, options: { body: string, tag: string }, open: string): Promise<ShownNotice | null> {
    try {
        const registration = await registrationHere()
        if (registration === undefined) {
            return null
        }
        await registration.showNotification(title, { body: options.body, tag: options.tag, icon: ICON, data: { open, at: Date.now() } })
        return { close: () => { void closeTagged(registration, options.tag) } }
    } catch (error) {
        console.error('Push: A notification could not be shown:', error)
        return null
    }
}

function arrivedJustNow(notice: Notification): boolean {
    const data: unknown = notice.data
    return typeof data === 'object' && data !== null && 'at' in data && typeof data.at === 'number' && Date.now() - data.at < FRESH_MS
}

/** Closes the notices of questions that no longer wait. `waiting` holds the tags of the ones that do. */
export async function closeEndedNotices(waiting: ReadonlySet<string>): Promise<void> {
    try {
        const registration = await registrationHere()
        if (registration === undefined) {
            return
        }
        for (const notice of await registration.getNotifications()) {
            if (notice.tag.startsWith(PAUSE_TAG) && !waiting.has(notice.tag) && !arrivedJustNow(notice)) {
                notice.close()
            }
        }
    } catch (error) {
        console.error('Push: Ended notifications could not be closed:', error)
    }
}

/**
 * What a press on a notice does: `pause:<key>` opens that question's window; `blocked:<conversation id or nothing>` and
 * `remind:<conversation id>` open that conversation.
 */
export async function openTarget(open: string): Promise<void> {
    if (open.startsWith('pause:')) {
        const key = open.slice('pause:'.length)
        if (PAUSE_KEY.test(key)) {
            answerPausedQuestion(key)
        }
    } else if (open.startsWith('blocked:') || open.startsWith('remind:')) {
        const id = open.slice(open.indexOf(':') + 1)
        const { openNoticeConversation } = await import('src/ts/process/utility/schedules/conversationOpen')
        await openNoticeConversation(id === '' ? null : id)
    }
}

/** A page opened by a press carries the target in its address. It is read once and taken out of the address. */
export async function openNoticeLink(): Promise<void> {
    const hash = location.hash
    if (!hash.startsWith(NOTICE_HASH)) {
        return
    }
    history.replaceState(history.state, '', location.pathname + location.search)
    let open: string
    try {
        open = decodeURIComponent(hash.slice(NOTICE_HASH.length))
    } catch {
        return
    }
    await openTarget(open)
}
