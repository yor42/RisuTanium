/**
 * Page side of the host's scheduled-run channel (`bridge: 'sched'`). Every call goes through `hostRequest` or `hostPost`, so
 * the host answers fixed codes only and a page without the channel (desktop, the Node server, the separate-object mode) gets
 * an "unavailable" answer instead of an error. Nothing here rejects.
 *
 * Only `clearScheduledRunsNative` has a production caller (the restore step); the others are the surface the sender build
 * uses, and the host answers `dormant` to a sync until one registers.
 */
import { hostPost, hostRequest } from './hostBridge'

/** How long a request waits for the host before the caller is told it timed out. */
export const SCHED_HOST_TIMEOUT_MS = 15000

/** The answer of the restore-time native clear: ok, or why the native due copy may still exist. */
export type ScheduledRunsClear = { ok: true } | { ok: false, detail: string }

/** A patch for the host's due copy; the host validates every member and answers a fixed code for a refusal. */
export interface SchedSyncPatch {
    switch?: { on: boolean }
    caps?: Readonly<Record<string, unknown>>
    entries?: Readonly<Record<string, Readonly<Record<string, unknown>> | null>>
    cancel?: readonly string[]
}

/** `unavailable` is the page's own answer when there is no channel; the other codes come from the host. */
export type SchedSyncResult = { ok: true, gen: number } | { ok: false, code: string, entry?: string }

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
        request = hostRequest('sched', method, args)
    } catch {
        return { kind: 'failed' }
    }
    if (!request) {
        return { kind: 'none' }
    }
    const started = request
    let timer: ReturnType<typeof setTimeout> | undefined
    const timeout = new Promise<'timeout'>((resolve) => {
        timer = setTimeout(() => resolve('timeout'), SCHED_HOST_TIMEOUT_MS)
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

/**
 * Clears the host's due copy and aborts its live runs, for a restore. No channel answers ok (nothing native to clear); a
 * timeout, a lost channel, a failed send or a refusal answers not ok with a `device-runs-<reason>` detail, because the
 * restore must not go on while a native run could still act on the profile it replaces.
 */
export async function clearScheduledRunsNative(): Promise<ScheduledRunsClear> {
    const answer = await ask('clear', [])
    switch (answer.kind) {
        case 'none':
            return { ok: true }
        case 'timeout':
            return { ok: false, detail: 'device-runs-timeout' }
        case 'failed':
            return { ok: false, detail: 'device-runs-send' }
        case 'lost':
            return { ok: false, detail: 'device-runs-lost' }
        case 'reply':
            return answer.reply.ok === true ? { ok: true } : { ok: false, detail: `device-runs-${readCode(answer.reply.code)}` }
    }
}

/** The host's process incarnation (32 hex digits), or null when there is no channel or no usable answer. */
export async function schedIncarnation(): Promise<string | null> {
    const answer = await ask('incarnation', [])
    if (answer.kind !== 'reply' || answer.reply.ok !== true) {
        return null
    }
    const value = answer.reply.incarnation
    return typeof value === 'string' && /^[0-9a-f]{32}$/.test(value) ? value : null
}

/** Sends a patch of the due copy. Without a channel the answer is `unavailable`; the host answers `dormant` until a sender is registered. */
export async function syncScheduledRuns(patch: SchedSyncPatch): Promise<SchedSyncResult> {
    const answer = await ask('sync', [JSON.stringify(patch)])
    switch (answer.kind) {
        case 'none':
            return { ok: false, code: 'unavailable' }
        case 'timeout':
            return { ok: false, code: 'timeout' }
        case 'failed':
            return { ok: false, code: 'send' }
        case 'lost':
            return { ok: false, code: 'lost' }
        case 'reply': {
            const reply = answer.reply
            if (reply.ok === true && typeof reply.gen === 'number' && Number.isFinite(reply.gen)) {
                return { ok: true, gen: reply.gen }
            }
            if (reply.ok === true) {
                return { ok: false, code: 'other' }
            }
            const refused: SchedSyncResult = { ok: false, code: readCode(reply.code) }
            if (typeof reply.entry === 'string') {
                refused.entry = reply.entry
            }
            return refused
        }
    }
}

/** Asks the host to re-arm its alarm and job from the due copy. Fire and forget; false when the host never got it. */
export function rearmNow(): boolean {
    return hostPost('sched', 'rearm', [])
}

/** Replaces the set of conversations the page is busy with. False when the host never got it. */
export function setBusyConversations(ids: readonly string[]): boolean {
    return hostPost('sched', 'busy', [JSON.stringify(ids)])
}

/** Registers this page instance with the host (1..256 characters); true when the host accepted it. */
export async function registerPageInstance(instance: string): Promise<boolean> {
    const answer = await ask('registerPage', [instance])
    return answer.kind === 'reply' && answer.reply.ok === true
}
