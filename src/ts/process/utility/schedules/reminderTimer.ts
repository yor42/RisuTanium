import { invoke } from '@tauri-apps/api/core'
import { type as osType } from '@tauri-apps/plugin-os'
import { isAndroidPage } from 'src/ts/android/remindHost'
import { inTray } from 'src/ts/desktopShell/trayState.svelte'
import { readNotificationStatus, type NotificationStatus } from 'src/ts/gui/notificationPermission'
import { pushOnHere } from 'src/ts/push/pushMark'
import { DBState } from '../../../stores.svelte'
import { postConversationNotice } from './conversationNotice'
import { canNotify, markNotificationThrew } from './pageCanNotify'
import { cleanupNotified } from './remindCommands'
import { remindIsArmed } from './remindArm'
import { localizedReminderLabels } from './remindCopy'
import { cutText, remindInstant, remindTag, type RemindCanNotify } from './remindDue'
import {
    REMIND_MISSED_REASONS, matchedEntry, readRemindLedger, settles, transitionLedger, type RemindRecord,
} from './remindLedger'
import { readRemindFields, type RemindFields } from './remindRule'
import {
    addUntoldMisses, cachedArmHash, clearUntoldMisses, localZone, markPosted, onRescanRequest, pageLifeStart, postedKeys,
    setPageLifeStart, untoldMissCount,
} from './remindRuntime'
import { onNodePage, readServerReminders, serverStanding, type ServerStanding, type ServerView } from './remindServer'
import { runRemindPass } from './remindServerSync'
import { claimRemindDeliver, readRemindSnapshot, subscribeRemindChanges, updateRemindState } from './remindStore'
import { readSchedules, type ScheduleView } from './scheduleList'

/**
 * The page timer of reminders: it posts a reminder that falls due while this page is open. It runs only while `canNotify()`
 * holds; where the page cannot notify there is no timer, and nothing is posted or toasted. Android never runs it: the native
 * alarm posts there, and the sync rounds of `reminderNative` keep its copy.
 *
 * One `setTimeout` waits for the next armed due instant and is capped at 60 seconds, so a zone change or a list another tab
 * changed is seen within a minute; the start, a visibility change, a list or switch change in this page and a `storage` event of
 * the Node store scan at once. A scan looks at every armed, readable reminder whose instant has passed:
 * - before this page life started and no ledger entry matches: recorded `missed` as "the app wasn't open", never a post. One
 *   toast counts all of them that are not told yet; it waits while the host says the window is not visible;
 * - at or after the start and not settled: delivered, with the due time in the body when it is more than 5 minutes late.
 *
 * The text of a delivery is cut at 500 code points before the due time is added. The Windows app asks its native side, once per
 * scan with something due or a miss not yet told, whether notifications are turned off in Windows and whether the window is
 * visible: with them off nothing is posted, and the window has to be visible to both the page and the native side for a toast to
 * count as a delivery. The toast for missed reminders needs only the native side's answer; a host with no answer shows it at once.
 *
 * A delivery is one step of the store (Tauri: a chain step of the state file; Node: one callback under the store lock) that
 * re-reads the arm, the item and the ledger, skips what is settled, edited or no longer armed, posts and returns the ledger
 * record. The posted set of this page life holds the key of everything posted, so a record write that fails never becomes a
 * second post.
 *
 * On a Node page a scan that finds something due or missed first asks what the server says. A reminder the server waits for, or
 * does not answer about, is posted as usual while the page is open and never recorded missed; one the server sent is recorded
 * notified; one with a newer version or a delete on the server, or a page from before a restore, posts and records nothing.
 * With push on here the post goes through the service worker under the tag of the push, so the later of the two replaces the
 * earlier one.
 */

const MINUTE_MS = 60 * 1000
/** A reminder this much later than its due time says when it was due. */
const LATE_LABEL_MS = 5 * MINUTE_MS
export const REMIND_CHECK_INTERVAL_MS = MINUTE_MS

export interface ReminderLabels {
    title: string
    /** The body of a post that is late: the reminder text and the time it was due. */
    late: (text: string, due: string) => string
    /** The toast for reminders found missed because the app was closed. */
    missedToast: (count: number) => string
}

/** English fallbacks for a start that passes none; the boot start passes the localized ones (`bootReminderDeps`). */
export const DEFAULT_REMINDER_LABELS: ReminderLabels = {
    title: 'Reminder',
    late: (text, due) => `${text}\n(due ${due})`,
    missedToast: (count) => (count === 1 ? '1 reminder was missed while the app was closed' : `${count} reminders were missed while the app was closed`),
}

/** What the native side of the Windows app says about its notices and window. */
export interface HostNotices {
    off: boolean
    visible: boolean
}

export interface ReminderTimerDeps {
    now: () => number
    zone: () => string
    canNotify: () => RemindCanNotify
    labels: ReminderLabels
    /** An in-app toast. */
    toast: (message: string) => void
    isVisible: () => boolean
    permission: () => NotificationStatus
    /** Posts the system notification; throws where the host refuses. */
    post: (title: string, options: { body: string, tag: string }, conversationId: string) => void
    /** The state of the host's notices, or null where the host has nothing to say or the question failed. */
    hostNotices: () => Promise<HostNotices | null>
}

async function readHostNotices(): Promise<HostNotices | null> {
    try {
        if (osType() !== 'windows') {
            return null
        }
        const answer: unknown = await invoke('win_notice_state')
        if (typeof answer !== 'object' || answer === null) {
            return null
        }
        const { off, visible } = answer as { off?: unknown, visible?: unknown }
        return typeof off === 'boolean' && typeof visible === 'boolean' ? { off, visible } : null
    } catch {
        return null
    }
}

/**
 * The post of a reminder. With push on here it goes through the worker's registration, and where that refuses, as a page
 * without push posts. The record is written by then, so a post that fails late only makes the page unable to notify.
 */
function postReminder(title: string, options: { body: string, tag: string }, conversationId: string): void {
    if (!pushOnHere()) {
        postConversationNotice(title, options, conversationId)
        return
    }
    void import('src/ts/push/pushNotices')
        .then((push) => push.showThroughWorker(title, options, `remind:${conversationId}`))
        .catch(() => null)
        .then((shown) => {
            if (shown !== null) {
                return
            }
            try {
                postConversationNotice(title, options, conversationId)
            } catch (error) {
                console.error('Reminders: The notification could not be shown:', error)
                markNotificationThrew()
            }
        })
}

export function defaultReminderTimerDeps(): ReminderTimerDeps {
    return {
        now: () => Date.now(),
        zone: localZone,
        canNotify,
        labels: DEFAULT_REMINDER_LABELS,
        toast: () => { },
        isVisible: () => typeof document !== 'undefined' && document.visibilityState === 'visible' && !inTray(),
        permission: readNotificationStatus,
        post: postReminder,
        hostNotices: readHostNotices,
    }
}

/**
 * The wait until the next check: the nearest future due instant, never more than 60 seconds and never less than 1 ms. Instants
 * that have passed are the scan's work, not a wait.
 */
export function nextCheck(now: number, dueInstants: readonly number[]): number {
    let wait = REMIND_CHECK_INTERVAL_MS
    for (const instant of dueInstants) {
        if (instant > now && instant - now < wait) {
            wait = instant - now
        }
    }
    return Math.max(1, wait)
}

function dateIn(zone: string, at: number): string {
    return new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(at))
}

/** The due time as the person set it: the clock time, with the date when it is not today in this zone. */
function dueText(slot: string, now: number, zone: string): string {
    const [date, time] = slot.split('T')
    try {
        return date === dateIn(zone, now) ? time : `${date} ${time}`
    } catch {
        return `${date} ${time}`
    }
}

type Delivery = 'skipped' | 'notified' | 'missed'
type DueItem = { view: ScheduleView, fields: RemindFields, instant: number, hash: string | null }

/** The standings under which nothing is posted and nothing recorded: what the page holds is not the server's version. */
function isOvertaken(standing: ServerStanding): boolean {
    return standing === 'changed' || standing === 'deleted' || standing === 'replaced'
}

function record(fields: RemindFields, instant: number, at: number, state: 'notified' | 'missed', reason?: string): RemindRecord {
    const made: RemindRecord = { slot: fields.slot, slotAt: instant, rev: fields.updatedAt, state, at }
    if (reason !== undefined) {
        made.reason = reason
    }
    return made
}

async function deliver(item: DueItem, deps: ReminderTimerDeps, host: HostNotices | null, standing: ServerStanding): Promise<Delivery> {
    const { view, fields, instant, hash } = item
    const tag = remindTag(fields)
    const answer = await claimRemindDeliver<Delivery>((stored) => {
        if (postedKeys().has(tag) || !remindIsArmed(stored.arms.get(fields.id), hash)) {
            return { record: null, result: 'skipped' }
        }
        // The item is the same stored object the scan read: an edit replaces the object, so an edited item posts nothing here.
        const list = readSchedules(DBState.db.utilitySchedules)
        if (list.kind !== 'list' || list.raw.indexOf(view.raw) < 0) {
            return { record: null, result: 'skipped' }
        }
        const matched = matchedEntry(fields, stored.ledger)
        if (matched !== null && settles(matched)) {
            return { record: null, result: 'skipped' }
        }
        const at = deps.now()
        const done = { record: { id: fields.id, record: record(fields, instant, at, 'notified') }, result: 'notified' as const }
        const missed = (reason: string): { record: { id: string, record: RemindRecord } | null, result: Delivery } => {
            // The server may still send it, so it is no miss; one the server sent has reached the person.
            if (standing === 'waiting' || standing === 'unknown') {
                return { record: null, result: 'skipped' }
            }
            return standing === 'sent' ? done : { record: { id: fields.id, record: record(fields, instant, at, 'missed', reason) }, result: 'missed' }
        }
        if (!stored.notify) {
            return missed(REMIND_MISSED_REASONS.remindersOff)
        }
        const zone = deps.zone()
        const text = cutText(fields.text)
        const body = at - instant > LATE_LABEL_MS ? deps.labels.late(text, dueText(fields.slot, at, zone)) : text
        if (host?.off !== true && deps.permission() === 'granted') {
            try {
                deps.post(deps.labels.title, { body, tag }, fields.conversationId)
            } catch (error) {
                console.error('Reminders: The notification could not be shown:', error)
                markNotificationThrew()
                return missed(REMIND_MISSED_REASONS.cannotShow)
            }
            markPosted(tag)
            return done
        }
        if (deps.isVisible() && (host === null || host.visible)) {
            deps.toast(body)
            markPosted(tag)
            return done
        }
        return missed(REMIND_MISSED_REASONS.notificationsOff)
    })
    return answer.ok ? answer.result : 'skipped'
}

/** Records every given outcome in one step; the number of new records, or 0. */
async function recordAll(records: { id: string, record: RemindRecord }[]): Promise<number> {
    const answer = await updateRemindState((state) => {
        const read = readRemindLedger(state)
        if (read.kind === 'unreadable') {
            return { patch: null, result: 0 }
        }
        let ledger = read.ledger
        let changed = 0
        for (const entry of records) {
            const next = transitionLedger(ledger, entry.id, entry.record)
            if (next !== null) {
                ledger = next
                changed += 1
            }
        }
        return { patch: changed === 0 ? null : { set: { ledger } }, result: changed }
    })
    return answer.ok ? answer.result : 0
}

/**
 * One scan: records the reminders missed while the app was closed, toasts the number of them not told yet unless the host says
 * the window is not visible, delivers the due ones and answers the wait to the next check, or `null` where this page cannot
 * notify and no timer may run.
 */
export async function scanReminders(deps: ReminderTimerDeps): Promise<number | null> {
    if (isAndroidPage() || !deps.canNotify().ok) {
        return null
    }
    const snapshot = await readRemindSnapshot()
    const started = deps.now()
    if (snapshot.mode !== 'ok' || snapshot.ledger === null || snapshot.notify === null) {
        return nextCheck(started, [])
    }
    const zone = deps.zone()
    const lifeStart = pageLifeStart()
    const list = readSchedules(DBState.db.utilitySchedules)
    const views = list.kind === 'list' ? list.items : []
    const future: number[] = []
    const closed: { fields: RemindFields, instant: number, hash: string | null }[] = []
    const due: DueItem[] = []
    for (const view of views) {
        const fields = view.status === 'readable' && view.envelope.action === 'remind' ? readRemindFields(view.raw) : null
        const instant = fields === null ? null : remindInstant(fields, zone)
        if (fields === null || instant === null) {
            continue
        }
        const hash = await cachedArmHash(view.raw)
        if (!remindIsArmed(snapshot.arms.get(fields.id), hash)) {
            continue
        }
        if (instant > started) {
            future.push(instant)
            continue
        }
        const matched = matchedEntry(fields, snapshot.ledger)
        if (postedKeys().has(remindTag(fields)) || (matched !== null && settles(matched))) {
            continue
        }
        if (instant < lifeStart) {
            if (matched === null) {
                closed.push({ fields, instant, hash })
            }
            continue
        }
        due.push({ view, fields, instant, hash })
    }
    const server: ServerView = onNodePage() && (closed.length > 0 || due.length > 0) ? await readServerReminders() : { kind: 'none' }
    const misses: { id: string, record: RemindRecord }[] = []
    const sent: { id: string, record: RemindRecord }[] = []
    for (const { fields, instant, hash } of closed) {
        const standing = serverStanding(server, fields, hash)
        if (standing === 'sent') {
            sent.push({ id: fields.id, record: record(fields, instant, started, 'notified') })
        } else if (standing === 'none' || standing === 'missed') {
            misses.push({ id: fields.id, record: record(fields, instant, started, 'missed', REMIND_MISSED_REASONS.appNotOpen) })
        }
    }
    if (misses.length > 0) {
        addUntoldMisses(await recordAll(misses))
    }
    if (sent.length > 0) {
        await recordAll(sent)
    }
    const host = due.length > 0 || untoldMissCount() > 0 ? await deps.hostNotices() : null
    const untold = untoldMissCount()
    if (untold > 0 && (host === null || host.visible)) {
        deps.toast(deps.labels.missedToast(untold))
        clearUntoldMisses()
    }
    for (const item of due) {
        const standing = serverStanding(server, item.fields, item.hash)
        if (!isOvertaken(standing)) {
            await deliver(item, deps, host, standing)
        }
    }
    // A post that threw has just made this page unable to notify: no timer then.
    return deps.canNotify().ok ? nextCheck(deps.now(), future) : null
}

let running = false
let activeDeps: ReminderTimerDeps | null = null
let timer: ReturnType<typeof setTimeout> | null = null
let inFlight: Promise<void> | null = null
let again = false
let unsubscribers: (() => void)[] = []

function clearTimer(): void {
    if (timer !== null) {
        clearTimeout(timer)
        timer = null
    }
}

/**
 * Scans now. A scan already running is asked to run once more instead of overlapping, so two triggers never deliver twice.
 * Resolves when the page is idle again.
 */
export function rescanReminders(): Promise<void> {
    if (!running || activeDeps === null) {
        return Promise.resolve()
    }
    if (inFlight !== null) {
        again = true
        return inFlight
    }
    const deps = activeDeps
    inFlight = (async () => {
        let wait: number | null = null
        try {
            do {
                again = false
                clearTimer()
                wait = await scanReminders(deps)
            } while (again && running)
        } catch (error) {
            console.error('Reminders: A scan failed:', error)
            wait = REMIND_CHECK_INTERVAL_MS
        } finally {
            inFlight = null
        }
        if (running && wait !== null) {
            clearTimer()
            timer = setTimeout(() => { void rescanReminders() }, wait)
        }
    })()
    return inFlight
}

/** Starts the page timer. `lifeStart` is this moment unless given. A second start replaces the first. */
export function startReminderTimer(partial?: Partial<ReminderTimerDeps>, lifeStart?: number): void {
    stopReminderTimer()
    const deps: ReminderTimerDeps = { ...defaultReminderTimerDeps(), ...partial }
    activeDeps = deps
    running = true
    setPageLifeStart(lifeStart ?? deps.now())
    if (typeof document !== 'undefined') {
        const onVisibility = (): void => { void rescanReminders() }
        document.addEventListener('visibilitychange', onVisibility)
        unsubscribers.push(() => document.removeEventListener('visibilitychange', onVisibility))
    }
    unsubscribers.push(onRescanRequest(() => { void rescanReminders() }))
    unsubscribers.push(subscribeRemindChanges(() => { void rescanReminders() }))
    void rescanReminders()
}

export function stopReminderTimer(): void {
    running = false
    again = false
    clearTimer()
    for (const unsubscribe of unsubscribers) {
        unsubscribe()
    }
    unsubscribers = []
    activeDeps = null
}

/**
 * The deps of the page timer at boot: localized labels (resolved when a post is made, so a language change applies) and the
 * app's toast, loaded on first use so the timer's module graph stays light.
 */
export function bootReminderDeps(): Partial<ReminderTimerDeps> {
    return {
        labels: localizedReminderLabels(),
        toast: (message) => {
            void import('src/ts/alert').then((alert) => { alert.alertToast(message) }).catch((error) => {
                console.error('Reminders: The toast could not be shown:', error)
            })
        },
    }
}

/** On a Node page the server is brought up to date at page start and each time the page is shown again. */
function startServerPasses(): void {
    if (!onNodePage()) {
        return
    }
    if (typeof document !== 'undefined') {
        const onShown = (): void => {
            if (document.visibilityState === 'visible') {
                void runRemindPass()
            }
        }
        document.addEventListener('visibilitychange', onShown)
        unsubscribers.push(() => document.removeEventListener('visibilitychange', onShown))
    }
    void runRemindPass({ pageStart: true })
}

/**
 * The launch work of reminders: the page timer, or in the Android app the first sync round with the host, then the removal of
 * delivered reminders older than 30 days. Never throws.
 */
export async function startReminders(partial?: Partial<ReminderTimerDeps>): Promise<void> {
    try {
        const boot = { ...bootReminderDeps(), ...partial }
        if (isAndroidPage()) {
            const rounds = await import('./reminderNative')
            const { now, zone, toast, isVisible } = { ...defaultReminderTimerDeps(), ...boot }
            await rounds.startRemindRounds({ now, zone, toast, isVisible })
        } else {
            startReminderTimer(boot)
            startServerPasses()
        }
        await cleanupNotified()
    } catch (error) {
        console.error('Reminders: Failed to start:', error)
    }
}
