import type { ToolLoopState } from '../../request/toolLoop'
import { allowanceKey, type AllowanceKey } from '../toolAllowance.svelte'
import type { CapabilityClass } from '../toolCapability'
import type { FolderBinding, FolderTarget } from './folderApproval'

/**
 * The file-changes tier of a workspace folder (#2411): what lets a change that has an Undo copy and is not runnable skip its
 * card, for one reply or from a saved row, up to a count per reply. A leaf module for the gate, the grants store and the
 * settings list; it loads no journal and no native backend.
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
export function ceilingAllows(state: ToolLoopState | undefined, request: { cap: CapabilityClass, url: string, ws: string }): boolean {
    const ceiling = state?.authorityCeiling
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
 * instruction file is escalated and never covered), an Undo copy kept, nothing runnable, and the ceiling's yes.
 */
export function folderTierEligible(target: FolderTarget, cap: CapabilityClass, base: CapabilityClass, binding: FolderBinding, toolLoop: ToolLoopState | undefined): boolean {
    return target.kind === 'root'
        && cap === FOLDER_TIER_KEY
        && base === FOLDER_TIER_KEY
        && binding.undo === 'keep'
        && !folderRunnable(binding)
        && ceilingAllows(toolLoop, { cap, url: FOLDER_TIER_URL, ws: target.folder.workspaceId })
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
    const used = covers.get(state) ?? 0
    if (used >= limit) {
        return false
    }
    covers.set(state, used + 1)
    return true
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
