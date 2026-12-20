/**
 * The attempt verdict (V1 to V12) over an outbox listing: a pure, total function of the listing's state, outcome, status and
 * detail, and of nothing else. Its table is the Kotlin `SchedVerdict` and is pinned to the same vectors
 * (`attempt-verdict-vectors.json`), so the page and the host never read one record two ways. Only V1 is a success.
 */

export type ListingState = 'live' | 'unreadable' | 'terminal' | 'incomplete' | 'dead'
export type VerdictClass = 'success' | 'retry' | 'final' | 'interrupted' | 'held'

export interface AttemptVerdict {
    row: string
    cls: VerdictClass
    reason: string
}

/** What the verdict reads of a listing; `state: 'none'` is a missing listing. `reason` is the refusal code of a missing one, or null. */
export interface VerdictInput {
    state: ListingState | 'none'
    outcome: string | null
    status: number | null
    detail: string | null
    reason: string | null
}

const RETRY_STATUSES: readonly number[] = [429, 503, 529]

function held(): AttemptVerdict {
    return { row: 'V11', cls: 'held', reason: 'record (unreadable)' }
}

function terminal(outcome: string | null, status: number | null, detail: string | null): AttemptVerdict {
    switch (outcome) {
        case 'done':
            if (status !== null && status >= 200 && status <= 299) {
                return { row: 'V1', cls: 'success', reason: 'done' }
            }
            if (status !== null && RETRY_STATUSES.includes(status)) {
                return { row: 'V2', cls: 'retry', reason: `http ${status}` }
            }
            return { row: 'V3', cls: 'final', reason: status !== null ? `http ${status}` : 'http' }
        case 'failed':
            switch (detail) {
                case 'transport':
                    return status === null
                        ? { row: 'V4', cls: 'retry', reason: 'network' }
                        : { row: 'V5', cls: 'final', reason: 'network' }
                case 'body-too-large':
                    return { row: 'V6', cls: 'final', reason: 'body too large' }
                case 'body-not-stored':
                    return { row: 'V6', cls: 'final', reason: 'body not stored' }
                case null:
                    return { row: 'V7', cls: 'final', reason: 'network' }
                default:
                    return held()
            }
        case 'stopped':
            return { row: 'V8', cls: 'final', reason: 'stopped' }
        default:
            return held()
    }
}

export function attemptVerdict(input: VerdictInput): AttemptVerdict {
    switch (input.state) {
        case 'none':
            return { row: 'V12', cls: 'final', reason: input.reason === null ? 'prepare' : `record (${input.reason})` }
        case 'live':
            return { row: 'V10', cls: 'interrupted', reason: 'record (no end)' }
        case 'incomplete':
        case 'dead':
            return { row: 'V9', cls: 'interrupted', reason: 'record (no end)' }
        case 'unreadable':
            return held()
        case 'terminal':
            return terminal(input.outcome, input.status, input.detail)
    }
}