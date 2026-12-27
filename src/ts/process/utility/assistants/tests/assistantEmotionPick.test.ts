// @vitest-environment node
/**
 * T10, T11 and T13: the emotion pick and its device and decision adapters (guard for a new API: there is no earlier
 * behaviour to fail). T10 drives the picker over fake adapters. T11 drives the REAL `HypaProcesser` over a fake
 * `runEmbedding`, and T13 the REAL `runEmotionDecision` over a fake `globalFetch`. Nothing here says anything about the
 * real embedding model or service.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const h = vi.hoisted(() => ({
    db: {} as Record<string, unknown>,
    key: '',
    embedCalls: [] as Array<{ texts: string[], model: string }>,
    vectors: new Map<string, number[]>(),
    fetchCalls: [] as Array<{ url: string, args: { headers: Record<string, string>, body: { state: string, questions: { emotion: { criteria: Record<string, string> } } }, abortSignal: AbortSignal } }>,
    fetchReply: { ok: true, status: 200, data: {} as unknown },
}))

vi.mock('src/ts/storage/database.svelte', () => ({ getDatabase: () => h.db }))
vi.mock('src/ts/platform', () => ({ isMobile: false, isTauri: false, isNodeServer: false }))
vi.mock('src/ts/globalApi.svelte', () => ({
    globalFetch: vi.fn(async (url: string, args: (typeof h.fetchCalls)[number]['args']) => {
        h.fetchCalls.push({ url, args })
        return h.fetchReply
    }),
}))
vi.mock('src/ts/process/transformers', () => ({
    runEmbedding: vi.fn(async (texts: string[], model: string) => {
        h.embedCalls.push({ texts, model })
        return texts.map((text) => Float32Array.from(h.vectors.get(text) ?? [0, 0, 1]))
    }),
}))
vi.mock('src/ts/process/request/secretKey', () => ({ currentKey: vi.fn(async () => h.key) }))
vi.mock('src/ts/secretRef', () => ({ resolveSecretForProxy: async (value: string) => value, resolveSecret: async (value: string) => value }))
vi.mock('src/ts/connections/serviceKeys', () => ({ isKeyReadStop: () => false, currentServiceKey: async () => '' }))
vi.mock('src/ts/util', () => ({ appendLastPath: (a: string, b: string) => `${a}/${b}` }))
vi.mock('localforage', () => ({ default: { createInstance: () => ({ getItem: async () => null, setItem: async () => {} }) } }))

import { emotionAdapters, EMOTION_PICK_LIMIT_MS, pickAssistantEmotion, type EmotionAdapter, type EmotionOutcome } from '../assistantEmotionPick'
import { interceptorGuardOf } from '../../../request/interceptorSuppression'
import { DECISION_URL, resetDecisionNotices, shouldNotify } from '../../../emotionDecision'

const KEY = 'assets/probe.png'
const viewOf = (method: 'off' | 'device' | 'model' | 'decision', ...names: string[]) =>
    ({ emotionMethod: method, states: new Map(['done', ...names].map((name) => [name, KEY])) })

function adaptersOf(adapter: EmotionAdapter): typeof emotionAdapters {
    return { device: adapter, model: adapter, decision: adapter }
}

interface Deferred { promise: Promise<EmotionOutcome>, resolve: (outcome: EmotionOutcome) => void, reject: (error: unknown) => void }

function deferred(): Deferred {
    let resolve: Deferred['resolve'] = () => {}
    let reject: Deferred['reject'] = () => {}
    const promise = new Promise<EmotionOutcome>((yes, no) => { resolve = yes; reject = no })
    return { promise, resolve, reject }
}

/** Follows a pick without awaiting it, so a pick that never ends fails by assertion. */
function watch(pick: Promise<EmotionOutcome>) {
    const state: { done: boolean, value?: EmotionOutcome, error?: unknown } = { done: false }
    pick.then((value) => { state.done = true; state.value = value }, (error: unknown) => { state.done = true; state.error = error })
    return state
}

const flush = async () => { for (let i = 0; i < 20; i++) await Promise.resolve() }

beforeEach(() => {
    h.db = { hypaModel: 'openai3small', hypaCustomSettings: {}, supaMemoryKey: '' }
    h.key = 'synthetic-key'
    h.embedCalls.length = 0
    h.vectors.clear()
    h.fetchCalls.length = 0
    h.fetchReply = { ok: true, status: 200, data: {} }
    resetDecisionNotices()
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.spyOn(console, 'log').mockImplementation(() => {})
})

afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
})

describe('T10 the picker', () => {
    const live = () => new AbortController().signal

    test('off, no emotion images and a hidden-only reply ask nothing and pick nothing', async () => {
        const adapter = vi.fn<EmotionAdapter>(async () => ({ kind: 'pick', name: 'happy' }))
        const options = { adapters: adaptersOf(adapter) }
        expect(await pickAssistantEmotion(viewOf('off', 'happy', 'sad'), 'Hi', live(), options)).toEqual({ kind: 'none' })
        expect(await pickAssistantEmotion(viewOf('off', 'happy'), 'Hi', live(), options)).toEqual({ kind: 'none' })
        expect(await pickAssistantEmotion(viewOf('model'), 'Hi', live(), options)).toEqual({ kind: 'none' })
        expect(await pickAssistantEmotion({ emotionMethod: 'model', states: null }, 'Hi', live(), options)).toEqual({ kind: 'none' })
        expect(await pickAssistantEmotion(viewOf('model', 'happy', 'sad'), '<think>secret', live(), options)).toEqual({ kind: 'none' })
        expect(adapter).not.toHaveBeenCalled()
    })

    test('one emotion image is picked with no request, also for a hidden-only reply', async () => {
        const adapter = vi.fn<EmotionAdapter>(async () => ({ kind: 'none' }))
        const options = { adapters: adaptersOf(adapter) }
        expect(await pickAssistantEmotion(viewOf('model', 'happy'), 'Hi', live(), options)).toEqual({ kind: 'pick', name: 'happy' })
        expect(await pickAssistantEmotion(viewOf('decision', 'happy'), '<think>secret', live(), options)).toEqual({ kind: 'pick', name: 'happy' })
        expect(adapter).not.toHaveBeenCalled()
    })

    test('the adapter of the method gets the labels and the visible tail only', async () => {
        const adapter = vi.fn<EmotionAdapter>(async () => ({ kind: 'pick', name: 'sad' }))
        const outcome = await pickAssistantEmotion(viewOf('model', 'happy', 'sad'), '<think>CANARY</think>Oh no.', live(), { adapters: adaptersOf(adapter) })
        expect(outcome).toEqual({ kind: 'pick', name: 'sad' })
        expect(adapter.mock.calls[0][0]).toEqual({ labels: ['happy', 'sad'], text: 'Oh no.' })
    })

    test('a thrown error is a failure of the method, not a rejection', async () => {
        const options = { adapters: adaptersOf(async () => { throw new Error('boom') }) }
        const view = (method: 'device' | 'model' | 'decision') => viewOf(method, 'happy', 'sad')
        expect(await pickAssistantEmotion(view('device'), 'Hi', live(), options)).toEqual({ kind: 'failed', cause: 'device' })
        expect(await pickAssistantEmotion(view('model'), 'Hi', live(), options)).toEqual({ kind: 'failed', cause: 'model' })
        expect(await pickAssistantEmotion(view('decision'), 'Hi', live(), options)).toEqual({ kind: 'failed', cause: 'decision', status: '-' })
    })

    test('a name outside the labels is none', async () => {
        const options = { adapters: adaptersOf(async () => ({ kind: 'pick', name: 'done' })) }
        expect(await pickAssistantEmotion(viewOf('model', 'happy', 'sad'), 'Hi', live(), options)).toEqual({ kind: 'none' })
    })

    test('an abort ends the pick at once and the adapter is told', async () => {
        const controller = new AbortController()
        const held = deferred()
        let seen: AbortSignal | undefined
        const state = watch(pickAssistantEmotion(viewOf('model', 'happy', 'sad'), 'Hi', controller.signal, {
            adapters: adaptersOf((_ask, signal) => { seen = signal; return held.promise }),
        }))
        await flush()
        controller.abort()
        await flush()
        expect(state).toEqual({ done: true, value: { kind: 'none' } })
        expect(seen?.aborted).toBe(true)
        held.resolve({ kind: 'pick', name: 'happy' })
    })

    async function timedOut(method: 'device' | 'model' | 'decision') {
        vi.useFakeTimers()
        const controller = new AbortController()
        const held = deferred()
        const onLateFailure = vi.fn()
        const state = watch(pickAssistantEmotion(viewOf(method, 'happy', 'sad'), 'Hi', controller.signal, {
            adapters: adaptersOf(() => held.promise),
            onLateFailure,
        }))
        await vi.advanceTimersByTimeAsync(EMOTION_PICK_LIMIT_MS)
        expect(state).toEqual({ done: true, value: { kind: 'none' } })
        return { controller, held, onLateFailure }
    }

    test('after the limit a device failure is told once', async () => {
        const { held, onLateFailure } = await timedOut('device')
        held.reject(new Error('late'))
        await vi.advanceTimersByTimeAsync(0)
        expect(onLateFailure.mock.calls).toEqual([[{ cause: 'device' }]])
    })

    test.each(['model', 'decision'] as const)('after the limit a %s failure is not told', async (method) => {
        const { held, onLateFailure } = await timedOut(method)
        held.reject(new Error('late'))
        await vi.advanceTimersByTimeAsync(0)
        expect(onLateFailure).not.toHaveBeenCalled()
    })

    test('after the limit a late device pick is dropped', async () => {
        const { held, onLateFailure } = await timedOut('device')
        held.resolve({ kind: 'pick', name: 'happy' })
        await vi.advanceTimersByTimeAsync(0)
        expect(onLateFailure).not.toHaveBeenCalled()
    })

    test('a late device failure of an aborted pick is not told', async () => {
        const { controller, held, onLateFailure } = await timedOut('device')
        controller.abort()
        held.reject(new Error('late'))
        await vi.advanceTimersByTimeAsync(0)
        expect(onLateFailure).not.toHaveBeenCalled()
    })
})

describe('T11 the device adapter', () => {
    test('embeds with the local E5 model and its prefixes, never a remote service, and the best score wins', async () => {
        const { globalFetch } = await import('src/ts/globalApi.svelte')
        h.vectors.set('passage: emotion:sad', [0, 1, 0])
        h.vectors.set('passage: emotion:very happy', [1, 0, 0])
        h.vectors.set('query: What a day!', [1, 0.1, 0])

        const outcome = await pickAssistantEmotion(viewOf('device', 'sad', 'very happy'), 'What a day!', new AbortController().signal)

        expect(outcome).toEqual({ kind: 'pick', name: 'very happy' })
        expect(h.embedCalls.map((call) => call.model)).toEqual(h.embedCalls.map(() => 'Xenova/multilingual-e5-small'))
        expect(h.embedCalls.flatMap((call) => call.texts)).toEqual(['passage: emotion:sad', 'passage: emotion:very happy', 'query: What a day!'])
        expect(globalFetch).not.toHaveBeenCalled()
    })

    test('a capitalised name is embedded in lower case and picked as it is stored', async () => {
        h.vectors.set('passage: emotion:sad', [0, 1, 0])
        h.vectors.set('passage: emotion:very happy', [1, 0, 0])
        h.vectors.set('query: What a day!', [1, 0.1, 0])

        const outcome = await pickAssistantEmotion(viewOf('device', 'SAD', 'Very Happy'), 'What a day!', new AbortController().signal)

        expect(outcome).toEqual({ kind: 'pick', name: 'Very Happy' })
        expect(h.embedCalls.flatMap((call) => call.texts)).toEqual(['passage: emotion:sad', 'passage: emotion:very happy', 'query: What a day!'])
    })
})

describe('T12 the model adapter', () => {
    test('sends its request under a signal closed to every plugin', async () => {
        const requestChatDataMain = vi.fn(async (_arg: unknown, _model: string, _signal: AbortSignal) => ({ type: 'success', result: '{"emotion":"happy"}' }))
        vi.doMock('../../../request/request', () => ({ requestChatDataMain }))
        try {
            await pickAssistantEmotion(viewOf('model', 'happy', 'sad'), 'Great news.', new AbortController().signal)
        } finally {
            vi.doUnmock('../../../request/request')
        }
        expect(requestChatDataMain).toHaveBeenCalledTimes(1)
        expect(interceptorGuardOf(requestChatDataMain.mock.calls[0][2])).toBe('closed')
    })
})

describe('T13 the decision adapter', () => {
    const view = viewOf('decision', 'Very Happy', '嬉しい')
    const pick = () => pickAssistantEmotion(view, 'Great news.', new AbortController().signal)

    test('sends the labels byte for byte with the key, under a signal closed to every plugin', async () => {
        h.fetchReply = { ok: true, status: 200, data: { answers: { emotion: { type: 'choice', choice: '嬉しい' } } } }

        expect(await pick()).toEqual({ kind: 'pick', name: '嬉しい' })

        expect(h.fetchCalls).toHaveLength(1)
        const [{ url, args }] = h.fetchCalls
        expect(url).toBe(DECISION_URL)
        expect(args.headers.Authorization).toBe('Bearer synthetic-key')
        expect(Object.keys(args.body.questions.emotion.criteria)).toEqual(['Very Happy', '嬉しい'])
        expect(args.body.state).toBe('Great news.')
        expect(interceptorGuardOf(args.abortSignal)).toBe('closed')
    })

    test('no key gives no-key and no request', async () => {
        h.key = ''
        expect(await pick()).toEqual({ kind: 'failed', cause: 'no-key' })
        expect(h.fetchCalls).toEqual([])
    })

    test('a failed status is told with its status and leaves the roleplay notices alone', async () => {
        h.fetchReply = { ok: false, status: 402, data: {} }
        expect(await pick()).toEqual({ kind: 'failed', cause: 'decision', status: '402' })
        h.key = ''
        await pick()
        expect(shouldNotify({ kind: 'noKey' })).toBe(true)
        expect(shouldNotify({ kind: 'failed', reason: 'status', status: 402 })).toBe(true)
    })
})
