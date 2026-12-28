import { withBusy, type BusyHandle } from '../../process/memory/busyActions'
import { decidedEntries, heldInput, heldReport, writeBackHeld, type HeldResult } from './heldSides'
import { readBase, type BaseInfoSummary, type BaseRead, type BaseSummary, type PendingSummary } from './baseRecord'
import { pageHoldsLandedPull, pullCommitRun } from './pullCommit'
import { onlyOpened } from './openedOnly'
import { heldEntriesOf, pullRecover, pullUseNamed, type RecoverInput, type RecoverResult } from './pullRecovery'
import type { OmittedItem, RootBody } from './snapshotRoot'
import {
    parseChoice, type BrokenSync, type KeyedCase, type StoreAnswer, type StoreChoice, type SyncAnswer, type SyncAsk, type SyncChoice,
    type SyncWarnings,
} from './syncAsk'
import {
    answerStands, askOf, choiceFor, choiceValid, emptyPublishAsk, judgeChoice, overOf, phaseOf, restoredSince, tableT, unreadableOf,
    warningsOf, type AskFacts, type ChoiceFacts, type PullFacts,
} from './syncCases'
import { defaultSideBackends } from '../rtb/sideStores'
import { countsOf, diffsOf, holdsNothing } from './syncDiff'
import type { NotOpened, SlotOptions } from './syncKeys'
import { SyncNativeError, type HeldSides, type PullItem, type SweepReply, type SyncNative, type SyncSessionNative } from './syncNative'
import { pullPrepare, PullAbort, stopFromError, type PullDeps, type PullPrepareOptions, type PullStop, type PullStopCode } from './syncPull'
import {
    buildLocal, finishPush, publishAs, PushError, recoverPending, repairOwnTip, runOf, stopOf, storeMarkOf, type PublishPlan,
    type PushBuild, type PushCommon, type PushResult, type PushStopCode, type RepairReport,
} from './syncPush'
import { withSyncSession, type SyncSession } from './syncSession'
import { pullWriteSet } from './pullWriteSet'
import { browserSidesOf, findReverted, settleBrowserSide } from './sideDurable'
import { publishSuperseding, supersedeLanded, supersedingChoiceOf, type Superseding } from './syncSupersede'
import { decodeSyncTable, encodeSyncTable, restoreSignal, type SyncTable } from './syncTable'
import { readView, type SyncView } from './syncView'

/**
 * One Sync of the sync folder (#410): the busy entry and the flush, the key session, then the rows of the run, first match
 * wins. A run ends in exactly one of a stop, a question or a completed effect, and a question writes nothing to the record or
 * the folder, except that a lost restore of the localStorage store is recorded as a held entry before the question about it
 * (`findReverted`).
 *
 *  - the page holds a landed pull: reload first;
 *  - the record cannot be read at all, the view is newer or the folder was set up twice: stop;
 *  - the record is damaged: ask how to join;
 *  - a push left pending whose root arrived is verified and adopted; a pull left pending is `pullRecover`'s, whose
 *    questions are answered here;
 *  - the superseding root a landed pull still owes is published, or its choice dropped when it no longer settles the folder;
 *  - a push that was answered is finished, kept for its warning or dropped (the choice is judged by `judgeChoice`);
 *  - anything else: this PC's state against the roots (`tableT`), ending in a push, a pull or a question.
 *
 * A PC whose data differs from its base only in what opening does (`onlyOpened`) counts as unchanged: it asks nothing and
 * pushes nothing for that, and a sync above its base is pulled over it.
 *
 * A side store that a landed pull left half written, or whose restore was lost, is held: it is published as the whole copy
 * it stands for, a change to it since is asked about, and a run that ends without a pull writes it back (`heldSides`).
 *
 * A run that completes without a pull then cleans the folder, once; the cleaning never changes what the Sync ended in.
 *
 * A Publish from a PC that has no base and holds no character is asked a second time, with the characters and chats of each
 * sync it would replace; that ask carries the fingerprint of the ask it follows.
 *
 * An answer is matched against the ask the run itself arrives at, is acted on once, and is void when the run finds something
 * else to do. A pull that broke (`missing`, `damaged`, `record-full`) drops what it began and the tables run again with that
 * sync noted, so the next question is formed from facts read after the last write. A pull the person declined, at the question
 * about unsaved edits or about low space, is dropped too, with its recorded choice, so the next Sync starts over instead of
 * resuming it. A canceled upload, at its low-space question or at a phone's question too, loses its recorded choice the same
 * way and keeps its packs.
 */

export type SyncDeps = PullDeps

export interface SyncRunInput {
    readonly slots: SyncNative
    readonly session: SyncSessionNative
    readonly password: Uint8Array
    readonly slotOptions?: SlotOptions
    readonly deps: SyncDeps
    readonly answer?: SyncAnswer
}

export type SyncStopCode = PushStopCode | PullStopCode | 'set-up-twice'

/** Why a run stopped: a code, and what the pull or push that stopped said about it. */
export interface SyncStop extends Omit<PullStop, 'code'> {
    readonly code: SyncStopCode
}

export interface SyncNotice {
    readonly kind: 'superseded' | 'unlinked' | 'interrupted'
    readonly device: string | null
}

/** A sweep that failed as a command: nothing is known about what it did. A full reply has `retention`. */
export interface SweepFailed {
    readonly stop: 'io'
    readonly retention?: never
}

export interface PulledSync {
    readonly device: string
    readonly createdAt: number
}

export interface SyncDid {
    /** `resolved`: a recorded choice was finished. */
    readonly action: 'unchanged' | 'pushed' | 'pulled' | 'resolved'
    /** The sync whose data a pull brought in; null without a pull, or when its root is no longer in the folder. */
    readonly pulled: PulledSync | null
    /** An interrupted sync was finished. */
    readonly resumed: boolean
    readonly notice: null | SyncNotice
    /** Of the root the run ended on. */
    readonly omitted: RootBody['omitted']['counts']
    /** A pull's left-out units; null when they cannot be listed. */
    readonly omittedUnits: readonly OmittedItem[] | null
    readonly superseding: Superseding
    readonly held: readonly HeldResult[]
    readonly repair: RepairReport | null
    /** What the cleaning of the folder did; null when the run pulled, which cleans nothing. */
    readonly sweep: SweepReply | SweepFailed | null
    /**
     * The cleaning kept old files because the sync this PC is based on names something that is not in the folder, while this
     * run found nothing of it gone: the sync is complete, and only the reference is wrong.
     */
    readonly ownGap: boolean
}

export type SyncResult =
    | { readonly kind: 'unlock', readonly result: NotOpened }
    | { readonly kind: 'stopped', readonly stop: SyncStop }
    /** The person declined at the low-space question, or at a phone's question about lost keys. */
    | { readonly kind: 'declined' }
    | { readonly kind: 'ask', readonly ask: SyncAsk }
    | { readonly kind: 'done', readonly did: SyncDid }

// ---------------------------------------------------------------- what each status means

type PullStopArm = 'broken' | 'newer' | 'internal' | 'unchanged'

/** What a pull's stop means to a run; every code has its own arm, so a new one cannot fall into "ok". */
const PULL_STOPS: Readonly<Record<PullStopCode, PullStopArm>> = {
    missing: 'broken', damaged: 'broken', 'record-full': 'broken',
    newer: 'newer',
    'needs-choice': 'internal', 'pull-pending': 'internal',
    saved: 'unchanged', changed: 'unchanged', busy: 'unchanged', moved: 'unchanged', unstable: 'unchanged',
    'guard-declined': 'unchanged', refused: 'unchanged', io: 'unchanged', 'store-damaged': 'unchanged',
    unconfirmed: 'unchanged', 'flush-failed': 'unchanged', 'replace-failed': 'unchanged', internal: 'unchanged',
    'session-gone': 'unchanged', order: 'unchanged', restart: 'unchanged', 'base-damaged': 'unchanged',
    'not-bound': 'unchanged', 'marker-not-ok': 'unchanged', 'keys-locked': 'unchanged', 'access-lost': 'unchanged',
}

/**
 * What a push's stop means to a run. `not-fast-forward`, `needs-choice` and `pull-pending` are decided by the tables, the
 * warnings and `overOf` before any begin, so meeting one is a fault of this page. `folder-changed` comes from opening the
 * session, before any table: another sync folder is at this path, which the person can act on.
 */
const PUSH_STOPS: Readonly<Record<PushStopCode, 'newer' | 'internal' | 'unchanged'>> = {
    newer: 'newer',
    'folder-changed': 'unchanged', 'not-fast-forward': 'internal', 'needs-choice': 'internal', 'pull-pending': 'internal',
    'not-bound': 'unchanged', 'marker-not-ok': 'unchanged',
    busy: 'unchanged', 'session-gone': 'unchanged', order: 'unchanged', 'store-damaged': 'unchanged', unstable: 'unchanged',
    moved: 'unchanged', 'base-damaged': 'unchanged', 'verify-failed': 'unchanged', io: 'unchanged', internal: 'unchanged',
    restart: 'unchanged', canceled: 'unchanged', 'keys-locked': 'unchanged', 'access-lost': 'unchanged',
}

function stopped(code: SyncStopCode, extra: Partial<SyncStop> = {}): SyncResult {
    return { kind: 'stopped', stop: { ...extra, code } }
}

/** The stop of a push, by its arm. */
function pushStopped(code: PushStopCode, message?: string): SyncResult {
    return stopped(PUSH_STOPS[code] === 'internal' ? 'internal' : code, message === undefined ? {} : { message })
}

/** The stop a thrown value is; null for a value that is no stop (a crash or a programming error propagates). */
function syncStopOf(error: unknown): SyncResult | null {
    if (error instanceof PullAbort) {
        return stopped(error.stop.code, error.stop)
    }
    const push = stopOf(error)
    if (push !== null) {
        return pushStopped(push.code, push.message)
    }
    const pull = stopFromError(error)
    return pull === null ? null : stopped(pull.code, pull)
}

// ---------------------------------------------------------------- entry

export async function syncRun(input: SyncRunInput): Promise<SyncResult> {
    // A page that holds a landed pull stops before it waits for the busy entry or flushes anything, whatever it was answered.
    if (pageHoldsLandedPull()) {
        return stopped('restart')
    }
    return await withBusy('sync', async busy => {
        await input.deps.flush()
        try {
            const outcome = await withSyncSession(input.slots, input.session, input.password, async (session): Promise<SyncResult> => {
                await input.deps.watch?.phase('check')
                let result: SyncResult
                try {
                    result = await new Run(session, input, busy).rows()
                    result = await withSweep(session, result)
                    result = await withWriteBack(session, input.deps, result)
                } catch (error) {
                    const stop = syncStopOf(error)
                    if (stop === null) {
                        throw error
                    }
                    result = stop
                }
                // No later write follows either stop, the close included.
                if (result.kind === 'stopped' && (result.stop.code === 'newer' || result.stop.code === 'set-up-twice')) {
                    session.discardOnClose()
                }
                return result
            }, input.slotOptions)
            return outcome.kind === 'ok' ? outcome.value : { kind: 'unlock', result: outcome.result }
        } catch (error) {
            const stop = syncStopOf(error)
            if (stop === null) {
                throw error
            }
            return stop
        }
    })
}

/**
 * A run that completed without a pull cleans the folder, whatever it did (Rust refuses a sweep that follows no verified
 * publish of its session). What the Sync did stands by now, so a failed command is reported in the result and never ends the
 * run. A command rejection that is no bare code passes the wrapper as a string and is reported the same way; an `Error` of
 * another class is a fault of this code and propagates.
 */
async function withSweep(session: SyncSession, result: SyncResult): Promise<SyncResult> {
    if (result.kind !== 'done' || result.did.action === 'pulled') {
        return result
    }
    let sweep: SweepReply | SweepFailed
    try {
        sweep = await session.native.sweep(session.token)
    } catch (error) {
        if (error instanceof Error && !(error instanceof SyncNativeError)) {
            throw error
        }
        sweep = { stop: 'io' }
    }
    return { kind: 'done', did: { ...result.did, sweep, ownGap: await ownGapOf(session, sweep, result.did.repair) } }
}

/** A read that fails answers false: the sweep never changes what the Sync ended in. */
async function ownGapOf(session: SyncSession, sweep: SweepReply | SweepFailed, repair: RepairReport | null): Promise<boolean> {
    if (!('gaps' in sweep) || sweep.gaps.length === 0 || (repair?.gone ?? 0) > 0) {
        return false
    }
    try {
        const read = await readBase(session.native, session.token)
        const base = read.kind === 'ok' ? read.record.base : null
        return base !== null && sweep.gaps.some(gap => gap.snapId === base.snapId)
    } catch (error) {
        if (error instanceof Error && !(error instanceof SyncNativeError)) {
            throw error
        }
        return false
    }
}

/**
 * A run that ended without a pull, a question or a stop writes the half-written stores back last. A page whose store was
 * written reloads.
 */
async function withWriteBack(session: SyncSession, deps: SyncDeps, result: SyncResult): Promise<SyncResult> {
    if (result.kind !== 'done' || result.did.action === 'pulled') {
        return result
    }
    const held = await writeBackHeld(session, deps)
    if (held.some(store => store.state === 'restored' || store.reload === true)) {
        await deps.finishLanded(null)
    }
    return { kind: 'done', did: { ...result.did, held } }
}

const hasEntries = (entries: HeldSides): boolean => Object.keys(entries).length > 0

// ---------------------------------------------------------------- the run

interface Seen {
    readonly read: BaseRead
    readonly view: SyncView
}

/** This PC as the run judges it: the record and view it read, the store mark, and the build that was made over them. */
interface Standing extends Seen {
    readonly record: BaseSummary | null
    readonly base: BaseInfoSummary | null
    readonly table: SyncTable | null
    readonly build: PushBuild
    /** This PC's data differs from its base in more than what opening does; true without a base. */
    readonly changed: boolean
    readonly mark: string
    /** The held stores' entries the build was made with, each one's value now, and those that changed since. */
    readonly held: HeldSides
    readonly values: Readonly<Record<string, string>>
    readonly stores: readonly StoreChoice[]
}

/** What a question is about, apart from the standing it is asked in. */
interface Question {
    readonly standing: Standing
    readonly case: KeyedCase
    readonly recorded: SyncChoice | null
    readonly warnings: Omit<SyncWarnings, 'ownUnreadable'>
    readonly broken: BrokenSync | null
}

/** A question about a pull that did not finish. */
type PullQuestion = 'restored-pull' | 'neutral' | 'mixed' | 'worn'

/** A pull that answers a question about an unfinished one. */
interface Recovering {
    /** It completes the interrupted pull itself. */
    readonly resumed: boolean
    /** The pull broke before its begin, so the old pending still stands: the same question, with that sync noted. */
    unbegun(broken: BrokenSync): Promise<SyncResult>
}

const linksOfRoot = (view: SyncView, snapId: string): RootBody | null =>
    view.kept.find(root => root.snapId === snapId && root.status === 'ok')?.body ?? null

const pulledOf = (root: RootBody): PulledSync => ({ device: root.device.label, createdAt: root.createdAt })

const brokenOf = (snapId: string, stop: PullStop): BrokenSync => ({
    snapId, code: stop.code, detail: stop.detail, device: stop.device ?? null, createdAt: stop.createdAt ?? null,
    count: stop.count ?? 0,
})

const verifyFailedOf = (read: BaseRead): readonly string[] => (read.kind === 'ok' ? read.record.verifyFailed : [])

class Run {
    /** The answer not yet acted on; it is acted on once. */
    private answer: SyncAnswer | null
    /** This run dropped a pull that had not landed, or a choice to publish this PC's data. */
    private interrupted = false
    /** Whether this run published the superseding root a landed pull owed, or left it pending. */
    private superseding: Superseding = null
    /** A lost restore is looked for once per run, so that an answered store cannot be asked about again within it. */
    private checkedReverted = false

    constructor(private readonly session: SyncSession, private readonly input: SyncRunInput, private readonly busy: BusyHandle) {
        this.answer = input.answer ?? null
    }

    private get deps(): SyncDeps {
        return this.input.deps
    }

    private readRecord(): Promise<BaseRead> {
        return readBase(this.session.native, this.session.token)
    }

    /** The record and the view; a stop when this PC may not write anything about them. */
    private async look(): Promise<Seen | SyncResult> {
        const read = await this.readRecord()
        const view = await readView({
            native: this.session.native, token: this.session.token, folderId: this.session.folderId, verifyFailed: verifyFailedOf(read),
        })
        if (view.newer) {
            return stopped('newer')
        }
        if (view.reply.markerCopies > 0) {
            return stopped('set-up-twice', { count: view.reply.markerCopies })
        }
        return { read, view }
    }

    async rows(): Promise<SyncResult> {
        let seen = await this.look()
        if ('kind' in seen) {
            return seen
        }
        if (seen.read.kind === 'damaged') {
            return await this.damagedRecord(seen, null)
        }
        const record = seen.read.kind === 'ok' ? seen.read.record : null
        const recovered = await recoverPending({ session: this.session, deps: this.deps, record, view: seen.view })
        if (recovered.stop !== null) {
            return pushStopped(recovered.stop.code, recovered.stop.message)
        }
        if (recovered.reread) {
            seen = await this.look()
            if ('kind' in seen) {
                return seen
            }
        }
        const pending = seen.read.kind === 'ok' ? seen.read.record.pending : null
        return pending !== null && pending.kind === 'pull' ? await this.unfinishedPull(seen, pending) : await this.tables(null)
    }

    // ---- this PC

    /** The build over the record and view of `seen`; a stop for a store or a table this version cannot judge. */
    private async standing(seen: Seen): Promise<Standing | SyncResult> {
        const record = seen.read.kind === 'ok' ? seen.read.record : null
        const base = record?.base ?? null
        const mark = (await storeMarkOf(this.deps.backend)).mark
        let table: SyncTable | null = null
        if (seen.read.kind === 'ok' && base !== null) {
            switch (seen.read.table) {
                case 'ok': {
                    const decoded = decodeSyncTable(seen.read.tableBytes)
                    if (decoded.status === 'newer') {
                        return stopped('newer')
                    }
                    table = decoded.status === 'ok' ? decoded.table : null
                    break
                }
                case 'missing':
                case 'damaged':
                case 'none':
                    break
            }
        }
        const held = record === null ? {} : await heldEntriesOf({ session: this.session, deps: this.deps }, record)
        const build = await buildLocal(runOf(this.session, this.deps), table, new Set(), heldInput(record, seen.view, held))
        const changed = base === null || (build.state !== base.state && !await onlyOpened(runOf(this.session, this.deps), build, base))
        return { ...seen, record, base, table, build, changed, mark, held, ...heldReport(build.sides, held) }
    }

    /** The standing built again with other held entries, as a decision about a store leaves them. */
    private async rebuilt(standing: Standing, held: HeldSides): Promise<Standing> {
        const input = { ...heldInput(standing.record, standing.view, held), bytes: standing.build.heldBytes }
        const build = await buildLocal(runOf(this.session, this.deps), standing.table, new Set(), input)
        // A rebuilt standing only publishes what the person chose, so it is not judged again and counts as changed.
        return { ...standing, build, held, changed: true }
    }

    // ---- the record is damaged

    private async damagedRecord(seen: Seen, broken: BrokenSync | null): Promise<SyncResult> {
        const standing = await this.standing(seen)
        if ('kind' in standing) {
            return standing
        }
        const warnings = warningsOf({ publishable: true, restored: null, tableBad: false, recordDamaged: true })
        return await this.question({ standing, case: 'join', recorded: null, warnings, broken })
    }

    // ---- a pull left pending

    /** The base advance of a pull that owes a superseding root: it is published before the finish. */
    private readonly afterAdvance = async (table: Uint8Array): Promise<void> => {
        this.superseding = await supersedeLanded(this.session, this.deps, table) ?? this.superseding
    }

    private recoverInput(view: SyncView): RecoverInput {
        return { session: this.session, deps: this.deps, busy: this.busy, view, afterAdvance: this.afterAdvance }
    }

    private async unfinishedPull(seen: Seen, pending: PendingSummary): Promise<SyncResult> {
        const snapId = pending.snapId
        if (snapId === null) {
            return stopped('base-damaged')
        }
        await this.deps.watch?.phase('pull')
        return await this.recovered(seen, snapId, await pullRecover(this.recoverInput(seen.view)))
    }

    private async recovered(seen: Seen, snapId: string, outcome: RecoverResult): Promise<SyncResult> {
        switch (outcome.kind) {
            case 'none':
                return await this.tables(null)
            case 'restart':
                return stopped('restart')
            case 'dropped':
                this.interrupted = true
                // The page is told that the pull is over, so a question asked from here on is not taken for the pull's.
                await this.deps.watch?.phase('check')
                return await this.tables(null)
            case 'ask':
                return await this.recoveryQuestion(outcome.ask, outcome.items, outcome.restored, null)
            case 'declined':
                return await this.declinedPull()
            case 'pulled': {
                const landed = linksOfRoot(seen.view, snapId)
                return this.done({
                    action: 'pulled', resumed: true, omitted: landed?.omitted.counts ?? [], omittedUnits: outcome.omittedUnits,
                    pulled: landed === null ? null : pulledOf(landed),
                })
            }
            case 'stopped': {
                // A write that failed in two recoveries is asked about: only this PC's data can get past it.
                if (outcome.stop.offer === 'keep-mine') {
                    const items = (outcome.stop.items ?? []).map(({ kind, ref }) => ({ kind, ref }))
                    return await this.recoveryQuestion('worn', items, null, null)
                }
                // The pull was resumed, so it is dropped however far this run got with it.
                return PULL_STOPS[outcome.stop.code] === 'broken'
                    ? await this.afterBroken(snapId, outcome.stop, true)
                    : await this.pullStopped(outcome.stop)
            }
            case 'prepared':
            case 'unlock':
                return stopped('internal', { message: 'The recovery answered what it never does.' })
        }
    }

    /** A question of the recovery, formed from the record, the view and the store as they stand, and the answer to it. */
    private async recoveryQuestion(
        kind: PullQuestion, items: readonly PullItem[], restored: 'yes' | 'possible' | null, broken: BrokenSync | null,
    ): Promise<SyncResult> {
        const seen = await this.look()
        if ('kind' in seen) {
            return seen
        }
        const standing = await this.standing(seen)
        if ('kind' in standing) {
            return standing
        }
        const { record, base, build, view, table } = standing
        const pending = record?.pending ?? null
        if (record === null || pending === null || pending.kind !== 'pull' || pending.snapId === null) {
            return stopped('internal', { message: 'No pull is pending to ask about.' })
        }
        const snapId = pending.snapId
        const pull: PullFacts = { snapId, phase: phaseOf(pending), lineage: pending.lineage ?? [], supersedes: pending.supersedes }
        const recorded = pending.choice === null ? null : parseChoice(pending.choice)
        const dirty = standing.changed || standing.stores.length > 0
        const warnings = warningsOf({
            publishable: restored !== null || dirty, restored, tableBad: base !== null && table === null, recordDamaged: false,
        })
        const asked = askOf({
            case: kind, base, kept: view.kept, pull, recorded, broken, mark: standing.mark, warnings,
            stores: standing.stores, interrupted: this.interrupted, dirty, items, unreadable: this.unreadable(view), state: build.state,
            held: standing.values,
        })
        const answer = this.answer
        if (answer === null || !answerStands(answer, asked)) {
            return await this.listed(standing, asked)
        }
        this.answer = null
        if (answer.act === 'stores') {
            return stopped('internal', { message: 'This answer cannot be acted on yet.' })
        }
        const again = await this.secondConfirm(standing, asked, answer)
        if (again !== null) {
            return again
        }
        const facts: ChoiceFacts = {
            case: kind, base, kept: view.kept, pull, recorded, warnings, newSnapId: () => this.deps.newSnapId(),
        }
        // Keep mine replaces the only record of this pull, so what a commit of it wrote must be on disk first.
        if (answer.act === 'mine' && pull.phase !== 'pending' && !await this.commitIsDurable()) {
            return stopped('unconfirmed', { message: 'The commit is not known to be on disk.' })
        }
        if (answer.act === 'use' && kind === 'mixed') {
            await this.deps.watch?.phase('pull')
            return await this.recovered(seen, snapId, await pullUseNamed(this.recoverInput(view)))
        }
        const decided = choiceFor(facts, answer)
        if (decided === null) {
            return stopped('internal', { message: 'The answer records no choice.' })
        }
        if (answer.act === 'mine') {
            // An upload follows, over a pull that is not resumed: the page is told that no pull is under way.
            await this.deps.watch?.phase('check')
            return await this.keepMineOverPull(standing, pending, pull.phase, decided.choice, answer.stores ?? {})
        }
        // The begin records the entries as they stand, so a pull dropped later still asks.
        const options: PullPrepareOptions = {
            choice: decided.choice,
            ...(hasEntries(standing.held) || hasEntries(record.heldSides) ? { held: standing.held } : {}),
            expect: { state: build.state, held: standing.values },
        }
        const recovering: Recovering = {
            resumed: answer.act === 'finish',
            unbegun: found => this.recoveryQuestion(kind, items, restored, found),
        }
        return await this.pull(answer.act === 'use' ? answer.snapId : snapId, options, null, null, recovering)
    }

    private async commitIsDurable(): Promise<boolean> {
        try {
            return await this.deps.commitDurable(undefined)
        } catch {
            return false
        }
    }

    /**
     * Publishes this PC's data over a pending pull. For a landed one, what the pull wrote is made durable first; an item the
     * user has deleted since is not published, so only a failed file flush stops. A browser store that cannot be settled does
     * not: this is the way out when it never can.
     */
    private async keepMineOverPull(
        standing: Standing, pending: PendingSummary, phase: PullFacts['phase'], choice: SyncChoice, decisions: StoreAnswer,
    ): Promise<SyncResult> {
        if (phase === 'landed') {
            const set = await pullWriteSet({ items: [], replacing: pending.replacing, flushOwed: false, readInlayBody: this.deps.readInlayBody })
            const keys = [...set.post]
            const answers = keys.length === 0 ? [] : await this.session.native.pullFlush(this.session.token, keys)
            const refs = keys.filter((_, index) => answers[index] === 'failed')
            if (refs.length > 0) {
                return stopped('flush-failed', { message: 'A file the pull wrote could not be made durable.', count: refs.length, refs })
            }
            const backends = this.deps.sideBackends ?? defaultSideBackends
            for (const item of browserSidesOf(pending.replacing)) {
                await settleBrowserSide(backends, item.ref)
            }
        }
        // The begin writes the entries in the same write that consumes the pull, the only other sign of a half-written store.
        const held = decidedEntries(standing.held, standing.values, decisions)
        const ready = Object.keys(decisions).length === 0 ? standing : await this.rebuilt(standing, held)
        const recorded = standing.record?.heldSides ?? {}
        return await this.publishChoice(ready, choice, false, hasEntries(held) || hasEntries(recorded) ? held : undefined)
    }

    // ---- a push that was answered, then this PC against the roots

    /**
     * Reads the record, the view and the store afresh and runs the answered-push row and the table. With `broken`, only a
     * question may come of it: whatever would now be done without one is left to the next Sync.
     */
    private async tables(broken: BrokenSync | null): Promise<SyncResult> {
        let seen = await this.look()
        if ('kind' in seen) {
            return seen
        }
        if (seen.read.kind === 'damaged') {
            return await this.damagedRecord(seen, broken)
        }
        if (!this.checkedReverted) {
            this.checkedReverted = true
            if (await findReverted(this.session, this.deps, seen)) {
                seen = { ...seen, read: await this.readRecord() }
            }
        }
        let standing = await this.standing(seen)
        if ('kind' in standing) {
            return standing
        }
        let recorded: SyncChoice | null = null
        let keptRestored = false
        const owed = supersedingChoiceOf(standing.read)
        if (owed !== null) {
            if (broken !== null) {
                return stopped('moved')
            }
            const settled = await this.settleOwed(standing, owed)
            if (settled === 'published') {
                return await this.tables(null)
            }
            if ('kind' in settled) {
                return settled
            }
            standing = settled
        }
        const answered = standing.record?.pending ?? null
        if (answered !== null && answered.kind === 'push' && answered.choice !== null) {
            const judged = judgeChoice({
                value: answered.choice, pendingMark: answered.mark, mark: standing.mark, base: standing.base,
                table: standing.base !== null && standing.table === null ? 'damaged' : 'none', kept: standing.view.kept,
            })
            if (judged.act === 'keep') {
                recorded = judged.choice
                keptRestored = judged.restored
            } else if (broken !== null) {
                return stopped('moved')
            } else if (judged.act === 'resume') {
                // The recorded id may already name a root in the folder, so the resumed push takes a new one.
                return await this.publishChoice(standing, { ...judged.choice, snapId: null }, true)
            } else {
                await this.session.native.choiceDrop(this.session.token)
                this.interrupted = this.interrupted || judged.interrupted
                const read = await this.readRecord()
                standing = { ...standing, read, record: read.kind === 'ok' ? read.record : null }
            }
        }

        const { base, build, record, view, mark, table } = standing
        const push = record?.pending?.kind === 'push' ? record.pending : null
        const dirty = base !== null && (standing.changed || standing.stores.length > 0)
        const tableBad = base !== null && table === null
        const restored = keptRestored || restoredSince(
            { mark: record?.mark ?? null, hasBase: base !== null }, mark,
            restoreSignal({ table: base === null ? null : table, eligible: build.eligible, hits: build.hits }),
        )
        const warnings = warningsOf({
            publishable: base === null || dirty || push !== null, restored: restored ? 'yes' : null, tableBad, recordDamaged: false,
        })
        const outcome = tableT({
            base, kept: view.kept, dirty, changedStores: standing.stores.length > 0, plainPush: push !== null && push.choice === null, warnings,
            broken: broken?.snapId ?? null,
        })
        if (outcome.act === 'ask') {
            return await this.question({ standing, case: outcome.case, recorded, warnings, broken })
        }
        if (outcome.act === 'internal') {
            return stopped('internal', { message: 'The roots are in a state they cannot be in.' })
        }
        if (broken !== null) {
            return stopped('moved')
        }
        switch (outcome.act) {
            case 'unchanged': {
                const repair = await repairOwnTip(this.commonOf(standing))
                return this.done({ action: 'unchanged', resumed: false, omitted: this.ownOmitted(standing), omittedUnits: [], repair })
            }
            case 'first-push':
            case 'push':
                return await this.publishPlain(standing)
            case 'pull': {
                const repair = outcome.repair ? await repairOwnTip(this.commonOf(standing)) : null
                if (base === null) {
                    return stopped('internal', { message: 'A pull without a question needs a base.' })
                }
                // The state that was judged, so an edit saved since then stops the pull.
                return await this.pull(outcome.snapId, { expect: { state: build.state, held: standing.values } }, outcome.notice, repair)
            }
        }
    }

    /**
     * The superseding root a landed pull owes, in a later run. It can still be published when its choice settles the folder, on
     * the sync this PC's base is, and nothing that sync names is lost. What this PC can put back is put back first: the pull
     * fetched only what was missing here, and the folder may since have lost the rest. A repair can write and can stop trusting
     * a leaf, so whatever follows one is judged over facts read after it. Otherwise the choice is dropped, and the tables go on
     * with the standing answered. A sync error of any step, the repair included, ends the run with the choice still recorded.
     */
    private async settleOwed(standing: Standing, choice: SyncChoice): Promise<SyncResult | Standing | 'published'> {
        let facts = standing
        try {
            const kept = choice.kept
            const target = kept === null ? null : linksOfRoot(facts.view, kept)
            if (kept !== null && target !== null && facts.base?.snapId === kept
                && choiceValid(choice, facts.view.kept, [kept, ...target.lineage])) {
                const repair = await repairOwnTip(this.commonOf(facts))
                if (repair.repaired + repair.gone > 0) {
                    const seen = await this.look()
                    if ('kind' in seen) {
                        return seen
                    }
                    const again = await this.standing(seen)
                    if ('kind' in again) {
                        return again
                    }
                    facts = again
                }
                if (repair.gone === 0) {
                    const read = await this.readRecord()
                    // The table of the base as it now stands; without a readable one, the table of this build, never an empty one.
                    const table = facts.table !== null && read.kind === 'ok' && read.table === 'ok'
                        ? read.tableBytes
                        : encodeSyncTable(facts.build.portable.table)
                    await publishSuperseding(this.session, this.deps, choice, table)
                    this.superseding = 'published'
                    return 'published'
                }
            }
        } catch (error) {
            const stop = syncStopOf(error)
            if (stop === null) {
                throw error
            }
            if (stop.kind === 'stopped' && stop.stop.code === 'newer') {
                return stop
            }
            this.superseding = 'pending'
            return this.done({ action: 'unchanged', resumed: false, omitted: this.ownOmitted(facts), omittedUnits: [] })
        }
        // The pull has landed, so dropping its superseding root says nothing.
        await this.session.native.choiceDrop(this.session.token)
        const read = await this.readRecord()
        return { ...facts, read, record: read.kind === 'ok' ? read.record : null }
    }

    private commonOf(standing: Standing): PushCommon {
        const { record, base, view, build } = standing
        return { session: this.session, deps: this.deps, view, record, base, build }
    }

    private ownOmitted(standing: Standing): RootBody['omitted']['counts'] {
        return standing.base === null ? [] : linksOfRoot(standing.view, standing.base.snapId)?.omitted.counts ?? []
    }

    private unreadable(view: SyncView): AskFacts['unreadable'] {
        const damaged = new Set(view.kept.filter(root => root.status === 'damaged').map(root => root.snapId))
        return unreadableOf(view.reply.roots.filter(root => damaged.has(root.snapId)), this.deps.now())
    }

    // ---- questions and answers

    private async question(question: Question): Promise<SyncResult> {
        const { standing, broken } = question
        const { base, build, view } = standing
        const asked = askOf({
            case: question.case, base, kept: view.kept, pull: null, recorded: question.recorded, broken, mark: standing.mark,
            warnings: question.warnings, stores: standing.stores, interrupted: this.interrupted,
            dirty: standing.changed || standing.stores.length > 0, items: [], unreadable: this.unreadable(view),
            state: build.state, held: standing.values,
        })
        const answer = this.answer
        if (answer === null || !answerStands(answer, asked)) {
            return await this.listed(standing, asked)
        }
        this.answer = null
        const again = await this.secondConfirm(standing, asked, answer)
        if (again !== null) {
            return again
        }
        if (answer.act === 'finish') {
            return stopped('internal', { message: 'No pull is pending to finish.' })
        }
        if (answer.act === 'stores') {
            await this.settleStores(standing, answer.stores)
            return await this.tables(broken)
        }
        const decided = choiceFor({
            case: question.case, base, kept: view.kept, pull: null, recorded: question.recorded, warnings: question.warnings,
            newSnapId: () => this.deps.newSnapId(),
        }, answer)
        if (decided === null) {
            return stopped('internal', { message: 'The answer records no choice.' })
        }
        if (answer.act === 'use') {
            return await this.pull(answer.snapId, { choice: decided.choice, expect: { state: build.state, held: standing.values } }, null, null)
        }
        const decisions = answer.stores ?? {}
        if (Object.keys(decisions).length === 0) {
            return await this.publishChoice(standing, decided.choice, false)
        }
        const held = decidedEntries(standing.held, standing.values, decisions)
        return await this.publishChoice(await this.rebuilt(standing, held), decided.choice, false, held)
    }

    /** The ask as it is returned: with what each sync it lists differs in, which is shown and never compared. */
    private async listed(standing: Standing, asked: SyncAsk): Promise<SyncResult> {
        const { build, view, base } = standing
        const diff = await diffsOf(runOf(this.session, this.deps), build, view.kept, base?.snapId ?? null, asked)
        return { kind: 'ask', ask: { ...asked, diff } }
    }

    /**
     * The second question of a Publish from a PC without a base and without a character of the user's, or null when the answer may act. An
     * empty folder holds nothing to lose.
     */
    private async secondConfirm(standing: Standing, asked: SyncAsk, answer: SyncAnswer): Promise<SyncResult | null> {
        const { base, build, view } = standing
        if (answer.act !== 'mine' || answer.confirmedEmpty === true || base !== null || view.kept.length === 0) {
            return null
        }
        const run = runOf(this.session, this.deps)
        if (!await holdsNothing(run, build)) {
            return null
        }
        return { kind: 'ask', ask: emptyPublishAsk(asked, await countsOf(run, view.kept, asked.tips)) }
    }

    /** The answer to the store question alone: each decision is one durable write of its entry. */
    private async settleStores(standing: Standing, decisions: StoreAnswer): Promise<void> {
        const held = decidedEntries(standing.held, standing.values, decisions)
        for (const id of Object.keys(decisions)) {
            await this.session.native.heldSide(this.session.token, id, held[id] ?? null)
        }
    }

    // ---- push

    private async publishPlain(standing: Standing): Promise<SyncResult> {
        // Read again just before the begin: it decides what the begin may replace.
        const over = overOf(await this.readRecord(), 'push-plain')
        if (over === null) {
            return stopped('internal', { message: 'A push without a choice may not replace what is pending.' })
        }
        return await this.publish(standing, { kind: 'plain', mark: standing.mark }, false)
    }

    /** Publishes this PC's data under `choice`, as an answer or a resumed answer decided it. */
    private async publishChoice(standing: Standing, choice: SyncChoice, resumed: boolean, held?: HeldSides): Promise<SyncResult> {
        const over = overOf(await this.readRecord(), 'push-choice')
        if (over === null || (over.over !== undefined && over.over !== 'damaged' && over.over.kind !== 'pull')) {
            return stopped('internal', { message: 'A choice may not replace what is pending.' })
        }
        return await this.publish(standing, {
            kind: 'choice', choice, mark: standing.mark, over: over.over, parent: standing.base?.snapId ?? null, supersedes: choice.supersedes,
            ...(held === undefined ? {} : { held }),
        }, resumed)
    }

    private async publish(standing: Standing, plan: PublishPlan, resumed: boolean): Promise<SyncResult> {
        let outcome: PushResult
        try {
            outcome = await publishAs(runOf(this.session, this.deps), this.commonOf(standing), plan, standing.table)
        } catch (error) {
            if (plan.kind === 'choice' && error instanceof PushError && error.code === 'canceled') {
                await this.dropPushChoice()
            }
            throw error
        }
        switch (outcome.kind) {
            case 'declined':
                if (plan.kind === 'choice') {
                    await this.dropPushChoice()
                }
                return { kind: 'declined' }
            case 'stopped':
                return pushStopped(outcome.stop.code, outcome.stop.message)
            case 'published': {
                const finished = await finishPush(outcome, this.session)
                if (finished.kind === 'stopped') {
                    return pushStopped(finished.stop.code, finished.stop.message)
                }
                return this.done({
                    action: resumed ? 'resolved' : 'pushed', resumed, omitted: outcome.root.omitted.counts, omittedUnits: [],
                })
            }
            case 'unchanged':
            case 'unlock':
                return stopped('internal', { message: 'A publish answered what it never does.' })
        }
    }

    /**
     * A canceled upload, at the low-space question and a phone's own questions too, takes its choice back, so the next Sync
     * asks again. The push and its packs stay. With no choice recorded (declined before any begin) nothing is written. A drop
     * that fails ends the run in its own stop.
     */
    private async dropPushChoice(): Promise<void> {
        const read = await this.readRecord()
        const pending = read.kind === 'ok' ? read.record.pending : null
        if (pending?.kind === 'push' && pending.choice !== null) {
            await this.session.native.choiceDrop(this.session.token)
        }
    }

    // ---- pull

    private async pull(
        snapId: string, options: PullPrepareOptions, notice: 'superseded' | 'unlinked' | null, repair: RepairReport | null,
        recovering: Recovering | null = null,
    ): Promise<SyncResult> {
        await this.deps.watch?.phase('pull')
        // Read again just before the begin: it decides what the begin may replace.
        const over = overOf(await this.readRecord(), 'pull')
        if (over === null) {
            return stopped('internal', { message: 'A pull may not replace what is pending.' })
        }
        const prepared = await pullPrepare(this.session, this.deps, snapId, { ...options, ...over })
        if (prepared.kind === 'declined') {
            return await this.declinedPull()
        }
        if (prepared.kind === 'stopped') {
            if (PULL_STOPS[prepared.stop.code] !== 'broken') {
                return await this.pullStopped(prepared.stop)
            }
            return recovering !== null && prepared.began !== true
                ? await recovering.unbegun(brokenOf(snapId, prepared.stop))
                : await this.afterBroken(snapId, prepared.stop, prepared.began === true)
        }
        const { root } = prepared.prepared
        const result = await pullCommitRun({
            session: this.session, deps: this.deps, prepared: prepared.prepared, busy: this.busy, afterAdvance: this.afterAdvance,
        })
        switch (result.kind) {
            case 'pulled':
                return this.done({
                    action: 'pulled', resumed: recovering?.resumed === true, omitted: root.omitted.counts, omittedUnits: result.omittedUnits, repair,
                    pulled: pulledOf(root),
                    notice: notice === null ? null : { kind: notice, device: root.device.label },
                })
            case 'stopped':
                return PULL_STOPS[result.stop.code] === 'broken'
                    ? await this.afterBroken(snapId, result.stop, true)
                    : await this.pullStopped(result.stop)
            case 'declined':
            case 'prepared':
            case 'unlock':
                return stopped('internal', { message: 'The commit answered what it never does.' })
        }
    }

    private async pullStopped(stop: PullStop): Promise<SyncResult> {
        // The person kept the unsaved edits instead of the other data: the pull is taken back. A drop that fails ends the run in
        // the drop's own stop, and the pull stays as it was.
        if (stop.code === 'guard-declined') {
            await this.dropUncommittedPull()
        }
        return stopped(PULL_STOPS[stop.code] === 'internal' ? 'internal' : stop.code, stop)
    }

    /**
     * The person canceled at the low-space question, before this pull was begun. A pull still pending from before (a resumed
     * one, or one a question was answered over) is taken back with its choice; a drop that fails ends the run in its own stop.
     * With no pull pending nothing is written.
     */
    private async declinedPull(): Promise<SyncResult> {
        await this.dropUncommittedPull()
        this.session.discardOnClose()
        return { kind: 'declined' }
    }

    /** Drops the pending pull as the record names it now. False, and nothing dropped, for one that is committing or landed. */
    private async dropUncommittedPull(): Promise<boolean> {
        const read = await this.readRecord()
        const pending = read.kind === 'ok' ? read.record.pending : null
        if (pending?.kind !== 'pull') {
            return true
        }
        if (pending.committing || pending.landed) {
            return false
        }
        await this.session.native.pullDrop(this.session.token)
        return true
    }

    /**
     * A pull that stopped before its commit because the sync cannot come in. What this run began or resumed is dropped, the
     * facts are read again (the pull may already have added files that a chat here names) and the tables run with that sync
     * noted as broken.
     */
    private async afterBroken(snapId: string, stop: PullStop, began: boolean): Promise<SyncResult> {
        if (began && !await this.dropUncommittedPull()) {
            return await this.pullStopped(stop)
        }
        // The page is told that the pull is over, so what follows is not taken for the pull's.
        await this.deps.watch?.phase('check')
        return await this.tables(brokenOf(snapId, stop))
    }

    // ---- the end

    private done(did: {
        readonly action: SyncDid['action']
        readonly resumed: boolean
        readonly omitted: SyncDid['omitted']
        readonly omittedUnits: SyncDid['omittedUnits']
        readonly repair?: RepairReport | null
        readonly notice?: SyncNotice | null
        readonly pulled?: PulledSync | null
    }): SyncResult {
        // A run that published an owed superseding root and then had nothing else to do finished a recorded choice.
        const resolved = this.superseding === 'published' && did.action === 'unchanged'
        return {
            kind: 'done',
            did: {
                action: resolved ? 'resolved' : did.action, resumed: resolved || did.resumed, pulled: did.pulled ?? null,
                notice: did.notice ?? (this.interrupted ? { kind: 'interrupted', device: null } : null),
                omitted: did.omitted, omittedUnits: did.omittedUnits, superseding: this.superseding, held: [], repair: did.repair ?? null,
                sweep: null, ownGap: false,
            },
        }
    }
}
