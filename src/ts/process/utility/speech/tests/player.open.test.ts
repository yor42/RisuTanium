// @vitest-environment node

/**
 * The speech player driver's open session, `openSpeechSession` of `../player`, with a scripted adapter and a fake audio
 * context. NEW behaviour: the evidence is the named mutants, not a base run.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { openSpeechSession, resetSpeechPlayerForTest, startSpeechSession, type OpenSpeechSession } from '../player'
import { cancelTTSPlayback, currentTTSSignal } from '../../../ttsPlayback'
import { inFlightKinds, resetInFlightForTest } from '../../../inFlightWork'
import type { SpeechAdapter, SpeechRequest, SpeechStartResult } from '../types'

const ctl = { state: 'running' as 'running' | 'suspended' }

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
    pendingResumes: Array<() => void> = []
    destination = {}
    state: string = ctl.state
    close = vi.fn(async () => {})
    constructor() {
        FakeAudioContext.instances.push(this)
    }
    decodeAudioData(data: ArrayBuffer): Promise<{ duration: number, length: number }> {
        return Promise.resolve({ duration: 1, length: data.byteLength })
    }
    resume(): Promise<void> {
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
    resolve(): void
}

function clipAdapter(onStart?: () => void) {
    const calls: Call[] = []
    const adapter: SpeechAdapter = {
        capabilities: () => ({ output: 'clip', voices: 'implicit', locality: 'unknown', features: new Set(), availability: 'available' }),
        start(request, signal) {
            onStart?.()
            return new Promise<SpeechStartResult>((resolve) => {
                calls.push({
                    request,
                    signal,
                    resolve: () => resolve({ ok: true, output: { kind: 'clip', bytes: new Uint8Array(calls.length).buffer, mimeType: 'audio/mpeg', era: currentTTSSignal() } }),
                })
            })
        },
    }
    return { adapter, calls }
}

const req = (text: string): SpeechRequest => ({ text })

async function flush(): Promise<void> {
    for (let turn = 0; turn < 40; turn += 1) await Promise.resolve()
}

const nodes = () => FakeAudioContext.instances.flatMap((context) => context.nodes)
const started = () => nodes().filter((node) => node.start.mock.calls.length > 0)

async function answer(call: Call): Promise<void> {
    call.resolve()
    await flush()
}

async function endNode(node: FakeNode): Promise<void> {
    node.onended?.()
    await flush()
}

/** Whether the session's `idle()` has settled by now. */
function watchIdle(session: OpenSpeechSession): () => boolean {
    let settled = false
    void session.idle().then(() => { settled = true })
    return () => settled
}

beforeEach(() => {
    ctl.state = 'running'
    FakeAudioContext.instances = []
    vi.stubGlobal('AudioContext', FakeAudioContext)
    vi.useFakeTimers()
})

afterEach(() => {
    resetSpeechPlayerForTest()
    cancelTTSPlayback()
    resetInFlightForTest()
    vi.unstubAllGlobals()
    vi.useRealTimers()
})

describe('open session', () => {
    it('waits without a token or an end after its last item, and resumes on append', async () => {
        const { adapter, calls } = clipAdapter()
        const session = openSpeechSession(adapter, [req('one')])
        const settled = watchIdle(session)
        await answer(calls[0])
        await endNode(started()[0])

        await vi.advanceTimersByTimeAsync(10 * 60_000)
        expect(inFlightKinds()).toEqual([])
        expect(session.snapshot()).toMatchObject({ state: 'running', index: 1, count: 1 })
        expect(settled()).toBe(false)

        session.append([req('two')])
        await flush()
        expect(calls.map((call) => call.request.text)).toEqual(['one', 'two'])
        expect(inFlightKinds()).toEqual(['tts'])
    })

    it('ends after the last item once closed, and at once when it is already waiting', async () => {
        const { adapter, calls } = clipAdapter()
        const session = openSpeechSession(adapter, [req('one')])
        const settled = watchIdle(session)
        await answer(calls[0])
        session.append([req('two')])
        session.close()
        await answer(calls[1])
        expect(session.snapshot().state).toBe('running')
        await endNode(started()[0])
        await endNode(started()[1])
        expect(session.snapshot().state).toBe('done')
        expect(settled()).toBe(true)

        const second = openSpeechSession(adapter, [req('three')])
        await answer(calls[2])
        await endNode(started()[2])
        expect(second.snapshot().state).toBe('running')
        second.close()
        expect(second.snapshot().state).toBe('done')
    })

    it('withdraw aborts the one request ahead, and a later append takes its place', async () => {
        const { adapter, calls } = clipAdapter()
        const session = openSpeechSession(adapter, [req('one'), req('two'), req('three')])
        await answer(calls[0])
        expect(calls).toHaveLength(2)

        expect(session.withdraw()).toBe(1)
        expect(calls[1].signal.aborted).toBe(true)
        expect(session.snapshot()).toMatchObject({ index: 0, count: 1 })
        await answer(calls[1])

        session.append([req('replacement')])
        session.close()
        await flush()
        expect(calls[2].request.text).toBe('replacement')
        await answer(calls[2])
        await endNode(started()[0])
        await endNode(started()[1])
        expect(started()).toHaveLength(2)
        expect(session.snapshot().state).toBe('done')
    })

    it('withdraw takes back a clip that waits for a suspended context, which then never starts', async () => {
        ctl.state = 'suspended'
        const { adapter, calls } = clipAdapter()
        const session = openSpeechSession(adapter, [req('old')])
        await answer(calls[0])
        expect(FakeAudioContext.instances[0].pendingResumes).toHaveLength(1)
        expect(session.begun()).toBe(0)

        expect(session.withdraw()).toBe(0)
        FakeAudioContext.instances[0].pendingResumes.shift()?.()
        await flush()
        expect(started()).toHaveLength(0)
        expect(session.begun()).toBe(0)

        session.append([req('new')])
        await flush()
        await answer(calls[1])
        expect(calls[1].request.text).toBe('new')
        expect(started()).toHaveLength(1)
        expect(session.begun()).toBe(1)
    })

    it('counts the items handed to playback in a session with a fixed list too', async () => {
        const { adapter, calls } = clipAdapter()
        const session = startSpeechSession(adapter, [req('one')])
        expect(session.begun()).toBe(0)
        await answer(calls[0])
        expect(session.begun()).toBe(1)
        session.stop()
    })

    it('counts the items handed to playback, and keeps them over a withdraw', async () => {
        const { adapter, calls } = clipAdapter()
        const session = openSpeechSession(adapter, [req('one'), req('two')])
        expect(session.begun()).toBe(0)
        await answer(calls[0])
        expect(session.begun()).toBe(1)
        await answer(calls[1])
        await endNode(started()[0])
        expect(session.begun()).toBe(2)
        expect(session.withdraw()).toBe(2)
    })

    it('counts a native utterance when it is handed to the engine', async () => {
        const play = vi.fn(() => new Promise<{ ok: true }>(() => {}))
        const adapter: SpeechAdapter = {
            capabilities: () => ({ output: 'native', voices: 'implicit', locality: 'unknown', features: new Set(), availability: 'available' }),
            start: async () => ({ ok: true, output: { kind: 'native', handle: { play, stop: vi.fn() } } }),
        }
        const session = openSpeechSession(adapter, [req('one'), req('two')])
        expect(session.begun()).toBe(0)
        await flush()
        expect(play).toHaveBeenCalledTimes(1)
        expect(session.begun()).toBe(1)
        expect(session.withdraw()).toBe(1)
    })

    it('does nothing on append and answers null on withdraw once closed or stopped', async () => {
        const { adapter, calls } = clipAdapter()
        const session = openSpeechSession(adapter, [req('one')])
        session.close()
        expect(session.withdraw()).toBeNull()
        session.append([req('late')])
        expect(session.snapshot().count).toBe(1)
        session.stop()
        session.append([req('later')])
        expect(session.withdraw()).toBeNull()
        expect(session.snapshot()).toMatchObject({ state: 'stopped', count: 1 })
        await flush()
        expect(calls.map((call) => call.request.text)).toEqual(['one'])
    })

    it('answers null to a withdraw from adapter code inside an effect', async () => {
        const answers: Array<number | null> = []
        let session: OpenSpeechSession | null = null
        const { adapter, calls } = clipAdapter(() => {
            if (session !== null) answers.push(session.withdraw())
        })
        session = openSpeechSession(adapter, [])
        session.append([req('one')])
        await flush()
        expect(answers).toEqual([null])
        expect(calls).toHaveLength(1)
        expect(session.snapshot().count).toBe(1)
    })
})
