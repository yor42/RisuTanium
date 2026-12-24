// The per-list tables of the object-list op family (`objInsert`, `objRemove`, `objSet`, `propSet`, `propField`): which owner
// property holds each list, which fields a list's `objSet` may change and of which kind, how an entry is identified,
// what its anchor leaves out, and the keys of its history messages. Pure data with no imports but types, and every
// table is keyed by list name, so a test can replace this module and spread a probe list into each table. Every
// list-dependent rule (totality, field kinds, kind acceptance, journal lines, mixed revert, session holders, unknown
// names) reads these tables and nothing else; adding a list is one row in each table.

import type { languageEnglish } from '../../../lang/en'
import type { PropFieldKind } from './propFieldChange'

type LanguageTable = typeof languageEnglish
// The keys of the language table whose entry has the given type.
type LanguageKeyOf<T> = { [K in keyof LanguageTable]: LanguageTable[K] extends T ? K : never }[keyof LanguageTable]

export type ObjFieldKind = 'text' | 'number' | 'bool' | 'object' | 'numberOrNull' | 'array'

// The part of a list a span-tagged op or deleted item covers: `list` is the whole list (a mode switch), `v1` and `v2`
// are rows of one script type.
export type TriggerSpan = 'list' | 'v1' | 'v2'

export interface ObjListFieldsRow {
    // Every field accepts `{ had: false }` on either side; a present value must fit the kind.
    readonly fields: Readonly<Record<string, ObjFieldKind>>
    // Label fields that are not settable.
    readonly labelOnly: readonly string[]
    // `field` is refused on an entry whose `whenField` is `equals`.
    readonly refused: readonly { readonly field: string; readonly whenField: string; readonly equals: string }[]
    // Fields that hold a present value on both sides of every `objSet`: `{ had: false }` is refused for them.
    readonly required?: readonly string[]
}

export interface ObjIdentityRow {
    // The key holding a non-empty string id.
    readonly id: string | null
    readonly folder: { readonly whenField: string; readonly equals: string; readonly key: string } | null
    // Rows holding neither identity are identified by their content.
    readonly content: boolean
}

export type ObjHolderRow = Partial<Record<'character' | 'chat' | 'module', string>>

export interface ObjPropRow {
    readonly holders: readonly ('character' | 'chat' | 'module')[]
    // The list whose visit journal and restore line the property joins.
    readonly journal: string
    // The keys a `propField` op may change, each with the way its change is stored. Append-only: a record written with a
    // key must stay readable. A property with no row takes no `propField`.
    readonly fields?: Readonly<Record<string, PropFieldKind>>
}

export const OBJ_LIST_HOLDERS = {
    lore: { character: 'globalLore', chat: 'localLore', module: 'lorebook' },
    // Held by the group session kind alone; the group adapter supplies the three parallel arrays.
    members: {},
    // Regex scripts are held by characters, modules and (as a session kind) presets, whose adapter supplies the live copy;
    // a chat has none.
    regex: { character: 'customscript', module: 'regex' },
    // Trigger scripts are held by characters and modules; a chat has none.
    trigger: { character: 'triggerscript', module: 'trigger' },
    // A journal row only, for the visit journal and restore line of the `onboarding` property: no owner holds it as a
    // list, so list ops, obj labels and deleted items under this name are refused.
    onboarding: {},
} as const satisfies Record<string, ObjHolderRow>

export const OBJ_LIST_FIELDS = {
    lore: {
        fields: {
            comment: 'text',
            key: 'text',
            secondkey: 'text',
            content: 'text',
            insertorder: 'number',
            alwaysActive: 'bool',
            selective: 'bool',
            useRegex: 'bool',
            extentions: 'object',
            activationPercent: 'numberOrNull',
            folder: 'text',
        },
        labelOnly: ['probability'],
        refused: [{ field: 'key', whenField: 'mode', equals: 'folder' }],
    },
    // One group member: the character id is never settable (a changed member is a remove and an insert).
    members: { fields: { talk: 'number', active: 'bool' }, labelOnly: [], refused: [] },
    // The four required keys are always present text; `flag` and `ableFlag` are optional upstream keys.
    regex: {
        fields: { comment: 'text', in: 'text', out: 'text', type: 'text', flag: 'text', ableFlag: 'bool' },
        required: ['comment', 'in', 'out', 'type'],
        labelOnly: [],
        refused: [],
    },
    // A trigger row's `lua` is only ever a label; `conditions` and `effect` hold whole arrays.
    trigger: { fields: { comment: 'text', type: 'text', conditions: 'array', effect: 'array' }, labelOnly: ['lua'], refused: [] },
    onboarding: { fields: {}, labelOnly: [], refused: [] },
} as const satisfies Record<string, ObjListFieldsRow>

// The settable lore fields. Append-only: a record written with a field must stay readable. `id`, `mode` and
// `bookVersion` are never settable (a changed id is a remove and an insert).
export const LORE_FIELDS = OBJ_LIST_FIELDS.lore.fields

export const OBJ_LIST_IDENTITY = {
    lore: { id: 'id', folder: { whenField: 'mode', equals: 'folder', key: 'key' }, content: true },
    members: { id: 'chaId', folder: null, content: false },
    regex: { id: null, folder: null, content: true },
    trigger: { id: null, folder: null, content: true },
    onboarding: { id: null, folder: null, content: false },
} as const satisfies Record<string, ObjIdentityRow>

// Top-level keys the anchor and the content identity leave out.
export const OBJ_LIST_ANCHOR_EXCLUDED = { lore: ['bookVersion'], members: [], regex: [], trigger: [], onboarding: [] } as const satisfies Record<string, readonly string[]>

// A `textEdit` target under this prefix belongs to the list (the mixed-revert refusal).
export const OBJ_LIST_ASSET_PREFIX = { lore: 'lore/', members: 'members/', regex: 'regex/', trigger: 'trigger/', onboarding: 'onboarding/' } as const satisfies Record<string, string>

// The language keys of each list's history messages: line takes the number of undone changes.
interface ObjListMessageKeys {
    readonly line: LanguageKeyOf<(n: number) => string>
    readonly changed: LanguageKeyOf<string>
    readonly earlierVisit: LanguageKeyOf<string>
    readonly idTaken: LanguageKeyOf<string>
    readonly mixed: LanguageKeyOf<string>
}

export const OBJ_LIST_MESSAGES = {
    lore: {
        line: 'studioLoreRestoreLine',
        changed: 'studioLoreRestoreChanged',
        earlierVisit: 'studioLoreRestoreEarlierVisit',
        idTaken: 'studioLoreRestoreIdTaken',
        mixed: 'studioLoreRevertMixed',
    },
    members: {
        line: 'studioMembersRestoreLine',
        changed: 'studioMembersRestoreChanged',
        earlierVisit: 'studioMembersRestoreEarlierVisit',
        idTaken: 'studioMembersRestoreIdTaken',
        mixed: 'studioMembersRevertMixed',
    },
    regex: {
        line: 'studioRegexRestoreLine',
        changed: 'studioRegexRestoreChanged',
        earlierVisit: 'studioRegexRestoreEarlierVisit',
        idTaken: 'studioRegexRestoreTaken',
        mixed: 'studioRegexRevertMixed',
    },
    trigger: {
        line: 'studioScriptRestoreLine',
        changed: 'studioScriptRestoreChanged',
        earlierVisit: 'studioScriptRestoreEarlierVisit',
        idTaken: 'studioScriptRestoreTaken',
        mixed: 'studioScriptRevertMixed',
    },
    // No id and no asset merge reaches onboarding, so the last two are the generic refusal.
    onboarding: {
        line: 'studioOnboardingRestoreLine',
        changed: 'studioOnboardingRestoreChanged',
        earlierVisit: 'studioOnboardingRestoreEarlierVisit',
        idTaken: 'studioRefusalPrecondition',
        mixed: 'studioRefusalPrecondition',
    },
} as const satisfies Record<string, ObjListMessageKeys>

// What a list adds beyond the shared tables. `span` tags ops and deleted items with the part of the list they cover (a
// list with no row never carries a span); `noIndexZero` names the spans whose row 0 is the list's header, which no op
// of that span may touch. `created` names the owner kinds whose list property may be absent, so that the first insert
// records its creation and undoing it deletes the property. `restore` holds the rule's refusal texts; a list with no
// restore rule keeps the generic restore of its deleted items.
export interface ObjListRulesRow {
    readonly span: { readonly values: readonly TriggerSpan[]; readonly whole: TriggerSpan; readonly noIndexZero: readonly TriggerSpan[] } | null
    readonly created: readonly ('character' | 'chat' | 'module')[]
    readonly restore: {
        readonly rule: 'trigger'
        readonly unreadable: LanguageKeyOf<string>
        readonly modeDiffers: LanguageKeyOf<string>
        readonly modeWouldChange: LanguageKeyOf<string>
        readonly deletedList: LanguageKeyOf<(mode: string, n: number) => string>
        readonly deletedRows: LanguageKeyOf<(name: string, n: number) => string>
    } | null
}

export const OBJ_LIST_RULES = {
    lore: { span: null, created: [], restore: null },
    members: { span: null, created: [], restore: null },
    regex: { span: null, created: [], restore: null },
    trigger: {
        span: { values: ['list', 'v1', 'v2'], whole: 'list', noIndexZero: ['v2'] },
        created: ['module'],
        restore: {
            rule: 'trigger',
            unreadable: 'studioScriptsUnreadableBlocks',
            modeDiffers: 'studioScriptRestoreModeDiffers',
            modeWouldChange: 'studioScriptsModeWouldChange',
            deletedList: 'studioScriptDeletedList',
            deletedRows: 'studioScriptDeletedRows',
        },
    },
    onboarding: { span: null, created: [], restore: null },
} as const satisfies Record<string, ObjListRulesRow>

export const OBJ_PROPS = {
    loreSettings: { holders: ['character'], journal: 'lore' },
    loreExt: { holders: ['character'], journal: 'lore' },
    onboarding: {
        holders: ['character'],
        journal: 'onboarding',
        fields: {
            title: 'text',
            description: 'text',
            html: 'text',
            floatingButtonHTML: 'text',
            enabled: 'value',
            mode: 'value',
            fullCustomHTML: 'value',
            floatingButton: 'value',
            questions: 'value',
        },
    },
} as const satisfies Record<string, ObjPropRow>

export type ObjListName = keyof typeof OBJ_LIST_FIELDS
export type PropName = keyof typeof OBJ_PROPS
