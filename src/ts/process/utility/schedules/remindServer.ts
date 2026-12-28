import { currentBaselineStamp } from 'src/ts/storage/store2/baselineStamp'
import { scheduleStateSealed } from './scheduleState'

/**
 * The Node page's view of the reminders the server sends by browser push (`/api/push/reminders`): the read, the writes, the
 * clear of a restore, what an entry means for a reminder of the list, and the deletes the server was not told yet. On any
 * other page every read answers `none` and nothing is sent.
 *
 * The epoch of the first answer is kept for the life of the page. It changes only when a restore emptied the server's list, so
 * another one means this page's list is from before that restore: the view is `replaced` and every write is refused until a
 * reload. The page that runs the restore takes the new epoch from its own clear. An entry counts only under the page's current
 * baseline stamp. While that stamp is unknown it is never compared and never sent: nothing is written, and a view that names a
 * device or an entry counts as failed.
 *
 * The recovery screen loads this module for the restore, so the static graph stays light and the transport is loaded on demand.
 * It reads the Node server's page mark itself, because the platform module needs a window.
 */
const PATH = '/api/push/reminders'
const CLEAR_PATH = `${PATH}/clear`
/** A read answers within this for every caller. A write keeps the transport's own limit: the server may still take it. */
const READ_LIMIT_MS = 5000
const REUSE_MS = 10_000
/** The server refuses a whole write for one longer id. */
export const REMIND_SERVER_ID_LIMIT = 200
const GONE_PREFIX = 'risutanium.remind.gone.v1:'

export type ServerItemState = 'waiting' | 'sent' | 'missed' | 'gone'
/** An entry of the server's list. A `gone` one has no `rev`, `hash` or `due`; `reason` belongs to `missed`. */
export interface ServerItem {
    id: string
    base: string | null
    state: ServerItemState
    at: number
    rev?: number
    hash?: string
    due?: number
    reason?: 'off' | 'too-late'
}
export interface ServerDevice { id: string, name: string, reminders: boolean }
/** The last answer that read. `unreadable`: the server keeps its file and sends nothing. */
export type ReadableView =
    | { kind: 'ok', base: string | null, devices: ServerDevice[], items: ServerItem[] }
    | { kind: 'unreadable', devices: ServerDevice[] }
/** `none`: this is not a Node page, or the server has no such route. `last` is the last readable answer. */
export type ServerView =
    | { kind: 'none' }
    | ReadableView
    | { kind: 'failed', last: ReadableView | null }
    | { kind: 'replaced', last: ReadableView | null }

export type RemindPut = { id: string, rev: number, hash: string, due: number, slot: string, text: string, conversationId: string }
export type ServerChange = { gone?: readonly string[], drop?: readonly { id: string, rev: number | null }[], put?: readonly RemindPut[] }
export type ServerRefusal = { id: string, reason: 'gone' | 'older' }
export type ServerWriteFailure = 'unavailable' | 'sealed' | 'replaced' | 'unreadable' | 'failed'
export type ServerWrite =
    | { ok: true, view: ReadableView, refused: ServerRefusal[] }
    | { ok: false, reason: ServerWriteFailure }
export type ServerPutResult = { ok: true } | { ok: false, reason: ServerWriteFailure | 'gone' | 'older' }
export type ServerClear = { ok: true } | { ok: false, detail: string }

let epoch: string | null = null
let replaced = false
let last: ReadableView | null = null
let cached: { at: number, view: ServerView } | null = null
let inFlight: Promise<ServerView> | null = null
/** Raised by a clear: a request sent before it says nothing about the list it emptied. */
let generation = 0
/** Orders requests, so that a late answer never replaces the view a later request gave. */
let issued = 0
let applied = 0

/** Whether the Node server served this page. */
export function onNodePage(): boolean {
    return (globalThis as typeof globalThis & { __NODE__?: boolean }).__NODE__ === true
}

type Answer = { status: number, code: string | null, body: Record<string, unknown> }

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Null when no answer came. */
async function ask(method: 'GET' | 'POST', path: string, body?: unknown): Promise<Answer | null> {
    try {
        const { nodeRequest } = await import('./nodeRunnerTransport')
        const answer = await nodeRequest(method, path, body)
        const record = isRecord(answer.body) ? answer.body : {}
        return { status: answer.status, code: typeof record.code === 'string' ? record.code : null, body: record }
    } catch (error) {
        console.error('Reminders: The server could not be reached:', error)
        return null
    }
}

async function within(work: Promise<Answer | null>): Promise<Answer | null> {
    let timer: ReturnType<typeof setTimeout> | undefined
    const late = new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), READ_LIMIT_MS) })
    try {
        return await Promise.race([work, late])
    } finally {
        clearTimeout(timer)
    }
}

/** A server without the route answers 404 with no code of its own. */
function noRoute(answer: Answer): boolean {
    return answer.status === 404 && !answer.code?.startsWith('push-')
}

function devicesOf(value: unknown): ServerDevice[] | null {
    if (!Array.isArray(value)) {
        return null
    }
    const out: ServerDevice[] = []
    for (const device of value as unknown[]) {
        if (!isRecord(device) || typeof device.id !== 'string' || typeof device.name !== 'string' || typeof device.reminders !== 'boolean') {
            return null
        }
        out.push({ id: device.id, name: device.name, reminders: device.reminders })
    }
    return out
}

function itemOf(value: unknown): ServerItem | null {
    if (!isRecord(value)) {
        return null
    }
    const { id, state, at, rev, hash, due, reason } = value
    const base = typeof value.base === 'string' ? value.base : null
    if (typeof id !== 'string' || (base === null && value.base !== null) || typeof at !== 'number'
        || (state !== 'waiting' && state !== 'sent' && state !== 'missed' && state !== 'gone')) {
        return null
    }
    if (state === 'gone') {
        return { id, base, state, at }
    }
    if (typeof rev !== 'number' || typeof hash !== 'string' || typeof due !== 'number') {
        return null
    }
    return { id, base, state, at, rev, hash, due, ...(reason === 'off' || reason === 'too-late' ? { reason } : {}) }
}

/** An answer that lists the server's reminders, as a view. An `unreadable` one carries no epoch and no entries. */
function viewOf(answer: Answer): ServerView {
    const { state, items } = answer.body
    const devices = devicesOf(answer.body.devices)
    if (answer.status !== 200 || devices === null) {
        return { kind: 'failed', last }
    }
    if (state === 'unreadable') {
        return { kind: 'unreadable', devices }
    }
    const listed = Array.isArray(items) ? (items as unknown[]).map(itemOf) : null
    const answered = answer.body.epoch
    if (state !== 'ok' || typeof answered !== 'string' || listed === null || listed.includes(null)) {
        return { kind: 'failed', last }
    }
    if (epoch !== null && epoch !== answered) {
        replaced = true
        return { kind: 'replaced', last }
    }
    epoch = answered
    const stamp = currentBaselineStamp()
    if (!stamp.known && (devices.length > 0 || listed.length > 0)) {
        return { kind: 'failed', last }
    }
    return { kind: 'ok', base: stamp.known ? stamp.stamp : null, devices, items: listed as ServerItem[] }
}

/** Keeps the view of request number `order`, unless a later one was kept already. */
function keep(view: ServerView, order: number): void {
    if (order < applied) {
        return
    }
    applied = order
    cached = { at: Date.now(), view }
    if (view.kind === 'ok' || view.kind === 'unreadable') {
        last = view
    } else if (view.kind === 'none') {
        const stamp = currentBaselineStamp()
        last = { kind: 'ok', base: stamp.known ? stamp.stamp : null, devices: [], items: [] }
    }
}

async function fetchView(): Promise<ServerView> {
    const order = ++issued
    const born = generation
    const answer = await within(ask('GET', PATH))
    if (born !== generation) {
        return { kind: 'failed', last }
    }
    const view: ServerView = answer === null ? { kind: 'failed', last } : noRoute(answer) ? { kind: 'none' } : viewOf(answer)
    keep(view, order)
    return view
}

/**
 * The server's list. Callers at the same time share one request, and its answer is reused for 10 seconds; `fresh` always asks
 * anew, as a press does. It answers within 5 seconds for every caller, then with `failed`. Never rejects.
 */
export async function readServerReminders(options: { fresh?: boolean } = {}): Promise<ServerView> {
    if (!onNodePage()) {
        return { kind: 'none' }
    }
    if (replaced) {
        return { kind: 'replaced', last }
    }
    if (options.fresh !== true) {
        if (inFlight !== null) {
            return await inFlight
        }
        if (cached !== null && Date.now() - cached.at < REUSE_MS) {
            return cached.view
        }
    }
    const run = fetchView()
    inFlight = run
    try {
        return await run
    } finally {
        if (inFlight === run) {
            inFlight = null
        }
    }
}

/** The last readable answer, without a request. */
export function lastServerView(): ReadableView | null {
    return last
}

const fits = (value: string): boolean => value !== '' && Array.from(value).length <= REMIND_SERVER_ID_LIMIT

/** Whether the server takes this put. It refuses the whole write for one that it does not. */
function sendable(put: RemindPut): boolean {
    return fits(put.id) && fits(put.conversationId) && put.text !== '' && Number.isFinite(put.rev) && Number.isFinite(put.due)
}

/** One write, taken by the server as a whole or not at all. An entry the server would refuse the write for is left out. */
export async function writeServerReminders(change: ServerChange): Promise<ServerWrite> {
    if (!onNodePage()) {
        return { ok: false, reason: 'unavailable' }
    }
    if (scheduleStateSealed()) {
        return { ok: false, reason: 'sealed' }
    }
    if (epoch === null && !replaced) {
        const view = await readServerReminders({ fresh: true })
        if (view.kind === 'unreadable') {
            return { ok: false, reason: 'unreadable' }
        }
        if (view.kind === 'none') {
            return { ok: false, reason: 'unavailable' }
        }
    }
    if (replaced) {
        return { ok: false, reason: 'replaced' }
    }
    const stamp = currentBaselineStamp()
    if (epoch === null || !stamp.known) {
        return { ok: false, reason: 'failed' }
    }
    if (scheduleStateSealed()) {
        return { ok: false, reason: 'sealed' }
    }
    const body = {
        epoch,
        base: stamp.stamp,
        gone: (change.gone ?? []).filter(fits),
        drop: (change.drop ?? []).filter((entry) => fits(entry.id)),
        put: (change.put ?? []).filter(sendable),
    }
    const order = ++issued
    const born = generation
    const answer = await ask('POST', PATH, body)
    const view = answer === null || born !== generation ? null : viewOf(answer)
    if (answer !== null && view !== null && view.kind === 'ok') {
        keep(view, order)
        const refused = Array.isArray(answer.body.refused) ? (answer.body.refused as unknown[]) : []
        return {
            ok: true,
            view,
            refused: refused.flatMap((entry): ServerRefusal[] => isRecord(entry) && typeof entry.id === 'string'
                && (entry.reason === 'gone' || entry.reason === 'older') ? [{ id: entry.id, reason: entry.reason }] : []),
        }
    }
    // The server may have taken the write all the same.
    cached = null
    if (answer === null) {
        return { ok: false, reason: 'failed' }
    }
    if (noRoute(answer)) {
        return { ok: false, reason: 'unavailable' }
    }
    if (born === generation && answer.code === 'push-reminders-replaced') {
        replaced = true
    }
    if (replaced) {
        return { ok: false, reason: 'replaced' }
    }
    return { ok: false, reason: answer.code === 'push-reminders-unreadable' ? 'unreadable' : 'failed' }
}

/** Stores one confirmed reminder, from a press. */
export async function putServerReminder(put: RemindPut): Promise<ServerPutResult> {
    if (!sendable(put)) {
        return { ok: false, reason: 'failed' }
    }
    const written = await writeServerReminders({ put: [put] })
    if (written.ok === false) {
        return written
    }
    const refused = written.refused.find((entry) => entry.id === put.id)
    return refused === undefined ? { ok: true } : { ok: false, reason: refused.reason }
}

/** Tells the server that these reminders are deleted. True also when the server can hold none of them. */
export async function sendServerGone(ids: readonly string[]): Promise<boolean> {
    if (!ids.some(fits)) {
        return true
    }
    return (await writeServerReminders({ gone: ids })).ok
}

/**
 * The restore's server clear: empties the server's list under a new epoch, so that nothing of the replaced data is sent. A page
 * that is no Node page and a server without the route have none. It runs under the restore's seal. Never rejects.
 */
export async function clearServerReminders(): Promise<ServerClear> {
    if (!onNodePage()) {
        return { ok: true }
    }
    const answer = await ask('POST', CLEAR_PATH)
    if (answer === null) {
        return { ok: false, detail: 'push-reminders-unreachable' }
    }
    if (noRoute(answer)) {
        return { ok: true }
    }
    if (answer.status !== 200 || typeof answer.body.epoch !== 'string') {
        return { ok: false, detail: answer.code ?? `HTTP ${answer.status}` }
    }
    generation += 1
    epoch = answer.body.epoch
    replaced = false
    cached = null
    inFlight = null
    if (last?.kind === 'ok') {
        last = { ...last, items: [] }
    }
    return { ok: true }
}

/** What the server says about one version of a reminder of the list. */
export type ServerStanding = 'none' | 'changed' | 'deleted' | 'waiting' | 'sent' | 'missed' | 'replaced' | 'unknown'

function standingIn(view: ReadableView, item: { id: string, updatedAt: number }, hash: string | null): ServerStanding {
    const entry = view.kind === 'ok' ? view.items.find((each) => each.id === item.id) : undefined
    if (view.kind !== 'ok' || entry === undefined || entry.base !== view.base) {
        return 'none'
    }
    if (entry.state === 'gone') {
        return 'deleted'
    }
    if (entry.rev === undefined || entry.rev < item.updatedAt) {
        return 'none'
    }
    return entry.rev > item.updatedAt || entry.hash !== hash ? 'changed' : entry.state
}

/**
 * The standing of a reminder. When the read failed, what waiting for the server cannot undo (`sent`, `missed`, `changed`,
 * `deleted`) stays as the last readable answer gave it, and everything else is `unknown`.
 */
export function serverStanding(view: ServerView, item: { id: string, updatedAt: number }, hash: string | null): ServerStanding {
    if (view.kind === 'replaced') {
        return 'replaced'
    }
    if (view.kind === 'none') {
        return 'none'
    }
    if (view.kind === 'failed') {
        const before = view.last === null ? 'none' : standingIn(view.last, item, hash)
        return before === 'none' || before === 'waiting' ? 'unknown' : before
    }
    return standingIn(view, item, hash)
}

/**
 * Whether a press on the reminder `id` involves the server. `down`: it would, and the server cannot take it now. `no`: the
 * server has no device and no entry for it, has no such route, or keeps a file it cannot read.
 */
export function serverPart(view: ServerView, id: string): 'no' | 'yes' | 'down' {
    switch (view.kind) {
        case 'none':
        case 'unreadable':
            return 'no'
        case 'ok':
            return view.devices.length > 0 || view.items.some((entry) => entry.id === id) ? 'yes' : 'no'
        case 'failed':
            return view.last !== null && serverPart(view.last, id) === 'no' ? 'no' : 'down'
        default:
            return 'down'
    }
}

/** The server's entry for `id` under the current baseline; for a failed or replaced view that of the last readable answer. */
export function serverEntry(view: ServerView, id: string): ServerItem | null {
    const read = view.kind === 'failed' || view.kind === 'replaced' ? view.last : view
    if (read === null || read.kind !== 'ok') {
        return null
    }
    return read.items.find((entry) => entry.id === id && entry.base === read.base) ?? null
}

/** Whether the server holds `id` as confirmed, in any version. Only an answer that just read says so. */
export function serverConfirms(view: ServerView, id: string): boolean {
    const entry = view.kind === 'ok' ? serverEntry(view, id) : null
    return entry !== null && entry.state !== 'gone'
}

/** A delete the server was not told yet, under the baseline it was made on. */
export type RememberedGone = { id: string, base: string | null }

/**
 * Keeps deletes the server was not told, one `localStorage` entry per id, so that two tabs never overwrite each other's. A
 * browser that does not keep them, or a page whose baseline is unknown, forgets the delete.
 */
export function rememberRemindGone(ids: readonly string[]): void {
    const stamp = currentBaselineStamp()
    if (!stamp.known) {
        return
    }
    for (const id of ids.filter(fits)) {
        try {
            localStorage.setItem(`${GONE_PREFIX}${id}`, JSON.stringify(stamp.stamp))
        } catch (error) {
            console.error('Reminders: A delete could not be kept:', error)
        }
    }
}

function storedBase(text: string | null): string | null | undefined {
    if (text === null) {
        return undefined
    }
    try {
        const base: unknown = JSON.parse(text)
        if (typeof base === 'string') {
            return base
        }
        return base === null ? null : undefined
    } catch {
        return undefined
    }
}

export function readRememberedGone(): RememberedGone[] {
    const out: RememberedGone[] = []
    try {
        for (let index = 0; index < localStorage.length; index++) {
            const key = localStorage.key(index)
            if (key === null || !key.startsWith(GONE_PREFIX)) {
                continue
            }
            const base = storedBase(localStorage.getItem(key))
            if (base !== undefined) {
                out.push({ id: key.slice(GONE_PREFIX.length), base })
            }
        }
    } catch (error) {
        console.error('Reminders: The kept deletes could not be read:', error)
    }
    return out
}

/** Drops kept deletes, each only while it still is the one that was read. */
export function forgetRememberedGone(entries: readonly RememberedGone[]): void {
    for (const { id, base } of entries) {
        try {
            const key = `${GONE_PREFIX}${id}`
            if (storedBase(localStorage.getItem(key)) === base) {
                localStorage.removeItem(key)
            }
        } catch (error) {
            console.error('Reminders: A kept delete could not be dropped:', error)
        }
    }
}

export function resetRemindServerForTests(): void {
    epoch = null
    replaced = false
    last = null
    cached = null
    inFlight = null
    generation = 0
    issued = 0
    applied = 0
}
