import type { ToolLoopState } from '../../request/toolLoop'

/**
 * The scope of the library skills and servers a run without a workspace may use (MC-17082, MC-17310). It stands where a
 * workspace id stands in everything keyed by one: the run's server clients, their invalidation, a program's start and its
 * approval, the saved "always" grants. No code creates a workspace with this id. It is never put on `toolLoop.workspace`,
 * so such a run has no workspace file tool, script, deny rule or hook.
 */
export const LOOSE_SCOPE = 'no-workspace'

const looseRuns = new WeakSet<ToolLoopState>()

/** Only the owner of an attended Utility or Hybrid run without a workspace calls this; a scheduled run never does. */
export function markLooseRun(toolLoop: ToolLoopState): void {
    looseRuns.add(toolLoop)
}

/** The scope a run's library skills and servers belong to: its workspace, else the shared list of a marked run, else none. */
export function libraryScopeOf(toolLoop: ToolLoopState | undefined): string | undefined {
    if (toolLoop === undefined) {
        return undefined
    }
    return toolLoop.workspace?.id ?? (looseRuns.has(toolLoop) ? LOOSE_SCOPE : undefined)
}
