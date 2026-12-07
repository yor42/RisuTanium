import type { ToolLoopState } from '../request/toolLoop'
import type { CapabilityClass } from './toolCapability'

/**
 * "Allow for this reply" (MC-7192): a per-run permission to write or delete workspace files without asking again. It is
 * held here, keyed by the run's own `ToolLoopState` object, and nowhere else: not on the state, not in a store, never
 * persisted. A new run has a new state and so starts with none, and a nested request of the same run shares the state and
 * so shares the allowance. The epoch makes "revoke all" and a restore end every live allowance at once.
 */

/** The client URL a workspace file class is held for. */
const WORKSPACE_URL = 'internal:workspace'

/** One allowance as held: the epoch it was granted at and the parts of its key, so ending it can log what it covered. */
type HeldAllowance = { readonly at: number, readonly ws: string, readonly url: string, readonly cap: CapabilityClass }

/** What an allowance covers: one class of one workspace, and for a workspace server also that one server URL. */
export type AllowanceKey = { readonly key: string, readonly ws: string, readonly url: string, readonly cap: CapabilityClass }

const allowances = new WeakMap<ToolLoopState, Map<string, HeldAllowance>>()
let epoch = 0
// Read by the chip so it re-runs on every grant, end and bump.
let version = $state(0)

/**
 * The key of one class of one workspace, and for a `wsmcp:` server also of that server: an allowance never covers another
 * workspace, another class or another server. A workspace id may contain `|`, so the parts travel with the key.
 */
export function allowanceKey(workspaceId: string, cap: CapabilityClass, url: string = WORKSPACE_URL): AllowanceKey {
    return { key: url === WORKSPACE_URL ? `${workspaceId}|${cap}` : `${workspaceId}|${url}|${cap}`, ws: workspaceId, url, cap }
}

/** Records the allowance of `key` for the run `state`, valid until the epoch moves or the run ends it. */
export function grantAllowance(state: ToolLoopState, key: AllowanceKey): void {
    let held = allowances.get(state)
    if (held === undefined) {
        held = new Map<string, HeldAllowance>()
        allowances.set(state, held)
    }
    held.set(key.key, { at: epoch, ws: key.ws, url: key.url, cap: key.cap })
    version++
}

/** Whether the run `state` holds an allowance for `key` that was granted at the current epoch. */
export function hasAllowance(state: ToolLoopState, key: AllowanceKey): boolean {
    return allowances.get(state)?.get(key.key)?.at === epoch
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
    for (const { at, ws, url, cap } of held.values()) {
        if (at !== epoch) {
            continue
        }
        void import('./toolAudit').then(({ appendAudit }) => appendAudit({
            dec: 'revoked', src: 'run', cap, ws, tool: null, url, toolLoop: state,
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
    for (const { at, cap } of held.values()) {
        if (at === epoch && !classes.includes(cap)) {
            classes.push(cap)
        }
    }
    return classes.sort()
}
