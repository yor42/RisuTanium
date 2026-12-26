import { askRemindPermission, isAndroidPage, remindNativeView } from 'src/ts/android/remindHost'
import { requestNotifications } from 'src/ts/gui/notificationPermission'
import type { JsonObject } from 'src/ts/storage/blockFrame'
import { toPlainJson } from 'src/ts/storage/store2/codec/normalize'
import { randomUuid } from 'src/ts/util/randomUuid'
import { DBState } from '../../../stores.svelte'
import { codePointLength } from '../assistants/memoryModel'
import { canNotify } from './pageCanNotify'
import { remindArmHash, remindIsArmed } from './remindArm'
import {
    REMIND_UPCOMING_CAP, checkLeadTime, countUpcoming, deriveRemindState, hasDuplicate, remindInstant, type RemindCanNotify,
    type RemindDerived, type RemindNativeView,
} from './remindDue'
import { matchedEntry, pruneLedgerPatch, selectCleanup, switchPatch, type RemindLedgerEntry } from './remindLedger'
import { buildRemindItem, isCalendarDate, isWallTime, readRemindFields, type RemindFields } from './remindRule'
import { cachedArmHash, localZone, pageLifeStart, postedKeys, requestRescan } from './remindRuntime'
import {
    readRemindSnapshot, updateRemindState, writeRemindArm, type RemindRefusal, type RemindSnapshot,
} from './remindStore'
import { makeArm } from './scheduleArmHash'
import { SCHEDULE_TEXT_MAX_CODE_POINTS, readSchedules, type ScheduleView } from './scheduleList'
import { createSchedule, deleteSchedule, updateSchedule, type ScheduleRefusal } from './scheduleStore'

/**
 * The reminder commands: everything the person does to a reminder. Each is one typed result; a refusal carries a code the UI
 * maps to its own copy, and nothing here shows text.
 *
 * Arms are written wherever an arm store exists, whether or not this page can notify now. An arm store that cannot be read, or
 * that a restore holds, refuses every action that writes an arm and writes nothing; only a page with no arm store at all
 * creates a reminder unarmed. An action that writes an arm and then the item writes the arm first and the item in one synchronous
 * step after re-checking, so a failure between them leaves a reminder that reads "Needs confirmation", never one that fires
 * without the person's confirmation. Only an Edit through the list writer changes `updatedAt`; arm writes and Turn on again
 * never touch the item.
 */

export interface RemindDeps {
    now: () => number
    /** The IANA zone of this page's clock. */
    zone: () => string
    newId: () => string
    /** Asks for notification permission; a decline or a throw still creates the reminder. */
    askPermission: () => Promise<unknown>
    canNotify: () => RemindCanNotify
    /** What the states rest on in the Android app; undefined elsewhere. */
    nativeView: () => RemindNativeView | undefined
}

/** In the Android app the host asks and the creation does not wait for the answer. */
async function askForNotifications(): Promise<unknown> {
    if (isAndroidPage()) {
        askRemindPermission()
        return undefined
    }
    return await requestNotifications()
}

export function defaultRemindDeps(): RemindDeps {
    return {
        now: () => Date.now(),
        zone: localZone,
        newId: () => randomUuid(),
        askPermission: askForNotifications,
        canNotify,
        nativeView: remindNativeView,
    }
}

function depsOf(partial: Partial<RemindDeps> | undefined): RemindDeps {
    return { ...defaultRemindDeps(), ...partial }
}

export type RemindFailureReason =
    | 'empty-text' | 'text-too-long' | 'invalid-time' | 'past' | 'too-soon' | 'cap-reached'
    | 'arm-store-unreadable' | 'arm-failed' | 'sealed' | 'no-arm-store'
    | 'list-refused' | 'absent' | 'not-editable' | 'not-future' | 'not-missed' | 'edit-failed' | 'count-changed' | 'store-refused'
export type RemindFailure = { ok: false, reason: RemindFailureReason, listReason?: ScheduleRefusal, storeReason?: RemindRefusal }

export type RemindInput = { text: string, date: string, h: number, m: number }
export type CreateRemindInput = RemindInput & { conversationId: string }
export type RemindSaved = { ok: true, armed: boolean, duplicate: boolean }
export type CreateRemindResult = (RemindSaved & { id: string }) | RemindFailure
export type EditRemindResult = RemindSaved | RemindFailure
export type RemindDone = { ok: true } | RemindFailure

function fail(reason: RemindFailureReason, extra: { listReason?: ScheduleRefusal, storeReason?: RemindRefusal } = {}): RemindFailure {
    return { ok: false, reason, ...extra }
}

export function liveViews(): ScheduleView[] | null {
    const state = readSchedules(DBState.db.utilitySchedules)
    if (state.kind === 'container') {
        return null
    }
    return state.kind === 'list' ? state.items : []
}

/** The live view the given one stands for (same stored object), or null when the list changed since. */
function liveViewOf(view: ScheduleView): ScheduleView | null {
    const state = readSchedules(DBState.db.utilitySchedules)
    if (state.kind !== 'list') {
        return null
    }
    const at = state.raw.indexOf(view.raw)
    return at < 0 ? null : state.items[at]
}

function viewsWithout(views: readonly ScheduleView[], id: string): ScheduleView[] {
    return views.filter((view) => view.status === 'unreadable' || view.envelope.id !== id)
}

/** The first failure of the fields a reminder is created or edited with, or null. */
function checkFields(text: string, date: string, h: number, m: number, zone: string, now: number): RemindFailure | null {
    if (text === '') {
        return fail('empty-text')
    }
    if (codePointLength(text) > SCHEDULE_TEXT_MAX_CODE_POINTS) {
        return fail('text-too-long')
    }
    if (!isCalendarDate(date) || !isWallTime(h, m)) {
        return fail('invalid-time')
    }
    const lead = checkLeadTime(remindInstant({ date, h, m }, zone), now)
    return lead === 'ok' ? null : fail(lead === 'invalid' ? 'invalid-time' : lead)
}

/** A no-store answer is not a failure: the page has nowhere to keep an arm, so the reminder stays unarmed. */
function hasNoArmStore(reason: RemindRefusal): boolean {
    return reason === 'unsupported' || reason === 'unknown-baseline'
}

function armFailure(reason: RemindRefusal): RemindFailure {
    if (reason === 'sealed') {
        return fail('sealed')
    }
    return reason === 'unreadable' ? fail('arm-store-unreadable') : fail('arm-failed', { storeReason: reason })
}

function snapshotRefusal(snapshot: RemindSnapshot): RemindFailure | null {
    if (snapshot.mode === 'unreadable') {
        return fail('arm-store-unreadable')
    }
    return snapshot.mode === 'sealed' ? fail('sealed') : null
}

function plainObject(value: unknown): JsonObject {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
        throw new Error('A reminder member is not an object')
    }
    return value as JsonObject
}

/** The assignments of an Edit, on a deep plain copy of the stored entry; every other member stays as stored. */
function applyEdit(copy: JsonObject, text: string, date: string, h: number, m: number, zone: string): void {
    const trigger = plainObject(copy.trigger)
    const time = plainObject(trigger.time)
    const repeat = plainObject(trigger.repeat)
    copy.text = text
    time.h = h
    time.m = m
    repeat.date = date
    copy.zone = zone
}

/**
 * Steps a caller adds to the synchronous section of a creation. `recheck` runs first in that section and a failure it
 * answers is returned with nothing written; `afterWrite` runs right after the item was written, with nothing awaited in between.
 */
export interface CreateRemindHooks {
    recheck?: () => RemindFailure | null
    afterWrite?: () => void
}

/**
 * Creates a reminder for a conversation: validates, asks permission once (a decline still creates), writes the arm first and then
 * the item in one synchronous step after re-checking. A duplicate of an existing reminder is a flag, not a refusal.
 */
export async function createRemind(input: CreateRemindInput, partial?: Partial<RemindDeps>, hooks?: CreateRemindHooks): Promise<CreateRemindResult> {
    const deps = depsOf(partial)
    const text = input.text.trim()
    const now = deps.now()
    const zone = deps.zone()
    const invalid = checkFields(text, input.date, input.h, input.m, zone, now)
    if (invalid !== null) {
        return invalid
    }
    const views = liveViews()
    if (views === null) {
        return fail('list-refused', { listReason: 'container' })
    }
    if (countUpcoming(views, now, zone) >= REMIND_UPCOMING_CAP) {
        return fail('cap-reached')
    }
    const duplicate = hasDuplicate(views, { text, date: input.date, h: input.h, m: input.m })
    const snapshot = await readRemindSnapshot()
    const refused = snapshotRefusal(snapshot)
    if (refused !== null) {
        return refused
    }
    try {
        await deps.askPermission()
    } catch {
        // A permission prompt that fails is a decline: the reminder is still created.
    }
    const id = deps.newId()
    const raw = buildRemindItem({ id, conversationId: input.conversationId, date: input.date, h: input.h, m: input.m, zone, text, now })
    let armed = false
    if (snapshot.mode === 'ok') {
        const hash = await remindArmHash(raw)
        if (hash === null) {
            return fail('arm-failed')
        }
        const written = await writeRemindArm(id, makeArm(hash, deps.now()))
        if (written.ok === true) {
            armed = true
        } else if (!hasNoArmStore(written.reason)) {
            return armFailure(written.reason)
        }
    }
    // One synchronous step from here: nothing is awaited between the re-check and the write.
    const blocked = hooks?.recheck?.() ?? null
    if (blocked !== null) {
        return blocked
    }
    const after = liveViews()
    const checked = checkFields(text, input.date, input.h, input.m, deps.zone(), deps.now())
    if (checked !== null) {
        return checked
    }
    if (after === null) {
        return fail('list-refused', { listReason: 'container' })
    }
    if (countUpcoming(after, deps.now(), deps.zone()) >= REMIND_UPCOMING_CAP) {
        return fail('cap-reached')
    }
    const written = createSchedule(raw)
    if (written.ok === false) {
        return fail('list-refused', { listReason: written.reason })
    }
    hooks?.afterWrite?.()
    requestRescan()
    return { ok: true, id, armed, duplicate }
}

/**
 * Edits a reminder (text, date, time; the zone becomes this page's). An armed reminder gets its new arm first and the item in
 * one synchronous step after re-checking that it still exists; a disarmed one writes no arm and stays disarmed. The list
 * writer is the only thing that raises `updatedAt`.
 */
export async function editRemind(view: ScheduleView, input: RemindInput, partial?: Partial<RemindDeps>): Promise<EditRemindResult> {
    const deps = depsOf(partial)
    const text = input.text.trim()
    const zone = deps.zone()
    const invalid = checkFields(text, input.date, input.h, input.m, zone, deps.now())
    if (invalid !== null) {
        return invalid
    }
    const live = liveViewOf(view)
    const fields = live !== null && live.status === 'readable' ? readRemindFields(live.raw) : null
    if (live === null || fields === null) {
        return fail(live === null ? 'absent' : 'not-editable')
    }
    const views = liveViews() ?? []
    if (countUpcoming(viewsWithout(views, fields.id), deps.now(), zone) >= REMIND_UPCOMING_CAP) {
        return fail('cap-reached')
    }
    const duplicate = hasDuplicate(views, { text, date: input.date, h: input.h, m: input.m }, fields.id)
    const snapshot = await readRemindSnapshot()
    if (snapshot.mode === 'sealed') {
        return fail('sealed')
    }
    const armedBefore = snapshot.mode === 'ok' && remindIsArmed(snapshot.arms.get(fields.id), await cachedArmHash(live.raw))
    if (armedBefore) {
        let hash: string | null
        try {
            const draft = plainObject(toPlainJson(live.raw))
            applyEdit(draft, text, input.date, input.h, input.m, zone)
            hash = await remindArmHash(draft)
        } catch {
            return fail('edit-failed')
        }
        if (hash === null) {
            return fail('arm-failed')
        }
        const written = await writeRemindArm(fields.id, makeArm(hash, deps.now()))
        if (written.ok === false) {
            return hasNoArmStore(written.reason) ? fail('no-arm-store') : armFailure(written.reason)
        }
    }
    // One synchronous step from here: the item is found again, then written.
    if (liveViewOf(view) === null) {
        return fail('absent')
    }
    try {
        const written = updateSchedule(view, (copy) => { applyEdit(copy, text, input.date, input.h, input.m, zone) }, deps.now())
        if (written.ok === false) {
            return fail('list-refused', { listReason: written.reason })
        }
    } catch (error) {
        console.error('Reminders: An Edit failed:', error)
        return fail('edit-failed')
    }
    requestRescan()
    return { ok: true, armed: armedBefore, duplicate }
}

/** Arms a reminder again after a restore or a torn Edit. Future reminders only; the item itself is never written. */
export async function turnOnAgain(view: ScheduleView, partial?: Partial<RemindDeps>): Promise<RemindDone> {
    const deps = depsOf(partial)
    const live = liveViewOf(view)
    const fields = live !== null && live.status === 'readable' ? readRemindFields(live.raw) : null
    if (live === null || fields === null) {
        return fail(live === null ? 'absent' : 'not-editable')
    }
    const zone = deps.zone()
    const instant = remindInstant(fields, zone)
    if (instant === null || instant <= deps.now()) {
        return fail('not-future')
    }
    if (countUpcoming(viewsWithout(liveViews() ?? [], fields.id), deps.now(), zone) >= REMIND_UPCOMING_CAP) {
        return fail('cap-reached')
    }
    const snapshot = await readRemindSnapshot()
    if (snapshot.mode === 'none') {
        return fail('no-arm-store')
    }
    const refused = snapshotRefusal(snapshot)
    if (refused !== null) {
        return refused
    }
    const hash = await cachedArmHash(live.raw)
    if (hash === null) {
        return fail('arm-failed')
    }
    const written = await writeRemindArm(fields.id, makeArm(hash, deps.now()))
    if (written.ok === false) {
        return hasNoArmStore(written.reason) ? fail('no-arm-store') : armFailure(written.reason)
    }
    requestRescan()
    return { ok: true }
}

export interface RemindListEntry {
    view: ScheduleView
    /** The readable fields, or null for an unreadable or inert entry. */
    fields: RemindFields | null
    derived: RemindDerived
}

export interface RemindListing {
    entries: RemindListEntry[]
    snapshot: RemindSnapshot
    switchOn: boolean
    /** The ledger or the switch member is unreadable: nothing is posted and the banner shows. */
    ledgerUnreadable: boolean
}

/** Every reminder entry of the list with its derived state, through the matched ledger entry only. */
export async function listRemind(partial?: Partial<RemindDeps>): Promise<RemindListing> {
    const deps = depsOf(partial)
    const views = liveViews() ?? []
    const snapshot = await readRemindSnapshot()
    const now = deps.now()
    const zone = deps.zone()
    const canNotifyNow = deps.canNotify()
    const native = deps.nativeView()
    const switchOn = snapshot.mode === 'ok' ? snapshot.notify ?? true : true
    const entries: RemindListEntry[] = []
    for (const view of views) {
        if (view.status !== 'unreadable' && view.envelope.action !== 'remind') {
            continue
        }
        const fields = view.status === 'readable' ? readRemindFields(view.raw) : null
        let armed = false
        let matched: RemindLedgerEntry | null = null
        if (fields !== null && snapshot.mode === 'ok') {
            armed = remindIsArmed(snapshot.arms.get(fields.id), await cachedArmHash(view.raw))
            matched = snapshot.ledger === null ? null : matchedEntry(fields, snapshot.ledger)
        }
        const derived = deriveRemindState({
            view, now, zone, lifeStart: pageLifeStart(), canNotify: canNotifyNow, switchOn, armed, matched, posted: postedKeys(), native,
        })
        entries.push({ view, fields, derived })
    }
    return {
        entries, snapshot, switchOn,
        ledgerUnreadable: snapshot.mode === 'ok' && (snapshot.ledger === null || snapshot.notify === null),
    }
}

/** Drops what the device keeps for removed items: their arms and their ledger entries. Best effort: an orphan is harmless. */
async function dropDeviceState(ids: readonly string[]): Promise<void> {
    for (const id of ids) {
        try {
            await writeRemindArm(id, null)
        } catch (error) {
            console.error('Reminders: An arm could not be dropped:', error)
        }
    }
    try {
        await updateRemindState((state) => {
            const pruned = pruneLedgerPatch(state, ids)
            return { patch: pruned.patch, result: pruned.outcome }
        })
    } catch (error) {
        console.error('Reminders: The ledger could not be pruned:', error)
    }
}

function idOf(view: ScheduleView): string | null {
    return view.status === 'unreadable' ? null : view.envelope.id
}

/** Deletes a reminder of any status, with its arm and ledger entry. */
export async function deleteRemind(view: ScheduleView): Promise<RemindDone> {
    const written = deleteSchedule(view)
    if (written.ok === false) {
        return fail(written.reason === 'absent' ? 'absent' : 'list-refused', { listReason: written.reason })
    }
    const id = idOf(view)
    if (id !== null) {
        await dropDeviceState([id])
    }
    requestRescan()
    return { ok: true }
}

/** Removes one Missed reminder. An entry in any other state, and an inert or unreadable one, is kept. */
export async function dismissRemind(view: ScheduleView, partial?: Partial<RemindDeps>): Promise<RemindDone> {
    const listing = await listRemind(partial)
    const entry = listing.entries.find((candidate) => candidate.view.raw === view.raw)
    if (entry === undefined || entry.view.status !== 'readable' || entry.derived.kind !== 'missed') {
        return fail('not-missed')
    }
    return await deleteRemind(entry.view)
}

/** The Missed reminders Dismiss all would remove: readable ones only. */
export async function countMissed(partial?: Partial<RemindDeps>): Promise<number> {
    return (await missedEntries(partial)).length
}

async function missedEntries(partial?: Partial<RemindDeps>): Promise<RemindListEntry[]> {
    const listing = await listRemind(partial)
    return listing.entries.filter((entry) => entry.view.status === 'readable' && entry.derived.kind === 'missed')
}

/**
 * Removes every Missed reminder after the person confirmed `expected` of them. A different count now answers `count-changed`
 * and removes nothing, so the person confirms the number that is really there.
 */
export async function dismissAllMissed(expected: number, partial?: Partial<RemindDeps>): Promise<{ ok: true, deleted: number } | RemindFailure> {
    const missed = await missedEntries(partial)
    if (missed.length !== expected) {
        return fail('count-changed')
    }
    const gone: string[] = []
    for (const entry of missed) {
        if (deleteSchedule(entry.view).ok) {
            const id = idOf(entry.view)
            if (id !== null) {
                gone.push(id)
            }
        }
    }
    await dropDeviceState(gone)
    requestRescan()
    return { ok: true, deleted: gone.length }
}

/** On start: removes readable reminders whose matched ledger entry is `notified` and older than 30 days. */
export async function cleanupNotified(partial?: Partial<RemindDeps>): Promise<number> {
    const deps = depsOf(partial)
    const snapshot = await readRemindSnapshot()
    if (snapshot.mode !== 'ok' || snapshot.ledger === null) {
        return 0
    }
    const byId = new Map<string, ScheduleView>()
    const items: RemindFields[] = []
    for (const view of liveViews() ?? []) {
        const fields = view.status === 'readable' && view.envelope.action === 'remind' ? readRemindFields(view.raw) : null
        if (fields !== null) {
            byId.set(fields.id, view)
            items.push(fields)
        }
    }
    const gone: string[] = []
    for (const id of selectCleanup(items, snapshot.ledger, deps.now())) {
        const view = byId.get(id)
        if (view !== undefined && deleteSchedule(view).ok) {
            gone.push(id)
        }
    }
    if (gone.length > 0) {
        await dropDeviceState(gone)
        requestRescan()
    }
    return gone.length
}

/** This device's reminder switch; it defaults to on. Off only stops posting: nothing is disarmed. */
export async function setSwitch(on: boolean): Promise<RemindDone> {
    const answer = await updateRemindState((state) => {
        const patch = switchPatch(state, on)
        return { patch: patch.patch, result: patch.outcome }
    })
    if (answer.ok === false) {
        return fail('store-refused', { storeReason: answer.reason })
    }
    if (answer.result === 'unreadable') {
        return fail('store-refused', { storeReason: 'unreadable' })
    }
    requestRescan()
    return { ok: true }
}
