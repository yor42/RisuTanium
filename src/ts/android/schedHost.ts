/**
 * Page side of the host's scheduled-run channel (`bridge: 'sched'`). Every call goes through `hostRequest` or `hostPost`, so
 * the host answers fixed codes only and a page without the channel (desktop, the Node server, the separate-object mode) gets
 * an "unavailable" answer instead of an error. Nothing here rejects.
 *
 * `clearScheduledRunsNative` is called by the restore step. The probe (`nativeSyncState`) decides whether the page uses the host's
 * claims at all: the host answers `dormant` to a sync until a sender is registered, and a dormant or unavailable answer keeps the
 * page on its own state file. The claims, outbox and snapshot wrappers return a typed answer and never reject.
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

/** The page's own answers for a call that got no reply; `refused` carries the host's fixed code and, for a cancelled attempt, its cause. */
export type SchedFailure = 'timeout' | 'lost' | 'send' | 'unavailable'
export type SchedAnswer<T> =
    | { kind: 'ok', value: T }
    | { kind: 'refused', code: string, cause?: string }
    | { kind: SchedFailure }

type JsonRecord = Record<string, unknown>

function isJsonRecord(value: unknown): value is JsonRecord {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Sends one call and reads the reply with `read`; a reply `read` cannot use is refused as `other`. */
async function call<T>(method: string, args: unknown[], read: (reply: JsonRecord) => T | null): Promise<SchedAnswer<T>> {
    const answer = await ask(method, args)
    switch (answer.kind) {
        case 'none':
            return { kind: 'unavailable' }
        case 'timeout':
            return { kind: 'timeout' }
        case 'failed':
            return { kind: 'send' }
        case 'lost':
            return { kind: 'lost' }
        case 'reply': {
            const reply = answer.reply
            if (reply.ok === true) {
                const value = read(reply)
                return value === null ? { kind: 'refused', code: 'other' } : { kind: 'ok', value }
            }
            const refused: { kind: 'refused', code: string, cause?: string } = { kind: 'refused', code: readCode(reply.code) }
            if (typeof reply.cause === 'string') {
                refused.cause = readCode(reply.cause)
            }
            return refused
        }
    }
}

const nothing = (): true => true

export type SchedClaimGrant = { claimKey: string, recordKey: string }
export type SchedClaimState = { owned: boolean, state: string | null, cancel: string | null }
export type SchedSnapshotView = { id: string, arm: { at: number } | null, entry: JsonRecord | 'opaque' | null }
export type SchedSnapshot = { switchOn: boolean, caps: JsonRecord, views: SchedSnapshotView[] }
export type SchedOutcomeRow = { claimKey: string, id: string, slot: string, slotAt: number, state: string, reason?: string, at: number }
export type SchedOutboxPage = { items: JsonRecord[], next: string | null }
export type SchedOutboxBytes = { b64: string, total: number }
export type SchedOutboxConsumed = { result: 'removed' | 'absent', flushed: boolean }

/** Claims the slot for the registered page instance. No revision is sent, so the host skips its revision compare. */
export function schedClaim(instance: string, id: string, slot: string, slotAt: number, armHash: string): Promise<SchedAnswer<SchedClaimGrant>> {
    return call('claim', [instance, id, slot, slotAt, armHash], (reply) =>
        typeof reply.claimKey === 'string' && typeof reply.recordKey === 'string' ? { claimKey: reply.claimKey, recordKey: reply.recordKey } : null)
}

export function schedNoteAttempt(claimKey: string, instance: string, n: number, tokens: number): Promise<SchedAnswer<true>> {
    return call('noteAttempt', [claimKey, instance, n, Math.max(0, Math.floor(tokens))], nothing)
}

/** Advisory: the owner's view of one claim row and the cause of its cancel mark. */
export function schedClaimState(claimKey: string, instance: string): Promise<SchedAnswer<SchedClaimState>> {
    return call('claimState', [claimKey, instance], (reply) => {
        if (typeof reply.owned !== 'boolean') {
            return null
        }
        return {
            owned: reply.owned,
            state: typeof reply.state === 'string' ? reply.state : null,
            cancel: typeof reply.cancel === 'string' ? reply.cancel : null,
        }
    })
}

export function schedSettle(claimKey: string, instance: string, state: string, reason: string | null, tokens: number): Promise<SchedAnswer<true>> {
    return call('settle', [claimKey, instance, state, reason, Math.max(0, Math.floor(tokens))], nothing)
}

export function schedRecordOutcome(instance: string, id: string, slot: string, slotAt: number, state: string, reason: string): Promise<SchedAnswer<true>> {
    return call('recordOutcome', [instance, id, slot, slotAt, state, reason], nothing)
}

/**
 * Marks the host's row of one slot done by you (Run now) when it still is the missed or skipped outcome named by `state` and
 * `reason`. `already` is true when the row was done by you before. Only `runNow` calls it; the host accepts any valid id.
 */
export function schedResolveByYou(instance: string, id: string, slot: string, slotAt: number, state: string, reason: string | null): Promise<SchedAnswer<{ already: boolean }>> {
    return call('resolveByYou', [instance, id, slot, slotAt, state, reason], (reply) => typeof reply.already === 'boolean' ? { already: reply.already } : null)
}

export function schedSnapshot(items: readonly { id: string, armHash: string | null }[]): Promise<SchedAnswer<SchedSnapshot>> {
    return call('snapshot', [JSON.stringify(items)], (reply) => {
        if (typeof reply.switchOn !== 'boolean' || !isJsonRecord(reply.caps) || !Array.isArray(reply.views)) {
            return null
        }
        const views: SchedSnapshotView[] = []
        for (const raw of reply.views as unknown[]) {
            if (!isJsonRecord(raw) || typeof raw.id !== 'string') {
                return null
            }
            const arm = isJsonRecord(raw.arm) && typeof raw.arm.at === 'number' ? { at: raw.arm.at } : null
            const entry = raw.entry === 'opaque' ? 'opaque' : isJsonRecord(raw.entry) ? raw.entry : null
            views.push({ id: raw.id, arm, entry })
        }
        return { switchOn: reply.switchOn, caps: reply.caps, views }
    })
}

function readRows(reply: JsonRecord): SchedOutcomeRow[] | null {
    if (!Array.isArray(reply.rows)) {
        return null
    }
    const rows: SchedOutcomeRow[] = []
    for (const raw of reply.rows as unknown[]) {
        if (!isJsonRecord(raw) || typeof raw.claimKey !== 'string' || typeof raw.id !== 'string' || typeof raw.slot !== 'string'
            || typeof raw.slotAt !== 'number' || typeof raw.state !== 'string' || typeof raw.at !== 'number') {
            return null
        }
        const row: SchedOutcomeRow = { claimKey: raw.claimKey, id: raw.id, slot: raw.slot, slotAt: raw.slotAt, state: raw.state, at: raw.at }
        if (typeof raw.reason === 'string') {
            row.reason = raw.reason
        }
        rows.push(row)
    }
    return rows
}

/** The terminal rows the page has not acknowledged. Reading never acknowledges. */
export function schedListOutcomes(): Promise<SchedAnswer<SchedOutcomeRow[]>> {
    return call('listOutcomes', [], readRows)
}

/** The schedule ids of the runs the host is writing now. Read-only: it changes nothing on the host. */
export function schedLiveRuns(): Promise<SchedAnswer<string[]>> {
    return call('liveRuns', [], (reply) =>
        Array.isArray(reply.ids) && (reply.ids as unknown[]).every((id) => typeof id === 'string') ? (reply.ids as string[]) : null)
}

/** Acknowledges terminal rows by claim key. Only the intake calls it. */
export function schedAck(claimKeys: readonly string[]): Promise<SchedAnswer<true>> {
    return call('ack', [JSON.stringify(claimKeys)], nothing)
}

/** The host's sweep of claims whose page instance is gone, then the unreported terminal rows. */
export function schedResolveAbandoned(): Promise<SchedAnswer<SchedOutcomeRow[]>> {
    return call('resolveAbandoned', [], readRows)
}

export function schedOutboxList(cursor: string | null, limit: number | null): Promise<SchedAnswer<SchedOutboxPage>> {
    return call('outboxList', [cursor, limit], (reply) => {
        const next = reply.next === null ? null : typeof reply.next === 'string' ? reply.next : undefined
        return Array.isArray(reply.items) && next !== undefined ? { items: (reply.items as unknown[]).filter(isJsonRecord), next } : null
    })
}

export function schedOutboxRead(key: string, offset: number, len: number): Promise<SchedAnswer<SchedOutboxBytes>> {
    return call('outboxRead', [key, offset, len], (reply) =>
        typeof reply.b64 === 'string' && typeof reply.total === 'number' ? { b64: reply.b64, total: reply.total } : null)
}

export function schedOutboxConsume(key: string): Promise<SchedAnswer<SchedOutboxConsumed>> {
    return call('outboxConsume', [key], (reply) =>
        reply.result === 'removed' || reply.result === 'absent' ? { result: reply.result, flushed: reply.flushed === true } : null)
}

/** What one probe attempt found. `unknown` carries why, for the typed event. */
export type SchedProbeResult =
    | { state: 'open' | 'dormant' | 'unavailable' }
    | { state: 'unknown', cause: string }
/** The final answers of the page life, plus `unknown` while the host has not given one. */
export type NativeSyncAnswer = 'open' | 'dormant' | 'unavailable' | 'unknown'
export type SchedProbeEvent = { kind: 'probe-unknown', attempt: number, cause: string } | { kind: 'probe-gave-up' }

/**
 * One probe: the host's `sync` with the text `probe`, which is not a JSON patch. A host with no sender answers `dormant` before
 * any file access; an open host rejects the text as `bad-patch` before taking its lock, so the probe reads and writes nothing.
 * Every other answer is `unknown`, never a guess.
 */
export async function probeSchedSync(): Promise<SchedProbeResult> {
    const answer = await ask('sync', ['probe'])
    switch (answer.kind) {
        case 'none':
            return { state: 'unavailable' }
        case 'timeout':
            return { state: 'unknown', cause: 'timeout' }
        case 'failed':
            return { state: 'unknown', cause: 'send' }
        case 'lost':
            return { state: 'unknown', cause: 'lost' }
        case 'reply': {
            if (answer.reply.ok === true) {
                return { state: 'unknown', cause: 'ok' }
            }
            const code = readCode(answer.reply.code)
            if (code === 'dormant') {
                return { state: 'dormant' }
            }
            return code === 'bad-patch' ? { state: 'open' } : { state: 'unknown', cause: code }
        }
    }
}

/** Waits before each re-probe after an `unknown` answer; six attempts in all. */
const PROBE_BACKOFF_MS: readonly number[] = [2_000, 8_000, 30_000, 120_000, 600_000]

let probeFirst: Promise<NativeSyncAnswer> | null = null
let probeFinal: 'open' | 'dormant' | 'unavailable' | null = null
let probeSink: ((event: SchedProbeEvent) => void) | null = null
const probeListeners = new Set<(state: 'open' | 'dormant' | 'unavailable') => void>()
let probeStopVisible: (() => void) | null = null
let probeGeneration = 0

function pageVisible(): boolean {
    return typeof document === 'undefined' || document.visibilityState !== 'hidden'
}

function emitProbe(event: SchedProbeEvent): void {
    try {
        probeSink?.(event)
    } catch (error) {
        console.error('Schedules: A probe event listener failed:', error)
    }
}

function settleProbe(state: 'open' | 'dormant' | 'unavailable'): void {
    probeFinal = state
    probeFirst = Promise.resolve(state)
    for (const listener of [...probeListeners]) {
        try {
            listener(state)
        } catch (error) {
            console.error('Schedules: A probe listener failed:', error)
        }
    }
}

/** Runs `fn` now while the page is visible, otherwise at the next visibility change to visible. */
function whenVisible(fn: () => void): void {
    if (pageVisible()) {
        fn()
        return
    }
    const onChange = (): void => {
        if (pageVisible()) {
            document.removeEventListener('visibilitychange', onChange)
            probeStopVisible = null
            fn()
        }
    }
    document.addEventListener('visibilitychange', onChange)
    probeStopVisible = () => document.removeEventListener('visibilitychange', onChange)
}

function scheduleReprobe(attempt: number): void {
    const generation = probeGeneration
    setTimeout(() => {
        whenVisible(() => {
            if (generation === probeGeneration && probeFinal === null) {
                void runProbe(attempt)
            }
        })
    }, PROBE_BACKOFF_MS[attempt - 2])
}

async function runProbe(attempt: number): Promise<NativeSyncAnswer> {
    const result = await probeSchedSync()
    if (result.state !== 'unknown') {
        settleProbe(result.state)
        return result.state
    }
    emitProbe({ kind: 'probe-unknown', attempt, cause: result.cause })
    if (attempt > PROBE_BACKOFF_MS.length) {
        emitProbe({ kind: 'probe-gave-up' })
    } else {
        scheduleReprobe(attempt + 1)
    }
    return 'unknown'
}

/**
 * The host's answer for this page life. The first call starts the first probe and every call returns that attempt's answer, or
 * the final one once it arrived. An `unknown` answer re-probes in the background (2 s, 8 s, 30 s, 2 min, 10 min, only while the
 * page is visible; six attempts in all); a final answer is told to `onNativeSyncState` subscribers. After the last attempt the
 * state stays `unknown` for the page life.
 */
export function nativeSyncState(): Promise<NativeSyncAnswer> {
    probeFirst ??= runProbe(1)
    return probeFirst
}

/** The state without starting a probe: `pending` before the first call. */
export function peekNativeSyncState(): NativeSyncAnswer | 'pending' {
    return probeFinal ?? (probeFirst === null ? 'pending' : 'unknown')
}

/** Calls `listener` when a re-probe arrives at a final answer. Returns its unsubscribe. */
export function onNativeSyncState(listener: (state: 'open' | 'dormant' | 'unavailable') => void): () => void {
    probeListeners.add(listener)
    return () => {
        probeListeners.delete(listener)
    }
}

/** Where the probe's typed events go; the boot wires the scheduled-run event door here so this module imports nothing else. */
export function setSchedProbeEventSink(sink: ((event: SchedProbeEvent) => void) | null): void {
    probeSink = sink
}

/** Forgets the probe's memo, listeners, sink and pending visibility wait between tests. */
export function resetSchedProbeForTests(): void {
    probeGeneration += 1
    probeFirst = null
    probeFinal = null
    probeSink = null
    probeListeners.clear()
    probeStopVisible?.()
    probeStopVisible = null
}
