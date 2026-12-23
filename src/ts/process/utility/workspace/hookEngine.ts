import { matchRule, prepareHookText, type CompiledRule, type HookFacts, type HookMode, type HooksRead } from './hookRules'
import { getWorkspacePolicyView, type WorkspacePolicyView } from './workspacePolicy'
import { baseCapability, classifyCapability, type CapabilityClass } from '../../mcp/toolCapability'
import type { ToolLoopState, ToolStepOutcome } from '../../request/toolLoop'
import type { RPCToolCallContent } from '../../mcp/mcplib'

/**
 * Workspace hooks: a before-tool-call or before-send rule can only refuse, and a context rule (after-tool-call, before-send,
 * run-start, after-reply, run-end) can only add text. Nothing here allows, approves, covers or grants a call or a send,
 * and nothing rewrites arguments or the typed message; the tool gate and the send gate stay the places that decide.
 */

/** The most code points of after-tool context added to one result. */
export const HOOK_CONTEXT_MAX = 2000

/** The workspace whose rules judge a call: a folder tool follows the folder's policy workspace (its own workspace unless `policyWorkspaceId` says otherwise, none when it is null), every other tool the run's workspace. */
export function hookWorkspaceIdOf(url: string, toolLoop: ToolLoopState | undefined): string | undefined {
    return url === 'internal:folder' ? (toolLoop?.folder === undefined ? undefined : toolLoop.folder.policyWorkspaceId === undefined ? toolLoop.folder.workspaceId : toolLoop.folder.policyWorkspaceId ?? undefined) : toolLoop?.workspace?.id
}

/** Why a call is refused by a hook: a matching deny rule, rules this build cannot read, or a failure while judging. */
export type HookToolRefusal =
    | { readonly kind: 'denied', readonly ruleId: string, readonly note: string | null }
    | { readonly kind: 'locked' }
    | { readonly kind: 'error' }

/**
 * Whether the workspace's before-tool-call rules refuse the call, judged on the given view. Rules this build cannot read
 * lock the call; an exception while judging refuses it too, so the call never runs on an unreadable policy. The first
 * matching rule in list order names the refusal. It never returns an allowance.
 */
export function hookRefuses(view: WorkspacePolicyView, name: string, cap: CapabilityClass, base: CapabilityClass): HookToolRefusal | null {
    try {
        const hooks = view.hooks
        if (hooks.state === 'locked') {
            return { kind: 'locked' }
        }
        if (hooks.state !== 'ok') {
            return null
        }
        const facts: HookFacts = { event: 'before-tool-call', tool: name, cap, base }
        for (const rule of hooks.rules) {
            if (rule.do === 'deny' && matchRule(rule, facts)) {
                return { kind: 'denied', ruleId: rule.id, note: rule.text }
            }
        }
        return null
    } catch {
        return { kind: 'error' }
    }
}

/** The audit key of a hook refusal; at most 25 bytes because a rule id is 8 characters of [a-z0-9]. */
export function hookToolAuditKey(refusal: HookToolRefusal): string {
    if (refusal.kind === 'denied') {
        return `before-tool-call:${refusal.ruleId}`
    }
    return refusal.kind === 'locked' ? 'before-tool-call:locked' : 'before-tool-call:error'
}

/**
 * Keeps the pieces in order, skipping any whole piece that would take the joined length (with the separator) over `max`
 * code points. A later, shorter piece is still tried; no piece is clipped.
 */
export function fitHookContext(pieces: readonly string[], separator: string, max: number = HOOK_CONTEXT_MAX): string[] {
    const kept: string[] = []
    const separatorLength = Array.from(separator).length
    let length = 0
    for (const piece of pieces) {
        const added = Array.from(piece).length + (kept.length > 0 ? separatorLength : 0)
        if (length + added > max) {
            continue
        }
        kept.push(piece)
        length += added
    }
    return kept
}

/** One context rule's contribution to a prompt: its label (kept in memory for the instruction sources) and its prompt line. */
export interface HookContextItem {
    readonly label: string
    readonly line: string
}

/** The heading of the system-prompt block that carries workspace context rules. */
export const HOOK_SYSTEM_BLOCK_HEADER = 'Workspace rules set by the user:'

/** The block appended to the system prompt: empty for no items, else the heading and one line per item. */
export function hookSystemBlock(items: readonly HookContextItem[]): string {
    if (items.length === 0) {
        return ''
    }
    return `${HOOK_SYSTEM_BLOCK_HEADER}\n${items.map(item => item.line).join('\n')}`
}

/** The items whose lines fit the code point cap, in order; a whole item that does not fit is left out, never clipped. */
export function fitHookContextItems(items: readonly HookContextItem[], max: number = HOOK_CONTEXT_MAX): HookContextItem[] {
    const keptLines = fitHookContext(items.map(item => item.line), '\n', max)
    const kept: HookContextItem[] = []
    let next = 0
    for (const item of items) {
        if (next < keptLines.length && item.line === keptLines[next]) {
            kept.push(item)
            next++
        }
    }
    return kept
}

function contextItemOf(rule: CompiledRule): HookContextItem | null {
    return rule.do === 'context' && rule.text !== null ? { label: rule.label, line: `- ${rule.label}: ${rule.text}` } : null
}

/** What the before-send rules decide for one message: send it with context, refuse it, or refuse it because the rules cannot be read or judged. */
export type BeforeSendDecision =
    | { readonly kind: 'go', readonly context: readonly HookContextItem[] }
    | { readonly kind: 'denied', readonly ruleId: string, readonly label: string, readonly note: string | null }
    | { readonly kind: 'locked', readonly lock: 'newer' | 'corrupt' | 'config' }
    | { readonly kind: 'error' }

/**
 * Judges a message on the workspace's before-send rules, from the typed text and the mode only. Rules this build cannot
 * read lock the send and an exception while judging refuses it, so a send never goes out on an unreadable policy. The first
 * matching deny rule in list order names the refusal, even when a context rule comes before it. It never returns an allowance.
 */
export function evaluateBeforeSend(hooks: HooksRead, input: { readonly text: string, readonly mode: HookMode }): BeforeSendDecision {
    try {
        if (hooks.state === 'locked') {
            return { kind: 'locked', lock: hooks.lock ?? 'corrupt' }
        }
        if (hooks.state !== 'ok') {
            return { kind: 'go', context: [] }
        }
        const facts: HookFacts = { event: 'before-send', text: prepareHookText(input.text), mode: input.mode }
        const items: HookContextItem[] = []
        for (const rule of hooks.rules) {
            if (rule.do === 'deny') {
                if (matchRule(rule, facts)) {
                    return { kind: 'denied', ruleId: rule.id, label: rule.label, note: rule.text }
                }
                continue
            }
            const item = contextItemOf(rule)
            if (item !== null && matchRule(rule, facts)) {
                items.push(item)
            }
        }
        return { kind: 'go', context: fitHookContextItems(items) }
    } catch {
        return { kind: 'error' }
    }
}

/** The audit key of a before-send refusal; at most 20 bytes because a rule id is 8 characters of [a-z0-9]. */
export function beforeSendAuditKey(decision: Exclude<BeforeSendDecision, { kind: 'go' }>): string {
    if (decision.kind === 'denied') {
        return `before-send:${decision.ruleId}`
    }
    return decision.kind === 'locked' ? 'before-send:locked' : 'before-send:error'
}

/**
 * The context the workspace's rules add at a run event. Rules this build cannot read, or an exception while judging, add
 * nothing; deny rules never run here.
 */
export function hookContextAt(hooks: HooksRead, event: 'run-start' | 'after-reply' | 'run-end', input: { readonly mode: HookMode, readonly text?: string, readonly outcome?: string }): HookContextItem[] {
    try {
        if (hooks.state !== 'ok') {
            return []
        }
        const facts: HookFacts = {
            event,
            mode: input.mode,
            ...(input.text !== undefined ? { text: prepareHookText(input.text) } : {}),
            ...(input.outcome !== undefined ? { outcome: input.outcome } : {}),
        }
        const items: HookContextItem[] = []
        for (const rule of hooks.rules) {
            const item = contextItemOf(rule)
            if (item !== null && matchRule(rule, facts)) {
                items.push(item)
            }
        }
        return fitHookContextItems(items)
    } catch {
        return []
    }
}

/**
 * The result with the workspace's after-tool-call context appended to its first text part (or prepended as a text part
 * when it has none). Only a call that ran or failed gets context. It returns a new array, never changes the given result
 * or its parts, and any failure adds nothing.
 */
export function withAfterToolContext(result: RPCToolCallContent[], name: string, args: unknown, url: string | undefined, toolLoop: ToolLoopState | undefined, outcome: ToolStepOutcome): RPCToolCallContent[] {
    if ((outcome !== 'ran' && outcome !== 'error') || url === undefined || !Array.isArray(result)) {
        return result
    }
    const workspaceId = hookWorkspaceIdOf(url, toolLoop)
    if (workspaceId === undefined) {
        return result
    }
    let block: string
    try {
        const view = getWorkspacePolicyView(workspaceId)
        if (view.state !== 'ok' || view.hooks.state !== 'ok') {
            return result
        }
        const facts: HookFacts = { event: 'after-tool-call', tool: name, cap: classifyCapability(url, name, args), base: baseCapability(url, name), outcome }
        const pieces = view.hooks.rules
            .filter((rule: CompiledRule) => rule.do === 'context' && rule.text !== null && matchRule(rule, facts))
            .map((rule: CompiledRule) => `[Workspace rule: ${rule.label}] ${rule.text}`)
        const kept = fitHookContext(pieces, '\n\n')
        if (kept.length === 0) {
            return result
        }
        block = kept.join('\n\n')
    } catch {
        return result
    }
    const index = result.findIndex(part => part.type === 'text')
    if (index < 0) {
        return [{ type: 'text', text: block }, ...result]
    }
    const part = result[index]
    if (part.type !== 'text') {
        return result
    }
    const copy = result.slice()
    copy[index] = { type: 'text', text: `${part.text}\n\n${block}` }
    return copy
}
