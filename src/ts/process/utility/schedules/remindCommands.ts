import { askRemindPermission, isAndroidPage, remindNativeView } from 'src/ts/android/remindHost'
import { requestNotifications } from 'src/ts/gui/notificationPermission'
import { pushOnHere } from 'src/ts/push/pushMark'
import type { JsonObject } from 'src/ts/storage/blockFrame'
import { toPlainJson } from 'src/ts/storage/store2/codec/normalize'
import { randomUuid } from 'src/ts/util/randomUuid'
import { DBState } from '../../../stores.svelte'
import { codePointLength } from '../assistants/memoryModel'
import { canNotify } from './pageCanNotify'
import { remindArmHash, remindIsArmed } from './remindArm'
import {
    REMIND_UPCOMING_CAP, checkLeadTime, countUpcoming, deriveRemindState, hasDuplicate, remindInstant, type RemindCanNotify,
    type RemindDerived, type RemindNativeView, type RemindServerFacts,
} from './remindDue'
import {
    REMIND_CLEANUP_DAYS, matchedEntry, pruneLedgerPatch, selectCleanup, switchPatch, type RemindLedgerEntry,
} from './remindLedger'
import { buildRemindItem, isCalendarDate, isWallTime, readRemindFields, type RemindFields } from './remindRule'
import { cachedArmHash, localZone, pageLifeStart, postedKeys, requestRescan } from './remindRuntime'
import {
    onNodePage, putServerReminder, readServerReminders, rememberRemindGone, sendServerGone, serverEntry, serverPart, serverStanding,
    type RemindPut, type ServerPutResult, type ServerView,
} from './remindServer'
import { remindPutOf, runRemindPass, tellLater } from './remindServerSync'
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
 *
 * On a Node page whose server sends reminders, a press also goes to the server, which is asked anew for it. An Edit and Turn on
 * again put there first and write nothing when it does not take the put; after it did, they go on even where the browser store
 * refuses. A creation writes here first and reports that the server did not take it. A delete tells the server first, and where
 * it cannot, asks to be called again with `anyway`, which keeps the id to be told later.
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
    | 'server-failed' | 'server-changed' | 'server-deleted' | 'server-replaced' | 'server-not-told' | 'switch-not-told'
export type RemindFailure = { ok: false, reason: RemindFailureReason, listReason?: ScheduleRefusal, storeReason?: RemindRefusal }

export type RemindInput = { text: string, date: string, h: number, m: number }
export type CreateRemindInput = RemindInput & { conversationId: string }
/** `notSent`: the reminder is saved, but the server that sends reminders did not confirm it has it. */
export type RemindSaved = { ok: true, armed: boolean, duplicate: boolean, notSent?: boolean }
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

/** `anyway` deletes without telling the server first, after the person was told it may still send the reminder. */
export interface RemindDeleteOptions {
    anyway?: boolean
}

function serverFailure(reason: Extract<ServerPutResult, { ok: false }>['reason']): RemindFailure {
    switch (reason) {
        case 'gone': return fail('server-deleted')
        case 'older': return fail('server-changed')
        case 'replaced': return fail('server-replaced')
        case 'sealed': return fail('sealed')
        default: return fail('server-failed')
    }
}

/** The server's list as a press sees it: asked anew, and `none` on any page that is no Node page. */
async function viewForPress(): Promise<ServerView> {
    return onNodePage() ? await readServerReminders({ fresh: true }) : { kind: 'none' }
}

/** Puts a newly confirmed reminder where the press involves the server. True when it does and the server did not take it. */
async function sendNew(id: string, raw: JsonObject, zone: string): Promise<boolean> {
    const view = await viewForPress()
    if (serverPart(view, id) === 'no') {
        return false
    }
    if (view.kind !== 'ok') {
        return true
    }
    const put = remindPutOf(raw, await cachedArmHash(raw), zone)
    return put === null || !(await putServerReminder(put)).ok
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
    const notSent = onNodePage() && await sendNew(id, raw, zone)
    return { ok: true, id, armed, duplicate, ...(notSent ? { notSent } : {}) }
}

/** The arm of a version the server just took. Best effort: the server holds the confirmation whatever this browser does. */
async function armTaken(snapshot: RemindSnapshot, id: string, hash: string, now: number): Promise<boolean> {
    if (snapshot.mode !== 'ok') {
        return false
    }
    try {
        return (await writeRemindArm(id, makeArm(hash, now))).ok
    } catch (error) {
        console.error('Reminders: An arm could not be written:', error)
        return false
    }
}

/**
 * Edits a reminder (text, date, time; the zone becomes this page's). An armed reminder gets its new arm first and the item in
 * one synchronous step after re-checking that it still exists; a disarmed one writes no arm and stays disarmed. The list
 * writer is the only thing that raises `updatedAt`.
 *
 * Where the press involves the server, its answer to this Save decides: a reminder this browser or the server holds as
 * confirmed is put first, as a version above both, and then written here with that same `updatedAt`. One the server holds as
 * deleted is refused.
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
    const server = await viewForPress()
    const part = serverPart(server, fields.id)
    if (part === 'down') {
        return fail(server.kind === 'replaced' ? 'server-replaced' : 'server-failed')
    }
    const entry = part === 'yes' ? serverEntry(server, fields.id) : null
    if (entry?.state === 'gone') {
        return fail('server-deleted')
    }
    // A failed view that reaches here names no device and no entry: the Edit is this browser's alone.
    const putFirst = part === 'yes' && (armedBefore || entry !== null)
    const rev = putFirst ? Math.max(deps.now(), fields.updatedAt + 1, (entry?.rev ?? 0) + 1) : null
    let put: RemindPut | null = null
    let hash: string | null = null
    if (armedBefore || putFirst) {
        try {
            const draft = plainObject(toPlainJson(live.raw))
            applyEdit(draft, text, input.date, input.h, input.m, zone)
            if (rev !== null) {
                draft.updatedAt = rev
            }
            hash = await remindArmHash(draft)
            put = rev !== null ? remindPutOf(draft, hash, zone) : null
        } catch {
            return fail('edit-failed')
        }
        if (hash === null) {
            return fail('arm-failed')
        }
    }
    let armed = armedBefore
    if (put !== null) {
        if (liveViewOf(view) === null) {
            return fail('absent')
        }
        const taken = await putServerReminder(put)
        if (taken.ok === false) {
            return serverFailure(taken.reason)
        }
        armed = await armTaken(snapshot, fields.id, hash as string, deps.now())
    } else if (armedBefore) {
        const written = await writeRemindArm(fields.id, makeArm(hash as string, deps.now()))
        if (written.ok === false) {
            return hasNoArmStore(written.reason) ? fail('no-arm-store') : armFailure(written.reason)
        }
    }
    // One synchronous step from here: the item is found again, then written.
    if (liveViewOf(view) === null) {
        return fail('absent')
    }
    try {
        const now = put === null ? deps.now() : put.rev
        const written = updateSchedule(view, (copy) => { applyEdit(copy, text, input.date, input.h, input.m, zone) }, now)
        if (written.ok === false) {
            return fail('list-refused', { listReason: written.reason })
        }
    } catch (error) {
        console.error('Reminders: An Edit failed:', error)
        return fail('edit-failed')
    }
    requestRescan()
    return { ok: true, armed, duplicate }
}

/**
 * Arms a reminder again after a restore or a torn Edit, and sends to every device one only this browser holds. Future reminders
 * only; the item itself is never written. Where the press involves the server, its put comes first and decides.
 */
export async function turnOnAgain(view: ScheduleView, partial?: Partial<RemindDeps>): Promise<RemindDone> {
    const deps = depsOf(partial)
    const live = liveViewOf(view)
    const fields = live !== null && live.status === 'readable' ? readRemindFields(live.raw) : null
    if (live === null || live.status !== 'readable' || fields === null) {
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
    const server = await viewForPress()
    if (serverPart(server, fields.id) !== 'no') {
        if (snapshot.mode === 'sealed') {
            return fail('sealed')
        }
        if (server.kind !== 'ok') {
            return fail(server.kind === 'replaced' ? 'server-replaced' : 'server-failed')
        }
        if (serverEntry(server, fields.id)?.state === 'gone') {
            return fail('server-deleted')
        }
        const hash = await cachedArmHash(live.raw)
        if (hash === null) {
            return fail('arm-failed')
        }
        // An entry the server takes none of stays with this browser, as below.
        const put = remindPutOf(live.raw, hash, zone)
        if (put !== null) {
            if (liveViewOf(view) === null) {
                return fail('absent')
            }
            const taken = await putServerReminder(put)
            if (taken.ok === false) {
                return serverFailure(taken.reason)
            }
            await armTaken(snapshot, fields.id, hash, deps.now())
            requestRescan()
            return { ok: true }
        }
    }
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
    /** What the server that sends reminders says, from its last readable answer. */
    server?: RemindListingServer
}

export interface RemindListingServer {
    /** The names of the devices with push and their reminder switch on. */
    devices: string[]
    /** Any device has push on. */
    push: boolean
    /** The server cannot read its reminder file and sends none. */
    unreadable: boolean
}

/** The last readable answer a view stands for, or null. */
function readOf(view: ServerView): Extract<ServerView, { kind: 'ok' | 'unreadable' }> | null {
    if (view.kind === 'failed' || view.kind === 'replaced') {
        return view.last
    }
    return view.kind === 'none' ? null : view
}

function listingServer(view: ServerView): RemindListingServer {
    const read = readOf(view)
    const devices = read?.devices ?? []
    return {
        devices: devices.filter((device) => device.reminders).map((device) => device.name),
        push: devices.length > 0,
        unreadable: read?.kind === 'unreadable',
    }
}

/** What the server says about one version, or nothing where it sends none: no server, or one with an unreadable file. */
function serverFacts(view: ServerView, fields: RemindFields, hash: string | null): RemindServerFacts | undefined {
    if (view.kind === 'none' || view.kind === 'unreadable') {
        return undefined
    }
    const devices = readOf(view)?.devices ?? []
    return {
        standing: serverStanding(view, fields, hash),
        down: serverPart(view, fields.id) === 'down',
        push: devices.length > 0,
        reminding: devices.some((device) => device.reminders),
        missed: serverEntry(view, fields.id)?.reason ?? null,
    }
}

/** Every reminder entry of the list with its derived state, through the matched ledger entry only. */
export async function listRemind(partial?: Partial<RemindDeps>): Promise<RemindListing> {
    const deps = depsOf(partial)
    const server: ServerView = onNodePage() ? await readServerReminders() : { kind: 'none' }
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
        const facts = fields === null || server.kind === 'none' ? undefined : serverFacts(server, fields, await cachedArmHash(view.raw))
        const derived = deriveRemindState({
            view, now, zone, lifeStart: pageLifeStart(), canNotify: canNotifyNow, switchOn, armed, matched, posted: postedKeys(), native,
            server: facts,
        })
        entries.push({ view, fields, derived })
    }
    return {
        entries, snapshot, switchOn,
        ledgerUnreadable: snapshot.mode === 'ok' && (snapshot.ledger === null || snapshot.notify === null),
        server: listingServer(server),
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

/**
 * What a delete of `ids` does about the server, before anything is removed here. Null when the server is involved and did not
 * take it: the caller removes nothing and asks. Otherwise the ids to keep and tell later, which are all of them for a delete
 * made without a readable answer.
 */
async function tellBeforeDelete(ids: readonly string[], anyway: boolean): Promise<readonly string[] | null> {
    if (!onNodePage() || ids.length === 0) {
        return []
    }
    if (anyway) {
        return ids
    }
    const view = await readServerReminders({ fresh: true })
    const parts = ids.map((id) => serverPart(view, id))
    if (parts.includes('down')) {
        return null
    }
    const involved = ids.filter((_id, index) => parts[index] === 'yes')
    if (involved.length > 0 && !(await sendServerGone(involved))) {
        return null
    }
    return view.kind === 'unreadable' || view.kind === 'failed' ? ids : []
}

/** Keeps the removed ids the server still has to be told, and tells them at the next chance. */
function keepForLater(keep: readonly string[], removed: readonly string[]): void {
    const kept = keep.filter((id) => removed.includes(id))
    if (kept.length > 0) {
        rememberRemindGone(kept)
        void tellLater()
    }
}

/** Deletes a reminder of any status, with its arm and ledger entry. */
export async function deleteRemind(view: ScheduleView, options: RemindDeleteOptions = {}): Promise<RemindDone> {
    const id = idOf(view)
    let keep: readonly string[] = []
    if (id !== null && onNodePage()) {
        // An entry that changed meanwhile is refused below, so the server is not told about it.
        if (liveViewOf(view) === null) {
            return fail('absent')
        }
        const told = await tellBeforeDelete([id], options.anyway === true)
        if (told === null) {
            return fail('server-not-told')
        }
        keep = told
    }
    const written = deleteSchedule(view)
    if (written.ok === false) {
        return fail(written.reason === 'absent' ? 'absent' : 'list-refused', { listReason: written.reason })
    }
    if (id !== null) {
        keepForLater(keep, [id])
        await dropDeviceState([id])
    }
    requestRescan()
    return { ok: true }
}

/** Removes one Missed reminder. An entry in any other state, and an inert or unreadable one, is kept. */
export async function dismissRemind(view: ScheduleView, partial?: Partial<RemindDeps>, options?: RemindDeleteOptions): Promise<RemindDone> {
    const listing = await listRemind(partial)
    const entry = listing.entries.find((candidate) => candidate.view.raw === view.raw)
    if (entry === undefined || entry.view.status !== 'readable' || entry.derived.kind !== 'missed') {
        return fail('not-missed')
    }
    return await deleteRemind(entry.view, options)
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
export async function dismissAllMissed(
    expected: number, partial?: Partial<RemindDeps>, options: RemindDeleteOptions = {},
): Promise<{ ok: true, deleted: number } | RemindFailure> {
    const missed = await missedEntries(partial)
    if (missed.length !== expected) {
        return fail('count-changed')
    }
    const ids = missed.flatMap((entry) => idOf(entry.view) ?? [])
    const keep = await tellBeforeDelete(ids, options.anyway === true)
    if (keep === null) {
        return fail('server-not-told')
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
    keepForLater(keep, gone)
    await dropDeviceState(gone)
    requestRescan()
    return { ok: true, deleted: gone.length }
}

/** The server is told about reminders already removed here; what it cannot take now is kept. Never asks. */
async function tellRemoved(ids: readonly string[], view: ServerView): Promise<void> {
    if (view.kind === 'unreadable' || view.kind === 'failed') {
        keepForLater(ids, ids)
        return
    }
    const parts = ids.map((id) => serverPart(view, id))
    const involved = ids.filter((_id, index) => parts[index] !== 'no')
    if (involved.length > 0 && (parts.includes('down') || !(await sendServerGone(involved)))) {
        keepForLater(involved, ids)
    }
}

/**
 * On start: removes readable reminders delivered more than 30 days ago, by this browser's matched `notified` record or by the
 * server's `sent` entry.
 */
export async function cleanupNotified(partial?: Partial<RemindDeps>): Promise<number> {
    const deps = depsOf(partial)
    const snapshot = await readRemindSnapshot()
    const ledger = snapshot.mode === 'ok' ? snapshot.ledger : null
    if (snapshot.mode === 'sealed' || snapshot.mode === 'unreadable' || (ledger === null && !onNodePage())) {
        return 0
    }
    const server: ServerView = onNodePage() ? await readServerReminders() : { kind: 'none' }
    const byId = new Map<string, ScheduleView>()
    const items: RemindFields[] = []
    for (const view of liveViews() ?? []) {
        const fields = view.status === 'readable' && view.envelope.action === 'remind' ? readRemindFields(view.raw) : null
        if (fields !== null) {
            byId.set(fields.id, view)
            items.push(fields)
        }
    }
    const due = new Set(ledger === null ? [] : selectCleanup(items, ledger, deps.now()))
    for (const fields of server.kind === 'none' ? [] : items) {
        const view = byId.get(fields.id)
        const entry = serverEntry(server, fields.id)
        if (view !== undefined && entry !== null && deps.now() - entry.at > REMIND_CLEANUP_DAYS * 24 * 60 * 60 * 1000
            && serverStanding(server, fields, await cachedArmHash(view.raw)) === 'sent') {
            due.add(fields.id)
        }
    }
    const gone: string[] = []
    for (const id of due) {
        const view = byId.get(id)
        if (view !== undefined && deleteSchedule(view).ok) {
            gone.push(id)
        }
    }
    if (gone.length > 0) {
        await tellRemoved(gone, server)
        await dropDeviceState(gone)
        requestRescan()
    }
    return gone.length
}

/**
 * This device's reminder switch; it defaults to on. Off only stops posting and, with push on here, the server's reminders to
 * this device: nothing is disarmed. The switch stays as set when the server cannot be told.
 */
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
    if (onNodePage() && pushOnHere()) {
        const { checkPush } = await import('src/ts/push/pushClient')
        const check = await checkPush()
        void runRemindPass()
        if (check === 'later' || check === 'unreadable') {
            return fail('switch-not-told')
        }
    }
    return { ok: true }
}
