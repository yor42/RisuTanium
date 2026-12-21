import {
    schedAck, schedListOutcomes, schedOutboxConsume, schedOutboxList, schedOutboxRead, type SchedAnswer, type SchedOutboxBytes,
    type SchedOutboxConsumed, type SchedOutboxPage, type SchedOutcomeRow,
} from 'src/ts/android/schedHost'
import type { StreamReplyBlob } from 'src/ts/nativeReply/blob'
import { bootBaselineStamp, type BaselineStamp } from 'src/ts/storage/store2/baselineStamp'
import { productionRunCommitDeps, saveAndWait, type RunCommitDeps } from 'src/ts/storage/commitWait'
import { restoreInProgress } from '../../../drive/restoreInProgress'
import { DBState } from '../../../stores.svelte'
import type { UsageSinkEntry } from '../../../usage/usageCapture'
import type { TokenUsage } from '../../../usage/usageTypes'
import type { RunSubject } from '../../chatOrigin'
import { readUtilityLimits } from '../conversations/conversationLimits'
import { readOnlyReason, type Conversation, type RecordPreset, type Turn } from '../conversations/conversationModel'
import { getSavedConversation, importScheduledPair, type WriteResult } from '../conversations/conversationStore'
import { addUsageTo, reloadOpenConversation, utilityCannotSave, utilityConversation } from '../utilityConversation.svelte'
import { utilityRunLive } from '../utilityRuns.svelte'
import type { IntakeCount, IntakeTrigger } from './scheduleHostLifecycle'
import { isReportable, type ScheduleOutcomeReport, type ScheduleRunState } from './scheduleLedger'
import { runIdsOf } from './scheduleList'
import { emitScheduleRunEvent, showReport, type ScheduleRunEvent } from './scheduleRunEvents'
import { scheduleStateSealed } from './scheduleState'
import { schedRecordKey } from './scheduleRecordKey'
import { attemptVerdict, type ListingState } from './scheduleVerdict'

/**
 * The intake: turns what the host stored while the page was away into conversation turns and acknowledges the host's rows.
 * It is one serialized chain with a re-run flag, started by the boot (once the probe is open) and by every visible event.
 *
 * One pass reads the host's unacknowledged terminal rows and every outbox record, and groups them by the occurrence
 * `(id, slot, slotAt)` read from each record's ticket blob, never by claim key. Per occurrence:
 * - deferred: no terminal row yet, or a record still being written. Nothing is consumed or acknowledged.
 * - held: a success record whose import is blocked (the conversation is gone, read-only, full or busy; the stamp is unknown or
 *   differs; the id is not a run item; the parse failed), or any record of the occurrence is unreadable (the host refuses to
 *   consume those, so the occurrence can never be fully consumed). Never consumed, never acknowledged; one `intake-held` event
 *   per page life.
 * - success: a V1 record that imports. Order: import in one synchronous stretch, a commit that covers it, consume the other
 *   records and the V1 record last, then acknowledge. A crash anywhere leaves the occurrence importable again (`exists`) or
 *   record-less, so the next pass converges without a second import or a second usage count.
 * - no-success: records, none a V1. Report, consume every record, acknowledge.
 * - record-less: a terminal row with no records. Report, acknowledge.
 *
 * A row's report is acknowledged only after a listener was told of it. A row that is not an outcome to tell (`done`, a claim) or
 * whose id the database holds no run item for is acknowledged unshown. A row whose report no listener took stays unacknowledged
 * and the occurrence is deferred, so the next pass (the report pass runs one when a listener attaches) offers it again; a report
 * already shown this page life counts as told. The success branch is unaffected: its import is the delivery.
 *
 * The intake is the only caller of `ack`.
 */

const RUN_STATES: readonly string[] = ['claimed', 'done', 'failed', 'skipped', 'missed']
const PAGE_LIMIT = 64
const RANGE_BYTES = 64 * 1024
const LISTING_STATES: readonly string[] = ['live', 'unreadable', 'terminal', 'incomplete', 'dead']

export interface IntakeHost {
    listOutcomes(): Promise<SchedAnswer<SchedOutcomeRow[]>>
    outboxList(cursor: string | null, limit: number | null): Promise<SchedAnswer<SchedOutboxPage>>
    outboxRead(key: string, offset: number, len: number): Promise<SchedAnswer<SchedOutboxBytes>>
    outboxConsume(key: string): Promise<SchedAnswer<SchedOutboxConsumed>>
    ack(claimKeys: readonly string[]): Promise<SchedAnswer<true>>
}

/** What the intake needs from the page; the production wiring is `productionIntakeSeams`, tests supply fakes. */
export interface IntakeSeams {
    host: IntakeHost
    now(): number
    commitDeps(): RunCommitDeps
    sealed(): boolean
    restoring(): boolean
    cannotSave(): 'stopped' | 'parked' | null
    /** The database root object; a swap of it between the reads and the import means the data was replaced. */
    root(): unknown
    stamp(): BaselineStamp
    /** The ids of the run items the database holds. */
    runIds(): ReadonlySet<string>
    saved(conversationId: string): Conversation | undefined
    busyOn(conversationId: string): boolean
    importPair(conversationId: string, user: Turn, assistant: Turn, preset: RecordPreset | null): WriteResult
    reload(conversationId: string): void
    addUsage(conversationId: string, entry: UsageSinkEntry): void
    replay(readRule: StreamReplyBlob['parse'], bytes: Uint8Array): Promise<{ modelText: string, usage: TokenUsage | null }>
    /** Offers a report to the page's listeners; true when a listener has been told of it (now or earlier this page life). */
    deliver(report: ScheduleOutcomeReport): boolean
    emit(event: ScheduleRunEvent): void
}

type JsonRecord = Record<string, unknown>

function isRecord(value: unknown): value is JsonRecord {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}

interface Listing {
    key: string
    state: ListingState
    blob: string | null
    outcome: string | null
    status: number | null
    detail: string | null
}

function readListing(item: JsonRecord): Listing | null {
    if (typeof item.key !== 'string' || typeof item.state !== 'string' || !LISTING_STATES.includes(item.state)) {
        return null
    }
    return {
        key: item.key,
        state: item.state as ListingState,
        blob: typeof item.blob === 'string' ? item.blob : null,
        outcome: typeof item.outcome === 'string' ? item.outcome : null,
        status: typeof item.status === 'number' ? item.status : null,
        detail: typeof item.detail === 'string' ? item.detail : null,
    }
}

/** The ticket blob the host wrote for one attempt (`SchedSender.blobOf`); only the occurrence members are required. */
interface SchedBlob {
    id: string
    slot: string
    slotAt: number
    conversationId: string | null
    stamp: string | null | undefined
    text: string | null
    preset: RecordPreset | null
    format: string | null
    readRule: unknown
}

function readBlob(text: string | null): SchedBlob | null {
    if (text === null) {
        return null
    }
    let parsed: unknown
    try {
        parsed = JSON.parse(text)
    } catch {
        return null
    }
    if (!isRecord(parsed) || parsed.kind !== 'sched' || parsed.v !== 1 || typeof parsed.id !== 'string' || parsed.id === ''
        || typeof parsed.slot !== 'string' || typeof parsed.slotAt !== 'number' || !Number.isFinite(parsed.slotAt)) {
        return null
    }
    const preset = isRecord(parsed.preset) && typeof parsed.preset.id === 'string' && typeof parsed.preset.name === 'string'
        ? { id: parsed.preset.id, name: parsed.preset.name }
        : null
    return {
        id: parsed.id,
        slot: parsed.slot,
        slotAt: parsed.slotAt,
        conversationId: typeof parsed.conversationId === 'string' ? parsed.conversationId : null,
        stamp: typeof parsed.stamp === 'string' ? parsed.stamp : parsed.stamp === null ? null : undefined,
        text: typeof parsed.text === 'string' ? parsed.text : null,
        preset,
        format: typeof parsed.format === 'string' ? parsed.format : null,
        readRule: parsed.readRule,
    }
}

const STREAM_KINDS: readonly string[] = ['openai-chat-stream', 'openai-responses-stream', 'anthropic-stream', 'gemini-stream']

function isStreamParse(value: unknown): value is StreamReplyBlob['parse'] {
    return isRecord(value) && typeof value.kind === 'string' && STREAM_KINDS.includes(value.kind)
}

interface Occurrence {
    id: string
    slot: string
    slotAt: number
    rows: SchedOutcomeRow[]
    records: Array<{ listing: Listing, blob: SchedBlob }>
    /** Listings with no readable blob whose record key is one of this occurrence's attempt keys. */
    unreadable: Listing[]
}

/** The host runs at most three attempts; the page derives a few more keys so a changed cap cannot unattach a record. */
const ATTEMPT_KEYS = 8

const occurrenceKey = (id: string, slot: string, slotAt: number): string => JSON.stringify([id, slot, slotAt])

function reportOf(row: SchedOutcomeRow): ScheduleOutcomeReport | null {
    if (!RUN_STATES.includes(row.state)) {
        return null
    }
    const report: ScheduleOutcomeReport = { id: row.id, slot: row.slot, slotAt: row.slotAt, state: row.state as ScheduleRunState, at: row.at }
    if (row.reason !== undefined) {
        report.reason = row.reason
    }
    return report
}

function decodeBase64(b64: string): Uint8Array | null {
    try {
        return Uint8Array.from(atob(b64), (char) => char.charCodeAt(0))
    } catch {
        return null
    }
}

async function readBody(host: IntakeHost, key: string): Promise<Uint8Array | null> {
    const chunks: Uint8Array[] = []
    let offset = 0
    let total = Number.POSITIVE_INFINITY
    while (offset < total) {
        const answer = await host.outboxRead(key, offset, RANGE_BYTES)
        if (answer.kind !== 'ok') {
            return null
        }
        total = answer.value.total
        const bytes = decodeBase64(answer.value.b64)
        if (bytes === null || (bytes.length === 0 && offset < total)) {
            return null
        }
        chunks.push(bytes)
        offset += bytes.length
    }
    const whole = new Uint8Array(chunks.reduce((sum, chunk) => sum + chunk.length, 0))
    let at = 0
    for (const chunk of chunks) {
        whole.set(chunk, at)
        at += chunk.length
    }
    return whole
}

const removedOrAbsent = (answer: SchedAnswer<SchedOutboxConsumed>): boolean =>
    answer.kind === 'ok' && (answer.value.result === 'removed' || answer.value.result === 'absent')

/**
 * What one occurrence's handling ended in. `counted` marks a reply the device holds outside the database, for the export's
 * count: a deferred occurrence is counted only from the two exits before any import (a readable record not yet settled, a
 * record still being written), a held one only when it refused before any write or could not be read. The acknowledgement's
 * deferral, a consume hold and `not-saved` follow an import or a settled occurrence, so the reply is in the database or never existed.
 */
type Outcome =
    | { kind: 'acked' }
    | { kind: 'deferred', counted: boolean }
    | { kind: 'held', reason: string, counted: 'held' | 'unreadable' | null }

export interface ScheduleIntake {
    /** Settles when the pass chain ends, with the final pass's count, or null when that pass could not list the host. */
    start(trigger: IntakeTrigger): Promise<IntakeCount | null>
    held(): number
    resetForTests(): void
}

type StaleListener = (ids: readonly string[]) => void
type SettledListener = () => void
const staleListeners = new Set<StaleListener>()
const settledListeners = new Set<SettledListener>()

/** Calls `fn` with the ids that rows or records name and the database holds no run item for, on every pass that finds any. Returns its unsubscribe. */
export function onStaleScheduleIds(fn: StaleListener): () => void {
    staleListeners.add(fn)
    return () => {
        staleListeners.delete(fn)
    }
}

/** Calls `fn` after a pass that acknowledged at least one row. Returns its unsubscribe. */
export function onIntakeSettled(fn: SettledListener): () => void {
    settledListeners.add(fn)
    return () => {
        settledListeners.delete(fn)
    }
}

function callAll<T extends unknown[]>(listeners: Set<(...args: T) => void>, what: string, ...args: T): void {
    for (const listener of [...listeners]) {
        try {
            listener(...args)
        } catch (error) {
            console.error(`Schedules: An ${what} subscriber failed:`, error)
        }
    }
}

export function createScheduleIntake(seams: IntakeSeams): ScheduleIntake {
    const announced = new Set<string>()
    let heldNow = 0
    let lastCount: IntakeCount | null = null
    let running: Promise<IntakeCount | null> | null = null
    let rerun = false
    /** The holds of the running pass that waited for a busy conversation; reset at the start of each pass. */
    let busyHolds = 0

    /** Why this occurrence's import is blocked right now, or null. Every check is synchronous, so the stretch can repeat it. */
    function blockedBy(blob: SchedBlob, root: unknown): { reason: string } | { conversationId: string, saved: Conversation } {
        if (seams.sealed()) {
            return { reason: 'sealed' }
        }
        if (seams.restoring()) {
            return { reason: 'restore' }
        }
        if (seams.root() !== root) {
            return { reason: 'root' }
        }
        if (seams.cannotSave() !== null) {
            return { reason: 'cannot-save' }
        }
        const stamp = seams.stamp()
        if (!stamp.known || blob.stamp === undefined || stamp.stamp !== blob.stamp) {
            return { reason: 'stamp' }
        }
        if (!seams.runIds().has(blob.id)) {
            return { reason: 'id' }
        }
        if (blob.conversationId === null || blob.text === null) {
            return { reason: 'parse' }
        }
        const saved = seams.saved(blob.conversationId)
        if (saved === undefined || readOnlyReason(saved) !== null || typeof saved.record.workspaceId === 'string') {
            return { reason: 'conversation' }
        }
        if (seams.busyOn(blob.conversationId)) {
            return { reason: 'busy' }
        }
        return { conversationId: blob.conversationId, saved }
    }

    function hold(occurrence: Occurrence, reason: string, counted: 'held' | 'unreadable' | null = 'held'): Outcome {
        const key = occurrenceKey(occurrence.id, occurrence.slot, occurrence.slotAt)
        if (reason === 'busy') {
            busyHolds += 1
        }
        if (!announced.has(key)) {
            announced.add(key)
            seams.emit({ kind: 'intake-held', id: occurrence.id, slot: occurrence.slot, slotAt: occurrence.slotAt, reason })
        }
        return { kind: 'held', reason, counted }
    }

    async function consumeAll(keys: readonly string[]): Promise<boolean> {
        for (const key of keys) {
            if (!removedOrAbsent(await seams.host.outboxConsume(key))) {
                return false
            }
        }
        return true
    }

    async function ack(occurrence: Occurrence): Promise<Outcome> {
        const answer = await seams.host.ack(occurrence.rows.map((row) => row.claimKey))
        return answer.kind === 'ok' ? { kind: 'acked' } : { kind: 'deferred', counted: false }
    }

    /** Offers each row's report and returns the claim keys that may be acknowledged: told, not an outcome to tell, or of a deleted run. */
    function offerReports(occurrence: Occurrence): string[] {
        const runIds = seams.runIds()
        const settled: string[] = []
        for (const row of occurrence.rows) {
            const report = reportOf(row)
            if (report === null || !isReportable(report.state) || !runIds.has(report.id) || seams.deliver(report)) {
                settled.push(row.claimKey)
            }
        }
        return settled
    }

    /** Acknowledges the settled rows; the occurrence is acked only when every row was, and deferred (uncounted) while a report is withheld. */
    async function ackSettled(occurrence: Occurrence, settled: readonly string[]): Promise<Outcome> {
        if (settled.length === 0) {
            return { kind: 'deferred', counted: false }
        }
        const answer = await seams.host.ack(settled)
        return answer.kind === 'ok' && settled.length === occurrence.rows.length ? { kind: 'acked' } : { kind: 'deferred', counted: false }
    }

    async function importOccurrence(occurrence: Occurrence, successKey: string, blob: SchedBlob, others: readonly string[]): Promise<Outcome> {
        const root = seams.root()
        const early = blockedBy(blob, root)
        if ('reason' in early) {
            return hold(occurrence, early.reason)
        }
        if (!isStreamParse(blob.readRule)) {
            return hold(occurrence, 'parse')
        }
        const body = await readBody(seams.host, successKey)
        if (body === null) {
            return hold(occurrence, 'parse')
        }
        let replayed: { modelText: string, usage: TokenUsage | null }
        try {
            replayed = await seams.replay(blob.readRule, body)
        } catch {
            return hold(occurrence, 'parse')
        }
        if (replayed.modelText === '') {
            return hold(occurrence, 'parse')
        }
        const deps = seams.commitDeps()
        // The synchronous stretch: nothing here awaits, so the checks and the import see one state of the page.
        const stretch = ((): { reason: string } | { wrote: boolean, before: number } => {
            const decision = blockedBy(blob, root)
            if ('reason' in decision) {
                return decision
            }
            const before = deps.getMarkCount()
            const user: Turn = { id: `${successKey}/u`, role: 'user', content: blob.text ?? '', at: occurrence.slotAt, sched: { id: occurrence.id, slot: occurrence.slot } }
            const assistant: Turn = { id: `${successKey}/a`, role: 'assistant', content: replayed.modelText, at: seams.now(), state: 'done' }
            const written = seams.importPair(decision.conversationId, user, assistant, blob.preset)
            if (written.ok === false && written.reason !== 'exists') {
                return { reason: written.reason === 'absent' ? 'conversation' : 'full' }
            }
            seams.reload(decision.conversationId)
            // An `exists` answer wrote nothing: its usage was counted by the pass that wrote it.
            if (written.ok && replayed.usage !== null) {
                seams.addUsage(decision.conversationId, { modelKey: blob.format ?? 'scheduled', reported: replayed.usage, estimated: null })
            }
            return { wrote: written.ok, before }
        })()
        if ('reason' in stretch) {
            return hold(occurrence, stretch.reason)
        }
        // After an `exists` the save request adds a mark of its own, so a commit past `count - 1` covers the earlier write too;
        // `no-mark` (no live save loop) is never coverage. The target conversation is not re-checked for a skipped save item:
        // only the page cap skips a conversation and the writer refuses that case before it writes.
        const before = stretch.wrote ? stretch.before : Math.max(0, deps.getMarkCount() - 1)
        const exit = await saveAndWait(deps, before, new AbortController().signal)
        if (exit !== 'covered' || seams.cannotSave() !== null) {
            return hold(occurrence, 'not-saved', null)
        }
        if (!await consumeAll([...others, successKey])) {
            return hold(occurrence, 'consume', null)
        }
        return await ack(occurrence)
    }

    async function handle(occurrence: Occurrence): Promise<Outcome> {
        if (occurrence.rows.length === 0) {
            return { kind: 'deferred', counted: true }
        }
        const verdicts = occurrence.records.map(({ listing, blob }) => ({
            listing,
            blob,
            verdict: attemptVerdict({ state: listing.state, outcome: listing.outcome, status: listing.status, detail: listing.detail, reason: null }),
        }))
        if (verdicts.some((entry) => entry.listing.state === 'live')) {
            return { kind: 'deferred', counted: true }
        }
        if (occurrence.unreadable.length > 0 || verdicts.some((entry) => entry.verdict.cls === 'held')) {
            return hold(occurrence, 'unreadable', 'unreadable')
        }
        const success = verdicts.find((entry) => entry.verdict.cls === 'success')
        if (success !== undefined) {
            const others = verdicts.filter((entry) => entry !== success).map((entry) => entry.listing.key)
            return await importOccurrence(occurrence, success.listing.key, success.blob, others)
        }
        const settled = offerReports(occurrence)
        if (!await consumeAll(verdicts.map((entry) => entry.listing.key))) {
            return hold(occurrence, 'consume', null)
        }
        return await ackSettled(occurrence, settled)
    }

    async function listAllRecords(): Promise<Listing[] | null> {
        const listings: Listing[] = []
        let cursor: string | null = null
        for (;;) {
            const page: SchedAnswer<SchedOutboxPage> = await seams.host.outboxList(cursor, PAGE_LIMIT)
            if (page.kind !== 'ok') {
                return null
            }
            for (const item of page.value.items) {
                const listing = readListing(item)
                if (listing === null) {
                    return null
                }
                listings.push(listing)
            }
            if (page.value.next === null) {
                return listings
            }
            cursor = page.value.next
        }
    }

    async function pass(): Promise<void> {
        // A pass that returns early leaves no count: the caller must not read the previous pass's count as this one's.
        lastCount = null
        busyHolds = 0
        const outcomes = await seams.host.listOutcomes()
        if (outcomes.kind !== 'ok') {
            return
        }
        const listings = await listAllRecords()
        if (listings === null) {
            return
        }
        const occurrences = new Map<string, Occurrence>()
        const place = (id: string, slot: string, slotAt: number): Occurrence => {
            const key = occurrenceKey(id, slot, slotAt)
            let occurrence = occurrences.get(key)
            if (occurrence === undefined) {
                occurrence = { id, slot, slotAt, rows: [], records: [], unreadable: [] }
                occurrences.set(key, occurrence)
            }
            return occurrence
        }
        for (const row of outcomes.value) {
            place(row.id, row.slot, row.slotAt).rows.push(row)
        }
        // The host lists an unreadable record with no blob, so its occurrence is found by the deterministic record key of each
        // attempt of an occurrence that has rows. Such a record holds its occurrence; it is never read as record-less.
        const attemptKeys = new Map<string, Occurrence>()
        for (const occurrence of occurrences.values()) {
            for (let attempt = 1; attempt <= ATTEMPT_KEYS; attempt++) {
                attemptKeys.set(schedRecordKey(occurrence.id, occurrence.slot, occurrence.slotAt, attempt), occurrence)
            }
        }
        // A record whose blob names no occurrence can be neither imported nor consumed; it stays and counts as held.
        let strays = 0
        for (const listing of listings) {
            const blob = readBlob(listing.blob)
            if (blob === null) {
                const owner = attemptKeys.get(listing.key)
                if (owner === undefined) {
                    strays += 1
                } else {
                    owner.unreadable.push(listing)
                }
                continue
            }
            place(blob.id, blob.slot, blob.slotAt).records.push({ listing, blob })
        }
        const runIds = seams.runIds()
        const stale = new Set<string>()
        const heldKeys = new Set<string>()
        const count: IntakeCount = { held: 0, deferred: 0, unreadable: strays }
        let acked = 0
        for (const occurrence of [...occurrences.values()].sort((a, b) => a.slotAt - b.slotAt)) {
            if (!runIds.has(occurrence.id)) {
                stale.add(occurrence.id)
            }
            const outcome = await handle(occurrence)
            if (outcome.kind === 'acked') {
                acked += 1
            } else if (outcome.kind === 'held') {
                heldKeys.add(occurrenceKey(occurrence.id, occurrence.slot, occurrence.slotAt))
                if (outcome.counted !== null) {
                    count[outcome.counted] += 1
                }
            } else if (outcome.counted) {
                count.deferred += 1
            }
        }
        heldNow = heldKeys.size + strays
        if (busyHolds > 0) {
            count.busy = busyHolds
        }
        lastCount = count
        if (stale.size > 0) {
            callAll(staleListeners, 'stale-id', [...stale])
        }
        if (acked > 0) {
            callAll(settledListeners, 'intake-settled')
        }
    }

    return {
        start(_trigger: IntakeTrigger): Promise<IntakeCount | null> {
            if (running !== null) {
                rerun = true
                return running
            }
            running = (async (): Promise<IntakeCount | null> => {
                try {
                    do {
                        rerun = false
                        await pass()
                    } while (rerun)
                    return lastCount
                } finally {
                    running = null
                }
            })()
            return running
        },
        held: () => heldNow,
        resetForTests(): void {
            announced.clear()
            heldNow = 0
            lastCount = null
            running = null
            rerun = false
            busyHolds = 0
        },
    }
}

const INERT_SUBJECT: RunSubject = {
    origin: { chaId: '', chatId: '' },
    resolve: () => null,
    status: () => 'gone',
    memberStatus: () => null,
    mark: () => { },
}

/**
 * Reads a finished stream body the way the live request would have, under the rule the host recorded in the ticket. Gemini
 * signatures are dropped (the page runner saves none) and the usage the stream reported comes back for the conversation.
 */
export async function replayScheduledBody(readRule: StreamReplyBlob['parse'], bytes: Uint8Array): Promise<{ modelText: string, usage: TokenUsage | null }> {
    const [{ replayStreamRecord }, { createUsageMeter }] = await Promise.all([
        import('src/ts/nativeReply/streamReplay'),
        import('src/ts/usage/usageMeter'),
    ])
    const meter = createUsageMeter()
    // The replay reads only the blob's parse rule; the rest of a chat reply's blob has no scheduled-run counterpart.
    const { modelText } = await replayStreamRecord({ parse: readRule } as StreamReplyBlob, bytes, true, INERT_SUBJECT, meter)
    return { modelText, usage: meter.reported() }
}

/** The production `deliver` seam: true when a listener has been told of the report, now or earlier this page life. */
export function deliverForIntake(report: ScheduleOutcomeReport): boolean {
    const shown = showReport(report)
    return shown === 'shown' || shown === 'already'
}

function productionIntakeSeams(): IntakeSeams {
    return {
        host: {
            listOutcomes: schedListOutcomes,
            outboxList: schedOutboxList,
            outboxRead: schedOutboxRead,
            outboxConsume: schedOutboxConsume,
            ack: schedAck,
        },
        now: () => Date.now(),
        commitDeps: productionRunCommitDeps,
        sealed: scheduleStateSealed,
        restoring: restoreInProgress,
        cannotSave: utilityCannotSave,
        root: () => DBState.db,
        stamp: bootBaselineStamp,
        runIds: () => runIdsOf(DBState.db),
        saved: getSavedConversation,
        busyOn: (conversationId) => utilityRunLive(conversationId)
            || (utilityConversation.conversationId === conversationId && (utilityConversation.preparing || utilityConversation.runId !== null)),
        importPair: (conversationId, user, assistant, preset) =>
            importScheduledPair(conversationId, user, assistant, preset, readUtilityLimits(DBState.db).turnBytes),
        reload: reloadOpenConversation,
        addUsage: addUsageTo,
        replay: replayScheduledBody,

        deliver: deliverForIntake,
        emit: (event) => {
            emitScheduleRunEvent(event)
        },
    }
}

let production: ScheduleIntake | null = null

function productionIntake(): ScheduleIntake {
    production ??= createScheduleIntake(productionIntakeSeams())
    return production
}

/** The intake's entry: one pass (or the re-run of a pass already running) that settles when the chain ends. */
export function startScheduleIntake(trigger: IntakeTrigger): Promise<IntakeCount | null> {
    return productionIntake().start(trigger)
}

/** Forgets the production intake and the subscribers between tests. */
export function resetScheduleIntakeForTests(): void {
    production?.resetForTests()
    production = null
    staleListeners.clear()
    settledListeners.clear()
}