import type { ToolLoopFolder, ToolLoopGrants } from '../request/toolLoop'
import type { AdvertisedTool, LooseTools } from './advertisedFor'
import type { RunSkill } from './library/runSkills'
import type { NodeRunFolder } from './nodeWorkspace/nodeWorkspace'
import type { TurnScopeInput } from './turnScope'

/**
 * What a run's scope is made of before it is built, split in two so each run owner keeps its own order: the folders are
 * resolved first (async, reading none of the gate booleans), and the scope is assembled afterwards in one synchronous step with
 * the booleans read at that moment. Importable without the attended conversation module. This module assigns no loop field;
 * `applyTurnScope` is the only writer.
 */

/**
 * What a workspace's real folder is on this device right now. `unavailable`: this page cannot use a folder (no consent read,
 * no native call). `not-bound`: no consent, or the native side does not honour it. `missing`: consent exists but the root is
 * gone or cannot be checked, or, with `inSyncFolder`, it is there but is, or is inside, the sync folder, which no tool may use.
 * `bound`: consent and a present root.
 */
export type RunFolder =
    | { kind: 'unavailable' }
    | { kind: 'not-bound' }
    | { kind: 'missing', inSyncFolder?: true }
    | { kind: 'bound', folder: ToolLoopFolder }

/**
 * The one mapping from consent plus the native root check to a folder state, shared by the run owner and the folder UI. It
 * judges consent and `folderRootCheck` (the gate's own check) only, never the workspace's label or record. Never throws.
 */
export async function resolveRunFolder(workspaceId: string): Promise<RunFolder> {
    try {
        const { folderAvailable, getFolderConsent } = await import('../mcp/folder/folderConsent')
        if (!folderAvailable()) {
            return { kind: 'unavailable' }
        }
        const canon = await getFolderConsent(workspaceId)
        if (canon === null) {
            return { kind: 'not-bound' }
        }
        const { folderRootCheck } = await import('../mcp/folder/folderGate')
        const folder: ToolLoopFolder = { workspaceId, canon }
        const checked = await folderRootCheck(folder)
        if (checked === 'sync-folder') {
            return { kind: 'missing', inSyncFolder: true }
        }
        return checked === 'ok' ? { kind: 'bound', folder } : checked === 'no-folder' ? { kind: 'not-bound' } : { kind: 'missing' }
    } catch (error) {
        console.error(error)
        return { kind: 'missing' }
    }
}

export type RunScopeFolders = {
    /** The run workspace's real folder, when bound. */
    folder: ToolLoopFolder | null
    /** The workspace folder's state; null when the run has no workspace. */
    folderState: RunFolder['kind'] | null
    /** The assistant's server folder, when bound. */
    assistantFolder: ToolLoopFolder | null
    /** The assistant folder's state; null when none was looked up. */
    assistantState: NodeRunFolder['kind'] | null
    /** Whether any folder the run holds consent for could not be reached: the owner tells the user once. */
    missing: boolean
}

/**
 * The folders of one run. The workspace's folder comes first (through `resolveRunFolder`); then, only when the run has an
 * assistant, `files` is set and `signal` is not aborted, the assistant's server folder (through `resolveNodeRunFolder`, judged
 * by the run's virtual workspace). Never throws, and reads none of the gate booleans.
 */
export async function resolveRunScopeFolders(input: { workspaceId: string | null, assistantId: string | null, files: boolean, signal: AbortSignal }): Promise<RunScopeFolders> {
    const { workspaceId, assistantId, files, signal } = input
    let folder: ToolLoopFolder | null = null
    let folderState: RunFolder['kind'] | null = null
    if (workspaceId !== null) {
        const resolved = await resolveRunFolder(workspaceId)
        folderState = resolved.kind
        folder = resolved.kind === 'bound' ? resolved.folder : null
    }
    let assistantFolder: ToolLoopFolder | null = null
    let assistantState: NodeRunFolder['kind'] | null = null
    if (assistantId !== null && files && !signal.aborted) {
        const { resolveNodeRunFolder } = await import('./nodeWorkspace/nodeWorkspace')
        const resolved = await resolveNodeRunFolder(assistantId, workspaceId)
        assistantState = resolved.kind
        assistantFolder = resolved.kind === 'bound' ? resolved.folder : null
    }
    return { folder, folderState, assistantFolder, assistantState, missing: folderState === 'missing' || assistantState === 'missing' }
}

/** `appData` is declared through `Record` so the only source literal that assigns the app-data flag stays the run owner's. */
export type RunScopeAssembly = Record<'appData', boolean> & {
    mode: 'utility' | 'hybrid'
    workspaceId: string | null
    /** A plugin provider or a text-only model type is offered no tool: the scope is empty. */
    toolFree: boolean
    folder: ToolLoopFolder | null
    assistantFolder: ToolLoopFolder | null
    /** The pure tools are allowed by the model and the built-in switch (they are offered only without a workspace). */
    pureAllowed: boolean
    checklistAllowed: boolean
    subTasks: boolean
    canRemind: boolean
    propose: boolean
    skills?: readonly RunSkill[]
    scripts?: readonly AdvertisedTool[]
    servers?: readonly AdvertisedTool[]
    /** The tools of the servers picked for a scheduled run; offered only without a workspace. */
    services?: readonly AdvertisedTool[]
    /** The user's skills and servers for chats without a workspace; only the attended conversation passes them. */
    loose?: LooseTools
    grants?: ToolLoopGrants | null
}

/**
 * The `buildTurnScope` input of one run, synchronous. The pure tools are offered only without a workspace, and delegation and
 * reminders only with them; a run with no tools builds an empty scope; the loop's folder is the workspace's own, else the
 * assistant's.
 */
export function assembleRunScope(input: RunScopeAssembly): TurnScopeInput {
    if (input.toolFree) {
        return { mode: input.mode, workspace: null }
    }
    const { appData } = input
    const pure = input.workspaceId === null && input.pureAllowed
    return {
        mode: input.mode,
        workspace: input.workspaceId === null ? null : { id: input.workspaceId },
        folder: input.folder ?? input.assistantFolder,
        assistantFolder: input.assistantFolder,
        skills: input.skills,
        scripts: input.scripts,
        servers: input.servers,
        services: input.services,
        ...(input.loose === undefined ? {} : { loose: input.loose }),
        pure,
        checklist: input.checklistAllowed,
        remind: pure && input.canRemind,
        delegate: pure && input.subTasks,
        appData,
        propose: input.propose,
        grants: input.grants,
    }
}
