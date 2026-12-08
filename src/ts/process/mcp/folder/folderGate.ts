import type { ToolLoopFolder } from '../../request/toolLoop'
import { normalizeWorkspacePath } from '../../utility/workspace/paths'
import { WORKSPACE_DENY_PATH_ARGS } from '../toolPathArgs'
import { floorRefuses, type FolderFloorOp } from './folderFloor'

/**
 * The folder steps of the tool gate (#1269): consent, floor and root check, each judged on values the gate reads itself. The
 * consent and the native backend load on first use, so a gate that never sees a folder call never loads them.
 */

/** The floor operation of each folder tool; a name outside the table is not a folder tool. */
const FOLDER_FLOOR_OPS: Readonly<Record<string, FolderFloorOp>> = {
    folder_read: 'read',
    folder_write: 'write',
    folder_edit: 'write',
    folder_delete: 'delete',
    folder_move: 'move',
    folder_list: 'list',
    folder_search: 'walk',
}

/** Whether the workspace's saved consent names exactly the canon this run holds. False while a restore holds the seal. */
export async function folderConsentHolds(folder: ToolLoopFolder): Promise<boolean> {
    const { hasFolderConsent } = await import('./folderConsent')
    return await hasFolderConsent(folder.workspaceId, folder.canon)
}

/**
 * A path argument as the deny-path rules read it: a required path that is missing, not a string or refused by the
 * normalizer is `null` (the call is refused); an optional one left out, not a string, or naming the root is `''`.
 */
function floorPath(args: unknown, key: string, optional: boolean): string | null {
    const record = args && typeof args === 'object' ? args as Record<string, unknown> : {}
    const value = record[key]
    if (typeof value !== 'string') {
        return optional ? '' : null
    }
    const raw = optional ? value.replace(/\/+$/, '') : value
    if (optional && (raw === '' || raw === '.')) {
        return ''
    }
    const normalized = normalizeWorkspacePath(raw)
    return normalized.ok ? normalized.path : null
}

/**
 * Whether the folder floor refuses the call: a path no folder tool may touch, or one that cannot be judged (a required path
 * that is missing or does not normalize). It reads the arguments only, never the folder, so a name that exists and one that
 * does not are refused alike. A name that is not a folder tool is not refused here. Never throws.
 */
export function folderFloorRefuses(name: string, args: unknown): boolean {
    try {
        const op = Object.hasOwn(FOLDER_FLOOR_OPS, name) ? FOLDER_FLOOR_OPS[name] : undefined
        const spec = Object.hasOwn(WORKSPACE_DENY_PATH_ARGS, name) ? WORKSPACE_DENY_PATH_ARGS[name] : undefined
        if (op === undefined || spec === undefined) {
            return false
        }
        const paths = spec.keys.map((key) => floorPath(args, key, spec.optional))
        if (paths.some((path) => path === null)) {
            return true
        }
        const [rel, to] = paths as string[]
        return floorRefuses(op, rel, to)
    } catch {
        return true
    }
}

export type FolderRootCheck = 'ok' | 'no-folder' | 'folder-missing'

/**
 * Asks the native side whether the run's root is still consented and present. Only `not-consented` is `no-folder`; the root
 * missing, any other failure and a reply that is not a plain ok (a rejection, a malformed answer) are `folder-missing`, so an
 * answer this code cannot read never lets a call through.
 */
export async function folderRootCheck(folder: ToolLoopFolder): Promise<FolderRootCheck> {
    try {
        const { createFolderBackend } = await import('./folderBackend')
        const result = await createFolderBackend().checkRoot(folder.canon)
        if (result.ok === false) {
            return result.code === 'not-consented' ? 'no-folder' : 'folder-missing'
        }
        return 'ok'
    } catch {
        return 'folder-missing'
    }
}
