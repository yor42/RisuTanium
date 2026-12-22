/**
 * The scheduled-reply side of a `.bin` and a full `.rtb` export. A native schedule run that finished while the page was away
 * leaves its reply in the host's outbox until the page imports it; such a reply lives outside the database, so no backup
 * carries it. Before a writer opens, one intake pass runs to its tail, so a reply it can import lands first, and one confirm
 * names the replies the device still holds outside the database. Declining writes nothing.
 *
 * A host that cannot be asked in time (an unanswered probe, no registered intake, a pass that could not list, the ceiling below)
 * gives an unchecked confirm: a failed check is never read as "nothing is held". Desktop and a dormant host are
 * never asked anything. On the Node server the same pass reads the server's outbox: no outbox (intake absent) leaves nothing out,
 * a boot that is deciding is waited for inside the ceiling, a page whose boot never decided asks the capabilities itself (a failed read ends unchecked), and the confirm names the server, not this device.
 */
import { language } from 'src/lang'
import { alertConfirm } from '../alert'
import { nativeSyncState } from '../android/schedHost'
import { isNodeServer } from '../platform'
import { intakeStatus, runIntakeForCount, type IntakeCount } from '../process/utility/schedules/scheduleHostLifecycle'
import { confirmDuringExport, type ExportSession } from './exportShell'

/** The longest the export waits for the probe and the intake pass together before it asks the unchecked confirm. */
export const EXPORT_INTAKE_CEILING_MS = 30_000

export type ScheduledRepliesLeftOut =
    | { kind: 'none' }
    | { kind: 'unchecked' }
    | { kind: 'counted', total: number, unreadable: number }

/** The scheduled-reply side of a `.rtb` export, injected so a test can stand in for the page. */
export interface RtbExportScheduledReplies {
    /** What the file will not carry; runs the intake pass first and is bounded by the ceiling and the export's cancel. */
    leftOut(session: ExportSession): Promise<ScheduledRepliesLeftOut>
    /** One confirm naming it; `false` is a decline and nothing is written. Nothing is asked for `none`. */
    confirm(session: ExportSession, leftOut: ScheduledRepliesLeftOut): Promise<boolean>
}

const NODE_DECISION_POLL_MS = 100

function countedLeftOut(count: IntakeCount): ScheduledRepliesLeftOut {
    const total = count.held + count.deferred + count.unreadable
    return total === 0 ? { kind: 'none' } : { kind: 'counted', total, unreadable: count.unreadable }
}

async function checkNode(): Promise<ScheduledRepliesLeftOut> {
    if (intakeStatus() === 'undecided') {
        // No boot is deciding (read-only page, or a boot whose capabilities read failed): ask once, and only a readable answer
        // without the outbox leaves nothing out.
        const caps = await (await import('../process/utility/schedules/nodeRunnerTransport')).outboxCapable()
        return caps === 'not-capable' ? { kind: 'none' } : { kind: 'unchecked' }
    }
    // A Node page decides at boot whether the server has an outbox; a boot that is deciding is waited for, never past the ceiling.
    for (let waited = 0; intakeStatus() === 'pending'; waited += NODE_DECISION_POLL_MS) {
        if (waited >= EXPORT_INTAKE_CEILING_MS) {
            return { kind: 'unchecked' }
        }
        await new Promise<void>((resolve) => setTimeout(resolve, NODE_DECISION_POLL_MS))
    }
    if (intakeStatus() === 'undecided') {
        // The deciding boot's capabilities read failed while this waited.
        return { kind: 'unchecked' }
    }
    if (intakeStatus() === 'absent') {
        return { kind: 'none' }
    }
    const count = await runIntakeForCount('export')
    if (count === null || count === 'unregistered') {
        return { kind: 'unchecked' }
    }
    return countedLeftOut(count)
}

async function check(): Promise<ScheduledRepliesLeftOut> {
    if (isNodeServer) {
        return await checkNode()
    }
    const state = await nativeSyncState()
    if (state === 'dormant' || state === 'unavailable') {
        return { kind: 'none' }
    }
    if (state === 'unknown') {
        return { kind: 'unchecked' }
    }
    const count = await runIntakeForCount('export')
    if (count === null || count === 'unregistered') {
        return { kind: 'unchecked' }
    }
    return countedLeftOut(count)
}

/**
 * What a backup written now would leave out. The wait ends at the ceiling (unchecked) or at the export's cancel, which rejects
 * with `ExportCancelledError`; the pass itself is not aborted, it is the same idempotent pass a visible trigger runs.
 */
export async function scheduledRepliesLeftOut(session: ExportSession): Promise<ScheduledRepliesLeftOut> {
    let timer: ReturnType<typeof setTimeout> | undefined
    const ceiling = new Promise<ScheduledRepliesLeftOut>((resolve) => {
        timer = setTimeout(() => resolve({ kind: 'unchecked' }), EXPORT_INTAKE_CEILING_MS)
    })
    try {
        return await session.cancel.race(Promise.race([check(), ceiling]))
    } finally {
        clearTimeout(timer)
    }
}

/** The text of the confirm, or null when nothing is left out. */
export function scheduledRepliesConfirmText(leftOut: ScheduledRepliesLeftOut): string | null {
    switch (leftOut.kind) {
        case 'none':
            return null
        case 'unchecked':
            return isNodeServer ? language.backupServerRepliesUncheckedConfirm : language.backupScheduledRepliesUncheckedConfirm
        case 'counted':
            return isNodeServer
                ? language.backupServerRepliesConfirm(leftOut.total, leftOut.unreadable)
                : language.backupScheduledRepliesConfirm(leftOut.total, leftOut.unreadable)
    }
}

/** Asks the one confirm; `true` when nothing is left out or the person confirms. Declining writes nothing. */
export async function confirmScheduledReplies(session: ExportSession, leftOut: ScheduledRepliesLeftOut): Promise<boolean> {
    const text = scheduledRepliesConfirmText(leftOut)
    return await confirmDuringExport(session, text !== null, async () => text === null || await alertConfirm(text))
}

export function liveRtbExportScheduledReplies(): RtbExportScheduledReplies {
    return {
        leftOut: scheduledRepliesLeftOut,
        confirm: confirmScheduledReplies,
    }
}
