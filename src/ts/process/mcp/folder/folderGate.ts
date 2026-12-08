import type { ToolLoopFolder } from '../../request/toolLoop'
import { normalizeWorkspacePath } from '../../utility/workspace/paths'
import { WORKSPACE_DENY_PATH_ARGS } from '../toolPathArgs'
import type { FolderBackend, FolderCode } from './folderBackend'
import { FOLDER_BINARY_TEXT, FOLDER_DESTINATION_EXISTS_TEXT, FOLDER_TOO_LARGE_TEXT, folderArgsJson, type FolderBinding, type FolderPreview } from './folderApproval'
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

/** The most a write or edit target, and the text written to it, may be. */
const PREVIEW_TEXT_MAX = 1024 * 1024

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
async function readHashed(backend: FolderBackend, canon: string, rel: string, hash: string, limit: number): Promise<ReadBytes> {
    const read = await backend.readMany(canon, [rel], { perFile: limit, total: limit })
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

function argText(args: unknown, key: string): string | undefined {
    const value = args && typeof args === 'object' ? (args as Record<string, unknown>)[key] : undefined
    return typeof value === 'string' ? value : undefined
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
    folder: ToolLoopFolder,
    judgePaths: (parsed: unknown) => boolean,
): Promise<FolderPreview> {
    try {
        return await previewWrite(name, snapshot, args, folder, judgePaths)
    } catch (error) {
        console.error('Folder: Failed to preview a folder write:', error)
        return codeStop('io')
    }
}

async function previewWrite(
    name: string,
    snapshot: string,
    args: unknown,
    folder: ToolLoopFolder,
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
    const rels = spec === undefined ? [] : spec.keys.map((key) => floorPath(parsed, key, false))
    if (spec === undefined || rels.some((rel) => rel === null) || judgePaths(parsed)) {
        return codeStop('floor')
    }
    const [rel, to] = rels as string[]
    const canon = folder.canon
    const [{ createFolderBackend }, undoModule, { buildFolderCard, editBytes, readPreText, writeBytes }] = await Promise.all([
        import('./folderBackend'),
        import('./folderUndo'),
        import('./folderDiff'),
    ])
    const backend = createFolderBackend()
    const copyMax = undoModule.FOLDER_UNDO_BLOB_MAX
    let op: FolderBinding['op']
    let preHash = 'absent'
    let preImage: Uint8Array | null = new Uint8Array(0)
    let preSize: number | null = null
    let afterBytes: Uint8Array | null = null
    let replacements: number | null = null
    let noCopy = false

    if (name === 'folder_write' || name === 'folder_edit') {
        const edit = name === 'folder_edit'
        const text = argText(parsed, 'text')
        const oldText = argText(parsed, 'old_text')
        const newText = argText(parsed, 'new_text')
        if (!edit && text === undefined) {
            return errorStop(jsonError('"text" must be a string.'))
        }
        if (edit && (oldText === undefined || oldText === '' || newText === undefined)) {
            return errorStop(jsonError('"old_text" must be a non-empty string and "new_text" a string.'))
        }
        const hashed = await backend.hash(canon, rel)
        if (hashed.ok === false && (edit || hashed.code !== 'not-found')) {
            return codeStop(hashed.code)
        }
        let pre: PreText | null = null
        if (hashed.ok === true) {
            if (hashed.size > PREVIEW_TEXT_MAX) {
                return errorStop(FOLDER_TOO_LARGE_TEXT)
            }
            const read = await readHashed(backend, canon, rel, hashed.hash, PREVIEW_TEXT_MAX)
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
    } else {
        op = name === 'folder_delete' ? 'delete' : 'move'
        const hashed = await backend.hash(canon, rel)
        if (hashed.ok === false) {
            return codeStop(hashed.code)
        }
        preHash = hashed.hash
        preSize = hashed.size
        if (hashed.size <= copyMax) {
            const read = await readHashed(backend, canon, rel, hashed.hash, copyMax)
            if (read.ok === false) {
                return read.preview
            }
            preImage = read.bytes
        } else {
            preImage = null
            noCopy = true
        }
        if (op === 'move') {
            const target = await backend.hash(canon, to)
            if (target.ok === true || (target.ok === false && target.code === 'not-exact')) {
                return errorStop(FOLDER_DESTINATION_EXISTS_TEXT)
            }
            if (target.code !== 'not-found') {
                return codeStop(target.code)
            }
        }
    }

    const status = await undoModule.folderJournalStatus()
    const binding: FolderBinding = {
        tool: name,
        op,
        rels: to === undefined ? [rel] : [rel, to],
        rootKey: await undoModule.folderRootKey(canon),
        argsJson: snapshot,
        preHash,
        preImage,
        preSize,
        afterBytes,
        undo: status === 'disabled' ? 'off' : noCopy ? 'no-copy' : 'keep',
        replacements,
    }
    const card = await buildFolderCard(binding)
    if (!unchanged()) {
        return argsChanged
    }
    return { ok: true, card, binding, parsed }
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
