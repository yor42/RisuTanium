import { readBase, type BaseRead } from './baseRecord'
import { DELETE_RULES, encodeRoot, LINEAGE_CAP, type RootBody, type RootMax } from './snapshotRoot'
import { parseChoice, type SyncChoice } from './syncAsk'
import { rootSupersedes } from './syncCases'
import { stopFromError } from './syncPull'
import { oidsOfText, PushError, stopOf, type PushDeps } from './syncPush'
import type { SyncSession } from './syncSession'
import { tipsOf } from './tips'
import { readView, type SyncView } from './syncView'

/**
 * The superseding root S of a Theirs that had to settle several syncs (#410 S5): the pulled sync t's own content under a new
 * snap id, on top of t, naming what it supersedes. A landed pull leaves the push of S pending in the same write as its base
 * advance, and S is published from t's root and the recorded state: no flush, no build and no busy wait, because the landing
 * page holds the hold that a flush would wait on. S has no mark, since it publishes the store as the pull landed it and the
 * landing recorded that mark.
 */

/** `pending`: the choice stays recorded and S is published by a later run. */
export type Superseding = null | 'published' | 'pending'

/** The choice of a push pending that a landed pull left, or null. */
export function supersedingChoiceOf(read: BaseRead): SyncChoice | null {
    const pending = read.kind === 'ok' ? read.record.pending : null
    if (pending === null || pending.kind !== 'push' || pending.choice === null) {
        return null
    }
    const choice = parseChoice(pending.choice)
    return choice !== null && choice.kind === 'theirs' && choice.kept !== null && choice.snapId !== null ? choice : null
}

function viewOf(session: SyncSession, read: BaseRead): Promise<SyncView> {
    return readView({
        native: session.native, token: session.token, folderId: session.folderId,
        verifyFailed: read.kind === 'ok' ? read.record.verifyFailed : [],
    })
}

function okRootOf(view: SyncView, snapId: string | null): RootBody | null {
    return view.kept.find(root => root.snapId === snapId && root.status === 'ok')?.body ?? null
}

/**
 * The `max` of S: the pulled root's, with a delete-rules number that is missing or lower raised to this build's. A higher
 * or malformed number stays as it is, because S carries that build's tree.
 */
function supersededMax(max: RootMax): RootMax {
    const rules: unknown = max.deleteRules
    const older = rules === undefined || (typeof rules === 'number' && Number.isSafeInteger(rules) && rules >= 0 && rules < DELETE_RULES)
    return older ? { ...max, deleteRules: DELETE_RULES } : max
}

/**
 * Publishes S for the recorded `choice`: the push of S, its root, the verify over t's closure and the advance. The state it
 * records is `base.state`, never one computed now; `table` is the table of the base. A failure is thrown, and leaves the
 * choice recorded under the id last begun.
 */
export async function publishSuperseding(
    session: SyncSession, deps: PushDeps, choice: SyncChoice, table: Uint8Array,
): Promise<void> {
    const { native, token } = session
    const read = await readBase(native, token)
    const record = read.kind === 'ok' ? read.record : null
    const base = record?.base ?? null
    if (record === null || base === null || base.snapId !== choice.kept || choice.snapId === null) {
        throw new PushError('internal', 'The base is not the sync to put on top of.')
    }
    const view = await viewOf(session, read)
    if (view.newer) {
        throw new PushError('newer', 'The folder was written by a newer version.')
    }
    const target = okRootOf(view, choice.kept)
    if (target === null) {
        throw new PushError('moved', 'The sync to put on top of is gone.')
    }
    // An id already tried, by a verify that failed or a root that is in the folder, is not reused.
    const snapId = record.verifyFailed.includes(choice.snapId) || view.roots.some(root => root.snapId === choice.snapId)
        ? deps.newSnapId()
        : choice.snapId
    await native.pushBegin(token, snapId, { ...choice, snapId })
    await native.pushPrepare(token, table, base.state)
    const now = deps.now()
    const root: RootBody = {
        ...target,
        max: supersededMax(target.max),
        snapId,
        parent: target.snapId,
        lineage: [target.snapId, ...target.lineage].slice(0, LINEAGE_CAP),
        supersedes: rootSupersedes(record.verifyFailed, choice.supersedes, target.supersedes),
        device: deps.device,
        writer: deps.writer,
        createdAt: now,
        committedAt: deps.now(),
    }
    await native.pushPublishRoot(token, encodeRoot(root))
    await native.pushVerify(token, oidsOfText(view.closures.get(target.snapId) ?? []))
    await native.pushAdvance(token)
}

/** Whether another sync settled the competition: a tip outside the choice while no superseded sync is a tip any more. */
function settledElsewhere(choice: SyncChoice, view: SyncView): boolean {
    const target = okRootOf(view, choice.kept)
    if (target === null) {
        return false
    }
    const tips = tipsOf(view.kept)
    const inChoice = new Set([target.snapId, ...target.lineage, ...choice.supersedes])
    return tips.some(tip => !inChoice.has(tip.snapId)) && !tips.some(tip => choice.supersedes.includes(tip.snapId))
}

/**
 * S in the run whose pull landed, from the table bytes the advance wrote. It does not ask whether the choice is still valid,
 * only whether the competition was settled elsewhere. A failure of the sync is answered `pending` and anything else is
 * thrown; null when the landing left no S to publish.
 */
export async function supersedeLanded(session: SyncSession, deps: PushDeps, table: Uint8Array): Promise<Superseding> {
    try {
        const read = await readBase(session.native, session.token)
        const choice = supersedingChoiceOf(read)
        if (choice === null) {
            return null
        }
        if (settledElsewhere(choice, await viewOf(session, read))) {
            return 'pending'
        }
        await publishSuperseding(session, deps, choice, table)
        return 'published'
    } catch (error) {
        const stop = stopOf(error) ?? stopFromError(error)
        if (stop === null) {
            throw error
        }
        if (stop.code === 'newer') {
            session.discardOnClose()
        }
        return 'pending'
    }
}
