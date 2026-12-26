// The net change of a walk of ops. A stored revert or restore line holds only that: a unit directly followed by its
// exact inverse is dropped, repeatedly, so a repeated revert or line adds nothing. The visit journal takes the net ops of
// each action and is emptied once its changes are known to cancel.

import { sameJsonValue } from '../../storage/store2/codec/normalize'
import { fingerprintElement } from './listFingerprint'
import type { ObjListName, PropName } from './objectLists'
import {
    invertObjOp,
    mergeObjSetOps,
    objValueEquals,
    propFieldKindOf,
    propValueEquals,
    tagRunEnd,
    type ObjFamilyOp,
    type ObjJournalEntry,
    type PropFieldOp,
    type PropValue,
} from './objectListOps'
import { propFieldChangeBetween, propFieldValueEquals, readPropField, type PropFieldChange } from './propFieldChange'

// The first and last value of each property a plan read.
export type PropEnds = ReadonlyMap<PropName, { before: PropValue; after: PropValue }>

// What two neighbouring units become: null when they stay two, else the one unit that replaces them, or none.
type Joined<T> = { unit: T | null } | null

// The stack keeps every neighbouring pair unjoined, so one pass reaches the fixed point.
function reduceUnits<T>(units: readonly T[], join: (a: T, b: T) => Joined<T>): T[] {
    const out: T[] = []
    for (const unit of units) {
        const joined = out.length === 0 ? null : join(out[out.length - 1], unit)
        if (joined === null) {
            out.push(unit)
            continue
        }
        out.pop()
        if (joined.unit !== null) {
            out.push(joined.unit)
        }
    }
    return out
}

export function cancelInverses<T>(ops: readonly T[], invert: (op: T) => T): T[] {
    return reduceUnits(ops, (a, b) => (sameJsonValue(invert(a), b) ? { unit: null } : null))
}

// One row op, or one whole tagged run: cancelling part of a run would leave a run that holds part of an item.
type RowUnit = readonly ObjFamilyOp[]

function joinRows(a: RowUnit, b: RowUnit): Joined<RowUnit> {
    const first = a[0]
    const second = b[0]
    if (first.op === 'objSet' && second.op === 'objSet') {
        const merged = mergeObjSetOps(first, second)
        if (merged === null) {
            return null
        }
        return { unit: objValueEquals(merged.before, merged.after) ? null : [merged] }
    }
    const inverse = a.length === b.length && a.every((op, i) => sameJsonValue(invertObjOp(op), b[b.length - 1 - i]))
    return inverse ? { unit: null } : null
}

// Rows and properties are separate state, so ops of different lists and properties never depend on each other's order.
function grouped(ops: readonly ObjFamilyOp[]): { rows: Map<ObjListName, RowUnit[]>; props: Map<PropName, ObjFamilyOp[]> } {
    const rows = new Map<ObjListName, RowUnit[]>()
    const props = new Map<PropName, ObjFamilyOp[]>()
    for (let i = 0; i < ops.length; i++) {
        const op = ops[i]
        if (op.op === 'propSet' || op.op === 'propField') {
            const known = props.get(op.prop)
            if (known) {
                known.push(op)
            } else {
                props.set(op.prop, [op])
            }
            continue
        }
        const end = tagRunEnd(ops, i)
        const units = rows.get(op.list) ?? []
        units.push(ops.slice(i, end + 1))
        rows.set(op.list, units)
        i = end
    }
    return { rows, props }
}

// The ops that lead from the state before `ops` to the state after them. Rows keep their order within a list. A
// property is stored from its start value to its end value, per key unless the whole value was set.
export function netObjOps(ops: readonly ObjFamilyOp[], ends: PropEnds): ObjFamilyOp[] {
    const { rows, props } = grouped(ops)
    const out: ObjFamilyOp[] = []
    for (const units of rows.values()) {
        for (const unit of reduceUnits(units, joinRows)) {
            for (const op of unit) {
                out.push(op)
            }
        }
    }
    for (const [prop, touched] of props) {
        const end = ends.get(prop)
        if (end === undefined) {
            for (const op of touched) {
                out.push(op)
            }
            continue
        }
        const { before, after } = end
        if (!before.had || !after.had || touched.some((op) => op.op === 'propSet')) {
            if (!propValueEquals(before, after)) {
                out.push({ op: 'propSet', prop, before, after })
            }
            continue
        }
        const keys = new Set(touched.flatMap((op) => (op.op === 'propField' ? [op.key] : [])))
        for (const key of keys) {
            const kind = propFieldKindOf(prop, key)
            const from = readPropField(before.value, key)
            const to = readPropField(after.value, key)
            if (kind !== null && !propFieldValueEquals(from, to)) {
                out.push({ op: 'propField', prop, key, change: propFieldChangeBetween(kind, from, to) })
            }
        }
    }
    return out
}

// Whether the first change starts where the last one ends. A text side records only a hash of the whole text, so a
// string held by a value side is hashed to compare with it.
function sameEnds(first: PropFieldChange, last: PropFieldChange): boolean {
    if (first.kind === 'value' && last.kind === 'value') {
        return propFieldValueEquals(first.before, last.after)
    }
    const hashOf = (side: PropFieldChange['before']): number | null => {
        if (typeof side === 'number') {
            return side
        }
        return side.had && typeof side.value === 'string' ? fingerprintElement(side.value) : null
    }
    const from = hashOf(first.before)
    return from !== null && from === hashOf(last.after)
}

// Whether one list's journal comes to nothing. A mix of whole-value and per-key ops on one property is not decided
// here and answers false.
export function journalNetsOut(entries: readonly ObjJournalEntry[]): boolean {
    const { rows, props } = grouped(entries.flatMap((entry) => entry.ops))
    for (const units of rows.values()) {
        if (reduceUnits(units, joinRows).length > 0) {
            return false
        }
    }
    for (const touched of props.values()) {
        const first = touched[0]
        const last = touched[touched.length - 1]
        if (first.op === 'propSet' && last.op === 'propSet') {
            if (!propValueEquals(first.before, last.after)) {
                return false
            }
            continue
        }
        const fields = touched.filter((op): op is PropFieldOp => op.op === 'propField')
        if (fields.length !== touched.length) {
            return false
        }
        for (const key of new Set(fields.map((op) => op.key))) {
            const own = fields.filter((op) => op.key === key)
            if (!sameEnds(own[0].change, own[own.length - 1].change)) {
                return false
            }
        }
    }
    return true
}
