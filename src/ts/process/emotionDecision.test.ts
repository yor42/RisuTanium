/**
 * The decision-model helper of the emotion classifier. Test kinds: every row is a unit row for a new module
 * (no pre-fix defect to reproduce); the teeth come from the mutants named in each title. Keys are synthetic.
 */

import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { VaultKeyUnavailableError } from 'src/ts/connections/keyVaultStore.svelte'
import { resolveSecret } from 'src/ts/secretRef'
import {
    DECISION_MODEL,
    DECISION_URL,
    buildDecisionBody,
    parseDecisionChoice,
    prepareLabels,
    resetDecisionNotices,
    runEmotionDecision,
    shouldNotify,
    type DecisionFetch,
    type DecisionOutcome,
    type DecisionParams,
    type DecisionRequestArgs,
    type DecisionResponse,
} from './emotionDecision'

const TIMEOUT = 8000
const GRACE = 2000

let warn: ReturnType<typeof vi.spyOn>
let error: ReturnType<typeof vi.spyOn>
const unhandled: unknown[] = []
const onUnhandled = (reason: unknown) => { unhandled.push(reason) }

beforeEach(() => {
    vi.useFakeTimers()
    unhandled.length = 0
    process.on('unhandledRejection', onUnhandled)
    warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    error = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    resetDecisionNotices()
})

afterEach(() => {
    process.off('unhandledRejection', onUnhandled)
    vi.useRealTimers()
    warn.mockRestore()
    error.mockRestore()
})

const okResponse = (choice: string): DecisionResponse => ({
    ok: true,
    status: 200,
    data: { answers: { emotion: { type: 'choice', choice, probabilities: { [choice]: 1 }, confidence: 1 } }, usage: { cost: 0 } },
})

function params(over: Partial<DecisionParams> = {}): DecisionParams {
    return {
        labels: ['happy', 'sad'],
        state: 'She smiled.',
        model: DECISION_MODEL,
        readKey: () => 'k-1',
        resolve: async (value) => value,
        fetch: async () => okResponse('happy'),
        signal: null,
        timeoutMs: TIMEOUT,
        graceMs: GRACE,
        ...over,
    }
}

/** Starts a run and records its outcome when it settles. */
function start(p: DecisionParams) {
    const box: { outcome?: DecisionOutcome } = {}
    const done = runEmotionDecision(p).then((outcome) => { box.outcome = outcome })
    return { box, done }
}

const flush = () => vi.advanceTimersByTimeAsync(0)

/** A fetch that honours the abort signal by answering the way globalFetch does for an abort. */
const abortAwareFetch = (seen?: { args?: DecisionRequestArgs }): DecisionFetch => (_url, args) => {
    if (seen) {
        seen.args = args
    }
    return new Promise<DecisionResponse>((resolve) => {
        args.abortSignal.addEventListener('abort', () => resolve({ ok: false, status: 400, data: 'aborted' }), { once: true })
    })
}

/** A fetch that never settles and ignores the signal. */
const hangingFetch: DecisionFetch = () => new Promise<DecisionResponse>(() => undefined)

describe('labels and body', () => {
    // Proves blank labels are dropped, keys stay byte-exact, duplicates keep the first, and '__proto__' stays an
    // own criteria option (kills M1 criteria-by-assignment and M2 blank labels kept).
    test('T1 prepareLabels and buildDecisionBody', () => {
        const labels = prepareLabels(['happy', 'sad', 'happy', ' ', '__proto__', '', ' Sad'])
        expect(labels).toEqual(['happy', 'sad', '__proto__', ' Sad'])
        const body = buildDecisionBody(labels, 'tail', 'm') as {
            model: string, state: string, questions: { emotion: { type: string, instructions: string, criteria: Record<string, string> } }
        }
        expect(body.model).toBe('m')
        expect(body.state).toBe('tail')
        expect(body.questions.emotion.type).toBe('choice')
        expect(typeof body.questions.emotion.instructions).toBe('string')
        expect(Object.keys(body.questions.emotion.criteria)).toEqual(['happy', 'sad', '__proto__', ' Sad'])
        expect(Object.getPrototypeOf(body.questions.emotion.criteria)).toBe(Object.prototype)
        expect(JSON.stringify(body)).toContain('"__proto__":')
    })

    // Proves nothing is read or sent when there are no usable labels or no reply text (kills M2b noLabels before
    // filtering and M2c blank state fetching).
    test('T1b blank labels or blank state skip before any key read or fetch', async () => {
        const readKey = vi.fn(() => 'k-1')
        const fetch = vi.fn(async () => okResponse('happy'))
        const noLabels = await runEmotionDecision(params({ labels: [' ', ''], readKey, fetch }))
        expect(noLabels).toEqual({ kind: 'skipped', reason: 'noLabels' })
        const blank = await runEmotionDecision(params({ state: '  ', readKey, fetch }))
        expect(blank).toEqual({ kind: 'skipped', reason: 'blankState' })
        expect(readKey).not.toHaveBeenCalled()
        expect(fetch).not.toHaveBeenCalled()
    })
})

describe('answer parsing', () => {
    const set = new Set(['happy', 'sad'])
    // Proves only a 'choice' naming a member of the label set is a pick (kills M3 parse without the label set).
    test('T2 in-set, refusal, foreign, non-string and missing answers', () => {
        const wrap = (answer: unknown) => ({ answers: { emotion: answer } })
        expect(parseDecisionChoice(wrap({ type: 'choice', choice: 'sad', probabilities: { sad: 1 }, confidence: 1 }), set)).toBe('sad')
        expect(parseDecisionChoice(wrap({ type: 'refusal' }), set)).toBeNull()
        expect(parseDecisionChoice(wrap({ type: 'choice', choice: 'angry' }), set)).toBeNull()
        expect(parseDecisionChoice(wrap({ type: 'choice', choice: 7 }), set)).toBeNull()
        expect(parseDecisionChoice(wrap({ type: 'choice', choice: '__proto__' }), set)).toBeNull()
        expect(parseDecisionChoice(wrap({ type: 'text', choice: 'sad' }), set)).toBeNull()
        expect(parseDecisionChoice({ answers: {} }, set)).toBeNull()
        expect(parseDecisionChoice({ usage: {} }, set)).toBeNull()
        expect(parseDecisionChoice(null, set)).toBeNull()
        expect(parseDecisionChoice('x', set)).toBeNull()
    })

    // Proves the run maps a refusal to noPick and an in-set choice to a pick.
    test('T2 run maps the answer to an outcome', async () => {
        expect(await runEmotionDecision(params({ fetch: async () => okResponse('sad') }))).toEqual({ kind: 'pick', label: 'sad' })
        expect(await runEmotionDecision(params({ fetch: async () => okResponse('angry') }))).toEqual({ kind: 'noPick' })
        expect(await runEmotionDecision(params({ fetch: async () => ({ ok: true, status: 200, data: { answers: { emotion: { type: 'refusal' } } } }) }))).toEqual({ kind: 'noPick' })
    })
})

describe('request shape', () => {
    // Proves the key is resolved, sent only as a Bearer header to the literal https URL, and absent from the body
    // (kills M4b URL to another host or http, M5 resolve skipped).
    test('T3 literal URL, resolved Bearer key, key not in the body', async () => {
        const seen: { url?: string, args?: DecisionRequestArgs } = {}
        const fetch: DecisionFetch = async (url, args) => {
            seen.url = url
            seen.args = args
            return okResponse('happy')
        }
        const resolve = vi.fn(async (value: string) => (value === '${OR}' ? 'k-1' : value))
        const outcome = await runEmotionDecision(params({ readKey: () => '${OR}', resolve, fetch }))
        expect(outcome).toEqual({ kind: 'pick', label: 'happy' })
        expect(resolve).toHaveBeenCalledWith('${OR}')
        expect(seen.url).toBe('https://openrouter.ai/api/alpha/decisions')
        expect(seen.url).toBe(DECISION_URL)
        const parsed = new URL(seen.url as string)
        expect(parsed.protocol).toBe('https:')
        expect(parsed.hostname).toBe('openrouter.ai')
        expect(parsed.search).toBe('')
        expect(seen.args?.method).toBe('POST')
        expect(seen.args?.headers.Authorization).toBe('Bearer k-1')
        expect(typeof seen.args?.body).toBe('object')
        expect(JSON.stringify(seen.args?.body)).not.toContain('k-1')
        expect(JSON.stringify(seen.args?.body)).not.toContain('${OR}')
    })

    // Proves a blank or missing key sends nothing (kills M7 blank key fetches).
    test('T4 blank, missing and whitespace keys are noKey without a fetch', async () => {
        for (const key of ['', undefined, '   ']) {
            const fetch = vi.fn(async () => okResponse('happy'))
            expect(await runEmotionDecision(params({ readKey: () => key, fetch }))).toEqual({ kind: 'noKey' })
            expect(fetch).not.toHaveBeenCalled()
        }
    })

    // Proves a key that resolves to nothing sends nothing.
    test('T4 a key that resolves to blank is noKey', async () => {
        const fetch = vi.fn(async () => okResponse('happy'))
        expect(await runEmotionDecision(params({ resolve: async () => ' ', fetch }))).toEqual({ kind: 'noKey' })
        expect(fetch).not.toHaveBeenCalled()
    })
})

describe('key stops', () => {
    // Proves an unreadable wrapped key stops the step with its message and sends nothing (kills M8).
    test('T5 VaultKeyUnavailableError from the key reader', async () => {
        const fetch = vi.fn(async () => okResponse('happy'))
        const readKey = async (): Promise<string> => { throw new VaultKeyUnavailableError('vault locked') }
        expect(await runEmotionDecision(params({ readKey, fetch }))).toEqual({ kind: 'keyStop', message: 'vault locked' })
        expect(fetch).not.toHaveBeenCalled()
    })

    // Proves the real resolver's failure for an unresolvable reference stops the step, naming the variable only,
    // and sends nothing (kills M8). The default test environment is neither Tauri nor the Node server.
    test('T5 real resolveSecret on an unresolvable reference', async () => {
        const fetch = vi.fn(async () => okResponse('happy'))
        const outcome = await runEmotionDecision(params({ readKey: () => '${MISSING}', resolve: resolveSecret, fetch }))
        expect(outcome.kind).toBe('keyStop')
        expect(JSON.stringify(outcome)).toContain('MISSING')
        expect(fetch).not.toHaveBeenCalled()
    })

    // Proves a non-stop failure of the reader, the resolver or the fetch is a plain 'error', never a rejection.
    test('an unexpected throw maps to failed error', async () => {
        const boom = async (): Promise<string> => { throw new Error('boom') }
        expect(await runEmotionDecision(params({ readKey: boom }))).toEqual({ kind: 'failed', reason: 'error' })
        expect(await runEmotionDecision(params({ resolve: boom }))).toEqual({ kind: 'failed', reason: 'error' })
        const fetchBoom: DecisionFetch = async () => { throw new Error('boom') }
        expect(await runEmotionDecision(params({ fetch: fetchBoom }))).toEqual({ kind: 'failed', reason: 'error' })
    })
})

describe('failures', () => {
    // Proves a non-ok response reports its status only and never the response data, which may echo a key (kills M9).
    test('T6 401 reports the status and drops the data', async () => {
        const fetch: DecisionFetch = async () => ({ ok: false, status: 401, data: { error: 'bad credentials: Bearer k-1' } })
        const outcome = await runEmotionDecision(params({ fetch }))
        expect(outcome).toEqual({ kind: 'failed', reason: 'status', status: 401 })
        expect(JSON.stringify(outcome)).not.toContain('k-1')
        expect(JSON.stringify(outcome)).not.toContain('bad credentials')
    })
})

describe('deadlines', () => {
    // Proves a fetch that never settles and ignores the signal is cut at timeoutMs+graceMs, a late result is
    // dropped and nothing is left unhandled (kills M10 ceiling removed).
    test('T7 a fetch that ignores the signal times out at the ceiling', async () => {
        const { box, done } = start(params({ fetch: hangingFetch }))
        await vi.advanceTimersByTimeAsync(TIMEOUT + GRACE - 1)
        expect(box.outcome).toBeUndefined()
        await vi.advanceTimersByTimeAsync(1)
        await done
        expect(box.outcome).toEqual({ kind: 'failed', reason: 'timeout' })
        await flush()
        expect(unhandled).toEqual([])
    })

    // Proves a late response after the ceiling is dropped without an unhandled rejection or a changed outcome.
    test('T7 a late fetch result after the ceiling is dropped', async () => {
        let late: (r: DecisionResponse) => void = () => undefined
        const fetch: DecisionFetch = () => new Promise<DecisionResponse>((resolve) => { late = resolve })
        const { box, done } = start(params({ fetch }))
        await vi.advanceTimersByTimeAsync(TIMEOUT + GRACE)
        await done
        late(okResponse('happy'))
        await flush()
        expect(box.outcome).toEqual({ kind: 'failed', reason: 'timeout' })
        expect(unhandled).toEqual([])
        expect(error).not.toHaveBeenCalled()
    })

    // Proves the request's own deadline fires at exactly timeoutMs, below the ceiling: the fetch's signal is
    // aborted and the 400 it returns for that abort is read as a timeout, not a status (kills M6 and M6b).
    test('T7b a signal-honouring fetch is aborted at timeoutMs and reported as timeout', async () => {
        const seen: { args?: DecisionRequestArgs } = {}
        const { box, done } = start(params({ fetch: abortAwareFetch(seen) }))
        await vi.advanceTimersByTimeAsync(TIMEOUT - 1)
        expect(seen.args?.abortSignal.aborted).toBe(false)
        expect(box.outcome).toBeUndefined()
        await vi.advanceTimersByTimeAsync(1)
        await done
        expect(seen.args?.abortSignal.aborted).toBe(true)
        expect(box.outcome).toEqual({ kind: 'failed', reason: 'timeout' })
        expect(box.outcome).not.toHaveProperty('status')
    })

    // Proves a caller abort during the request ends the step as aborted at once, for a fetch that ignores the
    // signal and for one that answers 400 on abort (kills M11 abort mapped to failed).
    test('T8 caller abort mid-fetch is aborted', async () => {
        for (const fetch of [hangingFetch, abortAwareFetch()]) {
            const ctl = new AbortController()
            const { box, done } = start(params({ fetch, signal: ctl.signal }))
            await flush()
            expect(box.outcome).toBeUndefined()
            ctl.abort()
            await vi.advanceTimersByTimeAsync(0)
            await done
            expect(box.outcome).toEqual({ kind: 'aborted' })
        }
    })

    // Proves a key reader that never settles is bounded by the ceiling and no request starts (kills M18 race wraps
    // only the fetch, M10).
    test('T9 a key read that never settles times out at the ceiling without a fetch', async () => {
        const fetch = vi.fn(async () => okResponse('happy'))
        const { box, done } = start(params({ readKey: () => new Promise<string>(() => undefined), fetch }))
        await vi.advanceTimersByTimeAsync(TIMEOUT + GRACE - 1)
        expect(box.outcome).toBeUndefined()
        await vi.advanceTimersByTimeAsync(1)
        await done
        expect(box.outcome).toEqual({ kind: 'failed', reason: 'timeout' })
        expect(fetch).not.toHaveBeenCalled()
    })

    // Proves a caller abort while the key is being read ends the step at once with no request (kills M18).
    test('T9b caller abort while the key read is pending is aborted without a fetch', async () => {
        const fetch = vi.fn(async () => okResponse('happy'))
        const ctl = new AbortController()
        const { box, done } = start(params({ readKey: () => new Promise<string>(() => undefined), fetch, signal: ctl.signal }))
        await flush()
        ctl.abort()
        await vi.advanceTimersByTimeAsync(0)
        await done
        expect(box.outcome).toEqual({ kind: 'aborted' })
        expect(fetch).not.toHaveBeenCalled()
    })

    // Proves a key that arrives after the step was abandoned starts no request and raises no error (kills M19 no
    // abandonment check before the fetch).
    test('T9c a key read that resolves after the ceiling sends nothing', async () => {
        let give: (key: string) => void = () => undefined
        const fetch = vi.fn(async () => okResponse('happy'))
        const readKey = () => new Promise<string>((resolve) => { give = resolve })
        const { box, done } = start(params({ readKey, fetch }))
        await vi.advanceTimersByTimeAsync(TIMEOUT + GRACE)
        await done
        give('k-1')
        await vi.advanceTimersByTimeAsync(TIMEOUT)
        expect(box.outcome).toEqual({ kind: 'failed', reason: 'timeout' })
        expect(fetch).not.toHaveBeenCalled()
        expect(error).not.toHaveBeenCalled()
        expect(unhandled).toEqual([])
    })

    // Proves a late key-read stop after the ceiling is swallowed: no console warning carries the error.
    test('a late key stop after the ceiling is not logged', async () => {
        let fail: (e: unknown) => void = () => undefined
        const readKey = () => new Promise<string>((_resolve, reject) => { fail = reject })
        const { done } = start(params({ readKey }))
        await vi.advanceTimersByTimeAsync(TIMEOUT + GRACE)
        await done
        warn.mockClear()
        fail(new VaultKeyUnavailableError('late'))
        await vi.advanceTimersByTimeAsync(0)
        expect(warn).not.toHaveBeenCalled()
        expect(unhandled).toEqual([])
    })

    // Proves an already-aborted signal starts nothing.
    test('an already aborted signal reads no key', async () => {
        const readKey = vi.fn(() => 'k-1')
        const ctl = new AbortController()
        ctl.abort()
        expect(await runEmotionDecision(params({ readKey, signal: ctl.signal }))).toEqual({ kind: 'aborted' })
        expect(readKey).not.toHaveBeenCalled()
    })

    // Proves the request's abort signal follows the caller's stop.
    test('the fetch signal aborts when the caller aborts', async () => {
        const seen: { args?: DecisionRequestArgs } = {}
        const ctl = new AbortController()
        const { done } = start(params({ fetch: abortAwareFetch(seen), signal: ctl.signal }))
        await flush()
        expect(seen.args?.abortSignal.aborted).toBe(false)
        ctl.abort()
        await vi.advanceTimersByTimeAsync(0)
        await done
        expect(seen.args?.abortSignal.aborted).toBe(true)
    })
})

describe('notices', () => {
    const status = (n: number): DecisionOutcome => ({ kind: 'failed', reason: 'status', status: n })
    // Proves one notice per class per page session, none for timeout, abort, skip, pick and noPick (kills M20
    // notice every failure, M21 class without status, M22 timeout notifies).
    test('T9d shouldNotify once per class', () => {
        expect(shouldNotify(status(500))).toBe(true)
        expect(shouldNotify(status(500))).toBe(false)
        expect(shouldNotify(status(404))).toBe(true)
        expect(shouldNotify(status(404))).toBe(false)
        expect(shouldNotify({ kind: 'failed', reason: 'timeout' })).toBe(false)
        expect(shouldNotify({ kind: 'aborted' })).toBe(false)
        expect(shouldNotify({ kind: 'skipped', reason: 'noLabels' })).toBe(false)
        expect(shouldNotify({ kind: 'pick', label: 'sad' })).toBe(false)
        expect(shouldNotify({ kind: 'noPick' })).toBe(false)
        expect(shouldNotify({ kind: 'noKey' })).toBe(true)
        expect(shouldNotify({ kind: 'noKey' })).toBe(false)
        expect(shouldNotify({ kind: 'keyStop', message: 'a' })).toBe(true)
        expect(shouldNotify({ kind: 'keyStop', message: 'b' })).toBe(false)
        expect(shouldNotify({ kind: 'failed', reason: 'error' })).toBe(true)
        expect(shouldNotify({ kind: 'failed', reason: 'error' })).toBe(false)
    })

    // Proves a success does not reset the notified classes.
    test('a pick between failures does not reopen a class', () => {
        expect(shouldNotify(status(500))).toBe(true)
        expect(shouldNotify({ kind: 'pick', label: 'sad' })).toBe(false)
        expect(shouldNotify(status(500))).toBe(false)
    })
})
