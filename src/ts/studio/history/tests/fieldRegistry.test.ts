// The tables derived from the field registry and the strict reader's use of them. T-P1, T-P2 and T-P3 are
// compatibility guards: they pass on the hand-kept tables the registry replaced and must keep passing. T-L1 is a
// diagnostic of the new label accessor.
import { describe, expect, test } from 'vitest'
import { languageEnglish } from '../../../../lang/en'
import { fieldLabelKey, fieldLabelText } from '../fieldAccess'
import { FIELD_PRESENTATION, FIELD_SPECS, type SetPath } from '../fieldRegistry'
import { SEP_PARAM_ROWS, SEP_PURPOSES } from '../../../setting/separateParamBlocks'
import {
    BOOLEAN_SET_PATHS,
    CHARACTER_SET_PATHS,
    CHAT_SET_PATHS,
    parseOwnerRecord,
    RESTORE_PATH_ORDER,
    RESTORE_PATHS_BY_KIND,
    SET_PATHS_BY_KIND,
    TEXT_FIELD_PATHS,
    textPathsFor,
    type OwnerKind as AnyOwnerKind,
} from '../historyModel'
import { characterOwnerKey, chatOwnerKey, moduleOwnerKey, type StoredOwnerKey } from '../ownerPhase'
import type { SessionOwnerKind } from '../sessionKinds'
import { PRESET_FORM_BOOLEAN_PATHS, PRESET_706A_PATHS, PRESET_706B_PATHS, PRESET_706C_PATHS, PRESET_706C_BOOLEAN_PATHS, PRESET_706D_PATHS, PRESET_706D_BOOLEAN_PATHS, PRESET_706E_PATHS, PRESET_706E_BOOLEAN_PATHS, PRESET_706F_PATHS, PRESET_706F_NUMBER_PATHS, PRESET_706F_TEXT_PATHS, PRESET_707A_PATHS, PRESET_2548_PATHS, PRESET_FORM_PATHS, PRESET_S4B_PATHS, PRESET_S4C_PATHS, PRESET_S4D_PATHS } from './presetPaths.test-helpers'
import { createMemoryStudioStore, seedOwner, storedRecord } from './studioStoreDoubles'

// The stored kinds: a session kind has no stored key, record or restore row.
type OwnerKind = Exclude<AnyOwnerKind, SessionOwnerKind>

const KEYS: Record<OwnerKind, StoredOwnerKey> = {
    character: characterOwnerKey('c1'),
    chat: chatOwnerKey('c1', 'chat1'),
    module: moduleOwnerKey('m1'),
}
const SET_PATH_OF_KIND: Record<OwnerKind, SetPath> = { character: 'desc', chat: 'note', module: 'customModuleToggle' }
const KINDS: readonly OwnerKind[] = ['character', 'chat', 'module']
const INHERITED_NAMES = ['toString', 'constructor', '__proto__', 'hasOwnProperty', 'valueOf']

function rawRecord(kind: OwnerKind, over: { label?: unknown; path?: unknown; before?: unknown; after?: unknown; restore?: unknown }): unknown {
    const path = over.path ?? SET_PATH_OF_KIND[kind]
    return {
        ownerKey: KEYS[kind],
        touchedAt: 4,
        done: [
            {
                id: 'p:1',
                at: 1,
                label: over.label ?? { kind: 'field', field: SET_PATH_OF_KIND[kind] },
                ops: [{ op: 'set', path, before: over.before ?? { had: false }, after: over.after ?? { had: true, value: 'x' } }],
            },
        ],
        undone: [],
        deleted: [],
        restore: over.restore ?? null,
    }
}

describe('T-P1: the derived tables equal the literal lists (compatibility guard)', () => {
    test('set rows, restore rows, restore order, boolean paths, text paths per kind and the merge text paths', () => {
        const S5 = ['moduleName', 'moduleDescription', 'moduleNamespace', 'moduleHideIcon', 'moduleLowLevelAccess', 'backgroundEmbedding']
        const S1 = ['systemPrompt', 'replaceGlobalNote', 'additionalText', 'personality', 'scenario', 'depth_prompt.prompt', 'additionalData.creator', 'additionalData.character_version', 'nickname', 'defaultVariables', 'translatorNote']
        const S2A = ['creatorNotes', 'removedQuotes']
        const S2B = ['lowLevelAccess', 'utilityBot', 'escapeOutput']
        const S2C = ['bias']
        const S3A = ['name', 'viewScreen', 'largePortrait', 'inlayViewScreen', 'prebuiltAssetCommand', 'prebuiltAssetStyle', 'newGenData.prompt', 'newGenData.negative', 'newGenData.instructions', 'newGenData.emotionInstructions']
        const S3A_TEXT = ['name', 'viewScreen', 'prebuiltAssetStyle', 'newGenData.prompt', 'newGenData.negative', 'newGenData.instructions', 'newGenData.emotionInstructions']
        const SC1 = ['backgroundHTML', 'virtualscript']
        const RISKY_FIX = ['lowLevelAccessFix', 'utilityBotFix', 'escapeOutputFix']
        const BIAS_FIX = ['biasFix']
        const TEXT_FIX = ['systemPromptFix', 'replaceGlobalNoteFix', 'additionalTextFix', 'personalityFix', 'scenarioFix']
        const DEPTH_FIX = ['depthPromptFix']
        const GREETING_FIX = ['firstMessageFix', 'exampleMessageFix']
        expect(SET_PATHS_BY_KIND.character).toEqual(['desc', 'firstMessage', 'exampleMessage', 'customModuleToggle', 'hideChatIcon', 'risutanium_render_when_complete', ...S1, ...S2A, ...S2B, ...S2C, 'lorePlus', ...S3A, ...SC1, ...RISKY_FIX, ...BIAS_FIX, ...TEXT_FIX, ...DEPTH_FIX, ...GREETING_FIX, 'loreMaxPicks'])
        expect(SET_PATHS_BY_KIND.chat).toEqual(['note'])
        expect(SET_PATHS_BY_KIND.module).toEqual(['customModuleToggle', ...S5])
        expect(CHARACTER_SET_PATHS).toEqual(SET_PATHS_BY_KIND.character)
        expect(CHAT_SET_PATHS).toEqual(['note'])
        expect(RESTORE_PATHS_BY_KIND.character).toEqual(['desc', 'firstMessage', 'exampleMessage', 'customModuleToggle', 'hideChatIcon', 'risutanium_render_when_complete', ...S1, ...S2A, ...S2B, ...S2C, 'lorePlus', ...S3A, ...SC1, ...RISKY_FIX, ...BIAS_FIX, ...TEXT_FIX, ...DEPTH_FIX, ...GREETING_FIX, 'loreMaxPicks', 'alternateGreetings'])
        expect(RESTORE_PATHS_BY_KIND.chat).toEqual(['note'])
        expect(RESTORE_PATHS_BY_KIND.module).toEqual(['customModuleToggle', ...S5])
        expect(RESTORE_PATH_ORDER).toEqual(['desc', 'firstMessage', 'exampleMessage', 'customModuleToggle', 'hideChatIcon', 'risutanium_render_when_complete', 'note', ...S1, ...S5, ...PRESET_FORM_PATHS, ...S2A, ...S2B, ...S2C, ...PRESET_S4B_PATHS, ...PRESET_S4C_PATHS, ...PRESET_S4D_PATHS, 'lorePlus', ...S3A, ...SC1, ...RISKY_FIX, ...BIAS_FIX, 'orderByOrder', ...TEXT_FIX, ...PRESET_706A_PATHS, ...PRESET_706B_PATHS, ...PRESET_706C_PATHS, ...PRESET_706D_PATHS, ...PRESET_706E_PATHS, ...PRESET_706F_PATHS, ...DEPTH_FIX, ...GREETING_FIX, ...PRESET_707A_PATHS, 'loreMaxPicks', ...PRESET_2548_PATHS, 'alternateGreetings'])
        expect(BOOLEAN_SET_PATHS).toEqual(['hideChatIcon', 'risutanium_render_when_complete', 'moduleHideIcon', 'moduleLowLevelAccess', ...PRESET_FORM_BOOLEAN_PATHS, 'removedQuotes', ...S2B, 'lorePlus', 'largePortrait', 'inlayViewScreen', 'prebuiltAssetCommand', ...RISKY_FIX, 'orderByOrder', ...PRESET_706C_BOOLEAN_PATHS, ...PRESET_706D_BOOLEAN_PATHS, ...PRESET_706E_BOOLEAN_PATHS])
        expect(textPathsFor('character')).toEqual(['desc', 'firstMessage', 'exampleMessage', 'customModuleToggle', ...S1, 'creatorNotes', ...S3A_TEXT, ...SC1, ...TEXT_FIX, ...DEPTH_FIX, ...GREETING_FIX])
        expect(textPathsFor('chat')).toEqual(['note'])
        expect(textPathsFor('module')).toEqual(['customModuleToggle', 'moduleName', 'moduleDescription', 'moduleNamespace', 'backgroundEmbedding'])
        expect(TEXT_FIELD_PATHS).toEqual(['desc', 'firstMessage', 'exampleMessage', 'systemPrompt', 'replaceGlobalNote', 'additionalText', 'personality', 'scenario', 'depth_prompt.prompt', 'defaultVariables', 'translatorNote', 'backgroundEmbedding', 'creatorNotes', 'newGenData.prompt', 'newGenData.negative', 'newGenData.instructions', 'newGenData.emotionInstructions', 'backgroundHTML'])
    })

    test('base bias and presetBias rows do not combine keepForeign with a biasList value', () => {
        for (const [path, facts] of Object.entries(FIELD_SPECS)) {
            if (path === 'biasFix') continue
            expect(facts.value === 'biasList' && 'keepForeign' in facts, path).toBe(false)
        }
    })
})

describe('T-P2: a name inherited from Object is no path (compatibility guard)', () => {
    // The label is the one place no other rule masks: Rule K refuses a set op outside the row and the restore keys are
    // matched against the row's array.
    test.each(KINDS)('%s: a field label, a set op path or a restore key named like an Object member refuses the record whole', (kind) => {
        expect(parseOwnerRecord(rawRecord(kind, {}), KEYS[kind]), 'the valid record reads').not.toBeNull()
        for (const name of INHERITED_NAMES) {
            expect(parseOwnerRecord(rawRecord(kind, { label: { kind: 'field', field: name } }), KEYS[kind]), `label ${name}`).toBeNull()
            expect(parseOwnerRecord(rawRecord(kind, { path: name }), KEYS[kind]), `set op ${name}`).toBeNull()
            const restore = { visitId: 'v1', at: 2, fields: { [name]: { before: { had: false }, last: { had: false } } } }
            expect(parseOwnerRecord(rawRecord(kind, { restore }), KEYS[kind]), `restore ${name}`).toBeNull()
        }
    })

    test('through the store: a stored step label edited to an Object member name reads unreadable', () => {
        const shared = new Map<string, string>()
        seedOwner(
            shared,
            { ownerKey: KEYS.character, touchedAt: 4, done: [{ id: 'p:1', at: 1, label: { kind: 'field', field: 'desc' }, ops: [{ op: 'set', path: 'desc', before: { had: true, value: 'a' }, after: { had: true, value: 'b' } }] }], undone: [], deleted: [], restore: null },
            'w:1',
        )
        expect(storedRecord(shared, KEYS.character)).not.toBeNull()
        const edited = [...shared].filter(([, text]) => text.includes('"field":"desc"'))
        expect(edited.length).toBe(1)
        shared.set(edited[0][0], edited[0][1].replace('"field":"desc"', '"field":"toString"'))
        expect(storedRecord(shared, KEYS.character)).toBeNull()
        return createMemoryStudioStore({ shared }).load(KEYS.character).then((result) => expect(result).toEqual({ kind: 'unreadable' }))
    })
})

describe('T-P3: a value of the wrong type for a registered path refuses the record whole (compatibility guard)', () => {
    // The session-only paths (no builtin holder) have no stored record to refuse.
    const rows = Object.entries(FIELD_SPECS)
        .map(([path, facts]) => ({ path: path as SetPath, facts }))
        .filter(({ path }) => KINDS.some((candidate) => SET_PATHS_BY_KIND[candidate].includes(path)))

    test.each(rows)('$path', ({ path, facts }) => {
        const kind = KINDS.find((candidate) => SET_PATHS_BY_KIND[candidate].includes(path)) as OwnerKind
        const right = facts.value === 'bool' ? true : facts.value === 'biasList' ? [['tok', 5]] : facts.value === 'number' ? 5 : 'x'
        const wrong = facts.value === 'bool' ? 'x' : facts.value === 'biasList' ? 'x' : true
        const restoreOf = (value: unknown): unknown => ({ visitId: 'v1', at: 2, fields: { [path]: { before: { had: false }, last: { had: true, value } } } })
        expect(parseOwnerRecord(rawRecord(kind, { path, label: { kind: 'field', field: path }, after: { had: true, value: right } }), KEYS[kind]), 'right set').not.toBeNull()
        expect(parseOwnerRecord(rawRecord(kind, { path, label: { kind: 'field', field: path }, after: { had: true, value: wrong } }), KEYS[kind]), 'wrong set').toBeNull()
        expect(parseOwnerRecord(rawRecord(kind, { path, label: { kind: 'field', field: path }, after: { had: true, value: right }, restore: restoreOf(right) }), KEYS[kind]), 'right restore').not.toBeNull()
        expect(parseOwnerRecord(rawRecord(kind, { path, label: { kind: 'field', field: path }, after: { had: true, value: right }, restore: restoreOf(wrong) }), KEYS[kind]), 'wrong restore').toBeNull()
    })
})

describe('T-L1: the label key of every registered path (diagnostic)', () => {
    const EXPECTED: Record<SetPath, string> = {
        desc: 'description',
        firstMessage: 'firstMessage',
        exampleMessage: 'exampleMessage',
        customModuleToggle: 'customPromptTemplateToggle',
        hideChatIcon: 'hideChatIcon',
        risutanium_render_when_complete: 'studioFormRenderWhenComplete',
        note: 'note',
        systemPrompt: 'systemPrompt',
        replaceGlobalNote: 'replaceGlobalNote',
        additionalText: 'additionalText',
        personality: 'personality',
        scenario: 'scenario',
        'depth_prompt.prompt': 'depthPrompt',
        'additionalData.creator': 'creator',
        'additionalData.character_version': 'CharVersion',
        nickname: 'nickname',
        defaultVariables: 'defaultVariables',
        translatorNote: 'translatorNote',
        moduleName: 'name',
        moduleDescription: 'description',
        moduleNamespace: 'namespace',
        moduleHideIcon: 'hideChatIcon',
        moduleLowLevelAccess: 'lowLevelAccess',
        backgroundEmbedding: 'backgroundHTML',
        presetName: 'name',
        presetMainPrompt: 'mainPrompt',
        presetJailbreak: 'jailbreakPrompt',
        presetGlobalNote: 'globalNote',
        presetPromptPreprocess: 'promptPreprocess',
        presetPostEndInnerFormat: 'postEndInnerFormat',
        presetSendChatAsSystem: 'sendChatAsSystem',
        presetSendName: 'formatGroupInSingle',
        presetTrimStartNewChat: 'trimStartNewChat',
        presetUtilOverride: 'utilOverride',
        presetCustomChainOfThought: 'customChainOfThought',
        presetJsonSchemaEnabled: 'enableJsonSchema',
        presetOutputImageModal: 'outputImageModal',
        presetStrictJsonSchema: 'strictJsonSchema',
        presetJsonSchema: 'jsonSchema',
        presetExtractJson: 'extractJson',
        presetGroupOtherBotRole: 'groupOtherBotRole',
        presetTemplateDefaultVariables: 'defaultVariables',
        presetAutoSuggestPrompt: 'autoSuggest',
        presetGroupTemplate: 'groupInnerFormat',
        presetSystemContentReplacement: 'systemContentReplacement',
        presetSystemRoleReplacement: 'systemRoleReplacement',
        presetFallbackWhenBlank: 'fallbackWhenBlankResponse',
        presetModuleIntegration: 'moduleIntergration',
        presetUseInstructPrompt: 'useInstructPrompt',
        presetAutoSuggestPrefix: 'studioPresetAutoSuggestPrefix',
        presetAutoSuggestClean: 'studioPresetAutoSuggestClean',
        presetDynamicAutoAdjustSchema: 'studioPresetDynamicAutoAdjustSchema',
        presetDynamicMessages: 'studioPresetDynamicMessages',
        presetDynamicMemory: 'studioPresetDynamicMemory',
        presetDynamicResponseTiming: 'studioPresetDynamicResponseTiming',
        presetDynamicOutputPrompt: 'studioPresetDynamicOutputPrompt',
        presetDynamicShowTypingEffect: 'studioPresetDynamicShowTypingEffect',
        presetDynamicRequest: 'studioPresetDynamicRequest',
        creatorNotes: 'creatorNotes',
        removedQuotes: 'studioFieldRemovedQuotes',
        lowLevelAccess: 'lowLevelAccess',
        utilityBot: 'utilityBot',
        escapeOutput: 'escapeOutput',
        bias: 'studioFieldBias',
        presetAiModel: 'model',
        presetSubModel: 'submodel',
        presetAuxMemory: 'studioPresetAuxMemory',
        presetAuxTranslate: 'studioPresetAuxTranslate',
        presetAuxEmotion: 'studioPresetAuxEmotion',
        presetAuxOtherAx: 'studioPresetAuxOtherAx',
        presetMaxContext: 'maxContextSize',
        presetMaxResponse: 'maxResponseSize',
        presetThinkingType: 'thinkingType',
        presetDeepseekThinkingType: 'studioPresetDeepseekThinking',
        presetThinkingTokens: 'thinkingTokens',
        presetAdaptiveThinkingEffort: 'adaptiveThinkingEffort',
        presetDeepseekReasoningEffort: 'studioPresetDeepseekEffort',
        presetTemperature: 'temperature',
        presetTopK: 'studioPresetTopK',
        presetMinP: 'studioPresetMinP',
        presetTopA: 'studioPresetTopA',
        presetRepetitionPenalty: 'studioPresetRepetitionPenalty',
        presetReasonEffort: 'studioPresetReasoningEffort',
        presetVerbosity: 'studioPresetVerbosity',
        presetTopP: 'studioPresetTopP',
        presetFrequencyPenalty: 'frequencyPenalty',
        presetPresencePenalty: 'presensePenalty',
        presetMaxThoughtTagDepth: 'maxThoughtTagDepth',
        presetModelTools: 'studioPresetModelTools',
        presetLocalStopStrings: 'customStopWords',
        presetBias: 'studioPresetBias',
        presetFormatingOrder: 'formatingOrder',
        presetFallbackModel: 'studioPresetFallbackListMain',
        presetFallbackMemory: 'studioPresetFallbackListMemory',
        presetFallbackTranslate: 'studioPresetFallbackListTranslate',
        presetFallbackEmotion: 'studioPresetFallbackListEmotion',
        presetFallbackOtherAx: 'studioPresetFallbackListOtherAx',
        presetImage: 'icon',
        lorePlus: 'lorePlus',
        name: 'name',
        viewScreen: 'viewScreen',
        largePortrait: 'largePortrait',
        inlayViewScreen: 'inlayViewScreen',
        prebuiltAssetCommand: 'insertAssetPrompt',
        prebuiltAssetStyle: 'assetStyle',
        'newGenData.prompt': 'imgGenPrompt',
        'newGenData.negative': 'imgGenNegatives',
        'newGenData.instructions': 'imgGenInstructions',
        'newGenData.emotionInstructions': 'emotionInstructions',
        backgroundHTML: 'backgroundHTML',
        virtualscript: 'charjs',
        lowLevelAccessFix: 'lowLevelAccess',
        utilityBotFix: 'utilityBot',
        escapeOutputFix: 'escapeOutput',
        biasFix: 'studioFieldBias',
        orderByOrder: 'orderByOrder',
        systemPromptFix: 'systemPrompt',
        replaceGlobalNoteFix: 'replaceGlobalNote',
        additionalTextFix: 'additionalText',
        personalityFix: 'personality',
        scenarioFix: 'scenario',
        depthPromptFix: 'depthPrompt',
        firstMessageFix: 'firstMessage',
        exampleMessageFix: 'exampleMessage',
        presetInstructChatTemplate: 'chatFormating',
        presetJinjaTemplate: 'studioPresetJinjaTemplate',
        presetCustomProxyRequestModel: 'proxyRequestModel',
        presetCustomApiFormat: 'format',
        presetApiType: 'studioPresetApiType',
        presetOpenrouterRequestModel: 'studioPresetOpenrouterModel',
        presetOpenrouterOrder: 'openRouterProviderOrder',
        presetOpenrouterOnly: 'openRouterProviderOnly',
        presetOpenrouterIgnore: 'openRouterProviderIgnore',
        presetOobaRepetitionPenalty: 'studioPresetOobaRepetitionPenalty',
        presetOobaLengthPenalty: 'studioPresetOobaLengthPenalty',
        presetOobaTopK: 'studioPresetOobaTopK',
        presetOobaTopP: 'studioPresetOobaTopP',
        presetOobaTypicalP: 'studioPresetOobaTypicalP',
        presetOobaTopA: 'studioPresetOobaTopA',
        presetOobaNoRepeatNgramSize: 'studioPresetOobaNoRepeatNgramSize',
        presetOobaDoSample: 'studioPresetOobaDoSample',
        presetOobaAddBosToken: 'studioPresetOobaAddBosToken',
        presetOobaBanEosToken: 'studioPresetOobaBanEosToken',
        presetOobaSkipSpecialTokens: 'studioPresetOobaSkipSpecialTokens',
        presetOobaUseName: 'useNamePrefix',
        presetOobaArgsMode: 'studioPresetOobaArgsMode',
        presetOobaArgName1Instruct: 'studioPresetOobaUserPrefix',
        presetOobaArgName2Instruct: 'studioPresetOobaBotPrefix',
        presetOobaArgContextInstruct: 'studioPresetOobaSystemPrefix',
        presetOobaArgSystemMessage: 'studioPresetOobaSystemMessage',
        presetOobaArgName1: 'studioPresetOobaUserPrefix',
        presetOobaArgName2: 'studioPresetOobaBotPrefix',
        presetOobaArgContext: 'studioPresetOobaSystemPrefix',
        presetOobaArgGreeting: 'studioPresetOobaStartMessage',
        presetOobaArgChatInstructCommand: 'studioPresetOobaArgChatInstructCommand',
        presetOobaArgTokenizer: 'studioPresetOobaArgTokenizer',
        presetOobaArgMinP: 'studioPresetOobaArgMinP',
        presetOobaArgTopK: 'studioPresetOobaArgTopK',
        presetOobaArgRepetitionPenalty: 'studioPresetOobaArgRepetitionPenalty',
        presetOobaArgRepetitionPenaltyRange: 'studioPresetOobaArgRepetitionPenaltyRange',
        presetOobaArgTypicalP: 'studioPresetOobaArgTypicalP',
        presetOobaArgTfs: 'studioPresetOobaArgTfs',
        presetOobaArgTopA: 'studioPresetOobaArgTopA',
        presetOobaArgEpsilonCutoff: 'studioPresetOobaArgEpsilonCutoff',
        presetOobaArgEtaCutoff: 'studioPresetOobaArgEtaCutoff',
        presetOobaArgGuidanceScale: 'studioPresetOobaArgGuidanceScale',
        presetOobaArgPenaltyAlpha: 'studioPresetOobaArgPenaltyAlpha',
        presetOobaArgMirostatMode: 'studioPresetOobaArgMirostatMode',
        presetOobaArgMirostatTau: 'studioPresetOobaArgMirostatTau',
        presetOobaArgMirostatEta: 'studioPresetOobaArgMirostatEta',
        presetOobaArgEncoderRepetitionPenalty: 'studioPresetOobaArgEncoderRepetitionPenalty',
        presetOobaArgNoRepeatNgramSize: 'studioPresetOobaArgNoRepeatNgramSize',
        presetOobaArgMinLength: 'studioPresetOobaArgMinLength',
        presetOobaArgNumBeams: 'studioPresetOobaArgNumBeams',
        presetOobaArgLengthPenalty: 'studioPresetOobaArgLengthPenalty',
        presetOobaArgTruncationLength: 'studioPresetOobaArgTruncationLength',
        presetOobaArgMaxTokensSecond: 'studioPresetOobaArgMaxTokensSecond',
        presetOobaArgNegativePrompt: 'studioPresetOobaArgNegativePrompt',
        presetOobaArgCustomTokenBans: 'studioPresetOobaArgCustomTokenBans',
        presetOobaArgGrammarString: 'studioPresetOobaArgGrammarString',
        presetOobaArgTemperatureLast: 'studioPresetOobaArgTemperatureLast',
        presetOobaArgDoSample: 'studioPresetOobaArgDoSample',
        presetOobaArgEarlyStopping: 'studioPresetOobaArgEarlyStopping',
        presetOobaArgAutoMaxNewTokens: 'studioPresetOobaArgAutoMaxNewTokens',
        presetOobaArgBanEosToken: 'studioPresetOobaArgBanEosToken',
        presetOobaArgAddBosToken: 'studioPresetOobaArgAddBosToken',
        presetOobaArgSkipSpecialTokens: 'studioPresetOobaArgSkipSpecialTokens',
        presetNaiStarter: 'studioPresetNaiStarter',
        presetNaiSeperator: 'studioPresetNaiSeperator',
        presetNaiTopP: 'studioPresetNaiTopP',
        presetNaiTopK: 'studioPresetNaiTopK',
        presetNaiTopA: 'studioPresetNaiTopA',
        presetNaiTailFreeSampling: 'studioPresetNaiTailFreeSampling',
        presetNaiTypicalP: 'studioPresetNaiTypicalP',
        presetNaiRepetitionPenalty: 'studioPresetNaiRepetitionPenalty',
        presetNaiRepetitionPenaltyRange: 'studioPresetNaiRepetitionPenaltyRange',
        presetNaiRepetitionPenaltySlope: 'studioPresetNaiRepetitionPenaltySlope',
        presetNaiFrequencyPenalty: 'studioPresetNaiFrequencyPenalty',
        presetNaiPresencePenalty: 'studioPresetNaiPresencePenalty',
        presetNaiMirostatLr: 'studioPresetNaiMirostatLr',
        presetNaiMirostatTau: 'studioPresetNaiMirostatTau',
        presetNaiCfgScale: 'studioPresetNaiCfgScale',
        presetAinTopP: 'studioPresetAinTopP',
        presetAinRepPen: 'studioPresetAinRepPen',
        presetAinRepPenRange: 'studioPresetAinRepPenRange',
        presetAinRepPenSlope: 'studioPresetAinRepPenSlope',
        presetAinTopK: 'studioPresetAinTopK',
        presetAinTopA: 'studioPresetAinTopA',
        presetAinTypicalP: 'studioPresetAinTypicalP',
        presetNaiAdventure: 'textAdventureNAI',
        presetNaiAppendName: 'appendNameNAI',
        presetEnableCustomFlags: 'enableCustomFlags',
        presetCustomFlags: 'customFlags',
        presetSepParamsModes: 'seperateParameters',
        presetSepParamMemoryTemperature: 'temperature',
        presetSepParamMemoryTopK: 'studioPresetTopK',
        presetSepParamMemoryRepetitionPenalty: 'studioPresetRepetitionPenalty',
        presetSepParamMemoryMinP: 'studioPresetMinP',
        presetSepParamMemoryTopA: 'studioPresetTopA',
        presetSepParamMemoryTopP: 'studioPresetTopP',
        presetSepParamMemoryFrequencyPenalty: 'frequencyPenalty',
        presetSepParamMemoryPresencePenalty: 'presensePenalty',
        presetSepParamMemoryThinkingType: 'thinkingType',
        presetSepParamMemoryThinkingTokens: 'thinkingTokens',
        presetSepParamMemoryAdaptiveThinkingEffort: 'adaptiveThinkingEffort',
        presetSepParamMemoryDeepseekThinkingType: 'studioPresetDeepseekThinking',
        presetSepParamMemoryDeepseekReasoningEffort: 'studioPresetDeepseekEffort',
        presetSepParamMemoryReasoningEffort: 'studioPresetReasoningEffort',
        presetSepParamMemoryVerbosity: 'studioPresetVerbosity',
        presetSepParamEmotionTemperature: 'temperature',
        presetSepParamEmotionTopK: 'studioPresetTopK',
        presetSepParamEmotionRepetitionPenalty: 'studioPresetRepetitionPenalty',
        presetSepParamEmotionMinP: 'studioPresetMinP',
        presetSepParamEmotionTopA: 'studioPresetTopA',
        presetSepParamEmotionTopP: 'studioPresetTopP',
        presetSepParamEmotionFrequencyPenalty: 'frequencyPenalty',
        presetSepParamEmotionPresencePenalty: 'presensePenalty',
        presetSepParamEmotionThinkingType: 'thinkingType',
        presetSepParamEmotionThinkingTokens: 'thinkingTokens',
        presetSepParamEmotionAdaptiveThinkingEffort: 'adaptiveThinkingEffort',
        presetSepParamEmotionDeepseekThinkingType: 'studioPresetDeepseekThinking',
        presetSepParamEmotionDeepseekReasoningEffort: 'studioPresetDeepseekEffort',
        presetSepParamEmotionReasoningEffort: 'studioPresetReasoningEffort',
        presetSepParamEmotionVerbosity: 'studioPresetVerbosity',
        presetSepParamTranslateTemperature: 'temperature',
        presetSepParamTranslateTopK: 'studioPresetTopK',
        presetSepParamTranslateRepetitionPenalty: 'studioPresetRepetitionPenalty',
        presetSepParamTranslateMinP: 'studioPresetMinP',
        presetSepParamTranslateTopA: 'studioPresetTopA',
        presetSepParamTranslateTopP: 'studioPresetTopP',
        presetSepParamTranslateFrequencyPenalty: 'frequencyPenalty',
        presetSepParamTranslatePresencePenalty: 'presensePenalty',
        presetSepParamTranslateThinkingType: 'thinkingType',
        presetSepParamTranslateThinkingTokens: 'thinkingTokens',
        presetSepParamTranslateAdaptiveThinkingEffort: 'adaptiveThinkingEffort',
        presetSepParamTranslateDeepseekThinkingType: 'studioPresetDeepseekThinking',
        presetSepParamTranslateDeepseekReasoningEffort: 'studioPresetDeepseekEffort',
        presetSepParamTranslateReasoningEffort: 'studioPresetReasoningEffort',
        presetSepParamTranslateVerbosity: 'studioPresetVerbosity',
        presetSepParamOtherAxTemperature: 'temperature',
        presetSepParamOtherAxTopK: 'studioPresetTopK',
        presetSepParamOtherAxRepetitionPenalty: 'studioPresetRepetitionPenalty',
        presetSepParamOtherAxMinP: 'studioPresetMinP',
        presetSepParamOtherAxTopA: 'studioPresetTopA',
        presetSepParamOtherAxTopP: 'studioPresetTopP',
        presetSepParamOtherAxFrequencyPenalty: 'frequencyPenalty',
        presetSepParamOtherAxPresencePenalty: 'presensePenalty',
        presetSepParamOtherAxThinkingType: 'thinkingType',
        presetSepParamOtherAxThinkingTokens: 'thinkingTokens',
        presetSepParamOtherAxAdaptiveThinkingEffort: 'adaptiveThinkingEffort',
        presetSepParamOtherAxDeepseekThinkingType: 'studioPresetDeepseekThinking',
        presetSepParamOtherAxDeepseekReasoningEffort: 'studioPresetDeepseekEffort',
        presetSepParamOtherAxReasoningEffort: 'studioPresetReasoningEffort',
        presetSepParamOtherAxVerbosity: 'studioPresetVerbosity',
        presetSepParamOverridesTemperature: 'temperature',
        presetSepParamOverridesTopK: 'studioPresetTopK',
        presetSepParamOverridesRepetitionPenalty: 'studioPresetRepetitionPenalty',
        presetSepParamOverridesMinP: 'studioPresetMinP',
        presetSepParamOverridesTopA: 'studioPresetTopA',
        presetSepParamOverridesTopP: 'studioPresetTopP',
        presetSepParamOverridesFrequencyPenalty: 'frequencyPenalty',
        presetSepParamOverridesPresencePenalty: 'presensePenalty',
        presetSepParamOverridesThinkingType: 'thinkingType',
        presetSepParamOverridesThinkingTokens: 'thinkingTokens',
        presetSepParamOverridesAdaptiveThinkingEffort: 'adaptiveThinkingEffort',
        presetSepParamOverridesDeepseekThinkingType: 'studioPresetDeepseekThinking',
        presetSepParamOverridesDeepseekReasoningEffort: 'studioPresetDeepseekEffort',
        presetSepParamOverridesReasoningEffort: 'studioPresetReasoningEffort',
        presetSepParamOverridesVerbosity: 'studioPresetVerbosity',
        presetPromptTemplate: 'promptTemplate',
        loreMaxPicks: 'lorePlusMaxPicks',
        presetOpenrouterRequestModelName: 'studioPresetOpenrouterModel',
    }

    test.each(Object.entries(EXPECTED))('%s', (path, key) => {
        expect(fieldLabelKey(path as SetPath)).toBe(key)
        expect(typeof (languageEnglish as Record<string, unknown>)[key]).toBe('string')
    })
})

describe('separate-parameter labels (MC-6011): a row repeated per block names its block', () => {
    const pascal = (key: string): string => key.split('_').map((part) => part.charAt(0).toUpperCase() + part.slice(1)).join('')
    const separatePaths = SEP_PURPOSES.flatMap((purpose) => SEP_PARAM_ROWS.map((row) => ({ purpose, row, path: `presetSepParam${purpose.pathName}${pascal(row.key)}` as SetPath })))

    test('L-3 (compatibility guard, passes before and after): a path outside stage f reads exactly language[labelKey], with no qualifier', () => {
        const stageF: readonly string[] = PRESET_706F_PATHS
        const older = (Object.keys(FIELD_SPECS) as SetPath[]).filter((path) => !stageF.includes(path))
        expect(older.length).toBeGreaterThan(200)
        for (const path of older) {
            expect(FIELD_PRESENTATION[path].qualifier, path).toBeUndefined()
            expect(fieldLabelText(path, languageEnglish), path).toBe(languageEnglish[fieldLabelKey(path)])
        }
    })

    test('L-4: the 75 value rows are the module blocks times keys, in order, each qualified by its own block', () => {
        expect(separatePaths.map((each) => each.path)).toEqual(PRESET_706F_PATHS.slice(1))
        expect(PRESET_706F_PATHS[0]).toBe('presetSepParamsModes')
        for (const { purpose, path } of separatePaths) {
            const expected = 'key' in purpose.label ? purpose.label.key : { literal: purpose.label.literal }
            expect(FIELD_PRESENTATION[path].qualifier, path).toEqual(expected)
        }
    })

    test('the composed text is the label, then the block in parentheses; the pair and a block literal read as registered', () => {
        expect(fieldLabelText('presetSepParamMemoryTemperature', languageEnglish)).toBe('Temperature (Long Term Memory)')
        expect(fieldLabelText('presetSepParamEmotionTopK', languageEnglish)).toBe(`${languageEnglish.studioPresetTopK} (${languageEnglish.emotionImage})`)
        expect(fieldLabelText('presetSepParamTranslateVerbosity', languageEnglish)).toBe(`${languageEnglish.studioPresetVerbosity} (Translator)`)
        expect(fieldLabelText('presetSepParamOtherAxDeepseekThinkingType', languageEnglish)).toBe('Thinking mode (DeepSeek) (Others)')
        expect(fieldLabelText('presetSepParamOverridesTemperature', languageEnglish)).toBe('Temperature (overrides)')
        expect(fieldLabelText('presetSepParamsModes', languageEnglish)).toBe('Separate Parameters')
        expect(FIELD_PRESENTATION.presetSepParamsModes.qualifier).toBeUndefined()
    })

    test('the label text is read from the table it is given, so a replaced language changes it', () => {
        const table = { ...languageEnglish, temperature: 'T', longTermMemory: 'M' }
        expect(fieldLabelText('presetSepParamMemoryTemperature', table)).toBe('T (M)')
    })

    test('the kinds: the pair is a nominal textList, 55 number rows and 20 text rows, all session-only and foreign-keeping', () => {
        expect(FIELD_SPECS.presetSepParamsModes.value).toBe('textList')
        expect(PRESET_706F_NUMBER_PATHS).toHaveLength(55)
        expect(PRESET_706F_TEXT_PATHS).toHaveLength(20)
        for (const { row, path } of separatePaths) {
            expect(FIELD_SPECS[path].value, path).toBe(row.kind === 'select' ? 'text' : 'number')
        }
        const numbers: readonly string[] = PRESET_706F_NUMBER_PATHS
        const texts: readonly string[] = PRESET_706F_TEXT_PATHS
        for (const path of PRESET_706F_PATHS) {
            const facts: { value: string; holders: readonly string[]; absent: string; editWhenAbsent: boolean; keepForeign?: boolean } = FIELD_SPECS[path]
            expect(facts.holders, path).toEqual([])
            expect(facts.keepForeign, path).toBe(true)
            expect(facts.absent, path).toBe('keep')
            expect(facts.editWhenAbsent, path).toBe(true)
            expect(numbers.includes(path) ? 'number' : texts.includes(path) ? 'text' : 'textList', path).toBe(facts.value)
        }
    })
})
