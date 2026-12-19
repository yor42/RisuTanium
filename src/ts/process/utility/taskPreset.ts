import { language } from 'src/lang'
import type { JsonObject } from '../../storage/blockFrame'
import { isJsonObject, toPlainJson } from '../../storage/store2/codec/normalize'
import type { LLMParameter } from '../request/shared'

/**
 * A saved Utility task preset. These are the fields this build reads; the stored object is open, so a key it does not
 * know (a later build's) survives load, an edit of another field, a save and a page import. Nothing here rebuilds a
 * preset from this interface.
 */
export interface TaskPreset {
    id: string
    name: string
    instructions: string
    /** The model id the run is pinned to. */
    model: string
    /** A request value from 0 to 2; absent means the global setting. */
    temperature?: number
    /** The response token limit; absent means the global setting. */
    maxTokens?: number
    /**
     * The voice a Hybrid conversation speaks in: a literal string for good, sent verbatim as the first system text in Hybrid
     * only and never read in Utility. Structured voice data would take other keys. A value that is not a string (a later
     * build's) is ignored and never rewritten.
     */
    persona?: string
    /**
     * The connection this preset sends on, for a `reverse_proxy` or `xcustom:::` model in a pinnable format. Read by value,
     * so a key holding `undefined` behaves as an absent key and survives a save the same way:
     * `undefined` means the global setting, `''` means the pinned connection was removed (the send refuses and names the
     * preset; a connection deletion or a `.bin` import writes it, and a re-pick replaces it), and any other string is the pin.
     * A value that is not a string refuses as malformed. Every key below that concerns the pin is meaningful only with a pin.
     */
    connectionId?: string
    /** The pinned connection's name when it was picked; shown in the refusal and the editor, never used to resolve. */
    connectionLabel?: string
    /** The request model a pinned `reverse_proxy` sends; absent or `''` means the global `customProxyRequestModel`. */
    proxyRequestModel?: string
    /** The `LLMFormat` a pinned `reverse_proxy` sends in; absent means the global `customAPIFormat`. */
    proxyFormat?: number
    /** Sampler values on the provider's scale (not the global fields' x100); absent means the global setting. */
    topP?: number
    minP?: number
    topA?: number
    topK?: number
    repetitionPenalty?: number
    frequencyPenalty?: number
    presencePenalty?: number
    /** The global reasoning-effort code, -1 to 4. */
    reasoningEffort?: number
    /** The global verbosity code, 0 to 2. */
    verbosity?: number
    thinkingTokens?: number
    thinkingType?: ThinkingTypeValue
    adaptiveThinkingEffort?: AdaptiveEffortValue
    deepseekThinking?: DeepseekThinkingValue
}

export type ThinkingTypeValue = 'off' | 'budget' | 'adaptive'
export type AdaptiveEffortValue = 'low' | 'medium' | 'high' | 'xhigh' | 'max'
export type DeepseekThinkingValue = 'enabled' | 'disabled'

export const THINKING_TYPES: readonly ThinkingTypeValue[] = ['off', 'budget', 'adaptive']
export const ADAPTIVE_EFFORTS: readonly AdaptiveEffortValue[] = ['low', 'medium', 'high', 'xhigh', 'max']
export const DEEPSEEK_THINKING: readonly DeepseekThinkingValue[] = ['enabled', 'disabled']

/** The thinking settings a preset replaces for one request; a key that is absent keeps the global setting. */
export type ThinkingOverrides = {
    thinkingType?: ThinkingTypeValue
    adaptiveThinkingEffort?: AdaptiveEffortValue
    deepseekThinking?: DeepseekThinkingValue
}

type NumberRule = { key: keyof TaskPreset, parameter: LLMParameter, min: number, max?: number, integer: boolean }

/** The numeric sampler keys, their request parameter and their validated range. */
export const SAMPLER_RULES: readonly NumberRule[] = [
    { key: 'topP', parameter: 'top_p', min: 0, max: 1, integer: false },
    { key: 'minP', parameter: 'min_p', min: 0, max: 1, integer: false },
    { key: 'topA', parameter: 'top_a', min: 0, max: 1, integer: false },
    { key: 'topK', parameter: 'top_k', min: 0, integer: true },
    { key: 'repetitionPenalty', parameter: 'repetition_penalty', min: 0, max: 2, integer: false },
    { key: 'frequencyPenalty', parameter: 'frequency_penalty', min: -2, max: 2, integer: false },
    { key: 'presencePenalty', parameter: 'presence_penalty', min: -2, max: 2, integer: false },
    { key: 'reasoningEffort', parameter: 'reasoning_effort', min: -1, max: 4, integer: true },
    { key: 'verbosity', parameter: 'verbosity', min: 0, max: 2, integer: true },
    { key: 'thinkingTokens', parameter: 'thinking_tokens', min: 0, integer: true },
]

function numberFits(value: unknown, rule: NumberRule): value is number {
    return typeof value === 'number' && Number.isFinite(value) && (!rule.integer || Number.isInteger(value))
        && value >= rule.min && (rule.max === undefined || value <= rule.max)
}

export const TASK_PRESET_TEMPERATURE_MAX = 2

/** The persona text of `preset`: its `persona` property when that is a string, else ''. */
export function personaOf(preset: object): string {
    const persona = (preset as { persona?: unknown }).persona
    return typeof persona === 'string' ? persona : ''
}

/** Whether `preset` carries persona text that is not blank. */
export function hasPersona(preset: object): boolean {
    return personaOf(preset).trim() !== ''
}

/**
 * The problems with the R1 fields of `value`, one message per problem; an empty list means usable. It reads only and
 * never builds a new object, so it cannot drop a key it does not know.
 */
export function validateTaskPreset(value: unknown): string[] {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
        return [language.utility.problemNotObject]
    }
    const record = value as Record<string, unknown>
    const errors: string[] = []
    for (const name of ['id', 'name', 'instructions', 'model'] as const) {
        if (typeof record[name] !== 'string') {
            errors.push(language.utility.problemNotString(name))
        }
    }
    const temperature = record.temperature
    if (temperature !== undefined && (typeof temperature !== 'number' || !Number.isFinite(temperature) || temperature < 0 || temperature > TASK_PRESET_TEMPERATURE_MAX)) {
        errors.push(language.utility.problemTemperature(TASK_PRESET_TEMPERATURE_MAX))
    }
    const maxTokens = record.maxTokens
    if (maxTokens !== undefined && (typeof maxTokens !== 'number' || !Number.isInteger(maxTokens) || maxTokens < 1)) {
        errors.push(language.utility.problemMaxTokens)
    }
    for (const name of ['connectionId', 'connectionLabel', 'proxyRequestModel'] as const) {
        if (record[name] !== undefined && typeof record[name] !== 'string') {
            errors.push(language.utility.problemNotString(name))
        }
    }
    const proxyFormat = record.proxyFormat
    if (proxyFormat !== undefined && (typeof proxyFormat !== 'number' || !Number.isInteger(proxyFormat))) {
        errors.push(language.utility.problemValue('proxyFormat'))
    }
    for (const rule of SAMPLER_RULES) {
        const value = record[rule.key]
        if (value !== undefined && !numberFits(value, rule)) {
            errors.push(language.utility.problemValue(rule.key))
        }
    }
    if (record.thinkingType !== undefined && !THINKING_TYPES.includes(record.thinkingType as ThinkingTypeValue)) {
        errors.push(language.utility.problemValue('thinkingType'))
    }
    if (record.adaptiveThinkingEffort !== undefined && !ADAPTIVE_EFFORTS.includes(record.adaptiveThinkingEffort as AdaptiveEffortValue)) {
        errors.push(language.utility.problemValue('adaptiveThinkingEffort'))
    }
    if (record.deepseekThinking !== undefined && !DEEPSEEK_THINKING.includes(record.deepseekThinking as DeepseekThinkingValue)) {
        errors.push(language.utility.problemValue('deepseekThinking'))
    }
    return errors
}

/**
 * The per-request parameter overrides of `preset`, only for the keys that are present. Call it for a preset that passed
 * `validateTaskPreset`: an out-of-range value is skipped here rather than sent.
 */
export function parameterOverridesOf(preset: object): Partial<Record<LLMParameter, number>> {
    const record = preset as Record<string, unknown>
    const overrides: Partial<Record<LLMParameter, number>> = {}
    for (const rule of SAMPLER_RULES) {
        const value = record[rule.key]
        if (numberFits(value, rule)) {
            overrides[rule.parameter] = value
        }
    }
    return overrides
}

/** The thinking overrides of `preset`, only for the keys that are present and valid. */
export function thinkingOverridesOf(preset: object): ThinkingOverrides {
    const record = preset as Record<string, unknown>
    const overrides: ThinkingOverrides = {}
    if (THINKING_TYPES.includes(record.thinkingType as ThinkingTypeValue)) {
        overrides.thinkingType = record.thinkingType as ThinkingTypeValue
    }
    if (ADAPTIVE_EFFORTS.includes(record.adaptiveThinkingEffort as AdaptiveEffortValue)) {
        overrides.adaptiveThinkingEffort = record.adaptiveThinkingEffort as AdaptiveEffortValue
    }
    if (DEEPSEEK_THINKING.includes(record.deepseekThinking as DeepseekThinkingValue)) {
        overrides.deepseekThinking = record.deepseekThinking as DeepseekThinkingValue
    }
    return overrides
}

/**
 * The page's live task presets as plain objects for a `.bin` import. It reads through a reactive proxy and returns a
 * copy that is structured-cloneable, does not follow later edits and keeps every key. An absent or non-list value gives
 * none, and an item that is not an object is left out. A string `connectionId` becomes `''` (its connection was replaced by
 * the import, so the pin refuses until the user picks one again); the label and the proxy fields stay.
 */
export function importableTaskPresets(value: unknown): JsonObject[] {
    const plain = toPlainJson(value)
    if (!Array.isArray(plain)) {
        return []
    }
    return plain.filter(isJsonObject).map((item) => typeof item.connectionId === 'string' ? { ...item, connectionId: '' } : item)
}
