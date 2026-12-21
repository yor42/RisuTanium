import { stripShareSecrets } from 'src/ts/shareStrip'
import type { botPreset } from 'src/ts/storage/database.svelte'

export type PresetFieldClass = 'secret' | 'destination' | 'meta' | 'setting'

/**
 * What a restore does with each preset field. `secret` is blanked in every
 * stored snapshot; `destination` is an endpoint, informational and kept on
 * restore; `meta` is identity (never overwritten by a restore); the rest is
 * a setting. The `satisfies` clause makes a new or removed `botPreset` field
 * fail the type check until it is classified here.
 */
export const PRESET_FIELD_CLASS = {
    name: 'meta',
    id: 'meta',
    folderId: 'meta',
    slot: 'meta',
    apiType: 'setting',
    openAIKey: 'secret',
    localNetworkMode: 'setting',
    localNetworkTimeoutSec: 'setting',
    mainPrompt: 'setting',
    jailbreak: 'setting',
    globalNote: 'setting',
    temperature: 'setting',
    maxContext: 'setting',
    maxResponse: 'setting',
    frequencyPenalty: 'setting',
    PresensePenalty: 'setting',
    formatingOrder: 'setting',
    aiModel: 'setting',
    subModel: 'setting',
    currentPluginProvider: 'setting',
    textgenWebUIStreamURL: 'destination',
    textgenWebUIBlockingURL: 'destination',
    forceReplaceUrl: 'destination',
    forceReplaceUrl2: 'destination',
    promptPreprocess: 'setting',
    bias: 'setting',
    proxyRequestModel: 'setting',
    openrouterRequestModel: 'setting',
    openrouterRequestModelName: 'setting',
    proxyKey: 'secret',
    proxyConnectionId: 'destination',
    ooba: 'setting',
    ainconfig: 'setting',
    koboldURL: 'destination',
    NAISettings: 'setting',
    autoSuggestPrompt: 'setting',
    autoSuggestPrefix: 'setting',
    autoSuggestClean: 'setting',
    promptTemplate: 'setting',
    NAIadventure: 'setting',
    NAIappendName: 'setting',
    localStopStrings: 'setting',
    customProxyRequestModel: 'setting',
    reverseProxyOobaArgs: 'setting',
    top_p: 'setting',
    promptSettings: 'setting',
    repetition_penalty: 'setting',
    min_p: 'setting',
    top_a: 'setting',
    openrouterProvider: 'setting',
    useInstructPrompt: 'setting',
    customPromptTemplateToggle: 'setting',
    templateDefaultVariables: 'setting',
    moduleIntergration: 'setting',
    top_k: 'setting',
    instructChatTemplate: 'setting',
    JinjaTemplate: 'setting',
    jsonSchemaEnabled: 'setting',
    jsonSchema: 'setting',
    strictJsonSchema: 'setting',
    extractJson: 'setting',
    groupTemplate: 'setting',
    groupOtherBotRole: 'setting',
    seperateParametersEnabled: 'setting',
    seperateParameters: 'setting',
    customAPIFormat: 'setting',
    systemContentReplacement: 'setting',
    systemRoleReplacement: 'setting',
    enableCustomFlags: 'setting',
    customFlags: 'setting',
    image: 'setting',
    regex: 'setting',
    reasonEffort: 'setting',
    thinkingTokens: 'setting',
    thinkingType: 'setting',
    deepseekThinkingType: 'setting',
    adaptiveThinkingEffort: 'setting',
    deepseekReasoningEffort: 'setting',
    outputImageModal: 'setting',
    seperateModelsForAxModels: 'setting',
    seperateModels: 'setting',
    modelTools: 'setting',
    fallbackModels: 'setting',
    fallbackWhenBlankResponse: 'setting',
    verbosity: 'setting',
    dynamicOutput: 'setting',
} as const satisfies Record<keyof botPreset, PresetFieldClass>

/**
 * Blanks every credential of a preset in place, by the registry walk that
 * preset share export uses: a present key becomes `''`, an absent key stays
 * absent, and nothing is ever deleted.
 */
export function blankPresetSecrets<T extends object>(value: T): T {
    stripShareSecrets(value, 'botPreset')
    return value
}

/** A deep copy of `preset` with its credentials blanked; `preset` is not touched. */
export function snapshotPreset(preset: botPreset): botPreset {
    return blankPresetSecrets(safeStructuredClone(preset))
}
