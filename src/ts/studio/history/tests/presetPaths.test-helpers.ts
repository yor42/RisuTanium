// The preset advanced form's session-only registry paths (stage S4a), in registry order: the literal the restore-order
// pins append after the stored kinds' paths. Only the preset session kind's set row holds them.
export const PRESET_FORM_PATHS = [
    'presetName',
    'presetMainPrompt',
    'presetJailbreak',
    'presetGlobalNote',
    'presetPromptPreprocess',
    'presetPostEndInnerFormat',
    'presetSendChatAsSystem',
    'presetSendName',
    'presetTrimStartNewChat',
    'presetUtilOverride',
    'presetCustomChainOfThought',
    'presetJsonSchemaEnabled',
    'presetOutputImageModal',
    'presetStrictJsonSchema',
    'presetJsonSchema',
    'presetExtractJson',
    'presetGroupOtherBotRole',
    'presetTemplateDefaultVariables',
    'presetAutoSuggestPrompt',
    'presetGroupTemplate',
    'presetSystemContentReplacement',
    'presetSystemRoleReplacement',
    'presetFallbackWhenBlank',
    'presetModuleIntegration',
    'presetUseInstructPrompt',
    'presetAutoSuggestPrefix',
    'presetAutoSuggestClean',
    'presetDynamicAutoAdjustSchema',
    'presetDynamicMessages',
    'presetDynamicMemory',
    'presetDynamicResponseTiming',
    'presetDynamicOutputPrompt',
    'presetDynamicShowTypingEffect',
    'presetDynamicRequest',
] as const

// The model and parameter paths (stage S4b), appended after every path above and after the stored kinds' later paths: the
// literal the restore-order pins end with (before the greeting list).
export const PRESET_S4B_PATHS = [
    'presetAiModel',
    'presetSubModel',
    'presetAuxMemory',
    'presetAuxTranslate',
    'presetAuxEmotion',
    'presetAuxOtherAx',
    'presetMaxContext',
    'presetMaxResponse',
    'presetThinkingType',
    'presetDeepseekThinkingType',
    'presetThinkingTokens',
    'presetAdaptiveThinkingEffort',
    'presetDeepseekReasoningEffort',
    'presetTemperature',
    'presetTopK',
    'presetMinP',
    'presetTopA',
    'presetRepetitionPenalty',
    'presetReasonEffort',
    'presetVerbosity',
    'presetTopP',
    'presetFrequencyPenalty',
    'presetPresencePenalty',
    'presetMaxThoughtTagDepth',
] as const

// The list paths (stage S4c), appended after every path above: the literal the restore-order pins end with (before the
// greeting list). The bias list is the only bias-list path; every other one carries a list of strings.
export const PRESET_S4C_PATHS = [
    'presetModelTools',
    'presetLocalStopStrings',
    'presetBias',
    'presetFormatingOrder',
    'presetFallbackModel',
    'presetFallbackMemory',
    'presetFallbackTranslate',
    'presetFallbackEmotion',
    'presetFallbackOtherAx',
] as const

// The icon path (stage S4d), appended after the S4c paths: the last literal the restore-order pins end with (before the
// greeting list).
export const PRESET_S4D_PATHS = ['presetImage'] as const

// The provider paths (#706 stage a), appended after the text fix paths: the literal the restore-order pins put before the
// greeting list. The API format is the only number among them.
export const PRESET_706A_PATHS = [
    'presetInstructChatTemplate',
    'presetJinjaTemplate',
    'presetCustomProxyRequestModel',
    'presetCustomApiFormat',
    'presetApiType',
] as const

export const PRESET_706A_NUMBER_PATHS = ['presetCustomApiFormat'] as const

// The OpenRouter paths (#706 stage b), appended after the provider paths of stage a: the request model and the three
// provider lists, which live in the openrouterProvider container.
export const PRESET_706B_PATHS = ['presetOpenrouterRequestModel', 'presetOpenrouterOrder', 'presetOpenrouterOnly', 'presetOpenrouterIgnore'] as const

export const PRESET_706B_LIST_PATHS = ['presetOpenrouterOrder', 'presetOpenrouterOnly', 'presetOpenrouterIgnore'] as const

// The Ooba paths (#706 stage c), appended after the OpenRouter paths: the twelve Ooba parameters (leaves of ooba, useName nested in
// ooba.formating), the argument mode and the 41 optional argument rows (leaves of reverseProxyOobaArgs), in setPaths order.
export const PRESET_706C_PATHS = [
    'presetOobaRepetitionPenalty',
    'presetOobaLengthPenalty',
    'presetOobaTopK',
    'presetOobaTopP',
    'presetOobaTypicalP',
    'presetOobaTopA',
    'presetOobaNoRepeatNgramSize',
    'presetOobaDoSample',
    'presetOobaAddBosToken',
    'presetOobaBanEosToken',
    'presetOobaSkipSpecialTokens',
    'presetOobaUseName',
    'presetOobaArgsMode',
    'presetOobaArgName1Instruct',
    'presetOobaArgName2Instruct',
    'presetOobaArgContextInstruct',
    'presetOobaArgSystemMessage',
    'presetOobaArgName1',
    'presetOobaArgName2',
    'presetOobaArgContext',
    'presetOobaArgGreeting',
    'presetOobaArgChatInstructCommand',
    'presetOobaArgTokenizer',
    'presetOobaArgMinP',
    'presetOobaArgTopK',
    'presetOobaArgRepetitionPenalty',
    'presetOobaArgRepetitionPenaltyRange',
    'presetOobaArgTypicalP',
    'presetOobaArgTfs',
    'presetOobaArgTopA',
    'presetOobaArgEpsilonCutoff',
    'presetOobaArgEtaCutoff',
    'presetOobaArgGuidanceScale',
    'presetOobaArgPenaltyAlpha',
    'presetOobaArgMirostatMode',
    'presetOobaArgMirostatTau',
    'presetOobaArgMirostatEta',
    'presetOobaArgEncoderRepetitionPenalty',
    'presetOobaArgNoRepeatNgramSize',
    'presetOobaArgMinLength',
    'presetOobaArgNumBeams',
    'presetOobaArgLengthPenalty',
    'presetOobaArgTruncationLength',
    'presetOobaArgMaxTokensSecond',
    'presetOobaArgNegativePrompt',
    'presetOobaArgCustomTokenBans',
    'presetOobaArgGrammarString',
    'presetOobaArgTemperatureLast',
    'presetOobaArgDoSample',
    'presetOobaArgEarlyStopping',
    'presetOobaArgAutoMaxNewTokens',
    'presetOobaArgBanEosToken',
    'presetOobaArgAddBosToken',
    'presetOobaArgSkipSpecialTokens',
] as const

// The number paths of those, the boolean ones; every other stage c path carries text.
export const PRESET_706C_NUMBER_PATHS = [
    'presetOobaRepetitionPenalty',
    'presetOobaLengthPenalty',
    'presetOobaTopK',
    'presetOobaTopP',
    'presetOobaTypicalP',
    'presetOobaTopA',
    'presetOobaNoRepeatNgramSize',
    'presetOobaArgMinP',
    'presetOobaArgTopK',
    'presetOobaArgRepetitionPenalty',
    'presetOobaArgRepetitionPenaltyRange',
    'presetOobaArgTypicalP',
    'presetOobaArgTfs',
    'presetOobaArgTopA',
    'presetOobaArgEpsilonCutoff',
    'presetOobaArgEtaCutoff',
    'presetOobaArgGuidanceScale',
    'presetOobaArgPenaltyAlpha',
    'presetOobaArgMirostatMode',
    'presetOobaArgMirostatTau',
    'presetOobaArgMirostatEta',
    'presetOobaArgEncoderRepetitionPenalty',
    'presetOobaArgNoRepeatNgramSize',
    'presetOobaArgMinLength',
    'presetOobaArgNumBeams',
    'presetOobaArgLengthPenalty',
    'presetOobaArgTruncationLength',
    'presetOobaArgMaxTokensSecond',
] as const

export const PRESET_706C_BOOLEAN_PATHS = [
    'presetOobaDoSample',
    'presetOobaAddBosToken',
    'presetOobaBanEosToken',
    'presetOobaSkipSpecialTokens',
    'presetOobaUseName',
    'presetOobaArgTemperatureLast',
    'presetOobaArgDoSample',
    'presetOobaArgEarlyStopping',
    'presetOobaArgAutoMaxNewTokens',
    'presetOobaArgBanEosToken',
    'presetOobaArgAddBosToken',
    'presetOobaArgSkipSpecialTokens',
] as const

// The NovelAI and NovelList paths (#706 stage d), appended after the Ooba paths: the two NovelAI text leaves, the thirteen
// NovelAI sliders (leaves of NAISettings), the seven NovelList sliders (leaves of ainconfig) and the two NovelAI flags, in
// setPaths order.
export const PRESET_706D_PATHS = [
    'presetNaiStarter',
    'presetNaiSeperator',
    'presetNaiTopP',
    'presetNaiTopK',
    'presetNaiTopA',
    'presetNaiTailFreeSampling',
    'presetNaiTypicalP',
    'presetNaiRepetitionPenalty',
    'presetNaiRepetitionPenaltyRange',
    'presetNaiRepetitionPenaltySlope',
    'presetNaiFrequencyPenalty',
    'presetNaiPresencePenalty',
    'presetNaiMirostatLr',
    'presetNaiMirostatTau',
    'presetNaiCfgScale',
    'presetAinTopP',
    'presetAinRepPen',
    'presetAinRepPenRange',
    'presetAinRepPenSlope',
    'presetAinTopK',
    'presetAinTopA',
    'presetAinTypicalP',
    'presetNaiAdventure',
    'presetNaiAppendName',
] as const

export const PRESET_706D_NUMBER_PATHS = [
    'presetNaiTopP',
    'presetNaiTopK',
    'presetNaiTopA',
    'presetNaiTailFreeSampling',
    'presetNaiTypicalP',
    'presetNaiRepetitionPenalty',
    'presetNaiRepetitionPenaltyRange',
    'presetNaiRepetitionPenaltySlope',
    'presetNaiFrequencyPenalty',
    'presetNaiPresencePenalty',
    'presetNaiMirostatLr',
    'presetNaiMirostatTau',
    'presetNaiCfgScale',
    'presetAinTopP',
    'presetAinRepPen',
    'presetAinRepPenRange',
    'presetAinRepPenSlope',
    'presetAinTopK',
    'presetAinTopA',
    'presetAinTypicalP',
] as const

export const PRESET_706D_TEXT_PATHS = ['presetNaiStarter', 'presetNaiSeperator'] as const

export const PRESET_706D_BOOLEAN_PATHS = ['presetNaiAdventure', 'presetNaiAppendName'] as const

// The custom flag paths (#706 stage e), appended after the NovelAI flags: the preset's own enable switch and its flag list.
export const PRESET_706E_PATHS = ['presetEnableCustomFlags', 'presetCustomFlags'] as const

export const PRESET_706E_BOOLEAN_PATHS = ['presetEnableCustomFlags'] as const

export const PRESET_706E_LIST_PATHS = ['presetCustomFlags'] as const

// The number ones of the S4b paths; every other S4b path carries text.
export const PRESET_S4B_NUMBER_PATHS = [
    'presetMaxContext',
    'presetMaxResponse',
    'presetThinkingTokens',
    'presetTemperature',
    'presetTopK',
    'presetMinP',
    'presetTopA',
    'presetRepetitionPenalty',
    'presetReasonEffort',
    'presetVerbosity',
    'presetTopP',
    'presetFrequencyPenalty',
    'presetPresencePenalty',
    'presetMaxThoughtTagDepth',
] as const

// The boolean ones of those paths.
export const PRESET_FORM_BOOLEAN_PATHS = [
    'presetPromptPreprocess',
    'presetSendChatAsSystem',
    'presetSendName',
    'presetTrimStartNewChat',
    'presetUtilOverride',
    'presetCustomChainOfThought',
    'presetJsonSchemaEnabled',
    'presetOutputImageModal',
    'presetStrictJsonSchema',
    'presetFallbackWhenBlank',
    'presetUseInstructPrompt',
    'presetAutoSuggestClean',
    'presetDynamicAutoAdjustSchema',
    'presetDynamicMessages',
    'presetDynamicMemory',
    'presetDynamicResponseTiming',
    'presetDynamicOutputPrompt',
    'presetDynamicShowTypingEffect',
    'presetDynamicRequest',
] as const
