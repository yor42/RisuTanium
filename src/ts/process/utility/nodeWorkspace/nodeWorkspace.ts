import { language } from 'src/lang'
import type { ToolLoopFolder } from '../../request/toolLoop'
import {
    holdNodeWorkspace, nodeFolderPage, nodeWorkspaceAvailable, nodeWorkspaceRequest, releaseNodeWorkspace, type NodeFolderSource,
} from '../../mcp/folder/folderBackendNode'
import { registerAssistantDeleteStep, assistantDeleteStepsInOrder, type AssistantDeleteNote } from '../assistants/assistantDeleteSteps'
import { nodeWorkspaceCanon, nodeWorkspaceScopeKey } from './nodeWorkspaceAddress'

export { nodeWorkspaceAvailable }

/**
 * What an assistant's server folder is on this page right now. `unavailable`: this page has no Node workspace (not a Node page,
 * not store2, or the server offers none). `off`: the assistant's switch is off, or the server no longer honours it. `missing`:
 * the switch is on but the folder cannot be checked. `bound`: the switch is on and the folder is present.
 */
export type NodeRunFolder =
    | { kind: 'unavailable' }
    | { kind: 'off' }
    | { kind: 'missing' }
    | { kind: 'bound', folder: ToolLoopFolder }

/**
 * The one mapping from an assistant's switch plus the root check to a run folder, importable without the attended conversation
 * module. `policyWorkspaceId` is the run's virtual workspace id, or null for a run with none: that workspace's deny rules and
 * hooks judge the folder's calls. Never throws.
 */
export async function resolveNodeRunFolder(assistantId: string, policyWorkspaceId: string | null): Promise<NodeRunFolder> {
    try {
        const { nodeWorkspaceAvailable } = await import('../../mcp/folder/folderBackendNode')
        const scope = nodeWorkspaceScopeKey(assistantId)
        if (scope === null || !(await nodeWorkspaceAvailable())) {
            return { kind: 'unavailable' }
        }
        const { getFolderConsent } = await import('../../mcp/folder/folderConsent')
        const canon = await getFolderConsent(scope)
        if (canon === null) {
            return { kind: 'off' }
        }
        const { folderRootCheck } = await import('../../mcp/folder/folderGate')
        const folder: ToolLoopFolder = { workspaceId: scope, canon, policyWorkspaceId }
        const checked = await folderRootCheck(folder)
        return checked === 'ok' ? { kind: 'bound', folder } : checked === 'no-folder' ? { kind: 'off' } : { kind: 'missing' }
    } catch (error) {
        console.error(error)
        return { kind: 'missing' }
    }
}

/** One folder of the server's workspace root; a count is null when the server could not measure the folder. */
export type WorkspaceFolderInfo = { id: string, on: boolean, files: number | null, bytes: number | null }

export type WorkspaceList =
    | { ok: true, root: true, folders: WorkspaceFolderInfo[], unknown: string[] }
    | { ok: true, root: false, ids: string[] }
    | { ok: false }

function count(value: unknown): number | null | undefined {
    if (value === null) {
        return null
    }
    return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : undefined
}

function fieldsOf(value: unknown): Record<string, unknown> | null {
    return typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : null
}

async function bodyOf(response: Response): Promise<Record<string, unknown> | null> {
    try {
        return fieldsOf(await response.json())
    } catch {
        return null
    }
}

/** The server's workspace folders and the switch of each. A malformed or refused answer is `{ ok: false }`. Never rejects. */
export async function readWorkspaces(deps?: NodeFolderSource): Promise<WorkspaceList> {
    try {
        const wire = await nodeWorkspaceRequest('GET', '', undefined, deps)
        if (wire === null || wire.status !== 200) {
            return { ok: false }
        }
        const body = await bodyOf(wire.response)
        const folders = body?.folders
        if (body === null || !Array.isArray(folders)) {
            return { ok: false }
        }
        if (body.root === false) {
            const ids: string[] = []
            for (const entry of folders) {
                const id = fieldsOf(entry)?.id
                if (typeof id !== 'string' || nodeWorkspaceCanon(id) === null) {
                    return { ok: false }
                }
                ids.push(id)
            }
            return { ok: true, root: false, ids }
        }
        if (body.root !== true || !Array.isArray(body.unknown) || body.unknown.some((name) => typeof name !== 'string')) {
            return { ok: false }
        }
        const parsed: WorkspaceFolderInfo[] = []
        for (const entry of folders) {
            const fields = fieldsOf(entry)
            const files = count(fields?.files)
            const bytes = count(fields?.bytes)
            if (fields === null || typeof fields.id !== 'string' || nodeWorkspaceCanon(fields.id) === null || typeof fields.on !== 'boolean' || files === undefined || bytes === undefined) {
                return { ok: false }
            }
            parsed.push({ id: fields.id, on: fields.on, files, bytes })
        }
        return { ok: true, root: true, folders: parsed, unknown: body.unknown as string[] }
    } catch {
        return { ok: false }
    }
}

/**
 * Turns an assistant's workspace switch on or off. Turning on is refused without a request for an assistant that is being
 * deleted. Turning off, after the server accepted it, takes back the assistant's saved "always" rows and this-reply
 * allowances for the folder; a take-back that fails is logged without the id and leaves the switch off. Never rejects.
 */
export async function setSwitch(id: string, on: boolean, deps?: NodeFolderSource): Promise<{ ok: true } | { ok: false, reason: 'server' | 'failed' }> {
    try {
        const scope = nodeWorkspaceScopeKey(id)
        if (scope === null) {
            return { ok: false, reason: 'failed' }
        }
        if (on) {
            const { assistantAcceptsWork } = await import('../assistants/assistantModel')
            if (!assistantAcceptsWork(id)) {
                return { ok: false, reason: 'failed' }
            }
        }
        const wire = await nodeWorkspaceRequest('PUT', `/${id}/switch`, { on }, deps)
        if (wire === null) {
            return { ok: false, reason: 'failed' }
        }
        if (wire.status < 200 || wire.status > 299) {
            if (wire.status === 409) {
                const code = (await bodyOf(wire.response))?.code
                if (code === 'root-refused' || code === 'state-unreadable') {
                    return { ok: false, reason: 'server' }
                }
            }
            return { ok: false, reason: 'failed' }
        }
        if (!on) {
            try {
                const { removeFolderTierGrant } = await import('../../mcp/toolGrants')
                if (!(await removeFolderTierGrant(scope))) {
                    console.warn('Workspace: the saved approvals of a workspace that was switched off could not be removed')
                }
            } catch {
                console.warn('Workspace: the saved approvals of a workspace that was switched off could not be removed')
            }
        }
        return { ok: true }
    } catch {
        return { ok: false, reason: 'failed' }
    }
}

export type DeleteWorkspaceResult = { ok: true, folder: 'removed' | 'kept' | 'absent-route' } | { ok: false, detail: string }

/** Drops the assistant's switch row and its folder. Any 2xx counts; a route the server lacks is `absent-route`. Never rejects. */
export async function deleteWorkspace(id: string, deps?: NodeFolderSource): Promise<DeleteWorkspaceResult> {
    try {
        const wire = await nodeWorkspaceRequest('DELETE', `/${id}`, undefined, deps)
        if (wire === null) {
            return { ok: false, detail: 'network' }
        }
        if (wire.status === 404) {
            return { ok: true, folder: 'absent-route' }
        }
        if (wire.status < 200 || wire.status > 299) {
            return { ok: false, detail: String(wire.status) }
        }
        const folder = (await bodyOf(wire.response))?.folder
        return { ok: true, folder: folder === 'removed' || folder === 'kept' ? folder : 'kept' }
    } catch {
        return { ok: false, detail: 'network' }
    }
}

/**
 * The restore's clear of every workspace switch on the server; `off` is how many were on. A route the server lacks is
 * `off` 0. Every other answer, an answer without a whole `off` included, is a failure, never `off` 0. Never rejects.
 */
export async function clearWorkspaceSwitchesForRestore(deps?: NodeFolderSource): Promise<{ ok: true, off: number } | { ok: false, detail: string }> {
    try {
        const wire = await nodeWorkspaceRequest('POST', '/restore-clear', undefined, deps)
        if (wire === null) {
            return { ok: false, detail: 'workspace_restore_clear: network' }
        }
        if (wire.status === 404) {
            return { ok: true, off: 0 }
        }
        if (wire.status < 200 || wire.status > 299) {
            return { ok: false, detail: `workspace_restore_clear: ${wire.status}` }
        }
        const off = (await bodyOf(wire.response))?.off
        if (typeof off === 'number' && Number.isSafeInteger(off) && off >= 0) {
            return { ok: true, off }
        }
        return { ok: false, detail: 'workspace_restore_clear: malformed' }
    } catch {
        return { ok: false, detail: 'workspace_restore_clear: network' }
    }
}

// ---------------------------------------------------------------------------
// The epoch of a folder's switch and the saved file-changes approval it ends
// ---------------------------------------------------------------------------

/** An epoch as the server mints it: 32 lower-case hex digits. */
const EPOCH = /^[0-9a-f]{32}$/

/**
 * The epoch of the turn-on of every assistant folder that is on now, from one `fs/bound` request: assistant id to epoch.
 * Only ids the server lists as on, with a well-formed epoch, are kept. Null when the request failed, was not answered with 200,
 * or the answer is not shaped as `{ on: [...], epochs: {...} }`. No cache; never rejects.
 */
export async function readNodeWorkspaceEpochs(deps?: NodeFolderSource): Promise<Record<string, string> | null> {
    try {
        const wire = await nodeWorkspaceRequest('POST', '/fs/bound', {}, deps)
        if (wire === null || wire.status !== 200) {
            return null
        }
        const body = await bodyOf(wire.response)
        const on = body?.on
        const epochs = fieldsOf(body?.epochs)
        if (body === null || !Array.isArray(on) || epochs === null) {
            return null
        }
        const kept: Array<[string, string]> = []
        for (const [id, epoch] of Object.entries(epochs)) {
            if (on.includes(id) && nodeWorkspaceCanon(id) !== null && typeof epoch === 'string' && EPOCH.test(epoch)) {
                kept.push([id, epoch])
            }
        }
        return Object.fromEntries(kept)
    } catch {
        return null
    }
}

/**
 * The epoch of the turn-on of one assistant's folder switch, read fresh now; null when the id is not an assistant id (no
 * request), the switch is off, the answer lacks the id, or the read failed. A null epoch is never honoured. Never rejects.
 */
export async function readNodeWorkspaceEpoch(assistantId: string, deps?: NodeFolderSource): Promise<string | null> {
    try {
        if (nodeWorkspaceScopeKey(assistantId) === null) {
            return null
        }
        const epochs = await readNodeWorkspaceEpochs(deps)
        return epochs !== null && Object.hasOwn(epochs, assistantId) ? epochs[assistantId] : null
    } catch {
        return null
    }
}

/**
 * Whether the saved "always make file changes" approval of an assistant's folder holds now: the folder's switch is on and a
 * row is stored for this folder under the epoch the server reports now. Never rejects.
 */
export async function readFileChangesGrant(id: string, deps?: NodeFolderSource): Promise<boolean> {
    try {
        const scope = nodeWorkspaceScopeKey(id)
        const canon = nodeWorkspaceCanon(id)
        if (scope === null || canon === null) {
            return false
        }
        const epoch = await readNodeWorkspaceEpoch(id, deps)
        if (epoch === null) {
            return false
        }
        const { folderRootKey } = await import('../../mcp/folder/folderUndo')
        const { lookupFolderTierGrant } = await import('../../mcp/toolGrants')
        return (await lookupFolderTierGrant(scope, await folderRootKey(canon), 'folder-write', epoch)) === 'active'
    } catch {
        return false
    }
}

/**
 * Turns the saved file-changes approval of an assistant's folder on or off. On is refused for an assistant that is being
 * deleted and without a fresh epoch (nothing is written); the row is stamped with the epoch read just before, and the epoch is
 * read once more after the save: the same epoch gives `on: true`, another one `on: false` (the row is dead), and a failed
 * read `on: null` (the row may still cover later calls, so the caller keeps its last known state). Off takes back both folder
 * rows (file changes and deletes) and the allowances held for a reply. Never rejects.
 */
export async function setFileChangesGrant(id: string, on: boolean, deps?: NodeFolderSource): Promise<{ ok: true, on: boolean | null } | { ok: false }> {
    try {
        const scope = nodeWorkspaceScopeKey(id)
        const canon = nodeWorkspaceCanon(id)
        if (scope === null || canon === null) {
            return { ok: false }
        }
        const { addFolderTierGrant, removeFolderTierGrant } = await import('../../mcp/toolGrants')
        if (!on) {
            return (await removeFolderTierGrant(scope)) ? { ok: true, on: false } : { ok: false }
        }
        const { assistantAcceptsWork } = await import('../assistants/assistantModel')
        if (!assistantAcceptsWork(id)) {
            return { ok: false }
        }
        const epoch = await readNodeWorkspaceEpoch(id, deps)
        if (epoch === null) {
            return { ok: false }
        }
        const { folderRootKey } = await import('../../mcp/folder/folderUndo')
        if (!(await addFolderTierGrant(scope, await folderRootKey(canon), 'folder-write', epoch))) {
            return { ok: false }
        }
        const after = await readNodeWorkspaceEpoch(id, deps)
        return { ok: true, on: after === null ? null : after === epoch }
    } catch {
        return { ok: false }
    }
}

// ---------------------------------------------------------------------------
// Assistant delete step
// ---------------------------------------------------------------------------

const WORKSPACE_STEP_KEY = 'workspace'

/**
 * What `prepare` learned about an assistant's folder, sealed by `describe`. `checking`: nothing known yet, so the confirmation
 * names no folder and the step sends nothing. `active`: the server holds a folder or a switch for the assistant; `files` is
 * undefined while the read is still pending when the confirmation was built, null when the count is unknown, 'none' when the
 * server holds nothing for it.
 */
type StepRecord = {
    phase: 'checking' | 'inactive' | 'active'
    files: number | null | 'none' | undefined
    sealed: boolean
}

const records = new Map<string, StepRecord>()

async function prepareStep(id: string): Promise<void> {
    const record: StepRecord = { phase: 'checking', files: undefined, sealed: false }
    records.set(id, record)
    if (nodeWorkspaceScopeKey(id) === null || !nodeFolderPage()) {
        record.phase = 'inactive'
        return
    }
    const available = await nodeWorkspaceAvailable()
    if (record.sealed) {
        return
    }
    if (!available) {
        record.phase = 'inactive'
        return
    }
    record.phase = 'active'
    const list = await readWorkspaces()
    if (record.sealed) {
        return
    }
    if (list.ok === false) {
        record.files = null
    } else if (list.root === false) {
        record.files = 'none'
    } else {
        const entry = list.folders.find((folder) => folder.id === id)
        record.files = entry === undefined ? 'none' : entry.files
    }
}

/**
 * Adds the workspace step to the assistant delete (order 50), unless the registry already holds it. `prepare` reads the
 * server's folder of the assistant (bounded by the lifecycle) so the confirmation names it with its file count; `describe`
 * seals what was read, and `remove` acts on exactly that: an inactive step sends no request. `invalidate` holds the folder
 * on this page so no folder op writes into it while the delete runs; the hold ends when `remove` ends. A later step's
 * `invalidate` must not throw: if one does, the lifecycle returns `failed` without `remove`, and the hold stays until
 * reload, which refuses folder ops for that id (the safe direction). `remove` deletes the folder and its switch (a failure
 * stops the delete) and, on any Node page, takes back the assistant's saved approvals and drops its undo journal.
 */
export function registerNodeWorkspaceDeleteStep(): void {
    if (assistantDeleteStepsInOrder().some((step) => step.key === WORKSPACE_STEP_KEY)) {
        return
    }
    registerAssistantDeleteStep({
        key: WORKSPACE_STEP_KEY,
        order: 50,
        prepare: prepareStep,
        describe: (view) => {
            const record = records.get(view.id)
            if (record === undefined) {
                return null
            }
            record.sealed = true
            if (record.phase !== 'active' || record.files === 'none') {
                return null
            }
            return language.utility.assistantDeleteWorkspaceLine(record.files === undefined ? null : record.files)
        },
        invalidate: (id) => {
            const record = records.get(id)
            if (record !== undefined && record.sealed && record.phase === 'active') {
                holdNodeWorkspace(id)
            }
        },
        remove: async (id) => {
            const record = records.get(id)
            records.delete(id)
            try {
                if (record !== undefined && record.sealed && record.phase === 'active') {
                    const deleted = await deleteWorkspace(id)
                    if (deleted.ok === false) {
                        throw new Error(`workspace delete failed (${deleted.detail})`)
                    }
                }
                const scope = nodeWorkspaceScopeKey(id)
                if (scope === null || !nodeFolderPage()) {
                    return undefined
                }
                let note: AssistantDeleteNote | undefined
                try {
                    const { removeWorkspaceToolGrants } = await import('../../mcp/toolGrants')
                    if (!(await removeWorkspaceToolGrants(scope))) {
                        note = 'grants-not-saved'
                    }
                } catch {
                    note = 'grants-not-saved'
                }
                const { removeWorkspaceFolderUndo } = await import('../../mcp/folder/folderUndo')
                await removeWorkspaceFolderUndo(scope)
                return note
            } finally {
                releaseNodeWorkspace(id)
            }
        },
    })
}
