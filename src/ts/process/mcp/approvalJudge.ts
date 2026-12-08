import { linkedAbort, raceAbort } from '../abortRace'
import { suppressInterceptorsFor } from '../request/interceptorSuppression'
import { scanFields, type ScanRuleSet } from './approvalBodyScan'
import {
    parseVerdict,
    renderJudgeRequest,
    scannedFields,
    type JudgeCall,
    type JudgeVerdict,
    type WireBody,
} from './approvalJudgeSpec'

/**
 * One judge request for one pending workspace write (#1282). Everything environmental (the route, the key reader, the
 * secret resolver, the fetch, the stop signal) is injected, so this module reads no database, imports no request
 * pipeline and starts no transport itself. The key goes only in the Authorization header of the one request to the
 * route's URL and never into an outcome.
 *
 * Invariants:
 *  - The request body is exactly the J1 wire body for the pinned wire model, with no other key (no tools, no fallbacks).
 *  - The signal handed to the fetch is the one registered with `suppressInterceptorsFor`, so plugin body interceptors
 *    never see the request.
 *  - Only a parsed `approve` yields `approve`. No outcome denies; `refuse` and `ask` are advice the caller turns into
 *    the user's dialog.
 *  - It never throws. A network, parse or key failure is an abstain whose reason names a class, never a host, a key or
 *    a body.
 */

const RACE_LABEL = 'The approval judge'

/** The route fields this module needs; the resolver's route object satisfies it. */
export interface JudgeTarget {
    url: string
    wireModel: string
}

export interface JudgeRequestArgs {
    method: 'POST'
    headers: { [key: string]: string }
    /** An object: the fetch stringifies it itself, so a string here would be encoded twice. */
    body: WireBody
    abortSignal: AbortSignal
}

export interface JudgeResponse {
    ok: boolean
    data: unknown
    status: number
}

export type JudgeFetch = (url: string, args: JudgeRequestArgs) => Promise<JudgeResponse>

export type JudgeAbstainWhy = 'scan' | 'rule' | 'judge' | 'timeout' | 'error' | 'no-request' | 'route' | 'cap' | 'unlisted'

export type JudgeOutcome =
    | { kind: 'approve' }
    | { kind: 'ask' }
    | { kind: 'refuse' }
    | { kind: 'abstain', why: JudgeAbstainWhy }

export interface JudgeDeps {
    /** The pinned route, or null when none resolves: nothing is sent. */
    route: JudgeTarget | null
    readKey: () => Promise<string | undefined> | string | undefined
    resolve: (value: string) => Promise<string>
    fetch: JudgeFetch
    signal?: AbortSignal | null
    /** Counted from the start of the step; it covers reading the key and the request. */
    timeoutMs: number
    /** Scan rules; the default table when absent. */
    scanRules?: ScanRuleSet
    /** Boundary source and fixed boundary, test seams of the renderer. */
    draw?: () => string
    hex?: string
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null
}

/** `choices[0].message.content` of an OpenAI-compatible answer, or undefined. */
function answerText(data: unknown): string | undefined {
    if (!isRecord(data) || !Array.isArray(data.choices)) {
        return undefined
    }
    const first: unknown = data.choices[0]
    if (!isRecord(first) || !isRecord(first.message)) {
        return undefined
    }
    const content = first.message.content
    return typeof content === 'string' ? content : undefined
}

function outcomeOf(verdict: JudgeVerdict | null): JudgeOutcome {
    switch (verdict) {
        case 'approve': return { kind: 'approve' }
        case 'ask': return { kind: 'ask' }
        case 'refuse': return { kind: 'refuse' }
        default: return { kind: 'abstain', why: 'judge' }
    }
}

async function attempt(call: JudgeCall, d: JudgeDeps, route: JudgeTarget, sig: AbortSignal): Promise<JudgeOutcome> {
    const rendered = renderJudgeRequest(call, { model: route.wireModel, draw: d.draw, hex: d.hex })
    if ('abstain' in rendered) {
        const why: JudgeAbstainWhy = rendered.abstain === 'no-request' ? 'no-request' : rendered.abstain === 'cap' ? 'cap' : 'unlisted'
        return { kind: 'abstain', why }
    }
    if (scanFields(scannedFields(call), d.scanRules).flagged) {
        return { kind: 'abstain', why: 'scan' }
    }
    let key: string
    try {
        const raw = await d.readKey()
        const text = (raw ?? '').trim()
        key = text === '' ? '' : (await d.resolve(text)).trim()
    } catch {
        return { kind: 'abstain', why: 'error' }
    }
    // The step was abandoned while the key was read: the request must not start afterwards.
    if (sig.aborted) {
        return { kind: 'abstain', why: 'error' }
    }
    const headers: { [key: string]: string } = { 'Content-Type': 'application/json' }
    if (key !== '') {
        headers['Authorization'] = 'Bearer ' + key
    }
    const link = linkedAbort(sig)
    suppressInterceptorsFor(link.signal)
    try {
        const response = await d.fetch(route.url, { method: 'POST', headers, body: rendered.body, abortSignal: link.signal })
        if (sig.aborted || !response.ok) {
            return { kind: 'abstain', why: 'error' }
        }
        return outcomeOf(parseVerdict(answerText(response.data)))
    } catch {
        return { kind: 'abstain', why: 'error' }
    } finally {
        link.dispose()
    }
}

/**
 * Asks the pinned model whether `call` should be approved. The whole step waits at most `timeoutMs`; a stop ends it at
 * once and starts no request afterwards. Nothing is sent without a route, a request, an allow-listed call within the
 * byte caps and an unflagged scan.
 */
export async function runApprovalJudge(call: JudgeCall, d: JudgeDeps): Promise<JudgeOutcome> {
    const route = d.route
    if (route === null) {
        return { kind: 'abstain', why: 'route' }
    }
    try {
        const raced = await raceAbort(d.signal, (sig) => attempt(call, d, route, sig), {
            label: RACE_LABEL,
            timeoutMs: d.timeoutMs,
        })
        if (raced.settled) {
            return raced.value
        }
    } catch {
        return { kind: 'abstain', why: 'error' }
    }
    return d.signal?.aborted ? { kind: 'abstain', why: 'error' } : { kind: 'abstain', why: 'timeout' }
}
