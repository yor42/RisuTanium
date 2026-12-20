// @vitest-environment node

/**
 * The speech player driver, `../player`: stop, refusal and isolation lifecycle, plus the dispatch,
 * control and `onChange` contract. Invariants pinned here: a Stop in any phase leaves no later start,
 * no token and a context closed once; Resume and Retry are refused with the stop reason after any stop;
 * a session Stop touches no generation, era, other token or foreign clip; `onChange` fires once per
 * distinct snapshot after the drain and a control called from adapter code inside an effect changes nothing.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { resetSpeechPlayerForTest, startSpeechSession, type SpeechSession, type SpeechSessionSnapshot } from '../player'
import { beginClip, cancelTTSPlayback, currentTTSSignal, startClip } from '../../../ttsPlayback'
import { beginInFlight, inFlightKinds, resetInFlightForTest } from '../../../inFlightWork'
import { createOpenAIClipAdapter } from '../adapters/openaiClip'
import type { SpeechTransport } from '../transport'
import type { SpeechAdapter, SpeechFailure, SpeechRequest, SpeechStartResult } from '../types'

class FakeNode {
    buffer: { length: number } | null = null
    onended: (() => void) | null = null
    ended = false
    connect = vi.fn()
    disconnect = vi.fn()
    start = vi.fn()
    stop = vi.fn()
}

class FakeAudioContext {
    static instances: FakeAudioContext[] = []
    nodes: FakeNode[] = []
    pendingDecodes: Array<{ resolve: () => void }> = []
    destination = {}
    state = 'running'
    close = vi.fn(async () => {})
    constructor() {
        FakeAudioContext.instances.push(this)
    }
    decodeAudioData(data: ArrayBuffer): Promise<{ duration: number, length: number }> {
        return new Promise((resolve) => {
            this.pendingDecodes.push({ resolve: () => resolve({ duration: 1, length: data.byteLength }) })
        })
    }
    resume(): Promise<void> {
        this.state = 'running'
        return Promise.resolve()
    }
    createBufferSource() {
        const node = new FakeNode()
        this.nodes.push(node)
        return node
    }
    createGain() {
        return { gain: { value: 1 }, connect: vi.fn() }
    }
}

interface Call {
    request: SpeechRequest
    signal: AbortSignal
    resolve(result: SpeechStartResult): void
}

function scriptedClipAdapter(onStart?: (index: number) => void) {
    const calls: Call[] = []
    const adapter: SpeechAdapter = {
        capabilities: () => ({ output: 'clip', voices: 'implicit', locality: 'unknown', features: new Set(), availability: 'available' }),
        start(request, signal) {
            const end = beginInFlight('tts')
            onStart?.(calls.length)
            return new Promise<SpeechStartResult>((resolve) => {
                calls.push({ request, signal, resolve: (result) => { end(); resolve(result) } })
            })
        },
    }
    return { adapter, calls }
}

const clipOk = (index: number): SpeechStartResult => ({
    ok: true,
    output: { kind: 'clip', bytes: new Uint8Array(index + 1).buffer, mimeType: 'audio/mpeg', era: currentTTSSignal() },
})
const failed = (kind: SpeechFailure['kind']): SpeechStartResult => ({ ok: false, failure: { kind } })
const requests = (count: number): SpeechRequest[] => Array.from({ length: count }, (_, index) => ({ text: `item ${index}` }))

async function flush(): Promise<void> {
    for (let turn = 0; turn < 30; turn += 1) await Promise.resolve()
}

const nodes = () => FakeAudioContext.instances.flatMap((context) => context.nodes)
const started = () => nodes().filter((node) => node.start.mock.calls.length > 0)
const endNode = async (node: FakeNode) => {
    node.ended = true
    node.onended?.()
    await flush()
}
const finishDecode = async () => {
    FakeAudioContext.instances[0].pendingDecodes.shift()?.resolve()
    await flush()
}

beforeEach(() => {
    FakeAudioContext.instances = []
    vi.stubGlobal('AudioContext', FakeAudioContext)
})

afterEach(() => {
    resetSpeechPlayerForTest()
    cancelTTSPlayback()
    resetInFlightForTest()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
})

describe('Stop in every phase (P3)', () => {
    it('while fetching: aborts the fetch, starts nothing later and holds no token', async () => {
        const { adapter, calls } = scriptedClipAdapter()
        const session = startSpeechSession(adapter, requests(3))
        session.stop()
        expect(calls[0].signal.aborted).toBe(true)
        calls[0].resolve(clipOk(0))
        await flush()
        expect(calls).toHaveLength(1)
        expect(FakeAudioContext.instances).toHaveLength(0)
        expect(inFlightKinds()).not.toContain('tts')
        await session.idle()
    })

    it('while decoding: nothing starts, the context is closed once', async () => {
        const { adapter, calls } = scriptedClipAdapter()
        const session = startSpeechSession(adapter, requests(3))
        calls[0].resolve(clipOk(0))
        await flush()
        session.stop()
        await finishDecode()
        expect(started()).toHaveLength(0)
        expect(calls).toHaveLength(1)
        expect(FakeAudioContext.instances[0].close).toHaveBeenCalledTimes(1)
        expect(inFlightKinds()).not.toContain('tts')
    })

    it('while playing: stops the node, starts no later item, closes the context once', async () => {
        const { adapter, calls } = scriptedClipAdapter()
        const session = startSpeechSession(adapter, requests(3))
        calls[0].resolve(clipOk(0))
        await flush()
        await finishDecode()
        expect(calls).toHaveLength(2)
        session.stop()
        expect(started()[0].stop).toHaveBeenCalledTimes(1)
        expect(calls[1].signal.aborted).toBe(true)
        calls[1].resolve(clipOk(1))
        await flush()
        expect(started()).toHaveLength(1)
        expect(calls).toHaveLength(2)
        expect(FakeAudioContext.instances[0].close).toHaveBeenCalledTimes(1)
        expect(inFlightKinds()).not.toContain('tts')
    })

    it('while a loaded item is held: drops it, starts nothing, closes the context once', async () => {
        const { adapter, calls } = scriptedClipAdapter()
        const session = startSpeechSession(adapter, requests(3))
        calls[0].resolve(clipOk(0))
        await flush()
        await finishDecode()
        calls[1].resolve(clipOk(1))
        await flush()
        await finishDecode()
        session.stop()
        await flush()
        expect(started()).toHaveLength(1)
        expect(calls).toHaveLength(2)
        expect(FakeAudioContext.instances[0].close).toHaveBeenCalledTimes(1)
        expect(inFlightKinds()).not.toContain('tts')
    })
})

describe('refusals after a stop (P10)', () => {
    const refused = (session: SpeechSession, kind: SpeechFailure['kind']) => {
        expect(session.resume()).toEqual({ ok: false, failure: { kind } })
        expect(session.retry()).toEqual({ ok: false, failure: { kind } })
        expect(session.skip()).toBe(false)
    }

    it('after Stop', () => {
        const session = startSpeechSession(scriptedClipAdapter().adapter, requests(2))
        session.stop()
        refused(session, 'stopped')
    })

    it('after the session is superseded by another', () => {
        const first = startSpeechSession(scriptedClipAdapter().adapter, requests(2))
        startSpeechSession(scriptedClipAdapter().adapter, requests(2))
        expect(first.snapshot()).toMatchObject({ state: 'stopped', stopReason: 'stopped' })
        refused(first, 'stopped')
    })

    it('after the caller aborts, with reason aborted, and after an abort that came before the start', () => {
        const controller = new AbortController()
        const session = startSpeechSession(scriptedClipAdapter().adapter, requests(2), { signal: controller.signal })
        controller.abort()
        expect(session.snapshot()).toMatchObject({ state: 'stopped', stopReason: 'aborted' })
        refused(session, 'aborted')

        const early = new AbortController()
        early.abort()
        const { adapter, calls } = scriptedClipAdapter()
        const late = startSpeechSession(adapter, requests(2), { signal: early.signal })
        expect(calls).toHaveLength(0)
        expect(late.snapshot()).toMatchObject({ state: 'stopped', stopReason: 'aborted' })
        refused(late, 'aborted')
    })

    it('after a global stop of the playback era', () => {
        const session = startSpeechSession(scriptedClipAdapter().adapter, requests(2))
        cancelTTSPlayback()
        expect(session.snapshot()).toMatchObject({ state: 'stopped', stopReason: 'stopped' })
        refused(session, 'stopped')
    })
})

describe('finish and liveness edges', () => {
    it('an empty list with an already aborted caller signal settles idle() and leaves the next session unaffected', async () => {
        const early = new AbortController()
        early.abort()
        const empty = startSpeechSession(scriptedClipAdapter().adapter, [], { signal: early.signal })
        let settled = false
        void empty.idle().then(() => { settled = true })
        await flush()
        expect(settled).toBe(true)
        expect(inFlightKinds()).not.toContain('tts')

        const { adapter, calls } = scriptedClipAdapter()
        const next = startSpeechSession(adapter, requests(1))
        expect(calls).toHaveLength(1)
        expect(next.snapshot().state).toBe('running')
    })

    it('a listener that calls Stop in the tick a prefetch settles opens no second context and closes the first once', async () => {
        const holder: { session?: SpeechSession } = {}
        const { adapter, calls } = scriptedClipAdapter()
        holder.session = startSpeechSession(adapter, requests(3), {
            onChange: (snapshot) => {
                if (snapshot.state === 'running' && snapshot.index === 1) holder.session?.stop()
            },
        })
        calls[0].resolve(clipOk(0))
        await flush()
        await finishDecode()
        expect(calls).toHaveLength(2)
        // the prefetch settles and the playing clip ends in the same task, before any continuation runs
        calls[1].resolve(clipOk(1))
        const playing = started()[0]
        playing.ended = true
        playing.onended?.()
        await flush()
        expect(holder.session.snapshot().state).toBe('stopped')
        expect(FakeAudioContext.instances).toHaveLength(1)
        expect(FakeAudioContext.instances[0].close).toHaveBeenCalledTimes(1)
        expect(FakeAudioContext.instances[0].pendingDecodes).toHaveLength(0)
        expect(inFlightKinds()).not.toContain('tts')
    })
})

describe('isolation (P14)', () => {
    it('Stop touches no generation, era, other token or foreign clip', async () => {
        const generation = new AbortController()
        const endChat = beginInFlight('chat')
        const era = currentTTSSignal()
        const legacyContext = new FakeAudioContext()
        const legacy = beginClip(legacyContext as unknown as AudioContext)
        const legacyBuffer = { duration: 1 } as unknown as AudioBuffer
        expect(startClip(legacy, legacyBuffer, era)).toBe(true)

        const { adapter, calls } = scriptedClipAdapter()
        const session = startSpeechSession(adapter, requests(2))
        calls[0].resolve(clipOk(0))
        await flush()
        FakeAudioContext.instances[1].pendingDecodes.shift()?.resolve()
        await flush()
        session.stop()
        await flush()

        expect(generation.signal.aborted).toBe(false)
        expect(currentTTSSignal()).toBe(era)
        expect(era.aborted).toBe(false)
        expect(inFlightKinds()).toContain('chat')
        expect(legacyContext.nodes[0].stop).not.toHaveBeenCalled()
        expect(legacyContext.close).not.toHaveBeenCalled()
        endChat()
    })
})

describe('real clip adapter (P13)', () => {
    it('Stop aborts the transport request of the prefetch', async () => {
        const signals: AbortSignal[] = []
        const transport: SpeechTransport = (_url, request) => {
            signals.push(request.signal)
            if (signals.length === 1) {
                return Promise.resolve(new Response(new Uint8Array([1, 2, 3]), { status: 200, headers: { 'content-type': 'audio/mpeg' } }))
            }
            return new Promise<Response>((_resolve, reject) => {
                request.signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')), { once: true })
            })
        }
        const built = createOpenAIClipAdapter({
            baseUrl: 'https://tts.example.com/v1', model: 'm', voice: 'v', format: 'mp3', key: null, allowPrivate: false,
        }, { transport })
        if (!built.ok) throw new Error('adapter refused')
        const session = startSpeechSession(built.adapter, requests(2))
        await flush()
        await finishDecode()
        expect(signals).toHaveLength(2)
        expect(signals[1].aborted).toBe(false)
        session.stop()
        expect(signals[1].aborted).toBe(true)
        await flush()
        expect(inFlightKinds()).not.toContain('tts')
    })
})

describe('onChange and the control contract (P19)', () => {
    it('fires once per distinct snapshot after the drain across a failure, a retry and the end', async () => {
        const seen: SpeechSessionSnapshot[] = []
        const { adapter, calls } = scriptedClipAdapter()
        const session = startSpeechSession(adapter, requests(2), { onChange: (snapshot) => { seen.push(snapshot) } })
        calls[0].resolve(clipOk(0))
        await flush()
        await finishDecode()
        calls[1].resolve(failed('network'))
        await flush()
        await endNode(started()[0])
        expect(session.retry()).toEqual({ ok: true })
        calls[2].resolve(clipOk(1))
        await flush()
        await finishDecode()
        await endNode(started()[1])
        expect(seen.map((snapshot) => [snapshot.state, snapshot.index])).toEqual([
            ['running', 0], ['failed', 1], ['running', 1], ['done', 2],
        ])
        expect(seen[1].failure).toEqual({ kind: 'network' })
    })

    it('lets a listener call controls: Retry on a failed snapshot answers ok at once', async () => {
        const replies: unknown[] = []
        const holder: { session?: SpeechSession } = {}
        const { adapter, calls } = scriptedClipAdapter()
        holder.session = startSpeechSession(adapter, requests(1), {
            onChange: (snapshot) => {
                if (snapshot.state === 'failed') replies.push(holder.session?.retry())
            },
        })
        calls[0].resolve(failed('network'))
        await flush()
        expect(replies).toEqual([{ ok: true }])
        expect(calls).toHaveLength(2)
        expect(holder.session.snapshot().state).toBe('running')
    })

    it('refuses Resume, Retry and Skip from adapter code inside an effect and queues Pause until the dispatch drains', async () => {
        const holder: { session?: SpeechSession } = {}
        const inside: unknown[] = []
        let stateInside = ''
        const { adapter, calls } = scriptedClipAdapter((index) => {
            if (index !== 1 || !holder.session) return
            inside.push(holder.session.resume(), holder.session.retry(), holder.session.skip())
            // Pause has no answer; it is queued and applies only after the running dispatch drains
            holder.session.pause()
            stateInside = holder.session.snapshot().state
        })
        holder.session = startSpeechSession(adapter, requests(3))
        holder.session.pause()
        calls[0].resolve(clipOk(0))
        await flush()
        await finishDecode()
        expect(holder.session.snapshot().state).toBe('paused')
        expect(calls).toHaveLength(1)
        expect(holder.session.resume()).toEqual({ ok: true })
        // resuming started item 1 inside the dispatch; the adapter's own control calls were refused
        expect(calls).toHaveLength(2)
        expect(inside).toEqual([{ ok: false, failure: { kind: 'invalid-input' } }, { ok: false, failure: { kind: 'invalid-input' } }, false])
        expect(stateInside).toBe('running')
        expect(holder.session.snapshot()).toMatchObject({ state: 'pausing', index: 0 })
    })

    it('survives a throwing listener', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
        const { adapter, calls } = scriptedClipAdapter()
        const session = startSpeechSession(adapter, requests(1), { onChange: () => { throw new Error('listener broke') } })
        calls[0].resolve(clipOk(0))
        await flush()
        await finishDecode()
        await endNode(started()[0])
        expect(session.snapshot().state).toBe('done')
        expect(warn).toHaveBeenCalled()
    })
})
