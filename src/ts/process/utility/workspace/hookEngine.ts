import { matchRule, type CompiledRule, type HookFacts } from './hookRules'
import { getWorkspacePolicyView, type WorkspacePolicyView } from './workspacePolicy'
import { baseCapability, classifyCapability, type CapabilityClass } from '../../mcp/toolCapability'
import type { ToolLoopState, ToolStepOutcome } from '../../request/toolLoop'
import type { RPCToolCallContent } from '../../mcp/mcplib'

/**
 * Tool-event hooks: a before-tool-call rule can only refuse a call and an after-tool-call rule can only add text to a
 * result. Nothing here allows, approves, covers or grants a call, and nothing rewrites arguments; the tool gate stays the
 * one place that decides.
 */

/** The most code points of after-tool context added to one result. */
export const HOOK_CONTEXT_MAX = 2000

/** The workspace whose rules judge a call: a folder tool follows the folder's workspace, every other tool the run's workspace. */
export function hookWorkspaceIdOf(url: string, toolLoop: ToolLoopState | undefined): string | undefined {
    return url === 'internal:folder' ? toolLoop?.folder?.workspaceId : toolLoop?.workspace?.id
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
