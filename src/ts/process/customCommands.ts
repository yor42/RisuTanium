/**
 * Custom slash commands: stored as data in `DBState.db.slashCommands`, never as code.
 *
 * Format v1. The field is an array of records
 * `{v: 1, id?, name, expansion, description?, surfaces?}`:
 * - `name`: `^[a-z][a-z0-9_-]{0,31}$`, not a built-in name or alias on any surface, unique case-insensitively.
 * - `expansion`: 1 to 2000 characters. Text that starts with `/` (after leading spaces) is a command expansion, a
 *   `|`-separated command line; any other text is a text expansion that is posted as a message. The kind is read from
 *   the stored text, so a substituted value never changes it.
 * - `description`: at most 120 characters; read only when it is a string.
 * - `surfaces`: reserved. Absent means chat; `['utility']` is kept but inactive on the chat surface.
 * - `id`: written on add and kept as stored; nothing in v1 reads it, and the editor keys rows by position. A writer
 *   finds its record by object identity in the live list.
 *
 * Slots in an expansion: `{{arg}}` is everything typed after the name, `{{arg1}}` to `{{arg9}}` are the single
 * words of it, cut as `cutSlashArgs` cuts them. A missing word is empty. Values are filled in one pass and never
 * scanned again.
 *
 * Nothing here throws on stored data of any shape. A record this version cannot read, and a container that is not an
 * array, are kept as stored: lookup skips them, and the writers copy every other entry through untouched. This module
 * imports no UI or app code.
 */
import { v4 as uuidv4 } from 'uuid'
import { BUILTIN_COMMANDS, cutSlashArgs, findCommand, splitCommandLine } from './commandRegistry'

export type CustomSurface = 'chat' | 'utility'

export interface CustomCommandRecord {
    v: 1
    id?: string
    name: string
    expansion: string
    description?: string
    surfaces?: CustomSurface[]
}

export const MAX_CUSTOM_COMMANDS = 100
export const MAX_NAME_LENGTH = 32
export const MAX_EXPANSION_LENGTH = 2000
export const MAX_DESCRIPTION_LENGTH = 120

const NAME_PATTERN = /^[a-z][a-z0-9_-]{0,31}$/

/** Every name and alias of a built-in on every surface, so a custom never takes one, `compact` and `skill` included. */
export const BUILTIN_NAMES: ReadonlySet<string> = new Set(BUILTIN_COMMANDS.flatMap((entry) => entry.names))

export type CustomKind = 'text' | 'command'

export type CustomBadge = 'unreadable' | 'invalid' | 'shadowed' | 'duplicate' | 'utility' | null

export interface CustomView {
    /** The stored entry itself, whatever it is. */
    raw: unknown
    index: number
    /** `v === 1` with a string `name` and `expansion`. */
    readable: boolean
    /** Readable, with a valid name and expansion. */
    valid: boolean
    /** Valid, chat-active, not shadowed by a built-in and not a later duplicate. */
    active: boolean
    name: string | null
    expansion: string | null
    description: string | null
    kind: CustomKind | null
    badge: CustomBadge
}

export interface ActiveCustom {
    name: string
    expansion: string
    description: string | null
    kind: CustomKind
}

export type FieldIssue =
    | 'nameFormat'
    | 'nameBuiltin'
    | 'nameTaken'
    | 'expansionEmpty'
    | 'expansionLong'
    | 'expansionSlotInName'
    | 'expansionEmptySegment'
    | 'descriptionLong'

export interface EditFields {
    name: string
    expansion: string
    description: string
}

export type WriteResult =
    | { ok: true, list: unknown[] }
    | { ok: false, reason: 'container' | 'changed' | 'unreadable' | 'limit' }
    | { ok: false, reason: 'invalid', issues: FieldIssue[] }

function isObject(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function kindOf(expansion: string): CustomKind {
    return expansion.trimStart().startsWith('/') ? 'command' : 'text'
}

/**
 * The end of the command-name token of a segment: after an optional `/`, the first run of characters up to a space,
 * which is the cut `commandParser` makes. `/send\n{{arg}}` therefore has a name token holding `{{arg}}`.
 */
function nameTokenEnd(segment: string): number {
    let at = segment.startsWith('/') ? 1 : 0
    while (segment[at] === ' ') {
        at++
    }
    const space = segment.indexOf(' ', at)
    return space === -1 ? segment.length : space
}

/** Name and expansion rules that need no other record. The first issue of each field wins. */
function ownIssues(name: string, expansion: string): FieldIssue[] {
    const issues: FieldIssue[] = []
    if (!NAME_PATTERN.test(name)) {
        issues.push('nameFormat')
    }
    if (expansion.trim() === '') {
        issues.push('expansionEmpty')
    }
    else if (expansion.length > MAX_EXPANSION_LENGTH) {
        issues.push('expansionLong')
    }
    else if (kindOf(expansion) === 'command') {
        for (const segment of splitCommandLine(expansion)) {
            const text = segment.text.trim()
            if (text === '') {
                issues.push('expansionEmptySegment')
                break
            }
            if (text.slice(0, nameTokenEnd(text)).includes('{{')) {
                issues.push('expansionSlotInName')
                break
            }
        }
    }
    return issues
}

function nameOfEntry(entry: unknown): string | null {
    return isObject(entry) && typeof entry.name === 'string' ? entry.name : null
}

/**
 * Every issue the editor reports for `fields` against the stored `list`, with `self` (the entry being edited, compared
 * by identity) left out of the uniqueness check. Uniqueness runs against every object entry that has a string name,
 * unreadable ones included, case-insensitively.
 */
export function validate(fields: EditFields, list: unknown, self: unknown = null): FieldIssue[] {
    const issues = ownIssues(fields.name, fields.expansion)
    if (fields.description.length > MAX_DESCRIPTION_LENGTH) {
        issues.push('descriptionLong')
    }
    if (!issues.includes('nameFormat')) {
        if (BUILTIN_NAMES.has(fields.name)) {
            issues.push('nameBuiltin')
        }
        else if (Array.isArray(list)) {
            const wanted = fields.name.toLowerCase()
            if (list.some((entry) => entry !== self && nameOfEntry(entry)?.toLowerCase() === wanted)) {
                issues.push('nameTaken')
            }
        }
    }
    return issues
}

function surfacesOf(raw: Record<string, unknown>): readonly unknown[] | null {
    return Array.isArray(raw.surfaces) ? raw.surfaces : null
}

/**
 * Reads the stored value into one view per entry, in stored order. A value that is not an array holds no customs.
 * Badge order: unreadable, invalid, shadowed, duplicate, utility-only. The first valid record of a name owns it.
 */
export function readCustoms(stored: unknown): CustomView[] {
    if (!Array.isArray(stored)) {
        return []
    }
    const owned = new Set<string>()
    const views: CustomView[] = []
    stored.forEach((raw: unknown, index) => {
        const base: CustomView = { raw, index, readable: false, valid: false, active: false, name: null, expansion: null, description: null, kind: null, badge: 'unreadable' }
        if (!isObject(raw) || raw.v !== 1 || typeof raw.name !== 'string' || typeof raw.expansion !== 'string') {
            views.push(base)
            return
        }
        const name = raw.name
        const expansion = raw.expansion
        const description = typeof raw.description === 'string' ? raw.description : null
        const readable: CustomView = { ...base, readable: true, name, expansion, description, kind: kindOf(expansion), badge: null }
        if (ownIssues(name, expansion).length > 0) {
            views.push({ ...readable, badge: 'invalid' })
            return
        }
        const lower = name.toLowerCase()
        const valid: CustomView = { ...readable, valid: true }
        if (BUILTIN_NAMES.has(name)) {
            views.push({ ...valid, badge: 'shadowed' })
            return
        }
        if (owned.has(lower)) {
            views.push({ ...valid, badge: 'duplicate' })
            return
        }
        owned.add(lower)
        const surfaces = surfacesOf(raw)
        if (surfaces !== null && !surfaces.includes('chat')) {
            views.push({ ...valid, badge: 'utility' })
            return
        }
        views.push({ ...valid, active: true })
    })
    return views
}

/** The active customs of a surface in stored order. Utility customs are reserved, so that surface has none. */
export function activeCustoms(stored: unknown, surface: CustomSurface): CustomView[] {
    if (surface === 'utility') {
        return []
    }
    return readCustoms(stored).filter((view) => view.active)
}

/**
 * The active custom a typed name runs, or null. Only a slashed name matches, so no slashless line changes meaning. The
 * comparison ignores case; a built-in is matched before this is asked, and a custom named like one is never active.
 */
export function findActiveCustom(stored: unknown, name: string | undefined, slashed: boolean): ActiveCustom | null {
    if (!slashed || name === undefined || !Array.isArray(stored)) {
        return null
    }
    const wanted = name.toLowerCase()
    for (const view of readCustoms(stored)) {
        if (view.active && view.name !== null && view.expansion !== null && view.kind !== null && view.name.toLowerCase() === wanted) {
            return { name: view.name, expansion: view.expansion, description: view.description, kind: view.kind }
        }
    }
    return null
}

/** Fills the slots of `text` from the argument text typed after the custom's name, in one pass. */
export function fillSlots(text: string, rawArg: string): string {
    const whole = rawArg.trimStart()
    let words: string[] | null = null
    return text.replace(/\{\{arg([1-9])?\}\}/g, (_match, digit: string | undefined) => {
        if (digit === undefined) {
            return whole
        }
        words ??= cutSlashArgs(rawArg)
        return words[Number(digit) - 1] ?? ''
    })
}

/**
 * Fills the slots of one trimmed segment of a command expansion, leaving its command-name token as stored: slots
 * belong to the argument, and a value never renames the command.
 */
export function fillSegment(segment: string, rawArg: string): string {
    const end = nameTokenEnd(segment)
    return segment.slice(0, end) + fillSlots(segment.slice(end), rawArg)
}

function indexOfLive(list: readonly unknown[], entry: unknown): number {
    for (let at = 0; at < list.length; at++) {
        if (list[at] === entry) {
            return at
        }
    }
    return -1
}

function liveList(stored: unknown): unknown[] | null {
    if (stored === undefined) {
        return []
    }
    return Array.isArray(stored) ? stored : null
}

function newId(): string {
    return uuidv4()
}

/** The new list with `fields` appended as a record, or the refusal. */
export function addCustom(stored: unknown, fields: EditFields): WriteResult {
    const list = liveList(stored)
    if (list === null) {
        return { ok: false, reason: 'container' }
    }
    if (list.length >= MAX_CUSTOM_COMMANDS) {
        return { ok: false, reason: 'limit' }
    }
    const issues = validate(fields, list)
    if (issues.length > 0) {
        return { ok: false, reason: 'invalid', issues }
    }
    const record: CustomCommandRecord = { v: 1, id: newId(), name: fields.name, expansion: fields.expansion }
    if (fields.description !== '') {
        record.description = fields.description
    }
    return { ok: true, list: [...list, record] }
}

/**
 * Replaces the readable `entry` (the live element, never a copy) with its own keys, the new `name` and `expansion`,
 * and the description rule: a filled field sets it; an empty one removes a string or absent description and keeps
 * a stored value that is not a string.
 */
export function editCustom(stored: unknown, entry: unknown, fields: EditFields): WriteResult {
    const list = liveList(stored)
    if (list === null) {
        return { ok: false, reason: 'container' }
    }
    const at = indexOfLive(list, entry)
    if (at < 0) {
        return { ok: false, reason: 'changed' }
    }
    if (!isObject(entry) || entry.v !== 1 || typeof entry.name !== 'string' || typeof entry.expansion !== 'string') {
        return { ok: false, reason: 'unreadable' }
    }
    const issues = validate(fields, list, entry)
    if (issues.length > 0) {
        return { ok: false, reason: 'invalid', issues }
    }
    const next: Record<string, unknown> = { ...entry, name: fields.name, expansion: fields.expansion }
    if (fields.description !== '') {
        next.description = fields.description
    }
    else if (typeof entry.description === 'string') {
        delete next.description
    }
    return { ok: true, list: [...list.slice(0, at), next, ...list.slice(at + 1)] }
}

/** Writes only `name` of an object entry this version cannot read; nothing else of it is touched. */
export function renameUnreadable(stored: unknown, entry: unknown, name: string): WriteResult {
    const list = liveList(stored)
    if (list === null) {
        return { ok: false, reason: 'container' }
    }
    const at = indexOfLive(list, entry)
    if (at < 0) {
        return { ok: false, reason: 'changed' }
    }
    if (!isObject(entry)) {
        return { ok: false, reason: 'unreadable' }
    }
    const issues = validate({ name, expansion: 'x', description: '' }, list, entry).filter((issue) => issue === 'nameFormat' || issue === 'nameBuiltin' || issue === 'nameTaken')
    if (issues.length > 0) {
        return { ok: false, reason: 'invalid', issues }
    }
    return { ok: true, list: [...list.slice(0, at), { ...entry, name }, ...list.slice(at + 1)] }
}

/** The new list without `entry` (the live element), whatever it is. */
export function removeCustom(stored: unknown, entry: unknown): WriteResult {
    const list = liveList(stored)
    if (list === null) {
        return { ok: false, reason: 'container' }
    }
    const at = indexOfLive(list, entry)
    if (at < 0) {
        return { ok: false, reason: 'changed' }
    }
    return { ok: true, list: [...list.slice(0, at), ...list.slice(at + 1)] }
}

/**
 * What the composer sends in place of `draft` when it is exactly one segment naming an active text custom, or null.
 * The result is the filled text; the composer sends it as a message and never reads it as a command.
 */
export function composerTextExpansion(draft:string, stored:unknown):string | null {
    if(splitCommandLine(draft).length !== 1){
        return null
    }
    const text = draft.trim()
    const slashed = text.startsWith('/')
    const body = slashed ? text.slice(1) : text
    const name = body.split(' ').find((token) => token !== '')
    if(name === undefined || findCommand(name, 'chat', slashed) !== null){
        return null
    }
    const custom = findActiveCustom(stored, name, slashed)
    return custom !== null && custom.kind === 'text' ? fillSlots(custom.expansion, body.slice(body.indexOf(name) + name.length)) : null
}
