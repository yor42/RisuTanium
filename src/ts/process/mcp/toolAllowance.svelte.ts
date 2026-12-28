import { rootOf, type ToolLoopState } from '../request/toolLoop'
import type { CapabilityClass } from './toolCapability'
import type { FolderGrantAudit } from './toolAudit'

/**
 * "Allow for this reply" (MC-7192): a per-run permission to write or delete workspace files without asking again. It is
 * held here, keyed by the run's own `ToolLoopState` object, and nowhere else: not on the state, not in a store, never
 * persisted. A new run has a new state and so starts with none, and a nested request of the same run shares the state and
 * so shares the allowance. The epoch makes "revoke all" and a restore end every live allowance at once.
 */

/** The client URL a workspace file class is held for. */
const WORKSPACE_URL = 'internal:workspace'

/**
 * One allowance as held: the epoch and the key generation it was granted at, and the parts of its key, so ending it can log
 * what it covered. An assistant folder grant's allowance also carries the grant fields its end entry is logged with.
 */
type HeldAllowance = { readonly at: number, readonly gen: number, readonly cgen: number, readonly ws: string, readonly url: string, readonly cap: CapabilityClass, readonly folderGrant?: FolderGrantAudit }

/** What an allowance covers: one class of one workspace, and for a workspace server also that one server URL. */
export type AllowanceKey = { readonly key: string, readonly ws: string, readonly url: string, readonly cap: CapabilityClass }

const allowances = new WeakMap<ToolLoopState, Map<string, HeldAllowance>>()
let epoch = 0
// Bumped per key by `endAllowancesFor`: an allowance granted at an older generation of its key no longer holds.
const generations = new Map<string, number>()

function generationOf(key: string): number {
    return generations.get(key) ?? 0
}
// Bumped per client and class by `endAllowancesOfClass`: an allowance of that class in any workspace, granted earlier, no longer holds.
const classGenerations = new Map<string, number>()

function classKeyOf(url: string, cap: CapabilityClass): string {
    return `${url}\n${cap}`
}

function classGenerationOf(url: string, cap: CapabilityClass): number {
    return classGenerations.get(classKeyOf(url, cap)) ?? 0
}
// Read by the chip so it re-runs on every grant, end and bump.
let version = $state(0)

/**
 * The key of one class of one workspace, and for a `wsmcp:` server also of that server: an allowance never covers another
 * workspace, another class or another server. A workspace id may contain `|`, so the parts travel with the key.
 */
export function allowanceKey(workspaceId: string, cap: CapabilityClass, url: string = WORKSPACE_URL): AllowanceKey {
    return { key: url === WORKSPACE_URL ? `${workspaceId}|${cap}` : `${workspaceId}|${url}|${cap}`, ws: workspaceId, url, cap }
}

/**
 * Records the allowance of `key` for the run `state`, valid until the epoch moves or the run ends it. `folderGrant` is set for an
 * assistant folder grant's allowance, so its end is logged as a grant entry.
 */
export function grantAllowance(state: ToolLoopState, key: AllowanceKey, folderGrant?: FolderGrantAudit): void {
    // Kept on the turn's root: an answer given for a sub-task's call holds for the whole reply, and the other way round.
    const root = rootOf(state)
    let held = allowances.get(root)
    if (held === undefined) {
        held = new Map<string, HeldAllowance>()
        allowances.set(root, held)
    }
    held.set(key.key, { at: epoch, gen: generationOf(key.key), cgen: classGenerationOf(key.url, key.cap), ws: key.ws, url: key.url, cap: key.cap, ...(folderGrant === undefined ? {} : { folderGrant }) })
    version++
}

/** Whether `entry` was granted at the current epoch, the current generation of its key and the current generation of its class. */
function live(key: string, entry: HeldAllowance | undefined): entry is HeldAllowance {
    return entry !== undefined && entry.at === epoch && entry.gen === generationOf(key) && entry.cgen === classGenerationOf(entry.url, entry.cap)
}

/** Whether the run `state` holds an allowance for `key` that was granted at the current epoch and key generation. */
export function hasAllowance(state: ToolLoopState, key: AllowanceKey): boolean {
    return live(key.key, allowances.get(rootOf(state))?.get(key.key))
}

/** Ends the allowance of `key` in every run at once, as a revoke of the saved row it sits beside does. A later grant is fresh. */
export function endAllowancesFor(key: AllowanceKey): void {
    generations.set(key.key, generationOf(key.key) + 1)
    version++
}

/** Ends the allowances of one class of one client in every workspace and every run at once. A later grant is fresh. */
export function endAllowancesOfClass(url: string, cap: CapabilityClass): void {
    classGenerations.set(classKeyOf(url, cap), classGenerationOf(url, cap) + 1)
    version++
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
    for (const [key, entry] of held) {
        if (!live(key, entry)) {
            continue
        }
        const { ws, url, cap, folderGrant } = entry
        void import('./toolAudit').then(({ appendAudit }) => appendAudit({
            dec: 'revoked', src: 'run', cap, ws, tool: null, url, toolLoop: state, ...(folderGrant === undefined ? {} : { folderGrant }),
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
    for (const [key, entry] of held) {
        if (live(key, entry) && !classes.includes(entry.cap)) {
            classes.push(entry.cap)
        }
    }
    return classes.sort()
}
