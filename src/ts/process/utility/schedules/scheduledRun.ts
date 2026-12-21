import { sha256Hex } from 'src/ts/assetHash'
import type { JsonObject } from 'src/ts/storage/blockFrame'
import type { RunKeepAlive } from '../runKeepAlive'
import { restoreInProgress } from '../../../drive/restoreInProgress'
import { getModelInfo } from '../../../model/modellist'
import { getModelContextLimit } from '../../../model/modelData/modelDataService.svelte'
import { DBState } from '../../../stores.svelte'
import type { Database } from '../../../storage/database.svelte'
import type { UsageSinkEntry } from '../../../usage/usageCapture'
import { productionRunCommitDeps, saveAndWait, type RunCommitDeps } from '../../../pluginImport/commitWait'
import type { OpenAIChat } from '../../index.svelte'
import type { requestDataResponse } from '../../request/request'
import { suppressInterceptorsFor } from '../../request/interceptorSuppression'
import type { ToolLoopState } from '../../request/toolLoop'
import { shouldAutoCompact } from '../conversations/compaction'
import { readUtilityLimits } from '../conversations/conversationLimits'
import { readCompaction, readOnlyReason, type Conversation, type Turn } from '../conversations/conversationModel'
import {
    appendUserTurn, conversationBytes, entryGuardTripped, getSavedConversation, recordPresetOf, settleAssistantTurn,
} from '../conversations/conversationStore'
import { addUsage, capLimit, capReached, emptyUsage, readCap, readUsage, usedTokens } from '../conversations/conversationUsage'
import { assembleUtilityPrompt } from '../utilityPrompt'
import { applyTurnScope, buildTurnScope } from '../turnScope'
import {
    addUsageTo, createPageRunKeepAlive, estimatePrompt, labelledTurn, newToolFreeLoop, promptTurnsAfter, reloadOpenConversation, requestWithPreset, resolvePresetCopy,
    shownTurnOf, suppressesInterceptors, utilityCannotSave, utilityConversation, type PresetCopy, type PresetRequestArg, type UtilityMode,
} from '../utilityConversation.svelte'
import { abortUtilityRun, onUtilityRunEnded, startUtilityRun, utilityRunLive, type UtilityRun } from '../utilityRuns.svelte'
import { randomUuid } from '../../../util/randomUuid'
import { scheduleArmHashInput } from './scheduleArmHash'
import type { ScheduleClaimPort, ScheduleSnapshotRead } from './scheduleClaimPort'
import type { ScheduleClaimTicket } from './scheduleClaimRegistry'
import { dueSlot, readWallTrigger, type DueResult, type WallTrigger } from './scheduleDue'
import { SCHEDULE_GRACE_MS } from './scheduleGrace'
import type { ScheduleAbortCause, ScheduleCaps, ScheduleOutcomeReport, ScheduleRunEntry, ScheduleRunState } from './scheduleLedger'
import { readSchedules, type ScheduleView } from './scheduleList'
import { notePageRun } from './pageRunMirror.svelte'
import { emitScheduleRunEvent, reportOutcomes, type ScheduleRunEvent } from './scheduleRunEvents'
import { scheduleBoundAssistant, schedulePresetId, scheduleRunModel } from './scheduleRunTarget'
import { scheduleStateSealed } from './scheduleState'
import { scheduledRequestRest } from './scheduledRequestRest'

/**
 * The page runner of scheduled runs: a due slot of an armed `run` item sends its text to the item's Utility conversation as an
 * ordinary user turn (marked `sched`), requests one reply with no tools and stores it, and records how it ended in the schedule
 * ledger. It runs only on the Tauri store and only while the page is visible, one scheduled run at a time page-wide.
 *
 * Every write decision is made by the claim port; this module reaches the state file through that port only, apart from the
 * synchronous seal read. Order of one slot: static preconditions (`skipped`, once, whatever the lateness), the grace (`missed`),
 * the waits (the conversation is busy, a restore is under way, saving is parked), the claim, then one synchronous stretch that
 * re-checks everything the claim could not and starts the run and appends the turn. The reply is stored, its commit confirmed
 * by the save loop and only then is the ledger written `done`, so a `done` entry never precedes a committed reply.
 *
 * A run is tool-free: no tool is offered, the tool loop is exhausted before the first round so a tool request ends the reply,
 * the reply streams, plugin providers are refused, and a Hybrid run suppresses plugin body interceptors like an attended one.
 */

export { SCHEDULE_GRACE_MS }
const PASS_TIMER_MS = 60 * 1000
const RETRY_DELAYS_MS: readonly number[] = [20_000, 60_000]
const MAX_ATTEMPTS = 3

export interface ScheduledRunSeams {
    now: () => number
    zone: () => string
    isVisible: () => boolean
    storeKind: () => Promise<string>
    port: ScheduleClaimPort
    request: typeof requestWithPreset
    /** Takes a typed event; true when something received it. */
    notify: (event: ScheduleRunEvent) => boolean
    /**
     * Makes an order's outcome reach the listener: shows the reports a write displaced from the stored slots, then lets the drain
     * show and acknowledge what is stored for `ids` (`null`: every id). Never rejects.
     */
    outcomes: (ids: readonly string[] | null, displaced: readonly ScheduleOutcomeReport[]) => Promise<void>
    /** Resolves after `ms`, or at once when `signal` aborts. */
    sleep: (ms: number, signal: AbortSignal) => Promise<void>
    commitDeps: RunCommitDeps
    /** The prompt size in tokens; the page's tokenizer in production. */
    estimate: (messages: readonly OpenAIChat[], localOnly: boolean) => Promise<number>
}

export interface ScheduledRunner {
    /** Runs a pass now, or joins the one running (which then runs once more). Resolves when no pass is left to run. */
    trigger(): Promise<void>
    /** Starts listening for the events that trigger a pass and runs the first one. */
    start(): Promise<void>
    stop(): void
}

type Item = {
    id: string
    raw: JsonObject
    createdAt: number
    paused: boolean
    conversationId: string
    text: string
    trigger: WallTrigger
    saved: Conversation | undefined
    mode: UtilityMode
    /** The bound assistant's id, as an attended send of the conversation reads it; null when unbound. */
    assistantId: string | null
    assistantRefused: boolean
    copy: PresetCopy | null
    /** The canonical hash input the arm confirmed (null when the item can never be armed). */
    input: string | null
}

type RunContext = {
    cause: ScheduleAbortCause | 'timeout' | null
    run: UtilityRun | null
    settleWait: AbortController
}

type Attempt =
    | { kind: 'text', text: string, tokens: number }
    | { kind: 'aborted', tokens: number }
    | { kind: 'failed', reason: string, transient: boolean, tokens: number }

type Verdict = { state: Exclude<ScheduleRunState, 'claimed'>, reason?: string, tokens: number }

function isObject(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function waitKey(id: string, slotAt: number): string {
    return `${id}|${slotAt}`
}

/** One item as the runner reads it from the list, or null for an entry it stays silent about (unreadable, inert, not `run`). */
function readItem(db: Database, view: ScheduleView): Item | null {
    if (view.status !== 'readable' || view.envelope.action !== 'run') {
        return null
    }
    const { raw, envelope } = view
    const target: unknown = raw.target
    const run: unknown = raw.run
    const trigger = readWallTrigger(raw.trigger)
    if (!isObject(target) || typeof target.conversationId !== 'string' || !isObject(run) || typeof run.presetId !== 'string'
        || envelope.text === undefined || trigger === null) {
        return null
    }
    const saved = getSavedConversation(target.conversationId)
    const mode: UtilityMode = saved?.record.mode === 'hybrid' ? 'hybrid' : 'utility'
    const presetRead = saved === undefined ? { ok: true as const, presetId: run.presetId } : schedulePresetId(saved.record, run.presetId)
    const assistant = saved === undefined ? undefined : scheduleBoundAssistant(saved.record)
    const resolved = presetRead.ok ? resolvePresetCopy(db, presetRead.presetId, { kind: 'mode', mode, assistant }) : null
    const model = resolved !== null && resolved.ok ? scheduleRunModel(db, resolved.found) : null
    return {
        id: envelope.id, raw, createdAt: envelope.createdAt, paused: envelope.paused, conversationId: target.conversationId, text: envelope.text,
        trigger, saved, mode, assistantId: assistant === undefined ? null : assistant.id, assistantRefused: !presetRead.ok, copy: resolved !== null && resolved.ok ? resolved.copy : null,
        input: model === null ? null : scheduleArmHashInput(raw, model),
    }
}

/** The messages a run on `copy` sends: the stored turns after the compaction point (and the summary), the Hybrid persona and the preset's instructions. */
function promptMessages(copy: PresetCopy, saved: Conversation, extraUserText: string | null): OpenAIChat[] {
    const shown = saved.turns.map(shownTurnOf).map(labelledTurn)
    const ids = saved.turns.map((turn) => turn.id)
    const compaction = readCompaction(saved)
    const turns = promptTurnsAfter(shown, ids, compaction === undefined ? null : compaction.through)
    if (extraUserText !== null) {
        turns.push({ role: 'user', content: extraUserText })
    }
    return assembleUtilityPrompt(copy, turns, '', compaction?.summary, copy.persona)
}

function attemptTokens(entries: readonly UsageSinkEntry[]): number {
    let usage = emptyUsage()
    for (const entry of entries) {
        usage = addUsage(usage, entry)
    }
    return usedTokens(usage)
}

export function createScheduledRunner(seams: ScheduledRunSeams): ScheduledRunner {
    const { port } = seams
    const waits = new Map<string, string>()
    const clockSeen = new Set<string>()
    let current: Promise<void> | null = null
    let again = false
    let timer: ReturnType<typeof setTimeout> | null = null
    let stops: Array<() => void> = []
    let stopped = false
    let abandonedResolved = false
    let passTimed = false
    /** Whether the last pass found an item changed between its read and its claim. */
    let stale = false

    /** Records `skipped` or `missed` for a slot; only a settled outcome is reported, and a refusal that leaves the slot due changes nothing. */
    async function record(item: Item, due: { slot: string, slotAt: number }, state: 'skipped' | 'missed', reason: string): Promise<void> {
        const result = await port.recordOutcome({ id: item.id, slot: due.slot, slotAt: due.slotAt, state, reason })
        if (result.ok) {
            waits.delete(waitKey(item.id, due.slotAt))
        }
        if (result.ok || result.reports.length > 0) {
            await seams.outcomes([item.id], result.reports)
        }
    }

    const busyOn = (conversationId: string): boolean => utilityRunLive(conversationId)
        || (utilityConversation.conversationId === conversationId && (utilityConversation.preparing || utilityConversation.runId !== null))

    /** Whether the conversation, as it is now, has reached its token cap or its size bound. Synchronous, so the stretch can repeat it. */
    function fullReason(saved: Conversation): 'conversation-cap' | 'conversation-full' | null {
        const cap = readCap(saved.record.cap)
        if (capLimit(cap) !== null && capReached(usedTokens(readUsage(saved.record.usage)), cap)) {
            return 'conversation-cap'
        }
        const limits = readUtilityLimits(DBState.db)
        if ((limits.conversationBytes > 0 && conversationBytes(saved) >= limits.conversationBytes) || entryGuardTripped(saved, 2)) {
            return 'conversation-full'
        }
        return null
    }

    /** Why this slot must be skipped whatever the lateness, or null. */
    async function staticReason(item: Item, armed: boolean): Promise<string | null> {
        const { saved, copy } = item
        if (item.paused) {
            return 'paused'
        }
        if (saved === undefined || readOnlyReason(saved) !== null || typeof saved.record.workspaceId === 'string') {
            return 'conversation'
        }
        if (item.assistantRefused) {
            return 'assistant'
        }
        if (copy === null || item.input === null) {
            return 'preset'
        }
        if (!armed) {
            return 'needs-confirmation'
        }
        if (utilityCannotSave() === 'stopped') {
            return 'saving-stopped'
        }
        const full = fullReason(saved)
        if (full !== null) {
            return full
        }
        const window = getModelContextLimit(getModelInfo(copy.model), DBState.db)
        if (window !== undefined && shouldAutoCompact(await seams.estimate(promptMessages(copy, saved, item.text), copy.connectionPin !== null), window)) {
            return 'prompt-too-long'
        }
        return null
    }

    /** The item as it reads now, or null when it is gone, unreadable or not a `run` item. */
    function itemNow(db: Database, id: string): Item | null {
        const list = readSchedules(db.utilitySchedules)
        const view = list.kind === 'list' ? list.items.find((candidate) => candidate.status !== 'unreadable' && candidate.envelope.id === id) : undefined
        return view === undefined ? null : readItem(db, view)
    }

    /** The wait that keeps a due slot from starting now, or null. */
    function waitReason(item: Item): string | null {
        if (busyOn(item.conversationId)) {
            return 'busy'
        }
        if (restoreInProgress()) {
            return 'restore'
        }
        if (utilityCannotSave() === 'parked') {
            return 'cannot-save'
        }
        return null
    }

    async function handleDue(item: Item, snapshot: Extract<ScheduleSnapshotRead, { ok: true }>, due: Extract<DueResult, { kind: 'due' }>, armHash: string | null, armed: boolean, staleBefore: boolean): Promise<boolean> {
        const key = waitKey(item.id, due.slotAt)
        const reason = await staticReason(item, armed)
        if (reason !== null) {
            await record(item, due, 'skipped', reason)
            return false
        }
        if (seams.now() > due.slotAt + SCHEDULE_GRACE_MS) {
            await record(item, due, 'missed', waits.get(key) ?? 'late')
            return false
        }
        const waiting = waitReason(item)
        if (waiting !== null) {
            waits.set(key, waiting)
            return false
        }
        // The caller obligation of the claim: the item, read just now, is still present, unpaused and what the arm confirmed.
        // A pass that finds otherwise claims nothing and runs again once; a second pass in a row that finds the same waits for the timer.
        const fresh = itemNow(DBState.db, item.id)
        if (fresh === null || fresh.paused || fresh.input === null || fresh.input !== item.input) {
            if (!staleBefore) {
                again = true
            }
            stale = true
            return false
        }
        const ctx: RunContext = { cause: null, run: null, settleWait: new AbortController() }
        const claim = await port.claim({
            id: item.id, slot: due.slot, slotAt: due.slotAt, armHash,
            abort: (cause) => {
                // A restore always wins: a cancel mark arriving after it, or before it, never turns the interruption into a stop.
                ctx.cause = cause === 'restore' ? 'restore' : (ctx.cause ?? cause)
                ctx.settleWait.abort()
                if (ctx.run !== null) {
                    abortUtilityRun(ctx.run.id)
                }
            },
        })
        if (claim.reports.length > 0) {
            // The claim's own reports never delay its run: nothing here waits for a listener or for the drain.
            void seams.outcomes([item.id], claim.reports).catch((error: unknown) => {
                console.error('Schedules: A scheduled-run report was not delivered:', error)
            })
        }
        if (claim.ok === false) {
            switch (claim.reason) {
                case 'cap-runs':
                case 'cap-tokens':
                    await record(item, due, 'skipped', claim.reason)
                    return false
                case 'late':
                    await record(item, due, 'missed', waits.get(key) ?? 'late')
                    return false
                default:
                    return false
            }
        }
        await runClaimed(item, due, claim.ticket, snapshot.caps, ctx)
        return true
    }

    /** Everything after a granted claim. The first stretch up to `startUtilityRun` and the append has no await. */
    async function runClaimed(item: Item, due: { slot: string, slotAt: number }, ticket: ScheduleClaimTicket, caps: ScheduleCaps, ctx: RunContext): Promise<void> {
        const settle = async (verdict: Verdict): Promise<void> => {
            const result = await port.settle(ticket, ({ sealed, owned }) => (sealed || !owned ? null : verdict))
            waits.delete(waitKey(item.id, due.slotAt))
            if (result.ok && verdict.state !== 'done') {
                await seams.outcomes([item.id], [])
            }
        }
        const db = DBState.db
        // Set in the stretch once the turn is appended; released in the `finally` that ends the run, so every exit frees the mirror.
        const pageRun: { release: (() => void) | null } = { release: null }
        // The synchronous stretch: nothing here awaits, so no other code runs between the re-checks and the append.
        const stretch = ((): Verdict | { run: UtilityRun, copy: PresetCopy } => {
            const skip = (reason: string): Verdict => ({ state: 'skipped', reason, tokens: 0 })
            const miss = (reason: string): Verdict => ({ state: 'missed', reason, tokens: 0 })
            if (ctx.cause !== null) {
                return { state: 'failed', reason: ctx.cause === 'cancelled' ? 'stopped' : 'interrupted', tokens: 0 }
            }
            if (scheduleStateSealed()) {
                return { state: 'failed', reason: 'interrupted', tokens: 0 }
            }
            const now = itemNow(db, item.id)
            if (now === null) {
                return skip('changed')
            }
            if (now.paused) {
                return skip('paused')
            }
            if (now.input === null || now.input !== item.input || now.copy === null) {
                return skip('changed')
            }
            const { saved, copy } = now
            if (saved === undefined || readOnlyReason(saved) !== null || typeof saved.record.workspaceId === 'string') {
                return skip('conversation')
            }
            const full = fullReason(saved)
            if (full !== null) {
                return skip(full)
            }
            const cannotSave = utilityCannotSave()
            if (cannotSave === 'stopped') {
                return skip('saving-stopped')
            }
            if (cannotSave === 'parked') {
                return miss('cannot-save')
            }
            if (restoreInProgress()) {
                return miss('restore')
            }
            if (!seams.isVisible()) {
                return miss('hidden')
            }
            if (busyOn(item.conversationId)) {
                return miss('busy')
            }
            reloadOpenConversation(item.conversationId)
            const run = startUtilityRun(item.conversationId)
            if (run === null) {
                return miss('busy')
            }
            const turn: Turn = { id: randomUuid(), role: 'user', content: item.text, at: seams.now(), sched: { id: item.id, slot: due.slot } }
            const appended = appendUserTurn(item.conversationId, turn, recordPresetOf(copy))
            if (appended.ok === false) {
                run.end()
                return skip(appended.reason === 'absent' ? 'conversation' : 'conversation-full')
            }
            reloadOpenConversation(item.conversationId)
            pageRun.release = notePageRun(item.conversationId, item.id)
            return { run, copy }
        })()
        if (!('run' in stretch)) {
            await settle(stretch)
            return
        }
        const { run, copy } = stretch
        ctx.run = run
        const keepAlive = createPageRunKeepAlive()
        keepAlive.start()
        let minutesTimer: ReturnType<typeof setTimeout> | null = setTimeout(() => {
            ctx.cause ??= 'timeout'
            abortUtilityRun(run.id)
        }, caps.minutes * 60_000)
        const clearMinutes = (): void => {
            if (minutesTimer !== null) {
                clearTimeout(minutesTimer)
                minutesTimer = null
            }
        }
        try {
            await settle(await produce(item, due, ticket, caps, ctx, run, copy, keepAlive, clearMinutes))
        } finally {
            run.end()
            pageRun.release?.()
            clearMinutes()
            keepAlive.finish()
        }
    }

    /** The request, its narrow retries and the settle stretch; answers what the ledger should read. */
    async function produce(
        item: Item, due: { slot: string, slotAt: number }, ticket: ScheduleClaimTicket, caps: ScheduleCaps, ctx: RunContext, run: UtilityRun, copy: PresetCopy,
        keepAlive: RunKeepAlive, clearMinutes: () => void,
    ): Promise<Verdict> {
        const db = DBState.db
        // Exhausted before the first round: a tool request ends the reply at once and sets `capped`.
        const toolLoop: ToolLoopState = newToolFreeLoop(run.signal)
        applyTurnScope(toolLoop, buildTurnScope({ mode: item.mode, workspace: null, readOnly: true }))
        if (suppressesInterceptors(item.mode, null, item.assistantId)) {
            suppressInterceptorsFor(run.signal)
        }

        const schedLast = (): boolean => {
            const last = getSavedConversation(item.conversationId)?.turns.at(-1)
            const sched = last?.sched
            return last !== undefined && last.role === 'user' && isObject(sched) && sched.id === item.id && sched.slot === due.slot
        }
        const interruptedCause = (): 'timeout' | 'interrupted' | 'stopped' | null => {
            if (ctx.cause === 'timeout') {
                return 'timeout'
            }
            if (ctx.cause === 'restore' || scheduleStateSealed()) {
                return 'interrupted'
            }
            return ctx.cause === 'cancelled' || run.signal.aborted ? 'stopped' : null
        }

        const attemptOnce = async (): Promise<Attempt> => {
            const entries: UsageSinkEntry[] = []
            const seen: { arg: PresetRequestArg | null } = { arg: null }
            const saved = getSavedConversation(item.conversationId)
            if (saved === undefined) {
                return { kind: 'failed', reason: 'conversation changed', transient: false, tokens: 0 }
            }
            const maxTokens = Math.min(copy.maxTokens ?? Number.POSITIVE_INFINITY, caps.replyTokens)
            const rest = scheduledRequestRest({
                formated: promptMessages(copy, saved, null),
                maxTokens,
                temperature: copy.temperature,
                toolLoop,
                usagePurpose: item.mode,
                usageSink: (entry) => {
                    entries.push(entry)
                    addUsageTo(item.conversationId, entry)
                },
            })
            const done = (partial: { kind: 'text', text: string } | { kind: 'failed', reason: string, transient: boolean } | { kind: 'aborted' }): Attempt => {
                return { ...partial, tokens: attemptTokens(entries) } as Attempt
            }
            let result: requestDataResponse
            try {
                result = await seams.request(copy, rest, run.signal, (arg) => { seen.arg = arg })
            } catch {
                return run.signal.aborted ? done({ kind: 'aborted' }) : done({ kind: 'failed', reason: 'request failed', transient: true })
            }
            if (run.signal.aborted) {
                if (result.type === 'streaming') {
                    void result.result.cancel().catch(() => { })
                }
                return done({ kind: 'aborted' })
            }
            if (result.type === 'fail') {
                if (toolLoop.capped) {
                    return done({ kind: 'failed', reason: 'tools requested', transient: false })
                }
                const transient = result.failByServerError === true && result.noRetry !== true && result.keyLimited === undefined && result.endsTurn !== true
                return done({ kind: 'failed', reason: 'provider error', transient })
            }
            let text = ''
            if (result.type === 'success') {
                text = result.result
            } else if (result.type === 'streaming') {
                const reader = result.result.getReader()
                const cancel = (): void => { void reader.cancel().catch(() => { }) }
                run.signal.addEventListener('abort', cancel, { once: true })
                try {
                    for (;;) {
                        const read = await reader.read()
                        if (read.value) {
                            const key = Object.keys(read.value)[0]
                            text = read.value[key] ?? ''
                        }
                        if (read.done) {
                            break
                        }
                    }
                } catch {
                    if (run.signal.aborted) {
                        return done({ kind: 'aborted' })
                    }
                    if (toolLoop.capped) {
                        return done({ kind: 'failed', reason: 'tools requested', transient: false })
                    }
                    return text.trim() === ''
                        ? done({ kind: 'failed', reason: 'request failed', transient: true })
                        : done({ kind: 'failed', reason: 'request failed', transient: false })
                } finally {
                    run.signal.removeEventListener('abort', cancel)
                }
                if (run.signal.aborted) {
                    return done({ kind: 'aborted' })
                }
            } else {
                return done({ kind: 'failed', reason: 'provider error', transient: false })
            }
            if (seen.arg?.usageMeter?.failed() === true) {
                return done({ kind: 'failed', reason: 'provider error', transient: false })
            }
            if (text.trim() === '') {
                return done({ kind: 'failed', reason: 'empty reply', transient: false })
            }
            return done({ kind: 'text', text })
        }

        // The attempts: at most MAX_ATTEMPTS, the claim, the turn and the run reused by every one.
        let n = 1
        let last = await attemptOnce()
        let tokens = last.tokens
        let refused: Verdict | null = null
        while (last.kind === 'failed' && last.transient && n < MAX_ATTEMPTS && refused === null) {
            await seams.sleep(RETRY_DELAYS_MS[n - 1], run.signal)
            if (interruptedCause() !== null) {
                last = { kind: 'aborted', tokens: last.tokens }
                break
            }
            if (!schedLast()) {
                refused = { state: 'failed', reason: 'conversation changed', tokens }
                break
            }
            const note = await port.noteAttempt(ticket, n + 1, last.tokens)
            if (note.ok === false) {
                refused = note.reason === 'cap-tokens'
                    ? { state: 'failed', reason: 'cap-tokens', tokens: 0 }
                    : note.reason === 'cancelled' && note.cause !== 'restore'
                        ? { state: 'failed', reason: 'stopped', tokens: 0 }
                        : { state: 'failed', reason: 'interrupted', tokens: 0 }
                break
            }
            // The note carried this attempt's tokens: nothing of it is left for the settle.
            if (interruptedCause() !== null) {
                last = { kind: 'aborted', tokens: 0 }
                tokens = 0
                break
            }
            if (!schedLast()) {
                refused = { state: 'failed', reason: 'conversation changed', tokens: 0 }
                break
            }
            n += 1
            last = await attemptOnce()
            tokens = last.tokens
        }
        if (refused !== null) {
            return refused
        }

        // The stretch after the request ends: nothing here awaits until the reply is stored.
        const interrupted = interruptedCause()
        if (interrupted !== null) {
            return { state: 'failed', reason: interrupted, tokens }
        }
        if (last.kind !== 'text') {
            return { state: 'failed', reason: last.kind === 'failed' ? last.reason : 'stopped', tokens }
        }
        if (!schedLast()) {
            return { state: 'failed', reason: 'conversation changed', tokens }
        }
        if (utilityCannotSave() !== null) {
            return { state: 'failed', reason: 'not-saved', tokens }
        }
        const limits = readUtilityLimits(db)
        const before = seams.commitDeps.getMarkCount()
        const stored = settleAssistantTurn(item.conversationId, { id: randomUuid(), role: 'assistant', content: last.text, at: seams.now(), state: 'done' }, limits.turnBytes)
        if (!stored.ok) {
            return { state: 'failed', reason: 'not-stored', tokens }
        }
        reloadOpenConversation(item.conversationId)
        run.end()
        keepAlive.settled()
        clearMinutes()
        const exit = await saveAndWait(seams.commitDeps, before, ctx.settleWait.signal)
        if (ctx.cause === 'restore') {
            return { state: 'failed', reason: 'interrupted', tokens }
        }
        return exit === 'covered' ? { state: 'done', tokens } : { state: 'failed', reason: 'not-saved', tokens }
    }

    async function pass(): Promise<void> {
        const staleBefore = stale
        stale = false
        if (stopped || !seams.isVisible()) {
            return
        }
        let kind: string
        try {
            kind = await seams.storeKind()
        } catch {
            return
        }
        if (kind !== 'tauri') {
            return
        }
        if (!abandonedResolved) {
            // The boot pass may have been refused (a seal, a failed read or write); no claim is made before it has run.
            const resolved = await port.resolveAbandonedClaims()
            if (resolved.ok === true) {
                abandonedResolved = true
                if (resolved.reports.length > 0) {
                    await seams.outcomes(null, resolved.reports)
                }
            } else if (resolved.reason === 'sealed' || resolved.reason === 'failed') {
                return
            }
        }
        const db = DBState.db
        const list = readSchedules(db.utilitySchedules)
        if (list.kind !== 'list') {
            return
        }
        const prepared: Array<{ item: Item, armHash: string | null }> = []
        for (const view of list.items) {
            const item = readItem(db, view)
            if (item !== null) {
                prepared.push({ item, armHash: item.input === null ? null : await sha256Hex(new TextEncoder().encode(item.input)) })
            }
        }
        const snapshot = await port.snapshot(prepared.map(({ item, armHash }) => ({ id: item.id, armHash })))
        if (!snapshot.ok || !snapshot.switchOn) {
            return
        }
        let nextAt: number | null = null
        for (const { item, armHash } of prepared) {
            if (stopped) {
                return
            }
            const view = snapshot.views.get(item.id)
            if (view === undefined || view.entry === 'opaque') {
                continue
            }
            const entry: ScheduleRunEntry | null = view.entry
            const last = entry === null ? null : { slotAt: entry.slotAt, at: entry.at }
            let due: DueResult
            try {
                due = dueSlot({ trigger: item.trigger, zone: seams.zone(), now: seams.now(), floorAt: view.arm === null ? item.createdAt : view.arm.at, last })
            } catch {
                continue
            }
            if (due.kind === 'clock-changed') {
                const key = waitKey(item.id, last === null ? 0 : last.slotAt)
                if (!clockSeen.has(key) && seams.notify({ kind: 'clock-changed', id: item.id, slotAt: last === null ? 0 : last.slotAt })) {
                    clockSeen.add(key)
                }
            } else if (due.kind === 'idle') {
                if (due.nextAt !== null && (nextAt === null || due.nextAt < nextAt)) {
                    nextAt = due.nextAt
                }
            } else {
                if (await handleDue(item, snapshot, due, armHash, view.arm !== null, staleBefore)) {
                    // One claimed run per pass, whatever its outcome: everything the pass read is stale after it, so a fresh pass reads it again.
                    again = true
                    return
                }
            }
        }
        scheduleTimer(nextAt)
    }

    function scheduleTimer(nextAt: number | null): void {
        if (stopped) {
            return
        }
        passTimed = true
        if (timer !== null) {
            clearTimeout(timer)
        }
        const wait = nextAt === null ? PASS_TIMER_MS : Math.max(1000, Math.min(PASS_TIMER_MS, nextAt - seams.now()))
        timer = setTimeout(() => { void runner.trigger() }, wait)
    }

    const runner: ScheduledRunner = {
        trigger() {
            if (current !== null) {
                again = true
                return current
            }
            current = (async () => {
                try {
                    do {
                        again = false
                        passTimed = false
                        try {
                            await pass()
                        } catch (error) {
                            console.error('Schedules: A scheduled-run pass failed:', error)
                        }
                        // A pass that returned early still leaves the next one scheduled (a hidden page waits for its visibility event).
                        if (!passTimed && seams.isVisible()) {
                            scheduleTimer(null)
                        }
                    } while (again && !stopped)
                } finally {
                    current = null
                }
            })()
            return current
        },
        async start() {
            stopped = false
            const onVisible = (): void => {
                if (seams.isVisible()) {
                    void runner.trigger()
                }
            }
            if (typeof document !== 'undefined') {
                document.addEventListener('visibilitychange', onVisible)
                stops.push(() => document.removeEventListener('visibilitychange', onVisible))
            }
            stops.push(onUtilityRunEnded(() => { void runner.trigger() }))
            await runner.trigger()
        },
        stop() {
            stopped = true
            for (const off of stops) {
                off()
            }
            stops = []
            if (timer !== null) {
                clearTimeout(timer)
                timer = null
            }
        },
    }
    return runner
}

function sleepUntil(ms: number, signal: AbortSignal): Promise<void> {
    return new Promise((resolve) => {
        if (signal.aborted) {
            resolve()
            return
        }
        const finish = (): void => {
            clearTimeout(handle)
            signal.removeEventListener('abort', finish)
            resolve()
        }
        const handle = setTimeout(finish, ms)
        signal.addEventListener('abort', finish, { once: true })
    })
}

/** The runner over the page's own clock, visibility, store, request path and save loop. */
export function createPageScheduledRunner(port: ScheduleClaimPort): ScheduledRunner {
    return createScheduledRunner({
        now: () => Date.now(),
        zone: () => Intl.DateTimeFormat().resolvedOptions().timeZone,
        isVisible: () => typeof document === 'undefined' || document.visibilityState !== 'hidden',
        storeKind: async () => (await import('src/ts/storage/store/appStore')).getAppStoreKind(),
        port,
        request: requestWithPreset,
        notify: emitScheduleRunEvent,
        outcomes: reportOutcomes,
        sleep: sleepUntil,
        commitDeps: productionRunCommitDeps(),
        estimate: estimatePrompt,
    })
}
