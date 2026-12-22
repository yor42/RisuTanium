import { DBState } from '../../../stores.svelte'
import { personaOf } from '../taskPreset'
import { assistantAcceptsWork, findAssistant, type AssistantView } from './assistantModel'
import { BUILTIN_IRIS_PERSONA, isBuiltinIris } from './builtinIris'

/**
 * The persona a Hybrid send carries: the assistant's own persona when `view` is given and its persona is a string that is
 * not blank, otherwise the preset's persona. An unbound chat passes no view and so always gets the preset's persona. The
 * text is sent as written. The built-in Iris with no non-blank string persona of its own (including a stored persona this build
 * cannot read) sends the shipped Iris text ahead of any preset, whatever the "voice" setting says.
 */
export function sendPersonaOf(view: AssistantView | undefined, preset: object): string {
    if (view !== undefined && typeof view.persona === 'string' && view.persona.trim() !== '') {
        return view.persona
    }
    if (view !== undefined && isBuiltinIris(view.id)) {
        return BUILTIN_IRIS_PERSONA
    }
    return personaOf(preset)
}

/**
 * The one persona rule for a Hybrid start from an assistant: the assistant accepts work (it is readable and its deletion has
 * not begun), its preset exists and a persona is on the assistant or on that preset (`sendPersonaOf`). Pure over the page's
 * stored lists; it writes nothing. Every Hybrid entry that binds an assistant asks this: the manager's Start chat, Home's
 * start, Quick Chat, the startup resume and the switch of a bound chat to Hybrid.
 */
export function canStartHybrid(assistantId: string): boolean {
    if (!assistantAcceptsWork(assistantId)) {
        return false
    }
    const view = findAssistant(assistantId)
    const presetId = view?.presetId
    const preset = presetId === undefined || presetId === null ? undefined : (DBState.db.taskPresets ?? []).find((candidate) => candidate.id === presetId)
    return preset !== undefined && sendPersonaOf(view, preset).trim() !== ''
}
