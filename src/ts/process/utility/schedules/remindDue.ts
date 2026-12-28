import { REMIND_MISSED_REASONS, settles, type RemindLedgerEntry } from './remindLedger'
import { isCalendarDate, readRemindFields, type RemindFields } from './remindRule'
import type { ServerStanding } from './remindServer'
import type { ScheduleView } from './scheduleList'

/**
 * Due time, delivery key and derived state of a reminder. Pure: the clock, the zone, the page's start, the capability and the
 * ledger entry are all inputs, so no global decides a result.
 *
 * The instant of a reminder is its wall time in the page's current zone, never the zone stored on the item: moving the zone
 * moves the instant, and the delivery key (`slot` plus `updatedAt`) stays the same. A wall time that does not exist (a clock
 * gap) is the first instant after the gap; one that happens twice (an overlap) is its first instance.
 */

const MINUTE_MS = 60 * 1000
const DAY_MS = 24 * 60 * MINUTE_MS

/** A reminder must be at least this far ahead when it is created, edited or confirmed. */
export const REMIND_MIN_LEAD_MS = MINUTE_MS
export const REMIND_UPCOMING_CAP = 50
/** The most of a reminder's text a notification shows. */
const TEXT_MAX_CODE_POINTS = 500

/** The start of `text` up to the notification limit, never splitting a code point. */
export function cutText(text: string): string {
    return Array.from(text).slice(0, TEXT_MAX_CODE_POINTS).join('')
}

const formatters = new Map<string, Intl.DateTimeFormat | null>()

function formatterFor(zone: string): Intl.DateTimeFormat | null {
    const known = formatters.get(zone)
    if (known !== undefined) {
        return known
    }
    let made: Intl.DateTimeFormat | null
    try {
        made = new Intl.DateTimeFormat('en-US', {
            timeZone: zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric',
            hour: 'numeric', minute: 'numeric', second: 'numeric',
        })
    } catch {
        made = null
    }
    formatters.set(zone, made)
    return made
}

/** The zone's offset from UTC in milliseconds at the instant `at`, or null for a zone this runtime does not know. */
function offsetAt(zone: string, at: number): number | null {
    const format = formatterFor(zone)
    if (format === null) {
        return null
    }
    const parts: Record<string, number> = {}
    for (const part of format.formatToParts(new Date(at))) {
        if (part.type !== 'literal') {
            parts[part.type] = Number(part.value)
        }
    }
    const shown = new Date(0)
    shown.setUTCFullYear(parts.year, parts.month - 1, parts.day)
    shown.setUTCHours(parts.hour, parts.minute, parts.second, 0)
    return shown.getTime() - Math.floor(at / 1000) * 1000
}

/** The instant of `date` `h:m` on a wall clock in `zone`, or null for an unknown zone or a date that does not exist. */
export function wallInstant(date: string, h: number, m: number, zone: string): number | null {
    if (!isCalendarDate(date)) {
        return null
    }
    const [year, month, day] = date.split('-').map(Number)
    const probe = new Date(0)
    probe.setUTCFullYear(year, month - 1, day)
    probe.setUTCHours(h, m, 0, 0)
    const wall = probe.getTime()
    const before = offsetAt(zone, wall - DAY_MS)
    const after = offsetAt(zone, wall + DAY_MS)
    if (before === null || after === null) {
        return null
    }
    const valid = [wall - before, wall - after].filter((candidate) => offsetAt(zone, candidate) === wall - candidate)
    if (valid.length > 0) {
        return Math.min(...valid)
    }
    // The wall time falls in a gap: search for the first instant at which the zone's offset has changed.
    let low = Math.min(wall - before, wall - after)
    let high = Math.max(wall - before, wall - after)
    const lowOffset = offsetAt(zone, low)
    while (high - low > 1) {
        const middle = Math.floor((low + high) / 2)
        if (offsetAt(zone, middle) === lowOffset) {
            low = middle
        } else {
            high = middle
        }
    }
    return high
}

export function remindInstant(fields: Pick<RemindFields, 'date' | 'h' | 'm'>, zone: string): number | null {
    return wallInstant(fields.date, fields.h, fields.m, zone)
}

/** The `tag` of a post and the key of the page's posted set: one per version of an item. */
export function remindTag(fields: Pick<RemindFields, 'id' | 'slot' | 'updatedAt'>): string {
    return `rem:${fields.id}:${fields.slot}:${fields.updatedAt}`
}

/** Why a host shows a reminder as Listed only. */
export type RemindListedReason = 'host' | 'app'
export type RemindCanNotify = { ok: true, denied?: boolean } | { ok: false, reason: RemindListedReason }
/** Why a reminder is shown as Listed only because of what the server says about it. */
export type RemindServerListedReason = 'no-device' | 'changed' | 'deleted' | 'replaced' | 'server'
/** What stands behind a Missed state: a ledger record, a reminder never turned on, an app that was closed, a host that cannot post, or the server that did not send it. */
export type RemindMissedCause = 'recorded' | 'not-armed' | 'not-open' | 'cannot-notify' | 'server'

export type RemindDerived =
    /** `onlyHere`: the server has devices with push on and does not hold this reminder, so only this page would remind. */
    | { kind: 'upcoming', instant: number, remindersOff: boolean, notificationsOff: boolean, onlyHere?: boolean }
    | { kind: 'listed', instant: number, reason: RemindListedReason | RemindServerListedReason }
    | { kind: 'needs-confirmation', instant: number }
    | { kind: 'notified', instant: number }
    | { kind: 'missed', instant: number, cause: RemindMissedCause, reason: string | null }
    | { kind: 'newer' }
    | { kind: 'unreadable' }

/** The last finished sync round with the Android host: `none` without a message channel, `starting` before any round ended. */
export type RemindPhase = 'none' | 'starting' | 'ok' | 'failed'
export type RemindReplyOutcome = { state: 'notified' | 'missed', reason: string | null }
/** The last good reply of the host, by delivery key. */
export interface RemindReplyView {
    /** The keys the round dealt with. */
    covered: ReadonlySet<string>
    /** The keys the host holds. */
    pending: ReadonlySet<string>
    outcomes: ReadonlyMap<string, RemindReplyOutcome>
    allowed: boolean
}
export interface RemindNativeView {
    phase: RemindPhase
    reply: RemindReplyView | null
}

/** What the server says about this version, on a Node page. */
export interface RemindServerFacts {
    standing: ServerStanding
    /** A press would involve the server and it cannot take it now. */
    down: boolean
    /** Any device has push on. */
    push: boolean
    /** A device has push and its reminder switch on. */
    reminding: boolean
    /** Why the server did not send it, with standing `missed`. */
    missed: 'off' | 'too-late' | null
}

export interface RemindDeriveInput {
    view: ScheduleView
    now: number
    /** The page's current IANA zone. */
    zone: string
    /** When this page life started its timer module. */
    lifeStart: number
    canNotify: RemindCanNotify
    switchOn: boolean
    armed: boolean
    /** The ledger entry that counts for this version (`matchedEntry`), or null. */
    matched: RemindLedgerEntry | null
    /** `remindTag` of every version this page life posted. */
    posted: ReadonlySet<string>
    /** Present in the Android app only, where the host posts; the states then rest on its last finished round. */
    native?: RemindNativeView
    /** Absent where no server holds reminders, and while its file cannot be read: it sends nothing then. */
    server?: RemindServerFacts
}

/**
 * The states in the Android app, first match wins: the page's own record, an outcome the host reports, the arm, the channel,
 * whether the host holds it, then whether the last finished round failed. A round that is running changes nothing.
 */
function deriveFromHost(input: RemindDeriveInput, native: RemindNativeView, tag: string, instant: number): RemindDerived {
    const { now, canNotify, matched } = input
    if ((matched !== null && matched.state === 'notified') || input.posted.has(tag)) {
        return { kind: 'notified', instant }
    }
    if (matched !== null && settles(matched)) {
        return { kind: 'missed', instant, cause: 'recorded', reason: matched.reason ?? null }
    }
    const reply = native.reply
    const outcome = reply?.outcomes.get(tag)
    if (outcome !== undefined) {
        return outcome.state === 'notified'
            ? { kind: 'notified', instant }
            : { kind: 'missed', instant, cause: 'recorded', reason: outcome.reason }
    }
    const future = instant > now
    const listed = (): RemindDerived => ({ kind: 'listed', instant, reason: canNotify.ok === false ? canNotify.reason : 'app' })
    if (!input.armed) {
        if (future) {
            return canNotify.ok === false ? listed() : { kind: 'needs-confirmation', instant }
        }
        return { kind: 'missed', instant, cause: 'not-armed', reason: null }
    }
    if (native.phase === 'none') {
        return future ? listed() : { kind: 'missed', instant, cause: 'cannot-notify', reason: null }
    }
    if (reply !== null && reply.covered.has(tag) && !reply.pending.has(tag)) {
        return future ? listed() : { kind: 'missed', instant, cause: 'recorded', reason: REMIND_MISSED_REASONS.notDelivered }
    }
    if (native.phase === 'failed') {
        return listed()
    }
    return {
        kind: 'upcoming', instant,
        remindersOff: future && !input.switchOn,
        notificationsOff: future && canNotify.ok === true && canNotify.denied === true,
    }
}

/**
 * The states of a page whose server sends reminders, first match wins: a post of this browser or of the server, a newer
 * version, a delete or a restore on the server, its miss, its waiting entry, a reminder it does not know. While it does not
 * answer, a state that would ask for a new confirmation or claim a miss says so instead; otherwise the page's own rules hold.
 */
function deriveWithServer(input: RemindDeriveInput, server: RemindServerFacts, instant: number, own: RemindDerived): RemindDerived {
    const { now, canNotify, switchOn, armed } = input
    const future = instant > now
    const listed = (reason: RemindServerListedReason): RemindDerived => ({ kind: 'listed', instant, reason })
    const upcoming = (): Extract<RemindDerived, { kind: 'upcoming' }> => ({
        kind: 'upcoming', instant, remindersOff: !switchOn, notificationsOff: canNotify.ok === true && canNotify.denied === true,
    })
    if (own.kind === 'notified') {
        return own
    }
    switch (server.standing) {
        case 'sent':
            return { kind: 'notified', instant }
        case 'changed':
        case 'deleted':
        case 'replaced':
            return listed(server.standing)
        case 'missed':
            return { kind: 'missed', instant, cause: 'server', reason: server.missed }
        case 'waiting':
            return server.reminding || (canNotify.ok && armed && switchOn) ? upcoming() : listed('no-device')
        case 'none':
            if (!server.push || !future) {
                return own
            }
            return armed && canNotify.ok ? { ...upcoming(), onlyHere: true } : { kind: 'needs-confirmation', instant }
        case 'unknown': {
            const unsettled = own.kind === 'listed' || own.kind === 'needs-confirmation' || (own.kind === 'missed' && own.cause !== 'recorded')
            return server.down && unsettled ? listed('server') : own
        }
    }
}

export function deriveRemindState(input: RemindDeriveInput): RemindDerived {
    const { view, now } = input
    if (view.status === 'unreadable') {
        return { kind: 'unreadable' }
    }
    const fields = view.status === 'readable' ? readRemindFields(view.raw) : null
    if (fields === null) {
        return { kind: 'newer' }
    }
    const instant = remindInstant(fields, input.zone)
    if (instant === null) {
        return { kind: 'unreadable' }
    }
    if (input.native !== undefined) {
        return deriveFromHost(input, input.native, remindTag(fields), instant)
    }
    const own = deriveFromPage(input, fields, instant, now)
    return input.server === undefined ? own : deriveWithServer(input, input.server, instant, own)
}

/** The states of a page with no server that sends: what this browser holds and what this page can post. */
function deriveFromPage(input: RemindDeriveInput, fields: RemindFields, instant: number, now: number): RemindDerived {
    const { canNotify, matched } = input
    if ((matched !== null && matched.state === 'notified') || input.posted.has(remindTag(fields))) {
        return { kind: 'notified', instant }
    }
    if (instant > now) {
        if (canNotify.ok === false) {
            return { kind: 'listed', instant, reason: canNotify.reason }
        }
        return input.armed
            ? { kind: 'upcoming', instant, remindersOff: !input.switchOn, notificationsOff: canNotify.denied === true }
            : { kind: 'needs-confirmation', instant }
    }
    const settled = matched !== null && settles(matched)
    if (input.armed && canNotify.ok && instant >= input.lifeStart && !settled) {
        return { kind: 'upcoming', instant, remindersOff: !input.switchOn, notificationsOff: canNotify.denied === true }
    }
    if (matched !== null) {
        return { kind: 'missed', instant, cause: 'recorded', reason: matched.reason ?? null }
    }
    if (!input.armed) {
        return { kind: 'missed', instant, cause: 'not-armed', reason: null }
    }
    return { kind: 'missed', instant, cause: canNotify.ok ? 'not-open' : 'cannot-notify', reason: null }
}

/** The number of readable reminders with a future instant, whatever their arm state: what the cap of 50 counts. */
export function countUpcoming(views: readonly ScheduleView[], now: number, zone: string): number {
    let count = 0
    for (const view of views) {
        if (view.status !== 'readable' || view.envelope.action !== 'remind') {
            continue
        }
        const fields = readRemindFields(view.raw)
        const instant = fields === null ? null : remindInstant(fields, zone)
        if (instant !== null && instant > now) {
            count += 1
        }
    }
    return count
}

/** Whether one more upcoming reminder would pass the cap. */
export function upcomingCapReached(upcoming: number): boolean {
    return upcoming >= REMIND_UPCOMING_CAP
}

/** Whether a readable reminder other than `excludeId` has the same trimmed text, date and time. */
export function hasDuplicate(
    views: readonly ScheduleView[],
    candidate: Pick<RemindFields, 'text' | 'date' | 'h' | 'm'>,
    excludeId?: string,
): boolean {
    const text = candidate.text.trim()
    return views.some((view) => {
        if (view.status !== 'readable' || view.envelope.action !== 'remind') {
            return false
        }
        const fields = readRemindFields(view.raw)
        return fields !== null && fields.id !== excludeId && fields.text.trim() === text
            && fields.date === candidate.date && fields.h === candidate.h && fields.m === candidate.m
    })
}

export type RemindLeadCheck = 'ok' | 'past' | 'too-soon' | 'invalid'

/** The "at least 1 minute ahead" rule for creation, Edit and Confirm. */
export function checkLeadTime(instant: number | null, now: number): RemindLeadCheck {
    if (instant === null) {
        return 'invalid'
    }
    if (instant <= now) {
        return 'past'
    }
    return instant - now < REMIND_MIN_LEAD_MS ? 'too-soon' : 'ok'
}
