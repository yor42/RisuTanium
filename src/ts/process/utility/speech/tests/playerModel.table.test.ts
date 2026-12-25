/**
 * The pure speech-player state machine, `../playerModel`.
 *
 * Invariants pinned here:
 *  - every reachable (class, event) pair answers the hand-written golden table below, and the table
 *    names exactly the reachable classes;
 *  - independent properties hold on every explored transition: no overlapping start, a start only
 *    from a fill or a retry, Skip never aborts, stale and terminal events change nothing, the cursor
 *    never moves back, `done` and `stopped` emit `finish` exactly once, and the model is never mutated;
 *  - the named rows (N1..N28) hold their scripted outcomes.
 *
 * The golden table is transcribed by hand from the rules of the machine, never from its output. A
 * class is `output/phase/intent/audible/slot/remaining`, where audible is `none`, `starting` (play
 * emitted, not yet playing) or `playing`. In an outcome `reply>class|effects`, a trailing `/*` accepts
 * either remaining value, and `;` separates accepted alternatives.
 */

import { describe, expect, test } from 'vitest'
import {
    canFill,
    cursor,
    initial,
    remaining,
    reported,
    tokenHeld,
    transition,
    type PlayerEffect,
    type PlayerEvent,
    type PlayerModel,
    type PlayerTransition,
} from '../playerModel'
import type { SpeechFailure, SpeechOutputType } from '../types'

const NETWORK: SpeechFailure = { kind: 'network' }
const STALE_JOB = 9999

function classOf(model: PlayerModel): string {
    const audible = model.audible ? (model.audible.started ? 'playing' : 'starting') : 'none'
    return `${model.output}/${model.phase}/${model.intent}/${audible}/${model.slot.kind}/${remaining(model) ? 'more' : 'last'}`
}

function stateKey(model: PlayerModel): string {
    return JSON.stringify({
        phase: model.phase,
        intent: model.intent,
        next: model.nextIndex,
        stop: model.stopReason ?? null,
        failure: model.failure?.kind ?? null,
        audible: model.audible && { index: model.audible.index, started: model.audible.started },
        slot: model.slot.kind === 'none' ? null : {
            kind: model.slot.kind,
            index: model.slot.index,
            failure: model.slot.kind === 'failed' ? model.slot.failure.kind : null,
        },
    })
}

interface NamedEvent { name: string, event: PlayerEvent }

/** The events the driver can produce in this state, named as the golden table names them. */
function producible(model: PlayerModel): NamedEvent[] {
    const events: NamedEvent[] = [
        { name: 'pause', event: { type: 'pause' } },
        { name: 'resume', event: { type: 'resume' } },
        { name: 'skip', event: { type: 'skip' } },
        { name: 'retry', event: { type: 'retry' } },
        { name: 'stop', event: { type: 'stop', reason: 'stopped' } },
        { name: 'stop', event: { type: 'stop', reason: 'aborted' } },
    ]
    if (model.slot.kind === 'loading') {
        events.push({ name: 'loaded', event: { type: 'loaded', job: model.slot.job } })
        events.push({ name: 'loadFailed', event: { type: 'loadFailed', job: model.slot.job, failure: NETWORK } })
    }
    const audible = model.audible
    if (audible) {
        if (!audible.started) events.push({ name: 'playing', event: { type: 'playing', job: audible.job } })
        if (audible.started) events.push({ name: 'ended', event: { type: 'audibleEnded', job: audible.job } })
        if (model.output === 'clip' && !audible.started) {
            events.push({ name: 'failed', event: { type: 'audibleFailed', job: audible.job, failure: { kind: 'unavailable' }, keep: true } })
        }
        if (model.output === 'native' && audible.started) {
            for (const kind of ['network', 'stopped', 'aborted'] as const) {
                events.push({ name: 'failed', event: { type: 'audibleFailed', job: audible.job, failure: { kind }, keep: false } })
            }
        }
    }
    return events
}

function staleEvents(): PlayerEvent[] {
    return [
        { type: 'loaded', job: STALE_JOB },
        { type: 'loadFailed', job: STALE_JOB, failure: NETWORK },
        { type: 'playing', job: STALE_JOB },
        { type: 'audibleEnded', job: STALE_JOB },
        { type: 'audibleFailed', job: STALE_JOB, failure: NETWORK, keep: false },
        { type: 'audibleFailed', job: STALE_JOB, failure: NETWORK, keep: true },
    ]
}

interface Step {
    prev: PlayerModel
    name: string
    event: PlayerEvent
    result: PlayerTransition
    stale: boolean
    mutated: boolean
}

function step(prev: PlayerModel, name: string, event: PlayerEvent, stale: boolean): Step {
    const before = JSON.stringify(prev)
    const result = transition(prev, event)
    return { prev, name, event, result, stale, mutated: JSON.stringify(prev) !== before }
}

interface Exploration {
    models: Map<string, PlayerModel>
    steps: Step[]
}

function explore(output: SpeechOutputType, count: number): Exploration {
    const first = initial(output, count).model
    const models = new Map<string, PlayerModel>([[stateKey(first), first]])
    const steps: Step[] = []
    const queue = [first]
    while (queue.length) {
        const model = queue.shift() as PlayerModel
        const found = [
            ...producible(model).map(({ name, event }) => step(model, name, event, false)),
            ...staleEvents().map((event) => step(model, 'stale', event, true)),
        ]
        for (const entry of found) {
            steps.push(entry)
            const key = stateKey(entry.result.model)
            if (!models.has(key)) {
                models.set(key, entry.result.model)
                queue.push(entry.result.model)
            }
        }
    }
    return { models, steps }
}

const EXPLORATIONS: Exploration[] = [
    explore('clip', 3),
    explore('native', 3),
    explore('clip', 1),
    explore('clip', 0),
    explore('stream', 3),
    explore('stream', 0),
]
const ALL_STEPS = EXPLORATIONS.flatMap((exploration) => exploration.steps)
const ALL_MODELS = EXPLORATIONS.flatMap((exploration) => [...exploration.models.values()])

function reach(output: SpeechOutputType, count: number, cls: string): PlayerModel {
    for (const exploration of EXPLORATIONS) {
        for (const model of exploration.models.values()) {
            if (model.output === output && model.count === count && classOf(model) === cls) return model
        }
    }
    throw new Error(`class ${cls} is not reachable for ${output}/${count}`)
}

// ---------------------------------------------------------------------------------------------
// Golden table

const OUTPUTS: Record<string, string> = { C: 'clip', N: 'native', S: 'stream' }
const REMAINING: Record<string, string> = { M: 'more', L: 'last' }

interface Row {
    tpl: string
    o: string
    r: string
    i?: string[]
    ev: Record<string, string>
}

function fill(text: string, o: string, r: string, i: string): string {
    return text.replaceAll('{o}', OUTPUTS[o]).replaceAll('{r}', REMAINING[r]).replaceAll('{i}', i)
}

const PLAY_PAUSE = ['play', 'pause']

const ROWS: Row[] = [
    { tpl: '{o}/active/play/none/loading/{r}', o: 'CN', r: 'ML', ev: {
        pause: '->{o}/active/pause/none/loading/{r}|',
        stop: '->{o}/stopped/play/none/none/{r}|abortJob,finish',
        loaded: '->{o}/active/play/starting/none/{r}|play',
        loadFailed: '->{o}/failed/play/none/failed/{r}|',
    } },

    { tpl: '{o}/active/play/starting/none/{r}', o: 'CN', r: 'ML', ev: {
        pause: '->{o}/active/pause/starting/none/{r}|',
        stop: '->{o}/stopped/play/none/none/{r}|finish,halt',
    } },
    { tpl: '{o}/active/play/starting/none/{r}', o: 'CN', r: 'M', ev: { skip: 'T>{o}/active/play/none/loading/*|halt,start' } },
    { tpl: '{o}/active/play/starting/none/{r}', o: 'CN', r: 'L', ev: { skip: 'T>{o}/done/play/none/none/last|finish,halt' } },
    { tpl: '{o}/active/play/starting/none/{r}', o: 'C', r: 'M', ev: {
        playing: '->{o}/active/play/playing/loading/*|start',
        failed: '->{o}/failed/play/none/ready/{r}|',
    } },
    { tpl: '{o}/active/play/starting/none/{r}', o: 'C', r: 'L', ev: {
        playing: '->{o}/active/play/playing/none/last|',
        failed: '->{o}/failed/play/none/ready/{r}|',
    } },
    { tpl: '{o}/active/play/starting/none/{r}', o: 'N', r: 'ML', ev: { playing: '->{o}/active/play/playing/none/{r}|' } },

    { tpl: '{o}/active/play/playing/none/{r}', o: 'N', r: 'ML', ev: {
        pause: '->{o}/active/pause/playing/none/{r}|',
        stop: '->{o}/stopped/play/none/none/{r}|finish,halt',
        failed: '->{o}/failed/play/none/failed/{r}|',
    } },
    { tpl: '{o}/active/play/playing/none/{r}', o: 'C', r: 'L', ev: {
        pause: '->{o}/active/pause/playing/none/last|',
        stop: '->{o}/stopped/play/none/none/last|finish,halt',
    } },
    { tpl: '{o}/active/play/playing/none/{r}', o: 'N', r: 'M', ev: {
        skip: 'T>{o}/active/play/none/loading/*|halt,start',
        ended: '->{o}/active/play/none/loading/*|start',
    } },
    { tpl: '{o}/active/play/playing/none/{r}', o: 'CN', r: 'L', ev: {
        skip: 'T>{o}/done/play/none/none/last|finish,halt',
        ended: '->{o}/done/play/none/none/last|finish',
    } },

    { tpl: '{o}/active/play/playing/loading/{r}', o: 'C', r: 'ML', ev: {
        pause: '->{o}/active/pause/playing/loading/{r}|',
        skip: 'T>{o}/active/play/none/loading/{r}|halt',
        stop: '->{o}/stopped/play/none/none/{r}|abortJob,finish,halt',
        loaded: '->{o}/active/play/playing/ready/{r}|',
        loadFailed: '->{o}/active/play/playing/failed/{r}|',
        ended: '->{o}/active/play/none/loading/{r}|',
    } },
    { tpl: '{o}/active/play/playing/ready/{r}', o: 'C', r: 'ML', ev: {
        pause: '->{o}/active/pause/playing/ready/{r}|',
        skip: 'T>{o}/active/play/starting/none/{r}|halt,play',
        stop: '->{o}/stopped/play/none/none/{r}|discard,finish,halt',
        ended: '->{o}/active/play/starting/none/{r}|play',
    } },
    { tpl: '{o}/active/play/playing/failed/{r}', o: 'C', r: 'ML', ev: {
        pause: '->{o}/active/pause/playing/failed/{r}|',
        skip: 'T>{o}/failed/play/none/failed/{r}|halt',
        stop: '->{o}/stopped/play/none/none/{r}|finish,halt',
        ended: '->{o}/failed/play/none/failed/{r}|',
    } },

    { tpl: '{o}/active/pause/none/none/{r}', o: 'CN', r: 'M', ev: {
        resume: 'ok>{o}/active/play/none/loading/*|start',
        skip: 'T>{o}/active/pause/none/none/more| ; T>{o}/done/pause/none/none/last|finish',
        stop: '->{o}/stopped/pause/none/none/more|finish',
    } },
    { tpl: '{o}/active/pause/none/loading/{r}', o: 'CN', r: 'ML', ev: {
        resume: 'ok>{o}/active/play/none/loading/{r}|',
        stop: '->{o}/stopped/pause/none/none/{r}|abortJob,finish',
        loaded: '->{o}/active/pause/none/ready/{r}|',
        loadFailed: '->{o}/failed/pause/none/failed/{r}|',
    } },
    { tpl: '{o}/active/pause/none/ready/{r}', o: 'CN', r: 'ML', ev: {
        resume: 'ok>{o}/active/play/starting/none/{r}|play',
        stop: '->{o}/stopped/pause/none/none/{r}|discard,finish',
    } },
    { tpl: '{o}/active/pause/none/ready/{r}', o: 'CN', r: 'M', ev: { skip: 'T>{o}/active/pause/none/none/more|discard' } },
    { tpl: '{o}/active/pause/none/ready/{r}', o: 'CN', r: 'L', ev: { skip: 'T>{o}/done/pause/none/none/last|discard,finish' } },

    { tpl: '{o}/active/pause/starting/none/{r}', o: 'CN', r: 'ML', ev: {
        resume: 'ok>{o}/active/play/starting/none/{r}|',
        stop: '->{o}/stopped/pause/none/none/{r}|finish,halt',
        playing: '->{o}/active/pause/playing/none/{r}|',
    } },
    { tpl: '{o}/active/pause/starting/none/{r}', o: 'CN', r: 'M', ev: { skip: 'T>{o}/active/pause/none/none/more|halt' } },
    { tpl: '{o}/active/pause/starting/none/{r}', o: 'CN', r: 'L', ev: { skip: 'T>{o}/done/pause/none/none/last|finish,halt' } },
    { tpl: '{o}/active/pause/starting/none/{r}', o: 'C', r: 'ML', ev: { failed: '->{o}/failed/pause/none/ready/{r}|' } },

    { tpl: '{o}/active/pause/playing/none/{r}', o: 'CN', r: 'ML', ev: {
        stop: '->{o}/stopped/pause/none/none/{r}|finish,halt',
    } },
    { tpl: '{o}/active/pause/playing/none/{r}', o: 'C', r: 'M', ev: { resume: 'ok>{o}/active/play/playing/loading/*|start' } },
    { tpl: '{o}/active/pause/playing/none/{r}', o: 'C', r: 'L', ev: { resume: 'ok>{o}/active/play/playing/none/last|' } },
    { tpl: '{o}/active/pause/playing/none/{r}', o: 'N', r: 'ML', ev: {
        resume: 'ok>{o}/active/play/playing/none/{r}|',
        failed: '->{o}/failed/pause/none/failed/{r}|',
    } },
    { tpl: '{o}/active/pause/playing/none/{r}', o: 'CN', r: 'M', ev: {
        skip: 'T>{o}/active/pause/none/none/more|halt',
        ended: '->{o}/active/pause/none/none/more|',
    } },
    { tpl: '{o}/active/pause/playing/none/{r}', o: 'CN', r: 'L', ev: {
        skip: 'T>{o}/done/pause/none/none/last|finish,halt',
        ended: '->{o}/done/pause/none/none/last|finish',
    } },

    { tpl: '{o}/active/pause/playing/loading/{r}', o: 'C', r: 'ML', ev: {
        resume: 'ok>{o}/active/play/playing/loading/{r}|',
        skip: 'T>{o}/active/pause/none/loading/{r}|halt',
        stop: '->{o}/stopped/pause/none/none/{r}|abortJob,finish,halt',
        loaded: '->{o}/active/pause/playing/ready/{r}|',
        loadFailed: '->{o}/active/pause/playing/failed/{r}|',
        ended: '->{o}/active/pause/none/loading/{r}|',
    } },
    { tpl: '{o}/active/pause/playing/ready/{r}', o: 'C', r: 'ML', ev: {
        resume: 'ok>{o}/active/play/playing/ready/{r}|',
        skip: 'T>{o}/active/pause/none/ready/{r}|halt',
        stop: '->{o}/stopped/pause/none/none/{r}|discard,finish,halt',
        ended: '->{o}/active/pause/none/ready/{r}|',
    } },
    { tpl: '{o}/active/pause/playing/failed/{r}', o: 'C', r: 'ML', ev: {
        resume: 'ok>{o}/active/play/playing/failed/{r}|',
        skip: 'T>{o}/failed/pause/none/failed/{r}|halt',
        stop: '->{o}/stopped/pause/none/none/{r}|finish,halt',
        ended: '->{o}/failed/pause/none/failed/{r}|',
    } },

    { tpl: '{o}/failed/{i}/none/failed/{r}', o: 'CN', r: 'ML', i: PLAY_PAUSE, ev: {
        retry: 'ok>{o}/active/play/none/loading/{r}|start',
        stop: '->{o}/stopped/{i}/none/none/{r}|finish',
    } },
    { tpl: '{o}/failed/{i}/none/failed/{r}', o: 'CN', r: 'M', i: PLAY_PAUSE, ev: { skip: 'T>{o}/active/pause/none/none/more|' } },
    { tpl: '{o}/failed/{i}/none/failed/{r}', o: 'CN', r: 'L', i: PLAY_PAUSE, ev: { skip: 'T>{o}/done/pause/none/none/last|finish' } },
    { tpl: '{o}/failed/{i}/none/ready/{r}', o: 'C', r: 'ML', i: PLAY_PAUSE, ev: {
        retry: 'ok>{o}/active/play/starting/none/{r}|play',
        stop: '->{o}/stopped/{i}/none/none/{r}|discard,finish',
    } },
    { tpl: '{o}/failed/{i}/none/ready/{r}', o: 'C', r: 'M', i: PLAY_PAUSE, ev: { skip: 'T>{o}/active/pause/none/none/more|discard' } },
    { tpl: '{o}/failed/{i}/none/ready/{r}', o: 'C', r: 'L', i: PLAY_PAUSE, ev: { skip: 'T>{o}/done/pause/none/none/last|discard,finish' } },

    { tpl: '{o}/failed/play/none/none/{r}', o: 'S', r: 'M', ev: { stop: '->{o}/stopped/play/none/none/more|finish' } },
    { tpl: '{o}/done/{i}/none/none/last', o: 'CN', r: 'L', i: PLAY_PAUSE, ev: {} },
    { tpl: '{o}/done/play/none/none/last', o: 'S', r: 'L', ev: {} },
    { tpl: '{o}/stopped/{i}/none/none/{r}', o: 'CN', r: 'ML', i: PLAY_PAUSE, ev: {} },
    { tpl: '{o}/stopped/play/none/none/{r}', o: 'S', r: 'M', ev: {} },
]

/** Merges the rows by class key; two rows may not name the same event of the same class. */
function buildTable(): Map<string, Record<string, string>> {
    const table = new Map<string, Record<string, string>>()
    for (const row of ROWS) {
        for (const o of row.o) {
            for (const r of row.r) {
                for (const i of row.i ?? ['']) {
                    const key = fill(row.tpl, o, r, i)
                    const merged = table.get(key) ?? {}
                    for (const [name, outcome] of Object.entries(row.ev)) {
                        if (name in merged) throw new Error(`duplicate ${name} for ${key}`)
                        merged[name] = fill(outcome, o, r, i)
                    }
                    table.set(key, merged)
                }
            }
        }
    }
    return table
}

const TABLE = buildTable()

const DEFAULT_REPLY: Record<string, string> = { resume: 'R', retry: 'R', skip: 'F' }

function replyCode(reply: PlayerTransition['reply']): string {
    if (reply === undefined) return '-'
    if (reply === true) return 'T'
    if (reply === false) return 'F'
    // Only `withdraw`, which this table does not send, answers a number.
    if (typeof reply === 'number') return `n${reply}`
    return reply.ok ? 'ok' : 'R'
}

function observed(entry: Step): string {
    const effects = entry.result.effects.map((effect) => effect.type).sort().join(',')
    return `${replyCode(entry.result.reply)}>${classOf(entry.result.model)}|${effects}`
}

function acceptable(key: string, name: string): string[] {
    const listed = TABLE.get(key)?.[name]
    if (listed === undefined) return [`${DEFAULT_REPLY[name] ?? '-'}>${key}|`]
    return listed.split(' ; ').map((alternative) => {
        const [head, effects] = alternative.split('|')
        return `${head}|${effects.split(',').filter(Boolean).sort().join(',')}`
    })
}

function matches(expected: string, actual: string): boolean {
    if (expected.includes('/*|')) {
        const pattern = expected.replace('/*|', '/(more|last)|').replaceAll('/', '\\/')
        return new RegExp(`^${pattern}$`).test(actual)
    }
    return expected === actual
}

describe('the golden table', () => {
    test('the table names exactly the reachable classes', () => {
        const reachable = new Set(ALL_MODELS.map(classOf))
        expect([...reachable].sort()).toEqual([...TABLE.keys()].sort())
    })

    test('every explored transition matches its row', () => {
        const wrong: string[] = []
        for (const entry of ALL_STEPS) {
            if (entry.stale) continue
            const key = classOf(entry.prev)
            const actual = observed(entry)
            if (!acceptable(key, entry.name).some((expected) => matches(expected, actual))) {
                wrong.push(`${key} ${entry.name}(${JSON.stringify(entry.event)}) gave ${actual}, table ${acceptable(key, entry.name).join(' ; ')}`)
            }
        }
        expect(wrong).toEqual([])
    })

    test('every native failure kind gives the same outcome', () => {
        const model = reach('native', 3, 'native/active/play/playing/none/more')
        const outcomes = (['network', 'stopped', 'aborted'] as const).map((kind) => {
            const entry = step(model, 'failed', { type: 'audibleFailed', job: model.audible?.job ?? 0, failure: { kind }, keep: false }, false)
            return observed(entry)
        })
        expect(new Set(outcomes).size).toBe(1)
    })

    test('the exploration reaches every event name at least once', () => {
        const names = new Set(ALL_STEPS.filter((entry) => !entry.stale).map((entry) => entry.name))
        expect([...names].sort()).toEqual(['ended', 'failed', 'loadFailed', 'loaded', 'pause', 'playing', 'resume', 'retry', 'skip', 'stop'])
    })
})

// ---------------------------------------------------------------------------------------------
// Independent properties

function effectsOf(entry: Step, type: PlayerEffect['type']): PlayerEffect[] {
    return entry.result.effects.filter((effect) => effect.type === type)
}

describe('independent properties', () => {
    test('purity: no transition mutates its input model', () => {
        expect(ALL_STEPS.filter((entry) => entry.mutated).length).toBe(0)
    })

    test('p1: at most one start per transition', () => {
        expect(ALL_STEPS.filter((entry) => effectsOf(entry, 'start').length > 1).length).toBe(0)
    })

    test('p2: no start or play unless the result is active with intent play', () => {
        const bad = ALL_STEPS.filter((entry) => {
            const emitted = effectsOf(entry, 'start').length + effectsOf(entry, 'play').length
            return emitted > 0 && !(entry.result.model.phase === 'active' && entry.result.model.intent === 'play')
        })
        expect(bad.length).toBe(0)
    })

    test('p3: a start is a fill at nextIndex or a retry at the failed slot index', () => {
        const bad: string[] = []
        for (const entry of ALL_STEPS) {
            for (const effect of effectsOf(entry, 'start')) {
                if (effect.type !== 'start') continue
                const prev = entry.prev
                const next = entry.result.model
                const filled = effect.index === prev.nextIndex && next.nextIndex === prev.nextIndex + 1
                const retried = entry.event.type === 'retry' && prev.slot.kind === 'failed'
                    && effect.index === prev.slot.index && next.nextIndex === prev.nextIndex
                if (!filled && !retried) bad.push(`${classOf(prev)} ${entry.name}`)
            }
        }
        expect(bad).toEqual([])
    })

    test('p4: skip never aborts a job', () => {
        const skips = ALL_STEPS.filter((entry) => entry.event.type === 'skip')
        expect(skips.length).toBeGreaterThan(0)
        expect(skips.filter((entry) => effectsOf(entry, 'abortJob').length > 0).length).toBe(0)
    })

    test('p5: stale and terminal events leave the model unchanged and emit at most a discard', () => {
        const bad = ALL_STEPS.filter((entry) => {
            const terminal = entry.prev.phase === 'done' || entry.prev.phase === 'stopped'
            const staleCompletion = entry.stale && entry.event.type !== 'stop'
            if (!terminal && !staleCompletion) return false
            const onlyDiscard = entry.result.effects.every((effect) => effect.type === 'discard')
            const discardOk = entry.event.type === 'loaded' ? entry.result.effects.length === 1 : entry.result.effects.length === 0
            return entry.result.model !== entry.prev || !onlyDiscard || !discardOk
        })
        expect(bad.length).toBe(0)
    })

    test('p6: a slot coexists with an audible item only when a fill is allowed', () => {
        const bad = ALL_MODELS.filter((model) => model.audible && model.slot.kind !== 'none' && !canFill(model))
        expect(bad.length).toBe(0)
    })

    test('p7: the cursor never decreases', () => {
        const bad = ALL_STEPS.filter((entry) => cursor(entry.result.model) < cursor(entry.prev))
        expect(bad.map((entry) => `${classOf(entry.prev)} ${entry.name}`)).toEqual([])
    })

    test('p8: the token is not held while paused, failed, done or stopped', () => {
        const bad = ALL_MODELS.filter((model) => ['paused', 'failed', 'done', 'stopped'].includes(reported(model)) && tokenHeld(model))
        expect(bad.length).toBe(0)
    })

    test('p9: effects target only current jobs', () => {
        const bad: string[] = []
        for (const entry of ALL_STEPS) {
            const { prev } = entry
            const next = entry.result.model
            for (const effect of entry.result.effects) {
                let ok = true
                if (effect.type === 'halt') ok = prev.audible?.job === effect.job
                if (effect.type === 'abortJob') ok = prev.slot.kind === 'loading' && prev.slot.job === effect.job
                if (effect.type === 'discard') {
                    ok = (prev.slot.kind === 'ready' && prev.slot.job === effect.job)
                        || (entry.event.type === 'loaded' && entry.event.job === effect.job)
                }
                if (effect.type === 'start') ok = next.slot.kind === 'loading' && next.slot.job === effect.job
                if (effect.type === 'play') ok = next.audible?.job === effect.job
                if (!ok) bad.push(`${classOf(prev)} ${entry.name} ${effect.type}`)
            }
        }
        expect(bad).toEqual([])
    })

    test('p10: done only with nothing audible, an empty slot and nothing remaining', () => {
        const bad = ALL_MODELS.filter((model) => model.phase === 'done' && (model.audible || model.slot.kind !== 'none' || remaining(model)))
        expect(bad.length).toBe(0)
    })

    test('p11: retry is accepted only from failed', () => {
        const accepted = ALL_STEPS.filter((entry) => entry.event.type === 'retry' && replyCode(entry.result.reply) === 'ok')
        expect(accepted.length).toBeGreaterThan(0)
        expect(accepted.filter((entry) => entry.prev.phase !== 'failed').length).toBe(0)
    })

    test('p12: resume is accepted only from active with intent pause', () => {
        const accepted = ALL_STEPS.filter((entry) => entry.event.type === 'resume' && replyCode(entry.result.reply) === 'ok')
        expect(accepted.length).toBeGreaterThan(0)
        expect(accepted.filter((entry) => !(entry.prev.phase === 'active' && entry.prev.intent === 'pause')).length).toBe(0)
    })

    test('p13: finish is emitted exactly when a run enters done or stopped', () => {
        const bad = ALL_STEPS.filter((entry) => {
            const wasTerminal = entry.prev.phase === 'done' || entry.prev.phase === 'stopped'
            const isTerminal = entry.result.model.phase === 'done' || entry.result.model.phase === 'stopped'
            const finishes = effectsOf(entry, 'finish').length
            return finishes !== (!wasTerminal && isTerminal ? 1 : 0)
        })
        expect(bad.length).toBe(0)
        for (const exploration of EXPLORATIONS) {
            const first = initial(exploration.steps[0]?.prev.output ?? 'clip', 0)
            expect(first.effects.filter((effect) => effect.type === 'finish').length).toBe(first.model.phase === 'done' ? 1 : 0)
        }
    })

    test('a refusal names the stop reason after a stop and invalid-input otherwise', () => {
        const refused = ALL_STEPS.filter((entry) => replyCode(entry.result.reply) === 'R')
        expect(refused.length).toBeGreaterThan(0)
        for (const entry of refused) {
            const reply = entry.result.reply
            const kind = typeof reply === 'object' && !reply.ok ? reply.failure.kind : null
            expect(kind).toBe(entry.prev.phase === 'stopped' ? entry.prev.stopReason : 'invalid-input')
            expect(entry.result.model).toBe(entry.prev)
        }
    })

    test('random walks: one start per index plus one per retry, and one finish per run', () => {
        let seed = 12345
        const next = (limit: number): number => {
            seed = (seed * 1103515245 + 12345) % 2147483648
            return seed % limit
        }
        for (const output of ['clip', 'native'] as const) {
            for (let run = 0; run < 60; run++) {
                let model = initial(output, 4).model
                const starts = new Map<number, number>()
                const retries = new Map<number, number>()
                let finishes = 0
                const count = (map: Map<number, number>, index: number) => map.set(index, (map.get(index) ?? 0) + 1)
                for (let n = 0; n < 80; n++) {
                    const choices = [...producible(model).map((choice) => choice.event), ...staleEvents()]
                    const event = choices[next(choices.length)]
                    const prev = model
                    const result = transition(model, event)
                    for (const effect of result.effects) {
                        if (effect.type === 'start') count(starts, effect.index)
                        if (effect.type === 'finish') finishes++
                    }
                    if (event.type === 'retry' && prev.slot.kind === 'failed' && prev.phase === 'failed') count(retries, prev.slot.index)
                    model = result.model
                    if (model.phase === 'done' || model.phase === 'stopped') break
                }
                for (const [index, total] of starts) {
                    const extra = total - (retries.get(index) ?? 0)
                    expect(extra === 0 || extra === 1).toBe(true)
                    expect(index).toBeLessThan(4)
                }
                expect(finishes).toBe(model.phase === 'done' || model.phase === 'stopped' ? 1 : 0)
            }
        }
    })
})

// ---------------------------------------------------------------------------------------------
// Named rows

function run(start: PlayerModel, ...events: PlayerEvent[]): { model: PlayerModel, effects: PlayerEffect[][], replies: PlayerTransition['reply'][] } {
    let model = start
    const effects: PlayerEffect[][] = []
    const replies: PlayerTransition['reply'][] = []
    for (const event of events) {
        const result = transition(model, event)
        model = result.model
        effects.push(result.effects)
        replies.push(result.reply)
    }
    return { model, effects, replies }
}

function loadingJob(model: PlayerModel): number {
    if (model.slot.kind !== 'loading') throw new Error('no loading slot')
    return model.slot.job
}

function audibleJob(model: PlayerModel): number {
    if (!model.audible) throw new Error('nothing audible')
    return model.audible.job
}

/** Applies each event built from the model that precedes it. */
function runWith(start: PlayerModel, ...build: Array<(model: PlayerModel) => PlayerEvent>) {
    let model = start
    const effects: PlayerEffect[][] = []
    const replies: PlayerTransition['reply'][] = []
    for (const make of build) {
        const result = transition(model, make(model))
        model = result.model
        effects.push(result.effects)
        replies.push(result.reply)
    }
    return { model, effects, replies }
}

const pause = (): PlayerEvent => ({ type: 'pause' })
const resume = (): PlayerEvent => ({ type: 'resume' })
const skip = (): PlayerEvent => ({ type: 'skip' })
const retry = (): PlayerEvent => ({ type: 'retry' })
const stop = (): PlayerEvent => ({ type: 'stop', reason: 'stopped' })
const loaded = (model: PlayerModel): PlayerEvent => ({ type: 'loaded', job: loadingJob(model) })
const loadFailed = (model: PlayerModel): PlayerEvent => ({ type: 'loadFailed', job: loadingJob(model), failure: NETWORK })
const playing = (model: PlayerModel): PlayerEvent => ({ type: 'playing', job: audibleJob(model) })
const ended = (model: PlayerModel): PlayerEvent => ({ type: 'audibleEnded', job: audibleJob(model) })
const types = (effects: PlayerEffect[]): string[] => effects.map((effect) => effect.type)
const OK = { ok: true }

describe('the named rows', () => {
    test('N1: resume while pausing, then the item loads: no second start, play after the audible item ends', () => {
        const base = reach('clip', 3, 'clip/active/pause/playing/loading/more')
        const result = runWith(base, resume, loaded, ended)
        expect(result.replies[0]).toEqual(OK)
        expect(types(result.effects.flat())).not.toContain('start')
        expect(types(result.effects[2])).toEqual(['play'])
    })

    test('N2: resume in pausing with a held item: play at the end, then the next start only once playing', () => {
        const base = reach('clip', 3, 'clip/active/pause/playing/ready/more')
        const result = runWith(base, resume, ended, playing)
        expect(types(result.effects[1])).toEqual(['play'])
        expect(types(result.effects[2])).toEqual(['start'])
        const start = result.effects[2][0]
        expect(start.type === 'start' && start.index).toBe(base.nextIndex)
    })

    test('N3: a failure that arrived while pausing becomes failed at that index with the same failure object', () => {
        const base = reach('clip', 3, 'clip/active/pause/playing/failed/more')
        const slot = base.slot
        if (slot.kind !== 'failed') throw new Error('expected a failed slot')
        const result = runWith(base, resume, ended)
        expect(result.model.phase).toBe('failed')
        expect(result.model.failure).toBe(slot.failure)
        expect(cursor(result.model)).toBe(slot.index)
    })

    test('N4: skip while pausing halts the audible item and holds the next one', () => {
        const base = reach('clip', 3, 'clip/active/pause/playing/ready/more')
        const result = runWith(base, skip)
        expect(result.replies[0]).toBe(true)
        expect(types(result.effects[0])).toEqual(['halt'])
        expect(reported(result.model)).toBe('paused')
        expect(result.model.slot.kind).toBe('ready')
        expect(cursor(result.model)).toBe(result.model.slot.kind === 'ready' ? result.model.slot.index : -1)
    })

    test('N5: skip while pausing over a loading item stays pausing, then paused and holding', () => {
        const base = reach('clip', 3, 'clip/active/pause/playing/loading/more')
        const skipped = runWith(base, skip)
        expect(skipped.replies[0]).toBe(true)
        expect(reported(skipped.model)).toBe('pausing')
        const result = runWith(skipped.model, loaded)
        expect(reported(result.model)).toBe('paused')
        expect(result.model.slot.kind).toBe('ready')
        expect(types(result.effects[0])).toEqual([])
    })

    test('N6: skip while pausing over a failed item reports failed at that item', () => {
        const base = reach('clip', 3, 'clip/active/pause/playing/failed/more')
        const slot = base.slot
        if (slot.kind !== 'failed') throw new Error('expected a failed slot')
        const result = runWith(base, skip)
        expect(result.model.phase).toBe('failed')
        expect(cursor(result.model)).toBe(slot.index)
        expect(result.model.slot).toBe(slot)
    })

    test('N7: native pause while loading holds the loaded item without play and without a token', () => {
        const base = reach('native', 3, 'native/active/play/none/loading/more')
        const result = runWith(base, pause, loaded)
        expect(reported(result.model)).toBe('paused')
        expect(tokenHeld(result.model)).toBe(false)
        expect(result.model.slot.kind).toBe('ready')
        expect(types(result.effects[1])).toEqual([])
    })

    test('N9: resume from a paused empty slot starts exactly the next index', () => {
        for (const output of ['clip', 'native'] as const) {
            const base = reach(output, 3, `${output}/active/pause/none/none/more`)
            const result = runWith(base, resume)
            expect(result.replies[0]).toEqual(OK)
            expect(result.effects[0]).toEqual([{ type: 'start', job: base.jobSeq + 1, index: base.nextIndex }])
        }
    })

    test('N12: skip the last audible item ends the run', () => {
        for (const output of ['clip', 'native'] as const) {
            const base = reach(output, output === 'clip' ? 1 : 3, `${output}/active/play/playing/none/last`)
            const result = runWith(base, skip)
            expect(types(result.effects[0]).sort()).toEqual(['finish', 'halt'])
            expect(result.model.phase).toBe('done')
        }
    })

    test('N13: native starts the next item only after the utterance ends', () => {
        const base = reach('native', 3, 'native/active/play/playing/none/more')
        expect(base.slot.kind).toBe('none')
        const result = runWith(base, ended)
        expect(result.effects[0]).toEqual([{ type: 'start', job: base.jobSeq + 1, index: base.nextIndex }])
    })

    test('N14: skip while the cursor item loads is refused and aborts nothing', () => {
        const base = reach('native', 3, 'native/active/play/none/loading/more')
        const result = transition(base, skip())
        expect(result.reply).toBe(false)
        expect(result.effects).toEqual([])
        expect(result.model).toBe(base)
    })

    test('N15: retry of a failed native item starts exactly that index once', () => {
        const base = reach('native', 3, 'native/failed/play/none/failed/more')
        const slot = base.slot
        if (slot.kind !== 'failed') throw new Error('expected a failed slot')
        const result = runWith(base, retry)
        expect(result.replies[0]).toEqual(OK)
        expect(result.effects[0]).toEqual([{ type: 'start', job: base.jobSeq + 1, index: slot.index }])
    })

    test('N16: native pause while speaking reports pausing, then paused at the end, with no start', () => {
        const base = reach('native', 3, 'native/active/play/playing/none/more')
        const paused = runWith(base, pause)
        expect(reported(paused.model)).toBe('pausing')
        const result = runWith(paused.model, ended)
        expect(reported(result.model)).toBe('paused')
        expect(types(result.effects[0])).toEqual([])
    })

    test('N17: a held native item is played by resume without a start, or discarded by skip', () => {
        const base = reach('native', 3, 'native/active/pause/none/ready/more')
        const slot = base.slot
        if (slot.kind !== 'ready') throw new Error('expected a ready slot')
        const resumed = runWith(base, resume)
        expect(resumed.effects[0]).toEqual([{ type: 'play', job: slot.job }])
        const skipped = runWith(base, skip)
        expect(skipped.effects[0]).toEqual([{ type: 'discard', job: slot.job }])
        expect(reported(skipped.model)).toBe('paused')
        expect(cursor(skipped.model)).toBe(slot.index + 1)
    })

    test('N18: stop while holding an item discards it and finishes', () => {
        const base = reach('native', 3, 'native/active/pause/none/ready/more')
        const slot = base.slot
        if (slot.kind !== 'ready') throw new Error('expected a ready slot')
        const result = runWith(base, stop)
        expect(result.effects[0]).toEqual([{ type: 'discard', job: slot.job }, { type: 'finish' }])
    })

    test('N19: skip from a failed item moves to the next index, paused, with the failure cleared', () => {
        for (const output of ['clip', 'native'] as const) {
            const base = reach(output, 3, `${output}/failed/play/none/failed/more`)
            const slot = base.slot
            if (slot.kind !== 'failed') throw new Error('expected a failed slot')
            const result = runWith(base, skip)
            expect(result.replies[0]).toBe(true)
            expect(reported(result.model)).toBe('paused')
            expect(result.model.failure).toBeUndefined()
            expect(cursor(result.model)).toBe(slot.index + 1)
            expect(types(result.effects[0])).not.toContain('start')
        }
    })

    test('N20: retry of a failed clip with a kept buffer plays it without a start', () => {
        const base = reach('clip', 3, 'clip/failed/play/none/ready/more')
        const slot = base.slot
        if (slot.kind !== 'ready') throw new Error('expected a ready slot')
        const result = runWith(base, retry)
        expect(result.effects[0]).toEqual([{ type: 'play', job: slot.job }])
    })

    test('N21: a stopped model ignores a late load except to discard it', () => {
        const base = reach('clip', 3, 'clip/stopped/play/none/none/more')
        const result = transition(base, { type: 'loaded', job: 1 })
        expect(result.model).toBe(base)
        expect(result.effects).toEqual([{ type: 'discard', job: 1 }])
    })

    test('N22: a clip starts its next fetch only after playing is reported', () => {
        const base = reach('clip', 3, 'clip/active/play/starting/none/more')
        expect(base.slot.kind).toBe('none')
        const result = runWith(base, playing)
        expect(result.effects[0]).toEqual([{ type: 'start', job: base.jobSeq + 1, index: base.nextIndex }])
    })

    test('N23: a clip that cannot start keeps its buffer and reports failed at its index', () => {
        const base = reach('clip', 3, 'clip/active/play/starting/none/more')
        const audible = base.audible
        if (!audible) throw new Error('expected an audible item')
        const result = transition(base, { type: 'audibleFailed', job: audible.job, failure: { kind: 'unavailable' }, keep: true })
        expect(result.model.phase).toBe('failed')
        expect(cursor(result.model)).toBe(audible.index)
        expect(result.model.slot).toEqual({ kind: 'ready', job: audible.job, index: audible.index })
    })

    test('N24: a load failure while pausing is reported as failed', () => {
        const base = reach('native', 3, 'native/active/pause/none/loading/more')
        const result = runWith(base, loadFailed)
        expect(result.model.phase).toBe('failed')
    })

    test('N25: skip over a playing clip keeps the loading item, which then plays once before the next start', () => {
        const base = reach('clip', 3, 'clip/active/play/playing/loading/more')
        const result = runWith(base, skip, loaded, playing)
        expect(types(result.effects[0])).toEqual(['halt'])
        expect(types(result.effects[1])).toEqual(['play'])
        expect(result.effects[2]).toEqual([{ type: 'start', job: base.jobSeq + 1, index: base.nextIndex }])
    })

    test('N26: skip while paused advances past an unloaded item and finishes at the last index', () => {
        const base = reach('native', 3, 'native/active/pause/none/none/more')
        let model = base
        let guard = 0
        while (model.phase === 'active' && guard++ < 10) {
            const before = cursor(model)
            const result = transition(model, skip())
            expect(result.reply).toBe(true)
            expect(types(result.effects)).not.toContain('start')
            if (result.model.phase === 'active') expect(cursor(result.model)).toBe(before + 1)
            model = result.model
        }
        expect(model.phase).toBe('done')
        expect(cursor(model)).toBe(model.count)
        const last = transition(reach('native', 3, 'native/active/pause/none/none/more'), skip())
        expect(last.reply).toBe(true)
    })

    test('N27: a native failure of kind stopped is a failed item with no token, recoverable by retry', () => {
        const base = reach('native', 3, 'native/active/play/playing/none/more')
        const audible = base.audible
        if (!audible) throw new Error('expected an audible item')
        const failed = transition(base, { type: 'audibleFailed', job: audible.job, failure: { kind: 'stopped' }, keep: false })
        expect(failed.model.phase).toBe('failed')
        expect(failed.model.failure?.kind).toBe('stopped')
        expect(cursor(failed.model)).toBe(audible.index)
        expect(tokenHeld(failed.model)).toBe(false)
        const retried = transition(failed.model, retry())
        expect(retried.effects).toEqual([{ type: 'start', job: failed.model.jobSeq + 1, index: audible.index }])
    })

    test('N28: an empty list is done at once and finishes without a start', () => {
        const result = initial('clip', 0)
        expect(result.model.phase).toBe('done')
        expect(result.effects).toEqual([{ type: 'finish' }])
    })

    test('initial: a list starts its first item, and a stream output is failed unavailable', () => {
        const clip = initial('clip', 3)
        expect(classOf(clip.model)).toBe('clip/active/play/none/loading/more')
        expect(clip.effects).toEqual([{ type: 'start', job: 1, index: 0 }])
        const stream = initial('stream', 2)
        expect(stream.model.phase).toBe('failed')
        expect(stream.model.failure).toEqual({ kind: 'unavailable' })
        expect(stream.effects).toEqual([])
        expect(reported(stream.model)).toBe('failed')
    })

    test('stop reasons: a stopped session refuses resume and retry with its reason', () => {
        const base = reach('clip', 3, 'clip/active/play/none/loading/more')
        for (const reason of ['stopped', 'aborted'] as const) {
            const stopped = run(base, { type: 'stop', reason })
            expect(stopped.model.stopReason).toBe(reason)
            expect(transition(stopped.model, resume()).reply).toEqual({ ok: false, failure: { kind: reason } })
            expect(transition(stopped.model, retry()).reply).toEqual({ ok: false, failure: { kind: reason } })
        }
    })
})
