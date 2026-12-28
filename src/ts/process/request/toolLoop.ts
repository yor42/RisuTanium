import { language } from 'src/lang'
import { fillLang } from 'src/lang/fill'
import type { RPCToolCallContent } from '../mcp/mcplib'
import type { FolderGrantDuration, GrantSubject } from '../mcp/folder/folderGrants'
import type { FolderRight } from '../mcp/folder/folderRights'
import type { FolderCode } from '../mcp/folder/folderBackend'
import { escapeBidiControls } from '../mcp/bidiEscape'
import { workspacePathTarget } from '../mcp/toolPathArgs'
import type { CapabilityClass } from '../mcp/toolCapability'
import type { ToolApprovalRequest } from '../mcp/toolApproval'
import type { RequestDataArgumentExtended, requestDataResponse } from './request'

/** The most tool rounds one user turn may spend, across every loop, retry, fallback and nested call. */
export const TOOL_LOOP_MAX_ROUNDS = 25

/** The most rounds any root's `maxRounds` may give a turn; a larger value is cut to it. */
export const TOOL_ROUNDS_MAX = 250

/** The most consecutive failed tool calls a loop that opts in may spend before its turn is capped. */
export const TOOL_LOOP_MAX_CONSECUTIVE_ERRORS = 5

/**
 * The tool-loop state of one user turn: shared, never cloned, by every round, retry, fallback and nested
 * internal:aiaccess call of that turn. `capped` stays set once the budget is spent.
 */
export type ToolLoopState = {
    rounds: number
    capped: boolean
    /** Set with `capped` when the turn was ended by `maxConsecutiveErrors` failed calls in a row rather than by the round budget. */
    errorCapped?: boolean
    /** When set, this many consecutive `error` steps cap the turn. A run that does not set it has no error cap. */
    maxConsecutiveErrors?: number
    /** The `error` steps since the last `ran` step; `denied`, `refused` and `stopped` neither add to nor reset it. */
    consecutiveErrors?: number
    readonly signal: AbortSignal | null
    /**
     * The tool rounds this turn may spend. Set only by a run owner on a root, when it creates the loop; a child never sets it.
     * Absent, or not a whole number of at least 1, the turn has `TOOL_LOOP_MAX_ROUNDS`. Read only through `roundLimitOf`.
     */
    maxRounds?: number
    /**
     * The turn's root state, on a sub-task's state. The child spends the root's rounds, errors and budget and has no allowance of
     * its own; `rootOf` follows exactly one link, and a state whose parent has a parent is capped.
     */
    readonly parent?: ToolLoopState
    /** Set by `applyTurnScope` on a loop that may run only side-effect-free tools, whatever else is advertised. */
    readOnly?: boolean
    /** Set by `applyTurnScope` on a sub-task's state: only side-effect-free tools and the folder tools may run, whatever else is advertised. */
    helper?: boolean
    /** Set on a sub-task's state when its round ceiling was passed; the root is not capped by it. */
    childCapped?: boolean
    /** Set on a sub-task's state once its last round is charged: every call is refused and the follow-up answers without tools. */
    windDown?: boolean
    /**
     * The workspace this run's `internal:workspace` tools act on. Set only by the run that owns the workspace;
     * never taken from tool arguments. A call to a workspace tool without it is refused before any prompt.
     */
    workspace?: ToolLoopWorkspace
    /**
     * The real folder this run's `internal:folder` tools act on. Set only by the run owner after the user's consent on
     * this device; never taken from tool arguments or a workspace record. A call to a folder tool without it is
     * refused before any prompt.
     */
    folder?: ToolLoopFolder
    /**
     * The assistant folder grants this run holds: the open run and one entry per granted folder. Set only through
     * `applyTurnScope`, never taken from tool arguments or a workspace record; assigning it anywhere else is a defect.
     */
    grants?: ToolLoopGrants
    /**
     * The Utility or Hybrid conversation this run belongs to. Set only by the run owner, never taken from tool arguments;
     * the key is supplied by the owner of the conversation. Absent, the chat grant of the run's origin applies as before.
     * Present but not the active conversation, no server grant is offered or honoured. The key is `<mode>:<conversation id>`;
     * a budget or usage reader keys on it too.
     */
    conversation?: ToolLoopConversation
    /**
     * The `(name, url)` pairs this run advertised, as `advertisedToolKey` keys. When present, a call outside the
     * set is refused; a run that does not set it is bounded by the provider's own advertised-name check.
     */
    advertised?: ReadonlySet<string>
    /**
     * Receives one `ToolStep` per tool call the run decides, on every path: a call that ran, was denied, refused or
     * stopped, and one whose decision threw. Set only by a caller that shows the steps; `reportToolStep` is the only
     * caller and swallows anything the hook throws.
     */
    onStep?: (step: ToolStep) => void
    /**
     * Called when a call waits for the user's answer (the approval card, or the run owner's approver); returns the function that
     * ends the wait. Set only by a run owner, which uses it to keep the app alive; it never changes the answer, and anything it
     * throws is ignored.
     */
    onUserWait?: () => () => void
    /**
     * Stops the whole reply. Set only by a run owner on a root; an approval card then offers Stop, which denies that call,
     * grants nothing and calls this once. Read from the root, so a sub-task's card offers it too.
     */
    onStop?: () => void
    /**
     * Called when a model tool call begins; returns the function that ends it. Set only by a run owner that shows the
     * calls; display only: it never changes the call, and anything it throws is ignored. Read only through
     * `toolCallStartOf`, from the root so a sub-task's calls count on the turn.
     */
    onToolCall?: () => () => void
    /**
     * Asked before each model-driven tool call is authorized; 'stop' refuses the call and the owner ends the run.
     * Set only by a Utility run (its token cap); Iris and plain chat leave it unset and so have no cap.
     */
    budget?: () => Promise<'go' | 'stop'>
    /**
     * Asked synchronously immediately before a model tool call is handed to its client, after every wait `callMCPTool` makes
     * itself (the budget question and the approval); 'stop' dispatches nothing. Read only through `dispatchGateOf`. The run
     * that sets it ends itself when it answers 'stop'. Unset, every call dispatches.
     */
    dispatchGate?: () => 'go' | 'stop'
    /**
     * Answers the tool-approval ask in place of the page dialog. Set only by an unattended run owner, on a root; a child never
     * sets it. Read only through `approverOf`. Unset, the page dialog asks. It is not an authority source: covers and refusals
     * act before it, reads never reach it, and it can only approve one call or deny it (see `LoopAnswer`).
     */
    approve?: (ask: LoopAsk, options: { signal: AbortSignal | null }) => Promise<LoopAnswer>
    /** The changed-file refusals of each folder path in this reply (G12, `folderApproval.ts`); created on first use. */
    folderChanged?: Map<string, number>
    /**
     * Asked before each cover and each offer of the file-changes tier of a workspace folder (`folderTier.ts`); it can only take
     * a cover or an offer away: false, or a throw, is a no and true adds nothing. A run that must use no saved permission
     * sets it to answer no; unset, the run is judged as if it said yes.
     */
    authorityCeiling?: (request: { cap: CapabilityClass, url: string, ws: string, change?: UnattendedFolderChange }) => boolean
    /**
     * The unattended-run owner's authority and report seam. Set only on a root, by a run nobody watches; read only through
     * `unattendedOf`. Its presence means no call of the run opens the page dialog: every call is judged by the
     * gate of `mcp/unattended.ts` and each refusal in its domain takes `policy` once, reported through `onException`. Only when
     * the root also has `approve` can a folder write no saved permission covers be put to it instead of refused.
     */
    unattended?: UnattendedRun
}

/** The folder change a call was previewed as: the operation and the normalized paths it touches (`from` then `to` for a move). */
export type UnattendedFolderChange = { readonly op: 'create' | 'replace' | 'delete' | 'move', readonly rels: readonly string[] }

/** What an unattended run's tool authority is, read fresh for each call; `ok: false` is a failed read. */
export type UnattendedSnapshot = { readonly ok: true, readonly tools: boolean, readonly files: boolean, readonly services?: readonly { readonly id: string, readonly hash: string }[], readonly appData?: boolean, readonly deletes?: boolean, readonly checklist?: boolean } | { readonly ok: false }

/** What one call of a picked server came back with. `outcome` overrides how the loop counts it; without it the text decides. */
export type UnattendedServiceResult = {
    readonly content: RPCToolCallContent[]
    readonly outcome?: 'refused' | 'error' | 'stopped'
    /** The call was let through and then not sent. */
    readonly notSent?: true
}

/** The picked servers of an unattended run, held by the run itself. */
export type UnattendedServices = {
    /** Synchronous: whether the server of `url` is connected and its library record is still the one picked. */
    readonly ready: (url: string) => boolean
    /** Sends one call. Never rejects. */
    readonly call: (url: string, name: string, args: unknown) => Promise<UnattendedServiceResult>
}

/** What an unattended run does with a refused call: refuse it as denied (`deny`, `notify`) or as skipped (`skip`). */
export type UnattendedPolicy = 'deny' | 'notify' | 'skip'

/** The closed set of reasons an unattended refusal can carry; the record's `exceptions` rows use exactly these. */
export type UnattendedReason = 'tools-off' | 'files-off' | 'class' | 'no-row' | 'change-limit' | 'no-undo-copy' | 'runnable-name' | 'log-unwritable' | 'workspace-full' | 'workspace-off' | 'folder-missing' | 'refused' | 'services-off' | 'folder-access' | 'checklist-changed'

/** One refused call as the run reports it: the tool, its class (null when unclassified), what the record calls the outcome and why. */
export type UnattendedException = {
    readonly tool: string
    readonly cap: string | null
    readonly outcome: 'denied' | 'skipped'
    readonly reason: UnattendedReason
}

export type UnattendedRun = {
    /** Read once per call, fresh; a rejection reads as `{ ok: false }`. */
    readonly snapshot: () => Promise<UnattendedSnapshot>
    readonly policy: UnattendedPolicy
    /** The picked servers; absent, the run calls none. */
    readonly services?: UnattendedServices
    /** Called exactly once per refused call in the domain; a throw never changes the call. */
    readonly onException: (row: UnattendedException) => void
    /**
     * Asked for a folder change right after its preview, before any cover, saved permission or question. An answer other than
     * null refuses the call: `denied` for a change that touches a file the person did not allow, `done` for a change already
     * made. It can only refuse, and a throw refuses.
     */
    readonly already?: (name: string, change: UnattendedFolderChange & { readonly args: unknown }) => 'denied' | 'done' | null
    /** Told how a dispatched call ended, before the call returns; a throw never changes the call. */
    readonly onDone?: (name: string, url: string | undefined, args: unknown, outcome: ToolStepOutcome) => void | Promise<void>
}

/**
 * What the run owner's approver is asked: one kind per ask, `tool` only for now. `call.args` is the very value the gate
 * received, not a copy; `call.cap` is the call's classified class and `call.url` the client it is routed to. `call.pre` is set
 * only for an unattended run's folder write: the preview's hash of the file before the change, `absent` for a new file.
 */
export type LoopAsk = {
    kind: 'tool'
    request: ToolApprovalRequest
    call: { name: string, url: string, cap: CapabilityClass, args: unknown, pre?: string }
}

/**
 * What the approver answers. Only the user's own saved answer may carry `once`; a policy can only deny. The gate reads the
 * named fields only, and any other answer, a throw, or a rejection is a policy refusal that grants nothing.
 */
export type LoopAnswer = { decision: 'once' | 'deny', by: 'user' } | { decision: 'deny', by: 'policy' }

export type ToolLoopWorkspace = {
    readonly id: string
}

export type ToolLoopConversation = {
    readonly key: string
    readonly mode: 'utility' | 'hybrid'
    /** The assistant the conversation is bound to, whose auto-approve choice it follows; absent or null without one. */
    readonly assistantId?: string | null
    /** Display-only lines naming the asking run, read when an approval is asked; they never reach the model, a grant or the audit. */
    readonly label?: () => readonly string[]
}

export type ToolLoopFolder = {
    readonly workspaceId: string
    /** The consented canonical root of the folder. Held in memory only; never stored, audited or shown. */
    readonly canon: string
    /**
     * The workspace whose deny rules and hooks judge this folder's calls, when that is not the folder's own workspaceId: an assistant's
     * server folder is judged by the run's virtual workspace, or by none (null). Absent means workspaceId.
     */
    readonly policyWorkspaceId?: string | null
}

/** The workspace id whose policy view judges a folder's calls: its own unless policyWorkspaceId says otherwise; undefined for none. */
export function folderPolicyWorkspaceIdOf(folder: ToolLoopFolder): string | undefined {
    return folder.policyWorkspaceId === undefined ? folder.workspaceId : folder.policyWorkspaceId ?? undefined
}

/** One folder a run holds a grant for. The handle is held in memory only; never stored, audited or shown. */
export type ToolLoopGrantEntry = {
    /** The name the model addresses the folder by. */
    readonly alias: string
    readonly grant: string
    readonly handle: string
    readonly rights: readonly FolderRight[]
    /** The `folderRootKey` of the granted canon (64 lower hex); the binding and the write lock compare it. Held in memory only. */
    readonly rootKey: string
    readonly sub: GrantSubject
    readonly duration: FolderGrantDuration
    /**
     * The count of automatic creates the run handle was armed with at `run_open`; absent or null is unarmed, which never skips a
     * card. The page keeps a per-entry mirror of the native count (`folderAutoCreate`); this value only starts it.
     */
    readonly auto?: number | null
}

export type ToolLoopGrants = {
    /** The native run that owns the handles; closed when the run ends. */
    readonly run: string
    readonly entries: readonly ToolLoopGrantEntry[]
}

/** Why the gate refused a call, as the step list can tell the user; the model is never told more than the matching refusal text. */
export type ToolRefusalReason = 'no-server' | 'unadvertised' | 'no-workspace' | 'no-folder' | 'folder-missing' | 'folder-changed' | 'floor' | 'deny-list' | 'hook' | 'server-changed' | 'limit'

/** How a tool call ended: it `ran` (was let through to run), the user `denied` it, the loop `refused` it, it failed with an `error`, or the run was `stopped`. */
export type ToolStepOutcome = 'ran' | 'denied' | 'refused' | 'error' | 'stopped'

/** One tool call of a run: its name, a short plain-text summary of its arguments and how it ended. */
export type ToolStep = {
    readonly name: string
    readonly summary: string
    /**
     * What may be stored of the arguments (`redactedStepSummary`): the normalized paths of a workspace file tool and nothing
     * else, empty for every other tool and for a step reported without a server. `summary` is display only and is never stored.
     */
    readonly redacted: string
    readonly outcome: ToolStepOutcome
    /** Set on a `refused` step: why the gate refused the call. */
    readonly reason?: ToolRefusalReason
    /** Set on a `ran` step that needed an approval: how it was covered. A display label only; nothing reads it for policy. */
    readonly via?: ToolStepVia
    /** Set on a `ran` folder write whose undo entry is settled: the entry the step list's Undo acts on. Live only; never stored. */
    readonly undo?: ToolStepUndo
    /** Set on a `ran` write under an assistant folder grant: the name the call addressed the folder by. Live only; never stored. */
    readonly folder?: string
}

/** The settled folder-journal entry of a workspace step: its id, the workspace it belongs to and the run id the reply's entries share. */
export type ToolStepWorkspaceUndo = {
    readonly kind?: 'workspace'
    readonly id: string
    readonly ws: string
    readonly run: string
}

/**
 * The settled journal entry of a step written under an assistant folder grant: the entry, the subject and folder it belongs to
 * and the run id the reply's entries share. `alias` is the name the reply addressed the folder by and is display only: the
 * Undo is keyed by `sub` and `rootKey`, never by the name. Live only; never stored.
 */
export type ToolStepGrantUndo = {
    readonly kind: 'grant'
    readonly id: string
    readonly sub: GrantSubject
    readonly rootKey: string
    readonly run: string
    readonly alias: string
}

/** The settled folder-journal entry of a step. A workspace ref and a grant ref never stand in for each other. */
export type ToolStepUndo = ToolStepWorkspaceUndo | ToolStepGrantUndo

/** How a client says a result ended when its text alone would not: the outcome, the reason of a `refused` one and the undo and folder of a `ran` one. */
export type StepTag = {
    readonly outcome: ToolStepOutcome
    readonly reason?: ToolRefusalReason
    readonly undo?: ToolStepUndo
    readonly folder?: string
    /** The native code a folder refusal answered with; memory only, read by the unattended mapping and never stored. */
    readonly code?: FolderCode
}

const stepTags = new WeakMap<RPCToolCallContent[], StepTag>()

/** Marks a result array with how its call ended; the dispatch reads the mark by the array's identity. Returns the same array. */
export function tagStepResult(result: RPCToolCallContent[], tag: StepTag): RPCToolCallContent[] {
    stepTags.set(result, tag)
    return result
}

/** The mark a client put on a result array, if any. */
export function stepResultTag(result: RPCToolCallContent[] | undefined): StepTag | undefined {
    return result === undefined ? undefined : stepTags.get(result)
}

/** How an approved call was covered: the user's dialog answer, a saved grant, this reply's allowance, a server grant, the user's auto-approve choice, or a new file of an armed assistant folder. */
export type ToolStepVia = 'dialog' | 'grant' | 'run' | 'server' | 'auto' | 'auto-create'

/** The longest argument summary a step keeps, in code points. */
export const TOOL_STEP_SUMMARY_MAX = 120

/**
 * A short plain-text summary of a call's arguments: the path arguments of a file tool (`from` to `to` for a move),
 * otherwise the compact JSON, cut to `TOOL_STEP_SUMMARY_MAX` code points. It only reads the arguments and never throws.
 */
export function summarizeToolArgs(args: unknown): string {
    let summary = ''
    try {
        const record = args && typeof args === 'object' ? args as Record<string, unknown> : {}
        const text = (key: string) => typeof record[key] === 'string' ? record[key] as string : ''
        if(text('from') !== '' || text('to') !== ''){
            summary = `${text('from')} -> ${text('to')}`
        }
        else if(text('path') !== ''){
            summary = text('path')
        }
        else{
            summary = JSON.stringify(args) ?? ''
        }
    }
    catch{
        summary = ''
    }
    const escaped = escapeBidiControls(summary)
    const points = Array.from(escaped)
    return points.length > TOOL_STEP_SUMMARY_MAX ? `${points.slice(0, TOOL_STEP_SUMMARY_MAX).join('')}...` : escaped
}

/**
 * The part of a call's arguments a stored step may keep: for a workspace file tool (`internal:workspace`, or the folder
 * client) the normalized path(s), `from -> to` for a move, with `<invalid path>` for a path that does not normalize, escaped
 * and cut to `TOOL_STEP_SUMMARY_MAX` code points. Every other tool (third-party, stdio, `internal:fs`, risuai, code-run,
 * unknown) gives an empty string, so no argument text can reach a stored step. Pure; never throws.
 */
export function redactedStepSummary(url: string | undefined, name: string, args: unknown): string {
    try {
        if(url !== 'internal:workspace' && url !== 'internal:folder'){
            return ''
        }
        const target = workspacePathTarget(name, args)
        if(target === null){
            return ''
        }
        const escaped = escapeBidiControls(target)
        const points = Array.from(escaped)
        return points.length > TOOL_STEP_SUMMARY_MAX ? `${points.slice(0, TOOL_STEP_SUMMARY_MAX).join('')}...` : escaped
    }
    catch{
        return ''
    }
}

/**
 * Counts the step toward the run's consecutive-error cap, then gives the run's step hook the step. A run without a hook
 * only counts, and a hook that throws never reaches the loop. `url` is the server of the call; without it the step's
 * `redacted` text is empty.
 */
export function reportToolStep(state: ToolLoopState | undefined, name: string, args: unknown, outcome: ToolStepOutcome, reason?: ToolRefusalReason, via?: ToolStepVia, url?: string, extra?: { undo?: ToolStepUndo, folder?: string }): void {
    if(state){
        // A sub-task's errors count on the root: the turn has one run of consecutive errors.
        const root = rootOf(state)
        if(outcome === 'error'){
            root.consecutiveErrors = (root.consecutiveErrors ?? 0) + 1
            if(root.maxConsecutiveErrors !== undefined && root.consecutiveErrors >= root.maxConsecutiveErrors){
                root.capped = true
                root.errorCapped = true
            }
        }
        else if(outcome === 'ran'){
            root.consecutiveErrors = 0
        }
    }
    const hook = state?.onStep
    if(!hook){
        return
    }
    try{
        hook({ name: escapeBidiControls(name), summary: summarizeToolArgs(args), redacted: redactedStepSummary(url, name, args), outcome, ...(reason === undefined ? {} : { reason }), ...(via === undefined || outcome !== 'ran' ? {} : { via }), ...(extra?.undo === undefined || outcome !== 'ran' ? {} : { undo: extra.undo }), ...(extra?.folder === undefined || outcome !== 'ran' ? {} : { folder: extra.folder }) })
    }
    catch{
        // A display hook must not change what the run does.
    }
}

/** The key under which a run's advertised tool is recorded and looked up. */
export function advertisedToolKey(name: string, url: string): string {
    return `${url}\n${name}`
}

export type ToolLoopArg = Pick<RequestDataArgumentExtended, 'abortSignal' | 'toolLoop'>

export function newToolLoop(signal: AbortSignal | null | undefined): ToolLoopState {
    return {
        rounds: 0,
        capped: false,
        signal: signal ?? null
    }
}

/** Whether the run's caller has stopped it. A run without a signal is never aborted. */
export function runAborted(arg: Pick<RequestDataArgumentExtended, 'abortSignal'>): boolean {
    return arg.abortSignal?.aborted === true
}

/** The result of a run that noticed its Stop; the same silent result `requestChatData` returns for one. */
export function abortedResult(): requestDataResponse {
    return {
        type: 'fail',
        result: 'Aborted',
        endsTurn: true
    }
}

/** The turn's root: a sub-task's parent, otherwise the state itself. Follows exactly one link. */
export function rootOf(state: ToolLoopState): ToolLoopState {
    return state.parent ?? state
}

/**
 * The most tool rounds the turn of `state` may spend, read from the root. A `maxRounds` that is not a whole number of at
 * least 1 fails closed to `TOOL_LOOP_MAX_ROUNDS`, and a larger one is cut to `TOOL_ROUNDS_MAX`. Every round check of a root
 * and of its sub-task reads the limit here.
 */
export function roundLimitOf(state: ToolLoopState): number {
    const limit = rootOf(state).maxRounds
    return limit !== undefined && Number.isSafeInteger(limit) && limit >= 1 ? Math.min(limit, TOOL_ROUNDS_MAX) : TOOL_LOOP_MAX_ROUNDS
}

/** Whether `state` is a sub-task that cannot take another round: its own ceiling passed, its root capped, or it sits under a sub-task. */
function childBlocked(state: ToolLoopState): boolean {
    return state.parent !== undefined && (state.childCapped === true || state.parent.capped || state.parent.parent !== undefined)
}

function toolLoopLimitText(limit: number = TOOL_LOOP_MAX_ROUNDS): string {
    return fillLang(language.errors.toolLoopLimit, { rounds: limit })
}

/** The cap text naming the limit `loop`'s turn ran under. */
export function capTextFor(loop: ToolLoopState): string {
    return toolLoopLimitText(roundLimitOf(loop))
}

/**
 * What a Stop keeps of a reply that arrives whole, for one `requestChatData` or `requestChatDataMain` call. `text` is
 * what a Stop keeps now; `closed` is what the next round is joined to.
 */
export type KeptRounds = { text: string, closed: string }

/** Joins the parts of a reply with one blank line between them. An empty part adds nothing and no part is trimmed. */
export function joinParts(...parts: string[]): string {
    return parts.filter((part) => part !== '').join('\n\n')
}

/**
 * Notes a charged tool round before its first tool runs, so a Stop keeps the round's text also while that tool runs, and
 * returns the function that writes it again with the marks of the calls finished so far. Parts are joined with one blank
 * line. With `leavesOut` the round's text is dropped once a later round begins. Without a note it does nothing.
 */
export function keepRound(arg: Pick<RequestDataArgumentExtended, 'keptRounds'>, roundText: string | null | undefined, leavesOut: boolean): (marks: string) => void {
    const kept = arg.keptRounds
    if(!kept){
        return () => { }
    }
    const before = kept.closed
    const text = roundText ?? ''
    const write = (marks: string) => {
        kept.text = joinParts(before, text, marks)
        kept.closed = joinParts(before, leavesOut ? '' : text, marks)
    }
    write('')
    return write
}

/** The result of a stopped reply that wrote something before its Stop, or null when there is nothing to keep. */
export function stoppedResult(kept: KeptRounds): requestDataResponse | null {
    if(kept.text.trim() === ''){
        return null
    }
    return {
        type: 'fail',
        result: 'Aborted',
        endsTurn: true,
        keptText: kept.text
    }
}

/** The failure of a turn whose tool budget is spent: no retry, no fallback model, and the error names the limit of `loop`'s turn. */
export function capResult(loop?: ToolLoopState): requestDataResponse {
    return {
        type: 'fail',
        result: loop === undefined ? toolLoopLimitText() : capTextFor(loop),
        noRetry: true,
        endsTurn: true
    }
}

/** The error a streaming loop ends its stream with when the tool budget is spent. */
export function capError(loop?: ToolLoopState): Error {
    return new Error(loop === undefined ? toolLoopLimitText() : capTextFor(loop))
}

export type ToolLoopGate = 'go' | 'aborted' | 'cap'

/**
 * Called once per response that carries tool calls, before any of them is dispatched. It charges one round
 * of the turn's budget; a request that merely retries never reaches it.
 */
export function beginToolRound(arg: ToolLoopArg): ToolLoopGate {
    arg.toolLoop ??= newToolLoop(arg.abortSignal ?? null)
    const state = arg.toolLoop
    if(runAborted(arg) || state.signal?.aborted === true){
        return 'aborted'
    }
    const root = rootOf(state)
    const limit = roundLimitOf(state)
    if(state.parent !== undefined){
        // A sub-task draws from the root's remaining rounds: it never gets an allowance of its own, and its ceiling leaves
        // the wind-down round and the parent's reserved round.
        if(childBlocked(state) || state.windDown === true){
            state.childCapped = true
            return 'cap'
        }
        if(root.rounds < limit - 2){
            root.rounds++
            return 'go'
        }
        if(root.rounds < limit - 1){
            root.rounds++
            state.windDown = true
            return 'go'
        }
        state.childCapped = true
        return 'cap'
    }
    if(state.capped || state.rounds >= limit){
        state.capped = true
        return 'cap'
    }
    state.rounds++
    return 'go'
}

/** Whether a dispatch or a request may still start in the current round. It charges nothing. */
export function toolBlockGate(arg: ToolLoopArg): ToolLoopGate {
    if(runAborted(arg) || arg.toolLoop?.signal?.aborted === true){
        return 'aborted'
    }
    if(arg.toolLoop?.capped === true || (arg.toolLoop !== undefined && childBlocked(arg.toolLoop))){
        return 'cap'
    }
    return 'go'
}

/**
 * Whether a tool call may go on under the run's budget. A loop without a budget always goes. A budget that throws fails
 * closed ('stop'): an unreadable limit must never let a run spend past it.
 */
export async function budgetGate(loop: ToolLoopState | undefined): Promise<'go' | 'stop'> {
    // A sub-task asks the root's budget: its spend is the turn's.
    const budget = loop === undefined ? undefined : rootOf(loop).budget
    if(!budget){
        return 'go'
    }
    try{
        return await budget() === 'go' ? 'go' : 'stop'
    }
    catch{
        return 'stop'
    }
}

/**
 * Whether a tool call may be handed to its client now. A loop without a dispatch gate always goes. Fails closed: a gate
 * that throws, or answers anything but 'go', stops the call.
 */
export function dispatchGateOf(loop: ToolLoopState | undefined): 'go' | 'stop' {
    const gate = loop === undefined ? undefined : rootOf(loop).dispatchGate
    if(!gate){
        return 'go'
    }
    try{
        return gate() === 'go' ? 'go' : 'stop'
    }
    catch{
        return 'stop'
    }
}

/**
 * The approver that answers a tool-approval ask for this run, or undefined when the page dialog asks. A sub-task asks the
 * root's: a child's own member is never read.
 */
export function approverOf(loop: ToolLoopState | undefined): ToolLoopState['approve'] {
    return loop === undefined ? undefined : rootOf(loop).approve
}

/** The unattended run's authority and report seam, or undefined for an attended run. A sub-task reads the root's. */
export function unattendedOf(loop: ToolLoopState | undefined): UnattendedRun | undefined {
    return loop === undefined ? undefined : rootOf(loop).unattended
}

/**
 * Starts the display count of one model tool call and returns the function that ends it. No loop, no hook, a hook that
 * throws, or an end that throws all leave the call unchanged: the returned end is then a no-op. The end is idempotent.
 */
export function toolCallStartOf(loop: ToolLoopState | undefined): () => void {
    const start = loop === undefined ? undefined : rootOf(loop).onToolCall
    if(!start){
        return () => { }
    }
    let end: (() => void) | undefined
    try{
        end = start()
    }
    catch{
        return () => { }
    }
    let ended = false
    return () => {
        if(ended){
            return
        }
        ended = true
        try{
            end?.()
        }
        catch{
            // Display only.
        }
    }
}

/** The non-streaming result for a gate that is not 'go'. */
export function gateResult(gate: Exclude<ToolLoopGate, 'go'>, loop?: ToolLoopState): requestDataResponse {
    return gate === 'cap' ? capResult(loop) : abortedResult()
}

/** Ends a streaming loop for a gate that is not 'go': the cap errors the stream, a Stop closes it silently. */
export function endStreamForGate(controller: ReadableStreamDefaultController<unknown>, gate: Exclude<ToolLoopGate, 'go'>, loop?: ToolLoopState): void {
    if(gate === 'cap'){
        controller.error(capError(loop))
    }
    else{
        controller.close()
    }
}

/**
 * What a tool loop answers a call to a tool that the request did not advertise. The call is never routed, so no
 * client is looked up or started for it, and the answer keeps the model's tool call paired with a result.
 */
export function refusedToolContent(name: string): RPCToolCallContent[] {
    return [{
        type: 'text',
        text: `Tool ${name} is not available.`
    }]
}

/**
 * What the gate answers a call that the workspace's deny list refuses. The text never names the rule, the class or the
 * path that matched, so the model cannot probe the list.
 */
export function denyListedToolContent(name: string): RPCToolCallContent[] {
    return [{
        type: 'text',
        text: `Tool ${name} is not allowed in this workspace.`
    }]
}

/**
 * What the gate and the folder client answer a call whose workspace folder cannot be used: `folder-missing` says the folder
 * can't be found, `folder-unopened` that it can't be opened right now. The text names no path.
 */
export function folderMissingToolContent(name: string, root: 'folder-missing' | 'folder-unopened' = 'folder-missing'): RPCToolCallContent[] {
    const state = root === 'folder-unopened' ? "can't be opened right now" : "can't be found"
    return [{
        type: 'text',
        text: `Tool ${name} was not run: this workspace's folder ${state}.`
    }]
}

/**
 * What the folder client answers a read of a name that does not exist exactly as written; the same text for a missing file
 * and for a name that differs only in case or form, so the answer never tells the two apart.
 */
export const FOLDER_NO_EXACT_FILE_TEXT = 'No file with exactly that name. Names are exact; list the folder to see them.'

/**
 * What the gate answers a call that a workspace hook rule refuses. The text names only the rule's own note (already
 * cleaned and clipped when the rules were read), never the rule, the class or the path that matched.
 */
export function hookDeniedContent(name: string, note: string | null): RPCToolCallContent[] {
    return [{
        type: 'text',
        text: `Tool ${name} is not allowed by a workspace rule.` + (note === null ? '' : `\nNote from the user: ${note}`)
    }]
}

/** What the gate answers a call when the workspace's hook rules cannot be read or judged; it names nothing of the rules. */
export function hookLockedContent(name: string): RPCToolCallContent[] {
    return [{
        type: 'text',
        text: `Tool ${name} is not allowed: this workspace's rules can't be read.`
    }]
}
