import type { RemindFields } from './remindRule'
import type { ScheduleStateObject, ScheduleStatePatch } from './scheduleState'

/**
 * The reminder members of the schedule state file: the delivery ledger and the device-local switch. Pure: nothing here touches
 * a store or `DBState`; the patches go to `patchScheduleState`.
 *
 * A ledger entry is `{slot, slotAt?, state, reason?, at, rev}`, one per item id. It counts for an item only when it names the
 * item's own version: its `slot` equals the item's wall-time key and its `rev` equals the item's `updatedAt` (`matchedEntry`,
 * the one reminder read of the ledger). An entry that names another version is ignored and is replaced by the next record for
 * the current version. A single malformed entry matches nothing. A `ledger` or `remind` member that is present but not a plain
 * object, or a `remind.notify` that is neither absent nor a boolean, makes that member unreadable: the callers write nothing
 * that touches it and the bytes stay.
 */

export const REMIND_MISSED_REASONS = {
    appNotOpen: 'the app wasn\'t open',
    remindersOff: 'reminders off',
    cannotShow: 'this browser can\'t show notifications',
    notificationsOff: 'notifications off',
    notDelivered: 'not delivered',
} as const
export type RemindMissedReason = typeof REMIND_MISSED_REASONS[keyof typeof REMIND_MISSED_REASONS]

/** A delivered reminder is removed from the list this long after its record. */
export const REMIND_CLEANUP_DAYS = 30
const DAY_MS = 24 * 60 * 60 * 1000

export type RemindLedgerEntry = {
    slot: string
    slotAt: number | undefined
    state: 'notified' | 'missed'
    reason: string | undefined
    at: number
    rev: number
}
/** What a record names: the version it is about and what became of it. */
export type RemindRecord = {
    slot: string
    slotAt: number
    rev: number
    state: 'notified' | 'missed'
    reason?: string
    at: number
}

export type RemindLedgerRead = { kind: 'ok', ledger: Readonly<Record<string, unknown>> } | { kind: 'unreadable' }
export type RemindSwitchRead = { kind: 'ok', notify: boolean } | { kind: 'unreadable' }
export type RemindPatchOutcome = 'unreadable' | 'unchanged' | 'changed'
export type RemindPatch = { patch: ScheduleStatePatch | null, outcome: RemindPatchOutcome }

function asObject(value: unknown): Record<string, unknown> | null {
    return typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : null
}

function isNumber(value: unknown): value is number {
    return typeof value === 'number' && Number.isFinite(value)
}

/** A copy whose own data properties keep a key such as `__proto__` an ordinary key. */
function copyRecord(source: Readonly<Record<string, unknown>>): Record<string, unknown> {
    const out = Object.create(null) as Record<string, unknown>
    for (const key of Object.keys(source)) {
        Object.defineProperty(out, key, { value: source[key], enumerable: true, writable: true, configurable: true })
    }
    return out
}

function setKey(target: Record<string, unknown>, key: string, value: unknown): void {
    Object.defineProperty(target, key, { value, enumerable: true, writable: true, configurable: true })
}

/** The ledger member: absent reads as empty, a plain object as itself, anything else is unreadable. */
export function readRemindLedger(state: Readonly<ScheduleStateObject>): RemindLedgerRead {
    if (!Object.hasOwn(state, 'ledger')) {
        return { kind: 'ok', ledger: Object.create(null) as Record<string, unknown> }
    }
    const ledger = asObject(state.ledger)
    return ledger === null ? { kind: 'unreadable' } : { kind: 'ok', ledger }
}

/** The switch: absent or `notify` absent reads on; a boolean is itself; any other shape is unreadable. */
export function readRemindSwitch(state: Readonly<ScheduleStateObject>): RemindSwitchRead {
    if (!Object.hasOwn(state, 'remind')) {
        return { kind: 'ok', notify: true }
    }
    const remind = asObject(state.remind)
    if (remind === null) {
        return { kind: 'unreadable' }
    }
    if (!Object.hasOwn(remind, 'notify')) {
        return { kind: 'ok', notify: true }
    }
    return typeof remind.notify === 'boolean' ? { kind: 'ok', notify: remind.notify } : { kind: 'unreadable' }
}

/** One stored entry as a typed value, or null when it is not a well-formed entry. */
export function readRemindEntry(value: unknown): RemindLedgerEntry | null {
    const entry = asObject(value)
    if (entry === null) {
        return null
    }
    const { slot, slotAt, state, reason, at, rev } = entry
    if (typeof slot !== 'string' || (slotAt !== undefined && !isNumber(slotAt)) || (state !== 'notified' && state !== 'missed')
        || (reason !== undefined && typeof reason !== 'string') || !isNumber(at) || !isNumber(rev)) {
        return null
    }
    return { slot, slotAt: isNumber(slotAt) ? slotAt : undefined, state, reason: typeof reason === 'string' ? reason : undefined, at, rev }
}

/** The entry that counts for this version of the item, or null. The only reminder read of the ledger. */
export function matchedEntry(
    item: Pick<RemindFields, 'id' | 'slot' | 'updatedAt'>,
    ledger: Readonly<Record<string, unknown>>,
): RemindLedgerEntry | null {
    if (!Object.hasOwn(ledger, item.id)) {
        return null
    }
    const entry = readRemindEntry(ledger[item.id])
    return entry !== null && entry.slot === item.slot && entry.rev === item.updatedAt ? entry : null
}

/** Whether the entry ends the item's delivery: `notified`, or `missed` for any reason but "the app wasn't open". */
export function settles(entry: RemindLedgerEntry): boolean {
    return entry.state === 'notified' || entry.reason !== REMIND_MISSED_REASONS.appNotOpen
}

/**
 * The ledger after `record` is made for `id`, or null when nothing changes. Within one version (same `slot` and `rev`) a
 * `missed` entry may become `notified` and never the reverse, and a `notified` entry is final; a record for another version, or
 * over a malformed entry, replaces the entry. The entry keeps members it does not know when it is upgraded in place.
 */
export function transitionLedger(
    ledger: Readonly<Record<string, unknown>>,
    id: string,
    record: RemindRecord,
): Record<string, unknown> | null {
    const stored = Object.hasOwn(ledger, id) ? ledger[id] : undefined
    const existing = readRemindEntry(stored)
    const next = (base: Record<string, unknown>): Record<string, unknown> => {
        const entry = copyRecord(base)
        setKey(entry, 'slot', record.slot)
        setKey(entry, 'slotAt', record.slotAt)
        setKey(entry, 'state', record.state)
        if (record.reason === undefined) {
            delete entry.reason
        } else {
            setKey(entry, 'reason', record.reason)
        }
        setKey(entry, 'at', record.at)
        setKey(entry, 'rev', record.rev)
        return entry
    }
    let entry: Record<string, unknown>
    if (existing !== null && existing.slot === record.slot && existing.rev === record.rev) {
        if (existing.state === 'notified' || record.state !== 'notified') {
            return null
        }
        entry = next(asObject(stored) ?? {})
    } else {
        entry = next({})
    }
    const out = copyRecord(ledger)
    setKey(out, id, entry)
    return out
}

/** Ids of the readable items whose matched entry is `notified` and older than 30 days. */
export function selectCleanup(
    items: readonly Pick<RemindFields, 'id' | 'slot' | 'updatedAt'>[],
    ledger: Readonly<Record<string, unknown>>,
    now: number,
): string[] {
    const ids: string[] = []
    for (const item of items) {
        const entry = matchedEntry(item, ledger)
        if (entry !== null && entry.state === 'notified' && now - entry.at > REMIND_CLEANUP_DAYS * DAY_MS) {
            ids.push(item.id)
        }
    }
    return ids
}

/** A patch that records a delivery outcome. An unreadable ledger member writes nothing. */
export function recordPatch(state: Readonly<ScheduleStateObject>, id: string, record: RemindRecord): RemindPatch {
    const read = readRemindLedger(state)
    if (read.kind === 'unreadable') {
        return { patch: null, outcome: 'unreadable' }
    }
    const next = transitionLedger(read.ledger, id, record)
    return next === null ? { patch: null, outcome: 'unchanged' } : { patch: { set: { ledger: next } }, outcome: 'changed' }
}

/** A patch that drops the ledger entries of `ids` (items removed from the list). */
export function pruneLedgerPatch(state: Readonly<ScheduleStateObject>, ids: readonly string[]): RemindPatch {
    const read = readRemindLedger(state)
    if (read.kind === 'unreadable') {
        return { patch: null, outcome: 'unreadable' }
    }
    const present = ids.filter((id) => Object.hasOwn(read.ledger, id))
    if (present.length === 0) {
        return { patch: null, outcome: 'unchanged' }
    }
    const next = copyRecord(read.ledger)
    for (const id of present) {
        delete next[id]
    }
    return { patch: { set: { ledger: next } }, outcome: 'changed' }
}

/** A patch that sets the switch, keeping every other member of `remind`. An unreadable member writes nothing. */
export function switchPatch(state: Readonly<ScheduleStateObject>, notify: boolean): RemindPatch {
    const read = readRemindSwitch(state)
    if (read.kind === 'unreadable') {
        return { patch: null, outcome: 'unreadable' }
    }
    const stored = asObject(state.remind)
    if (stored !== null && Object.hasOwn(stored, 'notify') && read.notify === notify) {
        return { patch: null, outcome: 'unchanged' }
    }
    const next = copyRecord(stored ?? {})
    setKey(next, 'notify', notify)
    return { patch: { set: { remind: next } }, outcome: 'changed' }
}
