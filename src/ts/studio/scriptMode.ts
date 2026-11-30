// How the scripts of one owner are written. Pure: reads only the first effect of the first trigger, the same
// place the classic trigger editor looks.

import { entryAnchor } from './history/objectListOps'

export type ScriptMode = 'lua' | 'v2' | 'v1' | 'empty'

export interface ScriptListEntry {
    effect?: readonly { type?: string }[]
}

/**
 * `triggerlua` reads as `lua`, and `triggercode` reads as `lua` too for classic parity, although the engine has no
 * `triggercode` case and runs nothing for it. `v2Header` is the V2 rule list. Any other first effect is a V1 trigger
 * list. A missing or empty list is `empty`, never V1. Callers that must tell the two apart test the first effect.
 */
export function scriptModeOf(list: readonly ScriptListEntry[] | undefined | null): ScriptMode {
    if (!list || list.length === 0) return 'empty'
    const type = list[0]?.effect?.[0]?.type
    if (type === 'triggerlua' || type === 'triggercode') return 'lua'
    if (type === 'v2Header') return 'v2'
    return 'v1'
}

// A row the history seam can hold: a plain object (the seam records and replays whole rows by content).
export function isSeamHoldable(row: unknown): row is Record<string, unknown> {
    return typeof row === 'object' && row !== null && !Array.isArray(row)
}

// A row the editors can read: seam-holdable, with array `conditions` and array `effect`.
export function isEditorReadable(row: unknown): boolean {
    return isSeamHoldable(row) && Array.isArray(row.conditions) && Array.isArray(row.effect)
}

// `scriptModeOf` for rows of unknown shape: only row 0's first effect decides, and anything that is not an object
// reads as no type.
export function modeOfRows(rows: readonly unknown[]): ScriptMode {
    if (rows.length === 0) return 'empty'
    const first = rows[0]
    const effect = isSeamHoldable(first) && Array.isArray(first.effect) ? first.effect : []
    const head: unknown = effect[0]
    const type = isSeamHoldable(head) && typeof head.type === 'string' ? head.type : undefined
    return scriptModeOf([{ effect: [{ type }] }])
}

/**
 * The span a `v1` or `v2` item may restore into: `v2` for a V2 list, `v1` for a V1 or empty list, and null for a Lua
 * or legacy list and for a list whose row 0 the editors cannot read.
 */
export function liveSpanOf(rows: readonly unknown[]): 'v1' | 'v2' | null {
    if (rows.length > 0 && !isEditorReadable(rows[0])) return null
    const mode = modeOfRows(rows)
    if (mode === 'v2') return 'v2'
    return mode === 'lua' ? null : 'v1'
}

/**
 * Whether a plan that starts from `before` and ends at `after` keeps the list's mode, with `empty` counted as V1 on
 * both sides, and, in V2, keeps row 0's anchor. `before` must also be in the mode the plan was offered in.
 */
export function checkTriggerModeKept(before: readonly unknown[], after: readonly unknown[], offeredMode: ScriptMode): boolean {
    const kind = (mode: ScriptMode): ScriptMode => (mode === 'empty' ? 'v1' : mode)
    const was = kind(modeOfRows(before))
    if (was !== kind(offeredMode) || kind(modeOfRows(after)) !== was) return false
    if (was !== 'v2') return true
    const anchor = entryAnchor('trigger', before[0])
    return anchor !== null && anchor === entryAnchor('trigger', after[0])
}
