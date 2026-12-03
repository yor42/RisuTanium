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
import { displayParentKeys, isFolderRow, isLoreRow, trackedOf } from '../studio/edit/loreListModel'
import { classifyRegexList, classifyRegexRow, REGEX_STAGES } from '../studio/edit/regexEntry'
import { regexProblems } from '../studio/edit/regexCheck'
import { regexTwinCount } from '../studio/edit/regexListOps'
import { canonicalJson } from '../studio/history/objectListOps'
import { splitLoreKeys } from '../process/loreKeys'
import { pickHashRand } from '../hashRand'
import { escapeForApproval, clipMiddle } from '../process/mcp/risuaccess/writeApproval'
import { IRIS_MAX_CHARS, irisBucketKey } from './irisDialogue'
import { linksAdded, mergeLinks, type LinkWarning } from './irisLinks'
import {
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

export type ParsedLoreChange = { op: IrisListOp, index: number | null, name: string | null, before: number | null, set: IrisLoreSet, keys: readonly string[] | null, secondaryKeys: readonly string[] | null }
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

function opWord(op: IrisListOp): string {
    switch (op) {
        case 'add': return language.iris.listOpAdd
        case 'change': return language.iris.listOpChange
        case 'delete': return language.iris.listOpDelete
        case 'move': return language.iris.listOpMove
    }
}

function labelFor(op: IrisListOp, name: string, fallback: string): string {
    return fillLang(language.iris.listRow, { op: opWord(op), name: noteName(name, fallback) })
}

/** The row header's name: escaped on one line and clipped; the unnamed text when there is no name. */
function headerFor(name: string, fallback: string): string {
    return name === '' ? fallback : clipMiddle(escapeForApproval(name, { singleLine: true }), IRIS_HEADER_NAME_POINTS)
}

/** The name the lorebook read tool and the propose tools share: the comment, else `Unnamed` and a hash of the content. Null when it cannot be computed. */
export function loreReadName(row: unknown): string | null {
    if (!isLoreRow(row)) return null
    if (typeof row.comment === 'string' && row.comment !== '') return row.comment
    if (typeof row.content === 'string') return 'Unnamed ' + pickHashRand(5515, row.content)
    return null
}

export function regexReadName(row: unknown): string | null {
    if (!isLoreRow(row)) return null
    if (typeof row.comment === 'string' && row.comment !== '') return row.comment
    if (typeof row.in === 'string' && typeof row.out === 'string') return 'Unnamed ' + pickHashRand(5515, row.in + row.out)
    return null
}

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

const LORE_ARGS = ['op', 'index', 'name', 'before', 'comment', 'keys', 'secondaryKeys', 'content', 'alwaysActive', 'selective', 'insertOrder', 'useRegex']
const REGEX_ARGS = ['op', 'index', 'name', 'before', 'comment', 'in', 'out', 'type', 'flags']
const GREETING_ARGS = ['op', 'index', 'before', 'text']
const OPS: readonly string[] = ['add', 'change', 'delete', 'move']

function tooLong(where: string, arg: string): Refusal {
    return refuse(`${where}: "${arg}" is too long to suggest in one step.`)
}

function boundCheck(id: unknown, owner: { chaId: string, name: string }): Refusal | null {
    if (id !== undefined && id !== null && id !== '' && (typeof id !== 'string' || (id !== owner.chaId && id !== owner.name))) {
        return refuse(`Iris suggests changes only to the open character, ${owner.name}.`)
    }
    return null
}

type Shape = { op: IrisListOp, index: number | null, before: number | null }

function readShape(raw: Dict, where: string, allowed: readonly string[], needsIndex: boolean): Shape | Refusal {
    for (const key of Object.keys(raw)) {
        if (!allowed.includes(key)) {
            return refuse(`${where}: "${key}" cannot be set here. The arguments are: ${allowed.join(', ')}.`)
        }
    }
    const op = raw.op
    if (typeof op !== 'string' || !OPS.includes(op)) {
        return refuse(`${where}: "op" must be one of add, change, delete, move.`)
    }
    let index: number | null = null
    if (raw.index !== undefined) {
        if (typeof raw.index !== 'number' || !Number.isInteger(raw.index) || raw.index < 0) {
            return refuse(`${where}: "index" must be a whole number, an index as the read tool returned it.`)
        }
        index = raw.index
    }
    if (op === 'add' && index !== null) {
        return refuse(`${where}: an added entry has no "index"; it is appended at the end.`)
    }
    if (op !== 'add' && needsIndex && index === null) {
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
    return { op: op as IrisListOp, index, before }
}

function readName(raw: Dict, where: string, shape: Shape): { name: string | null } | Refusal {
    if (shape.op === 'add') {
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

/**
 * Checks the model's arguments of one list tool. A suggestion with any refused part is refused whole. Everything that
 * needs the stored rows (names, kinds, couplings, the compile of a pattern) is checked by the snapshot.
 */
export function parseListArgs(list: IrisListName, args: unknown, owner: { chaId: string, name: string }): { ok: true, parsed: ParsedList } | Refusal {
    const given = changeArray(args, owner)
    if ('ok' in given) return given
    const out: unknown[] = []
    for (let k = 0; k < given.changes.length; k++) {
        const raw = given.changes[k]
        const where = `Change ${k + 1}`
        if (!isRecord(raw)) {
            return refuse(`${where} must be an object.`)
        }
        const allowed = list === 'globalLore' ? LORE_ARGS : list === 'customscript' ? REGEX_ARGS : GREETING_ARGS
        const shape = readShape(raw, where, allowed, true)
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
        if (list === 'globalLore') {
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
            if (shape.op === 'change' && touched === 0) {
                return refuse(`${where}: name at least one setting to change.`)
            }
            if ((shape.op === 'delete' || shape.op === 'move') && touched > 0) {
                return refuse(`${where}: a ${shape.op} takes no settings.`)
            }
            out.push({
                op: shape.op, index: shape.index, name: named.name, before: shape.before, set,
                keys: Array.isArray(keys) ? keys : null, secondaryKeys: Array.isArray(secondaryKeys) ? secondaryKeys : null,
            } satisfies ParsedLoreChange)
            continue
        }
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
function targetsProblem(changes: readonly { op: IrisListOp, index: number | null, before: number | null }[], length: number): Refusal | null {
    const seen = new Set<number>()
    const deleted = new Set<number>()
    for (const change of changes) {
        if (change.op === 'delete' && change.index !== null) deleted.add(change.index)
    }
    for (let k = 0; k < changes.length; k++) {
        const change = changes[k]
        if (change.op === 'add') continue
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

// ---------------------------------------------------------------- lorebook snapshot

function loreSnapshot(owner: character, parsed: readonly ParsedLoreChange[]): { ok: true, proposal: IrisLoreProposal } | Refusal {
    const reader = createLiveReader({ character: owner, chat: null })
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
    const parts: LinkWarning[] = []
    const targetOfIndex = (index: number): IrisLoreTarget | null => {
        const tracked = trackedOf(rows, index)
        const json = canonicalJson(rows[index])
        return tracked === null || json === null ? null : { index, id: tracked.id, json, twins: regexTwinCount(rows, rows[index]) }
    }
    for (let k = 0; k < parsed.length; k++) {
        const change = parsed[k]
        if (change.op === 'add') {
            const values: IrisLoreValues = {
                comment: change.set.comment ?? '', key: change.set.key ?? '', secondkey: change.set.secondkey ?? '', content: change.set.content ?? '',
                alwaysActive: change.set.alwaysActive ?? false, selective: change.set.selective ?? false, insertorder: change.set.insertorder ?? 100,
                useRegex: change.set.useRegex ?? false,
            }
            const merged = couplingProblem(values.useRegex, values.selective, values.alwaysActive) ?? parseKeyProblem(values.key, values.useRegex, change.keys) ?? parseKeyProblem(values.secondkey, values.useRegex, change.secondaryKeys)
            if (merged) return problem(k, 'add', merged)
            const shown = LORE_ORDER.filter((field) => field !== 'comment' && change.set[field] !== undefined)
            const settings = shown.map((field) => setting(loreTitle(field), null, shownValue(field, values[field])))
            changes.push({
                op: 'add', values, label: labelFor('add', values.comment, unnamed),
                row: { op: 'add', name: values.comment, header: headerFor(values.comment, unnamed), settings, from: null, to: null },
            })
            plan.push({ op: 'add', values, id: uuidv4() })
            cards.push({ name: values.comment, fallback: unnamed })
            parts.push(linkPart('', values.content))
            continue
        }
        const index = change.index as number
        const row = rows[index]
        if (!isLoreRow(row)) return problem(k, change.op, `entry ${index} is not a lorebook entry.`)
        if (row.mode === 'folder') return problem(k, change.op, `entry ${index} is a folder. Iris cannot change folders.`)
        if (row.mode === 'child') return problem(k, change.op, `entry ${index} is a link to a chat entry, not an entry of this lorebook.`)
        const readName = loreReadName(row)
        if (readName === null) return problem(k, change.op, `entry ${index} cannot be read.`)
        if (change.name !== readName) return problem(k, change.op, `entry ${index} is named ${JSON.stringify(readName)}, not ${JSON.stringify(change.name)}. Read the entries again.`)
        const target = targetOfIndex(index)
        if (target === null) return problem(k, change.op, `entry ${index} holds a value that cannot be stored as plain data.`)
        const shownName = loreShownName(row)
        const label = labelFor(change.op, shownName, unnamed)
        const header = headerFor(shownName, unnamed)
        cards.push({ name: shownName, fallback: unnamed })
        if (change.op === 'delete') {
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
            if (anchorIndex !== null) {
                const anchorRow = rows[anchorIndex]
                if (!isLoreRow(anchorRow)) return problem(k, 'move', `"before" ${anchorIndex} is not a lorebook entry.`)
                anchor = targetOfIndex(anchorIndex)
                if (anchor === null) return problem(k, 'move', `entry ${anchorIndex} holds a value that cannot be stored as plain data.`)
                if (parents[anchorIndex] !== parents[index]) return problem(k, 'move', 'an entry can only be moved within its own folder (or the top level): entries cannot be put into or taken out of folders.')
            }
            changes.push({ op: 'move', target, container: parents[index] ?? null, anchor, label, row: { op: 'move', name: shownName, header, settings: [], from: null, to: null } })
            plan.push({ op: 'move', at: index, anchorAt: anchorIndex })
            continue
        }
        // change
        const before: IrisLoreBefore = {}
        const settings: IrisListCardSetting[] = []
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
        proposal: freezeProposal({ id: newId(), key: irisBucketKey(owner), chaId: owner.chaId, characterName: owner.name, list: 'globalLore', changes: finished, addedHosts: links.hosts, addedMore: links.more }),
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
    const reader = createLiveReader({ character: owner, chat: null })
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
        proposal: freezeProposal({ id: newId(), key: irisBucketKey(owner), chaId: owner.chaId, characterName: owner.name, list: 'customscript', changes: finished, addedHosts: links.hosts, addedMore: links.more }),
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

// ---------------------------------------------------------------- the lorebook read tool

type ReadFolder = { name: string, index: number }

/** The lorebook entries at the given indexes of the open character's `globalLore`, with every setting Iris may propose. */
export function readLoreEntries(owner: character, indexes: readonly number[]): { ok: true, entries: object[] } | Refusal {
    const rows: readonly unknown[] = Array.isArray(owner.globalLore) ? owner.globalLore : []
    const entries: object[] = []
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
        if (typeof row.folder === 'string' && row.folder !== '') {
            const at = rows.findIndex((candidate) => isFolderRow(candidate) && candidate.key === row.folder)
            folder = at === -1 ? null : { name: loreShownName(rows[at]), index: at }
        }
        entries.push({
            index,
            name: loreReadName(row) ?? '',
            kind: row.mode === 'folder' ? 'folder' : row.mode === 'child' ? 'link' : 'entry',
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
