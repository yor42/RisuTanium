import type { BusyHandle } from '../../process/memory/busyActions'
import { defaultSideBackends, type SideBackends } from '../rtb/sideStores'
import { readBase, type BaseRead, type BaseSummary, type PendingSummary } from './baseRecord'
import { assetOidFromName } from './buckets'
import { id32FromText, id32ToText } from './objectIds'
import { buildPortable } from './portable'
import { heldAfter, heldInput, sideValueOf } from './heldSides'
import { landedPhase, pageHoldsLandedPull, pullCommitRun, readStagedObject, type CommitCapableDeps } from './pullCommit'
import { parseChoice, type SyncChoice } from './syncAsk'
import { choiceValid } from './syncCases'
import { abort, pullPrepare, stopFromError, type PullDone, type PullDoneUnlisted, type PullResult } from './syncPull'
import { parseOmittedList } from './snapshotRoot'
import { SyncNativeError, type HeldSides, type PullItem, type PullReplacing } from './syncNative'
import { buildLocal, localOidOf, stopOf, storeMarkOf, type LocalRun, type StoreMark } from './syncPush'
import type { SyncSession } from './syncSession'
import { buildSide, isSyncedSide } from './syncSides'
import { decodeSyncTable, type SyncTable } from './syncTable'
import { tipsOf } from './tips'
import { readView, type SyncView } from './syncView'

/**
 * Recovery of an interrupted pull (#410, DESIGN 5.3 step 9), run by markers inside a session with a view. It takes no flush
 * and no hold: a page that holds a landed pull is never asked to take `dbWriteLock` again. The record is classified first and
 * acted on second (`classify`, then `recover`), first matching row wins. A pull that has not landed reads the store's restore
 * stamp against the `seq` the pull was decided on (`baseSeq`); a landed one reads it against the record's mark.
 *
 *  - not committing: certainly not landed. Stamp unreadable or `seq` behind `baseSeq`: the pending pull is dropped. A restore
 *    since: a question. Else this PC and its held stores as decided, the target ok and the recorded choice still valid: the
 *    same pull begins again over itself; anything else drops it.
 *  - committing: no restore since means the commit never ran, so it is undone and the rows above apply. Else the local
 *    manifest decides: the target's (no later restore) is a landed commit, made durable and recorded; a later restore is a
 *    question; the pre manifest under an unreadable stamp is undone; anything else is the neutral question.
 *  - landed: a restore since is a question. Else each replacing item is judged by its local value now; one that is neither
 *    this PC's old value nor the target's (a started side and hash-named assets excepted) is the mixed question and nothing is
 *    written. Otherwise the items are written from the stage, made durable and the base advances.
 */

export interface RecoverInput {
    readonly session: SyncSession
    readonly deps: CommitCapableDeps
    /** The busy entry the caller holds; a resumed pull runs inside it. */
    readonly busy: BusyHandle
    /** The view of this run; read here when the caller gives none. */
    readonly view?: SyncView
    /** A caller's own refusal of the target, asked after the rows' own checks. */
    targetValid?(snapId: string): boolean
    /** Runs after a base advance that this recovery makes and before the finish; see `LandedContext.afterAdvance`. */
    readonly afterAdvance?: (table: Uint8Array) => Promise<void>
}

export type RecoverResult =
    /** No pull pending. */
    | { readonly kind: 'none' }
    /** This page holds a landed pull: reload first (D:373). */
    | { readonly kind: 'restart' }
    /** The pull was dropped, not resumed: this PC changed since, or the target is gone. */
    | { readonly kind: 'dropped', readonly interrupted: true }
    /**
     * A question, and nothing was written for it. `restored-pull` names a restore, `neutral` a pull that may not have finished
     * (with `restored` `possible` when a restore may have happened), and `mixed` names the items that hold neither version.
     */
    | {
        readonly kind: 'ask'
        readonly ask: 'restored-pull' | 'neutral' | 'mixed'
        readonly items: readonly PullItem[]
        readonly restored: 'yes' | 'possible' | null
    }
    | PullResult
    | PullDoneUnlisted

type PullPending = PendingSummary & { readonly target: NonNullable<PendingSummary['target']>, readonly pre: NonNullable<PendingSummary['pre']> }

type OkRead = Extract<BaseRead, { kind: 'ok' }>

/** What one row of the table says to do with a pending pull. */
type Step =
    | { readonly act: 'restart' }
    | { readonly act: 'drop' }
    | { readonly act: 'resume', readonly choice: SyncChoice | null, readonly held: Readonly<Record<string, string>> }
    | { readonly act: 'uncommit' }
    | { readonly act: 'land', readonly mark: string }
    | { readonly act: 'ask', readonly ask: 'restored-pull' | 'neutral', readonly restored: 'yes' | 'possible' | null }
    | { readonly act: 'finish' }

function stoppedWith(code: 'unconfirmed', message: string): RecoverResult {
    return { kind: 'stopped', stop: { code, message } }
}

/** The pull recovery of one session; every stop is a value, and a crash or a programming error ends as an `internal` stop. */
export async function pullRecover(input: RecoverInput): Promise<RecoverResult> {
    return await asValue(() => recover(input))
}

/**
 * The answer "use" to the mixed question: the named items are overwritten from the stage with the recorded pull's versions,
 * together with those not yet written, each inlay expected at the value it holds now. The folder is not read, so it works
 * whether or not the pulled sync is still there.
 */
export async function pullUseNamed(input: RecoverInput): Promise<RecoverResult> {
    return await asValue(async () => {
        const read = await readBase(input.session.native, input.session.token)
        const pending = read.kind === 'ok' ? read.record.pending : null
        if (pending === null || pending.kind !== 'pull' || !pending.landed) {
            throw abort('order', 'No landed pull is pending.')
        }
        return await finishFromStage(input, named(pending), true)
    })
}

/**
 * The held stores as they stand: the record's own entries, and over a landed pull those its side writes leave, judged by each
 * store's value now and by whether a restore happened since the landing.
 */
export async function heldEntriesOf(input: Pick<RecoverInput, 'session' | 'deps'>, record: BaseSummary): Promise<HeldSides> {
    const pending = record.pending
    if (pending === null || pending.kind !== 'pull' || !pending.landed || pending.pre === null) {
        return record.heldSides
    }
    const at = await storeMarkOf(input.deps.backend)
    const backends = input.deps.sideBackends ?? defaultSideBackends
    const values = new Map<string, string>()
    for (const item of pending.replacing) {
        if (item.kind === 'side') {
            values.set(item.ref, await sideValueOf(input.session.kId, item.ref, backends))
        }
    }
    return heldAfter(record.heldSides, pending, values, restoredAfterLanding(record, at, pending.pre.baseSeq))
}

async function asValue(work: () => Promise<RecoverResult>): Promise<RecoverResult> {
    try {
        return await work()
    } catch (error) {
        // A failure that is no stop ends the run with the base unmoved and the record as it stands.
        const stop = stopFromError(error) ?? stopOfPush(error)
        return { kind: 'stopped', stop: stop ?? { code: 'internal', message: 'An unexpected failure ended the recovery.' } }
    }
}

/** The commit key read throws as a push does; its codes are pull codes too. */
function stopOfPush(error: unknown): { code: 'newer' | 'store-damaged', message: string } | null {
    const stop = stopOf(error)
    return stop !== null && (stop.code === 'newer' || stop.code === 'store-damaged') ? { code: stop.code, message: stop.message ?? stop.code } : null
}

function named(pending: PendingSummary): PullPending {
    if (pending.target === null || pending.pre === null || pending.snapId === null) {
        throw abort('base-damaged', 'The pending pull is incomplete.')
    }
    return { ...pending, target: pending.target, pre: pending.pre }
}

async function recover(input: RecoverInput): Promise<RecoverResult> {
    const { session, deps } = input
    // Undoing a commit or recording a landing changes the phase, so the record is read and classified again after either.
    for (;;) {
        const read = await readBase(session.native, session.token)
        if (read.kind === 'damaged') {
            throw abort('base-damaged', 'The base record cannot be read.')
        }
        const held = read.kind === 'ok' ? read.record.pending : null
        if (read.kind !== 'ok' || held === null || held.kind !== 'pull') {
            return { kind: 'none' }
        }
        const pending = named(held)
        const step = await classify(input, read, pending)
        switch (step.act) {
            case 'restart':
                return { kind: 'restart' }
            case 'drop':
                // The drop sets `flushOwed`: files an earlier run wrote count as written by the next one.
                await session.native.pullDrop(session.token)
                return { kind: 'dropped', interrupted: true }
            case 'uncommit':
                await session.native.pullUncommit(session.token)
                break
            case 'land': {
                let durable = false
                try {
                    durable = await deps.commitDurable(undefined)
                } catch {
                    durable = false
                }
                if (!durable) {
                    return stoppedWith('unconfirmed', 'The commit is not known to be on disk.')
                }
                await session.native.pullLanded(session.token, step.mark)
                break
            }
            case 'ask':
                return { kind: 'ask', ask: step.ask, items: [], restored: step.restored }
            case 'resume':
                return await resume(input, read.record, pending, step)
            case 'finish':
                return await finishFromStage(input, pending, false)
        }
    }
}

// ---------------------------------------------------------------- classification

function tableOf(read: OkRead): SyncTable | null {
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

/** Whether a landed pull was replaced by a restore: the record's mark, or without one the pull's own commit, at `baseSeq` plus 1 or 2. */
function restoredAfterLanding(record: BaseSummary, at: StoreMark, baseSeq: number): boolean {
    return record.mark !== null ? at.mark !== record.mark : at.stampSeq !== baseSeq + 1 && at.stampSeq !== baseSeq + 2
}

async function classify(input: RecoverInput, read: OkRead, pending: PullPending): Promise<Step> {
    const { session, deps } = input
    const baseSeq = pending.pre.baseSeq
    const at = await storeMarkOf(deps.backend)
    if (pending.landed) {
        return restoredAfterLanding(read.record, at, baseSeq)
            ? { act: 'ask', ask: 'restored-pull', restored: 'yes' }
            : { act: 'finish' }
    }
    // A stamp with no number cannot be placed, and neither can a store whose `seq` went back.
    const unsure = at.seq < baseSeq || (at.mark !== 'none' && at.stampSeq === null)
    const replaced = !unsure && at.stampSeq !== null && at.stampSeq > baseSeq
    if (!pending.committing) {
        if (pageHoldsLandedPull()) {
            return { act: 'restart' }
        }
        if (unsure) {
            return { act: 'drop' }
        }
        return replaced ? { act: 'ask', ask: 'restored-pull', restored: 'yes' } : await resumeStep(input, read, pending)
    }
    if (!unsure && !replaced) {
        return { act: 'uncommit' }
    }
    const portable = await buildPortable({ backend: deps.backend, kId: session.kId, table: tableOf(read), keys: deps.phone?.keys })
    const local = id32ToText(portable.manifestOid)
    // The pull's own commit takes `baseSeq` plus 1, or plus 2 after a bulk marker.
    if (local === pending.target.manifestOid && (at.stampSeq === null || at.stampSeq <= baseSeq + 2)) {
        return { act: 'land', mark: at.mark }
    }
    if (replaced && at.stampSeq !== null && at.stampSeq > baseSeq + 2) {
        return { act: 'ask', ask: 'restored-pull', restored: 'yes' }
    }
    return unsure && local === pending.pre.manifestOid
        ? { act: 'uncommit' }
        : { act: 'ask', ask: 'neutral', restored: replaced ? 'possible' : null }
}

/**
 * The row of a pull that nothing has replaced: the same pull begins again only while what it was decided on still holds, this
 * PC's state and every held store, and what it was decided for still settles the folder.
 */
async function resumeStep(input: RecoverInput, read: OkRead, pending: PullPending): Promise<Step> {
    const { session, deps } = input
    const snapId = pending.snapId as string
    const drop: Step = { act: 'drop' }
    const view = input.view ?? await readView({
        native: session.native, token: session.token, folderId: session.folderId, verifyFailed: read.record.verifyFailed,
    })
    const build = await buildLocal(runOf(session, deps), tableOf(read), new Set(), heldInput(read.record, view))
    if (build.state !== pending.pre.state) {
        return drop
    }
    // The state takes a held store at its whole copy, so a write to that store alone does not move it: each is compared too.
    const held: Record<string, string> = {}
    for (const id of Object.keys(read.record.heldSides)) {
        const now = build.sides.find(side => side.id === id)?.real
        if (now === undefined || now !== pending.pre.sides[id]) {
            return drop
        }
        held[id] = now
    }
    const root = view.kept.find(found => found.snapId === snapId && found.status === 'ok')?.body ?? null
    if (root === null) {
        return drop
    }
    const choice = pending.choice === null ? null : parseChoice(pending.choice)
    const valid = pending.choice === null
        ? tipsOf(view.kept).every(tip => tip.snapId === snapId)
        : choice !== null && choiceValid(choice, view.kept, [snapId, ...root.lineage])
    return valid && input.targetValid?.(snapId) !== false ? { act: 'resume', choice, held } : drop
}

/** The same pull, begun again over its own pending in one write, so that a crash cannot lose it or its choice. */
async function resume(input: RecoverInput, record: BaseSummary, pending: PullPending, step: Extract<Step, { act: 'resume' }>): Promise<RecoverResult> {
    const { session, deps } = input
    const snapId = pending.snapId as string
    const prepared = await pullPrepare(session, deps, snapId, {
        over: { kind: 'pull', snapId, phase: 'pending' },
        ...(step.choice === null ? {} : { choice: step.choice }),
        // The begin writes the record's held stores back unchanged.
        ...(Object.keys(record.heldSides).length === 0 ? {} : { held: record.heldSides }),
        expect: { state: pending.pre.state, held: step.held },
    })
    if (prepared.kind !== 'prepared') {
        return prepared
    }
    return await pullCommitRun({ session, deps, prepared: prepared.prepared, busy: input.busy, afterAdvance: input.afterAdvance })
}

// ---------------------------------------------------------------- the landed pull

/** What an inlay or asset (by key) or a synced side holds now, as the oid text a pull records; null when it holds none this build can read. */
async function localValueOf(input: Pick<RecoverInput, 'session' | 'deps'>, item: PullReplacing, sizes: ReadonlyMap<string, number>, backends: SideBackends): Promise<string | null> {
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

const itemKey = (item: PullItem): string => `${item.kind}:${item.ref}`

interface Judged {
    /** At the old value, or always rewritten. */
    readonly toWrite: readonly PullReplacing[]
    /** At neither version. */
    readonly mixed: readonly PullReplacing[]
    /** The value now of every item that was read. */
    readonly now: ReadonlyMap<string, string | null>
}

async function judgeItems(input: RecoverInput, pending: PendingSummary): Promise<Judged> {
    const { session, deps } = input
    const backends = deps.sideBackends ?? defaultSideBackends
    const sizes = new Map((await deps.assets.listSized()).map(item => [item.key, item.size]))
    const toWrite: PullReplacing[] = []
    const mixed: PullReplacing[] = []
    const values = new Map<string, string | null>()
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
        values.set(itemKey(item), now)
        if (now === item.targetOid) {
            continue
        }
        if (now === item.preOid) {
            toWrite.push(item)
        } else {
            mixed.push(item)
        }
    }
    return { toWrite, mixed, now: values }
}

const itemsOf = (items: readonly PullReplacing[]): PullItem[] => items.map(({ kind, ref }) => ({ kind, ref }))

async function finishFromStage(input: RecoverInput, pending: PullPending, useNamed: boolean): Promise<RecoverResult> {
    const { session, deps } = input
    const judged = await judgeItems(input, pending)
    if (judged.mixed.length > 0 && !useNamed) {
        return { kind: 'ask', ask: 'mixed', items: itemsOf(judged.mixed), restored: null }
    }
    const toWrite = useNamed ? [...judged.toWrite, ...judged.mixed] : judged.toWrite

    const lens = await lengthsOf(session, pending.snapId as string, [...toWrite.map(item => item.targetOid), ...(pending.omittedList === null ? [] : [pending.omittedList])])
    const units = await omittedUnitsOf(session, pending, lens)
    // Sent before the first write, so it can also come when that write then fails.
    if (toWrite.length > 0) {
        await deps.watch?.phase('replace')
    }
    const finished = await landedPhase<PullDone | PullDoneUnlisted>({
        session, deps, snapId: pending.snapId as string, hold: null, items: toWrite,
        plainLenOf: oid => lens.get(oid) ?? null,
        ...(useNamed
            ? { expectOf: (item: PullReplacing) => judged.now.has(itemKey(item)) ? judged.now.get(itemKey(item)) ?? null : item.preOid }
            : {}),
        countFailures: true,
        afterAdvance: input.afterAdvance,
        done: units === null ? { kind: 'pulled', omittedUnits: null, omittedUnreadable: true } : { kind: 'pulled', omittedUnits: units },
    })
    if (finished.kind !== 'stopped' || (finished.stop.code !== 'replace-failed' && finished.stop.code !== 'io')) {
        return finished
    }
    // A failed write can leave an item at neither version, which is the mixed question.
    const after = await readBase(session.native, session.token)
    const left = after.kind === 'ok' ? after.record.pending : null
    if (left === null || left.kind !== 'pull') {
        return finished
    }
    const again = await judgeItems(input, left)
    if (again.mixed.length > 0) {
        return { kind: 'ask', ask: 'mixed', items: itemsOf(again.mixed), restored: null }
    }
    // G-s: an item that failed in two recoveries offers the mixed-state Keep mine.
    return left.replacing.some(entry => entry.failed >= 2) ? { kind: 'stopped', stop: { ...finished.stop, offer: 'keep-mine' } } : finished
}
