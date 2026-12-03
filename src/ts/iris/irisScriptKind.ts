/**
 * The shape of an Iris suggestion that changes the open character's trigger scripts or Lua code. This module is a leaf:
 * it holds types and one guard, and imports nothing at run time, so the card and the session can load it statically
 * without pulling in the Studio history graph.
 */
import type { JsonValue } from '../storage/blockFrame'
import type { DiffView } from './irisLineDiff'

export type IrisScriptMode = 'v1' | 'v2' | 'lua'

/** The four values of a trigger row an edit or an add writes, as plain JSON. */
export type IrisScriptFields = {
    comment: string
    type: string
    conditions: JsonValue[]
    effect: JsonValue[]
}

export type IrisScriptChange = {
    kind: 'script'
    /** `lua` is the code of row 0's first effect; the others act on one row of the list. */
    op: 'lua' | 'edit' | 'add' | 'delete'
    /** Unique in the proposal. */
    id: string
    label: string
    /** The row's number as the Studio list shows it (V1 counts from 1, V2 and Lua from 0); 0 for the Lua code. */
    position: number
    /** The row's stored name, empty when it has none. The card builds its label from this and position. */
    name: string
    /** The row the change acts on when the card was made; for an add, where it lands. */
    index: number
    /** The row as the card saw it: its index and anchor. Null for an add. */
    ref: { index: number, anchor: number } | null
    /** The canonical JSON of the targeted row; null for an add. */
    beforeRow: string | null
    fields: IrisScriptFields | null
    code: string | null
    beforeText: string
    afterText: string
    beforeSize: { chars: number, lines: number }
    afterSize: { chars: number, lines: number }
    view: DiffView
}

export type IrisScriptProposal = {
    id: string
    /** The Iris bucket of the character the proposal was made for. */
    key: string
    chaId: string
    characterName: string
    /** The list's mode and the character's Low Level Access switch when the card was made. */
    script: { mode: IrisScriptMode, lowLevel: boolean }
    /** In apply order. */
    changes: readonly IrisScriptChange[]
    /** Always empty: a script card holds no outside links. */
    addedHosts: readonly string[]
    addedMore: 0
}

/** Whether `p` is a script proposal: only those own a `script` property. */
export function isScriptProposal(p: object): p is IrisScriptProposal {
    return 'script' in p
}
