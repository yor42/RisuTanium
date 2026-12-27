import { FORK_ONLY_HYPA_MODELS, UPSTREAM_HYPA_MODELS } from 'src/ts/process/memory/embeddingModels'
import { OWN_SERVER_REASONING } from 'src/ts/model/ownServerReasoning'
import { HOME_MODES } from 'src/ts/storage/homeModes'
import type { Database, SeparateParameters, StoredDatabase } from 'src/ts/storage/database.svelte'

/**
 * The content of "Export settings for bug report". People attach it to public issues, so it is an allow-list.
 *
 * Invariants:
 * - Every database field has exactly one rule in `REPORT_RULES`. A field without one fails the type check and
 *   `settingsReport.test.ts`, and at run time only adds to `unknownFields`.
 * - A stored string reaches the report only when it equals a member of a closed list held by the app. Every other string,
 *   and every stored object key the rules do not name, is reported as a fixed marker or not at all.
 * - A value of another type than its rule expects is reported as `WRONG_TYPE`, never as itself.
 * - The database is only read.
 */

export const FILLED = '(filled, left out)'
export const EMPTY = '(empty)'
export const CUSTOM = '(custom)'
export const WRONG_TYPE = '(unexpected type, left out)'

export type ReportValue = string | number | boolean | null | ReportValue[] | { [key: string]: ReportValue }

export type ReportRule =
    /** A switch or a finite number, kept. */
    | { kind: 'bool' } | { kind: 'num' }
    /** A string from a closed list, kept; any other string is `CUSTOM`. */
    | { kind: 'choice', values: readonly string[] }
    /** An array of such strings or of finite numbers. */
    | { kind: 'choices', values: readonly string[] } | { kind: 'nums' }
    /** A model id, or an array of them: a built-in id is kept, any other is `CUSTOM`. */
    | { kind: 'model' } | { kind: 'models' }
    /** Text a person can write: only whether there is any. */
    | { kind: 'text' }
    /** A list or a keyed object: only how many entries it has. */
    | { kind: 'count' }
    /** An object whose named members have their own rules. */
    | { kind: 'group', members: Readonly<Record<string, ReportRule>> }
    /** Never described; a top-level field is named in `leftOut`. */
    | { kind: 'out' }

export interface SettingsReportOptions {
    isBuiltInModel: (id: string) => boolean
    meta: { [key: string]: string | boolean }
}

const bool: ReportRule = { kind: 'bool' }
const num: ReportRule = { kind: 'num' }
const nums: ReportRule = { kind: 'nums' }
const model: ReportRule = { kind: 'model' }
const models: ReportRule = { kind: 'models' }
const text: ReportRule = { kind: 'text' }
const count: ReportRule = { kind: 'count' }
const out: ReportRule = { kind: 'out' }
const choice = (...values: string[]): ReportRule => ({ kind: 'choice', values })
const choices = (...values: string[]): ReportRule => ({ kind: 'choices', values })

/** The rules of a nested object; a member of `T` without a rule fails the type check. */
function group<T extends object>(members: { [K in keyof Required<T>]: ReportRule }): ReportRule {
    return { kind: 'group', members: members as Readonly<Record<string, ReportRule>> }
}

const thinkingType = choice('off', 'budget', 'adaptive')
const adaptiveEffort = choice('low', 'medium', 'high', 'xhigh', 'max')
const deepseekEffort = choice('low', 'high', 'max')
const inputMode = choice('list', 'manual')
const taskMode = choice('same', 'own')

const separateParameters = group<SeparateParameters>({
    temperature: num, top_k: num, repetition_penalty: num, min_p: num, top_a: num, top_p: num, frequency_penalty: num,
    presence_penalty: num, reasoning_effort: num, thinking_tokens: num, thinking_type: thinkingType,
    deepseek_thinking_type: choice('off', 'enabled'), adaptive_thinking_effort: adaptiveEffort,
    deepseek_reasoning_effort: deepseekEffort, outputImageModal: bool, verbosity: num,
})

export const REPORT_RULES: { readonly [K in keyof Required<StoredDatabase>]: ReportRule } = {
    //#region people, characters, chats and other content
    characters: count, characterOrder: count, trashOrigins: count, loreBook: count, loreBookPage: num, globalscript: count,
    personas: count, selectedPersona: num, username: out, userIcon: out, userNote: out, personaPrompt: out,
    modules: count, enabledModules: count, moduleIntergration: text, plugins: count, pluginV2: count,
    pluginCustomStorage: count, currentPluginProvider: text, loadouts: count, lastLoadedLoadoutName: text,
    loadoutApplyOptions: group<Database['loadoutApplyOptions']>({ modules: bool, globalVariables: bool, preset: bool, persona: bool }),
    customSidebarItems: count, blockedRealmCreators: count, chatDrafts: count, globalChatVariables: count,
    risutaniumCharMeta: out, risutaniumPluginMeta: out, risutaniumModulePresets: out, risutaniumPersonaModules: out,
    upstreamKvBlocks: out,
    //#endregion

    //#region Utility, Hybrid and Iris
    taskPresets: count, utilityWorkspaces: count, utilityConversations: count, irisHistoryImports: out,
    utilityHistoryLimits: group<{ count: number, turnBytes: number, summaryBytes: number, conversationBytes: number, totalBytes: number }>({
        count: num, turnBytes: num, summaryBytes: num, conversationBytes: num, totalBytes: num,
    }),
    utilityToolRounds: num, irisToolRounds: num, irisCardLimit: num, irisHigherLimits: bool, irisPendingDeleteLimit: num,
    irisPendingCreateLimit: num, utilityLibrary: count, utilityMcpServers: count, slashCommands: count, utilityAssistants: count,
    defaultUtilityAssistantId: out, sideChatAssistantId: out, utilityMemory: out, utilitySchedules: count,
    utilityLibraryLimits: group<NonNullable<Database['utilityLibraryLimits']>>({
        fileBytes: num, entryFiles: num, entryBytes: num, entries: num, totalBytes: num,
    }),
    irisEnabled: bool, assistantPersona: choice('iris', 'plain'),
    visibleModes: choices(...HOME_MODES), hideUnusedModes: bool, lastHomeMode: choice(...HOME_MODES),
    //#endregion

    //#region keys, accounts and addresses
    connections: count, proxyConnectionId: out, authRefreshes: out,
    openAIKey: out, proxyKey: out, forceReplaceUrl: out, claudeAPIKey: out, novellistAPI: out, openrouterKey: out, nanogptKey: out,
    mancerHeader: out, mistralKey: out, ollamaApiKey: out, cohereAPIKey: out, vertexPrivateKey: out, OaiCompAPIKeys: out,
    google: out, novelai: out, hordeConfig: out, NAIApiKey: out, elevenLabKey: out, supaMemoryKey: out, hypaMemoryKey: out,
    voyageApiKey: out, huggingfaceKey: out, fishSpeechKey: out, stabilityKey: out, falToken: out,
    vertexClientEmail: out, vertexAccessToken: out, vertexAccessTokenExpires: out, vertexRegion: out,
    deeplOptions: out, deeplXOptions: out, hypaCustomSettings: out, nanogptSubscriptionState: out,
    textgenWebUIStreamURL: text, textgenWebUIBlockingURL: text, koboldURL: text, webUiUrl: text, NAIImgUrl: text, voicevoxUrl: text,
    ollamaURL: text, comfyUiUrl: text, hubServerType: text, requestLocation: text,
    //#endregion

    //#region presets and prompts
    botPresets: count, botPresetsId: num, presetFolders: count, presetFieldLocks: count, presetChain: text, presetRegex: count,
    mainPrompt: text, jailbreak: text, jailbreakToggle: bool, globalNote: text, additionalPrompt: text, descriptionPrefix: text,
    supaMemoryPrompt: text, emotionPrompt: text, emotionPrompt2: text, autoSuggestPrompt: text, autoSuggestPrefix: text,
    autoSuggestClean: bool, promptTemplate: count, customPromptTemplateToggle: text, templateDefaultVariables: text,
    promptSettings: group<Database['promptSettings']>({
        assistantPrefill: text, postEndInnerFormat: text, sendChatAsSystem: bool, sendName: bool, utilOverride: bool,
        customChainOfThought: bool, maxThoughtTagDepth: num, trimStartNewChat: bool,
    }),
    promptPreprocess: bool, useInstructPrompt: bool, JinjaTemplate: text,
    instructChatTemplate: choice('chatml', 'llama3', 'gpt2', 'gemma', 'mistral', 'llama2', 'vicuna', 'alpaca', 'jinja'),
    formatingOrder: choices('main', 'jailbreak', 'chats', 'lorebook', 'globalNote', 'authorNote', 'lastChat', 'description', 'postEverything', 'personaPrompt'),
    groupTemplate: text, groupOtherBotRole: choice('user', 'assistant', 'system'), systemContentReplacement: text,
    systemRoleReplacement: choice('user', 'assistant'), igpPrompt: text, OAIPrediction: text, jsonSchemaEnabled: bool, jsonSchema: text,
    strictJsonSchema: bool, extractJson: text, chainOfThought: bool, echoMessage: text, echoDelay: num,
    //#endregion

    //#region models and parameters
    apiType: model, aiModel: model, subModel: model, proxyRequestModel: model, customProxyRequestModel: model,
    openrouterRequestModel: model, openrouterRequestModelName: model, openrouterInputMode: inputMode, openrouterMiddleOut: bool,
    openrouterFallback: bool,
    openrouterProvider: group<Database['openrouterProvider']>({ order: count, only: count, ignore: count }),
    nanogptRequestModel: model, nanogptRequestModelName: model, nanogptInputMode: inputMode, nanogptProvider: text,
    nanogptUseSubscriptionEndpoint: bool, ollamaModel: model, ollamaModelSource: choice('local', 'cloud'), ollamaInputMode: inputMode,
    ollamaRequestFormat: num, ollamaModelName: model, ollamaCloudModel: model, ollamaCloudModelName: model,
    ollamaThinkingMode: choice('auto', 'off', 'on', 'low', 'medium', 'high'), customModels: count,
    seperateModelsForAxModels: bool, doNotChangeSeperateModels: bool,
    seperateModels: group<Database['seperateModels']>({ memory: model, emotion: model, translate: model, otherAx: model }),
    fallbackModels: group<Database['fallbackModels']>({ memory: models, emotion: models, translate: models, otherAx: models, model: models }),
    doNotChangeFallbackModels: bool, fallbackWhenBlankResponse: bool, dynamicModelRegistry: bool, auxModelUnderModelSettings: bool,
    temperature: num, maxContext: num, maxResponse: num, frequencyPenalty: num, PresensePenalty: num, top_p: num, top_k: num,
    repetition_penalty: num, min_p: num, top_a: num, genTime: num, generationSeed: num, reasoningEffort: num, verbosity: num,
    thinkingTokens: num, thinkingType, deepseekThinkingType: choice('off', 'enabled'), adaptiveThinkingEffort: adaptiveEffort,
    deepseekReasoningEffort: deepseekEffort, bias: count, localStopStrings: count, additionalParams: count,
    applyAdditionalParamsToAll: bool, customAPIFormat: num, customFlags: nums, enableCustomFlags: bool, customApiReasoning: choices(...OWN_SERVER_REASONING), modelTools: choices('search'),
    customTokenizer: choice('tik', 'mistral', 'novelai', 'claude', 'llama', 'llama3', 'novellist', 'gemma', 'cohere', 'deepseek', 'deepseek-v4', 'glm4', 'glm5'),
    googleClaudeTokenizing: bool, useTokenizerCaching: bool,
    seperateParametersEnabled: bool, seperateParametersByModel: bool, disableSeperateParameterChangeOnPresetChange: bool,
    seperateParameters: group<Database['seperateParameters']>({
        memory: separateParameters, emotion: separateParameters, translate: separateParameters, otherAx: separateParameters,
        overrides: count,
        taskModes: group<Record<'memory' | 'emotion' | 'translate' | 'otherAx', string>>({ memory: taskMode, emotion: taskMode, translate: taskMode, otherAx: taskMode }),
    }),
    ooba: group<Database['ooba']>({
        max_new_tokens: num, do_sample: bool, temperature: num, top_p: num, typical_p: num, repetition_penalty: num,
        encoder_repetition_penalty: num, top_k: num, min_length: num, no_repeat_ngram_size: num, num_beams: num, penalty_alpha: num,
        length_penalty: num, early_stopping: bool, seed: num, add_bos_token: bool, truncation_length: num, ban_eos_token: bool,
        skip_special_tokens: bool, top_a: num, tfs: num, epsilon_cutoff: num, eta_cutoff: num,
        formating: group<Database['ooba']['formating']>({
            header: text, systemPrefix: text, userPrefix: text, assistantPrefix: text, seperator: text, useName: bool,
        }),
    }),
    ainconfig: group<Database['ainconfig']>({
        top_p: num, rep_pen: num, top_a: num, rep_pen_slope: num, rep_pen_range: num, typical_p: num, badwords: text, stoptokens: text,
        top_k: num,
    }),
    NAIsettings: group<Database['NAIsettings']>({
        topK: num, topP: num, topA: num, tailFreeSampling: num, repetitionPenalty: num, repetitionPenaltyRange: num,
        repetitionPenaltySlope: num, repostitionPenaltyPresence: num, seperator: text, frequencyPenalty: num, presencePenalty: num,
        typicalp: num, starter: text, mirostat_lr: num, mirostat_tau: num, cfg_scale: num,
    }),
    NAIadventure: bool, NAIappendName: bool, reverseProxyOobaMode: bool, reverseProxyOobaArgs: out,
    //#endregion

    //#region requests
    useStreaming: bool, geminiStream: bool, streamGeminiThoughts: bool, requestRetrys: num, localNetworkMode: bool,
    localNetworkTimeoutSec: num, autofillRequestUrl: bool, newOAIHandle: bool, forceProxyAsOpenAI: bool, usePlainFetch: bool,
    gptVisionQuality: choice('low', 'high', 'auto'), attachedImageSize: choice('1024', '1536', '2048', '4096', 'original'), claudeAws: bool, claudeCachingExperimental: bool, claudeRetrivalCaching: bool,
    claude1HourCaching: bool, claudeBatching: bool, automaticCachePoint: bool, openAIFlexProcessing: bool, antiClaudeOverload: bool,
    antiServerOverloads: bool, autoContinueChat: bool, autoContinueMinTokens: num, removeIncompleteResponse: bool,
    rememberToolUsage: bool, simplifiedToolUse: bool, saveSignatures: bool, outputImageModal: bool, inlayErrorResponse: bool,
    keepSessionAlive: choice('off', 'sound', 'pip'), banCharacterset: count,
    dynamicOutput: group<NonNullable<Database['dynamicOutput']>>({
        autoAdjustSchema: bool, dynamicMessages: bool, dynamicMemory: bool, dynamicResponseTiming: bool, dynamicOutputPrompt: bool,
        showTypingEffect: bool, dynamicRequest: bool,
    }),
    //#endregion

    //#region memory and lorebook
    loreBookDepth: num, loreBookToken: num, localActivationInGlobalLorebook: bool, ltmEngine: bool,
    ltmSettings: group<{ budgetTokens: number, shadow: boolean, searchLore: boolean, loreRecallCap: number, retrieval: string, queryWaitMs: number, customLoreFloor: number }>({
        queryWaitMs: num, customLoreFloor: num, budgetTokens: num, shadow: bool, searchLore: bool, loreRecallCap: num, retrieval: choice('lexical', 'hybrid'),
    }),
    supaModelType: choice('none', 'distilbart', 'instruct35', 'subModel'), maxSupaChunkSize: num, memoryAlgorithmType: text,
    memoryLimitThickness: num, showMemoryLimit: bool, hypaMemory: bool, hypav2: bool, hypaV3: bool, hypaV3Settings: out,
    hypaV3Presets: count, hypaV3PresetId: num, hypaModel: choice(...UPSTREAM_HYPA_MODELS, ...FORK_ONLY_HYPA_MODELS),
    hypaAllocatedTokens: num, hypaChunkSize: num, removePunctuationHypa: bool, showMenuHypaMemoryModal: bool,
    hanuraiEnable: bool, hanuraiSplit: bool, hanuraiTokens: num,
    //#endregion

    //#region translation
    language: choice('de', 'en', 'ko', 'cn', 'zh-Hant', 'vi', 'es', 'ja', 'translang'),
    translator: choice('', 'ko', 'ru', 'zh', 'zh-TW', 'fa', 'ja', 'fr', 'es', 'pt', 'de', 'id', 'ms', 'uk'),
    translatorType: choice('google', 'deepl', 'none', 'llm', 'deeplX', 'bergamot'),
    translatorInputLanguage: choice('auto', 'en', 'zh', 'ja', 'ko', 'fr', 'es', 'de', 'ru'),
    translatorPrompt: text, translatorMaxResponse: num, translatorPresets: count, translatorPresetId: num, autoTranslate: bool,
    autoTranslateCachedOnly: bool, useAutoTranslateInput: bool, htmlTranslation: bool, combineTranslation: bool, legacyTranslation: bool,
    noWaitForTranslate: bool, translateBeforeHTMLFormatting: bool, showTranslationLoading: bool, useExperimentalGoogleTranslator: bool,
    playMessageOnTranslateEnd: bool,
    //#endregion

    //#region images, voice and emotion
    sdProvider: choice('', 'webui', 'novelai', 'dalle', 'stability', 'fal', 'comfyui', 'comfy', 'Imagen', 'openai-compat', 'wavespeed'),
    sdSteps: num, sdCFG: num,
    sdConfig: group<Database['sdConfig']>({
        width: num, height: num, sampler_name: text, script_name: text, denoising_strength: num, enable_hr: bool, hr_scale: num,
        hr_upscaler: text,
    }),
    NAIImgModel: choice(
        'nai-diffusion-5-full', 'nai-diffusion-5-full-medium', 'nai-diffusion-5-curated', 'nai-diffusion-4-5-full',
        'nai-diffusion-4-5-curated', 'nai-diffusion-4-full', 'nai-diffusion-4-curated-preview', 'nai-diffusion-3', 'nai-diffusion-furry-3',
    ),
    NAII2I: bool, NAIREF: bool,
    NAIImgConfig: group<Database['NAIImgConfig']>({
        width: num, height: num,
        sampler: choice(
            'k_euler_ancestral', 'k_dpmpp_2s_ancestral', 'k_dpmpp_2m_sde', 'k_euler', 'k_dpmpp_2m', 'k_dpmpp_sde', 'k_dpmpp_2s', 'ddim_v3',
        ),
        noise_schedule: choice('native', 'karras', 'exponential', 'polyexponential'), steps: num, scale: num, cfg_rescale: num, sm: bool,
        sm_dyn: bool, noise: num, strength: num, image: text, base64image: text, InfoExtracted: num, autoSmea: bool, use_coords: bool,
        legacy_uc: bool, v4_prompt: out, v4_negative_prompt: out, reference_image_multiple: count, reference_strength_multiple: nums,
        vibe_data: out, vibe_model_selection: text, variety_plus: bool, decrisp: bool, reference_mode: choice('', 'vibe', 'character'),
        character_image: text, character_base64image: text, style_aware: bool,
    }),
    dallEQuality: choice('standard', 'hd'), stabilityModel: choice('ultra', 'core', 'sd3-large', 'sd3-medium'), stabllityStyle: text,
    falModel: choice('fal-ai/flux/dev', 'fal-ai/flux-lora', 'fal-ai/flux-pro', 'fal-ai/flux/schnell'), falLora: text, falLoraName: text,
    falLoraScale: num, comfyConfig: out,
    ImagenModel: choice('imagen-4.0-generate-001', 'imagen-4.0-ultra-generate-001', 'imagen-4.0-fast-generate-001', 'imagen-3.0-generate-002'),
    ImagenImageSize: choice('1K', '2K'), ImagenAspectRatio: choice('1:1', '3:4', '4:3', '9:16', '16:9'),
    ImagenPersonGeneration: choice('allow_all', 'allow_adult', 'dont_allow'),
    openaiCompatImage: group<Database['openaiCompatImage']>({
        url: text, key: out, model, size: choice('1024x1024', '1536x1024', '1024x1536', '512x512', '256x256', 'auto'),
        quality: choice('auto', 'low', 'medium', 'high'),
    }),
    wavespeedImage: group<Database['wavespeedImage']>({
        key: out, model, loras: count, reference_mode: choice('', 'image', 'character'), reference_image: text,
        reference_base64image: text,
    }),
    ttsAutoSpeech: bool, emotionProcesser: choice('submodel', 'embedding', 'decision'), newImageHandlingBeta: bool,
    imageCompression: bool, hideAllImages: bool,
    //#endregion

    //#region look and layout
    theme: choice('', 'waifu', 'mobilechat', 'cardboard', 'customHTML', 'custom'), themePacks: count, activeThemePack: text,
    themePackSchemeSnapshot: out, colorScheme: out, customColorScheme: out,
    colorSchemeName: choice(
        'default', 'dark', 'light', 'cherry', 'galaxy', 'nature', 'ocean', 'aurora', 'twilight', 'realblack', 'monokai-light',
        'monokai-black', 'sky-light', 'sage-light', 'lavender-light', 'slate-light', 'lite', 'nexus', 'custom', 'theme-pack',
    ),
    textTheme: choice('standard', 'highcontrast', 'custom'), customTextTheme: out, textScreenColor: text, textBorder: bool,
    textScreenRounded: bool, textScreenBorder: text, font: choice('default', 'timesnewroman', 'custom'), customFont: text,
    lineHeight: num, customBackground: text, customCSS: text, customGUI: text, guiHTML: text, customQuotes: bool, customQuotesData: count,
    returnCSSError: bool, zoomsize: num, iconsize: num, roundIcons: bool, assetWidth: num, waifuWidth: num, waifuWidth2: num,
    animationSpeed: num, fullScreen: bool, classicMaxWidth: bool, heightMode: choice('normal', 'percent', 'vh', 'dvh', 'svh', 'lvh'),
    textAreaSize: num, sideBarSize: num, textAreaTextSize: num, settingsCloseButtonSize: num, menuSideBar: bool, showMenuChatList: bool,
    hamburgerButtonBottom: bool, betaMobileGUI: bool, useLegacyGUI: bool, blockquoteStyling: bool, showFolderName: bool,
    //#endregion

    //#region chat screen
    swipe: bool, sendWithEnter: bool, fixedChatTextarea: bool, clickToEdit: bool, enableBlockPartialEdit: bool,
    enableDragPartialEdit: bool, askRemoval: bool, instantRemove: bool, playMessage: bool, notification: bool, useSayNothing: bool,
    useAutoSuggestions: bool, useChatCopy: bool, useChatSticker: bool, useAdditionalAssetsPreview: bool, unformatQuotes: bool,
    sideMenuRerollButton: bool, requestInfoInsideChat: bool, promptInfoInsideChat: bool, promptTextInfoInsideChat: bool,
    showPromptComparison: bool,
    promptDiffPrefs: group<Database['promptDiffPrefs']>({
        diffStyle: choice('line', 'intraline'), formatStyle: choice('raw', 'card'), viewStyle: choice('unified', 'split'), isGrouped: bool,
        showOnlyChanges: bool, contextRadius: num,
    }),
    showFirstMessagePages: bool, enableBookmark: bool, autoScrollToNewMessage: bool, alwaysScrollToNewMessage: bool,
    newMessageButtonStyle: choice('bottom-center', 'bottom-right', 'bottom-left', 'floating-circle', 'right-center', 'top-bar'),
    enableScrollToActiveChar: bool, chatLoadInitialPages: num, chatLoadAdditionalPages: num,
    streamingDisplayOptimizationMode: choice('off', 'balanced', 'strong'), createFolderOnBranch: bool, longPressToPopupEditor: bool,
    botSettingAtStart: bool, goCharacterOnImport: bool, bulkEnabling: bool, hotkeys: out,
    //#endregion

    //#region app behaviour
    formatversion: num, didFirstSetup: bool, lastPatchNoteCheckVersion: text, saveTime: num, showSavingIcon: bool, checkCorruption: bool,
    enableRemoteSaving: bool, coldstorage: bool, archiveCharacters: bool, usagePriceOverrides: out, usageRetentionMonths: num,
    statics: group<{ messages: number, imports: number }>({ messages: num, imports: num }),
    cipherChat: bool, hideRealm: bool, realmDirectOpen: bool, hideApiKey: bool, showUnrecommended: bool, useExperimental: bool,
    rapidCbsEngine: bool, useLegacyCBS: bool, pluginSlowNotice: bool, pluginDevelopMode: bool, enableDevTools: bool,
    enableRisuaiProTools: bool, epEnabled: bool, allowAllExtentionFiles: bool, dynamicAssets: bool, dynamicAssetsEditDisplay: bool,
    assetMaxDifference: num, legacyMediaFindings: bool, showDeprecatedTriggerV1: bool, showDeprecatedTriggerV2: bool,
    toggleConfirmRecommendedPreset: bool, moveInsteadOfCopyOnCMPConvert: bool, disableAprilFools: bool,
    //#endregion
}

function textMark(value: string): string {
    return value === '' ? EMPTY : FILLED
}

function choiceValue(value: unknown, values: readonly string[]): ReportValue {
    if (typeof value !== 'string') return WRONG_TYPE
    if (values.includes(value)) return value
    return value === '' ? EMPTY : CUSTOM
}

function modelValue(value: unknown, options: SettingsReportOptions): ReportValue {
    if (typeof value !== 'string') return WRONG_TYPE
    if (value === '') return EMPTY
    return options.isBuiltInModel(value) ? value : CUSTOM
}

function finite(value: unknown): ReportValue {
    return typeof value === 'number' && Number.isFinite(value) ? value : WRONG_TYPE
}

function listOf(value: unknown, member: (item: unknown) => ReportValue): ReportValue {
    return Array.isArray(value) ? value.map(member) : WRONG_TYPE
}

/** What the report says about `value` under `rule`; undefined leaves the field out. */
function describeValue(rule: ReportRule, value: unknown, options: SettingsReportOptions): ReportValue | undefined {
    if (rule.kind === 'out' || value === undefined) return undefined
    if (value === null) return null
    switch (rule.kind) {
        case 'bool': return typeof value === 'boolean' ? value : WRONG_TYPE
        case 'num': return finite(value)
        case 'nums': return listOf(value, finite)
        case 'choice': return choiceValue(value, rule.values)
        case 'choices': return listOf(value, (item) => choiceValue(item, rule.values))
        case 'model': return modelValue(value, options)
        case 'models': return listOf(value, (item) => modelValue(item, options))
        case 'text': return typeof value === 'string' ? textMark(value) : WRONG_TYPE
        case 'count': return typeof value === 'object' ? `(entries: ${Object.keys(value).length}, left out)` : WRONG_TYPE
        case 'group': {
            if (typeof value !== 'object' || Array.isArray(value)) return WRONG_TYPE
            const record = value as Record<string, unknown>
            const members: { [key: string]: ReportValue } = {}
            for (const key of Object.keys(rule.members)) {
                const member = Object.hasOwn(record, key) ? describeValue(rule.members[key], record[key], options) : undefined
                if (member !== undefined) members[key] = member
            }
            return members
        }
    }
}

/**
 * The reduced settings of `db`. `leftOut` names the present fields whose rule is `out`. `unknownFields` counts the present
 * fields without a rule: not even their names are written, because a plugin or another app chose them.
 */
export function buildSettingsReport(db: object, options: SettingsReportOptions): { [key: string]: ReportValue } {
    const record = db as Record<string, unknown>
    const rules = REPORT_RULES as Readonly<Record<string, ReportRule>>
    const settings: { [key: string]: ReportValue } = {}
    const leftOut: string[] = []
    let unknownFields = 0
    for (const key of Object.keys(record)) {
        if (!Object.hasOwn(rules, key)) {
            unknownFields++
            continue
        }
        const value = describeValue(rules[key], record[key], options)
        if (value !== undefined) {
            settings[key] = value
        } else if (record[key] !== undefined) {
            leftOut.push(key)
        }
    }
    return { ...settings, leftOut: leftOut.sort(), unknownFields, meta: options.meta }
}
