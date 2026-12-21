import type { UtilityWorkspace } from '../../../storage/database.svelte'
import { DBState } from '../../../stores.svelte'
import { classifyConfig, isPlainObject } from './workspacePolicy'

/**
 * The memory switches of a workspace, stored in its config as `memory: { v: 1, personalIn?: true, chatsOut?: true }`.
 * `personalIn` lets a chat of the workspace recall the owner's memory outside workspaces; `chatsOut` lets a chat outside
 * workspaces recall the workspace's chats. Absent means off. A switch is only ever `true` or absent, so an off write
 * removes the field and a config never grows by being switched off.
 *
 * Read rule: a config `classifyConfig` calls unreadable reads `other`, so no member is honoured on a config that the
 * writers refuse; a `memory` value that is not a v1 object reads `other` too. Recall treats `other` as both switches off.
 */

export const WORKSPACE_MEMORY_KEY = 'memory'

export type WorkspaceMemorySwitch = 'personalIn' | 'chatsOut'

export type WorkspaceMemoryRead = { kind: 'switches', personalIn: boolean, chatsOut: boolean } | { kind: 'other' }

/** Whether a stored `memory` value is the v1 shape this build reads and writes. */
export function isV1WorkspaceMemory(value: unknown): value is Record<string, unknown> {
    return isPlainObject(value) && value.v === 1
}

/** The switches of a stored workspace config. Never throws. */
export function readWorkspaceMemory(config: unknown): WorkspaceMemoryRead {
    try {
        const gate = classifyConfig(config)
        if (gate.kind === 'unreadable') {
            return { kind: 'other' }
        }
        if (gate.kind === 'absent' || !Object.hasOwn(gate.config, WORKSPACE_MEMORY_KEY)) {
            return { kind: 'switches', personalIn: false, chatsOut: false }
        }
        const stored = gate.config[WORKSPACE_MEMORY_KEY]
        if (!isV1WorkspaceMemory(stored)) {
            return { kind: 'other' }
        }
        return { kind: 'switches', personalIn: stored.personalIn === true, chatsOut: stored.chatsOut === true }
    } catch {
        return { kind: 'other' }
    }
}

/** The switches of the workspace as it is now, or `gone` when no workspace has this id. Read live on every call. */
export function liveWorkspaceMemory(workspaceId: string): WorkspaceMemoryRead | { kind: 'gone' } {
    const list: unknown = DBState.db.utilityWorkspaces
    const workspace = Array.isArray(list)
        ? (list as UtilityWorkspace[]).find(candidate => isPlainObject(candidate) && candidate.id === workspaceId)
        : undefined
    return workspace === undefined ? { kind: 'gone' } : readWorkspaceMemory(workspace.config)
}
