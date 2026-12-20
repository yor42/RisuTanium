// @vitest-environment node

/**
 * The speech player driver, `../player`, with a scripted clip adapter, a fake audio context with manual
 * decode and a deferred fetch. Invariants pinned here: items play in order with one source node at a
 * time even when loads finish early; one audio context per run, created at the first decode; a decode or
 * network failure leaves a recoverable position with one start per index and no token.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { resetSpeechPlayerForTest, startSpeechSession } from '../player'
import { cancelTTSPlayback, currentTTSSignal } from '../../../ttsPlayback'
import { beginInFlight, inFlightKinds, resetInFlightForTest } from '../../../inFlightWork'
import type { SpeechAdapter, SpeechFailure, SpeechRequest, SpeechStartResult } from '../types'

const ctl = { decode: 'manual' as 'manual' | 'reject', state: 'running' as 'running' | 'suspended', resume: 'now' as 'now' | 'manual' }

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
    pendingResumes: Array<() => void> = []
    destination = {}
    state: string = ctl.state
    close = vi.fn(async () => {})
    constructor() {
        FakeAudioContext.instances.push(this)
    }
    decodeAudioData(data: ArrayBuffer): Promise<{ duration: number, length: number }> {
        if (ctl.decode === 'reject') return Promise.reject(new DOMException('bad audio', 'EncodingError'))
        return new Promise((resolve) => {
            this.pendingDecodes.push({ resolve: () => resolve({ duration: 1, length: data.byteLength }) })
        })
    }
    resume(): Promise<void> {
        if (ctl.resume === 'now') {
            this.state = 'running'
            return Promise.resolve()
        }
        return new Promise((resolve) => {
            this.pendingResumes.push(() => {
                this.state = 'running'
                resolve()
            })
        })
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

function scriptedClipAdapter() {
    const calls: Call[] = []
    // how many nodes had started when each start() was called: a prefetch must follow its predecessor's scheduling
    const startedAtCall: number[] = []
    const adapter: SpeechAdapter = {
        capabilities: () => ({ output: 'clip', voices: 'implicit', locality: 'unknown', features: new Set(), availability: 'available' }),
        start(request, signal) {
            startedAtCall.push(started().length)
            const end = beginInFlight('tts')
            return new Promise<SpeechStartResult>((resolve) => {
                calls.push({ request, signal, resolve: (result) => { end(); resolve(result) } })
            })
        },
    }
    return { adapter, calls, startedAtCall }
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
const audibleNow = () => started().filter((node) => !node.ended)
const endNode = async (node: FakeNode) => {
    node.ended = true
    node.onended?.()
    await flush()
}
const finishDecode = async (context = FakeAudioContext.instances[0]) => {
    context.pendingDecodes.shift()?.resolve()
    await flush()
}

beforeEach(() => {
    ctl.decode = 'manual'
    ctl.state = 'running'
    ctl.resume = 'now'
    FakeAudioContext.instances = []
    vi.stubGlobal('AudioContext', FakeAudioContext)
})

afterEach(() => {
    resetSpeechPlayerForTest()
    cancelTTSPlayback()
    resetInFlightForTest()
    vi.unstubAllGlobals()
    vi.useRealTimers()
})

describe('order', () => {
    it('plays items in order with one source node at a time, even when a load finishes early (P1)', async () => {
        const { adapter, calls, startedAtCall } = scriptedClipAdapter()
        const session = startSpeechSession(adapter, requests(3))
        expect(calls).toHaveLength(1)
        expect(session.snapshot()).toMatchObject({ state: 'running', index: 0, count: 3 })

        calls[0].resolve(clipOk(0))
        await flush()
        await finishDecode()
        expect(audibleNow().map((node) => node.buffer?.length)).toEqual([1])
        expect(calls).toHaveLength(2)

        // item 1 loads while item 0 is still audible: it is held, never started on top of it
        calls[1].resolve(clipOk(1))
        await flush()
        await finishDecode()
        expect(audibleNow()).toHaveLength(1)
        expect(calls).toHaveLength(2)

        await endNode(started()[0])
        expect(audibleNow().map((node) => node.buffer?.length)).toEqual([2])
        expect(calls).toHaveLength(3)

        calls[2].resolve(clipOk(2))
        await flush()
        await finishDecode()
        expect(audibleNow()).toHaveLength(1)
        await endNode(started()[1])
        expect(audibleNow().map((node) => node.buffer?.length)).toEqual([3])
        await endNode(started()[2])
        expect(session.snapshot()).toMatchObject({ state: 'done', index: 3 })
        await session.idle()
        expect(started().map((node) => node.buffer?.length)).toEqual([1, 2, 3])
        expect(calls.map((call) => call.request.text)).toEqual(['item 0', 'item 1', 'item 2'])
        expect(startedAtCall).toEqual([0, 1, 2])
        expect(inFlightKinds()).not.toContain('tts')
    })

    it('creates one context per run, only at the first decode, and closes it once (P2b)', async () => {
        const { adapter, calls } = scriptedClipAdapter()
        const session = startSpeechSession(adapter, requests(2))
        await flush()
        expect(FakeAudioContext.instances).toHaveLength(0)
        calls[0].resolve(clipOk(0))
        await flush()
        expect(FakeAudioContext.instances).toHaveLength(1)
        await finishDecode()
        calls[1].resolve(clipOk(1))
        await flush()
        await finishDecode()
        await endNode(started()[0])
        await endNode(started()[1])
        await session.idle()
        expect(FakeAudioContext.instances).toHaveLength(1)
        expect(FakeAudioContext.instances[0].close).toHaveBeenCalledTimes(1)
    })

    it('starts no prefetch before the first clip is scheduled, however long the context takes to wake (P2)', async () => {
        ctl.state = 'suspended'
        ctl.resume = 'manual'
        const { adapter, calls, startedAtCall } = scriptedClipAdapter()
        startSpeechSession(adapter, requests(2))
        calls[0].resolve(clipOk(0))
        await flush()
        await finishDecode()
        expect(FakeAudioContext.instances[0].pendingResumes).toHaveLength(1)
        expect(started()).toHaveLength(0)
        expect(calls).toHaveLength(1)
        FakeAudioContext.instances[0].pendingResumes[0]()
        await flush()
        expect(started()).toHaveLength(1)
        expect(calls).toHaveLength(2)
        // the prefetch begins only after the first clip is scheduled, not when its `playing` is first raised
        expect(startedAtCall).toEqual([0, 1])
    })
})

describe('failures leave a recoverable position', () => {
    it('reports a decode failure as malformed at that index, with no token, and Retry starts it once (P5)', async () => {
        ctl.decode = 'reject'
        const { adapter, calls } = scriptedClipAdapter()
        const session = startSpeechSession(adapter, requests(2))
        calls[0].resolve(clipOk(0))
        await flush()
        expect(session.snapshot()).toMatchObject({ state: 'failed', index: 0, failure: { kind: 'malformed' } })
        expect(inFlightKinds()).not.toContain('tts')
        expect(calls).toHaveLength(1)

        ctl.decode = 'manual'
        expect(session.retry()).toEqual({ ok: true })
        expect(calls).toHaveLength(2)
        expect(calls[1].request.text).toBe('item 0')
        calls[1].resolve(clipOk(0))
        await flush()
        await finishDecode()
        expect(audibleNow()).toHaveLength(1)
        expect(calls).toHaveLength(3)
    })

    it('lets the playing item end, then fails at the next item, and starts nothing for ten minutes (P6)', async () => {
        const { adapter, calls } = scriptedClipAdapter()
        const session = startSpeechSession(adapter, requests(3))
        calls[0].resolve(clipOk(0))
        await flush()
        await finishDecode()
        vi.useFakeTimers()
        calls[1].resolve(failed('network'))
        await flush()
        expect(session.snapshot()).toMatchObject({ state: 'running', index: 0 })
        await endNode(started()[0])
        expect(session.snapshot()).toMatchObject({ state: 'failed', index: 1, failure: { kind: 'network' } })
        expect(inFlightKinds()).not.toContain('tts')
        await vi.advanceTimersByTimeAsync(10 * 60_000)
        expect(calls).toHaveLength(2)
        expect(session.retry()).toEqual({ ok: true })
        expect(calls).toHaveLength(3)
        expect(calls[2].request.text).toBe('item 1')
    })

    it('never decodes a clip that arrives after Stop (P7, clip half)', async () => {
        const { adapter, calls } = scriptedClipAdapter()
        const session = startSpeechSession(adapter, requests(2))
        session.stop()
        calls[0].resolve(clipOk(0))
        await flush()
        expect(FakeAudioContext.instances).toHaveLength(0)
        expect(calls).toHaveLength(1)
        expect(session.snapshot()).toMatchObject({ state: 'stopped', stopReason: 'stopped' })
    })
})
