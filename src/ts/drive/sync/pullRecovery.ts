import type { BusyHandle } from '../../process/memory/busyActions'
import { defaultSideBackends, type SideBackends } from '../rtb/sideStores'
import { readBase, type BaseRead, type PendingSummary } from './baseRecord'
import { assetOidFromName } from './buckets'
import { id32FromText, id32ToText } from './objectIds'
import { buildPortable } from './portable'
import { landedPhase, pageHoldsLandedPull, pullCommitRun, readStagedObject, type CommitCapableDeps } from './pullCommit'
import { abort, pullPrepare, stopFromError, type PullDone, type PullDoneUnlisted, type PullResult } from './syncPull'
import { parseOmittedList } from './snapshotRoot'
import { SyncNativeError, type PullItem, type PullReplacing } from './syncNative'
import { buildLocal, localOidOf, type LocalRun } from './syncPush'
import type { SyncSession } from './syncSession'
import { buildSide, isSyncedSide } from './syncSides'
import { decodeSyncTable, type SyncTable } from './syncTable'

/**
 * Recovery of an interrupted pull (#410 S4b, DESIGN 5.3 step 9), run by markers inside a session with a view. It takes no
 * flush and no hold: a page that holds a landed pull is never asked to take `dbWriteLock` again. Phases:
 *
 *  - r1 no pull pending: nothing to do;
 *  - r2 `!committing`: certainly not landed. This PC's state still `pre.state` and the target still valid: the pending pull is
 *    dropped (`flushOwed`) and the same snapshot is pulled again from the start; anything else drops it and says so;
 *  - r3 `committing && !landed`: the local portable manifest decides. The target's manifest is a landed commit (known durable
 *    first), the pre manifest is a commit that did not happen, any other value is the neutral ask;
 *  - r4 `landed`: the manifest is never read. Each replacing item is judged by its local value now; one that is neither this
 *    PC's old value nor the target's (a side that began excepted) is the mixed ask and nothing is written. Otherwise the items
 *    are written from the stage, made durable and the base advances. An item that failed in two recoveries offers Keep mine.
 */

export interface RecoverInput {
    readonly session: SyncSession
    readonly deps: CommitCapableDeps
    /** The busy entry the caller holds; a resumed pull runs inside it. */
    readonly busy: BusyHandle
    /** Whether the pending pull's target is still an ok root the caller may pull (and a recorded choice still holds). */
    targetValid(snapId: string): boolean
}

export type RecoverResult =
    /** No pull pending (r1). */
    | { readonly kind: 'none' }
    /** This page holds a landed pull: reload first (D:373). */
    | { readonly kind: 'restart' }
    /** The pull was dropped, not resumed: this PC changed since, or the target is gone. */
    | { readonly kind: 'dropped', readonly interrupted: true }
    /** `neutral` names no item; `mixed` names the replacing items that hold neither version. Nothing was written. */
    | { readonly kind: 'ask', readonly ask: 'neutral' | 'mixed', readonly items: readonly PullItem[] }
    | PullResult
    | PullDoneUnlisted

type PullPending = PendingSummary & { readonly target: NonNullable<PendingSummary['target']>, readonly pre: NonNullable<PendingSummary['pre']> }

function stoppedWith(code: 'unconfirmed', message: string): RecoverResult {
    return { kind: 'stopped', stop: { code, message } }
}

/** The pull recovery of one session; every stop is a value, and a crash or a programming error ends as an `internal` stop. */
export async function pullRecover(input: RecoverInput): Promise<RecoverResult> {
    try {
        return await recover(input)
    } catch (error) {
        // A failure that is no stop ends the run with the base unmoved and the record as it stands.
        const stop = stopFromError(error)
        return { kind: 'stopped', stop: stop ?? { code: 'internal', message: 'An unexpected failure ended the recovery.' } }
    }
}

async function recover(input: RecoverInput): Promise<RecoverResult> {
    const { session } = input
    const read = await readBase(session.native, session.token)
    if (read.kind === 'damaged') {
        throw abort('base-damaged', 'The base record cannot be read.')
    }
    const pending = read.kind === 'ok' ? read.record.pending : null
    if (read.kind !== 'ok' || pending === null || pending.kind !== 'pull') {
        return { kind: 'none' }
    }
    if (pending.target === null || pending.pre === null || pending.snapId === null) {
        throw abort('base-damaged', 'The pending pull is incomplete.')
    }
    const named: PullPending = { ...pending, target: pending.target, pre: pending.pre }
    if (pending.landed) {
        return await landed(input, named)
    }
    return pending.committing ? await committing(input, read, named) : await notCommitting(input, read, named)
}

function tableOf(read: Extract<BaseRead, { kind: 'ok' }>): SyncTable | null {
    if (read.record.base === null || read.table !== 'ok') {
        return null
    }
    const decoded = decodeSyncTable(read.tableBytes)
    if (decoded.status === 'newer') {
        throw abort('newer', 'The base table was written by a newer version.')
    }
    return decoded.status === 'ok' ? decoded.table : null
}

const runOf = (session: SyncSession, deps: CommitCapableDeps): LocalRun => ({ deps, native: session.native, token: session.token, kId: session.kId })

// ---------------------------------------------------------------- r2

async function notCommitting(input: RecoverInput, read: Extract<BaseRead, { kind: 'ok' }>, pending: PullPending): Promise<RecoverResult> {
    const { session, deps } = input
    if (pageHoldsLandedPull()) {
        return { kind: 'restart' }
    }
    const snapId = pending.snapId as string
    const build = await buildLocal(runOf(session, deps), tableOf(read), new Set())
    const resume = build.state === pending.pre.state && input.targetValid(snapId)
    // The drop sets `flushOwed`: files an earlier run wrote count as written by this one.
    await session.native.pullDrop(session.token)
    if (!resume) {
        return { kind: 'dropped', interrupted: true }
    }
    const prepared = await pullPrepare(session, deps, snapId)
    if (prepared.kind !== 'prepared') {
        return prepared
    }
    return await pullCommitRun({ session, deps, prepared: prepared.prepared, busy: input.busy })
}

// ---------------------------------------------------------------- r3

async function committing(input: RecoverInput, read: Extract<BaseRead, { kind: 'ok' }>, pending: PullPending): Promise<RecoverResult> {
    const { session, deps } = input
    const portable = await buildPortable({ backend: deps.backend, kId: session.kId, table: tableOf(read) })
    const local = id32ToText(portable.manifestOid)
    if (local === pending.target.manifestOid) {
        let durable = false
        try {
            durable = await deps.commitDurable(undefined)
        } catch {
            durable = false
        }
        if (!durable) {
            return stoppedWith('unconfirmed', 'The commit is not known to be on disk.')
        }
        await session.native.pullLanded(session.token)
        return await recover(input)
    }
    if (local === pending.pre.manifestOid) {
        await session.native.pullUncommit(session.token)
        return await recover(input)
    }
    return { kind: 'ask', ask: 'neutral', items: [] }
}

// ---------------------------------------------------------------- r4

/** What an inlay or asset (by key) or a synced side holds now, as the oid text a pull records; null when it holds none this build can read. */
async function localValueOf(input: RecoverInput, item: PullReplacing, sizes: ReadonlyMap<string, number>, backends: SideBackends): Promise<string | null> {
    const { session, deps } = input
    if (item.kind === 'side') {
        if (!isSyncedSide(item.ref)) {
            return null
        }
        const built = await buildSide(session.kId, item.ref, backends)
        return built.status === 'ok' ? id32ToText(built.oid) : 'unreadable'
    }
    const run = runOf(session, deps)
    if (item.kind === 'asset') {
        const size = sizes.get(item.ref)
        const local = size === undefined ? null : await localOidOf(run, { kind: 'asset', key: item.ref, size })
        return local?.status === 'ok' ? id32ToText(local.oid) : null
    }
    const local = await localOidOf(run, { kind: 'inlay', id: item.ref })
    return local.status === 'ok' ? id32ToText(local.oid) : null
}

/** The plaintext length of each staged object a recovery reads, from its stage file (a stage read needs it): the folder is not asked. An object with no readable stage file has no entry. */
async function lengthsOf(session: SyncSession, snapId: string, oids: readonly string[]): Promise<ReadonlyMap<string, number>> {
    const lens = new Map<string, number>()
    for (const text of new Set(oids)) {
        const oid = id32FromText(text)
        if (oid === null) {
            continue
        }
        try {
            const reply = await session.native.stageLen(session.token, snapId, oid)
            if (reply.status === 'ok') {
                lens.set(text, reply.plainLen)
            }
        } catch (error) {
            // An unreadable stage file is the same failed item as an unreadable chunk; a session code still stops the run.
            if (!(error instanceof SyncNativeError && error.code === 'io')) {
                throw error
            }
        }
    }
    return lens
}

/** The units the target left out, read from the stage by the recorded list oid; null when the list cannot be read (MC-15735). */
async function omittedUnitsOf(session: SyncSession, pending: PullPending, lens: ReadonlyMap<string, number>): Promise<PullDone['omittedUnits'] | null> {
    if (pending.omittedList === null) {
        return []
    }
    const length = lens.get(pending.omittedList)
    const bytes = length === undefined ? null : await readStagedObject(session, pending.snapId as string, pending.omittedList, length)
    const list = bytes === null ? null : parseOmittedList(bytes)
    return list === null ? null : list.filter(item => item.kind === 'unit')
}

async function landed(input: RecoverInput, pending: PullPending): Promise<RecoverResult> {
    const { session, deps } = input
    const backends = deps.sideBackends ?? defaultSideBackends
    const sizes = new Map((await deps.assets.listSized()).map(item => [item.key, item.size]))
    const toWrite: PullReplacing[] = []
    const mixed: PullItem[] = []
    for (const entry of pending.replacing) {
        const item: PullReplacing = { ref: entry.ref, kind: entry.kind, preOid: entry.preOid, targetOid: entry.targetOid }
        // A hash-named asset's oid is its name whatever its bytes are, so it is always rewritten from the stage (a repair).
        if (item.kind === 'asset' && assetOidFromName(session.kId, item.ref) !== null) {
            toWrite.push(item)
            continue
        }
        // The side whose write began may hold half of either version.
        if (item.kind === 'side' && pending.sideStarted === item.ref) {
            toWrite.push(item)
            continue
        }
        const now = await localValueOf(input, item, sizes, backends)
        if (now === item.targetOid) {
            continue
        }
        if (now === item.preOid) {
            toWrite.push(item)
        } else {
            mixed.push({ kind: item.kind, ref: item.ref })
        }
    }
    if (mixed.length > 0) {
        return { kind: 'ask', ask: 'mixed', items: mixed }
    }

    const lens = await lengthsOf(session, pending.snapId as string, [...toWrite.map(item => item.targetOid), ...(pending.omittedList === null ? [] : [pending.omittedList])])
    const units = await omittedUnitsOf(session, pending, lens)
    const finished = await landedPhase<PullDone | PullDoneUnlisted>({
        session, deps, snapId: pending.snapId as string, hold: null, items: toWrite,
        plainLenOf: oid => lens.get(oid) ?? null,
        countFailures: true,
        done: units === null ? { kind: 'pulled', omittedUnits: null, omittedUnreadable: true } : { kind: 'pulled', omittedUnits: units },
    })
    if (finished.kind !== 'stopped' || (finished.stop.code !== 'replace-failed' && finished.stop.code !== 'io')) {
        return finished
    }
    // G-s: an item that failed in two recoveries offers the mixed-state Keep mine.
    const after = await readBase(session.native, session.token)
    const worn = after.kind === 'ok' ? (after.record.pending?.replacing ?? []).some(entry => entry.failed >= 2) : false
    return worn ? { kind: 'stopped', stop: { ...finished.stop, offer: 'keep-mine' } } : finished
}
