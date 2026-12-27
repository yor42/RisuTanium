/**
 * The owner-scoped manual reader: at most one deliberate Read aloud per page. It is a seam: the ordered player replaces it.
 *
 * Owner Stop and a newer start end only this reader's own reading. A clip is released through its own handle, so another clip
 * and the legacy character speech keep playing; the clip's end is seen on its own AudioContext, so another holder of the
 * in-flight 'tts' token does not keep the reading open. A device voice stops through its own handle, which the engine cancels
 * through the browser's single speech queue. Global Stop is `stopAllSpeech`, with the stop function injected.
 *
 * Node-safe at load: it imports types, the abort helper and the clip registry, and never the legacy speech module.
 */
import { linkedAbort } from '../../abortRace'
import { beginClip, releaseClip, startClip, watchAudible } from '../../ttsPlayback'
import { failure } from './clipPolicy'
import type { NativeSpeechHandle, SpeechAdapter, SpeechClipOutput, SpeechFailure, SpeechOutput, SpeechRequest } from './types'

export type ReadingEnd =
    | { kind: 'done' }
    | { kind: 'stopped' }
    | { kind: 'superseded' }
    | { kind: 'failed', failure: SpeechFailure }

export interface ReadingContext {
    conversationId: string | null
    assistantId: string | null
    mode: 'utility' | 'hybrid' | 'preview'
}

export interface ManualReaderDeps {
    stopAll: () => void
}

export interface ManualReading {
    readonly id: number
    readonly context: ReadingContext
    readonly phase: 'preparing' | 'playing' | 'ended'
    readonly end: ReadingEnd | null
    /** Whether its voice can be heard now; the listeners hear of each change while it plays. */
    readonly audible: boolean
    /** Settles once, with how the reading ended; never rejects. */
    readonly ended: Promise<ReadingEnd>
}

export type ManualReadingListener = (reading: ManualReading) => void

interface Reading extends ManualReading {
    phase: ManualReading['phase']
    end: ReadingEnd | null
    audible: boolean
    controller: AbortController
    release: (() => void) | null
    native: NativeSpeechHandle | null
    settle: (end: ReadingEnd) => void
}

// A clip that never reports its end is released this long after its audio should have finished.
const CLIP_END_SLACK_MS = 10_000

let current: Reading | null = null
let nextId = 1
const listeners = new Set<ManualReadingListener>()

function notify(reading: Reading): void {
    for (const listener of [...listeners]) {
        try {
            listener(reading)
        } catch (error) {
            console.error('Read aloud: a listener failed:', error)
        }
    }
}

export function sameReadingContext(a: ReadingContext, b: ReadingContext): boolean {
    return a.conversationId === b.conversationId && a.assistantId === b.assistantId && a.mode === b.mode
}

export function currentManualReading(): ManualReading | null {
    return current
}

export function subscribeManualReading(listener: ManualReadingListener): () => void {
    listeners.add(listener)
    return () => { listeners.delete(listener) }
}

function endReading(reading: Reading, end: ReadingEnd): boolean {
    if (reading.end !== null) return false
    reading.end = end
    reading.phase = 'ended'
    reading.audible = false
    if (current === reading) current = null
    reading.controller.abort()
    reading.release?.()
    reading.native?.stop()
    reading.settle(end)
    notify(reading)
    return true
}

function endOfFailure(reason: SpeechFailure): ReadingEnd {
    return reason.kind === 'aborted' || reason.kind === 'stopped' || reason.kind === 'hidden' ? { kind: 'stopped' } : { kind: 'failed', failure: reason }
}

type OwnedClip =
    | { ok: true, context: AudioContext, ended: Promise<void>, release: () => void }
    | { ok: false, failure: SpeechFailure }

/**
 * Plays a clip on the shared clip registry and keeps the handle: the link to the owner's abort lives until the clip ends, so an
 * abort releases exactly this clip. The end is the clip's own context closing, or a watchdog after its duration.
 */
async function playOwnedClip(clip: SpeechClipOutput, signal: AbortSignal): Promise<OwnedClip> {
    const linked = linkedAbort(clip.era, signal)
    const silenced = (): SpeechFailure => (signal.aborted ? failure('aborted') : failure('stopped'))
    if (linked.signal.aborted) {
        linked.dispose()
        return { ok: false, failure: silenced() }
    }
    if (typeof AudioContext === 'undefined') {
        linked.dispose()
        return { ok: false, failure: failure('unavailable') }
    }
    let context: AudioContext
    try {
        context = new AudioContext()
    } catch {
        linked.dispose()
        return { ok: false, failure: failure('unavailable') }
    }
    const handle = beginClip(context)
    const release = (): void => releaseClip(handle)
    let finish: () => void = () => {}
    const ended = new Promise<void>((resolve) => { finish = resolve })
    let watchdog: ReturnType<typeof setTimeout> | null = null
    const onState = (): void => {
        if (context.state === 'closed') finishClip()
    }
    function finishClip(): void {
        if (watchdog !== null) {
            clearTimeout(watchdog)
            watchdog = null
        }
        if (typeof context.removeEventListener === 'function') context.removeEventListener('statechange', onState)
        linked.signal.removeEventListener('abort', onAbort)
        linked.dispose()
        finish()
    }
    function onAbort(): void {
        release()
        finishClip()
    }
    linked.signal.addEventListener('abort', onAbort, { once: true })
    if (typeof context.addEventListener === 'function') context.addEventListener('statechange', onState)
    try {
        // decodeAudioData detaches its input; a copy keeps the held clip replayable
        const decoded = await context.decodeAudioData(clip.bytes.slice(0))
        if (!startClip(handle, decoded, linked.signal)) {
            finishClip()
            return { ok: false, failure: silenced() }
        }
        const durationMs = Number.isFinite(decoded.duration) ? decoded.duration * 1000 : 0
        watchdog = setTimeout(() => {
            watchdog = null
            release()
            finishClip()
        }, durationMs + CLIP_END_SLACK_MS)
        if (context.state === 'closed') finishClip()
        return { ok: true, context, ended, release }
    } catch {
        release()
        finishClip()
        return { ok: false, failure: linked.signal.aborted ? silenced() : failure('malformed') }
    }
}

function discard(output: SpeechOutput): void {
    if (output.kind === 'native') output.handle.stop()
}

async function run(reading: Reading, adapter: SpeechAdapter, request: SpeechRequest): Promise<void> {
    const signal = reading.controller.signal
    let started: Awaited<ReturnType<SpeechAdapter['start']>>
    try {
        started = await adapter.start(request, signal)
    } catch {
        started = { ok: false, failure: failure('unavailable') }
    }
    if (reading.end !== null || current !== reading || signal.aborted) {
        if (started.ok) discard(started.output)
        return
    }
    if (!started.ok) {
        endReading(reading, endOfFailure(started.failure))
        return
    }
    const output = started.output
    if (output.kind === 'native') {
        reading.native = output.handle
        reading.phase = 'playing'
        notify(reading)
        const played = await output.handle.play(() => {
            if (reading.end !== null || reading.audible) return
            reading.audible = true
            notify(reading)
        })
        if (reading.end !== null) return
        endReading(reading, played.ok ? { kind: 'done' } : endOfFailure(played.failure))
        return
    }
    if (output.kind === 'stream') {
        endReading(reading, { kind: 'failed', failure: failure('unavailable') })
        return
    }
    const owned = await playOwnedClip(output, signal)
    if (reading.end !== null) {
        if (owned.ok) owned.release()
        return
    }
    if (owned.ok === false) {
        endReading(reading, endOfFailure(owned.failure))
        return
    }
    reading.release = owned.release
    reading.phase = 'playing'
    // A context that already runs is part of the one notice below; a later change has its own.
    let announced = false
    const unwatch = watchAudible(owned.context, (audible) => {
        if (reading.end !== null) return
        reading.audible = audible
        if (announced) notify(reading)
    })
    announced = true
    notify(reading)
    await owned.ended
    unwatch()
    if (reading.end !== null) return
    endReading(reading, output.era.aborted ? { kind: 'stopped' } : { kind: 'done' })
}

/**
 * Starts reading `request` through `adapter`. A reading that is current is superseded first, and only it is stopped. The
 * adapter's `start` runs after that, so the new reading never shares the old one's slot.
 */
export function startManualReading(adapter: SpeechAdapter, request: SpeechRequest, context: ReadingContext): ManualReading {
    let settle: (end: ReadingEnd) => void = () => {}
    const ended = new Promise<ReadingEnd>((resolve) => { settle = resolve })
    const reading: Reading = {
        id: nextId,
        context: { ...context },
        phase: 'preparing',
        end: null,
        audible: false,
        ended,
        controller: new AbortController(),
        release: null,
        native: null,
        settle,
    }
    nextId += 1
    const previous = current
    current = reading
    if (previous !== null) endReading(previous, { kind: 'superseded' })
    notify(reading)
    void run(reading, adapter, request)
    return reading
}

/** Owner Stop: ends this reading only, and does nothing when it is not the current one. */
export function stopManualReading(reading: ManualReading): boolean {
    if (current === null || current !== reading) return false
    return endReading(current, { kind: 'stopped' })
}

/** Global Stop: runs the injected stop-everything function, then ends the current reading. */
export function stopAllSpeech(stopAll: ManualReaderDeps['stopAll']): void {
    try {
        stopAll()
    } finally {
        if (current !== null) endReading(current, { kind: 'stopped' })
    }
}

/** A reading never moves to another conversation, assistant or mode: a change of any of them ends it. */
export function stopReadingIfContextChanged(now: ReadingContext): boolean {
    if (current === null || sameReadingContext(current.context, now)) return false
    return endReading(current, { kind: 'stopped' })
}

export function resetManualReaderForTests(): void {
    const reading = current
    current = null
    if (reading !== null && reading.end === null) {
        reading.end = { kind: 'stopped' }
        reading.phase = 'ended'
        reading.audible = false
        reading.controller.abort()
        reading.release?.()
        reading.settle(reading.end)
    }
    listeners.clear()
    nextId = 1
}
