import {
    schedClaim, schedClaimState, schedNoteAttempt, schedRecordOutcome, schedResolveAbandoned, schedResolveByYou, schedSettle, schedSnapshot,
    type SchedAnswer,
} from 'src/ts/android/schedHost'
import {
    resolveByYouInStateFile, stateFileRunViews, stateRefusals,
    type ClaimRefusal, type NoteAttemptResult, type OutcomeRefusal, type ResolveAbandonedResult, type ResolveByYouRefusal, type ResolveByYouResult,
    type ScheduleCapsRead, type ScheduleClaimPort,
    type ScheduleClaimResult, type ScheduleOutcomeResult, type ScheduleRunView, type ScheduleSnapshotRead, type ScheduleStateRefusal, type SettleResult,
} from './scheduleClaimPort'
import { leaveInFlight, dropGranted, recordGrant, ticketKey, type ScheduleClaimTicket } from './scheduleClaimRegistry'
import {
    capsOf, isReportable, isRunNowOutcome, readRunEntry, type ScheduleAbortCause, type ScheduleOutcomeReport, type ScheduleOwner, type ScheduleRunEntry, type ScheduleRunState,
} from './scheduleLedger'
import { scheduleStateSealed, updateScheduleState } from './scheduleState'

/**
 * The claim behind the scheduled-run runner when the host owns the claims (the host probe answered `open`): each operation is a
 * bridge call. The host's `claimKey` is stored with the ticket and never derived. A refusal code of the host is mapped to the
 * port's own refusal; a call that got no reply is `failed`.
 *
 * `snapshot` is the one place the state file is read: a view's `arm` comes from the state file, never from the host. The host's
 * `armAt` is set only when a due entry with the same hash exists, so it cannot tell "unarmed" from "entry owed" (the arm is
 * confirmed on the state file, the entry is not written yet). With the arm from the state file, an owed id is claimed, answered
 * `unarmed` and left due; an unarmed id is recorded `needs-confirmation` natively. The view's ledger entry is the newer of the
 * host's newest row and the state file's entry, so an occurrence the page ran before the flip is not due again.
 *
 * Reports only, never an acknowledgement: `recordOutcome`, `snapshot` and `resolveAbandonedClaims` leave every acknowledgement to
 * the intake.
 */

export type NativeClaimPortOptions = { owner: ScheduleOwner, pollMs?: number, now?: () => number }
/** The port plus the conversion of one stranded claim, which the registry's converter seam calls. */
export type NativeClaimPort = ScheduleClaimPort & { convertStranded(ticket: ScheduleClaimTicket): Promise<boolean> }

const CLAIM_POLL_MS = 2000
const UNREADABLE_CODES: ReadonlySet<string> = new Set(['install-lost', 'due-unreadable', 'due-newer', 'due-mismatched', 'claims-unreadable'])
const CLAIM_CODES: ReadonlySet<string> = new Set(['switch-off', 'unarmed', 'before-arm', 'future', 'resolved', 'late', 'day-unreadable', 'cap-runs', 'cap-tokens', 'busy'])
const OUTCOME_CODES: ReadonlySet<string> = new Set(['switch-off', 'resolved', 'busy'])
const BY_YOU_CODES: ReadonlySet<string> = new Set(['resolved', 'changed', 'busy'])
const RUN_STATES: readonly string[] = ['claimed', 'done', 'failed', 'skipped', 'missed']

function claimRefusal(answer: Exclude<SchedAnswer<unknown>, { kind: 'ok' }>): ClaimRefusal {
    if (answer.kind !== 'refused') {
        return 'failed'
    }
    if (answer.code === 'not-owned') {
        return 'foreign'
    }
    if (UNREADABLE_CODES.has(answer.code)) {
        return 'unreadable'
    }
    return CLAIM_CODES.has(answer.code) ? answer.code as ClaimRefusal : 'failed'
}

function stateRefusal(answer: Exclude<SchedAnswer<unknown>, { kind: 'ok' }>): ScheduleStateRefusal {
    return answer.kind === 'refused' && UNREADABLE_CODES.has(answer.code) ? 'unreadable' : 'failed'
}

function noteRefusal(answer: Exclude<SchedAnswer<unknown>, { kind: 'ok' }>): Extract<NoteAttemptResult, { ok: false }> {
    if (answer.kind === 'refused') {
        if (answer.code === 'cancelled') {
            return { ok: false, reason: 'cancelled', cause: answer.cause ?? 'unknown' }
        }
        if (answer.code === 'not-owned' || answer.code === 'stale') {
            return { ok: false, reason: 'stale' }
        }
        if (answer.code === 'cap-tokens' || answer.code === 'day-unreadable') {
            return { ok: false, reason: answer.code }
        }
    }
    return { ok: false, reason: stateRefusal(answer) }
}

function reportsOf(rows: readonly { id: string, slot: string, slotAt: number, state: string, reason?: string, at: number }[]): ScheduleOutcomeReport[] {
    const reports: ScheduleOutcomeReport[] = []
    for (const row of rows) {
        if (RUN_STATES.includes(row.state) && isReportable(row.state as ScheduleRunState)) {
            const report: ScheduleOutcomeReport = { id: row.id, slot: row.slot, slotAt: row.slotAt, state: row.state as ScheduleRunState, at: row.at }
            if (row.reason !== undefined) {
                report.reason = row.reason
            }
            reports.push(report)
        }
    }
    return reports
}

/**
 * The newer of the host's row and the state file's entry; `'opaque'` on either side makes the result `'opaque'`. Of one run
 * (same slot and time), a state-file `failed` wins over a host `done`: the host cannot change its row once the reply is found
 * to have failed.
 */
function newerEntry(state: ScheduleRunView['entry'], host: ScheduleRunView['entry']): ScheduleRunView['entry'] {
    if (state === 'opaque' || host === 'opaque') {
        return 'opaque'
    }
    if (state === null) {
        return host
    }
    if (host === null) {
        return state
    }
    if (state.state === 'failed' && host.state === 'done' && state.slot === host.slot && state.slotAt === host.slotAt && state.at === host.at) {
        return state
    }
    return state.slotAt > host.slotAt ? state : host
}

function hostEntry(raw: Record<string, unknown> | 'opaque' | null): ScheduleRunEntry | 'opaque' | null {
    if (raw === null) {
        return null
    }
    if (raw === 'opaque') {
        return 'opaque'
    }
    const read = readRunEntry(raw)
    return read.kind === 'run' ? read.entry : 'opaque'
}

export function createNativeClaimPort(options: NativeClaimPortOptions): NativeClaimPort {
    const { owner } = options
    const instance = owner.instance
    const pollMs = options.pollMs ?? CLAIM_POLL_MS
    const now = options.now ?? (() => Date.now())
    const hostKeys = new Map<string, string>()
    const polled = new Map<string, { claimKey: string, abort: ((cause: ScheduleAbortCause) => void) | undefined }>()
    let pollTimer: ReturnType<typeof setInterval> | null = null
    let polling = false

    async function pollOnce(): Promise<void> {
        if (polling) {
            return
        }
        polling = true
        try {
            for (const [key, run] of [...polled]) {
                const read = await schedClaimState(run.claimKey, instance)
                if (read.kind === 'ok' && read.value.cancel !== null && polled.has(key)) {
                    polled.delete(key)
                    try {
                        run.abort?.(read.value.cancel === 'restore' ? 'restore' : 'cancelled')
                    } catch (error) {
                        console.error('Schedules: A scheduled run did not stop for the cancel:', error)
                    }
                }
            }
        } finally {
            polling = false
            stopPollIfIdle()
        }
    }

    function stopPollIfIdle(): void {
        if (polled.size === 0 && pollTimer !== null) {
            clearInterval(pollTimer)
            pollTimer = null
        }
    }

    function startPoll(key: string, claimKey: string, abort: ((cause: ScheduleAbortCause) => void) | undefined): void {
        polled.set(key, { claimKey, abort })
        pollTimer ??= setInterval(() => {
            void pollOnce()
        }, pollMs)
    }

    function forget(key: string): void {
        polled.delete(key)
        stopPollIfIdle()
    }

    async function settleWith(
        ticket: ScheduleClaimTicket, verdict: { state: string, reason?: string, tokens: number },
    ): Promise<SchedAnswer<true> | 'unknown-ticket'> {
        const claimKey = hostKeys.get(ticketKey(ticket))
        if (claimKey === undefined) {
            return 'unknown-ticket'
        }
        return await schedSettle(claimKey, instance, verdict.state, verdict.reason ?? null, verdict.tokens)
    }

    return {
        async claim(args) {
            const { id, slot, slotAt, armHash, abort } = args
            if (armHash === null) {
                return { ok: false, reason: 'unarmed', reports: [] }
            }
            const answer = await schedClaim(instance, id, slot, slotAt, armHash)
            if (answer.kind !== 'ok') {
                return { ok: false, reason: claimRefusal(answer), reports: [] }
            }
            const ticket: ScheduleClaimTicket = { id, slot, slotAt, owner: { ...owner } }
            const key = ticketKey(ticket)
            hostKeys.set(key, answer.value.claimKey)
            const sealedAfterGrant = scheduleStateSealed()
            recordGrant(ticket, !sealedAfterGrant, abort)
            if (sealedAfterGrant) {
                return { ok: false, reason: 'sealed', reports: [] }
            }
            startPoll(key, answer.value.claimKey, abort)
            const granted: ScheduleClaimResult = { ok: true, ticket, reports: [] }
            return granted
        },

        async noteAttempt(ticket, n, usedTokens) {
            const claimKey = hostKeys.get(ticketKey(ticket))
            if (claimKey === undefined) {
                return { ok: false, reason: 'stale' }
            }
            const answer = await schedNoteAttempt(claimKey, instance, n, usedTokens)
            return answer.kind === 'ok' ? { ok: true } : noteRefusal(answer)
        },

        async settle(ticket, decide): Promise<SettleResult> {
            const key = ticketKey(ticket)
            try {
                const sealed = scheduleStateSealed()
                const verdict = decide({ sealed, owned: true })
                if (sealed) {
                    return { ok: false, reason: 'sealed' }
                }
                if (verdict === null) {
                    return { ok: false, reason: 'declined' }
                }
                const answer = await settleWith(ticket, verdict)
                if (answer === 'unknown-ticket') {
                    return { ok: false, reason: 'unowned' }
                }
                if (answer.kind === 'ok') {
                    dropGranted(key)
                    hostKeys.delete(key)
                    return { ok: true }
                }
                if (answer.kind === 'refused' && answer.code === 'not-owned') {
                    return { ok: false, reason: 'unowned' }
                }
                return { ok: false, reason: stateRefusal(answer) }
            } finally {
                forget(key)
                leaveInFlight(key)
            }
        },

        async recordOutcome(args): Promise<ScheduleOutcomeResult> {
            const answer = await schedRecordOutcome(instance, args.id, args.slot, args.slotAt, args.state, args.reason)
            if (answer.kind === 'ok') {
                return { ok: true, reports: [] }
            }
            let reason: OutcomeRefusal = stateRefusal(answer)
            if (answer.kind === 'refused') {
                if (answer.code === 'not-owned') {
                    reason = 'foreign'
                } else if (OUTCOME_CODES.has(answer.code)) {
                    reason = answer.code as OutcomeRefusal
                }
            }
            return { ok: false, reason, reports: [] }
        },

        async resolveAbandonedClaims(): Promise<ResolveAbandonedResult> {
            const answer = await schedResolveAbandoned()
            return answer.kind === 'ok' ? { ok: true, reports: reportsOf(answer.value) } : { ok: false, reason: stateRefusal(answer) }
        },

        /**
         * The host's op first. Only `absent` (the host has no row of the slot) falls back to the state file: a slot the page
         * recorded before the flip lives there, and the view the list showed is the newer of the two. Every other host refusal
         * is the answer, so a host `busy`, `changed` or `resolved` never reaches the state file.
         */
        async resolveByYou(args): Promise<ResolveByYouResult> {
            if (!isRunNowOutcome(args.state, args.reason)) {
                return { ok: false, reason: 'not-offered' }
            }
            if (scheduleStateSealed()) {
                return { ok: false, reason: 'sealed' }
            }
            const answer = await schedResolveByYou(instance, args.id, args.slot, args.slotAt, args.state, args.reason)
            if (answer.kind === 'ok') {
                return { ok: true, already: answer.value.already }
            }
            if (answer.kind === 'refused' && answer.code === 'absent') {
                return await resolveByYouInStateFile(args, now)
            }
            let reason: ResolveByYouRefusal = stateRefusal(answer)
            if (answer.kind === 'refused') {
                if (answer.code === 'not-owned') {
                    reason = 'foreign'
                } else if (BY_YOU_CODES.has(answer.code)) {
                    reason = answer.code as ResolveByYouRefusal
                }
            }
            return { ok: false, reason }
        },

        async caps(): Promise<ScheduleCapsRead> {
            const read = await schedSnapshot([])
            return read.kind === 'ok' ? { ok: true, caps: capsOf(read.value.caps) } : { ok: false, reason: stateRefusal(read) }
        },

        async snapshot(items): Promise<ScheduleSnapshotRead> {
            let stateViews: Map<string, ScheduleRunView> | null = null
            if (items.length > 0) {
                const step = await updateScheduleState<{ ok: true, views: Map<string, ScheduleRunView> } | { ok: false, reason: ScheduleStateRefusal }>(
                    (view) => ({ next: null, result: { ok: true, views: stateFileRunViews(view, items) } }),
                    stateRefusals((reason) => ({ ok: false, reason })),
                )
                if (step.ok === false) {
                    return { ok: false, reason: step.reason }
                }
                stateViews = step.views
            }
            const read = await schedSnapshot(items)
            if (read.kind !== 'ok') {
                return { ok: false, reason: stateRefusal(read) }
            }
            const views = new Map<string, ScheduleRunView>()
            if (stateViews !== null) {
                const hostViews = new Map(read.value.views.map((view) => [view.id, view]))
                for (const { id } of items) {
                    const own = stateViews.get(id)
                    const host = hostViews.get(id)
                    views.set(id, { arm: own?.arm ?? null, entry: newerEntry(own?.entry ?? null, host === undefined ? null : hostEntry(host.entry)) })
                }
            }
            return { ok: true, switchOn: read.value.switchOn, caps: capsOf(read.value.caps), views }
        },

        /** Settles a stranded own claim `failed: interrupted` on the host, because the host keeps a same-instance row live. */
        async convertStranded(ticket): Promise<boolean> {
            const key = ticketKey(ticket)
            const answer = await settleWith(ticket, { state: 'failed', reason: 'interrupted', tokens: 0 })
            if (answer === 'unknown-ticket') {
                return true
            }
            if (answer.kind === 'ok' || (answer.kind === 'refused' && answer.code === 'not-owned')) {
                hostKeys.delete(key)
                return true
            }
            return false
        },
    }
}
