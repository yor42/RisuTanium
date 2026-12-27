// @vitest-environment jsdom

/**
 * The scheduled-run report listener: what it takes, what it never tells, how a burst is joined, and that a hidden page holds
 * its notices until it is visible. REAL: the event door, `showReport`, the drain over an in-memory report store, the copy and
 * (for the default `post`) the toast host. INJECTED: the clock, the visibility and the names, so a test fires timers by hand.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { PlainToastInit } from 'src/ts/toast/toastHost.svelte'

vi.mock('../../../../stores.svelte', () => ({ DBState: { db: {} } }))
const changes = vi.hoisted(() => ({ next: null as (() => void) | null, calls: [] as Array<{ id: string, reason?: string }>, fail: false, servers: [] as Array<{ id: string, reason?: string }> }))

import { language } from 'src/lang'
import { resetToastHostForTests, toastHost } from 'src/ts/toast/toastHost.svelte'
import type { Database } from '../../../../storage/database.svelte'
import { DBState } from '../../../../stores.svelte'
import { installRunNotices, resetRunNoticesForTests, type RunNoticeDeps } from '../runNotices'
import type { ScheduleOutcomeReport } from '../scheduleLedger'
import { drainStoredReports, type ScheduleReportStore } from '../scheduleReportStore'
import { emitScheduleRunEvent, resetScheduleRunEventsForTests, showReport, type ScheduleRunEvent } from '../scheduleRunEvents'

const text = language.scheduledRuns

type Timer = { ms: number, fn: () => void, live: boolean }

function rig(names: Record<string, string> = {}) {
    const posts: PlainToastInit[] = []
    const timers: Timer[] = []
    const visibleCallbacks = new Set<() => void>()
    const state = { visible: true }
    const deps: RunNoticeDeps = {
        post: (init) => { posts.push(init) },
        visible: () => state.visible,
        onVisible: (cb) => {
            visibleCallbacks.add(cb)
            return () => { visibleCallbacks.delete(cb) }
        },
        after: (ms, fn) => {
            const timer: Timer = { ms, fn, live: true }
            timers.push(timer)
            return () => { timer.live = false }
        },
        nameOf: (id) => names[id] ?? null,
        // The changes carrier reads the journal and the database; here it is a seam whose answer each test scripts.
        changesOf: async (report) => {
            changes.calls.push(report)
            if (changes.fail) {
                throw new Error('journal unreadable')
            }
            return changes.next
        },
        serversOf: async (report) => {
            changes.servers.push(report)
        },
    }
    return {
        deps, posts, timers, state, visibleCallbacks,
        /** Fires the live timers of one length (the debounce is 400 ms, the cap 2000 ms). */
        fire(ms: number): void {
            for (const timer of timers.filter((candidate) => candidate.live && candidate.ms === ms)) {
                timer.live = false
                timer.fn()
            }
        },
        setVisible(visible: boolean): void {
            state.visible = visible
            for (const cb of [...visibleCallbacks]) cb()
        },
    }
}

const report = (id: string, state: ScheduleOutcomeReport['state'], reason?: string, at = 1): ScheduleOutcomeReport =>
    reason === undefined ? { id, slot: `${id}:slot`, slotAt: at, state, at } : { id, slot: `${id}:slot`, slotAt: at, state, reason, at }
const outcome = (id: string, state: ScheduleOutcomeReport['state'], reason?: string, at = 1): ScheduleRunEvent => ({ kind: 'outcome', report: report(id, state, reason, at) })

beforeEach(() => {
    resetRunNoticesForTests()
    resetScheduleRunEventsForTests()
    resetToastHostForTests()
    DBState.db = {} as unknown as Database
    changes.next = null
    changes.calls = []
    changes.fail = false
    changes.servers = []
})

afterEach(() => {
    resetRunNoticesForTests()
    resetScheduleRunEventsForTests()
    resetToastHostForTests()
    vi.restoreAllMocks()
})

describe('a visible page', () => {
    test('T6 one or two outcomes post one toast each, with the headline and the name', () => {
        const t = rig({ a: 'Alpha', b: 'Beta' })
        installRunNotices(t.deps)
        emitScheduleRunEvent(outcome('a', 'failed'))
        emitScheduleRunEvent(outcome('b', 'missed'))
        expect(t.posts).toEqual([])
        t.fire(400)
        expect(t.posts).toEqual([
            { kind: 'info', text: text.outcomeFailed, sub: 'Alpha' },
            { kind: 'info', text: text.outcomeMissed, sub: 'Beta' },
        ])
    })

    test('T30 (R) a skip for the cap or the length says which in its toast', () => {
        const t = rig({ a: 'Alpha', b: 'Beta' })
        installRunNotices(t.deps)
        emitScheduleRunEvent(outcome('a', 'skipped', 'conversation-cap'))
        emitScheduleRunEvent(outcome('b', 'skipped', 'prompt-too-long'))
        t.fire(400)
        expect(t.posts).toEqual([
            { kind: 'info', text: expect.stringContaining('token cap'), sub: 'Alpha' },
            { kind: 'info', text: expect.stringContaining('too long'), sub: 'Beta' },
        ])
    })

    test('T6 a run with no name posts the headline alone, and two runs with the same headline stay two toasts', () => {
        const t = rig()
        installRunNotices(t.deps)
        emitScheduleRunEvent(outcome('a', 'failed'))
        emitScheduleRunEvent(outcome('b', 'failed'))
        t.fire(400)
        expect(t.posts).toEqual([{ kind: 'info', text: text.outcomeFailed }, { kind: 'info', text: text.outcomeFailed }])
    })

    test('T6 three or more outcomes post one summary, never the individual toasts', () => {
        const t = rig()
        installRunNotices(t.deps)
        for (const id of ['a', 'b', 'c', 'd']) emitScheduleRunEvent(outcome(id, 'failed'))
        t.fire(400)
        expect(t.posts).toEqual([{ kind: 'info', text: text.outcomesSummary(4) }])
    })

    test('T6 each kind of notice is joined on its own: three outcomes make a summary beside a single refusal', () => {
        const t = rig({ r: 'Run R' })
        installRunNotices(t.deps)
        for (const id of ['a', 'b', 'c']) emitScheduleRunEvent(outcome(id, 'skipped', 'saving-stopped'))
        emitScheduleRunEvent({ kind: 'prepare-refused', id: 'r', reason: 'http' })
        t.fire(400)
        expect(t.posts).toEqual([
            { kind: 'info', text: text.outcomesSummary(3) },
            { kind: 'info', text: text.prepareRefusedConnection, sub: 'Run R' },
        ])
    })

    test('T6 the cap timer posts a burst that keeps arriving, and the debounce is re-armed by each arrival', () => {
        const t = rig()
        installRunNotices(t.deps)
        emitScheduleRunEvent(outcome('a', 'failed'))
        emitScheduleRunEvent(outcome('b', 'failed'))
        expect(t.timers.filter((timer) => timer.ms === 400).map((timer) => timer.live)).toEqual([false, true])
        expect(t.timers.filter((timer) => timer.ms === 2000)).toHaveLength(1)
        t.fire(2000)
        expect(t.posts).toHaveLength(2)
        expect(t.timers.every((timer) => !timer.live)).toBe(true)
    })

    test('T6 the debounce joins reports that arrive across an awaited acknowledgement', async () => {
        const stored = ['a', 'b', 'c'].map((id) => report(id, 'failed', 'network'))
        const store: ScheduleReportStore = {
            unreported: async () => ({ ok: true, reports: stored }),
            ackReport: async () => { await Promise.resolve(); return { acked: true } },
        }
        const t = rig()
        installRunNotices(t.deps)
        await drainStoredReports(store, ['a', 'b', 'c'], (found) => showReport(found))
        t.fire(400)
        expect(t.posts).toEqual([{ kind: 'info', text: text.outcomesSummary(3) }])
    })

    test('T6b the default post reaches the real toast host: two same-headline outcomes are two toasts with their names', () => {
        const t = rig({ a: 'Alpha', b: 'Beta' })
        const { post: _post, ...rest } = t.deps
        installRunNotices(rest)
        emitScheduleRunEvent(outcome('a', 'failed'))
        emitScheduleRunEvent(outcome('b', 'failed'))
        t.fire(400)
        expect(toastHost.visible.map((toast) => [toast.kind, toast.text, toast.sub])).toEqual([
            ['info', text.outcomeFailed, 'Alpha'],
            ['info', text.outcomeFailed, 'Beta'],
        ])
    })

    test('T15 a failed run that was stopped is taken and never posted; interrupted, saving-stopped and a bare missed are', () => {
        const t = rig()
        installRunNotices(t.deps)
        expect(showReport(report('a', 'failed', 'stopped'))).toBe('shown')
        t.fire(400)
        expect(t.posts).toEqual([])
        emitScheduleRunEvent(outcome('b', 'failed', 'interrupted'))
        t.fire(400)
        emitScheduleRunEvent(outcome('c', 'skipped', 'saving-stopped'))
        t.fire(400)
        emitScheduleRunEvent(outcome('d', 'missed'))
        t.fire(400)
        // The filter is the pair failed and stopped: the same reason on another state is still told.
        emitScheduleRunEvent(outcome('e', 'skipped', 'stopped'))
        t.fire(400)
        expect(t.posts.map((post) => post.text)).toEqual([text.outcomeFailed, text.outcomeSkipped, text.outcomeMissed, text.outcomeSkipped])
    })

    test('a run that stopped to ask posts no failure toast, and the files it changed earlier are still reported', async () => {
        const t = rig({ a: 'Alpha' })
        installRunNotices(t.deps)
        const post = vi.fn()
        changes.next = post
        emitScheduleRunEvent(outcome('a', 'failed', 'paused'))
        // The carrier's closure is held a few ticks later, and holding it is what arms the timer.
        await vi.waitFor(() => { expect(t.timers.some((timer) => timer.live && timer.ms === 400)).toBe(true) })
        t.fire(400)
        expect(t.posts).toEqual([])
        expect(post).toHaveBeenCalledTimes(1)
    })

    test('T15 done and claimed outcomes are never told', () => {
        const t = rig()
        installRunNotices(t.deps)
        expect(showReport(report('a', 'done'))).toBe('not-reportable')
        expect(emitScheduleRunEvent(outcome('b', 'claimed'))).toBe(true)
        t.fire(400)
        expect(t.posts).toEqual([])
    })
})

describe('refusals, the clock and ignored events', () => {
    test.each([
        ['secret-ref', text.prepareRefusedKey],
        ['http', text.prepareRefusedConnection],
        ['too-large', text.prepareRefusedTooLarge],
        ['conversation', text.prepareRefusedConversation],
        ['prepare-threw', text.prepareRefusedGeneric],
        ['from-a-newer-build', text.prepareRefusedGeneric],
    ])('T8 a prepare-refused %s posts its group copy', (reason, copy) => {
        const t = rig({ r: 'Run R' })
        installRunNotices(t.deps)
        emitScheduleRunEvent({ kind: 'prepare-refused', id: 'r', reason })
        t.fire(400)
        expect(t.posts).toEqual([{ kind: 'info', text: copy, sub: 'Run R' }])
    })

    test.each(['unarmed', 'paused', 'no-slots'])('T8 the silent refusal %s is taken and posts nothing', (reason) => {
        const t = rig()
        installRunNotices(t.deps)
        expect(emitScheduleRunEvent({ kind: 'prepare-refused', id: 'r', reason })).toBe(true)
        t.fire(400)
        t.fire(2000)
        expect(t.posts).toEqual([])
        expect(t.timers).toEqual([])
    })

    test('T8 a clock set back posts its notice, and three of them one summary', () => {
        const t = rig({ a: 'Alpha' })
        installRunNotices(t.deps)
        emitScheduleRunEvent({ kind: 'clock-changed', id: 'a', slotAt: 1 })
        t.fire(400)
        expect(t.posts).toEqual([{ kind: 'info', text: text.clockChanged, sub: 'Alpha' }])
        t.posts.length = 0
        for (const id of ['a', 'b', 'c']) emitScheduleRunEvent({ kind: 'clock-changed', id, slotAt: 1 })
        t.fire(400)
        expect(t.posts).toEqual([{ kind: 'info', text: text.clockChangedSummary(3) }])
    })

    test('T2-13 results the server did not keep are held in the outcome bucket: one toast with the count and the name, and joined with outcomes into one summary', () => {
        const t = rig({ a: 'Alpha' })
        installRunNotices(t.deps)
        emitScheduleRunEvent({ kind: 'outcomes-not-kept', id: 'a', count: 4 })
        t.fire(400)
        expect(t.posts).toEqual([{ kind: 'info', text: text.outcomesNotKept(4), sub: 'Alpha' }])
        t.posts.length = 0
        emitScheduleRunEvent({ kind: 'outcomes-not-kept', id: 'a', count: 1 })
        t.fire(400)
        expect(t.posts).toEqual([{ kind: 'info', text: text.outcomesNotKept(1), sub: 'Alpha' }])
        t.posts.length = 0
        emitScheduleRunEvent({ kind: 'outcomes-not-kept', id: 'a', count: 2 })
        emitScheduleRunEvent(outcome('b', 'failed'))
        emitScheduleRunEvent(outcome('c', 'missed'))
        t.fire(400)
        expect(t.posts).toEqual([{ kind: 'info', text: text.outcomesSummary(3) }])
    })

    test('a notice of a run missing from the list has no name, and a count below one is not told', () => {
        const t = rig()
        installRunNotices(t.deps)
        emitScheduleRunEvent({ kind: 'outcomes-not-kept', id: 'gone', count: 2 })
        emitScheduleRunEvent({ kind: 'outcomes-not-kept', id: 'gone', count: 0 })
        t.fire(400)
        expect(t.posts).toEqual([{ kind: 'info', text: text.outcomesNotKept(2) }])
    })

    test('T8 intake, sync, probe and runner-status events are ignored', () => {
        const t = rig()
        installRunNotices(t.deps)
        const ignored: ScheduleRunEvent[] = [
            { kind: 'intake-held', slot: 's', slotAt: 1, reason: 'r' },
            { kind: 'sync-refused', code: 'c', channel: 'content' },
            { kind: 'sync-owed-at-hide', cause: 'owed' },
            { kind: 'sync-owed-cleared' },
            { kind: 'probe-unknown', attempt: 1, cause: 'c' },
            { kind: 'probe-gave-up' },
            { kind: 'runner-status', status: 'gave-up' },
        ]
        for (const event of ignored) emitScheduleRunEvent(event)
        t.fire(400)
        t.fire(2000)
        expect(t.posts).toEqual([])
        expect(t.timers).toEqual([])
    })
})

describe('a hidden page', () => {
    test('T7 a hidden page takes the report and posts nothing; visible again posts it once', () => {
        const t = rig({ a: 'Alpha' })
        t.state.visible = false
        installRunNotices(t.deps)
        expect(showReport(report('a', 'failed', 'network'))).toBe('shown')
        t.fire(400)
        t.fire(2000)
        expect(t.posts).toEqual([])
        t.setVisible(true)
        t.fire(400)
        expect(t.posts).toEqual([{ kind: 'info', text: text.outcomeFailed, sub: 'Alpha' }])
        t.setVisible(false)
        t.setVisible(true)
        t.fire(400)
        expect(t.posts).toHaveLength(1)
    })

    test('T7b a timer that fires after the page was hidden posts nothing and keeps the notices; visible again posts them once', () => {
        const t = rig()
        installRunNotices(t.deps)
        for (const id of ['a', 'b', 'c']) emitScheduleRunEvent(outcome(id, 'failed'))
        expect(t.timers.filter((timer) => timer.live)).toHaveLength(2)
        t.state.visible = false
        t.fire(400)
        t.fire(2000)
        expect(t.posts).toEqual([])
        t.setVisible(true)
        t.fire(400)
        expect(t.posts).toEqual([{ kind: 'info', text: text.outcomesSummary(3) }])
    })

    test('T7b the cap timer alone, firing after the page was hidden, also posts nothing', () => {
        const t = rig()
        installRunNotices(t.deps)
        emitScheduleRunEvent(outcome('a', 'failed'))
        t.state.visible = false
        t.fire(2000)
        expect(t.posts).toEqual([])
        t.setVisible(true)
        t.fire(400)
        expect(t.posts).toHaveLength(1)
    })

    test('T7 a visibility change with nothing held arms no timer', () => {
        const t = rig()
        installRunNotices(t.deps)
        t.setVisible(false)
        t.setVisible(true)
        expect(t.timers).toEqual([])
    })
})

describe('install and failure', () => {
    test('T10 a second install adds nothing and returns the first uninstaller', () => {
        const t = rig()
        const first = installRunNotices(t.deps)
        const second = installRunNotices(rig().deps)
        expect(second).toBe(first)
        emitScheduleRunEvent(outcome('a', 'failed'))
        t.fire(400)
        expect(t.posts).toHaveLength(1)
    })

    test('the uninstaller detaches the listeners, cancels the timers and forgets held notices, and install works again', () => {
        const t = rig()
        const stop = installRunNotices(t.deps)
        emitScheduleRunEvent(outcome('a', 'failed'))
        stop()
        expect(t.timers.every((timer) => !timer.live)).toBe(true)
        expect(t.visibleCallbacks.size).toBe(0)
        expect(emitScheduleRunEvent(outcome('b', 'failed'))).toBe(false)
        const again = rig()
        installRunNotices(again.deps)
        emitScheduleRunEvent(outcome('c', 'failed'))
        again.fire(400)
        expect(again.posts).toHaveLength(1)
        expect(t.posts).toEqual([])
    })

    test('E-a a post that throws is not repeated by a later flush, and the other notices still post', () => {
        vi.spyOn(console, 'error').mockImplementation(() => { })
        const t = rig()
        const attempts: string[] = []
        const deps: RunNoticeDeps = {
            ...t.deps,
            post: (init) => {
                attempts.push(init.text)
                if (init.text === text.outcomeFailed) throw new Error('boom')
                t.posts.push(init)
            },
        }
        installRunNotices(deps)
        emitScheduleRunEvent(outcome('a', 'failed'))
        emitScheduleRunEvent(outcome('b', 'missed'))
        t.fire(400)
        expect(attempts).toEqual([text.outcomeFailed, text.outcomeMissed])
        emitScheduleRunEvent(outcome('c', 'skipped'))
        t.fire(400)
        expect(attempts.filter((attempt) => attempt === text.outcomeFailed)).toHaveLength(1)
        expect(t.posts.map((post) => post.text)).toEqual([text.outcomeMissed, text.outcomeSkipped])
    })

    test('the listener never throws: a name lookup that throws leaves the notice without a name', () => {
        const t = rig()
        installRunNotices({ ...t.deps, nameOf: () => { throw new Error('no store') } })
        expect(emitScheduleRunEvent(outcome('a', 'failed'))).toBe(true)
        t.fire(400)
        expect(t.posts).toEqual([{ kind: 'info', text: text.outcomeFailed }])
    })

    test('held notices stay bounded: a thousand outcomes post one summary', () => {
        const t = rig()
        installRunNotices(t.deps)
        for (let i = 0; i < 1000; i++) emitScheduleRunEvent(outcome(`r${i}`, 'failed'))
        t.fire(400)
        expect(t.posts).toEqual([{ kind: 'info', text: text.outcomesSummary(1000) }])
    })
})

describe('the default name lookup', () => {
    const item = (id: string, body: string) => ({
        v: 1, id, action: 'run', target: { kind: 'utility', conversationId: 'c1' }, trigger: { kind: 'wall', time: { h: 7, m: 0 }, repeat: { kind: 'daily' } },
        run: { presetId: 'p1' }, text: body, createdAt: 1, updatedAt: 1,
    })

    test('M32 a run is named by the first line of its message; an unknown run, an empty message or a missing list has no name', () => {
        DBState.db = { utilitySchedules: [item('a', 'Good morning\nsecond'), item('e', '')] } as unknown as Database
        const t = rig()
        const { nameOf: _nameOf, ...rest } = t.deps
        installRunNotices(rest)
        for (const id of ['a', 'zz']) emitScheduleRunEvent(outcome(id, 'failed'))
        t.fire(400)
        emitScheduleRunEvent(outcome('e', 'failed'))
        t.fire(400)
        expect(t.posts).toEqual([
            { kind: 'info', text: text.outcomeFailed, sub: 'Good morning' },
            { kind: 'info', text: text.outcomeFailed },
            { kind: 'info', text: text.outcomeFailed },
        ])
    })

    test('M32 a database that cannot be read gives no name and no throw', () => {
        ;(DBState as unknown as { db: unknown }).db = undefined
        const t = rig()
        const { nameOf: _nameOf, ...rest } = t.deps
        installRunNotices(rest)
        expect(emitScheduleRunEvent(outcome('a', 'failed'))).toBe(true)
        t.fire(400)
        expect(t.posts).toEqual([{ kind: 'info', text: text.outcomeFailed }])
    })
})

describe('N-13: the reasons the server runner writes have their own headline', () => {
    test('a skipped report names its reason, a failed not-delivered its own; every other reason keeps the state headline', () => {
        const t = rig()
        installRunNotices(t.deps)
        emitScheduleRunEvent(outcome('a', 'skipped', 'runner-plugin-model'))
        emitScheduleRunEvent(outcome('b', 'skipped', 'outbox-full'))
        t.fire(400)
        expect(t.posts.map((post) => post.text)).toEqual([text.outcomeSkippedPluginRunner, text.outcomeSkippedOutboxFull])
        t.posts.length = 0
        emitScheduleRunEvent(outcome('c', 'failed', 'not-delivered'))
        emitScheduleRunEvent(outcome('d', 'skipped', 'key-reference'))
        t.fire(400)
        expect(t.posts.map((post) => post.text)).toEqual([text.outcomeFailedNotDelivered, text.prepareRefusedKey])
        t.posts.length = 0
        emitScheduleRunEvent(outcome('e', 'skipped', 'paused'))
        emitScheduleRunEvent(outcome('f', 'failed', 'interrupted'))
        t.fire(400)
        expect(t.posts.map((post) => post.text)).toEqual([text.outcomeSkipped, text.outcomeFailed])
    })
})

const settle = async (): Promise<void> => {
    for (let turn = 0; turn < 4; turn++) {
        await new Promise((resolve) => setTimeout(resolve, 0))
    }
}

describe('T3b-37 the changes of a failed run are held like any other notice', () => {
    test('a failed outcome of any reason asks the carrier, and its closure posts once the page is visible, after the buckets', async () => {
        const t = rig({ a: 'Alpha' })
        installRunNotices(t.deps)
        const order: string[] = []
        changes.next = () => { order.push('changes') }
        const post = t.deps.post
        t.deps.post = (init) => { order.push(init.text); post(init) }
        for (const [index, reason] of ['timeout', 'interrupted', 'not-delivered', 'cap-tokens', 'rounds', 'stopped'].entries()) {
            emitScheduleRunEvent(outcome('a', 'failed', reason, index + 1))
        }
        await vi.waitFor(() => expect(changes.calls).toHaveLength(6))
        await settle()
        expect(changes.calls.map((call) => call.reason)).toEqual(['timeout', 'interrupted', 'not-delivered', 'cap-tokens', 'rounds', 'stopped'])
        t.fire(400)
        expect(order.filter((entry) => entry === 'changes')).toHaveLength(6)
        expect(order.indexOf('changes')).toBeGreaterThan(order.lastIndexOf(text.outcomesSummary(5)))
    })

    test('the person Stop posts no outcome notice but still posts what the run changed', async () => {
        const t = rig()
        installRunNotices(t.deps)
        let posted = 0
        changes.next = () => { posted += 1 }
        emitScheduleRunEvent(outcome('a', 'failed', 'stopped'))
        await settle()
        t.fire(400)
        expect(t.posts).toEqual([])
        expect(posted).toBe(1)
    })

    test('a hidden page posts nothing, posts once when it is visible again, and not again on a second change of visibility', async () => {
        const t = rig()
        installRunNotices(t.deps)
        t.state.visible = false
        let posted = 0
        changes.next = () => { posted += 1 }
        emitScheduleRunEvent(outcome('a', 'failed', 'timeout'))
        await settle()
        t.fire(400)
        t.fire(2000)
        expect(posted).toBe(0)
        t.setVisible(true)
        t.fire(400)
        expect(posted).toBe(1)
        t.setVisible(false)
        t.setVisible(true)
        t.fire(400)
        t.fire(2000)
        expect(posted).toBe(1)
    })

    test('at most eight plain-warning closures are held: the oldest are dropped (a run listed in the held-runs notice answers null and holds nothing)', async () => {
        const t = rig()
        installRunNotices(t.deps)
        t.state.visible = false
        const seen: number[] = []
        for (let index = 0; index < 10; index++) {
            changes.next = () => { seen.push(index) }
            emitScheduleRunEvent(outcome(`r${index}`, 'failed', 'timeout', index + 1))
            await settle()
        }
        t.setVisible(true)
        t.fire(400)
        expect(seen).toEqual([2, 3, 4, 5, 6, 7, 8, 9])
    })

    test('a carrier that answers null (nothing left, or the run already listed in the held-runs notice) holds nothing and posts nothing', async () => {
        const t = rig()
        installRunNotices(t.deps)
        changes.next = null
        for (let index = 0; index < 30; index++) {
            emitScheduleRunEvent(outcome(`n${index}`, 'failed', 'stopped', index + 1))
        }
        await settle()
        expect(changes.calls).toHaveLength(30)
        expect(t.timers).toEqual([])
        expect(t.posts).toEqual([])
    })

    test('a carrier that rejects is logged and holds nothing; a closure that throws does not stop the other notices', async () => {
        const logged = vi.spyOn(console, 'error').mockImplementation(() => { })
        const t = rig({ a: 'Alpha' })
        installRunNotices(t.deps)
        changes.fail = true
        emitScheduleRunEvent(outcome('a', 'failed', 'timeout'))
        await settle()
        expect(logged).toHaveBeenCalled()
        t.fire(400)
        expect(t.posts).toEqual([{ kind: 'info', text: text.outcomeFailed, sub: 'Alpha' }])
        changes.fail = false
        changes.next = () => { throw new Error('toast host down') }
        t.posts.length = 0
        emitScheduleRunEvent(outcome('a', 'failed', 'timeout', 2))
        await settle()
        t.fire(400)
        expect(t.posts).toEqual([{ kind: 'info', text: text.outcomeFailed, sub: 'Alpha' }])
    })

    test('only a failed outcome asks the carrier', async () => {
        const t = rig()
        installRunNotices(t.deps)
        emitScheduleRunEvent(outcome('a', 'skipped', 'paused'))
        emitScheduleRunEvent(outcome('b', 'missed'))
        emitScheduleRunEvent(outcome('c', 'done'))
        await settle()
        expect(changes.calls).toEqual([])
    })

    test('the new failed reasons read as their own headlines', () => {
        const t = rig()
        installRunNotices(t.deps)
        emitScheduleRunEvent(outcome('a', 'failed', 'rounds'))
        emitScheduleRunEvent(outcome('b', 'failed', 'cap-tokens'))
        t.fire(400)
        expect(t.posts.map((post) => post.text)).toEqual([text.outcomeFailedRounds, text.outcomeFailedDayLimit])
    })
})

describe('the servers of a run that could send no record', () => {
    test('are asked for after an interrupted or undelivered run only', async () => {
        const t = rig()
        installRunNotices(t.deps)
        emitScheduleRunEvent(outcome('a', 'failed', 'interrupted'))
        emitScheduleRunEvent(outcome('b', 'failed', 'not-delivered'))
        emitScheduleRunEvent(outcome('c', 'failed', 'timeout'))
        emitScheduleRunEvent(outcome('d', 'failed', 'provider error'))
        emitScheduleRunEvent(outcome('e', 'skipped', 'interrupted'))
        await vi.waitFor(() => expect(changes.servers).toHaveLength(2))
        await Promise.resolve()
        expect(changes.servers.map((entry) => entry.id)).toEqual(['a', 'b'])
    })
})
