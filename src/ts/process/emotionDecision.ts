import { isKeyReadStop } from 'src/ts/connections/serviceKeys'
import { linkedAbort, raceAbort } from './abortRace'

/**
 * The decision-model method of the post-reply emotion classifier: one request to OpenRouter's Decisions API
 * picks one of the character's image labels. Everything environmental (the key reader, the secret resolver,
 * the fetch, the stop signal) is injected, so this module reads no database and starts no transport itself.
 * The key goes only to DECISION_URL, only in the Authorization header, and never into an outcome.
 */

export const DECISION_URL = 'https://openrouter.ai/api/alpha/decisions'
export const DECISION_MODEL = 'microsoft/microsoft-decision-1.1'

const QUESTION_KEY = 'emotion'
const QUESTION_INSTRUCTIONS = "Choose the label that matches the character's state at the END of the text."
const RACE_LABEL = 'The emotion decision'

export interface DecisionRequestArgs {
    method: 'POST'
    headers: { [key: string]: string }
    /** An object: the fetch stringifies it itself, so a string here would be encoded twice. */
    body: object
    abortSignal: AbortSignal
}

export interface DecisionResponse {
    ok: boolean
    data: unknown
    status: number
}

export type DecisionFetch = (url: string, args: DecisionRequestArgs) => Promise<DecisionResponse>

export type DecisionOutcome =
    | { kind: 'skipped', reason: 'noLabels' | 'blankState' }
    | { kind: 'pick', label: string }
    /** The service answered without a usable label (refusal, a label outside the set, no answer). */
    | { kind: 'noPick' }
    | { kind: 'noKey' }
    /** An unresolvable reference or an unreadable key. The message names a variable at most, never a value. */
    | { kind: 'keyStop', message: string }
    | { kind: 'failed', reason: 'error' | 'timeout' }
    | { kind: 'failed', reason: 'status', status: number }
    | { kind: 'aborted' }

export interface DecisionParams {
    labels: readonly string[]
    state: string
    model: string
    readKey: () => Promise<string | undefined> | string | undefined
    resolve: (value: string) => Promise<string>
    fetch: DecisionFetch
    signal?: AbortSignal | null
    /** The request deadline, counted from the moment the request starts. */
    timeoutMs: number
    /** Added to the deadline for the whole step, which also covers reading and resolving the key. */
    graceMs: number
}

/** Labels the service can be asked about: blank ones dropped, byte-exact, first occurrence kept. */
export function prepareLabels(labels: readonly string[]): string[] {
    const seen = new Set<string>()
    const out: string[] = []
    for (const label of labels) {
        if (label.trim() === '' || seen.has(label)) {
            continue
        }
        seen.add(label)
        out.push(label)
    }
    return out
}

export function buildDecisionBody(labels: readonly string[], state: string, model: string): object {
    // fromEntries defines own properties, so a label such as '__proto__' stays an option.
    const criteria = Object.fromEntries(labels.map((label) => [label, `The character's state at the end of the text is: ${label}.`]))
    return { model, state, questions: { [QUESTION_KEY]: { type: 'choice', instructions: QUESTION_INSTRUCTIONS, criteria } } }
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null
}

/** The chosen label when the answer is a 'choice' naming a member of `labelSet`, else null. */
export function parseDecisionChoice(json: unknown, labelSet: ReadonlySet<string>): string | null {
    if (!isRecord(json) || !isRecord(json.answers)) {
        return null
    }
    const answer = json.answers[QUESTION_KEY]
    if (!isRecord(answer) || answer.type !== 'choice') {
        return null
    }
    const choice = answer.choice
    return typeof choice === 'string' && labelSet.has(choice) ? choice : null
}

function keyFailure(error: unknown): DecisionOutcome {
    if (isKeyReadStop(error)) {
        return { kind: 'keyStop', message: error.message }
    }
    return { kind: 'failed', reason: 'error' }
}

async function attempt(p: DecisionParams, labels: string[], sig: AbortSignal): Promise<DecisionOutcome> {
    let key: string
    try {
        const raw = await p.readKey()
        const text = (raw ?? '').trim()
        if (text === '') {
            return { kind: 'noKey' }
        }
        key = (await p.resolve(text)).trim()
    } catch (error) {
        return keyFailure(error)
    }
    if (key === '') {
        return { kind: 'noKey' }
    }
    // The step was abandoned while the key was read: the request must not start afterwards.
    if (sig.aborted) {
        return { kind: 'aborted' }
    }
    let timedOut = false
    const deadline = new AbortController()
    const link = linkedAbort(sig, deadline.signal)
    const timer = setTimeout(() => {
        timedOut = true
        deadline.abort()
    }, p.timeoutMs)
    try {
        const response = await p.fetch(DECISION_URL, {
            method: 'POST',
            headers: { 'Authorization': 'Bearer ' + key, 'Content-Type': 'application/json' },
            body: buildDecisionBody(labels, p.state, p.model),
            abortSignal: link.signal,
        })
        // An aborted or timed-out request comes back as an ordinary failure status, so it is told apart here.
        if (sig.aborted) {
            return { kind: 'aborted' }
        }
        if (!response.ok) {
            return timedOut ? { kind: 'failed', reason: 'timeout' } : { kind: 'failed', reason: 'status', status: response.status }
        }
        const label = parseDecisionChoice(response.data, new Set(labels))
        return label === null ? { kind: 'noPick' } : { kind: 'pick', label }
    } catch (error) {
        if (sig.aborted) {
            return { kind: 'aborted' }
        }
        return timedOut ? { kind: 'failed', reason: 'timeout' } : keyFailure(error)
    } finally {
        clearTimeout(timer)
        link.dispose()
    }
}

/**
 * Asks the decision model for the label of `state`. Reading and resolving the key and the request itself
 * wait at most `timeoutMs + graceMs` together; a stop ends the step at once. It never throws, and an
 * abandoned step starts no request and leaves no unobserved failure.
 */
export async function runEmotionDecision(p: DecisionParams): Promise<DecisionOutcome> {
    const labels = prepareLabels(p.labels)
    if (labels.length === 0) {
        return { kind: 'skipped', reason: 'noLabels' }
    }
    if (p.state.trim() === '') {
        return { kind: 'skipped', reason: 'blankState' }
    }
    try {
        const raced = await raceAbort(p.signal, (sig) => attempt(p, labels, sig), {
            label: RACE_LABEL,
            timeoutMs: p.timeoutMs + p.graceMs,
        })
        if (raced.settled) {
            return raced.value
        }
    } catch {
        return { kind: 'failed', reason: 'error' }
    }
    return p.signal?.aborted ? { kind: 'aborted' } : { kind: 'failed', reason: 'timeout' }
}

const notified = new Set<string>()

function noticeClass(outcome: DecisionOutcome): string | null {
    switch (outcome.kind) {
        case 'noKey': return 'noKey'
        case 'keyStop': return 'keyStop'
        case 'failed':
            if (outcome.reason === 'error') {
                return 'error'
            }
            return outcome.reason === 'status' ? 'status:' + outcome.status : null
        default: return null
    }
}

/**
 * Whether `outcome` earns a visible notice: once per class (kind, plus status for a status failure) per page
 * session. A skip, a pick, a refusal, a timeout and a stop never do.
 */
export function shouldNotify(outcome: DecisionOutcome): boolean {
    const cls = noticeClass(outcome)
    if (cls === null || notified.has(cls)) {
        return false
    }
    notified.add(cls)
    return true
}

/** Forgets which classes were reported. Test seam. */
export function resetDecisionNotices(): void {
    notified.clear()
}
