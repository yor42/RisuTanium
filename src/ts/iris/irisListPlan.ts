/**
 * The pure layer of an Iris list suggestion: the step builders, the resolvers that find a read entry again, and the
 * planners that run the builders in order against a scratch copy of the list. A planner applies each draft to its copy the
 * way the character store does (splice, splice, assign in place), so an entry that an earlier change replaced by a
 * copy is lost to a later change exactly as it would be live. Nothing here reads a store or writes. Loaded only by dynamic
 * import, so the Studio list-op graph stays out of the static Iris and MCP graph.
 */
import type { JsonValue } from '../storage/blockFrame'
import { isJsonObject, toPlainJson } from '../storage/store2/codec/normalize'
import type { LiveReader } from '../studio/history/historyModel'
import type { ObjBuildResult } from '../studio/history/ownerHistory.svelte'
import { canonicalJson, type ObjDraft, type ObjEntry, type ObjFieldValue, type ObjLabel } from '../studio/history/objectListOps'
import {
    LORE_FOLDER_PREFIX,
    displayNameOf,
    displayParentKeys,
    folderDeleteCounts,
    idOf,
    isFolderRow,
    isLoreRow,
    resolveTracked,
    siblingPlace,
    subtreeIndexes,
    trackedOf,
    type LoreTracked,
} from '../studio/edit/loreListModel'
import { defaultLoreIds, labelOf, loreDelete, loreDeleteFolder, loreFieldEdit, loreMove, makeOp, ready, type LoreIds, type LoreLanding, type LoreOp } from '../studio/edit/loreListOps'
import { regexDelete, regexMove, targetOf, type RegexOp } from '../studio/edit/regexListOps'
import { classifyRegexRow, isJsonSafe } from '../studio/edit/regexEntry'
import type {
    IrisListPosition,
    IrisLoreBefore,
    IrisLoreField,
    IrisLoreSet,
    IrisLoreTarget,
    IrisLoreValues,
    IrisReading,
    IrisRegexSet,
    IrisRegexTarget,
    IrisRegexValues,
} from './irisListKind'

/** The lore settings in the order their drafts are written. */
export const LORE_SET_ORDER: readonly IrisLoreField[] = ['comment', 'key', 'secondkey', 'content', 'alwaysActive', 'selective', 'insertorder', 'useRegex']

// ---------------------------------------------------------------- canonical comparison

/** Whether two values have the same canonical JSON. A value with no JSON form equals nothing, itself included. */
export function sameCanonical(a: unknown, b: unknown): boolean {
    const left = canonicalJson(a)
    return left !== null && left === canonicalJson(b)
}

/** Whether two lists have the same length and equal canonical rows, in order. A row with no JSON form makes the lists unequal. */
export function sameLists(a: readonly unknown[], b: readonly unknown[]): boolean {
    if (a.length !== b.length) return false
    for (let i = 0; i < a.length; i++) {
        if (!sameCanonical(a[i], b[i])) return false
    }
    return true
}

// ---------------------------------------------------------------- resolvers

/** The index of the one folder row holding `key`; null when no folder row or two or more folder rows hold it. */
export function folderKeyHolder(rows: readonly unknown[], key: string): number | null {
    let found = -1
    for (let i = 0; i < rows.length; i++) {
        const row = rows[i]
        if (!isFolderRow(row) || row.key !== key) continue
        if (found !== -1) return null
        found = i
    }
    return found === -1 ? null : found
}

/**
 * The index of the lore row a read target names now. A target that carries a folder key is found only through the one
 * folder row holding that key, and is null when no row or two or more rows hold it. Any other target is the one row holding
 * its unique id; else the row at its index with equal JSON; else the only equal row when the read list held no twin of
 * it; else null.
 */
export function resolveLoreTarget(rows: readonly unknown[], target: IrisLoreTarget): number | null {
    if (target.key !== null) return folderKeyHolder(rows, target.key)
    if (target.id !== null) {
        const holders: number[] = []
        for (let i = 0; i < rows.length; i++) {
            if (idOf(rows[i]) === target.id) holders.push(i)
        }
        if (holders.length === 1) return holders[0]
    }
    const same = (i: number): boolean => canonicalJson(rows[i]) === target.json
    if (Number.isInteger(target.index) && target.index >= 0 && target.index < rows.length && same(target.index)) return target.index
    if (target.twins !== 1) return null
    let found = -1
    for (let i = 0; i < rows.length; i++) {
        if (!same(i)) continue
        if (found !== -1) return null
        found = i
    }
    return found === -1 ? null : found
}

/** The index of the regex row a read target names now (the Studio rule: the row at the index while it is equal, else the only equal row when the read list held no twin). */
export function resolveRegexTarget(rows: readonly unknown[], target: IrisRegexTarget): number | null {
    return targetOf(rows, target.json, target.index, target.twins)
}

// ---------------------------------------------------------------- builders

const REFUSED: { result: ObjBuildResult, landing: null } = { result: { ok: false, reason: 'precondition' }, landing: null }
const REFUSED_RESULT: ObjBuildResult = { ok: false, reason: 'precondition' }
const UNCHANGED_RESULT: ObjBuildResult = { ok: false, reason: 'unchanged' }
const UNCHANGED: { result: ObjBuildResult, landing: null } = { result: UNCHANGED_RESULT, landing: null }
const FOLDER_KEY_TRIES = 8

/** Whether the stored field still holds what it was read as: absent when it was absent, else equal to the value. */
export function readingHolds(row: Record<string, unknown>, field: string, reading: IrisReading | undefined): boolean {
    if (reading === undefined) return false
    if (!reading.had) return !Object.hasOwn(row, field)
    return Object.hasOwn(row, field) && row[field] === reading.value
}

/** What a lore step names: an entry by its tracked identity, a folder by its unique folder key. */
export type LoreRef = { tracked: LoreTracked } | { folderKey: string }

type Landed = { result: ObjBuildResult, landing: LoreLanding | null }

/** Runs a stock builder inside one of ours and keeps the landing it reports. */
function delegate(op: LoreOp, id: string, live: LiveReader): Landed {
    const result = op.build(id, live)
    return { result, landing: result.ok ? op.landed() : null }
}

/** The index and tracked identity a ref names in these rows now; null when it names nothing (a folder key held by two rows names nothing). */
function locate(rows: readonly unknown[], ref: LoreRef, hint: number): { at: number, tracked: LoreTracked } | null {
    if ('folderKey' in ref) {
        const at = folderKeyHolder(rows, ref.folderKey)
        const tracked = at === null ? null : trackedOf(rows, at)
        return at === null || tracked === null ? null : { at, tracked }
    }
    const at = resolveTracked(rows, ref.tracked, hint)
    return at === null ? null : { at, tracked: ref.tracked }
}

/** Where a row added into `container` is inserted: after the container's whole subtree, or at the end at top level. Null when no folder row holds the key. */
function insertIndexOf(rows: readonly unknown[], container: string | null): number | null {
    if (container === null) return rows.length
    const folderAt = rows.findIndex((row) => isFolderRow(row) && row.key === container)
    return folderAt === -1 ? null : Math.max(...subtreeIndexes(rows, folderAt)) + 1
}

/** The row an added entry is stored as: the values of the entry, the id drawn for it and, inside a folder, the folder's key. */
export function irisLoreEntryOf(values: IrisLoreValues, id: string, container: string | null = null) {
    return {
        key: values.key,
        comment: values.comment,
        content: values.content,
        mode: 'normal' as const,
        insertorder: values.insertorder,
        alwaysActive: values.alwaysActive,
        secondkey: values.secondkey,
        selective: values.selective,
        useRegex: values.useRegex,
        bookVersion: 2,
        id,
        ...(container === null ? {} : { folder: container }),
    }
}

/**
 * Appends one entry at the end of its container (the list at top level, else after the folder's subtree): one `objInsert`.
 * The id was drawn before the first write.
 */
export function irisLoreAdd(values: IrisLoreValues, id: string, container: string | null = null): LoreOp {
    return makeOp((_id, live) => {
        const rows = live.objList?.('lore') ?? null
        if (rows === null || id === '' || rows.some((row) => idOf(row) === id)) return REFUSED
        const index = insertIndexOf(rows, container)
        if (index === null) return REFUSED
        const entry = irisLoreEntryOf(values, id, container)
        return ready(labelOf('add', values.comment === '' ? null : values.comment), [{ op: 'objInsert', list: 'lore', index, entry }], null, { index, newId: id })
    })
}

/**
 * Creates one folder, written as `loreAddFolder` writes it plus its name and, when nested, its container: one `objInsert`.
 * The key was drawn before the first write; it must carry the folder prefix and be held by no row.
 */
export function irisLoreAddFolder(name: string, container: string | null, key: string): LoreOp {
    return makeOp((_id, live) => {
        const rows = live.objList?.('lore') ?? null
        if (rows === null || key === '' || !key.startsWith(LORE_FOLDER_PREFIX) || rows.some((row) => isLoreRow(row) && row.key === key)) return REFUSED
        const index = insertIndexOf(rows, container)
        if (index === null) return REFUSED
        const entry: ObjEntry = {
            key,
            comment: name,
            content: '',
            mode: 'folder',
            insertorder: 100,
            alwaysActive: false,
            secondkey: '',
            selective: false,
            bookVersion: 2,
            ...(container === null ? {} : { folder: container }),
        }
        return ready(labelOf('folderCreate', name === '' ? null : name), [{ op: 'objInsert', list: 'lore', index, entry }], null, { index })
    })
}

/** Renames the folder holding `key`: one `objSet` of its name, refused unless the name is still what it was read as. */
export function irisLoreRenameFolder(key: string, _hint: number, name: string, before: IrisReading): LoreOp {
    return makeOp((id, live) => {
        const rows = live.objList?.('lore') ?? null
        if (rows === null) return REFUSED
        const at = folderKeyHolder(rows, key)
        const tracked = at === null ? null : trackedOf(rows, at)
        if (at === null || tracked === null) return REFUSED
        const row = rows[at]
        if (!isFolderRow(row) || !readingHolds(row, 'comment', before)) return REFUSED
        if (before.had && before.value === name) return UNCHANGED
        return delegate(loreFieldEdit(tracked, at, 'comment', { had: true, value: name }, null), id, live)
    })
}

/**
 * Deletes the folder holding `key`, only when nothing is stored under it at any depth: the stock folder delete removes the
 * whole subtree, so this check is what keeps a folder delete from taking entries with it.
 */
export function irisLoreDeleteFolder(key: string, _hint: number): LoreOp {
    return makeOp((id, live) => {
        const rows = live.objList?.('lore') ?? null
        if (rows === null) return REFUSED
        const at = folderKeyHolder(rows, key)
        const tracked = at === null ? null : trackedOf(rows, at)
        if (at === null || tracked === null || subtreeIndexes(rows, at).length !== 1) return REFUSED
        return delegate(loreDeleteFolder(tracked, at), id, live)
    })
}

/**
 * Moves an entry, or a folder with its subtree, before `anchor` (null: last) in `container` (null: top level; undefined:
 * the container the row is shown in now). The stock move does the work and its refusals stand.
 */
export function irisLoreMove(target: LoreRef, hint: number, container: string | null | undefined, anchor: LoreRef | null, anchorHint: number): LoreOp {
    return makeOp((id, live) => {
        const rows = live.objList?.('lore') ?? null
        if (rows === null) return REFUSED
        const found = locate(rows, target, hint)
        const anchored = anchor === null ? null : locate(rows, anchor, anchorHint)
        if (found === null || (anchor !== null && anchored === null)) return REFUSED
        const shown = displayParentKeys(rows)[found.at] ?? null
        const place = { container: container === undefined ? shown : container, before: anchored === null ? null : anchored.tracked, beforeHint: anchored === null ? -1 : anchored.at }
        return delegate(loreMove(found.tracked, found.at, place), id, live)
    })
}

/**
 * `count` folder keys (the folder prefix and a fresh id) that differ from each other and from every key a row holds. Null
 * when a key stayed taken after 8 tries.
 */
export function drawFolderKeys(rows: readonly unknown[], count: number, ids: LoreIds = defaultLoreIds): string[] | null {
    const held = new Set<unknown>()
    for (const row of rows) {
        if (isLoreRow(row)) held.add(row.key)
    }
    const keys: string[] = []
    for (let n = 0; n < count; n++) {
        let key: string | null = null
        for (let tries = 0; tries < FOLDER_KEY_TRIES && key === null; tries++) {
            const candidate = LORE_FOLDER_PREFIX + ids.newFolderKey()
            if (!held.has(candidate)) key = candidate
        }
        if (key === null) return null
        held.add(key)
        keys.push(key)
    }
    return keys
}

/**
 * Sets the touched fields of one entry, one `objSet` each. The entry is found by its tracked identity (the index is only a
 * hint), and the build refuses unless every touched field still holds the value it was read with.
 */
export function irisLoreChange(tracked: LoreTracked, hint: number, set: IrisLoreSet, before: IrisLoreBefore): LoreOp {
    return makeOp((_id, live) => {
        const rows = live.objList?.('lore') ?? null
        if (rows === null) return REFUSED
        const i = resolveTracked(rows, tracked, hint)
        if (i === null) return REFUSED
        const row = rows[i]
        if (!isLoreRow(row) || row.mode === 'folder' || row.mode === 'child') return REFUSED
        const fields = LORE_SET_ORDER.filter((field) => set[field] !== undefined)
        if (fields.length === 0) return REFUSED
        const drafts: ObjDraft[] = []
        for (const field of fields) {
            const value = set[field]
            if (value === undefined || !readingHolds(row, field, before[field])) return REFUSED
            const after: ObjFieldValue = { had: true, value }
            drafts.push({ op: 'objSet', list: 'lore', index: i, field, after })
        }
        return ready(labelOf('edit', displayNameOf(row), fields.length === 1 ? { field: fields[0] } : {}), drafts, null, { index: i })
    })
}

function regexRowsOf(live: LiveReader): readonly unknown[] | null {
    const rows = live.objList?.('regex') ?? null
    return rows !== null && Array.isArray(rows) && isJsonSafe(rows) ? rows : null
}

function regexLabel(action: 'add' | 'edit', name: string | null): ObjLabel {
    return { kind: 'obj', list: 'regex', action, name }
}

function regexOp(run: (live: LiveReader) => ObjBuildResult): RegexOp {
    let landing: number | null = null
    return {
        build: (_id, live) => {
            const result = run(live)
            landing = result.ok ? 0 : null
            return result
        },
        landed: () => landing,
        landedDeletedId: () => null,
    }
}

/** Appends one script at the end of the list: one `objInsert`. A flag text turns custom flags on in the same entry. */
export function irisRegexAdd(values: IrisRegexValues): RegexOp {
    return regexOp((live) => {
        const rows = regexRowsOf(live)
        if (rows === null) return REFUSED_RESULT
        const entry: ObjEntry = { comment: values.comment, in: values.in, out: values.out, type: values.type }
        if (values.flag !== null) {
            entry.flag = values.flag
            entry.ableFlag = true
        }
        return { ok: true, label: regexLabel('add', values.comment === '' ? null : values.comment), drafts: [{ op: 'objInsert', list: 'regex', index: rows.length, entry }], coalesceKey: null }
    })
}

/**
 * Sets the touched fields of one script, one `objSet` each. The script is found by the Studio identity rule (`targetOf`),
 * so the write lands only on a row equal to the JSON it was read with. A flag text sets `flag` and `ableFlag`; `null` turns
 * `ableFlag` off and keeps the flag text.
 */
export function irisRegexChange(expectedJson: string, hint: number, twins: number, set: IrisRegexSet): RegexOp {
    return regexOp((live) => {
        const rows = regexRowsOf(live)
        if (rows === null) return REFUSED_RESULT
        const at = targetOf(rows, expectedJson, hint, twins)
        if (at === null || classifyRegexRow(rows[at]).kind !== 'ok') return REFUSED_RESULT
        const row = rows[at] as Record<string, unknown>
        const drafts: ObjDraft[] = []
        const put = (field: string, value: string | boolean): void => {
            drafts.push({ op: 'objSet', list: 'regex', index: at, field, after: { had: true, value } })
        }
        for (const field of ['comment', 'in', 'out', 'type'] as const) {
            const value = set[field]
            if (value !== undefined && row[field] !== value) put(field, value)
        }
        if (typeof set.flag === 'string') {
            if (row.flag !== set.flag) put('flag', set.flag)
            if (row.ableFlag !== true) put('ableFlag', true)
        } else if (set.flag === null && row.ableFlag === true) {
            put('ableFlag', false)
        }
        if (drafts.length === 0) return UNCHANGED_RESULT
        const name = typeof row.comment === 'string' && row.comment !== '' ? row.comment : null
        return { ok: true, label: regexLabel('edit', name), drafts, coalesceKey: null }
    })
}

// ---------------------------------------------------------------- the scratch store

const ADDED = -1

type Scratch = { rows: unknown[], tags: number[] }

function scratchOf(live: readonly unknown[]): Scratch | null {
    const rows: unknown[] = []
    for (const row of live) {
        const copy = toPlainJson(row)
        if (copy === undefined) return null
        rows.push(copy)
    }
    return { rows, tags: rows.map((_, i) => i) }
}

function scratchReader(rows: unknown[]): LiveReader {
    return {
        field: () => ({ had: false }),
        greetings: () => null,
        fmIndex: () => null,
        objList: () => rows,
    }
}

/**
 * Applies the drafts of one step to the copy as the store does: an insert splices a plain copy, a remove splices, a set
 * assigns on the element in place. The tags of a moved block are carried across its removes and inserts: a move removes
 * its rows in descending order and inserts them in ascending order, so the tags come back last in, first out and each
 * row keeps its own; an insert of any other step is a new row. False when a draft cannot be applied.
 */
function applyDrafts(scratch: Scratch, drafts: readonly ObjDraft[], move: boolean): boolean {
    const carried: number[] = []
    for (const draft of drafts) {
        if (draft.op === 'objInsert') {
            const copy: JsonValue | undefined = toPlainJson(draft.entry)
            if (copy === undefined || draft.index < 0 || draft.index > scratch.rows.length) return false
            scratch.rows.splice(draft.index, 0, copy)
            scratch.tags.splice(draft.index, 0, move ? carried.pop() ?? ADDED : ADDED)
        } else if (draft.op === 'objRemove') {
            if (draft.index < 0 || draft.index >= scratch.rows.length) return false
            scratch.rows.splice(draft.index, 1)
            carried.push(scratch.tags.splice(draft.index, 1)[0])
        } else if (draft.op === 'objSet') {
            const element = scratch.rows[draft.index]
            if (!isJsonObject(element as JsonValue | undefined)) return false
            const target = element as Record<string, unknown>
            if (!draft.after.had) {
                delete target[draft.field]
            } else {
                const value = toPlainJson(draft.after.value)
                if (value === undefined) return false
                target[draft.field] = value
            }
        } else {
            return false
        }
    }
    return true
}

// ---------------------------------------------------------------- planners of the row lists

export type PlanFailure = { ok: false, change: number, error: string }

/** What the live write of one change is given: where its entry sits now, and for a move where its anchor and destination sit. */
export type RowPlanStep = {
    change: number
    hint: number
    anchorHint: number | null
    /** A regex move's destination in the coordinates of the list without the row. */
    to: number | null
    /** A lore move's shown container. */
    container: string | null
    from: IrisListPosition | null
    after: IrisListPosition | null
    /** The drafts the step's builder produced. */
    drafts: readonly ObjDraft[]
}

export type RowPlan = { ok: true, steps: RowPlanStep[], expected: unknown[] } | PlanFailure

/**
 * A folder is named by its folder key (`container`, `key`): the key of an existing folder as read, or one drawn for a folder
 * an earlier change creates. A move without `container` keeps the container the row is shown in.
 */
export type LorePlanChange =
    | { op: 'add', values: IrisLoreValues, id: string, container?: string | null }
    | { op: 'addFolder', name: string, key: string, container: string | null }
    | { op: 'change', at: number, set: IrisLoreSet, before: IrisLoreBefore }
    | { op: 'renameFolder', at: number, name: string, before: IrisReading }
    | { op: 'delete', at: number }
    | { op: 'deleteFolder', at: number }
    | { op: 'move', at: number, anchorAt: number | null, container?: string | null }

export type RegexPlanChange =
    | { op: 'add', values: IrisRegexValues }
    | { op: 'change', at: number, json: string, twins: number, set: IrisRegexSet }
    | { op: 'delete', at: number, json: string, twins: number }
    | { op: 'move', at: number, json: string, twins: number, anchorAt: number | null }

function fail(change: number, op: string, error: string): PlanFailure {
    return { ok: false, change: change + 1, error: `Change ${change + 1} (${op}): ${error}` }
}

/** The display name of the folder holding `key`: empty for an unnamed folder. */
function folderNameOf(rows: readonly unknown[], key: string): string {
    const folder = rows.find((row) => isFolderRow(row) && row.key === key)
    return displayNameOf(folder) ?? ''
}

/** Where the row at `index` is shown now, and the sibling shown directly after it. */
function lorePosition(rows: readonly unknown[], index: number): IrisListPosition {
    const place = siblingPlace(rows, index)
    const parents = displayParentKeys(rows)
    let before: IrisListPosition['before'] = null
    for (let k = index + 1; k < rows.length; k++) {
        if (parents[k] !== place.container) continue
        before = { name: displayNameOf(rows[k]) ?? '', folder: isFolderRow(rows[k]) }
        break
    }
    return { n: place.n, total: place.total, folder: place.container === null ? null : folderNameOf(rows, place.container), top: place.container === null, before }
}

/** The ref of the row at `at`: a folder by its key, which must be held by that one folder row; any other row by its tracked identity. */
function refOf(rows: readonly unknown[], at: number): LoreRef | 'shared' | null {
    const row = rows[at]
    if (isLoreRow(row) && row.mode === 'folder') {
        if (!isFolderRow(row)) return null
        return folderKeyHolder(rows, row.key) === at ? { folderKey: row.key } : 'shared'
    }
    const tracked = trackedOf(rows, at)
    return tracked === null ? null : { tracked }
}

const SHARED_KEY = 'Two folders share one internal key, so Iris cannot address this folder. Handle it in Studio.'
const NOT_FOUND = 'The entry is not in the lorebook.'
const TARGET_LOST = 'The entry has no id and is inside a folder an earlier change of this suggestion moved, so it cannot be found again. Change it before moving the folder, or in a suggestion of its own.'
const ANCHOR_LOST = 'The entry to place it before has no id and an earlier change of this suggestion moved it, so it cannot be found again. Place it before another entry, or move that entry in a suggestion of its own.'
const ANCHOR_ELSEWHERE = 'The entry or folder to place it before is not shown in the destination at that point. Name one that is, or leave before out to place it last.'
const OWN_SUBTREE = 'A folder cannot be moved into itself or into a folder inside it.'
const NEUTRAL = 'It cannot be applied to this lorebook at that point.'

function countText(count: number, one: string, many: string): string {
    return `${count} ${count === 1 ? one : many}`
}

/**
 * Runs the builders of the lorebook changes, in order, against a copy of `live`. A target and an anchor are named by their
 * index in `live`; the identity of each (an entry's tracked identity, a folder's key) is taken once, before the first draft,
 * as the live writes take it.
 */
export function planLore(live: readonly unknown[], changes: readonly LorePlanChange[]): RowPlan {
    const scratch = scratchOf(live)
    if (scratch === null) return fail(0, 'list', 'The lorebook holds a value Iris cannot copy.')
    const { rows, tags } = scratch
    const reader = scratchReader(rows)
    const refs = new Map<number, LoreRef>()
    for (let k = 0; k < changes.length; k++) {
        const change = changes[k]
        const wanted = change.op === 'add' || change.op === 'addFolder' ? [] : change.op === 'move' ? [change.at, ...(change.anchorAt === null ? [] : [change.anchorAt])] : [change.at]
        for (const at of wanted) {
            if (refs.has(at)) continue
            const found = refOf(rows, at)
            if (found === 'shared') return fail(k, change.op, SHARED_KEY)
            if (found === null) return fail(k, change.op, NOT_FOUND)
            refs.set(at, found)
        }
    }
    const steps: RowPlanStep[] = []
    for (let k = 0; k < changes.length; k++) {
        const change = changes[k]
        let hint = rows.length
        let anchorHint: number | null = null
        let container: string | null = null
        let ref: LoreRef | undefined
        let anchorRef: LoreRef | null = null
        let op: LoreOp
        if (change.op === 'add') {
            op = irisLoreAdd(change.values, change.id, change.container ?? null)
        } else if (change.op === 'addFolder') {
            op = irisLoreAddFolder(change.name, change.container, change.key)
        } else {
            hint = tags.indexOf(change.at)
            ref = refs.get(change.at)
            if (hint === -1 || ref === undefined) return fail(k, change.op, NOT_FOUND)
            if (change.op === 'change' || change.op === 'delete') {
                if (!('tracked' in ref)) return fail(k, change.op, NEUTRAL)
                op = change.op === 'change' ? irisLoreChange(ref.tracked, hint, change.set, change.before) : loreDelete(ref.tracked, hint)
            } else if (change.op === 'renameFolder') {
                if (!('folderKey' in ref)) return fail(k, change.op, NEUTRAL)
                op = irisLoreRenameFolder(ref.folderKey, hint, change.name, change.before)
            } else if (change.op === 'deleteFolder') {
                if (!('folderKey' in ref)) return fail(k, change.op, NEUTRAL)
                const counts = folderDeleteCounts(rows, hint)
                if (counts.entries + counts.folders > 0) {
                    return fail(k, change.op, `The folder still holds ${countText(counts.entries, 'entry', 'entries')} and ${countText(counts.folders, 'folder', 'folders')} after the earlier changes. Move or delete each first, each as its own change.`)
                }
                op = irisLoreDeleteFolder(ref.folderKey, hint)
            } else {
                const shown = displayParentKeys(rows)[hint] ?? null
                container = change.container === undefined ? shown : change.container
                const moved = rows[hint]
                if (container !== null && isFolderRow(moved)) {
                    const own = subtreeIndexes(rows, hint).map((i) => rows[i]).filter(isFolderRow).map((row) => row.key)
                    if (own.includes(container)) return fail(k, change.op, OWN_SUBTREE)
                }
                anchorRef = change.anchorAt === null ? null : refs.get(change.anchorAt) ?? null
                anchorHint = change.anchorAt === null ? null : tags.indexOf(change.anchorAt)
                op = irisLoreMove(ref, hint, container, anchorRef, anchorHint ?? -1)
            }
        }
        const fromPosition = change.op === 'move' ? lorePosition(rows, hint) : null
        const built = op.build(`plan-${k}`, reader)
        if (built.ok === false) {
            if (built.reason === 'unchanged') return fail(k, change.op, 'It would change nothing.')
            if (ref !== undefined && 'tracked' in ref && resolveTracked(rows, ref.tracked, hint) === null) return fail(k, change.op, TARGET_LOST)
            const anchor = anchorRef === null ? null : locate(rows, anchorRef, anchorHint ?? -1)
            if (anchorRef !== null && anchor === null) return fail(k, change.op, ANCHOR_LOST)
            if (anchor !== null && (displayParentKeys(rows)[anchor.at] ?? null) !== container) return fail(k, change.op, ANCHOR_ELSEWHERE)
            return fail(k, change.op, NEUTRAL)
        }
        if (!applyDrafts(scratch, built.drafts, change.op === 'move')) return fail(k, change.op, 'It cannot be applied to this lorebook.')
        let landed = -1
        if (change.op === 'move') {
            landed = tags.indexOf(change.at)
        } else if (change.op === 'add' || change.op === 'addFolder') {
            const inserted = built.drafts.find((draft) => draft.op === 'objInsert')
            landed = inserted !== undefined && inserted.op === 'objInsert' ? inserted.index : -1
        }
        steps.push({ change: k, hint, anchorHint, to: null, container, from: fromPosition, after: landed === -1 ? null : lorePosition(rows, landed), drafts: built.drafts })
    }
    return { ok: true, steps, expected: rows }
}

function regexPosition(total: number, index: number): IrisListPosition {
    return { n: index + 1, total, folder: null, top: true, before: null }
}

/** Runs the builders of the regex script changes, in order, against a copy of `live`; the targets are named by their index in `live`. */
export function planRegex(live: readonly unknown[], changes: readonly RegexPlanChange[]): RowPlan {
    const scratch = scratchOf(live)
    if (scratch === null) return fail(0, 'list', 'The regex scripts hold a value Iris cannot copy.')
    const { rows, tags } = scratch
    const reader = scratchReader(rows)
    const steps: RowPlanStep[] = []
    for (let k = 0; k < changes.length; k++) {
        const change = changes[k]
        let hint = rows.length
        let anchorHint: number | null = null
        let to: number | null = null
        let op: RegexOp
        if (change.op === 'add') {
            op = irisRegexAdd(change.values)
        } else {
            hint = tags.indexOf(change.at)
            if (hint === -1) return fail(k, change.op, 'The script is not in the list.')
            if (change.op === 'change') {
                op = irisRegexChange(change.json, hint, change.twins, change.set)
            } else if (change.op === 'delete') {
                op = regexDelete(JSON.parse(change.json) as unknown, hint, change.twins)
            } else {
                anchorHint = change.anchorAt === null ? null : tags.indexOf(change.anchorAt)
                to = anchorHint === null ? rows.length - 1 : anchorHint > hint ? anchorHint - 1 : anchorHint
                op = regexMove(JSON.parse(change.json) as unknown, hint, { to }, change.twins)
            }
        }
        const fromPosition = change.op === 'move' ? regexPosition(rows.length, hint) : null
        const built = op.build(`plan-${k}`, reader)
        if (built.ok === false) {
            return fail(k, change.op, built.reason === 'unchanged' ? 'It would change nothing.' : 'It cannot be applied to this list.')
        }
        if (!applyDrafts(scratch, built.drafts, change.op === 'move')) return fail(k, change.op, 'It cannot be applied to this list.')
        const landed = change.op === 'move' ? tags.indexOf(change.at) : -1
        steps.push({ change: k, hint, anchorHint, to, container: null, from: fromPosition, after: landed === -1 ? null : regexPosition(rows.length, landed), drafts: built.drafts })
    }
    return { ok: true, steps, expected: rows }
}

// ---------------------------------------------------------------- planner of the greetings

export type GreetingPlanChange =
    | { op: 'add', text: string }
    | { op: 'change', at: number, text: string }
    | { op: 'delete', at: number }
    | { op: 'move', at: number, anchorAt: number | null }

export type GreetingPlanStep = {
    change: number
    hint: number
    /** The text the step edits, deletes or moves, read from the list as the plan holds it; null for an add. */
    beforeText: string | null
    /** A move's destination in the coordinates of the list without the entry. */
    to: number | null
    /** The list before this step. */
    arrayBefore: string[]
    from: IrisListPosition | null
    after: IrisListPosition | null
}

export type GreetingPlan = { ok: true, steps: GreetingPlanStep[], expected: string[] } | PlanFailure

/** Plans the greeting changes over a string array, in order. A move's `to` is in the coordinates after its removal. */
export function planGreetings(live: readonly string[], changes: readonly GreetingPlanChange[]): GreetingPlan {
    const list = [...live]
    const tags = list.map((_, i) => i)
    const steps: GreetingPlanStep[] = []
    for (let k = 0; k < changes.length; k++) {
        const change = changes[k]
        const arrayBefore = [...list]
        if (change.op === 'add') {
            list.push(change.text)
            tags.push(ADDED)
            steps.push({ change: k, hint: arrayBefore.length, beforeText: null, to: null, arrayBefore, from: null, after: null })
            continue
        }
        const hint = tags.indexOf(change.at)
        if (hint === -1) return fail(k, change.op, 'The greeting is not in the list.')
        const beforeText = list[hint]
        if (change.op === 'change') {
            if (list[hint] === change.text) return fail(k, change.op, 'It would change nothing.')
            list[hint] = change.text
            steps.push({ change: k, hint, beforeText, to: null, arrayBefore, from: null, after: null })
        } else if (change.op === 'delete') {
            list.splice(hint, 1)
            tags.splice(hint, 1)
            steps.push({ change: k, hint, beforeText, to: null, arrayBefore, from: null, after: null })
        } else {
            const anchor = change.anchorAt === null ? null : tags.indexOf(change.anchorAt)
            const to = anchor === null ? list.length - 1 : anchor > hint ? anchor - 1 : anchor
            if (to === hint) return fail(k, change.op, 'It would change nothing.')
            list.splice(hint, 1)
            list.splice(to, 0, beforeText)
            const tag = tags.splice(hint, 1)[0]
            tags.splice(to, 0, tag)
            steps.push({ change: k, hint, beforeText, to, arrayBefore, from: regexPosition(arrayBefore.length, hint), after: regexPosition(list.length, to) })
        }
    }
    return { ok: true, steps, expected: list }
}
