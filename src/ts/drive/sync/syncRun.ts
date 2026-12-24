import { withBusy, type BusyHandle } from '../../process/memory/busyActions'
import { readBase, type BaseInfoSummary, type BaseRead, type BaseSummary, type PendingSummary } from './baseRecord'
import { pageHoldsLandedPull, pullCommitRun } from './pullCommit'
import { pullRecover, type RecoverResult } from './pullRecovery'
import type { OmittedItem, RootBody } from './snapshotRoot'
import { parseChoice, type BrokenSync, type KeyedCase, type SyncAnswer, type SyncAsk, type SyncChoice, type SyncWarnings } from './syncAsk'
import {
    answerStands, askOf, choiceFor, choiceValid, judgeChoice, overOf, phaseOf, restoredSince, tableT, unreadableOf, warningsOf,
    type AskFacts, type PullFacts,
} from './syncCases'
import type { NotOpened, SlotOptions } from './syncKeys'
import type { PullItem, SyncNative, SyncSessionNative } from './syncNative'
import { pullPrepare, PullAbort, stopFromError, type PullDeps, type PullPrepareOptions, type PullStop, type PullStopCode } from './syncPull'
import {
    buildLocal, finishPush, publishAs, recoverPending, repairOwnTip, runOf, stopOf, storeMarkOf, type PublishPlan, type PushBuild,
    type PushCommon, type PushStopCode, type RepairReport,
} from './syncPush'
import { withSyncSession, type SyncSession } from './syncSession'
import { decodeSyncTable, restoreSignal, type SyncTable } from './syncTable'
import { tipsOf } from './tips'
import { readView, type SyncView } from './syncView'

/**
 * One Sync of the sync folder (#410): the busy entry and the flush, the key session, then the rows of the run, first match
 * wins. A run ends in exactly one of a stop, a question or a completed effect, and a question writes nothing to the record or
 * the folder.
 *
 *  - the page holds a landed pull: reload first;
 *  - the record cannot be read at all, the view is newer or the folder was set up twice: stop;
 *  - the record is damaged: ask how to join;
 *  - a push left pending whose root arrived is verified and adopted; a pull left pending is `pullRecover`'s;
 *  - a push that was answered is finished, kept for its warning or dropped (the choice is judged by `judgeChoice`);
 *  - anything else: this PC's state against the roots (`tableT`), ending in a push, a pull or a question.
 *
 * An answer is matched against the ask the run itself arrives at, is acted on once, and is void when the run finds something
 * else to do. A pull that broke (`missing`, `damaged`, `record-full`) drops what it began and the tables run again with that
 * sync noted, so the next question is formed from facts read after the last write.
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

export interface SyncDid {
    /** `resolved`: a recorded choice was finished. */
    readonly action: 'unchanged' | 'pushed' | 'pulled' | 'resolved'
    /** An interrupted sync was finished. */
    readonly resumed: boolean
    readonly notice: null | SyncNotice
    /** Of the root the run ended on. */
    readonly omitted: RootBody['omitted']['counts']
    /** A pull's left-out units; null when they cannot be listed. */
    readonly omittedUnits: readonly OmittedItem[] | null
    readonly superseding: null | 'published' | 'pending'
    readonly held: readonly { readonly id: string, readonly state: 'restored' | 'broken' | 'changed' }[]
    readonly repair: RepairReport | null
}

export type SyncResult =
    | { readonly kind: 'unlock', readonly result: NotOpened }
    | { readonly kind: 'stopped', readonly stop: SyncStop }
    /** The person declined at the low-space question. */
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
}

/**
 * What a push's stop means to a run. `not-fast-forward`, `needs-choice` and `pull-pending` are decided by the tables, the
 * warnings and `overOf` before any begin, so meeting one is a fault of this page. `folder-changed` comes from opening the
 * session, before any table: another sync folder is at this path, which the person can act on.
 */
const PUSH_STOPS: Readonly<Record<PushStopCode, 'newer' | 'internal' | 'unchanged'>> = {
    newer: 'newer',
    'folder-changed': 'unchanged', 'not-fast-forward': 'internal', 'needs-choice': 'internal', 'pull-pending': 'internal',
    busy: 'unchanged', 'session-gone': 'unchanged', order: 'unchanged', 'store-damaged': 'unchanged', unstable: 'unchanged',
    moved: 'unchanged', 'base-damaged': 'unchanged', 'verify-failed': 'unchanged', io: 'unchanged', internal: 'unchanged',
    restart: 'unchanged',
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
                let result: SyncResult
                try {
                    result = await new Run(session, input, busy).rows()
                } catch (error) {
                    const stop = syncStopOf(error)
                    if (stop === null) {
                        throw error
                    }
                    result = stop
                }
                // Neither stop writes anything, the close included.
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
    readonly mark: string
}

/** What a question is about, apart from the standing it is asked in. */
interface Question {
    readonly standing: Standing
    readonly case: KeyedCase
    readonly recorded: SyncChoice | null
    readonly warnings: Omit<SyncWarnings, 'ownUnreadable'>
    readonly broken: BrokenSync | null
}

/** A question whose answer the run can act on. */
const PICK_CASES: ReadonlySet<KeyedCase> = new Set<KeyedCase>(['diverged', 'superseded', 'unlinked'])

const linksOfRoot = (view: SyncView, snapId: string): RootBody | null =>
    view.kept.find(root => root.snapId === snapId && root.status === 'ok')?.body ?? null

const verifyFailedOf = (read: BaseRead): readonly string[] => (read.kind === 'ok' ? read.record.verifyFailed : [])

class Run {
    /** The answer not yet acted on; it is acted on once. */
    private answer: SyncAnswer | null
    /** This run dropped a pull that had not landed, or a choice to publish this PC's data. */
    private interrupted = false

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
            return await this.damagedRecord(seen)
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
        const build = await buildLocal(runOf(this.session, this.deps), table, new Set())
        return { ...seen, record, base, table, build, mark }
    }

    // ---- the record is damaged

    private async damagedRecord(seen: Seen): Promise<SyncResult> {
        const standing = await this.standing(seen)
        if ('kind' in standing) {
            return standing
        }
        const warnings = warningsOf({ publishable: true, restored: null, tableBad: false, recordDamaged: true })
        return await this.question({ standing, case: 'join', recorded: null, warnings, broken: null })
    }

    // ---- a pull left pending

    private async unfinishedPull(seen: Seen, pending: PendingSummary): Promise<SyncResult> {
        const snapId = pending.snapId
        if (snapId === null) {
            return stopped('base-damaged')
        }
        const outcome: RecoverResult = await pullRecover({
            session: this.session, deps: this.deps, busy: this.busy,
            targetValid: id => this.targetStands(seen.view, pending, id),
        })
        switch (outcome.kind) {
            case 'none':
                return await this.tables(null)
            case 'restart':
                return stopped('restart')
            case 'dropped':
                this.interrupted = true
                return await this.tables(null)
            case 'ask':
                return await this.recoveryQuestion(outcome.ask, outcome.items)
            case 'declined':
                this.session.discardOnClose()
                return { kind: 'declined' }
            case 'pulled':
                return this.done({
                    action: 'pulled', resumed: true, omitted: linksOfRoot(seen.view, snapId)?.omitted.counts ?? [],
                    omittedUnits: outcome.omittedUnits,
                })
            case 'stopped': {
                if (PULL_STOPS[outcome.stop.code] !== 'broken') {
                    return this.pullStopped(outcome.stop)
                }
                const read = await this.readRecord()
                const left = read.kind === 'ok' ? read.record.pending : null
                return await this.afterBroken(snapId, outcome.stop, left?.kind === 'pull')
            }
            case 'prepared':
            case 'unlock':
                return stopped('internal', { message: 'The recovery answered what it never does.' })
        }
    }

    /** Whether the pending pull's target may be pulled again: it reads ok and what was decided for it still settles the folder. */
    private targetStands(view: SyncView, pending: PendingSummary, snapId: string): boolean {
        const root = linksOfRoot(view, snapId)
        if (root === null) {
            return false
        }
        if (pending.choice === null) {
            return tipsOf(view.kept).every(tip => tip.snapId === snapId)
        }
        const choice = parseChoice(pending.choice)
        return choice !== null && choiceValid(choice, view.kept, [snapId, ...root.lineage])
    }

    /** `neutral` and `mixed` of the recovery: shown, and no answer is taken, since no begin may meet that pull. */
    private async recoveryQuestion(kind: 'neutral' | 'mixed', items: readonly PullItem[]): Promise<SyncResult> {
        if (this.answer !== null) {
            return stopped('internal', { message: 'An unfinished sync cannot be answered yet.' })
        }
        const seen = await this.look()
        if ('kind' in seen) {
            return seen
        }
        const record = seen.read.kind === 'ok' ? seen.read.record : null
        const pending = record?.pending ?? null
        const pull: PullFacts | null = pending === null || pending.kind !== 'pull' || pending.snapId === null
            ? null
            : { snapId: pending.snapId, phase: phaseOf(pending), lineage: pending.lineage ?? [], supersedes: pending.supersedes }
        const mark = (await storeMarkOf(this.deps.backend)).mark
        const asked = askOf({
            case: kind, base: record?.base ?? null, kept: seen.view.kept, pull,
            recorded: pending === null || pending.choice === null ? null : parseChoice(pending.choice), broken: null, mark,
            warnings: warningsOf({ publishable: false, restored: null, tableBad: false, recordDamaged: false }),
            stores: [], interrupted: this.interrupted, dirty: false, items, unreadable: this.unreadable(seen.view), state: null, held: {},
        })
        return { kind: 'ask', ask: { ...asked, target: null, options: { use: [], finish: null, mine: false } } }
    }

    // ---- a push that was answered, then this PC against the roots

    /**
     * Reads the record, the view and the store afresh and runs the answered-push row and the table. With `broken`, only a
     * question may come of it: whatever would now be done without one is left to the next Sync.
     */
    private async tables(broken: BrokenSync | null): Promise<SyncResult> {
        const seen = await this.look()
        if ('kind' in seen) {
            return seen
        }
        if (seen.read.kind === 'damaged') {
            return await this.damagedRecord(seen)
        }
        let standing = await this.standing(seen)
        if ('kind' in standing) {
            return standing
        }
        let recorded: SyncChoice | null = null
        let keptRestored = false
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
        const dirty = base !== null && build.state !== base.state
        const tableBad = base !== null && table === null
        const restored = keptRestored || restoredSince(
            { mark: record?.mark ?? null, hasBase: base !== null }, mark,
            restoreSignal({ table: base === null ? null : table, eligible: build.eligible, hits: build.hits }),
        )
        const warnings = warningsOf({
            publishable: base === null || dirty || push !== null, restored: restored ? 'yes' : null, tableBad, recordDamaged: false,
        })
        const outcome = tableT({
            base, kept: view.kept, dirty, changedStores: false, plainPush: push !== null && push.choice === null, warnings,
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
                return await this.pull(outcome.snapId, { expect: { state: base.state, held: {} } }, outcome.notice, repair)
            }
        }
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
            warnings: question.warnings, stores: [], interrupted: this.interrupted,
            dirty: base === null || build.state !== base.state, items: [], unreadable: this.unreadable(view), state: build.state, held: {},
        })
        const answer = this.answer
        if (answer === null || !answerStands(answer, asked)) {
            return { kind: 'ask', ask: asked }
        }
        this.answer = null
        if (answer.act === 'finish' || answer.act === 'stores' || (answer.act === 'use' && !PICK_CASES.has(question.case))) {
            return stopped('internal', { message: 'This answer cannot be acted on yet.' })
        }
        const decided = choiceFor({
            case: question.case, base, kept: view.kept, pull: null, recorded: question.recorded, warnings: question.warnings,
            newSnapId: () => this.deps.newSnapId(),
        }, answer)
        if (decided === null) {
            return stopped('internal', { message: 'The answer records no choice.' })
        }
        return answer.act === 'mine'
            ? await this.publishChoice(standing, decided.choice, false)
            : await this.pull(answer.snapId, { choice: decided.choice, expect: { state: build.state, held: {} } }, null, null)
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
    private async publishChoice(standing: Standing, choice: SyncChoice, resumed: boolean): Promise<SyncResult> {
        const over = overOf(await this.readRecord(), 'push-choice')
        if (over === null || (over.over !== undefined && over.over !== 'damaged' && over.over.kind !== 'pull')) {
            return stopped('internal', { message: 'A choice may not replace what is pending.' })
        }
        return await this.publish(standing, {
            kind: 'choice', choice, mark: standing.mark, over: over.over, parent: standing.base?.snapId ?? null, supersedes: choice.supersedes,
        }, resumed)
    }

    private async publish(standing: Standing, plan: PublishPlan, resumed: boolean): Promise<SyncResult> {
        const outcome = await publishAs(runOf(this.session, this.deps), this.commonOf(standing), plan, standing.table)
        switch (outcome.kind) {
            case 'declined':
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

    // ---- pull

    private async pull(
        snapId: string, options: PullPrepareOptions, notice: 'superseded' | 'unlinked' | null, repair: RepairReport | null,
    ): Promise<SyncResult> {
        // Read again just before the begin: it decides what the begin may replace.
        const over = overOf(await this.readRecord(), 'pull')
        if (over === null) {
            return stopped('internal', { message: 'A pull may not replace what is pending.' })
        }
        const prepared = await pullPrepare(this.session, this.deps, snapId, { ...options, ...over })
        if (prepared.kind === 'declined') {
            this.session.discardOnClose()
            return { kind: 'declined' }
        }
        if (prepared.kind === 'stopped') {
            return PULL_STOPS[prepared.stop.code] === 'broken'
                ? await this.afterBroken(snapId, prepared.stop, prepared.began === true)
                : this.pullStopped(prepared.stop)
        }
        const { root } = prepared.prepared
        const result = await pullCommitRun({ session: this.session, deps: this.deps, prepared: prepared.prepared, busy: this.busy })
        switch (result.kind) {
            case 'pulled':
                return this.done({
                    action: 'pulled', resumed: false, omitted: root.omitted.counts, omittedUnits: result.omittedUnits, repair,
                    notice: notice === null ? null : { kind: notice, device: root.device.label },
                })
            case 'stopped':
                return PULL_STOPS[result.stop.code] === 'broken'
                    ? await this.afterBroken(snapId, result.stop, true)
                    : this.pullStopped(result.stop)
            case 'declined':
            case 'prepared':
            case 'unlock':
                return stopped('internal', { message: 'The commit answered what it never does.' })
        }
    }

    private pullStopped(stop: PullStop): SyncResult {
        return stopped(PULL_STOPS[stop.code] === 'internal' ? 'internal' : stop.code, stop)
    }

    /**
     * A pull that stopped before its commit because the sync cannot come in. What this run began or resumed is dropped, the
     * facts are read again (the pull may already have added files that a chat here names) and the tables run with that sync
     * noted as broken.
     */
    private async afterBroken(snapId: string, stop: PullStop, began: boolean): Promise<SyncResult> {
        if (began) {
            const read = await this.readRecord()
            const pending = read.kind === 'ok' ? read.record.pending : null
            if (pending?.kind === 'pull') {
                if (pending.committing || pending.landed) {
                    return this.pullStopped(stop)
                }
                await this.session.native.pullDrop(this.session.token)
            }
        }
        return await this.tables({
            snapId, code: stop.code, detail: stop.detail, device: stop.device ?? null, createdAt: stop.createdAt ?? null,
            count: stop.count ?? 0,
        })
    }

    // ---- the end

    private done(did: {
        readonly action: SyncDid['action']
        readonly resumed: boolean
        readonly omitted: SyncDid['omitted']
        readonly omittedUnits: SyncDid['omittedUnits']
        readonly repair?: RepairReport | null
        readonly notice?: SyncNotice | null
    }): SyncResult {
        return {
            kind: 'done',
            did: {
                action: did.action, resumed: did.resumed,
                notice: did.notice ?? (this.interrupted ? { kind: 'interrupted', device: null } : null),
                omitted: did.omitted, omittedUnits: did.omittedUnits, superseding: null, held: [], repair: did.repair ?? null,
            },
        }
    }
}
