import { language } from 'src/lang'
import type { RPCToolCallContent } from './mcplib'
import type { RunSubject } from '../chatOrigin'
import { advertisedToolKey, approverOf, denyListedToolContent, folderMissingToolContent, hookDeniedContent, hookLockedContent, refusedToolContent, reportToolStep, rootOf, unattendedOf, type LoopAsk, type ToolLoopGrantEntry, type ToolLoopState, type ToolRefusalReason, type ToolStepOutcome, type ToolStepVia, type UnattendedRun } from '../request/toolLoop'
import { escapeBidiControls } from './bidiEscape'
import { classifyTool } from './toolPermission'
import { baseCapability, capabilityFlags, classifyCapability, isSideEffectFree, SCRIPT_URL, type CapabilityClass } from './toolCapability'
import { denyPathMatches, getWorkspacePolicyView, type WorkspacePolicyView } from '../utility/workspace/workspacePolicy'
import { hookRefuses, hookToolAuditKey, hookWorkspaceIdOf, type HookToolRefusal } from '../utility/workspace/hookEngine'
import { askToolApproval, TOOL_SUMMARY_LIMIT, type ToolApprovalRequest } from './toolApproval'
import { addFolderTierGrant, addToolGrant, lookupFolderTierGrant, lookupToolGrant, toolGrantsOffered, type FolderTierSlot } from './toolGrants'
import { ceilingAllows, folderGrantScope, folderRunnable, folderTierAllowanceKey, folderTierEligible, folderTierRightOf, FOLDER_DELETE_KEY, FOLDER_TIER_KEY, grantAlwaysState, readFolderChangeLimit, reserveFolderCover } from './folder/folderTier'
import { autoCreateRemaining, autoReasonState, noteAutoCreateLimit, takeAutoCreate } from './folder/folderAutoCreate'
import type { FolderGrantView } from './folder/folderGrants'
import { endFolderDeleteCover, folderDeleteAllowanceKey, folderDeleteEligible, folderDeleteSwitchGeneration, readFolderDeleteSwitch } from './folder/folderDeleteSwitch'
import { isWorkspaceServerUrl, parseWorkspaceServerUrl } from './workspaceServerUrl'
import { runWorkspaceOf, serverChangedInRun } from './runServerClients'
import { libraryScopeOf } from '../utility/library/looseRun'
import { denyPathArgs, WORKSPACE_DENY_PATH_ARGS } from './toolPathArgs'
import { folderFloorRefuses, folderTargetCheck, folderTargetHolds, previewFolderWrite } from './folder/folderGate'
import { FOLDER_GRANT_ARG, FOLDER_PATH_CLOSED_TEXT, FOLDER_PREVIEW_CHANGED_TEXT, FOLDER_SYNC_FOLDER_TEXT, FOLDER_WRITE_NAMES, folderArgsChangedText, folderArgsJson, folderChangedContent, folderCodeTag, folderGrantAuditOf, folderPlainContent, folderTargetOf, folderToolRightsAllow, folderWriteCodeContent, recordFolderApproval, type FolderBinding, type FolderPreviewStop, type FolderTarget } from './folder/folderApproval'
import { appendAudit, appendAuditAwaited, appendAuditOnce, type AuditDecision, type AuditSource, type AuditWhy, type FolderGrantAudit } from './toolAudit'
import type { FolderCode, FolderResult } from './folder/folderBackend'
import { exceptionCap, exceptionReasonOf, gateUnattendedCall, isPausableReason, policyAnswer, raiseException, tierMissReason } from './unattended'
import { addServerChatGrant, addServerConversationGrant, chatKeyOf, hasServerChatGrant, hasServerConversationGrant, isActiveConversation, isVisibleChat } from './serverChatGrants.svelte'
import type { ToolApprovalActionPart, ToolApprovalRunClass } from 'src/ts/alert'
import type { UnattendedReason } from '../request/toolLoop'
import { recordApproval } from './risuaccess/approvalBinding'
import { allowanceKey, grantAllowance, hasAllowance, type AllowanceKey } from './toolAllowance.svelte'
import { snapshotArgs } from './approvalSlot'
import { autoApproves, runAutoApprove } from './autoApprove.svelte'
import { raceAbort } from '../abortRace'
import { parseNodeWorkspaceScope } from '../utility/nodeWorkspace/nodeWorkspaceAddress'

/**
 * The epoch of the turn-on of an assistant folder's switch, read fresh now; null when it is off, the read failed, or the module
 * could not be loaded. It is loaded on demand, so the gate's static graph stays free of the Node workspace client. Never rejects.
 */
async function readNodeEpoch(assistantId: string | null): Promise<string | null> {
    if(assistantId === null) {
        return null
    }
    try {
        const { readNodeWorkspaceEpoch } = await import('../utility/nodeWorkspace/nodeWorkspace')
        return await readNodeWorkspaceEpoch(assistantId)
    } catch (error) {
        console.error(error)
        return null
    }
}

/** What an authorization needs to know about the call. */
export type ToolCallInfo = {
    subject?: RunSubject
    mcpURL?: string
    toolLoop?: ToolLoopState
    /** Called once, just before a call that needed an approval is let through, with how it was covered; the caller shows it on the `ran` step. */
    onVia?: (via: ToolStepVia) => void
    /**
     * Called once, just before `onVia`, only for a call the user's auto-approve choice let through, with the arguments snapshot that approval is
     * bound to. It is not wrapped: a throw ends the call before dispatch and reports no step. The caller compares the snapshot with
     * the arguments right before the handler runs.
     */
    onSlotApproval?: (approval: SlotApproval) => void
}

/** The arguments snapshot and class a call was approved automatically for. */
export type SlotApproval = { readonly snapshot: string, readonly cap: CapabilityClass }

function refused(text: string): RPCToolCallContent[] {
    return [{ type: 'text', text }]
}

/**
 * A plain-text rendering of a call for the prompt, cut to `TOOL_SUMMARY_LIMIT` characters (code points, so a
 * surrogate pair is never split). It only reads the arguments and never throws, so describing a call cannot change
 * anything. `action` leads the text when given.
 */
export function describeToolCall(name: string, args: unknown, action?: string): string {
    let rendered: string
    try {
        rendered = JSON.stringify(args) ?? ''
    } catch {
        rendered = String(args)
    }
    const text = escapeBidiControls(`${action ? `${action}: ` : ''}${name}(${rendered})`)
    return clipCodePoints(text, TOOL_SUMMARY_LIMIT)
}

export { escapeBidiControls }

/** `text` cut to `max` code points with a trailing mark; shorter text is returned as it is. */
function clipCodePoints(text: string, max: number): string {
    if(text.length <= max) {
        return text
    }
    const points = Array.from(text)
    return points.length > max ? `${points.slice(0, max).join('')}...` : text
}

function argText(args: unknown, key: string): string {
    const value = args && typeof args === 'object' ? (args as Record<string, unknown>)[key] : undefined
    return typeof value === 'string' ? value : ''
}

/** The action line of a mutating `internal:workspace` call; the `internal:risuai` writes carry their own structured approval. */
function actionOf(name: string, args: unknown, url: string): string | undefined {
    return url === 'internal:workspace' ? describeWorkspaceAction(name, args) : undefined
}

/** The language template of each mutating `internal:workspace` tool, with `{path}` the file it names (`from` and `to` for a move). */
function workspaceActionTemplate(name: string, overwrite: boolean): string | undefined {
    switch(name) {
        case 'write_file': return language.toolApprovalActionWriteFile
        case 'edit_file': return language.toolApprovalActionEditFile
        case 'delete_file': return language.toolApprovalActionDeleteFile
        // A move that replaces its destination leads with the file that will be deleted, before the source path.
        case 'move_file': return overwrite ? language.toolApprovalActionMoveOverwrite : language.toolApprovalActionMoveFile
        default: return undefined
    }
}

/** The longest path an action line shows whole; a longer one keeps its start and end so the file name stays visible. */
const ACTION_PATH_MAX_CHARS = 200

function clipPath(path: string): string {
    if(path.length <= ACTION_PATH_MAX_CHARS) {
        return path
    }
    const points = Array.from(path)
    if(points.length <= ACTION_PATH_MAX_CHARS) {
        return path
    }
    const keep = Math.floor((ACTION_PATH_MAX_CHARS - 3) / 2)
    return `${points.slice(0, keep).join('')}...${points.slice(points.length - keep).join('')}`
}

/**
 * The action line of a mutating `internal:workspace` call naming the file it targets, taken from the arguments
 * alone so it leads the prompt even when a long text argument pushes the path past the summary limit. Undefined
 * for any other tool.
 */
export function describeWorkspaceAction(name: string, args: unknown): string | undefined {
    return workspaceActionParts(name, args)?.map(part => part.text).join('')
}

/** Whether a `move_file` call replaces its destination: it deletes a file, so a grant never covers it (MC-3614). */
function isOverwriteMove(name: string, args: unknown): boolean {
    return name === 'move_file' && !!args && typeof args === 'object' && (args as Record<string, unknown>).overwrite === true
}

/** The action line of `describeWorkspaceAction` in pieces, each path its own piece so the dialog can isolate it. */
export function workspaceActionParts(name: string, args: unknown): ToolApprovalActionPart[] | undefined {
    const template = workspaceActionTemplate(name, isOverwriteMove(name, args))
    if(!template) {
        return undefined
    }
    const parts: ToolApprovalActionPart[] = []
    let last = 0
    for(const match of template.matchAll(/\{(path|from|to)\}/g)) {
        if(match.index > last) {
            parts.push({ text: template.slice(last, match.index) })
        }
        parts.push({ text: clipPath(argText(args, match[1])), path: true })
        last = match.index + match[0].length
    }
    if(last < template.length) {
        parts.push({ text: template.slice(last) })
    }
    return parts
}

/**
 * The server URLs whose path arguments the deny-path rules read. A call to any other server is never refused on a path.
 */
export const PATH_RULE_URLS: ReadonlySet<string> = new Set(['internal:workspace', 'internal:folder'])

/**
 * Whether the run workspace's deny rules refuse the call by tool: a policy that cannot be read, a deny-all list, or an
 * entry equal to the tool name, the call's class or the tool's base class. It judges the view it is given, so the rules
 * judged right after it see the same snapshot.
 */
function denyByNameRefuses(view: WorkspacePolicyView, name: string, cap: CapabilityClass, base: CapabilityClass): boolean {
    if(view.state !== 'ok' || view.denyAllTools) {
        return true
    }
    return view.denyTools.some(entry => entry === name || entry === cap || entry === base)
}

/**
 * Whether the run workspace's deny rules refuse the call by path: deny-all paths for any path tool (also one that names no
 * path, such as a listing or search of the whole workspace), or a path argument a deny path covers.
 */
function denyByPathRefuses(view: WorkspacePolicyView, url: string, name: string, args: unknown): boolean {
    if(!PATH_RULE_URLS.has(url)) {
        return false
    }
    if(view.denyAllPaths && Object.hasOwn(WORKSPACE_DENY_PATH_ARGS, name)) {
        return true
    }
    return denyPathArgs(name, args).some(path => denyPathMatches(view, path))
}

/**
 * Decides one model-driven tool call before any client is looked up or started. The call is classified first, then
 * refused, before any question and for read classes too, when it has no server, is outside the run's advertised set,
 * names a workspace or folder tool without a bound workspace or folder, is denied by the workspace's deny list, or is
 * refused by a workspace hook rule (a deny rule, or rules that cannot be read), judged right after the deny list.
 * A folder call is also refused when the workspace has no saved consent for the run's root, when the folder floor
 * covers its path (judged after the deny list by name and before the deny paths), or when the root check finds the
 * folder no longer consented or no longer present.
 * Classes that do not prompt go through; every other class needs the user's answer, and a run that was stopped
 * before or during the question runs nothing. In a bound workspace a saved "always" grant for the tool skips the
 * question when the class of the call is the tool's own class and allows "always" (never an instruction file or a
 * move that overwrites); an "always" answer saves a grant only there, and only when the dialog offered it.
 * The run owner's approver, when set on the root, answers in place of the dialog: it can only approve once or deny, and its
 * refusal is `refused`. An unattended run never opens the dialog: with an approver it asks only about a folder write whose
 * tier miss is pausable, a refusal takes that miss's reason, and an approval lets the call go only after its log entry is on
 * disk and the authority has been read again.
 * Returns the content to answer the model with when the call must not run, or null when it may.
 */
export async function authorizeToolCall(name: string, args: unknown, info: ToolCallInfo): Promise<RPCToolCallContent[] | null> {
    // The folder a folder call acts on is resolved once, synchronously, before the first await: the gate, the preview and the
    // audit all judge this one target. In a grant run every audited decision of a folder call is a grant entry, whether or not its alias resolved.
    const folderTarget = info.mcpURL === 'internal:folder' ? folderTargetOf(info.toolLoop, args) : null
    const grantAudit = info.mcpURL === 'internal:folder' ? folderGrantAuditOf(info.toolLoop, folderTarget) : undefined
    let decision: ToolDecision
    try {
        decision = await decideToolCall(name, args, info, folderTarget)
    } catch (error) {
        reportToolStep(info.toolLoop, name, args, 'error', undefined, undefined, info.mcpURL)
        throw error
    }
    // An unattended run takes the policy once for every refusal in its domain; the call's text and loop outcome are the policy's,
    // and the refusal is the run's exception, reported with its reason. Anything outside the domain is left exactly as decided.
    const unattended = unattendedOf(info.toolLoop)
    if(unattended !== undefined) {
        const exception = exceptionReasonOf(decision)
        if(exception !== null) {
            decision = { ...decision, ...policyAnswer(name, unattended.policy) }
            raiseException(unattended, name, exceptionCap(info.mcpURL, name, args), exception)
        }
    }
    recordDecision(decision.audit, name, args, info, grantAudit)
    // A call that may run is reported by `callMCPTool` after it ends, so it is the one step of that call.
    if(decision.content) {
        reportToolStep(info.toolLoop, name, args, decision.outcome, decision.reason, undefined, info.mcpURL)
    } else if(decision.via !== undefined) {
        if(decision.via === 'auto' && decision.approved !== undefined) {
            info.onSlotApproval?.(decision.approved)
        }
        try {
            info.onVia?.(decision.via)
        } catch {
            // A display hand-off must not change what the run does.
        }
    }
    return decision.content
}

/**
 * The answer for the model (null when the call may run) and how the call ended for the run's step list; `reason` says
 * why a `refused` call was refused.
 */
type ToolDecision = {
    content: RPCToolCallContent[] | null
    outcome: ToolStepOutcome
    reason?: ToolRefusalReason
    via?: ToolStepVia
    audit?: DecisionAudit
    approved?: SlotApproval
    /** The native code of a folder refusal; set only where a preview stopped on a coded refusal. Read by the unattended mapping. */
    code?: FolderCode
    /** Set only by the unattended gate, the tier-miss refusal and the dialog-site belt: one of the closed set of reasons. */
    unattendedReason?: UnattendedReason
}

/**
 * What the approval log records for a decision, named by the gate and appended by `authorizeToolCall` after the decision
 * is made: it never changes `content`, `outcome` or `via`. A decision whose entry was already written (an awaited one)
 * carries none.
 */
type DecisionAudit = {
    dec: AuditDecision
    src: AuditSource | null
    why: AuditWhy | null
    cap: string | null
    target?: { readonly kind: string, readonly id: string } | null
    /** Set together, only by a hook refusal: the hook key and the workspace whose rules refused. */
    hook?: string
    ws?: string
}

/** Appends the decision's entry. The entry is debounced and the builder reads only named fields; a failure here changes nothing about the call. */
function recordDecision(audit: DecisionAudit | undefined, name: string, args: unknown, info: ToolCallInfo, folderGrant?: FolderGrantAudit): void {
    if(audit === undefined) {
        return
    }
    try {
        appendAudit({
            dec: audit.dec,
            src: audit.src,
            why: audit.why,
            cap: audit.cap,
            tool: name,
            url: info.mcpURL ?? null,
            args,
            toolLoop: info.toolLoop,
            target: audit.target ?? null,
            ...(audit.hook === undefined ? {} : { hook: audit.hook, ws: audit.ws }),
            ...(folderGrant === undefined ? {} : { folderGrant }),
        })
    } catch (error) {
        console.error(error)
    }
}

/** A call that needs no approval goes through with no `via`; the shared constant is never mutated. */
const GO: ToolDecision = { content: null, outcome: 'ran' }

/** A call let through by an approval, carrying how it was covered. */
function goVia(via: ToolStepVia, audit?: DecisionAudit): ToolDecision {
    return audit === undefined ? { content: null, outcome: 'ran', via } : { content: null, outcome: 'ran', via, audit }
}

/** A call the user's auto-approve choice let through, carrying the snapshot and class the approval is bound to. */
function goAuto(snapshot: string, cap: CapabilityClass, audit?: DecisionAudit): ToolDecision {
    return { content: null, outcome: 'ran', via: 'auto', approved: Object.freeze({ snapshot, cap }), ...(audit === undefined ? {} : { audit }) }
}

function stoppedBefore(name: string, cap: string | null): ToolDecision {
    return { content: refused(`Stopped before ${name} ran.`), outcome: 'stopped', audit: { dec: 'stopped', src: null, why: null, cap } }
}

/** What a sub-task in its wind-down round is told for each tool call. Model-facing, never stored. */
export const SUB_TASK_WIND_DOWN_TEXT = 'The tool budget for this sub-task is spent. Answer now with what you have, without tools.'

function refusal(content: RPCToolCallContent[], reason: Exclude<ToolRefusalReason, 'server-changed' | 'limit'>, cap: string | null = null): ToolDecision {
    return { content, outcome: 'refused', reason, audit: { dec: 'refused', src: null, why: reason, cap } }
}

/**
 * The refusal of a folder write that is not run and gives the user no reason to read: its arguments moved while the gate
 * judged it, the file changed while the preview read it, or the path is closed for the reply. The step list shows `refused` with no reason, the log shows
 * `refused` with no cause, and the call never counts toward the run's error cap.
 */
function folderRefusal(content: RPCToolCallContent[], cap: string | null): ToolDecision {
    return { content, outcome: 'refused', audit: { dec: 'refused', src: null, why: null, cap } }
}

/**
 * The refusal an unattended run makes where an attended one would ask or let the call pass: it carries its reason from the closed
 * set, and `authorizeToolCall` turns it into the run's policy answer and its exception row. The text here is never the model's.
 */
function unattendedRefusal(name: string, cap: string | null, reason: UnattendedReason): ToolDecision {
    return { content: refused(`Tool ${name} was not run in this scheduled run.`), outcome: 'refused', unattendedReason: reason, audit: { dec: 'refused', src: null, why: null, cap } }
}

/**
 * The refusal of a call whose approval the run's own approver did not give: the policy denied it, the approver threw or
 * rejected, or it answered outside the contract. A run that stops first ends the call as stopped instead. Never attributed
 * to the user: no reason, and the log shows `refused` with no source.
 */
function policyRefusal(name: string, cap: string | null): ToolDecision {
    return { content: refused(`Tool ${name} was not run: it needs the user's approval, and this run cannot ask for it.`), outcome: 'refused', audit: { dec: 'refused', src: null, why: null, cap } }
}

/**
 * What a preview that gave no card makes of the call: a refusal for the codes the gate refuses with a reason, a no-reason
 * refusal for the arguments or the file having changed, and an `error` (no log entry, as for a planned risuai write that
 * cannot run) for a call that cannot work as asked.
 */
function folderStopDecision(stop: FolderPreviewStop, name: string, cap: string | null): ToolDecision {
    switch(stop.kind) {
        case 'args-changed':
            return folderRefusal(refused(folderArgsChangedText(name)), cap)
        case 'changed':
            return folderRefusal(refused(FOLDER_PREVIEW_CHANGED_TEXT), cap)
        case 'closed':
            return folderRefusal(refused(FOLDER_PATH_CLOSED_TEXT), cap)
        case 'error':
            return { content: refused(stop.text), outcome: 'error' }
        default: {
            const tag = folderCodeTag(stop.code)
            const content = folderWriteCodeContent(name, stop.code)
            if(tag.outcome === 'refused' && tag.reason !== undefined && tag.reason !== 'server-changed' && tag.reason !== 'limit') {
                return { ...refusal(content, tag.reason, cap), code: stop.code }
            }
            return tag.outcome === 'refused' ? { ...folderRefusal(content, cap), code: stop.code } : { content, outcome: 'error' }
        }
    }
}

/**
 * The refusal of a workspace server call whose server was edited, removed, disabled or re-enabled, or whose workspace was
 * deleted, during the reply. The step list gets its own reason; the approval log keeps `unadvertised`, the value an older
 * build's log can show.
 */
function serverChangedRefusal(name: string, cap: string | null): ToolDecision {
    return {
        content: refused(`Tool ${name} was not run: its server was changed or removed during this reply. Start a new reply to use it.`),
        outcome: 'refused',
        reason: 'server-changed',
        audit: { dec: 'refused', src: null, why: 'unadvertised', cap },
    }
}

/** Whether the run's workspace, or the user's list for a run without one, still offers the `wsmcp:` server of `url`, unchanged since the run began. Synchronous. */
function stillOffered(url: string, toolLoop: ToolLoopState | undefined, isOffered: (workspaceId: string, url: string) => boolean): boolean {
    const scope = libraryScopeOf(toolLoop)
    const ref = parseWorkspaceServerUrl(url)
    if(toolLoop === undefined || scope === undefined || ref === null) {
        return false
    }
    return runWorkspaceOf(toolLoop) === scope && isOffered(scope, url) && !serverChangedInRun(toolLoop, ref.id)
}

/** The class a "this reply" answer is worded for, when it is one of the workspace server classes. */
function serverRunClass(cap: CapabilityClass): ToolApprovalRunClass | undefined {
    return cap === 'network-mcp' || cap === 'stdio-call' ? cap : undefined
}

/** The one builder that sets `hook` and `ws` on an audit; it refuses, never allows. */
function hookRefusal(refused: HookToolRefusal, name: string, cap: CapabilityClass, ws: string): ToolDecision {
    return {
        content: refused.kind === 'denied' ? hookDeniedContent(name, refused.note) : hookLockedContent(name),
        outcome: 'refused',
        reason: 'hook',
        audit: { dec: 'refused', src: null, why: 'hook', cap, hook: hookToolAuditKey(refused), ws },
    }
}

/** The parsed arguments with the granted folder's alias first, so the clipped summary of a grant call always names the folder. Display only. */
function aliasFirst(parsed: unknown, alias: string): unknown {
    return parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed) ? { [FOLDER_GRANT_ARG]: alias, ...(parsed as Record<string, unknown>) } : parsed
}

/**
 * Asks the run owner's approver and narrows its answer to the two a policy may give. Only the user's own `once` or `deny` pass;
 * a throw, a rejection, a stop before it settles, and every other answer (an offered widening answer included) is 'refuse'.
 * The named fields are each read once, so an answer that is not a plain object cannot widen anything.
 */
async function askApprover(approve: NonNullable<ToolLoopState['approve']>, ask: LoopAsk, signal: AbortSignal | null): Promise<'once' | 'deny' | 'refuse'> {
    try {
        const outcome = await raceAbort(signal, () => approve(ask, { signal }), { label: 'tool approval hook' })
        if(!outcome.settled) {
            return 'refuse'
        }
        const answer: unknown = outcome.value
        if(answer === null || typeof answer !== 'object') {
            return 'refuse'
        }
        const { decision, by } = answer as { decision?: unknown, by?: unknown }
        if(by !== 'user') {
            return 'refuse'
        }
        return decision === 'once' || decision === 'deny' ? decision : 'refuse'
    } catch {
        return 'refuse'
    }
}

/** The tier miss of an unattended folder write that its run's approver is asked about, with the previewed binding. */
type UnattendedAsk = { readonly reason: UnattendedReason, readonly binding: FolderBinding }

/**
 * Lets the call an unattended run's approver said `once` to go, only with its `once` entry on disk; with `auto` (the arguments
 * snapshot) the user's auto-approve choice or the schedule's delete switch answered instead, and the entry says so. A stop during the write
 * takes the entry out of the queue. The arguments and the authority are judged again after the write; a call that does not go
 * then leaves a `revoked` entry, so the log never shows an approval alone for a call that did not go. Both entries name the
 * previewed value, which is what was approved.
 */
async function letApprovedUnattended(name: string, args: unknown, previewed: unknown, info: ToolCallInfo, run: UnattendedRun, url: string, cap: CapabilityClass, binding: FolderBinding, folderTarget: FolderTarget | null, auto: string | null = null): Promise<ToolDecision> {
    const signal = info.toolLoop?.signal ?? null
    const stopped = () => signal?.aborted === true
    const folderGrant = folderGrantAuditOf(info.toolLoop, folderTarget)
    const entry = { src: auto === null ? 'dialog' as const : 'settings' as const, cap, tool: name, url, args: previewed, toolLoop: info.toolLoop, target: null, ...(folderGrant === undefined ? {} : { folderGrant }) }
    if(!(await appendAuditAwaited({ dec: auto === null ? 'once' : 'auto', ...entry }, signal, { dropOnAbort: true }))) {
        return stopped() ? stoppedBefore(name, cap) : unattendedRefusal(name, cap, 'log-unwritable')
    }
    const gated = await gateUnattendedCall(run, url, cap)
    const changed = folderArgsJson(args) !== binding.argsJson
    if(gated === null && !changed && !stopped()) {
        recordFolderApproval(args, binding)
        return auto === null ? goVia('dialog') : goAuto(auto, cap)
    }
    // Without the run's signal: a stop is one of the reasons the entry is written.
    await appendAuditAwaited({ dec: 'revoked', ...entry })
    const decision = stopped() ? stoppedBefore(name, cap) : gated !== null ? unattendedRefusal(name, cap, gated) : folderRefusal(refused(folderArgsChangedText(name)), cap)
    return { ...decision, audit: undefined }
}

/** The grant wrappers, loaded on demand like the gate's other folder-grant checks. */
type FolderGrantRule = typeof import('./folder/folderGrants')

/** The allowance of automatic creates of the entry's own native row; null when the row is missing, of another subject, not `ok` or has none. */
function autoRowCount(view: FolderGrantView | undefined, entry: ToolLoopGrantEntry): number | null {
    if(view === undefined || view.subject.kind !== entry.sub.kind || view.subject.id !== entry.sub.id || view.state !== 'ok') {
        return null
    }
    return view.auto?.create ?? null
}

/**
 * The saved "always" of a grant's slot as the native list shows it now, and whether an "always" answer may be offered: a Session
 * grant lives in native memory, a Remembered one only while the grants file is held or absent. A list that fails, rejects or
 * cannot be read gives no saved approval and offers no "always". Never throws.
 */
async function grantAlwaysOf(rule: FolderGrantRule, entry: ToolLoopGrantEntry, slot: 'changes' | 'delete', binding: FolderBinding, epoch: string | null): Promise<{ row: 'active' | 'stale' | 'none', offerable: boolean, listed: boolean }> {
    try {
        const listed = await rule.listFolderGrants()
        if(listed.ok === false) {
            return { row: 'none', offerable: false, listed: false }
        }
        const view = listed.grants.find((candidate) => candidate.id === entry.grant)
        // The card path's own list read also lowers the entry's auto-create mirror to what the native row shows now.
        noteAutoCreateLimit(entry, autoRowCount(view, entry))
        const offerable = entry.duration === 'session' || listed.store === 'loaded' || listed.store === 'missing'
        return { row: grantAlwaysState(view, entry, slot, folderTierRightOf(binding.op), epoch), offerable, listed: true }
    } catch (error) {
        console.error(error)
        return { row: 'none', offerable: false, listed: false }
    }
}

/**
 * Why a new-file card asks although the grant allows new files without asking, for an entry that is still armed (not halted, a
 * limit above 0). A replace of an existing file, a runnable name or content, a missing Undo copy and a spent allowance, in that
 * order; nothing otherwise. Display only.
 */
function autoReasonOf(entry: ToolLoopGrantEntry, binding: FolderBinding): Pick<NonNullable<ToolApprovalRequest['view']>, 'autoReason' | 'autoLimit'> {
    const state = autoReasonState(entry)
    if(!state.armed) {
        return {}
    }
    if(binding.op === 'replace') {
        return { autoReason: 'exists' }
    }
    if(binding.op !== 'create') {
        return {}
    }
    if(folderRunnable(binding)) {
        return { autoReason: 'runnable' }
    }
    if(binding.undo !== 'keep') {
        return { autoReason: 'no-undo' }
    }
    return autoCreateRemaining(entry) === 0 ? { autoReason: 'spent', autoLimit: state.limit } : {}
}

/** Saves a grant's "always" of one slot through its handle; a throw reads as an unreadable reply. Never throws. */
async function setGrantAlways(rule: FolderGrantRule, entry: ToolLoopGrantEntry, slot: 'changes' | 'delete', epoch: string | undefined): Promise<FolderResult<{ kept: boolean }>> {
    try {
        return await rule.setFolderGrantAlways(entry.sub, entry.handle, slot, epoch)
    } catch (error) {
        console.error(error)
        return { ok: false, code: 'io' }
    }
}

/** The model is told a picked server is gone for the run; its own report row covers it, so this is no exception of the run. */
function serviceUnavailable(name: string, cap: string | null): ToolDecision {
    return { content: refused(`Tool ${name} was not run: its server is not available for the rest of this run.`), outcome: 'refused', audit: { dec: 'refused', src: null, why: null, cap } }
}

/**
 * A call of a picked server in a run nobody watches. No workspace policy, saved approval or dialog takes part. The server is
 * ready and the run not stopped, the `covered` entry is written (or nothing is sent), then the authority and the server are
 * judged once more. A call let through and then not sent leaves a `revoked` entry in place of any other. Nothing may await
 * between the last check and the dispatch.
 */
async function decideServiceCall(name: string, args: unknown, info: ToolCallInfo, run: UnattendedRun, url: string, cap: CapabilityClass): Promise<ToolDecision> {
    const toolLoop = info.toolLoop
    if(toolLoop?.advertised === undefined) {
        return refusal(refusedToolContent(name), 'unadvertised', cap)
    }
    if(toolLoop.workspace !== undefined) {
        return unattendedRefusal(name, cap, 'class')
    }
    const signal = toolLoop.signal
    const stopped = () => signal?.aborted === true
    const services = run.services
    if(stopped()) {
        return stoppedBefore(name, cap)
    }
    if(services === undefined || !services.ready(url)) {
        return serviceUnavailable(name, cap)
    }
    const entry = { src: 'settings' as const, cap, tool: name, url, args, toolLoop, target: null }
    if(!(await appendAuditAwaited({ dec: 'covered', ...entry }, signal))) {
        return stopped() ? stoppedBefore(name, cap) : unattendedRefusal(name, cap, 'log-unwritable')
    }
    const gated = await gateUnattendedCall(run, url, cap)
    const ready = gated === null && services.ready(url)
    if(ready && !stopped()) {
        return GO
    }
    // Without the run's signal: a stop is one of the reasons the entry is written.
    await appendAuditAwaited({ dec: 'revoked', ...entry })
    const decision = stopped() ? stoppedBefore(name, cap) : gated !== null ? unattendedRefusal(name, cap, gated) : serviceUnavailable(name, cap)
    return { ...decision, audit: undefined }
}

async function decideToolCall(name: string, args: unknown, info: ToolCallInfo, folderTarget: FolderTarget | null): Promise<ToolDecision> {
    const url = info.mcpURL
    if(!url) {
        return refusal(refused(`Tool ${name} was called without a server and was not run.`), 'no-server')
    }
    // Classified before anything that can refuse or look up; the class decides every later step.
    const cap = classifyCapability(url, name, args)
    const base = baseCapability(url, name)
    // The arguments the class and the refusals below are judged on, snapshotted synchronously before the first await, so an automatic approval can be bound to them.
    const classifiedSnapshot = capabilityFlags(cap).prompt ? snapshotArgs(args) : null
    // A folder write is judged, previewed, carded and bound on this one value: the arguments as classified. It is taken here, before any await.
    const isFolderWrite = url === 'internal:folder' && FOLDER_WRITE_NAMES.has(name)
    const folderSnapshot = isFolderWrite && capabilityFlags(cap).prompt ? folderArgsJson(args) : null
    // An unattended run's authority is read fresh for this call, and a class it never runs (and a failed read) is refused before
    // anything is previewed, looked up, asked or dispatched. The snapshots above are compared again after this await (Check A).
    const unattendedRun = unattendedOf(info.toolLoop)
    if(unattendedRun !== undefined) {
        const gated = await gateUnattendedCall(unattendedRun, url, cap)
        if(gated !== null) {
            return unattendedRefusal(name, cap, gated)
        }
    }
    const advertised = info.toolLoop?.advertised
    if(advertised && !advertised.has(advertisedToolKey(name, url))) {
        return refusal(refusedToolContent(name), 'unadvertised', cap)
    }
    // A read-only loop runs only side-effect-free tools, whatever its advertised set holds.
    if(info.toolLoop?.readOnly === true && !isSideEffectFree(url, name)) {
        return refusal(refusedToolContent(name), 'unadvertised', cap)
    }
    // A sub-task runs only those and the folder tools, which every check below judges as it judges the turn's own call.
    if(info.toolLoop?.helper === true && !isSideEffectFree(url, name) && url !== 'internal:folder') {
        return refusal(refusedToolContent(name), 'unadvertised', cap)
    }
    // A sub-task whose last round is charged answers without tools: each call is refused, never run and never an error.
    if(info.toolLoop?.windDown === true) {
        return { content: refused(SUB_TASK_WIND_DOWN_TEXT), outcome: 'refused', reason: 'limit' }
    }
    if(unattendedRun !== undefined && isWorkspaceServerUrl(url)) {
        return await decideServiceCall(name, args, info, unattendedRun, url, cap)
    }
    // Without a workspace the run's own list of library skills and servers is the scope: it admits `read_skill` and a listed
    // server's tool, never a workspace file tool or a script.
    const libraryScope = libraryScopeOf(info.toolLoop)
    if(url === 'internal:workspace' && !info.toolLoop?.workspace && !(name === 'read_skill' && libraryScope !== undefined)) {
        return refusal(refusedToolContent(name), 'no-workspace', cap)
    }
    if(url === 'internal:folder' && folderTarget === null) {
        return refusal(refusedToolContent(name), 'no-folder', cap)
    }
    // A workspace server's tool exists only in a run that listed it: with no advertised set or no bound workspace it is refused cheaply.
    const wsmcp = isWorkspaceServerUrl(url)
    if(wsmcp && advertised === undefined) {
        return refusal(refusedToolContent(name), 'unadvertised', cap)
    }
    if(wsmcp && libraryScope === undefined) {
        return refusal(refusedToolContent(name), 'no-workspace', cap)
    }
    // A script tool exists only in a run that listed it for its workspace, so it is refused before the policy view is read.
    if(url === SCRIPT_URL && advertised === undefined) {
        return refusal(refusedToolContent(name), 'unadvertised', cap)
    }
    if(url === SCRIPT_URL && !info.toolLoop?.workspace) {
        return refusal(refusedToolContent(name), 'no-workspace', cap)
    }
    // A folder call needs the workspace's saved consent for the very root this run holds, or, for a grant, its subject to still
    // hold (no restore or import clear, an assistant that accepts work); nothing below runs without it.
    if(url === 'internal:folder' && folderTarget !== null && !(await folderTargetHolds(folderTarget))) {
        return refusal(refusedToolContent(name), 'no-folder', cap)
    }
    // A grant whose rights do not allow the tool is refused before any native call, as the native side would refuse it.
    if(url === 'internal:folder' && folderTarget?.kind === 'grant' && !folderToolRightsAllow(name, folderTarget.entry.rights)) {
        return refusal(folderWriteCodeContent(name, 'no-right'), 'floor', cap)
    }
    // The module that tells whether the server is still offered is loaded here, the last await before the view read below.
    const isOffered = wsmcp ? (await import('../utility/runServerTools')).isServerOffered : null
    // Check A: the consent await above is the only one before the view read. A folder write whose arguments moved meanwhile, or
    // that cannot be read as JSON, is not run: the deny rules, the floor and the hooks below all judge the snapshot's value.
    if(isFolderWrite && (folderSnapshot === null || folderArgsJson(args) !== folderSnapshot)) {
        return folderRefusal(refused(folderArgsChangedText(name)), cap)
    }
    // One view read judges the deny list and the hook rules on the same snapshot; nothing awaits between it and `classifyTool` below.
    const policyWorkspaceId = hookWorkspaceIdOf(url, info.toolLoop)
    const view = policyWorkspaceId !== undefined ? getWorkspacePolicyView(policyWorkspaceId) : undefined
    if(view && denyByNameRefuses(view, name, cap, base)) {
        // A workspace that no longer exists took its servers with it: that is a changed server, not a deny rule.
        if(wsmcp && view.state === 'missing') {
            return serverChangedRefusal(name, cap)
        }
        return refusal(denyListedToolContent(name), 'deny-list', cap)
    }
    // The floor never depends on a workspace view: no folder call reaches the folder without passing it.
    if(url === 'internal:folder' && folderFloorRefuses(name, args)) {
        return refusal(denyListedToolContent(name), 'floor', cap)
    }
    if(view && policyWorkspaceId !== undefined) {
        if(denyByPathRefuses(view, url, name, args)) {
            if(wsmcp && view.state === 'missing') {
                return serverChangedRefusal(name, cap)
            }
            return refusal(denyListedToolContent(name), 'deny-list', cap)
        }
        const hooked = hookRefuses(view, name, cap, base)
        if(hooked !== null) {
            return hookRefusal(hooked, name, cap, policyWorkspaceId)
        }
    }
    const kind = classifyTool(url, name)
    // Judged synchronously with the view read above, so no change can land between them; again after every later await.
    const serverStale = (): boolean => isOffered !== null && !stillOffered(url, info.toolLoop, isOffered)
    if(serverStale()) {
        return serverChangedRefusal(name, cap)
    }
    // The folder must still be consented and present for every folder class, before any answer or cover.
    if(url === 'internal:folder' && folderTarget !== null) {
        const root = await folderTargetCheck(folderTarget)
        if(root === 'no-folder') {
            return refusal(refusedToolContent(name), 'no-folder', cap)
        }
        if(root === 'grant-ended') {
            return refusal(folderChangedContent(name), 'folder-changed', cap)
        }
        if(root === 'folder-missing' || root === 'folder-unopened') {
            return refusal(folderMissingToolContent(name, root), 'folder-missing', cap)
        }
        if(root === 'sync-folder') {
            return refusal(folderPlainContent(FOLDER_SYNC_FOLDER_TEXT), 'floor', cap)
        }
    }
    if(!capabilityFlags(cap).prompt) {
        return GO
    }
    const signal = info.toolLoop?.signal ?? null
    const stopped = () => signal?.aborted === true
    if(stopped()) {
        return stoppedBefore(name, cap)
    }
    // A folder write is previewed before anything else: the file is read, the bytes the write will carry are worked out, and
    // the card and the binding are built from them. A call that cannot be carded is decided here and asks nothing. The floor and
    // the deny paths are judged again on the parsed snapshot, so the value that is carded and bound is the value that was judged.
    const folderPlan = folderSnapshot !== null && folderTarget !== null
        ? await previewFolderWrite(name, folderSnapshot, args, folderTarget, (parsed) => {
            if(folderFloorRefuses(name, parsed)) {
                return true
            }
            const folderView = policyWorkspaceId !== undefined ? getWorkspacePolicyView(policyWorkspaceId) : undefined
            return folderView !== undefined && denyByPathRefuses(folderView, url, name, parsed)
        }, info.toolLoop)
        : null
    if(folderPlan !== null && folderPlan.ok === false) {
        return folderStopDecision(folderPlan.stop, name, cap)
    }
    if(folderPlan && stopped()) {
        return stoppedBefore(name, cap)
    }
    // A change the unattended run may not make again is refused here, before any cover or question. Nothing awaits.
    if(folderPlan?.ok && unattendedRun?.already !== undefined) {
        let repeat: 'denied' | 'done' | null
        try {
            repeat = unattendedRun.already(name, { op: folderPlan.binding.op, rels: folderPlan.binding.rels, args })
        } catch (error) {
            console.error(error)
            repeat = 'done'
        }
        if(repeat !== null) {
            return folderRefusal(refused(`Tool ${name} was not run: this change ${repeat === 'denied' ? 'was not allowed' : 'was already done'} earlier in this task.`), cap)
        }
    }
    // A mutating risuai tool is planned against the live data first: a call that cannot run is refused here with
    // no dialog, and the plan supplies the structured approval and the binding the handler holds the write to.
    // The planner is loaded only for this server: it pulls in the character and module stores, which every other
    // caller of this gate must not have to load.
    const risuPlan = url === 'internal:risuai' ? (await import('./risuaccess/writePlan')).planRisuaccessWrite(name, args, info.subject) : null
    if(risuPlan && 'error' in risuPlan) {
        return { content: refused(risuPlan.error), outcome: 'error' }
    }
    // Bound for the built-in workspace client and for a well-formed workspace server URL (the URLs `mayHoldAlwaysGrant`
    // admits that name a workspace); module and plugin servers stay unbound.
    const workspaceId = url === 'internal:workspace' || parseWorkspaceServerUrl(url) !== null ? libraryScope : undefined
    // A grant covers one tool of this client in the bound workspace, and only a call of the tool's own class that allows
    // "always": an instruction file, an overwriting move and an unlisted tool are never covered (MC-3409, MC-3614).
    const grantable = workspaceId !== undefined && cap === base && capabilityFlags(cap).always
    const planTarget = risuPlan?.ok ? risuPlan.target : null
    // Set once an awaited audit write of this call failed: every later no-dialog cover is skipped and the dialog asks,
    // its entry saying why.
    let auditBroken = false
    // Cleared when a list read of this call failed: the card then shows no auto-create reason, as its mirror may be stale.
    let autoReadOk = true
    // A call covered without a dialog. A class that requires its audit record writes it first, awaited, and only then runs;
    // when it cannot be written (or the run was stopped meanwhile) the call is not covered. Other classes append after the decision.
    const covered = async (src: 'grant' | 'run' | 'server'): Promise<ToolDecision | null> => {
        if(auditBroken) {
            return null
        }
        // A workspace server call covered by a grant or an allowance is logged first, like a class that requires its record.
        if(capabilityFlags(cap).auditRequired || (wsmcp && (src === 'grant' || src === 'run'))) {
            const written = await appendAuditAwaited({ dec: 'covered', src, cap, tool: name, url, args, toolLoop: info.toolLoop, target: planTarget }, signal)
            // A stop that arrived while the entry was being written ends the call before it runs.
            if(stopped()) {
                return stoppedBefore(name, cap)
            }
            if(!written) {
                auditBroken = true
                return null
            }
            // The `covered` entry stays; the refusal that follows is a second entry (the log is append-only).
            if(serverStale()) {
                return serverChangedRefusal(name, cap)
            }
            // The entry is already written: this decision carries none.
            return goVia(src)
        }
        return stopped() ? stoppedBefore(name, cap) : goVia(src, { dec: 'covered', src, why: null, cap, target: planTarget })
    }
    // The folder tiers of the workspace's folder or of an assistant folder grant: a saved row or this reply's permission covers an
    // eligible change (#2411: an Undo copy kept, nothing runnable, not an instruction file) or, while the delete switch is on, an
    // eligible delete (an Undo copy kept; for a grant also nothing runnable), and both share the reply's count. The previewed binding
    // is the one the cover records, so what runs is exactly what was previewed; the arguments are compared with it synchronously
    // after every await and right before the cover is recorded or the card asked. A grant is scoped, keyed and audited as its own.
    const tierLoop = info.toolLoop
    const tierBase = folderPlan?.ok === true && tierLoop !== undefined && folderTarget !== null
        ? {
            binding: folderPlan.binding,
            ws: folderTarget.kind === 'root' ? folderTarget.folder.workspaceId : folderGrantScope(folderTarget.entry.grant),
            loop: tierLoop,
            grant: folderTarget.kind === 'grant' ? folderTarget.entry : null,
            audit: folderGrantAuditOf(info.toolLoop, folderTarget),
        }
        : null
    let tier: { slot: FolderTierSlot, binding: FolderBinding, ws: string, loop: ToolLoopState, key: AllowanceKey, grant: ToolLoopGrantEntry | null, audit: FolderGrantAudit | undefined } | null = null
    if(tierBase !== null && folderTarget !== null) {
        if(folderTierEligible(folderTarget, cap, base, tierBase.binding, tierBase.loop)) {
            tier = { ...tierBase, slot: FOLDER_TIER_KEY, key: folderTierAllowanceKey(tierBase.ws) }
        } else if(folderDeleteEligible(folderTarget, cap, base, tierBase.binding, tierBase.loop)) {
            tier = { ...tierBase, slot: FOLDER_DELETE_KEY, key: folderDeleteAllowanceKey(tierBase.ws) }
        }
    }
    // The subject of a grant tier, taken before the tier's first await and kept even when the tier ends later (the switch read off,
    // the grants module failed): every await of the tier block is followed by a check of it before any cover or card.
    const tierSubject = tier?.grant?.sub ?? null
    // The delete switch's count when this call began, taken before the first await and again right after its first read of the
    // switch: an off, a restore or a seal after it ends the delete tier's cover and offers for this call. The file-changes tier
    // has no switch. The epoch that first read returns is the one this call is covered and its "always" is stamped under.
    let switchGen = folderDeleteSwitchGeneration()
    let tierEpoch: string | null = null
    const deleteTier = tier !== null && tier.slot === FOLDER_DELETE_KEY
    // A scope the server owns (an assistant's folder): its file-changes row is honoured only under the epoch the server reports now.
    const nodeScope = tier !== null && tier.grant === null && parseNodeWorkspaceScope(tier.ws) !== null
    let nodeEpoch: string | null = null
    const switchHolds = () => !deleteTier || (folderDeleteSwitchGeneration() === switchGen && toolGrantsOffered())
    let tierOffers = tier !== null
    let tierSpent = false
    let tierLimit = 0
    // The grant wrappers of a grant tier; null when they could not be loaded, which ends the tier and refuses the call below.
    let grantRule: FolderGrantRule | null = null
    if(tier !== null && tierSubject !== null) {
        try {
            grantRule = await import('./folder/folderGrants')
        } catch (error) {
            console.error(error)
            tier = null
            tierOffers = false
        }
    }
    // Whether the grant's subject still holds (no restore or import clear, an assistant that accepts work): synchronous and never
    // throws; constantly true for a workspace folder, false when the grant wrappers are missing or their rule throws.
    const subjectHolds = (): boolean => {
        if(tierSubject === null) {
            return true
        }
        if(grantRule === null) {
            return false
        }
        try {
            return grantRule.folderGrantSubjectHolds(tierSubject) === true
        } catch {
            return false
        }
    }
    // A new file of an assistant folder grant whose run handle is armed skips its card while the entry's mirror of the native count
    // has room (MC-14945: before the file-changes tier, and never spending its shared count). The native list is read for the row's
    // current count, the slot is taken and the entry written and awaited, and a synchronous subject check is the last statement
    // before the binding that makes the client send `auto: true`. A path that does not reach the return falls through to the tier.
    if(tier !== null && tier.grant !== null && tier.slot === FOLDER_TIER_KEY && tier.binding.op === 'create' && grantRule !== null && autoCreateRemaining(tier.grant) > 0) {
        const autoTier = tier
        const autoEntry = tier.grant
        let autoRow: FolderGrantView | undefined
        try {
            const listed = await grantRule.listFolderGrants()
            autoRow = listed.ok === true ? listed.grants.find((candidate) => candidate.id === autoEntry.grant && candidate.subject.kind === autoEntry.sub.kind && candidate.subject.id === autoEntry.sub.id && candidate.state === 'ok') : undefined
            if(listed.ok === false) {
                autoReadOk = false
            }
        } catch (error) {
            console.error(error)
            autoReadOk = false
        }
        if(stopped()) {
            return stoppedBefore(name, cap)
        }
        if(autoRow !== undefined) {
            noteAutoCreateLimit(autoEntry, autoRow.auto?.create ?? null)
            // Synchronous from here to the awaited entry: no call can take the slot between the checks and the count.
            if(folderArgsJson(args) !== autoTier.binding.argsJson) {
                return folderRefusal(refused(folderArgsChangedText(name)), cap)
            }
            if(!subjectHolds()) {
                return folderStopDecision({ kind: 'code', code: 'grant-expired' }, name, cap)
            }
            if(ceilingAllows(autoTier.loop, { cap, url, ws: autoTier.ws, change: autoTier.binding }) && takeAutoCreate(autoEntry)) {
                const written = await appendAuditAwaited({ dec: 'auto-create', src: null, cap, tool: name, url, args, toolLoop: info.toolLoop, target: null, ...(autoTier.audit === undefined ? {} : { folderGrant: autoTier.audit }) }, signal)
                if(stopped()) {
                    return stoppedBefore(name, cap)
                }
                if(!written) {
                    auditBroken = true
                } else {
                    // Nothing awaits from these checks to the return: a subject that stopped holding during the entry's write gets no binding.
                    if(folderArgsJson(args) !== autoTier.binding.argsJson) {
                        return folderRefusal(refused(folderArgsChangedText(name)), cap)
                    }
                    if(!subjectHolds()) {
                        return folderStopDecision({ kind: 'code', code: 'grant-expired' }, name, cap)
                    }
                    recordFolderApproval(args, { ...autoTier.binding, auto: true })
                    return goVia('auto-create')
                }
            }
        }
    }
    let alwaysOfferable = true
    if(tier !== null) {
        // The limit is read before the row, so a revoke that lands between the two reads is seen by the second.
        tierLimit = await readFolderChangeLimit()
        if(deleteTier) {
            tierEpoch = toolGrantsOffered() ? await readFolderDeleteSwitch() : null
            switchGen = folderDeleteSwitchGeneration()
            if(tierEpoch === null) {
                // Off now, possibly turned off by another window: the permissions held for a reply end and the card is the base card.
                endFolderDeleteCover()
                tier = null
                tierOffers = false
            }
        } else if(nodeScope) {
            // Read once per call, fresh, after the limit and never in eligibility; a failed read (or a failed load) is no epoch.
            nodeEpoch = await readNodeEpoch(parseNodeWorkspaceScope(tier.ws))
        }
    }
    if(tier !== null) {
        let row: 'active' | 'stale' | 'none' = 'none'
        if(tier.grant === null) {
            // An assistant folder's row is looked up only under a live epoch: with none there is no lookup and nothing is honoured.
            const nodeFile = nodeScope && !deleteTier
            row = nodeFile && nodeEpoch === null
                ? 'none'
                : await lookupFolderTierGrant(tier.ws, tier.binding.rootKey, tier.slot, (nodeFile ? nodeEpoch : tierEpoch) ?? undefined)
        } else if(grantRule !== null) {
            // A grant's saved "always" is the native row of the grant, read from the list (never from the workspace grants file).
            const saved = await grantAlwaysOf(grantRule, tier.grant, tier.slot === FOLDER_TIER_KEY ? 'changes' : 'delete', tier.binding, tierEpoch)
            row = saved.row
            alwaysOfferable = saved.offerable
            if(!saved.listed) {
                autoReadOk = false
            }
        }
        if(row === 'stale' && subjectHolds()) {
            // A stored row that is not honoured for this folder is reported once per launch, per workspace or per grant.
            try {
                appendAuditOnce(`${tier.ws}\n${url}\n${tier.slot}\nstale`, { dec: 'expired', src: 'grant', cap, tool: name, url, args, toolLoop: info.toolLoop, ...(tier.audit === undefined ? {} : { folderGrant: tier.audit }) })
            } catch (error) {
                console.error(error)
            }
        }
        const src = row === 'active' ? 'grant' : hasAllowance(tier.loop, tier.key) ? 'run' : null
        if(src !== null && !auditBroken) {
            // Synchronous from the comparison to the reservation: no call can take the slot between the check and the count.
            if(folderArgsJson(args) !== tier.binding.argsJson) {
                return folderRefusal(refused(folderArgsChangedText(name)), cap)
            }
            if(!switchHolds() || !subjectHolds() || !ceilingAllows(tier.loop, { cap, url, ws: tier.ws, change: tier.binding })) {
                tierOffers = false
            } else if(!reserveFolderCover(tier.loop, tierLimit)) {
                tierSpent = true
            } else {
                // The cover is logged first, awaited, like every class that requires its record; a reserved slot is never given back.
                const written = await appendAuditAwaited({ dec: 'covered', src, cap, tool: name, url, args, toolLoop: info.toolLoop, target: null, ...(tier.audit === undefined ? {} : { folderGrant: tier.audit }) }, signal)
                if(stopped()) {
                    return stoppedBefore(name, cap)
                }
                if(!written) {
                    auditBroken = true
                } else {
                    // A delete reads the switch once more after its entry is written and must find the very epoch it was covered under,
                    // so an off, or an off and on, made in another window meanwhile is honoured; nothing awaits between that read's
                    // end, the checks below and the recording.
                    const stillOn = !deleteTier || (toolGrantsOffered() && await readFolderDeleteSwitch() === tierEpoch)
                    if(stopped()) {
                        return stoppedBefore(name, cap)
                    }
                    if(folderArgsJson(args) !== tier.binding.argsJson) {
                        return folderRefusal(refused(folderArgsChangedText(name)), cap)
                    }
                    if(!stillOn) {
                        endFolderDeleteCover()
                    }
                    if(stillOn && switchHolds() && subjectHolds()) {
                        recordFolderApproval(args, tier.binding)
                        return goVia(src)
                    }
                    tierOffers = false
                }
            }
        }
    }
    if(grantable) {
        const state = await lookupToolGrant(workspaceId, url, name, cap)
        if(state === 'active') {
            const result = await covered('grant')
            if(result !== null) {
                return result
            }
        } else if(state === 'stale') {
            // A stored row that is no longer honoured is reported once per launch; an escalated call never gets here.
            try {
                appendAuditOnce(`${workspaceId}\n${url}\n${name}\nstale`, { dec: 'expired', src: 'grant', cap, tool: name, url, args, toolLoop: info.toolLoop })
            } catch (error) {
                console.error(error)
            }
        }
    }
    // "Allow for this reply" covers the elevating classes of the run's own workspace, for this run's state only; it is
    // offered and honoured only when the call is of the tool's own class, so an instruction file or an overwriting move is never covered.
    const toolLoop = info.toolLoop
    const allowKey = workspaceId !== undefined && cap === base && toolLoop !== undefined && (url === 'internal:workspace' || wsmcp) && capabilityFlags(cap).elevate
        ? allowanceKey(workspaceId, cap, url)
        : null
    if(allowKey !== null && toolLoop !== undefined && hasAllowance(toolLoop, allowKey)) {
        const result = await covered('run')
        if(result !== null) {
            return result
        }
    }
    // A server grant covers a third-party server for the conversation of a Utility or Hybrid run (MC-7197) or, without
    // one, for the chat on screen only (MC-3413); internal tools and workspace servers (which have their own grant) never get one.
    const conversation = info.toolLoop?.conversation
    const serverKey = kind === 'third-party' && !url.startsWith('internal:') && !wsmcp ? (conversation ? conversation.key : chatKeyOf(info.subject)) : null
    if(serverKey !== null && (conversation ? hasServerConversationGrant(serverKey, url) : hasServerChatGrant(serverKey, url))) {
        const result = await covered('server')
        if(result !== null) {
            return result
        }
    }
    // The user's auto-approve choice (MC-17070) answers in place of the question, after every refusal and cover above, read fresh for
    // each call. It creates no permission and has no count (MC-17072). In an unattended run it answers for a folder write only, within
    // the run's own ceiling. In an attended run nothing awaits between the checks below and the recording.
    // A delete that got this far in an unattended run passed the gate, so the schedule's own delete switch is on and is its
    // permission (MC-17491), whatever the auto-approve choice says.
    const switchedDelete = unattendedRun !== undefined && isFolderWrite && cap === 'folder-delete'
    if(classifiedSnapshot !== null && (unattendedRun === undefined || isFolderWrite) && (switchedDelete || autoApproves(await runAutoApprove(info.toolLoop, info.subject), cap))) {
        if(stopped()) {
            return stoppedBefore(name, cap)
        }
        if(folderPlan?.ok && folderArgsJson(args) !== folderPlan.binding.argsJson) {
            return folderRefusal(refused(folderArgsChangedText(name)), cap)
        }
        if(folderPlan?.ok && !subjectHolds()) {
            return folderStopDecision({ kind: 'code', code: 'grant-expired' }, name, cap)
        }
        if(serverStale()) {
            return serverChangedRefusal(name, cap)
        }
        // Arguments that are not the ones the refusals above were judged on are never approved automatically.
        if(classifyCapability(url, name, args) === cap && snapshotArgs(args) === classifiedSnapshot) {
            if(unattendedRun === undefined) {
                if(risuPlan?.ok) {
                    recordApproval(args, risuPlan.binding)
                }
                if(folderPlan?.ok) {
                    recordFolderApproval(args, folderPlan.binding)
                }
                return goAuto(classifiedSnapshot, cap, { dec: 'auto', src: 'settings', why: null, cap, target: planTarget })
            }
            if(folderPlan?.ok && tierBase !== null && ceilingAllows(info.toolLoop, { cap, url, ws: tierBase.ws, change: folderPlan.binding })) {
                return await letApprovedUnattended(name, args, folderPlan.parsed, info, unattendedRun, url, cap, folderPlan.binding, folderTarget, classifiedSnapshot)
            }
        }
    }
    // An unattended run never reaches the dialog: a folder write no saved row covered is refused with the tier's own
    // miss, unless the root has an approver and the miss may be put to it. A delete never is: a waiting question can't hold one.
    let unattendedAsk: UnattendedAsk | null = null
    if(unattendedRun !== undefined && isFolderWrite) {
        const kept = folderPlan?.ok === true && folderPlan.binding.undo === 'keep'
        const runnable = folderPlan?.ok === true && folderRunnable(folderPlan.binding)
        const reason = tierMissReason({ undoKept: kept, runnable, spent: tierSpent, auditBroken })
        if(switchedDelete || approverOf(info.toolLoop) === undefined || folderPlan?.ok !== true || !isPausableReason(reason)) {
            return unattendedRefusal(name, cap, reason)
        }
        unattendedAsk = { reason, binding: folderPlan.binding }
    }
    const offerServer = serverKey !== null && (conversation ? isActiveConversation(serverKey) : isVisibleChat(serverKey))
    const offerRun = allowKey !== null
    const request: ToolApprovalRequest = {
        tool: name,
        url,
        // Every class that prompts is `mutating` or `third-party` for the dialog; read and free classes never reach it.
        kind: kind === 'third-party' ? 'third-party' : 'mutating',
        // describeToolCall is skipped for a planned risuai write: it would stringify arguments of up to millions of characters.
        // A previewed folder write is described from the parsed snapshot, never from the live arguments.
        summary: risuPlan?.ok ? risuPlan.summary : folderPlan?.ok ? describeToolCall(name, folderTarget?.kind === 'grant' ? aliasFirst(folderPlan.parsed, folderTarget.entry.alias) : folderPlan.parsed, actionOf(name, folderPlan.parsed, url)) : describeToolCall(name, args, actionOf(name, args, url)),
    }
    if(risuPlan?.ok) {
        request.view = {
            action: risuPlan.action,
            instructionTarget: false,
            replacement: null,
            offerAlways: false,
            offerServer: false,
        }
    }
    if(offerServer) {
        request.view = {
            action: [],
            instructionTarget: false,
            replacement: null,
            offerAlways: false,
            offerServer: true,
        }
    }
    if(folderPlan?.ok) {
        // The card shows one exact change. A widening answer is offered only for an eligible change while the reply's count has
        // room, and the ceiling is asked again here; an ineligible or spent card offers none, so "always" never seems to cover it.
        const offers = tier !== null && tierOffers && !tierSpent && switchHolds() && ceilingAllows(tier.loop, { cap, url, ws: tier.ws, change: tier.binding })
        // A Remembered grant's "always" is offered only while the grants file can hold it; an assistant folder's file-changes
        // "always" only with a live epoch to stamp it under (this reply is offered without one).
        const offerAlways = offers && (!nodeScope || deleteTier || nodeEpoch !== null) && toolGrantsOffered() && alwaysOfferable
        // Every grant card names the folder by its alias, escaped; the Session line follows the "always" it speaks of. Display only.
        const grantEntry = folderTarget?.kind === 'grant' ? folderTarget.entry : null
        request.view = {
            action: [],
            instructionTarget: cap === 'instruction-write',
            replacement: null,
            offerAlways,
            folder: folderPlan.card,
            ...(offers && tier !== null ? { offerRun: true, runClass: tier.slot, changeLimit: tierLimit } : {}),
            ...(nodeScope ? { assistantFolder: true } : {}),
            ...(tierSpent ? { capReached: tierLimit } : {}),
            ...(grantEntry !== null ? { grantFolder: escapeBidiControls(grantEntry.alias) } : {}),
            ...(grantEntry !== null && offerAlways && grantEntry.duration === 'session' ? { grantSession: true } : {}),
            ...(grantEntry !== null && name === 'folder_write' && cap === base && !auditBroken && autoReadOk && ceilingAllows(info.toolLoop, { cap, url, ws: folderGrantScope(grantEntry.grant), change: folderPlan.binding })
                ? autoReasonOf(grantEntry, folderPlan.binding)
                : {}),
        }
    } else if(wsmcp) {
        // A workspace server's dialog names no file and offers no server-wide grant: once, this reply, always for this exact
        // server definition, or deny. Only an answer the dialog offered is honoured, so a 'server' answer is a denial.
        const runClass = serverRunClass(cap)
        request.view = {
            action: [],
            instructionTarget: false,
            replacement: null,
            offerAlways: grantable && toolGrantsOffered(),
            ...(info.toolLoop?.workspace === undefined ? { noWorkspace: true } : {}),
            ...(offerRun && runClass !== undefined ? { offerRun: true, runClass } : {}),
        }
    } else if(workspaceId !== undefined) {
        request.view = {
            action: workspaceActionParts(name, args) ?? [],
            instructionTarget: cap === 'instruction-write',
            replacement: name === 'edit_file' && typeof (args as Record<string, unknown> | null)?.new_text === 'string'
                ? clipCodePoints((args as Record<string, string>).new_text, TOOL_SUMMARY_LIMIT)
                : null,
            offerAlways: grantable && toolGrantsOffered(),
            ...(offerRun && (cap === 'workspace-write' || cap === 'workspace-delete') ? { offerRun: true, runClass: cap } : {}),
        }
    }
    // Nothing awaits between this comparison and the question: the previewed value is the value that is carded, and the
    // awaits above (the tier's reads and its log entry) never leave a card for arguments that moved.
    if(folderPlan?.ok && folderArgsJson(args) !== folderPlan.binding.argsJson) {
        return folderRefusal(refused(folderArgsChangedText(name)), cap)
    }
    // A grant card follows a true subject check with no await between it and the question: the preview's when the gate added no
    // await, this one when the tier block ran. A subject that stopped holding gets the preview's own refusal, no card and no binding.
    if(folderPlan?.ok && tierSubject !== null && !subjectHolds()) {
        return folderStopDecision({ kind: 'code', code: 'grant-expired' }, name, cap)
    }
    // The last guard against asking in an unattended run: whatever reached this point with no tier miss to name is `class`.
    if(unattendedRun !== undefined && unattendedAsk === null) {
        return unattendedRefusal(name, cap, 'class')
    }
    // The asking run's label is display-only: a label that throws leaves the request without one and the decision as is.
    try {
        const run = info.toolLoop === undefined ? undefined : rootOf(info.toolLoop).conversation?.label?.()
        if(run !== undefined) {
            request.run = run
        }
    } catch { /* the label never changes the decision */ }
    // The run owner hears of the wait and never changes it: a hook that throws, at its start or its end, leaves the decision as is.
    let endWait: (() => void) | undefined
    try {
        endWait = info.toolLoop === undefined ? undefined : rootOf(info.toolLoop).onUserWait?.()
    } catch {
        endWait = undefined
    }
    let decision: Awaited<ReturnType<typeof askToolApproval>> | 'refuse'
    try {
        const approve = approverOf(info.toolLoop)
        if(approve === undefined) {
            const rootStop = info.toolLoop === undefined ? undefined : rootOf(info.toolLoop).onStop
            decision = await askToolApproval(request, { signal, ...(rootStop === undefined ? {} : { stop: { label: language.utility.appDataAskStop, onStop: rootStop } }) })
        } else {
            decision = await askApprover(approve, { kind: 'tool', request, call: { name, url, cap, args, ...(unattendedAsk === null ? {} : { pre: unattendedAsk.binding.preHash }) } }, signal)
        }
    } finally {
        try {
            endWait?.()
        } catch { /* the owner's hook never changes the decision */ }
    }
    if(stopped()) {
        return stoppedBefore(name, cap)
    }
    // Every answer of an unattended ask ends here; none of the dialog's covers or grants below applies to it.
    if(unattendedRun !== undefined && unattendedAsk !== null) {
        if(decision !== 'once') {
            return unattendedRefusal(name, cap, unattendedAsk.reason)
        }
        return await letApprovedUnattended(name, args, folderPlan?.ok === true ? folderPlan.parsed : args, info, unattendedRun, url, cap, unattendedAsk.binding, folderTarget)
    }
    if(decision === 'refuse') {
        return policyRefusal(name, cap)
    }
    const why: AuditWhy | null = auditBroken ? 'audit-unwritable' : null
    const dialogAudit = (dec: AuditDecision): DecisionAudit => ({ dec, src: 'dialog', why, cap, target: planTarget })
    if(decision === 'deny') {
        return { content: refused(`Denied by the user: ${name}`), outcome: 'denied', audit: dialogAudit('deny') }
    }
    // Only an answer the dialog offered is honoured: any other widening answer is a denial and creates nothing.
    if((decision === 'always' && request.view?.offerAlways !== true) || (decision === 'server' && !offerServer) || (decision === 'run' && request.view?.offerRun !== true)) {
        return { content: refused(`Denied by the user: ${name}`), outcome: 'denied', audit: dialogAudit('deny') }
    }
    // A server changed while the dialog was open gets no grant row and no allowance: the answer creates nothing.
    if(serverStale()) {
        return serverChangedRefusal(name, cap)
    }
    let answered: AuditDecision = decision
    if(decision === 'run' && allowKey !== null && toolLoop !== undefined) {
        // Granted at the epoch current now: a revoke-all that happened while the dialog was open already ended the
        // allowances it covered, and this answer, given after it, is a fresh one.
        grantAllowance(toolLoop, allowKey)
    }
    // A delete answered after the switch went off (or a restore began), and a grant whose subject stopped holding while the card
    // was open, create nothing and run this call once.
    const tierHolds = switchHolds() && subjectHolds()
    if(!tierHolds && (decision === 'run' || decision === 'always')) {
        answered = 'once'
    }
    if(decision === 'run' && tier !== null && tierHolds) {
        grantAllowance(tier.loop, tier.key, tier.audit)
    }
    if(decision === 'always' && tier !== null && tierHolds && folderPlan?.ok && tier.grant !== null) {
        // A grant's "always" is its native row, set through the handle this call previewed with; the delete slot is stamped with
        // the switch's epoch. An expired grant (a seal, a deleted assistant, a dead handle) saves nothing and says nothing; any
        // other refusal is a single approval with a notice.
        const saved = grantRule === null ? null : await setGrantAlways(grantRule, tier.grant, deleteTier ? 'delete' : 'changes', deleteTier ? tierEpoch ?? undefined : undefined)
        if(saved !== null && saved.ok === true && saved.kept) {
            if(deleteTier && !(toolGrantsOffered() && await readFolderDeleteSwitch() === tierEpoch)) {
                // The switch no longer reads the epoch the row was stamped with: the row stays inert and this answer is a single approval.
                endFolderDeleteCover()
                answered = 'once'
            }
        } else if(saved === null || (saved.ok === false && saved.code === 'grant-expired')) {
            answered = 'once'
        } else {
            const { queueNotice } = await import('src/ts/alertPrompts')
            queueNotice(language.alerts.workspaceToolGrantNotSaved)
            answered = 'once'
        }
        if(stopped()) {
            return stoppedBefore(name, cap)
        }
        // The saving awaited: arguments that moved meanwhile are not run.
        if(folderArgsJson(args) !== folderPlan.binding.argsJson) {
            return folderRefusal(refused(folderArgsChangedText(name)), cap)
        }
    } else if(decision === 'always' && tier !== null && tierHolds && folderPlan?.ok) {
        // The row is given for the folder this call previewed; a row that cannot be saved is a single approval, as for a workspace tool.
        // The row carries the epoch this call was judged under: the delete switch's for a delete, the folder switch's for an assistant folder's changes.
        const stamp = deleteTier ? tierEpoch : nodeScope ? nodeEpoch : null
        if(!(await addFolderTierGrant(tier.ws, tier.binding.rootKey, tier.slot, stamp ?? undefined))) {
            const { queueNotice } = await import('src/ts/alertPrompts')
            queueNotice(language.alerts.workspaceToolGrantNotSaved)
            answered = 'once'
        } else if(deleteTier && !(toolGrantsOffered() && await readFolderDeleteSwitch() === tierEpoch)) {
            // The switch no longer reads the epoch the row was stamped with (another window): the row never covers a delete, and
            // this answer is a single approval.
            endFolderDeleteCover()
            answered = 'once'
        } else if(nodeScope && !deleteTier && await readNodeEpoch(parseNodeWorkspaceScope(tier.ws)) !== nodeEpoch) {
            // The folder's switch no longer reads the epoch the row was stamped with (turned off, or off and on, meanwhile, or the
            // read failed): the row is dead or unproven, and this answer is a single approval.
            answered = 'once'
        }
        if(stopped()) {
            return stoppedBefore(name, cap)
        }
        // The saving awaited: arguments that moved meanwhile are not run.
        if(folderArgsJson(args) !== folderPlan.binding.argsJson) {
            return folderRefusal(refused(folderArgsChangedText(name)), cap)
        }
    }
    if(decision === 'always' && grantable) {
        if(!(await addToolGrant(workspaceId, url, name))) {
            // The call still runs once; the user is told the approval will be asked for again.
            const { queueNotice } = await import('src/ts/alertPrompts')
            queueNotice(language.alerts.workspaceToolGrantNotSaved)
            // Not saved, so what the user gave is a single approval.
            answered = 'once'
        }
        // A stop that arrived while the grant was being saved ends the call before it runs.
        if(stopped()) {
            return stoppedBefore(name, cap)
        }
    }
    if(decision === 'server' && offerServer) {
        // Recorded only while this is still the active conversation or chat on screen; if the user left it meanwhile this call runs once.
        if(conversation) {
            addServerConversationGrant(serverKey, url)
        } else {
            addServerChatGrant(serverKey, url)
        }
    }
    if(risuPlan?.ok) {
        // Only the user's yes for this very arguments object lets the risuai client write.
        recordApproval(args, risuPlan.binding)
    }
    if(folderPlan?.ok && (decision === 'once' || decision === 'run' || decision === 'always')) {
        // Only the user's yes for this very arguments object lets the folder client write, and only the bytes the card showed.
        recordFolderApproval(args, folderPlan.binding)
    }
    // The saving of an "always" awaited: a server changed meanwhile is refused, after the user's answer is logged as given.
    if(serverStale()) {
        recordDecision(dialogAudit(answered), name, args, info)
        return serverChangedRefusal(name, cap)
    }
    return goVia('dialog', dialogAudit(answered))
}
