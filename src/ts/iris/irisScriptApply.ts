/**
 * Applies one Iris script proposal after the user's tap. Nothing lands unless the card's own checkbox was ticked for
 * this exact proposal object; the confirmation is read and consumed here, so no caller can pass it in. Every refusable
 * condition is checked in the same synchronous block as the writes, each operation is one Studio History step, and the
 * outcome is decided by reading the live list back, never from the write results alone. Loaded only by dynamic import.
 */
import {
    buildEventDelete,
    buildLuaEdit,
    buildLuaListRowDelete,
    buildRowAppend,
    buildRowReplace,
    buildV1RowDelete,
    type TriggerOp,
} from '../studio/edit/triggerOps'
import type { LiveReader } from '../studio/history/historyModel'
import { canonicalJson } from '../studio/history/objectListOps'
import type { OwnerHistoryService, StudioResult } from '../studio/history/ownerHistory.svelte'
import type { OwnerKey } from '../studio/history/ownerPhase'
import { isEditorReadable, isSeamHoldable, modeOfRows, type ScriptMode } from '../studio/scriptMode'
import type { IrisApplyOutcome } from './irisApply'
import { afterTextTooLong } from './irisScriptCaps'
import type { IrisScriptChange, IrisScriptProposal } from './irisScriptKind'
import { takeScriptConfirmation } from './irisScriptReview.svelte'
import { lowLevelOn, orderChanges, planLists, renameCallerProblems } from './irisScriptValidate'

export type IrisScriptApplyDeps = {
    service: OwnerHistoryService
    owner: OwnerKey
    reader: LiveReader
    run: (service: OwnerHistoryService, owner: OwnerKey, writes: readonly { write: () => StudioResult }[]) => { ok: boolean }
    banner: string | null
    studioReachable: boolean
}

const kindOf = (mode: ScriptMode): ScriptMode => (mode === 'empty' ? 'v1' : mode)

/** The Lua step lands as a step of its own: typing in the Studio field never merges into it. */
function withoutCoalesce(op: TriggerOp): TriggerOp {
    return {
        ...op,
        build: (id, live) => {
            const built = op.build(id, live)
            return built.ok ? { ...built, coalesceKey: null } : built
        },
    }
}

function opOf(p: IrisScriptProposal, change: IrisScriptChange): TriggerOp | null {
    const mode = p.script.mode
    if (change.op === 'lua') {
        return change.code === null ? null : withoutCoalesce(buildLuaEdit(change.code, `iris:${p.id}`))
    }
    if (change.op === 'edit') {
        return change.ref === null || change.fields === null ? null : buildRowReplace(change.ref, change.fields, mode)
    }
    if (change.op === 'add') {
        return change.fields === null || mode === 'lua' ? null : buildRowAppend(change.fields, mode)
    }
    if (change.ref === null) {
        return null
    }
    if (mode === 'v1') {
        return buildV1RowDelete(change.ref)
    }
    return mode === 'v2' ? buildEventDelete([change.ref]) : buildLuaListRowDelete(change.ref)
}

type Prepared = { kind: 'stale', labels: string[] } | { kind: 'failed' } | { kind: 'ready', rows: readonly unknown[], ordered: IrisScriptChange[], lists: unknown[][] }

/** Re-reads the list against the card: every targeted row as shown, the mode, the Lua head, Low Level Access and the callers. */
function prepare(p: IrisScriptProposal, reader: LiveReader): Prepared {
    const rows = reader.objList?.('trigger') ?? null
    if (rows === null) {
        return { kind: 'failed' }
    }
    const every = p.changes.map((change) => change.label)
    if (rows.length === 0) {
        return { kind: 'stale', labels: every }
    }
    if (p.changes.some((change) => afterTextTooLong(change.afterText))) {
        return { kind: 'failed' }
    }
    const mode = p.script.mode
    if (kindOf(modeOfRows(rows)) !== kindOf(mode)) {
        return { kind: 'stale', labels: every }
    }
    if (mode === 'lua') {
        const row0: unknown = rows[0]
        const head: unknown = isEditorReadable(row0) && isSeamHoldable(row0) && Array.isArray(row0.effect) ? row0.effect[0] : undefined
        if (!isSeamHoldable(head) || head.type !== 'triggerlua') {
            return { kind: 'stale', labels: every }
        }
    }
    if (lowLevelOn(reader) !== p.script.lowLevel) {
        return { kind: 'stale', labels: every }
    }
    const stale: string[] = []
    for (const change of p.changes) {
        if (change.beforeRow !== null && canonicalJson(rows[change.op === 'lua' ? 0 : change.index]) !== change.beforeRow) {
            stale.push(change.label)
        }
    }
    if (stale.length > 0) {
        return { kind: 'stale', labels: stale }
    }
    if (renameCallerProblems(rows, mode, p.changes).length > 0) {
        return { kind: 'stale', labels: every }
    }
    const deletes = p.changes.filter((change) => change.op === 'delete').length
    if (mode === 'v2' && rows.length - 1 - deletes < 1) {
        return { kind: 'stale', labels: every }
    }
    const ordered = orderChanges(p.changes)
    return { kind: 'ready', rows, ordered, lists: planLists(rows, ordered) }
}

/**
 * Applies `p` to the open character, one Studio History step per operation, all or nothing. Synchronous; never throws.
 * The caller has already checked that the card is live and bound to the open character.
 */
export function applyScriptProposal(p: IrisScriptProposal, deps: IrisScriptApplyDeps): IrisApplyOutcome {
    if (!takeScriptConfirmation(p)) {
        return { kind: 'failed' }
    }
    const { service, owner, reader, run, banner, studioReachable } = deps
    let attempted: { ordered: IrisScriptChange[], lists: string[] } | null = null
    try {
        if (p.changes.some((change: { kind: string }) => change.kind !== 'script')) {
            return { kind: 'failed' }
        }
        const prepared = prepare(p, reader)
        if (prepared.kind !== 'ready') {
            return prepared
        }
        const { ordered } = prepared
        const lists = prepared.lists.map((list) => canonicalJson(list) ?? '')
        const writes: { write: () => StudioResult }[] = []
        for (const change of ordered) {
            const op = opOf(p, change)
            if (op === null) {
                return { kind: 'failed' }
            }
            writes.push({ write: () => service.objEdit(owner, op.build, { reportStep: true }) })
        }
        attempted = { ordered, lists }
        const transaction = run(service, owner, writes)
        try {
            service.closeOpenStep(owner)
        } catch {
            // The steps stand whether or not the open step closed.
        }
        return settle(reader, ordered, lists, transaction.ok, studioReachable, banner)
    } catch {
        if (attempted === null) {
            return { kind: 'failed' }
        }
        try {
            return settle(reader, attempted.ordered, attempted.lists, false, studioReachable, banner)
        } catch {
            return { kind: 'partial', labels: attempted.ordered.map((change) => change.label), studioReachable }
        }
    }
}

/** The outcome from the live list: the planned end state, the start state, or operations 1..k for the state it equals. */
function settle(
    reader: LiveReader,
    ordered: readonly IrisScriptChange[],
    lists: readonly string[],
    ok: boolean,
    studioReachable: boolean,
    banner: string | null,
): IrisApplyOutcome {
    const now = canonicalJson(reader.objList?.('trigger') ?? null)
    const last = lists.length - 1
    if (ok && now === lists[last]) {
        return { kind: 'applied', labels: ordered.map((change) => change.label), studioReachable, banner }
    }
    if (now === lists[0]) {
        return { kind: 'failed' }
    }
    const landed = now === null ? -1 : lists.findIndex((list, at) => at > 0 && list === now)
    const labels = landed > 0 ? ordered.slice(0, landed).map((change) => change.label) : ordered.map((change) => change.label)
    return { kind: 'partial', labels, studioReachable }
}
