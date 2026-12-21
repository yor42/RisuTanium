import isEqual from "lodash/isEqual";

export const FIELD_FILTERED_KEYS_TAG = '__partialKeys'

const entryIdFields = {
    characters: 'chaId',
    modules: 'id',
} as const

type EntryListKey = keyof typeof entryIdFields

const coldStorageMarkers: Partial<Record<EntryListKey, string>> = {
    characters: 'coldstorage',
}

const unsafePathSegments = ['__proto__', 'constructor', 'prototype']

export interface DbFieldFilter {
    include?: Record<string, string[]>
    exclude?: Record<string, string[]>
}

const filterKinds = ['include', 'exclude'] as const

export type DbPath = (string | number)[]

/** One validated patch operation. A `test` carries a value that may be absent; a `replace` always carries one. */
export interface DatabasePatchOperation {
    op: 'replace' | 'test'
    path: DbPath
    value?: unknown
}

/** A character id as the patch reads it: the id field may hold a string or a number. */
export type WrittenCharacterId = string | number

export interface DatabasePatchOptions {
    allowedKeys: readonly string[]
    readOnlyPaths: readonly DbPath[]
    /**
     * Called for every operation, test and replace alike, right after its shape and allowed-key checks and before
     * the path is resolved, a test is compared or the read-only paths are consulted. Returns why the operation is
     * refused, or null. It runs before anything is written, so a refusal leaves the database untouched. It must
     * decide from the path and from entry-level markers only, never from the operation's value.
     */
    checkOperation?: (db: Record<string, any>, operation: DatabasePatchOperation, index: number) => string | null
}

function isPlainRecord(value: unknown): value is Record<string, any> {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isPlainObject(value: unknown): value is Record<string, any> {
    if (typeof value !== 'object' || value === null) {
        return false
    }
    const prototype = Object.getPrototypeOf(value)
    return prototype === Object.prototype || prototype === null
}

function isEntryListKey(key: string): key is EntryListKey {
    return Object.hasOwn(entryIdFields, key)
}

function isJsonSerializable(value: unknown): boolean {
    try {
        JSON.stringify(value)
        return true
    } catch {
        return false
    }
}

function alwaysKeptFields(key: EntryListKey): string[] {
    const coldStorageMarker = coldStorageMarkers[key]
    return coldStorageMarker ? [entryIdFields[key], coldStorageMarker] : [entryIdFields[key]]
}

function filterListsFor(filter: unknown, kind: keyof DbFieldFilter): Record<string, any> | undefined {
    if (filter == null) {
        return undefined
    }
    if (!isPlainObject(filter)) {
        throw new Error('getDatabase expects options to be an object')
    }
    const lists = filter[kind]
    if (lists == null) {
        return undefined
    }
    if (!isPlainObject(lists)) {
        throw new Error(`getDatabase expects "${kind}" to be an object mapping database keys to arrays of field names`)
    }
    return lists
}

function fieldListFor(filter: unknown, kind: keyof DbFieldFilter, key: string): string[] | undefined {
    const list = filterListsFor(filter, kind)?.[key]
    if (list == null) {
        return undefined
    }
    if (!Array.isArray(list) || !list.every((field) => typeof field === 'string')) {
        throw new Error(`getDatabase expects "${kind}" for "${key}" to be an array of field names`)
    }
    return list
}

export function assertDbFieldFilter(filter: unknown, allowedKeys: readonly string[]): void {
    for (const kind of filterKinds) {
        for (const key of Object.keys(filterListsFor(filter, kind) ?? {})) {
            if (!allowedKeys.includes(key)) {
                throw new Error(`getDatabase cannot filter "${key}": it is not one of the allowed database keys`)
            }
            fieldListFor(filter, kind, key)
        }
    }
    if (!isPlainRecord(filter)) {
        return
    }
    const unknownOption = Object.keys(filter).find((option) => !(filterKinds as readonly string[]).includes(option))
    if (unknownOption !== undefined) {
        throw new Error(`getDatabase does not support the "${unknownOption}" option: use "include" or "exclude"`)
    }
}

export function projectDbValue(key: string, value: unknown, filter: unknown): { value: unknown, filtered: boolean } {
    const include = fieldListFor(filter, 'include', key)
    const exclude = fieldListFor(filter, 'exclude', key)
    if ((!include && !exclude) || typeof value !== 'object' || value === null) {
        return { value, filtered: false }
    }

    let droppedAnyField = false
    const pickFields = (source: Record<string, any>, keptFields: string[] = []) => {
        const sourceFields = Object.keys(source)
        const fields = include ?? sourceFields.filter((field) => !exclude?.includes(field))
        const picked: Record<string, any> = {}
        for (const field of fields) {
            if (Object.hasOwn(source, field)) {
                picked[field] = source[field]
            }
        }
        for (const field of keptFields) {
            if (Object.hasOwn(source, field)) {
                picked[field] = source[field]
            }
        }
        if (Object.keys(picked).length < sourceFields.length) {
            droppedAnyField = true
        }
        return picked
    }

    const keptFields = isEntryListKey(key) ? alwaysKeptFields(key) : []
    const projected = Array.isArray(value)
        ? value.map((item) => isPlainRecord(item) ? pickFields(item, keptFields) : item)
        : pickFields(value as Record<string, any>)
    return droppedAnyField ? { value: projected, filtered: true } : { value, filtered: false }
}

export function dropFieldFilteredKeys(newDb: any): { db: any, dropped: string[] } {
    if (!isPlainRecord(newDb) || !Object.hasOwn(newDb, FIELD_FILTERED_KEYS_TAG)) {
        return { db: newDb, dropped: [] }
    }

    const { [FIELD_FILTERED_KEYS_TAG]: tagged, ...db } = newDb
    const dropped: string[] = Array.isArray(tagged)
        ? tagged.filter((key) => typeof key === 'string' && Object.hasOwn(db, key))
        : []
    for (const key of dropped) {
        delete db[key]
    }
    return { db, dropped }
}

function isDbPath(value: unknown): value is DbPath {
    if (!Array.isArray(value) || value.length === 0) {
        return false
    }
    for (let index = 0; index < value.length; index++) {
        const segment = value[index]
        const isIndex = typeof segment === 'number' && Number.isInteger(segment) && segment >= 0
        const isField = typeof segment === 'string' && !unsafePathSegments.includes(segment)
        if (!isIndex && !isField) {
            return false
        }
    }
    return true
}

function describePath(path: DbPath): string {
    return path.join('.')
}

function startsWith(path: DbPath, prefix: DbPath): boolean {
    return prefix.length <= path.length && prefix.every((segment, index) => String(segment) === String(path[index]))
}

function overlaps(first: DbPath, second: DbPath): boolean {
    return startsWith(first, second) || startsWith(second, first)
}

function prefixKeys(path: DbPath): string[] {
    const keys: string[] = []
    let key = ''
    for (const segment of path) {
        key += `${JSON.stringify(String(segment))}/`
        keys.push(key)
    }
    return keys
}

function hasMember(container: unknown, segment: string | number): container is Record<string | number, any> {
    if (Array.isArray(container)) {
        return typeof segment === 'number' && segment < container.length
    }
    return isPlainObject(container) && Object.hasOwn(container, segment)
}

function parentOf(db: Record<string, any>, path: DbPath): Record<string | number, any> {
    const notFound = new Error(`patchDatabase cannot find "${describePath(path)}"`)
    let parent: unknown = db
    for (const segment of path.slice(0, -1)) {
        if (!hasMember(parent, segment)) {
            throw notFound
        }
        parent = parent[segment]
    }
    const canHoldLastSegment = Array.isArray(parent) ? hasMember(parent, path[path.length - 1]) : isPlainObject(parent)
    if (!canHoldLastSegment) {
        throw notFound
    }
    return parent as Record<string | number, any>
}

export function patchReadsDatabase(operations: unknown): boolean {
    return Array.isArray(operations) && operations.some((operation) => isPlainObject(operation) && operation.op === 'test')
}

/**
 * The checks that need no database: the operation is a plain object with a usable path, the key is allowed, the op
 * is `replace` or `test`, and a `replace` carries a value that encodes as JSON.
 */
function shapeOfOperation(operation: unknown, index: number, allowedKeys: readonly string[]): DatabasePatchOperation {
    if (!isPlainObject(operation) || !isDbPath(operation.path)) {
        throw new Error(`patchDatabase operation ${index} needs a "path" made of field names and array indexes`)
    }
    const path: DbPath = operation.path
    if (typeof path[0] !== 'string' || !allowedKeys.includes(path[0])) {
        throw new Error(`patchDatabase does not support "${path[0]}"`)
    }
    if (operation.op === 'test') {
        return { op: 'test', path, value: operation.value }
    }
    if (operation.op !== 'replace') {
        throw new Error(`patchDatabase operation ${index} needs "op" to be "replace" or "test"`)
    }
    if (operation.value === undefined || !isJsonSerializable(operation.value)) {
        throw new Error(`patchDatabase cannot write "${describePath(path)}": it needs a value that can be encoded as JSON`)
    }
    return { op: 'replace', path, value: operation.value }
}

function assertNotReadOnly(path: DbPath, readOnlyPaths: readonly DbPath[]): void {
    const readOnlyPath = readOnlyPaths.find((readOnly) => overlaps(path, readOnly))
    if (readOnlyPath) {
        throw new Error(`patchDatabase cannot write "${describePath(path)}": "${describePath(readOnlyPath)}" is read-only`)
    }
}

/** Tracks the places a patch writes, so one patch never writes a place twice or both a place and a part of it. */
function createWriteTracker() {
    const writtenKeys = new Set<string>()
    const keysHoldingAWrite = new Set<string>()
    return {
        assertFree(path: DbPath): void {
            const keys = prefixKeys(path)
            const ownKey = keys[keys.length - 1]
            if (keysHoldingAWrite.has(ownKey) || keys.some((key) => writtenKeys.has(key))) {
                throw new Error(`patchDatabase cannot write "${describePath(path)}": another operation in the same patch already writes there`)
            }
        },
        record(path: DbPath): void {
            const keys = prefixKeys(path)
            writtenKeys.add(keys[keys.length - 1])
            for (const key of keys.slice(0, -1)) {
                keysHoldingAWrite.add(key)
            }
        },
    }
}

/**
 * The patch checks that need no database, run before any prompt: the shape of every operation, the allowed keys,
 * the JSON value of every replace, the static read-only paths and the overlap between the patch's own writes.
 * Throws the first failure; returns nothing.
 */
export function assertDatabasePatchShape(operations: unknown, allowedKeys: readonly string[], staticReadOnly: readonly DbPath[]): void {
    if (!Array.isArray(operations)) {
        throw new Error('patchDatabase expects an array of operations')
    }
    const tracker = createWriteTracker()
    for (let index = 0; index < operations.length; index++) {
        const operation = shapeOfOperation(operations[index], index, allowedKeys)
        if (operation.op !== 'replace') {
            continue
        }
        assertNotReadOnly(operation.path, staticReadOnly)
        tracker.assertFree(operation.path)
        tracker.record(operation.path)
    }
}

export function applyDatabasePatch(db: Record<string, any>, operations: unknown, options: DatabasePatchOptions): { characterIds: WrittenCharacterId[] } {
    if (!Array.isArray(operations)) {
        throw new Error('patchDatabase expects an array of operations')
    }

    const writes: { path: DbPath, parent: Record<string | number, any>, value: unknown }[] = []
    const tracker = createWriteTracker()
    for (let index = 0; index < operations.length; index++) {
        const operation = shapeOfOperation(operations[index], index, options.allowedKeys)
        const { path } = operation
        const refusal = options.checkOperation?.(db, operation, index) ?? null
        if (refusal !== null) {
            throw new Error(`patchDatabase operation ${index} cannot ${operation.op} "${describePath(path)}": ${refusal}`)
        }
        if (operation.op === 'test') {
            const parent = parentOf(db, path)
            const lastSegment = path[path.length - 1]
            const current = hasMember(parent, lastSegment) ? parent[lastSegment] : undefined
            if (!isEqual(current, operation.value)) {
                throw new Error(`patchDatabase test failed at "${describePath(path)}"`)
            }
            continue
        }
        assertNotReadOnly(path, options.readOnlyPaths)
        tracker.assertFree(path)
        const parent = parentOf(db, path)
        const lastSegment = path[path.length - 1]
        if (!hasMember(parent, lastSegment) && lastSegment in parent) {
            throw new Error(`patchDatabase cannot create "${describePath(path)}": every object already inherits a member with that name`)
        }
        writes.push({ path, parent, value: operation.value })
        tracker.record(path)
    }

    const characterIds = new Set<WrittenCharacterId>()
    const collectWrittenCharacterIds = () => {
        for (const { path } of writes) {
            if (path[0] !== 'characters') {
                continue
            }
            const written = path.length === 1 ? db.characters : [db.characters?.[path[1]]]
            for (const character of Array.isArray(written) ? written : []) {
                if (!isPlainObject(character)) {
                    continue
                }
                const id = character[entryIdFields.characters]
                if (typeof id === 'string' || typeof id === 'number') {
                    characterIds.add(id)
                }
            }
        }
    }

    collectWrittenCharacterIds()
    for (const { path, parent, value } of writes) {
        parent[path[path.length - 1]] = value
    }
    collectWrittenCharacterIds()
    return { characterIds: [...characterIds] }
}
