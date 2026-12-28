import { peekNativeSyncState } from 'src/ts/android/schedHost'
import { restoreInProgress } from 'src/ts/drive/restoreInProgress'
import type { JsonObject } from 'src/ts/storage/blockFrame'
import { DBState } from '../../../stores.svelte'
import { readOnlyReason } from '../conversations/conversationModel'
import { getSavedConversation } from '../conversations/conversationStore'
import { readRunFields, readRunState, runArmHashOf, type RunStateRead } from './runCommands'
import { requestRescan } from './remindRuntime'
import { readSchedules } from './scheduleList'
import { scheduleStateSealed } from './scheduleState'
import type { ScheduleClaimPort } from './scheduleClaimPort'
import { stricterCap, type ScheduleCaps } from './scheduleLedger'
import { GATED_CODE, commandEpoch, capsAreSent, recordContentSent, revoke, seedUnknownOnce, sendContent, sentIds, sentSwitchOn, sentToken, type ContentPatch } from './scheduleRevoke'
import { emitScheduleRunEvent } from './scheduleRunEvents'
import type { PrepareDueEntry, PrepareItem, PrepareRefusal } from './scheduledRequestRest'

/**
 * The content reconcile: one serialized round that brings the host's due copy in line with the database and the state file.
 *
 * A round runs only while the probe is open, the state file is not sealed and no restore is under way. Its order:
 * 1. read the database runs, the state file (switch, limits, arms) and the host;
 * 2. the arm sweep: one revocation of every id the host may hold that the page no longer arms, plus the switch off when the state
 *    file says off. No preview runs before it;
 * 3. previews of the armed, unpaused runs. A final refusal is revoked once, before the content patch, unless the merged ledger
 *    shows the id's newest entry `claimed`: a null would cancel the live claim, so the id is held, the round stays owed, and
 *    the first round whose read shows it not claimed (terminal, absent or opaque) revokes it; a failed read holds every
 *    candidate. A patch carrying the id that the host accepts, or a revocation by the sweep or a command, also ends the hold. A transient
 *    refusal keeps what the host has and leaves the round owed;
 * 4. one content patch of the entries whose token differs from what was last sent, the switch on and the limits. It is built
 *    and queued in one synchronous step and is discarded if a command has run or is open since the round began. It never carries
 *    a null, so only a revocation removes a host entry.
 *
 * `owed` is the one flag for everything a round could not finish; a non-accepted answer, a transient omission, a refused sweep
 * and a discard all set it and schedule the backoff, and an accepted round with nothing omitted clears it. The round writes no
 * database data and the preview writes none, so it cannot move the counter that triggers it. The host's invalid-entry answer
 * for an id the host may hold revokes it under the same claimed check as step 3.
 */

export type ReconcileTrigger = 'boot' | 'visible' | 'command' | 'interceptors' | 'intake-settled' | 'day' | 'marks' | 'hide' | 'backoff'

export type ReconcileTimers = {
    set: (fn: () => void, ms: number) => ReturnType<typeof setTimeout>
    clear: (handle: ReturnType<typeof setTimeout>) => void
}

export type ReconcileDeps = {
    prepare: PrepareDueEntry
    /** The monotone save-mark counter. */
    marks: () => number
    /** `startScheduledRunsIfOn`: idempotent, never awaited by the round. */
    startRunner: () => Promise<boolean>
    now: () => number
    timers: ReconcileTimers
    zone: () => string
    /** The claim port the preparer reads the merged ledger and the limits from; null when the page chose none. */
    port: () => Pick<ScheduleClaimPort, 'snapshot'> | null
    /** Whether a round may run at all; the default is the probe open, the state file unsealed and no restore. */
    gate?: () => boolean
}

export type ReconcileResult =
    | { kind: 'gated' }
    | { kind: 'read-failed', code: string }
    | { kind: 'discarded' }
    | { kind: 'empty', owed: boolean }
    | { kind: 'synced', gen: number, owed: boolean }
    | { kind: 'refused', code: string }

export interface Reconciler {
    reconcileContent(trigger: ReconcileTrigger): Promise<ReconcileResult>
    /** The hide trigger: emits the owed event when something is owed or the counter moved, and runs a round then; nothing otherwise. */
    onHide(): Promise<ReconcileResult | null>
    owed(): boolean
    /** The counter value the last round started with. */
    lastRoundMarks(): number
    dispose(): void
}

/** Waits before each retry of an owed round; after the last one, owed waits for the next trigger. */
export const BACKOFF_MS: readonly number[] = [30_000, 120_000, 600_000]

type DbRun = { id: string, raw: JsonObject, paused: boolean, readable: boolean }

function defaultGate(): boolean {
    return peekNativeSyncState() === 'open' && !scheduleStateSealed() && !restoreInProgress()
}

/**
 * A port whose snapshot carries, for the four limits a preparer reads (reply tokens, runs per day, schedule count, late start), the stricter of
 * the host's value and the state file's value. The content patch of the same round sets the state file's limits, and an entry the
 * host holds is never built under looser ones than either.
 */
function clampedPort(port: Pick<ScheduleClaimPort, 'snapshot'>, stateCaps: ScheduleCaps): Pick<ScheduleClaimPort, 'snapshot'> {
    return {
        snapshot: async (items) => {
            const read = await port.snapshot(items)
            if (read.ok === false) {
                return read
            }
            const caps: ScheduleCaps = {
                ...read.caps,
                replyTokens: stricterCap(read.caps.replyTokens, stateCaps.replyTokens),
                runsPerDay: stricterCap(read.caps.runsPerDay, stateCaps.runsPerDay),
                maxSchedules: stricterCap(read.caps.maxSchedules, stateCaps.maxSchedules),
                lateMinutes: stricterCap(read.caps.lateMinutes, stateCaps.lateMinutes),
            }
            return { ...read, caps }
        },
    }
}

/** Every run definition the database holds, or null when the list is not an array and nothing can be said about it. */
function readDbRuns(): Map<string, DbRun> | null {
    const list = readSchedules(DBState.db.utilitySchedules)
    if (list.kind === 'container') {
        return null
    }
    const runs = new Map<string, DbRun>()
    if (list.kind === 'list') {
        for (const view of list.items) {
            if (view.status !== 'unreadable' && view.envelope.action === 'run') {
                runs.set(view.envelope.id, { id: view.envelope.id, raw: view.raw, paused: view.envelope.paused, readable: view.status === 'readable' })
            }
        }
    }
    return runs
}

/** The conversation a preparer would accept: saved, writable and in no workspace. */
function conversationUsable(raw: JsonObject): boolean {
    const fields = readRunFields(raw)
    if (fields === null) {
        return false
    }
    const saved = getSavedConversation(fields.conversationId)
    return saved !== undefined && readOnlyReason(saved) === null && typeof saved.record.workspaceId !== 'string'
}

export function createReconciler(deps: ReconcileDeps): Reconciler {
    const gateOpen = deps.gate ?? defaultGate
    let current: Promise<ReconcileResult> | null = null
    let queued: { promise: Promise<ReconcileResult>, resolve: (result: ReconcileResult) => void } | null = null
    let owedFlag = false
    let roundMarks = deps.marks()
    let backoffStep = 0
    let backoffTimer: ReturnType<typeof setTimeout> | null = null
    let owedEventPending = false
    /** The final refusals already reported, by id, so one refusal is one event until its reason changes. */
    const reported = new Map<string, string>()
    /** Content the host refused as invalid, by id: it is not sent again until its token changes. */
    const invalidTokens = new Map<string, string>()
    /** Ids whose content revocation waits because the merged ledger shows a live claim or could not be read, or because its release was refused; each leaves when its revocation is accepted, when a patch carrying it is accepted, or when its sent token is gone (the sweep or a command revoked it). */
    const heldNulls = new Set<string>()

    /** The ids among `ids` whose newest merged ledger entry is `claimed`, or null when the ledger could not be read. */
    async function claimedAmong(hostPort: Pick<ScheduleClaimPort, 'snapshot'>, ids: readonly string[]): Promise<Set<string> | null> {
        const read = await hostPort.snapshot(ids.map((id) => ({ id, armHash: null })))
        if (read.ok === false) {
            return null
        }
        const claimed = new Set<string>()
        for (const id of ids) {
            const entry = read.views.get(id)?.entry
            if (entry !== undefined && entry !== null && entry !== 'opaque' && entry.state === 'claimed') {
                claimed.add(id)
            }
        }
        return claimed
    }

    function clearBackoff(): void {
        if (backoffTimer !== null) {
            deps.timers.clear(backoffTimer)
            backoffTimer = null
        }
        backoffStep = 0
    }

    function scheduleBackoff(): void {
        if (backoffTimer !== null) {
            return
        }
        const delay = BACKOFF_MS[backoffStep]
        if (delay === undefined) {
            return
        }
        backoffTimer = deps.timers.set(() => {
            backoffTimer = null
            backoffStep += 1
            void reconcileContent('backoff')
        }, delay)
    }

    function setOwed(): void {
        owedFlag = true
        scheduleBackoff()
    }

    function reportRefusal(id: string, reason: string): void {
        if (reported.get(id) !== reason) {
            reported.set(id, reason)
            emitScheduleRunEvent({ kind: 'prepare-refused', id, reason })
        }
    }

    async function round(): Promise<ReconcileResult> {
        if (!gateOpen()) {
            return { kind: 'gated' }
        }
        const startEpoch = commandEpoch().epoch
        const startMarks = deps.marks()
        roundMarks = startMarks

        // 1. Read.
        const dbRuns = readDbRuns()
        if (dbRuns === null) {
            setOwed()
            emitScheduleRunEvent({ kind: 'sync-refused', code: 'list-unreadable', channel: 'content' })
            return { kind: 'read-failed', code: 'list-unreadable' }
        }
        seedUnknownOnce(dbRuns.keys())
        const hashes = new Map<string, string | null>()
        for (const run of dbRuns.values()) {
            hashes.set(run.id, run.readable ? (await runArmHashOf(DBState.db, run.raw)).hash : null)
        }
        const state: RunStateRead = await readRunState([...hashes].map(([id, armHash]) => ({ id, armHash })))
        if (state.ok === false) {
            setOwed()
            emitScheduleRunEvent({ kind: 'sync-refused', code: `state-${state.reason}`, channel: 'content' })
            return { kind: 'read-failed', code: `state-${state.reason}` }
        }
        const hostPort = deps.port()
        const hostRead = hostPort === null ? null : await hostPort.snapshot([])
        if (hostPort === null || hostRead === null || hostRead.ok === false) {
            setOwed()
            emitScheduleRunEvent({ kind: 'sync-refused', code: 'host-unreadable', channel: 'content' })
            return { kind: 'read-failed', code: 'host-unreadable' }
        }
        // Every entry is prepared under the stricter of the limits the host holds and the ones this round leaves on it.
        const port = clampedPort(hostPort, state.caps)

        // 2. The arm sweep: revocations first, no preview before them.
        const runs = (id: string): DbRun | undefined => {
            const run = dbRuns.get(id)
            const armAt = state.views.get(id)?.armAt
            return run !== undefined && typeof armAt === 'number' && !run.paused && conversationUsable(run.raw) ? run : undefined
        }
        const eligible: DbRun[] = []
        const sweepNulls: string[] = []
        for (const id of sentIds()) {
            if (runs(id) === undefined) {
                sweepNulls.push(id)
            }
        }
        for (const id of dbRuns.keys()) {
            const run = runs(id)
            if (run !== undefined) {
                eligible.push(run)
            }
        }
        const sweepSwitchOff = state.switchOn === false && sentSwitchOn() !== false
        let sweepRefused = false
        if (sweepNulls.length > 0 || sweepSwitchOff) {
            const swept = await revoke(sweepSwitchOff ? { nulls: sweepNulls, switchOn: false } : { nulls: sweepNulls }, 'sweep')
            sweepRefused = swept.ok === false
        }

        // 3. Previews.
        const prepared = new Map<string, { entry: JsonObject, token: string }>()
        const finalRefusals: { id: string, reason: PrepareRefusal | 'prepare-threw' }[] = []
        let omitted = false
        for (const run of eligible) {
            const item: PrepareItem = { id: run.id, raw: run.raw }
            let result: Awaited<ReturnType<PrepareDueEntry>>
            try {
                result = await deps.prepare(item, { now: deps.now(), zone: deps.zone(), port })
            } catch {
                result = { ok: false, reason: 'prepare-threw' }
            }
            if (result.ok === true) {
                prepared.set(run.id, { entry: result.entry, token: result.token })
                reported.delete(run.id)
            } else if (result.transient === true) {
                omitted = true
            } else {
                finalRefusals.push({ id: run.id, reason: result.reason })
            }
        }
        const refusedNulls = finalRefusals.filter(({ id }) => sentToken(id) !== undefined).map(({ id }) => id)
        for (const { id, reason } of finalRefusals) {
            reportRefusal(id, reason)
        }
        for (const id of [...heldNulls]) {
            if (sentToken(id) === undefined) {
                heldNulls.delete(id)
            }
        }
        const candidates = [...new Set([...refusedNulls, ...heldNulls])]
        if (candidates.length > 0) {
            const claimed = await claimedAmong(hostPort, candidates)
            const releasable = claimed === null ? [] : candidates.filter((id) => !claimed.has(id))
            if (releasable.length > 0) {
                const revoked = await revoke({ nulls: releasable }, 'refusal')
                sweepRefused = sweepRefused || revoked.ok === false
                if (revoked.ok === true) {
                    releasable.forEach((id) => heldNulls.delete(id))
                }
            }
            if (releasable.length < candidates.length) {
                candidates.filter((id) => !releasable.includes(id)).forEach((id) => heldNulls.add(id))
                omitted = true
            }
        }

        // 4. Build and send. Each pass builds and queues in one synchronous step.
        for (let pass = 0; pass <= prepared.size + 1; pass++) {
            const moved = commandEpoch()
            if (moved.epoch !== startEpoch || moved.open > 0) {
                setOwed()
                if (moved.open === 0) {
                    queueRerun()
                }
                return { kind: 'discarded' }
            }
            const entries: Record<string, JsonObject> = {}
            const sentTokens = new Map<string, string>()
            for (const [id, { entry, token }] of prepared) {
                if (sentToken(id) !== token && invalidTokens.get(id) !== token) {
                    entries[id] = entry
                    sentTokens.set(id, token)
                }
            }
            const patch: ContentPatch = {}
            if (sentTokens.size > 0) {
                patch.entries = entries
            }
            if (state.switchOn && sentSwitchOn() !== true) {
                patch.switchOn = true
            }
            if (!capsAreSent(state.caps)) {
                patch.caps = state.caps
            }
            if (patch.entries === undefined && patch.switchOn === undefined && patch.caps === undefined) {
                return finish(false, omitted || sweepRefused, null)
            }
            // The gate is read again when the patch reaches the front of the writer chain, immediately before the host call: a
            // restore that sealed during the previews, or while the patch waited behind another write, must not see these entries.
            const answer = await sendContent(patch, gateOpen)
            if (answer.ok === true) {
                recordContentSent(patch, sentTokens)
                if (patch.switchOn === true) {
                    // The page's read of the switch is the host's; it must read again once the host holds the switch.
                    requestRescan()
                }
                sentTokens.forEach((_token, id) => heldNulls.delete(id))
                return finish(true, omitted || sweepRefused, answer.gen)
            }
            if (answer.code === GATED_CODE) {
                setOwed()
                return { kind: 'gated' }
            }
            if (answer.code === 'too-large' && patch.entries !== undefined && patch.caps !== undefined) {
                // The limits travel with the entries; a refused entry patch must not keep them off the host.
                const capsPatch: ContentPatch = { caps: patch.caps }
                const landed = await sendContent(capsPatch, gateOpen)
                if (landed.ok === true) {
                    recordContentSent(capsPatch, new Map())
                }
            }
            const rejected = answer.entry
            if (answer.code === 'invalid-entry' && rejected !== undefined && sentTokens.has(rejected)) {
                invalidTokens.set(rejected, sentTokens.get(rejected) as string)
                prepared.delete(rejected)
                reportRefusal(rejected, 'invalid-entry')
                if (sentToken(rejected) !== undefined) {
                    const claimed = await claimedAmong(hostPort, [rejected])
                    if (claimed !== null && !claimed.has(rejected)) {
                        const revoked = await revoke({ nulls: [rejected] }, 'invalid-entry')
                        sweepRefused = sweepRefused || revoked.ok === false
                        if (revoked.ok === false) {
                            // The id is neither refused nor rebuilt, so only the hold gets its null retried.
                            heldNulls.add(rejected)
                        }
                    } else {
                        heldNulls.add(rejected)
                        omitted = true
                    }
                }
                continue
            }
            setOwed()
            emitScheduleRunEvent({ kind: 'sync-refused', code: answer.code, channel: 'content' })
            return { kind: 'refused', code: answer.code }
        }
        setOwed()
        return { kind: 'refused', code: 'invalid-entry' }
    }

    /** Ends an accepted round (or an empty one): the owed flag follows what was omitted or refused. */
    function finish(sent: boolean, stillOwed: boolean, gen: number | null): ReconcileResult {
        if (stillOwed) {
            setOwed()
        } else {
            owedFlag = false
            clearBackoff()
            if (owedEventPending) {
                owedEventPending = false
                emitScheduleRunEvent({ kind: 'sync-owed-cleared' })
            }
        }
        return sent && gen !== null ? { kind: 'synced', gen, owed: stillOwed } : { kind: 'empty', owed: stillOwed }
    }

    function queueRerun(): void {
        void reconcileContent('command')
    }

    function launch(): Promise<ReconcileResult> {
        const promise = round().catch((error: unknown): ReconcileResult => {
            console.error('Schedules: A content round failed:', error)
            setOwed()
            return { kind: 'refused', code: 'round-threw' }
        })
        current = promise
        void promise.then((result) => {
            current = null
            // The runner start is released from the round's serialization and never awaited by it.
            if (result.kind === 'synced') {
                void deps.startRunner().catch((error: unknown) => {
                    console.error('Schedules: The scheduled runner did not start:', error)
                })
            }
            const next = queued
            if (next !== null) {
                queued = null
                void launch().then(next.resolve)
            }
        })
        return promise
    }

    /** `_trigger` names who asked, for the callers' own records; every trigger runs the same round. */
    function reconcileContent(_trigger: ReconcileTrigger): Promise<ReconcileResult> {
        if (current === null) {
            return launch()
        }
        // A caller during a round gets the result of a round that starts after its call.
        if (queued === null) {
            let resolve: (result: ReconcileResult) => void = () => { }
            const promise = new Promise<ReconcileResult>((done) => {
                resolve = done
            })
            queued = { promise, resolve }
        }
        return queued.promise
    }

    return {
        reconcileContent,
        async onHide() {
            const changed = deps.marks() !== roundMarks
            if (!owedFlag && !changed) {
                return null
            }
            owedEventPending = true
            emitScheduleRunEvent({ kind: 'sync-owed-at-hide', cause: owedFlag ? 'owed' : 'changed' })
            return await reconcileContent('hide')
        },
        owed: () => owedFlag,
        lastRoundMarks: () => roundMarks,
        dispose() {
            clearBackoff()
        },
    }
}
