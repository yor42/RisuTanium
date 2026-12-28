import { rootOf, type ToolLoopGrantEntry, type ToolLoopState, type UnattendedFolderChange } from '../../request/toolLoop'
import { allowanceKey, type AllowanceKey } from '../toolAllowance.svelte'
import type { CapabilityClass } from '../toolCapability'
import type { FolderBinding, FolderTarget } from './folderApproval'
import type { FolderGrantView } from './folderGrants'
import type { FolderRight } from './folderRights'

/**
 * The file-changes tier of a workspace folder (#2411) and of an assistant's granted folder (#2510): what lets a change that has
 * an Undo copy and is not runnable skip its card, for one reply or from a saved row, up to a count per reply. A leaf module for
 * the gate, the grants store and the settings list; it loads no journal and no native backend.
 */

/** The class of the tier and the slot of its saved row under `internal:folder`; no folder tool is named like it. */
export const FOLDER_TIER_KEY = 'folder-write' satisfies CapabilityClass

/** The class and the slot of the delete tier's saved row (the opt-in for real-folder deletes), beside the file-changes slot. */
export const FOLDER_DELETE_KEY = 'folder-delete' satisfies CapabilityClass

/** Whether `value` is the epoch of a turn-on of the delete switch: 32 lower-case hex digits. */
export function isFolderDeleteEpoch(value: unknown): value is string {
    return typeof value === 'string' && /^[0-9a-f]{32}$/.test(value)
}

/** The client the tier belongs to. */
export const FOLDER_TIER_URL = 'internal:folder'

/** The device-local key of the per-reply limit, beside the saved rows it limits. Never in the database, a `.bin` or a `.rtb`. */
export const FOLDER_CHANGE_LIMIT_KEY = 'consent/folder-change-limit.json'

export const FOLDER_CHANGE_LIMIT_DEFAULT = 20
export const FOLDER_CHANGE_LIMIT_MIN = 1
export const FOLDER_CHANGE_LIMIT_MAX = 50

/** The allowance of the tier in one workspace: the one a "this reply" answer holds. */
export function folderTierAllowanceKey(workspaceId: string): AllowanceKey {
    return allowanceKey(workspaceId, FOLDER_TIER_KEY, FOLDER_TIER_URL)
}

/**
 * The scope an assistant folder grant is covered, counted against the ceiling and keyed under: the one definition both tiers,
 * their allowance keys and the stale-row report use for a grant, so a grant never answers for a workspace or for another grant.
 */
export function folderGrantScope(grant: string): string {
    return `grant:${grant}`
}

/** The right a change of this op needs; kept equal to `folderWriteRightOf` so this module keeps only type imports from the folder modules. */
export function folderTierRightOf(op: FolderBinding['op']): FolderRight {
    switch (op) {
        case 'create':
            return 'create'
        case 'replace':
            return 'modify'
        case 'move':
            return 'move'
        default:
            return 'delete'
    }
}

/**
 * What a grant's saved "always" of one slot is worth for this call, read from the native list: `active` covers, `stale` is a
 * delete slot stamped under another turn-on of the delete switch and covers nothing, `none` is no saved approval. Only the
 * row of this very grant and subject, in state `ok`, with the right the change needs and neither side Once, can hold one.
 */
export function grantAlwaysState(view: FolderGrantView | undefined, entry: ToolLoopGrantEntry, slot: 'changes' | 'delete', right: FolderRight, epoch: string | null): 'active' | 'stale' | 'none' {
    if (view === undefined || view.subject.kind !== entry.sub.kind || view.subject.id !== entry.sub.id) {
        return 'none'
    }
    if (view.duration === 'once' || entry.duration === 'once' || view.state !== 'ok' || !view.rights.includes(right)) {
        return 'none'
    }
    if (slot === 'changes') {
        return view.always.changes ? 'active' : 'none'
    }
    if (view.always.delete === null) {
        return 'none'
    }
    return view.always.delete === epoch ? 'active' : 'stale'
}

/** The extensions of a runnable name, lower case: programs and installers, scripts, shortcuts and the script hosts of Windows. */
export const RUNNABLE_EXTENSIONS: ReadonlySet<string> = new Set([
    '.exe', '.com', '.scr', '.pif', '.msi', '.msp', '.msix', '.appx', '.appxbundle', '.cpl', '.dll', '.sys', '.jar', '.apk', '.app',
    '.dmg', '.pkg', '.deb', '.rpm', '.appimage', '.run',
    '.bat', '.cmd', '.ps1', '.psm1', '.psd1', '.ps1xml', '.vbs', '.vbe', '.js', '.jse', '.mjs', '.cjs', '.wsf', '.wsh', '.hta', '.sh',
    '.bash', '.zsh', '.fish', '.ksh', '.csh', '.py', '.pyw', '.pyz', '.rb', '.pl', '.php', '.lua', '.command', '.reg', '.inf', '.scf',
    '.msc', '.application',
    '.lnk', '.url', '.desktop', '.webloc', '.appref-ms', '.website',
    '.ws', '.wsc', '.sct', '.vb', '.msh', '.jnlp', '.xll',
])

function leafOf(rel: string): string {
    return rel.slice(rel.lastIndexOf('/') + 1)
}

/**
 * Whether a change names or makes something a machine can run, so it keeps its card whatever else is allowed: a leaf of the
 * change (the source and the destination of a move) ends with a listed extension, with trailing dots and spaces dropped and
 * case folded; a leaf holds `:`; the file the change replaces has an execute bit; or the bytes it writes start with `#!`.
 * The bytes rule reads only what a write or edit carries: a move changes no content, so moving a file that starts with `#!`
 * is not made runnable by the move, while its name and its execute bit are still judged.
 */
export function folderRunnable(binding: FolderBinding): boolean {
    for (const rel of binding.rels) {
        const leaf = leafOf(rel)
        if (leaf.includes(':')) {
            return true
        }
        const folded = leaf.toLowerCase().replace(/[. ]+$/, '')
        const dot = folded.lastIndexOf('.')
        if (dot >= 0 && RUNNABLE_EXTENSIONS.has(folded.slice(dot))) {
            return true
        }
    }
    if (binding.preMode !== undefined && binding.preMode !== null && (binding.preMode & 0o111) !== 0) {
        return true
    }
    const bytes = binding.afterBytes
    return bytes !== null && bytes.length >= 2 && bytes[0] === 0x23 && bytes[1] === 0x21
}

/**
 * Whether the run's authority ceiling lets the call be covered or offered. Unset, everything is allowed. A ceiling can only
 * remove a cover or an offer: a false answer, or a throw, is a no, and a true answer adds nothing.
 */
export function ceilingAllows(state: ToolLoopState | undefined, request: { cap: CapabilityClass, url: string, ws: string, change?: UnattendedFolderChange }): boolean {
    // Read from the turn's root, so a sub-task is held to the ceiling of its run.
    const ceiling = state === undefined ? undefined : rootOf(state).authorityCeiling
    if (ceiling === undefined) {
        return true
    }
    try {
        return ceiling(request) === true
    } catch {
        return false
    }
}

/**
 * Whether a change may be covered or offered by the tier: the workspace's own folder, a call of the tier's own class (an
 * instruction file is escalated and never covered), an Undo copy kept, nothing runnable, and the ceiling's yes. An assistant
 * folder grant also needs a grant that is not Once and holds the right the change needs; its ceiling is asked for the grant's scope.
 */
export function folderTierEligible(target: FolderTarget, cap: CapabilityClass, base: CapabilityClass, binding: FolderBinding, toolLoop: ToolLoopState | undefined): boolean {
    if (target.kind === 'grant') {
        return cap === FOLDER_TIER_KEY
            && base === FOLDER_TIER_KEY
            && target.entry.duration !== 'once'
            && target.entry.rights.includes(folderTierRightOf(binding.op))
            && binding.undo === 'keep'
            && !folderRunnable(binding)
            && ceilingAllows(toolLoop, { cap, url: FOLDER_TIER_URL, ws: folderGrantScope(target.entry.grant), change: binding })
    }
    return target.kind === 'root'
        && cap === FOLDER_TIER_KEY
        && base === FOLDER_TIER_KEY
        && binding.undo === 'keep'
        && !folderRunnable(binding)
        && ceilingAllows(toolLoop, { cap, url: FOLDER_TIER_URL, ws: target.folder.workspaceId, change: binding })
}

/**
 * The covers each reply has used (file changes and deletes share it), keyed by the reply's own state: a new reply starts at none and nothing resets or refunds a
 * count. Ending the permission held for the reply (the chip's End or a revoke) ends the covers but does not reset the count.
 */
const covers = new WeakMap<ToolLoopState, number>()

/**
 * Takes one cover of the reply's count when it has room. The check and the increment are one synchronous step, so calls that
 * run at the same time cannot pass the limit together. A taken cover is never given back, even when the change then fails.
 */
export function reserveFolderCover(state: ToolLoopState, limit: number): boolean {
    // Counted on the turn's root: a reply and its sub-tasks share one limit.
    const root = rootOf(state)
    const used = covers.get(root) ?? 0
    if (used >= limit) {
        return false
    }
    covers.set(root, used + 1)
    return true
}

/** The covers this reply has used so far. */
export function folderCoversUsed(state: ToolLoopState): number {
    return covers.get(rootOf(state)) ?? 0
}

/** Starts a reply that goes on with the covers its earlier parts used. It only raises the count, so it never gives a cover back. */
export function seedFolderCovers(state: ToolLoopState, used: number): void {
    covers.set(rootOf(state), Math.max(folderCoversUsed(state), used))
}

/** The per-reply limit as a stored value reads: a whole number clamped to the range, and the default for anything else. */
export function folderChangeLimitOf(value: unknown): number {
    if (typeof value !== 'number' || !Number.isFinite(value)) {
        return FOLDER_CHANGE_LIMIT_DEFAULT
    }
    return Math.min(FOLDER_CHANGE_LIMIT_MAX, Math.max(FOLDER_CHANGE_LIMIT_MIN, Math.trunc(value)))
}

async function getAppStore() {
    return (await import('src/ts/storage/store/appStore')).getAppStore()
}

/** The limit as the byte store holds it now: the default when the file is absent, unreadable or not `{v:1, limit}`. Never throws. */
export async function readFolderChangeLimit(): Promise<number> {
    try {
        const { bytes } = await (await getAppStore()).read(FOLDER_CHANGE_LIMIT_KEY)
        if (bytes === null) {
            return FOLDER_CHANGE_LIMIT_DEFAULT
        }
        const data: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes))
        if (typeof data !== 'object' || data === null || (data as { v?: unknown }).v !== 1) {
            return FOLDER_CHANGE_LIMIT_DEFAULT
        }
        return folderChangeLimitOf((data as { limit?: unknown }).limit)
    } catch {
        return FOLDER_CHANGE_LIMIT_DEFAULT
    }
}

/** Saves the limit, clamped to the range; false when it could not be written. Never throws. */
export async function writeFolderChangeLimit(limit: number): Promise<boolean> {
    try {
        const bytes = new TextEncoder().encode(JSON.stringify({ v: 1, limit: folderChangeLimitOf(limit) }))
        await (await getAppStore()).write(FOLDER_CHANGE_LIMIT_KEY, bytes, 'unconditional')
        return true
    } catch (error) {
        console.error('Folder: Failed to save the file change limit:', error)
        return false
    }
}
