import { language } from 'src/lang'
import {
    BUILT_IN_TOOL_NAMES,
    SCRIPT_KEY_PATTERN,
    SCRIPT_LIMITS,
    SCRIPT_NAME_PATTERN,
    forbiddenCharIn,
    type Script,
    type ScriptDraft,
    type ScriptInput,
    type ScriptParamType,
} from 'src/ts/process/utility/workspace/scriptRecords'
import { formatBytes } from './workspaceFiles'

/**
 * Pure helpers of the Scripts section: the form draft, its live checks, what the approval panel shows and how line breaks
 * and hidden characters are handled. Nothing here reads or writes storage.
 */

/** Every character that renders blank, or not at all, in a text node: the stored-script character class plus the invisible
 * Default_Ignorable characters and the braille blank. Tab and line feed are ordinary text. */
const INVISIBLE = /(?![\t\n])[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\p{Cs}\p{Default_Ignorable_Code_Point}\u2800]/gu

/** The class `forbiddenCharIn` matches, with the global flag so every occurrence can be removed. */
const FORBIDDEN = /(?![\t\n\r])[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\p{Cs}]/gu

const BOM = '\uFEFF'

const encoder = new TextEncoder()

function hex(character: string): string {
    const point = character.codePointAt(0) as number
    return point.toString(16).toUpperCase().padStart(4, '0')
}

function token(character: string): string {
    return `\\u{${hex(character)}}`
}

function points(text: string): number {
    return Array.from(text).length
}

function byteLength(text: string): number {
    return encoder.encode(text).length
}

/**
 * The text the approval panel shows for one stored string. A CRLF pair is one plain line break. A lone carriage return is a
 * line end for Lua but renders as a space, so it is shown as the token `\u{000D}` followed by a real line break: the user
 * sees the line Lua runs. Every other invisible character is shown as `\u{XXXX}`.
 */
export function visibleText(text: string): string {
    return text
        .replace(/\r\n/g, '\n')
        .replace(/\r/g, `${token('\r')}\n`)
        .replace(INVISIBLE, token)
}

/**
 * Turns every line end Lua sees into one line feed, left to right as Lua reads them: CRLF, LF then CR, or a lone CR each
 * become one `\n`. The line structure Lua runs is kept exactly.
 */
export function normalizeBreaks(text: string): string {
    return text.replace(/\r\n|\n\r|\r/g, '\n')
}

/** Removes every character `forbiddenCharIn` matches. Tab, line feed and carriage return stay. */
export function stripHidden(text: string): string {
    return text.replace(FORBIDDEN, '')
}

// ---- the draft ----

export interface DraftParam {
    key: string
    type: ScriptParamType
    description: string
    required: boolean
}

export interface Draft {
    name: string
    description: string
    params: DraftParam[]
    source: string
    /** The edited entry stored a `required` key, even an empty one: it is written back so an unchanged edit stays unchanged. */
    hadRequired: boolean
}

export function emptyDraft(): Draft {
    return { name: '', description: '', params: [], source: '', hadRequired: false }
}

/** The draft of a stored entry, built from the `readScripts` copy: the stored text is kept as it is. */
export function draftFromScript(script: Script): Draft {
    const required = script.input.required
    return {
        name: script.name,
        description: script.description,
        params: Object.entries(script.input.properties).map(([key, property]) => ({
            key,
            type: property.type,
            description: property.description ?? '',
            required: required?.includes(key) ?? false,
        })),
        source: script.source,
        hadRequired: Object.hasOwn(script.input, 'required'),
    }
}

function withoutLeadingBom(source: string): string {
    return source.startsWith(BOM) ? source.slice(1) : source
}

/** The stored-shape fields a mutator takes. Trims the name and parameter keys only and drops one leading BOM of the source. */
export function draftToScriptDraft(draft: Draft): ScriptDraft {
    const properties = {} as ScriptInput['properties']
    const required: string[] = []
    for (const param of draft.params) {
        const key = param.key.trim()
        const property: { type: ScriptParamType, description?: string } = { type: param.type }
        if (param.description !== '') {
            property.description = param.description
        }
        // An own data key also for `__proto__`, so a refused key is judged by the cleaner and never silently dropped.
        Object.defineProperty(properties, key, { value: property, enumerable: true, writable: true, configurable: true })
        if (param.required) {
            required.push(key)
        }
    }
    const input: ScriptInput = { type: 'object', properties }
    if (required.length > 0 || draft.hadRequired) {
        input.required = required
    }
    return { name: draft.name.trim(), description: draft.description, input, source: withoutLeadingBom(draft.source) }
}

/** Field ids of `draftProblems`: `name`, `description`, `params`, `param.<i>.key`, `param.<i>.description`, `source`, `schema`. */
export type DraftProblems = Record<string, string>

/** The field problems of a draft, mirroring the write checks of `cleanScriptDraft`; the mutator stays authoritative. */
export function draftProblems(draft: Draft): DraftProblems {
    const text = language.utility.scripts
    const problems: DraftProblems = {}
    const built = draftToScriptDraft(draft)
    if (!SCRIPT_NAME_PATTERN.test(built.name)) {
        problems.name = text.problem.name
    } else if (BUILT_IN_TOOL_NAMES.has(built.name)) {
        problems.name = text.problem.nameReserved
    }
    const description = built.description
    if (forbiddenCharIn(description)) {
        problems.description = text.problem.characters
    } else if (points(description) < 1 || points(description) > SCRIPT_LIMITS.descriptionWritePoints) {
        problems.description = text.problem.description(SCRIPT_LIMITS.descriptionWritePoints)
    }
    if (draft.params.length > SCRIPT_LIMITS.propertiesWrite) {
        problems.params = text.problem.tooManyParams(SCRIPT_LIMITS.propertiesWrite)
    }
    const seen = new Set<string>()
    draft.params.forEach((param, index) => {
        const key = param.key.trim()
        if (key === '__proto__') {
            problems[`param.${index}.key`] = text.problem.paramReserved
        } else if (!SCRIPT_KEY_PATTERN.test(key)) {
            problems[`param.${index}.key`] = text.problem.paramName
        } else if (seen.has(key)) {
            problems[`param.${index}.key`] = text.problem.paramDuplicate
        }
        seen.add(key)
        if (param.description !== '') {
            if (forbiddenCharIn(param.description)) {
                problems[`param.${index}.description`] = text.problem.characters
            } else if (points(param.description) > SCRIPT_LIMITS.paramDescriptionWritePoints) {
                problems[`param.${index}.description`] = text.problem.paramDescription(SCRIPT_LIMITS.paramDescriptionWritePoints)
            }
        }
    })
    if (forbiddenCharIn(built.source)) {
        problems.source = text.problem.characters
    } else if (byteLength(built.source) < 1 || byteLength(built.source) > SCRIPT_LIMITS.sourceWriteBytes) {
        problems.source = text.problem.source(formatBytes(SCRIPT_LIMITS.sourceWriteBytes))
    }
    if (byteLength(JSON.stringify(built.input)) > SCRIPT_LIMITS.schemaWriteBytes) {
        problems.schema = text.problem.schemaTooLarge
    }
    return problems
}

/** Whether two drafts hold the same text, parameters (in order) and flags. */
export function draftsEqual(a: Draft, b: Draft): boolean {
    return a.name === b.name && a.description === b.description && a.source === b.source && a.hadRequired === b.hadRequired
        && a.params.length === b.params.length
        && a.params.every((param, index) => {
            const other = b.params[index]
            return param.key === other.key && param.type === other.type && param.description === other.description
                && param.required === other.required
        })
}

export interface SourceSpace {
    /** UTF-8 bytes of the source as it would be stored, after the one leading BOM is dropped. */
    used: number
    max: number
    left: number
    over: number
}

export function sourceSpace(source: string): SourceSpace {
    const used = byteLength(withoutLeadingBom(source))
    const max = SCRIPT_LIMITS.sourceWriteBytes
    return { used, max, left: Math.max(0, max - used), over: Math.max(0, used - max) }
}

// ---- hidden characters ----

export function stripHiddenDraft(draft: Draft): Draft {
    return {
        name: stripHidden(draft.name),
        description: stripHidden(draft.description),
        params: draft.params.map(param => ({ ...param, key: stripHidden(param.key), description: stripHidden(param.description) })),
        source: stripHidden(draft.source),
        hadRequired: draft.hadRequired,
    }
}

/** Whether a field a save would write holds a character the stored-script rule refuses (one leading source BOM is dropped on save). */
export function draftHasHidden(draft: Draft): boolean {
    return forbiddenCharIn(draft.name) || forbiddenCharIn(draft.description) || forbiddenCharIn(withoutLeadingBom(draft.source))
        || draft.params.some(param => forbiddenCharIn(param.key) || forbiddenCharIn(param.description))
}

export type DraftField =
    | { field: 'name' | 'description' | 'source' }
    | { field: 'param-key' | 'param-description', index: number }

export interface HiddenFound {
    where: DraftField
    /** `U+XXXX` */
    code: string
}

/** Each distinct forbidden code point of each field of a draft, in field order. The one leading source BOM a save drops is not listed. */
export function hiddenIn(draft: Draft): HiddenFound[] {
    const found: HiddenFound[] = []
    const scan = (where: DraftField, value: string) => {
        const seen = new Set<string>()
        for (const character of value) {
            if (forbiddenCharIn(character) && !seen.has(character)) {
                seen.add(character)
                found.push({ where, code: `U+${hex(character)}` })
            }
        }
    }
    scan({ field: 'name' }, draft.name)
    scan({ field: 'description' }, draft.description)
    draft.params.forEach((param, index) => {
        scan({ field: 'param-key', index }, param.key)
        scan({ field: 'param-description', index }, param.description)
    })
    scan({ field: 'source' }, withoutLeadingBom(draft.source))
    return found
}

// ---- stored carriage returns ----

export type CrField =
    | { field: 'description' | 'source' }
    | { field: 'param-description', index: number }

/** The fields whose text holds a carriage return: a textarea cannot keep one, so they are not editable as they are. */
export function draftCrFields(draft: Draft): CrField[] {
    const fields: CrField[] = []
    if (draft.description.includes('\r')) {
        fields.push({ field: 'description' })
    }
    draft.params.forEach((param, index) => {
        if (param.description.includes('\r')) {
            fields.push({ field: 'param-description', index })
        }
    })
    if (draft.source.includes('\r')) {
        fields.push({ field: 'source' })
    }
    return fields
}

/** The draft with every line end turned into a line feed, in the fields `draftCrFields` lists only. */
export function normalizeBreaksDraft(draft: Draft): Draft {
    return {
        ...draft,
        description: normalizeBreaks(draft.description),
        params: draft.params.map(param => ({ ...param, description: normalizeBreaks(param.description) })),
        source: normalizeBreaks(draft.source),
    }
}
