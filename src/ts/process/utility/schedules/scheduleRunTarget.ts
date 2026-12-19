import type { Database } from '../../../storage/database.svelte'
import { requestTargetIdentity, type RequestTargetIdentity } from '../../request/requestTarget'
import { usageModelKey } from '../../../usage/usageCapture'
import { assistantAcceptsWork, findAssistant, type AssistantView } from '../assistants/assistantModel'
import { readAssistantBinding, type ConversationRecord } from '../conversations/conversationModel'
import { pinnedTargetIdentity } from '../presetConnection'
import type { TaskPreset } from '../taskPreset'

/**
 * What a scheduled run is bound to besides its stored definition: the preset it runs on and where that preset sends. Both
 * feed the arm hash (`scheduleArmHashInput(definition, model)`), so the arm writer and the runner must use these functions and
 * nothing else: a different input would read as a changed definition and never run.
 */

export type SchedulePresetRead = { ok: true, presetId: string } | { ok: false, reason: 'assistant' }

/**
 * The preset id a run on `record` uses: the bound assistant's own preset when the conversation is bound (in either mode, as
 * an attended send reads it), else the item's `presetId`. A binding that is unreadable, or an assistant that is gone,
 * unreadable or being deleted, refuses the run.
 */
export function schedulePresetId(record: ConversationRecord, itemPresetId: string): SchedulePresetRead {
    const binding = readAssistantBinding(record)
    if (binding.kind === 'none') {
        return { ok: true, presetId: itemPresetId }
    }
    if (binding.kind === 'unreadable') {
        return { ok: false, reason: 'assistant' }
    }
    const assistant = findAssistant(binding.id)
    if (assistant === undefined || !assistantAcceptsWork(binding.id)) {
        return { ok: false, reason: 'assistant' }
    }
    return { ok: true, presetId: assistant.presetId ?? itemPresetId }
}

/**
 * The assistant a run on `record` is bound to, as an attended send of that conversation reads it (`findAssistant` of the
 * record's binding, in either mode), or undefined for an unbound or unresolvable record. The persona, the interceptor
 * suppression and the pin resolution of a run take this, so they match the attended send.
 */
export function scheduleBoundAssistant(record: ConversationRecord): AssistantView | undefined {
    const binding = readAssistantBinding(record)
    return binding.kind === 'bound' ? findAssistant(binding.id) : undefined
}

/**
 * Where a run goes, as the arm hash's `model` input. A pinned preset is identified by what its connection resolves to (URL,
 * request model, format and the usage label), never by the connection's id or name, so renaming or re-picking an equal
 * connection changes nothing; a pin the connection list refuses is `null` and the run never fires. An unpinned preset follows
 * the global routing (`requestTargetIdentity`).
 */
export type ScheduleRunModel =
    | { kind: 'pinned', aiModel: string, url: string, requestModel: string, format: number, usageKey: string }
    | ({ kind: 'global' } & RequestTargetIdentity)

export function scheduleRunModel(db: Database, preset: TaskPreset): ScheduleRunModel | null {
    const pinned = pinnedTargetIdentity(db, preset.model, preset)
    if (pinned.kind === 'refused') {
        return null
    }
    if (pinned.kind === 'pinned') {
        const { url, requestModel, format } = pinned.target
        return { kind: 'pinned', aiModel: preset.model, url, requestModel, format, usageKey: usageModelKey(preset.model, db, requestModel) }
    }
    return { kind: 'global', ...requestTargetIdentity(preset.model, db) }
}
