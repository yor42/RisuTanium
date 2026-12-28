import type { JsonObject } from 'src/ts/storage/blockFrame'
import { SCHEDULE_ACTIONS, type ScheduleActionRule, type ScheduleEnvelope } from './scheduleActions'

/**
 * The shared list of schedule definitions, `DBState.db.utilitySchedules`: a plain array of entries that every action reads
 * through here. The reader never throws and never changes a value; what it cannot read it reports and the writer keeps.
 *
 * An entry is `unreadable` when its envelope is broken (not a plain object, another `v`, a missing or mistyped common
 * field), `inert` when the envelope is fine but this build cannot act on it (an action it does not know, a rule that refuses
 * it, a mistyped `paused` or `text`), and `readable` otherwise. Every check of an action's own members, `target.kind`,
 * `trigger.kind` and `repeat.kind` values included, belongs to the action's rule.
 */

export const SCHEDULE_ENVELOPE_V = 1
/** The list as canonical JSON in UTF-8 bytes; a write that would pass it is refused, a list already over it is kept. */
export const SCHEDULE_LIST_MAX_BYTES = 96 * 1024
export const SCHEDULE_TEXT_MAX_CODE_POINTS = 4000

export type ScheduleView =
    | { status: 'unreadable', raw: unknown, index: number }
    | { status: 'inert' | 'readable', raw: JsonObject, index: number, envelope: ScheduleEnvelope }

export type ScheduleListState =
    | { kind: 'absent' }
    | { kind: 'container', raw: unknown }
    | { kind: 'list', raw: readonly unknown[], items: ScheduleView[] }

export function isPlainObject(value: unknown): value is JsonObject {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isFiniteNumber(value: unknown): value is number {
    return typeof value === 'number' && Number.isFinite(value)
}

function kindOf(value: unknown): string | null {
    return isPlainObject(value) && typeof value.kind === 'string' ? value.kind : null
}

/** The envelope of an entry, or null when a common field is broken. A mistyped `paused` or `text` is not a break. */
function readEnvelope(raw: JsonObject): { envelope: ScheduleEnvelope, clean: boolean } | null {
    const targetKind = kindOf(raw.target)
    const triggerKind = kindOf(raw.trigger)
    if (raw.v !== SCHEDULE_ENVELOPE_V || typeof raw.id !== 'string' || raw.id === '' || typeof raw.action !== 'string'
        || targetKind === null || triggerKind === null || !isFiniteNumber(raw.createdAt) || !isFiniteNumber(raw.updatedAt)) {
        return null
    }
    const envelope: ScheduleEnvelope = {
        v: 1, id: raw.id, action: raw.action, targetKind, triggerKind, createdAt: raw.createdAt, updatedAt: raw.updatedAt,
        paused: raw.paused === true,
    }
    let clean = raw.paused === undefined || typeof raw.paused === 'boolean'
    if (typeof raw.text === 'string') {
        envelope.text = raw.text
    } else if (raw.text !== undefined) {
        clean = false
    }
    return { envelope, clean }
}

export function readSchedule(entry: unknown, index: number, actions: Readonly<Record<string, ScheduleActionRule>> = SCHEDULE_ACTIONS): ScheduleView {
    if (!isPlainObject(entry)) {
        return { status: 'unreadable', raw: entry, index }
    }
    const read = readEnvelope(entry)
    if (read === null) {
        return { status: 'unreadable', raw: entry, index }
    }
    const rule = actions[read.envelope.action]
    if (rule === undefined || !read.clean) {
        return { status: 'inert', raw: entry, index, envelope: read.envelope }
    }
    let verdict: 'readable' | 'inert'
    try {
        verdict = rule.read(entry, read.envelope)
    } catch {
        verdict = 'inert'
    }
    return { status: verdict === 'readable' ? 'readable' : 'inert', raw: entry, index, envelope: read.envelope }
}

/** The list as stored: absent, a container that is not an array (kept, refuses every write), or the entries by status. */
export function readSchedules(value: unknown, actions: Readonly<Record<string, ScheduleActionRule>> = SCHEDULE_ACTIONS): ScheduleListState {
    if (value === undefined) {
        return { kind: 'absent' }
    }
    if (!Array.isArray(value)) {
        return { kind: 'container', raw: value }
    }
    const raw: readonly unknown[] = value
    return { kind: 'list', raw, items: raw.map((entry, index) => readSchedule(entry, index, actions)) }
}

/** The ids of the `run` items in a database's list: every entry whose envelope is readable, inert ones included. */
export function runIdsOf(db: { utilitySchedules?: unknown } | undefined): ReadonlySet<string> {
    const list = readSchedules(db?.utilitySchedules)
    const ids = new Set<string>()
    if (list.kind === 'list') {
        for (const view of list.items) {
            if (view.status !== 'unreadable' && view.envelope.action === 'run') {
                ids.add(view.envelope.id)
            }
        }
    }
    return ids
}

/** The ids of the `run` items that target `conversationId`: every entry whose envelope is readable, inert ones included. */
export function runIdsOfConversation(db: { utilitySchedules?: unknown } | undefined, conversationId: string): string[] {
    const list = readSchedules(db?.utilitySchedules)
    const ids: string[] = []
    if (list.kind === 'list') {
        for (const view of list.items) {
            if (view.status !== 'unreadable' && view.envelope.action === 'run' && isPlainObject(view.raw.target) && view.raw.target.conversationId === conversationId) {
                ids.push(view.envelope.id)
            }
        }
    }
    return ids
}

/**
 * What a `.bin` leaves out of the schedules: every entry. `unreadable` counts the entries this version cannot read or act on
 * (unreadable plus inert); a container that is not a list counts as one unreadable. An absent list names nothing.
 */
export function schedulesLeftOut(db: { utilitySchedules?: unknown }, actions: Readonly<Record<string, ScheduleActionRule>> = SCHEDULE_ACTIONS): { count: number, unreadable: number } {
    const state = readSchedules(db.utilitySchedules, actions)
    if (state.kind === 'absent') {
        return { count: 0, unreadable: 0 }
    }
    if (state.kind === 'container') {
        return { count: 1, unreadable: 1 }
    }
    return { count: state.items.length, unreadable: state.items.filter((item) => item.status !== 'readable').length }
}
