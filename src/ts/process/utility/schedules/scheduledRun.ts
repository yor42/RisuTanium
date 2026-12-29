import { sha256Hex } from 'src/ts/assetHash'
import type { JsonObject, JsonValue } from 'src/ts/storage/blockFrame'
import type { RunKeepAlive } from '../runKeepAlive'
import { restoreInProgress } from '../../../drive/restoreInProgress'
import { getModelInfo } from '../../../model/modellist'
import { getModelContextLimit } from '../../../model/modelData/modelDataService.svelte'
import { DBState } from '../../../stores.svelte'
import { isUnfinishedStopReason, stopReasonOf } from '../../request/finishReason'
import type { Database } from '../../../storage/database.svelte'
import type { UsageSinkEntry } from '../../../usage/usageCapture'
import type { PresetRequestRest } from '../../mcp/delegateSink'
import type { AdvertisedTool } from '../advertisedFor'
import { productionRunCommitDeps, saveAndWait, type RunCommitDeps } from '../../../pluginImport/commitWait'
import type { OpenAIChat } from '../../index.svelte'
import type { requestDataResponse } from '../../request/request'
import { limitInterceptorsFor } from '../../request/interceptorSuppression'
import type { LoopAsk, ToolLoopState } from '../../request/toolLoop'
import { checkSummary, effectiveSummaryBytes, overWindow, shouldAutoCompact, summaryMaxTokens } from '../conversations/compaction'
import { readUtilityLimits } from '../conversations/conversationLimits'
import { findAssistant } from '../assistants/assistantModel'
import { readChecklist, type ChecklistItem } from '../conversations/checklist'
import { boundAssistantTurn, readOnlyReason, type Conversation, type Turn } from '../conversations/conversationModel'
import { draftsOfMember, IRIS_CARDS_KEY } from '../conversations/irisCards'
import {
    appendUserTurn, conversationBytes, entryGuardTripped, getSavedConversation, recordPresetOf, settleAssistantTurn,
} from '../conversations/conversationStore'
import { addUsage, capLimit, capReached, emptyUsage, readCap, readUsage, usedTokens } from '../conversations/conversationUsage'
import { USED_MEMORY_KEY, type UsedMemoryMember } from '../conversations/usedMemory'
import { applyTurnScope, buildTurnScope } from '../turnScope'
import {
    addUsageTo, createPageRunKeepAlive, estimatePrompt, newToolFreeLoop, reloadOpenConversation, requestWithPreset, resolvePresetCopy,
    guardsRequests, requestSummary, utilityCannotSave, utilityConversation, type PresetCopy, type PresetRequestArg, type SummaryReply, type UtilityMode,
} from '../utilityConversation.svelte'
import { looseToolsTicked, refreshLooseTools } from '../library/looseTools.svelte'
import { abortUtilityRun, onUtilityRunEnded, startUtilityRun, utilityRunLive, type UtilityRun } from '../utilityRuns.svelte'
import { randomUuid } from '../../../util/randomUuid'
import { scheduleArmHashInput } from './scheduleArmHash'
import type { NoteAttemptResult, ScheduleClaimPort, ScheduleRunView, ScheduleSnapshotRead } from './scheduleClaimPort'
import {
    continuationNote, continuedCreateNeedsYes, groupRows, isCalledRow, readStoredRun, runFormatGoesOn, type FileRow, type RunRow, type StoredRun,
} from './runContinuation'
import type { ContinuedLoopRun, RecordingRunLoop } from './unattendedRun'
import { exceptionReportHeader, fitHeader, mergeToolsMembers, pageMessageId, pageReplyId, recordNeeds, schedRunId, toolsMember, type ToolsMember, type ToolsReport } from './schedTools'
import { fitExternalHeader, fitExternalMember, mergeExternalMembers, type ExternalMember } from './schedExternal'
import { fitWaiting, waitingTokens, withSummaries, withWaiting, type WaitingReply } from './waitingReplies'
import { DELIVERY_RETRY_MS, deliveryEnd, postRecord, utf8ToBase64 } from './nodeDelivery'
import { basisOf, summaryHeader, type SummaryBlob } from './summaryRecord'
import { addSteps, fitTurnSteps, NO_STEPS, readStepsMember, withSteps, type RunSteps } from './schedSteps'
import { noticeName } from './runCopy'
import type { ScheduleClaimTicket } from './scheduleClaimRegistry'
import { recallRunNotes, runMemoryNow, runPromptMessages } from './runNotes'
import { planRunSummary, storeRunSummary, summarySourceOf, type SummarySource } from './runSummary'
import { dueSlot, readWallTrigger, type DueResult, type WallTrigger } from './scheduleDue'
import { SCHEDULE_GRACE_MS } from './scheduleGrace'
import { cappedReplyTokens, capMinutesMs, lateMinutesFor, tooLate, type ScheduleAbortCause, type ScheduleCaps, type ScheduleOutcomeReport, type ScheduleRunEntry, type ScheduleRunState } from './scheduleLedger'
import { readSchedules, type ScheduleView } from './scheduleList'
import type { FolderTarget } from '../../mcp/folder/folderApproval'
import { notePageRun } from './pageRunMirror.svelte'
import { emitScheduleRunEvent, reportOutcomes, type ScheduleRunEvent } from './scheduleRunEvents'
import { runOnExceptionOf, runPauseOf, runToolsOf, type ScheduleOnException } from './scheduleRunRule'
import { scheduleBoundAssistant, schedulePresetId, scheduleRunModel } from './scheduleRunTarget'
import { createRunServices, type RunServices } from './runServices'
import { ARM_AUTH_OFF, scheduleStateSealed, type ScheduleArmAuth } from './scheduleState'
import { scheduledRequestRest } from './scheduledRequestRest'
import { CARDS_ATTEMPT, CHECKLIST_ATTEMPT, PAUSE_ATTEMPT, SUMMARY_ATTEMPT, schedRecordKey } from './scheduleRecordKey'
import { cardsHeader } from './cardsRecord'
import { checklistHeader, listBasis } from './checklistRecord'
import {
    buildPauseEntry, createPauseApprover, createResumeApprover, landingHeader, newResumeFacts, postPause, readFullPause, readPauseListing, resumeOutcome, RUN_ASKED_MAX, triedRead,
    type FullRead, type ListedPause, type LivePause, type NoReply, type PauseAsk, type PauseCards, type PauseCreateBody, type PauseEntry, type PausedCallOutcome,
    type ResumeFacts,
} from './pausedCall'
import type { NodePauseSeams } from './nodePauses'
import type { ShownExternalMember } from './schedExternal'
import type { RunnerAnswer } from './nodeRunnerTransport'
import { carriesSecretReference, parsePreviewRequest } from './schedulePrepare'
import { isPluginModel } from '../../../model/pluginModel'
import type { TaskPreset } from '../taskPreset'
import type { BaselineStamp } from '../../../storage/store2/baselineStamp'
import type { TokenUsage } from '../../../usage/usageTypes'

/**
 * The page runner of scheduled runs: a due slot of an armed `run` item sends its text to the item's Utility conversation as an
 * ordinary user turn (marked `sched`), requests one reply (tool-free unless the item is a tool item, below) and stores it, and
 * records how it ended in the schedule ledger. It runs only on the Tauri store and only while the page is visible, one scheduled
 * run at a time page-wide.
 *
 * Every write decision is made by the claim port; this module reaches the state file through that port only, apart from the
 * synchronous seal read. Order of one slot: static preconditions (`skipped`, once, whatever the lateness), the Node runner's
 * allowed plugins (skipped likewise, or left for a later pass), the grace (`missed`),
 * the waits (the conversation is busy, a restore is under way, saving is parked), the claim, then one synchronous stretch that
 * re-checks everything the claim could not and starts the run and appends the turn (after the summary, where one is due,
 * below). The reply is stored, its commit confirmed
 * by the save loop and only then is the ledger written `done`, so a `done` entry never precedes a committed reply.
 *
 * A conversation that reached 80% of the model's window is summarized first, when that helps (`runSummary.ts`): after the
 * claim and before the run's message is stored, so the summary never covers it. The run is live from the start of the summary.
 * A summary that fails ends the run `failed: summary` and sends nothing more. Its tokens are counted in the day like an
 * attempt's. On the page every end before the message leaves the conversation as it was or with one complete new summary. No
 * step of this awaits a save commit: a commit can wait for a live run.
 *
 * The Node runner writes no summary to the conversation: it posts it as an outbox record of its own (`summaryRecord.ts`),
 * before it counts its tokens in the day and before it asks for the reply, which it asks for only once the server kept the
 * summary. A page stores it later; until then it is read with the waiting replies. Its summary covers saved turns only, never a
 * waiting reply and never a last user turn without a reply, and the test of the window counts the waiting replies.
 *
 * A run reads what a typed send of the conversation would (`runNotes.ts`): the checklist, and where memory is on
 * the notes and past chats that match the schedule's text, chosen once per part and checked again for every request. A reply
 * the page stores itself names what its request quoted; a record, a waiting call and a landing do not.
 *
 * A tool run may replace the checklist. In the desktop app the new list is stored in the same step as the reply, and only while the
 * stored list is still the one the request carried; otherwise the stored one stays and the run's report says so. The Node runner
 * posts the list as an outbox record of its own (`checklistRecord.ts`) after the server kept the reply; a page stores it later,
 * and until then it is read with the waiting replies.
 *
 * A tool run that may change characters and settings prepares suggestion cards. In the desktop app they are stored in the reply
 * turn and applied after it is saved. The Node runner changes nothing: it posts them as an outbox record of their own
 * (`cardsRecord.ts`) after the server kept the reply, whose body stays the text alone. Of a run that stopped to ask, the
 * server builds that record itself at the landing, from the cards the runner hands over or else those of the waiting call.
 *
 * A run is tool-free unless it is an item marked `tools`, on a page that supplies `loopFor` (the Node runner and the desktop
 * app), whose arm holds the tool authority. An item marked `tools` is skipped as `tools-marked` before the claim on every page
 * with neither `loopFor` nor the Node runner seams. A tool-free run offers no tool, its loop is exhausted before the first round
 * so a tool request ends the reply, and the reply streams; a Hybrid run limits plugin body interceptors like an attended one.
 * A tool run takes its loop from `loopFor` (`unattendedRun.ts`): the reply is requested whole and a call that was dispatched is
 * never retried. A plugin model gets no tool loop and no server is opened, on either host; the Node runner runs one only with a
 * plugin the user allowed on the server (`NodeRunnerSeams.plugins`).
 *
 * On the Node runner the record carries what the run did (`tools`) and what went to the picked servers (`external`), and a run
 * that ends without a reply reports, in an `exception-report` record, best effort, the calls it refused under a `deny` or
 * `notify` policy and, whatever the policy, its picked servers. On the desktop the reply turn holds the servers and steps, and
 * `pageReport` is handed the refused calls and, for a run without a stored reply, the servers.
 *
 * On a runner that can hold a call (`PauseRunnerSeams.pauses`: the Node runner, or the desktop app's `pagePause`), an entry
 * that says `pause` may end a run at a folder write no saved permission covers: the call is stored as a waiting call
 * (`pausedCall.ts`), on the server or in the desktop's own store, the run ends `failed: paused` and it sends neither a reply
 * nor an `exception-report`. On the desktop the run takes its own message back out of the conversation (`takeBack`), and the
 * message and the reply land together when the question ends (`pauseLanding.ts`).
 *
 * Such a runner also ends waiting calls, before the due slots of a pass. An entry that was denied, expired or whose schedule
 * changed lands without running. An approved one is claimed, runs the recorded call once through the normal gate with no model
 * request and lands what came of it. The claim is stored before the call is sent, and after it the entry ends in the same
 * try: nothing claims it again.
 *
 * When that call ran and the entry, the server and the request format allow it, the run goes on: a new loop, built like a run's
 * own and with no approval of the recorded call, sends the schedule's message with a note of what was done, and the reply (or
 * why there is none) lands with the change. That loop's approver can store a further question under the same key, up to three
 * per run, and never approves; with no question left the change is refused and reported. A new file under a name of the model's
 * own needs a yes there, whatever saved permission covers it, once the run made one. A Deny in time goes on the same way with
 * no change made, and the claim alone says so. A run that went on is never started twice: an entry met `continuing` at the
 * start of a step lands as cut off.
 *
 * No turn of a delivered reply is stored until a page imports it, so before a claim the Node runner reads the replies and
 * summaries of the conversation that still wait on the server (`waitingReplies.ts`) and adds them to the request and to the
 * token count. Without a clear answer nothing is claimed and the slot, or the answered call, is left for a later pass.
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
    /**
     * The tool loop of one run of an item marked `tools`, or null for the tool-free one (`newToolFreeLoop`, which never executes a
     * tool). Present on the Node runner page and the desktop app; asked once per run, after the claim. A rejection ends the run
     * `failed` at once.
     */
    loopFor?: (run: LoopRun) => Promise<RunLoop | null>
    /** Present only on the Node runner page: the run takes the delivery path of `NodeRunnerSeams` instead of writing the conversation. */
    nodeRunner?: NodeRunnerSeams
    /**
     * Present only on the desktop app: what a paused run needs there. It is read ahead of `nodeRunner`'s members of the same
     * names, and a run with it still writes the conversation itself.
     */
    pagePause?: PauseRunnerSeams
    /**
     * Present only on the desktop app: told once per claimed run of an item marked `tools`, before the run settles, what the page
     * has to show. Best effort: a rejection is logged and never changes how the run ends.
     */
    pageReport?: (report: PageRunReport) => Promise<void>
}

/** What a run on the page hands `pageReport`. */
export type PageRunReport = {
    /** The journal and audit run id. */
    run: string
    id: string
    name: string
    conversationId: string
    /** The refused calls; null under the `skip` policy or without one. */
    tools: ToolsMember | null
    /** The picked servers; null when none were picked or the stored reply holds them. */
    external: ShownExternalMember | null
    /** Whether the run ended with a stored reply. */
    replied: boolean
}

/** What `loopFor` is given for one run. */
export type LoopRun = {
    id: string
    slot: string
    slotAt: number
    mode: UtilityMode
    conversationId: string
    /** The bound assistant's id; null when the conversation is unbound. */
    assistantId: string | null
    /** What is left of the day's tokens: read at the claim, lowered by every counted try; null when the claim could not say. */
    tokensLeft: number | null
    policy: ScheduleOnException
    signal: AbortSignal
    copy: PresetCopy
    /** Sends one request on the run's preset (a sub-task's). */
    request: (rest: PresetRequestRest, signal: AbortSignal | null) => Promise<requestDataResponse>
    /** The tool authority the item's arm holds now, read fresh; null when it cannot be read. Every read is handed to `services`. */
    readAuth: () => Promise<ScheduleArmAuth | null>
    /** The servers picked for the run; present for an item marked `tools`. */
    services?: RunServices
    /** Counts a settled sub-task request's usage with the run's own. */
    usage: (entry: UsageSinkEntry) => void
    /** Ends the run keeping what it did; the run settles `failed: cap-tokens`. */
    end: (cause: 'day-tokens') => void
    /** Put on the loop: what a call no saved permission covers is asked of. Absent, such a call is refused. */
    approve?: ToolLoopState['approve']
    /** Put on the loop: what takes a saved permission away from its calls. Absent, saved permissions apply. */
    authorityCeiling?: ToolLoopState['authorityCeiling']
}

/**
 * A run's tool loop, whether it executed a tool and, for a tool loop, what it advertised and what it did. `tools` present means
 * the request offers them and is not streamed.
 */
export type RunLoop = {
    state: ToolLoopState
    executedTool: () => boolean
    tools?: AdvertisedTool[]
    report?: () => ToolsReport
    /**
     * The steps of the loop's calls so far, as a turn stores them. A change of the checklist reads as refused unless
     * `checklistTaken` says that the list is stored with the turn.
     */
    steps?: (checklistTaken?: boolean) => RunSteps
    /** Present when the run is offered the checklist tool: the list it last sent (null for none), and the report that the stored one was kept. */
    checklist?: { items: () => ChecklistItem[] | null, kept: () => void }
    /** The request's running token total, for the day check between rounds. */
    usageProgress?: PresetRequestRest['usageProgress']
    /** The members the reply turn gets for the run's suggestions; asked once, when the turn is built. */
    cards?: () => JsonObject
}

/** The server's answer to one outbox append: the status and the error `code` of its JSON body (null when there is none). */
export type NodeAppendAnswer = { status: number, code: string | null }

/** The schedule, slot and conversation of a run whose message `takeBack` removes. */
export type PausedRun = { id: string, slot: string, slotAt: number, conversationId: string }

/** What a host that can hold a call supplies for it. */
export interface PauseRunnerSeams {
    /** Whether the outbox is at its caps; null when the host cannot say. */
    outboxFull: () => Promise<boolean | null>
    baselineStamp: () => BaselineStamp
    /** The host's waiting calls, asked for once per run of an entry that says `pause`; null when it holds none. */
    pauses?: () => Promise<NodePauseSeams | null>
    /** The replies, summaries and checklists of a conversation that wait for a page to import them; null without a clear answer. */
    waitingReplies?: (conversationId: string) => Promise<WaitingReply[] | null>
    /**
     * Removes a paused run's own unanswered message; false when it could not, and then no step of that call is taken. Only the
     * desktop app sets it: the Node runner appends no turn.
     */
    takeBack?: (run: PausedRun) => boolean
}

/**
 * What the Node runner page supplies in place of the conversation writes: nothing it does touches store2. The reply, and a
 * summary made for it, go to the server's outbox and `done` is written only after the server kept the reply.
 */
export interface NodeRunnerSeams {
    /** Posts one outbox record: the header line exactly as built and the body in base64. Rejects on a transport failure. */
    append: (headerLine: string, body64: string) => Promise<NodeAppendAnswer>
    /** Whether the outbox is at its caps; null when the server cannot say. */
    outboxFull: () => Promise<boolean | null>
    /** The state doc's restore generation as this runner reads it now; null when it cannot be read. */
    restoreGen: () => Promise<number | null>
    baselineStamp: () => BaselineStamp
    /**
     * The server's waiting calls, asked for once per run of an entry that says `pause`; null when the server holds none. Without
     * this member `pause` is not read and such an entry runs as `deny`.
     */
    pauses?: () => Promise<NodePauseSeams | null>
    /**
     * The replies, summaries and checklists of a conversation that wait for a page to import them; null without a clear answer. Without this
     * member there are none.
     */
    waitingReplies?: (conversationId: string) => Promise<WaitingReply[] | null>
    /**
     * Asked before a due slot is claimed, with the model id of a plugin model and null for any other. `refused`: no plugin
     * allowed on the server answers the model. `later`: it cannot be told yet, so nothing is claimed.
     */
    plugins: (modelId: string | null) => Promise<'go' | 'refused' | 'later'>
}

/** The stored checklist as text, to tell whether it changed. */
function checklistText(saved: Conversation): string {
    return JSON.stringify(saved.record.checklist ?? null)
}

/** The usage a Node reply carries in its record: what the provider reported, summed over every attempt; null when nothing was reported. */
function sumReported(entries: readonly Pick<UsageSinkEntry, 'reported'>[]): TokenUsage | null {
    const sum: TokenUsage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }
    let any = false
    for (const entry of entries) {
        if (entry.reported !== null) {
            any = true
            sum.input += entry.reported.input
            sum.output += entry.reported.output
            sum.cacheRead += entry.reported.cacheRead
            sum.cacheWrite += entry.reported.cacheWrite
        }
    }
    return any ? sum : null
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
    updatedAt: number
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
    /** The preset `copy` was made from. */
    preset: TaskPreset | null
    /** The canonical hash input the arm confirmed (null when the item can never be armed). */
    input: string | null
    /** Whether the entry is marked to use tools; a page with no tool runner skips it before the claim. */
    tools: boolean
    /** What a refused tool call does (`onException`); meaningful only with `tools`. */
    policy: ScheduleOnException
}

type RunContext = {
    cause: ScheduleAbortCause | 'timeout' | 'day-tokens' | 'paused' | 'pause-unclear' | null
    run: UtilityRun | null
    settleWait: AbortController
    /** Node runner: the time the delivery window (append and settle) ends; set when the reply is complete. */
    windowEnd: number | null
    /** Node runner: the restore generation the claim was made under (the record's header carries it). */
    restoreGen: number
    /** The arm hash the claim was made under; the tool authority is read against it for every call. */
    armHash: string | null
    /** When that arm was made; null for an item with no arm. */
    armAt: number | null
    /** What is left of the day's tokens: read at the claim, lowered by every counted try; null when the claim could not say. */
    tokensLeft: number | null
    /** The attempt the run is on (the final one when it ends); its record key names the `exception-report`. */
    attempt: number
    /** Whether the run reached the delivery of its reply, so an `exception-report` is never added to a delivered reply. */
    reachedDelivery: boolean
    /** Page: the stored reply turn holds the servers' report. */
    replyHoldsServers?: boolean
    /** What the run's tool loop reports, once the loop exists. */
    report: (() => ToolsReport) | null
    /** The steps of the run's tool loop, once the loop exists. */
    steps: ((checklistTaken?: boolean) => RunSteps) | null
    /** The run's server connections; kept here so a loop that cannot be built never loses them. */
    services: RunServices | null
    /** Whether a call of the run is being stored or is stored: at most one is, and such a run sends no `exception-report`. */
    pausePosted: boolean
    /** The work of the latest create, which outlives the request a Stop ends; the run waits for it before it ends. */
    pauseWork: Promise<void> | null
    /** The run's tool loop, once it exists. */
    loop: RecordingRunLoop | null
    /** What the provider reported so far, over the earlier parts and this one. */
    usage: (() => TokenUsage | null) | null
    /** The waiting replies, summaries and checklists read before the claim, and the summary the run posted. */
    waiting: WaitingReply[]
    /** Node runner: the digest of the list the last request carried; set only where the run is offered the checklist tool. */
    checklistBasis?: string
    /** The bound assistant and its reads epoch from before the loop was built; a suggestion-cards record names them. */
    reads?: { assistantId: string, readsEpoch: string }
}

type Attempt =
    | { kind: 'text', text: string, unfinished: boolean, tokens: number }
    | { kind: 'aborted', tokens: number }
    | { kind: 'failed', reason: string, transient: boolean, tokens: number }

type Verdict = { state: Exclude<ScheduleRunState, 'claimed'>, reason?: string, tokens: number }

/** The complete reply of one part of a run, as the Node runner hands it on. */
type ReplyParts = { text: string, unfinished: boolean, attempt: number, tokens: number, usage: TokenUsage | null, startedAt: number }

/**
 * What one part of a run differs in. An ordinary run is one part; a run that goes on after a person's answer has a further one,
 * which starts from what the earlier parts did.
 */
type RunPart = {
    /** The text of the user turn a request of the Node runner adds, where no stored turn holds it. */
    userText: string
    /** Counts the tokens of the last attempt before attempt `n`. */
    note: (n: number, tokens: number) => Promise<NoteAttemptResult>
    /**
     * Delivers the complete reply of a run that stores no turn itself: every Node part and every continuation. Null is the
     * page's own first part, which writes the conversation.
     */
    deliver: ((reply: ReplyParts) => Promise<Verdict>) | null
    /** The approver of a run that may hold a call; undefined for one that may not. */
    approver: (usageSoFar: () => TokenUsage | null) => Promise<ToolLoopState['approve']>
    /** What the part's tool loop starts with, from the earlier parts; null for a first part. */
    seed: { rounds: number, covers: number, earlier: readonly RunRow[], cards?: PauseCards } | null
    /** The usage of the earlier parts, which a record of this part adds its own to. */
    usage: TokenUsage | null
}

/** What one pass read of the schedule a waiting call came from: the item's input then, its hash and the arm that confirms it. */
type ResumeRead = { input: string | null, armHash: string | null, view: ScheduleRunView | undefined }

/** A waiting call as one pass sees it: its key, the claim id the listing shows and its members. */
type Waiting = { key: string, claim: string | null, live: LivePause }

/** A claimed call that ran, or a claimed Deny, whose run goes on: what `continueRun` starts from. */
type Continuation = {
    node: PauseRunnerSeams
    pauses: NodePauseSeams
    key: string
    live: LivePause
    entry: PauseEntry
    stored: StoredRun
    answer: 'once' | 'deny'
    /** The change the person was asked about: what the recorded call made, or what was not allowed. */
    asked: FileRow[]
    /** The covers of the per-run change limit the recorded call used. */
    covers: number
    item: Item
    copy: PresetCopy
    claim: string
    restoreGen: number
    startedAt: number
    caps: ScheduleCaps
    ctx: RunContext
    run: UtilityRun
    keepAlive: RunKeepAlive
    clearMinutes: () => void
}

/** How a landing record was answered: `stale` after a restore, `refused` for a reply the server will not take, else kept. */
type FinishResult = 'sent' | 'stale' | 'refused' | 'kept'

/** The reasons a record may name for a run that went on and has no reply. */
const NO_REPLY_REASONS: readonly NoReply[] = [
    'timeout', 'interrupted', 'cap-tokens', 'stopped', 'rounds', 'tool-errors', 'provider-error', 'request-failed', 'empty-reply',
    'conversation-cap', 'conversation-full', 'not-delivered',
]

/** A run's reason for ending as a record names it; any other reason reads as a request that failed. */
function noReplyOf(reason: string | undefined): NoReply {
    const token = reason?.replaceAll(' ', '-')
    return NO_REPLY_REASONS.find((known) => known === token) ?? 'request-failed'
}

/** Why a live run that was ended has no reply, or null while nothing ended it. */
function endReason(ctx: RunContext, run: UtilityRun): 'timeout' | 'interrupted' | 'cap-tokens' | 'stopped' | 'paused' | 'not-delivered' | null {
    if (ctx.cause === 'timeout') {
        return 'timeout'
    }
    if (ctx.cause === 'restore' || scheduleStateSealed()) {
        return 'interrupted'
    }
    if (ctx.cause === 'paused') {
        return 'paused'
    }
    // The create got no clear answer, so the run can neither wait for the call nor go on as if it was refused.
    if (ctx.cause === 'pause-unclear') {
        return 'not-delivered'
    }
    // The day's token limit ended the run itself; it keeps what it did and is no Stop.
    if (ctx.cause === 'day-tokens') {
        return 'cap-tokens'
    }
    return ctx.cause === 'cancelled' || run.signal.aborted ? 'stopped' : null
}

/** A refused count of a summary's tokens as the run's end. Only a `cap-tokens` refusal wrote them; the others leave them for the settle. */
function refusedSummaryNote(note: Extract<NoteAttemptResult, { ok: false }>, tokens: number): Verdict {
    if (note.reason === 'cap-tokens') {
        return { state: 'failed', reason: 'cap-tokens', tokens: 0 }
    }
    const stopped = note.reason === 'cancelled' && note.cause !== 'restore'
    return { state: 'failed', reason: stopped ? 'stopped' : 'interrupted', tokens }
}

/** Why a part that was ended before its request has no reply, or null while nothing ended it. */
function endedBy(ctx: RunContext, run: UtilityRun): NoReply | null {
    if (ctx.cause === 'timeout') {
        return 'timeout'
    }
    if (ctx.cause === 'cancelled' || (ctx.cause === null && run.signal.aborted)) {
        return 'stopped'
    }
    return ctx.cause === null ? null : 'interrupted'
}

/** The reason a record names for a run that was ended while a further question was stored. */
function stoppedAs(ctx: RunContext, run: UtilityRun): NoReply {
    return ctx.cause === 'day-tokens' ? 'cap-tokens' : (endedBy(ctx, run) ?? 'stopped')
}

/** What a further question of a run that went on adds to what a first one is built from. */
type Further = {
    claim: string
    /** The number of the question before. */
    asked: number
    /** What the earlier parts reported, the change that was asked about included. */
    tools: ToolsMember
    external: ExternalMember | null
    /** The steps of the earlier parts. */
    steps: RunSteps
    /** The suggestions of the earlier parts. */
    cards?: PauseCards
}

/** The usage a waiting call's blob carries; null when it holds none. */
function usageOf(blob: Record<string, unknown>): TokenUsage | null {
    const rule = blob.readRule
    const usage = isObject(rule) ? rule.usage : null
    if (isObject(usage)) {
        const { input, output, cacheRead, cacheWrite } = usage
        if (typeof input === 'number' && typeof output === 'number' && typeof cacheRead === 'number' && typeof cacheWrite === 'number') {
            return { input, output, cacheRead, cacheWrite }
        }
    }
    return null
}

function withUsage(blob: Record<string, unknown>, usage: TokenUsage | null): Record<string, unknown> {
    return isObject(blob.readRule) ? { ...blob, readRule: { ...blob.readRule, usage } } : blob
}

function isObject(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** The row of a change the person did not allow, with the paths the gate judges; null when they cannot be read. */
async function deniedRowOf(ask: PauseAsk): Promise<FileRow | null> {
    const [{ WORKSPACE_DENY_PATH_ARGS }, { folderPathArg }] = await Promise.all([import('../../mcp/toolPathArgs'), import('../../mcp/folder/folderApproval')])
    if (!Object.hasOwn(WORKSPACE_DENY_PATH_ARGS, ask.tool)) {
        return null
    }
    const args: unknown = JSON.parse(ask.args)
    const [path, to] = WORKSPACE_DENY_PATH_ARGS[ask.tool].keys.map((key) => folderPathArg(args, key, false))
    if (typeof path !== 'string' || to === null) {
        return null
    }
    return { tool: ask.tool, path, ...(typeof to === 'string' ? { to } : {}), outcome: 'denied', byAnswer: true }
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
        id: envelope.id, raw, createdAt: envelope.createdAt, updatedAt: envelope.updatedAt, paused: envelope.paused, conversationId: target.conversationId, text: envelope.text,
        trigger, saved, mode, assistantId: assistant === undefined ? null : assistant.id, assistantRefused: !presetRead.ok, copy: resolved !== null && resolved.ok ? resolved.copy : null,
        preset: resolved !== null && resolved.ok ? resolved.found : null,
        input: model === null ? null : scheduleArmHashInput(raw, model),
        tools: runToolsOf(raw),
        policy: runOnExceptionOf(raw),
    }
}

function attemptTokens(entries: readonly UsageSinkEntry[]): number {
    let usage = emptyUsage()
    for (const entry of entries) {
        usage = addUsage(usage, entry)
    }
    return usedTokens(usage)
}

/** The `sched` v1 ticket blob of a Node record; the reply and the `exception-report` carry the same shape (`readBlob` reads both). */
function schedBlob(item: Item, due: { slot: string, slotAt: number }, stamp: string, copy: PresetCopy, usage: TokenUsage | null): Record<string, unknown> {
    return {
        kind: 'sched', v: 1, id: item.id, slot: due.slot, slotAt: due.slotAt, conversationId: item.conversationId, stamp,
        text: item.text, preset: recordPresetOf(copy), format: copy.model, readRule: { kind: 'node-text', v: 1, usage },
    }
}

export function createScheduledRunner(seams: ScheduledRunSeams): ScheduledRunner {
    const { port } = seams
    /** The host that can hold a call: the desktop app's seam, else the Node runner's. */
    const pauseHost = (): PauseRunnerSeams | undefined => seams.pagePause ?? seams.nodeRunner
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
    /**
     * The landing records of waiting calls the server has not answered yet, by entry key; `claim` is the entry's claim id or
     * null, `body64` the reply a record carries and `cards` the suggestions of the whole run.
     */
    const pendingFinishes = new Map<string, { claim: string | null, header: string, body64?: string, cards?: PauseCards }>()

    /** One try of a kept landing record. It is forgotten once the server answered it, or can never take it. */
    async function deliverFinish(pauses: NodePauseSeams, key: string): Promise<FinishResult> {
        const held = pendingFinishes.get(key)
        if (held === undefined) {
            return 'sent'
        }
        let answer: RunnerAnswer
        try {
            answer = held.cards === undefined
                ? await pauses.finish(key, held.claim, held.header, held.body64)
                : await pauses.finish(key, held.claim, held.header, held.body64, held.cards)
        } catch {
            return 'kept'
        }
        const body = answer.body
        const stale = answer.status === 409 && isObject(body) && body.code === 'schedule-outbox-stale'
        // A reply the server cannot read or hold never fits, however often it is sent; a full outbox does in time.
        const refused = held.body64 !== undefined && (answer.status === 400 || answer.status === 413)
        if (answer.status === 200 || stale || refused) {
            pendingFinishes.delete(key)
            return stale ? 'stale' : refused ? 'refused' : 'sent'
        }
        return 'kept'
    }

    async function retryFinishes(): Promise<void> {
        const factory = pauseHost()?.pauses
        if (factory === undefined) {
            return
        }
        const pauses = await factory().catch(() => null)
        if (pauses === null) {
            return
        }
        for (const key of [...pendingFinishes.keys()]) {
            await deliverFinish(pauses, key)
        }
    }

    /**
     * The approver of a run that may hold a call: it stores the call from the run's state at that moment and ends the run. A
     * part of a run that went on (`further`) stores its question as the next one of the same entry.
     */
    function pauseApprover(
        node: PauseRunnerSeams, pauses: NodePauseSeams, hours: number, item: Item, due: { slot: string, slotAt: number }, ctx: RunContext,
        run: UtilityRun, copy: PresetCopy, usageSoFar: () => TokenUsage | null, coversUsed: (state: ToolLoopState) => number,
        targetOf: (state: ToolLoopState, args: unknown) => FolderTarget | null, further?: Further,
    ): NonNullable<ToolLoopState['approve']> {
        /** The stamp of the latest entry, which a landing record carries should the runner no longer know its own. */
        let entryStamp = ''
        /** What the run did before this question; absent when the server cannot go on, or the loop keeps no record of it. */
        const runSoFar = (): StoredRun | undefined => {
            const loop = ctx.loop
            if (!pauses.goesOn || loop === null || loop.rows === undefined) {
                return undefined
            }
            const asked = further === undefined ? 1 : further.asked + 1
            return { asked, rounds: loop.state.rounds, covers: coversUsed(loop.state), rows: groupRows(loop.rows()) }
        }
        const build = (ask: LoopAsk): PauseCreateBody | null => {
            const stamp = node.baselineStamp()
            const view = ask.request.view
            if (!stamp.known || ask.call.pre === undefined || view === undefined || item.assistantId === null || ctx.armHash === null || ctx.armAt === null) {
                return null
            }
            const stored = runSoFar()
            // A further question says what the run did; with none left, or nothing to say it with, the call is refused.
            if (further !== undefined && (further.asked >= RUN_ASKED_MAX || stored === undefined)) {
                return null
            }
            entryStamp = stamp.stamp
            const external = ctx.services?.report() ?? null
            // The call being asked about is not among them: its step is reported only after this approver answers.
            const made = ctx.steps?.() ?? NO_STEPS
            const entry = buildPauseEntry({
                blob: schedBlob(item, due, stamp.stamp, copy, usageSoFar()),
                arm: { hash: ctx.armHash, at: ctx.armAt },
                itemAt: item.updatedAt,
                assistant: item.assistantId,
                call: { name: ask.call.name, url: ask.call.url, args: ask.call.args, pre: ask.call.pre },
                request: ask.request,
                report: ctx.report?.() ?? { ran: 0, policy: item.policy, rows: [], overflow: 0, undo: null },
                external: further === undefined ? external : mergeExternalMembers(further.external, external),
                ...(further === undefined ? {} : { earlierTools: further.tools }),
                run: stored,
                steps: further === undefined ? made : addSteps(further.steps, made),
            })
            if (entry === null) {
                return null
            }
            // The folder the call acts on; the Node server's folder is no grant, so its entries have no such member.
            const target = ctx.loop === null ? null : targetOf(ctx.loop.state, ask.call.args)
            // A part without app data has no cards of its own; the earlier ones stay with the entry.
            const cards = ctx.loop?.pausedCards?.() ?? further?.cards
            const pause = { ...entry, ...(target?.kind === 'grant' ? { folderKey: target.entry.rootKey } : {}), ...(cards === undefined ? {} : { cards }) }
            return { key: schedRecordKey(item.id, due.slot, due.slotAt, PAUSE_ATTEMPT), restoreGen: ctx.restoreGen, hours, pause }
        }
        return createPauseApprover({
            posted: () => ctx.pausePosted,
            setPosted: (posted) => { ctx.pausePosted = posted },
            cut: () => {
                if (ctx.cause === 'restore' || scheduleStateSealed()) {
                    return 'restore'
                }
                return ctx.cause !== null || run.signal.aborted ? 'stopped' : null
            },
            build,
            create: further === undefined ? pauses.create : (body) => pauses.again(body.key, further.claim, body.hours, body.pause),
            // Never aborted: the tries of a create go on after the run was stopped.
            sleep: (ms) => seams.sleep(ms, new AbortController().signal),
            end: (cause) => {
                ctx.cause = cause === 'restore' ? 'restore' : (ctx.cause ?? cause)
                abortUtilityRun(run.id)
            },
            endStopped: async (body) => {
                // Ended and closed before the landing: a desktop landing waits for a save, which no unwinding run may hold up.
                run.end()
                ctx.loop?.close?.()
                const stamp = node.baselineStamp()
                const header = landingHeader({
                    key: body.key, restoreGen: body.restoreGen, at: seams.now(), stamp: stamp.known ? stamp.stamp : entryStamp, entry: body.pause, outcome: 'stopped',
                    ...(further === undefined ? {} : { noReply: stoppedAs(ctx, run) }),
                })
                // Kept before the first try, so a try that fails is repeated by later passes.
                pendingFinishes.set(body.key, { claim: null, header, ...(body.pause.cards === undefined ? {} : { cards: body.pause.cards }) })
                await deliverFinish(pauses, body.key)
            },
            track: (work) => { ctx.pauseWork = work },
        })
    }

    /** The ids of this runner's claims of waiting calls that got no clear answer, by entry key. */
    const openClaims = new Map<string, string>()

    /** The schedule's item as it reads now: `later` when this page cannot read it, `gone` only when it is known not to exist. */
    function scheduleNow(db: Database, id: string): { kind: 'item', item: Item } | { kind: 'later' } | { kind: 'gone' } {
        const list = readSchedules(db.utilitySchedules)
        if (list.kind === 'absent') {
            return { kind: 'gone' }
        }
        if (list.kind !== 'list') {
            return { kind: 'later' }
        }
        const view = list.items.find((candidate) => candidate.status !== 'unreadable' && candidate.envelope.id === id)
        if (view === undefined) {
            const maybe = list.items.some((candidate) => candidate.status === 'unreadable' && (!isObject(candidate.raw) || typeof candidate.raw.id !== 'string' || candidate.raw.id === id))
            return { kind: maybe ? 'later' : 'gone' }
        }
        if (view.status !== 'unreadable' && view.envelope.action !== 'run') {
            return { kind: 'gone' }
        }
        const item = readItem(db, view)
        return item === null ? { kind: 'later' } : { kind: 'item', item }
    }

    /**
     * Whether the recorded call may still run, from the page's memory and the arm this pass read. It answers `later` first:
     * while saving is parked or stopped, or a restore is under way, memory may be out of date.
     */
    function resumeCheck(waiting: LivePause, read: ResumeRead, stamp: string): { kind: 'ok', item: Item } | { kind: 'refused' } | { kind: 'later' } {
        if (scheduleStateSealed() || restoreInProgress() || utilityCannotSave() !== null) {
            return { kind: 'later' }
        }
        const found = scheduleNow(DBState.db, waiting.id)
        if (found.kind !== 'item') {
            return { kind: found.kind === 'gone' ? 'refused' : 'later' }
        }
        const { item } = found
        const arm = read.view?.arm
        if (item.paused || arm === undefined || arm === null || arm.auth?.tools !== true || !arm.auth.files
            || arm.at !== waiting.arm.at || read.armHash !== waiting.arm.hash || item.updatedAt !== waiting.itemAt
            || item.assistantId !== waiting.assistant || item.input !== read.input || item.assistantRefused || item.copy === null
            || item.saved === undefined || readOnlyReason(item.saved) !== null || typeof item.saved.record.workspaceId === 'string'
            || stamp !== waiting.stamp) {
            return { kind: 'refused' }
        }
        return { kind: 'ok', item }
    }

    /**
     * The approval log's entry of one question: the person's Deny, or no answer in time. Called once per question, after the
     * claim or the end of it was taken. Best effort: nothing here changes the run.
     */
    async function logAnswer(live: LivePause, ask: PauseAsk, dec: 'deny' | 'unanswered'): Promise<void> {
        try {
            const [{ appendAudit }, { classifyCapability }] = await Promise.all([import('../../mcp/toolAudit'), import('../../mcp/toolCapability')])
            const args: unknown = JSON.parse(ask.args)
            const mode: UtilityMode = getSavedConversation(live.conversationId)?.record.mode === 'hybrid' ? 'hybrid' : 'utility'
            appendAudit({
                dec, src: dec === 'deny' ? 'dialog' : null, cap: classifyCapability(ask.url, ask.tool, args), tool: ask.tool, url: ask.url, args,
                mode, conv: `${mode}:${live.conversationId}`, run: schedRunId(live.id, live.slot, live.slotAt),
            })
        } catch (error) {
            console.error('Schedules: The answer to a waiting call was not logged:', error)
        }
    }

    /**
     * Ends an entry this step does not claim. Nothing is kept: a later pass decides again from what the server holds. `ran` is
     * only of a run that was cut off after its change was made, which the record then counts as dispatched.
     */
    async function endWaiting(
        node: PauseRunnerSeams, pauses: NodePauseSeams, waiting: Waiting, outcome: PausedCallOutcome, reason?: string, noReply?: NoReply,
    ): Promise<void> {
        const full = await pauses.read(waiting.key).then(readFullPause, () => null)
        if (full === null || full.kind !== 'entry' || full.pause === null) {
            return
        }
        const stamp = node.baselineStamp()
        if (!stamp.known) {
            return
        }
        const entry = outcome === 'ran' ? { ...full.pause, tools: { ...full.pause.tools, ran: full.pause.tools.ran + 1 } } : full.pause
        const header = landingHeader({
            key: waiting.key, restoreGen: full.restoreGen, at: seams.now(), stamp: stamp.stamp, entry, outcome,
            ...(reason === undefined ? {} : { reason }), ...(noReply === undefined ? {} : { noReply }),
        })
        const answer = await pauses.finish(waiting.key, waiting.claim, header).catch(() => null)
        // A Deny that was claimed (`noReply`) was logged at its claim, unless the claim's answer was lost.
        if (answer?.status === 200 && outcome === 'denied' && (noReply === undefined || openClaims.get(waiting.key) === waiting.claim)) {
            await logAnswer(waiting.live, full.pause.ask, reason === 'expired' ? 'unanswered' : 'deny')
        }
    }

    /** Delivers a kept landing record for at most the delivery window, at least once. */
    async function deliverLanding(pauses: NodePauseSeams, key: string, startedAt: number, minutes: number, ctx: RunContext): Promise<FinishResult> {
        const windowEnd = deliveryEnd(seams.now(), startedAt, minutes)
        for (let step = 0; ; step++) {
            const result = await deliverFinish(pauses, key)
            if (result !== 'kept' || ctx.cause === 'restore' || scheduleStateSealed() || seams.now() >= windowEnd) {
                return result
            }
            // Never aborted: a Stop or a minutes end after the try must not cut the wait short.
            await seams.sleep(DELIVERY_RETRY_MS[Math.min(step, DELIVERY_RETRY_MS.length - 1)], new AbortController().signal)
            if (seams.now() >= windowEnd) {
                return result
            }
        }
    }

    /** The run's time limit, which ends it as `timeout`; answers what stops the timer. With the limit off, Stop, a restore or the end of the app ends the run. */
    function startMinutes(ctx: RunContext, run: UtilityRun, caps: ScheduleCaps): () => void {
        const limit = capMinutesMs(caps.minutes)
        let timer: ReturnType<typeof setTimeout> | null = limit === null ? null : setTimeout(() => {
            ctx.cause ??= 'timeout'
            abortUtilityRun(run.id)
        }, limit)
        return () => {
            if (timer !== null) {
                clearTimeout(timer)
                timer = null
            }
        }
    }

    /** `continueRun` to its end, then everything the run held is let go. */
    async function goOn(on: Continuation): Promise<void> {
        // The chat's Stop reaches a continuation of the desktop app, which the screen knows from the note.
        const release = seams.nodeRunner === undefined ? notePageRun(on.item.conversationId, on.item.id) : null
        try {
            await continueRun(on)
        } finally {
            release?.()
            on.ctx.services?.close()
            on.ctx.loop?.close?.()
            on.run.end()
            on.clearMinutes()
            on.keepAlive.finish()
        }
    }

    /**
     * The one try of a claimed call. Every way out, a throw included, ends the entry: the landing record is built once, kept
     * until the server answers it, and nothing here claims. A run that goes on keeps its run slot, hold and minutes timer and is
     * ended by `continueRun`.
     */
    async function runResume(
        node: PauseRunnerSeams, pauses: NodePauseSeams, waiting: Waiting, entry: PauseEntry, restoreGen: number, claim: string,
        read: ResumeRead, stamp: string, ctx: RunContext, caps: ScheduleCaps,
    ): Promise<void> {
        const { key, live } = waiting
        const startedAt = seams.now()
        const facts = newResumeFacts()
        const recorded = entry.ask
        let missing = false
        let run: UtilityRun | null = null
        let clearMinutes: () => void = () => { }
        let keepAlive: RunKeepAlive | null = null
        /** What the call ran on and what it did, from which a run that goes on starts. */
        let target: { item: Item, copy: PresetCopy, preset: TaskPreset } | null = null
        const did: { changes: { made: FileRow[], covers: number } | null } = { changes: null }

        const aborted = (): boolean => ctx.cause !== null || run?.signal.aborted === true
        const sleep = (ms: number): Promise<void> => seams.sleep(ms, run?.signal ?? new AbortController().signal)

        const readAuth = async (): Promise<ScheduleArmAuth | null> => {
            const got = await triedRead(async () => {
                const snapshot = await port.snapshot([{ id: live.id, armHash: live.arm.hash }])
                return snapshot.ok ? snapshot : null
            }, aborted, sleep)
            if (got === null) {
                facts.unavailable = true
                return null
            }
            if (!got.switchOn) {
                facts.switchOff = true
                return null
            }
            const arm = got.views.get(live.id)?.arm
            if (arm === undefined || arm === null || arm.at !== live.arm.at || arm.auth?.tools !== true || !arm.auth.files) {
                facts.changed = true
                return null
            }
            return arm.auth
        }

        const call = async (item: Item, copy: PresetCopy, current: UtilityRun): Promise<void> => {
            const approve = createResumeApprover({
                recorded,
                claim,
                read: () => triedRead<FullRead>(() => pauses.read(key).then(readFullPause), aborted, sleep),
                refuse: (why) => { facts.approver = why },
            })
            const loop: RecordingRunLoop | null = seams.loopFor === undefined ? null : await seams.loopFor({
                id: item.id, slot: live.slot, slotAt: live.slotAt, mode: item.mode, conversationId: item.conversationId, assistantId: item.assistantId,
                tokensLeft: null, policy: item.policy, signal: current.signal, copy,
                // A resume makes no model request: nothing here sends one.
                request: async () => ({ type: 'fail', result: 'A waiting call makes no request.', noRetry: true }),
                readAuth,
                usage: () => { },
                end: (cause) => {
                    ctx.cause ??= cause
                    abortUtilityRun(current.id)
                },
                approve,
                // No saved permission applies: the recorded call reaches the approver or is refused.
                authorityCeiling: () => false,
            })
            if (loop === null) {
                missing = true
                facts.unavailable = true
                return
            }
            let coversUsed: ((state: ToolLoopState) => number) | null = null
            // No folder stays open after the call, whatever way this ends.
            try {
                if (loop.tools?.some((tool) => tool.name === recorded.tool && tool.mcpURL === 'internal:folder') !== true) {
                    missing = true
                    facts.unavailable = true
                    return
                }
                const state = loop.state
                state.onStep = (step) => { facts.step = step.outcome }
                const unattended = state.unattended
                if (unattended !== undefined) {
                    state.unattended = {
                        ...unattended,
                        onException: (row) => {
                            facts.gate = row.reason
                            unattended.onException(row)
                        },
                    }
                }
                const { callTool } = await import('../../mcp/mcp')
                coversUsed = (await import('../../mcp/folder/folderTier')).folderCoversUsed
                // A folder that took the asked one's name is another folder: the call is not sent.
                if (entry.folderKey !== undefined) {
                    const { folderTargetOf } = await import('../../mcp/folder/folderApproval')
                    const target = folderTargetOf(state, JSON.parse(recorded.args))
                    if (target?.kind !== 'grant' || target.entry.rootKey !== entry.folderKey) {
                        facts.unavailable = true
                        return
                    }
                }
                await callTool(recorded.tool, JSON.parse(recorded.args), { mcpURL: 'internal:folder', toolLoop: state })
            } finally {
                facts.dispatched = loop.executedTool()
                const made = loop.rows?.().filter((row): row is FileRow => row.outcome === 'ran') ?? []
                if (made.length > 0 && coversUsed !== null) {
                    did.changes = { made, covers: coversUsed(loop.state) }
                }
                loop.close?.()
            }
        }

        try {
            // The synchronous stretch: nothing here awaits, so no other code runs between the re-checks and the run slot.
            if (ctx.cause !== null) {
                facts.aborted = true
            } else {
                const now = resumeCheck(live, read, stamp)
                if (now.kind === 'refused') {
                    facts.changed = true
                } else if (now.kind === 'later' || now.item.copy === null || busyOn(now.item.conversationId)) {
                    facts.unavailable = true
                } else {
                    const started = startUtilityRun(now.item.conversationId)
                    if (started === null) {
                        facts.unavailable = true
                    } else {
                        run = started
                        ctx.run = started
                        keepAlive = createPageRunKeepAlive()
                        keepAlive.start()
                        clearMinutes = startMinutes(ctx, started, caps)
                        if (now.item.preset !== null) {
                            target = { item: now.item, copy: now.item.copy, preset: now.item.preset }
                        }
                        // Every wait of the call ends by its own limit, and no request of it is left behind.
                        await call(now.item, now.item.copy, started)
                    }
                }
            }
        } catch (error) {
            console.error('Schedules: A waiting call could not be run:', error)
            facts.unavailable = true
        }
        facts.aborted = facts.aborted || aborted()
        const stored = readStoredRun(entry.run)
        if (resumeOutcome(facts).outcome === 'ran' && pauses.goesOn && stored !== null && did.changes !== null && target !== null && run !== null
            && keepAlive !== null && runFormatGoesOn(DBState.db, target.preset)) {
            await goOn({
                node, pauses, key, live, entry, stored, answer: 'once', asked: did.changes.made.map((row) => ({ ...row, byAnswer: true as const })),
                covers: did.changes.covers, item: target.item, copy: target.copy, claim, restoreGen, startedAt, caps, ctx, run, keepAlive, clearMinutes,
            })
            return
        }
        clearMinutes()
        run?.end()
        keepAlive?.settled()
        try {
            let record = resumeOutcome(facts)
            // A folder that was turned off after the claim is a revoke, whatever else it looks like.
            if ((missing && record.reason === 'unavailable') || record.reason === 'workspace-off') {
                const full = await pauses.read(key).then(readFullPause, () => null)
                if (full !== null && full.kind === 'entry' && full.voided) {
                    record = { outcome: 'refused', reason: 'revoked' }
                }
            }
            const current = node.baselineStamp()
            const landed = facts.dispatched ? { ...entry, tools: { ...entry.tools, ran: entry.tools.ran + 1 } } : entry
            // A run that went on before and was stopped now says so, or the missing reply would read as a failure.
            const askedBefore = stored?.rows.some((row) => !isCalledRow(row) && row.byAnswer === true) === true
            const stoppedNow = record.outcome === 'stopped' || (record.outcome === 'ran' && (ctx.cause === 'cancelled' || facts.switchOff))
            const header = landingHeader({
                key, restoreGen, at: seams.now(), stamp: current.known ? current.stamp : live.stamp, entry: landed, outcome: record.outcome,
                ...(record.reason === undefined ? {} : { reason: record.reason }),
                ...(askedBefore && stoppedNow ? { noReply: ctx.cause === 'timeout' ? 'timeout' as const : 'stopped' as const } : {}),
            })
            // Kept before the first try, so a try that fails is repeated by later passes.
            pendingFinishes.set(key, { claim, header })
            await deliverLanding(pauses, key, startedAt, caps.minutes, ctx)
        } finally {
            keepAlive?.finish()
        }
    }

    /**
     * A claimed Deny, whose entry is `continuing` with the claim: the run goes on without the change. What keeps it from going on
     * lands the Deny as it is, with why there is no reply unless the schedule itself changed.
     */
    async function runDenied(
        node: PauseRunnerSeams, pauses: NodePauseSeams, waiting: Waiting, entry: PauseEntry, restoreGen: number, claim: string,
        read: ResumeRead, stamp: string, ctx: RunContext, caps: ScheduleCaps,
    ): Promise<void> {
        const { key, live } = waiting
        const startedAt = seams.now()
        const land = async (noReply: NoReply | null): Promise<void> => {
            const current = node.baselineStamp()
            const header = landingHeader({
                key, restoreGen, at: seams.now(), stamp: current.known ? current.stamp : live.stamp, entry, outcome: 'denied', reason: 'user',
                ...(noReply === null ? {} : { noReply }),
            })
            pendingFinishes.set(key, { claim, header })
            await deliverLanding(pauses, key, startedAt, caps.minutes, ctx)
        }
        const stored = readStoredRun(entry.run)
        const denied = await deniedRowOf(entry.ask)
        // The synchronous stretch: nothing here awaits, so no other code runs between the re-checks and the run slot.
        if (ctx.cause === 'restore') {
            return
        }
        const stoppedAs = ctx.cause === null ? null : 'stopped'
        const now = resumeCheck(live, read, stamp)
        if (now.kind === 'refused') {
            await land(stoppedAs)
            return
        }
        const item = now.kind === 'ok' ? now.item : null
        const run = stored === null || denied === null || item === null || item.copy === null || busyOn(item.conversationId)
            ? null : startUtilityRun(item.conversationId)
        if (run === null || item === null || item.copy === null || stored === null || denied === null) {
            await land(stoppedAs ?? 'interrupted')
            return
        }
        ctx.run = run
        const keepAlive = createPageRunKeepAlive()
        keepAlive.start()
        const clearMinutes = startMinutes(ctx, run, caps)
        await goOn({
            node, pauses, key, live, entry, stored, answer: 'deny', asked: [denied], covers: 0, item, copy: item.copy, claim, restoreGen,
            startedAt, caps, ctx, run, keepAlive, clearMinutes,
        })
    }

    /**
     * The part of a run that goes on after an allowed change ran, or after a Deny. The server is told of a change before any model
     * request (a Deny's claim has told it); then the ordinary request path sends the schedule's message with a note of what the run did, and the reply, or why there is none,
     * lands with the change. The day is charged with what the part spent; after a restore nothing is sent or charged.
     */
    async function continueRun(on: Continuation): Promise<void> {
        const { node, pauses, key, live, entry, stored, answer, item, copy, claim, ctx, run, keepAlive, clearMinutes } = on
        const ticket = { id: live.id, slot: live.slot, slotAt: live.slotAt }
        const firstUsage = usageOf(entry.blob)
        const rows: RunRow[] = groupRows([...stored.rows, ...on.asked])
        const tools: ToolsMember = answer === 'once' ? { ...entry.tools, ran: entry.tools.ran + 1 } : entry.tools
        /** The tokens of this part the day does not hold yet. */
        let unpaid = 0
        let recorded = false

        /** Keeps the record of the whole run until the server answers it, and tries it now. */
        const land = async (noReply: NoReply | null, usage: TokenUsage | null, body: Uint8Array | null, unfinished = false): Promise<FinishResult> => {
            const report = ctx.report?.() ?? null
            const external = mergeExternalMembers(entry.external ?? null, ctx.services?.report() ?? null)
            const current = node.baselineStamp()
            const header = landingHeader({
                key, restoreGen: on.restoreGen, at: seams.now(), stamp: current.known ? current.stamp : live.stamp,
                ...(answer === 'once' ? { outcome: 'ran' as const } : { outcome: 'denied' as const, reason: 'user' }),
                entry: {
                    ...entry,
                    blob: { ...withUsage(entry.blob, usage), ...(unfinished ? { unfinished: true } : {}) },
                    tools: report === null ? tools : mergeToolsMembers(tools, toolsMember(report, ctx.cause === 'day-tokens' ? 'day-tokens' : undefined)),
                    ...(external === null ? {} : { external }),
                },
                ...(noReply === null ? {} : { noReply }),
                ...(body === null ? {} : { bodyBytes: body.length }),
                steps: ctx.steps?.(),
            })
            const cards = ctx.loop?.pausedCards?.() ?? entry.cards
            // Kept before the first try, so a try that fails is repeated by later passes.
            pendingFinishes.set(key, { claim, header, ...(body === null ? {} : { body64: utf8ToBase64(body) }), ...(cards === undefined ? {} : { cards }) })
            recorded = true
            return await deliverLanding(pauses, key, on.startedAt, on.caps.minutes, ctx)
        }
        /** Frees the run slot, then lands what was answered with the reason there is no reply. */
        const landWithout = async (noReply: NoReply): Promise<void> => {
            run.end()
            keepAlive.settled()
            clearMinutes()
            ctx.services?.close()
            ctx.loop?.close?.()
            await land(noReply, ctx.usage?.() ?? firstUsage, null)
        }
        /** Why no request may follow the change, or null. It also sets the day's tokens left for the request. */
        const blocked = async (): Promise<NoReply | null> => {
            // The switch is read here too: the poll that would stop the run may not have seen it yet.
            const state = await port.snapshot([{ id: live.id, armHash: null }])
            if (state.ok && !state.switchOn) {
                ctx.cause ??= 'cancelled'
            }
            const ended = endedBy(ctx, run)
            if (ended !== null) {
                return ended
            }
            const saved = getSavedConversation(item.conversationId)
            const full = saved === undefined ? null : fullReason(saved, ctx.waiting)
            if (full !== null) {
                return full
            }
            const day = await pauses.chargeDay(ticket, 0, false, seams.now)
            if (day.ok === false) {
                return day.reason === 'cap-tokens' ? 'cap-tokens' : 'interrupted'
            }
            ctx.tokensLeft = day.tokensLeft
            return null
        }

        const part: RunPart = {
            userText: `${item.text}\n\n${continuationNote(rows, entry.cards === undefined ? [] : draftsOfMember(entry.cards.member).drafts)}`,
            note: async (_n, tokens) => {
                const day = await pauses.chargeDay(ticket, tokens, false, seams.now)
                return day.ok === false ? day : { ok: true }
            },
            deliver: async (reply) => {
                if (ctx.cause === 'restore' || scheduleStateSealed()) {
                    return { state: 'failed', reason: 'interrupted', tokens: reply.tokens }
                }
                const turn: Turn = { id: randomUuid(), role: 'assistant', content: reply.text, at: seams.now(), state: 'done' }
                const turnLimit = readUtilityLimits(DBState.db).turnBytes
                // The server posts this text as it is, so there it is cut with the cards on the turn: the page finds room for them.
                const cards = seams.nodeRunner === undefined ? undefined : ctx.loop?.pausedCards?.() ?? entry.cards
                let bounded = boundAssistantTurn(cards === undefined ? turn : { ...turn, [IRIS_CARDS_KEY]: cards.member }, turnLimit)
                if (cards !== undefined && bounded.content === '') {
                    // No room for any text beside the cards: the reply matters more than they do.
                    bounded = boundAssistantTurn(turn, turnLimit)
                }
                const body = new TextEncoder().encode(typeof bounded.content === 'string' ? bounded.content : '')
                const sent = await land(null, sumReported([{ reported: firstUsage }, { reported: reply.usage }]), body, reply.unfinished)
                if (sent === 'stale') {
                    return { state: 'failed', reason: 'interrupted', tokens: reply.tokens }
                }
                return sent === 'refused' ? { state: 'failed', reason: 'not-delivered', tokens: reply.tokens } : { state: 'done', tokens: reply.tokens }
            },
            // The approver of this part can store a further question and never approves: the approval covered the recorded call.
            approver: async (usageSoFar) => {
                const pause = runPauseOf(item.raw)
                if (pause === null) {
                    return undefined
                }
                const { folderCoversUsed } = await import('../../mcp/folder/folderTier')
                const { folderTargetOf } = await import('../../mcp/folder/folderApproval')
                return pauseApprover(node, pauses, pause.hours, item, { slot: live.slot, slotAt: live.slotAt }, ctx, run, copy, usageSoFar, folderCoversUsed, folderTargetOf, {
                    claim, asked: stored.asked, tools, external: entry.external ?? null, steps: readStepsMember(entry.blob.steps) ?? NO_STEPS,
                    cards: entry.cards,
                })
            },
            seed: { rounds: stored.rounds, covers: stored.covers + on.covers, earlier: rows, cards: entry.cards },
            usage: firstUsage,
        }

        try {
            const before = await blocked()
            if (ctx.cause === 'restore') {
                return
            }
            if (before !== null) {
                await landWithout(before)
                return
            }
            // Never aborted: the tries go on after the run was stopped, and the record then says so.
            const told = answer === 'deny'
                ? 'stored'
                : await postPause(() => pauses.proceed(key, claim), () => ctx.cause === 'restore', (ms) => seams.sleep(ms, new AbortController().signal))
            if (told === 'restored') {
                ctx.cause = 'restore'
            }
            if (ctx.cause === 'restore') {
                return
            }
            const ended = endedBy(ctx, run)
            if (ended !== null || told !== 'stored') {
                await landWithout(ended ?? 'request-failed')
                return
            }
            const verdict = await produce(item, { slot: live.slot, slotAt: live.slotAt }, part, on.caps, ctx, run, copy, keepAlive, clearMinutes)
            unpaid = verdict.tokens
            if (verdict.state === 'done') {
                return
            }
            await ctx.pauseWork
            // A restore wins, and a stored or unclear question ends the entry itself.
            if ((ctx.cause as RunContext['cause']) === 'restore' || ctx.pausePosted) {
                return
            }
            await landWithout(noReplyOf(verdict.reason))
        } catch (error) {
            console.error('Schedules: A run could not go on:', error)
            await ctx.pauseWork
            // A stored or unclear question ends the entry itself: nothing of this part is sent after it.
            if (!recorded && !ctx.pausePosted && (ctx.cause as RunContext['cause']) !== 'restore') {
                await landWithout(endedBy(ctx, run) ?? 'request-failed')
            }
        } finally {
            if ((ctx.cause as RunContext['cause']) !== 'restore') {
                await pauses.chargeDay(ticket, unpaid, true, seams.now)
            }
        }
    }

    /**
     * Claims an answered entry and hands it to `run`. The hold keeps the page's reload back and lets a Stop, the minutes limit
     * and a restore reach the one context of the step. True when the claim was stored.
     */
    async function underClaim(
        pauses: NodePauseSeams, waiting: Waiting, restoreGen: number, replies: WaitingReply[],
        run: (claim: string, ctx: RunContext) => Promise<void>,
    ): Promise<boolean> {
        const { key, live } = waiting
        const claim = openClaims.get(key) ?? randomUuid()
        const ticket = { id: live.id, slot: live.slot, slotAt: live.slotAt }
        // One context for the whole step, so a Stop, the minutes limit and a restore reach a request made after the change.
        const ctx: RunContext = {
            cause: null, run: null, settleWait: new AbortController(), windowEnd: null, restoreGen, armHash: live.arm.hash,
            armAt: live.arm.at, tokensLeft: null, attempt: 1, reachedDelivery: false, report: null, steps: null, services: null, pausePosted: false,
            pauseWork: null, loop: null, usage: null, waiting: replies,
        }
        // Held before the claim is sent, so no reload comes between a stored claim and its answer.
        pauses.hold(ticket, (cause) => {
            ctx.cause = cause === 'restore' ? 'restore' : (ctx.cause ?? cause)
            ctx.settleWait.abort()
            if (ctx.run !== null) {
                abortUtilityRun(ctx.run.id)
            }
        })
        try {
            openClaims.set(key, claim)
            const answer = await pauses.claim(key, claim).catch(() => null)
            const body = answer?.body
            if (answer?.status !== 200 || !isObject(body) || (body.stored !== true && body.exists !== true)) {
                return false
            }
            openClaims.delete(key)
            await run(claim, ctx)
            return true
        } finally {
            pauses.release(ticket)
        }
    }

    /**
     * A Deny. It goes on when the deadline has not passed, the server and the request format can go on, the schedule is still
     * the one that asked and the entry says what the run did; else it lands as a Deny. While saving or the conversation keeps
     * the run from going on, or the outbox is full, it is left for a later pass.
     */
    async function stepDenied(
        node: PauseRunnerSeams, pauses: NodePauseSeams, waiting: Waiting, read: ResumeRead, stamp: string, caps: ScheduleCaps,
        outboxFull: () => Promise<boolean | null>,
    ): Promise<boolean> {
        const { key, live } = waiting
        const check = resumeCheck(live, read, stamp)
        if (live.expired || !pauses.goesOn || check.kind === 'refused') {
            await endWaiting(node, pauses, waiting, 'denied', 'user')
            return false
        }
        if (check.kind === 'later') {
            return false
        }
        const { preset } = check.item
        if (preset === null || !runFormatGoesOn(DBState.db, preset)) {
            await endWaiting(node, pauses, waiting, 'denied', 'user')
            return false
        }
        const full = await pauses.read(key).then(readFullPause, () => null)
        if (full === null || full.kind !== 'entry' || full.pause === null) {
            return false
        }
        const { pause, restoreGen } = full
        if (readStoredRun(pause.run) === null) {
            await endWaiting(node, pauses, waiting, 'denied', 'user')
            return false
        }
        if (busyOn(live.conversationId) || await outboxFull() === true) {
            return false
        }
        const replies = await readWaiting(node, live.conversationId)
        if (replies === null || busyOn(live.conversationId)) {
            return false
        }
        return await underClaim(pauses, waiting, restoreGen, replies, async (claim, ctx) => {
            await logAnswer(live, pause.ask, 'deny')
            await runDenied(node, pauses, waiting, pause, restoreGen, claim, read, stamp, ctx, caps)
        })
    }

    /**
     * One live entry, taking the first step that applies. True when it was claimed, so it was tried and the pass claims no
     * other.
     */
    async function stepWaiting(
        node: PauseRunnerSeams, pauses: NodePauseSeams, waiting: Waiting, read: ResumeRead, stamp: string, caps: ScheduleCaps,
        outboxFull: () => Promise<boolean | null>,
    ): Promise<boolean> {
        const { key, live } = waiting
        // Cut off, before every other test: passes are serial and a kept landing record keeps its entry out of the step, so no
        // part of this page is on such a run. Its change is made, or its Deny was in time, whatever the deadline says now.
        if (live.state === 'continuing') {
            await (live.answer?.d === 'deny'
                ? endWaiting(node, pauses, waiting, 'denied', 'user', 'interrupted')
                : endWaiting(node, pauses, waiting, 'ran', undefined, 'interrupted'))
            return false
        }
        if (live.state === 'resuming' && waiting.claim !== openClaims.get(key)) {
            await endWaiting(node, pauses, waiting, 'error', 'interrupted')
            return false
        }
        if (live.answer?.d === 'deny') {
            return await stepDenied(node, pauses, waiting, read, stamp, caps, outboxFull)
        }
        if (live.expired) {
            await endWaiting(node, pauses, waiting, 'denied', 'expired')
            return false
        }
        if (live.state === 'resuming' && live.voided) {
            await endWaiting(node, pauses, waiting, 'refused', 'revoked')
            return false
        }
        const check = resumeCheck(live, read, stamp)
        if (check.kind === 'refused') {
            await endWaiting(node, pauses, waiting, 'refused', 'schedule')
            return false
        }
        if (live.state === 'waiting' || check.kind === 'later' || busyOn(live.conversationId) || await outboxFull() === true) {
            return false
        }
        const full = await pauses.read(key).then(readFullPause, () => null)
        if (full === null || full.kind !== 'entry' || full.pause === null) {
            return false
        }
        const { pause, restoreGen } = full
        // Read only for a run that can go on after the call: one that ends with it is never held back by this read.
        const { preset } = check.item
        const mayGoOn = pauses.goesOn && readStoredRun(pause.run) !== null && preset !== null && runFormatGoesOn(DBState.db, preset)
        const replies = mayGoOn ? await readWaiting(node, live.conversationId) : []
        if (replies === null || busyOn(live.conversationId)) {
            return false
        }
        return await underClaim(pauses, waiting, restoreGen, replies, (claim, ctx) => runResume(node, pauses, waiting, pause, restoreGen, claim, read, stamp, ctx, caps))
    }

    /**
     * The waiting calls, before the due slots. Each live entry takes one step; at most one is claimed. Kept landing records
     * were tried at the start of the pass and their entries are left alone.
     */
    async function resumeWaiting(node: PauseRunnerSeams, factory: () => Promise<NodePauseSeams | null>): Promise<void> {
        const stamp = node.baselineStamp()
        if (!stamp.known) {
            return
        }
        const pauses = await factory().catch(() => null)
        if (pauses === null) {
            return
        }
        const listing = await pauses.list().then(readPauseListing, () => null)
        if (listing === null) {
            return
        }
        const listed = new Map<string, ListedPause>(listing.map((entry) => [entry.key, entry]))
        for (const key of [...openClaims.keys()]) {
            if (!listed.has(key)) {
                openClaims.delete(key)
            }
        }
        for (const [key, held] of [...pendingFinishes]) {
            const now = listed.get(key)
            if (now === undefined) {
                pendingFinishes.delete(key)
            } else {
                // A landing record is always sent with the claim id the listing shows.
                held.claim = now.claim
            }
        }
        const waiting: Waiting[] = listing.flatMap((entry) => (entry.live === null || pendingFinishes.has(entry.key) ? [] : [{ key: entry.key, claim: entry.claim, live: entry.live }]))
            // A run's message still in its conversation is taken out first; a call whose message stays takes no step, so no
            // request is made while the conversation holds it.
            .filter(({ live }) => node.takeBack === undefined || node.takeBack(live))
        if (waiting.length === 0) {
            return
        }
        const db = DBState.db
        const reads = new Map<string, ResumeRead>()
        for (const { live } of waiting) {
            if (reads.has(live.id)) {
                continue
            }
            const found = scheduleNow(db, live.id)
            const input = found.kind === 'item' ? found.item.input : null
            reads.set(live.id, { input, armHash: input === null ? null : await sha256Hex(new TextEncoder().encode(input)), view: undefined })
        }
        const snapshot = await port.snapshot([...reads].map(([id, read]) => ({ id, armHash: read.armHash })))
        if (!snapshot.ok || !snapshot.switchOn) {
            return
        }
        for (const [id, read] of reads) {
            read.view = snapshot.views.get(id)
        }
        let full: Promise<boolean | null> | null = null
        const outboxFull = (): Promise<boolean | null> => (full ??= node.outboxFull().catch(() => null))
        // In the order of their answers, so the oldest approval is tried first.
        waiting.sort((a, b) => (a.live.answer?.at ?? Number.MAX_SAFE_INTEGER) - (b.live.answer?.at ?? Number.MAX_SAFE_INTEGER))
        for (const entry of waiting) {
            if (stopped) {
                return
            }
            const read = reads.get(entry.live.id)
            if (read !== undefined && await stepWaiting(node, pauses, entry, read, stamp.stamp, snapshot.caps, outboxFull)) {
                return
            }
        }
    }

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

    /** Whether a send of the screen is being prepared or written on the conversation. */
    const sendBusyOn = (conversationId: string): boolean => utilityConversation.conversationId === conversationId
        && (utilityConversation.preparing || utilityConversation.runId !== null)
    const busyOn = (conversationId: string): boolean => utilityRunLive(conversationId) || sendBusyOn(conversationId)

    /**
     * Whether the conversation, as it is now, has reached its token cap or its size bound. The cap counts the waiting replies
     * `saved` does not hold: the ids and the usage are read from the one object with no await between, so each reply counts once.
     * Synchronous, so the stretch can repeat it.
     */
    function fullReason(saved: Conversation, replies: readonly WaitingReply[] = []): 'conversation-cap' | 'conversation-full' | null {
        const cap = readCap(saved.record.cap)
        if (capLimit(cap) !== null && capReached(usedTokens(readUsage(saved.record.usage)) + waitingTokens(saved, replies), cap)) {
            return 'conversation-cap'
        }
        const limits = readUtilityLimits(DBState.db)
        if ((limits.conversationBytes > 0 && conversationBytes(saved) >= limits.conversationBytes) || entryGuardTripped(saved, 2)) {
            return 'conversation-full'
        }
        return null
    }

    /** The waiting replies of `conversationId`; null without a clear answer. */
    async function readWaiting(node: PauseRunnerSeams, conversationId: string): Promise<WaitingReply[] | null> {
        if (node.waitingReplies === undefined) {
            return []
        }
        return await node.waitingReplies(conversationId).catch(() => null)
    }

    /** Why this slot must be skipped whatever the lateness, or whether its run summarizes the conversation first. */
    async function staticReason(item: Item, armed: boolean): Promise<{ skip: string } | { summarize: boolean }> {
        const { saved, copy } = item
        if (item.paused) {
            return { skip: 'paused' }
        }
        if (saved === undefined || readOnlyReason(saved) !== null || typeof saved.record.workspaceId === 'string') {
            return { skip: 'conversation' }
        }
        if (item.assistantRefused) {
            return { skip: 'assistant' }
        }
        if (copy === null || item.input === null) {
            return { skip: 'preset' }
        }
        // A page with no tool runner never runs a tools-marked item, armed or not: the remedy is the same after confirming.
        if (item.tools && seams.loopFor === undefined && seams.nodeRunner === undefined) {
            return { skip: 'tools-marked' }
        }
        if (!armed) {
            return { skip: 'needs-confirmation' }
        }
        if (utilityCannotSave() === 'stopped') {
            return { skip: 'saving-stopped' }
        }
        const full = fullReason(saved)
        if (full !== null) {
            return { skip: full }
        }
        // The Node runner judges the length before the claim, over what waits on the server too.
        if (seams.nodeRunner !== undefined) {
            return { summarize: false }
        }
        const window = getModelContextLimit(getModelInfo(copy.model), DBState.db)
        const plan = await planRunSummary(copy, saved, item.text, window, seams.estimate)
        return plan === 'too-long' ? { skip: 'prompt-too-long' } : { summarize: plan === 'summarize' }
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

    /**
     * The Node runner's skips that come before the claim and are not static: a baseline stamp that is not known (the record
     * would carry none), a full outbox, and a connection whose request names a `${NAME}` secret reference (the runner never
     * resolves one). The reference is read from a preview of the very request a run sends, which sends nothing and calls no
     * secret route; a preview that cannot be read does not skip, the run then ends by its own reasons.
     */
    async function nodePreClaimSkip(item: Item, node: NodeRunnerSeams, replyTokens: number): Promise<string | null> {
        if (!node.baselineStamp().known) {
            return 'stamp-unknown'
        }
        if (await node.outboxFull() === true) {
            return 'outbox-full'
        }
        const { saved, copy } = item
        if (saved === undefined || copy === null) {
            return null
        }
        const controller = new AbortController()
        // The preview only looks for `${NAME}` secret references, which tools change none of, so it never builds a tool loop.
        const loop = newToolFreeLoop(controller.signal)
        applyTurnScope(loop, buildTurnScope({ mode: item.mode, workspace: null, readOnly: true }))
        let response: requestDataResponse
        try {
            response = await seams.request(
                copy,
                { ...scheduledRequestRest({ formated: runPromptMessages(copy, saved, item.text), maxTokens: cappedReplyTokens(copy.maxTokens, replyTokens), temperature: copy.temperature, toolLoop: loop, usagePurpose: item.mode }), previewBody: true },
                controller.signal,
            )
        } catch {
            return null
        }
        if (response.type !== 'success' || typeof response.result !== 'string') {
            return null
        }
        const captured = parsePreviewRequest(response.result)
        return captured !== null && carriesSecretReference(captured, undefined) ? 'key-reference' : null
    }

    async function handleDue(item: Item, snapshot: Extract<ScheduleSnapshotRead, { ok: true }>, due: Extract<DueResult, { kind: 'due' }>, armHash: string | null, armAt: number | null, staleBefore: boolean): Promise<boolean> {
        const armed = armAt !== null
        const key = waitKey(item.id, due.slotAt)
        const decided = await staticReason(item, armed)
        if ('skip' in decided) {
            await record(item, due, 'skipped', decided.skip)
            return false
        }
        const last = snapshot.views.get(item.id)?.entry ?? null
        const lateMinutes = lateMinutesFor(due.slot, last === null || last === 'opaque' ? null : last.slot, snapshot.caps.lateMinutes)
        const nodeRunner = seams.nodeRunner
        // On the server runner a plugin model needs a plugin the user allowed there, and a changed list of allowed plugins
        // waits for the page's reload. A refusal holds whatever the lateness; a slot left for later is missed once it is too late.
        // Nothing is claimed or sent for either.
        if (nodeRunner !== undefined && item.copy !== null) {
            const plugins = await nodeRunner.plugins(isPluginModel(item.copy.model) ? item.copy.model : null)
            if (plugins === 'refused') {
                await record(item, due, 'skipped', 'runner-plugin-model')
                return false
            }
            if (plugins === 'later' && !tooLate(due.slotAt, seams.now(), lateMinutes)) {
                return false
            }
        }
        if (tooLate(due.slotAt, seams.now(), lateMinutes)) {
            await record(item, due, 'missed', waits.get(key) ?? 'late')
            return false
        }
        const waiting = waitReason(item)
        if (waiting !== null) {
            waits.set(key, waiting)
            return false
        }
        let restoreGen = 0
        let replies: WaitingReply[] = []
        let summarize = decided.summarize
        if (nodeRunner !== undefined) {
            const skip = await nodePreClaimSkip(item, nodeRunner, snapshot.caps.replyTokens)
            if (skip !== null) {
                await record(item, due, 'skipped', skip)
                return false
            }
            // Read before the claim: a restore in between leaves the record on an older generation, which the server refuses.
            const gen = await nodeRunner.restoreGen()
            if (gen === null) {
                return false
            }
            restoreGen = gen
            // Read after the generation, so a restore during this read leaves the claim on the older one.
            const read = await readWaiting(nodeRunner, item.conversationId)
            if (read === null) {
                return false
            }
            replies = read
            // The conversation is read again: the proof behind the replies may have brought in what a page imported.
            const saved = getSavedConversation(item.conversationId)
            const full = saved === undefined ? null : fullReason(saved, replies)
            if (full !== null) {
                await record(item, due, 'skipped', full)
                return false
            }
            if (saved !== undefined && item.copy !== null) {
                const window = getModelContextLimit(getModelInfo(item.copy.model), DBState.db)
                // The summary is judged over the saved turns; only the test of the window counts the waiting replies.
                const base = withSummaries(saved, replies)
                const plan = await planRunSummary(
                    item.copy, base, item.text, window, seams.estimate, withWaiting(base, replies), { keepUnanswered: true },
                )
                if (plan === 'too-long') {
                    await record(item, due, 'skipped', 'prompt-too-long')
                    return false
                }
                summarize = plan === 'summarize'
            }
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
        const ctx: RunContext = {
            cause: null, run: null, settleWait: new AbortController(), windowEnd: null, restoreGen, armHash, armAt, tokensLeft: null, attempt: 1,
            reachedDelivery: false, report: null, steps: null, services: null, pausePosted: false, pauseWork: null, loop: null, usage: null,
            waiting: replies,
        }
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
        ctx.tokensLeft = claim.tokensLeft ?? null
        await runClaimed(item, due, claim.ticket, snapshot.caps, ctx, summarize)
        return true
    }

    /**
     * Everything after a granted claim. The first stretch up to `startUtilityRun` and the append has no await. With
     * `summarize` that stretch stores no message: `summarizeFirst` does, after the summary.
     */
    async function runClaimed(
        item: Item, due: { slot: string, slotAt: number }, ticket: ScheduleClaimTicket, caps: ScheduleCaps, ctx: RunContext, summarize: boolean,
    ): Promise<void> {
        const settle = async (verdict: Verdict): Promise<void> => {
            await tellPage(item, due, ctx, verdict)
            const settleOnce = (): ReturnType<typeof port.settle> => port.settle(ticket, ({ sealed, owned }) => (sealed || !owned ? null : verdict))
            let result = await settleOnce()
            let failed = result.ok === false && result.reason === 'failed'
            // On the Node runner the reply is already in the outbox: a `done` the server could not take is tried again inside
            // the delivery window, since only a settle that lands keeps the boot pass from reading the slot as interrupted.
            for (let step = 0; seams.nodeRunner !== undefined && verdict.state === 'done' && failed
                && ctx.windowEnd !== null && seams.now() < ctx.windowEnd && ctx.cause !== 'restore'; step++) {
                await seams.sleep(DELIVERY_RETRY_MS[Math.min(step, DELIVERY_RETRY_MS.length - 1)], new AbortController().signal)
                result = await settleOnce()
                failed = result.ok === false && result.reason === 'failed'
            }
            waits.delete(waitKey(item.id, due.slotAt))
            if (result.ok && verdict.state !== 'done') {
                await seams.outcomes([item.id], [])
            }
        }
        const db = DBState.db
        const skip = (reason: string): Verdict => ({ state: 'skipped', reason, tokens: 0 })
        const miss = (reason: string): Verdict => ({ state: 'missed', reason, tokens: 0 })
        // Set in the stretch once the run is shown; released in the `finally` that ends the run, so every exit frees the mirror.
        const pageRun: { release: (() => void) | null } = { release: null }
        /**
         * What the claim could not check, read again with no await. `own` says the run is already live: then it would find
         * itself among the live runs, and a run that started goes on when the page is hidden. Everything else is checked.
         */
        const recheck = (own: boolean): Verdict | { copy: PresetCopy } => {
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
            const full = fullReason(saved, ctx.waiting)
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
            if (!own && !seams.isVisible()) {
                return miss('hidden')
            }
            if (own ? sendBusyOn(item.conversationId) : busyOn(item.conversationId)) {
                return miss('busy')
            }
            return { copy }
        }
        /** Stores the run's message; answers why it could not. */
        const appendMessage = (copy: PresetCopy): Verdict | null => {
            // A run that can pause finds this message again from its waiting call.
            const canPause = seams.pagePause?.pauses !== undefined && item.tools && runPauseOf(item.raw) !== null
            const id = canPause ? pageMessageId(item.id, due.slot, due.slotAt) : randomUuid()
            const turn: Turn = { id, role: 'user', content: item.text, at: seams.now(), sched: { id: item.id, slot: due.slot } }
            const appended = appendUserTurn(item.conversationId, turn, recordPresetOf(copy))
            if (appended.ok === false) {
                return skip(appended.reason === 'absent' ? 'conversation' : 'conversation-full')
            }
            reloadOpenConversation(item.conversationId)
            return null
        }
        // The synchronous stretch: nothing here awaits, so no other code runs between the re-checks and the append.
        const stretch = ((): Verdict | { run: UtilityRun, copy: PresetCopy } => {
            const checked = recheck(false)
            if (!('copy' in checked)) {
                return checked
            }
            const { copy } = checked
            if (seams.nodeRunner !== undefined) {
                // The runner page appends no turn and reloads nothing: the reply goes to the outbox and the attended page imports it.
                const nodeRun = startUtilityRun(item.conversationId)
                return nodeRun === null ? miss('busy') : { run: nodeRun, copy }
            }
            reloadOpenConversation(item.conversationId)
            const run = startUtilityRun(item.conversationId)
            if (run === null) {
                return miss('busy')
            }
            if (!summarize) {
                const failed = appendMessage(copy)
                if (failed !== null) {
                    run.end()
                    return failed
                }
            }
            pageRun.release = notePageRun(item.conversationId, item.id)
            return { run, copy }
        })()
        if (!('run' in stretch)) {
            await settle(stretch)
            return
        }
        const { run } = stretch
        let { copy } = stretch
        ctx.run = run
        const keepAlive = createPageRunKeepAlive()
        keepAlive.start()
        const clearMinutes = startMinutes(ctx, run, caps)
        // Both delivery windows of the run, the summary's and the reply's, measure the run's minutes from here.
        const runStart = seams.now()
        const nodeRunner = seams.nodeRunner
        /** The attempts the ledger holds: every count made by the run, the summary's included, is the next one. */
        let noted = 1
        const note = async (tokens: number): Promise<NoteAttemptResult> => {
            const result = await port.noteAttempt(ticket, noted + 1, tokens)
            if (result.ok) {
                noted += 1
                // The tool loop is built after the summary and gets what every counted try left of the day.
                if (ctx.tokensLeft !== null) {
                    ctx.tokensLeft -= tokens
                }
            }
            return result
        }
        /**
         * The summary of a run that planned one, then its message; on the Node runner the summary is posted and no message is
         * stored. Answers how the run ends, or null where it goes on to the reply. Nothing here awaits a save commit.
         */
        const summarizeFirst = async (): Promise<Verdict | null> => {
            const guarded = guardsRequests(item.mode, null, item.assistantId)
            let limited = guarded
            if (!guarded) {
                await refreshLooseTools()
                limited = looseToolsTicked()
            }
            const before = endReason(ctx, run)
            if (before !== null) {
                return { state: 'failed', reason: before, tokens: 0 }
            }
            const saved = getSavedConversation(item.conversationId)
            const source = saved === undefined ? null
                : nodeRunner === undefined ? summarySourceOf(saved) : summarySourceOf(withSummaries(saved, ctx.waiting), { keepUnanswered: true })
            if (source !== null) {
                // What every try of the summary reported, for the Node record.
                const summaryEntries: UsageSinkEntry[] = []
                const summaryBytes = effectiveSummaryBytes(readUtilityLimits(db))
                let reply: SummaryReply
                let tokens: number
                for (let attempt = 1; ; attempt++) {
                    // A signal of its own: the reply of an unbound Utility chat is not limited, its summary can be.
                    const controller = new AbortController()
                    const abort = (): void => controller.abort()
                    if (run.signal.aborted) {
                        controller.abort()
                    } else {
                        run.signal.addEventListener('abort', abort, { once: true })
                    }
                    if (limited) {
                        limitInterceptorsFor(controller.signal)
                    }
                    const entries: UsageSinkEntry[] = []
                    try {
                        reply = await requestSummary({
                            preset: copy, mode: item.mode, maxTokens: summaryMaxTokens(copy.maxTokens, summaryBytes), signal: controller.signal,
                            input: { previousSummary: source.previous === null ? null : source.previous.summary, turns: source.turns },
                            usageSink: (entry) => {
                                entries.push(entry)
                                summaryEntries.push(entry)
                                // The Node runner writes no usage: the record carries it to the page that stores the summary.
                                if (nodeRunner === undefined) {
                                    addUsageTo(item.conversationId, entry)
                                }
                            },
                            request: seams.request,
                        })
                    } finally {
                        run.signal.removeEventListener('abort', abort)
                    }
                    tokens = attemptTokens(entries)
                    const ended = endReason(ctx, run)
                    if (ended !== null) {
                        return { state: 'failed', reason: ended, tokens }
                    }
                    if (reply.kind !== 'failed' || !reply.transient || attempt >= MAX_ATTEMPTS) {
                        break
                    }
                    await seams.sleep(RETRY_DELAYS_MS[attempt - 1], run.signal)
                    const woke = endReason(ctx, run)
                    if (woke !== null) {
                        return { state: 'failed', reason: woke, tokens }
                    }
                    const counted = await note(tokens)
                    if (counted.ok === false) {
                        return refusedSummaryNote(counted, tokens)
                    }
                    const stopped = endReason(ctx, run)
                    if (stopped !== null) {
                        return { state: 'failed', reason: stopped, tokens: 0 }
                    }
                }
                const checked = reply.kind === 'text' && !reply.cut ? checkSummary(reply.text, summaryBytes) : null
                if (checked === null || !checked.ok) {
                    return { state: 'failed', reason: 'summary', tokens }
                }
                if (nodeRunner === undefined) {
                    // A refused store is no end of its own: the prompt is measured below as the conversation is now.
                    storeRunSummary(item.conversationId, source, { summary: checked.summary, through: source.through, createdAt: seams.now(), modelKey: copy.model })
                } else {
                    // Posted before the day's count, so an end by a limit keeps the summary that was paid for.
                    const failed = await postSummary(
                        nodeRunner, item, due, ctx, caps, runStart, source, checked.summary, copy.model, sumReported(summaryEntries), tokens,
                    )
                    if (failed !== null) {
                        return failed
                    }
                }
                const counted = await note(tokens)
                if (counted.ok === false) {
                    return refusedSummaryNote(counted, tokens)
                }
            }
            const held = getSavedConversation(item.conversationId)
            // On the Node runner the waiting summaries are applied to what is measured; a page has none waiting.
            const now = held === undefined ? undefined : withSummaries(held, ctx.waiting)
            const window = getModelContextLimit(getModelInfo(copy.model), db)
            const tooLong = now !== undefined && window !== undefined
                && overWindow(await seams.estimate(runPromptMessages(copy, now, item.text), copy.connectionPin !== null), window)
            // The stretch before the message: nothing from here to the append awaits.
            const ended = endReason(ctx, run)
            if (ended !== null) {
                return { state: 'failed', reason: ended, tokens: 0 }
            }
            if (tooLong) {
                return skip('prompt-too-long')
            }
            const checked = recheck(true)
            if (!('copy' in checked)) {
                return checked
            }
            copy = checked.copy
            return nodeRunner === undefined ? appendMessage(copy) : null
        }
        const part: RunPart = {
            userText: item.text,
            note: (_n, tokens) => note(tokens),
            deliver: nodeRunner === undefined
                ? null
                : (reply) => deliverNode(nodeRunner, item, due, ctx, caps, copy, reply),
            approver: async (usageSoFar) => {
                const node = pauseHost()
                const factory = node?.pauses
                const pause = factory === undefined ? null : runPauseOf(item.raw)
                if (node === undefined || factory === undefined || pause === null) {
                    return undefined
                }
                const pauses = await factory().catch(() => null)
                if (pauses === null) {
                    return undefined
                }
                const { folderCoversUsed } = await import('../../mcp/folder/folderTier')
                const { folderTargetOf } = await import('../../mcp/folder/folderApproval')
                return pauseApprover(node, pauses, pause.hours, item, due, ctx, run, copy, usageSoFar, folderCoversUsed, folderTargetOf)
            },
            seed: null,
            usage: null,
        }
        try {
            const early = summarize ? await summarizeFirst() : null
            let verdict = early ?? await produce(item, due, part, caps, ctx, run, copy, keepAlive, clearMinutes, runStart)
            if (ctx.pauseWork !== null) {
                // The claim stays held until the create has ended, and a restore that met it wins over the request's own end.
                await ctx.pauseWork
                if (ctx.cause === 'restore') {
                    verdict = { state: 'failed', reason: 'interrupted', tokens: verdict.tokens }
                }
                // The question is stored: its message leaves the conversation until the question ends.
                if (ctx.cause === 'paused') {
                    seams.pagePause?.takeBack?.({ id: item.id, slot: due.slot, slotAt: due.slotAt, conversationId: item.conversationId })
                }
            }
            ctx.services?.close()
            ctx.loop?.close?.()
            if (verdict.state === 'failed') {
                await reportWithoutReply(item, due, ctx, copy)
            }
            await settle(verdict)
        } finally {
            ctx.services?.close()
            ctx.loop?.close?.()
            run.end()
            pageRun.release?.()
            clearMinutes()
            keepAlive.finish()
        }
    }

    /** The request, its narrow retries and the settle stretch; answers what the ledger should read. */
    async function produce(
        item: Item, due: { slot: string, slotAt: number }, part: RunPart, caps: ScheduleCaps, ctx: RunContext, run: UtilityRun, copy: PresetCopy,
        keepAlive: RunKeepAlive, clearMinutes: () => void, runStart?: number,
    ): Promise<Verdict> {
        const db = DBState.db
        const node = seams.nodeRunner
        const startedAt = runStart ?? seams.now()
        // What the provider reported over every attempt, carried in a waiting call's and a record's read rule. The Node record is
        // all that counts it; the desktop also adds it to the conversation as it arrives, so its landing adds none.
        const reportedEntries: UsageSinkEntry[] = []
        // Settled usage of the run's sub-task requests; only a dispatched call makes one, and a run that dispatched is never retried.
        const childEntries: UsageSinkEntry[] = []
        // The running total of the attempt under way, which its settled entries do not hold yet.
        let inFlight: TokenUsage | null = null
        const usageSoFar = (): TokenUsage | null => sumReported([{ reported: part.usage }, ...reportedEntries, ...childEntries, { reported: inFlight }])
        ctx.usage = usageSoFar
        let approve: ToolLoopState['approve']
        if (guardsRequests(item.mode, null, item.assistantId)) {
            limitInterceptorsFor(run.signal)
        }

        const schedLast = (): boolean => {
            if (part.deliver !== null) {
                // No turn was appended, so there is none to find; the conversation is checked again when the reply is imported.
                return true
            }
            const last = getSavedConversation(item.conversationId)?.turns.at(-1)
            const sched = last?.sched
            return last !== undefined && last.role === 'user' && isObject(sched) && sched.id === item.id && sched.slot === due.slot
        }
        // The loop is built once and reused by every attempt. A tool loop is asked of an item marked `tools` only; no answer is the
        // tool-free loop, exhausted before the first round so a tool request ends the reply at once and sets `capped`.
        let runLoop: RecordingRunLoop | null = null
        if (item.tools && seams.loopFor !== undefined) {
            const services = createRunServices(run.signal, {}, item.id)
            ctx.services = services
            const readAuth = async (): Promise<ScheduleArmAuth | null> => {
                const read = await port.snapshot([{ id: item.id, armHash: ctx.armHash }])
                if (!read.ok) {
                    return null
                }
                if (!read.switchOn) {
                    // Readable, and off: the servers of the run are turned off while the caller still gets no authority.
                    services.sync(ARM_AUTH_OFF)
                    return null
                }
                const auth = read.views.get(item.id)?.arm?.auth ?? ARM_AUTH_OFF
                services.sync(auth)
                return auth
            }
            // The first read defines the run's servers, so they are reported even when the loop cannot be built.
            await readAuth().catch(() => null)
            approve = await part.approver(usageSoFar)
            const earlierRows = part.seed?.earlier ?? []
            try {
                // A further new file needs a yes unless the desktop's auto-approve choice in effect answers in place of it.
                let ceiling = part.seed !== null
                if (ceiling && node === undefined) {
                    const { effectiveAutoApprove } = await import('../../mcp/autoApprove.svelte')
                    ceiling = await effectiveAutoApprove(`${item.mode}:${item.conversationId}`, item.assistantId) === 'ask'
                }
                const loopRun: ContinuedLoopRun = {
                    id: item.id, slot: due.slot, slotAt: due.slotAt, mode: item.mode, conversationId: item.conversationId, assistantId: item.assistantId,
                    tokensLeft: ctx.tokensLeft, policy: item.policy, signal: run.signal, copy,
                    request: (rest, signal) => seams.request(copy, rest, signal),
                    readAuth,
                    services,
                    usage: (entry) => {
                        childEntries.push(entry)
                        if (node === undefined) {
                            addUsageTo(item.conversationId, entry)
                        }
                    },
                    end: (cause) => {
                        ctx.cause ??= cause
                        abortUtilityRun(run.id)
                    },
                    ...(approve === undefined ? {} : { approve }),
                    // A part that goes on: a further new file under a name of the model's own needs a yes (no saved permission
                    // covers it), judged against what the run made in every part.
                    ...(part.seed === null ? {} : { earlier: part.seed.earlier }),
                    ...(part.seed?.cards === undefined ? {} : { earlierCards: part.seed.cards }),
                    ...(ceiling ? {
                        authorityCeiling: ({ change }: Parameters<NonNullable<ToolLoopState['authorityCeiling']>>[0]) =>
                            change === undefined || !continuedCreateNeedsYes(change, item.text, runLoop?.rows?.() ?? earlierRows),
                    } : {}),
                }
                const bound = loopRun.assistantId === null ? undefined : findAssistant(loopRun.assistantId)
                ctx.reads = bound === undefined || typeof bound.readsEpoch !== 'string' ? undefined : { assistantId: bound.id, readsEpoch: bound.readsEpoch }
                // A plugin model takes the tool-free loop: no server is opened, and the report says it was not tried.
                runLoop = isPluginModel(copy.model) ? null : await seams.loopFor(loopRun)
                // Known to the run from here on, so whatever the loop holds open is let go on every end.
                ctx.loop = runLoop
                if (runLoop !== null && part.seed !== null) {
                    const { seedFolderCovers } = await import('../../mcp/folder/folderTier')
                    runLoop.state.rounds = part.seed.rounds
                    seedFolderCovers(runLoop.state, part.seed.covers)
                }
            } catch (error) {
                console.error('Schedules: The tool loop of a run could not be built:', error)
                // Settled at once with the reason an early failure already has; falling back to the tool-free loop could only end `tools requested`.
                return { state: 'failed', reason: endReason(ctx, run) ?? 'request failed', tokens: 0 }
            }
        }
        if (runLoop === null) {
            runLoop = { state: newToolFreeLoop(run.signal), executedTool: () => false }
            applyTurnScope(runLoop.state, buildTurnScope({ mode: item.mode, workspace: null, readOnly: true }))
        }
        const toolLoop: ToolLoopState = runLoop.state
        const toolRun = runLoop
        ctx.report = runLoop.report ?? null
        ctx.steps = runLoop.steps ?? null
        ctx.loop = runLoop

        let usedMemory: UsedMemoryMember | null = null
        /** The stored checklist the last request carried. */
        let checklistSent = ''

        const attemptOnce = async (): Promise<Attempt> => {
            inFlight = null
            const entries: UsageSinkEntry[] = []
            const seen: { arg: PresetRequestArg | null } = { arg: null }
            const saved = getSavedConversation(item.conversationId)
            if (saved === undefined) {
                return { kind: 'failed', reason: 'conversation changed', transient: false, tokens: 0 }
            }
            checklistSent = checklistText(saved)
            const maxTokens = cappedReplyTokens(copy.maxTokens, caps.replyTokens)
            // Checked here, with no await before the request: the last attempt's member is what the reply's request quoted.
            const memory = runMemoryNow(notes, item.conversationId)
            usedMemory = memory.member
            const carried = withWaiting(saved, sent)
            if (node !== undefined && toolRun.checklist !== undefined) {
                ctx.checklistBasis = listBasis(readChecklist(carried.record.checklist).items)
            }
            const rest = scheduledRequestRest({
                // Where no stored turn holds the schedule's message, the request adds it.
                formated: runPromptMessages(copy, carried, part.deliver === null ? null : part.userText, memory.block, toolRun.checklist !== undefined),
                maxTokens,
                temperature: copy.temperature,
                toolLoop,
                usagePurpose: item.mode,
                usageSink: (entry) => {
                    entries.push(entry)
                    reportedEntries.push(entry)
                    if (node === undefined) {
                        addUsageTo(item.conversationId, entry)
                    }
                },
                usageProgress: approve === undefined ? toolRun.usageProgress : (soFar) => {
                    inFlight = soFar
                    toolRun.usageProgress?.(soFar)
                },
                tools: toolRun.tools,
            })
            const done = (partial: { kind: 'text', text: string, unfinished: boolean } | { kind: 'failed', reason: string, transient: boolean } | { kind: 'aborted' }): Attempt => {
                // A settled entry holds what the running total held.
                if (entries.some((entry) => entry.reported !== null)) {
                    inFlight = null
                }
                return { ...partial, tokens: attemptTokens([...entries, ...childEntries]) } as Attempt
            }
            // A capped tool loop ran out of rounds or hit the consecutive-error cap; a capped tool-free one met a tool request it never offered.
            const cappedReason = (): string => toolRun.tools === undefined ? 'tools requested' : toolLoop.errorCapped === true ? 'tool errors' : 'rounds'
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
                    return done({ kind: 'failed', reason: cappedReason(), transient: false })
                }
                const transient = result.failByServerError === true && result.noRetry !== true && result.keyLimited === undefined && result.endsTurn !== true
                return done({ kind: 'failed', reason: 'provider error', transient })
            }
            let text = ''
            let stopReason: string | undefined
            if (result.type === 'success') {
                text = result.result
                stopReason = result.finishReason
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
                            // The last chunk's, as a stored stream is read.
                            stopReason = stopReasonOf(read.value)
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
                        return done({ kind: 'failed', reason: cappedReason(), transient: false })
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
            return done({ kind: 'text', text, unfinished: isUnfinishedStopReason(stopReason) })
        }

        // The waiting summaries and replies the request carries, chosen once with this part's own text and reused by every
        // attempt. The run holds the conversation from here on, so no import changes the saved turns under the choice.
        let sent: WaitingReply[] = []
        const held = ctx.waiting.length > 0 ? getSavedConversation(item.conversationId) : undefined
        if (held !== undefined) {
            const window = getModelContextLimit(getModelInfo(copy.model), db)
            sent = await fitWaiting(held, ctx.waiting, async (candidate) => window !== undefined
                && shouldAutoCompact(await seams.estimate(runPromptMessages(copy, candidate, part.userText), copy.connectionPin !== null), window))
        }

        // The notes are chosen once per part, for the conversation with the waiting replies the request carries.
        const asked = getSavedConversation(item.conversationId)
        const notes = asked === undefined ? null : await recallRunNotes({
            copy, assistantId: item.assistantId, conversationId: item.conversationId, saved: withWaiting(asked, sent),
            scheduleText: item.text, extraUserText: part.deliver === null ? null : part.userText,
            own: { id: item.id, slot: due.slot }, estimate: seams.estimate,
        })
        // A run ended while its notes were read sends nothing.
        const ended = endReason(ctx, run)
        if (ended !== null) {
            return { state: 'failed', reason: ended, tokens: 0 }
        }

        // The attempts: at most MAX_ATTEMPTS, the claim, the turn and the run reused by every one.
        let n = 1
        ctx.attempt = n
        let last = await attemptOnce()
        let tokens = last.tokens
        let refused: Verdict | null = null
        while (last.kind === 'failed' && last.transient && n < MAX_ATTEMPTS && refused === null && !toolRun.executedTool()) {
            await seams.sleep(RETRY_DELAYS_MS[n - 1], run.signal)
            if (endReason(ctx, run) !== null) {
                last = { kind: 'aborted', tokens: last.tokens }
                break
            }
            if (!schedLast()) {
                refused = { state: 'failed', reason: 'conversation changed', tokens }
                break
            }
            const note = await part.note(n + 1, last.tokens)
            if (note.ok === false) {
                refused = note.reason === 'cap-tokens'
                    ? { state: 'failed', reason: 'cap-tokens', tokens: 0 }
                    : note.reason === 'cancelled' && note.cause !== 'restore'
                        ? { state: 'failed', reason: 'stopped', tokens: 0 }
                        : { state: 'failed', reason: 'interrupted', tokens: 0 }
                break
            }
            // The note carried this attempt's tokens: nothing of it is left for the settle.
            if (endReason(ctx, run) !== null) {
                last = { kind: 'aborted', tokens: 0 }
                tokens = 0
                break
            }
            if (!schedLast()) {
                refused = { state: 'failed', reason: 'conversation changed', tokens: 0 }
                break
            }
            n += 1
            ctx.attempt = n
            last = await attemptOnce()
            tokens = last.tokens
        }
        if (refused !== null) {
            return refused
        }

        // The stretch after the request ends: nothing here awaits until the reply is stored.
        const interrupted = endReason(ctx, run)
        if (interrupted !== null) {
            return { state: 'failed', reason: interrupted, tokens }
        }
        if (last.kind !== 'text') {
            return { state: 'failed', reason: last.kind === 'failed' ? last.reason : 'stopped', tokens }
        }
        if (part.deliver !== null) {
            // The reply is complete: a Stop or a minutes end from here on no longer undoes it, only the delivery window bounds the rest.
            run.end()
            keepAlive.settled()
            clearMinutes()
            ctx.services?.close()
            ctx.loop?.close?.()
            ctx.reachedDelivery = true
            return await part.deliver({ text: last.text, unfinished: last.unfinished, attempt: n, tokens, usage: sumReported([...reportedEntries, ...childEntries]), startedAt })
        }
        if (!schedLast()) {
            return { state: 'failed', reason: 'conversation changed', tokens }
        }
        if (utilityCannotSave() !== null) {
            return { state: 'failed', reason: 'not-saved', tokens }
        }
        const limits = readUtilityLimits(db)
        const before = seams.commitDeps.getMarkCount()
        const checklist = runLoop.checklist?.items() ?? null
        const target = getSavedConversation(item.conversationId)
        const checklistTaken = checklist !== null && target !== undefined && checklistText(target) === checklistSent
        // A tools reply carries its run's own key as the turn id, so Undo finds what the run changed.
        let reply: Turn = { id: item.tools ? pageReplyId(item.id, due.slot, due.slotAt) : randomUuid(), role: 'assistant', content: last.text, at: seams.now(), state: last.unfinished ? 'stopped' : 'done' }
        if (item.tools) {
            // The turn holds what an imported Node reply holds: the servers' report and the steps, the steps giving way to the text.
            const servers = ctx.services?.report() ?? null
            const external = servers === null ? null : fitExternalMember(servers)
            const steps = ctx.steps?.(checklistTaken) ?? NO_STEPS
            reply = fitTurnSteps({
                ...reply,
                ...(external === null ? {} : { external }),
                ...(steps.rows.length === 0 ? {} : { steps: steps.rows }),
                ...(steps.omitted === 0 ? {} : { stepsOmitted: steps.omitted }),
                ...(runLoop.cards?.() ?? {}),
            }, limits.turnBytes)
        }
        if (usedMemory !== null) {
            // Put on after the steps are fitted: the store fits this member into what room is left.
            reply = { ...reply, [USED_MEMORY_KEY]: usedMemory }
        }
        const stored = settleAssistantTurn(item.conversationId, reply, limits.turnBytes, checklistTaken ? checklist : null)
        if (!stored.ok) {
            return { state: 'failed', reason: 'not-stored', tokens }
        }
        if (checklist !== null && !checklistTaken) {
            runLoop.checklist?.kept()
        }
        ctx.replyHoldsServers = reply.external !== undefined
        reloadOpenConversation(item.conversationId)
        ctx.services?.close()
        ctx.loop?.close?.()
        run.end()
        keepAlive.settled()
        clearMinutes()
        const exit = await saveAndWait(seams.commitDeps, before, ctx.settleWait.signal)
        if (ctx.cause === 'restore') {
            return { state: 'failed', reason: 'interrupted', tokens }
        }
        return exit === 'covered' ? { state: 'done', tokens } : { state: 'failed', reason: 'not-saved', tokens }
    }

    /**
     * The Node runner's end of a run: bound the reply to the turn budget, build the record once (the key, the header with its
     * `at`, the body) and post those same bytes until the server answers 200 (`stored` or `exists`) or the window ends. `done` is
     * answered only after that 200, so a `done` never precedes a durable record. The window is the shorter of 240 s and what is
     * left of the run's minutes; an append answered `stale` ends the run `interrupted`, any other final refusal `not-delivered`.
     */
    async function deliverNode(
        node: NodeRunnerSeams, item: Item, due: { slot: string, slotAt: number }, ctx: RunContext, caps: ScheduleCaps, copy: PresetCopy,
        reply: ReplyParts,
    ): Promise<Verdict> {
        const { text, unfinished, attempt, tokens, usage, startedAt } = reply
        const stamp = node.baselineStamp()
        if (!stamp.known) {
            return { state: 'failed', reason: 'not-delivered', tokens }
        }
        // Asked once. The turn is bounded with the cards, so the text leaves room for them; the record's body is the text only.
        const cards = ctx.loop?.cards?.() ?? {}
        const member = cards[IRIS_CARDS_KEY]
        if (member !== undefined) {
            // A page applies the cards; this one only lets go of what the loop held for doing it here.
            const { applyRunCards } = await import('./runCardApply')
            await applyRunCards({ run: schedRunId(item.id, due.slot, due.slotAt), replied: false })
        }
        const bounded = boundAssistantTurn({ id: randomUuid(), role: 'assistant', content: text, at: seams.now(), state: 'done', ...cards }, readUtilityLimits(DBState.db).turnBytes)
        const body = new TextEncoder().encode(typeof bounded.content === 'string' ? bounded.content : '')
        // An older page ignores the member and stores such a reply as done.
        const blob = { ...schedBlob(item, due, stamp.stamp, copy, usage), ...(unfinished ? { unfinished: true } : {}) }
        const key = schedRecordKey(item.id, due.slot, due.slotAt, attempt)
        const at = seams.now()
        const report = ctx.report?.() ?? null
        const external = ctx.services?.report() ?? null
        const dispatchedOrRefused = report !== null && (report.ran > 0 || report.rows.length > 0 || report.overflow > 0)
        const tools = dispatchedOrRefused ? toolsMember(report) : null
        const replyLine = (member: ToolsMember | null, servers?: ExternalMember): string => {
            const needs = recordNeeds(member, servers !== undefined)
            return JSON.stringify({
                v: 1, kind: 'reply', key, restoreGen: ctx.restoreGen, at, ...(needs === undefined ? {} : { needs }), bodyBytes: body.length,
                blob: { ...blob, ...(member === null ? {} : { tools: member }), ...(servers === undefined ? {} : { external: servers }) },
            })
        }
        // A run that dispatched or refused a call, or had picked servers, says so in the record; any other run's record is the
        // tool-free one, byte for byte. The reply is sent whatever the servers' report weighs, and the steps are fitted last.
        const fitted = (external === null ? null : fitExternalHeader(replyLine, tools, external))
            ?? fitHeader((member) => replyLine(member), tools)
        const headerLine = withSteps(fitted, ctx.steps?.() ?? NO_STEPS)
        const body64 = utf8ToBase64(body)
        const windowEnd = deliveryEnd(seams.now(), startedAt, caps.minutes)
        ctx.windowEnd = windowEnd
        const outcome = await postRecord(postSeams(node), headerLine, body64, windowEnd, () => ctx.cause === 'restore' || scheduleStateSealed())
        if (outcome === 'stored') {
            // The reply is kept, so whatever becomes of the list the run is done.
            await postChecklist(node, item, due, ctx, key, windowEnd)
            await postCards(node, item, due, ctx, key, windowEnd, member)
            return { state: 'done', tokens }
        }
        return { state: 'failed', reason: outcome === 'stale' ? 'interrupted' : 'not-delivered', tokens }
    }

    /** The waits of a post are never aborted: a Stop or a minutes end after the text is complete must not cut them short. */
    function postSeams(node: NodeRunnerSeams): Parameters<typeof postRecord>[0] {
        return { append: node.append, now: seams.now, sleep: (ms) => seams.sleep(ms, new AbortController().signal) }
    }

    /**
     * Posts the summary the Node runner made as a record of its own and, once the server kept it, adds it to what waits for the
     * run. Answers how the run ends where the server did not confirm it, and null where it did.
     */
    async function postSummary(
        node: NodeRunnerSeams, item: Item, due: { slot: string, slotAt: number }, ctx: RunContext, caps: ScheduleCaps, startedAt: number,
        source: SummarySource, summary: string, modelKey: string, usage: TokenUsage | null, tokens: number,
    ): Promise<Verdict | null> {
        const key = schedRecordKey(item.id, due.slot, due.slotAt, SUMMARY_ATTEMPT)
        const body = new TextEncoder().encode(summary)
        const basis = await basisOf(source)
        const createdAt = seams.now()
        const blob: SummaryBlob = { conversationId: item.conversationId, through: source.through, basis, createdAt, modelKey, usage }
        const header = summaryHeader({ key, restoreGen: ctx.restoreGen, at: createdAt, bodyBytes: body.length, blob })
        const outcome = await postRecord(
            postSeams(node), header, utf8ToBase64(body), deliveryEnd(createdAt, startedAt, caps.minutes),
            () => ctx.cause === 'restore' || scheduleStateSealed(),
        )
        if (outcome !== 'stored') {
            return { state: 'failed', reason: outcome === 'stale' ? 'interrupted' : 'summary', tokens }
        }
        const compaction = { summary, through: source.through, createdAt, modelKey }
        ctx.waiting = [...ctx.waiting, { key, slotAt: createdAt, usage, pair: null, summary: { compaction, source } }]
        return null
    }

    /**
     * Posts the list the run sent as a record of its own, naming the reply the server kept. A list the server does not take is
     * lost, and the reply's step stays refused. The tries are short of the window so that the settle keeps its own.
     */
    async function postChecklist(
        node: NodeRunnerSeams, item: Item, due: { slot: string, slotAt: number }, ctx: RunContext, reply: string, windowEnd: number,
    ): Promise<void> {
        const items = ctx.loop?.checklist?.items() ?? null
        if (items === null || ctx.checklistBasis === undefined) {
            return
        }
        const key = schedRecordKey(item.id, due.slot, due.slotAt, CHECKLIST_ATTEMPT)
        const createdAt = seams.now()
        const header = checklistHeader({
            key, restoreGen: ctx.restoreGen, at: createdAt,
            blob: { conversationId: item.conversationId, reply, basis: ctx.checklistBasis, createdAt, policy: item.policy, items },
        })
        await postRecord(
            postSeams(node), header, '', Math.min(windowEnd, seams.now() + 30_000), () => ctx.cause === 'restore' || scheduleStateSealed(),
        )
    }

    /**
     * Posts the suggestion cards the run made as a record of its own, naming the reply the server kept. Cards the server does
     * not take are lost. The tries are short of the window so that the settle keeps its own.
     */
    async function postCards(
        node: NodeRunnerSeams, item: Item, due: { slot: string, slotAt: number }, ctx: RunContext, reply: string, windowEnd: number,
        member: JsonValue | undefined,
    ): Promise<void> {
        if (member === undefined || ctx.reads === undefined || ctx.armHash === null) {
            return
        }
        const key = schedRecordKey(item.id, due.slot, due.slotAt, CARDS_ATTEMPT)
        const createdAt = seams.now()
        const body = new TextEncoder().encode(JSON.stringify(member))
        const header = cardsHeader({
            key, restoreGen: ctx.restoreGen, at: createdAt, bodyBytes: body.length,
            blob: {
                conversationId: item.conversationId, reply, schedule: item.id, armHash: ctx.armHash, ...ctx.reads, createdAt,
            },
        })
        await postRecord(
            postSeams(node), header, utf8ToBase64(body), Math.min(windowEnd, seams.now() + 30_000), () => ctx.cause === 'restore' || scheduleStateSealed(),
        )
    }

    /** The page's report of a claimed run of a tools item; does nothing where `pageReport` is not supplied. */
    async function tellPage(item: Item, due: { slot: string, slotAt: number }, ctx: RunContext, verdict: Verdict): Promise<void> {
        // A run with a waiting call reports nothing here: its landing does.
        if (seams.pageReport === undefined || seams.nodeRunner !== undefined || !item.tools || ctx.pausePosted) {
            return
        }
        try {
            const report = ctx.report?.() ?? null
            const replied = verdict.state === 'done'
            const refused = report !== null && report.policy !== 'skip' && report.rows.length > 0
            await seams.pageReport({
                run: schedRunId(item.id, due.slot, due.slotAt),
                id: item.id,
                name: noticeName(item.text),
                conversationId: item.conversationId,
                tools: refused ? toolsMember(report, ctx.cause === 'day-tokens' ? 'day-tokens' : undefined) : null,
                external: replied && ctx.replyHoldsServers === true ? null : ctx.services?.report() ?? null,
                replied,
            })
        } catch (error) {
            console.error('Schedules: A scheduled run could not be reported on the page:', error)
        }
    }

    /**
     * A tool run that ends without a reply while it holds its claim tells the attended page, in an `exception-report` record (no
     * body) keyed like the reply of its final attempt, the calls it refused under a `deny` or `notify` policy and, under every
     * policy, its picked servers. Best effort: three tries (now, 2 s and 6 s later) on a locked or failing server, none after a
     * restore, and a record or refusal of any other kind ends the tries. Its loss loses the toast and the server summary; the
     * run's own `failed` outcome carries its file changes and the approval log the calls that were let through.
     */
    async function reportWithoutReply(item: Item, due: { slot: string, slotAt: number }, ctx: RunContext, copy: PresetCopy): Promise<void> {
        const node = seams.nodeRunner
        const report = ctx.report?.() ?? null
        const external = ctx.services?.report() ?? null
        const refused = report !== null && report.policy !== 'skip' && report.rows.length > 0
        // A run with a waiting call sends none: the call's landing record carries what the run did, and an occurrence has one record.
        if (node === undefined || ctx.reachedDelivery || ctx.pausePosted || (!refused && external === null)) {
            return
        }
        try {
            const stamp = node.baselineStamp()
            if (!stamp.known) {
                return
            }
            const member = toolsMember(
                report ?? { ran: 0, policy: item.policy, rows: [], overflow: 0, undo: null }, ctx.cause === 'day-tokens' ? 'day-tokens' : undefined,
            )
            const blob = schedBlob(item, due, stamp.stamp, copy, null)
            const key = schedRecordKey(item.id, due.slot, due.slotAt, ctx.attempt)
            const at = seams.now()
            const line = external === null
                ? fitHeader((tools) => exceptionReportHeader(blob, key, ctx.restoreGen, at, tools ?? member), member, false)
                : fitExternalHeader((tools, servers) => exceptionReportHeader(blob, key, ctx.restoreGen, at, tools ?? member, servers), member, external)
            if (line === null) {
                return
            }
            for (let step = 0; step < 3; step++) {
                if (ctx.cause === 'restore' || scheduleStateSealed()) {
                    return
                }
                let answer: NodeAppendAnswer | null
                try {
                    answer = await node.append(line, '')
                } catch {
                    answer = null
                }
                if (answer !== null) {
                    const again = answer.status === 423 || answer.status >= 500 || (answer.status === 409 && answer.code === 'schedule-rev')
                    if (answer.status === 200 || !again) {
                        return
                    }
                }
                if (step < 2) {
                    // Never aborted: the run is over and only this report is left to try.
                    await seams.sleep(DELIVERY_RETRY_MS[step], new AbortController().signal)
                }
            }
        } catch (error) {
            console.error('Schedules: A scheduled-run exception report was not sent:', error)
        }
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
        // The Node store runs only on the runner page, which says so by supplying the Node seams.
        if (kind !== 'tauri' && !(kind === 'node' && seams.nodeRunner !== undefined)) {
            return
        }
        // Before anything that can end the pass early: a kept landing record needs no schedule state.
        if (pendingFinishes.size > 0) {
            await retryFinishes()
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
        const node = pauseHost()
        if (node?.pauses !== undefined) {
            try {
                await resumeWaiting(node, node.pauses)
            } catch (error) {
                console.error('Schedules: The waiting calls could not be read:', error)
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
                if (await handleDue(item, snapshot, due, armHash, view.arm === null ? null : view.arm.at, staleBefore)) {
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
export function createPageScheduledRunner(port: ScheduleClaimPort, overrides: Partial<ScheduledRunSeams> = {}): ScheduledRunner {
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
        ...overrides,
    })
}
