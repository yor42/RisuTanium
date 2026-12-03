// The trigger list's step builders: each user action becomes one `TriggerOp`, whose `build` is handed to
// `service.objEdit(owner, op.build)`. A builder reads the live list through the reader the service passes, emits drafts
// only (completion supplies counts, anchors, `before` values and `created`; the planner checks T1, T4 and P3; the
// parser checks the span rules) and is a fresh object per action, never reused.
//
// A builder refuses unless the list reads as an array (T1). Every builder except the mode switch and the repair remove then gates its drafts
// on `checkTriggerModeKept` (D16): the list must still be in the mode the action was offered in, the plan must not
// change the mode and, in V2, must not change row 0's anchor. A row action finds its row by the strict index plus
// anchor the caller took when the input started, and never searches for a moved row (MC-5450).
//
// Why `refusal()` exists: `ObjBuildResult` can only say `precondition`. Read order for a caller (binding on SC-3):
//   1. `StudioResult.ok`.
//   2. Otherwise `StudioResult.obj` when present (planner or unreadable list).
//   3. Otherwise, when `reason === 'precondition'` and `op.refusal() !== null`, that kind.
//   4. Otherwise the generic notice for `reason`.
// `refusal()` is null, and step 4 applies, when the service refused before `build` ran (gone, loading, restricted,
// not-selected, a stub, a later copy of a shared id), when `build` returned ok and completion or the planner refused
// afterwards, and when the op was never built.
//
// Lifetime of a `TriggerRowRef` (binding on SC-3 and SC-4): it is taken when the user's input starts (menu open, sheet
// open, field focus); it is renewed after a landed step with `triggerRowRef(liveRows, op.landed())` (field and array
// edits, Trigger On, rename, and move, where `landed()` is the destination index); it is dropped, with the selection,
// after a landed delete, and is never re-taken at the old index, which now names a neighbour; it is never held across a
// selection. Without this rule a user's own landed edit would refuse the next action as `changedElsewhere`, because
// the edit changes the row's anchor.
import type { triggerCondition, triggerEffect, triggerscript } from '../../process/triggers'
import { isJsonObject, toPlainJson } from '../../storage/store2/codec/normalize'
import type { JsonValue } from '../../storage/blockFrame'
import type { LiveReader } from '../history/historyModel'
import type { ObjBuildResult } from '../history/ownerHistory.svelte'
import { canonicalJson, entryAnchor, type ObjAction, type ObjDraft, type ObjEntry, type ObjLabel } from '../history/objectListOps'
import { checkTriggerModeKept, isEditorReadable, isSeamHoldable, modeOfRows, type ScriptMode } from '../scriptMode'
import { modeTemplate, v1RowTemplate, v2EventTemplate, type TriggerListMode } from './triggerTemplates'

export type TriggerRefusal = 'unreadable' | 'changedElsewhere' | 'modeWouldChange' | 'notAllowed'

export interface TriggerOp {
    /** Handed to `service.objEdit(owner, op.build)`. */
    build: (id: string, live: LiveReader) => ObjBuildResult
    /** The kind of the last `build`'s refusal; null after an ok or unchanged result. Reset at the start of every `build`. */
    refusal: () => TriggerRefusal | null
    /** The index the last ok build's step landed on (the first inserted row for add, paste and import); null for a delete and the switch. */
    landed: () => number | null
    /** The deleted-item id the last ok build was given, for a non-empty switch and both deletes; else null. */
    landedDeletedId: () => string | null
}

/** The op of `buildUnreadableRemove`: it also says which span its deleted item was stamped with. */
export interface RepairOp extends TriggerOp {
    /** The span the last ok build stamped on its deleted item (`v1` or `v2`); null for an untagged remove and before a build. */
    landedSpan: () => 'v1' | 'v2' | null
}

/** A row as the user saw it when the input started: its index and the anchor of its content. */
export interface TriggerRowRef {
    readonly index: number
    readonly anchor: number
}

/** What a mode switch was offered against: an empty list, or the exact list the confirm showed. */
export type SwitchOffer = { kind: 'empty' } | { kind: 'list'; fingerprint: string; count: number }

/** What the Lua popup held when it opened: row 0's anchor and effects, and the code it showed. */
export interface LuaPopupOpen {
    readonly anchor: number
    readonly effects: readonly triggerEffect[]
    readonly code: string
}

type Row = Record<string, unknown>

// ---------------------------------------------------------------- pure helpers

/** The exact text of the list; '' for a list with no JSON form. The switch recheck compares it whole. */
export function triggerListFingerprint(rows: readonly unknown[]): string {
    return canonicalJson(rows) ?? ''
}

/** The offer for a switch: null when a row is not seam-holdable or the list has no JSON form. */
export function switchOfferOf(rows: readonly unknown[]): SwitchOffer | null {
    if (!rows.every(isSeamHoldable)) return null
    if (rows.length === 0) return { kind: 'empty' }
    const text = canonicalJson(rows)
    return text === null ? null : { kind: 'list', fingerprint: text, count: rows.length }
}

/** The key that joins Lua typing into one step: bound to the form instance. */
export function triggerLuaKey(formToken: string): string {
    return `trigger:${formToken}:0:lua`
}

/** The ref of row `index`, or null when it is out of range, not seam-holdable, or has no anchor. */
export function triggerRowRef(rows: readonly unknown[], index: number): TriggerRowRef | null {
    if (!Number.isInteger(index) || index < 0 || index >= rows.length) return null
    const row = rows[index]
    if (!isSeamHoldable(row)) return null
    const anchor = entryAnchor('trigger', row)
    return anchor === null ? null : { index, anchor }
}

// ---------------------------------------------------------------- internals

interface Built {
    kind: 'built'
    label: ObjLabel
    drafts: ObjDraft[]
    key: string | null
    landed: number | null
    deleted: boolean
    span?: 'v1' | 'v2'
}
type Outcome = Built | { kind: 'refused'; why: TriggerRefusal } | { kind: 'unchanged' }

const UNCHANGED: Outcome = { kind: 'unchanged' }

function refused(why: TriggerRefusal): Outcome {
    return { kind: 'refused', why }
}

function makeOp(run: (id: string, live: LiveReader) => Outcome): RepairOp {
    let why: TriggerRefusal | null = null
    let landing: number | null = null
    let deletedId: string | null = null
    let span: 'v1' | 'v2' | null = null
    return {
        build: (id, live) => {
            why = null
            landing = null
            deletedId = null
            span = null
            const outcome = run(id, live)
            if (outcome.kind === 'refused') {
                why = outcome.why
                return { ok: false, reason: 'precondition' }
            }
            if (outcome.kind === 'unchanged') return { ok: false, reason: 'unchanged' }
            landing = outcome.landed
            deletedId = outcome.deleted ? id : null
            span = outcome.span ?? null
            return { ok: true, label: outcome.label, drafts: outcome.drafts, coalesceKey: outcome.key }
        },
        refusal: () => why,
        landed: () => landing,
        landedDeletedId: () => deletedId,
        landedSpan: () => span,
    }
}

/** The live list, or null when it does not read as a list (an absent list reads empty). */
function rowsOf(live: LiveReader): readonly unknown[] | null {
    return live.objList?.('trigger') ?? null
}

function withRows(live: LiveReader, run: (rows: readonly unknown[]) => Outcome): Outcome {
    const rows = rowsOf(live)
    return rows === null ? refused('unreadable') : run(rows)
}

type Found = { row: Row } | { why: TriggerRefusal }

/**
 * The row the ref names: strict index plus anchor, no search (MC-5450). A V2 builder never names index 0. A null anchor
 * equals nothing.
 */
function refAt(rows: readonly unknown[], ref: TriggerRowRef, v2: boolean): Found {
    if (v2 && ref.index < 1) return { why: 'notAllowed' }
    if (!Number.isInteger(ref.index) || ref.index < 0 || ref.index >= rows.length) return { why: 'changedElsewhere' }
    const row = rows[ref.index]
    if (!isSeamHoldable(row)) return { why: 'changedElsewhere' }
    const anchor = entryAnchor('trigger', row)
    return anchor !== null && anchor === ref.anchor ? { row } : { why: 'changedElsewhere' }
}

/** `refAt`, and the row must be one the editors read: a field or array write never lands on any other. */
function refEditable(rows: readonly unknown[], ref: TriggerRowRef, v2: boolean): Found {
    const found = refAt(rows, ref, v2)
    if ('why' in found) return found
    return isEditorReadable(found.row) ? found : { why: 'unreadable' }
}

/** The list after the drafts, for what `checkTriggerModeKept` reads: row 0's first effect and row 0's anchor. */
function plannedRows(rows: readonly unknown[], drafts: readonly ObjDraft[]): unknown[] {
    const out = rows.slice()
    for (const draft of drafts) {
        if (draft.op === 'objInsert') {
            out.splice(draft.index, 0, draft.entry)
        } else if (draft.op === 'objRemove') {
            out.splice(draft.index, 1)
        } else if (draft.op === 'objSet') {
            const row = out[draft.index]
            if (!isSeamHoldable(row)) continue
            const next: Row = { ...row }
            if (draft.after.had) next[draft.field] = draft.after.value
            else delete next[draft.field]
            out[draft.index] = next
        }
    }
    return out
}

const kindOf = (mode: ScriptMode): ScriptMode => (mode === 'empty' ? 'v1' : mode)

/** D16: null when the plan keeps the offered mode; else `changedElsewhere` (the list left the offered mode) or `modeWouldChange`. */
function keepMode(rows: readonly unknown[], drafts: readonly ObjDraft[], offered: ScriptMode): TriggerRefusal | null {
    if (checkTriggerModeKept(rows, plannedRows(rows, drafts), offered)) return null
    return kindOf(modeOfRows(rows)) !== kindOf(offered) ? 'changedElsewhere' : 'modeWouldChange'
}

interface Landing {
    key?: string | null
    landed: number | null
    deleted?: boolean
}

function finish(rows: readonly unknown[], offered: ScriptMode, label: ObjLabel, drafts: ObjDraft[], landing: Landing): Outcome {
    const why = keepMode(rows, drafts, offered)
    if (why !== null) return refused(why)
    return { kind: 'built', label, drafts, key: landing.key ?? null, landed: landing.landed, deleted: landing.deleted === true }
}

function nameOf(row: Row): string | null {
    return typeof row.comment === 'string' && row.comment !== '' ? row.comment : null
}

function label(action: ObjAction, name: string | null, extra: { count?: number; field?: string } = {}): ObjLabel {
    return { kind: 'obj', list: 'trigger', action, name, ...extra }
}

function plainEntry(value: unknown): ObjEntry | null {
    const plain = toPlainJson(value)
    return plain !== undefined && isJsonObject(plain) ? plain : null
}

function plainArray(value: readonly unknown[]): JsonValue[] | null {
    const plain = toPlainJson(value)
    return Array.isArray(plain) ? plain : null
}

function setField(index: number, field: string, value: string | JsonValue[]): ObjDraft {
    return { op: 'objSet', list: 'trigger', index, field, after: { had: true, value } }
}

function insertAt(index: number, entry: object): ObjDraft {
    return { op: 'objInsert', list: 'trigger', index, entry }
}

function removeAt(index: number, tag?: { deletedId: string; span: 'list' | 'v1' | 'v2' }): ObjDraft {
    return { op: 'objRemove', list: 'trigger', index, ...(tag ?? {}) }
}

// ---------------------------------------------------------------- Lua

/** Edits the code of row 0's first effect, which must be `triggerlua`. Typing joins one step on `key`. */
export function buildLuaEdit(code: string, key: string): TriggerOp {
    return makeOp((_id, live) => withRows(live, (rows) => {
        const row = rows[0]
        if (!isEditorReadable(row) || !isSeamHoldable(row)) return refused('changedElsewhere')
        const effect: readonly unknown[] = Array.isArray(row.effect) ? row.effect : []
        const head = effect[0]
        if (!isSeamHoldable(head) || head.type !== 'triggerlua') return refused('changedElsewhere')
        const next = effect.slice()
        next[0] = { ...head, code }
        const value = plainArray(next)
        if (value === null) return refused('unreadable')
        const drafts = [setField(0, 'effect', value)]
        return finish(rows, 'lua', label('edit', null, { field: 'lua' }), drafts, { key, landed: 0 })
    }))
}

/**
 * Closes the Lua popup. Unchanged text writes nothing. Otherwise row 0 must still be the one the popup opened on
 * (anchor and effects), and the close is one `objSet effect` with the typing's label and key, so it merges with typing.
 */
export function buildLuaPopupClose(open: LuaPopupOpen, code: string, key: string): TriggerOp {
    return makeOp((_id, live) => {
        if (code === open.code) return UNCHANGED
        return withRows(live, (rows) => {
            const row = rows[0]
            if (!isSeamHoldable(row)) return refused('changedElsewhere')
            const anchor = entryAnchor('trigger', row)
            const liveEffects = canonicalJson(row.effect)
            const openEffects = canonicalJson(open.effects)
            if (anchor === null || anchor !== open.anchor || liveEffects === null || liveEffects !== openEffects) return refused('changedElsewhere')
            const next = plainArray(open.effects)
            const head: unknown = next?.[0]
            const merged = isSeamHoldable(head) && head.type === 'triggerlua' ? plainEntry({ ...head, code }) : null
            if (next === null || merged === null) return refused('changedElsewhere')
            next[0] = merged
            const drafts = [setField(0, 'effect', next)]
            return finish(rows, 'lua', label('edit', null, { field: 'lua' }), drafts, { key, landed: 0 })
        })
    })
}

// ---------------------------------------------------------------- mode switch and import

/**
 * Switches the list to `target`. A list offer is checked against the exact fingerprint taken at confirm time; every row is
 * removed (highest index first, under the build id, span `list`) and the template rows are inserted untagged. An empty
 * offer only inserts the template rows while the live list is still empty. The switch is exempt from the mode gate.
 */
export function buildModeSwitch(target: TriggerListMode, offer: SwitchOffer): TriggerOp {
    return makeOp((id, live) => withRows(live, (rows) => {
        const drafts: ObjDraft[] = []
        let removed = 0
        if (offer.kind === 'empty') {
            if (rows.length !== 0) return refused('changedElsewhere')
            if (target === 'v1') return UNCHANGED
        } else {
            if (!rows.every(isSeamHoldable)) return refused('unreadable')
            const text = canonicalJson(rows)
            if (text === null) return refused('unreadable')
            if (text !== offer.fingerprint) return refused('changedElsewhere')
            removed = rows.length
            for (let index = rows.length - 1; index >= 0; index--) drafts.push(removeAt(index, { deletedId: id, span: 'list' }))
        }
        modeTemplate(target).forEach((entry, index) => drafts.push(insertAt(index, entry)))
        return { kind: 'built', label: label('replace', target, { count: removed }), drafts, key: null, landed: null, deleted: removed > 0 }
    }))
}

/**
 * Appends imported rows, one untagged insert each, in order. Row 0 must still be the header the picker opened on
 * (`headerAnchor`).
 */
export function buildImport(entries: readonly unknown[], headerAnchor: number): TriggerOp {
    return makeOp((_id, live) => withRows(live, (rows) => {
        const header = rows[0]
        const anchor = isSeamHoldable(header) ? entryAnchor('trigger', header) : null
        if (anchor === null || anchor !== headerAnchor) return refused('changedElsewhere')
        if (entries.length === 0) return UNCHANGED
        const drafts: ObjDraft[] = []
        for (let k = 0; k < entries.length; k++) {
            const entry = plainEntry(entries[k])
            if (entry === null) return refused('unreadable')
            drafts.push(insertAt(rows.length + k, entry))
        }
        return finish(rows, 'v2', label('import', null, { count: entries.length }), drafts, { landed: rows.length })
    }))
}

// ---------------------------------------------------------------- V2 events

/** Appends an event. */
export function buildEventAdd(): TriggerOp {
    return makeOp((_id, live) => withRows(live, (rows) =>
        finish(rows, 'v2', label('add', null), [insertAt(rows.length, v2EventTemplate())], { landed: rows.length })))
}

/** Deletes events as one `v2` item. Never index 0, never every event, never the same row twice. */
export function buildEventDelete(refs: readonly TriggerRowRef[]): TriggerOp {
    return makeOp((id, live) => withRows(live, (rows) => {
        if (refs.length === 0) return UNCHANGED
        if (new Set(refs.map((ref) => ref.index)).size !== refs.length) return refused('notAllowed')
        if (refs.some((ref) => ref.index < 1)) return refused('notAllowed')
        if (refs.length >= rows.length - 1) return refused('notAllowed')
        const found: Row[] = []
        for (const ref of refs) {
            const at = refAt(rows, ref, true)
            if ('why' in at) return refused(at.why)
            found.push(at.row)
        }
        const order = refs.map((ref) => ref.index).sort((a, b) => b - a)
        const drafts = order.map((index) => removeAt(index, { deletedId: id, span: 'v2' }))
        return finish(rows, 'v2', label('delete', refs.length === 1 ? nameOf(found[0]) : null, { count: refs.length }), drafts, { landed: null, deleted: true })
    }))
}

/** Moves an event; `to` is the index in the list without the row, never 0. */
export function buildEventMove(ref: TriggerRowRef, to: number): TriggerOp {
    return makeOp((_id, live) => withRows(live, (rows) => {
        if (ref.index < 1 || !Number.isInteger(to) || to < 1 || to > rows.length - 1) return refused('notAllowed')
        const at = refAt(rows, ref, true)
        if ('why' in at) return refused(at.why)
        if (to === ref.index) return UNCHANGED
        const copy = plainEntry(at.row)
        if (copy === null) return refused('unreadable')
        return finish(rows, 'v2', label('move', nameOf(at.row)), [removeAt(ref.index), insertAt(to, copy)], { landed: to })
    }))
}

/** Inserts copies of `copied` above the row `before`, never above index 0. */
export function buildEventPaste(before: TriggerRowRef, copied: readonly unknown[]): TriggerOp {
    return makeOp((_id, live) => withRows(live, (rows) => {
        if (before.index < 1) return refused('notAllowed')
        const at = refAt(rows, before, true)
        if ('why' in at) return refused(at.why)
        if (copied.length === 0) return UNCHANGED
        const drafts: ObjDraft[] = []
        for (let k = 0; k < copied.length; k++) {
            const entry = plainEntry(copied[k])
            if (entry === null) return refused('unreadable')
            drafts.push(insertAt(before.index + k, entry))
        }
        return finish(rows, 'v2', label('duplicate', null, { count: copied.length }), drafts, { landed: before.index })
    }))
}

/**
 * Renames an event and rewrites every `v2RunTrigger` target that named the old name, from row 1 down (the renamed row
 * included). Row 0, the header, is never written.
 */
export function buildEventRename(ref: TriggerRowRef, name: string): TriggerOp {
    return makeOp((_id, live) => withRows(live, (rows) => {
        const at = refEditable(rows, ref, true)
        if ('why' in at) return refused(at.why)
        const old = at.row.comment
        if (old === name) return UNCHANGED
        const drafts: ObjDraft[] = [setField(ref.index, 'comment', name)]
        if (typeof old === 'string') {
            for (let j = 1; j < rows.length; j++) {
                const row = rows[j]
                if (!isSeamHoldable(row) || !Array.isArray(row.effect)) continue
                const effect: readonly unknown[] = row.effect
                const hits = (element: unknown): boolean => isSeamHoldable(element) && element.type === 'v2RunTrigger' && element.target === old
                if (!effect.some(hits)) continue
                const next = plainArray(effect.map((element) => (isSeamHoldable(element) && hits(element) ? { ...element, target: name } : element)))
                if (next === null) return refused('unreadable')
                drafts.push(setField(j, 'effect', next))
            }
        }
        return finish(rows, 'v2', label('edit', name, { field: 'comment' }), drafts, { landed: ref.index })
    }))
}

/** Sets Trigger On (the event's `type`). */
export function buildEventType(ref: TriggerRowRef, type: triggerscript['type']): TriggerOp {
    return makeOp((_id, live) => withRows(live, (rows) => {
        const at = refEditable(rows, ref, true)
        if ('why' in at) return refused(at.why)
        return finish(rows, 'v2', label('edit', nameOf(at.row), { field: 'type' }), [setField(ref.index, 'type', type)], { landed: ref.index })
    }))
}

/** Writes the event's effect array, which the caller computed with `triggerV2Blocks`. */
export function buildEventEffects(ref: TriggerRowRef, next: readonly triggerEffect[]): TriggerOp {
    return makeOp((_id, live) => withRows(live, (rows) => {
        const at = refEditable(rows, ref, true)
        if ('why' in at) return refused(at.why)
        const value = plainArray(next)
        if (value === null) return refused('notAllowed')
        return finish(rows, 'v2', label('edit', nameOf(at.row), { field: 'effect' }), [setField(ref.index, 'effect', value)], { landed: ref.index })
    }))
}

// ---------------------------------------------------------------- V1 rows

/** Appends a V1 row. */
export function buildV1RowAdd(): TriggerOp {
    return makeOp((_id, live) => withRows(live, (rows) =>
        finish(rows, 'v1', label('add', null), [insertAt(rows.length, v1RowTemplate())], { landed: rows.length })))
}

/** Deletes one V1 row as a `v1` item. The last row may go. */
export function buildV1RowDelete(ref: TriggerRowRef): TriggerOp {
    return makeOp((id, live) => withRows(live, (rows) => {
        const at = refAt(rows, ref, false)
        if ('why' in at) return refused(at.why)
        return finish(rows, 'v1', label('delete', nameOf(at.row), { count: 1 }), [removeAt(ref.index, { deletedId: id, span: 'v1' })], { landed: null, deleted: true })
    }))
}

/** Moves a V1 row to index `to` of the list without the row; `to` may be 0. */
export function buildV1RowMove(ref: TriggerRowRef, to: number): TriggerOp {
    return makeOp((_id, live) => withRows(live, (rows) => {
        const at = refAt(rows, ref, false)
        if ('why' in at) return refused(at.why)
        if (!Number.isInteger(to) || to < 0 || to > rows.length - 1) return refused('notAllowed')
        if (to === ref.index) return UNCHANGED
        const copy = plainEntry(at.row)
        if (copy === null) return refused('unreadable')
        return finish(rows, 'v1', label('move', nameOf(at.row)), [removeAt(ref.index), insertAt(to, copy)], { landed: to })
    }))
}

/** Sets a V1 row's `comment` or `type`. */
export function buildV1Field(ref: TriggerRowRef, field: 'comment' | 'type', value: string): TriggerOp {
    return makeOp((_id, live) => withRows(live, (rows) => {
        const at = refEditable(rows, ref, false)
        if ('why' in at) return refused(at.why)
        const name = field === 'comment' ? (value === '' ? null : value) : nameOf(at.row)
        return finish(rows, 'v1', label('edit', name, { field }), [setField(ref.index, field, value)], { landed: ref.index })
    }))
}

/** Writes a V1 row's `conditions` or `effect` array, which the caller computed. */
export function buildV1Array(ref: TriggerRowRef, field: 'conditions' | 'effect', next: readonly triggerCondition[] | readonly triggerEffect[]): TriggerOp {
    return makeOp((_id, live) => withRows(live, (rows) => {
        const at = refEditable(rows, ref, false)
        if ('why' in at) return refused(at.why)
        const value = plainArray(next)
        if (value === null) return refused('notAllowed')
        return finish(rows, 'v1', label('edit', nameOf(at.row), { field }), [setField(ref.index, field, value)], { landed: ref.index })
    }))
}

// ---------------------------------------------------------------- whole-row writes (Iris proposals)

/** The values a whole-row edit may set; a field the row already holds equal is not written. */
export interface RowReplaceFields {
    comment?: string
    type?: string
    conditions?: JsonValue[]
    effect?: JsonValue[]
}

/**
 * Sets the named fields of the row `ref` names, in a list offered as `offered`. One `objSet` per field that differs, so
 * the whole edit is one step. Never index 0 of a V2 or Lua list.
 */
export function buildRowReplace(ref: TriggerRowRef, fields: RowReplaceFields, offered: TriggerListMode): TriggerOp {
    return makeOp((_id, live) => withRows(live, (rows) => {
        const at = refEditable(rows, ref, offered !== 'v1')
        if ('why' in at) return refused(at.why)
        const drafts: ObjDraft[] = []
        const names = ['comment', 'type', 'conditions', 'effect'] as const
        for (const field of names) {
            const next = fields[field]
            if (next === undefined) continue
            if (Object.hasOwn(at.row, field) && canonicalJson(at.row[field]) === canonicalJson(next)) continue
            drafts.push(setField(ref.index, field, next))
        }
        if (drafts.length === 0) return UNCHANGED
        const name = fields.comment !== undefined && fields.comment !== '' ? fields.comment : nameOf(at.row)
        return finish(rows, offered, label('edit', name), drafts, { landed: ref.index })
    }))
}

/**
 * Appends `entry` to a V1 or V2 list as one untagged insert. The builder itself accepts an empty list (the mode gate
 * counts an empty list as V1). The Iris path refuses a stored empty list in snapshot and prepare, while a card's own
 * deletes may empty a V1 list before its append lands.
 */
export function buildRowAppend(entry: unknown, offered: 'v1' | 'v2'): TriggerOp {
    return makeOp((_id, live) => withRows(live, (rows) => {
        let plain: ObjEntry | null
        try {
            plain = plainEntry(entry)
        } catch {
            plain = null
        }
        if (plain === null) return refused('unreadable')
        return finish(rows, offered, label('add', nameOf(plain)), [insertAt(rows.length, plain)], { landed: rows.length })
    }))
}

/**
 * Deletes row `ref` of a Lua list, never row 0. The remove is untagged: no deleted item restores into a Lua list, so
 * the step is undone through History only.
 */
export function buildLuaListRowDelete(ref: TriggerRowRef): TriggerOp {
    return makeOp((_id, live) => withRows(live, (rows) => {
        const at = refAt(rows, ref, true)
        if ('why' in at) return refused(at.why)
        return finish(rows, 'lua', label('delete', nameOf(at.row), { count: 1 }), [removeAt(ref.index)], { landed: null })
    }))
}

// ---------------------------------------------------------------- repair

/**
 * Removes the row at `index`, which must be a row no editor reads and must still be exactly the row the caller saw
 * (`expected`): the strict index plus exact text, never a search. One undoable step. The draft follows the live mode at
 * build time and the index:
 * - a row that is not an object: untagged `nonEntry`;
 * - an object row no span can name (row 0 of a V2 list, any row of a Lua or legacy list): untagged;
 * - any other object row: a deleted item, span `v2` at index 1 or more of a V2 list, `v1` in a V1 list.
 * A list whose row 0 is not an object reads as V1. The repair is exempt from the mode gate (T3): the mode follows the new
 * row 0, and the last-event limit of `buildEventDelete` does not apply. `landed()` is null; the caller drops its refs.
 */
export function buildUnreadableRemove(index: number, expected: unknown): RepairOp {
    return makeOp((id, live) => withRows(live, (rows) => {
        if (!Number.isInteger(index) || index < 0 || index >= rows.length) return refused('changedElsewhere')
        const row: unknown = rows[index]
        const text = canonicalJson(row)
        if (text === null || text !== canonicalJson(expected)) return refused('changedElsewhere')
        if (isEditorReadable(row)) return refused('notAllowed')
        if (!isSeamHoldable(row)) {
            return { kind: 'built', label: label('delete', null, { count: 1 }), drafts: [{ op: 'objRemove', list: 'trigger', index, nonEntry: true }], key: null, landed: null, deleted: false }
        }
        const mode = modeOfRows(rows)
        const span: 'v1' | 'v2' | null = mode === 'v2' ? (index >= 1 ? 'v2' : null) : mode === 'lua' ? null : 'v1'
        const drafts = [span === null ? removeAt(index) : removeAt(index, { deletedId: id, span })]
        return { kind: 'built', label: label('delete', nameOf(row), { count: 1 }), drafts, key: null, landed: null, deleted: span !== null, ...(span === null ? {} : { span }) }
    }))
}

/**
 * Replaces a trigger list that is stored as something other than a list with an empty list. The stored value must still
 * be exactly the text the caller saw (`expected`, its canonical JSON); it is neither a list nor absent. It bypasses
 * `withRows`, which refuses that very state, and the mode gate: an empty list has no mode to keep. One undoable step.
 */
export function buildListReset(expected: string): TriggerOp {
    return makeOp((_id, live) => {
        const raw = live.objListRaw?.('trigger') ?? null
        if (raw === null) return refused('unreadable')
        const value = raw.value
        if (value === undefined || value === null || Array.isArray(value)) return refused('changedElsewhere')
        const text = canonicalJson(value)
        if (text === null || text !== expected) return refused('changedElsewhere')
        return { kind: 'built', label: label('reset', null), drafts: [{ op: 'objListSet', list: 'trigger', after: [] }], key: null, landed: null, deleted: false }
    })
}
