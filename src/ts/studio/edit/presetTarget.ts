// The `preset` session owner: the toggle text, the advanced-form fields and the regex script list of one bot preset,
// addressed by its stable id. Each value lives in one of two copies: the active preset's is the working setting
// `db.<property>` (saveCurrentPreset rebuilds the slot from it and setPreset overwrites it), every other preset's is its
// own slot; the name is the one value that is always the slot's. Which copy is live is decided on every read and every
// write, never cached, so a reorder, a switch or a delete between two calls cannot send a value to the wrong copy. The
// table that names the properties and the absent rules is presetFields.ts. The regex list is never edited in place: a
// slot can share its array and its rows with the working copy (setPreset), so a write builds one new array, copies each
// row it edits and assigns the array once to the live copy.
// The history of this owner is memory-only, so nothing here marks a save beyond what the database write hook
// already reports for the assignments below. A landed edit is forwarded to the preset's save chip by `noteEdit`.

import { DBState } from '../../stores.svelte'
import type { botPreset } from '../../storage/database.svelte'
import type { JsonValue } from '../../storage/blockFrame'
import { toPlainJson } from '../../storage/store2/codec/normalize'
import { fieldValueEquals, type FieldValue, type LiveReader, type WriteOp } from '../history/historyModel'
import { OBJ_LIST_FIELDS } from '../history/objectLists'
import type { ObjWrite } from '../history/objectListOps'
import { sessionOwnerKey } from '../history/ownerPhase'
import { cloneValue, factsOf, valueMatchesKind } from '../history/fieldAccess'
import { notePresetEdit } from './presetAck.svelte'
import { freshPresetContainerSeed, isEffectivePresetContainer, isPresetContainerName, isPresetPath, isSharedPresetContainer, PRESET_FIELDS, type PresetFieldSpec, type PresetPath } from './presetFields'
import type { SessionOwnerAdapter } from './sessionAdapters'

export function presetOwnerKey(id: string) {
    return sessionOwnerKey('preset', id)
}

// The name a list or a result line shows for the preset: its own name, or the id when it has none or is gone.
export function presetNameOf(id: string): string {
    const found = DBState.db.botPresets?.find((preset) => preset?.id === id)
    return typeof found?.name === 'string' && found.name !== '' ? found.name : id
}

type PresetResolution = { ok: true; slot: botPreset; active: boolean } | { ok: false; reason: 'gone' }

// Exactly one preset must hold the id: none is gone, and two holders leave no way to tell which one is meant.
function resolvePreset(id: string): PresetResolution {
    const presets = DBState.db.botPresets
    if (!Array.isArray(presets) || id === '') {
        return { ok: false, reason: 'gone' }
    }
    let found = -1
    for (let index = 0; index < presets.length; index++) {
        if (presets[index]?.id === id) {
            if (found !== -1) {
                return { ok: false, reason: 'gone' }
            }
            found = index
        }
    }
    if (found === -1) {
        return { ok: false, reason: 'gone' }
    }
    const activeId = DBState.db.botPresetsId
    return { ok: true, slot: presets[found], active: Number.isInteger(activeId) && found === activeId }
}

// A record whose properties are read and assigned by name: the table's property names are checked against `botPreset`
// and `Database` where the table is written, so the dynamic access below sits at one boundary.
type PropertyBag = Record<string, unknown>

function bagOf(holder: object): PropertyBag {
    return holder as PropertyBag
}

function isPlainObject(value: unknown): value is PropertyBag {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}

// The object and the property that hold a field's value now: the working settings for the active preset (unless the
// field is slot only), the slot otherwise.
function homeOf(resolved: { slot: botPreset; active: boolean }, spec: PresetFieldSpec): { holder: PropertyBag; property: string } {
    if (resolved.active && spec.db !== 'slotOnly') {
        return { holder: bagOf(DBState.db), property: spec.db }
    }
    return { holder: bagOf(resolved.slot), property: spec.slot }
}

// The container a read looks into. An inactive slot with no value of an effective container (`ooba`) reads the working
// one, because `setPreset` keeps the working value for it.
function readBoxOf(resolved: { slot: botPreset; active: boolean }, spec: PresetFieldSpec): unknown {
    const { holder, property } = homeOf(resolved, spec)
    const own = holder[property]
    if (!resolved.active && (own === undefined || own === null) && isEffectivePresetContainer(spec.slot)) {
        return bagOf(DBState.db)[spec.db]
    }
    return own
}

// The object that holds a keyed leaf now, or null when the leaf has none: a container that is not a plain object (an
// array, a string), an effective container that is missing, or a sub-container that is not a plain object. `undefined`
// is a container the slot does not hold at all, which a plain container reads as its default.
function leafHolderOf(resolved: { slot: botPreset; active: boolean }, spec: PresetFieldSpec): PropertyBag | null | undefined {
    const box = readBoxOf(resolved, spec)
    if (box === undefined || box === null) {
        return isEffectivePresetContainer(spec.slot) ? null : undefined
    }
    if (!isPlainObject(box)) {
        return null
    }
    if (spec.subContainer === undefined) {
        return box
    }
    const sub = box[spec.subContainer]
    return isPlainObject(sub) ? sub : null
}

// A stored value of another type as plain JSON, or undefined when the codec cannot store it.
function foreignJson(raw: unknown): JsonValue | undefined {
    try {
        return toPlainJson(raw)
    } catch {
        return undefined
    }
}

function readPath(resolved: { slot: botPreset; active: boolean }, path: PresetPath): FieldValue {
    const spec = PRESET_FIELDS[path]
    const { holder, property } = homeOf(resolved, spec)
    let raw: unknown = holder[property]
    if (spec.key !== undefined) {
        const leafHolder = leafHolderOf(resolved, spec)
        if (leafHolder === null) {
            return { had: false }
        }
        raw = leafHolder === undefined ? undefined : leafHolder[spec.key]
    }
    // A list is read as a fresh plain copy: no history op ever holds the live array or a reactive proxy.
    if (valueMatchesKind(path, raw)) {
        return { had: true, value: cloneValue(raw) }
    }
    if (raw === undefined) {
        // An absent leaf of the active preset reads as the working default, so the first edit records a present `before`
        // and its undo writes the default back (the working copy never loses a `keeps` leaf). Nothing is written on view.
        if (resolved.active && spec.workingDefault !== undefined) {
            return { had: true, value: spec.workingDefault }
        }
    } else if (factsOf(path).keepForeign === true) {
        const plain = foreignJson(raw)
        return plain === undefined ? { had: false } : { had: 'foreign', value: plain }
    }
    if (typeof spec.absent !== 'object') {
        return { had: false }
    }
    const fallback = spec.absent.default
    return { had: true, value: typeof fallback === 'object' ? [...fallback] : fallback }
}

// The value of a path as the live copy holds it, read now; a gone preset reads as absent, except the toggle text,
// which reads as an empty text that is present: the working setting defaults to '' and saveCurrentPreset writes
// `?? ''`, so that owner is never "absent" and a replayed edit never deletes the slot's key.
export function readPresetField(id: string, path: PresetPath): FieldValue {
    const resolved = resolvePreset(id)
    if (resolved.ok === false) {
        return path === 'customModuleToggle' ? { had: true, value: '' } : { had: false }
    }
    return readPath(resolved, path)
}

// The value a path holds in the live copy exactly as stored (not validated, not copied); undefined when the preset is
// gone or holds none. Only for showing a value the strict reader refuses; it is never written back.
export function presetStoredValue(id: string, path: PresetPath): unknown {
    const resolved = resolvePreset(id)
    if (resolved.ok === false) {
        return undefined
    }
    const spec = PRESET_FIELDS[path]
    if (spec.key === undefined) {
        const { holder, property } = homeOf(resolved, spec)
        return holder[property]
    }
    return leafHolderOf(resolved, spec)?.[spec.key]
}

// The toggle text the builder shows: the live copy's, read on every call.
export function presetToggleText(id: string): string {
    const read = readPresetField(id, 'customModuleToggle')
    return read.had && typeof read.value === 'string' ? read.value : ''
}

// Whether exactly one preset holds the id, and whether that preset is the active one now; null when it is gone.
export function presetStateOf(id: string): { active: boolean } | null {
    const resolved = resolvePreset(id)
    return resolved.ok ? { active: resolved.active } : null
}

// The model the preset's own settings name: the working model for the active preset, else the slot's, else the
// working one (a switch keeps it when the slot has none). Null when the preset is gone.
export function presetEffectiveModel(id: string): string | null {
    const resolved = resolvePreset(id)
    if (resolved.ok === false) {
        return null
    }
    const own = resolved.active ? DBState.db.aiModel : resolved.slot.aiModel
    const model = typeof own === 'string' ? own : DBState.db.aiModel
    return typeof model === 'string' ? model : ''
}

// Whether the preset's prompt template is a list (the form shows the template note instead of the plain prompts).
export function presetHasTemplate(id: string): boolean {
    const resolved = resolvePreset(id)
    if (resolved.ok === false) {
        return false
    }
    return Array.isArray(resolved.active ? DBState.db.promptTemplate : resolved.slot.promptTemplate)
}

// The object and the property that hold the regex list now: the working setting for the active preset, the slot otherwise.
function regexHomeOf(resolved: { slot: botPreset; active: boolean }): { holder: PropertyBag; property: string } {
    return resolved.active ? { holder: bagOf(DBState.db), property: 'presetRegex' } : { holder: bagOf(resolved.slot), property: 'regex' }
}

// The live regex list: an absent value (undefined or null) is an empty list, an array is returned as it is stored, and
// anything else is null (a list the writers cannot edit).
function regexListOf(resolved: { slot: botPreset; active: boolean }): unknown[] | null {
    const { holder, property } = regexHomeOf(resolved)
    const stored = holder[property]
    if (stored === undefined || stored === null) {
        return []
    }
    return Array.isArray(stored) ? stored : null
}

// The regex list as the live copy stores it, for showing: an absent value reads as an empty list; undefined when the
// preset is gone. It never writes.
export function presetRegexRows(id: string): unknown {
    const resolved = resolvePreset(id)
    if (resolved.ok === false) {
        return undefined
    }
    const { holder, property } = regexHomeOf(resolved)
    const stored = holder[property]
    return stored === undefined || stored === null ? [] : stored
}

function presetReader(id: string): LiveReader {
    return {
        field: (path): FieldValue => (isPresetPath(path) ? readPresetField(id, path) : { had: false }),
        greetings: () => null,
        fmIndex: () => null,
        objList(list) {
            if (list !== 'regex') {
                return null
            }
            const resolved = resolvePreset(id)
            return resolved.ok === false ? null : regexListOf(resolved)
        },
    }
}

// The regex ops of a batch: the insert, remove and set of the regex list.
type RegexWrite = Exclude<ObjWrite, { op: 'propSet' }>

function isRegexWrite(write: WriteOp): write is RegexWrite {
    return (write.op === 'objInsert' || write.op === 'objRemove' || write.op === 'objSet') && write.list === 'regex'
}

// The regex ops applied to a copy of the live list, every one verified; the live list and its rows are never touched.
// Null when any op cannot be applied. A row is copied the first time the batch edits it, so an unknown key survives.
function buildRegexList(current: readonly unknown[], writes: readonly RegexWrite[]): unknown[] | null {
    const next = [...current]
    const own = new Set<object>()
    for (const write of writes) {
        if (!Number.isInteger(write.index)) {
            return null
        }
        if (write.op === 'objInsert') {
            const entry = toPlainJson(write.entry)
            if (entry === undefined || write.index < 0 || write.index > next.length) {
                return null
            }
            if (typeof entry === 'object' && entry !== null) {
                own.add(entry)
            }
            next.splice(write.index, 0, entry)
        } else if (write.op === 'objRemove') {
            if (write.index < 0 || write.index >= next.length) {
                return null
            }
            next.splice(write.index, 1)
        } else {
            const element: unknown = next[write.index]
            if (write.index < 0 || write.index >= next.length || !isPlainObject(element) || !Object.hasOwn(OBJ_LIST_FIELDS.regex.fields, write.field)) {
                return null
            }
            const target = own.has(element) ? element : { ...element }
            own.add(target)
            next[write.index] = target
            if (!write.value.had) {
                delete target[write.field]
            } else {
                const value = toPlainJson(write.value.value)
                if (value === undefined) {
                    return null
                }
                target[write.field] = value
            }
        }
    }
    return next
}

type PresetSet = { op: 'set'; path: PresetPath; value: FieldValue }

function asPresetSet(write: WriteOp): PresetSet | null {
    return write.op === 'set' && isPresetPath(write.path) ? { op: 'set', path: write.path, value: write.value } : null
}

// A container the key sits in, when it cannot be written into without loss: not absent and not a plain object.
function containerBlocked(resolved: { slot: botPreset; active: boolean }, spec: PresetFieldSpec): boolean {
    if (spec.key === undefined) {
        return false
    }
    const { holder, property } = homeOf(resolved, spec)
    const own = holder[property]
    if (own !== undefined && own !== null && !isPlainObject(own)) {
        return true
    }
    // An effective container is written into the slot's own object or a copy of the working one, so one of them must
    // be a plain object; a nested key also needs its sub-container, which is never created. The container is classified
    // by its slot name: the working property may be spelled differently (`NAISettings` / `NAIsettings`).
    return (isEffectivePresetContainer(spec.slot) || spec.subContainer !== undefined) && leafHolderOf(resolved, spec) === null
}

// A deep plain copy of a container that another preset or the working settings may still hold as the same object: unknown
// keys stay, no array or object is shared with the original. Null when the container cannot be copied as plain data.
function copySharedContainer(box: PropertyBag): PropertyBag | null {
    try {
        const copy = toPlainJson(box)
        return isPlainObject(copy) ? copy : null
    } catch {
        return null
    }
}

// Whether the op writes into a container that a second holder may still share by reference (the producers copy, but hand-built
// state can share).
function writesSharedContainer(op: PresetSet, resolved: { slot: botPreset; active: boolean }): boolean {
    const spec = PRESET_FIELDS[op.path]
    return spec.key !== undefined && isSharedPresetContainer(homeOf(resolved, spec).property)
}

// Whether one op may be assigned: a value of the path's kind, or the removal of a key whose absence is a state of its own.
// A shared container is copied on every write, so it must be copyable before anything is assigned.
function opAssignable(op: PresetSet, resolved: { slot: botPreset; active: boolean }): boolean {
    const spec = PRESET_FIELDS[op.path]
    if (containerBlocked(resolved, spec)) {
        return false
    }
    if (op.value.had === 'foreign') {
        // A value of another type goes back only on a path that keeps foreign readings, and only as plain JSON.
        return factsOf(op.path).keepForeign === true && foreignJson(op.value.value) !== undefined
    }
    if (op.value.had) {
        if (writesSharedContainer(op, resolved)) {
            const { holder, property } = homeOf(resolved, spec)
            const box = holder[property]
            if (isPlainObject(box) && copySharedContainer(box) === null) {
                return false
            }
        }
        return valueMatchesKind(op.path, op.value.value)
    }
    return typeof spec.absent !== 'object'
}

function assignOp(op: PresetSet, resolved: { slot: botPreset; active: boolean }): void {
    const spec = PRESET_FIELDS[op.path]
    const { holder, property } = homeOf(resolved, spec)
    if (spec.key === undefined) {
        if (op.value.had === true) {
            holder[property] = cloneValue(op.value.value)
        } else if (op.value.had === 'foreign') {
            // A foreign reading goes back as the fresh plain copy the check verified, never as a deleted key.
            const wanted = foreignJson(op.value.value)
            if (wanted !== undefined) {
                holder[property] = wanted
            }
        } else if (spec.unset === 'null') {
            holder[property] = null
        } else {
            delete holder[property]
        }
        return
    }
    const box = holder[property]
    if (op.value.had !== false) {
        // A foreign value is written as a fresh plain copy, never the record's own object.
        const wanted: unknown = op.value.had === 'foreign' ? foreignJson(op.value.value) : cloneValue(op.value.value)
        if (wanted === undefined) {
            return
        }
        // A container is never created for a value the live reading already holds.
        if (fieldValueEquals(readPath(resolved, op.path), op.value)) {
            return
        }
        if (isSharedPresetContainer(property)) {
            // Copy on every write: the live container may still be the object another preset or the working settings hold
            // (the producers copy, hand-built state need not), and classic edits its arrays in place, so neither the
            // container nor an inner array is ever shared or mutated.
            const next = isPlainObject(box) ? copySharedContainer(box) : {}
            if (next === null) {
                return
            }
            for (const [key, value] of Object.entries(freshPresetContainerSeed(property))) {
                if (!Object.hasOwn(next, key)) {
                    next[key] = value
                }
            }
            next[spec.key] = wanted
            holder[property] = next
        } else if (isPlainObject(box)) {
            const leafHolder = leafHolderOf(resolved, spec)
            if (leafHolder) {
                leafHolder[spec.key] = wanted
            }
        } else if (isEffectivePresetContainer(spec.slot)) {
            // The slot has no object of its own: it starts from a plain copy of the whole working one, because a switch
            // copies the slot's object whole and a one-key object would drop every other key.
            const working = bagOf(DBState.db)[spec.db]
            const copy = isPlainObject(working) ? copySharedContainer(working) : null
            const sub = copy !== null && spec.subContainer !== undefined ? copy[spec.subContainer] : copy
            if (copy !== null && isPlainObject(sub)) {
                sub[spec.key] = wanted
                holder[property] = copy
            }
        } else if (isPresetContainerName(property)) {
            const seed = freshPresetContainerSeed(property)
            seed[spec.key] = wanted
            holder[property] = seed
        }
    } else if (isPlainObject(box)) {
        const leafHolder = leafHolderOf(resolved, spec)
        if (leafHolder) {
            delete leafHolder[spec.key]
        }
    }
}

export const presetAdapter: SessionOwnerAdapter = {
    resolve(id) {
        const resolved = resolvePreset(id)
        if (resolved.ok === false) {
            return { ok: false, reason: resolved.reason }
        }
        return { ok: true, target: { session: 'preset', id, reader: presetReader(id) } }
    },
    // A write the copy that is live now cannot take as a whole: the working copy never loses a required setting (a
    // `{ had: false }` write of a field whose slot absence means "keep the working value"), a container that is
    // not a plain object is never written into, and a regex list that is not an array is never replaced.
    check(id, writes) {
        const resolved = resolvePreset(id)
        if (resolved.ok === false) {
            return 'ok'
        }
        if (writes.some(isRegexWrite) && regexListOf(resolved) === null) {
            return 'precondition'
        }
        for (const write of writes) {
            const op = asPresetSet(write)
            if (!op) {
                continue
            }
            const spec = PRESET_FIELDS[op.path]
            if (containerBlocked(resolved, spec) || (resolved.active && !op.value.had && spec.absent === 'keeps')) {
                return 'precondition'
            }
        }
        return 'ok'
    },
    // Only `set` ops of the table's paths and the insert, remove and set of the regex list are accepted. The whole batch
    // is verified (the sets, then the regex ops on a copy of the list) before the first assignment; the sets are assigned
    // next and the new regex array last, in one assignment.
    write(id, writes) {
        const resolved = resolvePreset(id)
        if (resolved.ok === false) {
            return false
        }
        const ops: PresetSet[] = []
        const regexWrites: RegexWrite[] = []
        for (const write of writes) {
            if (isRegexWrite(write)) {
                regexWrites.push(write)
                continue
            }
            const op = asPresetSet(write)
            if (!op || !opAssignable(op, resolved)) {
                return false
            }
            ops.push(op)
        }
        let nextRegex: unknown[] | null = null
        if (regexWrites.length > 0) {
            const current = regexListOf(resolved)
            if (current === null) {
                return false
            }
            nextRegex = buildRegexList(current, regexWrites)
            if (nextRegex === null) {
                return false
            }
        }
        for (const op of ops) {
            assignOp(op, resolved)
        }
        if (nextRegex !== null) {
            const home = regexHomeOf(resolved)
            home.holder[home.property] = nextRegex
        }
        return true
    },
    noteEdit: notePresetEdit,
}
