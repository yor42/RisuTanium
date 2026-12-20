// @vitest-environment node

/**
 * The speech player driver, `../player`: every wait is bounded. Invariants pinned here: a clip whose
 * `onended` never fires is released at its duration plus ten seconds and the run continues; a decode
 * that never settles fails as `timeout` at thirty seconds; a start that never settles fails as `timeout`
 * at the configured bound; a suspended context gets two seconds to wake, then the clip is kept and the
 * item fails as `unavailable`, recoverable by Retry without a new start. Every bounded failure ends the
 * session token.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { resetSpeechPlayerForTest, startSpeechSession } from '../player'
import { cancelTTSPlayback, currentTTSSignal } from '../../../ttsPlayback'
import { inFlightKinds, resetInFlightForTest } from '../../../inFlightWork'
import type { SpeechAdapter, SpeechRequest, SpeechStartResult } from '../types'

const ctl = { decode: 'manual' as 'manual' | 'never', state: 'running' as 'running' | 'suspended', resume: 'now' as 'now' | 'manual' }

class FakeNode {
    buffer: { length: number } | null = null
    onended: (() => void) | null = null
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
        if (ctl.decode === 'never') return new Promise(() => {})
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
    const adapter: SpeechAdapter = {
        capabilities: () => ({ output: 'clip', voices: 'implicit', locality: 'unknown', features: new Set(), availability: 'available' }),
        start(request, signal) {
            return new Promise<SpeechStartResult>((resolve) => {
                calls.push({ request, signal, resolve })
            })
        },
    }
    return { adapter, calls }
}

const clipOk = (index: number): SpeechStartResult => ({
    ok: true,
    output: { kind: 'clip', bytes: new Uint8Array(index + 1).buffer, mimeType: 'audio/mpeg', era: currentTTSSignal() },
})
const requests = (count: number): SpeechRequest[] => Array.from({ length: count }, (_, index) => ({ text: `item ${index}` }))

async function flush(): Promise<void> {
    for (let turn = 0; turn < 30; turn += 1) await Promise.resolve()
}

const nodes = () => FakeAudioContext.instances.flatMap((context) => context.nodes)
const started = () => nodes().filter((node) => node.start.mock.calls.length > 0)
const finishDecode = async () => {
    FakeAudioContext.instances[0].pendingDecodes.shift()?.resolve()
    await flush()
}

let warn: ReturnType<typeof vi.spyOn>

beforeEach(() => {
    ctl.decode = 'manual'
    ctl.state = 'running'
    ctl.resume = 'now'
    FakeAudioContext.instances = []
    vi.useFakeTimers()
    warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.stubGlobal('AudioContext', FakeAudioContext)
})

afterEach(() => {
    resetSpeechPlayerForTest()
    cancelTTSPlayback()
    resetInFlightForTest()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
    vi.useRealTimers()
})

describe('bounded waits', () => {
    it('releases a clip whose onended never fires at its duration plus ten seconds, and the next item plays (P8)', async () => {
        const { adapter, calls } = scriptedClipAdapter()
        const session = startSpeechSession(adapter, requests(2))
        calls[0].resolve(clipOk(0))
        await flush()
        await finishDecode()
        calls[1].resolve(clipOk(1))
        await flush()
        await finishDecode()
        expect(started()).toHaveLength(1)
        expect(inFlightKinds()).toContain('tts')

        await vi.advanceTimersByTimeAsync(10_999)
        expect(started()).toHaveLength(1)
        await vi.advanceTimersByTimeAsync(2)
        expect(started()[0].stop).toHaveBeenCalledTimes(1)
        expect(started()).toHaveLength(2)
        expect(session.snapshot()).toMatchObject({ state: 'running', index: 1 })

        await vi.advanceTimersByTimeAsync(11_001)
        expect(session.snapshot()).toMatchObject({ state: 'done', index: 2 })
        expect(inFlightKinds()).not.toContain('tts')
        // only the clip's own max-age token reports the stuck clip; no player step is abandoned
        expect(warn.mock.calls.filter(([label]) => String(label).startsWith('The speech'))).toEqual([])
    })

    it('fails a decode that never settles as timeout at thirty seconds and ends the token (P8b)', async () => {
        ctl.decode = 'never'
        const { adapter, calls } = scriptedClipAdapter()
        const session = startSpeechSession(adapter, requests(2))
        calls[0].resolve(clipOk(0))
        await flush()
        expect(inFlightKinds()).toContain('tts')
        await vi.advanceTimersByTimeAsync(29_999)
        expect(session.snapshot().state).toBe('running')
        await vi.advanceTimersByTimeAsync(2)
        expect(session.snapshot()).toMatchObject({ state: 'failed', index: 0, failure: { kind: 'timeout' } })
        expect(inFlightKinds()).not.toContain('tts')
        expect(warn).toHaveBeenCalledWith('The speech decode')
        expect(calls).toHaveLength(1)
    })

    it('fails a start that never settles as timeout and keeps the session pending until Stop (P16)', async () => {
        const { adapter, calls } = scriptedClipAdapter()
        const session = startSpeechSession(adapter, requests(2))
        let idle = false
        void session.idle().then(() => { idle = true })
        await vi.advanceTimersByTimeAsync(119_999)
        expect(session.snapshot().state).toBe('running')
        await vi.advanceTimersByTimeAsync(2)
        expect(session.snapshot()).toMatchObject({ state: 'failed', index: 0, failure: { kind: 'timeout' } })
        expect(calls[0].signal.aborted).toBe(true)
        expect(inFlightKinds()).not.toContain('tts')
        await flush()
        expect(idle).toBe(false)
        session.stop()
        await flush()
        expect(idle).toBe(true)
    })

    it('honours a configured start bound (P16)', async () => {
        const { adapter } = scriptedClipAdapter()
        const session = startSpeechSession(adapter, requests(1), { startTimeoutMs: 5_000 })
        await vi.advanceTimersByTimeAsync(5_001)
        expect(session.snapshot()).toMatchObject({ state: 'failed', failure: { kind: 'timeout' } })
    })
})

describe('a suspended context (P17)', () => {
    beforeEach(() => {
        ctl.state = 'suspended'
        ctl.resume = 'manual'
    })

    it('that never wakes fails as unavailable after two seconds, keeps the clip, and Retry plays it with no new start', async () => {
        const { adapter, calls } = scriptedClipAdapter()
        const session = startSpeechSession(adapter, requests(1))
        calls[0].resolve(clipOk(0))
        await flush()
        await finishDecode()
        await vi.advanceTimersByTimeAsync(1_999)
        expect(session.snapshot().state).toBe('running')
        await vi.advanceTimersByTimeAsync(2)
        expect(session.snapshot()).toMatchObject({ state: 'failed', index: 0, failure: { kind: 'unavailable' } })
        expect(started()).toHaveLength(0)
        expect(nodes()).toHaveLength(0)
        expect(inFlightKinds()).not.toContain('tts')

        ctl.resume = 'now'
        expect(session.retry()).toEqual({ ok: true })
        await flush()
        expect(started()).toHaveLength(1)
        expect(calls).toHaveLength(1)
        expect(session.snapshot().state).toBe('running')
    })

    it('that wakes in time plays', async () => {
        const { adapter, calls } = scriptedClipAdapter()
        const session = startSpeechSession(adapter, requests(1))
        calls[0].resolve(clipOk(0))
        await flush()
        await finishDecode()
        await vi.advanceTimersByTimeAsync(500)
        FakeAudioContext.instances[0].pendingResumes[0]()
        await flush()
        expect(started()).toHaveLength(1)
        expect(session.snapshot().state).toBe('running')
        await vi.advanceTimersByTimeAsync(5_000)
        expect(session.snapshot().state).toBe('running')
    })
})
