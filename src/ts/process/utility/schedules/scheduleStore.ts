import type { JsonObject } from 'src/ts/storage/blockFrame'
import { toPlainJson } from 'src/ts/storage/store2/codec/normalize'
import { canonicalJson } from 'src/ts/storage/store2/format/canonicalJson'
import { DBState } from '../../../stores.svelte'
import { codePointLength } from '../assistants/memoryModel'
import { SCHEDULE_ACTIONS, type ScheduleActionRule } from './scheduleActions'
import {
    SCHEDULE_LIST_MAX_BYTES, SCHEDULE_TEXT_MAX_CODE_POINTS, isPlainObject, readSchedule, readSchedules, type ScheduleView,
} from './scheduleList'
import { forbiddenMemberPaths, introducedForbidden } from './scheduleRecordGuard'

/**
 * The writer of the schedule list: every change to `DBState.db.utilitySchedules` goes through here.
 *
 * Each write reads the live list, builds a new array and assigns it whole, with no `await` between reading and assigning, so
 * the page's change tracking sees one replacement. An entry is found by the identity of the raw object a view carries; a list
 * that changed since the view was read answers `absent`. An edit works on a deep plain copy of the stored entry, so a member
 * this build does not know survives at any depth, and every entry it does not touch is copied through as stored. An unreadable
 * or inert entry is never edited or paused, and a container that is not an array refuses every write, Delete included, and
 * keeps its value.
 *
 * A write that adds or grows data refuses a grant, handle, alias or approval member (MC-13207; one a later build stored stays,
 * is never stripped and does not refuse an edit that leaves it at its path) and checks the byte bound and the text limit; Pause and Delete never check a bound, so a list
 * that is already over it (a later build's data, a restore) can always shrink. A refused write changes nothing and a write
 * never throws.
 */

export type ScheduleRefusal =
    | 'container' | 'absent' | 'unreadable' | 'inert' | 'duplicate-id' | 'text-limit' | 'list-limit' | 'unserializable' | 'forbidden-member'
export type ScheduleWrite = { ok: true } | { ok: false, reason: ScheduleRefusal }

type Actions = Readonly<Record<string, ScheduleActionRule>>

function assign(next: unknown[]): void {
    DBState.db.utilitySchedules = next
}

function refuse(reason: ScheduleRefusal): ScheduleWrite {
    return { ok: false, reason }
}

function replaceAt(list: readonly unknown[], at: number, next: unknown): unknown[] {
    return [...list.slice(0, at), next, ...list.slice(at + 1)]
}

/** Whether the list as canonical JSON passes the byte bound; `null` when it cannot be serialized. */
function overBound(list: readonly unknown[]): boolean | null {
    try {
        const plain = toPlainJson(list)
        return new TextEncoder().encode(canonicalJson(plain)).length > SCHEDULE_LIST_MAX_BYTES
    } catch {
        return null
    }
}

function checkBound(list: readonly unknown[]): ScheduleWrite {
    const over = overBound(list)
    if (over === null) {
        return refuse('unserializable')
    }
    return over ? refuse('list-limit') : { ok: true }
}

function textTooLong(raw: JsonObject): boolean {
    return typeof raw.text === 'string' && codePointLength(raw.text) > SCHEDULE_TEXT_MAX_CODE_POINTS
}

type Found = { list: readonly unknown[], at: number, live: ScheduleView }

/** The live entry the view stands for, or the refusal that applies to the list as it is now. */
function locate(view: ScheduleView, actions: Actions): Found | ScheduleRefusal {
    const state = readSchedules(DBState.db.utilitySchedules, actions)
    if (state.kind === 'container') {
        return 'container'
    }
    if (state.kind === 'absent') {
        return 'absent'
    }
    const at = state.raw.indexOf(view.raw)
    return at < 0 ? 'absent' : { list: state.raw, at, live: state.items[at] }
}

function editable(view: ScheduleView, actions: Actions): Found | ScheduleRefusal {
    const found = locate(view, actions)
    if (typeof found === 'string') {
        return found
    }
    return found.live.status === 'readable' ? found : found.live.status
}

/** Adds an item. It must read `readable`, its id must be used by no entry (readable or not) and the bound must hold. */
export function createSchedule(raw: JsonObject, actions: Actions = SCHEDULE_ACTIONS): ScheduleWrite {
    const state = readSchedules(DBState.db.utilitySchedules, actions)
    if (state.kind === 'container') {
        return refuse('container')
    }
    const view = readSchedule(raw, 0, actions)
    if (view.status !== 'readable') {
        return refuse(view.status)
    }
    const existing = state.kind === 'list' ? state.raw : []
    if (existing.some((entry) => isPlainObject(entry) && entry.id === view.envelope.id)) {
        return refuse('duplicate-id')
    }
    if (textTooLong(raw)) {
        return refuse('text-limit')
    }
    let plain: JsonObject
    try {
        const copy = toPlainJson(raw)
        if (!isPlainObject(copy)) {
            return refuse('unserializable')
        }
        plain = copy
    } catch {
        return refuse('unserializable')
    }
    if (forbiddenMemberPaths(plain).length > 0) {
        return refuse('forbidden-member')
    }
    const next = [...existing, plain]
    const bound = checkBound(next)
    if (!bound.ok) {
        return bound
    }
    assign(next)
    return { ok: true }
}

/**
 * Edits an item: `change` edits a deep plain copy of the stored entry and the writer sets `updatedAt` to the later of `now`
 * and one more than the stored value. The result must still read `readable` under the same id and keep the bounds.
 */
export function updateSchedule(
    view: ScheduleView, change: (copy: JsonObject) => void, now: number = Date.now(), actions: Actions = SCHEDULE_ACTIONS,
): ScheduleWrite {
    const found = editable(view, actions)
    if (typeof found === 'string') {
        return refuse(found)
    }
    const live = found.live
    if (live.status !== 'readable') {
        return refuse(live.status)
    }
    let copy: JsonObject
    try {
        const plain = toPlainJson(live.raw)
        if (!isPlainObject(plain)) {
            return refuse('unserializable')
        }
        copy = plain
    } catch {
        return refuse('unserializable')
    }
    change(copy)
    copy.updatedAt = Math.max(now, live.envelope.updatedAt + 1)
    const after = readSchedule(copy, found.at, actions)
    if (after.status !== 'readable' || after.envelope.id !== live.envelope.id) {
        return refuse(after.status === 'inert' ? 'inert' : 'unreadable')
    }
    if (textTooLong(copy)) {
        return refuse('text-limit')
    }
    if (introducedForbidden(live.raw, copy).length > 0) {
        return refuse('forbidden-member')
    }
    const next = replaceAt(found.list, found.at, copy)
    const bound = checkBound(next)
    if (!bound.ok) {
        return bound
    }
    assign(next)
    return { ok: true }
}

/**
 * Pauses or resumes an item; no bound is checked. Only pausing a `run` item raises `updatedAt` (as `updateSchedule` does), so a
 * call of an earlier run that still waits for an answer can tell that the schedule was paused, also after it is resumed. Any
 * other change here is no edit and `updatedAt` stays as stored: a reminder's ledger keys on it.
 */
export function setSchedulePaused(view: ScheduleView, paused: boolean, actions: Actions = SCHEDULE_ACTIONS, now: number = Date.now()): ScheduleWrite {
    const found = editable(view, actions)
    if (typeof found === 'string') {
        return refuse(found)
    }
    const live = found.live
    if (live.status !== 'readable') {
        return refuse(live.status)
    }
    const raised = paused && live.envelope.action === 'run' ? { updatedAt: Math.max(now, live.envelope.updatedAt + 1) } : {}
    assign(replaceAt(found.list, found.at, { ...live.raw, paused, ...raised }))
    return { ok: true }
}

/** Removes an item of any status, whatever the size of the list. Only a container or a list that moved refuses it. */
export function deleteSchedule(view: ScheduleView, actions: Actions = SCHEDULE_ACTIONS): ScheduleWrite {
    const found = locate(view, actions)
    if (typeof found === 'string') {
        return refuse(found)
    }
    assign(found.list.filter((_, index) => index !== found.at))
    return { ok: true }
}
