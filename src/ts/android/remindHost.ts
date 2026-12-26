/**
 * Page side of the host's reminder channel (`bridge: 'remind'`) and what the page holds about it: the phase of the last finished
 * sync round, the last good reply and whether a round is owed. Every call goes through `hostRequest` or `hostPost` and nothing
 * here rejects; a page without the channel (desktop, the Node server, the separate-object mode) gets an answer instead of an
 * error. The page never posts a reminder: the host does.
 */
import { transportKind } from 'src/ts/storage/tauriByteTransport'
import type { RemindNativeView, RemindPhase, RemindReplyView } from '../process/utility/schedules/remindDue'
import { hostChannelPresent, hostPost, hostRequest } from './hostBridge'

/** How long a request waits for the host before the caller is told it timed out. */
export const REMIND_HOST_TIMEOUT_MS = 15000

/** One reminder the host is asked to hold. */
export interface RemindSyncItem {
    key: string
    at: number
    text: string
    /** The body of a post that is late. */
    late: string
    conversationId: string
}

export interface RemindSyncPayload {
    v: 1
    notify: boolean
    title: string
    items: RemindSyncItem[]
}

/** What became of a reminder the host settled. */
export interface RemindNativeOutcome {
    key: string
    state: 'notified' | 'missed'
    reason?: string
    at: number
    slotAt: number
}

export type RemindSyncResult =
    | { ok: true, pending: string[], outcomes: RemindNativeOutcome[], allowed: boolean }
    | { ok: false, code: string }
export type RemindCallResult = { ok: true } | { ok: false, code: string }
/** The answer of the restore-time native clear: ok, or why the native reminders may still exist. */
export type RemindClearResult = { ok: true } | { ok: false, detail: string }

type Asked =
    | { kind: 'none' }
    | { kind: 'timeout' }
    | { kind: 'failed' }
    | { kind: 'lost' }
    | { kind: 'reply', reply: Record<string, unknown> }

const CODE_SHAPE = /^[a-z][a-z-]{0,31}$/

/** A host code is a short lowercase word; anything else is reported as `other`, so a reply never injects text. */
function readCode(value: unknown): string {
    return typeof value === 'string' && CODE_SHAPE.test(value) ? value : 'other'
}

async function ask(method: string, args: unknown[]): Promise<Asked> {
    let request: ReturnType<typeof hostRequest>
    try {
        request = hostRequest('remind', method, args)
    } catch {
        return { kind: 'failed' }
    }
    if (!request) {
        return { kind: 'none' }
    }
    const started = request
    let timer: ReturnType<typeof setTimeout> | undefined
    const timeout = new Promise<'timeout'>((resolve) => {
        timer = setTimeout(() => resolve('timeout'), REMIND_HOST_TIMEOUT_MS)
    })
    try {
        const settled = await Promise.race([started.reply, timeout])
        if (settled === 'timeout') {
            started.cancel()
            return { kind: 'timeout' }
        }
        if (settled === null) {
            return { kind: 'lost' }
        }
        return { kind: 'reply', reply: settled }
    } catch {
        started.cancel()
        return { kind: 'failed' }
    } finally {
        clearTimeout(timer)
    }
}

/** The page's own code for a request the host never answered. */
function unanswered(kind: 'none' | 'timeout' | 'failed' | 'lost'): string {
    return kind === 'failed' ? 'send' : kind
}

function readOutcome(value: unknown): RemindNativeOutcome | null {
    if (typeof value !== 'object' || value === null) {
        return null
    }
    const { key, state, reason, at, slotAt } = value as Record<string, unknown>
    if (typeof key !== 'string' || (state !== 'notified' && state !== 'missed') || (reason !== undefined && typeof reason !== 'string')
        || typeof at !== 'number' || !Number.isFinite(at) || typeof slotAt !== 'number' || !Number.isFinite(slotAt)) {
        return null
    }
    return typeof reason === 'string' ? { key, state, reason, at, slotAt } : { key, state, at, slotAt }
}

/** Sends the reminders the host should hold. The request is posted before this function first yields. */
export async function syncRemindNative(payload: RemindSyncPayload): Promise<RemindSyncResult> {
    const answer = await ask('sync', [JSON.stringify(payload)])
    if (answer.kind !== 'reply') {
        return { ok: false, code: unanswered(answer.kind) }
    }
    const reply = answer.reply
    if (reply.ok !== true) {
        return { ok: false, code: readCode(reply.code) }
    }
    const { pending, outcomes, allowed } = reply
    if (!Array.isArray(pending) || !Array.isArray(outcomes) || typeof allowed !== 'boolean') {
        return { ok: false, code: 'other' }
    }
    return {
        ok: true,
        pending: pending.filter((key): key is string => typeof key === 'string'),
        outcomes: outcomes.map(readOutcome).filter((outcome): outcome is RemindNativeOutcome => outcome !== null),
        allowed,
    }
}

/** Tells the host these outcomes are recorded, so it forgets them. */
export async function ackRemindNative(keys: readonly string[]): Promise<RemindCallResult> {
    const answer = await ask('ack', [JSON.stringify(keys)])
    if (answer.kind !== 'reply') {
        return { ok: false, code: unanswered(answer.kind) }
    }
    return answer.reply.ok === true ? { ok: true } : { ok: false, code: readCode(answer.reply.code) }
}

/**
 * Clears the host's reminders, for a restore. No channel answers ok (the host clears them itself when it creates a page without
 * one); anything else that is not the host's ok answers a `device-reminders-<reason>` detail, because the restore must not go
 * on while a reminder of the replaced profile could still be posted.
 */
export async function clearRemindNative(): Promise<RemindClearResult> {
    const answer = await ask('clear', [])
    if (answer.kind === 'none') {
        return { ok: true }
    }
    if (answer.kind !== 'reply') {
        return { ok: false, detail: `device-reminders-${unanswered(answer.kind)}` }
    }
    return answer.reply.ok === true ? { ok: true } : { ok: false, detail: `device-reminders-${readCode(answer.reply.code)}` }
}

/** Asks the host to show the notification permission question (at most once per install, by the host). Does not wait. */
export function askRemindPermission(): boolean {
    return hostPost('remind', 'askPermission', [])
}

let phase: 'starting' | 'ok' | 'failed' = 'starting'
let reply: RemindReplyView | null = null
let owed = false
const listeners = new Set<() => void>()

/** The phase of the last finished round; `none` where the host has no message channel. */
export function remindPhase(): RemindPhase {
    return hostChannelPresent() ? phase : 'none'
}

/** The last good reply, or null before the first one. A failed round keeps it. */
export function remindReply(): RemindReplyView | null {
    return reply
}

function sameSet(a: ReadonlySet<string>, b: ReadonlySet<string>): boolean {
    return a.size === b.size && [...a].every((key) => b.has(key))
}

function sameReply(a: RemindReplyView | null, b: RemindReplyView): boolean {
    return a !== null && a.allowed === b.allowed && sameSet(a.covered, b.covered) && sameSet(a.pending, b.pending)
        && a.outcomes.size === b.outcomes.size
        && [...a.outcomes].every(([key, outcome]) => {
            const other = b.outcomes.get(key)
            return other !== undefined && other.state === outcome.state && other.reason === outcome.reason
        })
}

/**
 * Ends a round: sets the phase, replaces the last good reply when `next` is given, and tells the subscribers when either changed
 * or when `recorded` says the page's records changed.
 */
export function finishRemindRound(end: 'ok' | 'failed', next?: RemindReplyView, recorded = false): void {
    const changed = recorded || phase !== end || (next !== undefined && !sameReply(reply, next))
    phase = end
    if (next !== undefined) {
        reply = next
    }
    if (changed) {
        for (const listener of [...listeners]) {
            try {
                listener()
            } catch (error) {
                console.error('Reminders: A change listener failed:', error)
            }
        }
    }
}

/** Marks that a round must run again. */
export function markRemindOwed(): void {
    owed = true
}

/** A round takes the mark when it starts, so an event during the round sets it anew. */
export function takeRemindOwed(): boolean {
    const was = owed
    owed = false
    return was
}

export function remindOwed(): boolean {
    return owed
}

export function subscribeRemindNative(listener: () => void): () => void {
    listeners.add(listener)
    return () => { listeners.delete(listener) }
}

/** Whether this page runs in the Android app, where only the host posts reminders. */
export function isAndroidPage(): boolean {
    try {
        return transportKind() === 'android'
    } catch {
        return false
    }
}

/** What the list's states rest on in the Android app; undefined elsewhere. */
export function remindNativeView(): RemindNativeView | undefined {
    return isAndroidPage() ? { phase: remindPhase(), reply } : undefined
}

export function resetRemindHostForTests(): void {
    phase = 'starting'
    reply = null
    owed = false
    listeners.clear()
}
