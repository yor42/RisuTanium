// @vitest-environment jsdom

/**
 * Which outcome notice stays: on the desktop app, a failed run of an item marked tools. REAL: the listener with its default
 * rule, the event door, the copy. MOCKED: the transport kind and the database. INJECTED: the clock and the post.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { PlainToastInit } from 'src/ts/toast/toastHost.svelte'

const h = vi.hoisted(() => ({ kind: 'desktop', db: {} as Record<string, unknown> }))

vi.mock('src/ts/storage/tauriByteTransport', () => ({ transportKind: () => h.kind }))
vi.mock('src/ts/stores.svelte', () => ({ DBState: { get db() { return h.db } } }))

import { language } from 'src/lang'
import { installRunNotices, resetRunNoticesForTests, type RunNoticeDeps } from '../runNotices'
import type { ScheduleOutcomeReport } from '../scheduleLedger'
import { emitScheduleRunEvent, resetScheduleRunEventsForTests } from '../scheduleRunEvents'

const item = (id: string, over: Record<string, unknown> = {}) => ({
    v: 1, id, action: 'run', target: { kind: 'utility', conversationId: 'c1' }, trigger: { kind: 'wall', time: { h: 8, m: 0 }, repeat: { kind: 'daily' } },
    run: { presetId: 'p1' }, createdAt: 1, updatedAt: 1, text: id, ...over,
})

let posts: PlainToastInit[]
let flush: () => void

function install(): void {
    const timers: Array<() => void> = []
    const deps: RunNoticeDeps = {
        post: (init) => { posts.push(init) },
        visible: () => true,
        onVisible: () => () => { },
        after: (_ms, fn) => {
            timers.push(fn)
            return () => { }
        },
        nameOf: (id) => id,
        changesOf: async () => null,
        serversOf: async () => { },
    }
    flush = () => timers.splice(0).forEach((fn) => fn())
    // No `staysOf` here, so the rule the app uses decides.
    installRunNotices(deps)
}

const outcome = (id: string, state: ScheduleOutcomeReport['state'], reason?: string): void => {
    emitScheduleRunEvent({ kind: 'outcome', report: { id, slot: `${id}:slot`, slotAt: 1, state, at: 1, ...(reason === undefined ? {} : { reason }) } })
}

const kinds = (): string[] => posts.map((post) => post.kind)

beforeEach(() => {
    resetRunNoticesForTests()
    resetScheduleRunEventsForTests()
    h.kind = 'desktop'
    h.db = { utilitySchedules: [item('tools', { tools: true }), item('plain'), item('more', { tools: true })] }
    posts = []
    install()
})

afterEach(() => {
    resetRunNoticesForTests()
    vi.restoreAllMocks()
})

describe('T11: a failed run of a tools item stays on the desktop', () => {
    test('a tools item posts warning, a tool-free item info', () => {
        outcome('tools', 'failed', 'provider error')
        outcome('plain', 'failed', 'provider error')
        flush()

        expect(kinds()).toEqual(['warning', 'info'])
    })

    test.each(['skipped', 'missed'] as const)('a %s outcome of a tools item stays info', (state) => {
        outcome('tools', state, 'late')
        flush()

        expect(kinds()).toEqual(['info'])
    })

    test.each([['Android', 'android'], ['a page outside the app', 'other']] as const)('%s posts info', (_label, kind) => {
        h.kind = kind
        outcome('tools', 'failed', 'provider error')
        flush()

        expect(kinds()).toEqual(['info'])
    })

    test('a summary of three or more is warning when one of them would have stayed', () => {
        outcome('plain', 'failed', 'provider error')
        outcome('plain', 'failed', 'provider error')
        outcome('tools', 'failed', 'provider error')
        flush()

        expect(posts).toEqual([{ kind: 'warning', text: language.scheduledRuns.outcomesSummary(3) }])
    })

    test('a summary with none that would stay is info', () => {
        outcome('plain', 'failed', 'provider error')
        outcome('plain', 'skipped', 'late')
        outcome('plain', 'missed', 'late')
        flush()

        expect(posts).toEqual([{ kind: 'info', text: language.scheduledRuns.outcomesSummary(3) }])
    })
})
