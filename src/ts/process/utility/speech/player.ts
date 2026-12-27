/**
 * The speech player: an ordered list of requests spoken through ONE approved adapter, with Pause,
 * Resume, Skip, Retry and Stop. An open session also takes more items while it runs and ends only after `close`. Every decision belongs to the pure state machine in `playerModel`; this
 * module only runs the effects it asks for and feeds the results back as events.
 *
 * Rules the driver keeps:
 *  - `dispatch` is not reentrant: events raised while one runs (abort listeners, effect callbacks) queue
 *    in order and drain before the outer dispatch returns. After each transition the session's in-flight
 *    token follows `tokenHeld`.
 *  - A public control called from adapter code inside an effect changes nothing: Resume and Retry answer
 *    `invalid-input`, Skip answers false. Pause and Stop have no answer and are queued.
 *  - `onChange` runs after the drain, outside any dispatch, once per distinct snapshot.
 *  - Liveness, never failure kind, decides what a result means: a result of an aborted job is dropped
 *    (a late handle is stopped, a late clip is never decoded); a result of a live job is always
 *    dispatched, so a native utterance stopped from outside becomes a recoverable `failed` item.
 *  - Stop touches only this session: no generation, no other TTS, no playback era.
 *
 * Node-safe at load: `AudioContext` is read only when the first clip is decoded.
 */

import { detach, linkedAbort, raceAbort } from '../../abortRace'
import { beginInFlight } from '../../inFlightWork'
import {
    beginOutputClip, beginSharedOutput, currentTTSSignal, releaseSharedOutput, startClip, stopClip, watchAudible,
    type Clip, type SharedOutput,
} from '../../ttsPlayback'
import { failure } from './clipPolicy'
import {
    cursor, initial, reported, tokenHeld, transition,
    type PlayerEffect, type PlayerEvent, type PlayerModel, type PlayerReply, type ReportedState, type StopReason,
} from './playerModel'
import type {
    NativeSpeechHandle, SpeechAdapter, SpeechFailure, SpeechOutput, SpeechOutputType, SpeechPlayResult, SpeechRequest,
} from './types'

const DEFAULT_START_TIMEOUT_MS = 120_000
const DECODE_TIMEOUT_MS = 30_000
const RESUME_TIMEOUT_MS = 2_000
const CLIP_WATCHDOG_SLACK_MS = 10_000

export interface SpeechSessionSnapshot {
    state: ReportedState
    /** The item being spoken, loaded or waited on; the item count once the list is done. */
    index: number
    count: number
    failure?: SpeechFailure
    stopReason?: StopReason
}

export interface SpeechSessionOptions {
    /** Aborting it stops the session with reason `aborted`. */
    signal?: AbortSignal
    /** Bounds one adapter `start()`; a longer configured adapter timeout should be passed here plus a margin. */
    startTimeoutMs?: number
    onChange?: (snapshot: SpeechSessionSnapshot) => void
    /**
     * Called once per change, outside any dispatch: true while the current item can be heard. A native utterance is heard
     * from the start its engine reports, a clip while its audio context runs. It is false between two items.
     */
    onAudible?: (audible: boolean) => void
}

export interface SpeechSession {
    stop(): void
    pause(): void
    resume(): SpeechPlayResult
    skip(): boolean
    retry(): SpeechPlayResult
    snapshot(): SpeechSessionSnapshot
    /** How many items have been handed to playback; it is not a sign that any sound was heard. */
    begun(): number
    /** Settles when the session is done or stopped; it stays pending while the session is failed. */
    idle(): Promise<void>
}

/** A session whose list may grow while it runs: it waits for items instead of ending until `close`. */
export interface OpenSpeechSession extends SpeechSession {
    /** Adds items after the last one; nothing on a closed, done or stopped session. */
    append(items: readonly SpeechRequest[]): void
    /** No more items follow: the session ends after its last one. */
    close(): void
    /**
     * Removes every item that has not begun to play and answers how many are kept. Null, with nothing removed, on a
     * closed or ended session, on a failed one, or when called from adapter code inside an effect.
     */
    withdraw(): number | null
}

type OpenControls = Pick<OpenSpeechSession, 'append' | 'close' | 'withdraw'>

interface Job {
    id: number
    index: number
    controller: AbortController
    signal: AbortSignal
    disposers: Array<() => void>
    handle: NativeSpeechHandle | null
    bytes: ArrayBuffer | null
    buffer: AudioBuffer | null
    clip: Clip | null
    /** Whether this job's sound can be heard now. */
    audible: boolean
    /** Ends the watching of the clip's context. */
    unwatch: (() => void) | null
}

type StepResult<T> =
    | { kind: 'dead' }
    | { kind: 'abandoned' }
    | { kind: 'rejected' }
    | { kind: 'ok', value: T }

interface StepOptions<T> {
    timeoutMs?: number
    label: string
    onLate?: (value: T) => void
}

let activeSession: SpeechSession | null = null

/** Stops the session that is running, if any, and forgets it. For tests. */
export function resetSpeechPlayerForTest(): void {
    const previous = activeSession
    activeSession = null
    previous?.stop()
}

function refusal(): SpeechPlayResult {
    return { ok: false, failure: failure('invalid-input') }
}

function discardOutput(output: SpeechOutput): void {
    if (output.kind === 'native') {
        detach('The speech handle stop', () => output.handle.stop())
    }
}

/** Read through a call so a wake-up during an await is not hidden by an earlier narrowing. */
function contextState(output: SharedOutput): AudioContextState {
    return output.context.state
}

function sameSnapshot(a: SpeechSessionSnapshot, b: SpeechSessionSnapshot): boolean {
    return a.state === b.state && a.index === b.index && a.count === b.count
        && a.failure === b.failure && a.stopReason === b.stopReason
}

export function startSpeechSession(
    adapter: SpeechAdapter,
    items: readonly SpeechRequest[],
    options: SpeechSessionOptions = {},
): SpeechSession {
    return createSession(adapter, items, options).session
}

export function openSpeechSession(
    adapter: SpeechAdapter,
    items: readonly SpeechRequest[],
    options: SpeechSessionOptions = {},
): OpenSpeechSession {
    const { session, controls } = createSession(adapter, items, options, true)
    return Object.assign(session, controls)
}

function createSession(
    adapter: SpeechAdapter,
    items: readonly SpeechRequest[],
    options: SpeechSessionOptions,
    open?: true,
): { session: SpeechSession, controls: OpenControls } {
    const list = items.slice()
    const startTimeoutMs = options.startTimeoutMs ?? DEFAULT_START_TIMEOUT_MS
    const caller = options.signal
    const onChange = options.onChange
    const onAudible = options.onAudible

    let output: SpeechOutputType
    try {
        output = adapter.capabilities().output
    } catch {
        output = 'stream'
    }

    const controller = new AbortController()
    const link = linkedAbort(controller.signal, currentTTSSignal(), caller)
    const sessionSignal = link.signal

    const started = initial(output, list.length, open)
    let model: PlayerModel = started.model
    const jobs = new Map<number, Job>()
    const queue: PlayerEvent[] = []
    let dispatching = false
    let finished = false
    let begunCount = 0
    let endToken: (() => void) | null = null
    let shared: SharedOutput | null = null
    let delivered: SpeechSessionSnapshot | null = null
    let deliveredAudible = false
    let resolveIdle: () => void = () => {}
    const idlePromise = new Promise<void>((resolve) => {
        resolveIdle = resolve
    })

    function snapshot(): SpeechSessionSnapshot {
        return {
            state: reported(model),
            index: cursor(model),
            count: model.count,
            ...(model.phase === 'failed' && model.failure ? { failure: model.failure } : {}),
            ...(model.phase === 'stopped' && model.stopReason ? { stopReason: model.stopReason } : {}),
        }
    }

    function notify(): void {
        if (!onChange) return
        const current = snapshot()
        if (delivered && sameSnapshot(delivered, current)) return
        delivered = current
        detach('The speech player change listener', () => onChange(current))
    }

    /** Tells the listener when what can be heard changed; during a dispatch the drain does it at its end. */
    function notifyAudible(): void {
        if (!onAudible || dispatching) return
        const audible = [...jobs.values()].some((job) => job.audible)
        if (audible === deliveredAudible) return
        deliveredAudible = audible
        detach('The speech player audible listener', () => onAudible(audible))
    }

    /** The job's sound is over, though the job may live on. */
    function silence(job: Job): void {
        job.unwatch?.()
        job.unwatch = null
        job.audible = false
        notifyAudible()
    }

    function reconcileToken(): void {
        const held = tokenHeld(model)
        if (held && !endToken) {
            endToken = beginInFlight('tts')
        } else if (!held && endToken) {
            const end = endToken
            endToken = null
            end()
        }
    }

    function runEffects(effects: PlayerEffect[]): void {
        for (const effect of effects) {
            detach('The speech player effect', () => execute(effect))
        }
    }

    function apply(event: PlayerEvent): PlayerReply {
        const result = transition(model, event)
        model = result.model
        // Cut in the same step as the model, so a later append lands at the indexes the model counts.
        if (event.type === 'withdraw' && typeof result.reply === 'number') list.length = result.reply
        reconcileToken()
        runEffects(result.effects)
        return result.reply
    }

    function drain(first: PlayerEvent): PlayerReply {
        let reply: PlayerReply
        dispatching = true
        try {
            reply = apply(first)
            for (let next = queue.shift(); next; next = queue.shift()) apply(next)
        } finally {
            dispatching = false
        }
        notify()
        notifyAudible()
        return reply
    }

    function send(event: PlayerEvent): void {
        if (dispatching) {
            queue.push(event)
            return
        }
        drain(event)
    }

    function createJob(id: number, index: number): Job {
        const jobController = new AbortController()
        const jobLink = linkedAbort(jobController.signal, sessionSignal)
        const job: Job = {
            id, index, controller: jobController, signal: jobLink.signal, disposers: [jobLink.dispose],
            handle: null, bytes: null, buffer: null, clip: null, audible: false, unwatch: null,
        }
        jobs.set(id, job)
        return job
    }

    /** Ends a job that completed on its own; nothing is aborted. */
    function finishJob(job: Job): void {
        jobs.delete(job.id)
        job.unwatch?.()
        job.unwatch = null
        job.handle = null
        job.bytes = null
        job.buffer = null
        job.clip = null
        for (const dispose of job.disposers.splice(0)) dispose()
    }

    /** Aborts a job and silences whatever it holds: its audio, its handle and its buffers. */
    function teardown(job: Job | undefined): void {
        if (!job) return
        jobs.delete(job.id)
        job.unwatch?.()
        job.unwatch = null
        job.controller.abort()
        const clip = job.clip
        job.clip = null
        if (clip) detach('The speech clip stop', () => stopClip(clip))
        const handle = job.handle
        job.handle = null
        if (handle) detach('The speech handle stop', () => handle.stop())
        job.bytes = null
        job.buffer = null
        for (const dispose of job.disposers.splice(0)) dispose()
    }

    /**
     * Awaits one piece of job work. An aborted job gets nothing dispatched whatever the result, and a
     * late result goes to `onLate`. A live job always gets its result, whatever its kind: an abandon
     * is a timeout and a rejection is the step's failure.
     */
    async function step<T>(job: Job, work: (abandoned: AbortSignal) => T | PromiseLike<T>, stepOptions: StepOptions<T>): Promise<StepResult<T>> {
        let outcome: Awaited<ReturnType<typeof raceAbort<T>>>
        try {
            outcome = await raceAbort(job.signal, work, {
                label: stepOptions.label,
                timeoutMs: stepOptions.timeoutMs,
                onLateValue: stepOptions.onLate,
            })
        } catch {
            return job.signal.aborted ? { kind: 'dead' } : { kind: 'rejected' }
        }
        if (job.signal.aborted) {
            if (outcome.settled) stepOptions.onLate?.(outcome.value)
            return { kind: 'dead' }
        }
        return outcome.settled ? { kind: 'ok', value: outcome.value } : { kind: 'abandoned' }
    }

    function sharedContext(): SharedOutput | null {
        if (shared) return shared
        if (typeof AudioContext === 'undefined') return null
        try {
            shared = beginSharedOutput(new AudioContext())
        } catch {
            return null
        }
        return shared
    }

    async function load(job: Job): Promise<void> {
        const request = list[job.index]
        const result = await step(job, (abandoned) => {
            const attempt = linkedAbort(job.signal, abandoned)
            job.disposers.push(attempt.dispose)
            return adapter.start(request, attempt.signal)
        }, {
            timeoutMs: startTimeoutMs,
            label: 'The speech start',
            onLate: (late) => {
                if (late.ok) discardOutput(late.output)
            },
        })
        if (result.kind === 'dead') return
        if (result.kind === 'abandoned') return send({ type: 'loadFailed', job: job.id, failure: failure('timeout') })
        if (result.kind === 'rejected') return send({ type: 'loadFailed', job: job.id, failure: failure('malformed') })
        const answer = result.value
        if (!answer.ok) return send({ type: 'loadFailed', job: job.id, failure: answer.failure })
        const produced = answer.output
        if (produced.kind !== output || produced.kind === 'stream') {
            discardOutput(produced)
            return send({ type: 'loadFailed', job: job.id, failure: failure('unavailable') })
        }
        if (produced.kind === 'native') {
            job.handle = produced.handle
            return send({ type: 'loaded', job: job.id })
        }
        const context = sharedContext()
        if (!context) return send({ type: 'loadFailed', job: job.id, failure: failure('unavailable') })
        const bytes = produced.bytes
        job.bytes = bytes
        const decoded = await step(job, () => context.context.decodeAudioData(bytes.slice(0)), { timeoutMs: DECODE_TIMEOUT_MS, label: 'The speech decode' })
        if (decoded.kind === 'dead') return
        if (decoded.kind === 'abandoned') return send({ type: 'loadFailed', job: job.id, failure: failure('timeout') })
        if (decoded.kind === 'rejected') return send({ type: 'loadFailed', job: job.id, failure: failure('malformed') })
        job.buffer = decoded.value
        job.bytes = null
        send({ type: 'loaded', job: job.id })
    }

    function playFailed(job: Job, reason: SpeechFailure, keep: boolean): void {
        send({ type: 'audibleFailed', job: job.id, failure: reason, keep })
        if (!keep) finishJob(job)
    }

    async function playClip(job: Job): Promise<void> {
        const context = shared
        const buffer = job.buffer
        if (!context || !buffer) return playFailed(job, failure('unavailable'), true)
        if (context.context.state === 'suspended') {
            const woke = await step(job, () => context.context.resume(), { timeoutMs: RESUME_TIMEOUT_MS, label: 'The speech context resume' })
            if (woke.kind === 'dead') return
            if (woke.kind !== 'ok' || contextState(context) !== 'running') return playFailed(job, failure('unavailable'), true)
        }
        let release: () => void = () => {}
        const released = new Promise<void>((resolve) => {
            release = resolve
        })
        const clip = beginOutputClip(context, () => release())
        if (!clip) return playFailed(job, failure('unavailable'), true)
        job.clip = clip
        let began = false
        try {
            began = startClip(clip, buffer, job.signal)
        } catch {
            stopClip(clip)
        }
        if (!began) {
            job.clip = null
            if (job.signal.aborted) return
            return playFailed(job, failure('unavailable'), true)
        }
        begunCount += 1
        send({ type: 'playing', job: job.id })
        // A change listener may have torn the job down during the send.
        if (jobs.get(job.id) === job) {
            job.unwatch = watchAudible(context.context, (audible) => {
                job.audible = audible
                notifyAudible()
            })
        }
        const durationMs = Number.isFinite(buffer.duration) ? buffer.duration * 1000 : 0
        const watchdog = setTimeout(() => detach('The speech clip watchdog', () => stopClip(clip)), durationMs + CLIP_WATCHDOG_SLACK_MS)
        await released
        clearTimeout(watchdog)
        if (job.signal.aborted) return
        job.clip = null
        silence(job)
        send({ type: 'audibleEnded', job: job.id })
        finishJob(job)
    }

    async function playNative(job: Job): Promise<void> {
        const handle = job.handle
        if (!handle) return playFailed(job, failure('unavailable'), false)
        begunCount += 1
        send({ type: 'playing', job: job.id })
        const played = await step(job, () => handle.play(() => {
            if (jobs.get(job.id) !== job || job.signal.aborted) return
            job.audible = true
            notifyAudible()
        }), { label: 'The speech utterance' })
        if (played.kind === 'dead') return
        silence(job)
        if (played.kind === 'abandoned') return playFailed(job, failure('timeout'), false)
        if (played.kind === 'rejected') return playFailed(job, failure('malformed'), false)
        if (played.value.ok) {
            send({ type: 'audibleEnded', job: job.id })
            return finishJob(job)
        }
        playFailed(job, played.value.failure, false)
    }

    function finish(): void {
        if (finished) return
        finished = true
        sessionSignal.removeEventListener('abort', onAbort)
        controller.abort()
        link.dispose()
        for (const job of [...jobs.values()]) teardown(job)
        if (shared) {
            const context = shared
            shared = null
            releaseSharedOutput(context)
        }
        if (activeSession === session) activeSession = null
        resolveIdle()
    }

    function execute(effect: PlayerEffect): void {
        switch (effect.type) {
            case 'start': {
                const job = createJob(effect.job, effect.index)
                detach('The speech load', () => load(job))
                break
            }
            case 'play': {
                const job = jobs.get(effect.job)
                if (!job) {
                    send({ type: 'audibleFailed', job: effect.job, failure: failure('unavailable'), keep: false })
                    break
                }
                detach('The speech playback', () => (output === 'clip' ? playClip(job) : playNative(job)))
                break
            }
            case 'halt':
            case 'abortJob':
            case 'discard':
                teardown(jobs.get(effect.job))
                break
            case 'finish':
                finish()
                break
        }
    }

    const onAbort = () => send({ type: 'stop', reason: caller?.aborted ? 'aborted' : 'stopped' })

    const session: SpeechSession = {
        stop() {
            send({ type: 'stop', reason: 'stopped' })
        },
        pause() {
            send({ type: 'pause' })
        },
        resume() {
            if (dispatching) return refusal()
            return drain({ type: 'resume' }) as SpeechPlayResult
        },
        skip() {
            if (dispatching) return false
            return drain({ type: 'skip' }) === true
        },
        retry() {
            if (dispatching) return refusal()
            return drain({ type: 'retry' }) as SpeechPlayResult
        },
        snapshot,
        begun: () => begunCount,
        idle: () => idlePromise,
    }

    const controls: OpenControls = {
        append(added) {
            if (model.open !== true || model.phase === 'done' || model.phase === 'stopped') return
            list.push(...added)
            send({ type: 'append', count: added.length })
        },
        close() {
            send({ type: 'close' })
        },
        withdraw() {
            if (dispatching) return null
            return drain({ type: 'withdraw' }) as number | null
        },
    }

    const previous = activeSession
    activeSession = session
    previous?.stop()

    reconcileToken()
    if (sessionSignal.aborted) {
        drain({ type: 'stop', reason: caller?.aborted ? 'aborted' : 'stopped' })
        // An empty list is already done, so the stop above changes nothing and its finish effect never runs.
        if (started.effects.some((effect) => effect.type === 'finish')) finish()
    } else {
        sessionSignal.addEventListener('abort', onAbort, { once: true })
        dispatching = true
        try {
            runEffects(started.effects)
            for (let next = queue.shift(); next; next = queue.shift()) apply(next)
        } finally {
            dispatching = false
        }
        notify()
        notifyAudible()
    }
    return { session, controls }
}
