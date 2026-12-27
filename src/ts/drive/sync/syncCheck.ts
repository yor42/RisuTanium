import { withBusy } from '../../process/memory/busyActions'
import { readBase } from './baseRecord'
import { heldInput } from './heldSides'
import { id32ToText } from './objectIds'
import { pageHoldsLandedPull } from './pullCommit'
import { heldEntriesOf } from './pullRecovery'
import type { NotOpened, SlotOptions } from './syncKeys'
import type { CheckStepReply, SyncNative, SyncSessionNative } from './syncNative'
import {
    buildLocal, declinesLowSpace, oidsOfText, plannedBytesOf, repairableOf, repairObjects, runOf, stopOf,
} from './syncPush'
import type { SyncDeps, SyncStop, SyncStopCode } from './syncRun'
import { withSyncSession, type SyncSession } from './syncSession'
import { readView, type SyncView } from './syncView'

/**
 * Check and repair of the sync folder (#410 S6). Rust reads every place of everything the folder's syncs use and answers
 * what is damaged or missing; this flow seals again what this PC holds, for the syncs of every device, and reports a repair
 * only after the new place opens. It changes no root, no pending, no choice and no base, and cleans nothing, so it runs
 * while a question, an unfinished pull or a recorded choice stands, and on a PC without a base.
 */

export interface CheckProgress {
    /** The bytes read so far, of `totalBytes`. */
    readonly bytes: number
    readonly totalBytes: number
    /** True on the report of the last step, which comes before any repair. */
    readonly done: boolean
}

export interface SyncCheckInput {
    readonly slots: SyncNative
    readonly session: SyncSessionNative
    readonly password: Uint8Array
    readonly slotOptions?: SlotOptions
    readonly deps: SyncDeps
    /** Called after every step; `cancel` reads no further and starts no repair. */
    onProgress?(progress: CheckProgress): 'cancel' | void
}

/** A sync that names objects this PC does not hold. */
export interface CheckElsewhere {
    readonly snapId: string
    readonly device: string
    readonly createdAt: number
    readonly count: number
}

export interface CheckReport {
    /** Objects whose every place was read, or that have none, of `total`. */
    readonly checked: number
    readonly total: number
    readonly cancelled: boolean
    /** Objects sealed again whose new place opened. */
    readonly repaired: number
    readonly elsewhere: readonly CheckElsewhere[]
    /**
     * Objects found damaged or missing that are neither repaired nor known to be absent from this PC: the repair was
     * cancelled, or the new place did not open.
     */
    readonly unrepaired: number
    /** Objects with a place that could not be read now. */
    readonly unchecked: number
    /** Not everything in use could be named, so the report may miss something. */
    readonly incomplete: boolean
}

export type CheckResult =
    | { readonly kind: 'unlock', readonly result: NotOpened }
    | { readonly kind: 'stopped', readonly stop: SyncStop }
    | { readonly kind: 'done', readonly report: CheckReport }

/** A `newer` or `set-up-twice` stop writes nothing more, the close included. */
function blocked(session: SyncSession, code: SyncStopCode, extra: Partial<SyncStop> = {}): CheckResult {
    session.discardOnClose()
    return { kind: 'stopped', stop: { ...extra, code } }
}

function elsewhereOf(view: SyncView, absent: ReadonlySet<string>): CheckElsewhere[] {
    return view.kept.flatMap(root => {
        const closure = view.closures.get(root.snapId)
        if (root.body === null || closure === undefined) {
            return []
        }
        const count = [...absent].filter(oid => closure.has(oid)).length
        return count === 0
            ? []
            : [{ snapId: root.snapId, device: root.body.device.label, createdAt: root.body.createdAt, count }]
    })
}

async function check(session: SyncSession, input: SyncCheckInput): Promise<CheckResult> {
    const { native, token, folderId } = session
    const begin = await native.checkBegin(token)
    if (begin.stop !== null) {
        return blocked(session, begin.stop)
    }
    let cancelled = false
    let bytes = 0
    let step: CheckStepReply
    do {
        step = await native.checkStep(token)
        bytes += step.bytes
        cancelled = input.onProgress?.({ bytes, totalBytes: begin.bytes, done: step.done }) === 'cancel'
    } while (!step.done && !cancelled)

    // Both lists are empty until the last step, so a Check cancelled before it has found nothing yet.
    const found = [...step.damaged, ...step.missing]
    const counts = { checked: step.checked, total: begin.objects, unchecked: step.unchecked.length }
    if (cancelled || found.length === 0) {
        return {
            kind: 'done',
            report: { ...counts, cancelled, repaired: 0, elsewhere: [], unrepaired: found.length, incomplete: begin.incomplete },
        }
    }

    const read = await readBase(native, token)
    const record = read.kind === 'ok' ? read.record : null
    const look = (): Promise<SyncView> => readView({ native, token, folderId, verifyFailed: record?.verifyFailed ?? [] })
    const held = record === null ? {} : await heldEntriesOf({ session, deps: input.deps }, record)
    const run = runOf(session, input.deps)
    // Without a table every local unit is read and hashed, so nothing is sealed on the word of an earlier hash.
    const build = await buildLocal(run, null, new Set(), heldInput(record, await look(), held))
    // Judged again after the build and directly before anything is written.
    let view = await look()
    if (view.newer) {
        return blocked(session, 'newer')
    }
    if (view.reply.markerCopies > 0) {
        return blocked(session, 'set-up-twice', { count: view.reply.markerCopies })
    }

    const repairable = repairableOf(run, build, found)
    const here = new Set(repairable.map(object => id32ToText(object.oid)))
    let absent = new Set(found.filter(oid => !here.has(oid)))
    let repaired = 0
    if (repairable.length > 0 && await declinesLowSpace(run, plannedBytesOf(repairable))) {
        cancelled = true
    } else if (repairable.length > 0) {
        // The record's table stays as it is: it belongs to the base.
        const { sealed } = await repairObjects(run, build, found, 'keep')
        // A source that changed since the build seals under another oid: this PC does not hold the object after all.
        const written = new Set(sealed)
        absent = new Set(found.filter(oid => !written.has(oid)))
        if (sealed.length > 0) {
            // The new packs are located only from a new view, and only a place that opens counts.
            view = await look()
            const heads = await native.leafHead(token, oidsOfText(sealed))
            repaired = heads.filter(head => head.status === 'ok').length
        }
    }
    return {
        kind: 'done',
        report: {
            ...counts,
            cancelled,
            repaired,
            elsewhere: elsewhereOf(view, absent),
            unrepaired: found.length - repaired - absent.size,
            incomplete: begin.incomplete || view.incomplete,
        },
    }
}

/** The whole Check and repair: busy entry and key session around `check`. Every stop is a value; a crash propagates. */
export async function syncCheck(input: SyncCheckInput): Promise<CheckResult> {
    // A page that holds a landed pull stops before it waits for the busy entry.
    if (pageHoldsLandedPull()) {
        return { kind: 'stopped', stop: { code: 'restart' } }
    }
    return await withBusy('sync', async () => {
        try {
            const outcome = await withSyncSession(input.slots, input.session, input.password, async (session): Promise<CheckResult> => {
                try {
                    return await check(session, input)
                } catch (error) {
                    if (stopOf(error)?.code === 'newer') {
                        session.discardOnClose()
                    }
                    throw error
                }
            }, input.slotOptions)
            return outcome.kind === 'ok' ? outcome.value : { kind: 'unlock', result: outcome.result }
        } catch (error) {
            // An error on the way is a stop, never a report: a report says what was looked at to the end.
            const stop = stopOf(error)
            if (stop === null) {
                throw error
            }
            return { kind: 'stopped', stop }
        }
    })
}
