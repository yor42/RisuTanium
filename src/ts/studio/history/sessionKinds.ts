// The session owner kinds: owners whose history lives in memory only and whose live data belongs to an
// adapter (see sessionAdapters.ts). A session kind never has a stored key: the store, the claim port and
// the stored-key type know nothing about it. A kind that must persist is a stored kind and extends
// `StoredOwnerKey` instead. This table is pure data: the helpers and the adapters live elsewhere so that a
// test that replaces this module still runs their real bodies.

import type { SetPath } from './fieldRegistry'

export interface SessionOwnerKindSpec {
    // Any registered path; the kind needs no holder membership for them.
    readonly setPaths: readonly SetPath[]
    // The object lists this session kind holds; the kind's holder row for each derives from it.
    readonly objLists?: readonly string[]
}

export const SESSION_OWNER_KINDS = {
    // A bot preset's toggle text, the fields of its advanced form and its regex script list, by the preset's stable id
    // (see presetTarget.ts and presetFields.ts). The row derives the kind's set row, restore row and holder row for the
    // regex list; the adapter table holds exactly these.
    preset: {
        setPaths: [
            'customModuleToggle',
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
            'presetModelTools',
            'presetLocalStopStrings',
            'presetBias',
            'presetFormatingOrder',
            'presetFallbackModel',
            'presetFallbackMemory',
            'presetFallbackTranslate',
            'presetFallbackEmotion',
            'presetFallbackOtherAx',
            'presetImage',
            'presetInstructChatTemplate',
            'presetJinjaTemplate',
            'presetCustomProxyRequestModel',
            'presetCustomApiFormat',
            'presetApiType',
            'presetOpenrouterRequestModel',
            'presetOpenrouterOrder',
            'presetOpenrouterOnly',
            'presetOpenrouterIgnore',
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
            'presetEnableCustomFlags',
            'presetCustomFlags',
        ],
        objLists: ['regex'],
    },
    // A group's name, its order flag and its member list, by the group's chaId (see groupTarget.ts). The three parallel
    // member arrays of the group change only together, through the `members` list.
    group: { setPaths: ['name', 'orderByOrder'], objLists: ['members'] },
} as const satisfies Record<string, SessionOwnerKindSpec>

export type SessionOwnerKind = keyof typeof SESSION_OWNER_KINDS

// A session kind name is the text before the first ':' of its keys, so it can hold none and cannot be a
// stored kind's name.
type BadSessionKindName<K extends string> = K extends 'character' | 'chat' | 'module'
    ? K
    : K extends `${string}:${string}`
      ? K
      : K extends ''
        ? K
        : never
export const SESSION_KIND_NAMES_VALID: [BadSessionKindName<SessionOwnerKind>] extends [never] ? true : never = true

export function isValidSessionKindName(name: string): boolean {
    return name !== '' && name !== 'character' && name !== 'chat' && name !== 'module' && !name.includes(':')
}
