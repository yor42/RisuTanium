/**
 * The pure state machine of the speech player. It imports types only, so it loads in any context.
 *
 * `transition` and `initial` are total and pure: they never mutate their input, never throw, and an
 * event that does not apply returns the same model object with no effects. Requests, buffers,
 * handles and timers live in the driver, keyed by the item index or the job id carried here.
 *
 * Invariants:
 *  - at most one audible item and one slot at any time;
 *  - a `start` effect comes only from a fill of an empty slot or from a retry of a failed slot;
 *  - Skip never aborts a loading job;
 *  - after `done` or `stopped` the model never changes and `finish` has been emitted exactly once;
 *  - an open list is never `done`; `append`, `close` and `withdraw` change nothing on a list that is not open.
 */

import type { SpeechFailure, SpeechOutputType, SpeechPlayResult } from './types'

export type PlayerPhase = 'active' | 'failed' | 'done' | 'stopped'
export type PlayerIntent = 'play' | 'pause'
export type StopReason = 'stopped' | 'aborted'
export type ReportedState = 'running' | 'pausing' | 'paused' | 'failed' | 'done' | 'stopped'

export interface AudibleItem {
    job: number
    index: number
    started: boolean
}

export type PlayerSlot =
    | { kind: 'none' }
    | { kind: 'loading', job: number, index: number }
    | { kind: 'ready', job: number, index: number }
    | { kind: 'failed', index: number, failure: SpeechFailure }

export interface PlayerModel {
    readonly output: SpeechOutputType
    readonly count: number
    /** The first index that has not yet been given a job. */
    readonly nextIndex: number
    readonly jobSeq: number
    readonly phase: PlayerPhase
    readonly stopReason?: StopReason
    readonly failure?: SpeechFailure
    readonly intent: PlayerIntent
    readonly audible: AudibleItem | null
    readonly slot: PlayerSlot
    /** Set while more items may be appended: running out of items then waits instead of ending the session. */
    readonly open?: true
}

export type PlayerEvent =
    | { type: 'pause' }
    | { type: 'resume' }
    | { type: 'skip' }
    | { type: 'retry' }
    | { type: 'stop', reason: StopReason }
    | { type: 'loaded', job: number }
    | { type: 'loadFailed', job: number, failure: SpeechFailure }
    | { type: 'playing', job: number }
    | { type: 'audibleEnded', job: number }
    | { type: 'audibleFailed', job: number, failure: SpeechFailure, keep: boolean }
    | { type: 'append', count: number }
    | { type: 'close' }
    | { type: 'withdraw' }

export type PlayerEffect =
    | { type: 'start', job: number, index: number }
    | { type: 'play', job: number }
    | { type: 'halt', job: number }
    | { type: 'abortJob', job: number }
    | { type: 'discard', job: number }
    | { type: 'finish' }

/**
 * `resume` and `retry` answer a `SpeechPlayResult`, `skip` a boolean, `withdraw` the number of items it kept (null when
 * it changed nothing), every other event nothing.
 */
export type PlayerReply = SpeechPlayResult | boolean | number | null | undefined

export interface PlayerTransition {
    model: PlayerModel
    effects: PlayerEffect[]
    reply: PlayerReply
}

type Draft = { -readonly [K in keyof PlayerModel]: PlayerModel[K] }

const NO_SLOT: PlayerSlot = { kind: 'none' }

export function remaining(model: PlayerModel): boolean {
    return model.nextIndex < model.count
}

export function cursor(model: PlayerModel): number {
    if (model.audible) return model.audible.index
    return model.slot.kind === 'none' ? model.nextIndex : model.slot.index
}

export function reported(model: PlayerModel): ReportedState {
    if (model.phase !== 'active') return model.phase
    if (model.intent === 'play') return 'running'
    return model.audible || model.slot.kind === 'loading' ? 'pausing' : 'paused'
}

/** Whether the session holds its in-flight token: something is audible or loading. */
export function tokenHeld(model: PlayerModel): boolean {
    return model.phase === 'active' && (model.audible !== null || model.slot.kind === 'loading')
}

/** A clip may be fetched while the previous one plays; native never overlaps its utterances. */
export function canFill(model: PlayerModel): boolean {
    return !model.audible || (model.output === 'clip' && model.audible.started)
}

function refusal(model: PlayerModel): SpeechPlayResult {
    return { ok: false, failure: { kind: model.phase === 'stopped' ? (model.stopReason ?? 'stopped') : 'invalid-input' } }
}

function unchanged(model: PlayerModel, reply?: PlayerReply): PlayerTransition {
    return { model, effects: [], reply }
}

function settle(draft: Draft, effects: PlayerEffect[]): void {
    for (;;) {
        if (draft.phase !== 'active') return
        const slot = draft.slot
        if (!draft.audible && slot.kind === 'failed') {
            draft.phase = 'failed'
            draft.failure = slot.failure
            return
        }
        if (!draft.audible && slot.kind === 'ready' && draft.intent === 'play') {
            effects.push({ type: 'play', job: slot.job })
            draft.audible = { job: slot.job, index: slot.index, started: false }
            draft.slot = NO_SLOT
            continue
        }
        if (slot.kind === 'none' && remaining(draft) && draft.intent === 'play' && canFill(draft)) {
            const job = draft.jobSeq + 1
            draft.jobSeq = job
            draft.slot = { kind: 'loading', job, index: draft.nextIndex }
            effects.push({ type: 'start', job, index: draft.nextIndex })
            draft.nextIndex += 1
            continue
        }
        if (!draft.audible && slot.kind === 'none' && !remaining(draft) && draft.open !== true) {
            draft.phase = 'done'
            effects.push({ type: 'finish' })
        }
        return
    }
}

function accept(draft: Draft, effects: PlayerEffect[], reply: PlayerReply): PlayerTransition {
    settle(draft, effects)
    return { model: draft, effects, reply }
}

export function initial(output: SpeechOutputType, count: number, open?: true): { model: PlayerModel, effects: PlayerEffect[] } {
    const draft: Draft = { output, count, nextIndex: 0, jobSeq: 0, phase: 'active', intent: 'play', audible: null, slot: NO_SLOT }
    if (open) draft.open = true
    const effects: PlayerEffect[] = []
    if (output === 'stream' && count > 0) {
        draft.phase = 'failed'
        draft.failure = { kind: 'unavailable' }
    } else {
        settle(draft, effects)
    }
    return { model: draft, effects }
}

function stop(model: PlayerModel, reason: StopReason): PlayerTransition {
    const effects: PlayerEffect[] = []
    if (model.audible) effects.push({ type: 'halt', job: model.audible.job })
    if (model.slot.kind === 'loading') effects.push({ type: 'abortJob', job: model.slot.job })
    if (model.slot.kind === 'ready') effects.push({ type: 'discard', job: model.slot.job })
    effects.push({ type: 'finish' })
    return { model: { ...model, phase: 'stopped', stopReason: reason, failure: undefined, audible: null, slot: NO_SLOT }, effects, reply: undefined }
}

function retry(model: PlayerModel): PlayerTransition {
    const slot = model.slot
    if (model.phase !== 'failed') return unchanged(model, refusal(model))
    if (slot.kind === 'failed') {
        const job = model.jobSeq + 1
        return {
            model: { ...model, phase: 'active', intent: 'play', failure: undefined, jobSeq: job, slot: { kind: 'loading', job, index: slot.index } },
            effects: [{ type: 'start', job, index: slot.index }],
            reply: { ok: true },
        }
    }
    if (slot.kind === 'ready') {
        return accept({ ...model, phase: 'active', intent: 'play', failure: undefined }, [], { ok: true })
    }
    return unchanged(model, refusal(model))
}

function skip(model: PlayerModel): PlayerTransition {
    const slot = model.slot
    if (model.phase === 'failed') {
        if (slot.kind !== 'failed' && slot.kind !== 'ready') return unchanged(model, false)
        const effects: PlayerEffect[] = slot.kind === 'ready' ? [{ type: 'discard', job: slot.job }] : []
        return accept({ ...model, phase: 'active', intent: 'pause', failure: undefined, slot: NO_SLOT }, effects, true)
    }
    if (model.audible) {
        return accept({ ...model, audible: null }, [{ type: 'halt', job: model.audible.job }], true)
    }
    if (slot.kind === 'ready') {
        return accept({ ...model, slot: NO_SLOT }, [{ type: 'discard', job: slot.job }], true)
    }
    if (slot.kind === 'none' && remaining(model)) {
        return accept({ ...model, nextIndex: model.nextIndex + 1 }, [], true)
    }
    return unchanged(model, false)
}

/**
 * Removes every item that has not begun to play, including one handed to playback that is still waiting to start. The
 * list then ends at the last kept item, so later appends follow it.
 */
function withdraw(model: PlayerModel): PlayerTransition {
    if (model.open !== true || model.phase !== 'active') return unchanged(model, null)
    const slot = model.slot
    const unbegun = model.audible && !model.audible.started ? model.audible : null
    const kept = unbegun ? unbegun.index : slot.kind === 'none' ? model.nextIndex : slot.index
    const effects: PlayerEffect[] = []
    if (unbegun) effects.push({ type: 'halt', job: unbegun.job })
    if (slot.kind === 'loading') effects.push({ type: 'abortJob', job: slot.job })
    if (slot.kind === 'ready') effects.push({ type: 'discard', job: slot.job })
    return accept({ ...model, count: kept, nextIndex: kept, audible: unbegun ? null : model.audible, slot: NO_SLOT }, effects, kept)
}

function completion(model: PlayerModel, event: PlayerEvent): PlayerTransition {
    const slot = model.slot
    const audible = model.audible
    switch (event.type) {
        case 'loaded':
            if (slot.kind !== 'loading' || slot.job !== event.job) {
                return { model, effects: [{ type: 'discard', job: event.job }], reply: undefined }
            }
            return accept({ ...model, slot: { kind: 'ready', job: slot.job, index: slot.index } }, [], undefined)
        case 'loadFailed':
            if (slot.kind !== 'loading' || slot.job !== event.job) return unchanged(model)
            return accept({ ...model, slot: { kind: 'failed', index: slot.index, failure: event.failure } }, [], undefined)
        case 'playing':
            if (!audible || audible.job !== event.job) return unchanged(model)
            return accept({ ...model, audible: { ...audible, started: true } }, [], undefined)
        case 'audibleEnded':
            if (!audible || audible.job !== event.job) return unchanged(model)
            return accept({ ...model, audible: null }, [], undefined)
        case 'audibleFailed': {
            if (!audible || audible.job !== event.job) return unchanged(model)
            const effects: PlayerEffect[] = []
            if (slot.kind === 'loading') effects.push({ type: 'abortJob', job: slot.job })
            if (slot.kind === 'ready') effects.push({ type: 'discard', job: slot.job })
            const next: PlayerSlot = event.keep
                ? { kind: 'ready', job: audible.job, index: audible.index }
                : { kind: 'failed', index: audible.index, failure: event.failure }
            return accept({ ...model, audible: null, phase: 'failed', failure: event.failure, slot: next }, effects, undefined)
        }
        default:
            return unchanged(model)
    }
}

export function transition(model: PlayerModel, event: PlayerEvent): PlayerTransition {
    if (model.phase === 'done' || model.phase === 'stopped') {
        switch (event.type) {
            case 'loaded': return { model, effects: [{ type: 'discard', job: event.job }], reply: undefined }
            case 'skip': return unchanged(model, false)
            case 'withdraw': return unchanged(model, null)
            case 'resume':
            case 'retry': return unchanged(model, refusal(model))
            default: return unchanged(model)
        }
    }
    switch (event.type) {
        case 'stop':
            return stop(model, event.reason)
        case 'pause':
            if (model.phase !== 'active' || model.intent !== 'play') return unchanged(model)
            return accept({ ...model, intent: 'pause' }, [], undefined)
        case 'resume':
            if (model.phase !== 'active' || model.intent !== 'pause') return unchanged(model, refusal(model))
            return accept({ ...model, intent: 'play' }, [], { ok: true })
        case 'retry':
            return retry(model)
        case 'skip':
            return skip(model)
        case 'append':
            if (model.open !== true) return unchanged(model)
            return accept({ ...model, count: model.count + event.count }, [], undefined)
        case 'close':
            if (model.open !== true) return unchanged(model)
            return accept({ ...model, open: undefined }, [], undefined)
        case 'withdraw':
            return withdraw(model)
        default:
            return completion(model, event)
    }
}
