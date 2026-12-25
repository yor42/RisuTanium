// @vitest-environment node

/**
 * The open list of `../playerModel`: a session that takes more items while it runs. Every state reachable with `append`,
 * `close` and `withdraw` is explored. NEW behaviour: the evidence is the named mutants, not a base run.
 */
import { describe, expect, test } from 'vitest'
import { initial, tokenHeld, transition, type PlayerEvent, type PlayerModel, type PlayerTransition } from '../playerModel'
import type { SpeechFailure, SpeechOutputType } from '../types'

const NETWORK: SpeechFailure = { kind: 'network' }
const MAX_COUNT = 3

function stateKey(model: PlayerModel): string {
    return JSON.stringify({ ...model, jobSeq: 0, audible: model.audible && { ...model.audible, job: 0 }, slot: { ...model.slot, job: 0 } })
}

/** The events the driver and the open controls can produce in this state. */
function producible(model: PlayerModel): PlayerEvent[] {
    const events: PlayerEvent[] = [
        { type: 'pause' }, { type: 'resume' }, { type: 'skip' }, { type: 'retry' },
        { type: 'stop', reason: 'stopped' }, { type: 'close' }, { type: 'withdraw' },
    ]
    if (model.count < MAX_COUNT) events.push({ type: 'append', count: 1 })
    if (model.slot.kind === 'loading') {
        events.push({ type: 'loaded', job: model.slot.job }, { type: 'loadFailed', job: model.slot.job, failure: NETWORK })
    }
    const audible = model.audible
    if (audible) {
        if (!audible.started) events.push({ type: 'playing', job: audible.job })
        if (audible.started) events.push({ type: 'audibleEnded', job: audible.job })
        // As the driver: a clip fails only before it starts and is kept; an utterance fails after it was handed over.
        if (model.output === 'clip' && !audible.started) events.push({ type: 'audibleFailed', job: audible.job, failure: NETWORK, keep: true })
        if (model.output === 'native' && audible.started) events.push({ type: 'audibleFailed', job: audible.job, failure: NETWORK, keep: false })
    }
    return events
}

interface Explored {
    before: PlayerModel
    event: PlayerEvent
    result: PlayerTransition
}

function explore(starts: PlayerModel[]): { states: PlayerModel[], steps: Explored[] } {
    const seen = new Map<string, PlayerModel>(starts.map((model) => [stateKey(model), model]))
    const steps: Explored[] = []
    const queue = [...starts]
    for (let model = queue.shift(); model; model = queue.shift()) {
        for (const event of producible(model)) {
            const result = transition(model, event)
            steps.push({ before: model, event, result })
            const key = stateKey(result.model)
            if (!seen.has(key)) {
                seen.set(key, result.model)
                queue.push(result.model)
            }
        }
    }
    return { states: [...seen.values()], steps }
}

const OUTPUTS: SpeechOutputType[] = ['clip', 'native']
const open = explore(OUTPUTS.flatMap((output) => [0, 1, 2].map((count) => initial(output, count, true).model)))

describe('open list', () => {
    test('the exploration reaches the states the rules speak about', () => {
        const some = (test: (model: PlayerModel) => boolean) => open.states.some(test)
        expect(some((model) => model.open === true && model.phase === 'active' && !model.audible && model.slot.kind === 'none')).toBe(true)
        expect(some((model) => model.open === true && model.audible?.started === false)).toBe(true)
        expect(some((model) => model.open === true && model.audible?.started === true && model.slot.kind === 'loading')).toBe(true)
        expect(some((model) => model.phase === 'done')).toBe(true)
    })

    test('is never done while open', () => {
        expect(open.states.filter((model) => model.open === true && model.phase === 'done')).toEqual([])
    })

    test('holds no token while nothing is audible or loading', () => {
        const idle = open.states.filter((model) => !model.audible && model.slot.kind !== 'loading')
        expect(idle.length).toBeGreaterThan(0)
        expect(idle.filter((model) => tokenHeld(model))).toEqual([])
    })

    test('withdraw keeps what has begun and removes the rest, one handed to playback included', () => {
        let checked = 0
        for (const { before, event, result } of open.steps) {
            if (event.type !== 'withdraw' || before.open !== true || before.phase !== 'active') continue
            checked += 1
            const audible = before.audible
            // Every item before the audible one has ended; without one, every item that has no job yet or only a slot is unheard.
            const kept = audible
                ? (audible.started ? audible.index + 1 : audible.index)
                : before.slot.kind === 'none' ? before.nextIndex : before.slot.index
            expect(result.reply).toBe(kept)
            expect(result.model).toMatchObject({ count: kept, nextIndex: kept, slot: { kind: 'none' }, phase: 'active', open: true })
            expect(result.model.audible).toEqual(audible?.started ? audible : null)
            const expected = [
                ...(audible && !audible.started ? [{ type: 'halt', job: audible.job }] : []),
                ...(before.slot.kind === 'loading' ? [{ type: 'abortJob', job: before.slot.job }] : []),
                ...(before.slot.kind === 'ready' ? [{ type: 'discard', job: before.slot.job }] : []),
            ]
            expect(result.effects).toEqual(expected)
        }
        expect(checked).toBeGreaterThan(0)
    })

    test('withdraw answers null and changes nothing outside an active open list', () => {
        const others = open.steps.filter(({ before, event }) => event.type === 'withdraw' && (before.open !== true || before.phase !== 'active'))
        expect(others.length).toBeGreaterThan(0)
        for (const { before, result } of others) {
            expect(result.model).toBe(before)
            expect(result.reply).toBeNull()
        }
    })

    test('append, close and withdraw change nothing on a done or stopped list', () => {
        const ended = open.steps.filter(({ before, event }) => (before.phase === 'done' || before.phase === 'stopped')
            && (event.type === 'append' || event.type === 'close' || event.type === 'withdraw'))
        expect(ended.length).toBeGreaterThan(0)
        for (const { before, result } of ended) expect(result.model).toBe(before)
    })

    test('a fixed list has exactly the members it had and ignores all three', () => {
        for (const output of OUTPUTS) {
            const { model } = initial(output, 2)
            expect(Object.keys(model)).toEqual(['output', 'count', 'nextIndex', 'jobSeq', 'phase', 'intent', 'audible', 'slot'])
            for (const event of [{ type: 'append', count: 1 }, { type: 'close' }, { type: 'withdraw' }] as const) {
                const result = transition(model, event)
                expect(result.model).toBe(model)
                expect(result.effects).toEqual([])
            }
        }
    })

    test('an open list waits after its last item, takes an appended one and ends after close', () => {
        let model = initial('clip', 1, true).model
        const step = (event: PlayerEvent): PlayerTransition => {
            const result = transition(model, event)
            model = result.model
            return result
        }
        step({ type: 'loaded', job: 1 })
        step({ type: 'playing', job: 1 })
        step({ type: 'audibleEnded', job: 1 })
        expect(model).toMatchObject({ phase: 'active', count: 1, audible: null, slot: { kind: 'none' } })
        expect(tokenHeld(model)).toBe(false)

        expect(step({ type: 'append', count: 1 }).effects).toEqual([{ type: 'start', job: 2, index: 1 }])
        step({ type: 'loaded', job: 2 })
        step({ type: 'playing', job: 2 })
        step({ type: 'audibleEnded', job: 2 })
        expect(model.phase).toBe('active')

        expect(step({ type: 'close' }).effects).toEqual([{ type: 'finish' }])
        expect(model.phase).toBe('done')
    })
})
