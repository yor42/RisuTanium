import { normalizeWorkspacePath } from '../utility/workspace/paths'

/**
 * The one table of which workspace tools name a path and by which argument keys. The gate's deny-path rules, the approval
 * log's target and the redacted step summary all read it, so they cannot disagree about what a call names. This leaf module
 * imports nothing but the path normalizer, so the tool loop may import it without pulling in the gate.
 */
export const WORKSPACE_DENY_PATH_ARGS: Readonly<Record<string, { keys: readonly string[], optional: boolean }>> = {
    read_file: { keys: ['path'], optional: false },
    write_file: { keys: ['path'], optional: false },
    edit_file: { keys: ['path'], optional: false },
    delete_file: { keys: ['path'], optional: false },
    move_file: { keys: ['from', 'to'], optional: false },
    list_files: { keys: ['dir'], optional: true },
    search_files: { keys: ['path_prefix'], optional: true },
    folder_read: { keys: ['path'], optional: false },
    folder_write: { keys: ['path'], optional: false },
    folder_edit: { keys: ['path'], optional: false },
    folder_delete: { keys: ['path'], optional: false },
    folder_move: { keys: ['from', 'to'], optional: false },
    folder_list: { keys: ['dir'], optional: true },
    folder_search: { keys: ['path_prefix'], optional: true },
}

/** What a log or a stored step shows for a path the normalizer refuses; never the model's own text. */
export const INVALID_PATH_MARKER = '<invalid path>'

/**
 * The paths of a workspace call that the deny-path rules are matched against. A required path that is missing or not a
 * string is passed as an empty path, which never normalizes, so a workspace with path rules refuses the call. An
 * optional path left out (a listing of the whole workspace) names no path.
 */
export function denyPathArgs(name: string, args: unknown): string[] {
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
 * The normalized workspace-relative path(s) a call of a table tool names, `from -> to` for a move, taken from the same
 * paths the deny rules read. A path the normalizer refuses, or a missing required path, is `INVALID_PATH_MARKER`. Null for a
 * tool outside the table and for a call whose only (optional) path was left out. Never throws.
 */
export function workspacePathTarget(name: string, args: unknown): string | null {
    try {
        const parts = denyPathArgs(name, args).map((raw) => {
            const result = normalizeWorkspacePath(raw)
            return result.ok ? result.path : INVALID_PATH_MARKER
        })
        return parts.length === 0 ? null : parts.join(' -> ')
    } catch {
        return INVALID_PATH_MARKER
    }
}
