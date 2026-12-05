import { language } from 'src/lang'
import type { RPCToolCallContent } from './mcplib'
import type { RunSubject } from '../chatOrigin'
import { advertisedToolKey, denyListedToolContent, refusedToolContent, reportToolStep, type ToolLoopState, type ToolRefusalReason, type ToolStepOutcome, type ToolStepVia } from '../request/toolLoop'
import { escapeBidiControls } from './bidiEscape'
import { classifyTool } from './toolPermission'
import { baseCapability, capabilityFlags, classifyCapability, type CapabilityClass } from './toolCapability'
import { denyPathMatches, getWorkspacePolicyView } from '../utility/workspace/workspacePolicy'
import { askToolApproval, TOOL_SUMMARY_LIMIT, type ToolApprovalRequest } from './toolApproval'
import { addToolGrant, hasToolGrant, toolGrantsOffered } from './toolGrants'
import { addServerChatGrant, addServerConversationGrant, chatKeyOf, hasServerChatGrant, hasServerConversationGrant, isActiveConversation, isVisibleChat } from './serverChatGrants.svelte'
import type { ToolApprovalActionPart } from 'src/ts/alert'
import { recordApproval } from './risuaccess/approvalBinding'
import { allowanceKey, grantAllowance, hasAllowance } from './toolAllowance.svelte'

/** What an authorization needs to know about the call. */
export type ToolCallInfo = {
    subject?: RunSubject
    mcpURL?: string
    toolLoop?: ToolLoopState
    /** Called once, just before a call that needed an approval is let through, with how it was covered; the caller shows it on the `ran` step. */
    onVia?: (via: ToolStepVia) => void
}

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

/** The workspace tools that name a path, by the argument keys that carry it; `optional` keys may be left out of a call. */
const WORKSPACE_DENY_PATH_ARGS: Readonly<Record<string, { keys: readonly string[], optional: boolean }>> = {
    read_file: { keys: ['path'], optional: false },
    write_file: { keys: ['path'], optional: false },
    edit_file: { keys: ['path'], optional: false },
    delete_file: { keys: ['path'], optional: false },
    move_file: { keys: ['from', 'to'], optional: false },
    list_files: { keys: ['dir'], optional: true },
    search_files: { keys: ['path_prefix'], optional: true },
}

/**
 * The paths of a workspace call that the deny-path rules are matched against. A required path that is missing or not a
 * string is passed as an empty path, which never normalizes, so a workspace with path rules refuses the call. An
 * optional path left out (a listing of the whole workspace) names no path.
 */
function denyPathArgs(name: string, args: unknown): string[] {
    const entry = Object.hasOwn(WORKSPACE_DENY_PATH_ARGS, name) ? WORKSPACE_DENY_PATH_ARGS[name] : undefined
    if(!entry) {
        return []
    }
    const record = args && typeof args === 'object' ? args as Record<string, unknown> : {}
    const paths: string[] = []
    for(const key of entry.keys) {
        const value = record[key]
        if(typeof value === 'string') {
            const path = entry.optional ? value.replace(/\/+$/, '') : value
            if(!entry.optional || path !== '') {
                paths.push(path)
            }
        } else if(!entry.optional) {
            paths.push('')
        }
    }
    return paths
}

/**
 * Whether the run workspace's deny rules refuse the call: a policy that cannot be read, a deny-all list, an entry equal
 * to the tool name, the call's class or the tool's base class, or a path argument a deny path covers.
 */
function denyListRefuses(workspaceId: string, url: string, name: string, args: unknown, cap: CapabilityClass, base: CapabilityClass): boolean {
    const view = getWorkspacePolicyView(workspaceId)
    if(view.state !== 'ok' || view.denyAllTools) {
        return true
    }
    if(view.denyTools.some(entry => entry === name || entry === cap || entry === base)) {
        return true
    }
    if(url !== 'internal:workspace') {
        return false
    }
    return denyPathArgs(name, args).some(path => denyPathMatches(view, path))
}

/**
 * Decides one model-driven tool call before any client is looked up or started. The call is classified first, then
 * refused, before any question and for read classes too, when it has no server, is outside the run's advertised set,
 * names a workspace or folder tool without a bound workspace or folder, or is denied by the workspace's deny list.
 * Classes that do not prompt go through; every other class needs the user's answer, and a run that was stopped
 * before or during the question runs nothing. In a bound workspace a saved "always" grant for the tool skips the
 * question when the class of the call is the tool's own class and allows "always" (never an instruction file or a
 * move that overwrites); an "always" answer saves a grant only there, and only when the dialog offered it.
 * Returns the content to answer the model with when the call must not run, or null when it may.
 */
export async function authorizeToolCall(name: string, args: unknown, info: ToolCallInfo): Promise<RPCToolCallContent[] | null> {
    let decision: ToolDecision
    try {
        decision = await decideToolCall(name, args, info)
    } catch (error) {
        reportToolStep(info.toolLoop, name, args, 'error')
        throw error
    }
    // A call that may run is reported by `callMCPTool` after it ends, so it is the one step of that call.
    if(decision.content) {
        reportToolStep(info.toolLoop, name, args, decision.outcome, decision.reason)
    } else if(decision.via !== undefined) {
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
type ToolDecision = { content: RPCToolCallContent[] | null, outcome: ToolStepOutcome, reason?: ToolRefusalReason, via?: ToolStepVia }

/** A call that needs no approval goes through with no `via`; the shared constant is never mutated. */
const GO: ToolDecision = { content: null, outcome: 'ran' }

/** A call let through by an approval, carrying how it was covered. */
function goVia(via: ToolStepVia): ToolDecision {
    return { content: null, outcome: 'ran', via }
}

function stoppedBefore(name: string): ToolDecision {
    return { content: refused(`Stopped before ${name} ran.`), outcome: 'stopped' }
}

function refusal(content: RPCToolCallContent[], reason: ToolRefusalReason): ToolDecision {
    return { content, outcome: 'refused', reason }
}

async function decideToolCall(name: string, args: unknown, info: ToolCallInfo): Promise<ToolDecision> {
    const url = info.mcpURL
    if(!url) {
        return refusal(refused(`Tool ${name} was called without a server and was not run.`), 'no-server')
    }
    // Classified before anything that can refuse or look up; the class decides every later step.
    const cap = classifyCapability(url, name, args)
    const base = baseCapability(url, name)
    const advertised = info.toolLoop?.advertised
    if(advertised && !advertised.has(advertisedToolKey(name, url))) {
        return refusal(refusedToolContent(name), 'unadvertised')
    }
    if(url === 'internal:workspace' && !info.toolLoop?.workspace) {
        return refusal(refusedToolContent(name), 'no-workspace')
    }
    if(url === 'internal:folder' && !info.toolLoop?.folder) {
        return refusal(refusedToolContent(name), 'no-folder')
    }
    const policyWorkspaceId = url === 'internal:folder' ? info.toolLoop?.folder?.workspaceId : info.toolLoop?.workspace?.id
    if(policyWorkspaceId !== undefined && denyListRefuses(policyWorkspaceId, url, name, args, cap, base)) {
        return refusal(denyListedToolContent(name), 'deny-list')
    }
    const kind = classifyTool(url, name)
    if(!capabilityFlags(cap).prompt) {
        return GO
    }
    const signal = info.toolLoop?.signal ?? null
    const stopped = () => signal?.aborted === true
    if(stopped()) {
        return stoppedBefore(name)
    }
    // A mutating risuai tool is planned against the live data first: a call that cannot run is refused here with
    // no dialog, and the plan supplies the structured approval and the binding the handler holds the write to.
    // The planner is loaded only for this server: it pulls in the character and module stores, which every other
    // caller of this gate must not have to load.
    const risuPlan = url === 'internal:risuai' ? (await import('./risuaccess/writePlan')).planRisuaccessWrite(name, args, info.subject) : null
    if(risuPlan && 'error' in risuPlan) {
        return { content: refused(risuPlan.error), outcome: 'error' }
    }
    const workspaceId = url === 'internal:workspace' ? info.toolLoop?.workspace?.id : undefined
    // A grant covers one tool of this client in the bound workspace, and only a call of the tool's own class that allows
    // "always": an instruction file, an overwriting move and an unlisted tool are never covered (MC-3409, MC-3614).
    const grantable = workspaceId !== undefined && cap === base && capabilityFlags(cap).always
    if(grantable && await hasToolGrant(workspaceId, url, name, cap)) {
        return stopped() ? stoppedBefore(name) : goVia('grant')
    }
    // "Allow for this reply" covers the elevating classes of the run's own workspace, for this run's state only; it is
    // offered and honoured only when the call is of the tool's own class, so an instruction file or an overwriting move is never covered.
    const toolLoop = info.toolLoop
    const allowKey = workspaceId !== undefined && cap === base && toolLoop !== undefined && url === 'internal:workspace' && capabilityFlags(cap).elevate
        ? allowanceKey(workspaceId, cap)
        : null
    if(allowKey !== null && toolLoop !== undefined && hasAllowance(toolLoop, allowKey)) {
        return stopped() ? stoppedBefore(name) : goVia('run')
    }
    // A server grant covers a third-party server for the conversation of a Utility or Hybrid run (MC-7197) or, without
    // one, for the chat on screen only (MC-3413); internal tools never get one.
    const conversation = info.toolLoop?.conversation
    const serverKey = kind === 'third-party' && !url.startsWith('internal:') ? (conversation ? conversation.key : chatKeyOf(info.subject)) : null
    if(serverKey !== null && (conversation ? hasServerConversationGrant(serverKey, url) : hasServerChatGrant(serverKey, url))) {
        return stopped() ? stoppedBefore(name) : goVia('server')
    }
    const offerServer = serverKey !== null && (conversation ? isActiveConversation(serverKey) : isVisibleChat(serverKey))
    const offerRun = allowKey !== null
    const request: ToolApprovalRequest = {
        tool: name,
        url,
        // Every class that prompts is `mutating` or `third-party` for the dialog; read and free classes never reach it.
        kind: kind === 'third-party' ? 'third-party' : 'mutating',
        // describeToolCall is skipped for a planned risuai write: it would stringify arguments of up to millions of characters.
        summary: risuPlan?.ok ? risuPlan.summary : describeToolCall(name, args, actionOf(name, args, url)),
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
    if(workspaceId !== undefined) {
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
    const decision = await askToolApproval(request, { signal })
    if(stopped()) {
        return stoppedBefore(name)
    }
    if(decision === 'deny') {
        return { content: refused(`Denied by the user: ${name}`), outcome: 'denied' }
    }
    // Only an answer the dialog offered is honoured: any other widening answer is a denial and creates nothing.
    if((decision === 'always' && request.view?.offerAlways !== true) || (decision === 'server' && !offerServer) || (decision === 'run' && request.view?.offerRun !== true)) {
        return { content: refused(`Denied by the user: ${name}`), outcome: 'denied' }
    }
    if(decision === 'run' && allowKey !== null && toolLoop !== undefined) {
        // Granted at the epoch current now: a revoke-all that happened while the dialog was open already ended the
        // allowances it covered, and this answer, given after it, is a fresh one.
        grantAllowance(toolLoop, allowKey)
    }
    if(decision === 'always' && grantable) {
        if(!(await addToolGrant(workspaceId, url, name))) {
            // The call still runs once; the user is told the approval will be asked for again.
            const { queueNotice } = await import('src/ts/alertPrompts')
            queueNotice(language.alerts.workspaceToolGrantNotSaved)
        }
        // A stop that arrived while the grant was being saved ends the call before it runs.
        if(stopped()) {
            return stoppedBefore(name)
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
    return goVia('dialog')
}
