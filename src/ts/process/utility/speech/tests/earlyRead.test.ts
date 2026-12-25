// @vitest-environment node

/**
 * The reader of a reply that is still being written (`../earlyRead`), with the real segmenter and the real open player session
 * over a scripted clip adapter, a fake audio context and fake timers. NEW behaviour: the evidence is the named mutants, not a
 * base run.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { EARLY_PASS_MS, startEarlyReader, type EarlyReader } from '../earlyRead'
import { openSpeechSession, resetSpeechPlayerForTest, type OpenSpeechSession } from '../player'
import { cancelTTSPlayback, currentTTSSignal } from '../../../ttsPlayback'
import { resetInFlightForTest } from '../../../inFlightWork'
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
    text: string
    signal: AbortSignal
    resolve(): void
}

const calls: Call[] = []
const adapter: SpeechAdapter = {
    capabilities: () => ({ output: 'clip', voices: 'implicit', locality: 'unknown', features: new Set(), availability: 'available' }),
    start(request, signal) {
        return new Promise<SpeechStartResult>((resolve) => {
            calls.push({
                text: request.text,
                signal,
                resolve: () => resolve({ ok: true, output: { kind: 'clip', bytes: new Uint8Array(1).buffer, mimeType: 'audio/mpeg', era: currentTTSSignal() } }),
            })
        })
    },
}

async function flush(): Promise<void> {
    for (let turn = 0; turn < 40; turn += 1) await Promise.resolve()
}

const nodes = () => FakeAudioContext.instances.flatMap((context) => context.nodes)
const startedNodes = () => nodes().filter((node) => node.start.mock.calls.length > 0)
const texts = () => calls.map((call) => call.text)

interface Rig {
    reader: EarlyReader
    text: string | null
    session: OpenSpeechSession | null
    opened: number
    reads: number
    reports: string[]
}

function makeRig(split: (sentence: string) => SpeechRequest[] = (sentence) => [{ text: sentence }]): Rig {
    const rig: Rig = { reader: null as unknown as EarlyReader, text: '', session: null, opened: 0, reads: 0, reports: [] }
    rig.reader = startEarlyReader({
        read: () => { rig.reads += 1; return rig.text },
        requestsOf: split,
        open: (items) => {
            rig.opened += 1
            rig.session = openSpeechSession(adapter, items)
            return rig.session
        },
        report: (cause) => { rig.reports.push(cause) },
    })
    return rig
}

/** Sets the reply text and lets the next pass run. */
async function snapshot(rig: Rig, text: string | null): Promise<void> {
    rig.text = text
    await vi.advanceTimersByTimeAsync(EARLY_PASS_MS)
    await flush()
}

/** Answers the request for `text` (the latest one), so its clip is decoded and played. */
async function answer(text: string): Promise<void> {
    const call = [...calls].reverse().find((held) => held.text === text)
    if (!call) throw new Error(`no request for ${text}`)
    call.resolve()
    await flush()
}

async function endAudible(): Promise<void> {
    startedNodes().at(-1)?.onended?.()
    await flush()
}

/** Answers and ends every item still waiting until the session ends. */
async function drainSession(rig: Rig): Promise<string[]> {
    const heard: string[] = []
    for (let round = 0; round < 12 && rig.session !== null && rig.session.snapshot().state === 'running'; round += 1) {
        const waiting = calls.filter((call) => !call.signal.aborted)
        const next = waiting.at(-1)
        if (next) { next.resolve(); await flush() }
        const node = startedNodes().at(-1)
        if (node?.onended) { heard.push(next?.text ?? ''); node.onended(); await flush() }
    }
    return heard
}

beforeEach(() => {
    ctl.state = 'running'
    calls.length = 0
    FakeAudioContext.instances = []
    vi.stubGlobal('AudioContext', FakeAudioContext)
    vi.useFakeTimers()
    vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
    resetSpeechPlayerForTest()
    cancelTTSPlayback()
    resetInFlightForTest()
    vi.useRealTimers()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
})

describe('the session starts at the first speakable sentence', () => {
    it('there is none before it, and heard is false until an item begins', async () => {
        const rig = makeRig()
        await snapshot(rig, 'Alpha one')
        expect(rig.session).toBeNull()
        expect(rig.reader.heard()).toBe(false)
        await snapshot(rig, 'Alpha one. Beta')
        expect(rig.opened).toBe(1)
        expect(texts()).toEqual(['Alpha one.'])
        expect(rig.reader.heard()).toBe(false)
        await answer('Alpha one.')
        expect(rig.reader.heard()).toBe(true)
    })

    it('each later sentence is appended once, and finish speaks the rest and closes the session', async () => {
        const rig = makeRig()
        await snapshot(rig, 'Alpha one. Beta')
        await snapshot(rig, 'Alpha one. Beta two. Gamma')
        await snapshot(rig, 'Alpha one. Beta two. Gamma')
        rig.reader.finish('Alpha one. Beta two. Gamma three.')
        await flush()
        expect(await drainSession(rig)).toHaveLength(3)
        expect(new Set(texts())).toEqual(new Set(['Alpha one.', 'Beta two.', 'Gamma three.']))
        expect(startedNodes()).toHaveLength(3)
        expect(rig.session!.snapshot().state).toBe('done')
        expect(rig.opened).toBe(1)
    })
})

describe('T21: the passes are on a timer', () => {
    it('many snapshots within one pause cause one pass, an unchanged text is not segmented again, and a null read ends the polling', async () => {
        const split = vi.fn((sentence: string) => [{ text: sentence }])
        const rig = makeRig(split)
        let text = ''
        for (let index = 0; index < 100; index += 1) {
            text += `Word ${index}. `
            rig.text = text
            await vi.advanceTimersByTimeAsync(2)
        }
        expect(rig.reads).toBe(0)
        await vi.advanceTimersByTimeAsync(EARLY_PASS_MS - 200)
        expect(rig.reads).toBe(1)
        const sentences = split.mock.calls.length
        await snapshot(rig, text)
        expect(split).toHaveBeenCalledTimes(sentences)
        await snapshot(rig, null)
        const reads = rig.reads
        await vi.advanceTimersByTimeAsync(EARLY_PASS_MS * 4)
        expect(rig.reads).toBe(reads)
    })

    it('the final text is still spoken after the polling ended on a null read', async () => {
        const rig = makeRig()
        await snapshot(rig, 'Alpha one. Beta')
        await snapshot(rig, null)
        rig.reader.finish('Alpha one. Beta two.')
        await flush()
        await answer('Alpha one.')
        expect(texts()).toContain('Beta two.')
    })

    it('stop ends the polling and finish after it does nothing', async () => {
        const rig = makeRig()
        rig.reader.stop()
        await snapshot(rig, 'Alpha one. Beta')
        rig.reader.finish('Alpha one. Beta.')
        expect(rig.reads).toBe(0)
        expect(rig.opened).toBe(0)
    })

    it('a throw in a pass or in finish ends the polling and is reported as a failure', async () => {
        const rig = makeRig(() => { throw new Error('cannot cut') })
        await snapshot(rig, 'Alpha one. Beta')
        expect(rig.reports).toEqual(['failure'])
        const reads = rig.reads
        await vi.advanceTimersByTimeAsync(EARLY_PASS_MS * 3)
        expect(rig.reads).toBe(reads)

        const late = makeRig(() => { throw new Error('cannot cut') })
        late.reader.finish('Alpha one.')
        expect(late.reports).toEqual(['failure'])
    })
})

describe('T6: a text that changed', () => {
    it('an unheard change with one item audible and the next loading replaces only the loading one', async () => {
        const rig = makeRig()
        await snapshot(rig, 'Alpha one. Beta two. Gamma')
        await answer('Alpha one.')
        expect(texts()).toEqual(['Alpha one.', 'Beta two.'])
        const stale = calls[1]
        await snapshot(rig, 'Alpha one. Delta four. Gamma')
        expect(stale.signal.aborted).toBe(true)
        expect(rig.reports).toEqual([])
        expect(rig.session!.snapshot()).toMatchObject({ state: 'running', count: 2 })
        await snapshot(rig, 'Alpha one. Delta four. Gamma five. Tail')
        rig.reader.finish('Alpha one. Delta four. Gamma five.')
        await flush()
        await endAudible()
        await answer('Delta four.')
        await endAudible()
        await answer('Gamma five.')
        await endAudible()
        expect(rig.session!.snapshot().state).toBe('done')
        expect(startedNodes()).toHaveLength(3)
        expect(texts().filter((text) => text === 'Beta two.')).toHaveLength(1)
    })

    it('an unheard change while the first clip waits for a suspended context never starts the old clip', async () => {
        ctl.state = 'suspended'
        const rig = makeRig()
        await snapshot(rig, 'Alpha one. Beta')
        await answer('Alpha one.')
        const context = FakeAudioContext.instances[0]
        expect(context.pendingResumes).toHaveLength(1)
        await snapshot(rig, 'Omega six. Beta')
        context.pendingResumes[0]()
        await flush()
        expect(startedNodes()).toHaveLength(0)
        expect(rig.reports).toEqual([])
        expect(texts()).toEqual(['Alpha one.', 'Omega six.'])
        await answer('Omega six.')
        expect(startedNodes()).toHaveLength(1)
    })

    it('a change of the heard sentence is reported once, the session is left to the owner and nothing more is read', async () => {
        const rig = makeRig()
        await snapshot(rig, 'Alpha one. Beta two. Gamma')
        await answer('Alpha one.')
        await snapshot(rig, 'Altered one. Beta two. Gamma')
        expect(rig.reports).toEqual(['revision'])
        expect(rig.session!.snapshot().state).toBe('running')
        const reads = rig.reads
        await snapshot(rig, 'Altered one. Beta two. Gamma three. Tail')
        expect(rig.reads).toBe(reads)
        expect(texts()).toEqual(['Alpha one.', 'Beta two.'])
    })

    it('a change inside a sentence split into chunks speaks the rest of that sentence and replaces what follows it', async () => {
        const rig = makeRig((sentence) => sentence.split(', ').map((text) => ({ text })))
        await snapshot(rig, 'Aaa, bbb, ccc. Zeta nine. Tail')
        await answer('Aaa')
        await snapshot(rig, 'Aaa, bbb, ccc. Yota eight. Tail')
        expect(rig.reports).toEqual([])
        expect(rig.session!.snapshot()).toMatchObject({ count: 4 })
        rig.reader.finish('Aaa, bbb, ccc. Yota eight.')
        await flush()
        await endAudible()
        for (const text of ['bbb', 'ccc.', 'Yota eight.']) {
            await answer(text)
            await endAudible()
        }
        expect(rig.session!.snapshot().state).toBe('done')
        expect(startedNodes()).toHaveLength(4)
    })

    it('a final text shorter than what was committed drops the queued sentence it no longer holds', async () => {
        const rig = makeRig()
        await snapshot(rig, 'Alpha one. Beta two. Gamma')
        await answer('Alpha one.')
        rig.reader.finish('Alpha one.')
        await flush()
        expect(calls[1].signal.aborted).toBe(true)
        await endAudible()
        expect(rig.session!.snapshot()).toMatchObject({ state: 'done', count: 1 })
        expect(rig.reports).toEqual([])
    })

    it('a final text shorter than the heard sentence is reported', async () => {
        const rig = makeRig()
        await snapshot(rig, 'Alpha one. Beta two. Gamma')
        await answer('Alpha one.')
        rig.reader.finish('Alpha')
        await flush()
        expect(rig.reports).toEqual(['revision'])
    })

    it('a reset to empty and a new answer: replaced when unheard, reported when heard', async () => {
        const unheard = makeRig()
        await snapshot(unheard, 'Alpha one. Beta')
        await snapshot(unheard, '')
        await snapshot(unheard, 'Omega six. Delta')
        expect(unheard.reports).toEqual([])
        await answer('Omega six.')
        expect(startedNodes()).toHaveLength(1)

        calls.length = 0
        const heard = makeRig()
        await snapshot(heard, 'Alpha one. Beta')
        await answer('Alpha one.')
        await snapshot(heard, '')
        expect(heard.reports).toEqual([])
        await snapshot(heard, 'Omega six. Delta')
        expect(heard.reports).toEqual(['revision'])
    })

    it('a session that takes no changes any more is reported as a failure and gets nothing appended', async () => {
        const rig = makeRig()
        await snapshot(rig, 'Alpha one. Beta two. Gamma')
        const append = vi.spyOn(rig.session!, 'append')
        rig.session!.stop()
        await snapshot(rig, 'Omega six. Delta')
        expect(rig.reports).toEqual(['failure'])
        expect(append).not.toHaveBeenCalled()
    })
})
