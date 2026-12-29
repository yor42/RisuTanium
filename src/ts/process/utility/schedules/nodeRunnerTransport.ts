import { retryOnRateLimit } from 'src/ts/storage/store/nodeHttpStore'
import type { PauseAnswerBody, PauseCards, PauseCreateBody, PauseEntry } from './pausedCall'

/**
 * The runner page's calls to the Node server's runner and outbox routes. One request per call, with its own timeout and the
 * rate-limit retry of the other Node transports (`scheduleStateNode.ts`); a transport failure or a timeout rejects, any answer
 * is returned as `{ status, body }` with a body that is not JSON read as `null`. What an answer means is the caller's: the
 * outbox answers (200 `exists`, 409 `schedule-rev` and the rest) are the run path's to interpret.
 */

const REQUEST_TIMEOUT_MS = 15000
const RUNNER_PATH = '/api/schedule/runner'
const OUTBOX_PATH = '/api/schedule/outbox'
const PAUSES_PATH = '/api/schedule/pauses'

export type RunnerAnswer = { status: number, body: unknown }

export interface NodeRunnerTransport {
    fetch: (url: string, init: RequestInit) => Promise<Response>
    authHeader: () => Promise<string>
    sleep: (ms: number) => Promise<void>
    now: () => number
    timeoutMs: number
}

/** What `GET /api/schedule/runner` says about the page's own key. */
export type RunnerStatus = { paired: boolean, holder: boolean, isMe: boolean, outboxFull: boolean, zone: string | null, heartbeatAgeMs: number | null }
export type HeartbeatResult = 'ok' | 'replaced' | 'failed'

let transportOverride: Partial<NodeRunnerTransport> | null = null

/** Test seam: replaces parts of the transport (fetch, auth, sleep, clock, timeout). `null` restores the real one. */
export function setNodeRunnerTransportForTests(transport: Partial<NodeRunnerTransport> | null): void {
    transportOverride = transport
    outboxCaps = null
    pauseCaps = null
}

/** What the capabilities say about the outbox; `unknown` is a read that failed, never a statement about the server. */
export type OutboxCaps = 'capable' | 'not-capable' | 'unknown'

let outboxCaps: 'capable' | 'not-capable' | null = null

/**
 * Whether the server reports the schedule outbox (`scheduleOutbox` in the capabilities). A readable answer stands for the page
 * life; a failed read (network error, timeout, non-2xx, unparsable body) answers `unknown` and is asked again next time.
 */
export async function outboxCapable(): Promise<OutboxCaps> {
    if (outboxCaps !== null) {
        return outboxCaps
    }
    let answer: RunnerAnswer
    try {
        answer = await call('GET', '/api/caps')
    } catch {
        return 'unknown'
    }
    if (answer.status < 200 || answer.status >= 300 || !isRecord(answer.body)) {
        return 'unknown'
    }
    outboxCaps = answer.body.scheduleOutbox === 1 ? 'capable' : 'not-capable'
    return outboxCaps
}

type PauseCaps = { holds: boolean, goesOn: boolean }

let pauseCaps: PauseCaps | null = null

/** A readable answer stands for the page life; a failed read answers null and is asked again next time. */
async function readPauseCaps(): Promise<PauseCaps | null> {
    if (pauseCaps !== null) {
        return pauseCaps
    }
    let answer: RunnerAnswer
    try {
        answer = await call('GET', '/api/caps')
    } catch {
        return null
    }
    if (answer.status < 200 || answer.status >= 300 || !isRecord(answer.body)) {
        return null
    }
    pauseCaps = { holds: answer.body.schedulePause === 1, goesOn: answer.body.scheduleContinue === 1 }
    return pauseCaps
}

/** Whether the server holds waiting calls (`schedulePause` in the capabilities); false while that cannot be read. */
export async function schedulePauseCapable(): Promise<boolean> {
    return (await readPauseCaps())?.holds === true
}

/** Whether the server lets a run go on after an answer (`scheduleContinue` in the capabilities); false while that cannot be read. */
export async function scheduleContinueCapable(): Promise<boolean> {
    return (await readPauseCaps())?.goesOn === true
}

/** Stores one waiting call. Rejects on a transport failure. */
export function pauseCreate(body: PauseCreateBody): Promise<RunnerAnswer> {
    return call('POST', PAUSES_PATH, body)
}

/**
 * Ends one waiting call with its landing record; `claim` is the id of the entry's claim, or null, `body64` the reply that
 * goes with a record that names one and `cards` the run's suggestions when they are more than the entry holds. Rejects on a
 * transport failure.
 */
export function pauseFinish(key: string, claim: string | null, header: string, body64?: string, cards?: PauseCards): Promise<RunnerAnswer> {
    return call('POST', `${PAUSES_PATH}/${encodeURIComponent(key)}/finish`, {
        claim, header, ...(body64 === undefined ? {} : { body64 }), ...(cards === undefined ? {} : { cards }),
    })
}

/** Says that the approved change of the call claimed under `claim` is made and the run goes on. Rejects on a transport failure. */
export function pauseContinue(key: string, claim: string): Promise<RunnerAnswer> {
    return call('POST', `${PAUSES_PATH}/${encodeURIComponent(key)}/continue`, { claim })
}

/** Stores the next question of a run that went on, under the same key. Rejects on a transport failure. */
export function pauseAgain(key: string, claim: string, hours: number, pause: PauseEntry): Promise<RunnerAnswer> {
    return call('POST', `${PAUSES_PATH}/${encodeURIComponent(key)}/again`, { claim, hours, pause })
}

/** Lists the waiting calls. Rejects on a transport failure. */
export function pauseList(): Promise<RunnerAnswer> {
    return call('GET', PAUSES_PATH)
}

/** Reads one waiting call in full. Rejects on a transport failure. */
export function pauseRead(key: string): Promise<RunnerAnswer> {
    return call('GET', `${PAUSES_PATH}/${encodeURIComponent(key)}`)
}

/** Sends the person's answer to one waiting call. Rejects on a transport failure. */
export function pauseAnswer(key: string, body: PauseAnswerBody): Promise<RunnerAnswer> {
    return call('POST', `${PAUSES_PATH}/${encodeURIComponent(key)}/answer`, body)
}

/** Claims one answered waiting call under `claim`, the id this runner holds it with. Rejects on a transport failure. */
export function pauseClaim(key: string, claim: string): Promise<RunnerAnswer> {
    return call('POST', `${PAUSES_PATH}/${encodeURIComponent(key)}/claim`, { claim })
}

/** Deletes one waiting call a restore dropped, after its notice; the server refuses any other. Rejects on a transport failure. */
export function pauseRemove(key: string): Promise<RunnerAnswer> {
    return call('DELETE', `${PAUSES_PATH}/${encodeURIComponent(key)}`)
}

function transport(): NodeRunnerTransport {
    const override = transportOverride ?? {}
    return {
        fetch: override.fetch ?? ((url, init) => globalThis.fetch(url, init)),
        authHeader: override.authHeader ?? (async () => {
            const module = await import('src/ts/storage/store/appStore')
            return await (await module.nodeRequestAuth())()
        }),
        sleep: override.sleep ?? ((ms) => new Promise<void>((resolve) => setTimeout(resolve, ms))),
        now: override.now ?? (() => Date.now()),
        timeoutMs: override.timeoutMs ?? REQUEST_TIMEOUT_MS,
    }
}

/** The one request of this transport, for the other Node routes of the page. */
export { call as nodeRequest }

async function call(method: 'GET' | 'POST' | 'DELETE', path: string, body?: unknown): Promise<RunnerAnswer> {
    const t = transport()
    const clears: (() => void)[] = []
    try {
        const response = await retryOnRateLimit(async () => {
            const controller = new AbortController()
            const timer = setTimeout(() => controller.abort(), t.timeoutMs)
            clears.push(() => clearTimeout(timer))
            const auth = await t.authHeader()
            const headers: Record<string, string> = { 'risu-auth': auth }
            const init: RequestInit = { method, cache: 'no-store', headers, signal: controller.signal }
            if (body !== undefined) {
                headers['content-type'] = 'application/json'
                init.body = JSON.stringify(body)
            }
            return await t.fetch(path, init)
        }, t.sleep, t.now)
        const text = await response.text()
        let parsed: unknown = null
        try {
            parsed = JSON.parse(text)
        } catch {
            parsed = null
        }
        return { status: response.status, body: parsed }
    } finally {
        for (const clear of clears) {
            clear()
        }
    }
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** The runner binding as this page's key sees it; null when the answer is not a readable status (a 500 included). */
export async function runnerGet(): Promise<RunnerStatus | null> {
    const answer = await call('GET', RUNNER_PATH)
    const body = answer.body
    if (answer.status !== 200 || !isRecord(body) || typeof body.isMe !== 'boolean') {
        return null
    }
    return {
        paired: body.paired === true,
        // Only an explicit `false` reads as not holding, so an answer without the field never shows the not-holder state.
        holder: body.holder !== false,
        isMe: body.isMe,
        outboxFull: body.outboxFull === true,
        zone: typeof body.zone === 'string' ? body.zone : null,
        heartbeatAgeMs: typeof body.heartbeatAgeMs === 'number' ? body.heartbeatAgeMs : null,
    }
}

export type UnpairResult = 'removed' | 'not-holder' | 'failed'

/**
 * Unpairs the runner with this page's own key (never the runner's: the server refuses that key). A 200 with `removed` or
 * `absent` is `removed`, a 423 is a process that does not hold the schedule lock, and every other answer or a transport failure
 * is `failed`, so a refusal is never read as success.
 */
export async function runnerUnpair(): Promise<UnpairResult> {
    let answer: RunnerAnswer
    try {
        answer = await call('DELETE', RUNNER_PATH)
    } catch {
        return 'failed'
    }
    if (answer.status === 423) {
        return 'not-holder'
    }
    if (answer.status === 200 && isRecord(answer.body) && (answer.body.result === 'removed' || answer.body.result === 'absent')) {
        return 'removed'
    }
    return 'failed'
}

/** One heartbeat. `replaced` is the server's 403 for a key that is no longer the bound runner; everything else that is not a 204 is `failed`. */
export async function runnerHeartbeat(zone: string): Promise<HeartbeatResult> {
    let answer: RunnerAnswer
    try {
        answer = await call('POST', `${RUNNER_PATH}/heartbeat`, { zone })
    } catch {
        return 'failed'
    }
    if (answer.status === 204) {
        return 'ok'
    }
    return answer.status === 403 && isRecord(answer.body) && answer.body.code === 'replaced' ? 'replaced' : 'failed'
}

/** Appends one outbox record: `headerLine` is the record's one-line JSON header, sent as the exact string (the server stores and compares those bytes), `body64` its body in base64. Rejects on a transport failure. */
export function outboxAppend(headerLine: string, body64: string): Promise<RunnerAnswer> {
    return call('POST', OUTBOX_PATH, { header: headerLine, body64 })
}

/** Lists the outbox records; `cls` filters by class. Rejects on a transport failure. */
export function outboxList(options: { cursor?: string, limit?: number, cls?: 'deliver' | 'dropped' | 'unreadable' } = {}): Promise<RunnerAnswer> {
    const query: string[] = []
    if (options.cursor !== undefined) {
        query.push(`cursor=${encodeURIComponent(options.cursor)}`)
    }
    if (options.limit !== undefined) {
        query.push(`limit=${options.limit}`)
    }
    if (options.cls !== undefined) {
        query.push(`class=${options.cls}`)
    }
    return call('GET', `${OUTBOX_PATH}${query.length === 0 ? '' : `?${query.join('&')}`}`)
}

/** Reads a byte range of one record's body. Rejects on a transport failure. */
export function outboxBody(key: string, offset: number, len: number): Promise<RunnerAnswer> {
    return call('GET', `${OUTBOX_PATH}/${encodeURIComponent(key)}/body?offset=${offset}&len=${len}`)
}

/**
 * Takes one record for this page's 60 s, or renews the take it holds (`by`, one id per page load); `free` lets it go.
 * `restoreGen` is the record's. Rejects on a transport failure.
 */
export function outboxTake(key: string, by: string, restoreGen: number, free?: boolean): Promise<RunnerAnswer> {
    return call('POST', `${OUTBOX_PATH}/${encodeURIComponent(key)}/take`, { by, restoreGen, ...(free === true ? { free } : {}) })
}

/** Consumes one record (`deliver` after it was shown, `dropped` after the dropped notice); `restoreGen` is the listing's. Rejects on a transport failure. */
export function outboxConsume(key: string, as: 'deliver' | 'dropped', restoreGen: number): Promise<RunnerAnswer> {
    return call('DELETE', `${OUTBOX_PATH}/${encodeURIComponent(key)}?as=${as}&restoreGen=${restoreGen}`)
}
