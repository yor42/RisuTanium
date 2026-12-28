import type { JsonObject } from '../../../storage/blockFrame'
import { snapshotArgs } from '../../mcp/approvalSlot'
import type { ToolApprovalRequest } from '../../mcp/toolApproval'
import { redactedStepSummary, type LoopAnswer, type LoopAsk, type ToolLoopState, type ToolStepOutcome } from '../../request/toolLoop'
import type { RunnerAnswer } from './nodeRunnerTransport'
import type { FileRow, StoredRun } from './runContinuation'
import { fitExternalHeader, type ExternalMember } from './schedExternal'
import { addSteps, NO_STEPS, readStepsMember, withEntrySteps, withSteps, type RunSteps } from './schedSteps'
import { clipToolName, fitHeader, mergeToolsMembers, recordNeeds, toolsMember, type ToolsMember, type ToolsReport } from './schedTools'

/**
 * The `pause` member of a waiting call: what the paused run leaves on the server for the person to answer and for a later run
 * to repeat exactly. It imports no platform module, so the runner page loads it.
 */

/** The server's limits of a waiting call, so a call that cannot be stored is refused before it is sent. */
const PAUSE_ARGS_BYTES = 128 * 1024
const PAUSE_VIEW_BYTES = 64 * 1024
/** The bytes kept free for the landing record's `call` member, so that the landing header always fits its line. */
const CALL_PLACEHOLDER_BYTES = 4096
/** The same for an entry with `run`, whose record also names the calls asked before it. */
const RUN_CALL_PLACEHOLDER_BYTES = 8192
/** The most bytes the server stores in `run`. */
const PAUSE_RUN_BYTES = 16 * 1024
/** The most calls asked before the last one a record names. */
const EARLIER_CALLS_MAX = 2
/** The most questions one run asks; the server refuses another. */
export const RUN_ASKED_MAX = 3
/** The most bytes `cards` takes, so an entry with cards stays within what the pause file can read. */
export const PAUSE_CARDS_BYTES = 512 * 1024

/** The suggestions of every part so far. Only the desktop app sets it. */
export type PauseCards = {
    /** The assistant's reads epoch of the first part that suggested; another one ends the permission. */
    readsEpoch: string
    /** The stored `irisCards` member (`irisCardsMember`), read with `readIrisCardShapes` only. */
    member: JsonObject
}

export type PauseView = NonNullable<ToolApprovalRequest['view']>

export type PauseAsk = {
    tool: string
    url: 'internal:folder'
    /** The canonical text of the arguments (`snapshotArgs`); it parses back to an equal value. */
    args: string
    /** The preview's hash of the file before the change: `absent` for a new file. */
    pre: string
    /** For display only; it holds part of the content and is never landed. */
    summary: string
    kind: ToolApprovalRequest['kind']
    view: PauseView
}

export type PauseEntry = {
    /** The `sched` blob of the run, with the usage so far. */
    blob: Record<string, unknown>
    arm: { hash: string, at: number }
    /** The `updatedAt` of the schedule item the run was made from. */
    itemAt: number
    assistant: string
    ask: PauseAsk
    tools: ToolsMember
    external?: ExternalMember
    /**
     * What the run did before this question, as stored. Read it with `readStoredRun`: absent, or one a reader cannot use, and
     * the run does not go on after the answer.
     */
    run?: unknown
    /**
     * The key of the folder the question was asked about. Only the desktop app sets and keeps it: the Node server's entries
     * have no such member.
     */
    folderKey?: string
    /** The suggestions kept while the run waits. Only the desktop app sets it: the Node server's entries have no such member. */
    cards?: PauseCards
}

export type PauseEntryInput = {
    blob: Record<string, unknown>
    arm: { hash: string, at: number }
    itemAt: number
    assistant: string
    call: { name: string, url: string, args: unknown, pre: string }
    request: Pick<ToolApprovalRequest, 'summary' | 'kind' | 'view'>
    /** What the run reports so far; stored even when the run made no call. */
    report: ToolsReport
    /** What the earlier parts of a run that went on reported, which `report` of this part is added to. */
    earlierTools?: ToolsMember
    /** For a run that went on, over all its parts. */
    external: ExternalMember | null
    /** The calls to outside servers are already grouped (`groupRows`). */
    run?: StoredRun
    /** The steps of every part of the run before this question; they give way to everything else of the entry. */
    steps?: RunSteps
}

function byteLength(text: string): number {
    return new TextEncoder().encode(text).length
}

/** The `tools` and `external` members of a landing header that fits the line, or null when the blob leaves no room for them. */
function fitMembers(
    blob: Record<string, unknown>, tools: ToolsMember, external: ExternalMember | null, callBytes: number,
): { tools: ToolsMember, external?: ExternalMember } | null {
    let fitted: { tools: ToolsMember, external?: ExternalMember } | null = null
    const build = (member: ToolsMember | null, servers?: ExternalMember): string => {
        if (member !== null) {
            fitted = { tools: member, ...(servers === undefined ? {} : { external: servers }) }
        }
        return JSON.stringify({
            v: 1, kind: 'reply', key: '00000000-0000-0000-0000-000000000000', restoreGen: Number.MAX_SAFE_INTEGER, at: Number.MAX_SAFE_INTEGER,
            needs: recordNeeds(member, servers !== undefined, true), bodyBytes: 0,
            blob: { ...blob, tools: member, external: servers, call: 'x'.repeat(callBytes) },
        })
    }
    const line = (external === null ? null : fitExternalHeader(build, tools, external))
        ?? fitHeader((member) => build(member), tools, false)
    return line === null ? null : fitted
}

/**
 * The entry of a paused call, or null when the call cannot wait: arguments that are not plain data, or a member over its limit.
 * A `run` that does not fit is left out of the first question, which then ends as one without it; at a later question the call
 * cannot wait.
 */
export function buildPauseEntry(input: PauseEntryInput): PauseEntry | null {
    const { blob, arm, itemAt, assistant, call, request } = input
    const args = snapshotArgs(call.args)
    if (args === null || call.url !== 'internal:folder' || request.view === undefined
        || byteLength(args) > PAUSE_ARGS_BYTES || byteLength(JSON.stringify(request.view)) > PAUSE_VIEW_BYTES) {
        return null
    }
    const view = request.view
    const own = toolsMember(input.report)
    const tools = input.earlierTools === undefined ? own : mergeToolsMembers(input.earlierTools, own)
    const entryOf = (members: { tools: ToolsMember, external?: ExternalMember }, run?: StoredRun): PauseEntry => {
        const entry: PauseEntry = {
            blob,
            arm: { hash: arm.hash, at: arm.at },
            itemAt,
            assistant,
            ask: { tool: call.name, url: 'internal:folder', args, pre: call.pre, summary: request.summary, kind: request.kind, view },
            ...members,
            ...(run === undefined ? {} : { run }),
        }
        return input.steps === undefined ? entry : withEntrySteps(entry, input.steps)
    }
    const { run } = input
    if (run !== undefined) {
        const fitted = byteLength(JSON.stringify(run)) <= PAUSE_RUN_BYTES ? fitMembers(blob, tools, input.external, RUN_CALL_PLACEHOLDER_BYTES) : null
        if (fitted !== null) {
            return entryOf(fitted, run)
        }
        if (run.asked > 1) {
            return null
        }
    }
    const members = fitMembers(blob, tools, input.external, CALL_PLACEHOLDER_BYTES)
    return members === null ? null : entryOf(members)
}

/** The body of a create request: the server's route takes exactly these members. */
export type PauseCreateBody = { key: string, restoreGen: number, hours: number, pause: PauseEntry }

/** How a waiting call ended, as the landing record says it. */
export type PausedCallOutcome = 'ran' | 'denied' | 'refused' | 'stopped' | 'error'

/** Why a run that was asked and went on gave no reply, as the record names it. */
export type NoReply =
    | 'timeout' | 'interrupted' | 'cap-tokens' | 'stopped' | 'rounds' | 'tool-errors' | 'provider-error' | 'request-failed'
    | 'empty-reply' | 'conversation-cap' | 'conversation-full' | 'not-delivered'

export type LandingInput = {
    key: string
    restoreGen: number
    at: number
    /** The baseline stamp the runner reads now: the intake holds a record with another one. */
    stamp: string
    entry: PauseEntry
    outcome: PausedCallOutcome
    reason?: string
    noReply?: NoReply
    /** The bytes of the reply that goes with the record; absent means none. */
    bodyBytes?: number
    /** The steps made after the entry was stored; the record names the entry's and then these. */
    steps?: RunSteps
}

type AskedRow = Pick<FileRow, 'tool' | 'path' | 'to' | 'outcome'>

/** A row of a stored `run` about a change the person was asked about. */
function isAskedRow(row: unknown): row is AskedRow {
    return isObject(row) && row.byAnswer === true && typeof row.tool === 'string' && typeof row.path === 'string'
        && (row.to === undefined || typeof row.to === 'string') && (row.outcome === 'ran' || row.outcome === 'denied')
}

/** The calls the person was asked about before the one the entry holds, oldest first, as the record names them. */
function earlierCalls(run: unknown): Array<{ name: string, summary: string, outcome: 'ran' | 'denied', reason?: 'user' }> {
    const rows: unknown[] = isObject(run) && Array.isArray(run.rows) ? run.rows : []
    return rows.filter(isAskedRow).slice(-EARLIER_CALLS_MAX).map((row) => {
        const args = row.to === undefined ? { path: row.path } : { from: row.path, to: row.to }
        return {
            name: clipToolName(row.tool), summary: redactedStepSummary('internal:folder', row.tool, args), outcome: row.outcome,
            ...(row.outcome === 'denied' ? { reason: 'user' as const } : {}),
        }
    })
}

/**
 * The header line of the landing record of a waiting call: the record the entry ends with. Its `call` names the tool and, for a
 * folder call, the file path only; the arguments, the card summary and the card view never leave the entry. A record of a run
 * that went on (earlier calls, a reason for no reply, or a reply) also needs `paused-run`. The steps are fitted last and give
 * way to everything else.
 */
export function landingHeader(input: LandingInput): string {
    const { key, restoreGen, at, stamp, entry, outcome, reason } = input
    const { ask } = entry
    const { steps: stored, ...blob } = entry.blob
    const before = readStepsMember(stored) ?? NO_STEPS
    const args: unknown = JSON.parse(ask.args)
    const earlier = earlierCalls(entry.run)
    const bodyBytes = input.bodyBytes ?? 0
    // A change that ran in a run that went on, with no reply, always says why.
    const noReply = input.noReply ?? (bodyBytes === 0 && outcome === 'ran' && earlier.length > 0 ? 'request-failed' : undefined)
    const wentOn = earlier.length > 0 || noReply !== undefined || bodyBytes > 0
    const call = {
        name: clipToolName(ask.tool), summary: redactedStepSummary(ask.url, ask.tool, args), outcome, ...(reason === undefined ? {} : { reason }),
        ...(noReply === undefined ? {} : { noReply }),
    }
    const report = entry.tools.ran > 0 || entry.tools.exceptions.length > 0 || (entry.tools.more ?? 0) > 0 ? entry.tools : null
    const external = entry.external ?? null
    const line = (member: ToolsMember | null, servers?: ExternalMember): string => JSON.stringify({
        v: 1, kind: 'reply', key, restoreGen, at, needs: recordNeeds(member, servers !== undefined, true, wentOn), bodyBytes,
        blob: {
            ...blob, stamp, ...(member === null ? {} : { tools: member }), ...(servers === undefined ? {} : { external: servers }), call,
            ...(earlier.length === 0 ? {} : { earlier }),
        },
    })
    const fitted = (external === null ? null : fitExternalHeader(line, report, external)) ?? fitHeader((member) => line(member), report)
    return withSteps(fitted, input.steps === undefined ? before : addSteps(before, input.steps))
}

/** A live waiting call as the listing gives it, without its arguments and card view. */
export type LivePause = {
    state: 'waiting' | 'answered' | 'resuming' | 'continuing'
    /** The number of the question; it grows on every re-ask. */
    question: number
    /** The number `question` had when the current question was first asked. */
    firstQuestion: number
    answer: { d: 'once' | 'deny', at: number } | null
    /** By the server's clock. */
    expired: boolean
    /** Whether the approval of a `resuming` entry no longer holds. */
    voided: boolean
    id: string
    slot: string
    slotAt: number
    conversationId: string
    stamp: string
    arm: { hash: string, at: number }
    itemAt: number
    assistant: string
}

/** One entry of the listing: its claim id, and its members when the class is `live` and this page can read them. */
export type ListedPause = { key: string, claim: string | null, live: LivePause | null }

function isObject(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function claimOf(value: unknown): string | null {
    return isObject(value) && typeof value.id === 'string' ? value.id : null
}

function isLiveState(state: unknown): state is LivePause['state'] {
    return state === 'waiting' || state === 'answered' || state === 'resuming' || state === 'continuing'
}

function questionOf(value: unknown): number {
    return typeof value === 'number' && Number.isSafeInteger(value) && value >= 1 ? value : 1
}

function readLivePause(item: Record<string, unknown>): LivePause | null {
    const { state, answer, expired, voided, pause } = item
    if (item.class !== 'live' || !isLiveState(state)
        || typeof expired !== 'boolean' || !isObject(pause)) {
        return null
    }
    const { blob, arm, itemAt, assistant } = pause
    if (!isObject(blob) || !isObject(arm) || typeof arm.hash !== 'string' || typeof arm.at !== 'number' || typeof itemAt !== 'number'
        || typeof assistant !== 'string' || typeof blob.id !== 'string' || typeof blob.slot !== 'string' || typeof blob.slotAt !== 'number'
        || typeof blob.conversationId !== 'string' || typeof blob.stamp !== 'string') {
        return null
    }
    return {
        state, question: questionOf(item.question), firstQuestion: questionOf(item.firstQuestion),
        answer: isObject(answer) && (answer.d === 'once' || answer.d === 'deny') && typeof answer.at === 'number' ? { d: answer.d, at: answer.at } : null,
        expired, voided: voided === true,
        id: blob.id, slot: blob.slot, slotAt: blob.slotAt, conversationId: blob.conversationId, stamp: blob.stamp,
        arm: { hash: arm.hash, at: arm.at }, itemAt, assistant,
    }
}

/** The listing of the waiting calls, or null when the server did not answer with one. */
export function readPauseListing(answer: RunnerAnswer): ListedPause[] | null {
    const body = answer.body
    if (answer.status !== 200 || !isObject(body) || !Array.isArray(body.items)) {
        return null
    }
    const items: unknown[] = body.items
    return items.flatMap((item) => (isObject(item) && typeof item.key === 'string'
        ? [{ key: item.key, claim: claimOf(item.claim), live: readLivePause(item) }]
        : []))
}

function isToolsMember(value: unknown): value is ToolsMember {
    return isObject(value) && typeof value.ran === 'number' && Array.isArray(value.exceptions)
}

function isExternalMember(value: unknown): value is ExternalMember {
    return isObject(value)
}

function isPauseView(value: unknown): value is PauseView {
    return isObject(value)
}

/** The `cards` of a stored entry, or null when there is none this page can use. */
export function readPauseCards(value: unknown): PauseCards | null {
    if (!isObject(value) || typeof value.readsEpoch !== 'string' || !isObject(value.member)) {
        return null
    }
    return { readsEpoch: value.readsEpoch, member: value.member as JsonObject }
}

function readStoredEntry(value: unknown): PauseEntry | null {
    if (!isObject(value)) {
        return null
    }
    const { blob, arm, itemAt, assistant, ask, tools, external } = value
    if (!isObject(blob) || !isObject(arm) || typeof arm.hash !== 'string' || typeof arm.at !== 'number' || typeof itemAt !== 'number'
        || typeof assistant !== 'string' || !isObject(ask) || !isToolsMember(tools)) {
        return null
    }
    const { tool, args, pre, summary, kind, view } = ask
    if (typeof tool !== 'string' || ask.url !== 'internal:folder' || typeof args !== 'string' || typeof pre !== 'string'
        || typeof summary !== 'string' || (kind !== 'mutating' && kind !== 'third-party') || !isPauseView(view)) {
        return null
    }
    const cards = readPauseCards(value.cards)
    return {
        blob, arm: { hash: arm.hash, at: arm.at }, itemAt, assistant,
        ask: { tool, url: 'internal:folder', args, pre, summary, kind, view },
        tools, ...(isExternalMember(external) ? { external } : {}),
        ...(value.run === undefined ? {} : { run: value.run }),
        ...(typeof value.folderKey === 'string' ? { folderKey: value.folderKey } : {}),
        ...(cards === null ? {} : { cards }),
    }
}

/** A clear answer to the full read of one waiting call. `pause` is set only for a `live` entry this page can read whole. */
export type FullRead =
    | { kind: 'gone' }
    | { kind: 'entry', live: boolean, state: unknown, claim: string | null, voided: boolean, restoreGen: number, pause: PauseEntry | null }

/** What the server said of one entry, or null when it did not answer clearly. */
export function readFullPause(answer: RunnerAnswer): FullRead | null {
    if (answer.status === 404) {
        return { kind: 'gone' }
    }
    const body = answer.body
    if (answer.status !== 200 || !isObject(body)) {
        return null
    }
    const live = body.class === 'live' && typeof body.restoreGen === 'number'
    return {
        kind: 'entry', live, state: body.state, claim: claimOf(body.claim), voided: body.voided === true,
        restoreGen: typeof body.restoreGen === 'number' ? body.restoreGen : 0,
        pause: live ? readStoredEntry(body.pause) : null,
    }
}

/** The values of one read that an approval must send back. `epoch` is null while the assistant's folder is off. */
export type PauseAuth = { epoch: string | null, grants: number }

/** The body of an answer: the server's route takes exactly these members. */
export type PauseAnswerBody =
    | { question: number, d: 'deny' }
    | { question: number, d: 'once', auth: { epoch: string, grants: number } }

/** A clear answer to the read of one waiting call by the page a person answers it on. */
export type Question =
    | { kind: 'gone' }
    | {
        kind: 'entry'
        state: LivePause['state']
        answer: LivePause['answer']
        question: number
        firstQuestion: number
        expired: boolean
        expires: number
        auth: PauseAuth
        pause: PauseEntry
    }

function readAnswer(value: unknown): LivePause['answer'] {
    return isObject(value) && (value.d === 'once' || value.d === 'deny') && typeof value.at === 'number' ? { d: value.d, at: value.at } : null
}

/** Whether the card view holds the members the window draws the change from. */
function isDrawableView(view: PauseView): boolean {
    const { action, folder }: { action: unknown, folder?: unknown } = view
    if (!Array.isArray(action)) {
        return false
    }
    return folder === undefined || (isObject(folder) && isObject(folder.action)
        && (folder.diff === null || (isObject(folder.diff) && Array.isArray(folder.diff.lines))))
}

/**
 * One waiting call for the person who answers it: `gone` when it is no longer open (removed, or dropped by a restore), and
 * null when the server did not answer clearly or this page cannot read the entry, so that nothing is shown or sent.
 */
export function readQuestion(answer: RunnerAnswer): Question | null {
    if (answer.status === 404) {
        return { kind: 'gone' }
    }
    const body = answer.body
    if (answer.status !== 200 || !isObject(body)) {
        return null
    }
    if (body.class === 'dropped') {
        return { kind: 'gone' }
    }
    const { state, question, expired, expires, auth } = body
    if (body.class !== 'live' || !isLiveState(state)
        || typeof question !== 'number' || typeof expired !== 'boolean' || typeof expires !== 'number'
        || !isObject(auth) || typeof auth.grants !== 'number') {
        return null
    }
    const epoch = auth.epoch === null ? null : typeof auth.epoch === 'string' ? auth.epoch : undefined
    if (epoch === undefined) {
        return null
    }
    const pause = readStoredEntry(body.pause)
    if (pause === null || !isDrawableView(pause.ask.view)) {
        return null
    }
    return {
        kind: 'entry', state, answer: readAnswer(body.answer), question, firstQuestion: questionOf(body.firstQuestion), expired, expires,
        auth: { epoch, grants: auth.grants }, pause,
    }
}

/** The waits before the second and the third try of a read a resume needs an answer to. */
const RESUME_RETRY_MS: readonly number[] = [2_000, 4_000]

/**
 * At most three tries of a read that answers null for no clear answer. No try follows an abort; what a resume needs is then
 * missing and the call does not run.
 */
export async function triedRead<T>(read: () => Promise<T | null>, aborted: () => boolean, sleep: (ms: number) => Promise<void>): Promise<T | null> {
    for (let step = 0; ; step++) {
        let got: T | null
        try {
            got = await read()
        } catch {
            got = null
        }
        const wait = RESUME_RETRY_MS[step]
        if (got !== null || wait === undefined || aborted()) {
            return got
        }
        await sleep(wait)
        if (aborted()) {
            return null
        }
    }
}

/** Why the resume approver did not let the call go. */
export type ResumeRefusal = 'mismatch' | 'revoked' | 'unavailable'

/**
 * The approver of a resume. It says `once` only for the recorded tool on the recorded arguments and file hash, with the Undo
 * that was offered, while a fresh read still shows this runner's claim on a live entry whose approval holds.
 */
export function createResumeApprover(host: {
    recorded: PauseAsk
    claim: string
    /** The fresh read of the entry, or null when there is no clear answer. */
    read: () => Promise<FullRead | null>
    refuse: (why: ResumeRefusal) => void
}): NonNullable<ToolLoopState['approve']> {
    const { recorded } = host
    const deny = (why: ResumeRefusal): LoopAnswer => {
        host.refuse(why)
        return { decision: 'deny', by: 'policy' }
    }
    return async (ask) => {
        if (ask.call.name !== recorded.tool || ask.call.url !== recorded.url || snapshotArgs(ask.call.args) !== recorded.args
            || ask.call.pre !== recorded.pre
            || (recorded.view.folder?.undo === 'available' && ask.request.view?.folder?.undo !== 'available')) {
            return deny('mismatch')
        }
        const found = await host.read()
        if (found === null) {
            return deny('unavailable')
        }
        if (found.kind !== 'entry' || !found.live || found.state !== 'resuming' || found.claim !== host.claim || found.voided) {
            return deny('revoked')
        }
        return { decision: 'once', by: 'user' }
    }
}

/** What one resume saw, from which its record is decided. */
export type ResumeFacts = {
    /** Whether the recorded call was handed to its client. */
    dispatched: boolean
    step: ToolStepOutcome | null
    /** The run or the hold was stopped. */
    aborted: boolean
    /** A readable state document said that the global switch is off. */
    switchOff: boolean
    /** The schedule, or its tool authority, is not what the call was recorded under. */
    changed: boolean
    approver: ResumeRefusal | null
    /** Something the call needs gave no answer or was not there. */
    unavailable: boolean
    /** The reason the gate gave for refusing. */
    gate: string | null
}

export function newResumeFacts(): ResumeFacts {
    return { dispatched: false, step: null, aborted: false, switchOff: false, changed: false, approver: null, unavailable: false, gate: null }
}

/** The outcome of a claimed call, from the first row that applies: what a dispatched call said, else why it was not sent. */
export function resumeOutcome(facts: ResumeFacts): { outcome: PausedCallOutcome, reason?: string } {
    const { dispatched, step, gate } = facts
    if (dispatched) {
        if (step === 'ran' || step === 'error') {
            return { outcome: step }
        }
        if (step === 'refused') {
            return { outcome: step, ...(gate === null ? {} : { reason: gate }) }
        }
        // The call may have run, so it is never reported as stopped.
        return { outcome: 'error', reason: 'interrupted' }
    }
    if (facts.aborted || facts.switchOff) {
        return { outcome: 'stopped' }
    }
    if (facts.changed) {
        return { outcome: 'refused', reason: 'schedule' }
    }
    if (facts.approver !== null) {
        return { outcome: 'refused', reason: facts.approver }
    }
    return { outcome: 'refused', reason: facts.unavailable ? 'unavailable' : (gate ?? 'unavailable') }
}

/** The waits before the second and the third try of a create. No Stop of the run cuts them short. */
const CREATE_RETRY_MS: readonly number[] = [2_000, 4_000]

/**
 * How a create ended: `stored` (the server holds the entry), `refused` (nothing was stored, and no earlier try could have
 * stored it), `restored` (the data was restored), `unclear` (no clear answer, so the entry may or may not be stored).
 */
export type CreateResult = 'stored' | 'refused' | 'restored' | 'unclear'

function codeOf(body: unknown): unknown {
    return typeof body === 'object' && body !== null && 'code' in body ? body.code : null
}

/**
 * Posts one create with at most three tries of the same bytes. A transport failure, a 5xx, a locked server and a moved
 * schedule file are tried again. No try follows a restore.
 */
export async function postPause(create: () => Promise<RunnerAnswer>, restored: () => boolean, sleep: (ms: number) => Promise<void>): Promise<CreateResult> {
    let maybeStored = false
    for (let step = 0; ; step++) {
        if (restored()) {
            return 'restored'
        }
        let answer: RunnerAnswer | null
        try {
            answer = await create()
        } catch {
            answer = null
        }
        if (answer === null) {
            maybeStored = true
        } else {
            const body = answer.body
            if (answer.status === 200 && typeof body === 'object' && body !== null
                && (('stored' in body && body.stored === true) || ('exists' in body && body.exists === true))) {
                return 'stored'
            }
            const code = codeOf(body)
            if (answer.status === 409 && code === 'schedule-outbox-stale') {
                return 'restored'
            }
            const again = answer.status === 423 || answer.status >= 500 || (answer.status === 409 && code === 'schedule-rev')
            if (!again) {
                return !maybeStored && answer.status >= 400 ? 'refused' : 'unclear'
            }
            maybeStored ||= answer.status >= 500
        }
        const wait = CREATE_RETRY_MS[step]
        if (wait === undefined) {
            return 'unclear'
        }
        await sleep(wait)
    }
}

/** What the pause approver of one run asks of its owner. */
export type PauseHost = {
    /** Whether a call of this run is being stored or is stored; at most one is. */
    posted: () => boolean
    setPosted: (posted: boolean) => void
    /** What has ended the run so far; a restore wins over a Stop, the minutes limit and a switch-off. */
    cut: () => 'restore' | 'stopped' | null
    /** The create request for this call, from the run's state at this moment; null when the call cannot wait. */
    build: (ask: LoopAsk) => PauseCreateBody | null
    create: (body: PauseCreateBody) => Promise<RunnerAnswer>
    sleep: (ms: number) => Promise<void>
    /** Ends the run: stored (`paused`), not clearly stored (`unclear`) or overtaken by a restore. */
    end: (cause: 'paused' | 'pause-unclear' | 'restore') => void
    /** Ends the stored question of a run that was stopped meanwhile. */
    endStopped: (body: PauseCreateBody) => Promise<void>
    /** Given the whole work of one create before anything is awaited, so the run can wait for it after its request ended. */
    track: (work: Promise<void>) => void
}

/**
 * The approver of an unattended run that may hold one call: it never approves. It stores the call as a waiting call and ends
 * the run; every other call, and a call that cannot wait, is refused as the run's policy says. A run goes on as if the call
 * had been refused only when nothing can have been stored.
 */
export function createPauseApprover(host: PauseHost): NonNullable<ToolLoopState['approve']> {
    const refused: LoopAnswer = { decision: 'deny', by: 'policy' }
    const store = async (body: PauseCreateBody): Promise<void> => {
        const result = await postPause(() => host.create(body), () => host.cut() === 'restore', host.sleep)
        const cut = host.cut()
        if (result === 'restored' || cut === 'restore') {
            host.end('restore')
        } else if (result === 'refused') {
            host.setPosted(false)
        } else if (cut === 'stopped') {
            await host.endStopped(body)
        } else {
            host.end(result === 'stored' ? 'paused' : 'pause-unclear')
        }
    }
    return async (ask) => {
        if (host.posted()) {
            return refused
        }
        const body = host.build(ask)
        if (body === null) {
            return refused
        }
        host.setPosted(true)
        const work = store(body).catch((error: unknown) => {
            console.error('Schedules: A waiting call was not stored:', error)
            host.end('pause-unclear')
        })
        host.track(work)
        await work
        return refused
    }
}
