import { language } from '../../lang'
import { startHomeConversation } from '../../lib/Utility/hybridEntry'
import { assistantAcceptsWork, findAssistant } from '../process/utility/assistants/assistantModel'
import { canStartHybrid } from '../process/utility/assistants/hybridPersona'
import { hasPersona, validateTaskPreset } from '../process/utility/taskPreset'
import { DBState } from '../stores.svelte'
import { closeManager } from './managerOpen'

export type ManagerStartMode = 'utility' | 'hybrid'

/** A preset, or an assistant (which is Hybrid's: its own preset is the one the chat uses). */
export type ManagerStartTarget = { presetId: string } | { assistantId: string }

export interface ManagerStartState {
    enabled: boolean
    /** Why the button is off; set exactly when `enabled` is false. */
    reason?: string
}

/** Whether Start chat may run in `mode` for `target`, and the reason when it may not. Hybrid needs a persona on the preset. */
export function managerStartState(mode: ManagerStartMode, target: ManagerStartTarget): ManagerStartState {
    if ('assistantId' in target) {
        return assistantStartState(mode, target.assistantId)
    }
    const preset = (DBState.db.taskPresets ?? []).find((candidate) => candidate.id === target.presetId)
    if (preset === undefined) {
        return { enabled: false, reason: language.utility.manager.startPresetGone }
    }
    if (validateTaskPreset(preset).length > 0) {
        return { enabled: false, reason: language.utility.manager.startDamaged }
    }
    if (mode === 'hybrid' && !hasPersona(preset)) {
        return { enabled: false, reason: language.utility.manager.startNeedsPersona }
    }
    return { enabled: true }
}

// An assistant starts Hybrid only; the Utility start of an assistant stays closed until the mode gate lifts.
function assistantStartState(mode: ManagerStartMode, assistantId: string): ManagerStartState {
    const view = findAssistant(assistantId)
    if (view === undefined || !assistantAcceptsWork(assistantId)) {
        return { enabled: false, reason: language.utility.manager.startAssistantGone }
    }
    const preset = (DBState.db.taskPresets ?? []).find((candidate) => candidate.id === view.presetId)
    if (preset === undefined) {
        return { enabled: false, reason: language.utility.manager.startAssistantChoosePreset }
    }
    if (validateTaskPreset(preset).length > 0) {
        return { enabled: false, reason: language.utility.manager.startDamaged }
    }
    if (mode !== 'hybrid') {
        return { enabled: false, reason: language.utility.manager.startAssistantHybridOnly }
    }
    if (!canStartHybrid(assistantId)) {
        return { enabled: false, reason: language.utility.manager.startHybridNeedsPersona }
    }
    return { enabled: true }
}

/** Starts a fresh conversation in `mode` on the preset or the assistant. The manager closes only when the start went through; a declined ask keeps it open. */
export async function startFromManager(mode: ManagerStartMode, target: ManagerStartTarget): Promise<boolean> {
    if (!managerStartState(mode, target).enabled) {
        return false
    }
    const started = await startHomeConversation(mode, target)
    if (started) {
        closeManager()
    }
    return started
}
