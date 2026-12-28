import { pushOnHere } from 'src/ts/push/pushMark'
import type { JsonObject } from 'src/ts/storage/blockFrame'
import { currentBaselineStamp, type BaselineStamp } from 'src/ts/storage/store2/baselineStamp'
import { isSaveLoopTreeReplaced } from 'src/ts/storage/store2/saveLoop'
import { DBState } from '../../../stores.svelte'
import { remindIsArmed } from './remindArm'
import { cutText, remindInstant } from './remindDue'
import { readRemindFields } from './remindRule'
import { cachedArmHash, localZone } from './remindRuntime'
import {
    REMIND_SERVER_ID_LIMIT, forgetRememberedGone, lastServerView, onNodePage, readRememberedGone, readServerReminders, serverPart,
    writeServerReminders, type ReadableView, type RememberedGone, type RemindPut,
} from './remindServer'
import { readRemindSnapshot } from './remindStore'
import { readSchedules } from './scheduleList'
import { scheduleStateSealed } from './scheduleState'

/**
 * What a Node page sends the server on its own: the deletes it was not told yet, the reminders this browser or the server holds
 * as confirmed, and the removal of entries of replaced data. Nothing else is ever put, so an imported item, a proposal and a
 * stale list confirm nothing; only a press does. The pass never removes an entry of the current baseline: a browser without a
 * confirmation says nothing about one made elsewhere.
 */
const BATCH = 50
const TELL_AGAIN_MS = 60_000

type OkView = Extract<ReadableView, { kind: 'ok' }>

/**
 * A reminder as the server takes it, due by this page's clock in `zone`; null for an entry that is not a readable reminder or
 * that the server would refuse, so that one odd entry never keeps the others from it.
 */
export function remindPutOf(raw: JsonObject, hash: string | null, zone: string): RemindPut | null {
    const fields = readRemindFields(raw)
    if (fields === null || hash === null) {
        return null
    }
    const due = remindInstant(fields, zone)
    const fits = (value: string): boolean => Array.from(value).length <= REMIND_SERVER_ID_LIMIT
    if (due === null || !fits(fields.id) || !fits(fields.conversationId)) {
        return null
    }
    return { id: fields.id, rev: fields.updatedAt, hash, due, slot: fields.slot, text: cutText(fields.text), conversationId: fields.conversationId }
}

/** A reminder of the list as the pass sees it. `confirmedHere`: this browser holds the confirmation of this version. */
export type RemindPassItem = { put: RemindPut, confirmedHere: boolean }

export interface RemindPassInput {
    now: number
    /** Only a page start is sure that its baseline is the current one. */
    pageStart: boolean
    pushHere: boolean
    stamp: BaselineStamp
    view: OkView
    /** Null when the list cannot be read, or for a run that only tells deletes. */
    items: readonly RemindPassItem[] | null
    remembered: readonly RememberedGone[]
}

export interface RemindPassPlan {
    gone: string[]
    /** Kept deletes that are dropped without being sent. */
    forget: RememberedGone[]
    drop: { id: string, rev: number | null }[]
    put: RemindPut[]
}

export function planRemindPass(input: RemindPassInput): RemindPassPlan {
    const plan: RemindPassPlan = { gone: [], forget: [], drop: [], put: [] }
    const { now, stamp, view, items } = input
    if (!stamp.known) {
        return plan
    }
    // A delete of another baseline is moot: the restore emptied the list, and the id may be back in it.
    const kept = new Set<string>()
    for (const entry of input.remembered) {
        if (entry.base !== stamp.stamp || serverPart(view, entry.id) === 'no') {
            plan.forget.push(entry)
        } else {
            kept.add(entry.id)
            plan.gone.push(entry.id)
        }
    }
    if (items === null) {
        return plan
    }
    if (input.pageStart) {
        plan.drop = view.items.filter((entry) => entry.base !== stamp.stamp && !kept.has(entry.id))
            .map((entry) => ({ id: entry.id, rev: entry.rev ?? null }))
    }
    for (const { put, confirmedHere } of items) {
        if (kept.has(put.id)) {
            continue
        }
        const entry = view.items.find((each) => each.id === put.id && each.base === stamp.stamp)
        const moved = entry !== undefined && entry.state === 'waiting' && entry.rev === put.rev && entry.hash === put.hash && entry.due !== put.due
        const unknown = entry === undefined || (entry.state !== 'gone' && entry.rev !== undefined && entry.rev < put.rev)
        if (moved || (unknown && put.due > now && confirmedHere && input.pushHere && view.devices.length > 0)) {
            plan.put.push(put)
        }
    }
    return plan
}

/** The plan in writes of a size the server takes. A kept delete goes once the write that told it succeeded. */
async function send(plan: RemindPassPlan, remembered: readonly RememberedGone[]): Promise<void> {
    forgetRememberedGone(plan.forget)
    for (let at = 0; at < Math.max(plan.gone.length, plan.drop.length, plan.put.length); at += BATCH) {
        const gone = plan.gone.slice(at, at + BATCH)
        const written = await writeServerReminders({ gone, drop: plan.drop.slice(at, at + BATCH), put: plan.put.slice(at, at + BATCH) })
        if (written.ok === false) {
            return
        }
        forgetRememberedGone(remembered.filter((entry) => gone.includes(entry.id)))
    }
}

function skipped(): boolean {
    return !onNodePage() || scheduleStateSealed() || isSaveLoopTreeReplaced()
}

/** The stored entries of the readable reminders, or null for a list that cannot be read. */
function remindEntries(): JsonObject[] | null {
    const state = readSchedules(DBState.db.utilitySchedules)
    if (state.kind === 'container') {
        return null
    }
    const items = state.kind === 'list' ? state.items : []
    return items.flatMap((view) => view.status === 'readable' && view.envelope.action === 'remind' ? [view.raw] : [])
}

/** The list as the pass sees it. The list is read again after the waits, so that an entry changed meanwhile is left out. */
async function passItems(): Promise<() => RemindPassItem[] | null> {
    const hashes = new Map<object, string | null>()
    for (const raw of remindEntries() ?? []) {
        hashes.set(raw, await cachedArmHash(raw))
    }
    const snapshot = await readRemindSnapshot()
    const zone = localZone()
    return () => remindEntries()?.flatMap((raw): RemindPassItem[] => {
        const hash = hashes.get(raw) ?? null
        const put = remindPutOf(raw, hash, zone)
        return put === null ? [] : [{ put, confirmedHere: snapshot.mode === 'ok' && remindIsArmed(snapshot.arms.get(put.id), hash) }]
    }) ?? null
}

let tellTimer: ReturnType<typeof setTimeout> | null = null
let queue: Promise<void> = Promise.resolve()

/** One run at a time, and another one in a minute while a delete is still to be told. */
function queued(run: () => Promise<void>): Promise<void> {
    queue = queue.then(run).catch((error) => {
        console.error('Reminders: The server could not be brought up to date:', error)
    }).then(() => {
        if (tellTimer === null && onNodePage() && readRememberedGone().length > 0) {
            tellTimer = setTimeout(() => {
                tellTimer = null
                void tellLater()
            }, TELL_AGAIN_MS)
        }
    })
    return queue
}

/** Tells the server the deletes it was not told yet, now and every minute while one is left. Never rejects. */
export function tellLater(): Promise<void> {
    return queued(async () => {
        if (skipped() || readRememberedGone().length === 0) {
            return
        }
        const view = await readServerReminders({ fresh: true })
        if (view.kind !== 'ok' || skipped()) {
            return
        }
        const remembered = readRememberedGone()
        await send(planRemindPass({
            now: Date.now(), pageStart: false, pushHere: pushOnHere(), stamp: currentBaselineStamp(), view, items: null, remembered,
        }), remembered)
    })
}

/**
 * The pass: at page start, after push was turned on or the reminder switch changed here, and when the page is shown again.
 * `pageStart` also removes the entries of replaced data. Never rejects.
 */
export function runRemindPass(options: { pageStart?: boolean } = {}): Promise<void> {
    return queued(async () => {
        if (skipped()) {
            return
        }
        const view = await readServerReminders({ fresh: true })
        if (view.kind !== 'ok') {
            return
        }
        const items = await passItems()
        if (skipped()) {
            return
        }
        // Nothing is awaited from here to the write, so the list, the kept deletes and the baseline are of one moment.
        const remembered = readRememberedGone()
        await send(planRemindPass({
            now: Date.now(), pageStart: options.pageStart === true, pushHere: pushOnHere(), stamp: currentBaselineStamp(), view,
            items: items(), remembered,
        }), remembered)
    })
}

/** Whether a reminder confirmed now would really reach a device: the last readable answer names one with reminders on. */
export function serverReaches(): boolean {
    const view = lastServerView()
    return view?.kind === 'ok' && view.devices.some((device) => device.reminders)
}

export function resetRemindSyncForTests(): void {
    if (tellTimer !== null) {
        clearTimeout(tellTimer)
    }
    tellTimer = null
    queue = Promise.resolve()
}
