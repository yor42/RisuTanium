import {
    ackRemindNative, askRemindPermission, finishRemindRound, markRemindOwed, remindOwed, remindPhase, remindReply,
    syncRemindNative, takeRemindOwed, type RemindNativeOutcome, type RemindSyncItem, type RemindSyncPayload,
} from 'src/ts/android/remindHost'
import { hostChannelPresent } from 'src/ts/android/hostBridge'
import { restoreInProgress } from 'src/ts/drive/restoreInProgress'
import { language } from 'src/lang'
import { DBState } from '../../../stores.svelte'
import { busyKinds } from '../../memory/busyActions'
import { remindIsArmed } from './remindArm'
import { remindInstant, remindTag, type RemindReplyOutcome, type RemindReplyView } from './remindDue'
import { REMIND_MISSED_REASONS, matchedEntry, readRemindLedger, settles, transitionLedger, type RemindRecord } from './remindLedger'
import { readRemindFields, type RemindFields } from './remindRule'
import { cachedArmHash, onRescanRequest } from './remindRuntime'
import { readRemindSnapshot, updateRemindState } from './remindStore'
import { readSchedules, type ScheduleView } from './scheduleList'
import { scheduleStateSealed } from './scheduleState'

/**
 * The sync rounds of reminders in the Android app, where the host posts every reminder and this page only keeps the host's copy
 * in step and records what became of each one. One round runs at a time; a trigger that arrives while one runs makes it run
 * once more. A round sends the reminders the host should hold, records the outcomes it answers and acknowledges them only after
 * the record was written, so an outcome that could not be written comes again. A round that cannot read the page's records sends
 * nothing; records that are damaged for good send an empty list, so the host drops what it holds without posting.
 *
 * Triggers: the start, the page becoming visible, a list, switch or arm change, the host's own call after a delivery or a
 * permission answer, and a tick every 60 seconds while visible that runs a round only when one is owed, the zone changed or a
 * reminder the host holds is due.
 */

declare global {
    interface Window {
        /** Called by the host after a delivery and after a permission answer. */
        __risuTaniumRemindChanged?: () => void
    }
}

const TICK_MS = 60 * 1000
/** The most code points of a reminder the host is given. */
const TEXT_MAX_CODE_POINTS = 500

export interface RemindRoundDeps {
    now: () => number
    zone: () => string
    /** An in-app toast. */
    toast: (message: string) => void
    isVisible: () => boolean
}

type Current = { fields: RemindFields, instant: number, armed: boolean, paused: boolean }

let deps: RemindRoundDeps | null = null
let inFlight: Promise<void> | null = null
let again = false
let tickTimer: ReturnType<typeof setInterval> | null = null
let unsubscribers: (() => void)[] = []
/** The zone of the last sent list, and the due time of every item of the last good round. */
let sentZone: string | null = null
let sentAt: ReadonlyMap<string, number> = new Map()
let sentNotify = true
let asking = false

function outcomeReason(reason: string | undefined): string | null {
    switch (reason) {
        case 'reminders-off': return REMIND_MISSED_REASONS.remindersOff
        case 'notifications-off': return REMIND_MISSED_REASONS.notificationsOff
        case 'not-delivered': return REMIND_MISSED_REASONS.notDelivered
        default: return reason ?? null
    }
}

function replyOutcomes(outcomes: readonly RemindNativeOutcome[]): Map<string, RemindReplyOutcome> {
    const out = new Map<string, RemindReplyOutcome>()
    for (const outcome of outcomes) {
        out.set(outcome.key, { state: outcome.state, reason: outcome.state === 'notified' ? null : outcomeReason(outcome.reason) })
    }
    return out
}

function remindViews(views: readonly ScheduleView[]): { view: ScheduleView, fields: RemindFields, paused: boolean }[] {
    const out: { view: ScheduleView, fields: RemindFields, paused: boolean }[] = []
    for (const view of views) {
        if (view.status !== 'readable' || view.envelope.action !== 'remind') {
            continue
        }
        const fields = readRemindFields(view.raw)
        if (fields !== null) {
            out.push({ view, fields, paused: view.envelope.paused })
        }
    }
    return out
}

function cutText(text: string): string {
    return Array.from(text).slice(0, TEXT_MAX_CODE_POINTS).join('')
}

function syncItem(current: Current): RemindSyncItem {
    const { fields, instant } = current
    const text = cutText(fields.text)
    const [date, time] = fields.slot.split('T')
    return {
        key: remindTag(fields),
        at: instant,
        text,
        late: language.reminders.notificationLate(text, `${date} ${time}`),
        conversationId: fields.conversationId,
    }
}

type Recorded = { ok: false } | { ok: true, written: number, missed: number }

/**
 * Writes the outcomes of the reminders the list holds now, in one step; an outcome of an edited, deleted or other item writes
 * nothing. `ok:false` when the records could not be written, so the caller acknowledges nothing.
 */
async function recordOutcomes(outcomes: readonly RemindNativeOutcome[]): Promise<Recorded> {
    const list = readSchedules(DBState.db.utilitySchedules)
    if (list.kind === 'container') {
        return { ok: false }
    }
    const current = new Map<string, RemindFields>()
    for (const { fields } of remindViews(list.kind === 'list' ? list.items : [])) {
        current.set(remindTag(fields), fields)
    }
    const records: { id: string, record: RemindRecord }[] = []
    for (const outcome of outcomes) {
        const fields = current.get(outcome.key)
        if (fields === undefined) {
            continue
        }
        const record: RemindRecord = {
            slot: fields.slot, slotAt: outcome.slotAt, rev: fields.updatedAt, state: outcome.state, at: outcome.at,
        }
        const reason = outcome.state === 'missed' ? outcomeReason(outcome.reason) : null
        if (reason !== null) {
            record.reason = reason
        }
        records.push({ id: fields.id, record })
    }
    if (records.length === 0) {
        return { ok: true, written: 0, missed: 0 }
    }
    const answer = await updateRemindState<{ written: number, missed: number } | null>((state) => {
        const read = readRemindLedger(state)
        if (read.kind === 'unreadable') {
            return { patch: null, result: null }
        }
        let ledger = read.ledger
        let written = 0
        let missed = 0
        for (const entry of records) {
            const next = transitionLedger(ledger, entry.id, entry.record)
            if (next !== null) {
                ledger = next
                written += 1
                if (entry.record.reason === REMIND_MISSED_REASONS.notDelivered) {
                    missed += 1
                }
            }
        }
        return { patch: written === 0 ? null : { set: { ledger } }, result: { written, missed } }
    })
    if (!answer.ok || answer.result === null) {
        return { ok: false }
    }
    return { ok: true, ...answer.result }
}

/** Whether the question about notifications should be asked now; every part is read afresh. */
function launchAskHolds(current: RemindRoundDeps): boolean {
    const reply = remindReply()
    if (remindPhase() !== 'ok' || reply === null || reply.allowed || !sentNotify) {
        return false
    }
    const now = current.now()
    if (![...sentAt].some(([key, at]) => at > now && reply.pending.has(key))) {
        return false
    }
    return current.isVisible() && !restoreInProgress() && !busyKinds().some((kind) => kind === 'import' || kind === 'backupLoad')
}

/**
 * The one question at launch: an armed reminder is waiting and notifications are not allowed. It waits for the launch to settle,
 * so a tapped target opens first, and then checks everything again; when a condition fails, the next good round checks again.
 * The host keeps the only flag that makes the question a single one.
 */
async function askAtLaunch(current: RemindRoundDeps): Promise<void> {
    if (asking || !launchAskHolds(current)) {
        return
    }
    asking = true
    try {
        const { whenLaunchSettled } = await import('src/ts/android/launchTarget')
        await whenLaunchSettled()
        if (deps === current && launchAskHolds(current)) {
            askRemindPermission()
        }
    } catch (error) {
        console.error('Reminders: The notification question could not be asked:', error)
    } finally {
        asking = false
    }
}

async function sendRound(current: RemindRoundDeps): Promise<void> {
    const snapshot = await readRemindSnapshot()
    const list = readSchedules(DBState.db.utilitySchedules)
    if (list.kind === 'container' || snapshot.mode === 'sealed' || snapshot.mode === 'none'
        || (snapshot.mode === 'unreadable' && snapshot.passing === true)) {
        markRemindOwed()
        return
    }
    const zone = current.zone()
    const damaged = snapshot.mode === 'unreadable' || snapshot.ledger === null || snapshot.notify === null
    const reminders: Current[] = []
    for (const { view, fields, paused } of remindViews(list.kind === 'list' ? list.items : [])) {
        const instant = remindInstant(fields, zone)
        if (instant === null) {
            continue
        }
        const armed = snapshot.mode === 'ok' && remindIsArmed(snapshot.arms.get(fields.id), await cachedArmHash(view.raw))
        reminders.push({ fields, instant, armed, paused })
    }
    const waiting: Current[] = damaged || snapshot.mode !== 'ok' || snapshot.ledger === null ? [] : reminders.filter((reminder) => {
        if (!reminder.armed) {
            return false
        }
        const matched = matchedEntry(reminder.fields, snapshot.ledger ?? {})
        return matched === null || !settles(matched)
    })
    const sending = waiting.filter((reminder) => !reminder.paused)
    const notify = !damaged && snapshot.mode === 'ok' && snapshot.notify === true
    const payload: RemindSyncPayload = { v: 1, notify, title: language.reminders.notificationTitle, items: sending.map(syncItem) }
    // Nothing is awaited between this check and the send, so a restore's clear that starts later is sent after this list.
    if (scheduleStateSealed()) {
        markRemindOwed()
        return
    }
    sentZone = zone
    const result = await syncRemindNative(payload)
    if (result.ok === false) {
        markRemindOwed()
        finishRemindRound('failed')
        return
    }
    // A paused reminder is dealt with but never held, so it must not read as Upcoming.
    const covered = new Set((damaged ? reminders.filter((reminder) => reminder.armed) : waiting)
        .map((reminder) => remindTag(reminder.fields)))
    const view: RemindReplyView = {
        covered,
        pending: new Set(damaged ? [] : result.pending),
        outcomes: replyOutcomes(result.outcomes),
        allowed: result.allowed,
    }
    const recorded: Recorded = damaged ? { ok: true, written: 0, missed: 0 } : await recordOutcomes(result.outcomes)
    if (recorded.ok === false) {
        markRemindOwed()
    } else if (!damaged && result.outcomes.length > 0) {
        // A failed acknowledgement leaves the outcomes with the host, which sends them again.
        await ackRemindNative(result.outcomes.map((outcome) => outcome.key))
    }
    sentNotify = notify
    sentAt = new Map(payload.items.map((item) => [item.key, item.at]))
    finishRemindRound('ok', view, recorded.ok && recorded.written > 0)
    if (recorded.ok && recorded.missed > 0) {
        try {
            current.toast(language.reminders.missedNotDeliveredToast(recorded.missed))
        } catch (error) {
            console.error('Reminders: The toast could not be shown:', error)
        }
    }
    void askAtLaunch(current)
}

async function round(current: RemindRoundDeps): Promise<void> {
    takeRemindOwed()
    if (!hostChannelPresent()) {
        return
    }
    try {
        await sendRound(current)
    } catch (error) {
        console.error('Reminders: A sync round failed:', error)
        markRemindOwed()
        finishRemindRound('failed')
    }
}

/** Runs a round now, or once more after the one that is running. Resolves when the page is idle again. */
export function runRemindRound(): Promise<void> {
    const current = deps
    if (current === null) {
        return Promise.resolve()
    }
    if (inFlight !== null) {
        again = true
        return inFlight
    }
    const running: Promise<void> = (async () => {
        try {
            do {
                again = false
                await round(current)
            } while (again && deps === current)
        } finally {
            // A round of a stopped start must not end the running mark of a later one.
            if (inFlight === running) {
                inFlight = null
            }
        }
    })()
    inFlight = running
    return running
}

function tick(): void {
    const current = deps
    if (current === null || !current.isVisible()) {
        return
    }
    const reply = remindReply()
    const now = current.now()
    const due = reply !== null && [...sentAt].some(([key, at]) => at <= now && reply.pending.has(key))
    if (remindOwed() || due || (sentZone !== null && current.zone() !== sentZone)) {
        void runRemindRound()
    }
}

/** Starts the rounds: the triggers, then the first round. A second start replaces the first. */
export function startRemindRounds(next: RemindRoundDeps): Promise<void> {
    stopRemindRounds()
    deps = next
    window.__risuTaniumRemindChanged = () => { void runRemindRound() }
    const onVisibility = (): void => {
        if (next.isVisible()) {
            void runRemindRound()
        }
    }
    document.addEventListener('visibilitychange', onVisibility)
    unsubscribers.push(() => document.removeEventListener('visibilitychange', onVisibility))
    unsubscribers.push(onRescanRequest(() => { void runRemindRound() }))
    tickTimer = setInterval(tick, TICK_MS)
    return runRemindRound()
}

export function stopRemindRounds(): void {
    deps = null
    again = false
    inFlight = null
    asking = false
    sentZone = null
    sentAt = new Map()
    sentNotify = true
    if (tickTimer !== null) {
        clearInterval(tickTimer)
        tickTimer = null
    }
    for (const unsubscribe of unsubscribers) {
        unsubscribe()
    }
    unsubscribers = []
    if (typeof window !== 'undefined') {
        delete window.__risuTaniumRemindChanged
    }
}
