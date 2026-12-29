import {
    schedAck, schedListOutcomes, schedOutboxConsume, schedOutboxList, schedOutboxRead, type SchedAnswer, type SchedOutboxBytes,
    type SchedOutboxConsumed, type SchedOutboxPage, type SchedOutcomeRow,
} from 'src/ts/android/schedHost'
import type { StreamReplyBlob } from 'src/ts/nativeReply/blob'
import { bootBaselineStamp, type BaselineStamp } from 'src/ts/storage/store2/baselineStamp'
import { productionRunCommitDeps, saveAndWait, type RunCommitDeps } from 'src/ts/storage/commitWait'
import { restoreInProgress } from '../../../drive/restoreInProgress'
import { escapeBidiControls } from '../../mcp/bidiEscape'
import { DBState } from '../../../stores.svelte'
import type { UsageSinkEntry } from '../../../usage/usageCapture'
import type { TokenUsage } from '../../../usage/usageTypes'
import type { RunSubject } from '../../chatOrigin'
import { isUnfinishedStopReason } from '../../request/finishReason'
import { readUtilityLimits } from '../conversations/conversationLimits'
import { readOnlyReason, STEP_SUMMARY_MAX, STEPS_MAX, type Conversation, type RecordPreset, type Step, type Turn } from '../conversations/conversationModel'
import { getSavedConversation, importScheduledPair, type WriteResult } from '../conversations/conversationStore'
import { addUsageTo, reloadOpenConversation, utilityCannotSave, utilityConversation } from '../utilityConversation.svelte'
import { utilityRunLive } from '../utilityRuns.svelte'
import type { PausedCallOutcome } from './pausedCall'
import type { IntakeCount, IntakeTrigger } from './scheduleHostLifecycle'
import { recordHostFailureInStateFile, type HostFailedRun, type HostFailureResult } from './scheduleClaimPort'
import { isReportable, type ScheduleOutcomeReport, type ScheduleRunState } from './scheduleLedger'
import { runIdsOf } from './scheduleList'
import { emitScheduleRunEvent, requestReportDrain, showReport, type ScheduleRunEvent } from './scheduleRunEvents'
import { scheduleStateSealed } from './scheduleState'
import { schedRecordKey } from './scheduleRecordKey'
import { readExternalMember } from './schedExternal'
import { fitTurnSteps, readStepsMember } from './schedSteps'
import { clipToolName, TOOL_NAME_MAX } from './schedTools'
import { attemptVerdict, type ListingState } from './scheduleVerdict'

/**
 * The intake: turns what the host stored while the page was away into conversation turns and acknowledges the host's rows.
 * It is one serialized chain with a re-run flag, started by the boot (once the probe is open) and by every visible event.
 *
 * One pass reads the host's unacknowledged terminal rows and every outbox record, and groups them by the occurrence
 * `(id, slot, slotAt)` read from each record's ticket blob, never by claim key. Per occurrence:
 * - deferred: no terminal row yet, or a record still being written. Nothing is consumed or acknowledged.
 * - held: a success record whose import is blocked (the conversation is gone, read-only, full or busy; the stamp is unknown or
 *   differs; the id is not a run item; the parse failed; a record with no text that is not the landing record of a waiting
 *   call), or any record of the occurrence is unreadable (the host refuses to
 *   consume those, so the occurrence can never be fully consumed). Never consumed, never acknowledged; one `intake-held` event
 *   per page life.
 * - failed reply: a success record whose replayed body says the reply broke off with a server error. Nothing is imported; each
 *   `done` row is written to the state file as failed, then every record is consumed and the rows acknowledged. A write that
 *   is refused holds the occurrence, so a record is never consumed before its failure is durable.
 * - unfinished reply: a replay whose stop reason says the provider ended the reply while it waited for a further request.
 *   With text it imports as a success record whose reply is stored `stopped`; with blank text it goes the way of a failed reply.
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
 * The landing record of a waiting call (`paused-call`) is a success record with no text and a `call` member: it imports as a
 * reply with one step and no content. It names the tool and the file path only, never the arguments of the call.
 * The record of a run that was asked and went on also needs `paused-run`: it may carry a reply, the calls asked before its own
 * (`earlier`) and why there is no reply (`call.noReply`). Without a reply it is also offered to the listeners as a failed run,
 * after the save and before the record is consumed.
 *
 * The `steps` member of a success record is stored on the reply, rebuilt; after the asked calls of a paused run, which are then
 * marked `asked`. Steps give way to the reply text, and a member that cannot be read never costs the reply.
 *
 * The intake is the only caller of `ack`.
 */

const RUN_STATES: readonly string[] = ['claimed', 'done', 'failed', 'skipped', 'missed']
const PAGE_LIMIT = 64
const RANGE_BYTES = 64 * 1024
const LISTING_STATES: readonly string[] = ['live', 'unreadable', 'terminal', 'incomplete', 'dead']
/** The token of the landing record of a waiting call. */
const PAUSED_CALL_NEED = 'paused-call'
/** The token of the landing record of a waiting call whose run went on. */
const PAUSED_RUN_NEED = 'paused-run'
/** The most calls asked before the last one a record names. */
const EARLIER_CALLS_MAX = 2
/** The `needs` tokens this build reads; a record that needs another is kept unread. */
const KNOWN_NEEDS: readonly string[] = ['tool-outcomes', 'external-transfer', PAUSED_CALL_NEED, PAUSED_RUN_NEED]
const CALL_OUTCOMES: readonly PausedCallOutcome[] = ['ran', 'denied', 'refused', 'stopped', 'error']
/** A reason is a short token the reader words; free text is not one. */
const CALL_REASON = /^[a-z][a-z0-9-]{0,63}$/
const REPORT_KIND = 'exception-report'

export const needsUnknown = (listing: { needs: readonly unknown[] | null }): boolean =>
    listing.needs !== null && listing.needs.some((token) => typeof token !== 'string' || !KNOWN_NEEDS.includes(token))

/**
 * `failed`: the stored body says the reply broke off with a server error. `unfinished`: the provider ended the reply before it
 * was finished.
 */
export type IntakeReplay = { modelText: string, usage: TokenUsage | null, failed?: boolean, unfinished?: boolean }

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
    /** `askedCalls` is how many of the reply's first steps are calls the run asked about. */
    importPair(conversationId: string, user: Turn, assistant: Turn, preset: RecordPreset | null, askedCalls: number): WriteResult
    reload(conversationId: string): void
    addUsage(conversationId: string, entry: UsageSinkEntry): void
    replay(readRule: IntakeReadRule, bytes: Uint8Array): Promise<IntakeReplay>
    /** Writes that a run the host stored as done has failed. Absent: such an occurrence is held, never consumed. */
    recordFailedRun?(run: HostFailedRun): Promise<HostFailureResult>
    /** Offers a report to the page's listeners; true when a listener has been told of it (now or earlier this page life). */
    deliver(report: ScheduleOutcomeReport): boolean
    emit(event: ScheduleRunEvent): void
    /** Whether the ticket's read rule is one this host replays. Absent: the four stream kinds (Android). Node: `node-text` v1 only. */
    acceptsReadRule?(rule: unknown): rule is IntakeReadRule
    /**
     * Runs after the covered commit and before the record is consumed (I-11); a rejection holds the occurrence (`after-import`).
     * Absent: nothing runs.
     */
    afterImport?(key: string, blob: IntakeBlob): Promise<void> | void
    /**
     * Shows the report of an `exception-report` record (Node only), before the record is consumed; a rejection holds the occurrence
     * (`after-import`). Absent: such a record is held, never consumed.
     */
    onRecordReport?(key: string, blob: IntakeBlob): Promise<void> | void
    /**
     * Dead discard (Node only; absent on Android, where a held record stays held). Runs `judge` synchronously under the write
     * lock only while the page's tree is proven the store's current tree; `{ current: false }` otherwise.
     */
    proveDead?<T>(judge: () => T): Promise<{ current: true, value: T } | { current: false }>
    /** What of the occurrence is gone: the schedule (list readable, no entry of that id) or the conversation (tombstoned or absent from the list); null otherwise. */
    goneOf?(blob: IntakeBlob): 'schedule' | 'conversation' | null
    /** Tells the person one discarded reply; called at most once per occurrence per page life, before the record is consumed. */
    discardDead?(notice: { id: string, slot: string, slotAt: number, gone: 'schedule' | 'conversation' }): void
    /** Tells the person that an imported reply came without the report on its servers, because that report could not be read. */
    summaryUnreadable?(): void
}

/** The Node runner's read rule: the body is the reply text as UTF-8 and `usage` the run's token usage over all its attempts. */
export interface NodeTextRule {
    kind: 'node-text'
    v: 1
    usage: TokenUsage | null
}

export type IntakeReadRule = StreamReplyBlob['parse'] | NodeTextRule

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
    /** The header's `needs` list (Node records); null when the listing carries none (every Android listing). */
    needs: readonly unknown[] | null
    /** The header's `kind` (Node records: `reply` or `exception-report`); null when the listing carries none (every Android listing). */
    kind: string | null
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
        needs: Array.isArray(item.needs) ? item.needs : null,
        kind: typeof item.kind === 'string' ? item.kind : null,
    }
}

/** The ticket blob the host wrote for one attempt (`SchedSender.blobOf`); only the occurrence members are required. */
export interface IntakeBlob {
    id: string
    slot: string
    slotAt: number
    conversationId: string | null
    stamp: string | null | undefined
    text: string | null
    preset: RecordPreset | null
    format: string | null
    readRule: unknown
    /** The record's `tools` member, opaque here (a boundary value the report reader narrows). Present only when the blob carries it. */
    tools?: unknown
    /** The record's `external` member, opaque here (`readExternalMember` rebuilds it). Present only when the blob carries it. */
    external?: unknown
    /** The record's `steps` member, opaque here (`readStepsMember` rebuilds it). Present only when the blob carries it. */
    steps?: unknown
    /** The provider ended the reply before it was finished. Only a Node record says so; a stored stream says it in its body. */
    unfinished?: true
    /** The checked `call` of the landing record of a waiting call. Present only when the blob carries one that reads whole. */
    call?: PausedCallMember
    /** The record's `earlier` member and `call.noReply`, unchecked; read only for a record that needs `paused-run`. */
    earlier?: unknown
    noReply?: unknown
}

/** What a landing record says of its waiting call. */
export interface PausedCallMember {
    name: string
    summary: string
    outcome: PausedCallOutcome
    reason?: string
}

const isCallOutcome = (value: unknown): value is PausedCallOutcome => CALL_OUTCOMES.some((outcome) => outcome === value)

/**
 * The `call` of a blob, rebuilt member by member with the text cleaned as the builder writes it, or null when any member is
 * missing, of another type, over the builder's limit or unknown in value.
 */
function readCall(value: unknown): PausedCallMember | null {
    if (!isRecord(value)) {
        return null
    }
    const { name, summary, outcome, reason } = value
    if (typeof name !== 'string' || Array.from(name).length > TOOL_NAME_MAX
        || typeof summary !== 'string' || Array.from(summary).length > STEP_SUMMARY_MAX
        || !isCallOutcome(outcome)
        || (reason !== undefined && (typeof reason !== 'string' || !CALL_REASON.test(reason)))) {
        return null
    }
    const shown = clipToolName(name)
    if (shown === '') {
        return null
    }
    return { name: shown, summary: escapeBidiControls(summary.replace(/[\u0000-\u001F]/g, '')), outcome, ...(typeof reason === 'string' ? { reason } : {}) }
}

type SchedBlob = IntakeBlob

export function readBlob(text: string | null): SchedBlob | null {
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
    const blob: SchedBlob = {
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
    if (Object.hasOwn(parsed, 'tools')) {
        blob.tools = parsed.tools
    }
    if (Object.hasOwn(parsed, 'external')) {
        blob.external = parsed.external
    }
    if (Object.hasOwn(parsed, 'steps')) {
        blob.steps = parsed.steps
    }
    if (Object.hasOwn(parsed, 'unfinished') && parsed.unfinished === true) {
        blob.unfinished = true
    }
    const call = Object.hasOwn(parsed, 'call') ? readCall(parsed.call) : null
    if (call !== null) {
        blob.call = call
    }
    if (Object.hasOwn(parsed, 'earlier')) {
        blob.earlier = parsed.earlier
    }
    if (isRecord(parsed.call) && Object.hasOwn(parsed.call, 'noReply')) {
        blob.noReply = parsed.call.noReply
    }
    return blob
}

/**
 * The steps of the record of a run that went on, the earlier calls first, or null when the record does not read whole: no
 * readable call, `earlier` or `noReply` of another shape, or a change that ran with neither a reply nor a reason for none.
 */
export function runStepsOf(blob: SchedBlob, text: string): Step[] | null {
    const { call, earlier, noReply } = blob
    if (call === undefined || (noReply !== undefined && (typeof noReply !== 'string' || !CALL_REASON.test(noReply)))
        || (text === '' && call.outcome === 'ran' && noReply === undefined)) {
        return null
    }
    const steps: Step[] = []
    if (earlier !== undefined) {
        if (!Array.isArray(earlier) || earlier.length < 1 || earlier.length > EARLIER_CALLS_MAX) {
            return null
        }
        for (const each of earlier as unknown[]) {
            const read = readCall(each)
            if (read === null) {
                return null
            }
            steps.push({ ...read })
        }
    }
    steps.push({ ...call, ...(noReply === undefined ? {} : { noReply }) })
    return steps
}

/**
 * The user and assistant turns a success record becomes, under the ids derived from its key: `text` is the reply and `at` the
 * assistant turn's time. `asked` holds the calls the run asked about (`runStepsOf`, or the call of a landing record); they
 * stay first and are marked when the record has other steps or a count, within `STEPS_MAX` rows in all. A reply that `unfinished`
 * or the record calls unfinished is stored as stopped.
 */
export function scheduledPairOf(key: string, blob: SchedBlob, text: string, at: number, asked: Step[] | null = null, unfinished = false): { user: Turn, assistant: Turn } {
    // What went to the picked servers is saved on the reply, rebuilt; one that cannot be read never costs the reply.
    const summary = blob.external === undefined ? null : readExternalMember(blob.external)
    const kept = blob.steps === undefined ? null : readStepsMember(blob.steps)
    let steps: Step[] = kept?.rows ?? []
    let omitted = kept?.omitted ?? 0
    if (asked !== null) {
        const marked = steps.length > 0 || omitted > 0
        const others = steps.slice(0, STEPS_MAX - asked.length)
        omitted += steps.length - others.length
        steps = [...asked.map((step) => (marked ? { ...step, asked: true } : step)), ...others]
    }
    const user: Turn = { id: `${key}/u`, role: 'user', content: blob.text ?? '', at: blob.slotAt, sched: { id: blob.id, slot: blob.slot } }
    const assistant: Turn = {
        id: `${key}/a`, role: 'assistant', content: text, at, state: unfinished || blob.unfinished === true ? 'stopped' : 'done',
        ...(summary === null ? {} : { external: summary }),
        ...(steps.length === 0 ? {} : { steps }),
        ...(omitted === 0 ? {} : { stepsOmitted: omitted }),
    }
    return { user, assistant }
}

/** The failure reasons a listener has own words for, or stays silent for; every other end of a run reads as a failure. */
export function failureReasonOf(noReply: unknown): string | undefined {
    switch (noReply) {
        case 'rounds': return 'rounds'
        case 'cap-tokens': return 'cap-tokens'
        case 'stopped': return 'stopped'
        case 'tool-errors': return 'tool errors'
        default: return undefined
    }
}

const STREAM_KINDS: readonly string[] = ['openai-chat-stream', 'openai-responses-stream', 'anthropic-stream', 'gemini-stream']

function isStreamParse(value: unknown): value is StreamReplyBlob['parse'] {
    return isRecord(value) && typeof value.kind === 'string' && STREAM_KINDS.includes(value.kind)
}

function isTokenUsage(value: unknown): value is TokenUsage {
    return isRecord(value) && ['input', 'output', 'cacheRead', 'cacheWrite'].every((member) => typeof value[member] === 'number' && Number.isFinite(value[member]))
}

/** The Node host's read rule: `node-text` v1 with `usage` null or a full token usage; nothing else is replayed. */
export function isNodeTextRule(value: unknown): value is NodeTextRule {
    return isRecord(value) && value.kind === 'node-text' && value.v === 1 && (value.usage === null || isTokenUsage(value.usage))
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

export async function readBody(host: Pick<IntakeHost, 'outboxRead'>, key: string): Promise<Uint8Array | null> {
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
    /** The occurrences whose discard notice was shown this page life. */
    const noticed = new Set<string>()
    let heldNow = 0
    let lastCount: IntakeCount | null = null
    let running: Promise<IntakeCount | null> | null = null
    let rerun = false
    /** The holds of the running pass that waited for a busy conversation; reset at the start of each pass. */
    let busyHolds = 0

    /** The read rule when this host replays it: the seam's answer, or the four stream kinds when the host gives no seam. */
    function acceptedReadRule(value: unknown): IntakeReadRule | null {
        if (seams.acceptsReadRule !== undefined) {
            return seams.acceptsReadRule(value) ? value : null
        }
        return isStreamParse(value) ? value : null
    }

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

    /**
     * What of the occurrence is gone, judged synchronously: the page-state checks of an import are repeated first (a restore that
     * has begun, a replaced root, a page that cannot save, an unknown or different stamp stop the record before anything is read),
     * then the host seam names the gone schedule or conversation. Null is not dead.
     */
    function deadOf(blob: SchedBlob, root: unknown): 'schedule' | 'conversation' | null {
        if (seams.sealed() || seams.restoring() || seams.root() !== root || seams.cannotSave() !== null) {
            return null
        }
        const stamp = seams.stamp()
        if (!stamp.known || blob.stamp === undefined || stamp.stamp !== blob.stamp) {
            return null
        }
        return seams.goneOf?.(blob) ?? null
    }

    /**
     * The Node-only dead discard of a record whose schedule or conversation is gone. The unlocked pass runs first and holds
     * unless it answers dead; only then does the proof run `deadOf` again under the write lock, and only that locked answer
     * counts. Not proven current, a lock not taken in time or a locked answer that is not dead holds the record: no notice,
     * nothing consumed. On dead: one notice per occurrence per page life, then the consume, then the acknowledgement; a failed
     * consume is retried by the next pass without a second notice.
     */
    async function discardIfDead(occurrence: Occurrence, blob: SchedBlob, root: unknown, others: readonly string[], successKey: string, heldReason: string): Promise<Outcome> {
        const prove = seams.proveDead
        if (prove === undefined || seams.discardDead === undefined || seams.goneOf === undefined || deadOf(blob, root) === null) {
            return hold(occurrence, heldReason)
        }
        const proof = await prove.call(seams, () => deadOf(blob, root))
        if (!proof.current || proof.value === null) {
            return hold(occurrence, heldReason)
        }
        const key = occurrenceKey(occurrence.id, occurrence.slot, occurrence.slotAt)
        if (!noticed.has(key)) {
            noticed.add(key)
            seams.discardDead({ id: occurrence.id, slot: occurrence.slot, slotAt: occurrence.slotAt, gone: proof.value })
        }
        if (!await consumeAll([...others, successKey])) {
            return hold(occurrence, 'consume', null)
        }
        return await ack(occurrence)
    }

    /** The reply broke off with a server error: its text is dropped, and the records go only once the failure is durable. */
    async function failOccurrence(occurrence: Occurrence, keys: readonly string[]): Promise<Outcome> {
        const record = seams.recordFailedRun
        if (record === undefined) {
            return hold(occurrence, 'parse')
        }
        let wrote = false
        for (const row of occurrence.rows) {
            if (row.state !== 'done') {
                continue
            }
            const written = await record({ id: row.id, slot: row.slot, slotAt: row.slotAt, at: row.at })
            if (written.ok === false) {
                return hold(occurrence, written.reason === 'sealed' ? 'sealed' : 'not-saved', null)
            }
            wrote ||= written.wrote
            for (const report of written.reports) {
                seams.deliver(report)
            }
        }
        if (wrote) {
            void requestReportDrain([occurrence.id])
        }
        const settled = offerReports(occurrence)
        if (!await consumeAll(keys)) {
            return hold(occurrence, 'consume', null)
        }
        return await ackSettled(occurrence, settled)
    }

    async function importOccurrence(occurrence: Occurrence, listing: Listing, blob: SchedBlob, others: readonly string[]): Promise<Outcome> {
        const successKey = listing.key
        const root = seams.root()
        const early = blockedBy(blob, root)
        if ('reason' in early) {
            if (early.reason === 'id' || early.reason === 'conversation') {
                return await discardIfDead(occurrence, blob, root, others, successKey, early.reason)
            }
            return hold(occurrence, early.reason)
        }
        const readRule = acceptedReadRule(blob.readRule)
        if (readRule === null) {
            return hold(occurrence, 'parse')
        }
        const body = await readBody(seams.host, successKey)
        if (body === null) {
            return hold(occurrence, 'parse')
        }
        let replayed: IntakeReplay
        try {
            replayed = await seams.replay(readRule, body)
        } catch {
            return hold(occurrence, 'parse')
        }
        // Ahead of the text checks: an error with no text before it is a failed run too, not an unreadable body.
        // A reply left unfinished before any words is a failed run as well.
        if (replayed.failed === true || (replayed.unfinished === true && replayed.modelText.trim() === '')) {
            return await failOccurrence(occurrence, [...others, successKey])
        }
        // Only the landing record of a waiting call has no text, and it must be read whole: its steps are all it says.
        let steps: Step[] | null = null
        const wentOn = listing.needs?.includes(PAUSED_RUN_NEED) === true
        if (listing.needs?.includes(PAUSED_CALL_NEED) === true) {
            if (wentOn) {
                steps = runStepsOf(blob, replayed.modelText)
            } else if (replayed.modelText === '' && blob.call !== undefined) {
                steps = [{ ...blob.call }]
            }
            if (steps === null) {
                return hold(occurrence, 'parse')
            }
        } else if (wentOn || replayed.modelText === '') {
            return hold(occurrence, 'parse')
        }
        const deps = seams.commitDeps()
        // The synchronous stretch: nothing here awaits, so the checks and the import see one state of the page.
        const stretch = ((): { reason: string } | { wrote: boolean, before: number, serversUnreadable: boolean } => {
            const decision = blockedBy(blob, root)
            if ('reason' in decision) {
                return decision
            }
            const before = deps.getMarkCount()
            const { user, assistant } = scheduledPairOf(successKey, blob, replayed.modelText, seams.now(), steps, replayed.unfinished === true)
            const written = seams.importPair(decision.conversationId, user, assistant, blob.preset, steps?.length ?? 0)
            if (written.ok === false && written.reason !== 'exists') {
                return { reason: written.reason === 'absent' ? 'conversation' : 'full' }
            }
            seams.reload(decision.conversationId)
            // An `exists` answer wrote nothing: its usage was counted by the pass that wrote it.
            if (written.ok && replayed.usage !== null) {
                seams.addUsage(decision.conversationId, { modelKey: blob.format ?? 'scheduled', reported: replayed.usage, estimated: null })
            }
            return { wrote: written.ok, before, serversUnreadable: blob.external !== undefined && assistant.external === undefined }
        })()
        if ('reason' in stretch) {
            return hold(occurrence, stretch.reason)
        }
        if (stretch.wrote && stretch.serversUnreadable) {
            seams.summaryUnreadable?.()
        }
        // After an `exists` the save request adds a mark of its own, so a commit past `count - 1` covers the earlier write too;
        // `no-mark` (no live save loop) is never coverage. The target conversation is not re-checked for a skipped save item:
        // only the page cap skips a conversation and the writer refuses that case before it writes.
        const before = stretch.wrote ? stretch.before : Math.max(0, deps.getMarkCount() - 1)
        const exit = await saveAndWait(deps, before, new AbortController().signal)
        if (exit !== 'covered' || seams.cannotSave() !== null) {
            return hold(occurrence, 'not-saved', null)
        }
        if (seams.afterImport !== undefined) {
            try {
                await seams.afterImport(successKey, blob)
            } catch {
                return hold(occurrence, 'after-import', null)
            }
        }
        if (wentOn && replayed.modelText === '') {
            const row = occurrence.rows.find((each) => each.claimKey === successKey) ?? occurrence.rows[0]
            const reason = failureReasonOf(blob.noReply)
            const told = seams.deliver({
                id: occurrence.id, slot: occurrence.slot, slotAt: occurrence.slotAt, state: 'failed', at: row.at,
                ...(reason === undefined ? {} : { reason }),
            })
            if (!told) {
                return hold(occurrence, 'after-import', null)
            }
        }
        if (!await consumeAll([...others, successKey])) {
            return hold(occurrence, 'consume', null)
        }
        return await ack(occurrence)
    }

    /**
     * An occurrence whose records are all `exception-report`: each record's report is shown in key order, then every record is
     * consumed and the rows acknowledged. Its verdict is never used. A record needing an unknown token, a missing
     * report seam, a mixed occurrence (`reports` null) or a report that cannot be shown holds the occurrence, nothing consumed.
     */
    async function reportOccurrence(occurrence: Occurrence, reports: ReadonlyArray<{ listing: Listing, blob: SchedBlob }> | null): Promise<Outcome> {
        if (reports === null) {
            return hold(occurrence, 'unreadable', 'unreadable')
        }
        if (reports.some((entry) => needsUnknown(entry.listing)) || seams.onRecordReport === undefined) {
            return hold(occurrence, 'needs')
        }
        for (const { listing, blob } of [...reports].sort((a, b) => (a.listing.key < b.listing.key ? -1 : a.listing.key > b.listing.key ? 1 : 0))) {
            try {
                await seams.onRecordReport(listing.key, blob)
            } catch {
                return hold(occurrence, 'after-import', null)
            }
        }
        if (!await consumeAll(reports.map((entry) => entry.listing.key))) {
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
        const reports = verdicts.filter((entry) => entry.listing.kind === REPORT_KIND)
        if (reports.length > 0) {
            return await reportOccurrence(occurrence, verdicts.length === reports.length ? reports : null)
        }
        const success = verdicts.find((entry) => entry.verdict.cls === 'success')
        if (success !== undefined) {
            if (needsUnknown(success.listing)) {
                // A record that needs something this build does not do is kept (MC-350): never imported, consumed or discarded.
                return hold(occurrence, 'needs')
            }
            const others = verdicts.filter((entry) => entry !== success).map((entry) => entry.listing.key)
            return await importOccurrence(occurrence, success.listing, success.blob, others)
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
            noticed.clear()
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
export async function replayScheduledBody(readRule: StreamReplyBlob['parse'], bytes: Uint8Array): Promise<IntakeReplay> {
    const [{ replayStreamRecord }, { createUsageMeter }] = await Promise.all([
        import('src/ts/nativeReply/streamReplay'),
        import('src/ts/usage/usageMeter'),
    ])
    const meter = createUsageMeter()
    // The replay reads only the blob's parse rule; the rest of a chat reply's blob has no scheduled-run counterpart.
    const { modelText, stopReason, failed } = await replayStreamRecord({ parse: readRule } as StreamReplyBlob, bytes, true, INERT_SUBJECT, meter)
    const unfinished = isUnfinishedStopReason(stopReason)
    return { modelText, usage: meter.reported(), failed, ...(unfinished ? { unfinished } : {}) }
}

/**
 * The Node host's replay: the body is the reply text as UTF-8 (a body that is not valid UTF-8 throws, so the record is held)
 * and the usage is the one the runner wrote into the rule.
 */
export async function replayNodeText(readRule: IntakeReadRule, bytes: Uint8Array): Promise<{ modelText: string, usage: TokenUsage | null }> {
    if (!isNodeTextRule(readRule)) {
        throw new Error('Not a node-text read rule.')
    }
    return { modelText: new TextDecoder('utf-8', { fatal: true }).decode(bytes), usage: readRule.usage }
}

/** The production `deliver` seam: true when a listener has been told of the report, now or earlier this page life. */
export function deliverForIntake(report: ScheduleOutcomeReport): boolean {
    const shown = showReport(report)
    return shown === 'shown' || shown === 'already'
}

/** The Android seams over the production page; the Node host replaces the host, the replay and the Node-only seams (`nodeIntakeHost.ts`). */
export function productionIntakeSeams(): IntakeSeams {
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
        importPair: (conversationId, user, assistant, preset, askedCalls) => {
            const limit = readUtilityLimits(DBState.db).turnBytes
            return importScheduledPair(conversationId, user, fitTurnSteps(assistant, limit, askedCalls), preset, limit)
        },
        reload: reloadOpenConversation,
        addUsage: addUsageTo,
        replay: replayScheduledBody,
        recordFailedRun: recordHostFailureInStateFile,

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