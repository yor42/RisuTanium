import type { UtilityWorkspace, UtilityWorkspaceFile } from '../../../storage/database.svelte'
import { DBState } from '../../../stores.svelte'
import { invalidateServerClients } from '../../mcp/runServerClients'
import { removeWorkspaceToolGrants } from '../../mcp/toolGrants'
import { removeWorkspaceScriptApprovals } from '../../mcp/scriptApprovals'
import { normalizeWorkspacePath, workspacePathKey, type WorkspacePathRefusal } from './paths'
import { checkWorkspaceText, utf8ByteLength, type TextGuardRefusal } from './textGuard'
import { randomUuid } from '../../../util/randomUuid'

const MIB = 1024 * 1024

/**
 * The starting values of the caps every write meets (MC-3373, MC-3414); the user's own values (`workspaceLimits.ts`) are
 * passed to the commit. The encoder never re-checks them; this model is the only gate.
 */
export const WORKSPACE_LIMITS = {
    fileBytes: MIB,
    workspaceBytes: 25 * MIB,
    workspaceFiles: 500,
    totalBytes: 100 * MIB,
} as const

export type WorkspaceLimits = { readonly [K in keyof typeof WORKSPACE_LIMITS]: number }

export type WorkspaceOp =
    | { kind: 'write', path: string, text: string }
    | { kind: 'delete', path: string }
    | { kind: 'move', from: string, to: string }

export type WorkspaceChangeError =
    | { code: 'no-workspace', detail: string }
    | { code: 'bad-path', path: string, reason: WorkspacePathRefusal, detail: string }
    | { code: 'bad-text', path: string, reason: TextGuardRefusal, detail: string }
    | { code: 'not-found', path: string, detail: string }
    | { code: 'collision', path: string, existing: string, detail: string }
    | { code: 'same-path', path: string, detail: string }
    | { code: 'file-too-large', path: string, detail: string }
    | { code: 'workspace-too-large', detail: string }
    | { code: 'too-many-files', detail: string }
    | { code: 'total-too-large', detail: string }

export type WorkspaceChangeResult = { ok: true } | { ok: false, error: WorkspaceChangeError }

export interface WorkspaceEnv {
    now: () => number
    newId: () => string
}

const defaultEnv: WorkspaceEnv = {
    now: () => Date.now(),
    newId: () => randomUuid(),
}

export interface WorkspaceSummary {
    id: string
    name: string
    createdAt: number
    fileCount: number
    bytes: number
}

export interface WorkspaceFileInfo {
    id: string
    path: string
    size: number
    mtime: number
    /** True when the file's text could not be read at boot: only its record is known. */
    placeholder: boolean
}

export type ReadTextResult = { state: 'ok', text: string } | { state: 'damaged' } | { state: 'missing' }

function allWorkspaces(): UtilityWorkspace[] {
    return DBState.db.utilityWorkspaces ?? []
}

function findWorkspace(workspaceId: string): UtilityWorkspace | undefined {
    return allWorkspaces().find(candidate => candidate.id === workspaceId)
}

/** A placeholder counts its record `size`, so a damaged file still holds its share of the caps. */
function bytesOf(files: readonly UtilityWorkspaceFile[]): number {
    let total = 0
    for (const file of files) {
        total += file.size
    }
    return total
}

function totalBytes(): number {
    let total = 0
    for (const workspace of allWorkspaces()) {
        total += bytesOf(workspace.files)
    }
    return total
}

export function listWorkspaces(): WorkspaceSummary[] {
    return allWorkspaces().map(workspace => ({
        id: workspace.id,
        name: workspace.name,
        createdAt: workspace.createdAt,
        fileCount: workspace.files.length,
        bytes: bytesOf(workspace.files),
    }))
}

export function hasWorkspace(workspaceId: string): boolean {
    return findWorkspace(workspaceId) !== undefined
}

function infoOf(file: UtilityWorkspaceFile): WorkspaceFileInfo {
    return { id: file.id, path: file.path, size: file.size, mtime: file.mtime, placeholder: typeof file.text !== 'string' }
}

export function listFiles(workspaceId: string): WorkspaceFileInfo[] {
    return (findWorkspace(workspaceId)?.files ?? []).map(infoOf)
}

export function statFile(workspaceId: string, path: string): WorkspaceFileInfo | undefined {
    const file = findWorkspace(workspaceId)?.files.find(candidate => candidate.path === path)
    return file === undefined ? undefined : infoOf(file)
}

/**
 * The one way to read a file's text. A placeholder (the unit could not be read at boot) answers `damaged`, never an empty
 * string, so a caller cannot mistake lost content for an empty file.
 */
export function readText(workspaceId: string, path: string): ReadTextResult {
    const file = findWorkspace(workspaceId)?.files.find(candidate => candidate.path === path)
    if (file === undefined) {
        return { state: 'missing' }
    }
    return typeof file.text === 'string' ? { state: 'ok', text: file.text } : { state: 'damaged' }
}

/** A file's list information and its stored text; `text` is absent for a damaged file. */
export interface WorkspaceFileContent extends WorkspaceFileInfo {
    text: string | undefined
}

/** Every file of a workspace in list order, in one pass: a caller that reads them all must not look each one up by path. */
export function readWorkspaceFiles(workspaceId: string): WorkspaceFileContent[] {
    return (findWorkspace(workspaceId)?.files ?? []).map(file => ({
        ...infoOf(file),
        text: typeof file.text === 'string' ? file.text : undefined,
    }))
}

export function createWorkspace(name: string, env: WorkspaceEnv = defaultEnv): string {
    const workspace: UtilityWorkspace = { id: env.newId(), name, createdAt: env.now(), files: [] }
    DBState.db.utilityWorkspaces = [...allWorkspaces(), workspace]
    return workspace.id
}

export function renameWorkspace(workspaceId: string, name: string): boolean {
    const workspace = findWorkspace(workspaceId)
    if (workspace === undefined) {
        return false
    }
    workspace.name = name
    return true
}

/**
 * The distinct non-empty ids of the `enabledMcp` entries of a workspace config, read leniently on purpose: whatever the
 * entry's hash, repeats or the config's version, so a reference a run could hold is never missed. Anything else gives none.
 */
function enabledServerIds(config: unknown): string[] {
    if (typeof config !== 'object' || config === null || Array.isArray(config)) {
        return []
    }
    const refs: unknown = (config as { enabledMcp?: unknown }).enabledMcp
    if (!Array.isArray(refs)) {
        return []
    }
    const ids = new Set<string>()
    for (const ref of refs as unknown[]) {
        if (typeof ref !== 'object' || ref === null || Array.isArray(ref)) {
            continue
        }
        const id = (ref as { id?: unknown }).id
        if (typeof id === 'string' && id !== '') {
            ids.add(id)
        }
    }
    return [...ids]
}

/**
 * Another page's change to this workspace was taken (`configAfter` undefined: it was removed there). Each server enabled
 * before and not after is invalidated for this workspace only: an unscoped invalidation would also drop its sign-ins.
 */
export function workspaceReplaced(workspaceId: string, configBefore: UtilityWorkspace['config'], configAfter: UtilityWorkspace['config']): void {
    const after = new Set(enabledServerIds(configAfter))
    for (const entryId of enabledServerIds(configBefore)) {
        if (!after.has(entryId)) {
            invalidateServerClients(entryId, { workspaceId })
        }
    }
}

/**
 * Drops the workspace's folder binding and its native root in every consent mode. A desktop-only step: another page makes
 * no consent read and no native call. Never rejects.
 */
async function removeFolderConsentOnDelete(workspaceId: string): Promise<void> {
    try {
        const consent = await import('../../mcp/folder/folderConsent')
        if (consent.folderAvailable()) {
            await consent.removeWorkspaceFolderConsent(workspaceId)
            // After the consent: a held undo ticket of the workspace then refuses as not consented before it reads a blob.
            try {
                await (await import('../../mcp/folder/folderUndo')).removeWorkspaceFolderUndo(workspaceId)
            } catch (error) {
                console.error(error)
            }
        }
    } catch (error) {
        console.error(error)
    }
}

/** Final: the files go with the record, and nothing keeps them (MC-3377). The caller has already confirmed. */
export function deleteWorkspace(workspaceId: string): boolean {
    return deleteWorkspaceNow(workspaceId).deleted
}

/** The same delete, answered once the folder binding removal has finished too, so a caller can hold a busy flag across it. */
export async function deleteWorkspaceSettled(workspaceId: string): Promise<boolean> {
    const { deleted, settled } = deleteWorkspaceNow(workspaceId)
    await settled
    return deleted
}

function deleteWorkspaceNow(workspaceId: string): { deleted: boolean, settled: Promise<void> } {
    const list = allWorkspaces()
    const target = list.find(candidate => candidate.id === workspaceId)
    if (target === undefined) {
        return { deleted: false, settled: Promise.resolve() }
    }
    // Every server enabled in the workspace is invalidated for it before the list drops it: a run still holding the workspace
    // loses those clients and programs, and its calls to them are refused. Other workspaces keep theirs.
    for (const entryId of enabledServerIds(target.config)) {
        invalidateServerClients(entryId, { workspaceId })
    }
    DBState.db.utilityWorkspaces = list.filter(candidate => candidate.id !== workspaceId)
    // The saved "always" approvals of that workspace go with it; the call never rejects.
    void removeWorkspaceToolGrants(workspaceId)
    void removeWorkspaceScriptApprovals(workspaceId)
    return { deleted: true, settled: removeFolderConsentOnDelete(workspaceId) }
}

function fail(error: WorkspaceChangeError): WorkspaceChangeResult {
    return { ok: false, error }
}

function normalize(path: string): { ok: true, path: string } | { ok: false, error: WorkspaceChangeError } {
    const result = normalizeWorkspacePath(path)
    if (result.ok === true) {
        return result
    }
    return { ok: false, error: { code: 'bad-path', path, reason: result.reason, detail: `The path "${path}" is not allowed (${result.reason}).` } }
}

/**
 * The draft of one change: the files in list order, a removed file leaving its slot empty, and the slots of each path key
 * in list order, so no operation searches the whole list.
 */
class FileDraft {
    private readonly slots: (UtilityWorkspaceFile | null)[]
    private readonly byKey = new Map<string, number[]>()
    length: number

    constructor(files: readonly UtilityWorkspaceFile[]) {
        this.slots = files.map(file => ({ ...file }))
        this.length = this.slots.length
        this.slots.forEach((file, slot) => this.index(file!.path, slot))
    }

    private index(path: string, slot: number): void {
        const key = workspacePathKey(path)
        const held = this.byKey.get(key)
        if (held === undefined) {
            this.byKey.set(key, [slot])
            return
        }
        const after = held.findIndex(other => other > slot)
        held.splice(after === -1 ? held.length : after, 0, slot)
    }

    private unindex(path: string, slot: number): void {
        const key = workspacePathKey(path)
        const held = this.byKey.get(key)!.filter(other => other !== slot)
        if (held.length === 0) {
            this.byKey.delete(key)
        } else {
            this.byKey.set(key, held)
        }
    }

    at(slot: number): UtilityWorkspaceFile {
        return this.slots[slot]!
    }

    /** The first file with exactly this path, or -1. */
    indexOfPath(path: string): number {
        return this.byKey.get(workspacePathKey(path))?.find(slot => this.slots[slot]!.path === path) ?? -1
    }

    /** The path of the first other file that a different spelling (case or normalization) would merge with this one. */
    collidingWith(path: string, ignore: number): string | undefined {
        const slot = this.byKey.get(workspacePathKey(path))?.find(other => other !== ignore)
        return slot === undefined ? undefined : this.slots[slot]!.path
    }

    push(file: UtilityWorkspaceFile): void {
        this.index(file.path, this.slots.push(file) - 1)
        this.length++
    }

    replace(slot: number, file: UtilityWorkspaceFile): void {
        const previous = this.slots[slot]!.path
        if (previous !== file.path) {
            this.unindex(previous, slot)
            this.index(file.path, slot)
        }
        this.slots[slot] = file
    }

    remove(slot: number): void {
        this.unindex(this.slots[slot]!.path, slot)
        this.slots[slot] = null
        this.length--
    }

    files(): UtilityWorkspaceFile[] {
        return this.slots.filter((file): file is UtilityWorkspaceFile => file !== null)
    }
}

/**
 * Applies `ops` in order to a draft copy of the workspace's files and replaces the files list once, or changes nothing.
 * A refused op, or a cap overrun by the final result, leaves the workspace and every other workspace untouched. Replacing
 * the list through the reactive database is what marks it for the save: the generic top-level change effect deep-reads
 * `utilityWorkspaces`. A change that does not grow a file, the workspace or the total is never refused for a cap the
 * profile already exceeds.
 */
export function commitWorkspaceChange(workspaceId: string, ops: readonly WorkspaceOp[], env: WorkspaceEnv = defaultEnv, limits: WorkspaceLimits = WORKSPACE_LIMITS): WorkspaceChangeResult {
    const workspace = findWorkspace(workspaceId)
    if (workspace === undefined) {
        return fail({ code: 'no-workspace', detail: 'The workspace does not exist.' })
    }
    const before = bytesOf(workspace.files)
    const draft = new FileDraft(workspace.files)
    const now = env.now()

    for (const op of ops) {
        if (op.kind === 'write') {
            const target = normalize(op.path)
            if (target.ok === false) {
                return fail(target.error)
            }
            const guard = checkWorkspaceText(op.text)
            if (guard.ok === false) {
                return fail({ code: 'bad-text', path: target.path, reason: guard.reason, detail: `"${target.path}" is not text (${guard.reason}).` })
            }
            const size = utf8ByteLength(op.text)
            const at = draft.indexOfPath(target.path)
            // A file above the cap may stay and shrink: only a new one, or one growing in this draft, is refused.
            if (size > limits.fileBytes && (at === -1 || size > draft.at(at).size)) {
                return fail({ code: 'file-too-large', path: target.path, detail: `"${target.path}" is ${size} bytes; a file holds at most ${limits.fileBytes}.` })
            }
            const other = draft.collidingWith(target.path, at)
            if (other !== undefined) {
                return fail({ code: 'collision', path: target.path, existing: other, detail: `"${target.path}" collides with "${other}".` })
            }
            if (at === -1) {
                draft.push({ id: env.newId(), path: target.path, text: op.text, size, mtime: now })
            } else {
                draft.replace(at, { ...draft.at(at), text: op.text, size, mtime: now })
            }
        } else if (op.kind === 'delete') {
            const target = normalize(op.path)
            if (target.ok === false) {
                return fail(target.error)
            }
            const at = draft.indexOfPath(target.path)
            if (at === -1) {
                return fail({ code: 'not-found', path: target.path, detail: `"${target.path}" does not exist.` })
            }
            draft.remove(at)
        } else {
            const from = normalize(op.from)
            if (from.ok === false) {
                return fail(from.error)
            }
            const to = normalize(op.to)
            if (to.ok === false) {
                return fail(to.error)
            }
            const at = draft.indexOfPath(from.path)
            if (at === -1) {
                return fail({ code: 'not-found', path: from.path, detail: `"${from.path}" does not exist.` })
            }
            if (from.path === to.path) {
                return fail({ code: 'same-path', path: from.path, detail: `"${from.path}" is already there.` })
            }
            const other = draft.collidingWith(to.path, at)
            if (other !== undefined) {
                return fail({ code: 'collision', path: to.path, existing: other, detail: `"${to.path}" collides with "${other}".` })
            }
            // The file keeps its id and text; only the record's path moves.
            draft.replace(at, { ...draft.at(at), path: to.path, mtime: now })
        }
    }

    const files = draft.files()
    const after = bytesOf(files)
    const grows = after > before
    if (grows && after > limits.workspaceBytes) {
        return fail({ code: 'workspace-too-large', detail: `A workspace holds at most ${limits.workspaceBytes} bytes.` })
    }
    if (files.length > workspace.files.length && files.length > limits.workspaceFiles) {
        return fail({ code: 'too-many-files', detail: `A workspace holds at most ${limits.workspaceFiles} files.` })
    }
    if (grows && totalBytes() - before + after > limits.totalBytes) {
        return fail({ code: 'total-too-large', detail: `All workspaces together hold at most ${limits.totalBytes} bytes.` })
    }

    workspace.files = files
    return { ok: true }
}
