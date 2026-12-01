import { untrack } from 'svelte'
import { recordCaughtError } from '../caughtErrors'
import { DBState } from '../stores.svelte'
import type { JsonObject } from './blockFrame'
import { plainObject, sameJsonValue, toPlainJson } from './store2/codec/normalize'
import { PRESET_RECORD_FIELDS } from './store2/fastForward/records'
import { savedPresetFor, type botPreset, type Database, type WorkingPresetSource } from './database.svelte'
import { LOCK_GROUPS, PRESET_LOCK_FIELDS, isLocked, lockedGroups } from './presetLocks'
import { presetIndexById } from './presetListOps'
import { armPresetSlotEcho, clearPresetSlotEcho } from './presetSlotEcho'
import { withQuietPresetSlotWrite } from './dbWriteHook'

/**
 * Keeps the active preset's slot following the working settings (#150). The working settings stay the live value; once
 * per save pass, just before the snapshot, every working field that changed since the baseline is copied into the slot
 * of the active preset, in place, through the same builder the preset switch uses. Nothing is copied for a field that
 * is unchanged, refused, or in a locked group, and nothing is ever appended or written to another preset.
 */

export type PresetRecordField = typeof PRESET_RECORD_FIELDS[number]

/** The slot keys whose working field is not the slot key itself. */
const RENAMED_SLOT_KEYS: Readonly<Record<string, PresetRecordField>> = {
    NAISettings: 'NAIsettings',
    regex: 'presetRegex',
    reasonEffort: 'reasoningEffort',
}

/**
 * Slot key to the working field `savedPresetFor` reads it from. The slot's meta keys (`id`, `folderId`, `slot`), `name`,
 * `image` and the keys the builder blanks (`openAIKey`, `proxyKey`, `forceReplaceUrl`) are not in it, so they are never
 * copied. A test pins it to the builder.
 */
export const SLOT_SOURCE: ReadonlyMap<string, PresetRecordField> = new Map<string, PresetRecordField>([
    ...PRESET_RECORD_FIELDS
        .filter((field) => !Object.values(RENAMED_SLOT_KEYS).includes(field))
        .map((field): [string, PresetRecordField] => [field, field]),
    ...Object.entries(RENAMED_SLOT_KEYS),
])

export interface SlotSyncDeps {
    db(): Database
    /** The preset the working values make for `slot`; production is `savedPresetFor`. */
    build(working: WorkingPresetSource, slot: botPreset): botPreset
}

const productionDeps: SlotSyncDeps = {
    db: () => DBState.db,
    build: (working, slot) => savedPresetFor(working, slot),
}

interface Baseline {
    db: object
    id: string
    /** Plain value of every working field readable when it was last advanced; absent for an undefined field. */
    values: JsonObject
    /** Fields that were refused (not readable) when last looked at. */
    refused: Set<string>
    /** Whether each lock group was locked when last looked at. */
    locks: Map<string, boolean>
    /** Whether a pass wrote into the slot during this visit. */
    passWrote: boolean
    /** Whether the active slot was overwritten by a save during this visit. */
    overwritten: boolean
    /** Who took the visit's one first-change point: a writing pass, or a hand-out token. Null while it is free. */
    taken: VisitToken | 'pass' | null
}

/** The claim on a visit's first-change point; it is bound to the visit it was taken in. */
export interface VisitToken {
    readonly base: object
}

let baseline: Baseline | null = null
/** Preset ids whose slot sync was refused by a hook throw or a belt refusal; cleared by a clean pass or a re-baseline. */
const refusedSlots = new Set<string>()

/** Whether the slot sync of this preset is refused, which no settings skip reports. */
export function slotRefused(presetId: string): boolean {
    return refusedSlots.has(presetId)
}

/**
 * Called by a writing pass for the active preset, after the visit flag is settled and before the slot keys are assigned.
 * `firstChange` is a private plain copy of the slot as it stood before the write when this pass is the first writing pass of
 * a visit whose flag was free, else null.
 */
export type ActiveSlotWriteHandler = (id: string, firstChange: botPreset | null) => void

let writeHandler: ActiveSlotWriteHandler | null = null

/** Registers the handler (or removes it with null). One handler at a time. */
export function setActiveSlotWriteHandler(fn: ActiveSlotWriteHandler | null): void {
    writeHandler = fn
}

/** The id of the preset whose visit the baseline stands for, or null before the first baseline. */
export function activeVisitId(): string | null {
    return baseline?.id ?? null
}

export function resetPresetSlotSyncForTests(): void {
    baseline = null
    writeHandler = null
    refusedSlots.clear()
    clearPresetSlotEcho()
}

interface RecordRead {
    values: JsonObject
    refused: Set<string>
}

/** Reads every preset record field as plain JSON. Total: a field that cannot be read is named in `refused` and has no value. */
function readRecord(db: Database): RecordRead {
    const values: JsonObject = {}
    const refused = new Set<string>()
    for (const field of PRESET_RECORD_FIELDS) {
        try {
            const value = toPlainJson(db[field])
            if (value !== undefined) {
                values[field] = value
            }
        } catch {
            refused.add(field)
        }
    }
    return { values, refused }
}

/** The lock state the builder reads, as plain values; a field that cannot be read is left out (reads as no lock). */
function lockFieldsOf(db: Database): JsonObject {
    const fields: JsonObject = {}
    for (const field of PRESET_LOCK_FIELDS) {
        try {
            const value = toPlainJson(db[field])
            if (value !== undefined) {
                fields[field] = value
            }
        } catch {
            // An unreadable lock field reads as no lock for the builder; the slot is then not guarded by it.
        }
    }
    return fields
}

function locksOf(db: Database): Map<string, boolean> {
    return new Map(LOCK_GROUPS.map((group) => [group.id, isLocked(db, group.id)]))
}

/** The values are plain copies of the working fields, absent where a field is refused or undefined. */
function asWorking(values: JsonObject): WorkingPresetSource {
    return values as unknown as WorkingPresetSource
}

/** The plain copy of a slot is read by the builder only for the keys it carries over and for its meta keys. */
function asPreset(values: JsonObject): botPreset {
    return values as unknown as botPreset
}

function metaIdOf(db: Database): string {
    const id = db.botPresets?.[db.botPresetsId]?.id
    return typeof id === 'string' ? id : ''
}

function baselineOf(db: Database, id: string): Baseline {
    const read = readRecord(db)
    return { db, id, values: read.values, refused: read.refused, locks: locksOf(db), passWrote: false, overwritten: false, taken: null }
}

/**
 * The slot the baseline stands for, or null: the database object, the active meta id and the unique index of that id all
 * must match the baseline, so a switch, a replacement, a delete or a duplicate id writes nothing.
 */
function activeSlot(db: Database, base: Baseline): botPreset | null {
    if (base.db !== db) {
        return null
    }
    const list: unknown = db.botPresets
    const index = db.botPresetsId
    if (!Array.isArray(list) || !Number.isInteger(index) || index < 0 || index >= list.length) {
        return null
    }
    const slot: unknown = list[index]
    if (typeof slot !== 'object' || slot === null || Array.isArray(slot)) {
        return null
    }
    const candidate = slot as botPreset
    if (candidate.id !== base.id || presetIndexById(list, base.id) !== index) {
        return null
    }
    return candidate
}

/**
 * One pass's sync, called just before the snapshot. Never throws: a failure leaves the slot alone and marks the slot
 * refused for the commit verdict. Returns whether it wrote into the slot, so the pass can carry the preset mark itself.
 */
export function syncActivePresetSlot(deps: SlotSyncDeps = productionDeps): boolean {
    clearPresetSlotEcho()
    const base = baseline
    if (base === null) {
        return false
    }
    // True once the first slot key is set, so a throw part-way still reports that the slot was written.
    let wrote = false
    try {
        const db = deps.db()
        const slot = activeSlot(db, base)
        if (slot === null) {
            return false
        }
        const current = readRecord(db)
        const changed = new Set<string>()
        for (const field of PRESET_RECORD_FIELDS) {
            if (current.refused.has(field)) {
                continue
            }
            if (base.refused.has(field) || !sameJsonValue(current.values[field], base.values[field])) {
                changed.add(field)
            }
        }
        let copied = new Set<string>()
        let beltRefused = false
        if (changed.size > 0) {
            const slotPlain = plainObject(slot, 'preset')
            const after = deps.build(asWorking({ ...current.values, ...lockFieldsOf(db) }), asPreset(slotPlain))
            const lockedKeys = new Set<string>(lockedGroups(db).flatMap((group) => group.dbKeys))
            const keys: string[] = []
            for (const [key, source] of SLOT_SOURCE) {
                if (!changed.has(source) || lockedKeys.has(source)) {
                    continue
                }
                if (!sameJsonValue(toPlainJson(Reflect.get(after, key)), slotPlain[key])) {
                    keys.push(key)
                }
            }
            if (keys.length > 0) {
                copied = new Set(keys.map((key) => SLOT_SOURCE.get(key) as PresetRecordField))
                try {
                    const picked: Record<string, unknown> = {}
                    for (const key of keys) {
                        picked[key] = Reflect.get(after, key)
                    }
                    // The belt: the slot as it will stand must still be one plain preset object, or nothing is copied.
                    plainObject({ ...slotPlain, ...picked }, 'preset')
                } catch (error) {
                    beltRefused = true
                    refusedSlots.add(base.id)
                    recordCaughtError('presetSlotSync.belt', error)
                }
                if (!beltRefused) {
                    wrote = true
                    // A writing pass consumes the visit's first-change point without taking one.
                    base.passWrote = true
                    const firstOfVisit = base.taken === null
                    base.taken ??= 'pass'
                    // Before the slot is written: the first writing pass of a visit hands out the pre-write copy, and every
                    // writing pass reports the write. The handler never reaches the pass: a throw is recorded and dropped.
                    if (writeHandler !== null) {
                        try {
                            writeHandler(base.id, firstOfVisit ? asPreset(slotPlain) : null)
                        } catch (error) {
                            recordCaughtError('presetSlotSync.handOut', error)
                        }
                    }
                    // The write hook's own marks for these copies are dropped: this pass encodes them and sets the flag.
                    withQuietPresetSlotWrite(() => {
                        for (const key of keys) {
                            Reflect.set(slot, key, Reflect.get(after, key))
                        }
                    })
                }
            }
        }
        for (const field of PRESET_RECORD_FIELDS) {
            if (current.refused.has(field)) {
                base.refused.add(field)
                delete base.values[field]
                continue
            }
            if (beltRefused && copied.has(field)) {
                continue
            }
            base.refused.delete(field)
            if (field in current.values) {
                base.values[field] = current.values[field]
            } else {
                delete base.values[field]
            }
        }
        if (!beltRefused) {
            refusedSlots.delete(base.id)
        }
        if (wrote) {
            // Last, so a failure here only skips the fingerprint: the preset effect then marks as for any change.
            try {
                armPresetSlotEcho(db, $state.snapshot(db.botPresets), db.botPresetsId)
            } catch (error) {
                recordCaughtError('presetSlotSync.echo', error)
            }
        }
    } catch (error) {
        refusedSlots.add(base.id)
        recordCaughtError('presetSlotSync.sync', error)
    }
    return wrote
}

/**
 * Whether the working record of the visit to preset `id` has changed in a way that the next pass would copy into its
 * slot, or a pass already wrote. Judged by the pass's own test: a field refused now is skipped, a field refused in the
 * baseline counts, a locked group is left out, any other field counts when its value differs from the baseline.
 */
export function visitHasChange(id: string, deps: SlotSyncDeps = productionDeps): boolean {
    const base = baseline
    if (base === null || base.id !== id) {
        return false
    }
    const db = deps.db()
    if (activeSlot(db, base) === null) {
        return false
    }
    if (base.passWrote) {
        return true
    }
    const current = readRecord(db)
    const lockedKeys = new Set<string>(lockedGroups(db).flatMap((group) => group.dbKeys))
    for (const field of PRESET_RECORD_FIELDS) {
        if (current.refused.has(field) || lockedKeys.has(field)) {
            continue
        }
        if (base.refused.has(field) || !sameJsonValue(current.values[field], base.values[field])) {
            return true
        }
    }
    return false
}

/**
 * Takes the visit's first-change point for active preset `id`: a plain copy of the slot, which is the visit-start state
 * until something overwrites it, and the token that claims the flag. Null when the flag is taken, the preset is not the
 * active one, nothing changed, or the copy throws (the flag then stays free). The copy is made before the flag is set.
 */
export function takeVisitFirstChange(id: string, deps: SlotSyncDeps = productionDeps): { copy: botPreset; token: VisitToken } | null {
    const base = baseline
    if (base === null || base.id !== id || base.taken !== null) {
        return null
    }
    const slot = activeSlot(deps.db(), base)
    if (slot === null || !visitHasChange(id, deps)) {
        return null
    }
    let copy: botPreset
    try {
        copy = asPreset(plainObject(slot, 'preset'))
    } catch (error) {
        recordCaughtError('presetSlotSync.take', error)
        return null
    }
    const token: VisitToken = { base }
    base.taken = token
    return { copy, token }
}

/**
 * Notes that a save is about to overwrite the active slot of preset `id`; a failed claim then does not free the flag.
 * Only while a claim is held: with no claim there is nothing a release could free, and an unchanged overwrite must not
 * block the release of a later claim.
 */
export function noteActiveSlotOverwrite(id: string): void {
    if (baseline !== null && baseline.id === id && baseline.taken !== null && baseline.taken !== 'pass') {
        baseline.overwritten = true
    }
}

/**
 * Frees the flag a failed restore took. Only when the visit is the same, the claim is still this token, no pass wrote and
 * no save overwrote the slot since: otherwise the slot no longer holds what the claim copied.
 */
export function releaseVisitFirstChange(token: VisitToken): void {
    const base = baseline
    if (base !== null && base === token.base && base.taken === token && !base.passWrote && !base.overwritten) {
        base.taken = null
    }
}

/** Starts a new visit of the active preset from the working values as they are now. Never reads or changes `refusedSlots`. */
export function rebaselineActivePreset(deps: SlotSyncDeps = productionDeps): void {
    const db = deps.db()
    baseline = baselineOf(db, metaIdOf(db))
}

/**
 * Re-baselines when the identity of the active preset changes and, per group, when a lock changes. Reads only the
 * database object, the active meta id and the lock state, so a keystroke does not re-run it. Never throws.
 */
function reconcile(db: Database, id: string, locks: Map<string, boolean>): void {
    const base = baseline
    if (base === null || base.db !== db || base.id !== id) {
        baseline = baselineOf(db, id)
        refusedSlots.clear()
        return
    }
    const changedGroups = LOCK_GROUPS.filter((group) => locks.get(group.id) !== base.locks.get(group.id))
    if (changedGroups.length === 0) {
        return
    }
    const read = readRecord(db)
    for (const group of changedGroups) {
        for (const key of group.dbKeys) {
            if (read.refused.has(key)) {
                base.refused.add(key)
                delete base.values[key]
            } else {
                base.refused.delete(key)
                if (key in read.values) {
                    base.values[key] = read.values[key]
                } else {
                    delete base.values[key]
                }
            }
        }
        base.locks.set(group.id, locks.get(group.id) === true)
    }
}

/** Starts the identity and lock watcher; call inside an effect root. */
export function watchActivePreset(): void {
    $effect(() => {
        try {
            const db = DBState.db
            const id = metaIdOf(db)
            const locks = locksOf(db)
            untrack(() => {
                try {
                    reconcile(db, id, locks)
                } catch (error) {
                    baseline = null
                    recordCaughtError('presetSlotSync.watch', error)
                }
            })
        } catch (error) {
            // A failed read is rethrown from a microtask: a throw in a flush abandons the effects queued behind it.
            queueMicrotask(() => { throw error })
        }
    })
}
