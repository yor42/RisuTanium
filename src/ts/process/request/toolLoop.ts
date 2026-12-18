import { language } from 'src/lang'
import { fillLang } from 'src/lang/fill'
import type { RPCToolCallContent } from '../mcp/mcplib'
import { escapeBidiControls } from '../mcp/bidiEscape'
import { workspacePathTarget } from '../mcp/toolPathArgs'
import type { RequestDataArgumentExtended, requestDataResponse } from './request'

/** The most tool rounds one user turn may spend, across every loop, retry, fallback and nested call. */
export const TOOL_LOOP_MAX_ROUNDS = 25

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
     * Called when a call waits for the user's answer (the approval card); returns the function that ends the wait. Set only by a
     * run owner, which uses it to keep the app alive; it never changes the answer, and anything it throws is ignored.
     */
    onUserWait?: () => () => void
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
    /** The changed-file refusals of each folder path in this reply (G12, `folderApproval.ts`); created on first use. */
    folderChanged?: Map<string, number>
}

export type ToolLoopWorkspace = {
    readonly id: string
}

export type ToolLoopConversation = {
    readonly key: string
    readonly mode: 'utility' | 'hybrid'
    /** Display-only lines naming the asking run, read when an approval is asked; they never reach the model, a grant or the audit. */
    readonly label?: () => readonly string[]
}

export type ToolLoopFolder = {
    readonly workspaceId: string
    /** The consented canonical root of the folder. Held in memory only; never stored, audited or shown. */
    readonly canon: string
}

/** Why the gate refused a call, as the step list can tell the user; the model is never told more than the matching refusal text. */
export type ToolRefusalReason = 'no-server' | 'unadvertised' | 'no-workspace' | 'no-folder' | 'folder-missing' | 'floor' | 'deny-list' | 'hook' | 'server-changed'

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
}

/** The settled folder-journal entry of a step: its id, the workspace it belongs to and the run id the reply's entries share. */
export type ToolStepUndo = {
    readonly id: string
    readonly ws: string
    readonly run: string
}

/** How a client says a result ended when its text alone would not: the outcome, the reason of a `refused` one and the undo of a `ran` one. */
export type StepTag = {
    readonly outcome: ToolStepOutcome
    readonly reason?: ToolRefusalReason
    readonly undo?: ToolStepUndo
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

/** How an approved call was covered: the user's dialog answer, a saved grant, this reply's allowance or a server grant. */
export type ToolStepVia = 'dialog' | 'grant' | 'run' | 'server' | 'auto'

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
export function reportToolStep(state: ToolLoopState | undefined, name: string, args: unknown, outcome: ToolStepOutcome, reason?: ToolRefusalReason, via?: ToolStepVia, url?: string, extra?: { undo?: ToolStepUndo }): void {
    if(state){
        if(outcome === 'error'){
            state.consecutiveErrors = (state.consecutiveErrors ?? 0) + 1
            if(state.maxConsecutiveErrors !== undefined && state.consecutiveErrors >= state.maxConsecutiveErrors){
                state.capped = true
                state.errorCapped = true
            }
        }
        else if(outcome === 'ran'){
            state.consecutiveErrors = 0
        }
    }
    const hook = state?.onStep
    if(!hook){
        return
    }
    try{
        hook({ name: escapeBidiControls(name), summary: summarizeToolArgs(args), redacted: redactedStepSummary(url, name, args), outcome, ...(reason === undefined ? {} : { reason }), ...(via === undefined || outcome !== 'ran' ? {} : { via }), ...(extra?.undo === undefined || outcome !== 'ran' ? {} : { undo: extra.undo }) })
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

function toolLoopLimitText(): string {
    return fillLang(language.errors.toolLoopLimit, { rounds: TOOL_LOOP_MAX_ROUNDS })
}

/** The failure of a turn whose tool budget is spent: no retry, no fallback model, and the error names the cap. */
export function capResult(): requestDataResponse {
    return {
        type: 'fail',
        result: toolLoopLimitText(),
        noRetry: true,
        endsTurn: true
    }
}

/** The error a streaming loop ends its stream with when the tool budget is spent. */
export function capError(): Error {
    return new Error(toolLoopLimitText())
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
    if(state.capped || state.rounds >= TOOL_LOOP_MAX_ROUNDS){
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
    if(arg.toolLoop?.capped === true){
        return 'cap'
    }
    return 'go'
}

/**
 * Whether a tool call may go on under the run's budget. A loop without a budget always goes. A budget that throws fails
 * closed ('stop'): an unreadable limit must never let a run spend past it.
 */
export async function budgetGate(loop: ToolLoopState | undefined): Promise<'go' | 'stop'> {
    if(!loop?.budget){
        return 'go'
    }
    try{
        return await loop.budget() === 'go' ? 'go' : 'stop'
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
    if(!loop?.dispatchGate){
        return 'go'
    }
    try{
        return loop.dispatchGate() === 'go' ? 'go' : 'stop'
    }
    catch{
        return 'stop'
    }
}

/** The non-streaming result for a gate that is not 'go'. */
export function gateResult(gate: Exclude<ToolLoopGate, 'go'>): requestDataResponse {
    return gate === 'cap' ? capResult() : abortedResult()
}

/** Ends a streaming loop for a gate that is not 'go': the cap errors the stream, a Stop closes it silently. */
export function endStreamForGate(controller: ReadableStreamDefaultController<unknown>, gate: Exclude<ToolLoopGate, 'go'>): void {
    if(gate === 'cap'){
        controller.error(capError())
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
 * What the gate and the folder client answer a call whose workspace folder cannot be found on this computer. The text names
 * no path.
 */
export function folderMissingToolContent(name: string): RPCToolCallContent[] {
    return [{
        type: 'text',
        text: `Tool ${name} was not run: this workspace's folder can't be found on this computer.`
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
