import { assistantAcceptsWork, findAssistant } from 'src/ts/process/utility/assistants/assistantModel'
import { canStartHybrid } from 'src/ts/process/utility/assistants/hybridPersona'
import { hasPersona } from 'src/ts/process/utility/taskPreset'
import { getUtilityMode, setUtilityWorkspace, utilityConversation, utilitySelection } from 'src/ts/process/utility/utilityConversation.svelte'
import { applyWorkspacePreset, type WorkspacePresetOutcome } from 'src/ts/process/utility/workspace/workspaceConfig'
import { DBState } from 'src/ts/stores.svelte'

/**
 * Binds the open conversation to workspace `id` (null: none) and applies the workspace's remembered task preset to an
 * empty conversation. 'refused' means the conversation could not change workspace (turns, a send or a live run); 'none'
 * means no workspace was picked, so no preset applies. Otherwise the outcome of the preset rule.
 */
export function pickUtilityWorkspace(id: string | null): 'refused' | 'none' | WorkspacePresetOutcome {
    if (!setUtilityWorkspace(id)) {
        return 'refused'
    }
    if (id === null) {
        return 'none'
    }
    // The turn count is read after the pick, so a conversation with turns (which cannot change workspace) is never touched.
    const stored = DBState.db.utilityWorkspaces?.find((workspace) => workspace.id === id)
    return applyWorkspacePreset({
        config: stored?.config,
        messageCount: utilityConversation.turns.length,
        presetIds: (DBState.db.taskPresets ?? []).map((preset) => preset.id),
        selection: utilitySelection,
        mode: getUtilityMode(),
        personaPresetIds: (DBState.db.taskPresets ?? []).filter((preset) => hasPersona(preset)).map((preset) => preset.id),
        bound: utilityConversation.assistantId !== null,
    })
}

/**
 * Whether the target of a Home start chip still exists: a preset chip needs a preset that exists (in Hybrid, one that
 * carries a persona), an assistant chip needs an assistant that accepts work with an existing preset (in Hybrid, also a
 * persona on it or its preset), a workspace chip needs the workspace record. Absent lists read as empty. The engine binds
 * any workspace id without checking it, so the entry asks this before it clears anything.
 */
export function homeStartTargetExists(mode: 'hybrid' | 'utility', target: { workspaceId?: string, presetId?: string, assistantId?: string }): boolean {
    if (target.assistantId !== undefined) {
        // A Hybrid start from an assistant needs a persona (`canStartHybrid`); a Utility start needs only that it accepts work.
        const startable = assistantAcceptsWork(target.assistantId) && (mode !== 'hybrid' || canStartHybrid(target.assistantId))
        const assistant = startable ? findAssistant(target.assistantId) : undefined
        if (assistant === undefined || !(DBState.db.taskPresets ?? []).some((preset) => preset.id === assistant.presetId)) {
            return false
        }
    }
    if (target.presetId !== undefined) {
        const preset = (DBState.db.taskPresets ?? []).find((candidate) => candidate.id === target.presetId)
        if (preset === undefined || (mode === 'hybrid' && !hasPersona(preset))) {
            return false
        }
    }
    if (target.workspaceId !== undefined) {
        if (!(DBState.db.utilityWorkspaces ?? []).some((workspace) => workspace.id === target.workspaceId)) {
            return false
        }
    }
    return true
}

/** `homeStartTargetExists` for the Hybrid Home. */
export function hybridStartTargetExists(target: { workspaceId?: string, presetId?: string }): boolean {
    return homeStartTargetExists('hybrid', target)
}
