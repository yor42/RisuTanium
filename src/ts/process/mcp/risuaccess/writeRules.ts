/**
 * The pure rules of the 13 mutating `internal:risuai` tools: which arguments a call may carry, how an entry is
 * addressed, how characters are matched and which asset references a delete leaves behind. Nothing here reads
 * the database or writes anything, so the planner (before the approval) and the handlers (on live data) run the
 * same rules and cannot disagree.
 */
import { pickHashRand } from 'src/ts/hashRand'
import { regexProblems } from 'src/ts/studio/edit/regexCheck'
import { REGEX_STAGES } from 'src/ts/studio/edit/regexEntry'

/** The most UTF-16 units one string argument may carry. */
export const MAX_STRING_UNITS = 2_000_000
/** The most items one array argument may carry. */
export const MAX_ARRAY_ITEMS = 10_000
/** The most UTF-16 units all strings and array items of one call may carry together. */
export const MAX_TOTAL_UNITS = 8_000_000

/** Character info fields in their fixed order; the approval lists them in this order too. */
export const CHARACTER_INFO_FIELDS = ['name', 'description', 'greeting', 'replaceGlobalNote', 'backgroundEmbedding', 'alternateGreetings'] as const
/** Module info fields in their fixed order. `lowLevelAccess` is deliberately absent. */
export const MODULE_INFO_FIELDS = ['name', 'description', 'backgroundEmbedding', 'customModuleToggle', 'enabled'] as const
export const LOREBOOK_FIELDS = ['id', 'name', 'content', 'keys', 'newName', 'alwaysActive', 'create', 'index'] as const
export const REGEX_FIELDS = ['id', 'name', 'newName', 'in', 'out', 'type', 'flag', 'ableFlag', 'create', 'index'] as const
export const ASSET_FIELDS = ['id', 'assetName', 'index'] as const
/** The tags whose `{{tag::name}}` form names an additional asset. */
export const ASSET_TAGS = ['raw', 'path', 'img', 'image', 'video', 'audio', 'bgm', 'bg', 'asset', 'video-img'] as const

type FieldKind = 'string' | 'boolean' | 'stringArray' | 'index'
type FieldSpec = ReadonlyMap<string, FieldKind>

const INFO_KINDS: Readonly<Record<string, FieldKind>> = {
    name: 'string', description: 'string', greeting: 'string', replaceGlobalNote: 'string', backgroundEmbedding: 'string',
    alternateGreetings: 'stringArray', customModuleToggle: 'string', enabled: 'boolean',
}

function specOf(fields: readonly string[], kinds: Readonly<Record<string, FieldKind>>): FieldSpec {
    return new Map(fields.map((field) => [field, kinds[field]]))
}

const LOREBOOK_KINDS: Readonly<Record<string, FieldKind>> = {
    id: 'string', name: 'string', content: 'string', keys: 'stringArray', newName: 'string', alwaysActive: 'boolean', create: 'boolean', index: 'index',
}
const REGEX_KINDS: Readonly<Record<string, FieldKind>> = {
    id: 'string', name: 'string', newName: 'string', in: 'string', out: 'string', type: 'string', flag: 'string', ableFlag: 'boolean', create: 'boolean', index: 'index',
}
const ASSET_KINDS: Readonly<Record<string, FieldKind>> = { id: 'string', assetName: 'string', index: 'index' }

type ToolRule = {
    /** Top-level keys the call may carry, with their kinds. */
    top: FieldSpec
    /** Top-level keys that must be present. */
    required: readonly string[]
    /** The `data` keys of an info tool, in order; absent for the other tools. */
    data?: { fields: readonly string[], spec: FieldSpec }
}

const CHARACTER_DATA = { fields: CHARACTER_INFO_FIELDS, spec: specOf(CHARACTER_INFO_FIELDS, INFO_KINDS) }
const MODULE_DATA = { fields: MODULE_INFO_FIELDS, spec: specOf(MODULE_INFO_FIELDS, INFO_KINDS) }
const LUA_SPEC: FieldSpec = new Map<string, FieldKind>([['id', 'string'], ['code', 'string']])
const DELETE_ENTRY_SPEC: FieldSpec = new Map<string, FieldKind>([['id', 'string'], ['name', 'string'], ['index', 'index']])

const RULES: ReadonlyMap<string, ToolRule> = new Map<string, ToolRule>([
    ['risu-set-character-info', { top: new Map<string, FieldKind>([['id', 'string'], ['data', 'string']]), required: ['id', 'data'], data: CHARACTER_DATA }],
    ['risu-set-module-info', { top: new Map<string, FieldKind>([['id', 'string'], ['data', 'string']]), required: ['id', 'data'], data: MODULE_DATA }],
    ['risu-set-character-lorebook', { top: specOf(LOREBOOK_FIELDS, LOREBOOK_KINDS), required: ['id', 'name'] }],
    ['risu-set-module-lorebook', { top: specOf(LOREBOOK_FIELDS, LOREBOOK_KINDS), required: ['id', 'name'] }],
    ['risu-delete-character-lorebook', { top: DELETE_ENTRY_SPEC, required: ['id', 'name'] }],
    ['risu-delete-module-lorebook', { top: DELETE_ENTRY_SPEC, required: ['id', 'name'] }],
    ['risu-set-character-regex-scripts', { top: specOf(REGEX_FIELDS, REGEX_KINDS), required: ['id', 'name'] }],
    ['risu-set-module-regex-script', { top: specOf(REGEX_FIELDS, REGEX_KINDS), required: ['id', 'name'] }],
    ['risu-delete-character-regex-scripts', { top: DELETE_ENTRY_SPEC, required: ['id', 'name'] }],
    ['risu-delete-module-regex-script', { top: DELETE_ENTRY_SPEC, required: ['id', 'name'] }],
    ['risu-delete-character-additional-assets', { top: specOf(ASSET_FIELDS, ASSET_KINDS), required: ['id', 'assetName'] }],
    ['risu-set-character-lua-script', { top: LUA_SPEC, required: ['id', 'code'] }],
    ['risu-set-module-lua-script', { top: LUA_SPEC, required: ['id', 'code'] }],
])

/** The validated fields of an info tool's `data`, by field name. */
export type InfoData = {
    name?: string
    description?: string
    greeting?: string
    replaceGlobalNote?: string
    backgroundEmbedding?: string
    alternateGreetings?: string[]
    customModuleToggle?: string
    enabled?: boolean
}

/** The validated arguments of one write call; every optional field is absent, never undefined-valued. */
export type WriteArgs = {
    id: string
    data?: InfoData
    name?: string
    assetName?: string
    code?: string
    content?: string
    keys?: string[]
    newName?: string
    alwaysActive?: boolean
    in?: string
    out?: string
    type?: string
    flag?: string
    ableFlag?: boolean
    create?: boolean
    index?: number
}

export type ParseResult = { ok: true, args: WriteArgs } | { ok: false, error: string }

function fail(error: string): { ok: false, error: string } {
    return { ok: false, error }
}

/** `text` for an error message: at most 60 code points, JSON-quoted so control characters are visible. */
function quoted(text: string): string {
    const points = Array.from(text)
    return JSON.stringify(points.length > 60 ? points.slice(0, 60).join('') + '...' : text)
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
        return false
    }
    const proto = Object.getPrototypeOf(value)
    return proto === Object.prototype || proto === null
}

/** The top-level check: the arguments must be a plain object. Null when they are. */
export function checkArgsObject(args: unknown): string | null {
    return isPlainObject(args) ? null : 'Error: the arguments must be a JSON object.'
}

/** What one validated value adds to the call's total, in UTF-16 units. */
function unitsOf(value: string | boolean | number | string[]): number {
    if (typeof value === 'string') {
        return value.length
    }
    if (Array.isArray(value)) {
        return value.reduce((sum, item) => sum + item.length, 0)
    }
    return 0
}

type Counter = { total: number }

/** Validates one value against its kind; an error text or null. */
function checkValue(label: string, kind: FieldKind, value: unknown, counter: Counter): string | null {
    switch (kind) {
        case 'string':
            if (typeof value !== 'string') {
                return `Error: ${label} must be a string.`
            }
            if (value.length > MAX_STRING_UNITS) {
                return `Error: ${label} has ${value.length} characters; the limit is ${MAX_STRING_UNITS.toLocaleString('en-US')}.`
            }
            counter.total += unitsOf(value)
            return null
        case 'boolean':
            return typeof value === 'boolean' ? null : `Error: ${label} must be true or false.`
        case 'index':
            return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? null : `Error: ${label} must be a whole number, 0 or more.`
        case 'stringArray': {
            if (!Array.isArray(value)) {
                return `Error: ${label} must be an array of strings.`
            }
            if (value.length > MAX_ARRAY_ITEMS) {
                return `Error: ${label} has ${value.length} items; the limit is ${MAX_ARRAY_ITEMS.toLocaleString('en-US')}.`
            }
            for (let i = 0; i < value.length; i++) {
                if (!(i in value) || typeof value[i] !== 'string') {
                    return `Error: ${label} must be an array of strings (item ${i} is not).`
                }
                if (value[i].length > MAX_STRING_UNITS) {
                    return `Error: ${label} item ${i} has ${value[i].length} characters; the limit is ${MAX_STRING_UNITS.toLocaleString('en-US')}.`
                }
            }
            counter.total += unitsOf(value as string[])
            return null
        }
    }
}

/**
 * Validates one write call. Only own keys are read, each looked up in the tool's allow-list, so `__proto__` and
 * `constructor` are refused as unknown keys. A known key holding `undefined` counts as absent; an unknown key is
 * refused whatever it holds. The caps bound new input only, never stored data. Never throws.
 */
export function parseWriteArgs(tool: string, args: unknown): ParseResult {
    try {
        return parseWriteArgsUnchecked(tool, args)
    } catch (error) {
        const reason = error instanceof Error ? error.message : String(error)
        return fail(`Error: the call could not be checked: ${reason}`)
    }
}

function parseWriteArgsUnchecked(tool: string, args: unknown): ParseResult {
    const rule = RULES.get(tool)
    if (!rule) {
        return fail(`Error: ${quoted(tool)} is not a write tool.`)
    }
    const notObject = checkArgsObject(args)
    if (notObject) {
        return fail(notObject)
    }
    const input = args as Record<string, unknown>
    const out: Record<string, unknown> = {}
    const counter: Counter = { total: 0 }
    for (const key of Object.keys(input)) {
        const kind = rule.top.get(key)
        if (kind === undefined) {
            return fail(`Error: unknown argument ${quoted(key)} for ${tool}.`)
        }
        const value = input[key]
        if (value === undefined) {
            continue
        }
        if (rule.data && key === 'data') {
            const data = parseData(rule.data, value, counter)
            if (typeof data === 'string') {
                return fail(data)
            }
            out.data = data
            continue
        }
        const problem = checkValue(`"${key}"`, kind, value, counter)
        if (problem) {
            return fail(problem)
        }
        out[key] = value
    }
    for (const key of rule.required) {
        if (out[key] === undefined) {
            return fail(`Error: "${key}" is required for ${tool}.`)
        }
    }
    if (typeof out.type === 'string' && !(REGEX_STAGES as readonly string[]).includes(out.type)) {
        return fail(`Error: "type" must be one of ${REGEX_STAGES.join(', ')}.`)
    }
    if (out.create === true && (out.name === '')) {
        return fail('Error: "name" must not be empty when "create" is true.')
    }
    if (counter.total > MAX_TOTAL_UNITS) {
        return fail(`Error: the call carries ${counter.total.toLocaleString('en-US')} characters in total; the limit is ${MAX_TOTAL_UNITS.toLocaleString('en-US')}.`)
    }
    return { ok: true, args: out as WriteArgs }
}

function parseData(rule: { fields: readonly string[], spec: FieldSpec }, value: unknown, counter: Counter): InfoData | string {
    if (!isPlainObject(value)) {
        return 'Error: "data" must be a JSON object.'
    }
    const data: Record<string, unknown> = {}
    for (const key of Object.keys(value)) {
        if (key === 'lowLevelAccess') {
            return 'Error: lowLevelAccess cannot be changed through this tool; the user changes it in the module settings.'
        }
        const kind = rule.spec.get(key)
        if (kind === undefined) {
            return `Error: unknown field ${quoted(key)} in "data".`
        }
        const field = value[key]
        if (field === undefined) {
            continue
        }
        const problem = checkValue(`"data.${key}"`, kind, field, counter)
        if (problem) {
            return problem
        }
        data[key] = field
    }
    if (Object.keys(data).length === 0) {
        return 'Error: "data" must set at least one field.'
    }
    return data as InfoData
}

/** The stored fields a regex merge looks at. */
export type RegexParts = { in: string, flag?: string, ableFlag?: boolean }

/**
 * Whether the pattern that would be stored compiles. Run on the merged entry (the call's values over the stored
 * ones), and only when the call sets `in`, `flag` or `ableFlag` or creates the entry, so an unrelated edit of an
 * entry with an old bad pattern is not blocked. `cbsFirst` and `emptyFind` pass. A refusal caused by the stored
 * pattern names that pattern.
 */
export function regexMergeProblem(stored: RegexParts | null, args: Pick<WriteArgs, 'in' | 'flag' | 'ableFlag' | 'create'>): string | null {
    const touches = args.create === true || args.in !== undefined || args.flag !== undefined || args.ableFlag !== undefined
    if (!touches) {
        return null
    }
    const merged: RegexParts = {
        in: args.in ?? stored?.in ?? '',
        flag: args.flag ?? stored?.flag ?? '',
        ableFlag: args.ableFlag ?? stored?.ableFlag ?? true,
    }
    const found = regexProblems(merged)
    if (found.invalid === null) {
        return null
    }
    const source = args.in === undefined ? 'The stored pattern' : 'The pattern'
    return `Error: ${source} ${quoted(merged.in)} does not compile with the flags in effect: ${found.invalid}`
}

export type AddressOptions = {
    name: string
    index?: number
    create?: boolean
    newName?: string
    /** Whether the tool can add an entry; shapes the not-found text. */
    canCreate: boolean
}

export type Address = { ok: true, kind: 'existing', index: number } | { ok: true, kind: 'create' } | { ok: false, error: string }

/** The display name of a lorebook entry. Throws for an unnamed entry whose content is null or undefined; `addressEntry` treats that entry as unmatchable. */
export function loreDisplayName(entry: { comment?: string, content: string }): string {
    return entry.comment || 'Unnamed ' + pickHashRand(5515, entry.content)
}

export function regexDisplayName(script: { comment?: string, in: string, out: string }): string {
    return script.comment || 'Unnamed ' + pickHashRand(5515, script.in + script.out)
}

export function assetDisplayName(asset: readonly string[]): string {
    return asset[0] || 'Unnamed ' + pickHashRand(5515, asset[1] + asset[2])
}

/** `JSON.stringify(entry)`: any change to the stored entry changes it. */
export function entryFingerprint(entry: unknown): string {
    return JSON.stringify(entry)
}

/**
 * Finds the entry a call addresses. An entry whose display name cannot be computed (a lorebook entry with no
 * content and no comment) never matches and is named by its index in a not-found text, so one malformed entry
 * does not block every call on the list. `label` names the entry kind in the texts ("Lorebook entry").
 */
export function addressEntry<T>(list: readonly T[], displayName: (entry: T) => string, label: string, options: AddressOptions): Address {
    const names: Array<string | null> = list.map((entry) => {
        try {
            return displayName(entry)
        } catch {
            return null
        }
    })
    const matches: number[] = []
    names.forEach((n, i) => { if (n === options.name) matches.push(i) })
    const shown = quoted(options.name)

    if (options.create === true) {
        if (options.index !== undefined || options.newName !== undefined) {
            return { ok: false, error: 'Error: "index" and "newName" cannot be used with "create".' }
        }
        if (options.name === '') {
            return { ok: false, error: 'Error: "name" must not be empty when "create" is true.' }
        }
        if (matches.length > 0) {
            return { ok: false, error: `Error: ${label} ${shown} already exists at index ${matches[0]}; omit create to update it.` }
        }
        return { ok: true, kind: 'create' }
    }

    let target: number
    if (options.index !== undefined) {
        if (options.index >= list.length) {
            return { ok: false, error: `Error: ${label} index ${options.index} does not exist; the list has ${list.length} entries.` }
        }
        if (names[options.index] !== options.name) {
            const there = names[options.index]
            const what = there === null ? 'an entry that could not be read' : quoted(there)
            return { ok: false, error: `Error: ${label} at index ${options.index} is ${what}, not ${shown}.` }
        }
        target = options.index
    } else if (matches.length === 0) {
        const unreadable = names.flatMap((n, i) => (n === null ? [i] : []))
        const note = unreadable.length === 0
            ? ''
            : unreadable.length === 1
                ? ` (the entry at index ${unreadable[0]} could not be read)`
                : ` (the entries at indices ${unreadable.join(', ')} could not be read)`
        const hint = options.canCreate ? '; pass create: true to add one' : ''
        return { ok: false, error: `Error: ${label} with name ${shown} not found${hint}${note}.` }
    } else if (matches.length > 1) {
        return { ok: false, error: `Error: ${matches.length} entries are named ${shown} (indices ${matches.join(', ')}); pass index.` }
    } else {
        target = matches[0]
    }

    if (options.newName !== undefined) {
        const clash = names.findIndex((n, i) => i !== target && n === options.newName)
        if (clash !== -1) {
            return { ok: false, error: `Error: ${label} ${quoted(options.newName)} already exists at index ${clash}; pick another newName.` }
        }
    }
    return { ok: true, kind: 'existing', index: target }
}

export type CharacterKey = { chaId?: string, name?: string }

export type CharacterMatch = { ok: true, index: number } | { ok: false, error: string | null }

/**
 * The character an `id` names: the sole chaId match, else the sole name match. Several matches in either pass
 * are refused with their chaIds listed; `error: null` means nothing matched.
 */
export function matchCharacters(list: readonly CharacterKey[], id: string): CharacterMatch {
    for (const pick of [(c: CharacterKey) => c.chaId === id, (c: CharacterKey) => c.name === id]) {
        const hits: number[] = []
        list.forEach((c, i) => { if (pick(c)) hits.push(i) })
        if (hits.length === 1) {
            return { ok: true, index: hits[0] }
        }
        if (hits.length > 1) {
            const named = hits.map((i) => `${quoted(list[i].name ?? '')} (chaId ${list[i].chaId ?? ''})`).join(', ')
            return { ok: false, error: `Error: Several characters match ${quoted(id)}: ${named}. Use the chaId.` }
        }
    }
    return { ok: false, error: null }
}

export type AssetHolder = {
    desc?: string
    firstMessage?: string
    alternateGreetings?: string[]
    backgroundHTML?: string
    replaceGlobalNote?: string
    systemPrompt?: string
    postHistoryInstructions?: string
    globalLore?: Array<{ content?: string }>
    customscript?: Array<{ out?: string }>
}

const ASSET_TAG_PATTERN = `\\{\\{(?:${ASSET_TAGS.join('|')})::(.*?)\\}\\}`

function mentions(text: unknown, assetName: string): boolean {
    if (typeof text !== 'string' || text.length === 0) {
        return false
    }
    const wanted = assetName.toLowerCase()
    for (const match of text.matchAll(new RegExp(ASSET_TAG_PATTERN, 'gis'))) {
        if (match[1].toLowerCase() === wanted) {
            return true
        }
    }
    return false
}

/** The character fields that name the asset in a `{{tag::name}}` form (names compared case-insensitively). Chats are not scanned. */
export function assetReferences(char: AssetHolder, assetName: string): string[] {
    const found: string[] = []
    for (const field of ['desc', 'firstMessage', 'backgroundHTML', 'replaceGlobalNote', 'systemPrompt', 'postHistoryInstructions'] as const) {
        if (mentions(char[field], assetName)) {
            found.push(field)
        }
    }
    char.alternateGreetings?.forEach((text, i) => { if (mentions(text, assetName)) found.push(`alternateGreetings[${i}]`) })
    char.globalLore?.forEach((entry, i) => { if (mentions(entry?.content, assetName)) found.push(`globalLore[${i}].content`) })
    char.customscript?.forEach((script, i) => { if (mentions(script?.out, assetName)) found.push(`customscript[${i}].out`) })
    return found
}

/** The sentence a delete-asset success text appends. */
export function assetReferenceNote(references: readonly string[]): string {
    const where = references.length === 0
        ? 'No references to it were found in the character fields.'
        : `It is still referenced in: ${references.join(', ')}.`
    return `${where} Chat messages were not checked.`
}
