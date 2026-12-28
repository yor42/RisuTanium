import { isArmed } from './scheduleArmHash'
import {
    dropGranted, isInFlight, leaveInFlight, recordGrant, ticketKey, type ScheduleClaimTicket,
} from './scheduleClaimRegistry'
import {
    BY_YOU_REASON, capLeft, capReached, capsOf, claimKey, classifyClaim, copyRecord, dayOf, dayRecord, interruptedRecord, interruptedReport, isDoneByYou, isMarked, isRecord, isReportable,
    isRunNowOutcome, ledgerOf, localDayKey, outcomeReport, ownMember, ownerRecord, ownersEqual, readRunEntry, rollDay, setMember,
    type ScheduleAbortCause, type ScheduleCaps, type ScheduleOutcomeReport, type ScheduleOwner, type ScheduleRunEntry,
} from './scheduleLedger'
import { SCHEDULE_GRACE_MS } from './scheduleGrace'
import { armAuthOf, removeMatchingStopMark, updateScheduleState, type ScheduleArmAuth, type ScheduleStateRefusals } from './scheduleState'

/**
 * The claim behind the scheduled-run runner, as a port. `createStateFileClaimPort` implements it over the device state file: each
 * operation is one locked step of the state chain (`updateScheduleState`), the grant is durable before `claim` answers, and a
 * seal set by the restore clear is honoured at the start of the step, after the read, and for `claim` and `noteAttempt` also after the write.
 *
 * Every write copies the stored `ledger` and the stored entry and sets only the members it changes, so a reminder's entry and a
 * member this build does not know stay as stored. A `ledger` that is not an object, an entry that is not a run entry and a `day`
 * that is not readable are refused and kept. A refusal decided before the write writes and reports nothing; the post-write
 * `sealed` answer of `claim` and `noteAttempt` and the `cap-tokens` answer keep what they wrote and return its reports.
 *
 * Day tokens: each amount is the tokens of exactly one attempt, added to `day` in the same write as the ledger change after
 * rolling `day` to the calendar day of the write. `noteAttempt(n)` carries attempt n-1's tokens; `settle` carries the tokens of
 * the attempt no `noteAttempt` has carried (zero after a `noteAttempt` that wrote its tokens and then refused). A run that
 * succeeds on its first attempt is counted by its `settle`. A sealed, unowned or refused `settle` adds nothing, and a conversion
 * never adds tokens.
 */

export type ScheduleStateRefusal = 'sealed' | 'unsupported' | 'unreadable' | 'failed'
export type ClaimRefusal = ScheduleStateRefusal
    | 'switch-off' | 'unarmed' | 'before-arm' | 'future' | 'resolved' | 'busy' | 'foreign' | 'late' | 'day-unreadable' | 'cap-runs' | 'cap-tokens'
export type ScheduleClaimResult =
    /** tokensLeft: the day's tokens left at the claim (the cap less the day's count, null with no cap); memory only, never stored. Absent on a port that cannot say. */
    | { ok: true, ticket: ScheduleClaimTicket, reports: ScheduleOutcomeReport[], tokensLeft?: number | null }
    | { ok: false, reason: ClaimRefusal, reports: ScheduleOutcomeReport[] }
export type NoteAttemptResult =
    | { ok: true }
    | { ok: false, reason: ScheduleStateRefusal | 'stale' | 'day-unreadable' | 'cap-tokens' }
    /** The host's claim row carries a cancel mark; `cause` is its fixed code (`restore` for a restore). */
    | { ok: false, reason: 'cancelled', cause: string }
export type SettleDecision = { state: 'done' | 'failed' | 'skipped' | 'missed', reason?: string, tokens: number }
export type SettleResult = { ok: true } | { ok: false, reason: ScheduleStateRefusal | 'unowned' | 'declined' }
export type OutcomeRefusal = ScheduleStateRefusal | 'switch-off' | 'resolved' | 'busy' | 'foreign'
export type ScheduleOutcomeResult =
    | { ok: true, reports: ScheduleOutcomeReport[] }
    | { ok: false, reason: OutcomeRefusal, reports: ScheduleOutcomeReport[] }
export type ResolveAbandonedResult = { ok: true, reports: ScheduleOutcomeReport[] } | { ok: false, reason: ScheduleStateRefusal }
/** The slot Run now resolves and the outcome it must still find there; `reason` is null for an outcome with none. */
export type ResolveByYouArgs = { id: string, slot: string, slotAt: number, state: 'missed' | 'skipped', reason: string | null }
export type ResolveByYouRefusal = ScheduleStateRefusal | 'not-offered' | 'absent' | 'resolved' | 'changed' | 'busy' | 'foreign'
export type ResolveByYouResult = { ok: true, already: boolean } | { ok: false, reason: ResolveByYouRefusal }
/** A run the host stored as done whose reply turned out to have failed; `at` is the instant of the host's row. */
export type HostFailedRun = { id: string, slot: string, slotAt: number, at: number }
/** `wrote` is true when the ledger changed; `reports` are the ones the ledger does not hold, to be told best effort. */
export type HostFailureResult = { ok: true, wrote: boolean, reports: ScheduleOutcomeReport[] } | { ok: false, reason: ScheduleStateRefusal }
export type ScheduleCapsRead = { ok: true, caps: ScheduleCaps } | { ok: false, reason: ScheduleStateRefusal }
export type DayChargeResult =
    | { ok: true, tokensLeft: number | null }
    | { ok: false, reason: ScheduleStateRefusal | 'day-unreadable' | 'cap-tokens' }
/** What one requested item looks like in the state file: its arm when it confirms the given hash, and its ledger entry (`'opaque'` when it is not a run entry). */
export type ScheduleRunView = { arm: { at: number, auth?: ScheduleArmAuth } | null, entry: ScheduleRunEntry | 'opaque' | null }
export type ScheduleSnapshotRead =
    | { ok: true, switchOn: boolean, caps: ScheduleCaps, views: Map<string, ScheduleRunView> }
    | { ok: false, reason: ScheduleStateRefusal }

export interface ScheduleClaimPort {
    claim(args: { id: string, slot: string, slotAt: number, armHash: string | null, abort?: (cause: ScheduleAbortCause) => void }): Promise<ScheduleClaimResult>
    noteAttempt(ticket: ScheduleClaimTicket, n: number, usedTokens: number): Promise<NoteAttemptResult>
    /** `decide` runs synchronously right after the read, with whether a seal stands and whether the ticket still owns its entry. */
    settle(ticket: ScheduleClaimTicket, decide: (state: { sealed: boolean, owned: boolean }) => SettleDecision | null): Promise<SettleResult>
    recordOutcome(args: { id: string, slot: string, slotAt: number, state: 'skipped' | 'missed', reason: string }): Promise<ScheduleOutcomeResult>
    resolveAbandonedClaims(): Promise<ResolveAbandonedResult>
    /**
     * Marks the newest entry of `id` done by you (`done`, reason `by-you`) when it still is the missed or skipped outcome of that
     * slot, in one step. Only `runNow` calls it, after the person's message is stored, and it guards that the id is a readable run;
     * the port itself accepts any valid id. It keeps `prior`, writes no `day` counter and reads neither the switch nor the arm.
     */
    resolveByYou(args: ResolveByYouArgs): Promise<ResolveByYouResult>
    caps(): Promise<ScheduleCapsRead>
    /**
     * One read-only step: the switch, the caps and the view of each requested item. Only the requested ids are read, so another
     * action's entry never crosses the port. It is advisory: every write decision is made again inside the operation that writes.
     */
    snapshot(items: readonly { id: string, armHash: string | null }[]): Promise<ScheduleSnapshotRead>
}

export type ScheduleClaimPortOptions = { now: () => number, owner: ScheduleOwner, graceMs?: number }

const DEFAULT_GRACE_MS = SCHEDULE_GRACE_MS

type Stranded = { key: string, raw: Record<string, unknown>, entry: ScheduleRunEntry }
type SlotLook =
    | { ok: false, reason: 'unreadable' | 'resolved' | 'busy' | 'foreign' }
    | { ok: true, ledger: Record<string, unknown> | undefined, raw: Record<string, unknown> | undefined, stranded: Stranded | null }

export function stateRefusals<T>(make: (reason: ScheduleStateRefusal) => T): ScheduleStateRefusals<T> {
    return { sealed: make('sealed'), unsupported: make('unsupported'), unreadable: make('unreadable'), failed: make('failed') }
}

/** The ledger rules shared by `claim` and `recordOutcome`: what the stored entry of `id` allows for a slot at `slotAt`. */
function lookSlot(view: Record<string, unknown>, id: string, slotAt: number, current: ScheduleOwner): SlotLook {
    const ledger = ledgerOf(view)
    if (ledger === null) {
        return { ok: false, reason: 'unreadable' }
    }
    const raw = ledger === undefined ? undefined : ownMember(ledger, id)
    if (raw === undefined) {
        return { ok: true, ledger, raw: undefined, stranded: null }
    }
    const read = readRunEntry(raw)
    if (read.kind === 'opaque' || !isRecord(raw)) {
        return { ok: false, reason: 'unreadable' }
    }
    if (slotAt <= read.entry.slotAt) {
        return { ok: false, reason: 'resolved' }
    }
    if (read.entry.state !== 'claimed') {
        return { ok: true, ledger, raw, stranded: null }
    }
    const key = claimKey(id, read.entry.slot, read.entry.slotAt)
    const kind = classifyClaim(read.entry.owner, current, isInFlight(key))
    if (kind === 'own-live') {
        return { ok: false, reason: 'busy' }
    }
    if (kind === 'pending-instance' || kind === 'other-host') {
        return { ok: false, reason: 'foreign' }
    }
    return { ok: true, ledger, raw, stranded: { key, raw, entry: read.entry } }
}

/** The report of a stored `prior`, when it is an outcome nobody has been told about yet; null otherwise. */
function unshownPrior(id: string, raw: Record<string, unknown>): ScheduleOutcomeReport | null {
    const stored = ownMember(raw, 'prior')
    const read = readRunEntry(stored)
    return read.kind === 'run' && isReportable(read.entry.state) && !isMarked(stored) ? outcomeReport(id, read.entry) : null
}

/**
 * The entry written over `look.raw`: a copy with `members` set, `drop` removed and the shown mark always removed, since the
 * mark belongs to the outcome it was set for. The outcome it replaces is kept as `prior` (without its own `prior`) while nobody
 * has been told about it: a stranded claim becomes `failed: interrupted`, and an unshown `failed`, `skipped` or `missed`
 * entry is kept as stored. An earlier unshown `prior` that this pushes out is returned in `reports`; a shown one is dropped
 * silently, and an entry that stays is copied with its own `prior`.
 */
function newEntry(
    id: string, look: Extract<SlotLook, { ok: true }>, at: number, members: Record<string, unknown>, drop: string[], reports: ScheduleOutcomeReport[],
): Record<string, unknown> {
    const out = copyRecord(look.raw)
    for (const name of drop) {
        delete out[name]
    }
    delete out.reported
    for (const name of Object.keys(members)) {
        setMember(out, name, members[name])
    }
    if (look.stranded !== null) {
        const earlier = unshownPrior(id, look.stranded.raw)
        if (earlier !== null) {
            reports.push(earlier)
        }
        const converted = interruptedRecord(look.stranded.raw, at)
        delete converted.prior
        setMember(out, 'prior', converted)
        reports.push(interruptedReport(id, look.stranded.entry, at))
    } else if (look.raw !== undefined) {
        const read = readRunEntry(look.raw)
        if (read.kind === 'run' && isReportable(read.entry.state) && !isMarked(look.raw)) {
            const earlier = unshownPrior(id, look.raw)
            if (earlier !== null) {
                reports.push(earlier)
            }
            const moved = copyRecord(look.raw)
            delete moved.prior
            setMember(out, 'prior', moved)
        }
    }
    return out
}

function withLedgerEntry(view: Record<string, unknown>, ledger: Record<string, unknown> | undefined, id: string, entry: Record<string, unknown>): void {
    const next = copyRecord(ledger)
    setMember(next, id, entry)
    setMember(view, 'ledger', next)
}

/** The own `claimed` entry of `ticket` in the stored ledger, or null when this ticket no longer owns it. */
function ownedEntry(view: Record<string, unknown>, ticket: ScheduleClaimTicket): { raw: Record<string, unknown>, entry: ScheduleRunEntry } | null {
    const ledger = ledgerOf(view)
    const raw = ledger ? ownMember(ledger, ticket.id) : undefined
    const read = readRunEntry(raw)
    if (read.kind !== 'run' || !isRecord(raw) || read.entry.state !== 'claimed' || read.entry.slot !== ticket.slot
        || read.entry.slotAt !== ticket.slotAt || !ownersEqual(read.entry.owner, ticket.owner)) {
        return null
    }
    return { raw, entry: read.entry }
}

function usedOf(tokens: number): number {
    return Number.isFinite(tokens) && tokens > 0 ? tokens : 0
}

/**
 * The state-file side of `resolveByYou`, one step of the state chain. The entry is checked in this order and only the last check
 * writes: a reason the ruling does not offer, a seal, an unreadable ledger or entry, a newer slot on the entry (`resolved`, which
 * includes a target already moved to `prior`), an older or other slot (`absent`), a slot already done by you (`already`, no
 * write), a live claim (`busy`) and an entry whose state or reason differs from the target's (`changed`). The write copies the
 * stored entry, sets the new state, reason and time and drops the shown mark; `prior` and every other member stay. It never
 * rebuilds the entry as a new outcome (that would move the missed entry to `prior` and report it again), and it writes no `day`
 * counter, so a switch that is off and a spent cap do not matter. Only `runNow` calls it.
 */
export async function resolveByYouInStateFile(args: ResolveByYouArgs, now: () => number): Promise<ResolveByYouResult> {
    const { id, slot, slotAt, state, reason } = args
    if (!isRunNowOutcome(state, reason)) {
        return { ok: false, reason: 'not-offered' }
    }
    const refuse = (why: ResolveByYouRefusal): { next: null, result: ResolveByYouResult } => ({ next: null, result: { ok: false, reason: why } })
    return await updateScheduleState<ResolveByYouResult>((view, sealedNow) => {
        if (sealedNow) {
            return refuse('sealed')
        }
        const ledger = ledgerOf(view)
        if (ledger === null) {
            return refuse('unreadable')
        }
        const raw = ledger === undefined ? undefined : ownMember(ledger, id)
        if (raw === undefined) {
            return refuse('absent')
        }
        const read = readRunEntry(raw)
        if (read.kind === 'opaque' || !isRecord(raw)) {
            return refuse('unreadable')
        }
        const entry = read.entry
        if (entry.slotAt > slotAt) {
            return refuse('resolved')
        }
        if (entry.slotAt < slotAt || entry.slot !== slot) {
            return refuse('absent')
        }
        if (isDoneByYou(entry)) {
            return { next: null, result: { ok: true, already: true } }
        }
        if (entry.state === 'claimed') {
            return refuse('busy')
        }
        if (entry.state !== state || (entry.reason ?? null) !== reason) {
            return refuse('changed')
        }
        const done = copyRecord(raw)
        delete done.reported
        setMember(done, 'state', 'done')
        setMember(done, 'reason', BY_YOU_REASON)
        setMember(done, 'at', now())
        withLedgerEntry(view, ledger, id, done)
        return { next: view, result: { ok: true, already: false } }
    }, stateRefusals((why) => ({ ok: false, reason: why })))
}

/**
 * The day tokens of a run that goes on after an answer. Its ledger entry is already settled, and a later slot may own it, so
 * only `day` is written: rolled to the day of the write, with `tokens` added. The run is not counted again. It answers the
 * tokens left, or `cap-tokens` (kept written) when none are.
 *
 * With `last` the Stop mark of this slot is removed too, also when the run stopped to ask again. An earlier call leaves it, or
 * a Stop pressed before the first request would be lost.
 */
export async function chargeScheduleDay(
    ticket: { id: string, slot: string, slotAt: number }, tokens: number, last: boolean, now: () => number = () => Date.now(),
): Promise<DayChargeResult> {
    return await updateScheduleState<DayChargeResult>((view, sealedNow) => {
        if (sealedNow) {
            return { next: null, result: { ok: false, reason: 'sealed' } }
        }
        const marks = view.cancels
        if (last) {
            removeMatchingStopMark(view, ticket.id, ticket.slot, ticket.slotAt)
        }
        const dayRead = dayOf(view.day)
        if (dayRead.kind === 'unreadable') {
            return { next: view.cancels === marks ? null : view, result: { ok: false, reason: 'day-unreadable' } }
        }
        const rolled = rollDay(dayRead, localDayKey(now()))
        rolled.tokens += usedOf(tokens)
        setMember(view, 'day', dayRecord(view.day, rolled))
        const tokensLeft = capLeft(rolled.tokens, capsOf(view.caps).tokensPerDay)
        return { next: view, result: tokensLeft === null || tokensLeft > 0 ? { ok: true, tokensLeft } : { ok: false, reason: 'cap-tokens' } }
    }, stateRefusals((reason) => ({ ok: false, reason })), (result, sealedAfterWrite) => {
        return result.ok && sealedAfterWrite ? { ok: false, reason: 'sealed' } : result
    })
}

/**
 * Records that a run the host stored as done has failed, in one step of the state chain, because the host has no operation that
 * changes its row. An outcome already stored, in the entry or its `prior`, is left with its shown mark. A newer slot, or the
 * same slot with another state or time, is never overwritten: the report is handed back instead. An older claim is kept as an
 * interrupted `prior`. It reads neither the switch nor the arm and writes no `day` counter: the run has already happened.
 */
export async function recordHostFailureInStateFile(run: HostFailedRun): Promise<HostFailureResult> {
    const { id, slot, slotAt, at } = run
    const report: ScheduleOutcomeReport = { id, slot, slotAt, state: 'failed', reason: 'request failed', at }
    const same = (stored: unknown): boolean => {
        const read = readRunEntry(stored)
        return read.kind === 'run' && read.entry.slot === slot && read.entry.slotAt === slotAt && read.entry.state === 'failed' && read.entry.at === at
    }
    const refuse = (reason: ScheduleStateRefusal): { next: null, result: HostFailureResult } => ({ next: null, result: { ok: false, reason } })
    return await updateScheduleState<HostFailureResult>((view, sealedNow) => {
        if (sealedNow) {
            return refuse('sealed')
        }
        const ledger = ledgerOf(view)
        if (ledger === null) {
            return refuse('unreadable')
        }
        const raw = ledger === undefined ? undefined : ownMember(ledger, id)
        let stranded: Stranded | null = null
        if (raw !== undefined) {
            const read = readRunEntry(raw)
            if (read.kind === 'opaque' || !isRecord(raw)) {
                return refuse('unreadable')
            }
            if (same(raw) || same(ownMember(raw, 'prior'))) {
                return { next: null, result: { ok: true, wrote: false, reports: [] } }
            }
            if (read.entry.slotAt >= slotAt) {
                return { next: null, result: { ok: true, wrote: false, reports: [report] } }
            }
            if (read.entry.state === 'claimed') {
                stranded = { key: claimKey(id, read.entry.slot, read.entry.slotAt), raw, entry: read.entry }
            }
        }
        const reports: ScheduleOutcomeReport[] = []
        const look = { ok: true as const, ledger, raw: isRecord(raw) ? raw : undefined, stranded }
        const entry = newEntry(id, look, at, { slot, slotAt, state: 'failed', reason: 'request failed', at }, ['owner', 'attempts'], reports)
        withLedgerEntry(view, ledger, id, entry)
        return { next: view, result: { ok: true, wrote: true, reports } }
    }, stateRefusals((reason) => ({ ok: false, reason })))
}

export function createStateFileClaimPort(options: ScheduleClaimPortOptions): ScheduleClaimPort {
    const { now, owner } = options
    const graceMs = options.graceMs ?? DEFAULT_GRACE_MS

    return {
        async claim(args) {
            const { id, slot, slotAt, armHash, abort } = args
            const dropped: string[] = []
            const refuse = (reason: ClaimRefusal): { next: null, result: ScheduleClaimResult } => ({ next: null, result: { ok: false, reason, reports: [] } })
            return await updateScheduleState<ScheduleClaimResult>((view, sealedNow) => {
                // The step may run again on a fresh read (the Node server file): what it collected before is stale.
                dropped.length = 0
                if (sealedNow) {
                    return refuse('sealed')
                }
                const switchOn = isRecord(view.runs) && view.runs.on === true
                if (!switchOn) {
                    return refuse('switch-off')
                }
                const arm = isRecord(view.arms) ? ownMember(view.arms, id) : undefined
                if (!isArmed(arm, armHash)) {
                    return refuse('unarmed')
                }
                if (slotAt < arm.at) {
                    return refuse('before-arm')
                }
                const at = now()
                if (slotAt > at) {
                    return refuse('future')
                }
                const look = lookSlot(view, id, slotAt, owner)
                if (look.ok === false) {
                    return refuse(look.reason)
                }
                if (at > slotAt + graceMs) {
                    return refuse('late')
                }
                const dayRead = dayOf(view.day)
                if (dayRead.kind === 'unreadable') {
                    return refuse('day-unreadable')
                }
                const rolled = rollDay(dayRead, localDayKey(at))
                const caps = capsOf(view.caps)
                if (capReached(rolled.runs, caps.runsPerDay)) {
                    return refuse('cap-runs')
                }
                if (capReached(rolled.tokens, caps.tokensPerDay)) {
                    return refuse('cap-tokens')
                }
                const reports: ScheduleOutcomeReport[] = []
                const entry = newEntry(id, look, at, { slot, slotAt, state: 'claimed', at, owner: ownerRecord(owner), attempts: 1 }, ['reason'], reports)
                withLedgerEntry(view, look.ledger, id, entry)
                setMember(view, 'day', dayRecord(view.day, { ...rolled, runs: rolled.runs + 1 }))
                if (look.stranded !== null) {
                    dropped.push(look.stranded.key)
                }
                return { next: view, result: { ok: true, ticket: { id, slot, slotAt, owner: { ...owner } }, reports, tokensLeft: capLeft(rolled.tokens, caps.tokensPerDay) } }
            }, stateRefusals((reason) => ({ ok: false, reason, reports: [] })), (result, sealedAfterWrite) => {
                if (!result.ok) {
                    return result
                }
                for (const key of dropped) {
                    dropGranted(key)
                }
                recordGrant(result.ticket, !sealedAfterWrite, abort)
                return sealedAfterWrite ? { ok: false, reason: 'sealed', reports: result.reports } : result
            }, undefined, (result) => result.reports)
        },

        async noteAttempt(ticket, n, usedTokens) {
            const refuse = (reason: 'stale' | 'day-unreadable' | 'sealed'): { next: null, result: NoteAttemptResult } => ({ next: null, result: { ok: false, reason } })
            return await updateScheduleState<NoteAttemptResult>((view, sealedNow) => {
                if (sealedNow) {
                    return refuse('sealed')
                }
                const owned = ownedEntry(view, ticket)
                if (owned === null || owned.entry.attempts === undefined || n !== owned.entry.attempts + 1) {
                    return refuse('stale')
                }
                const dayRead = dayOf(view.day)
                if (dayRead.kind === 'unreadable') {
                    return refuse('day-unreadable')
                }
                const at = now()
                const rolled = rollDay(dayRead, localDayKey(at))
                rolled.tokens += usedOf(usedTokens)
                setMember(view, 'day', dayRecord(view.day, rolled))
                if (capReached(rolled.tokens, capsOf(view.caps).tokensPerDay)) {
                    return { next: view, result: { ok: false, reason: 'cap-tokens' } }
                }
                withLedgerEntry(view, ledgerOf(view) ?? undefined, ticket.id, newEntryAttempts(owned.raw, n))
                return { next: view, result: { ok: true } }
            }, stateRefusals((reason) => ({ ok: false, reason })), (result, sealedAfterWrite) => {
                return result.ok && sealedAfterWrite ? { ok: false, reason: 'sealed' } : result
            })
        },

        async settle(ticket, decide) {
            const key = ticketKey(ticket)
            const refuse = (reason: 'sealed' | 'unowned' | 'declined'): { next: null, result: SettleResult } => ({ next: null, result: { ok: false, reason } })
            return await updateScheduleState<SettleResult>((view, sealedNow) => {
                const owned = ownedEntry(view, ticket)
                const verdict = decide({ sealed: sealedNow, owned: owned !== null })
                if (sealedNow) {
                    return refuse('sealed')
                }
                if (owned === null) {
                    return refuse('unowned')
                }
                if (verdict === null) {
                    return refuse('declined')
                }
                const at = now()
                const done = copyRecord(owned.raw)
                delete done.reported
                setMember(done, 'state', verdict.state)
                if (verdict.reason === undefined) {
                    delete done.reason
                } else {
                    setMember(done, 'reason', verdict.reason)
                }
                setMember(done, 'at', at)
                withLedgerEntry(view, ledgerOf(view) ?? undefined, ticket.id, done)
                removeMatchingStopMark(view, ticket.id, ticket.slot, ticket.slotAt)
                const dayRead = dayOf(view.day)
                if (dayRead.kind !== 'unreadable') {
                    const rolled = rollDay(dayRead, localDayKey(at))
                    rolled.tokens += usedOf(verdict.tokens)
                    setMember(view, 'day', dayRecord(view.day, rolled))
                }
                return { next: view, result: { ok: true } }
            }, stateRefusals((reason) => ({ ok: false, reason })), (result) => {
                if (result.ok) {
                    dropGranted(key)
                }
                return result
            }, () => leaveInFlight(key))
        },

        async recordOutcome(args) {
            const { id, slot, slotAt, state, reason } = args
            const dropped: string[] = []
            const refuse = (why: OutcomeRefusal): { next: null, result: ScheduleOutcomeResult } => ({ next: null, result: { ok: false, reason: why, reports: [] } })
            return await updateScheduleState<ScheduleOutcomeResult>((view, sealedNow) => {
                dropped.length = 0
                if (sealedNow) {
                    return refuse('sealed')
                }
                if (!(isRecord(view.runs) && view.runs.on === true)) {
                    return refuse('switch-off')
                }
                const look = lookSlot(view, id, slotAt, owner)
                if (look.ok === false) {
                    return refuse(look.reason)
                }
                const at = now()
                const reports: ScheduleOutcomeReport[] = []
                const entry = newEntry(id, look, at, { slot, slotAt, state, reason, at }, ['owner', 'attempts'], reports)
                withLedgerEntry(view, look.ledger, id, entry)
                if (look.stranded !== null) {
                    dropped.push(look.stranded.key)
                }
                return { next: view, result: { ok: true, reports } }
            }, stateRefusals((why) => ({ ok: false, reason: why, reports: [] })), (result) => {
                if (result.ok) {
                    for (const key of dropped) {
                        dropGranted(key)
                    }
                }
                return result
            }, undefined, (result) => (result.ok ? result.reports : []))
        },

        async resolveAbandonedClaims() {
            const settled: string[] = []
            return await updateScheduleState<ResolveAbandonedResult>((view, sealedNow) => {
                settled.length = 0
                if (sealedNow) {
                    return { next: null, result: { ok: false, reason: 'sealed' } }
                }
                const ledger = ledgerOf(view)
                if (ledger === undefined) {
                    return { next: null, result: { ok: true, reports: [] } }
                }
                if (ledger === null) {
                    return { next: null, result: { ok: false, reason: 'unreadable' } }
                }
                const next = copyRecord(ledger)
                const reports: ScheduleOutcomeReport[] = []
                const at = now()
                for (const id of Object.keys(ledger)) {
                    const raw = ledger[id]
                    const read = readRunEntry(raw)
                    if (read.kind !== 'run' || !isRecord(raw) || read.entry.state !== 'claimed') {
                        continue
                    }
                    const key = claimKey(id, read.entry.slot, read.entry.slotAt)
                    const kind = classifyClaim(read.entry.owner, owner, isInFlight(key))
                    if (kind === 'abandoned' || kind === 'own-stranded') {
                        setMember(next, id, interruptedRecord(raw, at))
                        reports.push(interruptedReport(id, read.entry, at))
                        removeMatchingStopMark(view, id, read.entry.slot, read.entry.slotAt)
                        settled.push(key)
                    }
                }
                if (reports.length === 0) {
                    return { next: null, result: { ok: true, reports } }
                }
                setMember(view, 'ledger', next)
                return { next: view, result: { ok: true, reports } }
            }, stateRefusals((reason) => ({ ok: false, reason })), (result) => {
                if (result.ok) {
                    for (const key of settled) {
                        dropGranted(key)
                    }
                }
                return result
            })
        },

        async resolveByYou(args) {
            return await resolveByYouInStateFile(args, now)
        },

        async caps() {
            return await updateScheduleState<ScheduleCapsRead>(
                (view) => ({ next: null, result: { ok: true, caps: capsOf(view.caps) } }),
                stateRefusals((reason) => ({ ok: false, reason })),
            )
        },

        async snapshot(items) {
            return await snapshotInStateFile(items)
        },
    }
}

/** The state-file port's `snapshot`: one read-only step over the state doc, the switch, the limits and the requested views. */
export async function snapshotInStateFile(items: readonly { id: string, armHash: string | null }[]): Promise<ScheduleSnapshotRead> {
    return await updateScheduleState<ScheduleSnapshotRead>((view) => {
        const views = stateFileRunViews(view, items)
        return { next: null, result: { ok: true, switchOn: isRecord(view.runs) && view.runs.on === true, caps: capsOf(view.caps), views } }
    }, stateRefusals((reason) => ({ ok: false, reason })))
}

/**
 * The view of each requested item in a state-file view: its arm when it confirms the given hash and its ledger entry. The
 * state-file port answers `snapshot` with it, and the native port takes its arm and ledger side from it.
 */
export function stateFileRunViews(view: Record<string, unknown>, items: readonly { id: string, armHash: string | null }[]): Map<string, ScheduleRunView> {
    const ledger = ledgerOf(view)
    const views = new Map<string, ScheduleRunView>()
    for (const { id, armHash } of items) {
        const arm = isRecord(view.arms) ? ownMember(view.arms, id) : undefined
        let entry: ScheduleRunView['entry'] = null
        if (ledger === null) {
            entry = 'opaque'
        } else if (ledger !== undefined) {
            const raw = ownMember(ledger, id)
            if (raw !== undefined) {
                const read = readRunEntry(raw)
                entry = read.kind === 'run' ? read.entry : 'opaque'
            }
        }
        const auth = isArmed(arm, armHash) ? armAuthOf(arm) : null
        views.set(id, { arm: isArmed(arm, armHash) ? (auth !== null && auth.tools ? { at: arm.at, auth } : { at: arm.at }) : null, entry })
    }
    return views
}

function newEntryAttempts(raw: Record<string, unknown>, attempts: number): Record<string, unknown> {
    const out = copyRecord(raw)
    setMember(out, 'attempts', attempts)
    return out
}
