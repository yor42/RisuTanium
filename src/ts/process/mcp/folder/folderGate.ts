import type { ToolLoopFolder, ToolLoopState } from '../../request/toolLoop'
import { WORKSPACE_DENY_PATH_ARGS } from '../toolPathArgs'
import type { FolderAddress, FolderBackend, FolderCode } from './folderBackend'
import {
    FOLDER_BINARY_TEXT, FOLDER_CASE_ONLY_RENAME_TEXT, FOLDER_DESTINATION_EXISTS_TEXT, FOLDER_TOO_LARGE_TEXT, folderAddressOf, folderArgsJson, folderArgString, folderChangedKey,
    folderGrantUndoMode, folderPathArg, folderPathClosed, noteFolderChanged, type FolderBinding, type FolderPreview, type FolderTarget,
} from './folderApproval'
import type { PreText } from './folderDiff'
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

/** The directory part of a normalized relative path (`''` for the root). */
function dirPartOf(rel: string): string {
    const at = rel.lastIndexOf('/')
    return at < 0 ? '' : rel.slice(0, at)
}

/** Whether the workspace's saved consent names exactly the canon this run holds. False while a restore holds the seal. */
export async function folderConsentHolds(folder: ToolLoopFolder): Promise<boolean> {
    const { hasFolderConsent } = await import('./folderConsent')
    return await hasFolderConsent(folder.workspaceId, folder.canon)
}

/**
 * Whether the folder a call acts on may be used right now. A workspace folder is held to its saved consent. A grant is held to
 * its subject (`folderGrantSubjectHolds`: false while a restore or import clear holds the seal, and for an assistant that
 * accepts no work); a failure to load that rule counts as false. The grant rule loads on first use, like the consent.
 */
export async function folderTargetHolds(target: FolderTarget): Promise<boolean> {
    if (target.kind === 'root') {
        return await folderConsentHolds(target.folder)
    }
    try {
        const { folderGrantSubjectHolds } = await import('./folderGrants')
        return folderGrantSubjectHolds(target.entry.sub)
    } catch {
        return false
    }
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
        const paths = spec.keys.map((key) => folderPathArg(args, key, spec.optional))
        if (paths.some((path) => path === null)) {
            return true
        }
        const [rel, to] = paths as string[]
        return floorRefuses(op, rel, to)
    } catch {
        return true
    }
}

/** The most a write or edit target, and the text written to it, may be. */
const PREVIEW_TEXT_MAX = 5 * 1024 * 1024

function jsonError(error: string, code?: string): string {
    return JSON.stringify(code === undefined ? { error } : { error, code })
}

function codeStop(code: FolderCode): FolderPreview {
    return { ok: false, stop: code === 'changed' ? { kind: 'changed' } : { kind: 'code', code } }
}

function errorStop(text: string): FolderPreview {
    return { ok: false, stop: { kind: 'error', text } }
}

type ReadBytes = { ok: true, bytes: Uint8Array } | { ok: false, preview: FolderPreview }

/**
 * Reads one file's bytes, at most `limit`, and holds them to the hash the preview took: the bytes' own sha256 is computed
 * here, so a header that vouches for other bytes cannot pass. A difference is the file changing under the read.
 */
async function readHashed(backend: FolderBackend, at: string | FolderAddress, rel: string, hash: string, limit: number): Promise<ReadBytes> {
    const read = await backend.readMany(at, [rel], { perFile: limit, total: limit })
    if (read.ok === false) {
        return { ok: false, preview: codeStop(read.code) }
    }
    const file = read.files[0]
    if (file === undefined || file.rel !== rel) {
        return { ok: false, preview: codeStop('unverifiable') }
    }
    if (file.ok === false) {
        return { ok: false, preview: codeStop(file.code) }
    }
    const { sha256Hex } = await import('../../../assetHash')
    if (await sha256Hex(file.bytes) !== hash) {
        return { ok: false, preview: { ok: false, stop: { kind: 'changed' } } }
    }
    return { ok: true, bytes: file.bytes }
}

/**
 * Step 11 of the tool gate for a folder write (#1269, T6-4): reads the file, works out the bytes the write will carry, builds
 * the card from them and the binding that holds the write to them. It runs on `snapshot`, the arguments as the gate
 * classified them, parsed once; the live `args` are compared with the snapshot at the start and again right before it
 * answers, so a call whose arguments moved is never previewed, carded or bound. `judgePaths` re-applies the floor and the
 * deny-path rules to the parsed value. It reads the folder and the journal's status only: it takes no lock and writes nothing.
 * A refusal comes back as a stop for the gate to turn into the call's decision. Never throws.
 */
export async function previewFolderWrite(
    name: string,
    snapshot: string,
    args: unknown,
    target: FolderTarget,
    judgePaths: (parsed: unknown) => boolean,
    toolLoop?: ToolLoopState,
): Promise<FolderPreview> {
    try {
        // The path the reply's changed-file refusals are counted on (G12): the first path of the call, as the floor reads it, in
        // the target's own ledger key. A path that is already closed is refused before the file is read; a preview that finds the
        // file changed counts one.
        const rel = changedKey(name, snapshot)
        const key = rel === null ? null : folderChangedKey(target, rel)
        if (key !== null && folderPathClosed(toolLoop, key)) {
            return { ok: false, stop: { kind: 'closed' } }
        }
        const preview = await previewWrite(name, snapshot, args, target, judgePaths)
        if (key !== null && preview.ok === false && preview.stop.kind === 'changed') {
            noteFolderChanged(toolLoop, key)
        }
        return preview
    } catch (error) {
        console.error('Folder: Failed to preview a folder write:', error)
        return codeStop('io')
    }
}

/** The normalized first path a folder write names, or null when the snapshot does not parse or the path does not normalize. */
function changedKey(name: string, snapshot: string): string | null {
    try {
        const spec = Object.hasOwn(WORKSPACE_DENY_PATH_ARGS, name) ? WORKSPACE_DENY_PATH_ARGS[name] : undefined
        return spec === undefined ? null : folderPathArg(JSON.parse(snapshot), spec.keys[0], false)
    } catch {
        return null
    }
}

async function previewWrite(
    name: string,
    snapshot: string,
    args: unknown,
    target: FolderTarget,
    judgePaths: (parsed: unknown) => boolean,
): Promise<FolderPreview> {
    const argsChanged: FolderPreview = { ok: false, stop: { kind: 'args-changed' } }
    const unchanged = (): boolean => folderArgsJson(args) === snapshot
    if (!unchanged()) {
        return argsChanged
    }
    let parsed: unknown
    try {
        parsed = JSON.parse(snapshot)
    } catch {
        return argsChanged
    }
    const spec = Object.hasOwn(WORKSPACE_DENY_PATH_ARGS, name) ? WORKSPACE_DENY_PATH_ARGS[name] : undefined
    const rels = spec === undefined ? [] : spec.keys.map((key) => folderPathArg(parsed, key, false))
    if (spec === undefined || rels.some((rel) => rel === null) || judgePaths(parsed)) {
        return codeStop('floor')
    }
    const [rel, to] = rels as string[]
    const at = folderAddressOf(target)
    const [{ createFolderBackend }, undoModule, { buildFolderCard, editBytes, readPreText, writeBytes }] = await Promise.all([
        import('./folderBackend'),
        import('./folderUndo'),
        import('./folderDiff'),
    ])
    // The grant rule loads before the first native call; the card is gated on it again after the last one (below).
    const grantHolds = target.kind === 'grant' ? (await import('./folderGrants')).folderGrantSubjectHolds : null
    const backend = createFolderBackend()
    const copyMax = undoModule.FOLDER_UNDO_BLOB_MAX
    const inPlaceRoot = target.kind === 'root' && target.folder.canon.startsWith('saf:')
    let op: FolderBinding['op']
    let preHash = 'absent'
    let preImage: Uint8Array | null = new Uint8Array(0)
    let preSize: number | null = null
    let preMode: number | null = null
    let afterBytes: Uint8Array | null = null
    let replacements: number | null = null
    let noCopy = false

    if (name === 'folder_write' || name === 'folder_edit') {
        const edit = name === 'folder_edit'
        const text = folderArgString(parsed, 'text')
        const oldText = folderArgString(parsed, 'old_text')
        const newText = folderArgString(parsed, 'new_text')
        if (!edit && text === undefined) {
            return errorStop(jsonError('"text" must be a string.'))
        }
        if (edit && (oldText === undefined || oldText === '' || newText === undefined)) {
            return errorStop(jsonError('"old_text" must be a non-empty string and "new_text" a string.'))
        }
        const hashed = await backend.hash(at, rel)
        if (hashed.ok === false && (edit || hashed.code !== 'not-found')) {
            return codeStop(hashed.code)
        }
        // A grant that lacks the right this write needs is refused before the file's content is read or a card is shown.
        if (target.kind === 'grant' && !target.entry.rights.includes(hashed.ok === true ? 'modify' : 'create')) {
            return codeStop('no-right')
        }
        let pre: PreText | null = null
        if (hashed.ok === true) {
            if (hashed.size > PREVIEW_TEXT_MAX) {
                return errorStop(FOLDER_TOO_LARGE_TEXT)
            }
            const read = await readHashed(backend, at, rel, hashed.hash, PREVIEW_TEXT_MAX)
            if (read.ok === false) {
                return read.preview
            }
            pre = readPreText(read.bytes)
            if (pre === null) {
                return errorStop(FOLDER_BINARY_TEXT)
            }
            preHash = hashed.hash
            preImage = read.bytes
        }
        if (edit) {
            if (pre === null) {
                return codeStop('not-found')
            }
            const replaceAll = (parsed as Record<string, unknown>).replace_all === true
            const plan = editBytes(pre, oldText as string, newText as string, replaceAll)
            if (plan.ok === false) {
                return errorStop(plan.code === 'no-match'
                    ? jsonError(`"old_text" was not found in "${rel}".`, 'no-match')
                    : jsonError(`"old_text" matches ${plan.matches} times in "${rel}"; make it unique or set replace_all.`, 'ambiguous-match'))
            }
            afterBytes = plan.bytes
            replacements = plan.replacements
        } else {
            afterBytes = writeBytes(pre, text as string)
        }
        if (afterBytes.length > PREVIEW_TEXT_MAX) {
            return errorStop(FOLDER_TOO_LARGE_TEXT)
        }
        if (readPreText(afterBytes) === null) {
            return errorStop(FOLDER_BINARY_TEXT)
        }
        op = hashed.ok === true ? 'replace' : 'create'
        preSize = hashed.ok === true ? hashed.size : null
        preMode = hashed.ok === true ? hashed.mode : null
    } else {
        op = name === 'folder_delete' ? 'delete' : 'move'
        const hashed = await backend.hash(at, rel)
        if (hashed.ok === false) {
            return codeStop(hashed.code)
        }
        preHash = hashed.hash
        preSize = hashed.size
        preMode = hashed.mode
        if (hashed.size <= copyMax) {
            const read = await readHashed(backend, at, rel, hashed.hash, copyMax)
            if (read.ok === false) {
                return read.preview
            }
            preImage = read.bytes
        } else {
            preImage = null
            noCopy = true
        }
        if (op === 'move') {
            // A phone folder cannot rename within one directory by letter case alone, and its read path hashes a case variant as
            // not-found, so the shape is detected here, before the destination hash and before any card.
            if (inPlaceRoot && to !== undefined && to !== rel && dirPartOf(to) === dirPartOf(rel) && to.toLowerCase() === rel.toLowerCase()) {
                return errorStop(FOLDER_CASE_ONLY_RENAME_TEXT)
            }
            const destination = await backend.hash(at, to)
            if (destination.ok === true || (destination.ok === false && destination.code === 'not-exact')) {
                return errorStop(FOLDER_DESTINATION_EXISTS_TEXT)
            }
            if (destination.code !== 'not-found') {
                return codeStop(destination.code)
            }
        }
    }

    // The journal is read for both target kinds: a Session or Remembered grant's change is journaled like a workspace's, a Once one never.
    const status = await undoModule.folderJournalStatus()
    const journalMode = status === 'disabled' ? 'off' : noCopy ? 'no-copy' : 'keep'
    const binding: FolderBinding = {
        tool: name,
        op,
        rels: to === undefined ? [rel] : [rel, to],
        rootKey: target.kind === 'root' ? await undoModule.folderRootKey(target.folder.canon) : target.entry.rootKey,
        alias: target.kind === 'root' ? null : target.entry.alias,
        handle: target.kind === 'root' ? null : target.entry.handle,
        argsJson: snapshot,
        preHash,
        preImage,
        preSize,
        preMode,
        afterBytes,
        undo: target.kind === 'grant' ? folderGrantUndoMode(target.entry.duration, journalMode) : journalMode,
        inPlaceRoot,
        replacements,
    }
    const card = await buildFolderCard(binding)
    if (!unchanged()) {
        return argsChanged
    }
    // The last statement before the card: a grant whose subject stopped holding during the preview (a delete, a restore or an
    // import clear) gets no card and no binding. The gate awaits nothing between this return and the question.
    if (target.kind === 'grant' && grantHolds !== null && !grantHolds(target.entry.sub)) {
        return codeStop('grant-expired')
    }
    return { ok: true, card, binding, parsed }
}

/**
 * `grant-ended` is a grant handle the page no longer holds or whose grant ended or changed: the call is refused as "folder
 * access changed". `folder-missing` says the folder is gone; `folder-unopened` says the folder is consented but the check gave
 * no usable answer. Both refuse the call.
 */
export type FolderRootCheck = 'ok' | 'no-folder' | 'folder-missing' | 'folder-unopened' | 'sync-folder' | 'grant-ended'

/** The codes that say the folder itself is gone; any other failure says only that it could not be opened. */
const FOLDER_GONE_CODES: readonly FolderCode[] = ['root-missing', 'identity-changed']

function unusableRoot(code: FolderCode): FolderRootCheck {
    return FOLDER_GONE_CODES.includes(code) ? 'folder-missing' : 'folder-unopened'
}

/**
 * Asks the native side whether the run's root is still consented and present. Only `not-consented` is `no-folder` and only
 * `sync-folder` (a root that is, or is inside, the sync folder) is `sync-folder`; a gone root is `folder-missing`; any other
 * failure and a reply that is not a plain ok (a rejection, a malformed answer) are `folder-unopened`, so an answer this code
 * cannot read never lets a call through.
 */
export async function folderRootCheck(folder: ToolLoopFolder): Promise<FolderRootCheck> {
    try {
        const { createFolderBackend } = await import('./folderBackend')
        const result = await createFolderBackend().checkRoot(folder.canon)
        if (result.ok === false) {
            return result.code === 'not-consented' ? 'no-folder' : result.code === 'sync-folder' ? 'sync-folder' : unusableRoot(result.code)
        }
        return 'ok'
    } catch {
        return 'folder-unopened'
    }
}

/**
 * The root check of the folder a call acts on. A workspace folder is checked as `folderRootCheck` does. A grant is checked by
 * its handle: a handle the page no longer holds and a grant that ended are `grant-ended`, and a consent the device no longer
 * holds is `no-folder`; a grant whose folder is, or is inside, the sync folder is `sync-folder`; a gone folder is
 * `folder-missing`; every other failure and any reply that is not a plain ok (a rejection, a malformed answer) is
 * `folder-unopened`.
 */
export async function folderTargetCheck(target: FolderTarget): Promise<FolderRootCheck> {
    if (target.kind === 'root') {
        return await folderRootCheck(target.folder)
    }
    try {
        const { createFolderBackend } = await import('./folderBackend')
        const result = await createFolderBackend().checkRoot({ handle: target.entry.handle })
        if (result.ok === false) {
            if (result.code === 'sync-folder') {
                return 'sync-folder'
            }
            if (result.code === 'bad-handle' || result.code === 'grant-expired') {
                return 'grant-ended'
            }
            return result.code === 'not-consented' ? 'no-folder' : unusableRoot(result.code)
        }
        return 'ok'
    } catch {
        return 'folder-unopened'
    }
}
