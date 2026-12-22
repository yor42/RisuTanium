// @vitest-environment jsdom

/**
 * The scheduled-run report listener: what it takes, what it never tells, how a burst is joined, and that a hidden page holds
 * its notices until it is visible. REAL: the event door, `showReport`, the drain over an in-memory report store, the copy and
 * (for the default `post`) the toast host. INJECTED: the clock, the visibility and the names, so a test fires timers by hand.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { PlainToastInit } from 'src/ts/toast/toastHost.svelte'

vi.mock('../../../../stores.svelte', () => ({ DBState: { db: {} } }))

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