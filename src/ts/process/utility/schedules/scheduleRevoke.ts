import { nativeSyncState, peekNativeSyncState, syncScheduledRuns, type SchedSyncPatch, type SchedSyncResult } from 'src/ts/android/schedHost'
import type { JsonObject } from 'src/ts/storage/blockFrame'
import type { ScheduleCaps } from './scheduleLedger'
import { emitScheduleRunEvent } from './scheduleRunEvents'

/**
 * The page's only writer of the host's due copy, and the one place a native entry is removed.
 *
 * - One FIFO chain carries every patch (`nativeWrite`), so the host sees them in the order they were decided.
 * - `lastSent` is what the host may hold: the content token of each id, plus the switch and the limits last accepted. At the
 *   boot every known id carries `UNKNOWN`, which no token equals, so the first content round sends it again and the first
 *   sweep removes it when the page no longer knows it.
 * - `revoke` is the revocation channel: override-only, native first, independent of every preview and of every other id. It is
 *   the only code that sends a null, a switch off, a limits change or a cancel; a content patch never carries a null.
 * - A command brackets its work in `beginCommand`: the epoch moves at both ends, so a content patch built while a command was
 *   open, or one that started before the command's native revoke and finished after its state write, is discarded by its builder.
 */

/** The token of an id the host may hold in a state this page life has not seen. */
export const UNKNOWN = '?'

/** The four answers in which the host fires nothing and refuses every sync: a revocation has nothing left to protect. */
const SOFTLOCK_CODES: ReadonlySet<string> = new Set(['due-newer', 'due-mismatched', 'install-lost', 'due-unreadable'])

export type RevokeCause = 'command' | 'sweep' | 'refusal' | 'invalid-entry' | 'stale'
export type RevokeSpec = {
    /** Entries to remove. */
    nulls?: readonly string[]
    /** The switch to turn off; there is no revocation that turns it on. */
    switchOn?: false
    /** The limits to set. */
    caps?: ScheduleCaps
    /** Ids whose live claim is to be cancelled. */
    cancel?: readonly string[]
}
/** `sent` is false when no call was needed or possible (nothing to say, or no host copy exists in this probe state). */
export type RevokeResult = { ok: true, sent: boolean } | { ok: false, code: string }

/** What a content round may send: entries (never a null), the switch on, and limits. */
export type ContentPatch = { entries?: Readonly<Record<string, JsonObject>>, switchOn?: true, caps?: ScheduleCaps }

// ---- lastSent ----

const tokens = new Map<string, string>()
let sentSwitch: boolean | null = null
let sentCaps: string | null = null
let seeded = false

function capsKey(caps: ScheduleCaps): string {
    return JSON.stringify([caps.replyTokens, caps.minutes, caps.runsPerDay, caps.tokensPerDay, caps.maxSchedules, caps.lateMinutes])
}

/** Seeds every id in `ids` as unknown, once per page life, the first time a content round runs. */
export function seedUnknownOnce(ids: Iterable<string>): void {
    if (seeded) {
        return
    }
    seeded = true
    for (const id of ids) {
        if (!tokens.has(id)) {
            tokens.set(id, UNKNOWN)
        }
    }
}

/** Marks `id` as possibly held by the host, so the next sweep removes it if the page does not know it. */
export function markMayHold(id: string): void {
    if (!tokens.has(id)) {
        tokens.set(id, UNKNOWN)
    }
}

export function sentIds(): string[] {
    return [...tokens.keys()]
}

export function sentToken(id: string): string | undefined {
    return tokens.get(id)
}

/** The switch last accepted by the host: null while unknown. */
export function sentSwitchOn(): boolean | null {
    return sentSwitch
}

export function capsAreSent(caps: ScheduleCaps): boolean {
    return sentCaps === capsKey(caps)
}

/** Records what an accepted content patch carried. */
export function recordContentSent(patch: ContentPatch, tokensSent: ReadonlyMap<string, string>): void {
    for (const [id, token] of tokensSent) {
        tokens.set(id, token)
    }
    if (patch.switchOn === true) {
        sentSwitch = true
    }
    if (patch.caps !== undefined) {
        sentCaps = capsKey(patch.caps)
    }
}

/** Records the tokens of entries the host already holds with the same token, so an identical round sends nothing. */
export function recordTokensKnown(tokensKnown: ReadonlyMap<string, string>): void {
    for (const [id, token] of tokensKnown) {
        tokens.set(id, token)
    }
}

function recordRevoked(spec: RevokeSpec): void {
    for (const id of spec.nulls ?? []) {
        tokens.delete(id)
    }
    if (spec.switchOn === false) {
        sentSwitch = false
    }
    if (spec.caps !== undefined) {
        sentCaps = capsKey(spec.caps)
    }
}

// ---- the writer chain ----

let chain: Promise<unknown> = Promise.resolve()

/** Every patch to the host passes here, in order. A failure to even send is the answer `other`, never a throw. */
function nativeWrite(patch: SchedSyncPatch, stillAllowed?: () => boolean): Promise<SchedSyncResult> {
    const next = chain
        .then((): Promise<SchedSyncResult> | SchedSyncResult => (stillAllowed !== undefined && !stillAllowed() ? { ok: false, code: 'gated' } : syncScheduledRuns(patch)))
        .catch((): SchedSyncResult => ({ ok: false, code: 'other' }))
    chain = next
    return next
}

/** The answer code of a content patch whose `stillAllowed` check failed at the moment it reached the front of the chain: nothing was sent. */
export const GATED_CODE = 'gated'

/**
 * Sends a content patch. It cannot carry a null: its entries are entries. `stillAllowed` is evaluated when the patch reaches the
 * front of the chain, immediately before the host call; when it answers false nothing is sent and the answer is `gated`.
 */
export function sendContent(patch: ContentPatch, stillAllowed?: () => boolean): Promise<SchedSyncResult> {
    const wire: SchedSyncPatch = {}
    if (patch.entries !== undefined) {
        wire.entries = patch.entries
    }
    if (patch.switchOn === true) {
        wire.switch = { on: true }
    }
    if (patch.caps !== undefined) {
        wire.caps = { ...patch.caps }
    }
    return nativeWrite(wire, stillAllowed)
}

function revocationPatch(spec: RevokeSpec): SchedSyncPatch | null {
    const wire: SchedSyncPatch = {}
    const nulls = spec.nulls ?? []
    if (nulls.length > 0) {
        const entries: Record<string, null> = {}
        for (const id of nulls) {
            entries[id] = null
        }
        wire.entries = entries
    }
    if (spec.switchOn === false) {
        wire.switch = { on: false }
    }
    if (spec.caps !== undefined) {
        wire.caps = { ...spec.caps }
    }
    if ((spec.cancel ?? []).length > 0) {
        wire.cancel = [...(spec.cancel as readonly string[])]
    }
    return Object.keys(wire).length === 0 ? null : wire
}

/**
 * Sends one revocation and answers whether the command or sweep behind it may go on.
 *
 * - `dormant` and `unavailable`: there is no host copy; it passes without a call.
 * - `unknown` and `open`: it is sent. It passes on an accepted write or on one of the four unreadable-store codes (the host fires
 *   nothing there and the page cannot repair it); under `unknown` a `dormant` answer passes too. Anything else refuses.
 * - It prepares nothing and reads nothing about any other id.
 */
export async function revoke(spec: RevokeSpec, _cause: RevokeCause): Promise<RevokeResult> {
    const wire = revocationPatch(spec)
    if (wire === null) {
        return { ok: true, sent: false }
    }
    let state = peekNativeSyncState()
    if (state === 'pending') {
        state = await nativeSyncState()
    }
    if (state === 'dormant' || state === 'unavailable') {
        recordRevoked(spec)
        return { ok: true, sent: false }
    }
    const answer = await nativeWrite(wire)
    if (answer.ok === true || SOFTLOCK_CODES.has(answer.code) || (state === 'unknown' && answer.code === 'dormant')) {
        recordRevoked(spec)
        return { ok: true, sent: true }
    }
    const refused = answer
    const first = spec.nulls?.[0]
    emitScheduleRunEvent(first === undefined
        ? { kind: 'sync-refused', code: refused.code, channel: 'revoke' }
        : { kind: 'sync-refused', code: refused.code, id: first, channel: 'revoke' })
    return { ok: false, code: refused.code }
}

// ---- the command epoch ----

let epoch = 0
let openCommands = 0
let requestReconcile: ((trigger: 'command') => void) | null = null

/** Registered by the wiring so a command can ask for a content round without importing the reconcile (no cycle). */
export function registerReconcile(fn: ((trigger: 'command') => void) | null): void {
    requestReconcile = fn
}

export function commandEpoch(): { epoch: number, open: number } {
    return { epoch, open: openCommands }
}

/** Opens a command. `end()` (call it in `finally`) closes it once, moves the epoch and asks for a content round. */
export function beginCommand(): { end: () => void } {
    epoch += 1
    openCommands += 1
    let ended = false
    return {
        end: () => {
            if (ended) {
                return
            }
            ended = true
            epoch += 1
            openCommands -= 1
            try {
                requestReconcile?.('command')
            } catch (error) {
                console.error('Schedules: A content round request failed:', error)
            }
        },
    }
}

/** Forgets everything between tests. */
export function resetScheduleRevokeForTests(): void {
    tokens.clear()
    sentSwitch = null
    sentCaps = null
    seeded = false
    chain = Promise.resolve()
    epoch = 0
    openCommands = 0
    requestReconcile = null
}
