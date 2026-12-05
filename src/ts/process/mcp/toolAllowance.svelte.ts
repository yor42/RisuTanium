import type { ToolLoopState } from '../request/toolLoop'
import type { CapabilityClass } from './toolCapability'

/**
 * "Allow for this reply" (MC-7192): a per-run permission to write or delete workspace files without asking again. It is
 * held here, keyed by the run's own `ToolLoopState` object, and nowhere else: not on the state, not in a store, never
 * persisted. A new run has a new state and so starts with none, and a nested request of the same run shares the state and
 * so shares the allowance. The epoch makes "revoke all" and a restore end every live allowance at once.
 */

const allowances = new WeakMap<ToolLoopState, Map<string, number>>()
let epoch = 0
// Read by the chip so it re-runs on every grant, end and bump.
let version = $state(0)

/** The key of one class of one workspace: an allowance never covers another workspace or another class. */
export function allowanceKey(workspaceId: string, cap: CapabilityClass): string {
    return `${workspaceId}|${cap}`
}

/** Records the allowance of `key` for the run `state`, valid until the epoch moves or the run ends it. */
export function grantAllowance(state: ToolLoopState, key: string): void {
    let held = allowances.get(state)
    if (held === undefined) {
        held = new Map<string, number>()
        allowances.set(state, held)
    }
    held.set(key, epoch)
    version++
}

/** Whether the run `state` holds an allowance for `key` that was granted at the current epoch. */
export function hasAllowance(state: ToolLoopState, key: string): boolean {
    return allowances.get(state)?.get(key) === epoch
}

/** Drops every allowance of the run `state`. */
export function endAllowance(state: ToolLoopState): void {
    const held = allowances.get(state)
    if (allowances.delete(state)) {
        version++
    }
    if (held === undefined) {
        return
    }
    // One `revoked` entry per allowance that was still live; the log module loads on demand and never delays or fails the end.
    for (const [key, at] of held) {
        if (at !== epoch) {
            continue
        }
        const cut = key.lastIndexOf('|')
        const workspaceId = key.slice(0, cut)
        const cap = key.slice(cut + 1)
        void import('./toolAudit').then(({ appendAudit }) => appendAudit({
            dec: 'revoked', src: 'run', cap, ws: workspaceId, tool: null, url: 'internal:workspace', toolLoop: state,
        })).catch(() => { })
    }
}

/** Ends every live allowance of every run: the ones granted before this call no longer match the epoch. */
export function bumpAllowanceEpoch(): void {
    epoch++
    version++
}

/** The classes the run `state` holds a valid allowance for, in a stable order; reading it tracks every change. */
export function allowanceClasses(state: ToolLoopState | null): CapabilityClass[] {
    void version
    const held = state === null ? undefined : allowances.get(state)
    if (held === undefined) {
        return []
    }
    const classes: CapabilityClass[] = []
    for (const [key, at] of held) {
        const cap = key.slice(key.lastIndexOf('|') + 1)
        if (at === epoch && (cap === 'workspace-write' || cap === 'workspace-delete') && !classes.includes(cap)) {
            classes.push(cap)
        }
    }
    return classes.sort()
}
