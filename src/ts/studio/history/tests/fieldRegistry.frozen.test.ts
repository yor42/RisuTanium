// Append-only guard of the persisted facts of every registered set path. A path new to older builds is refused whole by
// them, and an existing path's facts decide how records written earlier replay, so a row of FROZEN_FIELD_FACTS is
// never edited or removed: a later PR appends its own row (with its own readBack and whole-record refusal tests) and
// lifts the rule assertions (F-d′, F-e) only when it implements further nested containers or value kinds. F-e admits
// text, bool, `number`, `textList` and `biasList`; `biasList` has its own reader, writer, parse guard and structural
// comparison, and `number` (S4b) and `textList` (S4c) are carried by session-only paths alone, except the one character-held number `loreMaxPicks` (Lore Plus S3). This table is a literal on purpose: deriving it from the registry would make the guard pass for any registry.
import { describe, expect, test } from 'vitest'
import { CONTAINER_SEEDS, FIELD_SPECS, type FieldFacts } from '../fieldRegistry'
import { RESTORE_PATH_ORDER } from '../historyModel'
import { PRESET_706C_PATHS, PRESET_706D_PATHS, PRESET_706E_PATHS, PRESET_706F_PATHS } from './presetPaths.test-helpers'

const FROZEN_FIELD_FACTS: readonly (readonly [string, FieldFacts])[] = [
    ['desc', { value: 'text', holders: ['character'], absent: 'keep', editWhenAbsent: true }],
    ['firstMessage', { value: 'text', holders: ['character'], absent: 'keep', editWhenAbsent: false }],
    ['exampleMessage', { value: 'text', holders: ['character'], absent: 'keep', editWhenAbsent: false }],
    ['customModuleToggle', { value: 'text', holders: ['character', 'module'], absent: 'delete', editWhenAbsent: true }],
    ['hideChatIcon', { value: 'bool', holders: ['character'], absent: 'delete', editWhenAbsent: true }],
    ['risutanium_render_when_complete', { value: 'bool', holders: ['character'], absent: 'delete', editWhenAbsent: true }],
    ['note', { value: 'text', holders: ['chat'], absent: 'keep', editWhenAbsent: true }],
    ['systemPrompt', { value: 'text', holders: ['character'], absent: 'keep', editWhenAbsent: false }],
    ['replaceGlobalNote', { value: 'text', holders: ['character'], absent: 'keep', editWhenAbsent: false }],
    ['additionalText', { value: 'text', holders: ['character'], absent: 'keep', editWhenAbsent: false }],
    ['personality', { value: 'text', holders: ['character'], absent: 'keep', editWhenAbsent: false }],
    ['scenario', { value: 'text', holders: ['character'], absent: 'keep', editWhenAbsent: false }],
    ['depth_prompt.prompt', { value: 'text', holders: ['character'], absent: 'keep', editWhenAbsent: false }],
    ['additionalData.creator', { value: 'text', holders: ['character'], absent: 'delete', editWhenAbsent: true }],
    ['additionalData.character_version', { value: 'text', holders: ['character'], absent: 'delete', editWhenAbsent: true }],
    ['nickname', { value: 'text', holders: ['character'], absent: 'delete', editWhenAbsent: true }],
    ['defaultVariables', { value: 'text', holders: ['character'], absent: 'delete', editWhenAbsent: true }],
    ['translatorNote', { value: 'text', holders: ['character'], absent: 'delete', editWhenAbsent: true }],
    ['moduleName', { value: 'text', holders: ['module'], absent: 'delete', editWhenAbsent: true, property: 'name', keepForeign: true }],
    ['moduleDescription', { value: 'text', holders: ['module'], absent: 'delete', editWhenAbsent: true, property: 'description', keepForeign: true }],
    ['moduleNamespace', { value: 'text', holders: ['module'], absent: 'delete', editWhenAbsent: true, property: 'namespace', keepForeign: true }],
    ['moduleHideIcon', { value: 'bool', holders: ['module'], absent: 'delete', editWhenAbsent: true, property: 'hideIcon', keepForeign: true }],
    ['moduleLowLevelAccess', { value: 'bool', holders: ['module'], absent: 'delete', editWhenAbsent: true, property: 'lowLevelAccess', keepForeign: true }],
    ['backgroundEmbedding', { value: 'text', holders: ['module'], absent: 'delete', editWhenAbsent: true, keepForeign: true }],
    // The preset advanced form's session-only paths (S4a): no builtin holder, listed by the preset session kind.
    ['presetName', { value: 'text', holders: [], absent: 'keep', editWhenAbsent: true }],
    ['presetMainPrompt', { value: 'text', holders: [], absent: 'keep', editWhenAbsent: true }],
    ['presetJailbreak', { value: 'text', holders: [], absent: 'keep', editWhenAbsent: true }],
    ['presetGlobalNote', { value: 'text', holders: [], absent: 'keep', editWhenAbsent: true }],
    ['presetPromptPreprocess', { value: 'bool', holders: [], absent: 'keep', editWhenAbsent: true }],
    ['presetPostEndInnerFormat', { value: 'text', holders: [], absent: 'keep', editWhenAbsent: true }],
    ['presetSendChatAsSystem', { value: 'bool', holders: [], absent: 'keep', editWhenAbsent: true }],
    ['presetSendName', { value: 'bool', holders: [], absent: 'keep', editWhenAbsent: true }],
    ['presetTrimStartNewChat', { value: 'bool', holders: [], absent: 'keep', editWhenAbsent: true }],
    ['presetUtilOverride', { value: 'bool', holders: [], absent: 'keep', editWhenAbsent: true }],
    ['presetCustomChainOfThought', { value: 'bool', holders: [], absent: 'keep', editWhenAbsent: true }],
    ['presetJsonSchemaEnabled', { value: 'bool', holders: [], absent: 'keep', editWhenAbsent: true }],
    ['presetOutputImageModal', { value: 'bool', holders: [], absent: 'keep', editWhenAbsent: true }],
    ['presetStrictJsonSchema', { value: 'bool', holders: [], absent: 'keep', editWhenAbsent: true }],
    ['presetJsonSchema', { value: 'text', holders: [], absent: 'keep', editWhenAbsent: true }],
    ['presetExtractJson', { value: 'text', holders: [], absent: 'keep', editWhenAbsent: true }],
    ['presetGroupOtherBotRole', { value: 'text', holders: [], absent: 'keep', editWhenAbsent: true }],
    ['presetTemplateDefaultVariables', { value: 'text', holders: [], absent: 'keep', editWhenAbsent: true }],
    ['presetAutoSuggestPrompt', { value: 'text', holders: [], absent: 'keep', editWhenAbsent: true }],
    ['presetGroupTemplate', { value: 'text', holders: [], absent: 'keep', editWhenAbsent: true }],
    ['presetSystemContentReplacement', { value: 'text', holders: [], absent: 'keep', editWhenAbsent: true }],
    ['presetSystemRoleReplacement', { value: 'text', holders: [], absent: 'keep', editWhenAbsent: true }],
    ['presetFallbackWhenBlank', { value: 'bool', holders: [], absent: 'keep', editWhenAbsent: true }],
    ['presetModuleIntegration', { value: 'text', holders: [], absent: 'keep', editWhenAbsent: true }],
    ['presetUseInstructPrompt', { value: 'bool', holders: [], absent: 'keep', editWhenAbsent: true }],
    ['presetAutoSuggestPrefix', { value: 'text', holders: [], absent: 'keep', editWhenAbsent: true }],
    ['presetAutoSuggestClean', { value: 'bool', holders: [], absent: 'keep', editWhenAbsent: true }],
    ['presetDynamicAutoAdjustSchema', { value: 'bool', holders: [], absent: 'keep', editWhenAbsent: true }],
    ['presetDynamicMessages', { value: 'bool', holders: [], absent: 'keep', editWhenAbsent: true }],
    ['presetDynamicMemory', { value: 'bool', holders: [], absent: 'keep', editWhenAbsent: true }],
    ['presetDynamicResponseTiming', { value: 'bool', holders: [], absent: 'keep', editWhenAbsent: true }],
    ['presetDynamicOutputPrompt', { value: 'bool', holders: [], absent: 'keep', editWhenAbsent: true }],
    ['presetDynamicShowTypingEffect', { value: 'bool', holders: [], absent: 'keep', editWhenAbsent: true }],
    ['presetDynamicRequest', { value: 'bool', holders: [], absent: 'keep', editWhenAbsent: true }],
    ['creatorNotes', { value: 'text', holders: ['character'], absent: 'keep', editWhenAbsent: false }],
    ['removedQuotes', { value: 'bool', holders: ['character'], absent: 'delete', editWhenAbsent: true }],
    ['lowLevelAccess', { value: 'bool', holders: ['character'], absent: 'delete', editWhenAbsent: true }],
    ['utilityBot', { value: 'bool', holders: ['character'], absent: 'keep', editWhenAbsent: false }],
    ['escapeOutput', { value: 'bool', holders: ['character'], absent: 'delete', editWhenAbsent: true }],
    ['bias', { value: 'biasList', holders: ['character'], absent: 'keep', editWhenAbsent: false }],
    // The preset advanced form's model and parameter paths (S4b): session-only; the `number` rows are the first number kind.
    ['presetAiModel', { value: 'text', holders: [], absent: 'keep', editWhenAbsent: true }],
    ['presetSubModel', { value: 'text', holders: [], absent: 'keep', editWhenAbsent: true }],
    ['presetAuxMemory', { value: 'text', holders: [], absent: 'keep', editWhenAbsent: true }],
    ['presetAuxTranslate', { value: 'text', holders: [], absent: 'keep', editWhenAbsent: true }],
    ['presetAuxEmotion', { value: 'text', holders: [], absent: 'keep', editWhenAbsent: true }],
    ['presetAuxOtherAx', { value: 'text', holders: [], absent: 'keep', editWhenAbsent: true }],
    ['presetMaxContext', { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true }],
    ['presetMaxResponse', { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true }],
    ['presetThinkingType', { value: 'text', holders: [], absent: 'keep', editWhenAbsent: true }],
    ['presetDeepseekThinkingType', { value: 'text', holders: [], absent: 'keep', editWhenAbsent: true }],
    ['presetThinkingTokens', { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true }],
    ['presetAdaptiveThinkingEffort', { value: 'text', holders: [], absent: 'keep', editWhenAbsent: true }],
    ['presetDeepseekReasoningEffort', { value: 'text', holders: [], absent: 'keep', editWhenAbsent: true }],
    ['presetTemperature', { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true }],
    ['presetTopK', { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true }],
    ['presetMinP', { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true }],
    ['presetTopA', { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true }],
    ['presetRepetitionPenalty', { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true }],
    ['presetReasonEffort', { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true }],
    ['presetVerbosity', { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true }],
    ['presetTopP', { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true }],
    ['presetFrequencyPenalty', { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true }],
    ['presetPresencePenalty', { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true }],
    ['presetMaxThoughtTagDepth', { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true }],
    // The preset advanced form's list paths (S4c): session-only, no builtin holder.
    ['presetModelTools', { value: 'textList', holders: [], absent: 'keep', editWhenAbsent: true }],
    ['presetLocalStopStrings', { value: 'textList', holders: [], absent: 'keep', editWhenAbsent: true }],
    ['presetBias', { value: 'biasList', holders: [], absent: 'keep', editWhenAbsent: true }],
    ['presetFormatingOrder', { value: 'textList', holders: [], absent: 'keep', editWhenAbsent: true }],
    ['presetFallbackModel', { value: 'textList', holders: [], absent: 'keep', editWhenAbsent: true }],
    ['presetFallbackMemory', { value: 'textList', holders: [], absent: 'keep', editWhenAbsent: true }],
    ['presetFallbackTranslate', { value: 'textList', holders: [], absent: 'keep', editWhenAbsent: true }],
    ['presetFallbackEmotion', { value: 'textList', holders: [], absent: 'keep', editWhenAbsent: true }],
    ['presetFallbackOtherAx', { value: 'textList', holders: [], absent: 'keep', editWhenAbsent: true }],
    // The preset icon (S4d): session-only, no builtin holder.
    ['presetImage', { value: 'text', holders: [], absent: 'keep', editWhenAbsent: true }],
    // The lore plus setting (S7): a registry boolean on the character.
    ['lorePlus', { value: 'bool', holders: ['character'], absent: 'delete', editWhenAbsent: true }],
    // Studio S3a: the name and the Display form's paths, then the four newGenData keys.
    ['name', { value: 'text', holders: ['character'], absent: 'keep', editWhenAbsent: false }],
    ['viewScreen', { value: 'text', holders: ['character'], absent: 'keep', editWhenAbsent: false }],
    ['largePortrait', { value: 'bool', holders: ['character'], absent: 'delete', editWhenAbsent: true }],
    ['inlayViewScreen', { value: 'bool', holders: ['character'], absent: 'delete', editWhenAbsent: true }],
    ['prebuiltAssetCommand', { value: 'bool', holders: ['character'], absent: 'delete', editWhenAbsent: true, keepForeign: true }],
    ['prebuiltAssetStyle', { value: 'text', holders: ['character'], absent: 'delete', editWhenAbsent: true }],
    ['newGenData.prompt', { value: 'text', holders: ['character'], absent: 'delete', editWhenAbsent: true }],
    ['newGenData.negative', { value: 'text', holders: ['character'], absent: 'delete', editWhenAbsent: true }],
    ['newGenData.instructions', { value: 'text', holders: ['character'], absent: 'delete', editWhenAbsent: true }],
    ['newGenData.emotionInstructions', { value: 'text', holders: ['character'], absent: 'delete', editWhenAbsent: true }],
    ['backgroundHTML', { value: 'text', holders: ['character'], absent: 'delete', editWhenAbsent: true, keepForeign: true }],
    ['virtualscript', { value: 'text', holders: ['character'], absent: 'delete', editWhenAbsent: true, keepForeign: true }],
    // The risky flags stored as a non-boolean: a foreign-keeping row over the flag's own holder property.
    ['lowLevelAccessFix', { value: 'bool', holders: ['character'], absent: 'delete', editWhenAbsent: true, property: 'lowLevelAccess', keepForeign: true }],
    ['utilityBotFix', { value: 'bool', holders: ['character'], absent: 'delete', editWhenAbsent: true, property: 'utilityBot', keepForeign: true }],
    ['escapeOutputFix', { value: 'bool', holders: ['character'], absent: 'delete', editWhenAbsent: true, property: 'escapeOutput', keepForeign: true }],
    // #729: unreadable character bias list repair row.
    ['biasFix', { value: 'biasList', holders: ['character'], absent: 'delete', editWhenAbsent: true, property: 'bias', keepForeign: true }],
    // Studio S8: the group session kind's order flag (session-only).
    ['orderByOrder', { value: 'bool', holders: [], absent: 'delete', editWhenAbsent: true }],
    // #733: the five prompt texts stored as a non-string or absent: a foreign-keeping row over each base row's holder property.
    ['systemPromptFix', { value: 'text', holders: ['character'], absent: 'delete', editWhenAbsent: true, property: 'systemPrompt', keepForeign: true }],
    ['replaceGlobalNoteFix', { value: 'text', holders: ['character'], absent: 'delete', editWhenAbsent: true, property: 'replaceGlobalNote', keepForeign: true }],
    ['additionalTextFix', { value: 'text', holders: ['character'], absent: 'delete', editWhenAbsent: true, property: 'additionalText', keepForeign: true }],
    ['personalityFix', { value: 'text', holders: ['character'], absent: 'delete', editWhenAbsent: true, property: 'personality', keepForeign: true }],
    ['scenarioFix', { value: 'text', holders: ['character'], absent: 'delete', editWhenAbsent: true, property: 'scenario', keepForeign: true }],
    // The preset form's provider paths (#706 stage a): session-only; the API format is a number.
    ['presetInstructChatTemplate', { value: 'text', holders: [], absent: 'keep', editWhenAbsent: true }],
    ['presetJinjaTemplate', { value: 'text', holders: [], absent: 'keep', editWhenAbsent: true }],
    ['presetCustomProxyRequestModel', { value: 'text', holders: [], absent: 'keep', editWhenAbsent: true }],
    ['presetCustomApiFormat', { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true }],
    ['presetApiType', { value: 'text', holders: [], absent: 'keep', editWhenAbsent: true }],
    // The OpenRouter paths (#706 stage b): session-only; the three lists sit in the openrouterProvider container.
    ['presetOpenrouterRequestModel', { value: 'text', holders: [], absent: 'keep', editWhenAbsent: true }],
    ['presetOpenrouterOrder', { value: 'textList', holders: [], absent: 'keep', editWhenAbsent: true }],
    ['presetOpenrouterOnly', { value: 'textList', holders: [], absent: 'keep', editWhenAbsent: true }],
    ['presetOpenrouterIgnore', { value: 'textList', holders: [], absent: 'keep', editWhenAbsent: true }],
    // The Ooba paths (#706 stage c): session-only; every row keeps a foreign reading (an off argument is a stored null).
    ['presetOobaRepetitionPenalty', { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true }],
    ['presetOobaLengthPenalty', { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true }],
    ['presetOobaTopK', { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true }],
    ['presetOobaTopP', { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true }],
    ['presetOobaTypicalP', { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true }],
    ['presetOobaTopA', { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true }],
    ['presetOobaNoRepeatNgramSize', { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true }],
    ['presetOobaDoSample', { value: 'bool', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true }],
    ['presetOobaAddBosToken', { value: 'bool', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true }],
    ['presetOobaBanEosToken', { value: 'bool', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true }],
    ['presetOobaSkipSpecialTokens', { value: 'bool', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true }],
    ['presetOobaUseName', { value: 'bool', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true }],
    ['presetOobaArgsMode', { value: 'text', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true }],
    ['presetOobaArgName1Instruct', { value: 'text', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true }],
    ['presetOobaArgName2Instruct', { value: 'text', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true }],
    ['presetOobaArgContextInstruct', { value: 'text', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true }],
    ['presetOobaArgSystemMessage', { value: 'text', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true }],
    ['presetOobaArgName1', { value: 'text', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true }],
    ['presetOobaArgName2', { value: 'text', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true }],
    ['presetOobaArgContext', { value: 'text', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true }],
    ['presetOobaArgGreeting', { value: 'text', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true }],
    ['presetOobaArgChatInstructCommand', { value: 'text', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true }],
    ['presetOobaArgTokenizer', { value: 'text', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true }],
    ['presetOobaArgMinP', { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true }],
    ['presetOobaArgTopK', { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true }],
    ['presetOobaArgRepetitionPenalty', { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true }],
    ['presetOobaArgRepetitionPenaltyRange', { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true }],
    ['presetOobaArgTypicalP', { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true }],
    ['presetOobaArgTfs', { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true }],
    ['presetOobaArgTopA', { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true }],
    ['presetOobaArgEpsilonCutoff', { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true }],
    ['presetOobaArgEtaCutoff', { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true }],
    ['presetOobaArgGuidanceScale', { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true }],
    ['presetOobaArgPenaltyAlpha', { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true }],
    ['presetOobaArgMirostatMode', { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true }],
    ['presetOobaArgMirostatTau', { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true }],
    ['presetOobaArgMirostatEta', { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true }],
    ['presetOobaArgEncoderRepetitionPenalty', { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true }],
    ['presetOobaArgNoRepeatNgramSize', { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true }],
    ['presetOobaArgMinLength', { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true }],
    ['presetOobaArgNumBeams', { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true }],
    ['presetOobaArgLengthPenalty', { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true }],
    ['presetOobaArgTruncationLength', { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true }],
    ['presetOobaArgMaxTokensSecond', { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true }],
    ['presetOobaArgNegativePrompt', { value: 'text', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true }],
    ['presetOobaArgCustomTokenBans', { value: 'text', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true }],
    ['presetOobaArgGrammarString', { value: 'text', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true }],
    ['presetOobaArgTemperatureLast', { value: 'bool', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true }],
    ['presetOobaArgDoSample', { value: 'bool', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true }],
    ['presetOobaArgEarlyStopping', { value: 'bool', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true }],
    ['presetOobaArgAutoMaxNewTokens', { value: 'bool', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true }],
    ['presetOobaArgBanEosToken', { value: 'bool', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true }],
    ['presetOobaArgAddBosToken', { value: 'bool', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true }],
    ['presetOobaArgSkipSpecialTokens', { value: 'bool', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true }],
    ['presetNaiStarter', { value: 'text', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true }],
    ['presetNaiSeperator', { value: 'text', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true }],
    ['presetNaiTopP', { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true }],
    ['presetNaiTopK', { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true }],
    ['presetNaiTopA', { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true }],
    ['presetNaiTailFreeSampling', { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true }],
    ['presetNaiTypicalP', { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true }],
    ['presetNaiRepetitionPenalty', { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true }],
    ['presetNaiRepetitionPenaltyRange', { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true }],
    ['presetNaiRepetitionPenaltySlope', { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true }],
    ['presetNaiFrequencyPenalty', { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true }],
    ['presetNaiPresencePenalty', { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true }],
    ['presetNaiMirostatLr', { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true }],
    ['presetNaiMirostatTau', { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true }],
    ['presetNaiCfgScale', { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true }],
    ['presetAinTopP', { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true }],
    ['presetAinRepPen', { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true }],
    ['presetAinRepPenRange', { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true }],
    ['presetAinRepPenSlope', { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true }],
    ['presetAinTopK', { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true }],
    ['presetAinTopA', { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true }],
    ['presetAinTypicalP', { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true }],
    ['presetNaiAdventure', { value: 'bool', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true }],
    ['presetNaiAppendName', { value: 'bool', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true }],
    ['presetEnableCustomFlags', { value: 'bool', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true }],
    ['presetCustomFlags', { value: 'numberList', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true }],
    ['presetSepParamsModes', { value: 'textList', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true }],
    ['presetSepParamMemoryTemperature', { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true }],
    ['presetSepParamMemoryTopK', { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true }],
    ['presetSepParamMemoryRepetitionPenalty', { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true }],
    ['presetSepParamMemoryMinP', { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true }],
    ['presetSepParamMemoryTopA', { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true }],
    ['presetSepParamMemoryTopP', { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true }],
    ['presetSepParamMemoryFrequencyPenalty', { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true }],
    ['presetSepParamMemoryPresencePenalty', { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true }],
    ['presetSepParamMemoryThinkingType', { value: 'text', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true }],
    ['presetSepParamMemoryThinkingTokens', { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true }],
    ['presetSepParamMemoryAdaptiveThinkingEffort', { value: 'text', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true }],
    ['presetSepParamMemoryDeepseekThinkingType', { value: 'text', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true }],
    ['presetSepParamMemoryDeepseekReasoningEffort', { value: 'text', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true }],
    ['presetSepParamMemoryReasoningEffort', { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true }],
    ['presetSepParamMemoryVerbosity', { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true }],
    ['presetSepParamEmotionTemperature', { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true }],
    ['presetSepParamEmotionTopK', { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true }],
    ['presetSepParamEmotionRepetitionPenalty', { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true }],
    ['presetSepParamEmotionMinP', { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true }],
    ['presetSepParamEmotionTopA', { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true }],
    ['presetSepParamEmotionTopP', { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true }],
    ['presetSepParamEmotionFrequencyPenalty', { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true }],
    ['presetSepParamEmotionPresencePenalty', { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true }],
    ['presetSepParamEmotionThinkingType', { value: 'text', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true }],
    ['presetSepParamEmotionThinkingTokens', { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true }],
    ['presetSepParamEmotionAdaptiveThinkingEffort', { value: 'text', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true }],
    ['presetSepParamEmotionDeepseekThinkingType', { value: 'text', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true }],
    ['presetSepParamEmotionDeepseekReasoningEffort', { value: 'text', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true }],
    ['presetSepParamEmotionReasoningEffort', { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true }],
    ['presetSepParamEmotionVerbosity', { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true }],
    ['presetSepParamTranslateTemperature', { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true }],
    ['presetSepParamTranslateTopK', { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true }],
    ['presetSepParamTranslateRepetitionPenalty', { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true }],
    ['presetSepParamTranslateMinP', { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true }],
    ['presetSepParamTranslateTopA', { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true }],
    ['presetSepParamTranslateTopP', { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true }],
    ['presetSepParamTranslateFrequencyPenalty', { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true }],
    ['presetSepParamTranslatePresencePenalty', { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true }],
    ['presetSepParamTranslateThinkingType', { value: 'text', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true }],
    ['presetSepParamTranslateThinkingTokens', { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true }],
    ['presetSepParamTranslateAdaptiveThinkingEffort', { value: 'text', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true }],
    ['presetSepParamTranslateDeepseekThinkingType', { value: 'text', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true }],
    ['presetSepParamTranslateDeepseekReasoningEffort', { value: 'text', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true }],
    ['presetSepParamTranslateReasoningEffort', { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true }],
    ['presetSepParamTranslateVerbosity', { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true }],
    ['presetSepParamOtherAxTemperature', { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true }],
    ['presetSepParamOtherAxTopK', { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true }],
    ['presetSepParamOtherAxRepetitionPenalty', { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true }],
    ['presetSepParamOtherAxMinP', { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true }],
    ['presetSepParamOtherAxTopA', { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true }],
    ['presetSepParamOtherAxTopP', { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true }],
    ['presetSepParamOtherAxFrequencyPenalty', { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true }],
    ['presetSepParamOtherAxPresencePenalty', { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true }],
    ['presetSepParamOtherAxThinkingType', { value: 'text', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true }],
    ['presetSepParamOtherAxThinkingTokens', { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true }],
    ['presetSepParamOtherAxAdaptiveThinkingEffort', { value: 'text', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true }],
    ['presetSepParamOtherAxDeepseekThinkingType', { value: 'text', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true }],
    ['presetSepParamOtherAxDeepseekReasoningEffort', { value: 'text', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true }],
    ['presetSepParamOtherAxReasoningEffort', { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true }],
    ['presetSepParamOtherAxVerbosity', { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true }],
    ['presetSepParamOverridesTemperature', { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true }],
    ['presetSepParamOverridesTopK', { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true }],
    ['presetSepParamOverridesRepetitionPenalty', { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true }],
    ['presetSepParamOverridesMinP', { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true }],
    ['presetSepParamOverridesTopA', { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true }],
    ['presetSepParamOverridesTopP', { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true }],
    ['presetSepParamOverridesFrequencyPenalty', { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true }],
    ['presetSepParamOverridesPresencePenalty', { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true }],
    ['presetSepParamOverridesThinkingType', { value: 'text', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true }],
    ['presetSepParamOverridesThinkingTokens', { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true }],
    ['presetSepParamOverridesAdaptiveThinkingEffort', { value: 'text', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true }],
    ['presetSepParamOverridesDeepseekThinkingType', { value: 'text', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true }],
    ['presetSepParamOverridesDeepseekReasoningEffort', { value: 'text', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true }],
    ['presetSepParamOverridesReasoningEffort', { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true }],
    ['presetSepParamOverridesVerbosity', { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true }],
    ['depthPromptFix', { value: 'text', holders: ['character'], absent: 'delete', editWhenAbsent: true, property: 'depth_prompt.prompt', keepForeign: true }],
    ['firstMessageFix', { value: 'text', holders: ['character'], absent: 'delete', editWhenAbsent: true, property: 'firstMessage', keepForeign: true }],
    ['exampleMessageFix', { value: 'text', holders: ['character'], absent: 'delete', editWhenAbsent: true, property: 'exampleMessage', keepForeign: true }],
    // The preset prompt template list (#707 stage a): session-only, created only by the enabling switch.
    ['presetPromptTemplate', { value: 'promptItemList', holders: [], absent: 'keep', editWhenAbsent: false }],
    ['loreMaxPicks', { value: 'number', holders: ['character'], absent: 'delete', editWhenAbsent: true }],
    ['presetOpenrouterRequestModelName', { value: 'text', holders: [], absent: 'keep', editWhenAbsent: true }],
]

// The containers a dotted path names, with the value an absent container reads as. An undo replays a seed reading, so
// the seeds are persisted facts.
const FROZEN_CONTAINER_SEEDS = {
    depth_prompt: { depth: 0, prompt: '' },
    additionalData: { tag: [], creator: '', character_version: '' },
    newGenData: { prompt: '', negative: '', instructions: '', emotionInstructions: '' },
}

describe('T-FZ: the persisted facts of the registered paths are frozen', () => {
    test('F-a: the registry holds exactly the frozen paths, in order', () => {
        expect(Object.keys(FIELD_SPECS)).toEqual(FROZEN_FIELD_FACTS.map(([path]) => path))
    })

    test('F-b: each registered entry holds exactly its frozen facts (no added, removed or changed fact)', () => {
        const specs: Record<string, FieldFacts> = FIELD_SPECS
        for (const [path, facts] of FROZEN_FIELD_FACTS) {
            expect(specs[path], path).toStrictEqual(facts)
        }
    })

    test('F-c: the restore order is the frozen paths followed by the list path', () => {
        expect(RESTORE_PATH_ORDER).toEqual([...FROZEN_FIELD_FACTS.map(([path]) => path), 'alternateGreetings'])
    })

    test('F-d′: a dotted path names one registered container and a key, is character-held only and has no property; a dotted property is allowed only on the listed flat aliases of a registered dotted path', () => {
        const specs: Record<string, FieldFacts> = FIELD_SPECS
        const dottedProperty = Object.keys(specs).filter((path) => (specs[path].property ?? '').includes('.'))
        // The exact list: a later flat alias over a dotted path is a deliberate edit of this list.
        expect(dottedProperty).toEqual(['depthPromptFix'])
        for (const path of dottedProperty) {
            const property = specs[path].property as string
            expect(path, path).not.toContain('.')
            expect(Object.hasOwn(specs, property), path).toBe(true)
            expect(property, path).toContain('.')
            expect(specs[path].holders, path).toEqual(specs[property].holders)
            expect(specs[path].value, path).toBe(specs[property].value)
        }
        for (const path of Object.keys(specs)) {
            if (!path.includes('.')) {
                continue
            }
            const parts = path.split('.')
            expect(parts, path).toHaveLength(2)
            expect(parts[0].length, path).toBeGreaterThan(0)
            expect(parts[1].length, path).toBeGreaterThan(0)
            expect(Object.keys(CONTAINER_SEEDS), path).toContain(parts[0])
            expect(specs[path].property, path).toBeUndefined()
            expect(specs[path].holders, path).toEqual(['character'])
        }
    })

    test('F-f: the container seeds are frozen, in key order', () => {
        expect(CONTAINER_SEEDS).toStrictEqual(FROZEN_CONTAINER_SEEDS)
        expect(Object.keys(CONTAINER_SEEDS)).toEqual(Object.keys(FROZEN_CONTAINER_SEEDS))
    })

    test('F-g: keepForeign is set on the module rows of S5 and on the character rows prebuiltAssetCommand, backgroundHTML, virtualscript, lowLevelAccessFix, utilityBotFix, escapeOutputFix, biasFix, the five prompt text fix rows, depthPromptFix, firstMessageFix and exampleMessageFix, and only with editWhenAbsent', () => {
        const specs: Record<string, FieldFacts> = FIELD_SPECS
        const foreignPaths = Object.keys(specs).filter((path) => specs[path].keepForeign === true)
        expect(foreignPaths).toEqual(['moduleName', 'moduleDescription', 'moduleNamespace', 'moduleHideIcon', 'moduleLowLevelAccess', 'backgroundEmbedding', 'prebuiltAssetCommand', 'backgroundHTML', 'virtualscript', 'lowLevelAccessFix', 'utilityBotFix', 'escapeOutputFix', 'biasFix', 'systemPromptFix', 'replaceGlobalNoteFix', 'additionalTextFix', 'personalityFix', 'scenarioFix', ...PRESET_706C_PATHS, ...PRESET_706D_PATHS, ...PRESET_706E_PATHS, ...PRESET_706F_PATHS, 'depthPromptFix', 'firstMessageFix', 'exampleMessageFix'])
        const characterForeign = new Set(['prebuiltAssetCommand', 'backgroundHTML', 'virtualscript', 'lowLevelAccessFix', 'utilityBotFix', 'escapeOutputFix', 'biasFix', 'systemPromptFix', 'replaceGlobalNoteFix', 'additionalTextFix', 'personalityFix', 'scenarioFix', 'depthPromptFix', 'firstMessageFix', 'exampleMessageFix'])
        for (const path of foreignPaths) {
            expect(specs[path].editWhenAbsent, path).toBe(true)
            expect(specs[path].holders, path).toEqual(characterForeign.has(path) ? ['character'] : [...PRESET_706C_PATHS, ...PRESET_706D_PATHS, ...PRESET_706E_PATHS, ...PRESET_706F_PATHS].some((each) => each === path) ? [] : ['module'])
        }
    })
    test('F-e: every value type is text, bool, number, textList, biasList, numberList or promptItemList; a number, textList, numberList or promptItemList path is session-only (no builtin holder), except the character-held number loreMaxPicks', () => {
        const specs: Record<string, FieldFacts> = FIELD_SPECS
        for (const path of Object.keys(specs)) {
            expect(['text', 'bool', 'number', 'textList', 'biasList', 'numberList', 'promptItemList'], path).toContain(specs[path].value)
            if (path === 'loreMaxPicks') {
                expect(specs[path].value, path).toBe('number')
                expect(specs[path].holders, path).toEqual(['character'])
            } else if (specs[path].value === 'number' || specs[path].value === 'textList' || specs[path].value === 'numberList' || specs[path].value === 'promptItemList') {
                expect(specs[path].holders, path).toEqual([])
            }
        }
    })
})
