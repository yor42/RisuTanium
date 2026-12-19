import {
    claimKey, interruptedRecord, interruptedReport, isRecord, ledgerOf, copyRecord, ownMember, ownersEqual, readRunEntry, setMember,
    type ScheduleAbortCause, type ScheduleOutcomeReport, type ScheduleOwner,
} from './scheduleLedger'
import { updateScheduleState } from './scheduleState'

/**
 * What this page life knows about the claims it made, kept outside the state file. A restore's release and the boot pass use it
 * to find claims whose run can no longer finish.
 *
 * - `granted`: tickets granted this page life whose ledger entry no write or conversion has resolved yet.
 * - `inFlight`: the tickets whose run is going on now, with the callback that stops it.
 *
 * Value imports are `./scheduleState` and `./scheduleLedger` only: the restore step reaches this module, and it must not pull in
 * the store layers, the database or the model list. The platform module is loaded on demand.
 */

export type ScheduleClaimTicket = { readonly id: string, readonly slot: string, readonly slotAt: number, readonly owner: ScheduleOwner }
export type StrandedClaimListener = (reports: ScheduleOutcomeReport[]) => void
type Abort = ((cause: ScheduleAbortCause) => void) | undefined

const granted = new Map<string, ScheduleClaimTicket>()
const inFlight = new Map<string, { abort: Abort }>()
let listener: StrandedClaimListener | null = null
let owner: Promise<ScheduleOwner> | null = null

export function ticketKey(ticket: { id: string, slot: string, slotAt: number }): string {
    return claimKey(ticket.id, ticket.slot, ticket.slotAt)
}

export function recordGrant(ticket: ScheduleClaimTicket, live: boolean, abort: Abort): void {
    const key = ticketKey(ticket)
    granted.set(key, ticket)
    if (live) {
        inFlight.set(key, { abort })
    }
}

export function dropGranted(key: string): void {
    granted.delete(key)
}

export function isInFlight(key: string): boolean {
    return inFlight.has(key)
}

export function leaveInFlight(key: string): void {
    inFlight.delete(key)
}

/**
 * Stops every run in flight because a restore replaces the profile. Synchronous: it reaches the runs registered before the seal
 * and nothing else. A callback that throws is logged and does not stop the others.
 */
export function abortScheduledRunsForRestore(): void {
    for (const run of [...inFlight.values()]) {
        try {
            run.abort?.('restore')
        } catch (error) {
            console.error('Schedules: A scheduled run did not stop for the restore:', error)
        }
    }
}

export function setStrandedClaimListener(next: StrandedClaimListener | null): void {
    listener = next
}

function deliver(reports: ScheduleOutcomeReport[]): void {
    if (reports.length === 0 || listener === null) {
        return
    }
    try {
        listener(reports)
    } catch (error) {
        console.error('Schedules: The stranded-claim listener failed:', error)
    }
}

/**
 * Records `failed: interrupted` for every granted claim whose run is not going on, exactly once each: a candidate still
 * `claimed` with the same slot, instant and owner is converted; one that is no longer is resolved and forgotten. Nothing is
 * read when every granted claim is in flight. A step that meets a seal writes nothing and keeps its candidates for the next
 * release. Never rejects.
 */
export async function convertStrandedClaims(): Promise<void> {
    const candidates = [...granted].filter(([key]) => !inFlight.has(key))
    if (candidates.length === 0) {
        return
    }
    const reports: ScheduleOutcomeReport[] = []
    const settled: string[] = []
    await updateScheduleState<'done' | 'kept'>((view, sealedNow) => {
        if (sealedNow) {
            return { next: null, result: 'kept' }
        }
        const ledger = ledgerOf(view)
        if (ledger === null) {
            return { next: null, result: 'kept' }
        }
        const nextLedger = copyRecord(ledger)
        let changed = false
        for (const [key, ticket] of candidates) {
            if (inFlight.has(key)) {
                continue
            }
            const raw = ledger === undefined ? undefined : ownMember(ledger, ticket.id)
            const read = readRunEntry(raw)
            if (raw !== undefined && read.kind === 'opaque') {
                continue
            }
            if (read.kind === 'run' && isRecord(raw) && read.entry.state === 'claimed' && read.entry.slot === ticket.slot
                && read.entry.slotAt === ticket.slotAt && ownersEqual(read.entry.owner, ticket.owner)) {
                const at = Date.now()
                setMember(nextLedger, ticket.id, interruptedRecord(raw, at))
                reports.push(interruptedReport(ticket.id, read.entry, at))
                changed = true
            }
            settled.push(key)
        }
        if (changed) {
            setMember(view, 'ledger', nextLedger)
        }
        return { next: changed ? view : null, result: 'done' }
    }, { sealed: 'kept', unsupported: 'kept', unreadable: 'kept', failed: 'kept' }, (result) => {
        if (result === 'done') {
            for (const key of settled) {
                granted.delete(key)
            }
            deliver(reports)
        }
        return result
    })
}

function randomHex(): string {
    const bytes = crypto.getRandomValues(new Uint8Array(16))
    return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
}

/**
 * This page life's owner: the host kind, one random incarnation per page load and one random instance. The host comes from the
 * transport (Android page, desktop page, or the Node server page) and is loaded on demand because the transport module needs the
 * Tauri plugins at load.
 */
export function pageScheduleOwner(): Promise<ScheduleOwner> {
    owner ??= (async (): Promise<ScheduleOwner> => {
        const { transportKind } = await import('src/ts/storage/tauriByteTransport')
        const kind = transportKind()
        const host = kind === 'android' ? 'page' : kind === 'desktop' ? 'desktop' : 'node'
        return { host, incarnation: randomHex(), instance: randomHex() }
    })()
    return owner
}

/** Forgets every ticket, the listener and the owner between tests. */
export function resetScheduleClaimsForTests(): void {
    granted.clear()
    inFlight.clear()
    listener = null
    owner = null
}
