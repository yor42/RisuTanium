// The helpers that read the field registry. They live apart from the data so that a test that replaces the data
// module still runs these real bodies against the replaced tables.

import { CONTAINER_SEEDS, FIELD_PRESENTATION, FIELD_SPECS, type BiasRow, type ContainerName, type FieldFacts, type FieldPresentation, type Holder, type SetPath } from './fieldRegistry'

// The registered paths in registry order.
export function registryPaths(): SetPath[] {
    return Object.keys(FIELD_SPECS) as SetPath[]
}

export function factsOf(path: SetPath): FieldFacts {
    return FIELD_SPECS[path]
}

export function isHeldBy(path: SetPath, holder: Holder): boolean {
    return factsOf(path).holders.includes(holder)
}

// The holder property a path reads and writes: `property` when given, else the path itself.
export function propertyOf(path: SetPath): string {
    return factsOf(path).property ?? path
}

// The restore slot of a path: the last registered path that shares its (holder, property). Two paths on one holder
// property read and write the same value, so a restore point, a restore plan and a revert keep one entry for them, and
// the slot is the row that accepts every reading of the others (see the rules in fieldRegistry.ts). A path with no
// alias, and every session-only path, is its own slot.
let slotTable: Map<string, SetPath> | null = null

export function restoreSlotOf(path: SetPath): SetPath {
    const holders = factsOf(path).holders
    if (holders.length === 0) {
        return path
    }
    if (slotTable === null) {
        slotTable = new Map()
        for (const each of registryPaths()) {
            for (const holder of factsOf(each).holders) {
                slotTable.set(holder + '\u0000' + propertyOf(each), each)
            }
        }
    }
    return slotTable.get(holders[0] + '\u0000' + propertyOf(path)) ?? path
}

// Where a path lives on its holder: a dotted path `a.b` is key `b` of container `a`, any other path is a key of the holder
// itself (`container` is null).
export function slotOf(path: SetPath): { container: ContainerName | null; key: string } {
    const property = propertyOf(path)
    const dot = property.indexOf('.')
    return dot < 0 ? { container: null, key: property } : { container: property.slice(0, dot) as ContainerName, key: property.slice(dot + 1) }
}

// A new copy of a container's seed on every call, so no two characters share a container or its `tag` array.
export function freshSeed(container: ContainerName): Record<string, unknown> {
    return structuredClone(CONTAINER_SEEDS[container]) as Record<string, unknown>
}

// A container a nested path can be read from and written into: an object that is not an array.
export function isUsableContainer(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}

// An array of 2-tuples `[string, finite number]`. There is no range check: a stored value outside -100..100 is still a
// readable list. The parse guard of a stored record and the live reader share this one predicate.
export function isBiasList(value: unknown): value is BiasRow[] {
    return (
        Array.isArray(value) &&
        value.every((row) => Array.isArray(row) && row.length === 2 && typeof row[0] === 'string' && typeof row[1] === 'number' && Number.isFinite(row[1]))
    )
}

// An array of strings (blank entries allowed). The parse guard of a stored record and the live reader share this one
// predicate.
export function isTextList(value: unknown): value is string[] {
    return Array.isArray(value) && value.every((item) => typeof item === 'string')
}

// An array of finite numbers (the empty list included). The parse guard of a stored record and the live reader share
// this one predicate.
export function isNumberList(value: unknown): value is number[] {
    return Array.isArray(value) && value.every((item) => typeof item === 'number' && Number.isFinite(item))
}

// A value a registered path may carry: text, a boolean, a finite number, a list of strings, a bias list or a list of
// numbers.
export type SetValue = string | boolean | number | string[] | BiasRow[] | number[]

// Whether `value` is of the kind the path registers: a string, a boolean, a finite number, a list of strings, a bias
// list or a list of numbers. The one decision every reader, writer, edit builder and intent guard asks, so no code splits "boolean against
// everything else" and lets a value of the wrong kind through (a string on a number path, a list on a text path).
export function valueMatchesKind(path: SetPath, value: unknown): value is SetValue {
    switch (factsOf(path).value) {
        case 'bool':
            return typeof value === 'boolean'
        case 'number':
            return typeof value === 'number' && Number.isFinite(value)
        case 'biasList':
            return isBiasList(value)
        case 'textList':
            return isTextList(value)
        case 'numberList':
            return isNumberList(value)
        case 'text':
            return typeof value === 'string'
    }
}

// The `typeof` result of a plain value of the kind (a list is an array and has none).
export function typeofKind(path: SetPath): 'string' | 'boolean' | 'number' | null {
    switch (factsOf(path).value) {
        case 'bool':
            return 'boolean'
        case 'number':
            return 'number'
        case 'text':
            return 'string'
        case 'biasList':
        case 'textList':
        case 'numberList':
            return null
    }
}

// Equality of two set values: structural for a list, strict for a string, a number or a boolean.
export function valuesEqual(a: unknown, b: unknown): boolean {
    if (Array.isArray(a) || Array.isArray(b)) {
        if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) {
            return false
        }
        return a.every((row, i) => valuesEqual(row, b[i]))
    }
    return a === b
}

// A fresh plain copy: a bias list gets new row arrays, a text or number list a new array, anything else is returned as it
// is. Never shares an array with the live holder or a reactive proxy.
export function cloneValue<T extends SetValue>(value: T): T {
    if (!Array.isArray(value)) {
        return value
    }
    return (value as readonly (string | number | BiasRow)[]).map((item) => (typeof item === 'string' || typeof item === 'number' ? item : [item[0], item[1]])) as T
}

export function fieldLabelKey(path: SetPath): FieldPresentation['labelKey'] {
    return FIELD_PRESENTATION[path].labelKey
}

// The text of a path's label in the given language table: its label key, followed by the qualifier in parentheses when the
// row names an owner sub-block. A row without a qualifier reads exactly `table[labelKey]`.
export function fieldLabelText(path: SetPath, table: Readonly<Record<FieldPresentation['labelKey'], string>>): string {
    const presentation: FieldPresentation = FIELD_PRESENTATION[path]
    const base = table[presentation.labelKey]
    const qualifier = presentation.qualifier
    if (qualifier === undefined) {
        return base
    }
    return `${base} (${typeof qualifier === 'string' ? table[qualifier] : qualifier.literal})`
}
