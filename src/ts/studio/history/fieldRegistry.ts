// The one registry of the Studio set paths: the persisted facts of each path (FIELD_SPECS) and its presentation
// (FIELD_PRESENTATION). Every per-kind table, parser row, restore row, reader, writer, label and focus target derives
// from these two tables, so a new builtin-host field is one entry in each (plus its frozen row in the frozen-facts
// test). The module is pure: type-only imports, no behaviour. The functions that read the tables live in
// fieldAccess.ts.
//
// Rules for every later change (persisted facts):
// - A path is a stable history identity string. It is recorded in set ops, step labels and restore keys, and it is
//   never derived from the holder property and never required to equal it. Holder access goes only through
//   `propertyOf(path)`, which is `property` when given and the path otherwise. To move a field to another holder
//   property, set `property`; never rename the path.
// - A dot in a path or in a `property` is reserved for nested holder properties: a dotted path names container `a`,
//   key `b` (for example `depth_prompt.prompt`), is held by `character` only and gives no `property`. Its container
//   is one of CONTAINER_SEEDS, whose seeds are persisted facts (an undo replays a seed reading). An absent or null
//   container reads as its seed, so a restore point captures `''` for every container path of an absent
//   container. A `had: true` write creates the container from a fresh copy of the seed, and a container is never
//   deleted. A restore onto an existing container writes into it, and a restore whose live reading already equals
//   `before` writes nothing, so it creates no container. A session owner kind that lists a dotted path owns the seed
//   and container rule in its own adapter. The generic reader and writer support text, boolean
//   and bias-list values; a number path (session-only except `loreMaxPicks`) reads and records a finite number, nothing else, and a
//   `textList` path (session-only) reads and records an array of strings, nothing else; a `numberList` path
//   (session-only) reads and records an array of finite numbers, nothing else; a `promptItemList` path (session-only)
//   reads and records an array the codec can copy as plain JSON, every entry as plain JSON, and compares two object
//   entries key by key. `editWhenAbsent: false` on a session path means only a `sessionEdit` creates the value. On a `keepForeign` row a present value of
//   another kind is read and recorded as a foreign reading instead. A session path whose adapter reading is composed from
//   several stored keys (`presetSepParamsModes`) reads only foreign readings, and its registered value kind is nominal.
// - Never rename or remove a path, and never change an existing path's `value`, `absent`, `editWhenAbsent`,
//   `holders` or `property`: older builds refuse a record whole on a path they do not know, and the frozen-facts test
//   (append-only) pins every existing row. A path new to older builds is a widening they refuse whole.
// - `absent` is applied by the builtin-holder writers only. `editWhenAbsent` is enforced by the kind-independent edit
//   builder for every kind.
// - Adding an existing path to another builtin kind's row is a widening for older builds too.
// - `keepForeign` is set on new rows only, requires `editWhenAbsent: true`, and is never changed on an existing row: a
//   present value that does not match the path's registered kind is then recorded as a foreign reading and an undo
//   writes it back, instead of the value reading as absent. The frozen-facts test pins it with the other facts.
// - Two paths on one holder property are aliases sharing one restore slot, the later row (`restoreSlotOf`). A later alias
//   has the same `holders` and `value` and accepts every reading of the earlier rows: `keepForeign` and
//   `editWhenAbsent: true` whenever an earlier alias has them, and every alias with `editWhenAbsent: true` has the later
//   row's `absent`. A session kind listing an alias lists the later row. The alias guard test pins this.
// - A flat alias row may give a registered dotted path as its `property` (`depthPromptFix` over `depth_prompt.prompt`).
//   It then reads, writes, seeds and folds exactly as that dotted path and is that path's restore slot; the frozen-facts
//   test pins the exact list of such rows. A non-object container still reads as absent before any foreign
//   classification, so a replaced damaged container is not restorable: its undo writes the absent reading through the
//   slot's `absent: 'delete'` into the fresh container and leaves `prompt` out. A record written before the slot existed
//   holds the base path as its restore key; that key folds onto the slot.
//   Once this build writes the record again it names the slot, and an older build then refuses the whole record and keeps
//   its bytes.

import type { languageEnglish } from '../../../lang/en'
import type { Chat, character } from '../../storage/database.svelte'
import type { RisuModule } from '../../process/modules'

export type StringKeyOf<T> = { [K in keyof T]: T[K] extends string ? K : never }[keyof T] & string

export type Holder = 'character' | 'chat' | 'module'

// One token bias row: the token text and its bias value.
export type BiasRow = [string, number]

// The persisted facts of a path: frozen by the append-only guard.
export interface FieldFacts {
    value: 'text' | 'bool' | 'number' | 'textList' | 'biasList' | 'numberList' | 'promptItemList'
    // The builtin owner kinds whose set row and restore row hold the path, and whose writers write it.
    holders: readonly Holder[]
    // What a builtin-holder writer does with `{ had: false }`: leave the key or delete it.
    absent: 'keep' | 'delete'
    // False: an edit whose live value is absent is refused `precondition` (an undo could not put the key back).
    editWhenAbsent: boolean
    // The holder property; absent means the path itself.
    property?: string
    // True: a present value of another type than `value` is read as a foreign value (kept as plain JSON) instead of as
    // absent. Absent means false.
    keepForeign?: boolean
}

export interface FieldPresentation {
    labelKey: StringKeyOf<typeof languageEnglish>
    // A row repeated per owner sub-block names that sub-block: a language key or a literal that is never translated. The
    // label text is `labelKey` followed by the qualifier in parentheses (`fieldLabelText`).
    qualifier?: StringKeyOf<typeof languageEnglish> | { literal: string }
    // Where focus goes after a history action changed the path: the two special first message and example list
    // targets, an element named by its form and part, or nothing.
    // `byPath` narrows the element by its `data-path` attribute (the path itself), for parts that repeat per path.
    focus: 'firstMessage' | 'example' | { form: string; part: string; byPath?: true } | null
}

export const FIELD_SPECS = {
    desc: { value: 'text', holders: ['character'], absent: 'keep', editWhenAbsent: true },
    firstMessage: { value: 'text', holders: ['character'], absent: 'keep', editWhenAbsent: false },
    exampleMessage: { value: 'text', holders: ['character'], absent: 'keep', editWhenAbsent: false },
    customModuleToggle: { value: 'text', holders: ['character', 'module'], absent: 'delete', editWhenAbsent: true },
    hideChatIcon: { value: 'bool', holders: ['character'], absent: 'delete', editWhenAbsent: true },
    risutanium_render_when_complete: { value: 'bool', holders: ['character'], absent: 'delete', editWhenAbsent: true },
    note: { value: 'text', holders: ['chat'], absent: 'keep', editWhenAbsent: true },
    systemPrompt: { value: 'text', holders: ['character'], absent: 'keep', editWhenAbsent: false },
    replaceGlobalNote: { value: 'text', holders: ['character'], absent: 'keep', editWhenAbsent: false },
    additionalText: { value: 'text', holders: ['character'], absent: 'keep', editWhenAbsent: false },
    personality: { value: 'text', holders: ['character'], absent: 'keep', editWhenAbsent: false },
    scenario: { value: 'text', holders: ['character'], absent: 'keep', editWhenAbsent: false },
    'depth_prompt.prompt': { value: 'text', holders: ['character'], absent: 'keep', editWhenAbsent: false },
    'additionalData.creator': { value: 'text', holders: ['character'], absent: 'delete', editWhenAbsent: true },
    'additionalData.character_version': { value: 'text', holders: ['character'], absent: 'delete', editWhenAbsent: true },
    nickname: { value: 'text', holders: ['character'], absent: 'delete', editWhenAbsent: true },
    defaultVariables: { value: 'text', holders: ['character'], absent: 'delete', editWhenAbsent: true },
    translatorNote: { value: 'text', holders: ['character'], absent: 'delete', editWhenAbsent: true },
    moduleName: { value: 'text', holders: ['module'], absent: 'delete', editWhenAbsent: true, property: 'name', keepForeign: true },
    moduleDescription: { value: 'text', holders: ['module'], absent: 'delete', editWhenAbsent: true, property: 'description', keepForeign: true },
    moduleNamespace: { value: 'text', holders: ['module'], absent: 'delete', editWhenAbsent: true, property: 'namespace', keepForeign: true },
    moduleHideIcon: { value: 'bool', holders: ['module'], absent: 'delete', editWhenAbsent: true, property: 'hideIcon', keepForeign: true },
    moduleLowLevelAccess: { value: 'bool', holders: ['module'], absent: 'delete', editWhenAbsent: true, property: 'lowLevelAccess', keepForeign: true },
    backgroundEmbedding: { value: 'text', holders: ['module'], absent: 'delete', editWhenAbsent: true, keepForeign: true },
    // The preset advanced form's paths. `holders: []` makes each one session-only: no builtin kind's rows, readers or
    // writers include it, and only the preset session kind (sessionKinds.ts) lists it. Its `absent` is unused (that is
    // applied by builtin-holder writers only); the preset adapter owns the routing and the absent rules.
    presetName: { value: 'text', holders: [], absent: 'keep', editWhenAbsent: true },
    presetMainPrompt: { value: 'text', holders: [], absent: 'keep', editWhenAbsent: true },
    presetJailbreak: { value: 'text', holders: [], absent: 'keep', editWhenAbsent: true },
    presetGlobalNote: { value: 'text', holders: [], absent: 'keep', editWhenAbsent: true },
    presetPromptPreprocess: { value: 'bool', holders: [], absent: 'keep', editWhenAbsent: true },
    presetPostEndInnerFormat: { value: 'text', holders: [], absent: 'keep', editWhenAbsent: true },
    presetSendChatAsSystem: { value: 'bool', holders: [], absent: 'keep', editWhenAbsent: true },
    presetSendName: { value: 'bool', holders: [], absent: 'keep', editWhenAbsent: true },
    presetTrimStartNewChat: { value: 'bool', holders: [], absent: 'keep', editWhenAbsent: true },
    presetUtilOverride: { value: 'bool', holders: [], absent: 'keep', editWhenAbsent: true },
    presetCustomChainOfThought: { value: 'bool', holders: [], absent: 'keep', editWhenAbsent: true },
    presetJsonSchemaEnabled: { value: 'bool', holders: [], absent: 'keep', editWhenAbsent: true },
    presetOutputImageModal: { value: 'bool', holders: [], absent: 'keep', editWhenAbsent: true },
    presetStrictJsonSchema: { value: 'bool', holders: [], absent: 'keep', editWhenAbsent: true },
    presetJsonSchema: { value: 'text', holders: [], absent: 'keep', editWhenAbsent: true },
    presetExtractJson: { value: 'text', holders: [], absent: 'keep', editWhenAbsent: true },
    presetGroupOtherBotRole: { value: 'text', holders: [], absent: 'keep', editWhenAbsent: true },
    presetTemplateDefaultVariables: { value: 'text', holders: [], absent: 'keep', editWhenAbsent: true },
    presetAutoSuggestPrompt: { value: 'text', holders: [], absent: 'keep', editWhenAbsent: true },
    presetGroupTemplate: { value: 'text', holders: [], absent: 'keep', editWhenAbsent: true },
    presetSystemContentReplacement: { value: 'text', holders: [], absent: 'keep', editWhenAbsent: true },
    presetSystemRoleReplacement: { value: 'text', holders: [], absent: 'keep', editWhenAbsent: true },
    presetFallbackWhenBlank: { value: 'bool', holders: [], absent: 'keep', editWhenAbsent: true },
    presetModuleIntegration: { value: 'text', holders: [], absent: 'keep', editWhenAbsent: true },
    presetUseInstructPrompt: { value: 'bool', holders: [], absent: 'keep', editWhenAbsent: true },
    presetAutoSuggestPrefix: { value: 'text', holders: [], absent: 'keep', editWhenAbsent: true },
    presetAutoSuggestClean: { value: 'bool', holders: [], absent: 'keep', editWhenAbsent: true },
    presetDynamicAutoAdjustSchema: { value: 'bool', holders: [], absent: 'keep', editWhenAbsent: true },
    presetDynamicMessages: { value: 'bool', holders: [], absent: 'keep', editWhenAbsent: true },
    presetDynamicMemory: { value: 'bool', holders: [], absent: 'keep', editWhenAbsent: true },
    presetDynamicResponseTiming: { value: 'bool', holders: [], absent: 'keep', editWhenAbsent: true },
    presetDynamicOutputPrompt: { value: 'bool', holders: [], absent: 'keep', editWhenAbsent: true },
    presetDynamicShowTypingEffect: { value: 'bool', holders: [], absent: 'keep', editWhenAbsent: true },
    presetDynamicRequest: { value: 'bool', holders: [], absent: 'keep', editWhenAbsent: true },
    creatorNotes: { value: 'text', holders: ['character'], absent: 'keep', editWhenAbsent: false },
    removedQuotes: { value: 'bool', holders: ['character'], absent: 'delete', editWhenAbsent: true },
    lowLevelAccess: { value: 'bool', holders: ['character'], absent: 'delete', editWhenAbsent: true },
    utilityBot: { value: 'bool', holders: ['character'], absent: 'keep', editWhenAbsent: false },
    escapeOutput: { value: 'bool', holders: ['character'], absent: 'delete', editWhenAbsent: true },
    bias: { value: 'biasList', holders: ['character'], absent: 'keep', editWhenAbsent: false },
    // The preset advanced form's model and parameter paths (S4b): session-only like the rows above. The `number` rows are
    // the first number kind; none of these rows has a builtin holder, so they never write a stored character, chat or
    // module record (`loreMaxPicks` is the one number path a stored character holds).
    presetAiModel: { value: 'text', holders: [], absent: 'keep', editWhenAbsent: true },
    presetSubModel: { value: 'text', holders: [], absent: 'keep', editWhenAbsent: true },
    presetAuxMemory: { value: 'text', holders: [], absent: 'keep', editWhenAbsent: true },
    presetAuxTranslate: { value: 'text', holders: [], absent: 'keep', editWhenAbsent: true },
    presetAuxEmotion: { value: 'text', holders: [], absent: 'keep', editWhenAbsent: true },
    presetAuxOtherAx: { value: 'text', holders: [], absent: 'keep', editWhenAbsent: true },
    presetMaxContext: { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true },
    presetMaxResponse: { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true },
    presetThinkingType: { value: 'text', holders: [], absent: 'keep', editWhenAbsent: true },
    presetDeepseekThinkingType: { value: 'text', holders: [], absent: 'keep', editWhenAbsent: true },
    presetThinkingTokens: { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true },
    presetAdaptiveThinkingEffort: { value: 'text', holders: [], absent: 'keep', editWhenAbsent: true },
    presetDeepseekReasoningEffort: { value: 'text', holders: [], absent: 'keep', editWhenAbsent: true },
    presetTemperature: { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true },
    presetTopK: { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true },
    presetMinP: { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true },
    presetTopA: { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true },
    presetRepetitionPenalty: { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true },
    presetReasonEffort: { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true },
    presetVerbosity: { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true },
    presetTopP: { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true },
    presetFrequencyPenalty: { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true },
    presetPresencePenalty: { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true },
    presetMaxThoughtTagDepth: { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true },
    // The preset advanced form's list paths (S4c): session-only like the rows above. A list is one whole value; the
    // list kinds are carried by session-only paths (and the character bias list) alone.
    presetModelTools: { value: 'textList', holders: [], absent: 'keep', editWhenAbsent: true },
    presetLocalStopStrings: { value: 'textList', holders: [], absent: 'keep', editWhenAbsent: true },
    presetBias: { value: 'biasList', holders: [], absent: 'keep', editWhenAbsent: true },
    presetFormatingOrder: { value: 'textList', holders: [], absent: 'keep', editWhenAbsent: true },
    presetFallbackModel: { value: 'textList', holders: [], absent: 'keep', editWhenAbsent: true },
    presetFallbackMemory: { value: 'textList', holders: [], absent: 'keep', editWhenAbsent: true },
    presetFallbackTranslate: { value: 'textList', holders: [], absent: 'keep', editWhenAbsent: true },
    presetFallbackEmotion: { value: 'textList', holders: [], absent: 'keep', editWhenAbsent: true },
    presetFallbackOtherAx: { value: 'textList', holders: [], absent: 'keep', editWhenAbsent: true },
    // The preset icon (S4d): a data URL text on the slot only, session-only like the rows above.
    presetImage: { value: 'text', holders: [], absent: 'keep', editWhenAbsent: true },
    // The lore plus setting (S7): a registry boolean on the character.
    lorePlus: { value: 'bool', holders: ['character'], absent: 'delete', editWhenAbsent: true },
    // Studio S3a: the name and the Display form's paths. Append-only: a later row goes after these.
    name: { value: 'text', holders: ['character'], absent: 'keep', editWhenAbsent: false },
    viewScreen: { value: 'text', holders: ['character'], absent: 'keep', editWhenAbsent: false },
    largePortrait: { value: 'bool', holders: ['character'], absent: 'delete', editWhenAbsent: true },
    inlayViewScreen: { value: 'bool', holders: ['character'], absent: 'delete', editWhenAbsent: true },
    prebuiltAssetCommand: { value: 'bool', holders: ['character'], absent: 'delete', editWhenAbsent: true, keepForeign: true },
    prebuiltAssetStyle: { value: 'text', holders: ['character'], absent: 'delete', editWhenAbsent: true },
    'newGenData.prompt': { value: 'text', holders: ['character'], absent: 'delete', editWhenAbsent: true },
    'newGenData.negative': { value: 'text', holders: ['character'], absent: 'delete', editWhenAbsent: true },
    'newGenData.instructions': { value: 'text', holders: ['character'], absent: 'delete', editWhenAbsent: true },
    'newGenData.emotionInstructions': { value: 'text', holders: ['character'], absent: 'delete', editWhenAbsent: true },
    // Studio SC-1: the character's background HTML and CharacterJS. A stored non-string is kept and put back by undo.
    backgroundHTML: { value: 'text', holders: ['character'], absent: 'delete', editWhenAbsent: true, keepForeign: true },
    virtualscript: { value: 'text', holders: ['character'], absent: 'delete', editWhenAbsent: true, keepForeign: true },
    // Studio risky flags stored as a non-boolean: the same holder property as the flag's own row, but a stored value of
    // another type is kept as a foreign reading, so an edit to a real boolean undoes back to it byte-for-byte. The
    // original rows stay as they are (they read such a value as absent). `utilityBotFix` is editable when absent and
    // deletes on undo, unlike `utilityBot` (keep, not editable when absent). A base-path restore point step can still
    // record an absent reading for a stored non-boolean (the base reader reads it as absent), and a restore key that
    // folds onto the slot writes that absent reading through the slot, which deletes the key; the slot accepts every
    // reading of the base row.
    lowLevelAccessFix: { value: 'bool', holders: ['character'], absent: 'delete', editWhenAbsent: true, property: 'lowLevelAccess', keepForeign: true },
    utilityBotFix: { value: 'bool', holders: ['character'], absent: 'delete', editWhenAbsent: true, property: 'utilityBot', keepForeign: true },
    escapeOutputFix: { value: 'bool', holders: ['character'], absent: 'delete', editWhenAbsent: true, property: 'escapeOutput', keepForeign: true },
    // #729: character token bias list stored with malformed rows/value. A malformed value is kept as a foreign reading
    // so repairing it is one undoable history step; the original `bias` row stays untouched.
    biasFix: { value: 'biasList', holders: ['character'], absent: 'delete', editWhenAbsent: true, property: 'bias', keepForeign: true },
    // Studio S8: the group's order flag. Session-only like the preset rows: only the group session kind lists it, and the
    // group adapter deletes the key when an undo restores its absence.
    orderByOrder: { value: 'bool', holders: [], absent: 'delete', editWhenAbsent: true },
    // #733: the five prompt texts stored absent or as a non-string. Each row is the slot of its base row over the same holder
    // property: an absent key is edited in place and deleted again by undo, and a stored non-string is kept as a foreign
    // reading that undo puts back. The base rows stay frozen. A base-path restore key of an older record folds onto the
    // slot, and a base-path restore key whose `before` is an absent reading restores through the slot as a deletion.
    systemPromptFix: { value: 'text', holders: ['character'], absent: 'delete', editWhenAbsent: true, property: 'systemPrompt', keepForeign: true },
    replaceGlobalNoteFix: { value: 'text', holders: ['character'], absent: 'delete', editWhenAbsent: true, property: 'replaceGlobalNote', keepForeign: true },
    additionalTextFix: { value: 'text', holders: ['character'], absent: 'delete', editWhenAbsent: true, property: 'additionalText', keepForeign: true },
    personalityFix: { value: 'text', holders: ['character'], absent: 'delete', editWhenAbsent: true, property: 'personality', keepForeign: true },
    scenarioFix: { value: 'text', holders: ['character'], absent: 'delete', editWhenAbsent: true, property: 'scenario', keepForeign: true },
    // Studio #706 stage a: the provider rows of the preset form. Session-only like the preset rows above; the API
    // format is the one number among them.
    presetInstructChatTemplate: { value: 'text', holders: [], absent: 'keep', editWhenAbsent: true },
    presetJinjaTemplate: { value: 'text', holders: [], absent: 'keep', editWhenAbsent: true },
    presetCustomProxyRequestModel: { value: 'text', holders: [], absent: 'keep', editWhenAbsent: true },
    presetCustomApiFormat: { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true },
    presetApiType: { value: 'text', holders: [], absent: 'keep', editWhenAbsent: true },
    // Studio #706 stage b: the OpenRouter rows of the preset form. The three lists live in the `openrouterProvider`
    // container of the slot or the working settings; an absent container reads as empty lists.
    presetOpenrouterRequestModel: { value: 'text', holders: [], absent: 'keep', editWhenAbsent: true },
    presetOpenrouterOrder: { value: 'textList', holders: [], absent: 'keep', editWhenAbsent: true },
    presetOpenrouterOnly: { value: 'textList', holders: [], absent: 'keep', editWhenAbsent: true },
    presetOpenrouterIgnore: { value: 'textList', holders: [], absent: 'keep', editWhenAbsent: true },
    // Studio #706 stage c: the Ooba parameter rows (leaves of `ooba`, one nested in `ooba.formating`), the Ooba argument mode
    // and the optional Ooba argument rows (leaves of `reverseProxyOobaArgs`). Session-only like the rows above. A stored value
    // of another type (a classic-written `null` for an off argument) is kept as a foreign reading and an undo puts it back.
    presetOobaRepetitionPenalty: { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true },
    presetOobaLengthPenalty: { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true },
    presetOobaTopK: { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true },
    presetOobaTopP: { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true },
    presetOobaTypicalP: { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true },
    presetOobaTopA: { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true },
    presetOobaNoRepeatNgramSize: { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true },
    presetOobaDoSample: { value: 'bool', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true },
    presetOobaAddBosToken: { value: 'bool', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true },
    presetOobaBanEosToken: { value: 'bool', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true },
    presetOobaSkipSpecialTokens: { value: 'bool', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true },
    presetOobaUseName: { value: 'bool', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true },
    presetOobaArgsMode: { value: 'text', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true },
    presetOobaArgName1Instruct: { value: 'text', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true },
    presetOobaArgName2Instruct: { value: 'text', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true },
    presetOobaArgContextInstruct: { value: 'text', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true },
    presetOobaArgSystemMessage: { value: 'text', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true },
    presetOobaArgName1: { value: 'text', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true },
    presetOobaArgName2: { value: 'text', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true },
    presetOobaArgContext: { value: 'text', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true },
    presetOobaArgGreeting: { value: 'text', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true },
    presetOobaArgChatInstructCommand: { value: 'text', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true },
    presetOobaArgTokenizer: { value: 'text', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true },
    presetOobaArgMinP: { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true },
    presetOobaArgTopK: { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true },
    presetOobaArgRepetitionPenalty: { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true },
    presetOobaArgRepetitionPenaltyRange: { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true },
    presetOobaArgTypicalP: { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true },
    presetOobaArgTfs: { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true },
    presetOobaArgTopA: { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true },
    presetOobaArgEpsilonCutoff: { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true },
    presetOobaArgEtaCutoff: { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true },
    presetOobaArgGuidanceScale: { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true },
    presetOobaArgPenaltyAlpha: { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true },
    presetOobaArgMirostatMode: { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true },
    presetOobaArgMirostatTau: { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true },
    presetOobaArgMirostatEta: { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true },
    presetOobaArgEncoderRepetitionPenalty: { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true },
    presetOobaArgNoRepeatNgramSize: { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true },
    presetOobaArgMinLength: { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true },
    presetOobaArgNumBeams: { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true },
    presetOobaArgLengthPenalty: { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true },
    presetOobaArgTruncationLength: { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true },
    presetOobaArgMaxTokensSecond: { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true },
    presetOobaArgNegativePrompt: { value: 'text', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true },
    presetOobaArgCustomTokenBans: { value: 'text', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true },
    presetOobaArgGrammarString: { value: 'text', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true },
    presetOobaArgTemperatureLast: { value: 'bool', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true },
    presetOobaArgDoSample: { value: 'bool', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true },
    presetOobaArgEarlyStopping: { value: 'bool', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true },
    presetOobaArgAutoMaxNewTokens: { value: 'bool', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true },
    presetOobaArgBanEosToken: { value: 'bool', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true },
    presetOobaArgAddBosToken: { value: 'bool', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true },
    presetOobaArgSkipSpecialTokens: { value: 'bool', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true },
    // Studio #706 stage d: the NovelAI parameter rows (leaves of `NAISettings`), the NovelList rows (leaves of `ainconfig`)
    // and the two NovelAI flags. Session-only like the rows above; a stored value of another type is kept as a foreign
    // reading and an undo puts it back.
    presetNaiStarter: { value: 'text', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true },
    presetNaiSeperator: { value: 'text', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true },
    presetNaiTopP: { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true },
    presetNaiTopK: { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true },
    presetNaiTopA: { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true },
    presetNaiTailFreeSampling: { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true },
    presetNaiTypicalP: { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true },
    presetNaiRepetitionPenalty: { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true },
    presetNaiRepetitionPenaltyRange: { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true },
    presetNaiRepetitionPenaltySlope: { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true },
    presetNaiFrequencyPenalty: { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true },
    presetNaiPresencePenalty: { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true },
    presetNaiMirostatLr: { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true },
    presetNaiMirostatTau: { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true },
    presetNaiCfgScale: { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true },
    presetAinTopP: { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true },
    presetAinRepPen: { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true },
    presetAinRepPenRange: { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true },
    presetAinRepPenSlope: { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true },
    presetAinTopK: { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true },
    presetAinTopA: { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true },
    presetAinTypicalP: { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true },
    presetNaiAdventure: { value: 'bool', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true },
    presetNaiAppendName: { value: 'bool', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true },
    // Studio #706 stage e.
    presetEnableCustomFlags: { value: 'bool', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true },
    presetCustomFlags: { value: 'numberList', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true },
    // Studio #706 stage f: the separate-parameter mode pair (nominal kind: its adapter reading is composed from two stored
    // keys and is only ever a foreign reading) and the value rows of the five blocks, a block key per path.
    presetSepParamsModes: { value: 'textList', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true },
    presetSepParamMemoryTemperature: { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true },
    presetSepParamMemoryTopK: { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true },
    presetSepParamMemoryRepetitionPenalty: { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true },
    presetSepParamMemoryMinP: { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true },
    presetSepParamMemoryTopA: { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true },
    presetSepParamMemoryTopP: { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true },
    presetSepParamMemoryFrequencyPenalty: { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true },
    presetSepParamMemoryPresencePenalty: { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true },
    presetSepParamMemoryThinkingType: { value: 'text', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true },
    presetSepParamMemoryThinkingTokens: { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true },
    presetSepParamMemoryAdaptiveThinkingEffort: { value: 'text', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true },
    presetSepParamMemoryDeepseekThinkingType: { value: 'text', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true },
    presetSepParamMemoryDeepseekReasoningEffort: { value: 'text', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true },
    presetSepParamMemoryReasoningEffort: { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true },
    presetSepParamMemoryVerbosity: { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true },
    presetSepParamEmotionTemperature: { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true },
    presetSepParamEmotionTopK: { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true },
    presetSepParamEmotionRepetitionPenalty: { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true },
    presetSepParamEmotionMinP: { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true },
    presetSepParamEmotionTopA: { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true },
    presetSepParamEmotionTopP: { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true },
    presetSepParamEmotionFrequencyPenalty: { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true },
    presetSepParamEmotionPresencePenalty: { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true },
    presetSepParamEmotionThinkingType: { value: 'text', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true },
    presetSepParamEmotionThinkingTokens: { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true },
    presetSepParamEmotionAdaptiveThinkingEffort: { value: 'text', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true },
    presetSepParamEmotionDeepseekThinkingType: { value: 'text', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true },
    presetSepParamEmotionDeepseekReasoningEffort: { value: 'text', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true },
    presetSepParamEmotionReasoningEffort: { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true },
    presetSepParamEmotionVerbosity: { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true },
    presetSepParamTranslateTemperature: { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true },
    presetSepParamTranslateTopK: { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true },
    presetSepParamTranslateRepetitionPenalty: { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true },
    presetSepParamTranslateMinP: { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true },
    presetSepParamTranslateTopA: { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true },
    presetSepParamTranslateTopP: { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true },
    presetSepParamTranslateFrequencyPenalty: { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true },
    presetSepParamTranslatePresencePenalty: { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true },
    presetSepParamTranslateThinkingType: { value: 'text', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true },
    presetSepParamTranslateThinkingTokens: { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true },
    presetSepParamTranslateAdaptiveThinkingEffort: { value: 'text', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true },
    presetSepParamTranslateDeepseekThinkingType: { value: 'text', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true },
    presetSepParamTranslateDeepseekReasoningEffort: { value: 'text', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true },
    presetSepParamTranslateReasoningEffort: { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true },
    presetSepParamTranslateVerbosity: { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true },
    presetSepParamOtherAxTemperature: { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true },
    presetSepParamOtherAxTopK: { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true },
    presetSepParamOtherAxRepetitionPenalty: { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true },
    presetSepParamOtherAxMinP: { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true },
    presetSepParamOtherAxTopA: { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true },
    presetSepParamOtherAxTopP: { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true },
    presetSepParamOtherAxFrequencyPenalty: { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true },
    presetSepParamOtherAxPresencePenalty: { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true },
    presetSepParamOtherAxThinkingType: { value: 'text', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true },
    presetSepParamOtherAxThinkingTokens: { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true },
    presetSepParamOtherAxAdaptiveThinkingEffort: { value: 'text', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true },
    presetSepParamOtherAxDeepseekThinkingType: { value: 'text', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true },
    presetSepParamOtherAxDeepseekReasoningEffort: { value: 'text', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true },
    presetSepParamOtherAxReasoningEffort: { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true },
    presetSepParamOtherAxVerbosity: { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true },
    presetSepParamOverridesTemperature: { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true },
    presetSepParamOverridesTopK: { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true },
    presetSepParamOverridesRepetitionPenalty: { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true },
    presetSepParamOverridesMinP: { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true },
    presetSepParamOverridesTopA: { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true },
    presetSepParamOverridesTopP: { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true },
    presetSepParamOverridesFrequencyPenalty: { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true },
    presetSepParamOverridesPresencePenalty: { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true },
    presetSepParamOverridesThinkingType: { value: 'text', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true },
    presetSepParamOverridesThinkingTokens: { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true },
    presetSepParamOverridesAdaptiveThinkingEffort: { value: 'text', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true },
    presetSepParamOverridesDeepseekThinkingType: { value: 'text', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true },
    presetSepParamOverridesDeepseekReasoningEffort: { value: 'text', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true },
    presetSepParamOverridesReasoningEffort: { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true },
    presetSepParamOverridesVerbosity: { value: 'number', holders: [], absent: 'keep', editWhenAbsent: true, keepForeign: true },
    // #979: the depth prompt stored with a missing or non-string `prompt`. The row is the slot of the base row
    // `depth_prompt.prompt` through that dotted path as its `property`: a missing key inside an object container is edited
    // in place and deleted again by undo, a stored non-string is kept as a foreign reading that undo puts back, an absent or
    // null container is seeded and a non-object container is replaced by a fresh one and not restored. The base row stays
    // frozen. A base-path restore key of an older record folds onto the slot, and one whose `before` is an absent reading
    // restores through the slot as a deletion of `prompt`. Older builds refuse a record naming this path whole.
    depthPromptFix: { value: 'text', holders: ['character'], absent: 'delete', editWhenAbsent: true, property: 'depth_prompt.prompt', keepForeign: true },
    // #980: the first message and the example message stored absent or as a non-string. Each row is the slot of its base row
    // (`firstMessage`, `exampleMessage`): a missing key is created by the first edit and deleted again by undo, a stored
    // non-string is kept as a foreign reading that undo puts back. The base rows stay frozen: swap and merge read them and
    // keep refusing an absent or foreign reading. Restore points and reverts name the slot, so an older build refuses such a
    // record whole; a base-path restore key of an older record folds onto the slot.
    firstMessageFix: { value: 'text', holders: ['character'], absent: 'delete', editWhenAbsent: true, property: 'firstMessage', keepForeign: true },
    exampleMessageFix: { value: 'text', holders: ['character'], absent: 'delete', editWhenAbsent: true, property: 'exampleMessage', keepForeign: true },
    // Studio #707: the prompt template list of a preset, one whole value (session-only like the preset rows). No
    // `keepForeign`: `null` is the normal no-template value. `editWhenAbsent: false` makes the edit builder refuse every
    // `editField` while the preset has no template; only the enabling switch, a `sessionEdit`, creates the list.
    presetPromptTemplate: { value: 'promptItemList', holders: [], absent: 'keep', editWhenAbsent: false },
    // Lore Plus S3: the entries a character or group recalls per message. The one number path a stored character holds;
    // typing coalesces through `editValue`, and an undo of a first edit deletes the key (absent reads as three).
    loreMaxPicks: { value: 'number', holders: ['character'], absent: 'delete', editWhenAbsent: true },
    // The display name of the OpenRouter model a preset's grid pick chose (session-only). It is written only together with
    // `presetOpenrouterRequestModel` in one pick step, and restore never writes it without the model.
    presetOpenrouterRequestModelName: { value: 'text', holders: [], absent: 'keep', editWhenAbsent: true },
} as const satisfies Record<string, FieldFacts>

// The containers a dotted path names, with the value an absent container reads as: the classic character select's own
// defaults. Frozen with the rows, because an undo replays a seed reading.
export const CONTAINER_SEEDS = {
    depth_prompt: { depth: 0, prompt: '' },
    additionalData: { tag: [], creator: '', character_version: '' },
    newGenData: { prompt: '', negative: '', instructions: '', emotionInstructions: '' },
} as const satisfies { [C in 'depth_prompt' | 'additionalData' | 'newGenData']: Required<NonNullable<character[C]>> }
export type ContainerName = keyof typeof CONTAINER_SEEDS

export type SetPath = keyof typeof FIELD_SPECS

export const FIELD_PRESENTATION: { readonly [P in SetPath]: FieldPresentation } = {
    desc: { labelKey: 'description', focus: { form: 'studio-character-form', part: 'studio-form-desc' } },
    firstMessage: { labelKey: 'firstMessage', focus: 'firstMessage' },
    exampleMessage: { labelKey: 'exampleMessage', focus: 'example' },
    customModuleToggle: { labelKey: 'customPromptTemplateToggle', focus: null },
    hideChatIcon: { labelKey: 'hideChatIcon', focus: { form: 'studio-display-form', part: 'studio-display-hide-icon' } },
    risutanium_render_when_complete: { labelKey: 'studioFormRenderWhenComplete', focus: { form: 'studio-character-form', part: 'studio-form-render-when-complete' } },
    note: { labelKey: 'note', focus: { form: 'studio-chat-note-form', part: 'studio-form-note' } },
    systemPrompt: { labelKey: 'systemPrompt', focus: { form: 'studio-advanced-form', part: 'studio-form-system-prompt' } },
    replaceGlobalNote: { labelKey: 'replaceGlobalNote', focus: { form: 'studio-advanced-form', part: 'studio-form-replace-global-note' } },
    additionalText: { labelKey: 'additionalText', focus: { form: 'studio-advanced-form', part: 'studio-form-additional-text' } },
    personality: { labelKey: 'personality', focus: { form: 'studio-advanced-form', part: 'studio-form-personality' } },
    scenario: { labelKey: 'scenario', focus: { form: 'studio-advanced-form', part: 'studio-form-scenario' } },
    'depth_prompt.prompt': { labelKey: 'depthPrompt', focus: { form: 'studio-advanced-form', part: 'studio-form-depth-prompt' } },
    'additionalData.creator': { labelKey: 'creator', focus: { form: 'studio-advanced-form', part: 'studio-form-creator' } },
    'additionalData.character_version': { labelKey: 'CharVersion', focus: { form: 'studio-advanced-form', part: 'studio-form-character-version' } },
    nickname: { labelKey: 'nickname', focus: { form: 'studio-advanced-form', part: 'studio-form-nickname' } },
    defaultVariables: { labelKey: 'defaultVariables', focus: { form: 'studio-advanced-form', part: 'studio-form-default-variables' } },
    translatorNote: { labelKey: 'translatorNote', focus: { form: 'studio-advanced-form', part: 'studio-form-translator-note' } },
    moduleName: { labelKey: 'name', focus: { form: 'studio-module-advanced-form', part: 'studio-module-name' } },
    moduleDescription: { labelKey: 'description', focus: { form: 'studio-module-advanced-form', part: 'studio-module-description' } },
    moduleNamespace: { labelKey: 'namespace', focus: { form: 'studio-module-advanced-form', part: 'studio-module-namespace' } },
    moduleHideIcon: { labelKey: 'hideChatIcon', focus: { form: 'studio-module-advanced-form', part: 'studio-module-hide-icon' } },
    moduleLowLevelAccess: { labelKey: 'lowLevelAccess', focus: { form: 'studio-module-advanced-form', part: 'studio-module-low-level' } },
    backgroundEmbedding: { labelKey: 'backgroundHTML', focus: { form: 'studio-module-html-form', part: 'studio-module-background' } },
    presetName: { labelKey: 'name', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetName' } },
    presetMainPrompt: { labelKey: 'mainPrompt', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetMainPrompt' } },
    presetJailbreak: { labelKey: 'jailbreakPrompt', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetJailbreak' } },
    presetGlobalNote: { labelKey: 'globalNote', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetGlobalNote' } },
    presetPromptPreprocess: { labelKey: 'promptPreprocess', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetPromptPreprocess' } },
    presetPostEndInnerFormat: { labelKey: 'postEndInnerFormat', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetPostEndInnerFormat' } },
    presetSendChatAsSystem: { labelKey: 'sendChatAsSystem', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetSendChatAsSystem' } },
    presetSendName: { labelKey: 'formatGroupInSingle', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetSendName' } },
    presetTrimStartNewChat: { labelKey: 'trimStartNewChat', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetTrimStartNewChat' } },
    presetUtilOverride: { labelKey: 'utilOverride', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetUtilOverride' } },
    presetCustomChainOfThought: { labelKey: 'customChainOfThought', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetCustomChainOfThought' } },
    presetJsonSchemaEnabled: { labelKey: 'enableJsonSchema', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetJsonSchemaEnabled' } },
    presetOutputImageModal: { labelKey: 'outputImageModal', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetOutputImageModal' } },
    presetStrictJsonSchema: { labelKey: 'strictJsonSchema', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetStrictJsonSchema' } },
    presetJsonSchema: { labelKey: 'jsonSchema', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetJsonSchema' } },
    presetExtractJson: { labelKey: 'extractJson', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetExtractJson' } },
    presetGroupOtherBotRole: { labelKey: 'groupOtherBotRole', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetGroupOtherBotRole' } },
    presetTemplateDefaultVariables: { labelKey: 'defaultVariables', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetTemplateDefaultVariables' } },
    presetAutoSuggestPrompt: { labelKey: 'autoSuggest', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetAutoSuggestPrompt' } },
    presetGroupTemplate: { labelKey: 'groupInnerFormat', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetGroupTemplate' } },
    presetSystemContentReplacement: { labelKey: 'systemContentReplacement', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetSystemContentReplacement' } },
    presetSystemRoleReplacement: { labelKey: 'systemRoleReplacement', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetSystemRoleReplacement' } },
    presetFallbackWhenBlank: { labelKey: 'fallbackWhenBlankResponse', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetFallbackWhenBlank' } },
    presetModuleIntegration: { labelKey: 'moduleIntergration', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetModuleIntegration' } },
    presetUseInstructPrompt: { labelKey: 'useInstructPrompt', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetUseInstructPrompt' } },
    presetAutoSuggestPrefix: { labelKey: 'studioPresetAutoSuggestPrefix', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetAutoSuggestPrefix' } },
    presetAutoSuggestClean: { labelKey: 'studioPresetAutoSuggestClean', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetAutoSuggestClean' } },
    presetDynamicAutoAdjustSchema: { labelKey: 'studioPresetDynamicAutoAdjustSchema', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetDynamicAutoAdjustSchema' } },
    presetDynamicMessages: { labelKey: 'studioPresetDynamicMessages', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetDynamicMessages' } },
    presetDynamicMemory: { labelKey: 'studioPresetDynamicMemory', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetDynamicMemory' } },
    presetDynamicResponseTiming: { labelKey: 'studioPresetDynamicResponseTiming', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetDynamicResponseTiming' } },
    presetDynamicOutputPrompt: { labelKey: 'studioPresetDynamicOutputPrompt', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetDynamicOutputPrompt' } },
    presetDynamicShowTypingEffect: { labelKey: 'studioPresetDynamicShowTypingEffect', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetDynamicShowTypingEffect' } },
    presetDynamicRequest: { labelKey: 'studioPresetDynamicRequest', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetDynamicRequest' } },
    creatorNotes: { labelKey: 'creatorNotes', focus: { form: 'studio-advanced-form', part: 'studio-form-creator-notes' } },
    removedQuotes: { labelKey: 'studioFieldRemovedQuotes', focus: { form: 'studio-advanced-form', part: 'studio-form-creator-notes' } },
    lowLevelAccess: { labelKey: 'lowLevelAccess', focus: { form: 'studio-risky', part: 'studio-risky-switch', byPath: true } },
    utilityBot: { labelKey: 'utilityBot', focus: { form: 'studio-risky', part: 'studio-risky-switch', byPath: true } },
    escapeOutput: { labelKey: 'escapeOutput', focus: { form: 'studio-risky', part: 'studio-risky-switch', byPath: true } },
    bias: { labelKey: 'studioFieldBias', focus: { form: 'studio-advanced-form', part: 'studio-form-bias' } },
    presetAiModel: { labelKey: 'model', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetAiModel' } },
    presetSubModel: { labelKey: 'submodel', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetSubModel' } },
    presetAuxMemory: { labelKey: 'studioPresetAuxMemory', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetAuxMemory' } },
    presetAuxTranslate: { labelKey: 'studioPresetAuxTranslate', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetAuxTranslate' } },
    presetAuxEmotion: { labelKey: 'studioPresetAuxEmotion', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetAuxEmotion' } },
    presetAuxOtherAx: { labelKey: 'studioPresetAuxOtherAx', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetAuxOtherAx' } },
    presetMaxContext: { labelKey: 'maxContextSize', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetMaxContext' } },
    presetMaxResponse: { labelKey: 'maxResponseSize', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetMaxResponse' } },
    presetThinkingType: { labelKey: 'thinkingType', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetThinkingType' } },
    presetDeepseekThinkingType: { labelKey: 'studioPresetDeepseekThinking', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetDeepseekThinkingType' } },
    presetThinkingTokens: { labelKey: 'thinkingTokens', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetThinkingTokens' } },
    presetAdaptiveThinkingEffort: { labelKey: 'adaptiveThinkingEffort', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetAdaptiveThinkingEffort' } },
    presetDeepseekReasoningEffort: { labelKey: 'studioPresetDeepseekEffort', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetDeepseekReasoningEffort' } },
    presetTemperature: { labelKey: 'temperature', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetTemperature' } },
    presetTopK: { labelKey: 'studioPresetTopK', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetTopK' } },
    presetMinP: { labelKey: 'studioPresetMinP', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetMinP' } },
    presetTopA: { labelKey: 'studioPresetTopA', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetTopA' } },
    presetRepetitionPenalty: { labelKey: 'studioPresetRepetitionPenalty', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetRepetitionPenalty' } },
    presetReasonEffort: { labelKey: 'studioPresetReasoningEffort', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetReasonEffort' } },
    presetVerbosity: { labelKey: 'studioPresetVerbosity', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetVerbosity' } },
    presetTopP: { labelKey: 'studioPresetTopP', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetTopP' } },
    presetFrequencyPenalty: { labelKey: 'frequencyPenalty', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetFrequencyPenalty' } },
    presetPresencePenalty: { labelKey: 'presensePenalty', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetPresencePenalty' } },
    presetMaxThoughtTagDepth: { labelKey: 'maxThoughtTagDepth', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetMaxThoughtTagDepth' } },
    presetModelTools: { labelKey: 'studioPresetModelTools', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetModelTools' } },
    presetLocalStopStrings: { labelKey: 'customStopWords', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetLocalStopStrings' } },
    presetBias: { labelKey: 'studioPresetBias', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetBias' } },
    presetFormatingOrder: { labelKey: 'formatingOrder', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetFormatingOrder' } },
    presetFallbackModel: { labelKey: 'studioPresetFallbackListMain', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetFallbackModel' } },
    presetFallbackMemory: { labelKey: 'studioPresetFallbackListMemory', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetFallbackMemory' } },
    presetFallbackTranslate: { labelKey: 'studioPresetFallbackListTranslate', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetFallbackTranslate' } },
    presetFallbackEmotion: { labelKey: 'studioPresetFallbackListEmotion', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetFallbackEmotion' } },
    presetFallbackOtherAx: { labelKey: 'studioPresetFallbackListOtherAx', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetFallbackOtherAx' } },
    presetImage: { labelKey: 'icon', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetImage' } },
    lorePlus: { labelKey: 'lorePlus', focus: { form: 'studio-lore-settings', part: 'studio-lore-plus' } },
    // Studio S3a.
    name: { labelKey: 'name', focus: { form: 'studio-character-form', part: 'studio-form-name' } },
    viewScreen: { labelKey: 'viewScreen', focus: { form: 'studio-display-form', part: 'studio-display-view-screen' } },
    largePortrait: { labelKey: 'largePortrait', focus: { form: 'studio-display-form', part: 'studio-display-large-portrait' } },
    inlayViewScreen: { labelKey: 'inlayViewScreen', focus: { form: 'studio-display-form', part: 'studio-display-inlay' } },
    prebuiltAssetCommand: { labelKey: 'insertAssetPrompt', focus: { form: 'studio-display-form', part: 'studio-display-prebuilt-asset-command' } },
    prebuiltAssetStyle: { labelKey: 'assetStyle', focus: { form: 'studio-display-form', part: 'studio-display-prebuilt-asset-style' } },
    'newGenData.prompt': { labelKey: 'imgGenPrompt', focus: { form: 'studio-display-form', part: 'studio-display-gen-prompt' } },
    'newGenData.negative': { labelKey: 'imgGenNegatives', focus: { form: 'studio-display-form', part: 'studio-display-gen-negative' } },
    'newGenData.instructions': { labelKey: 'imgGenInstructions', focus: { form: 'studio-display-form', part: 'studio-display-gen-instructions' } },
    'newGenData.emotionInstructions': { labelKey: 'emotionInstructions', focus: { form: 'studio-display-form', part: 'studio-display-emotion-instructions' } },
    // Studio SC-1.
    backgroundHTML: { labelKey: 'backgroundHTML', focus: { form: 'studio-char-html-form', part: 'studio-char-background' } },
    virtualscript: { labelKey: 'charjs', focus: { form: 'studio-scripts-form', part: 'studio-scripts-charjs' } },
    lowLevelAccessFix: { labelKey: 'lowLevelAccess', focus: { form: 'studio-risky', part: 'studio-risky-switch', byPath: true } },
    utilityBotFix: { labelKey: 'utilityBot', focus: { form: 'studio-risky', part: 'studio-risky-switch', byPath: true } },
    escapeOutputFix: { labelKey: 'escapeOutput', focus: { form: 'studio-risky', part: 'studio-risky-switch', byPath: true } },
    biasFix: { labelKey: 'studioFieldBias', focus: { form: 'studio-advanced-form', part: 'studio-form-bias' } },
    orderByOrder: { labelKey: 'orderByOrder', focus: { form: 'studio-group-form', part: 'studio-group-order-by-order' } },
    systemPromptFix: { labelKey: 'systemPrompt', focus: { form: 'studio-advanced-form', part: 'studio-form-system-prompt' } },
    replaceGlobalNoteFix: { labelKey: 'replaceGlobalNote', focus: { form: 'studio-advanced-form', part: 'studio-form-replace-global-note' } },
    additionalTextFix: { labelKey: 'additionalText', focus: { form: 'studio-advanced-form', part: 'studio-form-additional-text' } },
    personalityFix: { labelKey: 'personality', focus: { form: 'studio-advanced-form', part: 'studio-form-personality' } },
    scenarioFix: { labelKey: 'scenario', focus: { form: 'studio-advanced-form', part: 'studio-form-scenario' } },
    presetInstructChatTemplate: { labelKey: 'chatFormating', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetInstructChatTemplate' } },
    presetJinjaTemplate: { labelKey: 'studioPresetJinjaTemplate', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetJinjaTemplate' } },
    presetCustomProxyRequestModel: { labelKey: 'proxyRequestModel', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetCustomProxyRequestModel' } },
    presetCustomApiFormat: { labelKey: 'format', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetCustomApiFormat' } },
    presetApiType: { labelKey: 'studioPresetApiType', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetApiType' } },
    presetOpenrouterRequestModel: { labelKey: 'studioPresetOpenrouterModel', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetOpenrouterRequestModel' } },
    presetOpenrouterOrder: { labelKey: 'openRouterProviderOrder', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetOpenrouterOrder' } },
    presetOpenrouterOnly: { labelKey: 'openRouterProviderOnly', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetOpenrouterOnly' } },
    presetOpenrouterIgnore: { labelKey: 'openRouterProviderIgnore', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetOpenrouterIgnore' } },
    // Studio #706 stage c.
    presetOobaRepetitionPenalty: { labelKey: 'studioPresetOobaRepetitionPenalty', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetOobaRepetitionPenalty' } },
    presetOobaLengthPenalty: { labelKey: 'studioPresetOobaLengthPenalty', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetOobaLengthPenalty' } },
    presetOobaTopK: { labelKey: 'studioPresetOobaTopK', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetOobaTopK' } },
    presetOobaTopP: { labelKey: 'studioPresetOobaTopP', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetOobaTopP' } },
    presetOobaTypicalP: { labelKey: 'studioPresetOobaTypicalP', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetOobaTypicalP' } },
    presetOobaTopA: { labelKey: 'studioPresetOobaTopA', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetOobaTopA' } },
    presetOobaNoRepeatNgramSize: { labelKey: 'studioPresetOobaNoRepeatNgramSize', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetOobaNoRepeatNgramSize' } },
    presetOobaDoSample: { labelKey: 'studioPresetOobaDoSample', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetOobaDoSample' } },
    presetOobaAddBosToken: { labelKey: 'studioPresetOobaAddBosToken', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetOobaAddBosToken' } },
    presetOobaBanEosToken: { labelKey: 'studioPresetOobaBanEosToken', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetOobaBanEosToken' } },
    presetOobaSkipSpecialTokens: { labelKey: 'studioPresetOobaSkipSpecialTokens', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetOobaSkipSpecialTokens' } },
    presetOobaUseName: { labelKey: 'useNamePrefix', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetOobaUseName' } },
    presetOobaArgsMode: { labelKey: 'studioPresetOobaArgsMode', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetOobaArgsMode' } },
    presetOobaArgName1Instruct: { labelKey: 'studioPresetOobaUserPrefix', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetOobaArgName1Instruct' } },
    presetOobaArgName2Instruct: { labelKey: 'studioPresetOobaBotPrefix', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetOobaArgName2Instruct' } },
    presetOobaArgContextInstruct: { labelKey: 'studioPresetOobaSystemPrefix', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetOobaArgContextInstruct' } },
    presetOobaArgSystemMessage: { labelKey: 'studioPresetOobaSystemMessage', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetOobaArgSystemMessage' } },
    presetOobaArgName1: { labelKey: 'studioPresetOobaUserPrefix', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetOobaArgName1' } },
    presetOobaArgName2: { labelKey: 'studioPresetOobaBotPrefix', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetOobaArgName2' } },
    presetOobaArgContext: { labelKey: 'studioPresetOobaSystemPrefix', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetOobaArgContext' } },
    presetOobaArgGreeting: { labelKey: 'studioPresetOobaStartMessage', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetOobaArgGreeting' } },
    presetOobaArgChatInstructCommand: { labelKey: 'studioPresetOobaArgChatInstructCommand', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetOobaArgChatInstructCommand' } },
    presetOobaArgTokenizer: { labelKey: 'studioPresetOobaArgTokenizer', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetOobaArgTokenizer' } },
    presetOobaArgMinP: { labelKey: 'studioPresetOobaArgMinP', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetOobaArgMinP' } },
    presetOobaArgTopK: { labelKey: 'studioPresetOobaArgTopK', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetOobaArgTopK' } },
    presetOobaArgRepetitionPenalty: { labelKey: 'studioPresetOobaArgRepetitionPenalty', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetOobaArgRepetitionPenalty' } },
    presetOobaArgRepetitionPenaltyRange: { labelKey: 'studioPresetOobaArgRepetitionPenaltyRange', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetOobaArgRepetitionPenaltyRange' } },
    presetOobaArgTypicalP: { labelKey: 'studioPresetOobaArgTypicalP', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetOobaArgTypicalP' } },
    presetOobaArgTfs: { labelKey: 'studioPresetOobaArgTfs', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetOobaArgTfs' } },
    presetOobaArgTopA: { labelKey: 'studioPresetOobaArgTopA', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetOobaArgTopA' } },
    presetOobaArgEpsilonCutoff: { labelKey: 'studioPresetOobaArgEpsilonCutoff', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetOobaArgEpsilonCutoff' } },
    presetOobaArgEtaCutoff: { labelKey: 'studioPresetOobaArgEtaCutoff', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetOobaArgEtaCutoff' } },
    presetOobaArgGuidanceScale: { labelKey: 'studioPresetOobaArgGuidanceScale', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetOobaArgGuidanceScale' } },
    presetOobaArgPenaltyAlpha: { labelKey: 'studioPresetOobaArgPenaltyAlpha', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetOobaArgPenaltyAlpha' } },
    presetOobaArgMirostatMode: { labelKey: 'studioPresetOobaArgMirostatMode', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetOobaArgMirostatMode' } },
    presetOobaArgMirostatTau: { labelKey: 'studioPresetOobaArgMirostatTau', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetOobaArgMirostatTau' } },
    presetOobaArgMirostatEta: { labelKey: 'studioPresetOobaArgMirostatEta', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetOobaArgMirostatEta' } },
    presetOobaArgEncoderRepetitionPenalty: { labelKey: 'studioPresetOobaArgEncoderRepetitionPenalty', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetOobaArgEncoderRepetitionPenalty' } },
    presetOobaArgNoRepeatNgramSize: { labelKey: 'studioPresetOobaArgNoRepeatNgramSize', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetOobaArgNoRepeatNgramSize' } },
    presetOobaArgMinLength: { labelKey: 'studioPresetOobaArgMinLength', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetOobaArgMinLength' } },
    presetOobaArgNumBeams: { labelKey: 'studioPresetOobaArgNumBeams', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetOobaArgNumBeams' } },
    presetOobaArgLengthPenalty: { labelKey: 'studioPresetOobaArgLengthPenalty', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetOobaArgLengthPenalty' } },
    presetOobaArgTruncationLength: { labelKey: 'studioPresetOobaArgTruncationLength', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetOobaArgTruncationLength' } },
    presetOobaArgMaxTokensSecond: { labelKey: 'studioPresetOobaArgMaxTokensSecond', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetOobaArgMaxTokensSecond' } },
    presetOobaArgNegativePrompt: { labelKey: 'studioPresetOobaArgNegativePrompt', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetOobaArgNegativePrompt' } },
    presetOobaArgCustomTokenBans: { labelKey: 'studioPresetOobaArgCustomTokenBans', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetOobaArgCustomTokenBans' } },
    presetOobaArgGrammarString: { labelKey: 'studioPresetOobaArgGrammarString', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetOobaArgGrammarString' } },
    presetOobaArgTemperatureLast: { labelKey: 'studioPresetOobaArgTemperatureLast', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetOobaArgTemperatureLast' } },
    presetOobaArgDoSample: { labelKey: 'studioPresetOobaArgDoSample', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetOobaArgDoSample' } },
    presetOobaArgEarlyStopping: { labelKey: 'studioPresetOobaArgEarlyStopping', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetOobaArgEarlyStopping' } },
    presetOobaArgAutoMaxNewTokens: { labelKey: 'studioPresetOobaArgAutoMaxNewTokens', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetOobaArgAutoMaxNewTokens' } },
    presetOobaArgBanEosToken: { labelKey: 'studioPresetOobaArgBanEosToken', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetOobaArgBanEosToken' } },
    presetOobaArgAddBosToken: { labelKey: 'studioPresetOobaArgAddBosToken', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetOobaArgAddBosToken' } },
    presetOobaArgSkipSpecialTokens: { labelKey: 'studioPresetOobaArgSkipSpecialTokens', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetOobaArgSkipSpecialTokens' } },
    // Studio #706 stage d.
    presetNaiStarter: { labelKey: 'studioPresetNaiStarter', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetNaiStarter' } },
    presetNaiSeperator: { labelKey: 'studioPresetNaiSeperator', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetNaiSeperator' } },
    presetNaiTopP: { labelKey: 'studioPresetNaiTopP', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetNaiTopP' } },
    presetNaiTopK: { labelKey: 'studioPresetNaiTopK', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetNaiTopK' } },
    presetNaiTopA: { labelKey: 'studioPresetNaiTopA', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetNaiTopA' } },
    presetNaiTailFreeSampling: { labelKey: 'studioPresetNaiTailFreeSampling', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetNaiTailFreeSampling' } },
    presetNaiTypicalP: { labelKey: 'studioPresetNaiTypicalP', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetNaiTypicalP' } },
    presetNaiRepetitionPenalty: { labelKey: 'studioPresetNaiRepetitionPenalty', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetNaiRepetitionPenalty' } },
    presetNaiRepetitionPenaltyRange: { labelKey: 'studioPresetNaiRepetitionPenaltyRange', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetNaiRepetitionPenaltyRange' } },
    presetNaiRepetitionPenaltySlope: { labelKey: 'studioPresetNaiRepetitionPenaltySlope', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetNaiRepetitionPenaltySlope' } },
    presetNaiFrequencyPenalty: { labelKey: 'studioPresetNaiFrequencyPenalty', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetNaiFrequencyPenalty' } },
    presetNaiPresencePenalty: { labelKey: 'studioPresetNaiPresencePenalty', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetNaiPresencePenalty' } },
    presetNaiMirostatLr: { labelKey: 'studioPresetNaiMirostatLr', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetNaiMirostatLr' } },
    presetNaiMirostatTau: { labelKey: 'studioPresetNaiMirostatTau', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetNaiMirostatTau' } },
    presetNaiCfgScale: { labelKey: 'studioPresetNaiCfgScale', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetNaiCfgScale' } },
    presetAinTopP: { labelKey: 'studioPresetAinTopP', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetAinTopP' } },
    presetAinRepPen: { labelKey: 'studioPresetAinRepPen', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetAinRepPen' } },
    presetAinRepPenRange: { labelKey: 'studioPresetAinRepPenRange', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetAinRepPenRange' } },
    presetAinRepPenSlope: { labelKey: 'studioPresetAinRepPenSlope', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetAinRepPenSlope' } },
    presetAinTopK: { labelKey: 'studioPresetAinTopK', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetAinTopK' } },
    presetAinTopA: { labelKey: 'studioPresetAinTopA', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetAinTopA' } },
    presetAinTypicalP: { labelKey: 'studioPresetAinTypicalP', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetAinTypicalP' } },
    presetNaiAdventure: { labelKey: 'textAdventureNAI', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetNaiAdventure' } },
    presetNaiAppendName: { labelKey: 'appendNameNAI', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetNaiAppendName' } },
    // Studio #706 stage e.
    presetEnableCustomFlags: { labelKey: 'enableCustomFlags', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetEnableCustomFlags' } },
    presetCustomFlags: { labelKey: 'customFlags', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetCustomFlags' } },
    // Studio #706 stage f. The pair is registered first, so a mode step focuses the mode rows.
    presetSepParamsModes: { labelKey: 'seperateParameters', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetSepParamsModes' } },
    presetSepParamMemoryTemperature: { labelKey: 'temperature', qualifier: 'longTermMemory', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetSepParamMemoryTemperature' } },
    presetSepParamMemoryTopK: { labelKey: 'studioPresetTopK', qualifier: 'longTermMemory', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetSepParamMemoryTopK' } },
    presetSepParamMemoryRepetitionPenalty: { labelKey: 'studioPresetRepetitionPenalty', qualifier: 'longTermMemory', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetSepParamMemoryRepetitionPenalty' } },
    presetSepParamMemoryMinP: { labelKey: 'studioPresetMinP', qualifier: 'longTermMemory', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetSepParamMemoryMinP' } },
    presetSepParamMemoryTopA: { labelKey: 'studioPresetTopA', qualifier: 'longTermMemory', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetSepParamMemoryTopA' } },
    presetSepParamMemoryTopP: { labelKey: 'studioPresetTopP', qualifier: 'longTermMemory', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetSepParamMemoryTopP' } },
    presetSepParamMemoryFrequencyPenalty: { labelKey: 'frequencyPenalty', qualifier: 'longTermMemory', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetSepParamMemoryFrequencyPenalty' } },
    presetSepParamMemoryPresencePenalty: { labelKey: 'presensePenalty', qualifier: 'longTermMemory', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetSepParamMemoryPresencePenalty' } },
    presetSepParamMemoryThinkingType: { labelKey: 'thinkingType', qualifier: 'longTermMemory', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetSepParamMemoryThinkingType' } },
    presetSepParamMemoryThinkingTokens: { labelKey: 'thinkingTokens', qualifier: 'longTermMemory', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetSepParamMemoryThinkingTokens' } },
    presetSepParamMemoryAdaptiveThinkingEffort: { labelKey: 'adaptiveThinkingEffort', qualifier: 'longTermMemory', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetSepParamMemoryAdaptiveThinkingEffort' } },
    presetSepParamMemoryDeepseekThinkingType: { labelKey: 'studioPresetDeepseekThinking', qualifier: 'longTermMemory', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetSepParamMemoryDeepseekThinkingType' } },
    presetSepParamMemoryDeepseekReasoningEffort: { labelKey: 'studioPresetDeepseekEffort', qualifier: 'longTermMemory', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetSepParamMemoryDeepseekReasoningEffort' } },
    presetSepParamMemoryReasoningEffort: { labelKey: 'studioPresetReasoningEffort', qualifier: 'longTermMemory', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetSepParamMemoryReasoningEffort' } },
    presetSepParamMemoryVerbosity: { labelKey: 'studioPresetVerbosity', qualifier: 'longTermMemory', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetSepParamMemoryVerbosity' } },
    presetSepParamEmotionTemperature: { labelKey: 'temperature', qualifier: 'emotionImage', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetSepParamEmotionTemperature' } },
    presetSepParamEmotionTopK: { labelKey: 'studioPresetTopK', qualifier: 'emotionImage', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetSepParamEmotionTopK' } },
    presetSepParamEmotionRepetitionPenalty: { labelKey: 'studioPresetRepetitionPenalty', qualifier: 'emotionImage', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetSepParamEmotionRepetitionPenalty' } },
    presetSepParamEmotionMinP: { labelKey: 'studioPresetMinP', qualifier: 'emotionImage', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetSepParamEmotionMinP' } },
    presetSepParamEmotionTopA: { labelKey: 'studioPresetTopA', qualifier: 'emotionImage', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetSepParamEmotionTopA' } },
    presetSepParamEmotionTopP: { labelKey: 'studioPresetTopP', qualifier: 'emotionImage', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetSepParamEmotionTopP' } },
    presetSepParamEmotionFrequencyPenalty: { labelKey: 'frequencyPenalty', qualifier: 'emotionImage', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetSepParamEmotionFrequencyPenalty' } },
    presetSepParamEmotionPresencePenalty: { labelKey: 'presensePenalty', qualifier: 'emotionImage', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetSepParamEmotionPresencePenalty' } },
    presetSepParamEmotionThinkingType: { labelKey: 'thinkingType', qualifier: 'emotionImage', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetSepParamEmotionThinkingType' } },
    presetSepParamEmotionThinkingTokens: { labelKey: 'thinkingTokens', qualifier: 'emotionImage', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetSepParamEmotionThinkingTokens' } },
    presetSepParamEmotionAdaptiveThinkingEffort: { labelKey: 'adaptiveThinkingEffort', qualifier: 'emotionImage', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetSepParamEmotionAdaptiveThinkingEffort' } },
    presetSepParamEmotionDeepseekThinkingType: { labelKey: 'studioPresetDeepseekThinking', qualifier: 'emotionImage', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetSepParamEmotionDeepseekThinkingType' } },
    presetSepParamEmotionDeepseekReasoningEffort: { labelKey: 'studioPresetDeepseekEffort', qualifier: 'emotionImage', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetSepParamEmotionDeepseekReasoningEffort' } },
    presetSepParamEmotionReasoningEffort: { labelKey: 'studioPresetReasoningEffort', qualifier: 'emotionImage', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetSepParamEmotionReasoningEffort' } },
    presetSepParamEmotionVerbosity: { labelKey: 'studioPresetVerbosity', qualifier: 'emotionImage', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetSepParamEmotionVerbosity' } },
    presetSepParamTranslateTemperature: { labelKey: 'temperature', qualifier: 'translator', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetSepParamTranslateTemperature' } },
    presetSepParamTranslateTopK: { labelKey: 'studioPresetTopK', qualifier: 'translator', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetSepParamTranslateTopK' } },
    presetSepParamTranslateRepetitionPenalty: { labelKey: 'studioPresetRepetitionPenalty', qualifier: 'translator', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetSepParamTranslateRepetitionPenalty' } },
    presetSepParamTranslateMinP: { labelKey: 'studioPresetMinP', qualifier: 'translator', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetSepParamTranslateMinP' } },
    presetSepParamTranslateTopA: { labelKey: 'studioPresetTopA', qualifier: 'translator', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetSepParamTranslateTopA' } },
    presetSepParamTranslateTopP: { labelKey: 'studioPresetTopP', qualifier: 'translator', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetSepParamTranslateTopP' } },
    presetSepParamTranslateFrequencyPenalty: { labelKey: 'frequencyPenalty', qualifier: 'translator', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetSepParamTranslateFrequencyPenalty' } },
    presetSepParamTranslatePresencePenalty: { labelKey: 'presensePenalty', qualifier: 'translator', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetSepParamTranslatePresencePenalty' } },
    presetSepParamTranslateThinkingType: { labelKey: 'thinkingType', qualifier: 'translator', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetSepParamTranslateThinkingType' } },
    presetSepParamTranslateThinkingTokens: { labelKey: 'thinkingTokens', qualifier: 'translator', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetSepParamTranslateThinkingTokens' } },
    presetSepParamTranslateAdaptiveThinkingEffort: { labelKey: 'adaptiveThinkingEffort', qualifier: 'translator', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetSepParamTranslateAdaptiveThinkingEffort' } },
    presetSepParamTranslateDeepseekThinkingType: { labelKey: 'studioPresetDeepseekThinking', qualifier: 'translator', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetSepParamTranslateDeepseekThinkingType' } },
    presetSepParamTranslateDeepseekReasoningEffort: { labelKey: 'studioPresetDeepseekEffort', qualifier: 'translator', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetSepParamTranslateDeepseekReasoningEffort' } },
    presetSepParamTranslateReasoningEffort: { labelKey: 'studioPresetReasoningEffort', qualifier: 'translator', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetSepParamTranslateReasoningEffort' } },
    presetSepParamTranslateVerbosity: { labelKey: 'studioPresetVerbosity', qualifier: 'translator', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetSepParamTranslateVerbosity' } },
    presetSepParamOtherAxTemperature: { labelKey: 'temperature', qualifier: 'others', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetSepParamOtherAxTemperature' } },
    presetSepParamOtherAxTopK: { labelKey: 'studioPresetTopK', qualifier: 'others', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetSepParamOtherAxTopK' } },
    presetSepParamOtherAxRepetitionPenalty: { labelKey: 'studioPresetRepetitionPenalty', qualifier: 'others', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetSepParamOtherAxRepetitionPenalty' } },
    presetSepParamOtherAxMinP: { labelKey: 'studioPresetMinP', qualifier: 'others', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetSepParamOtherAxMinP' } },
    presetSepParamOtherAxTopA: { labelKey: 'studioPresetTopA', qualifier: 'others', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetSepParamOtherAxTopA' } },
    presetSepParamOtherAxTopP: { labelKey: 'studioPresetTopP', qualifier: 'others', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetSepParamOtherAxTopP' } },
    presetSepParamOtherAxFrequencyPenalty: { labelKey: 'frequencyPenalty', qualifier: 'others', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetSepParamOtherAxFrequencyPenalty' } },
    presetSepParamOtherAxPresencePenalty: { labelKey: 'presensePenalty', qualifier: 'others', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetSepParamOtherAxPresencePenalty' } },
    presetSepParamOtherAxThinkingType: { labelKey: 'thinkingType', qualifier: 'others', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetSepParamOtherAxThinkingType' } },
    presetSepParamOtherAxThinkingTokens: { labelKey: 'thinkingTokens', qualifier: 'others', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetSepParamOtherAxThinkingTokens' } },
    presetSepParamOtherAxAdaptiveThinkingEffort: { labelKey: 'adaptiveThinkingEffort', qualifier: 'others', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetSepParamOtherAxAdaptiveThinkingEffort' } },
    presetSepParamOtherAxDeepseekThinkingType: { labelKey: 'studioPresetDeepseekThinking', qualifier: 'others', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetSepParamOtherAxDeepseekThinkingType' } },
    presetSepParamOtherAxDeepseekReasoningEffort: { labelKey: 'studioPresetDeepseekEffort', qualifier: 'others', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetSepParamOtherAxDeepseekReasoningEffort' } },
    presetSepParamOtherAxReasoningEffort: { labelKey: 'studioPresetReasoningEffort', qualifier: 'others', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetSepParamOtherAxReasoningEffort' } },
    presetSepParamOtherAxVerbosity: { labelKey: 'studioPresetVerbosity', qualifier: 'others', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetSepParamOtherAxVerbosity' } },
    presetSepParamOverridesTemperature: { labelKey: 'temperature', qualifier: { literal: 'overrides' }, focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetSepParamOverridesTemperature' } },
    presetSepParamOverridesTopK: { labelKey: 'studioPresetTopK', qualifier: { literal: 'overrides' }, focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetSepParamOverridesTopK' } },
    presetSepParamOverridesRepetitionPenalty: { labelKey: 'studioPresetRepetitionPenalty', qualifier: { literal: 'overrides' }, focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetSepParamOverridesRepetitionPenalty' } },
    presetSepParamOverridesMinP: { labelKey: 'studioPresetMinP', qualifier: { literal: 'overrides' }, focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetSepParamOverridesMinP' } },
    presetSepParamOverridesTopA: { labelKey: 'studioPresetTopA', qualifier: { literal: 'overrides' }, focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetSepParamOverridesTopA' } },
    presetSepParamOverridesTopP: { labelKey: 'studioPresetTopP', qualifier: { literal: 'overrides' }, focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetSepParamOverridesTopP' } },
    presetSepParamOverridesFrequencyPenalty: { labelKey: 'frequencyPenalty', qualifier: { literal: 'overrides' }, focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetSepParamOverridesFrequencyPenalty' } },
    presetSepParamOverridesPresencePenalty: { labelKey: 'presensePenalty', qualifier: { literal: 'overrides' }, focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetSepParamOverridesPresencePenalty' } },
    presetSepParamOverridesThinkingType: { labelKey: 'thinkingType', qualifier: { literal: 'overrides' }, focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetSepParamOverridesThinkingType' } },
    presetSepParamOverridesThinkingTokens: { labelKey: 'thinkingTokens', qualifier: { literal: 'overrides' }, focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetSepParamOverridesThinkingTokens' } },
    presetSepParamOverridesAdaptiveThinkingEffort: { labelKey: 'adaptiveThinkingEffort', qualifier: { literal: 'overrides' }, focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetSepParamOverridesAdaptiveThinkingEffort' } },
    presetSepParamOverridesDeepseekThinkingType: { labelKey: 'studioPresetDeepseekThinking', qualifier: { literal: 'overrides' }, focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetSepParamOverridesDeepseekThinkingType' } },
    presetSepParamOverridesDeepseekReasoningEffort: { labelKey: 'studioPresetDeepseekEffort', qualifier: { literal: 'overrides' }, focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetSepParamOverridesDeepseekReasoningEffort' } },
    presetSepParamOverridesReasoningEffort: { labelKey: 'studioPresetReasoningEffort', qualifier: { literal: 'overrides' }, focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetSepParamOverridesReasoningEffort' } },
    presetSepParamOverridesVerbosity: { labelKey: 'studioPresetVerbosity', qualifier: { literal: 'overrides' }, focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetSepParamOverridesVerbosity' } },
    depthPromptFix: { labelKey: 'depthPrompt', focus: { form: 'studio-advanced-form', part: 'studio-form-depth-prompt' } },
    firstMessageFix: { labelKey: 'firstMessage', focus: 'firstMessage' },
    exampleMessageFix: { labelKey: 'exampleMessage', focus: 'example' },
    presetPromptTemplate: { labelKey: 'promptTemplate', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetPromptTemplate' } },
    loreMaxPicks: { labelKey: 'lorePlusMaxPicks', focus: { form: 'studio-lore-settings', part: 'studio-lore-plus-picks' } },
    presetOpenrouterRequestModelName: { labelKey: 'studioPresetOpenrouterModel', focus: { form: 'studio-preset-advanced-form', part: 'studio-preset-presetOpenrouterRequestModel' } },
}

// Compile-time check: every registered path's holder property (`property`, else the path) is a key of each listed
// holder's type, so a typo or a wrong holder fails `pnpm check` before it can write a stray key onto a character,
// chat or module.
interface HolderTypes {
    character: character
    chat: Chat
    module: RisuModule
}
type PropertyNameOf<Specs, P extends keyof Specs> = Specs[P] extends { readonly property: infer Q extends string } ? Q : P
type HoldersOf<Specs extends Record<string, FieldFacts>, P extends keyof Specs & string> = Specs[P]['holders'][number]
// `P` when the container access `Q` (`A.B`) of path `P` does not exist: `A` must be a container of CONTAINER_SEEDS and `B`
// a key of its seed whose type matches the value type, and the path must be held by `character` only.
type ContainerAccessMissing<Specs extends Record<string, FieldFacts>, P extends keyof Specs & string, Q extends string> =
    Q extends `${infer A}.${infer B}`
        ? A extends ContainerName
            ? B extends keyof (typeof CONTAINER_SEEDS)[A]
                ? HoldersOf<Specs, P> extends 'character'
                    ? Specs[P]['value'] extends 'text'
                        ? (typeof CONTAINER_SEEDS)[A][B] extends string
                            ? never
                            : P
                        : P
                    : P
                : P
            : P
        : P
// The paths of `Specs` whose holder access does not exist. A flat path's property must be a key of each holder, unless the
// property is itself a dotted container access, which is checked like a dotted path. A dotted path `A.B` must pass that
// check and give no `property`.
export type MissingHolderPropertyOf<Specs extends Record<string, FieldFacts>> = {
    [P in keyof Specs & string]: P extends `${string}.${string}`
        ? Specs[P] extends { readonly property: string }
            ? P
            : ContainerAccessMissing<Specs, P, P>
        : PropertyNameOf<Specs, P> extends `${string}.${string}`
          ? ContainerAccessMissing<Specs, P, PropertyNameOf<Specs, P> & string>
          : { [H in HoldersOf<Specs, P>]: PropertyNameOf<Specs, P> extends keyof HolderTypes[H] ? never : P }[HoldersOf<Specs, P>]
}[keyof Specs & string]
export const HOLDER_PROPERTIES_EXIST: [MissingHolderPropertyOf<typeof FIELD_SPECS>] extends [never] ? true : never = true
