/**
 * An Iris suggestion that edits one list of the open character: the model's arguments are parsed, then read against the
 * stored rows into one frozen proposal that the card shows and Apply writes. Nothing here writes. Loaded only by dynamic
 * import, so the Studio list-op graph stays out of the static Iris and MCP graph. From irisProposal.ts only types may be
 * imported: its module-private counter and its tests' mocks are not this module's.
 */
import { v4 as uuidv4 } from 'uuid'
import { language } from 'src/lang'
import { fillLang } from 'src/lang/fill'
import type { character } from '../storage/database.svelte'
import { createLiveReader, isRestrictedCharacter } from '../studio/edit/studioSetters'
import { displayParentKeys, folderDeleteCounts, isFolderRow, isLoreRow, trackedOf } from '../studio/edit/loreListModel'
import { classifyRegexList, classifyRegexRow, REGEX_STAGES } from '../studio/edit/regexEntry'
import { regexProblems } from '../studio/edit/regexCheck'
import { regexTwinCount } from '../studio/edit/regexListOps'
import { canonicalJson } from '../studio/history/objectListOps'
import type { LiveReader } from '../studio/history/historyModel'
import { splitLoreKeys } from '../process/loreKeys'
import { loreReadName, regexReadName } from './irisReadNames'
import { escapeForApproval, clipMiddle } from '../process/mcp/risuaccess/writeApproval'
import { IRIS_MAX_CHARS, irisBucketKey } from './irisDialogue'
import { irisIdNamesTarget } from './irisTarget'
import { linksAdded, mergeLinks, type LinkWarning } from './irisLinks'
import {
    drawFolderKeys,
    folderKeyHolder,
    planGreetings,
    planLore,
    planRegex,
    type GreetingPlanChange,
    type LorePlanChange,
    type PlanFailure,
    type RegexPlanChange,
    type RowPlanStep,
} from './irisListPlan'
import type {
    IrisGreetingChange,
    IrisGreetingProposal,
    IrisListCardRow,
    IrisListCardSetting,
    IrisListName,
    IrisListOp,
    IrisListPosition,
    IrisListProposal,
    IrisListSize,
    IrisLoreBefore,
    IrisLoreChange,
    IrisLoreDest,
    IrisLoreField,
    IrisLoreProposal,
    IrisLoreSet,
    IrisLoreTarget,
    IrisLoreValues,
    IrisReading,
    IrisRegexBefore,
    IrisRegexChange,
    IrisRegexProposal,
    IrisRegexSet,
    IrisRegexTarget,
    IrisRegexValues,
} from './irisListKind'

/** The most changes one suggestion holds. */
export const IRIS_LIST_MAX_CHANGES = 10
/** A proposed name is one line of at most this many characters (the same limit as the field proposal's name). */
export const IRIS_LIST_NAME_MAX = 200
/** The most characters, counted as the card renders them, that one regex suggestion shows without a way to collapse them. */
export const IRIS_REGEX_SHOWN_MAX = 100_000
/** The most code points of a stored name that leave the card in a note, a settled message or a tool result. */
export const IRIS_NOTE_NAME_POINTS = 60
/** The most code points the card's row header shows of a name. */
export const IRIS_HEADER_NAME_POINTS = 200
export const IRIS_READ_LORE_MAX = 20

export type Refusal = { ok: false, error: string }

/** The `folder` argument of an add, an addFolder or a move: the top level, a read index, or an earlier addFolder (by its position in the suggestion). */
export type ParsedLoreDest = { kind: 'top' } | { kind: 'index', index: number } | { kind: 'created', change: number }
export type LoreOpName = IrisListOp | 'addFolder'
export type ParsedLoreChange = {
    op: LoreOpName
    index: number | null
    name: string | null
    before: number | null
    set: IrisLoreSet
    keys: readonly string[] | null
    secondaryKeys: readonly string[] | null
    ref: string | null
    /** Null when the argument was absent. */
    folder: ParsedLoreDest | null
}
export type ParsedRegexChange = { op: IrisListOp, index: number | null, name: string | null, before: number | null, set: IrisRegexSet }
export type ParsedGreetingChange = { op: IrisListOp, index: number | null, before: number | null, text: string | null }

export type ParsedList =
    | { list: 'globalLore', changes: readonly ParsedLoreChange[] }
    | { list: 'customscript', changes: readonly ParsedRegexChange[] }
    | { list: 'alternateGreetings', changes: readonly ParsedGreetingChange[] }

let listSeq = 0

type Dict = Record<string, unknown>

function isRecord(value: unknown): value is Dict {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function refuse(error: string): Refusal {
    return { ok: false, error }
}

function deepFreeze<T extends object>(value: T): T {
    for (const inner of Object.values(value)) {
        if (typeof inner === 'object' && inner !== null && !Object.isFrozen(inner)) {
            deepFreeze(inner)
        }
    }
    return Object.freeze(value)
}

function sizeOf(value: string): IrisListSize {
    return { chars: value.length, lines: value === '' ? 0 : value.split('\n').length }
}

// ---------------------------------------------------------------- names

/**
 * A stored name as it may leave the card (a saved note line, a settled message, a tool result): controls and line
 * separators become spaces, bidi controls go, runs of white space collapse, and the result is cut to 60 code points with
 * a trailing ellipsis. An empty result is `fallback`. No line break survives, so a name cannot forge a `[Note]` line.
 */
export function noteName(name: string, fallback: string): string {
    const text = name
        .replace(/[\u0000-\u001F\u007F-\u009F\u2028\u2029]/g, ' ')
        .replace(/[\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069]/g, '')
        .replace(/\s+/g, ' ')
        .trim()
    if (text === '') {
        return fallback
    }
    const points = Array.from(text)
    return points.length <= IRIS_NOTE_NAME_POINTS ? text : `${points.slice(0, IRIS_NOTE_NAME_POINTS).join('')}…`
}

/** The word of a row's operation; a folder operation has its own word (the only place the folder words are read). */
function opWord(op: IrisListOp, folder: boolean): string {
    switch (op) {
        case 'add': return folder ? language.iris.listOpAddFolder : language.iris.listOpAdd
        case 'change': return folder ? language.iris.listOpRenameFolder : language.iris.listOpChange
        case 'delete': return folder ? language.iris.listOpDeleteFolder : language.iris.listOpDelete
        case 'move': return folder ? language.iris.listOpMoveFolder : language.iris.listOpMove
    }
}

function labelFor(op: IrisListOp, name: string, fallback: string, folder = false): string {
    return fillLang(language.iris.listRow, { op: opWord(op, folder), name: noteName(name, fallback) })
}

/** The row header's name: escaped on one line and clipped; the unnamed text when there is no name. */
function headerFor(name: string, fallback: string): string {
    return name === '' ? fallback : clipMiddle(escapeForApproval(name, { singleLine: true }), IRIS_HEADER_NAME_POINTS)
}

export { loreReadName, regexReadName }

/** The name a lore row is listed under: its comment, else its key. Empty when it has neither. */
function loreShownName(row: unknown): string {
    if (!isLoreRow(row)) return ''
    if (typeof row.comment === 'string' && row.comment !== '') return row.comment
    return typeof row.key === 'string' ? row.key : ''
}

function regexShownName(row: unknown): string {
    return isLoreRow(row) && typeof row.comment === 'string' ? row.comment : ''
}

// ---------------------------------------------------------------- parse

/** The arguments of a lorebook change that set an entry's own values, as a new entry takes them. */
export const LORE_VALUE_ARGS: readonly string[] = ['comment', 'keys', 'secondaryKeys', 'content', 'alwaysActive', 'selective', 'insertOrder', 'useRegex']
const LORE_ARGS = ['op', 'index', 'name', 'before', ...LORE_VALUE_ARGS, 'ref', 'folder']
const REGEX_ARGS = ['op', 'index', 'name', 'before', 'comment', 'in', 'out', 'type', 'flags']
const GREETING_ARGS = ['op', 'index', 'before', 'text']
const OPS: readonly IrisListOp[] = ['add', 'change', 'delete', 'move']
const LORE_OPS: readonly LoreOpName[] = [...OPS, 'addFolder']
/** The name a created folder gets for later changes of the same suggestion to refer to it. */
const REF_PATTERN = /^[A-Za-z0-9_-]{1,40}$/

function tooLong(where: string, arg: string): Refusal {
    return refuse(`${where}: "${arg}" is too long to suggest in one step.`)
}

function boundCheck(id: unknown, owner: { chaId: string, name: string }): Refusal | null {
    if (!irisIdNamesTarget(id, owner)) {
        return refuse(`Iris suggests changes only to the open character, ${owner.name}.`)
    }
    return null
}

type Shape<Op extends string> = { op: Op, index: number | null, before: number | null }

function isOneOf<T extends string>(list: readonly T[], value: string): value is T {
    return (list as readonly string[]).includes(value)
}

function readShape<Op extends string>(raw: Dict, where: string, allowed: readonly string[], ops: readonly Op[], needsIndex: boolean): Shape<Op> | Refusal {
    for (const key of Object.keys(raw)) {
        if (!allowed.includes(key)) {
            return refuse(`${where}: "${key}" cannot be set here. The arguments are: ${allowed.join(', ')}.`)
        }
    }
    const op = raw.op
    if (typeof op !== 'string' || !isOneOf(ops, op)) {
        return refuse(`${where}: "op" must be one of ${ops.join(', ')}.`)
    }
    let index: number | null = null
    if (raw.index !== undefined) {
        if (typeof raw.index !== 'number' || !Number.isInteger(raw.index) || raw.index < 0) {
            return refuse(`${where}: "index" must be a whole number, an index as the read tool returned it.`)
        }
        index = raw.index
    }
    const adds = op === 'add' || op === 'addFolder'
    if (adds && index !== null) {
        return refuse(`${where}: an added entry has no "index"; it is appended at the end.`)
    }
    if (!adds && needsIndex && index === null) {
        return refuse(`${where}: "index" is required.`)
    }
    let before: number | null = null
    if (raw.before !== undefined && raw.before !== null) {
        if (op !== 'move') {
            return refuse(`${where}: "before" is only for a move.`)
        }
        if (typeof raw.before !== 'number' || !Number.isInteger(raw.before) || raw.before < 0) {
            return refuse(`${where}: "before" must be a whole number (the index to place it before, as read) or null for last.`)
        }
        before = raw.before
    }
    return { op, index, before }
}

function readName(raw: Dict, where: string, shape: Shape<LoreOpName>): { name: string | null } | Refusal {
    if (shape.op === 'add' || shape.op === 'addFolder') {
        if (raw.name !== undefined) {
            return refuse(`${where}: an added entry has no "name" to check; give "comment" for its name.`)
        }
        return { name: null }
    }
    if (typeof raw.name !== 'string') {
        return refuse(`${where}: "name" is required: the entry's name as the read tool returned it.`)
    }
    return { name: raw.name }
}

function readOneLine(raw: Dict, key: string, where: string): string | undefined | Refusal {
    const value = raw[key]
    if (value === undefined) return undefined
    if (typeof value !== 'string' || /[\r\n]/.test(value) || value.length > IRIS_LIST_NAME_MAX) {
        return refuse(`${where}: "${key}" must be one line of at most ${IRIS_LIST_NAME_MAX} characters.`)
    }
    return value
}

function readText(raw: Dict, key: string, where: string): string | undefined | Refusal {
    const value = raw[key]
    if (value === undefined) return undefined
    if (typeof value !== 'string') {
        return refuse(`${where}: "${key}" must be a string.`)
    }
    return value.length > IRIS_MAX_CHARS ? tooLong(where, key) : value
}

function readKeys(raw: Dict, key: string, where: string): string[] | undefined | Refusal {
    const value = raw[key]
    if (value === undefined) return undefined
    if (!Array.isArray(value) || !value.every((entry) => typeof entry === 'string')) {
        return refuse(`${where}: "${key}" must be an array of strings.`)
    }
    const keys: string[] = value
    return keys.join(',').length > IRIS_MAX_CHARS ? tooLong(where, key) : keys
}

function readBool(raw: Dict, key: string, where: string): boolean | undefined | Refusal {
    const value = raw[key]
    if (value === undefined) return undefined
    return typeof value === 'boolean' ? value : refuse(`${where}: "${key}" must be true or false.`)
}

function isRefusal(value: unknown): value is Refusal {
    return isRecord(value) && value.ok === false
}

/** The `ref` of an addFolder: a short plain name no earlier addFolder of the suggestion used. */
function readRef(raw: Dict, where: string, op: LoreOpName, k: number, seen: Map<string, number>): string | null | Refusal {
    if (raw.ref === undefined) return null
    if (op !== 'addFolder') return refuse(`${where}: "ref" is only for addFolder.`)
    if (typeof raw.ref !== 'string' || !REF_PATTERN.test(raw.ref)) {
        return refuse(`${where}: "ref" must be 1 to 40 letters, digits, "_" or "-".`)
    }
    if (seen.has(raw.ref)) return refuse(`${where}: "ref" ${JSON.stringify(raw.ref)} is already the ref of an earlier addFolder.`)
    seen.set(raw.ref, k)
    return raw.ref
}

/** The `folder` of an add, addFolder or move: null for the top level, a read index, or the ref of an earlier addFolder. */
function readDest(raw: Dict, where: string, op: LoreOpName, seen: ReadonlyMap<string, number>): ParsedLoreDest | null | Refusal {
    const value = raw.folder
    if (value === undefined) return null
    if (op !== 'add' && op !== 'addFolder' && op !== 'move') return refuse(`${where}: "folder" is only for add, addFolder and move.`)
    if (value === null) return { kind: 'top' }
    if (typeof value === 'number') {
        if (!Number.isInteger(value) || value < 0) return refuse(`${where}: "folder" must be a whole number (the index of a folder, as read), the ref of an earlier addFolder, or null for the top level.`)
        return { kind: 'index', index: value }
    }
    if (typeof value === 'string') {
        const change = seen.get(value)
        if (change === undefined) return refuse(`${where}: "folder" ${JSON.stringify(value)} is not the "ref" of an earlier addFolder.`)
        return { kind: 'created', change }
    }
    return refuse(`${where}: "folder" must be a whole number (the index of a folder, as read), the ref of an earlier addFolder, or null for the top level.`)
}

function changeArray(args: unknown, owner: { chaId: string, name: string }): { changes: unknown[] } | Refusal {
    if (!isRecord(args)) {
        return refuse('The arguments must be an object.')
    }
    for (const key of Object.keys(args)) {
        if (key !== 'id' && key !== 'changes') {
            return refuse(`"${key}" cannot be suggested. Give "changes", a list of at most ${IRIS_LIST_MAX_CHANGES} changes.`)
        }
    }
    const bound = boundCheck(args.id, owner)
    if (bound) return bound
    const changes = args.changes
    if (!Array.isArray(changes) || changes.length === 0) {
        return refuse('"changes" must be a list of at least one change.')
    }
    if (changes.length > IRIS_LIST_MAX_CHANGES) {
        return refuse(`A suggestion holds at most ${IRIS_LIST_MAX_CHANGES} changes; split it into several suggestions.`)
    }
    return { changes }
}

/** One lorebook change: its settings, keys, `ref` and `folder`, checked against what its op takes. */
function readLoreChange(raw: Dict, where: string, k: number, shape: Shape<LoreOpName>, name: string | null, refs: Map<string, number>): ParsedLoreChange | Refusal {
    const comment = readOneLine(raw, 'comment', where)
    const content = readText(raw, 'content', where)
    const keys = readKeys(raw, 'keys', where)
    const secondaryKeys = readKeys(raw, 'secondaryKeys', where)
    const alwaysActive = readBool(raw, 'alwaysActive', where)
    const selective = readBool(raw, 'selective', where)
    const useRegex = readBool(raw, 'useRegex', where)
    for (const part of [comment, content, keys, secondaryKeys, alwaysActive, selective, useRegex]) {
        if (isRefusal(part)) return part
    }
    let insertorder: number | undefined
    if (raw.insertOrder !== undefined) {
        if (typeof raw.insertOrder !== 'number' || !Number.isInteger(raw.insertOrder) || raw.insertOrder < 0 || raw.insertOrder > 1000) {
            return refuse(`${where}: "insertOrder" must be a whole number from 0 to 1000.`)
        }
        insertorder = raw.insertOrder
    }
    const folder = readDest(raw, where, shape.op, refs)
    if (isRefusal(folder)) return folder
    const ref = readRef(raw, where, shape.op, k, refs)
    if (isRefusal(ref)) return ref
    const set: IrisLoreSet = {}
    if (typeof comment === 'string') set.comment = comment
    if (Array.isArray(keys)) set.key = keys.join(',')
    if (Array.isArray(secondaryKeys)) set.secondkey = secondaryKeys.join(',')
    if (typeof content === 'string') set.content = content
    if (typeof alwaysActive === 'boolean') set.alwaysActive = alwaysActive
    if (typeof selective === 'boolean') set.selective = selective
    if (insertorder !== undefined) set.insertorder = insertorder
    if (typeof useRegex === 'boolean') set.useRegex = useRegex
    const touched = Object.keys(set).length
    if (shape.op === 'addFolder' && Object.keys(set).some((field) => field !== 'comment')) {
        return refuse(`${where}: an addFolder takes only "comment", "ref" and "folder".`)
    }
    if (shape.op === 'change' && touched === 0) {
        return refuse(`${where}: name at least one setting to change.`)
    }
    if ((shape.op === 'delete' || shape.op === 'move') && touched > 0) {
        return refuse(`${where}: a ${shape.op} takes no settings.`)
    }
    return {
        op: shape.op, index: shape.index, name, before: shape.before, set,
        keys: Array.isArray(keys) ? keys : null, secondaryKeys: Array.isArray(secondaryKeys) ? secondaryKeys : null,
        ref, folder,
    }
}

/**
 * Checks the model's arguments of one list tool. A suggestion with any refused part is refused whole. Everything that
 * needs the stored rows (names, kinds, couplings, the compile of a pattern) is checked by the snapshot.
 */
export function parseListArgs(list: IrisListName, args: unknown, owner: { chaId: string, name: string }): { ok: true, parsed: ParsedList } | Refusal {
    const given = changeArray(args, owner)
    if ('ok' in given) return given
    const out: unknown[] = []
    const refs = new Map<string, number>()
    for (let k = 0; k < given.changes.length; k++) {
        const raw = given.changes[k]
        const where = `Change ${k + 1}`
        if (!isRecord(raw)) {
            return refuse(`${where} must be an object.`)
        }
        const allowed = list === 'globalLore' ? LORE_ARGS : list === 'customscript' ? REGEX_ARGS : GREETING_ARGS
        if (list === 'globalLore') {
            const loreShape = readShape(raw, where, allowed, LORE_OPS, true)
            if ('ok' in loreShape) return loreShape
            const named = readName(raw, where, loreShape)
            if ('ok' in named) return named
            const parsedLore = readLoreChange(raw, where, k, loreShape, named.name, refs)
            if (isRefusal(parsedLore)) return parsedLore
            out.push(parsedLore)
            continue
        }
        const shape = readShape(raw, where, allowed, OPS, true)
        if ('ok' in shape) return shape
        if (list === 'alternateGreetings') {
            const text = readText(raw, 'text', where)
            if (isRefusal(text)) return text
            if ((shape.op === 'add' || shape.op === 'change') && (text === undefined || text === '')) {
                return refuse(`${where}: "text" is required and cannot be empty.`)
            }
            if ((shape.op === 'delete' || shape.op === 'move') && text !== undefined) {
                return refuse(`${where}: a ${shape.op} takes no "text".`)
            }
            out.push({ op: shape.op, index: shape.index, before: shape.before, text: text ?? null } satisfies ParsedGreetingChange)
            continue
        }
        const named = readName(raw, where, shape)
        if ('ok' in named) return named
        const comment = readOneLine(raw, 'comment', where)
        const find = readText(raw, 'in', where)
        const replacement = readText(raw, 'out', where)
        const type = readText(raw, 'type', where)
        for (const part of [comment, find, replacement, type]) {
            if (isRefusal(part)) return part
        }
        if (typeof type === 'string' && !(REGEX_STAGES as readonly string[]).includes(type)) {
            return refuse(`${where}: "type" must be one of ${REGEX_STAGES.join(', ')}.`)
        }
        const set: IrisRegexSet = {}
        if (typeof comment === 'string') set.comment = comment
        if (typeof find === 'string') set.in = find
        if (typeof replacement === 'string') set.out = replacement
        if (typeof type === 'string') set.type = type
        const flags = raw.flags
        if (flags !== undefined) {
            if (flags !== null && typeof flags !== 'string') {
                return refuse(`${where}: "flags" must be a string of flags, or null to turn custom flags off.`)
            }
            if (typeof flags === 'string' && flags.length > IRIS_LIST_NAME_MAX) {
                return tooLong(where, 'flags')
            }
            set.flag = typeof flags === 'string' ? flags : null
        }
        const touched = Object.keys(set).length
        if (shape.op === 'change' && touched === 0) {
            return refuse(`${where}: name at least one setting to change.`)
        }
        if ((shape.op === 'delete' || shape.op === 'move') && touched > 0) {
            return refuse(`${where}: a ${shape.op} takes no settings.`)
        }
        if (shape.op === 'add' && (set.in === undefined || set.in === '')) {
            return refuse(`${where}: an added script needs a non-empty "in".`)
        }
        out.push({ op: shape.op, index: shape.index, name: named.name, before: shape.before, set } satisfies ParsedRegexChange)
    }
    if (list === 'globalLore') return { ok: true, parsed: { list, changes: out as ParsedLoreChange[] } }
    if (list === 'customscript') return { ok: true, parsed: { list, changes: out as ParsedRegexChange[] } }
    return { ok: true, parsed: { list, changes: out as ParsedGreetingChange[] } }
}

// ---------------------------------------------------------------- snapshot helpers

function problem(k: number, op: string, text: string): Refusal {
    return refuse(`Change ${k + 1} (${op}): ${text}`)
}

function fromFailure(failure: PlanFailure): Refusal {
    return refuse(failure.error)
}

/** Whether a duplicated or out-of-range target would be named; returns the first problem or null. */
function targetsProblem(changes: readonly { op: LoreOpName, index: number | null, before: number | null, folder?: ParsedLoreDest | null }[], length: number): Refusal | null {
    const seen = new Set<number>()
    const deleted = new Set<number>()
    for (const change of changes) {
        if (change.op === 'delete' && change.index !== null) deleted.add(change.index)
    }
    for (let k = 0; k < changes.length; k++) {
        const change = changes[k]
        const dest = change.folder
        if (dest !== undefined && dest !== null && dest.kind === 'index') {
            if (dest.index >= length) return problem(k, change.op, `"folder" ${dest.index} is not in the list, which has ${length} entries.`)
            if (deleted.has(dest.index)) return problem(k, change.op, `"folder" ${dest.index} is a folder this suggestion deletes.`)
        }
        if (change.op === 'add' || change.op === 'addFolder') continue
        const index = change.index
        if (index === null || index >= length) {
            return problem(k, change.op, `index ${index} is not in the list, which has ${length} entries.`)
        }
        if (seen.has(index)) {
            return problem(k, change.op, `index ${index} is already the target of another change in this suggestion.`)
        }
        seen.add(index)
        if (change.op === 'move' && change.before !== null) {
            if (change.before >= length) return problem(k, change.op, `"before" ${change.before} is not in the list.`)
            if (change.before === index) return problem(k, change.op, '"before" is the moved entry itself.')
            if (deleted.has(change.before)) return problem(k, change.op, `"before" ${change.before} is an entry this suggestion deletes.`)
        }
    }
    return null
}

function textOf(value: unknown): string {
    return typeof value === 'string' ? value : typeof value === 'number' || typeof value === 'boolean' ? String(value) : ''
}

function flagText(on: boolean): string {
    return on ? language.iris.listOn : language.iris.listOff
}

function setting(title: string, before: string | null, after: string | null, afterFull = false): IrisListCardSetting {
    return { title, before, after, beforeSize: sizeOf(before ?? ''), afterSize: sizeOf(after ?? ''), afterFull }
}

export function parseKeyProblem(joined: string, useRegex: boolean, given: readonly string[] | null): string | null {
    if (!useRegex) {
        return given !== null && given.some((key) => key.includes(',')) ? 'a key cannot contain a comma unless the entry uses regex keys.' : null
    }
    const split = splitLoreKeys(joined, true)
    if (given !== null && given.length > 0 && (split.length !== given.length || split.some((key, i) => key !== given[i]))) {
        return 'these keys cannot be stored as separate regex keys: a comma outside a /pattern/flags key splits it.'
    }
    for (const key of split) {
        const parsed = key.match(/^\/([\s\S]*)\/([dgimsuvy]*)$/)
        if (!parsed) continue
        try {
            new RegExp(parsed[1], parsed[2])
        } catch (error) {
            return `the regex key ${JSON.stringify(key)} does not compile: ${error instanceof Error ? error.message : String(error)}.`
        }
    }
    return null
}

const LORE_KINDS: Record<IrisLoreField, 'string' | 'boolean' | 'number'> = {
    comment: 'string', key: 'string', secondkey: 'string', content: 'string',
    alwaysActive: 'boolean', selective: 'boolean', insertorder: 'number', useRegex: 'boolean',
}

function loreTitle(field: IrisLoreField): string {
    switch (field) {
        case 'comment': return language.name
        case 'key': return language.activationKeys
        case 'secondkey': return language.SecondaryKeys
        case 'content': return language.prompt
        case 'insertorder': return language.insertOrder
        case 'alwaysActive': return language.alwaysActive
        case 'selective': return language.selective
        case 'useRegex': return language.useRegexLorebook
    }
}

function shownValue(field: IrisLoreField, value: string | number | boolean): string {
    return LORE_KINDS[field] === 'boolean' ? flagText(value === true) : String(value)
}

const LORE_ORDER: readonly IrisLoreField[] = ['comment', 'key', 'secondkey', 'content', 'alwaysActive', 'selective', 'insertorder', 'useRegex']

function linkPart(before: string, after: string): LinkWarning {
    return linksAdded(before, after)
}

function escapedLength(text: string): number {
    return escapeForApproval(text, { singleLine: false }).length
}

function freezeProposal<T extends IrisListProposal>(proposal: T): T {
    return deepFreeze(proposal)
}

function newId(): string {
    listSeq += 1
    return `iris-list-${listSeq}`
}

function stepPosition(step: RowPlanStep | undefined, which: 'from' | 'after'): IrisListPosition | null {
    return step === undefined ? null : step[which]
}

/**
 * The values a parsed `add` gives its new entry, with the coupling and key checks the add path applies. The snapshot's add
 * branch and the seed of a new character both go through it, so an entry is accepted in one place only.
 */
export function loreAddValues(change: ParsedLoreChange): { ok: true, values: IrisLoreValues } | { ok: false, problem: string } {
    const values: IrisLoreValues = {
        comment: change.set.comment ?? '', key: change.set.key ?? '', secondkey: change.set.secondkey ?? '', content: change.set.content ?? '',
        alwaysActive: change.set.alwaysActive ?? false, selective: change.set.selective ?? false, insertorder: change.set.insertorder ?? 100,
        useRegex: change.set.useRegex ?? false,
    }
    const merged = couplingProblem(values.useRegex, values.selective, values.alwaysActive) ?? parseKeyProblem(values.key, values.useRegex, change.keys) ?? parseKeyProblem(values.secondkey, values.useRegex, change.secondaryKeys)
    return merged ? { ok: false, problem: merged } : { ok: true, values }
}

// ---------------------------------------------------------------- lorebook snapshot

/** Why the row at `index` cannot be addressed as a folder (named `what` in the text): not a folder, or its key is shared. Null when it can. The key is never quoted. */
function folderProblem(rows: readonly unknown[], index: number, what: string): string | null {
    const row = rows[index]
    if (!isFolderRow(row)) return `${what} is not a folder Iris can address.`
    return folderKeyHolder(rows, row.key) === index ? null : `${what} shares its internal key with another folder, so Iris cannot address it. Handle it in Studio.`
}

type Dest = { into: IrisLoreDest, container: string | null }

function isDest(value: Dest | Refusal): value is Dest {
    return 'into' in value
}

/** What a list proposal records of the holder it was read from: the Iris bucket, the chaId and the name the card shows. */
export type ListHolderBase = { key: string, chaId: string, characterName: string }

function baseOf(owner: character): ListHolderBase {
    return { key: irisBucketKey(owner), chaId: owner.chaId, characterName: owner.name }
}

function loreSnapshot(owner: character, parsed: readonly ParsedLoreChange[]): { ok: true, proposal: IrisLoreProposal } | Refusal {
    return loreSnapshotOn(createLiveReader({ character: owner, chat: null }), baseOf(owner), parsed)
}

function loreSnapshotOn(reader: LiveReader, base: ListHolderBase, parsed: readonly ParsedLoreChange[]): { ok: true, proposal: IrisLoreProposal } | Refusal {
    const rows = reader.objList?.('lore') ?? null
    if (rows === null || !Array.isArray(rows)) {
        return refuse('The lorebook of this character cannot be read now.')
    }
    const bad = targetsProblem(parsed, rows.length)
    if (bad) return bad
    const parents = displayParentKeys(rows)
    const plan: LorePlanChange[] = []
    const changes: IrisLoreChange[] = []
    const cards: { name: string, fallback: string }[] = []
    const unnamed = language.sidebarUi.unnamedLore
    const unnamedFolder = language.sidebarUi.unnamedFolder
    const parts: LinkWarning[] = []
    // The keys of the folders this suggestion creates exist for the dry run only; the proposal never holds them.
    const created = parsed.flatMap((change, k) => (change.op === 'addFolder' ? [k] : []))
    const drawn = drawFolderKeys(rows, created.length)
    if (drawn === null) return refuse('The lorebook of this character cannot take new folders now.')
    const keyOfCreated = new Map<number, string>(created.map((k, n) => [k, drawn[n]]))
    const targetOfIndex = (index: number): IrisLoreTarget | null => {
        const tracked = trackedOf(rows, index)
        const json = canonicalJson(rows[index])
        const row = rows[index]
        return tracked === null || json === null ? null : { index, id: tracked.id, json, twins: regexTwinCount(rows, row), key: isFolderRow(row) ? row.key : null }
    }
    const destOf = (k: number, dest: ParsedLoreDest | null): Dest | Refusal => {
        if (dest === null || dest.kind === 'top') return { into: { kind: 'top' }, container: null }
        if (dest.kind === 'created') return { into: dest, container: keyOfCreated.get(dest.change) ?? null }
        const unusable = folderProblem(rows, dest.index, `"folder" ${dest.index}`)
        if (unusable !== null) return problem(k, parsed[k].op, unusable)
        const target = targetOfIndex(dest.index)
        const row = rows[dest.index]
        if (target === null || !isFolderRow(row)) return problem(k, parsed[k].op, `"folder" ${dest.index} holds a value that cannot be stored as plain data.`)
        return { into: { kind: 'folder', target }, container: row.key }
    }
    for (let k = 0; k < parsed.length; k++) {
        const change = parsed[k]
        if (change.op === 'addFolder') {
            const dest = destOf(k, change.folder)
            if (isRefusal(dest)) return dest
            const key = keyOfCreated.get(k)
            if (key === undefined) return problem(k, 'addFolder', 'its folder key could not be drawn.')
            const name = change.set.comment ?? ''
            changes.push({
                op: 'addFolder', name, ref: change.ref, into: dest.into, label: labelFor('add', name, unnamedFolder, true),
                row: { op: 'add', name, header: headerFor(name, unnamedFolder), settings: [], from: null, to: null, folder: true },
            })
            plan.push({ op: 'addFolder', name, key, container: dest.container })
            cards.push({ name, fallback: unnamedFolder })
            continue
        }
        if (change.op === 'add') {
            const added = loreAddValues(change)
            if ('problem' in added) return problem(k, 'add', added.problem)
            const values = added.values
            const dest = destOf(k, change.folder)
            if (isRefusal(dest)) return dest
            const shown = LORE_ORDER.filter((field) => field !== 'comment' && change.set[field] !== undefined)
            const settings = shown.map((field) => setting(loreTitle(field), null, shownValue(field, values[field])))
            changes.push({
                op: 'add', values, into: dest.into, label: labelFor('add', values.comment, unnamed),
                row: { op: 'add', name: values.comment, header: headerFor(values.comment, unnamed), settings, from: null, to: null },
            })
            plan.push({ op: 'add', values, id: uuidv4(), container: dest.container })
            cards.push({ name: values.comment, fallback: unnamed })
            parts.push(linkPart('', values.content))
            continue
        }
        const index = change.index as number
        const row = rows[index]
        if (!isLoreRow(row)) return problem(k, change.op, `entry ${index} is not a lorebook entry.`)
        if (row.mode === 'child') return problem(k, change.op, `entry ${index} is a link to a chat entry, not an entry of this lorebook.`)
        const isFolder = row.mode === 'folder'
        if (isFolder) {
            const unusable = folderProblem(rows, index, `entry ${index}`)
            if (unusable !== null) return problem(k, change.op, unusable)
        }
        const readName = loreReadName(row)
        if (readName === null) return problem(k, change.op, `entry ${index} cannot be read.`)
        if (change.name !== readName) return problem(k, change.op, `entry ${index} is named ${JSON.stringify(readName)}, not ${JSON.stringify(change.name)}. Read the entries again.`)
        const target = targetOfIndex(index)
        if (target === null) return problem(k, change.op, `entry ${index} holds a value that cannot be stored as plain data.`)
        // A folder is named by its name only, never by its key.
        const shownName = isFolder ? (typeof row.comment === 'string' ? row.comment : '') : loreShownName(row)
        const fallback = isFolder ? unnamedFolder : unnamed
        const label = labelFor(change.op, shownName, fallback, isFolder)
        const header = headerFor(shownName, fallback)
        const flag = isFolder ? { folder: true as const } : {}
        cards.push({ name: shownName, fallback })
        if (change.op === 'delete') {
            if (isFolder) {
                changes.push({ op: 'deleteFolder', target, label, row: { op: 'delete', name: shownName, header, settings: [], from: null, to: null, ...flag } })
                plan.push({ op: 'deleteFolder', at: index })
                continue
            }
            const settings: IrisListCardSetting[] = []
            for (const field of LORE_ORDER) {
                if (field === 'comment' || !Object.hasOwn(row, field)) continue
                const value = row[field]
                if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
                    settings.push(setting(loreTitle(field), shownValue(field, value), null))
                }
            }
            changes.push({ op: 'delete', target, label, row: { op: 'delete', name: shownName, header, settings, from: null, to: null } })
            plan.push({ op: 'delete', at: index })
            continue
        }
        if (change.op === 'move') {
            const anchorIndex = change.before
            let anchor: ReturnType<typeof targetOfIndex> = null
            let anchorContainer: string | null = null
            if (anchorIndex !== null) {
                const anchorRow = rows[anchorIndex]
                if (!isLoreRow(anchorRow)) return problem(k, 'move', `"before" ${anchorIndex} is not a lorebook entry.`)
                if (anchorRow.mode === 'folder') {
                    const unusable = folderProblem(rows, anchorIndex, `"before" ${anchorIndex}`)
                    if (unusable !== null) return problem(k, 'move', unusable)
                }
                anchor = targetOfIndex(anchorIndex)
                if (anchor === null) return problem(k, 'move', `entry ${anchorIndex} holds a value that cannot be stored as plain data.`)
                anchorContainer = parents[anchorIndex] ?? null
            }
            const resolved = change.folder === null ? null : destOf(k, change.folder)
            let dest: Dest | null = null
            if (resolved !== null) {
                if (!isDest(resolved)) return resolved
                dest = resolved
            }
            changes.push({
                op: 'move', target, container: parents[index] ?? null, anchor, anchorContainer, into: dest === null ? null : dest.into, label,
                row: { op: 'move', name: shownName, header, settings: [], from: null, to: null, ...flag },
            })
            plan.push({ op: 'move', at: index, anchorAt: anchorIndex, ...(dest === null ? {} : { container: dest.container }) })
            continue
        }
        // change
        const before: IrisLoreBefore = {}
        const settings: IrisListCardSetting[] = []
        if (isFolder && Object.keys(change.set).some((field) => field !== 'comment')) {
            return problem(k, 'change', 'a folder can only be renamed: name only the "comment".')
        }
        for (const field of LORE_ORDER) {
            const value = change.set[field]
            if (value === undefined) continue
            const stored = row[field]
            let reading: IrisReading
            if (!Object.hasOwn(row, field) || stored === undefined) {
                reading = { had: false }
            } else if (typeof stored === LORE_KINDS[field] && (typeof stored !== 'number' || Number.isFinite(stored))) {
                reading = { had: true, value: stored as string | number | boolean }
            } else {
                return problem(k, 'change', `entry ${index} holds a "${field}" that is not ${LORE_KINDS[field] === 'string' ? 'text' : LORE_KINDS[field] === 'number' ? 'a number' : 'true or false'}, which Iris cannot change.`)
            }
            if (reading.had && reading.value === value) return problem(k, 'change', `"${field}" already holds this value.`)
            before[field] = reading
            settings.push(setting(loreTitle(field), reading.had ? shownValue(field, reading.value) : null, shownValue(field, value)))
        }
        if (isFolder) {
            const name = change.set.comment as string
            const reading = before.comment as IrisReading
            changes.push({ op: 'renameFolder', target, name, before: reading, label, row: { op: 'change', name: shownName, header, settings, from: null, to: null, ...flag } })
            plan.push({ op: 'renameFolder', at: index, name, before: reading })
            continue
        }
        const touched = LORE_ORDER.filter((field) => change.set[field] !== undefined)
        const valueOf = <F extends 'useRegex' | 'selective' | 'alwaysActive'>(field: F): boolean => (change.set[field] ?? row[field]) === true
        const useRegex = valueOf('useRegex')
        if (touched.some((field) => field === 'useRegex' || field === 'selective' || field === 'alwaysActive')) {
            const coupling = couplingProblem(useRegex, valueOf('selective'), valueOf('alwaysActive'))
            if (coupling) return problem(k, 'change', coupling)
        }
        if (touched.some((field) => field === 'key' || field === 'useRegex')) {
            const joined = change.set.key ?? textOf(row.key)
            const keyProblem = parseKeyProblem(joined, useRegex, change.keys)
            if (keyProblem) return problem(k, 'change', keyProblem)
        }
        if (touched.includes('secondkey') && change.secondaryKeys !== null) {
            const secondProblem = parseKeyProblem(change.set.secondkey ?? '', useRegex, change.secondaryKeys)
            if (secondProblem) return problem(k, 'change', secondProblem)
        }
        changes.push({ op: 'change', target, set: change.set, before, label, row: { op: 'change', name: shownName, header, settings, from: null, to: null } })
        plan.push({ op: 'change', at: index, set: change.set, before })
        if (change.set.content !== undefined) {
            parts.push(linkPart(typeof row.content === 'string' ? row.content : '', change.set.content))
        }
    }
    const planned = planLore(rows, plan)
    if (planned.ok === false) return fromFailure(planned)
    const finished = changes.map((change, k) => withPositions(change, planned.steps[k]))
    const links = mergeLinks(parts)
    return {
        ok: true,
        proposal: freezeProposal({ id: newId(), ...base, list: 'globalLore', changes: finished, addedHosts: links.hosts, addedMore: links.more }),
    }
}

function withPositions<C extends { row: IrisListCardRow }>(change: C, step: RowPlanStep | undefined): C {
    if (step === undefined || (step.from === null && step.after === null)) return change
    return { ...change, row: { ...change.row, from: stepPosition(step, 'from'), to: stepPosition(step, 'after') } }
}

export function couplingProblem(useRegex: boolean, selective: boolean, alwaysActive: boolean): string | null {
    if (useRegex && selective) return 'an entry with regex keys cannot also be selective.'
    if (useRegex && alwaysActive) return 'an entry with regex keys cannot also be always active.'
    return null
}

// ---------------------------------------------------------------- regex snapshot

function regexBefore(row: Dict, set: IrisRegexSet): IrisRegexBefore {
    const before: IrisRegexBefore = {}
    for (const field of ['comment', 'in', 'out', 'type'] as const) {
        if (set[field] !== undefined) before[field] = textOf(row[field])
    }
    if (set.flag !== undefined) {
        before.flag = Object.hasOwn(row, 'flag') ? { had: true, value: textOf(row.flag) } : { had: false }
        before.ableFlag = Object.hasOwn(row, 'ableFlag') ? { had: true, value: row.ableFlag === true } : { had: false }
    }
    return before
}

function regexTitle(field: 'comment' | 'in' | 'out' | 'type' | 'flag'): string {
    switch (field) {
        case 'comment': return language.name
        case 'in': return language.studioRegexFind
        case 'out': return language.studioRegexReplace
        case 'type': return language.studioRegexStage
        case 'flag': return language.sidebarUi.flagsHeading
    }
}

function regexFlagShown(row: Dict | null): string {
    if (row === null || row.ableFlag !== true) return language.iris.listOff
    return typeof row.flag === 'string' ? row.flag : ''
}

function regexSnapshot(owner: character, parsed: readonly ParsedRegexChange[]): { ok: true, proposal: IrisRegexProposal } | Refusal {
    return regexSnapshotOn(createLiveReader({ character: owner, chat: null }), baseOf(owner), parsed)
}

function regexSnapshotOn(reader: LiveReader, base: ListHolderBase, parsed: readonly ParsedRegexChange[]): { ok: true, proposal: IrisRegexProposal } | Refusal {
    const rows = reader.objList?.('regex') ?? null
    if (rows === null || classifyRegexList(rows).kind !== 'rows') {
        return refuse('The regex scripts of this character cannot be read now.')
    }
    const bad = targetsProblem(parsed, rows.length)
    if (bad) return bad
    const unnamed = language.sidebarUi.unnamedScript
    const plan: RegexPlanChange[] = []
    const changes: IrisRegexChange[] = []
    const shownCounts: { shown: number, name: number }[] = []
    const parts: LinkWarning[] = []
    const targetOfIndex = (index: number): IrisRegexTarget | null => {
        const json = canonicalJson(rows[index])
        return json === null ? null : { index, json, twins: regexTwinCount(rows, rows[index]) }
    }
    for (let k = 0; k < parsed.length; k++) {
        const change = parsed[k]
        if (change.op === 'add') {
            const values: IrisRegexValues = {
                comment: change.set.comment ?? '', in: change.set.in ?? '', out: change.set.out ?? '', type: change.set.type ?? 'editinput',
                flag: typeof change.set.flag === 'string' ? change.set.flag : null,
            }
            const found = regexProblems({ in: values.in, flag: values.flag ?? undefined, ableFlag: values.flag !== null })
            if (found.invalid !== null) return problem(k, 'add', `the pattern ${JSON.stringify(values.in)} does not compile with the flags in effect: ${found.invalid}`)
            const settings = [
                setting(regexTitle('in'), null, values.in, true),
                setting(regexTitle('out'), null, values.out, true),
                setting(regexTitle('type'), null, values.type, true),
                setting(regexTitle('flag'), null, values.flag === null ? language.iris.listOff : values.flag, true),
            ]
            const header = headerFor(values.comment, unnamed)
            changes.push({ op: 'add', values, label: labelFor('add', values.comment, unnamed), row: { op: 'add', name: values.comment, header, settings, from: null, to: null } })
            plan.push({ op: 'add', values })
            shownCounts.push({ shown: escapedLength(values.in) + escapedLength(values.out) + (values.flag === null ? 0 : escapedLength(values.flag)), name: values.comment === '' ? 0 : header.length })
            parts.push(linkPart('', values.out))
            continue
        }
        const index = change.index as number
        const row = rows[index]
        if (classifyRegexRow(row).kind !== 'ok') return problem(k, change.op, `script ${index} is not a readable regex script.`)
        const entry = row as Dict
        const readName = regexReadName(entry)
        if (change.name !== readName) return problem(k, change.op, `script ${index} is named ${JSON.stringify(readName)}, not ${JSON.stringify(change.name)}. Read the scripts again.`)
        const target = targetOfIndex(index)
        if (target === null) return problem(k, change.op, `script ${index} holds a value that cannot be stored as plain data.`)
        const shownName = regexShownName(entry)
        const label = labelFor(change.op, shownName, unnamed)
        const header = headerFor(shownName, unnamed)
        const nameCount = shownName === '' ? 0 : header.length
        if (change.op === 'delete') {
            const settings: IrisListCardSetting[] = [
                setting(regexTitle('in'), textOf(entry.in), null),
                setting(regexTitle('out'), textOf(entry.out), null),
                setting(regexTitle('type'), textOf(entry.type), null),
                setting(regexTitle('flag'), regexFlagShown(entry), null),
            ]
            changes.push({ op: 'delete', target, label, row: { op: 'delete', name: shownName, header, settings, from: null, to: null } })
            plan.push({ op: 'delete', at: index, json: target.json, twins: target.twins })
            shownCounts.push({ shown: 0, name: nameCount })
            continue
        }
        if (change.op === 'move') {
            const anchor = change.before === null ? null : targetOfIndex(change.before)
            if (change.before !== null && anchor === null) return problem(k, 'move', `script ${change.before} holds a value that cannot be stored as plain data.`)
            changes.push({ op: 'move', target, anchor, label, row: { op: 'move', name: shownName, header, settings: [], from: null, to: null } })
            plan.push({ op: 'move', at: index, json: target.json, twins: target.twins, anchorAt: change.before })
            shownCounts.push({ shown: 0, name: nameCount })
            continue
        }
        const set = change.set
        const settings: IrisListCardSetting[] = []
        let shown = 0
        // A change of the stage or the flags decides when and how the whole script runs, so the card shows the whole script after the change.
        const whole = set.type !== undefined || set.flag !== undefined
        for (const field of ['comment', 'in', 'out', 'type'] as const) {
            const value = set[field]
            if (value === undefined) {
                if (whole && field !== 'comment') {
                    const text = textOf(entry[field])
                    settings.push(setting(regexTitle(field), null, text, true))
                    if (field === 'in' || field === 'out') shown += escapedLength(text)
                }
                continue
            }
            if (entry[field] === value) return problem(k, 'change', `"${field}" already holds this value.`)
            const never = field === 'in' || field === 'out' || field === 'type'
            settings.push(setting(regexTitle(field), textOf(entry[field]), value, never))
            if (field === 'in' || field === 'out') shown += escapedLength(value)
        }
        if (set.flag !== undefined) {
            const same = set.flag === null ? entry.ableFlag !== true : entry.ableFlag === true && entry.flag === set.flag
            if (same) return problem(k, 'change', set.flag === null ? 'custom flags are already off.' : '"flags" already holds this value.')
            settings.push(setting(regexTitle('flag'), regexFlagShown(entry), set.flag === null ? language.iris.listOff : set.flag, true))
            if (typeof set.flag === 'string') shown += escapedLength(set.flag)
        } else if (whole) {
            const text = regexFlagShown(entry)
            settings.push(setting(regexTitle('flag'), null, text, true))
            if (entry.ableFlag === true) shown += escapedLength(text)
        }
        if (set.type !== undefined && !(REGEX_STAGES as readonly string[]).includes(set.type)) {
            return problem(k, 'change', `"type" must be one of ${REGEX_STAGES.join(', ')}.`)
        }
        const merged = {
            in: set.in ?? textOf(entry.in),
            flag: typeof set.flag === 'string' ? set.flag : typeof entry.flag === 'string' ? entry.flag : undefined,
            ableFlag: set.flag === null ? false : typeof set.flag === 'string' ? true : entry.ableFlag === true,
        }
        if (merged.in === '') return problem(k, 'change', '"in" cannot be empty.')
        const found = regexProblems(merged)
        if (found.invalid !== null) return problem(k, 'change', `the pattern ${JSON.stringify(merged.in)} does not compile with the flags in effect: ${found.invalid}`)
        changes.push({ op: 'change', target, set, before: regexBefore(entry, set), label, row: { op: 'change', name: shownName, header, settings, from: null, to: null } })
        plan.push({ op: 'change', at: index, json: target.json, twins: target.twins, set })
        shownCounts.push({ shown, name: nameCount })
        if (set.out !== undefined) parts.push(linkPart(textOf(entry.out), set.out))
        else if (whole) parts.push(linkPart('', textOf(entry.out)))
    }
    const planned = planRegex(rows, plan)
    if (planned.ok === false) return fromFailure(planned)
    for (let k = 0; k < shownCounts.length; k++) {
        const row = shownCounts[k]
        const op = parsed[k].op
        if ((op === 'add' || op === 'change') && row.shown + row.name > IRIS_REGEX_SHOWN_MAX) {
            return problem(k, op, `this script is too long to show on a card (${row.shown + row.name} characters of text shown in full, over ${IRIS_REGEX_SHOWN_MAX.toLocaleString('en-US')}). Explain the change to the user instead of suggesting it.`)
        }
    }
    const total = shownCounts.reduce((sum, row) => sum + row.shown + row.name, 0)
    if (total > IRIS_REGEX_SHOWN_MAX) {
        return refuse(`The regex text shown in full totals ${total} characters, over ${IRIS_REGEX_SHOWN_MAX.toLocaleString('en-US')}: split this suggestion into smaller ones.`)
    }
    const finished = changes.map((change, k) => withPositions(change, planned.steps[k]))
    const links = mergeLinks(parts)
    return {
        ok: true,
        proposal: freezeProposal({ id: newId(), ...base, list: 'customscript', changes: finished, addedHosts: links.hosts, addedMore: links.more }),
    }
}

// ---------------------------------------------------------------- greetings snapshot

function greetingSnapshot(owner: character, parsed: readonly ParsedGreetingChange[]): { ok: true, proposal: IrisGreetingProposal } | Refusal {
    const reader = createLiveReader({ character: owner, chat: null })
    const list = reader.greetings()
    if (list === null || !Array.isArray(list) || !list.every((text) => typeof text === 'string')) {
        return refuse('The alternate greetings of this character cannot be read now.')
    }
    const bad = targetsProblem(parsed, list.length)
    if (bad) return bad
    const plan: GreetingPlanChange[] = []
    const changes: IrisGreetingChange[] = []
    const parts: LinkWarning[] = []
    let adds = 0
    const settingTitle = language.altGreet
    for (let k = 0; k < parsed.length; k++) {
        const change = parsed[k]
        if (change.op === 'add') {
            const text = change.text as string
            adds += 1
            const name = language.studioAssetPlaceAltFirstMessage(list.length + adds)
            changes.push({ op: 'add', text, label: labelFor('add', name, name), row: { op: 'add', name, header: name, settings: [setting(settingTitle, null, text)], from: null, to: null } })
            plan.push({ op: 'add', text })
            parts.push(linkPart('', text))
            continue
        }
        const index = change.index as number
        const before = list[index]
        const name = language.studioAssetPlaceAltFirstMessage(index + 1)
        const label = labelFor(change.op, name, name)
        if (change.op === 'change') {
            const text = change.text as string
            if (text === before) return problem(k, 'change', 'the greeting already holds this text.')
            changes.push({ op: 'change', index, before, text, label, row: { op: 'change', name, header: name, settings: [setting(settingTitle, before, text)], from: null, to: null } })
            plan.push({ op: 'change', at: index, text })
            parts.push(linkPart(before, text))
        } else if (change.op === 'delete') {
            changes.push({ op: 'delete', index, before, label, row: { op: 'delete', name, header: name, settings: [setting(settingTitle, before, null)], from: null, to: null } })
            plan.push({ op: 'delete', at: index })
        } else {
            changes.push({ op: 'move', index, before, anchor: change.before, label, row: { op: 'move', name, header: name, settings: [], from: null, to: null } })
            plan.push({ op: 'move', at: index, anchorAt: change.before })
        }
    }
    const planned = planGreetings(list, plan)
    if (planned.ok === false) return fromFailure(planned)
    const finished = changes.map((change, k) => {
        const step = planned.steps[k]
        return step.from === null && step.after === null ? change : { ...change, row: { ...change.row, from: step.from, to: step.after } }
    })
    const links = mergeLinks(parts)
    return {
        ok: true,
        proposal: freezeProposal({
            id: newId(), key: irisBucketKey(owner), chaId: owner.chaId, characterName: owner.name, list: 'alternateGreetings',
            changes: finished, snapshot: [...list], addedHosts: links.hosts, addedMore: links.more,
        }),
    }
}

/**
 * Reads the parsed changes against the stored list of `owner` and freezes the result. Refused: a private or group
 * owner, a list that cannot be read, a target whose index or name no longer matches what the model read, a folder or link
 * row, a duplicate target, a setting that already holds the value, any value the Studio forms would refuse, a regex
 * suggestion whose never-collapsed text is over the bound, and any change the planner cannot carry out in order.
 */
export function snapshotListProposal(owner: character, parsed: ParsedList): { ok: true, proposal: IrisListProposal } | Refusal {
    if (isRestrictedCharacter(owner)) {
        return refuse('This character cannot be changed from Iris.')
    }
    if (parsed.list === 'globalLore') return loreSnapshot(owner, parsed.changes)
    if (parsed.list === 'customscript') return regexSnapshot(owner, parsed.changes)
    return greetingSnapshot(owner, parsed.changes)
}

/**
 * Reads the parsed lorebook or regex changes against the list a live reader holds (a module's, or a preset's regex scripts) and
 * freezes the result, recorded under `base`. A greeting list is not a list of a module or a preset.
 */
export function snapshotListOnReader(reader: LiveReader, base: ListHolderBase, parsed: ParsedList): { ok: true, proposal: IrisLoreProposal | IrisRegexProposal } | Refusal {
    if (parsed.list === 'globalLore') return loreSnapshotOn(reader, base, parsed.changes)
    if (parsed.list === 'customscript') return regexSnapshotOn(reader, base, parsed.changes)
    return refuse('That list cannot be changed here.')
}

// ---------------------------------------------------------------- the lorebook read tool

type ReadFolder = { name: string, index: number }

/** The most direct members one folder row of the read tool lists. */
export const IRIS_READ_FOLDER_MEMBERS = 50

/**
 * The lorebook entries at the given indexes of the open character's `globalLore`, with every setting Iris may propose. A
 * folder row lists what it holds instead of settings; a folder is named by the name the propose tools check (`loreReadName`),
 * and no folder key is ever returned.
 */
export function readLoreEntries(owner: character, indexes: readonly number[]): { ok: true, entries: object[] } | Refusal {
    const rows: readonly unknown[] = Array.isArray(owner.globalLore) ? owner.globalLore : []
    const entries: object[] = []
    const parents = displayParentKeys(rows)
    for (const index of indexes) {
        if (!Number.isInteger(index) || index < 0 || index >= rows.length) {
            return refuse(`Index ${index} is not in the lorebook, which has ${rows.length} entries.`)
        }
        const row = rows[index]
        if (!isLoreRow(row)) {
            entries.push({ index, kind: 'unreadable' })
            continue
        }
        const useRegex = row.useRegex === true
        const key = typeof row.key === 'string' ? row.key : ''
        const secondkey = typeof row.secondkey === 'string' ? row.secondkey : ''
        let folder: ReadFolder | null = null
        const parent = parents[index]
        if (parent !== null) {
            const at = rows.findIndex((candidate) => isFolderRow(candidate) && candidate.key === parent)
            folder = at === -1 ? null : { name: loreReadName(rows[at]) ?? '', index: at }
        }
        if (row.mode === 'folder') {
            const members: object[] = []
            let more = 0
            // Only the first holder of a folder key shows members; a folder that shares its key shows none.
            if (isFolderRow(row) && rows.findIndex((candidate) => isFolderRow(candidate) && candidate.key === row.key) === index) {
                for (let at = 0; at < rows.length; at++) {
                    if (parents[at] !== row.key) continue
                    if (members.length >= IRIS_READ_FOLDER_MEMBERS) {
                        more += 1
                        continue
                    }
                    const member = rows[at]
                    members.push({ index: at, name: loreReadName(member) ?? '', kind: isLoreRow(member) && member.mode === 'folder' ? 'folder' : isLoreRow(member) && member.mode === 'child' ? 'link' : 'entry' })
                }
            }
            entries.push({ index, name: loreReadName(row) ?? '', kind: 'folder', folder, contents: folderDeleteCounts(rows, index), members, moreMembers: more })
            continue
        }
        entries.push({
            index,
            name: loreReadName(row) ?? '',
            kind: row.mode === 'child' ? 'link' : 'entry',
            keys: key === '' ? [] : splitLoreKeys(key, useRegex),
            secondaryKeys: secondkey === '' ? [] : splitLoreKeys(secondkey, useRegex),
            alwaysActive: row.alwaysActive === true,
            selective: row.selective === true,
            useRegex,
            insertOrder: typeof row.insertorder === 'number' ? row.insertorder : null,
            content: typeof row.content === 'string' ? row.content : '',
            folder,
        })
    }
    return { ok: true, entries }
}
