import { DBState } from '../../../stores.svelte'
import { hasPersona } from '../taskPreset'
import { assistantAcceptsWork, findAssistant } from './assistantModel'

/**
 * The one persona rule for a Hybrid start from an assistant: the assistant accepts work (it is readable and its deletion has
 * not begun), its preset exists and that preset carries a persona. Pure over the page's stored lists; it writes nothing.
 * Every Hybrid entry that binds an assistant asks this: the manager's Start chat, Home's start, Quick Chat and the startup
 * resume.
 */
export function canStartHybrid(assistantId: string): boolean {
    if (!assistantAcceptsWork(assistantId)) {
        return false
    }
    const presetId = findAssistant(assistantId)?.presetId
    const preset = presetId === undefined || presetId === null ? undefined : (DBState.db.taskPresets ?? []).find((candidate) => candidate.id === presetId)
    return preset !== undefined && hasPersona(preset)
}
