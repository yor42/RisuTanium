/**
 * The Node notice viewer over the real S1 server modules behind a route-shaped transport. T2-13 viewer part: the shown items and
 * the shown `more` leave the doc in ONE compare-and-set write. T2-10 viewer part: the poll runs only while the page is visible,
 * an unchanged revision drains nothing, a hidden page sends no request. T2-V: the shown-once set and the 423 case. A3: a removal
 * that loses its compare-and-set keeps what another page added meanwhile and subtracts `more` from the current value. The
 * mutants "cap removed", "more never shown", "removal per item", "poll while hidden", "drain on same" and "shown keys not kept"
 * turn these red.
 */
import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { ByteStore } from 'src/ts/storage/store/contract'
import { createMemoryByteStore } from '../../../files/tests/memoryByteStore'
import { cleanupTempDirs, createStateRig, statePathOf, stateModule, writeStateDoc, type StateRig } from '../../../../storage/tests/scheduleTestHarness'

const env = vi.hoisted(() => ({ store: null as unknown }))

vi.mock('src/ts/storage/store/appStore', () => {
    class AppStoreUnavailableError extends Error { }
    return {
        AppStoreUnavailableError,
        getAppStore: async (): Promise<ByteStore> => env.store as ByteStore,
        getAppStoreKind: async () => 'node',
        nodeRequestAuth: async () => async () => 'auth',
    }
})

import type { ScheduleOutcomeReport } from '../scheduleLedger'
import { onNodeStateRevision } from '../nodeStateRevision'
import { addClockNotice, mergeReportNotices, removeShownNotices } from '../scheduleNotices'
import { drainNotices, resetNoticeViewerForTests, startNoticeViewer, type NoticePoll } from '../scheduleNoticeViewer'
import { onScheduleRunEvent, requestReportDrain, resetScheduleRunEventsForTests, setReportDrain, type ScheduleRunEvent } from '../scheduleRunEvents'
import { resetScheduleStateForTests } from '../scheduleState'
import { resetNodeScheduleForTests, setNodeScheduleTransportForTests } from '../scheduleStateNode'

type Doc = Record<string, unknown>
type Req = { method: string, query: Record<string, string>, body: Doc | null }

const net = {
    server: null as unknown as StateRig,
    requests: [] as Req[],
    putCount: 0,
    onPut: null as null | ((req: Req, n: number) => void),
    putAnswer: null as null | (() => Response),
}

const json = (status: number, body: unknown): Response => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

async function routeFetch(url: string, init: RequestInit): Promise<Response> {
    const target = new URL(url, 'http://page.invalid')
    if (target.pathname === '/api/caps') {
        return json(200, { checkOnly: true, scheduleState: 1, scheduleLock: 1, scheduleRunner: false })
    }
    const req: Req = { method: init.method ?? 'GET', query: Object.fromEntries(target.searchParams), body: init.body === undefined ? null : JSON.parse(String(init.body)) as Doc }
    net.requests.push(req)
    if (req.method === 'PUT') {
        net.putCount += 1
        net.onPut?.(req, net.putCount)
        if (net.putAnswer !== null) {
            return net.putAnswer()
        }
        const parsed = stateModule.parsePutBody(req.body)
        const result = 'ok' in parsed ? net.server.state.put(parsed.value) : parsed
        return json(result.status, result.body)
    }
    const query = stateModule.parseReadQuery(req.query)
    const result = 'ok' in query ? net.server.state.read(query.value) : query
    return json(result.status, result.body)
}

const puts = (): Req[] => net.requests.filter((req) => req.method === 'PUT')
const file = (): { rev: number, doc: Doc } => JSON.parse(readFileSync(statePathOf(net.server.dir), 'utf8')) as { rev: number, doc: Doc }

/** Another page's write between this page's read and write, made on the server directly. */
function rival(change: (doc: Doc) => void): void {
    const current = file()
    const doc = structuredClone(current.doc)
    change(doc)
    const answer = net.server.state.put({ kind: 'notice', ifRev: current.rev, writeId: 'e'.repeat(32), doc })
    expect(answer.status).toBe(200)
}

const ARM = { hv: 1, hash: 'H', at: 1 }
const report = (id: string, slotAt: number, state: 'failed' | 'skipped' | 'missed' = 'failed'): ScheduleOutcomeReport => ({ id, slot: `s${slotAt}`, slotAt, state, reason: 'x', at: slotAt + 1 })

function seed(build: (doc: Doc) => void): void {
    const doc: Doc = { v: 1, arms: { r1: ARM }, runs: { on: true } }
    build(doc)
    writeStateDoc(net.server.dir, 1, doc)
}

let events: ScheduleRunEvent[] = []
const flush = async (times = 8): Promise<void> => {
    for (let i = 0; i < times; i++) {
        await new Promise<void>((resolve) => setTimeout(resolve, 0))
    }
}

beforeEach(() => {
    net.server = createStateRig()
    net.requests.length = 0
    net.putCount = 0
    net.onPut = null
    net.putAnswer = null
    env.store = createMemoryByteStore()
    resetScheduleStateForTests()
    resetNodeScheduleForTests()
    resetScheduleRunEventsForTests()
    resetNoticeViewerForTests()
    setNodeScheduleTransportForTests({ fetch: routeFetch, authHeader: async () => 'auth', sleep: async () => { } })
    events = []
    onScheduleRunEvent((event) => { events.push(event) })
    vi.spyOn(console, 'error').mockImplementation(() => { })
    vi.spyOn(console, 'warn').mockImplementation(() => { })
})

afterEach(() => {
    resetNodeScheduleForTests()
    resetScheduleStateForTests()
    resetScheduleRunEventsForTests()
    cleanupTempDirs()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
})

const kinds = (): string[] => events.filter((event) => event.kind !== 'runner-status').map((event) => event.kind)

describe('the notice drain', () => {
    test('T2-13 the shown items and the shown more are removed in one write, and the other members stay', async () => {
        seed((doc) => {
            mergeReportNotices(doc, [report('r1', 100), report('r1', 200, 'missed'), report('r2', 300, 'skipped')])
            addClockNotice(doc, 'r2', 400)
            const notices = doc.notices as Record<string, { more?: number }>
            notices.r1.more = 3
        })
        await drainNotices()
        expect(events.filter((event) => event.kind === 'outcome')).toHaveLength(3)
        expect(events.filter((event) => event.kind === 'clock-changed')).toEqual([{ kind: 'clock-changed', id: 'r2', slotAt: 400 }])
        expect(events.filter((event) => event.kind === 'outcomes-not-kept')).toEqual([{ kind: 'outcomes-not-kept', id: 'r1', count: 3 }])
        expect(puts()).toHaveLength(1)
        const stored = file().doc
        expect(stored.notices).toBeUndefined()
        expect(stored.arms).toEqual({ r1: ARM })
        expect(stored.runs).toEqual({ on: true })
    })

    test('the per-id cap reaches the viewer as a count: eight items and one not-kept notice for the ninth', async () => {
        seed((doc) => {
            mergeReportNotices(doc, Array.from({ length: 9 }, (_, i) => report('r1', 100 + i)))
        })
        await drainNotices()
        expect(events.filter((event) => event.kind === 'outcome')).toHaveLength(8)
        expect(events.filter((event) => event.kind === 'outcomes-not-kept')).toEqual([{ kind: 'outcomes-not-kept', id: 'r1', count: 1 }])
        expect(file().doc.notices).toBeUndefined()
    })

    test('a doc without notices sends no write', async () => {
        seed(() => { })
        await drainNotices()
        expect(events).toEqual([])
        expect(puts()).toHaveLength(0)
    })

    test('an id missing from the schedule list is still shown, without a name to give', async () => {
        seed((doc) => { addClockNotice(doc, 'gone', 50) })
        await drainNotices()
        expect(events).toEqual([{ kind: 'clock-changed', id: 'gone', slotAt: 50 }])
    })

    test('T2-V a locked removal leaves the items stored and shows nothing twice; the next removal clears them', async () => {
        seed((doc) => {
            mergeReportNotices(doc, [report('r1', 100)])
            addClockNotice(doc, 'r1', 50)
            ;(doc.notices as Record<string, { more?: number }>).r1.more = 2
        })
        net.putAnswer = () => json(423, { code: 'schedule-lock' })
        await drainNotices()
        expect(file().doc.notices).toBeDefined()
        const first = events.length
        expect(first).toBe(3)
        await drainNotices()
        expect(events).toHaveLength(first)
        net.putAnswer = null
        await drainNotices()
        expect(events).toHaveLength(first)
        expect(file().doc.notices).toBeUndefined()
    })

    test('a count that arrives after a removed one is shown again, and only its own part', async () => {
        seed((doc) => {
            mergeReportNotices(doc, [report('r1', 100)])
            ;(doc.notices as Record<string, { more?: number }>).r1.more = 3
        })
        await drainNotices()
        rival((doc) => { doc.notices = { r1: { items: {}, more: 2 } } })
        await drainNotices()
        expect(events.filter((event) => event.kind === 'outcomes-not-kept').map((event) => (event as { count: number }).count)).toEqual([3, 2])
        expect(file().doc.notices).toBeUndefined()
    })

    test('an item no listener took stays stored and is shown when one appears', async () => {
        resetScheduleRunEventsForTests()
        seed((doc) => { mergeReportNotices(doc, [report('r1', 100)]) })
        await drainNotices()
        expect(puts()).toHaveLength(0)
        expect(file().doc.notices).toBeDefined()
        onScheduleRunEvent((event) => { events.push(event) })
        await drainNotices()
        expect(events.filter((event) => event.kind === 'outcome')).toHaveLength(1)
        expect(file().doc.notices).toBeUndefined()
    })

    test('A3 a removal that loses its compare-and-set keeps the item and the count another page added, and subtracts from the current more', async () => {
        seed((doc) => {
            mergeReportNotices(doc, [report('r1', 100)])
            ;(doc.notices as Record<string, { more?: number }>).r1.more = 3
        })
        net.onPut = (_req, n) => {
            if (n === 1) {
                rival((doc) => {
                    addClockNotice(doc, 'r1', 999)
                    ;(doc.notices as Record<string, { more?: number }>).r1.more = 5
                })
            }
        }
        await drainNotices()
        expect(puts()).toHaveLength(2)
        const notices = file().doc.notices as Record<string, { items: Record<string, unknown>, more?: number }>
        expect(Object.keys(notices.r1.items)).toEqual(['clock:999'])
        expect(notices.r1.more).toBe(2)
    })

    test('two viewers showing the same item: the second removal finds nothing and writes nothing more', async () => {
        seed((doc) => { mergeReportNotices(doc, [report('r1', 100)]) })
        net.onPut = (_req, n) => {
            if (n === 1) {
                rival((doc) => { removeShownNotices(doc, [{ id: 'r1', keys: ['report:100:failed'], more: 0 }]) })
            }
        }
        await drainNotices()
        expect(puts()).toHaveLength(1)
        expect(file().doc.notices).toBeUndefined()
        expect(events.filter((event) => event.kind === 'outcome')).toHaveLength(1)
    })
})

/** Registers a counting drain and lets the request a listener's attach left pending run first, so the count starts at zero. */
async function registerDrain() {
    const drain = vi.fn(async () => { })
    setReportDrain(drain)
    await flush()
    drain.mockClear()
    return drain
}

type Timer = { ms: number, fn: () => void, live: boolean }

function viewerDeps(answers: NoticePoll[]) {
    const state = { visible: true, listener: null as null | (() => void), timers: [] as Timer[], listenerRemoved: 0, polls: [] as (number | null)[] }
    const deps = {
        visible: () => state.visible,
        onVisible: (cb: () => void) => {
            state.listener = cb
            return () => { state.listener = null; state.listenerRemoved += 1 }
        },
        after: (ms: number, fn: () => void) => {
            const timer: Timer = { ms, fn, live: true }
            state.timers.push(timer)
            return () => { timer.live = false }
        },
        poll: async (since: number | null): Promise<NoticePoll> => {
            state.polls.push(since)
            return answers.shift() ?? { kind: 'same' }
        },
    }
    const fire = (): void => { for (const timer of state.timers.filter((t) => t.live)) { timer.live = false; timer.fn() } }
    const live = (): Timer[] => state.timers.filter((timer) => timer.live)
    return { state, deps, fire, live }
}

describe('the poll', () => {
    test('T2-10 a visible page polls at once, drains on a new revision only, and asks again every 5 seconds', async () => {
        const drain = await registerDrain()
        const rig = viewerDeps([{ kind: 'changed', rev: 4 }, { kind: 'same' }, { kind: 'changed', rev: 6 }])
        const stop = startNoticeViewer(rig.deps)
        await flush()
        expect(rig.state.polls).toEqual([null])
        expect(drain).toHaveBeenCalledTimes(1)
        expect(rig.live().map((timer) => timer.ms)).toEqual([5000])
        rig.fire()
        await flush()
        expect(rig.state.polls).toEqual([null, 4])
        expect(drain).toHaveBeenCalledTimes(1)
        rig.fire()
        await flush()
        expect(rig.state.polls).toEqual([null, 4, 4])
        expect(drain).toHaveBeenCalledTimes(2)
        stop()
    })

    test('T4-34 each changed answer the viewer acts on relays one revision signal; same and failed relay none', async () => {
        await registerDrain()
        const signal = vi.fn()
        const stopSignal = onNodeStateRevision(signal)
        const rig = viewerDeps([{ kind: 'changed', rev: 4 }, { kind: 'same' }, { kind: 'failed' }, { kind: 'changed', rev: 6 }])
        const stop = startNoticeViewer(rig.deps)
        await flush()
        expect(signal).toHaveBeenCalledTimes(1)
        rig.fire()
        await flush()
        rig.fire()
        await flush()
        expect(signal).toHaveBeenCalledTimes(1)
        rig.fire()
        await flush()
        expect(signal).toHaveBeenCalledTimes(2)
        stop()
        stopSignal()
    })

    test('T4-34 a changed answer that arrives after the page was hidden relays nothing', async () => {
        await registerDrain()
        const signal = vi.fn()
        const stopSignal = onNodeStateRevision(signal)
        const rig = viewerDeps([])
        let answer: (value: NoticePoll) => void = () => { }
        rig.deps.poll = async () => await new Promise<NoticePoll>((resolve) => { answer = resolve })
        const stop = startNoticeViewer(rig.deps)
        await flush()
        rig.state.visible = false
        answer({ kind: 'changed', rev: 9 })
        await flush()
        expect(signal).not.toHaveBeenCalled()
        stop()
        stopSignal()
    })

    test('T2-10 a hidden page cancels the timer and sends nothing; showing it polls at once', async () => {
        await registerDrain()
        const rig = viewerDeps([{ kind: 'changed', rev: 1 }])
        const stop = startNoticeViewer(rig.deps)
        await flush()
        expect(rig.live()).toHaveLength(1)
        rig.state.visible = false
        rig.state.listener?.()
        expect(rig.live()).toHaveLength(0)
        // A timer callback that fires late, while hidden, still sends nothing.
        rig.state.timers[0].fn()
        await flush()
        expect(rig.state.polls).toEqual([null])
        expect(rig.live()).toHaveLength(0)
        rig.state.visible = true
        rig.state.listener?.()
        await flush()
        expect(rig.state.polls).toEqual([null, 1])
        expect(rig.live()).toHaveLength(1)
        stop()
    })

    test('a page that starts hidden polls only once it is shown', async () => {
        const rig = viewerDeps([])
        rig.state.visible = false
        const stop = startNoticeViewer(rig.deps)
        await flush()
        expect(rig.state.polls).toEqual([])
        expect(rig.live()).toHaveLength(0)
        rig.state.visible = true
        rig.state.listener?.()
        await flush()
        expect(rig.state.polls).toEqual([null])
        stop()
    })

    test('a revision answered while the page is hidden is not taken, so the next visible poll drains it', async () => {
        const drain = await registerDrain()
        let release: (poll: NoticePoll) => void = () => { }
        const rig = viewerDeps([])
        let hold = true
        rig.deps.poll = (since: number | null) => {
            rig.state.polls.push(since)
            return hold ? new Promise<NoticePoll>((resolve) => { release = resolve }) : Promise.resolve<NoticePoll>({ kind: 'changed', rev: 9 })
        }
        const stop = startNoticeViewer(rig.deps)
        await flush()
        rig.state.visible = false
        rig.state.listener?.()
        release({ kind: 'changed', rev: 9 })
        await flush()
        expect(drain).not.toHaveBeenCalled()
        expect(rig.live()).toHaveLength(0)
        hold = false
        rig.state.visible = true
        rig.state.listener?.()
        await flush()
        expect(rig.state.polls).toEqual([null, null])
        expect(drain).toHaveBeenCalledTimes(1)
        stop()
    })

    test('a failed poll drains nothing and waits for the next tick', async () => {
        const drain = await registerDrain()
        const rig = viewerDeps([{ kind: 'failed' }, { kind: 'changed', rev: 2 }])
        const stop = startNoticeViewer(rig.deps)
        await flush()
        expect(drain).not.toHaveBeenCalled()
        expect(rig.live()).toHaveLength(1)
        rig.fire()
        await flush()
        expect(rig.state.polls).toEqual([null, null])
        expect(drain).toHaveBeenCalledTimes(1)
        stop()
    })

    test('the stopper cancels the timer and the visibility listener, and a late tick polls nothing', async () => {
        const rig = viewerDeps([])
        const stop = startNoticeViewer(rig.deps)
        await flush()
        stop()
        expect(rig.live()).toHaveLength(0)
        expect(rig.state.listenerRemoved).toBe(1)
        rig.state.timers[0].fn()
        await flush()
        expect(rig.state.polls).toEqual([null])
    })

    test('the default poll asks the server with the known revision and reads same, changed and failure', async () => {
        const answers: (Response | Error)[] = [json(200, { mode: 'ok', rev: 7, doc: {}, holder: null }), json(200, { same: true }), json(500, {}), new Error('down')]
        const urls: string[] = []
        const auth: (string | null)[] = []
        setNodeScheduleTransportForTests({ authHeader: async () => 'auth', sleep: async () => { }, fetch: async (url: string, init: RequestInit) => {
            urls.push(url)
            auth.push((init.headers as Record<string, string>)['risu-auth'] ?? null)
            const next = answers.shift()
            if (next instanceof Error || next === undefined) {
                throw next ?? new Error('none')
            }
            return next
        } })
        const drain = await registerDrain()
        const rig = viewerDeps([])
        const { poll: _unused, ...rest } = rig.deps
        const stop = startNoticeViewer(rest)
        await flush(20)
        expect(urls).toEqual(['/api/schedule/state'])
        expect(auth).toEqual(['auth'])
        expect(drain).toHaveBeenCalledTimes(1)
        rig.fire()
        await flush(20)
        rig.fire()
        await flush(20)
        rig.fire()
        await flush(20)
        expect(urls).toEqual(['/api/schedule/state', '/api/schedule/state?since=7', '/api/schedule/state?since=7', '/api/schedule/state?since=7'])
        expect(drain).toHaveBeenCalledTimes(1)
        stop()
    })

    test('a poll after the drain request reaches the notices through the registered drain', async () => {
        seed((doc) => { addClockNotice(doc, 'r1', 5) })
        setReportDrain(async () => { await drainNotices() })
        const rig = viewerDeps([{ kind: 'changed', rev: 1 }])
        const stop = startNoticeViewer(rig.deps)
        await flush(20)
        await requestReportDrain(null)
        expect(events.filter((event) => event.kind === 'clock-changed')).toHaveLength(1)
        stop()
    })
})
