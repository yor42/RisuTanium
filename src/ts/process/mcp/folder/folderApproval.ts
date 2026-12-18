import type { RPCToolCallContent } from '../mcplib'
import {
    denyListedToolContent, FOLDER_NO_EXACT_FILE_TEXT, folderMissingToolContent, refusedToolContent, type StepTag, type ToolLoopState,
} from '../../request/toolLoop'
import { normalizeWorkspacePath } from '../../utility/workspace/paths'
import type { ToolApprovalFolderCard } from '../../../alert'
import type { FolderCode } from './folderBackend'

/**
 * The approval of a folder write (#1269, T6-4): the arguments snapshot the gate judged, the bytes the card showed, and the
 * one record that lets the folder client write exactly those bytes. A leaf module: the gate and the client both import it,
 * so it loads nothing of the undo journal or the native backend.
 */

/** The folder tools that change the folder; the gate previews and binds exactly these. */
export const FOLDER_WRITE_NAMES: ReadonlySet<string> = new Set(['folder_write', 'folder_edit', 'folder_move', 'folder_delete'])

/**
 * The arguments as JSON, or null when they cannot be serialized (a throwing accessor, a cycle, a value with no JSON form).
 * The gate and the client compare this value, so both read the arguments in exactly the same way.
 */
export function folderArgsJson(args: unknown): string | null {
    try {
        const json = JSON.stringify(args)
        return typeof json === 'string' ? json : null
    } catch {
        return null
    }
}

/** A string argument, or `undefined` when the arguments are not an object or the value is not a string. */
export function folderArgString(args: unknown, key: string): string | undefined {
    const value = args && typeof args === 'object' ? (args as Record<string, unknown>)[key] : undefined
    return typeof value === 'string' ? value : undefined
}

/**
 * A path argument as the folder tools read it, for the gate and the client alike, so the path the gate judged is the path
 * sent. A required path that is missing, not a string or refused by the normalizer is `null`; an optional one that is left
 * out, not a string, `''`, `'.'` or only slashes is the root (`''`), and one that does not normalize is `null`.
 */
export function folderPathArg(args: unknown, key: string, optional: boolean): string | null {
    const value = folderArgString(args, key)
    if (value === undefined) {
        return optional ? '' : null
    }
    const raw = optional ? value.replace(/\/+$/, '') : value
    if (optional && (raw === '' || raw === '.')) {
        return ''
    }
    const normalized = normalizeWorkspacePath(raw)
    return normalized.ok ? normalized.path : null
}

/** What the journal does with the write: keep a copy for Undo, record the entry without one, or record nothing. */
export type FolderUndoMode = 'keep' | 'no-copy' | 'off'

/**
 * Everything one approved folder write is held to. `rels` are the normalized paths the gate judged (`from` then `to` for a
 * move); `preImage` is the file's bytes when they were read (empty for a create, null when the file is over the copy limit),
 * and `afterBytes` the bytes of a create or replace. The client writes these bytes and never reads the live arguments for content.
 */
export type FolderBinding = {
    readonly tool: string
    readonly op: 'create' | 'replace' | 'delete' | 'move'
    readonly rels: readonly string[]
    readonly rootKey: string
    readonly argsJson: string
    /** `absent` for a create, otherwise the sha256 of `preImage` or, with no `preImage`, of the file as the preview hashed it. */
    readonly preHash: string
    readonly preImage: Uint8Array | null
    readonly preSize: number | null
    readonly afterBytes: Uint8Array | null
    readonly undo: FolderUndoMode
    /** The matches an edit replaces; null for every other tool. */
    readonly replacements: number | null
}

const approvals = new WeakMap<object, FolderBinding>()

/** Called by the gate only, when the user said yes to this call. Ignores arguments that are not an object. */
export function recordFolderApproval(args: unknown, binding: FolderBinding): void {
    if (typeof args === 'object' && args !== null) {
        approvals.set(args, binding)
    }
}

/** The binding of this arguments object, read and deleted: one approval serves one call. Null when there is none. */
export function takeFolderAuthority(args: unknown): FolderBinding | null {
    if (typeof args !== 'object' || args === null) {
        return null
    }
    const binding = approvals.get(args)
    approvals.delete(args)
    return binding ?? null
}

/**
 * The most refusals for a changed file one path gets in one reply (G12, #1916). Both the preview that saw the file change
 * while it was read and the write that found it changed after the approval count; the next call for that path is then
 * refused without a read and without a card. Other paths and later replies are not affected.
 */
export const FOLDER_CHANGED_CAP = 3

/** The model's answer once a path has used its `FOLDER_CHANGED_CAP` refusals; the code is distinct from every other refusal. */
export const FOLDER_PATH_CLOSED_TEXT = JSON.stringify({
    error: 'This file kept changing during this reply, so it is closed for the rest of the reply; nothing was written. Tell the user, or work on another file.',
    code: 'path-closed',
})

function changeLedger(toolLoop: ToolLoopState | undefined): Map<string, number> | null {
    if (toolLoop === undefined) {
        return null
    }
    toolLoop.folderChanged ??= new Map()
    return toolLoop.folderChanged
}

/** Whether `rel` has used up its changed-file refusals in this reply. A call with no reply state is never closed. */
export function folderPathClosed(toolLoop: ToolLoopState | undefined, rel: string): boolean {
    return (changeLedger(toolLoop)?.get(rel) ?? 0) >= FOLDER_CHANGED_CAP
}

/** Counts one changed-file refusal of `rel` in this reply. */
export function noteFolderChanged(toolLoop: ToolLoopState | undefined, rel: string): void {
    const ledger = changeLedger(toolLoop)
    ledger?.set(rel, (ledger.get(rel) ?? 0) + 1)
}

/** Why a preview ended with no card; the gate turns it into the call's decision. */
export type FolderPreviewStop =
    | { kind: 'args-changed' }
    /** The file differed from its hash while it was read: nothing was written, the model may call again. */
    | { kind: 'changed' }
    /** The path already had `FOLDER_CHANGED_CAP` changed-file refusals in this reply: nothing was read. */
    | { kind: 'closed' }
    | { kind: 'code', code: FolderCode }
    /** A refusal the model is told in these words, with no log entry (bad arguments, a missing match, a size limit). */
    | { kind: 'error', text: string }

export type FolderPreview =
    | { ok: true, card: ToolApprovalFolderCard, binding: FolderBinding, parsed: unknown }
    | { ok: false, stop: FolderPreviewStop }

// ---- model texts ----

export const FOLDER_CHANGED_TEXT = 'The file changed after the approval; nothing was written. Call the tool again.'
export const FOLDER_PREVIEW_CHANGED_TEXT = 'The file changed while it was being read; nothing was written. Call the tool again.'
export function folderArgsChangedText(name: string): string {
    return `Tool ${name} was not run: its arguments changed while it was being checked.`
}
export const FOLDER_IN_USE_TEXT = 'The file is in use by another program; nothing was written.'
export const FOLDER_READ_ONLY_TEXT = 'The file is read-only; nothing was written.'
export const FOLDER_UNSUPPORTED_FS_TEXT = "This folder's file system cannot replace files safely; nothing was written."
export const FOLDER_UNVERIFIABLE_WRITE_TEXT = 'The file could not be checked safely; nothing was done.'
export const FOLDER_IO_WRITE_TEXT = 'The file could not be written; nothing was changed.'
export const FOLDER_NOT_ALLOWED_TEXT = 'This folder access does not allow that; nothing was done.'
export const FOLDER_COPY_FAILED_TEXT = 'A copy of the file for Undo could not be saved, so nothing was written.'
export const FOLDER_UNKNOWN_TEXT = 'The folder did not answer, so the file may or may not have changed. Read it before trying again.'
export const FOLDER_DESTINATION_EXISTS_TEXT = 'A file already exists at the destination; nothing was moved.'
export const FOLDER_TOO_LARGE_TEXT = JSON.stringify({ error: 'The file is too large to change.', code: 'too-large' })
export const FOLDER_BINARY_TEXT = JSON.stringify({ error: 'The file is not text.', code: 'binary' })

export function folderPlainContent(text: string): RPCToolCallContent[] {
    return [{ type: 'text', text }]
}

const plain = folderPlainContent

/**
 * The answer to the codes the read and the write path tell the model alike: a missing name and a name that differs only in
 * case or form read alike, a link, floor or invalid name reads like a deny rule, a missing root is a missing folder, and a
 * consent the device no longer holds is no folder. A handle the page no longer holds, or whose grant ended, is no folder; a
 * right the access lacks or a once-use already spent is told as not allowed; a grant whose folder was replaced is a missing
 * folder. `null` for every other code, which each path words for itself.
 */
export function folderSharedCodeContent(name: string, code: FolderCode): RPCToolCallContent[] | null {
    switch (code) {
        case 'not-found':
        case 'not-exact':
            return plain(FOLDER_NO_EXACT_FILE_TEXT)
        case 'link':
        case 'floor':
        case 'invalid':
            return denyListedToolContent(name)
        case 'root-missing':
        case 'identity-changed':
            return folderMissingToolContent(name)
        case 'not-consented':
        case 'folder-unsupported':
        case 'bad-handle':
        case 'grant-expired':
            return refusedToolContent(name)
        case 'no-right':
        case 'once-used':
            return plain(FOLDER_NOT_ALLOWED_TEXT)
        default:
            return null
    }
}

/**
 * How a call ended when the native side answered a coded refusal (MC-9284, Q2): a link, floor or invalid name is a floor
 * refusal, a missing root is a missing folder, a consent the device no longer holds is no folder, and `changed` is a refusal
 * with no reason that never counts toward the run's error cap. Every grant-era code is a refusal too and never counts toward
 * the cap: a handle that is gone or ended is no folder, a missing right or a spent once-use is a floor refusal, a replaced
 * folder is a missing folder, and the codes only a pick, create or run open answer carry no reason. Every other code is a
 * failed call.
 */
export function folderCodeTag(code: FolderCode): StepTag {
    switch (code) {
        case 'link':
        case 'floor':
        case 'invalid':
        case 'no-right':
        case 'once-used':
            return { outcome: 'refused', reason: 'floor' }
        case 'root-missing':
        case 'identity-changed':
            return { outcome: 'refused', reason: 'folder-missing' }
        case 'not-consented':
        case 'folder-unsupported':
        case 'bad-handle':
        case 'grant-expired':
            return { outcome: 'refused', reason: 'no-folder' }
        case 'changed':
        case 'claim-gone':
        case 'overlap':
        case 'not-saved':
        case 'run-limit':
        case 'other-share':
        case 'this-pc':
        case 'wsl-folder':
        case 'profile-share':
            return { outcome: 'refused' }
        default:
            return { outcome: 'error' }
    }
}

/** The model's answer to a coded refusal of a folder write or of the preview that precedes it. No text names a path. */
export function folderWriteCodeContent(name: string, code: FolderCode): RPCToolCallContent[] {
    const shared = folderSharedCodeContent(name, code)
    if (shared !== null) {
        return shared
    }
    switch (code) {
        case 'changed':
            return plain(FOLDER_CHANGED_TEXT)
        case 'in-use':
            return plain(FOLDER_IN_USE_TEXT)
        case 'read-only':
            return plain(FOLDER_READ_ONLY_TEXT)
        case 'unsupported-fs':
            return plain(FOLDER_UNSUPPORTED_FS_TEXT)
        case 'unverifiable':
            return plain(FOLDER_UNVERIFIABLE_WRITE_TEXT)
        case 'too-large':
            return plain(FOLDER_TOO_LARGE_TEXT)
        default:
            return plain(FOLDER_IO_WRITE_TEXT)
    }
}
