import type { RPCToolCallContent } from '../mcplib'
import {
    denyListedToolContent, FOLDER_NO_EXACT_FILE_TEXT, folderMissingToolContent, refusedToolContent, rootOf, type StepTag, type ToolLoopFolder, type ToolLoopGrantEntry,
    type ToolLoopGrants, type ToolLoopState,
} from '../../request/toolLoop'
import { normalizeWorkspacePath } from '../../utility/workspace/paths'
import type { ToolApprovalFolderCard } from '../../../alert'
import type { FolderAddress, FolderCode } from './folderBackend'
import type { FolderGrantDuration, GrantSubject } from './folderGrants'
import type { FolderRight } from './folderRights'
import type { FolderGrantAudit } from '../toolAudit'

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
    /** The alias and handle of the granted folder the write was approved for; both null on a workspace folder's binding, both set on a grant's. */
    readonly alias: string | null
    readonly handle: string | null
    readonly argsJson: string
    /** `absent` for a create, otherwise the sha256 of `preImage` or, with no `preImage`, of the file as the preview hashed it. */
    readonly preHash: string
    readonly preImage: Uint8Array | null
    readonly preSize: number | null
    /** The permission bits of the file the change replaces or moves, as the preview hashed it; null where the file system has none or the file is new. Read by the gate only. */
    readonly preMode?: number | null
    readonly afterBytes: Uint8Array | null
    readonly undo: FolderUndoMode
    /** The target folder is an Android phone folder (a `saf:` canon), where a write overwrites the file in place. Set by the gate for every op. */
    readonly inPlaceRoot: boolean
    /** The matches an edit replaces; null for every other tool. */
    readonly replacements: number | null
    /** Set only by the gate's auto-create path: the write is an automatic create and the client sends `auto: true` with it. */
    readonly auto?: true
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

// ---- the folder a call acts on ----

/** The key of the alias argument a call names its granted folder by. */
export const FOLDER_GRANT_ARG = 'folder'

/** The one folder a call acts on: the run's workspace folder, or exactly one granted folder of the run. */
export type FolderTarget = { kind: 'root', folder: ToolLoopFolder } | { kind: 'grant', entry: ToolLoopGrantEntry }

/**
 * The subject every entry of the run shares. Null when there are no entries or two entries differ: a native run has one
 * subject, so a mixed run can only come from a producer defect and no call acts under it.
 */
export function folderRunSubjectOf(grants: ToolLoopGrants): GrantSubject | null {
    const first = grants.entries[0]
    if (first === undefined) {
        return null
    }
    return grants.entries.every((entry) => entry.sub.kind === first.sub.kind && entry.sub.id === first.sub.id) ? first.sub : null
}

/**
 * The folder a call acts on, or null when it acts on none and is refused. A run holds a workspace folder or grants, never both
 * (grants set means `grants != null`, whatever its entries hold): both is null, so a workspace input never takes grants. With
 * grants the call must name exactly one entry's alias, exactly (case-sensitive, untrimmed), in a run whose entries share one
 * subject. A workspace folder ignores any alias key. Synchronous, never throws.
 */
export function folderTargetOf(toolLoop: ToolLoopState | undefined, args: unknown): FolderTarget | null {
    if (toolLoop === undefined) {
        return null
    }
    const folder = toolLoop.folder
    const grants = toolLoop.grants
    if (folder && grants != null) {
        return null
    }
    if (folder) {
        return { kind: 'root', folder }
    }
    if (grants == null || folderRunSubjectOf(grants) === null) {
        return null
    }
    const alias = folderArgString(args, FOLDER_GRANT_ARG)
    if (alias === undefined) {
        return null
    }
    const matches = grants.entries.filter((entry) => entry.alias === alias)
    return matches.length === 1 ? { kind: 'grant', entry: matches[0] } : null
}

/**
 * What the approval log is told of a folder decision. Undefined for a run with no grants, so a workspace folder is logged as
 * it always was. In a grant run every audited decision is a grant entry: the resolved entry's fields, or, when the alias did not resolve
 * (or the run is mixed), the run's one subject (null when it has none) and no grant, rights or duration. Never the alias.
 */
export function folderGrantAuditOf(toolLoop: ToolLoopState | undefined, target: FolderTarget | null): FolderGrantAudit | undefined {
    const grants = toolLoop?.grants
    if (grants == null) {
        return undefined
    }
    if (target !== null && target.kind === 'grant') {
        const { entry } = target
        return { subject: entry.sub, grant: entry.grant, rights: entry.rights, duration: entry.duration }
    }
    return { subject: folderRunSubjectOf(grants), grant: null, rights: null, duration: null }
}

/** What every native call of this target is addressed by: the canonical root of a workspace folder, the handle of a grant. */
export function folderAddressOf(target: FolderTarget): string | FolderAddress {
    return target.kind === 'root' ? target.folder.canon : { handle: target.entry.handle }
}

/** The key a changed-file refusal of `rel` is counted on: the path itself for a workspace folder, the alias and path for a grant. */
export function folderChangedKey(target: FolderTarget, rel: string): string {
    return target.kind === 'root' ? rel : JSON.stringify([target.entry.alias, rel])
}

/**
 * Whether a grant's rights allow the tool at all, judged before any native call; mirrors what the native side needs for each
 * command plus the reads the preview makes. A name outside the folder tools is never allowed.
 */
export function folderToolRightsAllow(name: string, rights: readonly FolderRight[]): boolean {
    const has = (right: FolderRight): boolean => rights.includes(right)
    switch (name) {
        case 'folder_list':
            return has('discover')
        case 'folder_read':
            return has('read')
        case 'folder_search':
            return has('discover') && has('read')
        case 'folder_write':
            return has('read') && (has('create') || has('modify'))
        case 'folder_edit':
            return has('read') && has('modify')
        case 'folder_move':
            return has('read') && has('move')
        case 'folder_delete':
            return has('read') && has('delete')
        default:
            return false
    }
}

/** The right a write of this op needs. */
export function folderWriteRightOf(op: FolderBinding['op']): FolderRight {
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

/** The undo mode of a grant's change: a Once change is never journaled and can never be undone; any other follows `journalMode`. */
export function folderGrantUndoMode(duration: FolderGrantDuration, journalMode: FolderUndoMode): FolderUndoMode {
    return duration === 'once' ? 'off' : journalMode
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
    // Kept on the turn's root: a sub-task cannot start the count of a path afresh.
    const root = rootOf(toolLoop)
    root.folderChanged ??= new Map()
    return root.folderChanged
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
/** What the model is told when the native side refused a new file that skipped its card: it asks the user for the rest of the reply. */
export const FOLDER_AUTO_CREATE_REFUSED_TEXT = "This new file needs the user's approval; nothing was written. Call the tool again to ask."
export const FOLDER_IN_USE_TEXT = 'The file is in use by another program; nothing was written.'
export const FOLDER_READ_ONLY_TEXT = 'The file is read-only; nothing was written.'
export const FOLDER_UNSUPPORTED_FS_TEXT = "This folder's file system cannot replace files safely; nothing was written."
export const FOLDER_WORKSPACE_FULL_TEXT = 'The workspace is full (its size or file cap); nothing was written.'
export const FOLDER_UNVERIFIABLE_WRITE_TEXT = 'The file could not be checked safely; nothing was done.'
export const FOLDER_IO_WRITE_TEXT = 'The file could not be written; nothing was changed.'
export const FOLDER_NOT_ALLOWED_TEXT = 'This folder access does not allow that; nothing was done.'
export const FOLDER_SYNC_FOLDER_TEXT = 'This is the folder the app syncs backups to; it cannot be used by tools. Nothing was done.'
export const FOLDER_COPY_FAILED_TEXT = 'A copy of the file for Undo could not be saved, so nothing was written.'
export const FOLDER_UNKNOWN_TEXT = 'The folder did not answer, so the file may or may not have changed. Read it before trying again.'
export const FOLDER_DESTINATION_EXISTS_TEXT = 'A file already exists at the destination; nothing was moved.'
export const FOLDER_CASE_ONLY_RENAME_TEXT = "Renaming only the letter case isn't possible here. Rename through a temporary name."
/** What the model is told of a write that landed but could not be verified; the second sentence is left out when no Undo copy was kept. */
export const FOLDER_UNVERIFIED_TEXT = "The file was written but couldn't be verified."
export const FOLDER_UNVERIFIED_UNDO_TEXT = `${FOLDER_UNVERIFIED_TEXT} Undo can restore the earlier version.`
export const FOLDER_TOO_LARGE_TEXT = JSON.stringify({ error: 'The file is too large to change.', code: 'too-large' })
export const FOLDER_BINARY_TEXT = JSON.stringify({ error: 'The file is not text.', code: 'binary' })

export function folderPlainContent(text: string): RPCToolCallContent[] {
    return [{ type: 'text', text }]
}

const plain = folderPlainContent

/** What the model is told when a granted folder's handle ended or was dropped mid-reply: the call did not run, and the reply goes on without it. */
export function folderChangedContent(name: string): RPCToolCallContent[] {
    return plain(`Tool ${name} was not run: access to that folder changed during this reply. Continue without it.`)
}

/**
 * The answer to the codes the read and the write path tell the model alike: a missing name and a name that differs only in
 * case or form read alike, a link, floor or invalid name reads like a deny rule, a missing root is a missing folder, a root
 * whose access was removed is a folder that can't be opened right now (its files still exist), and a
 * consent the device no longer holds is no folder. A handle the page no longer holds, or whose grant ended, is told as folder
 * access that changed (`folderChangedContent`); a right the access lacks or a once-use already spent is told as not allowed; a
 * grant whose folder was replaced is a missing folder. `null` for every other code, which each path words for itself.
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
        case 'root-revoked':
            return folderMissingToolContent(name, 'folder-unopened')
        case 'not-consented':
        case 'folder-unsupported':
            return refusedToolContent(name)
        case 'bad-handle':
        case 'grant-expired':
            return folderChangedContent(name)
        case 'no-right':
        case 'once-used':
            return plain(FOLDER_NOT_ALLOWED_TEXT)
        case 'sync-folder':
            return plain(FOLDER_SYNC_FOLDER_TEXT)
        default:
            return null
    }
}

/**
 * How a call ended when the native side answered a coded refusal (MC-9284, Q2): a link, floor or invalid name is a floor
 * refusal, a missing root is a missing folder, a consent the device no longer holds is no folder, and `changed` is a refusal
 * with no reason that never counts toward the run's error cap. Every grant-era code is a refusal too and never counts toward
 * the cap: a handle that is gone or ended is a folder whose access changed, a missing right or a spent once-use is a floor
 * refusal, a replaced folder is a missing folder, and the codes only a pick, create or run open answer carry no reason. Every
 * other code is a failed call.
 */
export function folderCodeTag(code: FolderCode): StepTag {
    switch (code) {
        case 'link':
        case 'floor':
        case 'invalid':
        case 'no-right':
        case 'once-used':
        case 'sync-folder':
            return { outcome: 'refused', reason: 'floor' }
        case 'root-missing':
        case 'root-revoked':
        case 'identity-changed':
            return { outcome: 'refused', reason: 'folder-missing' }
        case 'not-consented':
        case 'folder-unsupported':
            return { outcome: 'refused', reason: 'no-folder' }
        case 'bad-handle':
        case 'grant-expired':
            return { outcome: 'refused', reason: 'folder-changed' }
        case 'changed':
        case 'claim-gone':
        case 'overlap':
        case 'not-saved':
        case 'run-limit':
        case 'other-share':
        case 'this-pc':
        case 'wsl-folder':
        case 'profile-share':
        case 'provider-unsupported':
        case 'store-write-failed':
        case 'workspace-full':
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
        case 'workspace-full':
            return plain(FOLDER_WORKSPACE_FULL_TEXT)
        default:
            return plain(FOLDER_IO_WRITE_TEXT)
    }
}
