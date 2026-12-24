import { mintWriteTemp, type FolderCode, type FolderListEntry } from '../../mcp/folder/folderBackend'
import { createNodeFolderBackend, type NodeFolderSource } from '../../mcp/folder/folderBackendNode'
import { nodeWorkspaceCanon } from './nodeWorkspaceAddress'

/**
 * The page side of the workspace files panel of a Node page: list, download and upload over the `fs/*` routes of the folder
 * backend, with no server change. The engine stays the authority for containment, links, caps and the switch; this module only
 * refuses what it can name without a request and maps every answer to one reason. The module imports neither the platform
 * module nor the download helper statically.
 */

/** The size a browser transfer stops at; equal to the engine's write cap and per-file read cap (a test pins both). */
export const WORKSPACE_FILE_MAX = 5 * 1024 * 1024

/** The most entries one listing asks for. */
export const WORKSPACE_LIST_CAP = 500

export type WorkspaceReason =
    | 'too-large' | 'bad-name' | 'exists-folder' | 'link' | 'changed' | 'full' | 'off' | 'read-only' | 'in-use' | 'io'
    | 'case-clash' | 'root-missing' | 'unavailable' | 'gone'

export type WorkspaceStep = 'create' | 'hash' | 'replace' | 'download'

/** The reason of every code the page can see, at the steps that do not override it. A new `FolderCode` fails the type check here. */
const BASE_REASON = {
    'not-consented': 'off',
    'root-missing': 'root-missing',
    'app-data': 'io',
    'drive-root': 'io',
    'profile-root': 'io',
    'floor-dir': 'io',
    unusable: 'io',
    invalid: 'io',
    link: 'link',
    'not-exact': 'case-clash',
    'not-found': 'io',
    floor: 'io',
    changed: 'changed',
    'in-use': 'in-use',
    'read-only': 'read-only',
    'unsupported-fs': 'io',
    unverifiable: 'io',
    'too-large': 'too-large',
    io: 'io',
    'folder-unsupported': 'unavailable',
    'bad-handle': 'io',
    'grant-expired': 'io',
    'no-right': 'io',
    'once-used': 'io',
    'identity-changed': 'io',
    'claim-gone': 'io',
    overlap: 'io',
    'not-saved': 'io',
    'run-limit': 'io',
    'other-share': 'io',
    'this-pc': 'io',
    'wsl-folder': 'io',
    'profile-share': 'io',
    'root-revoked': 'io',
    'provider-unsupported': 'io',
    'store-write-failed': 'io',
    'sync-folder': 'io',
    'workspace-full': 'full',
} as const satisfies Record<FolderCode, WorkspaceReason>

/** The codes that mean something else at one step: `invalid`, `changed` and `not-found` change with the call, and a few cannot occur. */
const STEP_OVERRIDES = {
    create: { invalid: 'bad-name' },
    hash: { invalid: 'exists-folder', 'not-found': 'gone', 'too-large': 'io' },
    replace: { invalid: 'changed' },
    download: { invalid: 'gone', changed: 'gone', 'not-found': 'gone', 'workspace-full': 'io', 'read-only': 'io', 'in-use': 'io' },
} as const satisfies Record<WorkspaceStep, Partial<Record<FolderCode, WorkspaceReason>>>

/** What a refusal at `step` means to the person. */
export function workspaceReason(step: WorkspaceStep, code: FolderCode): WorkspaceReason {
    const overrides: Partial<Record<FolderCode, WorkspaceReason>> = STEP_OVERRIDES[step]
    return overrides[code] ?? BASE_REASON[code]
}

/** A reason after which no further request of the batch can succeed: the batch ends there. */
export function workspaceReasonStops(reason: WorkspaceReason): boolean {
    return reason === 'full' || reason === 'off' || reason === 'root-missing' || reason === 'unavailable'
}

export type WorkspaceListing =
    | { ok: true, entries: FolderListEntry[], truncated: boolean }
    | { ok: false, reason: WorkspaceReason }

export type WorkspaceUploadOutcome =
    | { kind: 'uploaded', name: string, replaced: boolean }
    /** The person answered No to the replace prompt: nothing was written. */
    | { kind: 'kept', name: string }
    | { kind: 'refused', name: string, reason: WorkspaceReason, stop: boolean }
    /** A write whose outcome the page cannot tell: the file may or may not exist. */
    | { kind: 'unknown', name: string }

export type WorkspaceDownloadOutcome =
    | { kind: 'bytes', name: string, bytes: Uint8Array }
    | { kind: 'refused', name: string, reason: WorkspaceReason }

export type WorkspaceUploadOptions = {
    deps?: NodeFolderSource
    /** False once the panel is gone: no request and no prompt follow. */
    alive?: () => boolean
}

function refused(name: string, reason: WorkspaceReason): WorkspaceUploadOutcome {
    return { kind: 'refused', name, reason, stop: workspaceReasonStops(reason) }
}

const childOf = (dir: string, name: string): string => dir === '' ? name : `${dir}/${name}`

/** The entries of `dir`, folders first and then files, each sorted by name. */
export async function listWorkspaceDir(id: string, dir: string, deps?: NodeFolderSource): Promise<WorkspaceListing> {
    const canon = nodeWorkspaceCanon(id)
    if (canon === null) {
        return { ok: false, reason: 'io' }
    }
    const listed = await createNodeFolderBackend(deps).list(canon, dir, WORKSPACE_LIST_CAP)
    if (listed.ok === false) {
        return { ok: false, reason: workspaceReason('download', listed.code) }
    }
    const rank = (entry: FolderListEntry): number => entry.kind === 'dir' ? 0 : 1
    const entries = [...listed.entries].sort((a, b) => rank(a) - rank(b) || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
    return { ok: true, entries, truncated: listed.truncated }
}

/** The bytes of one file of `dir`; no request for a name or size the page already knows the engine cannot serve. */
export async function downloadWorkspaceFile(id: string, dir: string, entry: FolderListEntry, deps?: NodeFolderSource): Promise<WorkspaceDownloadOutcome> {
    const name = entry.name
    if (entry.kind !== 'file' || entry.link === true) {
        return { kind: 'refused', name, reason: 'link' }
    }
    if (entry.unaddressable === true) {
        return { kind: 'refused', name, reason: 'bad-name' }
    }
    if (entry.size > WORKSPACE_FILE_MAX || entry.large === true) {
        return { kind: 'refused', name, reason: 'too-large' }
    }
    const canon = nodeWorkspaceCanon(id)
    if (canon === null) {
        return { kind: 'refused', name, reason: 'io' }
    }
    const read = await createNodeFolderBackend(deps).readMany(canon, [childOf(dir, name)], { perFile: WORKSPACE_FILE_MAX, total: WORKSPACE_FILE_MAX })
    if (read.ok === false) {
        return { kind: 'refused', name, reason: workspaceReason('download', read.code) }
    }
    const file = read.files[0]
    if (file === undefined) {
        return { kind: 'refused', name, reason: 'io' }
    }
    if (file.ok === false) {
        return { kind: 'refused', name, reason: workspaceReason('download', file.code) }
    }
    return { kind: 'bytes', name, bytes: file.bytes }
}

/** Hands downloaded bytes to the person; the download helper is loaded only when a file is saved. */
export async function saveWorkspaceDownload(name: string, bytes: Uint8Array): Promise<boolean> {
    const { downloadFile } = await import('src/ts/downloadFile')
    return downloadFile(name, bytes)
}

/**
 * Uploads one picked file into `dir`. The name is one NFC segment, never re-read as a path. The file is created first
 * (`absent`); a name that already exists is hashed, `confirmReplace` asks, and only the hash the person was shown is replaced.
 * No answer is retried. A refusal that ends the whole batch has `stop: true`.
 */
export async function uploadWorkspaceFile(
    id: string,
    dir: string,
    file: Pick<File, 'name' | 'size' | 'arrayBuffer'>,
    confirmReplace: (name: string) => Promise<boolean>,
    options: WorkspaceUploadOptions = {},
): Promise<WorkspaceUploadOutcome> {
    const alive = options.alive ?? (() => true)
    const name = file.name.normalize('NFC')
    if (name === '' || name === '.' || name === '..' || name.includes('/') || name.includes('\\')) {
        return refused(name, 'bad-name')
    }
    if (file.size > WORKSPACE_FILE_MAX) {
        return refused(name, 'too-large')
    }
    const canon = nodeWorkspaceCanon(id)
    if (canon === null) {
        return refused(name, 'io')
    }
    const bytes = new Uint8Array(await file.arrayBuffer())
    if (bytes.byteLength > WORKSPACE_FILE_MAX) {
        return refused(name, 'too-large')
    }
    if (!alive()) {
        return { kind: 'kept', name }
    }
    const backend = createNodeFolderBackend(options.deps)
    const rel = childOf(dir, name)
    const created = await backend.write(canon, rel, bytes, 'absent', mintWriteTemp())
    if (created.ok === true) {
        return { kind: 'uploaded', name, replaced: false }
    }
    if ('unknown' in created) {
        return { kind: 'unknown', name }
    }
    if (created.code !== 'changed') {
        return refused(name, workspaceReason('create', created.code))
    }
    if (!alive()) {
        return { kind: 'kept', name }
    }
    const hashed = await backend.hash(canon, rel)
    if (hashed.ok === false) {
        return refused(name, workspaceReason('hash', hashed.code))
    }
    if (!alive()) {
        return { kind: 'kept', name }
    }
    const replace = await confirmReplace(name)
    if (!replace || !alive()) {
        return { kind: 'kept', name }
    }
    const replaced = await backend.write(canon, rel, bytes, hashed.hash, mintWriteTemp())
    if (replaced.ok === true) {
        return { kind: 'uploaded', name, replaced: true }
    }
    if ('unknown' in replaced) {
        return { kind: 'unknown', name }
    }
    return refused(name, workspaceReason('replace', replaced.code))
}

export type WorkspaceUploadBatch = {
    outcomes: WorkspaceUploadOutcome[]
    /** Files not tried because an earlier refusal ended the batch or the panel went away. */
    skipped: number
}

/**
 * Uploads `files` one at a time into the one `dir` given. A refusal that stops the batch (`full`, `off`, `root-missing`,
 * `unavailable`) sends nothing further, and neither does a panel that is gone.
 */
export async function uploadWorkspaceBatch(
    id: string,
    dir: string,
    files: readonly Pick<File, 'name' | 'size' | 'arrayBuffer'>[],
    confirmReplace: (name: string) => Promise<boolean>,
    options: WorkspaceUploadOptions = {},
): Promise<WorkspaceUploadBatch> {
    const alive = options.alive ?? (() => true)
    const outcomes: WorkspaceUploadOutcome[] = []
    for (const file of files) {
        if (!alive()) {
            break
        }
        const outcome = await uploadWorkspaceFile(id, dir, file, confirmReplace, options)
        outcomes.push(outcome)
        if (outcome.kind === 'refused' && outcome.stop) {
            break
        }
    }
    return { outcomes, skipped: files.length - outcomes.length }
}
