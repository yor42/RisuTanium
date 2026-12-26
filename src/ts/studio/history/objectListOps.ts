// The object-list op family of the Studio history: the shapes `objInsert`, `objRemove`, `objSet`, `propSet` and
// `propField`, the obj deleted item and the obj and prop labels, as stored; their strict parsers; and the pure helpers
// every route shares (canonical JSON, anchors, identities, tag runs, inversion). It is part of the stored format: every
// shape here is refused whole by a reader that does not know it, and every function is total, so a list holding
// non-objects, cycles or bigints never throws. An insert or remove names its element as any plain JSON value, an
// object being the common case; a non-object element has no identity and is never tagged. Every list-dependent rule
// reads the tables of `objectLists.ts`.

import type { JsonObject, JsonValue } from '../../storage/blockFrame'
import { isJsonObject, sameJsonValue, toPlainJson } from '../../storage/store2/codec/normalize'
import type { LiveReader } from './historyModel'
import { fingerprintElement } from './listFingerprint'
import {
    applyTextChange,
    changesNothing,
    invertPropFieldChange,
    mergeFieldChanges,
    parsePropFieldChange,
    propFieldChangeBetween,
    propFieldValueEquals,
    readPropField,
    type PropFieldChange,
    type PropFieldKind,
    type PropFieldValue,
} from './propFieldChange'
import {
    OBJ_LIST_ANCHOR_EXCLUDED,
    OBJ_LIST_FIELDS,
    OBJ_LIST_HOLDERS,
    OBJ_LIST_IDENTITY,
    OBJ_LIST_MESSAGES,
    OBJ_LIST_ASSET_PREFIX,
    OBJ_LIST_RULES,
    OBJ_PROPS,
    type ObjFieldKind,
    type ObjIdentityRow,
    type ObjListFieldsRow,
    type ObjListName,
    type ObjListRulesRow,
    type ObjPropRow,
    type PropName,
    type TriggerSpan,
} from './objectLists'

// A list name, tables and every message key share the list names; a replaced table that drops one is a defect.
function checkTables(): void {
    const names = Object.keys(OBJ_LIST_FIELDS).sort().join(',')
    const tables: Record<string, object> = {
        OBJ_LIST_HOLDERS,
        OBJ_LIST_IDENTITY,
        OBJ_LIST_ANCHOR_EXCLUDED,
        OBJ_LIST_ASSET_PREFIX,
        OBJ_LIST_MESSAGES,
        OBJ_LIST_RULES,
    }
    for (const [name, table] of Object.entries(tables)) {
        if (Object.keys(table).sort().join(',') !== names) {
            throw new Error(`The object list table ${name} does not hold the lists of OBJ_LIST_FIELDS.`)
        }
    }
    for (const [prop, row] of Object.entries<{ readonly journal: string }>(OBJ_PROPS)) {
        if (!Object.hasOwn(OBJ_LIST_FIELDS, row.journal)) {
            throw new Error(`The object prop ${prop} names a journal list that does not exist.`)
        }
    }
}
checkTables()

// ---------------------------------------------------------------- types

export type ObjEntry = JsonObject
// A stored remove or insert names its element as plain JSON: an object (an entry) or, for the repair of an element
// that is not an entry, `null`, a string, a number, a boolean or an array. Every list shares this one shape.
export type ObjElement = JsonValue
export type ObjValue = string | number | boolean | null | ObjEntry | JsonValue[]
export type ObjFieldValue = { had: false } | { had: true; value: ObjValue }
export type PropValue = { had: false } | { had: true; value: ObjEntry }
export type IdentityKind = 'id' | 'folderKey' | 'content'
// Positive integers; the key set is exactly the entry's identity kinds.
export type IdentityCounts = Partial<Record<IdentityKind, number>>

// `deletedId` marks a run of ops that lists (remove) or consumes (insert) the deleted item with that id. `span` (only
// on a list whose rules row has one) names the part of the list the op covers; `created` marks the insert that created
// a list property that was absent (its inverse deletes the property again).
export type ObjInsertOp = {
    op: 'objInsert'
    list: ObjListName
    index: number
    entry: ObjElement
    counts: IdentityCounts
    deletedId?: string
    span?: TriggerSpan
    created?: true
}
export type ObjRemoveOp = {
    op: 'objRemove'
    list: ObjListName
    index: number
    entry: ObjElement
    counts: IdentityCounts
    deletedId?: string
    span?: TriggerSpan
    created?: true
}
export type ObjSetOp = {
    op: 'objSet'
    list: ObjListName
    index: number
    field: string
    before: ObjFieldValue
    after: ObjFieldValue
    anchorBefore: number
    anchorAfter: number
}
export type PropSetOp = { op: 'propSet'; prop: PropName; before: PropValue; after: PropValue }
// Changes one top-level key of an object property that exists, leaving every other key alone. The property's row names
// the keys it takes.
export type PropFieldOp = { op: 'propField'; prop: PropName; key: string; change: PropFieldChange }
// Replaces a stored list property that is not an array with an empty list, or back: exactly one side is the empty array
// and the other is a plain JSON value that is neither an array nor `null`. Any object list takes it, on every owner kind
// that holds the list. It carries no tag, span or `created`, so it never lists a deleted item.
export type ObjListSetOp = { op: 'objListSet'; list: ObjListName; before: JsonValue; after: JsonValue }
export type ObjFamilyOp = ObjInsertOp | ObjRemoveOp | ObjSetOp | PropSetOp | PropFieldOp | ObjListSetOp

// The writes a plan hands to a host writer. Never stored or posted.
export type ObjWrite =
    | { op: 'objInsert'; list: ObjListName; index: number; entry: ObjElement }
    | { op: 'objRemove'; list: ObjListName; index: number; created?: true }
    | { op: 'objSet'; list: ObjListName; index: number; field: string; value: ObjFieldValue }
    | { op: 'propSet'; prop: PropName; value: PropValue }
    | { op: 'propField'; prop: PropName; key: string; value: PropFieldValue }
    | { op: 'objListSet'; list: ObjListName; value: JsonValue }

export interface ObjItemEntry {
    index: number
    entry: ObjEntry
    counts: IdentityCounts
}
// One deleted item holds every row one delete removed, ascending by original index. It has no `value`, `index` or
// `sideChat` key, so a reader that only knows greeting items refuses it.
export interface ObjDeletedItem {
    id: string
    at: number
    list: ObjListName
    entries: ObjItemEntry[]
    span?: TriggerSpan
}
// An item as a plan builds it; the model stamps `at`.
export interface ObjItemDraft {
    id: string
    list: ObjListName
    entries: ObjItemEntry[]
    span?: TriggerSpan
}
export interface ObjEffect {
    list: ObjItemDraft[]
    consume: string[]
}

export type ObjAction =
    | 'add'
    | 'delete'
    | 'edit'
    | 'move'
    | 'duplicate'
    | 'import'
    | 'replace'
    | 'folderCreate'
    | 'folderRename'
    | 'folderDelete'
    | 'folderActive'
    | 'bulkActive'
    | 'newId'
    | 'link'
    | 'unlink'
    | 'reset'
const OBJ_ACTIONS: readonly string[] = [
    'add',
    'delete',
    'edit',
    'move',
    'duplicate',
    'import',
    'replace',
    'folderCreate',
    'folderRename',
    'folderDelete',
    'folderActive',
    'bulkActive',
    'newId',
    'link',
    'unlink',
    'reset',
]
function isObjAction(value: unknown): value is ObjAction {
    return typeof value === 'string' && OBJ_ACTIONS.includes(value)
}
export type ObjLabel = { kind: 'obj'; list: ObjListName; action: ObjAction; name: string | null; count?: number; field?: string }
// `field` names the property key a `propField` step changed; a property step without one has no own `field` key.
export type PropLabel = { kind: 'prop'; prop: PropName; field?: string }

export function isObjFamilyOp(op: { op: string }): op is ObjFamilyOp {
    return op.op === 'objInsert' || op.op === 'objRemove' || op.op === 'objSet' || op.op === 'propSet' || op.op === 'propField' || op.op === 'objListSet'
}

// Whether the value is the empty array, the one canonical side of an `objListSet`.
function isEmptyArray(value: unknown): boolean {
    return Array.isArray(value) && value.length === 0
}

// Whether the value is a plain JSON value an `objListSet` may name as its non-list side: not an array, not `null`.
function isNonListValue(value: JsonValue): boolean {
    return value !== null && !Array.isArray(value)
}

export function isObjListName(value: unknown): value is ObjListName {
    return typeof value === 'string' && Object.hasOwn(OBJ_LIST_FIELDS, value)
}

export function isPropName(value: unknown): value is PropName {
    return typeof value === 'string' && Object.hasOwn(OBJ_PROPS, value)
}

// How `key` of the property is stored by a `propField`, or null when the property takes no such key.
export function propFieldKindOf(prop: PropName, key: string): PropFieldKind | null {
    const row: ObjPropRow = OBJ_PROPS[prop]
    return row.fields !== undefined && Object.hasOwn(row.fields, key) ? row.fields[key] : null
}

export function rulesOf(list: ObjListName): ObjListRulesRow {
    return OBJ_LIST_RULES[list]
}

function isSpanOf(values: readonly TriggerSpan[], value: unknown): value is TriggerSpan {
    return typeof value === 'string' && values.some((span) => span === value)
}

// ---------------------------------------------------------------- canonical form, anchors, identities

function isPlainObject(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function emitCanonical(value: JsonValue): string {
    if (Array.isArray(value)) {
        return '[' + value.map(emitCanonical).join(',') + ']'
    }
    if (typeof value === 'object' && value !== null) {
        const keys = Object.keys(value).sort()
        return '{' + keys.map((key) => JSON.stringify(key) + ':' + emitCanonical(value[key])).join(',') + '}'
    }
    return JSON.stringify(value)
}

// The JSON text of the value as plain JSON with every object's keys sorted, or null when the value has no JSON form
// (a bigint, a cycle, nothing at all). Never throws. The text is emitted directly, never through a sorted object built
// by assignment, so an own `__proto__` key stays a key.
export function canonicalJson(value: unknown): string | null {
    try {
        const plain = toPlainJson(value)
        return plain === undefined ? null : emitCanonical(plain)
    } catch {
        return null
    }
}

// A shallow copy of `source` without the named top-level keys, by own-key iteration so `__proto__` stays a key.
function withoutKeys(source: Record<string, unknown>, keys: readonly string[]): Record<string, unknown> {
    const copy: Record<string, unknown> = {}
    for (const key of Object.keys(source)) {
        if (!keys.includes(key)) {
            Object.defineProperty(copy, key, { value: source[key], enumerable: true, writable: true, configurable: true })
        }
    }
    return copy
}

function excludedKeysOf(list: ObjListName): readonly string[] {
    const row: readonly string[] = OBJ_LIST_ANCHOR_EXCLUDED[list]
    return row
}

// The canonical JSON of a row as the anchor and the content identity see it: a plain object without the list's
// excluded keys, any other value whole.
function anchoredCanonical(list: ObjListName, element: unknown): string | null {
    return canonicalJson(isPlainObject(element) ? withoutKeys(element, excludedKeysOf(list)) : element)
}

// The fingerprint of the canonical form of one row; null when the row has no JSON form. Null equals nothing: every
// comparison is `a !== null && a === b`.
export function entryAnchor(list: ObjListName, element: unknown): number | null {
    const text = anchoredCanonical(list, element)
    return text === null ? null : fingerprintElement(text)
}

export type Identities = Partial<Record<IdentityKind, string>>

function nonEmptyString(value: unknown): value is string {
    return typeof value === 'string' && value !== ''
}

// The identities a row holds, or null for a non-object, which holds none. An empty id counts as no id.
export function identitiesOf(list: ObjListName, element: unknown): Identities | null {
    if (!isPlainObject(element)) {
        return null
    }
    const row: ObjIdentityRow = OBJ_LIST_IDENTITY[list]
    const found: Identities = {}
    const id = row.id === null || !Object.hasOwn(element, row.id) ? undefined : element[row.id]
    if (nonEmptyString(id)) {
        found.id = id
    }
    const folderKey = row.folder !== null && element[row.folder.whenField] === row.folder.equals ? element[row.folder.key] : undefined
    if (nonEmptyString(folderKey)) {
        found.folderKey = folderKey
    }
    if (found.id === undefined && found.folderKey === undefined && row.content) {
        const text = anchoredCanonical(list, element)
        if (text !== null) {
            found.content = text
        }
    }
    return found
}

const IDENTITY_ORDER: readonly IdentityKind[] = ['id', 'folderKey', 'content']

// The kinds an entry holds, in the fixed order `id`, `folderKey`, `content`.
export function identityKindsOf(list: ObjListName, entry: unknown): IdentityKind[] {
    const found = identitiesOf(list, entry)
    return found === null ? [] : IDENTITY_ORDER.filter((kind) => found[kind] !== undefined)
}

// A per-plan cache: each row's identities are computed once, so a plan hashes a row's canonical JSON at most once.
export type RowFacts = WeakMap<object, { identities: Identities | null }>

// How many plain-object rows hold `value` as their identity of `kind`. Non-objects hold none.
export function holdersOf(rows: readonly unknown[], list: ObjListName, kind: IdentityKind, value: string, facts: RowFacts): number {
    let total = 0
    for (const row of rows) {
        if (!isPlainObject(row)) {
            continue
        }
        let fact = facts.get(row)
        if (fact === undefined) {
            fact = { identities: identitiesOf(list, row) }
            facts.set(row, fact)
        }
        if (fact.identities?.[kind] === value) {
            total += 1
        }
    }
    return total
}

// ---------------------------------------------------------------- field values

export function objValueEquals(a: ObjFieldValue, b: ObjFieldValue): boolean {
    return a.had === b.had && (a.had === false || b.had === false || sameJsonValue(a.value, b.value))
}

export function propValueEquals(a: PropValue, b: PropValue): boolean {
    return a.had === b.had && (a.had === false || b.had === false || sameJsonValue(a.value, b.value))
}

function fieldKindOf(list: ObjListName, field: string): ObjFieldKind | null {
    const row: ObjListFieldsRow = OBJ_LIST_FIELDS[list]
    return Object.hasOwn(row.fields, field) ? row.fields[field] : null
}

// `value` as an `ObjValue`, or null for nothing. An array reads as a value; only a field of the `array` kind fits it.
function asObjValue(plain: JsonValue | undefined): ObjValue | null {
    if (plain === undefined) {
        return null
    }
    return plain
}

// The stored value of one field. A missing own key (or one holding `undefined`) reads `{ had: false }`; null means
// unreadable (a bigint, a cycle, or an array that is not the value of an `array` field of `list`, which a caller that
// names no list never reads). The kind is not checked here.
export function readObjField(element: Record<string, unknown>, field: string, list?: ObjListName): ObjFieldValue | null {
    if (!Object.hasOwn(element, field)) {
        return { had: false }
    }
    try {
        const plain = toPlainJson(element[field])
        if (plain === undefined) {
            return { had: false }
        }
        if (Array.isArray(plain) && (list === undefined || fieldKindOf(list, field) !== 'array')) {
            return null
        }
        const value = asObjValue(plain)
        return value === null && plain !== null ? null : { had: true, value }
    } catch {
        return null
    }
}

// `had: false` fits unless the list's table requires the field; a present value must be of the field's kind.
export function fieldValueFits(list: ObjListName, field: string, value: ObjFieldValue): boolean {
    const kind = fieldKindOf(list, field)
    if (kind === null) {
        return false
    }
    if (!value.had) {
        const row: ObjListFieldsRow = OBJ_LIST_FIELDS[list]
        return !(row.required ?? []).includes(field)
    }
    const stored = value.value
    switch (kind) {
        case 'text':
            return typeof stored === 'string'
        case 'number':
            return typeof stored === 'number' && Number.isFinite(stored)
        case 'bool':
            return typeof stored === 'boolean'
        case 'object':
            return isPlainObject(stored)
        case 'numberOrNull':
            return stored === null || (typeof stored === 'number' && Number.isFinite(stored))
        case 'array':
            return Array.isArray(stored)
    }
}

// The field is settable (not label-only, not unknown) and no refusal rule of the list matches the row.
export function isFieldSettable(list: ObjListName, field: string, element: Record<string, unknown>): boolean {
    if (fieldKindOf(list, field) === null) {
        return false
    }
    const row: ObjListFieldsRow = OBJ_LIST_FIELDS[list]
    return !row.refused.some((rule) => rule.field === field && element[rule.whenField] === rule.equals)
}

// ---------------------------------------------------------------- inversion and tag runs

// A new object; `entry` is shared, since ops are immutable once built.
export function invertObjOp(op: ObjFamilyOp): ObjFamilyOp {
    switch (op.op) {
        case 'objInsert':
            return {
                op: 'objRemove',
                list: op.list,
                index: op.index,
                entry: op.entry,
                counts: op.counts,
                ...(op.deletedId === undefined ? {} : { deletedId: op.deletedId }),
                ...(op.span === undefined ? {} : { span: op.span }),
                ...(op.created === undefined ? {} : { created: op.created }),
            }
        case 'objRemove':
            return {
                op: 'objInsert',
                list: op.list,
                index: op.index,
                entry: op.entry,
                counts: op.counts,
                ...(op.deletedId === undefined ? {} : { deletedId: op.deletedId }),
                ...(op.span === undefined ? {} : { span: op.span }),
                ...(op.created === undefined ? {} : { created: op.created }),
            }
        case 'objSet':
            return {
                op: 'objSet',
                list: op.list,
                index: op.index,
                field: op.field,
                before: op.after,
                after: op.before,
                anchorBefore: op.anchorAfter,
                anchorAfter: op.anchorBefore,
            }
        case 'propSet':
            return { op: 'propSet', prop: op.prop, before: op.after, after: op.before }
        case 'propField':
            return { op: 'propField', prop: op.prop, key: op.key, change: invertPropFieldChange(op.change) }
        case 'objListSet':
            return { op: 'objListSet', list: op.list, before: op.after, after: op.before }
    }
}

// The list whose visit journal an op belongs to.
export function journalListOf(op: ObjFamilyOp): ObjListName {
    if (op.op === 'propSet' || op.op === 'propField') {
        const journal: string = OBJ_PROPS[op.prop].journal
        // `checkTables` guarantees the journal names a list.
        return journal as ObjListName
    }
    return op.list
}

// The last index of the run that starts at the tagged `objInsert` or `objRemove` at `i`: consecutive ops of the same
// kind with the same `deletedId`. The scan stops at the first op that differs in kind or tag (an untagged op, an op of
// the other kind, an `objSet`, a `propSet` or a `propField`); it never looks for a matching op further on.
export function tagRunEnd(ops: readonly ObjFamilyOp[], i: number): number {
    const first = ops[i]
    if ((first.op !== 'objInsert' && first.op !== 'objRemove') || first.deletedId === undefined) {
        return i
    }
    let end = i
    while (end + 1 < ops.length) {
        const next = ops[end + 1]
        if (next.op !== first.op || next.deletedId !== first.deletedId) {
            break
        }
        end += 1
    }
    return end
}

// A tagged remove run records each row at its original position, so its indexes must strictly descend.
export function removeRunDescends(ops: readonly ObjFamilyOp[], i: number, end: number): boolean {
    for (let k = i; k < end; k++) {
        const a = ops[k]
        const b = ops[k + 1]
        if (a.op !== 'objRemove' || b.op !== 'objRemove' || !(b.index < a.index)) {
            return false
        }
    }
    return true
}

// ---------------------------------------------------------------- strict parsers

function hasOnlyKeys(value: Record<string, unknown>, keys: readonly string[]): boolean {
    return Object.keys(value).every((key) => keys.includes(key))
}

function isIndex(value: unknown): value is number {
    return typeof value === 'number' && Number.isInteger(value) && value >= 0
}

function isHash(value: unknown): value is number {
    return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}

function isFiniteNumber(value: unknown): value is number {
    return typeof value === 'number' && Number.isFinite(value)
}

// A fresh plain copy of an object, or null when the value is not a plain object or has no JSON form.
function parsePlainObject(value: unknown): ObjEntry | null {
    if (!isPlainObject(value)) {
        return null
    }
    try {
        const plain = toPlainJson(value)
        return plain !== undefined && isJsonObject(plain) ? plain : null
    } catch {
        return null
    }
}

// A fresh plain copy of any element, or null when it has no JSON form (`undefined`, a bigint, a cycle).
function parseElement(value: unknown): { value: ObjElement } | null {
    try {
        const plain = toPlainJson(value)
        return plain === undefined ? null : { value: plain }
    } catch {
        return null
    }
}

// `counts` must hold exactly the entry's identity kinds, each a positive integer.
function parseCounts(list: ObjListName, entry: unknown, value: unknown): IdentityCounts | null {
    if (!isPlainObject(value) || !hasOnlyKeys(value, IDENTITY_ORDER)) {
        return null
    }
    const kinds = identityKindsOf(list, entry)
    const given = Object.keys(value)
    if (given.length !== kinds.length || !kinds.every((kind) => Object.hasOwn(value, kind))) {
        return null
    }
    const counts: IdentityCounts = {}
    for (const kind of kinds) {
        const count = value[kind]
        if (typeof count !== 'number' || !Number.isInteger(count) || count < 1) {
            return null
        }
        counts[kind] = count
    }
    return counts
}

function parseObjFieldValue(list: ObjListName, field: string, value: unknown): ObjFieldValue | null {
    if (!isPlainObject(value)) {
        return null
    }
    if (value.had === false) {
        if (!hasOnlyKeys(value, ['had'])) {
            return null
        }
        const absent: ObjFieldValue = { had: false }
        return fieldValueFits(list, field, absent) ? absent : null
    }
    if (value.had !== true || !hasOnlyKeys(value, ['had', 'value']) || !Object.hasOwn(value, 'value')) {
        return null
    }
    let plain: JsonValue | undefined
    try {
        plain = toPlainJson(value.value)
    } catch {
        return null
    }
    const stored = asObjValue(plain)
    if (stored === null && plain !== null) {
        return null
    }
    const parsed: ObjFieldValue = { had: true, value: stored }
    return fieldValueFits(list, field, parsed) ? parsed : null
}

function parsePropValue(value: unknown): PropValue | null {
    if (!isPlainObject(value)) {
        return null
    }
    if (value.had === false) {
        return hasOnlyKeys(value, ['had']) ? { had: false } : null
    }
    if (value.had !== true || !hasOnlyKeys(value, ['had', 'value'])) {
        return null
    }
    const plain = parsePlainObject(value.value)
    return plain === null ? null : { had: true, value: plain }
}

// The strict shape of one stored obj-family op, or null. The owner kind that may hold it is decided elsewhere.
export function parseObjOp(value: unknown): ObjFamilyOp | null {
    if (!isPlainObject(value)) {
        return null
    }
    switch (value.op) {
        case 'objInsert':
        case 'objRemove': {
            if (
                !hasOnlyKeys(value, ['op', 'list', 'index', 'entry', 'counts', 'deletedId', 'span', 'created']) ||
                !isObjListName(value.list) ||
                !isIndex(value.index)
            ) {
                return null
            }
            // Absent, or a string; null (a refusal) for anything else.
            const deletedId = value.deletedId === undefined ? undefined : typeof value.deletedId === 'string' ? value.deletedId : null
            if (deletedId === null) {
                return null
            }
            // A span belongs to a tagged op of a list whose rules row has one, and is required there; a span that
            // leaves row 0 alone never names index 0.
            const rules = rulesOf(value.list)
            let span: TriggerSpan | undefined
            if (rules.span === null || deletedId === undefined) {
                if (value.span !== undefined) {
                    return null
                }
            } else {
                if (!isSpanOf(rules.span.values, value.span) || (value.index === 0 && rules.span.noIndexZero.includes(value.span))) {
                    return null
                }
                span = value.span
            }
            // `created` is `true` on a list whose rules row names the creatable owner kinds, and on nothing else.
            if (value.created !== undefined && (value.created !== true || rules.created.length === 0)) {
                return null
            }
            // Wrapped: `null` is a legitimate element, so it cannot also be the refusal sentinel.
            const element = parseElement(value.entry)
            // A deleted item holds objects only, so a tagged op never names another element.
            if (element === null || (deletedId !== undefined && !isJsonObject(element.value))) {
                return null
            }
            const entry = element.value
            const counts = parseCounts(value.list, entry, value.counts)
            if (counts === null) {
                return null
            }
            const extra = {
                ...(deletedId === undefined ? {} : { deletedId }),
                ...(span === undefined ? {} : { span }),
                ...(value.created === undefined ? {} : { created: true as const }),
            }
            return value.op === 'objInsert'
                ? { op: 'objInsert', list: value.list, index: value.index, entry, counts, ...extra }
                : { op: 'objRemove', list: value.list, index: value.index, entry, counts, ...extra }
        }
        case 'objSet': {
            if (
                !hasOnlyKeys(value, ['op', 'list', 'index', 'field', 'before', 'after', 'anchorBefore', 'anchorAfter']) ||
                !isObjListName(value.list) ||
                !isIndex(value.index) ||
                typeof value.field !== 'string' ||
                fieldKindOf(value.list, value.field) === null ||
                !isHash(value.anchorBefore) ||
                !isHash(value.anchorAfter)
            ) {
                return null
            }
            // A field outside the list's settable table (`id`, `mode`, `bookVersion`, label-only names) is refused.
            const before = parseObjFieldValue(value.list, value.field, value.before)
            const after = parseObjFieldValue(value.list, value.field, value.after)
            return before === null || after === null
                ? null
                : {
                      op: 'objSet',
                      list: value.list,
                      index: value.index,
                      field: value.field,
                      before,
                      after,
                      anchorBefore: value.anchorBefore,
                      anchorAfter: value.anchorAfter,
                  }
        }
        case 'propSet': {
            if (!hasOnlyKeys(value, ['op', 'prop', 'before', 'after']) || !isPropName(value.prop)) {
                return null
            }
            const before = parsePropValue(value.before)
            const after = parsePropValue(value.after)
            return before === null || after === null ? null : { op: 'propSet', prop: value.prop, before, after }
        }
        case 'propField': {
            if (!hasOnlyKeys(value, ['op', 'prop', 'key', 'change']) || !isPropName(value.prop) || typeof value.key !== 'string') {
                return null
            }
            const kind = propFieldKindOf(value.prop, value.key)
            const change = kind === null ? null : parsePropFieldChange(value.change, kind)
            return change === null ? null : { op: 'propField', prop: value.prop, key: value.key, change }
        }
        case 'objListSet': {
            if (
                !hasOnlyKeys(value, ['op', 'list', 'before', 'after']) ||
                !isObjListName(value.list) ||
                !Object.hasOwn(value, 'before') ||
                !Object.hasOwn(value, 'after')
            ) {
                return null
            }
            const before = parseElement(value.before)
            const after = parseElement(value.after)
            if (before === null || after === null) {
                return null
            }
            // Exactly one side is the empty list; the other is a JSON value that is neither a list nor `null`.
            const forward = isEmptyArray(after.value) && isNonListValue(before.value)
            const inverse = isEmptyArray(before.value) && isNonListValue(after.value)
            return forward || inverse ? { op: 'objListSet', list: value.list, before: before.value, after: after.value } : null
        }
        default:
            return null
    }
}

// The strict shape of one stored obj deleted item, or null. Whether the owner kind holds the list is decided elsewhere.
export function parseObjItem(value: unknown): ObjDeletedItem | null {
    if (!isPlainObject(value) || !hasOnlyKeys(value, ['id', 'at', 'list', 'entries', 'span'])) {
        return null
    }
    if (typeof value.id !== 'string' || !isFiniteNumber(value.at) || !isObjListName(value.list) || !Array.isArray(value.entries) || value.entries.length === 0) {
        return null
    }
    // A list whose rules row has a span requires one on every item, and no other list takes one.
    const spanRule = rulesOf(value.list).span
    let span: TriggerSpan | undefined
    if (spanRule === null) {
        if (value.span !== undefined) {
            return null
        }
    } else {
        if (!isSpanOf(spanRule.values, value.span)) {
            return null
        }
        span = value.span
    }
    const entries: ObjItemEntry[] = []
    for (const raw of value.entries as unknown[]) {
        if (!isPlainObject(raw) || !hasOnlyKeys(raw, ['index', 'entry', 'counts']) || !isIndex(raw.index)) {
            return null
        }
        const entry = parsePlainObject(raw.entry)
        const counts = entry === null ? null : parseCounts(value.list, entry, raw.counts)
        if (entry === null || counts === null || (entries.length > 0 && raw.index <= entries[entries.length - 1].index)) {
            return null
        }
        if (span !== undefined && raw.index === 0 && spanRule?.noIndexZero.includes(span) === true) {
            return null
        }
        entries.push({ index: raw.index, entry, counts })
    }
    return { id: value.id, at: value.at, list: value.list, entries, ...(span === undefined ? {} : { span }) }
}

// The strict shape of one stored obj or prop label, or null.
export function parseObjLabel(value: Record<string, unknown>): ObjLabel | PropLabel | null {
    if (value.kind === 'prop') {
        if (!hasOnlyKeys(value, ['kind', 'prop', 'field']) || !isPropName(value.prop)) {
            return null
        }
        if (value.field === undefined) {
            return { kind: 'prop', prop: value.prop }
        }
        return typeof value.field === 'string' && propFieldKindOf(value.prop, value.field) !== null
            ? { kind: 'prop', prop: value.prop, field: value.field }
            : null
    }
    if (value.kind !== 'obj' || !hasOnlyKeys(value, ['kind', 'list', 'action', 'name', 'count', 'field'])) {
        return null
    }
    if (!isObjListName(value.list) || !isObjAction(value.action)) {
        return null
    }
    const name = value.name === null ? null : typeof value.name === 'string' ? value.name : undefined
    if (name === undefined) {
        return null
    }
    const label: ObjLabel = { kind: 'obj', list: value.list, action: value.action, name }
    if (value.count !== undefined) {
        if (!isIndex(value.count)) {
            return null
        }
        label.count = value.count
    }
    if (value.field !== undefined) {
        const row: ObjListFieldsRow = OBJ_LIST_FIELDS[value.list]
        if (typeof value.field !== 'string' || !(Object.hasOwn(row.fields, value.field) || row.labelOnly.includes(value.field))) {
            return null
        }
        label.field = value.field
    }
    return label
}

// The owner kinds that hold a list through `OBJ_LIST_HOLDERS`, the stored kinds only (session kinds join in the model).
export function storedHolderKindsOf(list: ObjListName): ('character' | 'chat' | 'module')[] {
    const row: Partial<Record<'character' | 'chat' | 'module', string>> = OBJ_LIST_HOLDERS[list]
    return (['character', 'chat', 'module'] as const).filter((kind) => row[kind] !== undefined)
}

// ---------------------------------------------------------------- drafts and completion

// What a builder emits. The service completes a draft against the live lists (counts, anchors, before values), so a
// builder cannot record a wrong count or anchor.
export type ObjDraft =
    | { op: 'objInsert'; list: ObjListName; index: number; entry: object; deletedId?: string; span?: TriggerSpan }
    // `nonEntry` removes an element that is not an object (and no other); without it only an object is removed.
    | { op: 'objRemove'; list: ObjListName; index: number; deletedId?: string; nonEntry?: true; span?: TriggerSpan }
    | { op: 'objSet'; list: ObjListName; index: number; field: string; after: ObjFieldValue }
    | { op: 'propSet'; prop: PropName; after: PropValue }
    // Completion reads the live value and decides how the change is stored.
    | { op: 'propField'; prop: PropName; key: string; after: PropFieldValue }
    // Replaces a list property that is stored as something other than a list with an empty list. Completion reads the
    // stored value and records it as `before`.
    | { op: 'objListSet'; list: ObjListName; after: [] }

function defineOwn(target: Record<string, unknown>, key: string, value: unknown): void {
    Object.defineProperty(target, key, { value, enumerable: true, writable: true, configurable: true })
}

// A shallow copy of the row with one field set or removed. Own-key iteration keeps an own `__proto__` key a key.
function withField(element: Record<string, unknown>, field: string, value: ObjFieldValue): Record<string, unknown> {
    const next: Record<string, unknown> = {}
    let placed = false
    for (const key of Object.keys(element)) {
        if (key === field) {
            placed = true
            if (value.had) {
                defineOwn(next, key, value.value)
            }
            continue
        }
        defineOwn(next, key, element[key])
    }
    if (!placed && value.had) {
        defineOwn(next, field, value.value)
    }
    return next
}

// The field value as plain JSON, or null when it has no JSON form.
function plainFieldValue(value: ObjFieldValue): ObjFieldValue | null {
    if (!value.had) {
        return { had: false }
    }
    try {
        const plain = toPlainJson(value.value)
        const next = asObjValue(plain)
        return next === null && plain !== null ? null : { had: true, value: next }
    } catch {
        return null
    }
}

function plainPropFieldValue(value: PropFieldValue): PropFieldValue | null {
    if (!value.had) {
        return { had: false }
    }
    try {
        const plain = toPlainJson(value.value)
        return plain === undefined ? null : { had: true, value: plain }
    } catch {
        return null
    }
}

// The property object with one key set or removed; every other key stays.
function withPropField(holder: ObjEntry, key: string, value: PropFieldValue): ObjEntry {
    const next: ObjEntry = {}
    for (const own of Object.keys(holder)) {
        if (own !== key) {
            defineOwn(next, own, holder[own])
        }
    }
    if (value.had) {
        defineOwn(next, key, value.value)
    }
    return next
}

function plainPropValue(value: PropValue): PropValue | null {
    if (!value.had) {
        return { had: false }
    }
    const plain = parsePlainObject(value.value)
    return plain === null ? null : { had: true, value: plain }
}

export type ObjCompletion = { ok: true; ops: ObjFamilyOp[] } | { ok: false; reason: 'precondition' | 'unchanged' }

// The first list named by a draft (other than a property draft) that has a restore rule and that the live reader cannot
// read as a list, or null. Checked before completion, which refuses an unreadable list without naming it. A draft
// naming an unknown list is skipped; completion refuses it. A list replacement is the repair of that very state, so it
// is skipped; every other draft on the list is still named.
export function unreadableTableListOf(drafts: readonly ObjDraft[], live: LiveReader): ObjListName | null {
    for (const draft of drafts) {
        if (draft.op === 'propSet' || draft.op === 'propField' || draft.op === 'objListSet' || !isObjListName(draft.list)) {
            continue
        }
        if (rulesOf(draft.list).restore !== null && (live.objList?.(draft.list) ?? null) === null) {
            return draft.list
        }
    }
    return null
}

// Whether every tagged op sharing one `deletedId` carries the same span (or none): one deleted item covers one span.
export function objSpanRunsAgree(ops: readonly ObjFamilyOp[]): boolean {
    const spans = new Map<string, TriggerSpan | undefined>()
    for (const op of ops) {
        if ((op.op !== 'objInsert' && op.op !== 'objRemove') || op.deletedId === undefined) {
            continue
        }
        if (spans.has(op.deletedId) && spans.get(op.deletedId) !== op.span) {
            return false
        }
        spans.set(op.deletedId, op.span)
    }
    return true
}

// Completes builder drafts into stored ops on a working copy of the live lists (shallow list copies, one read per
// list). It checks live preconditions only: range, readable row, settable field, value kinds and anchors. The stored
// shape is checked by the strict parser (Rule K), which completion deliberately does not repeat. A row whose stored
// value is not its field's kind is refused for `objSet`; inserts and removes carry such values untouched. Never throws.
export function completeObjOps(drafts: readonly ObjDraft[], live: LiveReader): ObjCompletion {
    const lists = new Map<ObjListName, unknown[] | null>()
    const props = new Map<PropName, PropValue | null>()
    const facts: RowFacts = new WeakMap()
    const listOf = (name: ObjListName): unknown[] | null => {
        if (!lists.has(name)) {
            const rows = live.objList?.(name) ?? null
            lists.set(name, rows === null ? null : rows.slice())
        }
        return lists.get(name) ?? null
    }
    const propOf = (name: PropName): PropValue | null => {
        if (!props.has(name)) {
            props.set(name, live.prop?.(name) ?? null)
        }
        return props.get(name) ?? null
    }
    const countsAfter = (list: ObjListName, rows: readonly unknown[], entry: ObjEntry): IdentityCounts => {
        const counts: IdentityCounts = {}
        const identities = identitiesOf(list, entry)
        for (const kind of identityKindsOf(list, entry)) {
            const value = identities?.[kind]
            counts[kind] = value === undefined ? 0 : holdersOf(rows, list, kind, value, facts)
        }
        return counts
    }
    // Lists the owner does not hold yet: the first insert into one records that it created the list.
    const absent = new Map<ObjListName, boolean>()
    const isAbsent = (name: ObjListName): boolean => {
        if (!absent.has(name)) {
            absent.set(name, live.objListAbsent?.(name) === true)
        }
        return absent.get(name) === true
    }
    const ops: ObjFamilyOp[] = []
    for (const draft of drafts) {
        if (draft.op === 'propSet') {
            if (!isPropName(draft.prop)) {
                return { ok: false, reason: 'precondition' }
            }
            const before = propOf(draft.prop)
            const after = plainPropValue(draft.after)
            if (before === null || after === null) {
                return { ok: false, reason: 'precondition' }
            }
            if (propValueEquals(before, after)) {
                continue
            }
            props.set(draft.prop, after)
            ops.push({ op: 'propSet', prop: draft.prop, before, after })
            continue
        }
        if (draft.op === 'propField') {
            const kind = isPropName(draft.prop) ? propFieldKindOf(draft.prop, draft.key) : null
            const holder = kind === null ? null : propOf(draft.prop)
            const after = plainPropFieldValue(draft.after)
            if (kind === null || holder === null || !holder.had || after === null) {
                return { ok: false, reason: 'precondition' }
            }
            const before = readPropField(holder.value, draft.key)
            if (propFieldValueEquals(before, after)) {
                continue
            }
            props.set(draft.prop, { had: true, value: withPropField(holder.value, draft.key, after) })
            ops.push({ op: 'propField', prop: draft.prop, key: draft.key, change: propFieldChangeBetween(kind, before, after) })
            continue
        }
        if (!isObjListName(draft.list)) {
            return { ok: false, reason: 'precondition' }
        }
        if (draft.op === 'objListSet') {
            // Read before `listOf`, which answers null for the very state this op replaces. A reader that cannot give
            // the raw value (a session reader) refuses.
            const raw = live.objListRaw?.(draft.list) ?? null
            const stored = raw === null || raw.value === undefined ? null : parseElement(raw.value)
            if (!Array.isArray(draft.after) || draft.after.length !== 0 || stored === null || !isNonListValue(stored.value) || listOf(draft.list) !== null) {
                return { ok: false, reason: 'precondition' }
            }
            const text = canonicalJson(stored.value)
            if (text === null || text !== canonicalJson(raw?.value)) {
                return { ok: false, reason: 'precondition' }
            }
            lists.set(draft.list, [])
            ops.push({ op: 'objListSet', list: draft.list, before: stored.value, after: [] })
            continue
        }
        const rows = listOf(draft.list)
        if (rows === null) {
            return { ok: false, reason: 'precondition' }
        }
        switch (draft.op) {
            case 'objInsert': {
                const entry = parsePlainObject(draft.entry)
                // The range check is deliberately not an integer check: the strict op parse (Rule K) refuses a
                // non-integer index, so that parse is what keeps such an op out of a record.
                if (entry === null || !(draft.index >= 0 && draft.index <= rows.length)) {
                    return { ok: false, reason: 'precondition' }
                }
                rows.splice(draft.index, 0, entry)
                const created = rulesOf(draft.list).created.length > 0 && isAbsent(draft.list)
                if (created) {
                    absent.set(draft.list, false)
                }
                ops.push({
                    op: 'objInsert',
                    list: draft.list,
                    index: draft.index,
                    entry,
                    counts: countsAfter(draft.list, rows, entry),
                    ...(draft.deletedId === undefined ? {} : { deletedId: draft.deletedId }),
                    ...(draft.span === undefined ? {} : { span: draft.span }),
                    ...(created ? { created: true as const } : {}),
                })
                break
            }
            case 'objRemove': {
                const row = rows[draft.index]
                if (draft.nonEntry === true) {
                    // Untagged and not an object, with a JSON form: no identity and no deleted item.
                    const element = isPlainObject(row) || draft.deletedId !== undefined ? null : parseElement(row)
                    if (element === null) {
                        return { ok: false, reason: 'precondition' }
                    }
                    rows.splice(draft.index, 1)
                    ops.push({ op: 'objRemove', list: draft.list, index: draft.index, entry: element.value, counts: {} })
                    break
                }
                const entry = isPlainObject(row) ? parsePlainObject(row) : null
                if (entry === null) {
                    return { ok: false, reason: 'precondition' }
                }
                // Holders before the removal, this row included.
                const counts = countsAfter(draft.list, rows, entry)
                rows.splice(draft.index, 1)
                ops.push({
                    op: 'objRemove',
                    list: draft.list,
                    index: draft.index,
                    entry,
                    counts,
                    ...(draft.deletedId === undefined ? {} : { deletedId: draft.deletedId }),
                    ...(draft.span === undefined ? {} : { span: draft.span }),
                })
                break
            }
            case 'objSet': {
                const row = rows[draft.index]
                if (!isPlainObject(row) || !isFieldSettable(draft.list, draft.field, row)) {
                    return { ok: false, reason: 'precondition' }
                }
                const before = readObjField(row, draft.field, draft.list)
                const after = plainFieldValue(draft.after)
                // A stored value of another kind than the field's (MC-4090), or an `after` of one, is refused.
                if (before === null || after === null || !fieldValueFits(draft.list, draft.field, before) || !fieldValueFits(draft.list, draft.field, after)) {
                    return { ok: false, reason: 'precondition' }
                }
                if (objValueEquals(before, after)) {
                    continue
                }
                const next = withField(row, draft.field, after)
                const anchorBefore = entryAnchor(draft.list, row)
                const anchorAfter = entryAnchor(draft.list, next)
                if (anchorBefore === null || anchorAfter === null) {
                    return { ok: false, reason: 'precondition' }
                }
                rows[draft.index] = next
                ops.push({ op: 'objSet', list: draft.list, index: draft.index, field: draft.field, before, after, anchorBefore, anchorAfter })
                break
            }
        }
    }
    return ops.length === 0 ? { ok: false, reason: 'unchanged' } : { ok: true, ops }
}

// ---------------------------------------------------------------- the planner

export type ObjFailure =
    | { kind: 'tag'; run: 'insert' | 'remove'; deletedId: string; at: number }
    | { kind: 'count'; list: ObjListName; at: number }
    // `list` is null for a property op. Covers an anchor, range, field, unreadable row, property and run order failure.
    | { kind: 'changed'; list: ObjListName | null; at: number }
    // The list has a restore rule and the owner does not hold it as a list.
    | { kind: 'unreadable'; list: ObjListName; at: number }

export type ObjPlan =
    // `propEnds` holds, per property the plan read, its first live reading and its final working value.
    | { ok: true; writes: ObjWrite[]; executed: ObjFamilyOp[]; effect: ObjEffect; propEnds: Map<PropName, { before: PropValue; after: PropValue }> }
    | { ok: false; failure: ObjFailure }

// The span the run starting at `ops[i]` carries, as the part of an item or draft it stamps.
function runSpanOf(ops: readonly ObjFamilyOp[], i: number): { span?: TriggerSpan } {
    const first = ops[i]
    return (first.op === 'objInsert' || first.op === 'objRemove') && first.span !== undefined ? { span: first.span } : {}
}

function runRemoves(ops: readonly ObjFamilyOp[], i: number, end: number): ObjItemEntry[] {
    const entries: ObjItemEntry[] = []
    for (let k = end; k >= i; k--) {
        const op = ops[k]
        if (op.op === 'objRemove' && isJsonObject(op.entry)) {
            entries.push({ index: op.index, entry: op.entry, counts: op.counts })
        }
    }
    return entries
}

// The first op of a tagged remove run that does not descend, as an index into `ops`.
function firstNonDescending(ops: readonly ObjFamilyOp[], i: number, end: number): number {
    for (let k = i; k < end; k++) {
        const a = ops[k]
        const b = ops[k + 1]
        if (a.op !== 'objRemove' || b.op !== 'objRemove' || !(b.index < a.index)) {
            return k + 1
        }
    }
    return i
}

// Plans the ops of one step on working copies of the live lists, all or nothing: a refusal leaves the live arrays
// untouched and no write is returned. Tagged runs (consecutive same-kind ops with one `deletedId`) list or consume a
// deleted item as a unit when `tags` is set; with `tags` off they apply with no listing check and no effect (the
// witness plan of `already`). A tagged remove run must strictly descend, so every recorded index is the row's original
// position; that holds on every route and with or without tags.
export function planObjStep(ops: readonly ObjFamilyOp[], live: LiveReader, listed: ReadonlySet<string>, tags = true): ObjPlan {
    const lists = new Map<ObjListName, unknown[] | null>()
    const props = new Map<PropName, PropValue | null>()
    const propStarts = new Map<PropName, PropValue>()
    const listing = new Set(listed)
    const runItems = new Map<string, ObjItemDraft>()
    const writes: ObjWrite[] = []
    const facts: RowFacts = new WeakMap()
    // The hash of a property's working text, by key, as the last text op of the plan left it, so a run of ops on one
    // text hashes it once. A value op on the key and a `propSet` of the property drop it: the text is then unknown.
    const textHashes = new Map<PropName, Map<string, number>>()
    const listOf = (name: ObjListName): unknown[] | null => {
        if (!lists.has(name)) {
            const rows = live.objList?.(name) ?? null
            lists.set(name, rows === null ? null : rows.slice())
        }
        return lists.get(name) ?? null
    }
    const propOf = (name: PropName): PropValue | null => {
        if (!props.has(name)) {
            const read = live.prop?.(name) ?? null
            props.set(name, read)
            if (read !== null) {
                propStarts.set(name, read)
            }
        }
        return props.get(name) ?? null
    }
    // The per-list working state of a list replacement is the rows in `lists` (null while the list is a non-array) plus,
    // while it is a non-array, its value in `nonLists`. The raw reading seeds both once, with whether the property was
    // present at seeding; `presentNow` overrides that once an earlier op of the plan made the property a list.
    const raws = new Map<ObjListName, { present: boolean; value: JsonValue | undefined } | null>()
    const nonLists = new Map<ObjListName, JsonValue>()
    const presentNow = new Map<ObjListName, boolean>()
    const rawOf = (name: ObjListName): { present: boolean; value: JsonValue | undefined } | null => {
        if (!raws.has(name)) {
            raws.set(name, live.objListRaw?.(name) ?? null)
        }
        return raws.get(name) ?? null
    }
    // T1: a list with a restore rule that the owner does not hold as a list is refused whole, on every route.
    const unreadable = (list: ObjListName, at: number): ObjFailure | null =>
        rulesOf(list).restore !== null && listOf(list) === null ? { kind: 'unreadable', list, at } : null
    // P3: an op whose span leaves row 0 alone never names index 0.
    const touchesHeader = (op: ObjInsertOp | ObjRemoveOp): boolean =>
        op.index === 0 && op.span !== undefined && rulesOf(op.list).span?.noIndexZero.includes(op.span) === true
    const applyOne = (op: ObjFamilyOp, at: number): ObjFailure | null => {
        // A list replacement is the repair of the state T1 refuses, so it is decided on the working state alone.
        if (op.op === 'objListSet') {
            const raw = rawOf(op.list)
            const rows = listOf(op.list)
            if (raw === null) {
                return { kind: 'changed', list: op.list, at }
            }
            if (isEmptyArray(op.after)) {
                // Non-list value -> empty list: the working state must still be that very value.
                const current = nonLists.has(op.list) ? nonLists.get(op.list) : raw.value
                const wanted = canonicalJson(op.before)
                if (rows !== null || current === undefined || wanted === null || wanted !== canonicalJson(current)) {
                    return { kind: 'changed', list: op.list, at }
                }
                lists.set(op.list, [])
                nonLists.delete(op.list)
                presentNow.set(op.list, true)
                writes.push({ op: 'objListSet', list: op.list, value: op.after })
                return null
            }
            // Empty list -> non-list value. The working rows decide, never the live value: earlier removes of the same
            // plan may have emptied the rows while the live list still holds them. Where the empty list would be
            // merely absent or the witness (`tags` off) would pass on any empty list, it proves nothing and is refused.
            if (!tags || rows === null || rows.length !== 0 || !(presentNow.get(op.list) ?? (raw.present && raw.value !== null))) {
                return { kind: 'changed', list: op.list, at }
            }
            lists.set(op.list, null)
            nonLists.set(op.list, op.after)
            writes.push({ op: 'objListSet', list: op.list, value: op.after })
            return null
        }
        if (op.op !== 'propSet' && op.op !== 'propField') {
            const refused = unreadable(op.list, at)
            if (refused !== null) {
                return refused
            }
        }
        if ((op.op === 'objInsert' || op.op === 'objRemove') && touchesHeader(op)) {
            return { kind: 'changed', list: op.list, at }
        }
        switch (op.op) {
            case 'objInsert': {
                const rows = listOf(op.list)
                // Not an integer check: the strict op parse (Rule K) is what refuses a non-integer index, in a
                // stored record and in a completed op alike.
                if (rows === null || !(op.index >= 0 && op.index <= rows.length)) {
                    return { kind: 'changed', list: op.list, at }
                }
                // The `already` witness (`tags` off) rests on identity counts, which a non-object has none of: it
                // would pass wherever the list is long enough and prove nothing, so it is refused.
                if (!tags && !isPlainObject(op.entry)) {
                    return { kind: 'changed', list: op.list, at }
                }
                rows.splice(op.index, 0, op.entry)
                const identities = identitiesOf(op.list, op.entry)
                for (const kind of identityKindsOf(op.list, op.entry)) {
                    const value = identities?.[kind]
                    // At most the recorded holders: a holder gone elsewhere is fine, a new one is not.
                    if (value === undefined || holdersOf(rows, op.list, kind, value, facts) > (op.counts[kind] ?? 0)) {
                        return { kind: 'count', list: op.list, at }
                    }
                }
                writes.push({ op: 'objInsert', list: op.list, index: op.index, entry: op.entry })
                return null
            }
            case 'objRemove': {
                const rows = listOf(op.list)
                const row = rows?.[op.index]
                if (rows !== null && !isPlainObject(op.entry)) {
                    // A non-object element: the row must read as exactly this element, by canonical text (an
                    // object's text starts with a brace, so an object row never matches).
                    const text = canonicalJson(row)
                    if (isPlainObject(row) || text === null || text !== canonicalJson(op.entry)) {
                        return { kind: 'changed', list: op.list, at }
                    }
                    rows.splice(op.index, 1)
                    writes.push({ op: 'objRemove', list: op.list, index: op.index, ...(op.created === undefined ? {} : { created: op.created }) })
                    return null
                }
                // An object entry never removes a non-object.
                if (rows === null || !isPlainObject(row)) {
                    return { kind: 'changed', list: op.list, at }
                }
                const anchor = entryAnchor(op.list, row)
                if (anchor === null || anchor !== entryAnchor(op.list, op.entry)) {
                    return { kind: 'changed', list: op.list, at }
                }
                rows.splice(op.index, 1)
                writes.push({ op: 'objRemove', list: op.list, index: op.index, ...(op.created === undefined ? {} : { created: op.created }) })
                return null
            }
            case 'objSet': {
                const rows = listOf(op.list)
                const row = rows?.[op.index]
                if (rows === null || !isPlainObject(row) || !isFieldSettable(op.list, op.field, row)) {
                    return { kind: 'changed', list: op.list, at }
                }
                const anchor = entryAnchor(op.list, row)
                const current = readObjField(row, op.field, op.list)
                if (anchor === null || anchor !== op.anchorBefore || current === null || !objValueEquals(current, op.before)) {
                    return { kind: 'changed', list: op.list, at }
                }
                rows[op.index] = withField(row, op.field, op.after)
                writes.push({ op: 'objSet', list: op.list, index: op.index, field: op.field, value: op.after })
                return null
            }
            case 'propSet': {
                const current = propOf(op.prop)
                if (current === null || !propValueEquals(current, op.before)) {
                    return { kind: 'changed', list: null, at }
                }
                props.set(op.prop, op.after)
                textHashes.delete(op.prop)
                writes.push({ op: 'propSet', prop: op.prop, value: op.after })
                return null
            }
            case 'propField': {
                const holder = propOf(op.prop)
                if (holder === null || !holder.had) {
                    return { kind: 'changed', list: null, at }
                }
                const current = readPropField(holder.value, op.key)
                const change = op.change
                let next: PropFieldValue
                if (change.kind === 'value') {
                    if (!propFieldValueEquals(current, change.before)) {
                        return { kind: 'changed', list: null, at }
                    }
                    next = change.after
                    textHashes.get(op.prop)?.delete(op.key)
                } else {
                    const known = textHashes.get(op.prop) ?? new Map<string, number>()
                    const text = current.had && typeof current.value === 'string' ? applyTextChange(change, current.value, known.get(op.key)) : null
                    if (text === null) {
                        return { kind: 'changed', list: null, at }
                    }
                    next = { had: true, value: text }
                    textHashes.set(op.prop, known.set(op.key, change.after))
                }
                props.set(op.prop, { had: true, value: withPropField(holder.value, op.key, next) })
                writes.push({ op: 'propField', prop: op.prop, key: op.key, value: next })
                return null
            }
        }
    }
    let i = 0
    while (i < ops.length) {
        const op = ops[i]
        if ((op.op === 'objInsert' || op.op === 'objRemove') && op.deletedId !== undefined) {
            const end = tagRunEnd(ops, i)
            const id = op.deletedId
            const run = op.op === 'objInsert' ? 'insert' : 'remove'
            // An unreadable list is named before any run check, so a tag failure never hides it.
            const unreadableRun = unreadable(op.list, i)
            if (unreadableRun !== null) {
                return { ok: false, failure: unreadableRun }
            }
            if (run === 'remove' && !removeRunDescends(ops, i, end)) {
                return { ok: false, failure: { kind: 'changed', list: op.list, at: firstNonDescending(ops, i, end) } }
            }
            if (tags && (run === 'insert' ? !listing.has(id) : listing.has(id))) {
                return { ok: false, failure: { kind: 'tag', run, deletedId: id, at: i } }
            }
            // T4: a run covering the whole list finds it empty (insert) or leaves it empty (remove).
            const wholeSpan = op.span !== undefined && op.span === rulesOf(op.list).span?.whole
            if (wholeSpan && run === 'insert' && (listOf(op.list)?.length ?? 1) !== 0) {
                return { ok: false, failure: { kind: 'changed', list: op.list, at: i } }
            }
            for (let k = i; k <= end; k++) {
                const member = ops[k]
                if (member.op === 'propSet' || member.op === 'propField' || member.op === 'objSet' || member.op === 'objListSet' || member.list !== op.list || !isJsonObject(member.entry)) {
                    return { ok: false, failure: { kind: 'changed', list: op.list, at: k } }
                }
                const failure = applyOne(member, k)
                if (failure !== null) {
                    return { ok: false, failure }
                }
            }
            if (wholeSpan && run === 'remove' && (listOf(op.list)?.length ?? 1) !== 0) {
                return { ok: false, failure: { kind: 'changed', list: op.list, at: end } }
            }
            if (tags) {
                if (run === 'remove') {
                    listing.add(id)
                    runItems.set(id, { id, list: op.list, entries: runRemoves(ops, i, end), ...runSpanOf(ops, i) })
                } else {
                    listing.delete(id)
                }
            }
            i = end + 1
            continue
        }
        const failure = applyOne(op, i)
        if (failure !== null) {
            return { ok: false, failure }
        }
        i += 1
    }
    const propEnds = new Map<PropName, { before: PropValue; after: PropValue }>()
    for (const [name, before] of propStarts) {
        const after = props.get(name) ?? null
        if (after !== null) {
            propEnds.set(name, { before, after })
        }
    }
    return {
        ok: true,
        propEnds,
        writes,
        executed: [...ops],
        effect: {
            list: [...runItems.values()].filter((item) => listing.has(item.id) && !listed.has(item.id)),
            consume: [...listed].filter((id) => !listing.has(id)),
        },
    }
}

// The listing effect the forward ops would have on `listed`, without touching a list: what an `already` replay
// carries. A remove run lists its item only when that id is unlisted, an insert run consumes only a listed id, and an
// id that already holds is left as it is and never rebuilt. Null when a tagged remove run does not strictly descend
// or mixes lists (the caller then refuses).
export function listingEffectOf(forwardOps: readonly ObjFamilyOp[], listed: ReadonlySet<string>): ObjEffect | null {
    const listing = new Set(listed)
    const items = new Map<string, ObjItemDraft>()
    let i = 0
    while (i < forwardOps.length) {
        const op = forwardOps[i]
        if ((op.op === 'objInsert' || op.op === 'objRemove') && op.deletedId !== undefined) {
            const end = tagRunEnd(forwardOps, i)
            const id = op.deletedId
            for (let k = i; k <= end; k++) {
                const member = forwardOps[k]
                if (member.op !== op.op || member.list !== op.list || !isJsonObject(member.entry)) {
                    return null
                }
            }
            if (op.op === 'objRemove') {
                if (!removeRunDescends(forwardOps, i, end)) {
                    return null
                }
                if (!listing.has(id)) {
                    listing.add(id)
                    items.set(id, { id, list: op.list, entries: runRemoves(forwardOps, i, end), ...runSpanOf(forwardOps, i) })
                }
            } else {
                listing.delete(id)
            }
            i = end + 1
            continue
        }
        i += 1
    }
    return {
        list: [...items.values()].filter((item) => listing.has(item.id) && !listed.has(item.id)),
        consume: [...listed].filter((id) => !listing.has(id)),
    }
}

// The effect of two plans run one after the other (the second planned against the listing the first left).
export function mergeObjEffects(first: ObjEffect, second: ObjEffect): ObjEffect {
    const consumedLater = new Set(second.consume)
    const listedFirst = new Set(first.list.map((item) => item.id))
    return {
        list: [...first.list.filter((item) => !consumedLater.has(item.id)), ...second.list],
        consume: [...new Set([...first.consume, ...second.consume.filter((id) => !listedFirst.has(id))])],
    }
}

// ---------------------------------------------------------------- the visit journal and its line

export interface ObjJournalEntry {
    readonly ops: readonly ObjFamilyOp[]
}

// The ops that revert a list of journal entries (oldest first): newest entry first, each entry's ops reversed and
// inverted.
export function lineOpsOf(entries: readonly ObjJournalEntry[]): ObjFamilyOp[] {
    const out: ObjFamilyOp[] = []
    for (let e = entries.length - 1; e >= 0; e--) {
        const ops = entries[e].ops
        for (let k = ops.length - 1; k >= 0; k--) {
            out.push(invertObjOp(ops[k]))
        }
    }
    return out
}

// The one op doing what two consecutive changes of one property key do, or null when `mergeFieldChanges` refuses them.
export function mergePropFieldOps(a: PropFieldOp, b: PropFieldOp): PropFieldOp | null {
    if (a.prop !== b.prop || a.key !== b.key) {
        return null
    }
    const change = mergeFieldChanges(a.change, b.change)
    return change === null ? null : { op: 'propField', prop: a.prop, key: a.key, change }
}

// The one op doing what two consecutive sets of one row field do, or null when the second does not start where the
// first ended.
export function mergeObjSetOps(a: ObjSetOp, b: ObjSetOp): ObjSetOp | null {
    if (a.list !== b.list || a.index !== b.index || a.field !== b.field || a.anchorAfter !== b.anchorBefore || !objValueEquals(a.after, b.before)) {
        return null
    }
    return {
        op: 'objSet',
        list: a.list,
        index: a.index,
        field: a.field,
        before: a.before,
        after: b.after,
        anchorBefore: a.anchorBefore,
        anchorAfter: b.anchorAfter,
    }
}

// Appends one plan's ops of one list to the journal. Two consecutive single-op entries on one row field (or one
// property, or one property key) merge into one entry with the first `before` and the last `after`, only where the
// first one's result is the second one's start; a merge that nets out removes the entry. It changes the journal array
// only and always builds a new op object: the record's steps share the plan's op objects, so an op is never mutated in
// place. No clock and no step cap are read.
export function journalAppend(journal: ObjJournalEntry[], ops: readonly ObjFamilyOp[]): void {
    if (ops.length === 0) {
        return
    }
    const last = journal.at(-1)
    if (ops.length === 1 && last && last.ops.length === 1) {
        const a = last.ops[0]
        const b = ops[0]
        let merged: ObjFamilyOp | null = null
        if (a.op === 'objSet' && b.op === 'objSet') {
            merged = mergeObjSetOps(a, b)
        } else if (a.op === 'propSet' && b.op === 'propSet' && a.prop === b.prop && propValueEquals(a.after, b.before)) {
            merged = { op: 'propSet', prop: a.prop, before: a.before, after: b.after }
        } else if (a.op === 'propField' && b.op === 'propField') {
            merged = mergePropFieldOps(a, b)
        }
        if (merged !== null) {
            const nets =
                merged.op === 'objSet'
                    ? objValueEquals(merged.before, merged.after)
                    : merged.op === 'propField'
                      ? changesNothing(merged.change)
                      : merged.op === 'propSet' && propValueEquals(merged.before, merged.after)
            if (nets) {
                journal.pop()
            } else {
                journal[journal.length - 1] = { ops: [merged] }
            }
            return
        }
    }
    journal.push({ ops })
}
