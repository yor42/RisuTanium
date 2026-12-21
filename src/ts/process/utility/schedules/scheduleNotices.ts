import type { ScheduleOutcomeReport } from './scheduleLedger'

/**
 * The pure rules of the `notices` member of the server-owned schedule doc: outcomes and clock changes a page could not show
 * itself, kept until some visible page shows them and removes them. No value import: the doc rules stay free of the store,
 * the platform transport and the ledger module.
 *
 * Shape: `notices[id] = { items: { <key>: item }, more?: n }`. A report item is stored under `report:<slotAt>:<state>` with the
 * fields of the outcome report; a clock item under `clock:<slotAt>` with `{ id, slotAt }`. The keys are deterministic, so
 * writing the same notice again overwrites it and a re-decided step stays idempotent. Each id keeps at most `NOTICE_ITEMS_PER_ID`
 * items and the whole member at most `NOTICE_ITEMS_TOTAL`; every notice past a cap only raises `more`, which a viewer shows as
 * a notice of its own.
 */

export const NOTICE_ITEMS_PER_ID = 8
export const NOTICE_ITEMS_TOTAL = 200

type Rec = Record<string, unknown>
type NoticeEntry = { items: Rec, more: number }

export type NoticeItem =
    | { key: string, kind: 'report', report: ScheduleOutcomeReport }
    | { key: string, kind: 'clock', id: string, slotAt: number }
/** What a viewer reads for one id: the readable items in stored order and the `more` count. */
export type NoticeListing = { id: string, items: NoticeItem[], more: number }
/** What a viewer showed and now removes: exactly these keys and this much of `more`. */
export type NoticeShown = { id: string, keys: readonly string[], more: number }

function isRec(value: unknown): value is Rec {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function ownOf(map: Rec, key: string): unknown {
    return Object.hasOwn(map, key) ? map[key] : undefined
}

function setKey(target: Rec, key: string, value: unknown): void {
    Object.defineProperty(target, key, { value, enumerable: true, writable: true, configurable: true })
}

/** A map without a prototype, so an id such as `__proto__` is an ordinary key. */
function copyMap(source: Rec | undefined): Rec {
    const out = Object.create(null) as Rec
    if (source !== undefined) {
        for (const key of Object.keys(source)) {
            setKey(out, key, source[key])
        }
    }
    return out
}

function moreOf(value: unknown): number {
    return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : 0
}

export function reportNoticeKey(report: ScheduleOutcomeReport): string {
    return `report:${report.slotAt}:${report.state}`
}

export function clockNoticeKey(slotAt: number): string {
    return `clock:${slotAt}`
}

/** The stored `notices` member as editable entries; an entry that is not an object reads empty. */
function readEntries(state: Rec): Rec {
    const out = copyMap(undefined)
    const stored = state.notices
    if (!isRec(stored)) {
        return out
    }
    for (const id of Object.keys(stored)) {
        const raw = stored[id]
        const entry: NoticeEntry = { items: copyMap(isRec(raw) && isRec(raw.items) ? raw.items : undefined), more: isRec(raw) ? moreOf(raw.more) : 0 }
        setKey(out, id, entry)
    }
    return out
}

function entryAt(entries: Rec, id: string): NoticeEntry {
    const existing = ownOf(entries, id)
    if (existing !== undefined) {
        return existing as NoticeEntry
    }
    const created: NoticeEntry = { items: copyMap(undefined), more: 0 }
    setKey(entries, id, created)
    return created
}

function totalItems(entries: Rec): number {
    let total = 0
    for (const id of Object.keys(entries)) {
        total += Object.keys((entries[id] as NoticeEntry).items).length
    }
    return total
}

/** The stored form of the entries: `more` only when above zero, an entry with nothing left dropped. */
function encodeEntries(entries: Rec): Rec {
    const out = copyMap(undefined)
    for (const id of Object.keys(entries)) {
        const entry = entries[id] as NoticeEntry
        if (Object.keys(entry.items).length === 0 && entry.more === 0) {
            continue
        }
        const stored = copyMap(undefined)
        setKey(stored, 'items', entry.items)
        if (entry.more > 0) {
            setKey(stored, 'more', entry.more)
        }
        setKey(out, id, stored)
    }
    return out
}

function writeEntries(state: Rec, entries: Rec): void {
    const encoded = encodeEntries(entries)
    if (Object.keys(encoded).length === 0) {
        delete state.notices
    } else {
        setKey(state, 'notices', encoded)
    }
}

function addItem(state: Rec, id: string, key: string, item: Rec): void {
    const entries = readEntries(state)
    const entry = entryAt(entries, id)
    if (Object.hasOwn(entry.items, key)) {
        setKey(entry.items, key, item)
    } else if (Object.keys(entry.items).length >= NOTICE_ITEMS_PER_ID || totalItems(entries) >= NOTICE_ITEMS_TOTAL) {
        entry.more += 1
    } else {
        setKey(entry.items, key, item)
    }
    writeEntries(state, entries)
}

function sameUnshownOutcome(raw: unknown, report: ScheduleOutcomeReport): boolean {
    return isRec(raw) && raw.slot === report.slot && raw.slotAt === report.slotAt && raw.state === report.state
        && raw.at === report.at && raw.reported !== true
}

/** Whether the ledger of `state` still holds the outcome unshown, as the entry or as its `prior`. */
function ledgerHolds(state: Rec, report: ScheduleOutcomeReport): boolean {
    if (!isRec(state.ledger)) {
        return false
    }
    const raw = ownOf(state.ledger, report.id)
    return isRec(raw) && (sameUnshownOutcome(raw, report) || sameUnshownOutcome(ownOf(raw, 'prior'), report))
}

/**
 * Adds every report the ledger of `state` no longer holds unshown to `notices`, in the same doc the ledger change is written
 * in. The rule looks at the resulting ledger, not at a diff, so an entry a step replaced in place raises no notice.
 */
export function mergeReportNotices(state: Rec, reports: readonly ScheduleOutcomeReport[]): void {
    for (const report of reports) {
        if (ledgerHolds(state, report)) {
            continue
        }
        const item = copyMap(undefined)
        for (const field of ['id', 'slot', 'slotAt', 'state', 'reason', 'at'] as const) {
            if (report[field] !== undefined) {
                setKey(item, field, report[field])
            }
        }
        addItem(state, report.id, reportNoticeKey(report), item)
    }
}

export function addClockNotice(state: Rec, id: string, slotAt: number): void {
    const item = copyMap(undefined)
    setKey(item, 'id', id)
    setKey(item, 'slotAt', slotAt)
    addItem(state, id, clockNoticeKey(slotAt), item)
}

function readItem(key: string, raw: unknown): NoticeItem | null {
    if (!isRec(raw) || typeof raw.slotAt !== 'number' || !Number.isFinite(raw.slotAt) || typeof raw.id !== 'string') {
        return null
    }
    if (key.startsWith('clock:')) {
        return { key, kind: 'clock', id: raw.id, slotAt: raw.slotAt }
    }
    if (!key.startsWith('report:') || typeof raw.slot !== 'string' || typeof raw.at !== 'number' || !Number.isFinite(raw.at)) {
        return null
    }
    const state = raw.state
    if (state !== 'claimed' && state !== 'done' && state !== 'failed' && state !== 'skipped' && state !== 'missed') {
        return null
    }
    const report: ScheduleOutcomeReport = { id: raw.id, slot: raw.slot, slotAt: raw.slotAt, state, at: raw.at }
    if (typeof raw.reason === 'string') {
        report.reason = raw.reason
    }
    return { key, kind: 'report', report }
}

/** The notices a viewer can show, one listing per id that has a readable item or a `more` count. */
export function listNotices(state: Rec): NoticeListing[] {
    const out: NoticeListing[] = []
    if (!isRec(state.notices)) {
        return out
    }
    for (const id of Object.keys(state.notices)) {
        const raw = state.notices[id]
        if (!isRec(raw)) {
            continue
        }
        const items: NoticeItem[] = []
        if (isRec(raw.items)) {
            for (const key of Object.keys(raw.items)) {
                const item = readItem(key, raw.items[key])
                if (item !== null) {
                    items.push(item)
                }
            }
        }
        const more = moreOf(raw.more)
        if (items.length > 0 || more > 0) {
            out.push({ id, items, more })
        }
    }
    return out
}

/**
 * Removes exactly the shown keys and subtracts the shown `more` from the current value, so an item or a count another page
 * added in between stays. An id with nothing left is dropped, and so is `notices` itself.
 */
export function removeShownNotices(state: Rec, shown: readonly NoticeShown[]): void {
    const entries = readEntries(state)
    for (const part of shown) {
        const existing = ownOf(entries, part.id)
        if (existing === undefined) {
            continue
        }
        const entry = existing as NoticeEntry
        for (const key of part.keys) {
            delete entry.items[key]
        }
        entry.more = Math.max(0, entry.more - Math.max(0, part.more))
    }
    writeEntries(state, entries)
}
